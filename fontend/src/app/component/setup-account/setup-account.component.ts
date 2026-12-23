import {
  AfterViewChecked,
  AfterViewInit,
  Component,
  ElementRef,
  OnDestroy,
  OnInit,
  ViewChild,
  ViewEncapsulation,
} from '@angular/core';
import {
  FormGroup,
  FormControl,
  Validators,
  FormBuilder,
} from '@angular/forms';
import * as moment from 'moment';
import * as _ from 'lodash';
import { ApiParameterScript } from 'src/app/script/api-parameter';
import { AppService } from 'src/app/services/app.service';
import Swal from 'sweetalert2';
import { BlockUI, NgBlockUI } from 'ng-block-ui';
import { Router } from '@angular/router';
import { ConfirmationService } from 'primeng/api';
import { NgbModal } from '@ng-bootstrap/ng-bootstrap';
import { ImageCroperComponent } from 'src/app/shared/image-croper/image-croper.component';
import { ImageCropService } from 'src/app/shared/image-crop/image-crop.service';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { ImageCroppedEvent, ImageTransform, LoadedImage } from 'ngx-image-cropper';
import { Subscription, timeout, of } from 'rxjs';
import { VerificationState } from './verification-status/verification-status.component';
import { DomSanitizer } from '@angular/platform-browser';
import { forkJoin, Observable, Subject } from 'rxjs';
import { catchError, finalize, map, switchMap, takeUntil, tap } from 'rxjs/operators';
import { MatStep, MatStepper } from '@angular/material/stepper';
import { ValidationAlertComponent } from 'src/app/shared/validation-alert/validation-alert.component';
import { ToastrService } from 'ngx-toastr';
import { pbLogger } from 'src/app/services/logger';
import { AuthService } from 'src/app/auth/auth.service';
import { DependentList } from './dependent-list';
import { bindOccupationRules, hidesWorkFields, incomeOptions, incomeValue, isRequired, reapplyOccupationRules } from 'src/app/shared/occupation-rules';
/** Dropdown lists are managed in the admin panel: keep them cached only briefly so admin changes show up. */
const LOOKUP_TTL = 60 * 1000;
/** A request that takes longer than this counts as failed, so the page never waits forever. */
const REQUEST_TIMEOUT = 30 * 1000;

@Component({
  selector: 'app-setup-account',
  templateUrl: './setup-account.component.html',
  styleUrls: ['./setup-account.component.scss'],
  encapsulation: ViewEncapsulation.None,
})
export class SetupAccountComponent implements OnInit, OnDestroy {
  @BlockUI() blockUI: NgBlockUI;
  // **************************
  @ViewChild(MatStepper) stepper!: MatStepper;
  @ViewChild('targetElement') targetElement: ElementRef;
  allowprofileUpdate: boolean = true;
  profile: any;
  email: string = '';
  name: string = '';
  phone: number;
  address: string = '';
  showupload: boolean = false;
  uloadedImageFile: any = [];
  actualUploadedFiles: any[] = [];

  profileCreatedBy: string[] = ['GUEST'];
  genderOptions: string[] = ['Male', 'Female'];
  profileOptions: string[] = [
    'myself',
    'my son',
    'my daughter',
    'my brother',
    'my sister',
    'my friend',
    'my relative',
  ];
  motherTounghOptions: any[] = [];
  maritalOptions: any = [
    { name: 'Single' },
    { name: 'Married' },
    { name: 'Divorced' },
    { name: 'Widowed' },
    { name: 'Separated' },
  ];
  LikeOptions: any = [
    { name: 'Like Tv Serial' },
    { name: 'Like Game' },
    { name: 'Like Book' },
  ];

  mothersac: any = [
    'Govt employee [State]',
    'Govt employee [Central]',
    'Retired Govt employee [State]',
    'Retired Govt employee [Central]',
    'Business Man',
    'Farmer',
    'Private Company Employee',
    'Retired Private Company Employee',
    'Late',
    'Other',
    'House Wife',
  ];
  fathersoc: any = [
    'Govt employee [State]',
    'Govt employee [Central] ',
    'Retired Govt employee [State]',
    'Retired Govt employee [Central]',
    'Business Man',
    'Farmer',
    'Private Company Employee',
    'Retired Private Company Employee',
    'Late',
    'Other',
  ];
  religionOptions: any = [];
  religionCasteOptions: any = [];

  religionSubcasteOptions: any = [];

  aducationalOptions1: any = [];
  aducationalOptions2: any = [];

  ocupationOptions: any = [];

  employeeInOptions: any = [];

  anualIncomeOptions: any = [];

  familytypeOptions: any = [{ name: 'joint' }, { name: 'juclear' }];

  familyvalueOptions: any = [
    { name: 'Orthodox' },
    { name: 'Traditional' },
    { name: 'Moderate' },
    { name: 'Liberal' },
  ];

  familystatusOptions: any = [
    { name: 'reach' },
    { name: 'Affluent' },
    { name: 'middle class' },
    { name: 'upper middle class' },
    { name: 'upper lower class' },
    { name: 'upper class' },
    { name: 'lower class' },
    { name: 'working class' },
    { name: 'single-parent' },
    { name: 'blended' },
    { name: 'divorced' },
    { name: 'widowed' },
  ];

  noofbrothersisterOptins: any = [
    { name: 0 },
    { name: 1 },
    { name: 2 },
    { name: 3 },
    { name: 4 },
    { name: 5 },
    { name: 6 },
    { name: 7 },
  ];

  countryOption: any = [{ name: 'India' }];

  countryFailed = false;
  private readonly destroy$ = new Subject<void>();
  /** "Living in" (also used by the job-location and place-of-birth pickers). */
  readonly liveStates = new DependentList((country, fresh) => this.fetchStates(country, fresh), 'name');
  readonly liveCities = new DependentList((state, fresh) => this.fetchCities(state, fresh), 'city_name');
  /** Permanent address. */
  readonly permanentStates = new DependentList((country, fresh) => this.fetchStates(country, fresh), 'name');
  readonly permanentCities = new DependentList((state, fresh) => this.fetchCities(state, fresh), 'city_name');

  dietOptions: any = [{ name: 'Vegetarian' }, { name: 'Non-Vegetarian' }];
  smokingOptions: any = [
    { name: 'Yes' },
    { name: 'No' },
    { name: 'Occasionally' },
  ];
  drinkOptions: any = [
    { name: 'Yes' },
    { name: 'No' },
    { name: 'Occasionally' },
  ];

