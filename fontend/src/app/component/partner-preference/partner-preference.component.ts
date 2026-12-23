import { Component, ElementRef, EventEmitter, Input, OnDestroy, OnInit, Output } from '@angular/core';
import { FormGroup, FormControl, Validators } from '@angular/forms';
import { Observable, Subscription, forkJoin, of } from 'rxjs';
import { map } from 'rxjs/operators';
import { ApiParameterScript } from 'src/app/script/api-parameter';
import { AppService } from 'src/app/services/app.service';
import Swal from 'sweetalert2';
import { AbstractControl, ValidatorFn } from '@angular/forms';
import { NgbModal } from '@ng-bootstrap/ng-bootstrap';
import { ValidationAlertComponent } from 'src/app/shared/validation-alert/validation-alert.component';
import { LocationService } from 'src/app/shared/pb-search/location.service';
import { incomeOptions } from 'src/app/shared/occupation-rules';

/** Multi-select preference keys: saved as arrays of names. */
const MULTI_KEYS = [
  'user_marital_status', 'user_religion', 'user_cast', 'user_country', 'user_state', 'user_city',
  'user_employed_In', 'user_occupation', 'user_mother_toungh', 'user_nakshatra', 'user_zodiacs', 'user_gotra',
  'user_complextion', 'user_body_type', 'user_highest_education', 'user_deg', 'user_family_value', 'user_family_status',
];

const filled = (v: any) => v !== null && v !== undefined && v !== '';

/**
 * Min/max pairs must be ascending. Age and height must be strictly increasing (as before);
 * income is only checked once both ends are chosen. Errors sit on the form itself, so they are
 * recomputed on every change instead of being overwritten by the next control update.
 */
const rangeValidator: ValidatorFn = (group: AbstractControl) => {
  const v = group.value || {};
  const errors: Record<string, boolean> = {};
  if (filled(v.from_user_age) && filled(v.to_user_age) && Number(v.from_user_age) >= Number(v.to_user_age)) {
    errors['ageRange'] = true;
  }
  if (filled(v.user_min_height) && filled(v.user_max_height) && Number(v.user_min_height) >= Number(v.user_max_height)) {
    errors['heightRange'] = true;
  }
  if (filled(v.user_min_anual_income) && filled(v.user_max_anual_income)
    && Number(v.user_min_anual_income) >= Number(v.user_max_anual_income)) {
    errors['incomeRange'] = true;
  }
  return Object.keys(errors).length ? errors : null;
};

@Component({
  selector: 'app-partner-preference',
  templateUrl: './partner-preference.component.html',
  styleUrls: ['./partner-preference.component.scss'],
})
export class PartnerPreferenceComponent implements OnInit, OnDestroy {
  @Input() showOnlyRegistrationPage: boolean = false;
  /** Shown inside the My Profile "Partner Preferences" tab: no page header (the tab names it). */
  @Input() embedded = false;
  /** Emits the saved preferences after a successful save. */
  @Output() saved = new EventEmitter<any>();
  motherTounghOptions: any[] = [];
  /** true while a save request is in flight (blocks double submits) */
  saving = false;
  /** true until the saved preferences have been read */
  loading = true;
  get ageerrormsg(): boolean { return this.partnerPreferenceForm.hasError('ageRange'); }
  get highterror(): boolean { return this.partnerPreferenceForm.hasError('heightRange'); }
  get anualincomeerroe(): boolean { return this.partnerPreferenceForm.hasError('incomeRange'); }
  private stateReq?: Subscription;
  private cityReq?: Subscription;
  private prefReq?: Subscription;
  private rangeSubs = new Subscription();
  /** Options for "To Age" / "Max Height": only values above the chosen lower bound (see watchRanges). */
  toAgeOptions: any[] = [];
  maxHeightOptions: any[] = [];
  countryOption: any = [{ name: 'India' }];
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

