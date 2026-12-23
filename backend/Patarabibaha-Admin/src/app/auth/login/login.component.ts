import { Component, OnInit } from '@angular/core';
import { FormGroup, FormControl, Validators } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { Title, Meta } from '@angular/platform-browser';
import { BlockUI, NgBlockUI } from 'ng-block-ui';
import { AuthService } from '../auth.service';
import { BrandingService } from 'src/app/services/branding.service';
import { LogoService } from 'src/app/services/logo.service';
import { ToastrService } from 'ngx-toastr';
import { environment } from 'src/environments/environment';
import { MenuPermissionService } from 'src/app/services/menu-permission.service';
@Component({
  selector: 'app-login',
  templateUrl: './login.component.html',
  styleUrls: ['./login.component.scss']
})
export class LoginComponent implements OnInit {

  @BlockUI() blockUI: NgBlockUI;

  fontendUrl = environment.fontendUrl
  // **************************
  redirectUrl: any = ''
  // Validators.pattern("^W-([A-Z]{5,5})([@_])([0-9]{3,5})$")
  loginForm = new FormGroup({
    userID: new FormControl('', [Validators.required]),
    password: new FormControl('', [Validators.required]),
    checkme: new FormControl('', [])
  });
  constructor(
    private activeroute: ActivatedRoute,
    private Title: Title,
    private _auth: AuthService,
    private _router: Router,
    private alert: ToastrService,
    private menuPermission: MenuPermissionService,
    public logo: LogoService,
    private branding: BrandingService
  ) { }

  ngOnInit(): void {
    // this.blockUI.start('Please Wait...')
    this.branding.setPageTitle('Sign in')
    // console.log(this.activeroute.snapshot.queryParamMap.get('redirectUrl'));
    // Only a page of this panel: "//site" or "javascript:" from a crafted link is ignored.
    const target = this.activeroute.snapshot.queryParamMap.get('redirectUrl') || '/'
    this.redirectUrl = /^\/(?![\/\\])/.test(target) ? target : '/'
  }

  login() {

    // console.log(this.loginForm.value);
    if (this.loginForm.invalid) {
      this.loginForm.markAllAsTouched();
      this.alert.error('Please enter your User ID and password')
      return
    }
    this.blockUI.start('Please Wait');
    if (this.loginForm.valid) {

      var apiData = {
        "userId": this.loginForm.value.userID,
        "password": this.loginForm.value.password
      }
      this._auth.signIn(apiData).subscribe(

        (res: any) => {

          this.blockUI.stop()
          // this.loader.stop();
          // console.log(res);
          // // console.log(res);
          if (res.success) {


            this._auth.authentication(res.id, res.name, res.email, true, res.role, res.token, res.exp);

            this.alert.success("Login Successfull")
            // this.messageService.add({ severity: 'success', summary: 'Success', detail: 'Login Successfull' })
            this.menuPermission.getMenu(true).subscribe(() => {
              location.href = this.redirectUrl
            })
            // this._router.navigateByUrl(this.redirectUrl)
          } else {
            this.alert.error(res.message)
            // this.messageService.add({ severity: 'error', summary: 'error', detail: res.message })
          }

        },
        (err: any) => {


          this.blockUI.stop()
          if (err.status === 0) {
            this.alert.error('Cannot reach the server. Please try again.')
          } else if (err.status === 401) {
            this.alert.error('Invalid User ID or password')
          } else {
            this.alert.error(err.error?.message || 'Login failed. Please try again.')
          }


        })



    }
  }

}