  heightOptions: any = [
    { name: 'Below 4ft 6in - 137cm', value: 137 },
    { name: '4ft 6in - 137cm', value: 137 },
    { name: '4ft 7in - 139cm', value: 139 },
    { name: '4ft 8in - 142cm', value: 142 },
    { name: '4ft 9in - 144cm', value: 144 },
    { name: '4ft 10in - 147cm', value: 147 },
    { name: '4ft 11in - 149cm', value: 149 },
    { name: '5ft - 152cm', value: 152 },
    { name: '5ft 1in - 154cm', value: 154 },
    { name: '5ft 2in - 157cm', value: 157 },
    { name: '5ft 3in - 160cm', value: 160 },
    { name: '5ft 4in - 162cm', value: 162 },
    { name: '5ft 5in - 165cm', value: 165 },
    { name: '5ft 6in - 167cm', value: 167 },
    { name: '5ft 7in - 170cm', value: 170 },
    { name: '5ft 8in - 172cm', value: 172 },
    { name: '5ft 9in - 175cm', value: 175 },
    { name: '5ft 10in - 177cm', value: 177 },
    { name: '5ft 11in - 180cm', value: 180 },
    { name: '6ft - 182cm', value: 182 },
    { name: '6ft 1in - 185cm', value: 185 },
    { name: '6ft 2in - 187cm', value: 187 },
    { name: '6ft 3in - 190cm', value: 190 },
    { name: '6ft 4in - 193cm', value: 193 },
    { name: '6ft 5in - 195cm', value: 195 },
    { name: '6ft 6in - 198cm', value: 198 },
    { name: '6ft 7in - 200cm', value: 200 },
    { name: '6ft 8in - 203cm', value: 203 },
    { name: '6ft 9in - 205cm', value: 205 },
    { name: '6ft 10in - 208cm', value: 208 },
    { name: '6ft 11in - 210cm', value: 210 },
    { name: '7ft - 213cm', value: 213 },
    { name: 'Above 7ft - 213cm', value: 213 },
  ];

  weightOptions: any = [
    { name: 20 },
    { name: 21 },
    { name: 22 },
    { name: 23 },
    { name: 24 },
    { name: 25 },
    { name: 26 },
    { name: 27 },
    { name: 28 },
    { name: 29 },
    { name: 30 },
    { name: 31 },
    { name: 32 },
    { name: 33 },
    { name: 34 },
    { name: 35 },
    { name: 36 },
    { name: 37 },
    { name: 38 },
    { name: 39 },
    { name: 40 },
    { name: 41 },
    { name: 42 },
    { name: 43 },
    { name: 44 },
    { name: 45 },
    { name: 46 },
    { name: 47 },
    { name: 48 },
    { name: 49 },
    { name: 50 },
    { name: 51 },
    { name: 52 },
    { name: 53 },
    { name: 54 },
    { name: 55 },
    { name: 56 },
    { name: 57 },
    { name: 58 },
    { name: 59 },
    { name: 60 },
    { name: 61 },
    { name: 62 },
    { name: 63 },
    { name: 64 },
    { name: 65 },
    { name: 66 },
    { name: 67 },
    { name: 68 },
    { name: 69 },
    { name: 70 },
    { name: 71 },
    { name: 72 },
    { name: 73 },
    { name: 74 },
    { name: 75 },
    { name: 76 },
    { name: 77 },
    { name: 78 },
    { name: 79 },
    { name: 80 },
    { name: 81 },
    { name: 82 },
    { name: 83 },
    { name: 84 },
    { name: 85 },
    { name: 86 },
    { name: 87 },
    { name: 88 },
    { name: 89 },
    { name: 90 },
    { name: 91 },
    { name: 92 },
    { name: 93 },
    { name: 94 },
    { name: 95 },
    { name: 96 },
    { name: 97 },
    { name: 98 },
    { name: 99 },
    { name: 100 },
  ];

  bodyTpeOptions: any = [
    { name: 'Athletic' },
    { name: 'Slim' },
    { name: 'Muscular' },
    { name: 'Curvy' },
    { name: 'Toned' },
    { name: 'Petite' },
    { name: 'Husky' },
    { name: 'Slim' },
  ];

  ComplextionOptions: any = [
    { name: 'Very Fair' },
    { name: 'Fair' },
    { name: 'Wheatish' },
    { name: 'Wheatish Brown' },
    { name: 'Dark' },
  ];

  physicalStatusOptions: any = [
    { name: 'Normal' },
    { name: 'Physical Chalenges' },
  ];
  likeOption: any = [
    { name: 'Like Tv Serial' },
    { name: 'Like Game' },
    { name: 'Like Book' },
  ];

  nakhyatraOption: any = [];
  zodiacsOptions: any = [];
  gotraOption: any = [];

  responsiveOptions: any[] = [
    {
      breakpoint: '1024px',
      numVisible: 1,
    },
    {
      breakpoint: '768px',
      numVisible: 1,
    },
    {
      breakpoint: '560px',
      numVisible: 1,
    },
  ];

  uploadURL = 'http://localhost/waywala-admin-api/shop/upload.php';
  uploadedFiles: any = [];
  selecteduploadedFiles: any[] = [];

  images: any[] = [];
  displayBasic: boolean = false;
  profileImage: any;

  userAllData: any;
  private confettiInterval: any;
  private containerEl: HTMLElement;

  private confettiColors = [
    '#EF2964',
    '#00C09D',
    '#2D87B0',
    '#48485E',
    '#EFFF1D',
  ];
  private confettiAnimations = ['slow', 'medium', 'fast'];
  public activestepNo: number = 1;
  // **************************
  imageChangedEvent: any = '';
  croppedImage: any = '';
  fileSelected = false;

  crop_imgae: any;

  active_taitel: string = 'Education & Occupation Details';
  // All Step Form
  profileDetailsForm: FormGroup;
  basicDetailsForm: FormGroup;
  education_occupationDetailsForm: FormGroup;
  private occupationRulesSub?: Subscription;
  userFamilyDetailsForm: FormGroup;
  locationDetailsForm: FormGroup;
  userAboutDetailsForm: FormGroup;
  habitHobbiesForm: FormGroup;
  physicalDeatilsForm: FormGroup;
  partnerPreferenceForm: FormGroup;
  horoscopeForm: FormGroup;

  all_process_step: any[] = [
    {
      fn: 'handler_user_education_occupations',
      formGroup: 'education_occupationDetailsForm',
      id: 'user_education_occupations',
      isCompleted: false,
      active_title: 'Education & Occupation Details',
    },
    {
      fn: 'handler_userPhysicaldetalsForm',
      formGroup: 'physicalDeatilsForm', // Assuming this form is associated with this step
      id: 'user_physical_details',
      isCompleted: false,
      active_title: 'Physical Details',
    },
    {
      formGroup: 'horoscopeForm', // Assuming this form is associated with this step
      id: 'user_horoscope_deatils',
      db: 'user_horoscope',
      isCompleted: false,
      active_title: 'Horoscope Details',
    },
    {
      formGroup: 'userFamilyDetailsForm', // Assuming this form is associated with this step
      id: 'user_family',
      isCompleted: false,
      active_title: 'Family Details',
    },
    {
      formGroup: 'locationDetailsForm', // Assuming this form is associated with this step
      id: 'user_locations',
      isCompleted: false,
      active_title: 'Location Details',
    },
    {
      formGroup: 'habitHobbiesForm', // Assuming this form is associated with this step
      id: 'user_diet_hobbies',
      isCompleted: false,
      active_title: 'Habit and Hobbies',
    },
    {
      formGroup: 'userAboutDetailsForm', // Assuming this form is associated with this step
      id: 'user_about',
      isCompleted: false,
      active_title: 'About You',
    },
    {
      formGroup: 'profileImagesForm', // Assuming this form is associated with this step
      id: 'user_profile_images',
      isCompleted: false,
      active_title: 'Profile Pictures',
    },
    {
      formGroup: 'partnerPreferenceForm', // Assuming this form is associated with this step
      id: 'user_partnerpreference',
      isCompleted: false,
      active_title: 'Partner Details',
    },
  ];
  // activeProcess:
  $activeProcess: Subject<any> = new Subject<any>();