  stateOption: any = [
    { name: 'Andhra Pradesh' },
    { name: 'Arunachal Pradesh' },
    { name: 'Assam' },
    { name: 'Bihar' },
    { name: 'Chhattisgarh' },
    { name: 'Goa' },
    { name: 'Gujarat' },
    { name: 'Haryana' },
    { name: 'Himachal Pradesh' },
    { name: 'Jharkhand' },
    { name: 'Karnataka' },
    { name: 'Kerala' },
    { name: 'Madhya Pradesh' },
    { name: 'Maharashtra' },
    { name: 'Manipur' },
    { name: 'Meghalaya' },
    { name: 'Mizoram' },
    { name: 'Nagaland' },
    { name: 'Odisha' },
    { name: 'Punjab' },
    { name: 'Rajasthan' },
    { name: 'Sikkim' },
    { name: 'Tamil Nadu' },
    { name: 'Telangana' },
    { name: 'Tripura' },
    { name: 'Uttar Pradesh' },
    { name: 'Uttarakhand' },
    { name: 'West Bengal' },
  ];
  cityOption: any = [
    { name: 'Puri' },
    { name: 'Khordha' },
    { name: 'Cuttack' },
    { name: 'Bhubaneswar' },
    { name: 'Mumbai' },
    { name: 'Delhi' },
    { name: 'Bangalore' },
    { name: 'Kolkata' },
    { name: 'Chennai' },
    { name: 'Hyderabad' },
    { name: 'Ahmedabad' },
    { name: 'Pune' },
    { name: 'Surat' },
    { name: 'Jaipur' },
    { name: 'Lucknow' },
    { name: 'Kanpur' },
    { name: 'Nagpur' },
    { name: 'Patna' },
    { name: 'Indore' },
    { name: 'Vadodara' },
    { name: 'Bhopal' },
    { name: 'Coimbatore' },
    { name: 'Ludhiana' },
    { name: 'Kochi' },
    { name: 'Visakhapatnam' },
    { name: 'Agra' },
    { name: 'Varanasi' },
    { name: 'Madurai' },
    { name: 'Meerut' },
    { name: 'Nashik' },
    { name: 'Rajkot' },
    { name: 'Amritsar' },
    { name: 'Srinagar' },
    { name: 'Aurangabad' },
  ];

  religionOptions: any = [
    { name: 'Hinduism' },
    { name: 'Islam' },
    { name: 'Christianity' },
    { name: 'Sikhism' },
    { name: 'Buddhism' },
    { name: 'Jainism' },
    { name: 'Zoroastrianism' },
    { name: "Bahá'í Faith" },
    { name: 'Judaism' },
  ];
  religionCasteOptions: any = [
    { name: 'Hinduism' },
    { name: 'Islam' },
    { name: 'Christianity' },
    { name: 'Sikhism' },
    { name: 'Buddhism' },
    { name: 'Jainism' },
    { name: 'Zoroastrianism' },
    { name: "Bahá'í Faith" },
    { name: 'Judaism' },
  ];

  religionSubcasteOptions: any = [
    { name: 'Hinduism' },
    { name: 'Islam' },
    { name: 'Christianity' },
    { name: 'Sikhism' },
    { name: 'Buddhism' },
    { name: 'Jainism' },
    { name: 'Zoroastrianism' },
    { name: "Bahá'í Faith" },
    { name: 'Judaism' },
  ];
  Mangalik: any = [{ name: 'Yes' }, { name: 'No' }];

  maritalOptions: any = [
    { name: 'Single' },
    { name: 'Married' },
    { name: 'Divorced' },
    { name: 'Widowed' },
    { name: 'Separated' },
  ];

  ageOptions: any[] = [
    { name: 18 },
    { name: 19 },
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
    // { name: 61 },
    // { name: 62 },
    // { name: 63 },
    // { name: 64 },
    // { name: 65 },
    // { name: 66 },
    // { name: 67 },
    // { name: 68 },
    // { name: 69 },
    // { name: 70 },
    // { name: 71 },
    // { name: 72 },
    // { name: 73 },
    // { name: 74 },
    // { name: 75 },
    // { name: 76 },
    // { name: 77 },
    // { name: 78 },
    // { name: 79 },
    // { name: 80 },
    // { name: 81 },
    // { name: 82 },
    // { name: 83 },
    // { name: 84 },
    // { name: 85 },
    // { name: 86 },
    // { name: 87 },
    // { name: 88 },
    // { name: 89 },
    // { name: 90 },
    // { name: 91 },
    // { name: 92 },
    // { name: 93 },
    // { name: 94 },
    // { name: 95 },
    // { name: 96 },
    // { name: 97 },
    // { name: 98 },
    // { name: 99 },
    // { name: 100 }
  ];

