import { Component, OnInit } from '@angular/core';
import { ApiParameterScript } from 'src/app/script/api-parameter';
import { FormBuilder, FormGroup, Validators } from '@angular/forms';
import Swal from 'sweetalert2';
import { ApiService } from 'src/app/services/api.service';
import * as moment from 'moment';
import { drawCaptcha } from 'src/app/shared/captcha.util';


@Component({
  selector: 'app-contact-us',
  templateUrl: './contact-us.component.html',
  styleUrls: ['./contact-us.component.scss'],
})
export class ContactUsComponent implements OnInit {
  contactForm: FormGroup;
  contactUsData: any;
  imageElement: any;
  capcha: any;
  constructor(
    private ApiParameter: ApiParameterScript,
    private fb: FormBuilder,
    private ApiService: ApiService
  ) {}

  ngOnInit(): void {
    this.contactForm = this.fb.group({
      name: ['', Validators.required],
      email: ['', [Validators.required, Validators.email]],
      country_code: ['+91'],
      phone: [
        '',
        [
          Validators.required,
          Validators.minLength(7),
          Validators.maxLength(13),
        ],
      ],
      subject: ['', Validators.required],
      description: ['', Validators.required],
      code_captcha: ['', Validators.required],
    });
    this.renderCaptcha();
    this.ApiParameter.unsecuredFatchquary('country', { projection: ['*'] }, true, 5 * 60 * 1000).subscribe((res: any) => {
      if (res?.success && Array.isArray(res['data'])) {
        this.countries = res['data'].map((c: any) => ({ name: c.name, code: '+' + String(c.phonecode).replace(/^\+/, '') }));
      }
    });
    this.ApiParameter.unsecuredFatchquary('contactus', { projection: ['*'] }).subscribe(
      (res: any) => {

        if (res.success) {
          this.contactUsData = res['data']?.[0]?.contact_us_content;

        }
      }
    );
  }
  // ngAfterViewInit() {
  //   this.convertTextToImage(); // Call convertTextToImage() after the page loads
  // }
  generateRandomString(length: number): string {
    const characters =
      'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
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
    this.generateRandomString(6);
    this.imageElement = drawCaptcha(this.capcha);
  }
  generateRandomStringForToken(length: number): string {
    const characters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    let result = '';
    for (let i = 0; i < length; i++) {
      result += characters.charAt(Math.floor(Math.random() * characters.length));
    }
    return result;
  }

  generateRandomDigits(length: number): string {
    let result = '';
    for (let i = 0; i < length; i++) {
      result += Math.floor(Math.random() * 10).toString();
    }
    return result;
  }

  submitted = false;
  submitting = false;
  captchaError = false;
  countries: { name: string; code: string }[] = [];

  private buildForm() {
    this.contactForm = this.fb.group({
      name: ['', Validators.required],
      email: ['', [Validators.required, Validators.email]],
      country_code: ['+91'],
      phone: ['', [Validators.required, Validators.minLength(7), Validators.maxLength(13)]],
      subject: ['', Validators.required],
      description: ['', Validators.required],
      code_captcha: ['', Validators.required],
    });
  }

  showError(name: string): boolean {
    const c = this.contactForm.get(name);
    return !!c && c.invalid && (c.touched || this.submitted);
  }

  submitFb() {
    if (this.submitting) return;
    this.submitted = true;
    this.captchaError = false;
    if (this.contactForm.invalid) {
      this.contactForm.markAllAsTouched();
      return;
    }
    if (this.capcha != this.contactForm.value.code_captcha) {
      this.captchaError = true;
      this.contactForm.patchValue({ code_captcha: '' });
      this.renderCaptcha();
      return;
    }
    let api = {
      Name: this.contactForm.value.name,
      Email: this.contactForm.value.email,
      Contac_No: this.contactForm.value.country_code + this.contactForm.value.phone,
      Subject: this.contactForm.value.subject,
      Feedback: this.contactForm.value.description,
      ticket_no: 'CM' + this.generateRandomStringForToken(4) + this.generateRandomDigits(4),
      created_At: moment().format('YYYY-MM-DD HH:mm:ss'),
    };
    this.submitting = true;
    this.ApiService.feedback(api).subscribe(
      (res: any) => {
        this.submitting = false;
        if (res.success) {
          Swal.fire({
            icon: 'success',
            title: 'Message sent',
            text: 'Thank you! Our team will contact you shortly.',
          }).then(() => {
            this.buildForm();
            this.submitted = false;
            this.renderCaptcha();
          });
        } else {
          Swal.fire('Not sent', res.message || 'Please try again.', 'error');
          this.renderCaptcha();
        }
      },
      () => {
        this.submitting = false;
        Swal.fire('Not sent', 'We could not send your message. Please try again.', 'error');
        this.renderCaptcha();
      }
    );
  }
}