  degOptions: any;
  phonenumber: any;
  whatsappnumber: any;
  countryCodes: any;
  ccode: any = '91';
  likedata: any = [];
  private skipStepProcess: any;

  public formLabels: any = {
    // Basic Details Form
    user_fname: 'First Name',
    user_lname: 'Last Name',
    user_email: 'Email',
    user_profileType: 'Profile Type',
    user_gender: 'Gender',
    user_mother_toungh: 'Mother Tongue',
    user_marital_status: 'Marital Status',
    user_dob: 'Date of Birth',
    user_whatsapp_no: 'WhatsApp Number',
    user_phone_no: 'Phone Number',
    whats_app_c_code: 'WhatsApp Country Code',

    // Education & Occupation Details Form
    user_ID: 'User ID',
    user_occupation: 'Occupation',
    user_employed_In: 'Employed In',
    user_anual_income: 'Annual Income',
    user_additional_education: 'Additional Education',
    user_highest_education: 'Highest Education',
    user_occupation_details: 'Occupation Details',
    user_occupation_location: 'Occupation Location',
    user_deg: 'Degree',
    completed: 'Completed',

    // Family Details Form
    user_family_type: 'Family Type',
    user_family_value: 'Family Value',
    user_family_status: 'Family Status',
    user_father_name: "Father's Name",
    user_mother_name: "Mother's Name",
    user_father_occupation: "Father's Occupation",
    user_mothers_occupation: "Mother's Occupation",
    user_no_of_unmarried_brother: 'No. of Unmarried Brothers',
    user_no_of_unmarried_sister: 'No. of Unmarried Sisters',
    user_no_of_married_sister: 'No. of Married Sisters',
    user_no_of_married_brother: 'No. of Married Brothers',

    // Location Details Form
    user_country: 'Country',
    user_state: 'State',
    user_city: 'City',
    user_Address: 'Address',
    user_Permanent_Address: 'Permanent Address',
    user_current_and_permanent_address_same: 'Current & Permanent Address Same',
    user_Permanent_city: 'Permanent City',
    user_Permanent_state: 'Permanent State',
    user_Permanent_country: 'Permanent Country',

    // About Details Form
    user_about: 'About',

    // Habits & Hobbies Form
    user_diet: 'Diet',
    user_smoking: 'Smoking',
    user_drinking: 'Drinking',
    user_like: 'Likes',

    // Physical Details Form
    user_height: 'Height',
    user_weight: 'Weight',
    user_body_type: 'Body Type',
    user_complextion: 'Complexion',
    user_physical_status: 'Physical Status',
    // Partner Preference Form
    user_religion: 'Religion',
    user_min_anual_income: 'Minimum Annual Income',
    user_max_anual_income: 'Maximum Annual Income',

    // Horoscope Details
    user_dateoftime: 'Time of Bath',
    user_dateofplace: 'Place of Bath',
    user_gotra: 'Gotra',
    user_zodiacs: 'Rashi',
    user_nakhyatra: 'Nakhyatra',
  };
  // @ViewChild('stepper') stepper: MatStepper;

  public allDropDownList: any = {};
  constructor(
    private appservices: AppService,
    private ApiParameterScript: ApiParameterScript,
    private router: Router,
    private confirmationService: ConfirmationService,
    private el: ElementRef,
    private alert: ToastrService,
    private modalService: NgbModal,
    private http: HttpClient,
    private sanitizer: DomSanitizer,
    private fb: FormBuilder,
    private imageCrop: ImageCropService,
    private auth: AuthService
  ) {
    // this.loadingStaticDropDownData();

    this.profileDetailsForm = this.fb.group({
      profile_id: ['', Validators.required],
      profile_name: ['', Validators.required],
      profile_email: ['', Validators.required],
      profile_phone: ['', Validators.required],
    });

    this.basicDetailsForm = this.fb.group({
      user_fname: ['', Validators.required],
      user_lname: ['', Validators.required],
      user_email: ['', Validators.required],
      user_profileType: ['', Validators.required],
      user_gender: ['', Validators.required],
      user_mother_toungh: ['', Validators.required],
      user_marital_status: ['', Validators.required],
      user_dob: ['', Validators.required],
      user_whatsapp_no: [
        '',
        [Validators.required, Validators.pattern(/^\d{10}$/)],
      ],
      user_phone_no: [''],
      whats_app_c_code: ['91'],
    });

    this.education_occupationDetailsForm = this.fb.group({
      user_ID: [''],
      user_occupation: ['', Validators.required],
      user_employed_In: ['', Validators.required],
      user_anual_income: ['', Validators.required],
      // always optional (shared/occupation-rules.ts)
      user_additional_education: [''],
      user_highest_education: ['', Validators.required],
      user_occupation_details: ['', Validators.required],
      user_occupation_location: ['', Validators.required],
      user_deg: ['', Validators.required],
      completed: [0, Validators.required],
    });
    // "Not Working": NA in Employed In / Designation, the five occupation fields optional
    this.occupationRulesSub = bindOccupationRules(this.education_occupationDetailsForm);

    this.userFamilyDetailsForm = this.fb.group({
      user_ID: [''],
      user_family_type: ['', Validators.required],
      user_family_value: ['', Validators.required],
      user_family_status: ['', Validators.required],
      user_father_name: ['', Validators.required],
      user_mother_name: ['', Validators.required],
      user_father_occupation: ['', Validators.required],
      user_mothers_occupation: ['', Validators.required],
      user_no_of_unmarried_brother: ['', Validators.required],
      user_no_of_unmarried_sister: ['', Validators.required],
      user_no_of_married_sister: ['', Validators.required],
      user_no_of_married_brother: ['', Validators.required],
      completed: [0, Validators.required],
    });

    this.locationDetailsForm = this.fb.group({
      user_ID: [''],
      user_country: ['', Validators.required],
      user_state: ['', Validators.required],
      user_city: ['', Validators.required],
      user_Address: ['', Validators.required],
      user_Permanent_Address: ['', Validators.required],
      user_current_and_permanent_address_same: ['No', Validators.required],
      user_Permanent_city: ['', Validators.required],
      user_Permanent_state: ['', Validators.required],
      user_Permanent_country: ['', Validators.required],
      completed: [0, Validators.required],
    });

    this.userAboutDetailsForm = this.fb.group({
      user_ID: [''],
      user_about: ['', Validators.required],
      completed: [0, Validators.required],
    });

    this.habitHobbiesForm = this.fb.group({
      user_ID: [''],
      user_diet: ['', Validators.required],
      user_smoking: ['', Validators.required],
      user_drinking: ['', Validators.required],
      user_like: ['', Validators.required],
      completed: [0, Validators.required],
    });

    this.physicalDeatilsForm = this.fb.group({
      user_ID: [''],
      user_height: ['', Validators.required],
      user_weight: ['', Validators.required],
      user_body_type: ['', Validators.required],
      user_complextion: ['', Validators.required],
      user_physical_status: ['', Validators.required],
      completed: [0, Validators.required],
    });

    this.partnerPreferenceForm = this.fb.group({
      user_ID: [''],
      user_height: [[], Validators.required],
      user_religion: [[], Validators.required],
      user_country: [[], Validators.required],
      user_marital_status: [[], Validators.required],
      user_state: [[], Validators.required],
      user_city: [[], Validators.required],
      user_employed_In: [[], Validators.required],
      user_occupation: [[], Validators.required],
      user_mother_toungh: [[], Validators.required],
      user_min_anual_income: ['', Validators.required],
      user_max_anual_income: ['', Validators.required],
    });
    this.horoscopeForm = this.fb.group({
      user_id: new FormControl('', []),
      user_horoscope: new FormControl('Yes', [Validators.required]), //1
      user_mangalik: new FormControl('No', [Validators.required]), //1
      user_dateoftime: new FormControl('', [Validators.required]), //1
      user_dateofplace: new FormControl('', [Validators.required]), //1
      user_gotra: new FormControl('', [Validators.required]), //1
      user_zodiacs: new FormControl('', [Validators.required]), //1
      user_nakhyatra: new FormControl('', [Validators.required]), //1
      completed: new FormControl(0, []),
    });
    // this.monitorFormGroupChanges();
  }