  Colouroption = [
    { name: 'Wheatish' },
    { name: 'Very Fair' },
    { name: 'Fair' },
    { name: 'Wheatish Brown' },
    { name: 'Dark' },
  ];
  Bodytypeoption = [
    { name: 'Average' },
    { name: 'Heavy' },
    { name: 'Slim' },
    { name: 'Athletic' },
  ];
  FamilyValue: any = [
    { name: 'Traditional' },
    { name: 'Moderate' },
    { name: 'Doesnot Matter' },
  ];
  FamilyStatus: any = [
    { name: 'Rich' },
    { name: 'Middle Class' },
    { name: 'Upper Middle Class' },
    { name: 'Upper Class' },
    { name: 'Lower Middle Class' },
    { name: 'Upper-Lower Class' },
    { name: 'Lower Class' },
  ];
  Designation = [];
  Qulification = [];

  ocupationOptions: any = [];

  employeeInOptions: any = [];

  anualIncomeOptions: any = [];
  zodiacsOptions: any = [];
  nakshatraOptions: any = [];
  gotraOptions: any = [];
  public formLabels: any = {
    // Partner Preference Form
    user_ID: "User ID",
    user_min_height: "Minimum Height",
    user_max_height: "Maximum Height",
    user_religion: "Religion",
    user_country: "Country",
    user_marital_status: "Marital Status",
    user_state: "State",
    user_city: "City",
    user_employed_In: "Employment",
    user_occupation: "Occupation",
    user_mother_toungh: "Mother Tongue",
    user_min_anual_income: "Minimum Annual Income",
    user_max_anual_income: "Maximum Annual Income",
    user_nakshatra: "Nakshatra",
    user_zodiacs: "Zodiacs",
    user_gotra: "Gotra",
    to_user_age: "To Age",
    from_user_age: "From Age",
    user_cast: "Cast",
    user_complextion: "Complexion",
    user_body_type: "Body Type",
    user_highest_education: "Highest Education",
    user_deg: "Degree",
    user_family_value: "Family Value",
    user_family_status: "Family Status",
    user_mangalik: "Mangalik",
  };


  partnerPreferenceForm = new FormGroup({
    user_ID: new FormControl('', []),
    user_min_height: new FormControl('', [Validators.required]),
    user_max_height: new FormControl('', [Validators.required]),
    user_religion: new FormControl('', [Validators.required]),
    user_country: new FormControl(''),
    user_marital_status: new FormControl('', [Validators.required]),
    user_state: new FormControl(''),
    user_city: new FormControl(''),
    user_employed_In: new FormControl(''),
    user_occupation: new FormControl(''),
    user_mother_toungh: new FormControl(''),
    user_min_anual_income: new FormControl(''),
    user_max_anual_income: new FormControl(''),
    user_nakshatra: new FormControl(''),
    user_zodiacs: new FormControl(''),
    user_gotra: new FormControl(''),
    to_user_age: new FormControl('', [Validators.required]),
    from_user_age: new FormControl('', [Validators.required]),
    user_cast: new FormControl('', [Validators.required]),
    user_complextion: new FormControl(''),
    user_body_type: new FormControl(''),
    user_highest_education: new FormControl(''),
    user_deg: new FormControl(''),
    user_family_value: new FormControl(''),
    user_family_status: new FormControl(''),
    user_mangalik: new FormControl(''),
  }, { validators: [rangeValidator] });
  cast: any = [];
  constructor(
    private ApiParameterScript: ApiParameterScript,
    private appservices: AppService,
    private modalService:NgbModal,
    private locations: LocationService,
    private host: ElementRef<HTMLElement>
  ) {}

