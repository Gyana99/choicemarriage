
import { Injectable } from '@angular/core';
import { SecureStorage } from './secure-web-storage';
import * as CryptoJS from 'crypto-js';
import {
  HttpInterceptor,
  HttpRequest,
  HttpHandler,
  HttpEvent
} from '@angular/common/http';
import { Observable } from 'rxjs';
import { PageLoadingService, PB_ESSENTIAL } from '../services/page-loading.service';
var SECRET_KEY = '1E99412323A4ED2WAYWALASECRET_KEY';
/** Created on first use, not at import time (keeps this file safe where there is no localStorage). */
let secureCryptoStorage: any = null;
function authStorage(): any {
  return (secureCryptoStorage ??= new SecureStorage(localStorage, {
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
  }));
}
@Injectable()
export class AuthorizationInterceptor implements HttpInterceptor {
  constructor(private pageLoading: PageLoadingService) {}

  intercept(
    request: HttpRequest<any>,
    next: HttpHandler
  ): Observable<HttpEvent<any>> {
    const response = this.authorize(request, next);
    // Requests a page marked as essential keep its preloader up until they finish (or show Retry if they fail).
    return request.context.get(PB_ESSENTIAL) ? this.pageLoading.track(response, request.url) : response;
  }

  private authorize(
    request: HttpRequest<any>,
    next: HttpHandler
  ): Observable<HttpEvent<any>> {
    // Get the token from wherever you have stored it
    // const token = localStorage.getItem('authToken'); // You can store token in local storage for this example
    // A password-reset request carries its own one-time token; a signed-in session must not replace it.
    if (request.url.includes('reset_password')) return next.handle(request);
    try {
     
      var loginInfo = authStorage().getItem('authInfo');
      if (loginInfo) {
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
      return next.handle(request);
    }

    // If no token, proceed with the original request
    // return next.handle(request);
  }
}