  previousValues: any = {};
  MODE: string = 'SAVE';
  ngOnInit(): void {
    this.loadPage();

    this.ApiParameterScript.fetchDataFormQuery('SELECT * FROM social_media_links WHERE id = 1')
      .pipe(takeUntil(this.destroy$))
      .subscribe((res: any) => {
        if (res?.status) {
          this.phonenumber = res['data']?.[0]?.phone_no;
          this.whatsappnumber = res['data']?.[0]?.whatsapp_no;
        }
      });
  }

  /** Master lists first, then the member's profile, then the lists that depend on the saved address. */
  private loadPage(): void {
    const userid = this.appservices.authStatus.profile_id;
    this.profile = this.appservices.authStatus;
    this.uploadURL = `${this.appservices.getApipath()}upload?q=${userid}`;
    this.actualUploadedFiles = [];
    this.selecteduploadedFiles = [];

    this.blockUI.start('Please Wait....');
    forkJoin(this.generateRequest())
      .pipe(
        tap((results) => this.setMasterLists(results)),
        switchMap(() => this.ApiParameterScript.getprofile({ userid }).pipe(timeout(REQUEST_TIMEOUT))),
        // Runs on success, failure and when the member leaves the page.
        finalize(() => this.blockUI.stop()),
        takeUntil(this.destroy$)
      )
      .subscribe({
        next: (userInfo: any) => (userInfo?.success ? this.showProfile(userInfo) : this.offerReload()),
        error: (e: any) => {
          pbLogger.error('Profile setup could not be loaded', e);
          this.offerReload();
        },
      });
  }

  private setMasterLists(results: any): void {
    this.countryCodes = results.countryCodes;
    this.countryOption = results.countryOption;
    this.anualIncomeOptions = results.anualIncomeOptions;
    this.aducationalOptions2 = results.aducationalOptions2;
    this.motherTounghOptions = results.motherTounghOptions;
    this.aducationalOptions1 = results.aducationalOptions1;
    this.employeeInOptions = results.employeeInOptions;
    this.degOptions = results.degOptions;
    this.ocupationOptions = results.ocupationOptions;
    this.religionOptions = results.religionOptions;
    this.religionCasteOptions = results.religionCasteOptions;
    this.gotraOption = results.gotraOption;
    this.likedata = results.likedata;
    this.nakhyatraOption = results.nakhyatraOption;
    this.zodiacsOptions = results.zodiacsOptions;
  }

  private showProfile(userInfo: any): void {
    this.auth.updateStoredProfile(userInfo);
    this.userAllData = userInfo;
    this.syncVerifyScreenClass();

    if (userInfo.user_profile_status === 'Completed') {
      // Nothing left to fill in: matches when approved, otherwise the verification screen.
      if (userInfo.user_info?.user_status === 'Approved') {
        this.setupElements();
        this.renderConfetti();
        this.openMatches();
      }
      return;
    }

    let activeProcess = false;
    this.all_process_step.forEach((step: any, index) => {
      const saved = userInfo[step.id];
      step['isCompleted'] = !!(
        saved && (saved['completed'] == 1 || (step.id === 'user_profile_images' && saved.length > 0))
      );
      if (!activeProcess && !step['isCompleted']) {
        this.$activeProcess.next(step);
        activeProcess = true;
        this.waitForStepperAndSkip(index);
      }
    });

    this.setValue(userInfo);
    this.loadSavedLocations();
  }

  /** Fills the State/City lists for the saved address (or for the only country on offer). */
  private loadSavedLocations(): void {
    const form = this.locationDetailsForm;
    if (this.countryOption.length === 1) {
      const onlyCountry = this.countryOption[0].name;
      if (!form.value.user_country) form.patchValue({ user_country: onlyCountry });
      if (!form.value.user_Permanent_country) form.patchValue({ user_Permanent_country: onlyCountry });
    }
    const loc = form.value;
    this.liveStates.load(loc.user_country);
    this.liveCities.load(loc.user_state);
    this.permanentStates.load(loc.user_Permanent_country);
    this.permanentCities.load(loc.user_Permanent_state);
  }

  private openMatches(): void {
    this.router.navigate(['/v1/search_match']);
  }

  private offerReload(): void {
    Swal.fire({
      icon: 'error',
      title: 'Could not load your profile',
      text: 'Please check your internet connection and try again.',
      confirmButtonText: 'Retry',
      showCancelButton: true,
    }).then((answer) => {
      if (answer.isConfirmed) this.loadPage();
    });
  }

  retryCountries(): void {
    this.blockUI.start('Please Wait....');
    this.fetchCountries(true)
      .pipe(finalize(() => this.blockUI.stop()), takeUntil(this.destroy$))
      .subscribe((countries: any[]) => {
        this.countryOption = countries;
        if (countries.length) this.loadSavedLocations();
      });
  }

  private waitForStepperAndSkip(stepIndex: number): void {
    if (this.skipStepProcess) {
      clearInterval(this.skipStepProcess);
    }
    this.skipStepProcess = setInterval(() => {
      if (this.stepper) {
        const currentIndex = this.stepper.selectedIndex;
        const stepsToSkip = stepIndex - currentIndex;

        if (stepsToSkip > 0) {
          for (let i = 0; i < stepsToSkip; i++) {
            this.stepper.next();
          }
        }
        clearInterval(this.skipStepProcess);
      }
    }, 100);
  }
  onStepChange(event: any) {
    window.scroll({
      top: 0,
      left: 0,
      behavior: 'smooth',
    });
    this.active_taitel =
      this.all_process_step[event.selectedIndex]['active_title'];

    // The job-location / place-of-birth pickers share liveStates/liveCities with the
    // "living in" fields. Reload the lists for the saved address when the Location step
    // opens, so its State/City dropdowns never show another country's options.
    if (this.all_process_step[event.selectedIndex]?.id === 'user_locations') {
      const loc = this.locationDetailsForm.value;
      this.liveStates.load(loc.user_country);
      this.liveCities.load(loc.user_state);
    }
  }

  // ---------- Dependent location dropdowns ----------
  // Changing a parent clears the children so a stale state/city can't be saved.

  /** Job location / place of birth: country picked → load states, clear state + city. */
  onPlaceCountryChange(country: string, form: FormGroup, cityControl: string, stateSelect?: HTMLSelectElement) {
    if (stateSelect) stateSelect.value = '';
    this.liveCities.clear();
    form.controls[cityControl]?.setValue('');
    this.liveStates.load(country);
  }