  ngOnDestroy(): void {
    this.stateReq?.unsubscribe();
    this.cityReq?.unsubscribe();
    this.prefReq?.unsubscribe();
    this.rangeSubs.unsubscribe();
  }

  /**
   * "To Age" lists only ages above "From Age", and "Max Height" only heights above "Min Height".
   * When the member picks a new lower value that makes the upper one invalid, the upper one is
   * cleared so they choose again. Saved values loaded from the API are never cleared.
   */
  private watchRanges(): void {
    const f = this.partnerPreferenceForm.controls;
    const sync = (lowKey: 'from_user_age' | 'user_min_height', highKey: 'to_user_age' | 'user_max_height',
      all: any[], valueOf: (o: any) => any, set: (list: any[]) => void) => {
      const low = f[lowKey].value;
      const list = filled(low) ? all.filter((o) => Number(valueOf(o)) > Number(low)) : all;
      set(list);
      const high = f[highKey].value;
      if (f[lowKey].dirty && filled(high) && filled(low) && Number(high) <= Number(low)) {
        f[highKey].setValue('');
        f[highKey].markAsTouched();
      }
    };
    const age = () => sync('from_user_age', 'to_user_age', this.ageOptions, (o) => o.name, (l) => (this.toAgeOptions = l));
    const height = () => sync('user_min_height', 'user_max_height', this.heightOptions, (o) => o.value, (l) => (this.maxHeightOptions = l));
    age();
    height();
    this.rangeSubs.add(f.from_user_age.valueChanges.subscribe(age));
    this.rangeSubs.add(f.user_min_height.valueChanges.subscribe(height));
  }

  /** Reads the member's saved preferences into the form, then loads the matching state / city lists. */
  loadPreference(): void {
    const profileId = this.appservices.authStatus?.profile_id;
    if (!profileId) { this.loading = false; return; }
    this.prefReq?.unsubscribe();
    this.prefReq = this.ApiParameterScript.fetchdata('user_partnerpreference', {
      projection: ['*'],
      whereConditions: { user_ID: profileId },
    }).subscribe({
      next: (res: any) => {
        this.loading = false;
        const row = res?.success ? res['data']?.[0] : null;
        if (!row) { this.getstatefilter(this.partnerPreferenceForm.value.user_country); return; }
        let saved: any = {};
        try { saved = JSON.parse(row['json_data'] || '{}') || {}; } catch { saved = {}; }
        // older rows may hold a single name instead of a list
        for (const key of MULTI_KEYS) {
          const v = saved[key];
          if (typeof v === 'string') saved[key] = v.trim() ? [v.trim()] : [];
        }
        this.partnerPreferenceForm.patchValue(saved);
        this.getstatefilter(this.partnerPreferenceForm.value.user_country);
      },
      error: () => { this.loading = false; },
    });
  }

