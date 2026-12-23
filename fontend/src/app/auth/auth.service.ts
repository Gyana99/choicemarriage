import { pbLogger } from '../services/logger';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { MembershipService } from '../services/membership.service';
import { Injectable } from '@angular/core';
import * as moment from 'moment';
import { BehaviorSubject, Observable, Subject, map, take, tap } from 'rxjs';
import { AuthRespose } from '../appInterface/Auth-Respons';
import { authCredential } from '../appModules/authCredential';
import { SecureStorage } from '../utils/secure-web-storage';
import * as CryptoJS from 'crypto-js';
import { environment } from 'src/environments/environment';
import { PlanService } from '../services/plan.service';
import { ApiParameterScript } from '../script/api-parameter';
import { Roles } from './roles.enum';
import { NgxPermissionsService, NgxRolesService } from 'ngx-permissions';
import * as _ from 'lodash';
import { Permission } from './permissions.enum';
import { AppService } from '../services/app.service';
import { CryptographyService } from '../services/cryptography.service';

var SECRET_KEY = '1E99412323A4ED2WAYWALASECRET_KEY';
var secureCryptoStorage = new SecureStorage(localStorage, {
  hash: function hash(key: any) {
    // key = CryptoJS.SHA256(key, SECRET_KEY);
    key = CryptoJS.SHA256(key, [SECRET_KEY])
    return key.toString();
  },
  encrypt: function encrypt(data: any) {
    data = CryptoJS.AES.encrypt(data, SECRET_KEY);
    data = data.toString();
    return data;
  },
  decrypt: function decrypt(data: any) {
    data = CryptoJS.AES.decrypt(data, SECRET_KEY);
    data = data.toString(CryptoJS.enc.Utf8);
    return data;
  }
});
@Injectable({
  providedIn: 'root'
})
export class AuthService {
  authCredential = new BehaviorSubject<any>(null);
  deactiveAutoLogout: any
  httpOptions: any
  constructor(
    private http: HttpClient,
    private PlanService: PlanService,
    private ApiParameterScript: ApiParameterScript,
    private ngxRolesService: NgxRolesService,
    private permissionsService: NgxPermissionsService,
    private app: AppService,
    private crypto: CryptographyService,
    private membership: MembershipService
  ) {
    this.httpOptions = {
      withCredentials: true,
      headers: new HttpHeaders({
        'Content-Type': 'application/json'
      })
    };
  }
  private getApipath() {
    return environment.baseApiURL;
  }
  public signIn(credential: any) {

    return this.http.post<AuthRespose>(`${this.getApipath()}auth`, credential, this.httpOptions)
  }

  public generateResetlink(apidata: any) {
    return this.http.post<any>(`${this.getApipath()}generate_reset_password`, apidata)
  }

  public validateResetlink(urlToken: any) {
    const headers = new HttpHeaders().set('Authorization', `Bearer ${urlToken}`);
    const requestOptions = {
      headers: headers,
    };
    return this.http.get(`${this.getApipath()}reset_password_token_validator`, requestOptions).pipe(
      take(1),
      map((res: any) => {

        if (res.success) {
          res['encryptedAccessData'] = this.crypto.decryptData(res['encryptedAccessData'])
        }
        return res
      })

    );
  }

  public resetPassword(apiData: any, token: any) {
    const headers = new HttpHeaders().set('Authorization', `Bearer ${token}`);
    const requestOptions = {
      headers: headers,
    };
    return this.http.post<any>(`${this.getApipath()}reset_password`, apiData, requestOptions)

  }

  public getAuthStatus() {
    try {
      var loginiinfo = secureCryptoStorage.getItem('authInfo');
      if (loginiinfo != null) {
        return loginiinfo
      } else {
        return undefined;
      }
    } catch (error) {
      return undefined
    }
  }

  public authentication(profile_id: any, profile_name: string, profile_email: string, isLogin: boolean, role: String, _refreshkey: any, expiration_date: any) {
    var userInfo = new authCredential(profile_id, profile_name, profile_email, isLogin, role, _refreshkey, expiration_date);
    // (window as any).isLoggedIn = userInfo.token;
    this.authCredential.next(userInfo);
    secureCryptoStorage.setItem("authInfo", userInfo);
    this.autoLogout(expiration_date)
    this.authCredential.subscribe((authInfo: any) => {
      if (authInfo) {
        this.setupPermissionForViewProfile().subscribe()
        this.app.setAuthorizationTokenKey = authInfo.token ? authInfo.token : null
        this.PlanService.fetchPlanInfo().subscribe((res: any) => {
          secureCryptoStorage.setItem("planInfo", res);
          this.PlanService.plan.next(res)
        }, (e: any) => pbLogger.warn('Plan info not loaded', e?.status))
        this.ApiParameterScript.getprofile({ "userid": `${profile_id}` }).subscribe((res: any) => {
          secureCryptoStorage.setItem("authProfile", res);
        }, (e: any) => pbLogger.warn('Profile not loaded', e?.status))
      }
    })

  }
  /**
   * Stores a freshly read profile. CheckProfileStatusGuard decides from this copy, so without it a
   * member approved while signed in stayed locked out of the member pages until a page refresh.
   */
  public updateStoredProfile(profile: any) {
    if (!profile?.success) return;
    const approved = (p: any) => p?.user_profile_status === 'Completed' && p?.user_info?.user_status === 'Approved';
    const justApproved = approved(profile) && !approved(this.app.authProfile);
    secureCryptoStorage.setItem('authProfile', profile);
    if (justApproved) {
      // Approval also activates the member's plan: drop the cached plan and re-read it.
      this.PlanService.refreshPlanInfo().subscribe({
        next: (plan: any) => {
          secureCryptoStorage.setItem('planInfo', plan);
          this.PlanService.plan.next(plan);
          this.setupPermissionForViewProfile().subscribe();
        },
        error: (e: any) => pbLogger.warn('Plan info not loaded', e?.status),
      });
    }
  }