  /** Job location / place of birth: state picked → load cities, clear city. */
  onPlaceStateChange(state: string, form: FormGroup, cityControl: string) {
    form.controls[cityControl]?.setValue('');
    this.liveCities.load(state);
  }

  onLiveCountryChange(country: string) {
    this.locationDetailsForm.patchValue({ user_state: '', user_city: '' });
    this.liveCities.clear();
    this.liveStates.load(country);
  }

  onLiveStateChange(state: string) {
    this.locationDetailsForm.patchValue({ user_city: '' });
    this.liveCities.load(state);
  }

  onPermanentCountryChange(country: string) {
    this.locationDetailsForm.patchValue({ user_Permanent_state: '', user_Permanent_city: '' });
    this.permanentCities.clear();
    this.permanentStates.load(country);
  }

  onPermanentStateChange(state: string) {
    this.locationDetailsForm.patchValue({ user_Permanent_city: '' });
    this.permanentCities.load(state);
  }

  /** Saved "You Like" text that is not in the admin list (older free-text profiles), so the dropdown can still show it. */
  get unlistedLike(): string {
    const saved = this.userAllData?.['user_diet_hobbies']?.user_like;
    return saved && !this.likedata.some((o: any) => o.name === saved) ? saved : '';
  }

  setValue(userInfo: any) {
    this.userAllData = userInfo;
    const education = { ...(this.userAllData['user_education_occupations'] || {}) };
    // the income select holds strings: a saved 0 must show "₹0", not "select"
    if ('user_anual_income' in education) education.user_anual_income = incomeValue(education.user_anual_income);
    this.education_occupationDetailsForm.patchValue(education);
    reapplyOccupationRules(this.education_occupationDetailsForm);
    this.userAboutDetailsForm.patchValue(this.userAllData['user_about']);
    // Sibling counts come back as INT (0, 1…) but the selects use string values ("0", "1"…):
    // patch them as strings so a saved value, including 0, is shown selected.
    const family = { ...(this.userAllData['user_family'] || {}) };
    ['user_no_of_unmarried_brother', 'user_no_of_married_brother', 'user_no_of_unmarried_sister', 'user_no_of_married_sister']
      .forEach((k) => { if (family[k] !== null && family[k] !== undefined) family[k] = String(family[k]); });
    this.userFamilyDetailsForm.patchValue(family);
    this.habitHobbiesForm.patchValue(this.userAllData['user_diet_hobbies']);
    this.physicalDeatilsForm.patchValue(
      this.userAllData['user_physical_details']
    );
    this.horoscopeForm.patchValue(this.userAllData['user_horoscope_deatils']);
    this.locationDetailsForm.patchValue(this.userAllData['user_locations']);
    // this.user_religionDetailsForm.patchValue(this.userAllData['user_religion'])
    // }
    // });
  }

  trackByFn(index: number, item: any): number {
    return item.id; // Assuming each `value` has a unique `id`
  }

  generateRequest() {
    const requests: Record<string, Observable<any>> = {
      countryCodes: this.ApiParameterScript.unsecuredFatchquary(
        'country',
        { projection: ['*'] },
        true,
        LOOKUP_TTL
      ).pipe(
        map((res: any) =>
          res.success && res['data'].length > 0
            ? res['data'].map((item: any) => ({
                name: item.name,
                dial_code: item.phonecode,
              }))
            : []
        )
      ),
      countryOption: this.fetchCountries(),
      anualIncomeOptions: this.ApiParameterScript.fetchdata(
        'annual_income',
        { projection: ['*'], whereConditions: { status: 1 } },
        0,
        1000,
        '',
        true,
        LOOKUP_TTL
      ).pipe(
        map((res: any) =>
          res.success && res['data'].length > 0
            ? incomeOptions(res['data']) // low to high by amount (shared/occupation-rules.ts)
            : []
        )
      ),
      aducationalOptions2: this.ApiParameterScript.fetchdata(
        'additional_education',
        { projection: ['*'], whereConditions: { status: 1 } },
        0,
        1000,
        '',
        true,
        LOOKUP_TTL
      ).pipe(
        map((res: any) =>
          res.success && res['data'].length > 0
            ? this.mapAndSort(res['data'], 'additional_education_name')
            : []
        )
      ),
      motherTounghOptions: this.ApiParameterScript.fetchdata(
        'mother_tongue',
        { projection: ['*'], whereConditions: { status: 1 } },
        0,
        1000,
        '',
        true,
        LOOKUP_TTL
      ).pipe(
        map((res: any) =>
          res.success && res['data'].length > 0
            ? this.mapAndSort(res['data'], 'mother_tongue_name')
            : []
        )
      ),
      aducationalOptions1: this.ApiParameterScript.fetchdata(
        'highest_education',
        { projection: ['*'], whereConditions: { status: 1 } },
        0,
        1000,
        '',
        true,
        LOOKUP_TTL
      ).pipe(
        map((res: any) =>
          res.success && res['data'].length > 0
            ? this.mapAndSort(res['data'], 'highest_education_name')
            : []
        )
      ),
      employeeInOptions: this.ApiParameterScript.fetchdata(
        'employer_in',
        { projection: ['*'], whereConditions: { status: 1 } },
        0,
        1000,
        '',
        true,
        LOOKUP_TTL
      ).pipe(
        map((res: any) =>
          res.success && res['data'].length > 0
            ? this.mapAndSort(res['data'], 'Employer_in_name')
            : []
        )
      ),
      degOptions: this.ApiParameterScript.fetchdata(
        'designation',
        { projection: ['*'], whereConditions: { status: 1 } },
        0,
        1000,
        '',
        true,
        LOOKUP_TTL
      ).pipe(
        map((res: any) =>
          res.success && res['data'].length > 0
            ? this.mapAndSort(res['data'], 'designation')
            : []
        )
      ),
      ocupationOptions: this.ApiParameterScript.fetchdata(
        'occupation',
        { projection: ['*'], whereConditions: { status: 1 } },
        0,
        1000,
        '',
        true,
        LOOKUP_TTL
      ).pipe(
        map((res: any) =>
          res.success && res['data'].length > 0
            ? this.mapAndSort(res['data'], 'occupation_name')
            : []
        )
      ),
      religionOptions: this.ApiParameterScript.fetchdata(
        'religion',
        { projection: ['*'], whereConditions: { status: 1 } },
        0,
        1000,
        '',
        true,
        LOOKUP_TTL
      ).pipe(
        map((res: any) =>
          res.success && res['data'].length > 0
            ? this.mapAndSort(res['data'], 'religion_name')
            : []
        )
      ),
      religionCasteOptions: this.ApiParameterScript.fetchdata(
        'cast_table',
        { projection: ['*'], whereConditions: { status: 1 } },
        0,
        1000,
        '',
        true,
        LOOKUP_TTL
      ).pipe(
        map((res: any) =>
          res.success && res['data'].length > 0
            ? this.mapAndSort(res['data'], 'cast_name')
            : []
        )
      ),
      gotraOption: this.ApiParameterScript.fetchdata(
        'gotra',
        { projection: ['*'], whereConditions: { status: 1 } },
        0,
        1000,
        '',
        true,
        LOOKUP_TTL
      ).pipe(
        map((res: any) =>
          res.success && res['data'].length > 0
            ? this.mapAndSort(res['data'], 'name')
            : []
        )
      ),
      likedata: this.ApiParameterScript.fetchdata(
        'like_detalis',
        { projection: ['*'], whereConditions: { status: 1 } },
        0,
        1000,
        '',
        true,
        LOOKUP_TTL
      ).pipe(
        map((res: any) =>
          res.success && res['data'].length > 0
            ? this.mapAndSort(res['data'], 'Like_name')
            : []
        )
      ),
      nakhyatraOption: this.ApiParameterScript.fetchdata(
        'nakshatra',
        { projection: ['*'], whereConditions: { status: 1 } },
        0,
        1000,
        '',
        true,
        LOOKUP_TTL
      ).pipe(
        map((res: any) =>
          res.success && res['data'].length > 0
            ? this.mapAndSort(res['data'], 'nakshatra_name')
            : []
        )
      ),
      zodiacsOptions: this.ApiParameterScript.fetchdata(
        'zodiacs',
        { projection: ['*'], whereConditions: { status: 1 } },
        0,
        1000,
        '',
        true,
        LOOKUP_TTL
      ).pipe(
        map((res: any) =>
          res.success && res['data'].length > 0
            ? res['data']
                .map(
                  (obj: any) => ({
                    name: obj.name,
                    display: `${obj.name} / ${obj.odia_name}`,
                  }),
                  0,
                  1000,
                  '',
                  true
                )
                .sort((a: any, b: any) => a.name.localeCompare(b.name))
            : []
        )
      ),
    };
    // One slow or failed list must not hold up the whole page.
    Object.keys(requests).forEach((key) => {
      requests[key] = requests[key].pipe(timeout(REQUEST_TIMEOUT), catchError(() => of([])));
    });
    return requests;
  }

