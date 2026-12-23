import { Injectable } from '@angular/core';
import { AppService } from './app.service';
import { ApiParameterScript } from '../script/api-parameter';
import { Plan } from '../appInterface/plan';
import * as _ from 'lodash';

import * as moment from 'moment';
import { BehaviorSubject, Observable } from 'rxjs';
import { SecureStorage } from '../utils/secure-web-storage';
import * as CryptoJS from 'crypto-js';
import { HttpClient } from '@angular/common/http';
import { ApiService } from './api.service';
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
export class PlanService {

  plan = new BehaviorSubject<any>(null);
  private planDetails: Plan = {
    profile_id: undefined,
    current_active_plan: undefined,
    currect_active_plan_id: undefined,
    plan_history: [],
    plan_start_date: undefined,
    plan_end_date: undefined,
    plan_type: undefined,
    currect_active_plan_information: [],
    plan_expire_in_days: undefined,
    status: false,
    success: false
  }
  constructor(
    private AppService: AppService,
    // private ApiParameterScript: ApiParameterScript,
    private api:ApiService,
    private http: HttpClient
  ) {

  }



  fetchPlanInfo(profile_id = '') {
    const simpleObservable = new Observable((observer) => {

      const url=`getUserPlan?userId=${profile_id == '' ? this.AppService.authStatus ? this.AppService.authStatus.profile_id : '' : profile_id}`
      
      this.api.dynamicGetApi(url,{cacheEnable:true,cacheTTL:5*60*1000})
      // this.http.post(this.AppService.getApipath() + "getUserPlan", { "userId": profile_id == '' ? this.AppService.authStatus ? this.AppService.authStatus.profile_id : '' : profile_id })
      .subscribe((res: any) => {
        // if(res.success){
        observer.next(res);
        observer.complete();
      }, (err: any) => observer.error(err))
    })
    return simpleObservable

  }

  /** Same as fetchPlanInfo, but always asks the server (and renews the cached copy). */
  refreshPlanInfo(): Observable<any> {
    const url = `getUserPlan?userId=${this.AppService.authStatus?.profile_id ?? ''}`;
    return this.api.dynamicGetApi(url, { cacheEnable: true, cacheTTL: 0 });
  }

  get getPlanInfo() {
    try {
      var planInfo = secureCryptoStorage.getItem('planInfo');
      if (planInfo != null) {
        return planInfo
      } else {
        return undefined;
      }

    } catch (error) {

      return undefined
    }

  }

  set setPlanInfor(plan: Plan) {

  }



  // Counters are taken by the server with each activity: see MembershipService (membership.service.ts).

  // ---- Member profile: View Contact / Request for Kundali (all checks run on the server) ----
  /** Contact state (details only when already unlocked) and Kundali request state for a member. */
  memberProfileAccess(viewid: string): Observable<any> {
    return this.http.post(this.AppService.getApipath() + 'memberProfileAccess', { viewid });
  }
  /** Unlock a member's contact: checks the plan, deducts the views once, records the activity. */
  viewMemberContact(viewid: string): Observable<any> {
    return this.http.post(this.AppService.getApipath() + 'viewMemberContact', { viewid });
  }
  /** Ask a member for their Kundali (one request per member pair). */
  requestKundali(viewid: string): Observable<any> {
    return this.http.post(this.AppService.getApipath() + 'requestKundali', { viewid });
  }


}
