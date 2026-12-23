
import { Injectable } from '@angular/core';
const SecureStorage = require('secure-web-storage');
import * as CryptoJS from 'crypto-js';
import {
  HttpInterceptor,
  HttpRequest,
  HttpHandler,
  HttpEvent,
  HttpErrorResponse
} from '@angular/common/http';
import { Observable, catchError, throwError } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import { BlockUI, NgBlockUI } from 'ng-block-ui';
var SECRET_KEY = '1E99423A4ED2WAYWALASECRET_KEY';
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
@Injectable()
export class AuthorizationInterceptor implements HttpInterceptor {
  @BlockUI() blockUI: NgBlockUI;
  private signingOut = false;

  constructor(private toastr: ToastrService) { }

  /** The sign-in page shows its own messages; save / update / delete answers are shown by the screens. */
  private static readonly SCREEN_SHOWS_ERROR = /\/(adminLogin|save|update|delete|makeActinForMultipul(delete)?Data)$/;

  intercept(
    request: HttpRequest<any>,
    next: HttpHandler
  ): Observable<HttpEvent<any>> {
    return this.authorize(request, next).pipe(
      catchError((err: HttpErrorResponse) => {
        this.blockUI.reset(); // a failed request must not leave the page covered by the loader
        if (this.sessionEnded(err)) {
          this.signOut();
        } else if (!AuthorizationInterceptor.SCREEN_SHOWS_ERROR.test(request.url) && !/config\.json/.test(request.url)) {
          this.toastr.error(this.messageFor(err));
        }
        return throwError(() => err);
      })
    );
  }

  private sessionEnded(err: HttpErrorResponse): boolean {
    return err.status === 401 && /token has expired|invalid token/i.test(err.error?.error || '');
  }

  private signOut() {
    if (this.signingOut) return;
    this.signingOut = true;
    this.toastr.info('Your session has ended. Please sign in again.');
    localStorage.clear();
    const back = encodeURIComponent(location.pathname + location.search);
    setTimeout(() => (location.href = `/auth/sign-in?redirectUrl=${back}`), 1200);
  }

  private messageFor(err: HttpErrorResponse): string {
    if (err.status === 0) return 'Cannot reach the server. Please check your connection and try again.';
    if (err.status === 401 || err.status === 403) return 'You do not have permission to do this.';
    if (err.status === 413) return 'The file is too large.';
    if (err.status === 429) return 'Too many requests. Please wait a moment and try again.';
    return 'The server could not complete this request. Please try again.';
  }

  private authorize(
    request: HttpRequest<any>,
    next: HttpHandler
  ): Observable<HttpEvent<any>> {
    // Get the token from wherever you have stored it
    // const token = localStorage.getItem('authToken'); // You can store token in local storage for this example
    try {

      var loginInfo = secureCryptoStorage.getItem('authInfo');
      if (loginInfo) {
        // If a token exists, append it to the Authorization header
        const clonedRequest = request.clone({
          headers: request.headers.set('Authorization', `Bearer ${loginInfo._refreshkey}`),
          withCredentials:true
      
        });
        return next.handle(clonedRequest);
      } else {
        // If no token, proceed with the original request
        return next.handle(request);
      }

    } catch (error) {

      // If no token, proceed with the original request
      // console.log("No TOKEN");
      return next.handle(request);
    }

    // If no token, proceed with the original request
    // return next.handle(request);
  }
}