  private fetchCountries(fresh = false): Observable<any[]> {
    return this.ApiParameterScript.fetchdata(
      'country',
      { projection: ['*'], whereConditions: { status: 1 } },
      0,
      1000,
      '',
      !fresh,
      LOOKUP_TTL
    ).pipe(
      timeout(REQUEST_TIMEOUT),
      map((res: any) => {
        if (!res?.success || res.erroe) throw new Error('Countries not loaded');
        this.countryFailed = false;
        return this.mapAndSort(res['data'], 'name');
      }),
      catchError(() => {
        this.countryFailed = true;
        return of([]);
      })
    );
  }

  private fetchStates(country_name: string, fresh: boolean): Observable<any> {
    return this.ApiParameterScript.fetchdata(
      'state', { projection: ['*'], whereConditions: { country_name, status: 1 } }, 0, 1000, '', !fresh, LOOKUP_TTL
    );
  }

  private fetchCities(state_name: string, fresh: boolean): Observable<any> {
    return this.ApiParameterScript.fetchdata(
      'city', { projection: ['*'], whereConditions: { state_name, status: 1 } }, 0, 10000, '', !fresh, LOOKUP_TTL
    );
  }

  mapAndSort(data: any[], key: string, additionalKey?: string) {
    return data
      .filter((obj) => obj.status == 1)
      .map((obj) =>
        additionalKey
          ? { name: `${obj[key]} ${obj[additionalKey]}`, value: obj[key] }
          : { name: obj[key] }
      )
      .sort((a: any, b: any) => a.name.localeCompare(b.name));
  }

  onchangeAddress() {
    if (this.locationDetailsForm.value.user_Address == '') {
      this.locationDetailsForm.controls[
        'user_current_and_permanent_address_same'
      ].setValue('No');
      this.alert.error('Enter Current Address');
    } else if (this.locationDetailsForm.value.user_country == '') {
      this.locationDetailsForm.controls[
        'user_current_and_permanent_address_same'
      ].setValue('No');
      this.alert.error('Select Country Living in');
    } else if (this.locationDetailsForm.value.user_state == '') {
      this.locationDetailsForm.controls[
        'user_current_and_permanent_address_same'
      ].setValue('No');
      this.alert.error('Select State Living in');
    } else if (this.locationDetailsForm.value.user_city == '') {
      this.locationDetailsForm.controls[
        'user_current_and_permanent_address_same'
      ].setValue('No');
      this.alert.error('Select City Living in');
    } else {
      if (
        this.locationDetailsForm.value
          .user_current_and_permanent_address_same == 'Yes'
      ) {
        this.permanentStates.load(this.locationDetailsForm.value['user_country']);
        this.permanentCities.load(this.locationDetailsForm.value['user_state']);
        this.locationDetailsForm.controls['user_Permanent_city'].setValue(
          this.locationDetailsForm.value['user_city'] || null
        );
        this.locationDetailsForm.controls['user_Permanent_state'].setValue(
          this.locationDetailsForm.value['user_state'] || null
        );
        this.locationDetailsForm.controls['user_Permanent_country'].setValue(
          this.locationDetailsForm.value['user_country'] || null
        );
        this.locationDetailsForm.controls['user_Permanent_Address'].setValue(
          this.locationDetailsForm.value['user_Address'] || null
        );
      } else {
        this.locationDetailsForm.controls['user_Permanent_city'].setValue('');
        this.locationDetailsForm.controls['user_Permanent_state'].setValue(
          ''
        );
        this.locationDetailsForm.controls['user_Permanent_country'].setValue(
          ''
        );
        this.locationDetailsForm.controls['user_Permanent_Address'].setValue(
          ''
        );
      }
    }
  }

  previewImage() {
    this.displayBasic = true;
  }

  onSelectFile(event: any) {
    event.currentFiles.forEach((element: any) => {
      this.selecteduploadedFiles.push({
        previewImageSrc:
          element.objectURL.changingThisBreaksApplicationSecurity,
        thumbnailImageSrc:
          element.objectURL.changingThisBreaksApplicationSecurity,
        alt: '01673172483.jpg',
        title: '01673172483.jpg',
      });
    });
  }

  onClearSelectedFile() {
    this.selecteduploadedFiles = this.images;
  }

  onRemoveFile(event: any) {
    _.remove(
      this.selecteduploadedFiles,
      (item) =>
        item.previewImageSrc ===
        event.file.objectURL.changingThisBreaksApplicationSecurity
    );
  }

  getSubcaste(caste: any) {

    this.ApiParameterScript.fetchdata('sub_cast', {
      projection: ['*'],
      whereConditions: { cast_name: caste },
    }).subscribe((res: any) => {
      if (res.success && res['data'].length > 0) {
        this.religionSubcasteOptions = res['data'].map((obj: any) => {
          if (obj.status == 1) {
            return { name: obj.sub_cast_name };
          } else {
            return null;
          }
        });
      } else {
        this.religionSubcasteOptions = [];
      }
    });
  }

  generateAboutUs(): void {
    // Generate the content for the "About Me" textarea (replace this with your actual content generation logic)
    let aboutMeContent =
      "I'm a [Your Age] year old [Your Gender], residing in [Your Current Location]. Professionally, I'm a [Your Occupation] with [Number of Years] years of experience. I'm passionate about [Your Interests/Hobbies] and value spending quality time with loved ones. I'm [Personality Trait 1], [Personality Trait 2], and [Personality Trait 3]. Seeking a life partner who shares similar values, respects traditions, and believes in mutual understanding. I believe in the sanctity of marriage and look forward to building a loving, respectful, and fulfilling relationship based on trust and companionship.";
    this.userAboutDetailsForm.patchValue({
      user_about: aboutMeContent,
    });
  }

