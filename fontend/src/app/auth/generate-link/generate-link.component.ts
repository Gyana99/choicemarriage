import { Component, OnInit } from '@angular/core';
import { FormGroup, FormControl, Validators } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { AuthService } from '../auth.service';
import { BlockUI, NgBlockUI } from 'ng-block-ui';
import Swal from 'sweetalert2';
import { ToastrService } from 'ngx-toastr';
import { AppService } from 'src/app/services/app.service';
import { drawCaptcha, randomCaptchaCode } from 'src/app/shared/captcha.util';

@Component({
  selector: 'app-generate-link',
  templateUrl: './generate-link.component.html',
  styleUrls: ['./generate-link.component.scss']
})
export class GenerateLinkComponent implements OnInit {
  @BlockUI() blockUI: NgBlockUI;
  // **************************
  hide: boolean = false
  isTokenValid: boolean = true

  autorizationData: any

  imageElement: string;
  capcha: string = '';
  url_token: string = ''
  changePasswordForm = new FormGroup({
    password: <any>new FormControl('', [Validators.required]),
    confrim_password: <any>new FormControl('', [Validators.required]),
    capcha: <any>new FormControl('', [Validators.required]),
  });

  constructor(
    private router: ActivatedRoute,
    private _rout:Router,
    private auth: AuthService,
    private alert: ToastrService,
    private app: AppService
  ) { }

  ngOnInit(): void {

    this.router.params.subscribe((url: any) => {

      if (url.token && url.token != '') {
        this.url_token = url.token
        this.auth.validateResetlink(url.token).subscribe((validateRes: any) => {

          if (validateRes.success) {
            this.autorizationData = validateRes.encryptedAccessData
            this.renderCaptcha()
          }

        }, (e: any) => {
          this.isTokenValid = false
        })
      }

    })


  }
  renderCaptcha(): void {
    this.capcha = randomCaptchaCode(6);
    this.imageElement = drawCaptcha(this.capcha);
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


  changePassword() {
    if (this.changePasswordForm.valid) {
      if (this.changePasswordForm.value.capcha == this.capcha) {


        if (this.changePasswordForm.value.password == this.changePasswordForm.value.confrim_password) {
          this.blockUI.start("Please Wait..")
          this.auth.resetPassword(this.changePasswordForm.value, this.url_token).subscribe((res: any) => {
            this.blockUI.stop()
            if (res.success) {
              Swal.fire('Success', res.message, 'success').then((i: any) => {
                this.changePasswordForm.reset()

                this._rout.navigateByUrl('/')
                // this.ngOnInit()
              })
            } else {
              Swal.fire('Error', res.message, 'error').then((i: any) => {
                // this.generateResetLinkForm.reset()
              })
            }

          }, (error: any) => {
            
            this.blockUI.stop()
            this.alert.error( error['error'].message, 'Error')
          })
        } else {
          this.blockUI.stop()
          this.alert.error('Password Mismatch', 'Error')
          this.renderCaptcha()
        }

      } else {
        this.blockUI.stop()
        this.alert.error('Wrong capcha code', 'Error')
        this.renderCaptcha()
      }
    } else {
      this.blockUI.stop()
      this.alert.error('Enter All Fild', 'Error')
      this.renderCaptcha()
    }
  }
}
