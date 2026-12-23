import { Component, HostListener, OnDestroy, OnInit } from '@angular/core';
import { FormGroup, FormControl, Validators } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import * as _ from 'lodash';
import { jsPDF } from 'jspdf';
import * as moment from 'moment';
import { BlockUI, NgBlockUI } from 'ng-block-ui';
import { ConfirmationService } from 'primeng/api';
import { ApiParameterScript } from 'src/app/script/api-parameter';
import { ApiService } from 'src/app/services/api.service';
import { AppService } from 'src/app/services/app.service';
import Swal from 'sweetalert2';
import {
  NgbModalConfig,
  NgbModal,
  NgbModalRef,
} from '@ng-bootstrap/ng-bootstrap';
import { ImageViewOperationComponent } from 'src/app/shared/image-view-operation/image-view-operation.component';
import { ImageCroperComponent } from 'src/app/shared/image-croper/image-croper.component';
import { AgePipe } from 'src/app/customPipe/age.pipe';
import { CommonService } from 'src/app/services/common.service';
import { environment } from 'src/environments/environment';
import { saveAs } from 'file-saver';
import { MatDialog } from '@angular/material/dialog';
import { EmailphonecheckComponent } from './emailphonecheck/emailphonecheck.component';
import { Observable, Subject, Subscription, forkJoin, of } from 'rxjs';
import { catchError, distinctUntilChanged, finalize, map, shareReplay, switchMap, takeUntil } from 'rxjs/operators';
import { AdminAlertService } from 'src/app/services/admin-alert.service';
import * as CryptoJS from 'crypto-js';
import { DashboardService } from 'src/app/shared/dashboard-kit/dashboard.service';
import {
  MemberField,
  MemberDocument,
  MemberView,
  buildMemberView,
} from './member-view.model';

@Component({
  selector: 'app-user-view',
  templateUrl: './user-view.component.html',
  styleUrls: ['./user-view.component.scss'],
})
export class UserViewComponent implements OnInit, OnDestroy {
  @BlockUI() blockUI: NgBlockUI;
  // **************************
  allowprofileUpdate: boolean = true;
  profile: any;
  email: string = '';
  name: string = '';
  phone: number;
  address: string = '';
  showupload: boolean = false;
  uloadedImageFile: any = [];
  urlofside: any = environment.application_url;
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
  stateOption1: any = [];
  cityOption1: any = [];

  religionOptions: any = [];
  religionCasteOptions: any = [];

  religionSubcasteOptions: any = [];

  aducationalOptions: any = [];
  aducationalOptions1: any = [];
  aducationalOptions2: any = [];

  ocupationOptions: any = [];

  employeeInOptions: any = [];

  anualIncomeOptions: any = [];

  familystatusOptions: any = [
    { name: 'Rich [ ଧନୀ ]', value: 'Rich' },
    { name: 'Middle Class [ମଧ୍ୟବିତ୍ତ]', value: 'Middle Class' },
    {
      name: 'Upper Middle Class [ଉଚ୍ଚ ମଧ୍ୟବିତ୍ତ]',
      value: 'Upper Middle Class',
    },
    { name: 'Upper Class [ଉଚ୍ଚ ଶ୍ରେଣୀ]', value: 'Upper Class' },
    {
      name: 'Lower Middle Class [ନିମ୍ନ ମଧ୍ୟବିତ୍ତ]',
      value: 'Lower Middle Class',
    },
    {
      name: 'Upper-Lower Class [ଉପର-ନିମ୍ନ ଶ୍ରେଣୀ]',
      value: 'Upper-Lower Class',
    },
    { name: 'Lower Class [ନିମ୍ନ ଶ୍ରେଣୀ]', value: 'Lower Class' },
  ];

  noofbrothersisterOptins: any = [
    { name: '0', value: 0 },
    { name: '1', value: 1 },
    { name: '2', value: 2 },
    { name: '3', value: 3 },
    { name: '4', value: 4 },
    { name: '5', value: 5 },
    { name: '6', value: 6 },
    { name: '7', value: 7 },
  ];
  familytypeOptions: any = [
    { name: 'Joint Family' },
    { name: 'Extended Family' },
    { name: 'Single-Parent Family' },
    { name: 'Blended Family' },
    { name: 'Intercultural Family' },
    { name: 'Intergenerational Family' },
    { name: 'Multigenerational Family' },
    { name: 'Stay-at-Home Parent Family' },
  ];
  familyvalueOptions: any = [
    { name: 'Traditional' },
    { name: 'Moderate' },
    { name: 'Doesnot Matter' },
    //{ name: 'Liberal' },
  ];

  countryOption: any = [{ name: 'India' }];

  stateOption: any = [];
  cityOption: any = [];