  private setupElements(): void {
    this.containerEl = document.createElement('div');
    const elPosition = this.el.nativeElement.style.position;

    if (elPosition !== 'relative' && elPosition !== 'absolute') {
      this.el.nativeElement.style.position = 'relative';
    }

    this.containerEl.classList.add('confetti-container');
    this.el.nativeElement.appendChild(this.containerEl);
  }

  private renderConfetti(): void {
    this.confettiInterval = setInterval(() => {
      const confettiEl = document.createElement('div');
      const confettiSize = Math.floor(Math.random() * 3) + 7 + 'px';
      const confettiBackground =
        this.confettiColors[
          Math.floor(Math.random() * this.confettiColors.length)
        ];
      const confettiLeft =
        Math.floor(Math.random() * this.el.nativeElement.offsetWidth) + 'px';
      const confettiAnimation =
        this.confettiAnimations[
          Math.floor(Math.random() * this.confettiAnimations.length)
        ];

      confettiEl.classList.add(
        'confetti',
        'confetti--animation-' + confettiAnimation
      );
      confettiEl.style.left = confettiLeft;
      confettiEl.style.width = confettiSize;
      confettiEl.style.height = confettiSize;
      confettiEl.style.backgroundColor = confettiBackground;

      setTimeout(() => {
        this.containerEl.removeChild(confettiEl);
      }, 3000);

      this.containerEl.appendChild(confettiEl);
    }, 25);
  }

  /** Whether a field of the Education & Occupation step is required now (shows the "*"). */
  /** Preparing for job / Study continue / Not Working: the five work fields are hidden (see occupation-rules.ts). */
  workHidden(): boolean {
    return hidesWorkFields(this.education_occupationDetailsForm);
  }

  eduRequired(name: string): boolean {
    return isRequired(this.education_occupationDetailsForm, name);
  }

  ngOnDestroy(): void {
    this.occupationRulesSub?.unsubscribe();
    this.destroy$.next();
    this.destroy$.complete();
    [this.liveStates, this.liveCities, this.permanentStates, this.permanentCities].forEach((list) => list.destroy());
    document.body.classList.remove('pb-verify-screen');
    this.statusCheckSub?.unsubscribe();
    clearInterval(this.confettiInterval);
    clearInterval(this.skipStepProcess);
  }

  fileChangeEvent(event: any): void {
    const allowedTypes = ['image/jpeg', 'image/png']; // Allowed file types
    const maxSize = 5 * 1024 * 1024; // Maximum file size in bytes (5MB)

    if (event.target.files && event.target.files.length > 0) {
      const file = event.target.files[0];

      // Check file type
      if (!allowedTypes.includes(file.type)) {
        this.photoError = 'Only JPG, JPEG and PNG files are allowed.';
        event.target.value = '';
        return;
      }

      // Check file size
      if (file.size > maxSize) {
        this.photoError = 'Please select a file smaller than 5 MB.';
        event.target.value = '';
        return;
      }

      // If both type and size are valid: crop in the Crop & Save popup (cancel keeps the current choice)
      this.photoError = '';
      event.target.value = ''; // picking the same photo again still works
      this.cropPhoto(file);
    }
  }

  /** The photo as picked, so "Crop & Scroll" re-crops from full quality. */
  private photoSource: File | null = null;

  /** Opens the crop popup; the cropped JPEG becomes the photo that Save & Next uploads. */
  async cropPhoto(file: File | null = this.photoSource) {
    if (!file) return;
    const result = await this.imageCrop.open(file, { slot: 'Profile photo' });
    if (!result) return;
    this.photoSource = file;
    this.croppedImage = result.dataUrl;
    this.crop_imgae = result.file;
    this.cropReady = true;
    this.fileSelected = true;
  }

  remove() {
    (this.imageChangedEvent = ''), (this.fileSelected = false);
  }
  imageCropped(event: ImageCroppedEvent) {
    this.croppedImage = this.sanitizer.bypassSecurityTrustUrl(
      event.objectUrl ? event.objectUrl : ''
    );
    this.crop_imgae = event.blob;
    // event.blob can be used to upload the cropped image
  }

  imageLoaded(image: LoadedImage) {
    // show cropper
  }
  cropperReady() {
    this.cropReady = true;
  }

  // ---------- Crop tools (zoom / rotate / flip / reset) ----------
  cropReady = false;
  cropScale = 1;
  /** 90° steps applied to the canvas (keeps the 3:4 frame upright). */
  cropRotation = 0;
  cropTransform: ImageTransform = { scale: 1, flipH: false, translateUnit: 'px' };

  setZoom(value: number) {
    const scale = Math.min(3, Math.max(1, Math.round((value || 1) * 100) / 100));
    this.cropScale = scale;
    this.cropTransform = { ...this.cropTransform, scale };
  }

  zoomBy(delta: number) {
    this.setZoom(this.cropScale + delta);
  }

  rotate(direction: 1 | -1) {
    this.cropRotation = (this.cropRotation + direction + 4) % 4;
    // Rotating with an offset image would push it out of the frame.
    this.cropTransform = { ...this.cropTransform, translateH: 0, translateV: 0 };
  }

  flipHorizontal() {
    this.cropTransform = { ...this.cropTransform, flipH: !this.cropTransform.flipH };
  }

  resetCrop() {
    this.cropScale = 1;
    this.cropRotation = 0;
    this.cropTransform = { scale: 1, flipH: false, translateH: 0, translateV: 0, translateUnit: 'px' };
  }

  loadImageFailed() {
    this.photoError = 'This photo could not be opened. Please choose a JPG or PNG image.';
    this.fileSelected = false;
    this.cropReady = false;
    // show message
  }

  goToPrevioudStep() {
    try {
      this.active_taitel =
        this.all_process_step[this.stepper.selectedIndex - 1]['active_title'];
      this.$activeProcess.next(
        this.all_process_step[this.stepper.selectedIndex - 1]
      );

      this.stepper.previous();
      setTimeout(() => {
        window.scroll({
          top: 0,
          left: 0,
          behavior: 'smooth',
        });
      }, 200);
      // window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (error) {
    }
  }

  // ---------- Profile verification screen ----------
  checkingStatus = false;
  statusCheckMessage = '';
  statusCheckError = '';
  private statusCheckSub?: Subscription;

  /** Maps the backend user_status to the screen state (anything unexpected → "attention"). */
  get verificationState(): VerificationState {
    const s = this.userAllData?.user_info?.user_status;
    return s === 'Approved' ? 'approved' : s === 'Pending' ? 'pending' : 'attention';
  }

  /**
   * Scopes the liquid-glass sidebar / membership styles (setup-account.component.scss)
   * to the verification screen only, and shows them below the card on phones.
   */
  private syncVerifyScreenClass() {
    document.body.classList.toggle('pb-verify-screen', this.userAllData?.user_profile_status === 'Completed');
  }

