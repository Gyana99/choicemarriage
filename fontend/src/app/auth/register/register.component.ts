import { BrandingService } from 'src/app/services/branding.service';
import { Component, OnInit, ViewChild } from '@angular/core';
import { FormGroup, FormBuilder, Validators, NgForm } from '@angular/forms';
import { Router } from '@angular/router';
import { NgbDate } from '@ng-bootstrap/ng-bootstrap';
import { BlockUI, NgBlockUI } from 'ng-block-ui';
import { ToastrService } from 'ngx-toastr';
import { RegisterService } from 'src/app/services/register.service';
import Swal from 'sweetalert2';
import { AuthService } from '../auth.service';
import { HttpClient } from '@angular/common/http';
import * as moment from 'moment';
import { ApiParameterScript } from 'src/app/script/api-parameter';
import { environment } from 'src/environments/environment';

@Component({
  selector: 'app-register',
  templateUrl: './register.component.html',
  styleUrls: ['./register.component.scss'],
})
export class RegisterComponent implements OnInit {
  @BlockUI() blockUI: NgBlockUI;
  // **************************
  date: Date;
  model: NgbDate;
  hide: boolean = true;
  formSubmitted = false;
  form1: FormGroup;
  form2: FormGroup;
  form3: FormGroup;

  profileID: any;
  dayOption: any[];
  months: any = [
    { value: '01', display: 'Jan' },
    { value: '02', display: 'Feb' },
    { value: '03', display: 'Mar' },
    { value: '04', display: 'Apr' },
    { value: '05', display: 'May' },
    { value: '06', display: 'Jun' },
    { value: '07', display: 'Jul' },
    { value: '08', display: 'Aug' },
    { value: '09', display: 'Sep' },
    { value: '10', display: 'Oct' },
    { value: '11', display: 'Nov' },
    { value: '12', display: 'Dec' },
  ];
  Frofilefor: any = [
    { name: 'Myself' },
    { name: 'Son' },
    { name: 'Daughter' },
    { name: 'Brother' },
    { name: 'Sister' },
    { name: 'Relative' },
    { name: 'Friend' },
  ];
  maritalOptions: any = [
    { name: 'Unmarried', value: 'Single' },
    { name: 'Divorced', value: 'Divorced' },
    { name: 'Widowed', value: 'Widowed' },
    { name: 'Separated', value: 'Separated' },
  ];
  year: any[] = Array.from({ length: 101 }, (_, index) => 1950 + index);

  countryCodes: any[] = [];
  mothertonguename: any = [];
  religionname: any = [];
  castnname: any = [];
  subcastnname: any = [];
  defultcountrycode: any = '91';
  defultcountrycodew: any = '91';
  @ViewChild('registerFormData', { static: true }) registerFormData: NgForm;
  childshowvar: boolean = false;
  termsChecked: boolean = false;

  // ---- Multi-step registration (UI only; API payload unchanged) ----
  readonly steps = ['Account', 'Personal', 'Community'];
  step = 0;
  submitting = false;
  showLoginLink = true;
  password = '';
  confirmPassword = '';
  whatsappNumber = '';
  sameAsMobile = false;
  readonly childOptions = ['0', '1', '2', '3', '4', '5', '6', '7'];
  /** Dial-code select: list shows "+91 India", the closed field shows "+91". */
  readonly codeLabel = (c: any) => `+${c.dial_code} ${c.name}`;
  readonly codeDisplay = (c: any) => `+${c.dial_code}`;
  /** Controls validated before leaving each step. */
  readonly stepFields: string[][] = [
    ['fname', 'lname', 'countryId', 'phone', 'countryIdw', 'WhatsApp', 'email', 'password', 'confirmPassword'],
    ['gender', 'profileType', 'day', 'month', 'year', 'usermaritalstatus', 'userchildstates', 'user_mother_toungh'],
    ['religionId', 'casteId', 'SubCaste'],
  ];

  /** Birth years for 18+ applicants only (newest first). */
  get yearOptions(): number[] {
    const max = new Date().getFullYear() - 18;
    return this.year.filter((y: number) => y <= max).sort((a: number, b: number) => b - a);
  }

