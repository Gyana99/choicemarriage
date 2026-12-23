import { Injectable } from '@angular/core';
import { ActivatedRouteSnapshot, CanActivate, Router, RouterStateSnapshot, UrlTree } from '@angular/router';
import { Observable, map, take } from 'rxjs';
import { isEmpty } from 'lodash';
import { AuthService } from './auth.service';
import { AppService } from '../services/app.service';

@Injectable({
  providedIn: 'root'
})
export class AuthGuard implements CanActivate {


  constructor(
    private _router: Router,
    private _auth: AuthService,
    private appservices: AppService
  ) {

  }
  canActivate(
    route: ActivatedRouteSnapshot,
    state: RouterStateSnapshot): Observable<boolean | UrlTree> | Promise<boolean | UrlTree> | boolean | UrlTree {


    return this._auth.admin.pipe(

      take(1),
      map(admin => {


        if (admin && admin.token) {
          const routerLinksPermission = this._auth.getAppUrlPermission?.['routerLinksPermission']


          // Compare the plain path: query strings and fragments are not part of a permission.
          const path = state.url.split(/[?#]/)[0]
          const granted = (routerLinksPermission || []).filter((link: any) => !isEmpty(link))
          // Detail pages ("/user/:id", "/approve/...") are granted by their parent link.
          const hasPermission = granted.some((link: string) => path === link || path.startsWith(link + '/'))


          if (hasPermission || admin.role == 'SUPER_ADMIN' || path == '/page_not_found') {
            return true
          }
          // return true
          return this._router.createUrlTree(['page_not_found']);
        } else {
          this._router.navigate(['auth/sign-in'], { queryParams: { redirectUrl: state.url } });
          return false
        }


      })
    );




  }

}