  ngOnInit(): void {
    this.watchRanges();
    this.loadPreference();

    this.ApiParameterScript.fetchdata('occupation', {
      projection: ['*'],
      whereConditions: { status: 1 },
    }).subscribe((res: any) => {
      if (res.success && res['data'].length > 0) {
        this.ocupationOptions = res['data'].map((obj: any) => {
          if (obj.status == 1) {
            return { name: obj.occupation_name };
          } else {
            return null;
          }
        });
        this.ocupationOptions.sort((a: any, b: any) =>
          a?.name.localeCompare(b?.name)
        );
      }
    });
    this.ApiParameterScript.fetchdata('annual_income', {
      projection: ['*'],
      whereConditions: { status: 1 },
    }).subscribe((res: any) => {
      if (res.success && res['data'].length > 0) {
        // low to high by amount (shared/occupation-rules.ts); numeric values for p-dropdown
        this.anualIncomeOptions = incomeOptions(res['data'])
          .filter((o) => Number.isFinite(o.amount))
          .map((o) => ({ name: o.name, value: o.amount }));
      }
    });

    this.ApiParameterScript.fetchdata('mother_tongue', {
      projection: ['*'],whereConditions: { status: 1 }
    }).subscribe((res: any) => {
      if (res.success && res['data'].length > 0) {
        this.motherTounghOptions = res['data'].map((obj: any) => {
          if (obj.status == 1) {
            return { name: obj.mother_tongue_name };
          } else {
            return null;
          }
        });
        this.motherTounghOptions.sort((a: any, b: any) =>
          a.name.localeCompare(b.name)
        );
      }
    });

    this.ApiParameterScript.fetchdata('employer_in', {
      projection: ['*'],whereConditions: { status: 1 }
    }).subscribe((res: any) => {
      if (res.success && res['data'].length > 0) {
        this.employeeInOptions = res['data'].map((obj: any) => {
          if (obj.status == 1) {
            return { name: obj.Employer_in_name };
          } else {
            return null;
          }
        });
        this.employeeInOptions.sort((a: any, b: any) =>
          a.name.localeCompare(b.name)
        );
      }
    });
    this.ApiParameterScript.fetchdata('religion', {
      projection: ['*'],whereConditions: { status: 1 }
    }).subscribe((res: any) => {
      if (res.success && res['data'].length > 0) {
        this.religionOptions = res['data'].map((obj: any) => {
          if (obj.status == 1) {
            return { name: obj.religion_name };
          } else {
            return null;
          }
        });
        this.religionOptions.sort((a: any, b: any) =>
          a.name.localeCompare(b.name)
        );
      }
    });
    this.ApiParameterScript.fetchdata(
      'country',
      { projection: ['*'], whereConditions: { status: 1 } },
      0,
      250
    ).subscribe((res: any) => {
      if (res.success && res['data'].length > 0) {
        this.countryOption = res['data'].map((obj: any) => {
          if (obj.status == 1) {
            return { name: obj.name };
          } else {
            return null;
          }
        });
        this.countryOption.sort((a: any, b: any) =>
          a.name.localeCompare(b.name)
        );
      }
    });
    this.ApiParameterScript.fetchdata('gotra', {
      projection: ['*'],
      whereConditions: { status: 1 },
    }).subscribe((res: any) => {
      if (res.success && res['data'].length > 0) {
        this.gotraOptions = res['data'].map((obj: any) => {
          if (obj.status == 1) {
            return { name: obj.name };
          } else {
            return null;
          }
        });
        this.gotraOptions.sort((a: any, b: any) =>
          a.name.localeCompare(b.name)
        );
      }
    });
    this.ApiParameterScript.fetchdata('cast_table', {
      projection: ['*'],
      whereConditions: { status: 1 },
    }).subscribe((res: any) => {
      if (res.success && res['data'].length > 0) {
        this.cast = res['data'].map((obj: any) => {
          if (obj.status == 1) {
            return { name: obj.cast_name };
          } else {
            return null;
          }
        });
        this.cast = this.cast.filter(Boolean);
        this.cast.sort((a: any, b: any) => a.name.localeCompare(b.name));
      }
    });
    this.ApiParameterScript.fetchdata('nakshatra', {
      projection: ['*'],
      whereConditions: { status: 1 },
    }).subscribe((res: any) => {
      if (res.success && res['data'].length > 0) {
        this.nakshatraOptions = res['data'].map((obj: any) => {
          if (obj.status == 1) {
            return { name: obj.nakshatra_name };
          } else {
            return null;
          }
        });
        this.nakshatraOptions.sort((a: any, b: any) =>
          a.name.localeCompare(b.name)
        );
      }
    });
    this.ApiParameterScript.fetchdata('zodiacs', {
      projection: ['*'],
      whereConditions: { status: 1 },
    }).subscribe((res: any) => {
      if (res.success && res['data'].length > 0) {
        this.zodiacsOptions = res['data'].map((obj: any) => {
          if (obj.status == 1) {
            return {
              name: obj.name,
              display: `${obj.name} / ${obj.odia_name}`,
            };
          } else {
            return null;
          }
        });
        this.zodiacsOptions.sort((a: any, b: any) =>
          a.name.localeCompare(b.name)
        );
      }
    });

    this.ApiParameterScript.fetchdata('designation', {
      projection: ['*'],
      whereConditions: { status: 1 },
    }).subscribe((res: any) => {
      if (res.success && res['data'].length > 0) {
        this.Designation = res['data'].map((obj: any) => {
          if (obj.status == 1) {
            return {
              name: obj.designation,
            };
          } else {
            return null;
          }
        });
        this.Designation.sort((a: any, b: any) => a.name.localeCompare(b.name));
      }
    });
    this.ApiParameterScript.fetchdata('highest_education', {
      projection: ['*'],
      whereConditions: { status: 1 },
    }).subscribe((res: any) => {
      if (res.success && res['data'].length > 0) {
        this.Qulification = res['data'].map((obj: any) => {
          if (obj.status == 1) {
            return {
              name: obj.highest_education_name,
            };
          } else {
            return null;
          }
        });
        this.Qulification.sort((a: any, b: any) =>
          a.name.localeCompare(b.name)
        );
      }
    });
  }