  get passwordsMatch(): boolean {
    return !this.confirmPassword || this.password === this.confirmPassword;
  }

  get strength(): number {
    const p = this.password || '';
    if (!p) return 0;
    let score = 0;
    if (p.length >= 6) score++;
    if (p.length >= 10) score++;
    if (/[A-Z]/.test(p) && /[a-z]/.test(p)) score++;
    if (/\d/.test(p) && /[^A-Za-z0-9]/.test(p)) score++;
    return Math.max(1, score);
  }

  get strengthLabel(): string {
    return ['', 'Weak', 'Fair', 'Good', 'Strong'][this.strength];
  }

  get dobUnderage(): boolean {
    const f = this.registerFormData?.value;
    if (!f?.day || !f?.month || !f?.year) return false;
    const dob = new Date(`${f.year}-${f.month}-${f.day}`);
    const t = new Date();
    return dob >= new Date(t.getFullYear() - 18, t.getMonth(), t.getDate());
  }

  isStepValid(form: NgForm, index: number): boolean {
    const invalid = this.stepFields[index].some((name) => form.controls[name]?.invalid);
    if (index === 0 && !this.passwordsMatch) return false;
    if (index === 1 && this.dobUnderage) return false;
    return !invalid;
  }

  markStepTouched(form: NgForm, index: number) {
    this.stepFields[index].forEach((name) => form.controls[name]?.markAsTouched());
  }

