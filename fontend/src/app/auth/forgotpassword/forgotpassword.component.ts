import { Component, OnInit } from '@angular/core';
import { FormGroup, FormControl, Validators } from '@angular/forms';
import { BlockUI, NgBlockUI } from 'ng-block-ui';
import { ToastrService } from 'ngx-toastr';
import { AuthService } from '../auth.service';
import { AppService } from 'src/app/services/app.service';
import Swal from 'sweetalert2';
import { drawCaptcha, randomCaptchaCode } from 'src/app/shared/captcha.util';

@Component({
  selector: 'app-forgotpassword',
  templateUrl: './forgotpassword.component.html',
  styleUrls: ['./forgotpassword.component.scss']
})
export class ForgotpasswordComponent implements OnInit {
  @BlockUI() blockUI: NgBlockUI;
  // **************************
  imageElement: string;
  capcha: string = '';
  constructor(private alert: ToastrService,private auth:AuthService,private app:AppService) { }

  generateResetLinkForm = new FormGroup({
    userID: <any>new FormControl('', [Validators.required]),
    capcha: <any>new FormControl('', [Validators.required]),
    application_url:<any>new FormControl(this.app.application_url, [Validators.required]),
  });
  ngOnInit(): void {

    this.renderCaptcha()
  }
  email: string = '';
  submitForm() {
    // Logic to generate reset link using the provided email
    const resetLink = `https://yourwebsite.com/reset-password?email=${this.email}`;
 // Just for demonstration, you'll redirect user to this link
    // Redirect user to resetLink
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

  generatedResetLink() {

    if (this.generateResetLinkForm.valid) {
      if (this.generateResetLinkForm.value.capcha == this.capcha) {

        this.blockUI.start("Please Wait..")
        this.auth.generateResetlink(this.generateResetLinkForm.value).subscribe((res:any)=>{
          this.blockUI.stop()
          if(res.success){
            Swal.fire('Success',res.message,'success').then((i:any)=>{
              this.generateResetLinkForm.reset({ application_url: this.app.application_url })
              this.renderCaptcha()
            })
          }else{
            Swal.fire('Error',res.message,'error').then((i:any)=>{
              // this.generateResetLinkForm.reset()
            })
          }

        },(error:any)=>{
          this.blockUI.stop()
          this.alert.error('Somethings Went Wroung', 'Error')
        })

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