  public autoSignIn() {
    var authInfo = this.getAuthStatus();
    if (!authInfo) {
      this.ngxRolesService.addRole(Roles.GUEST_USER, [])
      return;
    }
    const currentDate = Math.floor(new Date().getTime() / 1000);
    // Convert the current date and time to a Unix timestamp in seconds
    if (authInfo.expiration_date > currentDate) {
      this.ngxRolesService.addRole(Roles.LOGIN_USER, [])
      // this.ngxRolesService.addRole(Roles.MEMBERSHIP_USER,[])
      this.authentication(authInfo.profile_id, authInfo.profile_name, authInfo.profile_email, true, authInfo.role, authInfo._refreshkey, authInfo.expiration_date)
    } else {
      this.ngxRolesService.addRole(Roles.GUEST_USER, [])
      this.authCredential.next(null)
      localStorage.clear()
    }

  }
  public autoLogout(expiration_date: number) {
    const currentDate = Math.floor(new Date().getTime() / 1000);
    var delay = (expiration_date - currentDate) * 1000;

    this.deactiveAutoLogout = setTimeout(() => {
      this.logout()
    }, delay);

  }
  public logout() {
    this.authCredential.next(null);
    location.reload()
    localStorage.clear();
    if (this.deactiveAutoLogout) {
      clearTimeout(this.deactiveAutoLogout)
    }

  }
  public logoutForSUser() {
    this.authCredential.next(null);
    localStorage.clear();
    if (this.deactiveAutoLogout) {
      clearTimeout(this.deactiveAutoLogout)
    }

  }








  /**
   * Roles and permissions from the member's plan, as the server reports it (/membership/status):
   * MEMBERSHIP_USER while the plan is active, and one permission per activity with a balance left
   * (or unlimited). Used only to show or hide buttons; every action is checked again on the server.
   */
  public setupPermissionForViewProfile() {
    const usable = (s: any, key: string) => {
      const a = (s?.activities || []).find((x: any) => x.key === key);
      return !!a && a.included && (a.unlimited || a.remaining > 0);
    };
    return new Observable((observer) => {
      const done = (v: boolean) => {
        observer.next(v);
        observer.complete();
      };
      if (!this.getAuthStatus()) return done(false);
      this.membership.status().subscribe({
        next: (s: any) => {
          const active = !!s?.status && s.membership?.status === 'active';
          const perms: Record<string, boolean> = {
            [Permission.PROFILE_DETAILS]: active && usable(s, 'profile_view'),
            [Permission.PROFILE_PHOTO]: active && usable(s, 'photo_view'),
            [Permission.PROFILE_CONTACT]: active && usable(s, 'contact_view'),
            [Permission.PROFILE_SEND_MESSAGE]: active && usable(s, 'send_message'),
          };
          for (const [name, ok] of Object.entries(perms)) {
            if (ok) this.permissionsService.addPermission(name);
            else this.permissionsService.removePermission(name);
          }
          if (active) {
            this.ngxRolesService.removeRole(Roles.NOTMEMBERSHIP_USER);
            this.ngxRolesService.addRole(Roles.MEMBERSHIP_USER, []);
          } else {
            this.ngxRolesService.removeRole(Roles.MEMBERSHIP_USER);
            this.ngxRolesService.addRole(Roles.NOTMEMBERSHIP_USER, []);
          }
          done(active);
        },
        error: () => {
          this.ngxRolesService.addRole(Roles.NOTMEMBERSHIP_USER, []);
          done(false);
        },
      });
    });
  }


  public setupPermissionBaseOnUserProfile(user_id: string) {
    const simpleObservable = new Observable((observer) => {
      try {
        var LOGIN_INFO = this.getAuthStatus();
        let param = {
          "projection": ['*'],
          "whereConditions": { "profile_view_by_profile_id": LOGIN_INFO.profile_id, "viewed_profile_id": user_id }
        }
        this.ApiParameterScript.fetchdata('user_activities_for_view_profile', param).subscribe((res: any) => {
          // var grantPermission=false
          if (res.success && res['data'].length > 0) {
            //  this.permissionsService.
            // this.permissionsService.addPermission([Permission.PROFILE_PHOTO, Permission.PROFILE_DETAILS], (): boolean => {
            //   return true
            // });
            setTimeout(() => {
              this.permissionsService.loadPermissions([Permission.PROFILE_PHOTO, Permission.PROFILE_DETAILS])
            }, 200);

          } else {

            this.setupPermissionForViewProfile().subscribe()
          }

          // setTimeout(() => {
          observer.next(true);
          observer.complete();
          // }, 200);

        })
      } catch (error) {
        observer.next(false);
        observer.complete();
      }
    });


    return simpleObservable;


  }

  public revokePermission() {
    this.permissionsService.flushPermissions()
  }
}