  nextStep(form: NgForm) {
    this.markStepTouched(form, this.step);
    if (!this.isStepValid(form, this.step)) {
      setTimeout(() => (document.querySelector('.pb-register fieldset:not([hidden]) .pb-error') as HTMLElement | null)?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
      return;
    }
    this.step = Math.min(this.step + 1, this.steps.length - 1);
    this.scrollToForm();
  }

  prevStep() {
    this.step = Math.max(this.step - 1, 0);
    this.scrollToForm();
  }

  /** Enter advances a step instead of submitting the whole form early. */
  onEnter(event: Event, form: NgForm) {
    const target = event.target as HTMLElement;
    if (target?.tagName === 'BUTTON' || target?.tagName === 'TEXTAREA') return;
    if (this.step < this.steps.length - 1) {
      event.preventDefault();
      this.nextStep(form);
    }
  }

  scrollToForm() {
    setTimeout(() => {
      const el = document.querySelector('.pb-register') as HTMLElement | null;
      if (el && el.getBoundingClientRect().top < 0) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      (el?.querySelector('fieldset:not([hidden]) input:not([type=checkbox]):not([type=radio]), fieldset:not([hidden]) select, fieldset:not([hidden]) .pb-select__trigger') as HTMLElement | null)?.focus({ preventScroll: true });
    }, 30);
  }

  syncWhatsapp(phone: string) {
    if (this.sameAsMobile) this.whatsappNumber = phone;
  }

  toggleSameAsMobile(event: Event) {
    this.sameAsMobile = (event.target as HTMLInputElement).checked;
    if (this.sameAsMobile) {
      this.whatsappNumber = this.registerFormData?.value?.phone || '';
      this.defultcountrycodew = this.defultcountrycode;
    }
  }

  onCasteChange(caste: string) {
    this.subcastnname = [];
    this.registerFormData?.controls['SubCaste']?.setValue('');
    if (caste) this.subCastFilter(caste);
  }
  constructor(
    private formBuilder: FormBuilder,
    private registerServices: RegisterService,
    private alert: ToastrService,
    private router: Router,
    private auth: AuthService,
    private http: HttpClient,
    private ApiParameterScript: ApiParameterScript,
    private branding: BrandingService
  ) {
    this.form1 = this.formBuilder.group({
      profileType: ['', Validators.required],
      gender: ['', [Validators.required]],
    });
    this.form2 = this.formBuilder.group({
      fname: ['', [Validators.required, Validators.pattern(/^[A-Za-z\s]+$/)]],
      lname: ['', [Validators.required, Validators.pattern(/^[A-Za-z\s]+$/)]],
      day: ['', [Validators.required, Validators.min(1), Validators.max(31)]],
      month: ['', [Validators.required, Validators.min(1), Validators.max(12)]],
      year: [
        '',
        [Validators.required, Validators.min(1900), Validators.max(2100)],
      ],
      // dob: ['', [Validators.required]],
    });
    this.form3 = this.formBuilder.group({
      email: ['', [Validators.required, Validators.email]],
      phone: [
        '',
        [Validators.required, Validators.pattern(/^(?:\+?91)?[7869]\d{9}$/)],
      ],
      password: ['', [Validators.required, Validators.minLength(4)]],
    });
  }

  ngOnInit(): void {
    this.showLoginLink = this.router.url.startsWith('/auth');
    this.termsChecked = false;
    this.dayOption = Array.from({ length: 31 }, (_, i) =>
      (i + 1).toString().padStart(2, '0')
    );
    setTimeout(() => {
      this.activeFormTab('form1');
      this.blockUI.stop();
    }, 500);
    // ,"whereConditions": { "status": 1 }
    this.ApiParameterScript.unsecuredFatchquary(
      'country',
      {
        projection: ['*'],
      },
      true,
      5 * 60 * 1000
    ).subscribe((res: any) => {
      if (res.success && res['data'].length > 0) {
        this.countryCodes = res['data'].map((item: any) => {
          return { name: item.name, dial_code: item.phonecode };
        });
      }
    });
    // this.http.get('/assets/json/CountryCodes.json').subscribe((res: any) => {
    //   this.countryCodes = res
    // })
    this.motherTongue();
    this.religion();
    this.Caste();

    // this.registerFormData.setValue({"countryId":'India'})
    // this.registerFormData.form.patchValue({ countryId: "91" });
  }
  profilechange(data: any) {
    if (data == 'Female') {
      this.Frofilefor = [
        { name: 'Myself' },
        { name: 'Daughter' },
        { name: 'Sister' },
        { name: 'Relative' },
        { name: 'Friend' },
      ];
    } else if (data == 'Male') {
      this.Frofilefor = [
        { name: 'Myself' },
        { name: 'Son' },
        { name: 'Brother' },
        { name: 'Relative' },
        { name: 'Friend' },
      ];
    }
  }

  back() {
    var getactiveForm = document.querySelector('.active-step');
    var activeFormArrayList = [
      {
        index: 1,
        name: 'form1',
        active: getactiveForm?.classList.contains('form1'),
      },
      {
        index: 2,
        name: 'form2',
        active: getactiveForm?.classList.contains('form2'),
      },
      {
        index: 3,
        name: 'form3',
        active: getactiveForm?.classList.contains('form3'),
      },
    ];


    activeFormArrayList.forEach((e1: any) => {
      if (e1.active && e1.name !== 'form1') {
        var deactiveForm = document.querySelector('.' + e1.name);
        var activeForm = document.querySelector('.form' + (e1.index - 1));
        deactiveForm?.classList.remove('active-step');
        activeForm?.classList.add('active-step');
      }
    });
  }

  activeFormTab(name: any) {
    var form = document.querySelector('.' + name);
    form?.classList.add('active-step');
  }

  continue() {
    var form1 = document.querySelector('.form1');
    form1?.classList.remove('active-step');
    this.activeFormTab('form2');
  }

  signup() {
    this.blockUI.start('Setup Account...');
    var apiData = {
      profileType: this.form1.value.profileType,
      gender: this.form1.value.gender,
      fname: this.form2.value.fname,
      lname: this.form2.value.lname,
      dob: `${this.form2.value.year}-${this.form2.value.month}-${this.form2.value.day}`,
      email: this.form3.value.email,
      phone: `${this.form3.value.phone}`,
      password: this.form3.value.password,
      user_mother_toungh: this.form3.value.user_mother_toungh,
      url: environment.filePath + 'login',
      // "profileID":this.profileID
    };

    this.registerServices.setupuserAuthAccount(apiData).subscribe(
      (res: any) => {
        this.blockUI.stop();
        if (res.success) {
          Swal.fire('Success!', res.message, 'success').then(() => {
            var credential = {
              userID: this.form3.value.email,
              password: this.form3.value.password,
            };

            this.blockUI.start('Please Wait');
            this.auth.signIn(credential).subscribe((authRes: any) => {
              this.blockUI.stop();
              authRes = JSON.parse(atob(authRes.id));
              if (authRes.status) {
                this.auth.authentication(
                  authRes.profile_id,
                  authRes.profile_name,
                  authRes.profile_email,
                  true,
                  'LOGIN_USER',
                  authRes.token,
                  authRes.exp
                );
                this.router.navigateByUrl('/');
              } else {
                this.alert.error(res.message);
              }
            });
          });
        } else {
          this.alert.error(res.message, 'Information');
        }
      },
      (err: any) => {
        this.blockUI.stop();
        this.alert.error(err.message, 'OPS!');
      }
    );
  }

  setProfile() {
    var dob = `${this.form2.value.year}-${this.form2.value.month}-${this.form2.value.day}`;

    const inputDate = new Date(dob);
    const currentDate = new Date();
    const minDate = new Date(
      currentDate.getFullYear() - 18,
      currentDate.getMonth(),
      currentDate.getDate()
    );

    if (inputDate >= minDate) {
      Swal.fire('Warning', 'Please Enter DOB Greater Than 18', 'warning');
    } else {
      var form1 = document.querySelector('.form2');
      form1?.classList.remove('active-step');
      this.activeFormTab('form3');
    }

    // var apiData = {
    //   "fname": this.form3.value.fname,
    //   "lname": this.form3.value.lname,
    //   "dob": moment(this.form3.value.dob).format('YYYY-MM-DD'),
    //   "profileID":this.profileID
    // }
    // this.blockUI.start("Please Wait...")
    // this.registerServices.setProfile(apiData).subscribe((res:any)=>{

    //   this.blockUI.stop();
    //   if(res.success){

    //     Swal.fire('Success!',res.message,'success').then(()=>{

    //       var credential={
    //         userID: this.form2.value.email,
    //         password: this.form2.value.password
    //       }

    //       this.blockUI.start('Please Wait')
    //       this.auth.signIn(credential).subscribe((authRes:any)=>{
    //         this.blockUI.stop()
    //         if (authRes.status) {
    //           // this.alert.success(res.message, "Done");
    //           // localStorage.setItem('loginiinfo', JSON.stringify(res))
    //           var expiration_date = new Date(new Date().getTime() + 86400 * 1000).toString();
    //           this.auth.authentication(authRes.profile_id, authRes.profile_name, authRes.profile_email, true, "LOGIN_USER", expiration_date);
    //           location.reload()
    //         } else {
    //           this.alert.error(res.message);
    //         }
    //       })
    //       this.activeModal.close();
    //     })
    //   }else{
    //     Swal.fire('OPS!',res.message,'error')
    //   }

    // })
  }
  validateDoB(formData: any) {
    var dob = `${formData.value.year}-${formData.value.month}-${formData.value.day}`;

    const inputDate = new Date(dob);
    const currentDate = new Date();
    const minDate = new Date(
      currentDate.getFullYear() - 18,
      currentDate.getMonth(),
      currentDate.getDate()
    );

    if (inputDate >= minDate) {
      Swal.fire('Warning', 'Please Enter DOB Greater Than 18', 'warning');
      return false;
    } else {
      return true;
    }
  }
  showchildpart(data: any) {
    let takendata = data.target.value;
    let mstaus = ['Married', 'Divorced', 'Widowed', 'Separated'];
    if (mstaus.includes(takendata)) {
      this.childshowvar = true;
    } else {
      this.childshowvar = false;
    }
  }

  onSubmit(formData: any) {
    if (this.submitting) return; // prevent duplicate submissions
    this.formSubmitted = true;
    var apiData = {
      profileType: formData.value.profileType,
      gender: formData.value.gender,
      fname: formData.value.fname,
      lname: formData.value.lname,
      dob: `${formData.value.year}-${formData.value.month}-${formData.value.day}`,
      email: formData.value.email,
      phone: `${formData.value.phone}`,
      password: formData.value.password,
      user_mother_toungh: formData.value.user_mother_toungh,
      user_marital_status: formData.value.usermaritalstatus,
      user_religion: formData.value.religionId,
      user_caste: formData.value.casteId,
      user_subcaste: formData.value.SubCaste,
      url: environment.filePath + 'login',
      ccode: this.defultcountrycode,
      wccode: this.defultcountrycodew,
      wno: formData.value.WhatsApp,
      userchild: formData.value.userchildstates,
    };

    // Send the user back to the first step that still has a problem.
    const firstBadStep = this.stepFields.findIndex((_, i) => !this.isStepValid(formData, i));
    if (firstBadStep !== -1) {
      this.step = firstBadStep;
      this.markStepTouched(formData, firstBadStep);
      this.scrollToForm();
      return;
    }
    if (!this.termsChecked) {
      this.alert.error('Please accept the Terms and Conditions', 'Error');
      return;
    }

    this.submitting = true;
    this.blockUI.start('Setting up your account...');
    this.registerServices.setupuserAuthAccount(apiData).subscribe(
      (res: any) => {
        this.blockUI.stop();
        if (res.success) {
          Swal.fire(this.branding.format('Welcome to {brand}!'), res.message, 'success').then(() => {
            var credential = {
              userID: formData.value.email,
              password: formData.value.password,
              login_date_time: moment().toISOString(),
            };
            this.blockUI.start('Signing you in...');
            this.auth.signIn(credential).subscribe(
              (authRes: any) => {
                this.blockUI.stop();
                if (authRes.status) {
                  this.auth.authentication(
                    authRes.profile_id,
                    authRes.profile_name,
                    authRes.profile_email,
                    true,
                    'LOGIN_USER',
                    authRes.token,
                    authRes.exp
                  );
                  location.href = '/';
                } else {
                  this.submitting = false;
                  this.alert.error(authRes.message || res.message);
                }
              },
              () => {
                this.blockUI.stop();
                this.submitting = false;
                this.alert.error('Account created. Please sign in to continue.', 'Sign in');
              }
            );
          });
        } else {
          this.submitting = false;
          this.alert.error(res.message, 'Information');
        }
      },
      (err: any) => {
        this.submitting = false;
        this.blockUI.stop();
        this.alert.error(err.message || 'Unable to register right now. Please try again.', 'Error');
      }
    );
  }
  change(data: any) {
    if (data.checked) {
      this.termsChecked = true;
    } else {
      this.termsChecked = false;
    }
  }

  motherTongue() {
    this.ApiParameterScript.unsecuredFatchquary(
      'mother_tongue',
      {
        projection: ['*'],
        whereConditions: { status: 1 },
      },
      true,
      5 * 60 * 1000
    ).subscribe((res: any) => {
      if (res.success && res['data'].length > 0) {
        this.mothertonguename = res['data'].map((item: any) => {
          return { name: item.mother_tongue_name };
        });
      }
    });
  }
  religion() {
    this.ApiParameterScript.unsecuredFatchquary(
      'religion',
      {
        projection: ['*'],
        whereConditions: { status: 1 },
      },
      true,
      5 * 60 * 1000
    ).subscribe((res: any) => {
      if (res.success && res['data'].length > 0) {
        this.religionname = res['data'].map((item: any) => {
          return { name: item.religion_name };
        });
      }
    });
  }
  Caste() {
    this.ApiParameterScript.unsecuredFatchquary(
      'cast_table',
      {
        projection: ['*'],
        whereConditions: { status: 1 },
      },
      true,
      5 * 60 * 1000
    ).subscribe((res: any) => {
      if (res.success && res['data'].length > 0) {
        this.castnname = res['data'].map((item: any) => {
          return { name: item.cast_name };
        });
      }
    });
  }
  subCastFilter(data: any) {
    this.ApiParameterScript.unsecuredFatchquary(
      'sub_cast',
      {
        projection: ['*'],
        whereConditions: { status: 1, cast_name: data },
      },
      true,
      5 * 60 * 1000
    ).subscribe((res: any) => {
      if (res.success && res['data'].length > 0) {
        this.subcastnname = res['data'].map((item: any) => {
          return { name: item.sub_cast_name };
        });
      }
    });
  }
}