  dietOptions: any = [
    { name: 'Full Vegetarian' },
    { name: 'Non Vegetarian' },
    { name: 'Occasional Nonveg' },
    { name: 'Eggiterian' },
  ];
  smokingOptions: any = [
    { name: 'Yes' },
    { name: 'No' },
    { name: 'Sometime' },
  ];
  drinkOptions: any = [
    { name: 'Yes' },
    { name: 'No' },
    { name: 'Sometime' },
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

  /** 20 – 100 kg; values are numbers like the INT column. */
  weightOptions: any = Array.from({ length: 81 }, (_, i) => ({ name: String(i + 20), value: i + 20 }));



  mothersac: any = [
    { name: 'Govt employee [State]' },
    { name: 'Govt employee [Central]' },
    { name: 'Retired Govt employee [State]' },
    { name: 'Retired Govt employee [Central]' },
    { name: 'Business Man' },
    { name: 'Farmer' },
    { name: 'Private Company Employee' },
    { name: 'Retired Private Company Employee' },
    { name: 'Late' },
    { name: 'Other' },
    { name: 'House Wife' },
  ];
  fathersoc: any = [
    { name: 'Govt employee [State]' },
    { name: 'Govt employee [Central] ' },
    { name: 'Retired Govt employee [State]' },
    { name: 'Retired Govt employee [Central]' },
    { name: 'Business Man' },
    { name: 'Farmer' },
    { name: 'Private Company Employee' },
    { name: 'Retired Private Company Employee' },
    { name: 'Late' },
    { name: 'Other' },
  ];

  // mothersac: any[] = [
  //   { name: 'Business Owner' },
  //   { name: 'Retired Business Owner' },
  //   { name: 'Entrepreneur' },
  //   { name: 'Retired Entrepreneur' },
  //   { name: 'Professional' },
  //   { name: 'Retired Professional' },
  //   { name: 'Doctor' },
  //   { name: 'Retired Doctor' },
  //   { name: 'Engineer' },
  //   { name: 'Retired Engineer' },
  //   { name: 'Employee' },
  //   { name: 'Retired Employee' },
  //   { name: 'Professor' },
  //   { name: 'Retired Professor' },
  //   { name: 'Accountant' },
  //   { name: 'Retired Accountant' },
  //   { name: 'Financial Advisor' },
  //   { name: 'Retired Financial Advisor' },
  //   { name: 'Architect' },
  //   { name: 'Retired Architect' },
  //   { name: 'Consultant' },
  //   { name: 'Retired Consultant' },
  //   { name: 'Artist' },
  //   { name: 'Retired Artist' },
  //   { name: 'Farmer' },
  //   { name: 'Retired Farmer' },
  //   { name: 'Pilot' },
  //   { name: 'Retired Pilot' },
  //   { name: 'Scientist' },
  //   { name: 'Retired Scientist' },
  //   { name: 'IT Professional' },
  //   { name: 'Retired IT Professional' },
  //   { name: 'Manager' },
  //   { name: 'Retired Manager' },
  //   { name: 'Salesperson' },
  //   { name: 'Retired Salesperson' },
  //   { name: 'Military Personnel' },
  //   { name: 'Retired Military Personnel' },
  //   { name: 'Police Officer' },
  //   { name: 'Retired Police Officer' },
  //   { name: 'Chef' },
  //   { name: 'Retired Chef' },
  //   { name: 'Musician' },
  //   { name: 'Retired Musician' },
  //   { name: 'Writer' },
  //   { name: 'Retired Writer' },
  //   { name: 'Actor' },
  //   { name: 'Retired Actor' },
  //   { name: 'Carpenter' },
  //   { name: 'Retired Carpenter' },
  //   { name: 'Electrician' },
  //   { name: 'Retired Electrician' },
  //   { name: 'Plumber' },
  //   { name: 'Retired Plumber' },
  //   { name: 'Mechanic' },
  //   { name: 'Retired Mechanic' },
  //   { name: 'Driver' },
  //   { name: 'Lete' },
  //   { name: 'House Wife' },
  //   { name: 'Other' },
  // ];

  // fathersoc: any[] = [
  //   { name: 'Business Owner' },
  //   { name: 'Retired Business Owner' },
  //   { name: 'Entrepreneur' },
  //   { name: 'Retired Entrepreneur' },
  //   { name: 'Professional' },
  //   { name: 'Retired Professional' },
  //   { name: 'Doctor' },
  //   { name: 'Retired Doctor' },
  //   { name: 'Engineer' },
  //   { name: 'Retired Engineer' },
  //   { name: 'Employee' },
  //   { name: 'Retired Employee' },
  //   { name: 'Professor' },
  //   { name: 'Retired Professor' },
  //   { name: 'Accountant' },
  //   { name: 'Retired Accountant' },
  //   { name: 'Financial Advisor' },
  //   { name: 'Retired Financial Advisor' },
  //   { name: 'Architect' },
  //   { name: 'Retired Architect' },
  //   { name: 'Consultant' },
  //   { name: 'Retired Consultant' },
  //   { name: 'Artist' },
  //   { name: 'Retired Artist' },
  //   { name: 'Farmer' },
  //   { name: 'Retired Farmer' },
  //   { name: 'Pilot' },
  //   { name: 'Retired Pilot' },
  //   { name: 'Scientist' },
  //   { name: 'Retired Scientist' },
  //   { name: 'IT Professional' },
  //   { name: 'Retired IT Professional' },
  //   { name: 'Manager' },
  //   { name: 'Retired Manager' },
  //   { name: 'Salesperson' },
  //   { name: 'Retired Salesperson' },
  //   { name: 'Military Personnel' },
  //   { name: 'Retired Military Personnel' },
  //   { name: 'Police Officer' },
  //   { name: 'Retired Police Officer' },
  //   { name: 'Chef' },
  //   { name: 'Retired Chef' },
  //   { name: 'Musician' },
  //   { name: 'Retired Musician' },
  //   { name: 'Writer' },
  //   { name: 'Retired Writer' },
  //   { name: 'Actor' },
  //   { name: 'Retired Actor' },
  //   { name: 'Carpenter' },
  //   { name: 'Retired Carpenter' },
  //   { name: 'Electrician' },
  //   { name: 'Retired Electrician' },
  //   { name: 'Plumber' },
  //   { name: 'Retired Plumber' },
  //   { name: 'Mechanic' },
  //   { name: 'Retired Mechanic' },
  //   { name: 'Driver' },
  //   { name: 'Retired Driver' },
  //   { name: 'Lete' },
  //   { name: 'Other' },
  // ];

  bodyTpeOptions: any = [
    { name: 'Slim' },
    { name: 'Average' },
    { name: 'Heavy' },
    { name: 'Athletic' },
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
  likeOption: any = [];

  profileDetailsForm = new FormGroup({
    profile_id: new FormControl(''),
    profile_name: new FormControl(''),
    profile_email: new FormControl(''),
    profile_phone: new FormControl(''),
  });

  basicDetailsForm = new FormGroup({
    user_fname: new FormControl('', [Validators.required, Validators.maxLength(50), Validators.pattern(/^[A-Za-z][A-Za-z .'-]*$/)]),
    user_lname: new FormControl('', [Validators.required, Validators.maxLength(50), Validators.pattern(/^[A-Za-z][A-Za-z .'-]*$/)]),
    user_email: new FormControl(''),
    user_profileType: new FormControl(''),
    user_gender: new FormControl('', [Validators.required]),
    user_mother_toungh: new FormControl(''),
    user_marital_status: new FormControl('', [Validators.required]),
    user_dob: new FormControl<any>('', [Validators.required]),
    user_phone_no: new FormControl(''),
    user_whatsapp_no: new FormControl('', [Validators.pattern(/^[0-9]{6,15}$/)]),
    country_code: new FormControl(''),
    whats_app_c_code: new FormControl('91'),
  });

  user_religionDetailsForm = new FormGroup({
    user_ID: new FormControl('', []),
    user_religion: new FormControl('', [Validators.required]),
    user_caste: new FormControl(''),
    user_subcaste: new FormControl(''),
  });
  education_occupationDetailsForm = new FormGroup({
    user_ID: new FormControl(''),
    user_occupation: new FormControl(''),
    user_employed_In: new FormControl(''),
    user_anual_income: new FormControl(''),
    user_additional_education: new FormControl(''),
    user_highest_education: new FormControl(''),
    user_occupation_details: new FormControl(''),
    user_occupation_location: new FormControl(''),
    completed: new FormControl(1),
    user_deg: new FormControl(''),
  });

  userFamilyDetailsForm = new FormGroup({
    user_ID: new FormControl(''),
    user_family_type: new FormControl(''),
    user_family_value: new FormControl(''),
    user_family_status: new FormControl(''),
    user_father_name: new FormControl(''),
    user_mother_name: new FormControl(''),
    user_father_occupation: new FormControl(''),
    user_mothers_occupation: new FormControl(''),
    // no default count: a member who never filled the family section has none on record
    user_no_of_unmarried_brother: new FormControl<number | null>(null),
    user_no_of_unmarried_sister: new FormControl<number | null>(null),
    user_no_of_married_sister: new FormControl<number | null>(null),
    user_no_of_married_brother: new FormControl<number | null>(null),
    completed: new FormControl(1),
  });

  locationDetailsForm = new FormGroup({
    user_ID: new FormControl(''),
    user_country: new FormControl(''),
    user_state: new FormControl(''),
    user_city: new FormControl(''),
    user_Address: new FormControl(''),
    user_Permanent_Address: new FormControl(''),
    user_current_and_permanent_address_same: new FormControl('No'),
    user_Permanent_city: new FormControl(''),
    user_Permanent_state: new FormControl(''),
    user_Permanent_country: new FormControl(''),
    completed: new FormControl(1),
  });
  userAboutDetailsForm = new FormGroup({
    user_ID: new FormControl(''),
    user_about: new FormControl('', [Validators.maxLength(2000)]),
    completed: new FormControl(1),
  });

  habitHobbiesForm = new FormGroup({
    user_ID: new FormControl(''),
    user_diet: new FormControl(''),
    user_smoking: new FormControl(''),
    user_drinking: new FormControl(''),
    user_like: new FormControl(''),
    completed: new FormControl(1, []),
  });

  physicalDeatilsForm = new FormGroup({
    user_ID: new FormControl('', []),
    user_height: new FormControl<any>(''),
    user_weight: new FormControl<any>(''),
    user_body_type: new FormControl(''),
    user_complextion: new FormControl(''),
    user_physical_status: new FormControl(''),
    completed: new FormControl(1, []),
  });

  horoscopeForm = new FormGroup({
    user_id: new FormControl('', []),
    // no pre-selected answer: a member without a horoscope row must not show (or save) "Yes"
    user_horoscope: new FormControl(''),
    user_mangalik: new FormControl(''),
    user_dateoftime: new FormControl(''),
    user_dateofplace: new FormControl(''),
    user_gotra: new FormControl(''),
    user_zodiacs: new FormControl(''),
    user_nakhyatra: new FormControl(''),
    completed: new FormControl(1, []),
  });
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

  profile_id: string = '';
  userAllData: any;

  actualUploadedFiles: any[] = [];
  imageUrl = 'this.appservices.getFilePath()}storage/';
  finaldata: any;
  logo: any;
  countrycode: any;
  degOptions: any;

  // ------------------------------------------------------------------ member overview state
  /** Answer of /admin/memberProfile and what the Overview tab shows from it. */
  overview: any = null;
  view: MemberView | null = null;
  loading = false;
  refreshing = false;
  loadError = '';
  notFound = false;
  activeTab: 'overview' | 'edit' | 'activity' = 'overview';
  busy: { [action: string]: boolean } = {};
  /** Index of the photo open in the full-screen viewer, null when closed. */
  lightboxIndex: number | null = null;
  readonly notProvided = 'Not Provided';

  private readonly destroy$ = new Subject<void>();
  /** Requests of the member on screen; cancelled when another member is opened. */
  private memberSubs = new Subscription();
  private overviewSub: Subscription | null = null;
  private formDefaults: any[] = [];

  constructor(
    private appservices: AppService,
    private ApiParameterScript: ApiParameterScript,
    private commonservice: CommonService,
    private router: Router,
    private _rout: ActivatedRoute,
    private api: ApiService,
    private confirmationService: ConfirmationService,
    private modalService: NgbModal,
    private AgePipe: AgePipe,
    private dialog: MatDialog,
    public ds: DashboardService,
    private alert: AdminAlertService
  ) {}

  ngOnInit(): void {
    this.fathersoc.sort((a: any, b: any) => a.name.localeCompare(b.name));
    this.mothersac.sort((a: any, b: any) => a.name.localeCompare(b.name));
    this.imageUrl = this.appservices.getFilePath() + 'storage/';
    this.formDefaults = this.editForms.map((f) => f.getRawValue());
    // One subscription for the page's lifetime: a new id (another member, browser back/forward)
    // reloads, the same id again does nothing, and leaving the page unsubscribes.
    this._rout.paramMap
      .pipe(
        map((p) => (p.get('profile_id') || '').trim()),
        distinctUntilChanged(),
        takeUntil(this.destroy$)
      )
      .subscribe((id) => this.openMember(id));
  }

  ngOnDestroy(): void {
    this.memberSubs.unsubscribe();
    this.destroy$.next();
    this.destroy$.complete();
  }

  private get editForms(): FormGroup[] {
    return [
      this.profileDetailsForm,
      this.basicDetailsForm,
      this.user_religionDetailsForm,
      this.education_occupationDetailsForm,
      this.userFamilyDetailsForm,
      this.locationDetailsForm,
      this.userAboutDetailsForm,
      this.habitHobbiesForm,
      this.physicalDeatilsForm,
      this.horoscopeForm,
    ];
  }

  /** Shows another member: drops everything of the previous one, then loads. */
  private openMember(id: string): void {
    this.memberSubs.unsubscribe();
    this.memberSubs = new Subscription();
    this.profile_id = id;
    this.uploadURL = `${this.appservices.getApipath()}upload?q=${encodeURIComponent(id)}`;
    this.activeTab = 'overview';
    this.activitySub?.unsubscribe();
    this.activity = this.emptyActivity();
    this.lightboxIndex = null;
    this.overview = null;
    this.view = null;
    this.userAllData = null;
    this.finaldata = null;
    this.actualUploadedFiles = [];
    this.selecteduploadedFiles = [];
    this.showupload = false;
    this.religionSubcasteOptions = [];
    this.editForms.forEach((f, i) => f.reset(this.formDefaults[i]));
    if (!id) {
      this.loading = false;
      this.notFound = true;
      return;
    }
    this.reloadMember();
  }

  /** Reloads the member on screen (after a change) without leaving the page. */
  reloadMember(): void {
    if (!this.profile_id) return;
    this.loadOverview();
    this.loadEditData();
    this.getAllDataById(this.profile_id);
  }

  loadOverview(): void {
    const id = this.profile_id;
    this.loading = !this.overview;
    this.refreshing = !!this.overview;
    this.loadError = '';
    this.notFound = false;
    if (this.overviewSub) this.overviewSub.unsubscribe(); // never two requests for the same page
    this.overviewSub = this.api.memberProfile(id).subscribe({
      next: (res: any) => {
        if (id !== this.profile_id) return;
        this.loading = this.refreshing = false;
        if (res?.found && res?.member) {
          this.overview = res;
          this.mainPhotoPos = 0;
          this.view = buildMemberView(res, {
            imageUrl: this.imageUrl,
            horoscopeUrl: this.imageUrl + 'horoscope/',
            idProofUrl: this.imageUrl + 'idproof/',
            paymentSlipUrl: this.imageUrl + 'paymentslip/',
          });
        } else if (res?.found === false) {
          this.overview = null;
          this.view = null;
          this.notFound = true;
        } else {
          this.loadError = res?.message || 'The member profile could not be loaded.';
        }
      },
      error: (err: any) => {
        if (id !== this.profile_id) return;
        this.loading = this.refreshing = false;
        this.loadError =
          err?.status === 0
            ? 'The server could not be reached. Check that the API is running and try again.'
            : err?.status === 401 || err?.status === 403
            ? 'You are not allowed to view this member profile.'
            : 'The member profile could not be loaded.';
      },
    });
    this.memberSubs.add(this.overviewSub);
  }

  /** Edit tab: true until the profile, the master lists and the dependent lists are all bound. */
  editLoading = false;
  editLoadError = '';
  /** Radio answers; a saved legacy answer (e.g. "Don't know") is added so it stays visible. */
  horoscopeChoices: string[] = ['Yes', 'No'];
  mangalikChoices: string[] = ['Yes', 'No', 'May be', 'Anshik', 'Do not know'];
  private readonly baseHoroscopeChoices = ['Yes', 'No'];
  private readonly baseMangalikChoices = ['Yes', 'No', 'May be', 'Anshik', 'Do not know'];
  private masters$: Observable<void> | null = null;
  private editSub: Subscription | null = null;
  private dependentSubs: { [list: string]: Subscription } = {};
  /** Saved values added to a string list (gender, profile type) for the member on screen. */
  private savedExtras = new Set<string>();

  /**
   * Data of the Edit Profile tab (forms and the old photo list).
   * Order matters: (1) the master lists (loaded once per page) and the profile together, (2) the
   * lists that depend on a saved parent (sub-caste, states, cities), (3) only then the forms are
   * filled, so every dropdown already holds the option its saved value needs. A form with unsaved
   * edits is left as it is (saving one section reloads the others without losing their edits).
   */
  private loadEditData(): void {
    const id = this.profile_id;
    this.editSub?.unsubscribe(); // finalize of the old request runs first, then this one shows the loader
    this.editLoading = true;
    this.editLoadError = '';
    this.editSub = forkJoin([this.masterOptions(), this.ApiParameterScript.getprofile({ userid: id })])
      .pipe(
        switchMap(([, res]: [void, any]) => {
          if (!res?.success) return of({ res, deps: null });
          const rel = this.row(res.user_religion);
          const loc = this.row(res.user_locations);
          return forkJoin({
            subcaste: this.subcasteOptions$(rel.user_caste),
            states: this.stateOptions$(loc.user_country),
            cities: this.cityOptions$(loc.user_state),
            pStates: this.stateOptions$(loc.user_Permanent_country),
            pCities: this.cityOptions$(loc.user_Permanent_state),
          }).pipe(map((deps) => ({ res, deps })));
        }),
        finalize(() => {
          if (id === this.profile_id) this.editLoading = false;
        })
      )
      .subscribe(({ res, deps }: any) => {
        if (id !== this.profile_id) return;
        if (!res?.success || !deps) {
          this.editLoadError = 'The profile details could not be loaded for editing. Nothing was changed.';
          return;
        }
        this.userAllData = res;
        if (this.userAllData.user_profile_status == 'Completed') {
          let updateData = {
            data: { user_all_table_complited: 1 },
            whereConditions: { user_id: id },
          };
          this.ApiParameterScript.updatedata('user_info', updateData).subscribe(() => {});
        }
        this.religionSubcasteOptions = deps.subcaste;
        this.stateOption = deps.states;
        this.cityOption = deps.cities;
        this.stateOption1 = deps.pStates;
        this.cityOption1 = deps.pCities;
        this.bindProfile(res);
      });
    this.memberSubs.add(this.editSub);

    var profileApiData = {
      projection: ['*'],
      whereConditions: { user_ID: id },
      orderBy: 'id',
      orderType: 'desc',
    };
    this.memberSubs.add(
      this.ApiParameterScript.fetchdata('user_profile_images', profileApiData).subscribe((getprofile_res: any) => {
        if (id !== this.profile_id) return;
        // rebuilt, never appended: reloading must not show every photo twice
        this.actualUploadedFiles = [];
        this.selecteduploadedFiles = [];
        if (getprofile_res.success && getprofile_res['data'].length > 0) {
          this.showupload = true;
          getprofile_res.data.forEach((element: any) => {
            const src = `${this.appservices.getFilePath()}storage/${element.user_profile_images}`;
            const item = { previewImageSrc: src, thumbnailImageSrc: src, alt: element.user_profile_images, title: element.user_profile_images };
            this.actualUploadedFiles.push({ ...item });
            this.selecteduploadedFiles.push({ ...item });
          });
        }
      })
    );
  }

  /** A section of /getprofile: the API sends [] (not {}) when the member has no row yet. */
  private row(section: any): any {
    return section && typeof section === 'object' && !Array.isArray(section) ? section : {};
  }

  /** Whole number from an INT column, or null when empty / not a number ("0" stays 0). */
  private num(v: any, zeroIsEmpty = false): number | null {
    if (v === null || v === undefined || v === '') return null;
    const n = Number(v);
    if (!Number.isFinite(n)) return null;
    return zeroIsEmpty && n === 0 ? null : n;
  }

  /** "YYYY-MM-DD" -> local Date for the datepicker (new Date('YYYY-MM-DD') is UTC and can show the day before). */
  private toDate(v: any): Date | '' {
    if (!v) return '';
    const m = moment(String(v).slice(0, 10), 'YYYY-MM-DD', true);
    return m.isValid() ? m.toDate() : '';
  }

  /** Fills one edit form from its saved row; defaults for columns it has no value for. */
  private fill(form: FormGroup, value: any): void {
    if (form.dirty) return; // unsaved edits win; "Discard changes" marks them pristine first
    const i = this.editForms.indexOf(form);
    form.reset({ ...(this.formDefaults[i] || {}), ...value });
  }

  /** Binds every edit form to the /getprofile answer, with values in the types the controls use. */
  private bindProfile(res: any): void {
    const info = this.row(res.user_info);
    const family = this.row(res.user_family);
    const physical = this.row(res.user_physical_details);
    const edu = this.row(res.user_education_occupations);
    this.fill(this.profileDetailsForm, {
      profile_id: info.user_id,
      profile_name: [info.user_fname, info.user_lname].filter(Boolean).join(' '),
      profile_email: info.user_email,
      profile_phone: info.user_phone_no,
    });
    this.fill(this.basicDetailsForm, {
      ...info,
      user_dob: this.toDate(info.user_dob),
      whats_app_c_code: info.whats_app_c_code || '91',
    });
    this.fill(this.user_religionDetailsForm, this.row(res.user_religion));
    this.fill(this.education_occupationDetailsForm, { ...edu, user_anual_income: this.num(edu.user_anual_income) });
    this.fill(this.userAboutDetailsForm, this.row(res.user_about));
    this.fill(this.locationDetailsForm, this.row(res.user_locations));
    this.fill(this.horoscopeForm, this.row(res.user_horoscope_deatils));
    this.fill(this.userFamilyDetailsForm, {
      ...family,
      user_no_of_unmarried_brother: this.num(family.user_no_of_unmarried_brother),
      user_no_of_unmarried_sister: this.num(family.user_no_of_unmarried_sister),
      user_no_of_married_sister: this.num(family.user_no_of_married_sister),
      user_no_of_married_brother: this.num(family.user_no_of_married_brother),
    });
    this.fill(this.habitHobbiesForm, this.row(res.user_diet_hobbies));
    // 0 cm / 0 kg is the column default for "never filled in", not a measurement
    this.fill(this.physicalDeatilsForm, {
      ...physical,
      user_height: this.num(physical.user_height, true),
      user_weight: this.num(physical.user_weight, true),
    });
    this.keepSavedValues();
  }

  /**
   * Dropdowns (form, control, option list, option value key, option label key). A saved value
   * that is not in its list (older spellings from the migrated site, a master entry switched off
   * since) is added to the list, so it shows and is saved back unchanged instead of a blank field.
   */
  private get dropdownLists(): [FormGroup, string, string, string?, string?][] {
    const b = this.basicDetailsForm, r = this.user_religionDetailsForm, h = this.horoscopeForm;
    const e = this.education_occupationDetailsForm, f = this.userFamilyDetailsForm, l = this.locationDetailsForm;
    const d = this.habitHobbiesForm, p = this.physicalDeatilsForm;
    return [
      [b, 'user_gender', 'genderOptions'],
      [b, 'user_profileType', 'profileOptions'],
      [b, 'user_marital_status', 'maritalOptions'],
      [b, 'user_mother_toungh', 'motherTounghOptions'],
      [b, 'whats_app_c_code', 'countrycode', 'value'],
      [r, 'user_religion', 'religionOptions'],
      [r, 'user_caste', 'religionCasteOptions'],
      [r, 'user_subcaste', 'religionSubcasteOptions'],
      [h, 'user_zodiacs', 'zodiacsOptions', 'name', 'display'],
      [h, 'user_nakhyatra', 'nakhyatraOption'],
      [h, 'user_gotra', 'gotraOption'],
      [e, 'user_highest_education', 'aducationalOptions1'],
      [e, 'user_additional_education', 'aducationalOptions2'],
      [e, 'user_occupation', 'ocupationOptions'],
      [e, 'user_employed_In', 'employeeInOptions'],
      [e, 'user_deg', 'degOptions'],
      [e, 'user_anual_income', 'anualIncomeOptions', 'value'],
      [f, 'user_family_type', 'familytypeOptions'],
      [f, 'user_family_value', 'familyvalueOptions'],
      [f, 'user_family_status', 'familystatusOptions', 'value'],
      [f, 'user_father_occupation', 'fathersoc'],
      [f, 'user_mothers_occupation', 'mothersac'],
      [f, 'user_no_of_unmarried_brother', 'noofbrothersisterOptins', 'value'],
      [f, 'user_no_of_married_brother', 'noofbrothersisterOptins', 'value'],
      [f, 'user_no_of_unmarried_sister', 'noofbrothersisterOptins', 'value'],
      [f, 'user_no_of_married_sister', 'noofbrothersisterOptins', 'value'],
      [l, 'user_country', 'countryOption'],
      [l, 'user_state', 'stateOption'],
      [l, 'user_city', 'cityOption'],
      [l, 'user_Permanent_country', 'countryOption'],
      [l, 'user_Permanent_state', 'stateOption1'],
      [l, 'user_Permanent_city', 'cityOption1'],
      [d, 'user_diet', 'dietOptions'],
      [d, 'user_smoking', 'smokingOptions'],
      [d, 'user_drinking', 'drinkOptions'],
      [d, 'user_like', 'likeOption'],
      [p, 'user_height', 'heightOptions', 'value'],
      [p, 'user_weight', 'weightOptions', 'value'],
      [p, 'user_body_type', 'bodyTpeOptions'],
      [p, 'user_complextion', 'ComplextionOptions'],
      [p, 'user_physical_status', 'physicalStatusOptions'],
    ];
  }

  private keepSavedValues(): void {
    const self = this as any;
    const lists = this.dropdownLists;
    // values kept for the previous member are dropped first
    for (const [, , list] of lists) {
      const items: any[] = self[list] || [];
      if (items.some((o) => (o && typeof o === 'object' ? o.saved : this.savedExtras.has(o)))) {
        self[list] = items.filter((o) => (o && typeof o === 'object' ? !o.saved : !this.savedExtras.has(o)));
      }
    }
    this.savedExtras.clear();
    for (const [form, control, list, valueKey = 'name', labelKey = 'name'] of lists) {
      const value = form.get(control)?.value;
      if (value === null || value === undefined || value === '') continue;
      const items: any[] = self[list] || [];
      if (items.some((o) => (o && typeof o === 'object' ? o[valueKey] : o) === value)) continue;
      if (items.length && typeof items[0] === 'string') {
        this.savedExtras.add(value);
        self[list] = [...items, value];
      } else {
        const label = String(value);
        self[list] = [...items, { name: label, display: label, [labelKey]: label, [valueKey]: value, saved: true }];
      }
    }
    const horoscope = this.horoscopeForm.value.user_horoscope;
    const mangalik = this.horoscopeForm.value.user_mangalik;
    this.horoscopeChoices = horoscope && !this.baseHoroscopeChoices.includes(horoscope) ? [...this.baseHoroscopeChoices, horoscope] : [...this.baseHoroscopeChoices];
    this.mangalikChoices = mangalik && !this.baseMangalikChoices.includes(mangalik) ? [...this.baseMangalikChoices, mangalik] : [...this.baseMangalikChoices];
  }

  retryEditData(): void {
    this.masters$ = null;
    this.loadEditData();
  }

  // ------------------------------------------------------------------ overview helpers

  trackByLabel(_: number, f: MemberField): string {
    return f.label;
  }

  setTab(tab: 'overview' | 'edit' | 'activity'): void {
    this.activeTab = tab;
    if (tab === 'activity' && !this.activity.types && !this.activity.loading) this.loadActivityCounts();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  /** Position in view.mainPhotos of the summary picture on screen. */
  mainPhotoPos = 0;

  /** Summary picture: the first uploaded photo that loads (admin only; see MemberView.mainPhotos). */
  get mainPhoto(): { url: string; index: number } | null {
    return this.view?.mainPhotos[this.mainPhotoPos] || null;
  }

  /** Summary picture failed to load: try the next photo, then the default avatar. */
  onMainPhotoError(event: Event): void {
    if (this.view && this.mainPhotoPos < this.view.mainPhotos.length) {
      this.mainPhotoPos++; // the binding moves to the next photo, or to the default avatar after the last
      return;
    }
    this.onImageError(event); // the default avatar itself failed
  }

  /** Opens the viewer on the photo shown in the summary. */
  openMainPhoto(): void {
    const i = this.mainPhoto ? this.mainPhoto.index : -1;
    this.openLightbox(i > -1 ? i : 0);
  }

  /** Broken or missing photo: the gender's default picture (once, so it cannot loop). */
  onImageError(event: Event): void {
    const img = event.target as HTMLImageElement;
    if (!img || img.dataset['fallback']) return;
    img.dataset['fallback'] = '1';
    img.src = this.view?.defaultAvatar || 'assets/images/default-avatar.svg';
  }

  openLightbox(index: number): void {
    if (this.view && this.view.photos.length) this.lightboxIndex = index;
  }

  closeLightbox(): void {
    this.lightboxIndex = null;
  }

  stepLightbox(step: number): void {
    if (this.lightboxIndex === null || !this.view) return;
    const n = this.view.photos.length;
    this.lightboxIndex = (this.lightboxIndex + step + n) % n;
  }

  @HostListener('document:keydown', ['$event'])
  onKeydown(e: KeyboardEvent): void {
    if (this.lightboxIndex === null) return;
    if (e.key === 'Escape') this.closeLightbox();
    else if (e.key === 'ArrowRight') this.stepLightbox(1);
    else if (e.key === 'ArrowLeft') this.stepLightbox(-1);
  }

  copyMemberId(): void {
    if (!navigator.clipboard) return;
    navigator.clipboard.writeText(this.profile_id).then(
      () => this.toast('success', 'Member ID copied'),
      () => this.toast('error', 'Could not copy the member ID')
    );
  }

  /** Login history page of this member (same link the Login Activity list opens). */
  openActivityHistory(): void {
    const key = CryptoJS.AES.encrypt(JSON.stringify(this.profile_id), 'Lipun').toString();
    this.router.navigate(['login-activity/details/', key]);
  }

  openPlanDetails(): void {
    this.router.navigate(['/plan-Deatils', this.profile_id]);
  }

  private toast(icon: 'success' | 'error' | 'warning', title: string): void {
    Swal.fire({ toast: true, position: 'top-end', icon, title, showConfirmButton: false, timer: 2200 });
  }

  /** One master table as options; a failed request keeps the list it had (and is retried next load). */
  private masterList(table: string, body: any, build: (rows: any[]) => void, limit = 20000): Observable<boolean> {
    return this.ApiParameterScript.fetchdata(table, body, 0, limit).pipe(
      map((res: any) => {
        if (!res?.success) return false;
        if (Array.isArray(res.data) && res.data.length > 0) build(res.data);
        return true;
      }),
      catchError(() => of(false))
    );
  }

  private active(rows: any[], label: (o: any) => any): { name: any }[] {
    return rows
      .filter((o: any) => o.status == 1)
      .map((o: any) => ({ name: label(o) }))
      .filter((o) => o.name !== null && o.name !== undefined && o.name !== '')
      .sort((a: any, b: any) => String(a.name).localeCompare(String(b.name)));
  }

  /** Master lists of the edit forms, all together; loaded once per page and shared by every reload. */
  private masterOptions(): Observable<void> {
    if (!this.masters$) {
      this.masters$ = forkJoin([
        this.masterList('country', { projection: ['*'] }, (rows) => {
          this.countryOption = this.active(rows, (o) => o.name);
          this.countrycode = rows
            .map((o: any) => ({ name: o.name, value: o.phonecode }))
            .sort((a: any, b: any) => a.name.localeCompare(b.name));
        }, 250),
        this.masterList('designation', { projection: ['*'], whereConditions: { status: 1 } }, (rows) => (this.degOptions = this.active(rows, (o) => o.designation))),
        this.masterList('like_detalis', { projection: ['*'], whereConditions: { status: 1 } }, (rows) => (this.likeOption = this.active(rows, (o) => o.Like_name))),
        this.masterList('annual_income', { projection: ['*'], whereConditions: { status: 1 } }, (rows) => {
          this.anualIncomeOptions = rows
            .filter((o: any) => o.status == 1)
            .map((o: any) => ({ name: o.amount + ' ' + o.annualincome_text, value: this.num(o.annualincome) }))
            .sort((a: any, b: any) => a.value - b.value);
        }),
        this.masterList('additional_education', { projection: ['*'] }, (rows) => (this.aducationalOptions2 = this.active(rows, (o) => o.additional_education_name))),
        this.masterList('mother_tongue', { projection: ['*'] }, (rows) => (this.motherTounghOptions = this.active(rows, (o) => o.mother_tongue_name))),
        this.masterList('highest_education', { projection: ['*'] }, (rows) => (this.aducationalOptions1 = this.active(rows, (o) => o.highest_education_name))),
        this.masterList('employer_in', { projection: ['*'] }, (rows) => (this.employeeInOptions = this.active(rows, (o) => o.Employer_in_name))),
        this.masterList('occupation', { projection: ['*'] }, (rows) => (this.ocupationOptions = this.active(rows, (o) => o.occupation_name))),
        this.masterList('religion', { projection: ['*'] }, (rows) => (this.religionOptions = this.active(rows, (o) => o.religion_name))),
        this.masterList('cast_table', { projection: ['*'] }, (rows) => (this.religionCasteOptions = this.active(rows, (o) => o.cast_name))),
        this.masterList('gotra', { projection: ['*'] }, (rows) => (this.gotraOption = this.active(rows, (o) => o.name))),
        this.masterList('nakshatra', { projection: ['*'] }, (rows) => (this.nakhyatraOption = this.active(rows, (o) => o.nakshatra_name))),
        this.masterList('zodiacs', { projection: ['*'], whereConditions: { status: 1 } }, (rows) => {
          this.zodiacsOptions = rows
            .map((o: any) => ({ name: o.name, display: `${o.name} / ${o.odia_name}` }))
            .sort((a: any, b: any) => a.name.localeCompare(b.name));
        }),
      ]).pipe(
        map((ok) => {
          if (ok.includes(false)) this.masters$ = null; // load the lists again next time
        }),
        shareReplay(1)
      );
    }
    return this.masters$;
  }

  /** Verify / un-verify one document from the overview (same rule as the approval pages). */
  async reviewDocument(d: MemberDocument, action: 'approve' | 'reject'): Promise<void> {
    const name = this.view?.name || this.profile_id;
    const res = await this.alert.confirmAction({
      title: action === 'approve' ? `Verify ${d.title.toLowerCase()}?` : `Mark ${d.title.toLowerCase()} as not verified?`,
      text:
        action === 'approve'
          ? `The ${d.title.toLowerCase()} of ${name} is marked as verified.`
          : `The ${d.title.toLowerCase()} of ${name} goes back to "Pending review".`,
      confirmText: action === 'approve' ? 'Verify' : 'Mark not verified',
      danger: action === 'reject',
      action: () => this.api.reviewDocument(d.kind, d.id, action),
      successTitle: false,
    });
    if (res) this.loadOverview();
  }

  // ------------------------------------------------------------------ member activity

  activity = this.emptyActivity();
  private activitySub: Subscription | null = null;
  readonly activityPageSize = 20;

  private emptyActivity() {
    return {
      loading: false,
      error: '',
      types: null as { key: string; label: string; group: string; count: number }[] | null,
      groups: [] as { name: string; items: { key: string; label: string; count: number }[] }[],
      type: '',
      rows: [] as any[],
      total: 0,
      offset: 0,
      listLoading: false,
      listError: '',
    };
  }

  get activityType() {
    return this.activity.types?.find((t) => t.key === this.activity.type) || null;
  }

  get activityPage(): number {
    return Math.floor(this.activity.offset / this.activityPageSize) + 1;
  }

  get activityPages(): number {
    return Math.max(1, Math.ceil(this.activity.total / this.activityPageSize));
  }

  /** Counts of every activity (one request); the first type with records is opened. */
  loadActivityCounts(): void {
    const id = this.profile_id;
    this.activity.loading = true;
    this.activity.error = '';
    this.memberSubs.add(
      this.api.memberActivity(id).subscribe({
        next: (res: any) => {
          if (id !== this.profile_id) return;
          this.activity.loading = false;
          if (!res?.success) {
            this.activity.error = this.alert.messageOf(res, 'The member activity could not be loaded.');
            return;
          }
          const types = res.types || [];
          this.activity.types = types;
          const groups: { name: string; items: any[] }[] = [];
          for (const t of types) {
            let g = groups.find((x) => x.name === t.group);
            if (!g) groups.push((g = { name: t.group, items: [] }));
            g.items.push(t);
          }
          this.activity.groups = groups;
          const first = types.find((t: any) => t.count > 0) || types[0];
          if (first) this.openActivity(first.key);
        },
        error: (err) => {
          if (id !== this.profile_id) return;
          this.activity.loading = false;
          this.activity.error = this.alert.messageOf(err, 'The member activity could not be loaded.');
        },
      })
    );
  }

  openActivity(type: string, offset = 0): void {
    const id = this.profile_id;
    this.activity.type = type;
    this.activity.offset = offset;
    this.activity.listLoading = true;
    this.activity.listError = '';
    this.activitySub?.unsubscribe(); // the last tab / page clicked wins
    this.activitySub = this.api.memberActivity(id, type, offset, this.activityPageSize).subscribe({
      next: (res: any) => {
        if (id !== this.profile_id) return;
        this.activity.listLoading = false;
        if (!res?.success) {
          this.activity.listError = this.alert.messageOf(res, 'The list could not be loaded.');
          return;
        }
        this.activity.total = Number(res.total) || 0;
        this.activity.rows = (res.data || []).map((r: any) => this.activityRow(type, r));
        const t = this.activity.types?.find((x) => x.key === type);
        if (t) t.count = this.activity.total; // keep the tab count in step with the list
      },
      error: (err) => {
        if (id !== this.profile_id) return;
        this.activity.listLoading = false;
        this.activity.listError = this.alert.messageOf(err, 'The list could not be loaded.');
      },
    });
    this.memberSubs.add(this.activitySub);
  }

  activityStep(delta: number): void {
    const offset = this.activity.offset + delta * this.activityPageSize;
    if (offset < 0 || offset >= this.activity.total) return;
    this.openActivity(this.activity.type, offset);
  }

  private activityRow(type: string, r: any) {
    const date = (v: any) => {
      if (!v) return '';
      const m = moment(v);
      return m.isValid() ? m.format('DD MMM YYYY, hh:mm A') : String(v);
    };
    const gender = String(r.other_gender || '').toLowerCase();
    const photo =
      r.other_photo && !/no_profile_picture_found/i.test(r.other_photo)
        ? this.imageUrl + r.other_photo
        : gender === 'female'
        ? 'assets/images/avatar-female.svg'
        : gender === 'male'
        ? 'assets/images/avatar-male.svg'
        : 'assets/images/default-avatar.svg';
    if (type === 'logins') {
      return {
        kind: 'login',
        at: date(r.at),
        until: r.online ? 'Still signed in' : r.until ? date(r.until) : 'No sign-out recorded',
        online: !!r.online,
      };
    }
    if (type === 'admin_actions') {
      return { kind: 'admin', at: date(r.at), title: r.note || r.action, admin: r.admin, role: r.role, table: r.table_name };
    }
    return {
      kind: 'member',
      otherId: r.other_id,
      name: r.other_name || 'Member no longer exists',
      known: !!r.other_name,
      photo,
      at: date(r.at),
      note: r.note === 'pending' ? 'Pending' : r.note,
      messages: r.messages,
    };
  }

  // ------------------------------------------------------------------ edit profile: saving

  /** Completion of a profile section, by the same rule as the overview (null while unknown). */
  sectionDone(key: string): boolean | null {
    const v = this.overview?.completion?.sections?.[key];
    return v === undefined || v === null ? null : !!v;
  }

  /** Section shortcuts at the top of the Edit tab. */
  get editNav(): { id: string; key: string | null; label: string; icon: string; form: FormGroup | null }[] {
    return [
      { id: 'edit-account', key: null, label: 'Account', icon: 'fa-solid fa-id-badge', form: null },
      { id: 'edit-basic', key: 'basic', label: 'Basic', icon: 'fa-solid fa-user', form: this.basicDetailsForm },
      { id: 'edit-religion', key: 'religion', label: 'Religion', icon: 'fa-solid fa-om', form: this.user_religionDetailsForm },
      { id: 'edit-horoscope', key: 'horoscope', label: 'Horoscope', icon: 'fa-solid fa-scroll', form: this.horoscopeForm },
      { id: 'edit-education', key: 'education', label: 'Education', icon: 'fa-solid fa-graduation-cap', form: this.education_occupationDetailsForm },
      { id: 'edit-family', key: 'family', label: 'Family', icon: 'fa-solid fa-people-roof', form: this.userFamilyDetailsForm },
      { id: 'edit-location', key: 'location', label: 'Location', icon: 'fa-solid fa-location-dot', form: this.locationDetailsForm },
      { id: 'edit-lifestyle', key: 'lifestyle', label: 'Lifestyle', icon: 'fa-solid fa-utensils', form: this.habitHobbiesForm },
      { id: 'edit-physical', key: 'physical', label: 'Physical', icon: 'fa-solid fa-ruler-vertical', form: this.physicalDeatilsForm },
      { id: 'edit-about', key: 'about', label: 'About', icon: 'fa-regular fa-comment-dots', form: this.userAboutDetailsForm },
      { id: 'edit-partner', key: 'partnerPreference', label: 'Partner', icon: 'fa-solid fa-heart', form: null },
    ];
  }

  jumpTo(id: string): void {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }


  /** Edit forms and how each one is stored. `key` is the busy flag and the name used in messages. */
  private get sections(): { key: string; label: string; form: FormGroup }[] {
    return [
      { key: 'basic', label: 'Basic details', form: this.basicDetailsForm },
      { key: 'religion', label: 'Religion information', form: this.user_religionDetailsForm },
      { key: 'horoscope', label: 'Horoscope details', form: this.horoscopeForm },
      { key: 'education', label: 'Education & career', form: this.education_occupationDetailsForm },
      { key: 'family', label: 'Family details', form: this.userFamilyDetailsForm },
      { key: 'location', label: 'Location details', form: this.locationDetailsForm },
      { key: 'lifestyle', label: 'Diet & hobbies', form: this.habitHobbiesForm },
      { key: 'physical', label: 'Physical details', form: this.physicalDeatilsForm },
      { key: 'about', label: 'About me', form: this.userAboutDetailsForm },
    ];
  }

  /** Sections with changes that are not saved yet. */
  get unsavedSections(): string[] {
    return this.sections.filter((s) => s.form.dirty).map((s) => s.label);
  }

  hasUnsavedChanges(): boolean {
    return this.unsavedSections.length > 0;
  }

  /** Drops every unsaved change: the forms are filled again from the saved profile. */
  async discardChanges(): Promise<void> {
    if (!this.hasUnsavedChanges()) return;
    const r = await Swal.fire({
      icon: 'warning',
      title: 'Discard unsaved changes?',
      text: `Changes in ${this.unsavedSections.join(', ')} will be lost. Nothing is saved.`,
      showCancelButton: true,
      reverseButtons: true,
      confirmButtonText: 'Discard changes',
      cancelButtonText: 'Keep editing',
    });
    if (!r.isConfirmed) return;
    this.sections.forEach((s) => s.form.markAsPristine());
    this.loadEditData();
  }

  /** Route guard (UnsavedChangesGuard): leaving with unsaved changes asks first; "Stay" keeps them. */
  async canLeave(): Promise<boolean> {
    if (!this.hasUnsavedChanges()) return true;
    const r = await Swal.fire({
      icon: 'warning',
      title: 'Leave without saving?',
      text: `You have unsaved changes in ${this.unsavedSections.join(', ')}. They will be lost.`,
      showCancelButton: true,
      reverseButtons: true,
      focusCancel: true,
      confirmButtonText: 'Leave page',
      cancelButtonText: 'Stay',
    });
    return r.isConfirmed;
  }

  /** Browser close / reload with unsaved changes: the browser asks first. */
  @HostListener('window:beforeunload', ['$event'])
  onBeforeUnload(e: BeforeUnloadEvent): void {
    if (this.hasUnsavedChanges()) {
      e.preventDefault();
      e.returnValue = '';
    }
  }

  /**
   * Saves one section: refuses an invalid form (fields marked, first one focused), runs one
   * request at a time per section, reports the server's own message on failure, then reloads.
   */
  private saveSection(key: string, request: () => Observable<any>): void {
    const section = this.sections.find((s) => s.key === key)!;
    if (this.busy[key]) return;
    if (section.form.invalid) {
      section.form.markAllAsTouched();
      this.alert.warning('Check the highlighted fields', `${section.label}: fill in the required fields and correct the invalid ones.`);
      setTimeout(() => {
        const el = document.querySelector(`[data-section="${key}"] .ng-invalid:not(form)`) as HTMLElement | null;
        el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        (el?.querySelector('input') || el)?.focus?.();
      });
      return;
    }
    this.busy[key] = true;
    request()
      .pipe(finalize(() => (this.busy[key] = false)))
      .subscribe({
        next: (res: any) => {
          if (res?.noChange) {
            section.form.markAsPristine();
            this.alert.toast('info', `${section.label}: nothing was changed.`);
          } else if (res?.success) {
            section.form.markAsPristine();
            this.alert.toast('success', `${section.label} saved.`);
            this.reloadMember(); // View and Edit tabs show what is now saved
          } else {
            this.alert.error(`${section.label} not saved`, res);
          }
        },
        error: (err) => this.alert.error(`${section.label} not saved`, err),
      });
  }

  /** Number columns: an emptied field is stored as NULL ('' is refused by a strict INT / DOUBLE column). */
  private readonly numberColumns = new Set([
    'user_anual_income', 'user_height', 'user_weight', 'user_age',
    'user_no_of_unmarried_brother', 'user_no_of_unmarried_sister', 'user_no_of_married_sister', 'user_no_of_married_brother',
  ]);

  /**
   * What an update sends: only the fields the admin changed (a field cleared on purpose is a
   * change and is sent; an untouched one is not, so it can never overwrite the saved value),
   * plus the keys that are not form fields (`completed`, derived values).
   */
  private changedOnly(form: FormGroup, data: any): any {
    const out: any = {};
    for (const key of Object.keys(data)) {
      const control = form.get(key);
      if (control && !control.dirty) continue;
      const v = data[key];
      out[key] = this.numberColumns.has(key) && (v === '' || v === undefined) ? null : v;
    }
    return out;
  }

  /** True when `data` holds no form field (only `completed` and the like): nothing to save. */
  private nothingChanged(form: FormGroup, data: any): boolean {
    return !Object.keys(data).some((k) => !!form.get(k));
  }

  /** Insert when the member has no row in `table` yet (no id loaded), update the changed fields otherwise. */
  private upsert(table: string, idColumn: 'user_ID' | 'user_id', form: FormGroup, data: any): Observable<any> {
    const exists = !!form.getRawValue()[idColumn];
    if (exists) {
      const changed = this.changedOnly(form, data);
      if (this.nothingChanged(form, changed)) return of({ success: true, noChange: true });
      return this.ApiParameterScript.updatedata(table, {
        data: { ...changed, [idColumn]: this.profile_id },
        whereConditions: { [idColumn]: this.profile_id },
      });
    }
    const row: any = { ...data, [idColumn]: this.profile_id };
    for (const k of Object.keys(row)) if (this.numberColumns.has(k) && (row[k] === '' || row[k] === undefined)) row[k] = null;
    return this.ApiParameterScript.savedata(table, { data: row });
  }

  horoscopeForm_submit() {
    this.saveSection('horoscope', () =>
      this.upsert('user_horoscope', 'user_id', this.horoscopeForm, { ...this.horoscopeForm.getRawValue(), completed: 1 })
    );
  }

  /**
   * Basic details. E-mail and phone are login identifiers: they change only through
   * "Update Phone / Email" (format + uniqueness checks, login kept in step), never from here.
   */
  updatebasicDetailsForm() {
    const v: any = this.basicDetailsForm.getRawValue();
    const fname = String(v.user_fname || '').trim();
    const lname = String(v.user_lname || '').trim();
    const dob = moment(v.user_dob);
    const f = this.basicDetailsForm;
    const nameChanged = !!(f.get('user_fname')?.dirty || f.get('user_lname')?.dirty);
    const dobChanged = !!f.get('user_dob')?.dirty;
    const all: any = {
      user_fname: fname,
      user_lname: lname,
      user_profileType: v.user_profileType,
      user_gender: v.user_gender,
      user_mother_toungh: v.user_mother_toungh,
      user_marital_status: v.user_marital_status,
      user_dob: dob.isValid() ? dob.format('YYYY-MM-DD') : null,
      user_whatsapp_no: v.user_whatsapp_no ? String(v.user_whatsapp_no).trim() : v.user_whatsapp_no,
      whats_app_c_code: v.whats_app_c_code,
    };
    // only the changed fields, plus what is derived from them
    const data: any = this.changedOnly(f, all);
    const nothing = this.nothingChanged(f, data);
    if (nameChanged) data.user_full_name = `${fname} ${lname}`.trim();
    if (dobChanged) data.user_age = dob.isValid() ? moment().diff(dob, 'years') : null;
    data.user_has_complete_profile = 1;
    this.saveSection('basic', () =>
      nothing ? of({ success: true, noChange: true }) :
      this.ApiParameterScript.updatedata('user_info', { data, whereConditions: { user_id: this.profile_id } }).pipe(
        // the login shows the same name
        switchMap((res: any) =>
          res?.success && nameChanged
            ? this.ApiParameterScript.updatedata('auth_user', {
                data: { auth_name: data.user_full_name },
                whereConditions: { auth_ID: this.profile_id },
              }).pipe(map(() => res))
            : of(res)
        )
      )
    );
  }

  religionDetailsForm() {
    const v: any = this.user_religionDetailsForm.getRawValue();
    this.saveSection('religion', () =>
      this.upsert('user_religion', 'user_ID', this.user_religionDetailsForm, {
        user_religion: v.user_religion,
        user_caste: v.user_caste,
        user_subcaste: v.user_subcaste,
        completed: 1,
      })
    );
  }

  updateEducation_ocupation() {
    const f = this.education_occupationDetailsForm;
    this.saveSection('education', () => this.upsert('user_education_occupations', 'user_ID', f, { ...f.getRawValue(), completed: 1 }));
  }

  updateLocationForm() {
    const f = this.locationDetailsForm;
    this.saveSection('location', () => this.upsert('user_locations', 'user_ID', f, { ...f.getRawValue(), completed: 1 }));
  }

  /** "Same as current address": copies it (or empties the permanent one); those fields count as changed. */
  onchangeAddress() {
    const f = this.locationDetailsForm;
    const v = f.getRawValue();
    const same = v.user_current_and_permanent_address_same == 'Yes';
    if (same) {
      this.stateOption1 = this.stateOption;
      this.cityOption1 = this.cityOption;
    }
    f.patchValue({
      user_Permanent_country: same ? v.user_country : null,
      user_Permanent_state: same ? v.user_state : null,
      user_Permanent_city: same ? v.user_city : null,
      user_Permanent_Address: same ? v.user_Address : null,
    });
    ['user_Permanent_country', 'user_Permanent_state', 'user_Permanent_city', 'user_Permanent_Address'].forEach((c) => f.get(c)?.markAsDirty());
    this.keepSavedValues();
  }

  updatefamilyDetailsForm() {
    const f = this.userFamilyDetailsForm;
    this.saveSection('family', () => this.upsert('user_family', 'user_ID', f, { ...f.getRawValue(), completed: 1 }));
  }

  diethobbiesForm() {
    const f = this.habitHobbiesForm;
    this.saveSection('lifestyle', () => this.upsert('user_diet_hobbies', 'user_ID', f, { ...f.getRawValue(), completed: 1 }));
  }

  userAboutFormSubmit() {
    const f = this.userAboutDetailsForm;
    this.saveSection('about', () =>
      this.upsert('user_about', 'user_ID', f, { user_about: String(f.getRawValue().user_about || '').trim(), completed: 1 })
    );
  }

  userPhysicaldetalsForm() {
    const f = this.physicalDeatilsForm;
    this.saveSection('physical', () => this.upsert('user_physical_details', 'user_ID', f, { ...f.getRawValue(), completed: 1 }));
  }

  onUpload(event: any) {
    var res = event.originalEvent['body'];

    if (res.success) {
      this.selecteduploadedFiles = [];
      var getAllFile = res['data'] ? res['data'] : '';
      var uloadedImageFile = getAllFile.split(',');

      this.profileImage = `${this.appservices.getFilePath()}storage/${
        uloadedImageFile[0]
      }`;
      uloadedImageFile.forEach((img: any) => {
        this.images.push({
          previewImageSrc: `${this.appservices.getFilePath()}storage/${img}`,
          thumbnailImageSrc: `${this.appservices.getFilePath()}storage/${img}`,
          alt: '01673172483.jpg',
          title: '01673172483.jpg',
        });
      });
      for (let file of event.files) {
        this.uploadedFiles.push(file);
      }

      Swal.fire('Success', res.message, 'success');

      // this.messageService.add({ severity: 'success', summary: 'success', detail: res.msg });
    } else {
      Swal.fire(res.message, 'Please Try After Follow Instruction', 'error');
      // this.messageService.add({ severity: 'error', summary: 'error', detail: res.msg });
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
  /** Approve & Activate: the server refuses a member who is already activated (no second plan). */
  async activeAccount(): Promise<void> {
    if (this.busy['activate']) return;
    this.busy['activate'] = true;
    const res = await this.alert.confirmAction({
      title: 'Approve this member?',
      text: `${this.view?.name || this.profile_id} is approved and the default membership plan is activated.`,
      confirmText: 'Approve & Activate',
      action: () => this.api.userActivation({ id: this.profile_id }),
      successTitle: 'Member approved',
    });
    this.busy['activate'] = false;
    if (res) this.reloadMember();
  }

  public viewMemberimages() {
    const modalRef = this.modalService.open(ImageViewOperationComponent, {
      size: 'xl',
      scrollable: true,
    });
    modalRef.componentInstance.user_id = this.profile_id;
    modalRef.hidden.subscribe(() => this.reloadMember()); // approvals / profile picture changed there
  }

  /** Options of a list that depends on a saved parent value; none when the parent is empty. */
  private dependentList(table: string, where: any, label: (o: any) => any, activeOnly = false): Observable<{ name: any }[]> {
    return this.ApiParameterScript.fetchdata(table, { projection: ['*'], whereConditions: where }).pipe(
      map((res: any) =>
        res?.success && Array.isArray(res.data)
          ? res.data
              .filter((o: any) => !activeOnly || o.status == 1)
              .map((o: any) => ({ name: label(o) }))
              .sort((a: any, b: any) => String(a.name).localeCompare(String(b.name)))
          : []
      ),
      catchError(() => of([]))
    );
  }

  private subcasteOptions$(caste: any): Observable<{ name: any }[]> {
    return caste ? this.dependentList('sub_cast', { cast_name: caste }, (o) => o.sub_cast_name, true) : of([]);
  }

  private stateOptions$(country: any): Observable<{ name: any }[]> {
    return country ? this.dependentList('state', { country_name: country, status: 1 }, (o) => o.name) : of([]);
  }

  /** Cities are not filtered on status: most city rows have status 0 and members' saved cities are among them. */
  private cityOptions$(state: any): Observable<{ name: any }[]> {
    return state ? this.dependentList('city', { state_name: state }, (o) => o.city_name) : of([]);
  }

  /** Loads a dependent list after the admin changed its parent (the last change wins). */
  private reloadList(list: 'religionSubcasteOptions' | 'stateOption' | 'cityOption' | 'stateOption1' | 'cityOption1', source: Observable<any[]>): void {
    this.dependentSubs[list]?.unsubscribe();
    this.dependentSubs[list] = source.subscribe((items) => ((this as any)[list] = items));
    this.memberSubs.add(this.dependentSubs[list]);
  }

  /** Children are cleared only here, on the admin's own change, never while a saved profile is bound. */
  private clearControls(form: FormGroup, names: string[]): void {
    for (const n of names) {
      const c = form.get(n);
      if (c && c.value !== null && c.value !== '') {
        c.setValue(null);
        c.markAsDirty();
      }
    }
  }

  onCasteChange(): void {
    this.clearControls(this.user_religionDetailsForm, ['user_subcaste']);
    this.reloadList('religionSubcasteOptions', this.subcasteOptions$(this.user_religionDetailsForm.value.user_caste));
  }

  onCountryChange(permanent = false): void {
    const f = this.locationDetailsForm;
    const [country, state, city] = permanent
      ? ['user_Permanent_country', 'user_Permanent_state', 'user_Permanent_city']
      : ['user_country', 'user_state', 'user_city'];
    this.clearControls(f, [state, city]);
    this.reloadList(permanent ? 'cityOption1' : 'cityOption', of([]));
    this.reloadList(permanent ? 'stateOption1' : 'stateOption', this.stateOptions$(f.get(country)?.value));
  }

  onStateChange(permanent = false): void {
    const f = this.locationDetailsForm;
    const [state, city] = permanent ? ['user_Permanent_state', 'user_Permanent_city'] : ['user_state', 'user_city'];
    this.clearControls(f, [city]);
    this.reloadList(permanent ? 'cityOption1' : 'cityOption', this.cityOptions$(f.get(state)?.value));
  }

  loadUploadComponent() {
    const modalRef = this.modalService.open(ImageCroperComponent, {
      // size: 'xl',
      // backdrop: false,
      // scrollable: true,
      size: 'xl',
      centered: true,
      scrollable: true,
      backdrop: false,
      windowClass: 'custom-backdrop',
      backdropClass: 'custom-backdrop-border',
    });
    modalRef.componentInstance.user_id = this.profile_id;
    modalRef.hidden.subscribe(() => this.reloadMember()); // new photo uploaded there
  }
  getAllDataById(id: any) {
    this.memberSubs.add(
      this.commonservice.getAllDataById({ id }).subscribe((res: any) => {
        if (id === this.profile_id && res?.status) {
          this.finaldata = res['data'][0];
        }
      })
    );
  }

  icone() {
    this.ApiParameterScript.fetchdata('logo_table', {
      projection: ['*'],
      whereConditions: { status: 1 },
    }).subscribe((res: any) => {
      if (res.success && res['data'].length > 0) {
        this.logo = res['data'][0].image;
      }
    });
  }

  calculateAge(birthday: Date): number {
    birthday = new Date(birthday);
    const ageDifMs: number = Date.now() - birthday.getTime();
    const ageDate: Date = new Date(ageDifMs);
    return Math.abs(ageDate.getUTCFullYear() - 1970);
  }
  public generatePDF() {
    if (this.busy['pdf']) return;
    let param = {
      user_id: this.profile_id,
      filepath: environment.filePath,
    };
    this.busy['pdf'] = true;
    this.commonservice.generatepdf(param).subscribe({
      next: (res: any) => {
        this.busy['pdf'] = false;
        saveAs(res, this.profile_id + '.pdf');
      },
      error: () => {
        this.busy['pdf'] = false;
        this.toast('error', 'The biodata PDF could not be generated.');
      },
    });
  }
  shareData() {
    if (!this.finaldata) {
      this.toast('warning', 'Member details are still loading. Please try again.');
      return;
    }
    let query = `SELECT phone_no FROM social_media_links WHERE id = 1`;
    this.ApiParameterScript.fetchDataFormQuery(query).subscribe((res: any) => {
      if (res.success && res['data'].length > 0) {
        let firstdob = _.split(this.finaldata.user_dob, '-');
        let dob = firstdob[2] + '-' + firstdob[1] + '-' + firstdob[0];

        let type1 = this.finaldata.user_gender == 'Female' ? 'Bride' : 'Groom';
        let type2 = this.finaldata.user_gender == 'Female' ? 'Groom' : 'Bride';
        let link = environment.fontendUrl+'v1/member-profile/' + this.finaldata.auth_ID;
        let phoneNo = res['data'][0].phone_no;
        phoneNo = phoneNo.replace('+91', '').trim();
        let details = `
           Required ${type2}
                <br><br>
             <i class="fa fa-arrow-down" aria-hidden="true"></i> Details Of ${type1} <i class="fa fa-arrow-down" aria-hidden="true"></i>
             <br>
               DOB:- ${this.finaldata.user_dob == null ? 'NOT UPDATE' : dob}
            <br>
            MOBILE NO:- ${phoneNo}
            <br>
            HEIGHT:- ${
              this.finaldata.user_height == null
                ? 'NOT UPDATE'
                : this.cmToFeetInches(this.finaldata.user_height).feet +
                  ' ft ' +
                  this.cmToFeetInches(this.finaldata.user_height).inches +
                  ' in'
            }
<br>
COLOUR:- ${
          this.finaldata.user_complextion == null
            ? 'NOT UPDATE'
            : _.escape(this.finaldata.user_complextion)
        }
<br>
CAST:- ${
          this.finaldata.user_caste == null
            ? 'NOT UPDATE'
            : _.escape(this.finaldata.user_caste)
        }\n
<br>
RASI:- ${
          this.finaldata.user_zodiacs == null
            ? 'NOT UPDATE'
            : _.escape(this.finaldata.user_zodiacs)
        }
<br>
QUALIFICATION:- ${
          this.finaldata.user_highest_education == null
            ? 'NOT UPDATE'
            : _.escape(this.finaldata.user_highest_education)
        }
<br>
OCCUPATION:- ${
          this.finaldata.user_occupation == null
            ? 'NOT UPDATE'
            : _.escape(this.finaldata.user_occupation)
        }
<br>
DESIGNATION:- ${
              this.finaldata.user_deg == null
                ? 'NOT UPDATE'
                : _.escape(this.finaldata.user_deg)
            }
<br>
JOB LOCATION:- ${
          this.finaldata.user_occupation_location == null
            ? 'NOT UPDATE'
            : _.escape(this.finaldata.user_occupation_location)
        }
<br>
ANNUAL INCOME:- ${
          this.finaldata.user_anual_income == null
            ? 'NOT UPDATE'
            : this.finaldata.user_anual_income == 0
            ? 'NO INCOME'
            : this.formatIncome(this.finaldata.user_anual_income * 100000)
        }
<br>
HOME TOWN:- ${
          this.finaldata.user_Permanent_city == null
            ? 'NOT UPDATE'
            : this.finaldata?.user_Permanent_city
        }
<br>
FATHER OCCUPATION:-${
          this.finaldata.user_father_occupation == null
            ? 'NOT UPDATE'
            : this.finaldata?.user_father_occupation
        }
<br>
MOTHER OCCUPATION:-${
          this.finaldata.user_mothers_occupation == null
            ? 'NOT UPDATE'
            : _.escape(this.finaldata.user_mothers_occupation)
        }
<br>
UNMARRIED BROTHER:-${
          this.finaldata.user_no_of_unmarried_brother == null
            ? 'NOT UPDATE'
            : _.escape(this.finaldata.user_no_of_unmarried_brother)
        }
<br>
MARRIED BROTHER:-${
          this.finaldata.user_no_of_married_brother == null
            ? 'NOT UPDATE'
            : _.escape(this.finaldata.user_no_of_married_brother)
        }
<br>
UNMARRIED SISTER:-${
          this.finaldata.user_no_of_unmarried_sister == null
            ? 'NOT UPDATE'
            : _.escape(this.finaldata.user_no_of_unmarried_sister)
        }
<br>
MARRIED SISTER:-${
          this.finaldata.user_no_of_married_sister == null
            ? 'NOT UPDATE'
            : _.escape(this.finaldata.user_no_of_married_sister)
        }
<br>
CLICK HERE FOR MORE INFORMATION WITH PHOTO
<br>
<a href="https://wa.me?text=${link}">${link}</a>
`;

        Swal.fire({
          html: `<div>${details}</div>`,
          showCancelButton: true,
          confirmButtonText: 'Copy Details',
        }).then((result) => {
          if (result.isConfirmed) {
            // let  textToCopy= details;
            let textToCopy = `
Required ${type2}\n
Details of ${type1}\n
MOBILE NO:- ${phoneNo}
DOB:- ${this.finaldata.user_dob == null ? 'NOT UPDATE' : dob}
HEIGHT:- ${
              this.finaldata.user_height == null
                ? 'NOT UPDATE'
                : this.cmToFeetInches(this.finaldata.user_height).feet +
                  ' ft ' +
                  this.cmToFeetInches(this.finaldata.user_height).inches +
                  ' in'
            }
COLOUR:- ${
              this.finaldata.user_complextion == null
                ? 'NOT UPDATE'
                : this.finaldata.user_complextion
            }
CAST:- ${
              this.finaldata.user_caste == null
                ? 'NOT UPDATE'
                : this.finaldata.user_caste
            }
RASI:- ${
              this.finaldata.user_zodiacs == null
                ? 'NOT UPDATE'
                : this.finaldata.user_zodiacs
            }
QUAL:-${
              this.finaldata.user_highest_education == null
                ? 'NOT UPDATE'
                : this.finaldata.user_highest_education
            }
OCC:- ${
              this.finaldata.user_occupation == null
                ? 'NOT UPDATE'
                : this.finaldata.user_occupation
            }
DESIG :- ${
              this.finaldata.user_deg == null
                ? 'NOT UPDATE'
                : this.finaldata.user_deg
            }
JOB LOCATION:- ${
              this.finaldata.user_occupation_location == null
                ? 'NOT UPDATE'
                : this.finaldata.user_occupation_location
            }
ANNUAL INCOME:- ${
              this.finaldata.user_anual_income == null
                ? 'NOT UPDATE'
                : this.finaldata.user_anual_income == 0
                ? 'NO INCOME'
                : this.formatIncome(this.finaldata.user_anual_income * 100000)
            }
HOME TOWN:- ${
              this.finaldata.user_Permanent_city == null
                ? 'NOT UPDATE'
                : this.finaldata.user_Permanent_city
            }
FATHER OCC:-${
              this.finaldata.user_father_occupation == null
                ? 'NOT UPDATE'
                : this.finaldata.user_father_occupation
            }
MOTHER OCC:-${
              this.finaldata.user_mothers_occupation == null
                ? 'NOT UPDATE'
                : this.finaldata.user_mothers_occupation
            }
UNMARRIED BROTHER:-${
              this.finaldata.user_no_of_unmarried_brother == null
                ? 'NOT UPDATE'
                : this.finaldata.user_no_of_unmarried_brother
            }
MARRIED BROTHER:-${
              this.finaldata.user_no_of_married_brother == null
                ? 'NOT UPDATE'
                : this.finaldata.user_no_of_married_brother
            }
UNMARRIED SISTER:-${
              this.finaldata.user_no_of_unmarried_sister == null
                ? 'NOT UPDATE'
                : this.finaldata.user_no_of_unmarried_sister
            }
MARRIED SISTER:-${
              this.finaldata.user_no_of_married_sister == null
                ? 'NOT UPDATE'
                : this.finaldata.user_no_of_married_sister
            }
CLICK HERE FOR MORE INFORMATION WITH PHOTO
${link}
    `;
            navigator.clipboard
              .writeText(textToCopy)
              .then(() => {
                Swal.fire(
                  'Copied!',
                  'Details have been copied to the clipboard',
                  'success'
                );
              })
              .catch((err) => {
                Swal.fire('Error', 'Failed to copy details', 'error');
              });
          }
        });
      }
    });
  }

  /** "Update Phone / Email": reloads the profile only when something was changed. */
  check() {
    const m = this.overview?.member || {};
    const dialogRef = this.dialog.open(EmailphonecheckComponent, {
      width: '460px',
      maxWidth: '95vw',
      autoFocus: false,
      data: {
        id: this.profile_id,
        phone: this.profileDetailsForm.value.profile_phone || m.user_phone_no || '',
        email: this.profileDetailsForm.value.profile_email || m.user_email || '',
        c_code: this.basicDetailsForm.value.country_code || m.country_code || '91',
      },
      disableClose: true,
    });
    dialogRef.afterClosed().subscribe((changed) => {
      if (changed) this.reloadMember();
    });
  }
  cmToFeetInches(cm: any) {
    const inches = cm / 2.54;
    const feet = Math.floor(inches / 12);
    const remainingInches = inches % 12;
    return { feet: feet, inches: remainingInches.toFixed(0) };
  }
  generateAboutUs(): void {
    // Generate the content for the "About Me" textarea (replace this with your actual content generation logic)
    let aboutMeContent =
      "I'm a [Your Age] year old [Your Gender], residing in [Your Current Location]. Professionally, I'm a [Your Occupation] with [Number of Years] years of experience. I'm passionate about [Your Interests/Hobbies] and value spending quality time with loved ones. I'm [Personality Trait 1], [Personality Trait 2], and [Personality Trait 3]. Seeking a life partner who shares similar values, respects traditions, and believes in mutual understanding. I believe in the sanctity of marriage and look forward to building a loving, respectful, and fulfilling relationship based on trust and companionship.";
    this.userAboutDetailsForm.patchValue({
      user_about: aboutMeContent,
    });
  }
  formatIncome(income: any) {
    const incomeInLakhs = income / 100000;
    if (incomeInLakhs >= 1) {
      return `${incomeInLakhs.toFixed(0)} lakh`;
    } else {
      const incomeInThousands = income / 1000;
      return `${incomeInThousands.toFixed(0)} thousand`;
    }
  }
}
