import { Component, OnInit } from '@angular/core';
import { FormGroup, FormControl, Validators } from '@angular/forms';
import { BlockUI, NgBlockUI } from 'ng-block-ui';
import { AuthService } from '../auth.service';
import { Router, ActivatedRoute } from '@angular/router';
import { ToastrService } from 'ngx-toastr';

import { PlanService } from 'src/app/services/plan.service';

import { SecureStorage } from '../../utils/secure-web-storage';
import * as CryptoJS from 'crypto-js';
import * as moment from 'moment';
import { ApiService } from 'src/app/services/api.service';
import Swal from 'sweetalert2';
import { ApiParameterScript } from 'src/app/script/api-parameter';
import { drawCaptcha, randomCaptchaCode } from 'src/app/shared/captcha.util';
import { pbLogger } from 'src/app/services/logger';
var SECRET_KEY = '1E99412323A4ED2WAYWALASECRET_KEY';

var secureCryptoStorage = new SecureStorage(localStorage, {
  hash: function hash(key: any) {
    // key = CryptoJS.SHA256(key, SECRET_KEY);
    key = CryptoJS.SHA256(key, [SECRET_KEY]);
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
  },
});

@Component({
  selector: 'app-login',
  templateUrl: './login.component.html',
  styleUrls: ['./login.component.scss'],
})
export class LoginComponent implements OnInit {
  @BlockUI() blockUI: NgBlockUI;
  // **************************
  hide: boolean = true;
  focus: any;
  focus1: any;
  capcha: string = '';
  loginForm = new FormGroup({
    userID: <any>new FormControl('', [Validators.required]),
    password: <any>new FormControl('', [Validators.required]),
    capcha: <any>new FormControl('', [Validators.required]),
  });
  redirectUrl: any;

  imageElement: string;
  submitted = false;
  submitting = false;
  captchaError = false;
  /** Hidden inside the home page panel, where Register is a sibling tab. */
  showRegisterLink = true;

  constructor(
    private auth: AuthService,
    private router: Router,
    private activeRouter: ActivatedRoute,
    private alert: ToastrService,
    private ApiParameterScript:ApiParameterScript
  ) {}
  SECRET_KEY: any = '1E99412323A4ED2WAYWALASECRET_KEY';
  ngOnInit(): void {
    this.renderCaptcha();
    this.showRegisterLink = this.router.url.startsWith('/auth');
    this.redirectUrl =
      this.activeRouter.snapshot.queryParamMap.get('redirectUrl') || '/';
  }

  showError(name: string): boolean {
    const c = this.loginForm.get(name);
    return !!c && c.invalid && (c.touched || this.submitted);
  }

  private resetCaptcha() {
    this.loginForm.patchValue({ capcha: '' });
    this.loginForm.get('capcha')?.markAsUntouched();
    this.renderCaptcha();
  }

  login() {
    if (this.submitting) return; // prevent duplicate submissions
    this.submitted = true;
    this.captchaError = false;

    if (this.loginForm.valid) {
      if (this.loginForm.value.capcha == this.capcha) {
        this.submitting = true;
        var loginData: any = this.loginForm.value;
        loginData['login_date_time'] = moment().toISOString();
        this.auth.signIn(loginData).subscribe(
          (authRes: any) => {
            this.submitting = false;
            localStorage.setItem('id',this.loginForm.value.userID)
            if (authRes.status) {
              var localTime: any = moment().format('YYYY-MM-DD HH:mm:ss');
              this.auth.authentication(
                authRes.profile_id,
                authRes.profile_name,
                authRes.profile_email,
                true,
                'LOGIN_USER',
                authRes.token,
                authRes.exp
              );
              let logindata = {
                "data": {
                  'user_id': authRes.id,
                  'login_date_time': localTime,
                  'current_login_states': 1
                }
              }
              // Activity logging is best-effort: never let it break sign-in.
              this.ApiParameterScript.savedata('login_activity', logindata).subscribe({
                next: () => {},
                error: (e: any) => pbLogger.warn('login_activity not saved', e?.status),
              });
            } else {
              this.blockUI.stop();
              this.alert.error(authRes.message);
              this.resetCaptcha();
            }
          },
          (err: any) => {
            this.submitting = false;
            this.blockUI.stop();
            this.alert.error('Unable to sign in right now. Please try again.', 'Error');
            this.resetCaptcha();
          }
        );
      } else {
        this.blockUI.stop();
        this.captchaError = true;
        this.resetCaptcha();
      }
    } else {
      this.blockUI.stop();
      this.loginForm.markAllAsTouched();
      if (this.loginForm.get('capcha')?.valid) this.resetCaptcha();
    }
  }

  generateRandomString(length: number): string {
    const characters = '0123456789';
    let result = '';
    for (let i = 0; i < length; i++) {
      result += characters.charAt(
        Math.floor(Math.random() * characters.length)
      );
    }
    this.capcha = result;
    return result;
  }

  renderCaptcha(): void {
    this.capcha = randomCaptchaCode(6);
    this.imageElement = drawCaptcha(this.capcha);
  }

  showemailpopef() {
    Swal.fire({
      html: `
        <p style="color: red;">phone number, email, or user ID:</p>
        <input type="text" id="swal-input1" class="swal2-input" placeholder="Enter here" />
      `,
      showCancelButton: true,
      confirmButtonText: 'Submit',
      allowOutsideClick: false,
      preConfirm: () => {
        const inputElement:any = document.getElementById('swal-input1');
        if (inputElement) {
          const inputValue = inputElement.value;
          if (!inputValue.trim()) {
            Swal.showValidationMessage('You need to enter something!');
          }
          return { inputValue: inputValue.trim() };
        } else {
          Swal.showValidationMessage('Input field not found!');
          return { inputValue: null };
        }
      }
    }).then((result:any) => {
      if (result.isConfirmed) {
        const inputValue = result.value.inputValue;
        Swal.fire(`You entered: ${inputValue}`);
      }
    });
  }
}