  /** "Check Verification Status": re-reads the profile (same API as page load), no page reload. */
  checkVerificationStatus() {
    if (this.checkingStatus) return; // no duplicate requests
    this.checkingStatus = true;
    this.statusCheckMessage = '';
    this.statusCheckError = '';
    this.statusCheckSub = this.ApiParameterScript.getprofile({ userid: this.appservices.authStatus.profile_id })
      .pipe(timeout(15000))
      .subscribe({
        next: (info: any) => {
          this.checkingStatus = false;
          if (!info?.success) {
            this.statusCheckError = 'We could not check your status right now. Please try again in a moment.';
            return;
          }
          this.auth.updateStoredProfile(info);
          this.userAllData = { ...this.userAllData, user_profile_status: info.user_profile_status, user_info: info.user_info };
          this.syncVerifyScreenClass();
          if (info.user_profile_status === 'Completed' && info.user_info?.user_status === 'Approved') {
            this.statusCheckMessage = 'Great news — your profile is approved! Opening your matches…';
            this.openMatches();
          } else {
            const at = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
            this.statusCheckMessage = `Checked at ${at}: your profile is still being reviewed.`;
          }
        },
        error: () => {
          this.checkingStatus = false;
          this.statusCheckError = 'Could not reach the server. Please check your connection and try again.';
        },
      });
  }

  goToMyProfile() {
    this.router.navigate(['/v1/my-profile']);
  }

  goFoeMatch() {
    this.openMatches();
  }

  /** Inline photo-step error (type/size/missing), shown under the upload control. */
  photoError = '';

  /**
   * Invalid step: every field already shows its own message below it (markAllAsTouched),
   * so instead of a popup listing the errors we bring the first invalid field into view
   * and focus it.
   */
  printInvalidFields(form: FormGroup) {
    setTimeout(() => {
      const scope = document.querySelector('app-setup-account .pb-setup-card');
      const first = scope?.querySelector<HTMLElement>(
        'form .ng-invalid[formcontrolname], form .ng-invalid[formControlName]'
      );
      if (!first) return;
      // Native selects are visually replaced by the themed trigger rendered right after them.
      const target: HTMLElement =
        first.tagName === 'SELECT' && first.nextElementSibling?.tagName === 'PB-SELECT'
          ? (first.nextElementSibling.querySelector('button') as HTMLElement) || first
          : first.tagName === 'MAT-RADIO-GROUP'
          ? (first.querySelector('input') as HTMLElement) || first
          : first;
      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
      target.focus({ preventScroll: true });
    });
  }
  /** True while a step is being saved — blocks double clicks / duplicate API writes. */
  saving = false;

  saveAndNext() {
    if (this.saving) return;
    const index = this.stepper.selectedIndex;
    const currentstep: any = this.stepper.selected;
    const currentForm: FormGroup = currentstep['stepControl'];
    const currentProcess = this.all_process_step[this.stepper.selectedIndex];
    if (!['user_profile_images'].includes(currentProcess.id)) {
      if (currentForm.valid) {
        let mode =
          currentstep &&
          currentstep['completed'] &&
          currentProcess['isCompleted']
            ? 'UPDATE'
            : 'SAVE';
        this.saving = true;
        this.blockUI.start('Please Wait....');
        this.handelerServices(currentProcess, currentForm, mode).subscribe(
          (taskCompleted: any) => {
            if (taskCompleted) {
              this.all_process_step[index]['isCompleted'] = true;
              setTimeout(() => {
                this.stepper.next();
                this.blockUI.stop();
                this.saving = false;
                window.scroll({
                  top: 0,
                  left: 0,
                  behavior: 'smooth',
                });
              }, 500);
            } else {
              this.blockUI.stop();
              this.saving = false;
            }
          }
        );
      } else {
        // Show every inline message on this step, not only the fields already visited.
        currentForm.markAllAsTouched();
        this.printInvalidFields(currentForm);
      }
    } else {
      const _this: any = this;
      if (['user_profile_images'].includes(currentProcess.id)) {
        _this['uploadFile']();
      }
    }
  }

  handelerServices(process: any, currentForm: FormGroup, MODE: string) {


    const simpleObservable = new Observable((observer) => {
      var db = process && process.id ? process.id : '';
      var finalData: any = {
        ...currentForm.value,
        ...{ completed: 1, user_ID: this.appservices.authStatus.profile_id },
      };
      var whereConditions: any = {
        user_ID: this.appservices.authStatus.profile_id,
      };
      if (['user_horoscope_deatils'].includes(db)) {
        finalData = {
          ...currentForm.value,
          ...{ completed: 1, user_id: this.appservices.authStatus.profile_id },
        };
        whereConditions = { user_id: this.appservices.authStatus.profile_id };
        db = process.db;
      }
      var apiName: 'savedata' | 'updatedata' =
        MODE == 'SAVE' ? 'savedata' : 'updatedata';

      var apiData = {
        data: finalData,
        whereConditions: whereConditions,
      };

      if (db != '') {
        this.ApiParameterScript[apiName](db, apiData).subscribe((res: any) => {

          if (res.success || res['message'] == 'No Data Updated') {
            this.blockUI.stop();
            // Nothing changed: no popup, just continue to the next step.
            if (res['message'] == 'No Data Updated') {
              observer.next(true);
              observer.complete();
              return;
            }
            var message =
              '<h2>Congratulation</h2><div class="pyro"><div class="before"></div><div class="after"></div></div>';

            Swal.fire({
              title: `<strong style='color:#5c54a0; font-size:30px;'>${res.message}</strong>`,
              html: message,
              icon: 'success',
              // icon: 'success',
              // title: res.message,
              // text: 'success',
              allowOutsideClick: false,
            }).then(() => {
              observer.next(true);
              observer.complete();
            });
          } else {
            // Previously failed silently — tell the member why nothing happened.
            this.alert.error(res?.message || 'Could not save this step. Please try again.', 'Not saved');
            observer.next(false);
            observer.complete();
          }
        }, (err: any) => {
          // Network/server error: previously the spinner never stopped.
          this.blockUI.stop();
          this.alert.error('Could not reach the server. Please check your connection and try again.', 'Not saved');
          observer.next(false);
          observer.complete();
        });
      } else {
        observer.next(false);
        observer.complete();
      }
    });
    return simpleObservable;
  }

  public getTopOffset(controlE1: HTMLElement): number {
    const labelOffset = 300;
    return controlE1.getBoundingClientRect().top + window.scrollY - labelOffset;
  }
  uploadFile() {
    if (this.crop_imgae) {
      const uploadData = new FormData();
      uploadData.append('file', this.crop_imgae);

      this.blockUI.start('Uploading ....');

      const loginInfo = this.appservices.authStatus;
      const headers = new HttpHeaders().set(
        'Authorization',
        `Bearer ${loginInfo._refreshkey}`
      );

      this.http.post<any>(this.uploadURL, uploadData, { headers }).subscribe(
        (response: any) => {
          this.blockUI.stop();

          if (response && response.success) {
            this.crop_imgae = '';
            Swal.fire({
              title: `<strong style='color:#5c54a0; font-size:30px;'>${response.message}</strong>`,
              html: '<h2>Congratulations</h2><div class="pyro"><div class="before"></div><div class="after"></div></div>',
              icon: 'success',
              allowOutsideClick: true,
            }).then(() => {
              this.stepper.next();
            });
          } else {
            Swal.fire(response.message, '', 'error');
          }
        },
        (error: any) => {
          this.blockUI.stop();
          Swal.fire('Error occurred during file upload', '', 'error');
          pbLogger.error('Profile photo upload failed', error);
        }
      );
    } else {
      if (this.userAllData['user_profile_images'].length === 0) {
        // Shown under the upload control instead of a popup.
        this.photoError = 'Please select a profile photo to continue.';
        setTimeout(() => document.querySelector('app-setup-account .pb-error')
          ?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
      } else {
        this.stepper.next();
      }
    }
  }
}