  userupartnerpreferenceForm_submit() {
    if (this.saving) return;
    const form = this.partnerPreferenceForm;
    if (form.invalid) {
      form.markAllAsTouched();
      this.focusFirstInvalid();
      Swal.fire({
        icon: 'warning',
        title: 'Please check your preferences',
        text: this.ageerrormsg || this.highterror || this.anualincomeerroe
          ? 'Some minimum values are higher than their maximum. Please correct the highlighted fields.'
          : 'Please fill in the required fields marked with *.',
      });
      return;
    }
    const profileId = this.appservices.authStatus?.profile_id;
    if (!profileId) return;
    this.saving = true;
    const updateData = {
      data: form.value,
      whereConditions: { user_ID: profileId },
      isJsonData: true,
      jsonDataID: { user_ID: profileId },
    };
    this.ApiParameterScript.savedata('user_partnerpreference', updateData).subscribe({
      next: (res: any) => {
        this.saving = false;
        if (res?.success) {
          form.markAsPristine();
          this.saved.emit(form.value);
          Swal.fire({ icon: 'success', title: 'Preferences saved', text: res.message || 'Your partner preferences have been updated.' })
            .then(() => this.loadPreference());
        } else {
          Swal.fire({ icon: 'error', title: 'No Data Updated', text: res?.message || 'Your preferences could not be saved.' });
        }
      },
      error: () => {
        this.saving = false;
        Swal.fire({ icon: 'error', title: 'Could not save', text: 'Please check your connection and try again.' });
      },
    });
  }

  /** A control that is invalid and has been touched (or the form was submitted). */
  isBad(name: string): boolean {
    const c = this.partnerPreferenceForm.get(name);
    return !!c && c.invalid && c.touched;
  }

  /** Scrolls to and focuses the first field that needs attention. */
  private focusFirstInvalid(): void {
    setTimeout(() => {
      const el = this.host.nativeElement.querySelector<HTMLElement>('.pp__field.is-invalid');
      if (!el) return;
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      el.querySelector<HTMLElement>('input, [tabindex]')?.focus({ preventScroll: true });
    });
  }

  private asList(value: any): string[] {
    if (Array.isArray(value)) return value.filter((v) => filled(v)).map(String);
    return filled(value) ? [String(value)] : [];
  }

  /** Union of the lists for several parents (e.g. the states of every chosen country). Null when any list failed. */
  private union(parents: string[], load: (p: string) => Observable<string[] | null>): Observable<{ name: string }[] | null> {
    if (!parents.length) return of([]);
    return forkJoin(parents.map(load)).pipe(
      map((lists) => {
        if (lists.some((l) => l === null)) return null;
        const names = Array.from(new Set(([] as string[]).concat(...(lists as string[][]))));
        return names.sort((a, b) => a.localeCompare(b)).map((name) => ({ name }));
      })
    );
  }

  /** Drops chosen values that are no longer offered (e.g. a state of a country that was removed). */
  private prune(control: 'user_state' | 'user_city', options: { name: string }[]): void {
    const allowed = new Set(options.map((o) => o.name));
    const current = this.asList(this.partnerPreferenceForm.controls[control].value);
    const kept = current.filter((v) => allowed.has(v));
    if (kept.length !== current.length) this.partnerPreferenceForm.controls[control].setValue(kept as any);
  }

  /** Country → State: loads the states of the chosen countries, then refreshes the cities. */
  getstatefilter(country_name: any) {
    const countries = this.asList(country_name);
    this.stateReq?.unsubscribe();
    this.stateReq = this.union(countries, (c) => this.locations.statesOf(c)).subscribe((options) => {
      if (options === null) { this.getcityfilter(this.partnerPreferenceForm.value.user_state); return; } // request failed: keep the choices
      this.stateOption = options;
      this.prune('user_state', options);
      this.getcityfilter(this.partnerPreferenceForm.value.user_state);
    });
  }

  /** State → City: loads the cities of the chosen states. */
  getcityfilter(state_name: any) {
    const states = this.asList(state_name);
    this.cityReq?.unsubscribe();
    this.cityReq = this.union(states, (st) => this.locations.citiesOf(st)).subscribe((options) => {
      if (options === null) return;
      this.cityOption = options;
      this.prune('user_city', options);
    });
  }
  userupartnerpreferenceFormSubmitForReg() {
    if (this.saving) return;
    if (this.partnerPreferenceForm.valid) {
      this.saving = true;
      let updateData = {
        data: this.partnerPreferenceForm.value,
        whereConditions: { user_ID: this.appservices.authStatus.profile_id },
        isJsonData: true,
        jsonDataID: { user_ID: this.appservices.authStatus.profile_id },
      };
      this.ApiParameterScript.savedata(
        'user_partnerpreference',
        updateData
      ).subscribe((res: any) => {
        this.saving = false;
        if (res.success) {
          Swal.fire({
            title: `<strong style='color:#5c54a0; font-size:30px;'>${res.message}</strong>`,
            html: '<h2>Congratulation</h2> <div class="pyro"><div class="before"></div><div class="after"></div></div>',
            icon: 'success',
            // icon: 'success',
            // title: res.message,
            // text: 'success',
            allowOutsideClick: false,
          }).then((result) => {
            if (result.isConfirmed) {
              this.ApiParameterScript.getprofile({
                userid: this.appservices.authStatus.profile_id,
              }).subscribe((res: any) => {

                if (res.success) {
                  if (res?.user_profile_status == 'Completed') {
                    let change = {
                      data: {
                        user_all_table_complited: 1,
                      },
                      whereConditions: {
                        user_id: this.appservices.authStatus.profile_id,
                      },
                    };
                    this.ApiParameterScript.updatedata(
                      'user_info',
                      change
                    ).subscribe((res: any) => {

                      if (res.success) {

                          location.reload();
                      } else {
                        location.reload();
                      }
                    });
                  }else{
                    location.reload();
                  }
                }else{

                }
              });
            }
          });
        } else {
          Swal.fire('No Data Updated', res.message, 'error');
        }
      }, () => {
        this.saving = false;
        Swal.fire({ icon: 'error', title: 'Could not save', text: 'Please check your connection and try again.' });
      });
    } else {
      this.partnerPreferenceForm.markAllAsTouched();
      this.printInvalidFields(this.partnerPreferenceForm)
    }
  }

  printInvalidFields(form: FormGroup) {

    let invalidControls = [];
    let errorList: any[] = [];
    Object.keys(form.controls).map((control: any) => {

      if (!form.controls[control].valid) {
        var obj = { name: control, text: this.formLabels[control] }
        if (form.controls[control].errors !== null) {
          errorList.push({ obj: obj, value: form.controls[control].errors })
        }

      }

    })

    if (errorList.length > 0) {
      const alertModal = this.modalService.open(ValidationAlertComponent, { centered: true });
      alertModal.componentInstance.controls = form.controls;
      alertModal.componentInstance.invalidControls = errorList;

      alertModal.result.then((res: any) => {

        try {
          var doc: any = document.getElementById(errorList[0]['obj']['name'])

          // window.scroll({
          //   top:this.getTopOffset(doc),
          //   left:0,
          //   behavior:'smooth'
          // })
          document.getElementById(doc)?.focus()

        } catch (error) {


        }

      })

    }


  }
}
