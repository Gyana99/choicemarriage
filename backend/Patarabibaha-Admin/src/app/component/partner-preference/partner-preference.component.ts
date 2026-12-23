import { Component, Input, OnDestroy, OnInit } from '@angular/core';
import { Observable, Subscription, forkJoin, of } from 'rxjs';
import { catchError, finalize, map, switchMap } from 'rxjs/operators';
import { FormGroup, FormControl, Validators } from '@angular/forms';
import * as _ from 'lodash';
import { ApiParameterScript } from 'src/app/script/api-parameter';
import { AppService } from 'src/app/services/app.service';
import Swal from 'sweetalert2';
import { AbstractControl, ValidatorFn } from '@angular/forms';

@Component({
  selector: 'app-partner-preference',
  templateUrl: './partner-preference.component.html',
  styleUrls: ['./partner-preference.component.scss'],
})
export class PartnerPreferenceComponent implements OnInit, OnDestroy {
  @Input() showOnlyRegistrationPage: boolean = false;
  @Input() user_id:string
  motherTounghOptions: any[] = [];
  ageerrormsg:any = false;
  highterror:any = false;
  anualincomeerroe =  false;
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

   ageOptions:any[] = [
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

  partnerPreferenceForm = new FormGroup({
    user_ID: new FormControl('', []),
    user_min_height: new FormControl(''),
    user_max_height: new FormControl(''),
    user_religion: new FormControl(''),
    user_country: new FormControl(''),
    user_marital_status: new FormControl(''),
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
    to_user_age: new FormControl(''),
    from_user_age: new FormControl(''),
    user_cast: new FormControl(''),
    user_complextion: new FormControl(''),
    user_body_type: new FormControl(''),
    user_highest_education: new FormControl(''),
    user_deg: new FormControl(''),
    user_family_value: new FormControl(''),
    user_family_status: new FormControl(''),
    user_mangalik: new FormControl(''),
  });
  cast: any = [];
  constructor(
    private ApiParameterScript: ApiParameterScript,
    private appservices: AppService
  ) {}

  /** True until the saved preference and every option list are bound. */
  loading = false;
  loadError = '';
  saving = false;
  private loadSub: Subscription | null = null;
  private listSubs: { [list: string]: Subscription } = {};
  /** Values of an empty form: a key older saved JSON does not have keeps its default, not null. */
  private readonly defaults = this.partnerPreferenceForm.getRawValue();

  /** Multi-select fields (saved as arrays in json_data) and the option list each one uses. */
  private readonly multiLists: [string, string, string?][] = [
    ['user_marital_status', 'maritalOptions'],
    ['user_highest_education', 'Qulification'],
    ['user_occupation', 'ocupationOptions'],
    ['user_deg', 'Designation'],
    ['user_complextion', 'Colouroption'],
    ['user_body_type', 'Bodytypeoption'],
    ['user_employed_In', 'employeeInOptions'],
    ['user_religion', 'religionOptions'],
    ['user_cast', 'cast'],
    ['user_mother_toungh', 'motherTounghOptions'],
    ['user_country', 'countryOption'],
    ['user_state', 'stateOption'],
    ['user_city', 'cityOption'],
    ['user_zodiacs', 'zodiacsOptions', 'display'],
    ['user_nakshatra', 'nakshatraOptions'],
    ['user_gotra', 'gotraOptions'],
    ['user_family_value', 'FamilyValue'],
    ['user_family_status', 'FamilyStatus'],
  ];
  /** Single dropdowns: field, option list, option value key. */
  private readonly singleLists: [string, string, string][] = [
    ['from_user_age', 'ageOptions', 'name'],
    ['to_user_age', 'ageOptions', 'name'],
    ['user_min_height', 'heightOptions', 'value'],
    ['user_max_height', 'heightOptions', 'value'],
    ['user_min_anual_income', 'anualIncomeOptions', 'value'],
    ['user_max_anual_income', 'anualIncomeOptions', 'value'],
    ['user_mangalik', 'Mangalik', 'name'],
  ];
  /** Number fields: the JSON may hold "27" or 27; the options use numbers. */
  private readonly numberFields = ['from_user_age', 'to_user_age', 'user_min_height', 'user_max_height', 'user_min_anual_income', 'user_max_anual_income'];

  ngOnInit(): void {
    this.load();
  }

  ngOnDestroy(): void {
    this.loadSub?.unsubscribe();
    Object.values(this.listSubs).forEach((s) => s.unsubscribe());
  }

  /**
   * (1) the master lists and the saved preference together, (2) the states of the saved
   * countries and the cities of the saved states, (3) then the form, so each saved value
   * already has its option. Nothing here clears a saved value.
   */
  load(): void {
    const id = this.user_id;
    this.loadSub?.unsubscribe();
    this.loading = true;
    this.loadError = '';
    this.loadSub = forkJoin([
      this.ApiParameterScript.fetchdata('user_partnerpreference', { projection: ['*'], whereConditions: { user_ID: id } }),
      this.masters(),
    ])
      .pipe(
        switchMap(([res]: [any, any]) => {
          if (!res?.success) return of({ res, saved: null, states: [], cities: [] });
          const saved = this.parse(res.data?.[0]?.json_data);
          return forkJoin({
            states: this.states$(saved.user_country),
            cities: this.cities$(saved.user_state),
          }).pipe(map(({ states, cities }) => ({ res, saved, states, cities })));
        }),
        finalize(() => (this.loading = false))
      )
      .subscribe(({ res, saved, states, cities }: any) => {
        if (id !== this.user_id) return;
        if (!res?.success) {
          this.loadError = 'The partner preference could not be loaded. Nothing was changed.';
          return;
        }
        this.stateOption = states;
        this.cityOption = cities;
        this.partnerPreferenceForm.reset({ ...this.defaults, ...this.formValue(saved || {}) });
        this.keepSavedValues();
      });
  }

  /** json_data as an object; a broken or empty value is an empty preference. */
  private parse(json: any): any {
    if (!json) return {};
    try {
      const v = typeof json === 'string' ? JSON.parse(json) : json;
      return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
    } catch {
      return {};
    }
  }

  private formValue(saved: any): any {
    const v: any = { ...saved };
    for (const k of this.numberFields) {
      if (v[k] !== null && v[k] !== undefined && v[k] !== '' && Number.isFinite(Number(v[k]))) v[k] = Number(v[k]);
    }
    return v;
  }

  /** A saved value that is not in its option list is added to it, so it shows and is saved back unchanged. */
  private keepSavedValues(): void {
    const self = this as any;
    const add = (list: string, value: any, valueKey: string, labelKey = 'name') => {
      if (value === null || value === undefined || value === '') return;
      const items: any[] = self[list] || [];
      if (items.some((o) => o && o[valueKey] === value)) return;
      self[list] = [...items, { name: String(value), display: String(value), [labelKey]: String(value), [valueKey]: value }];
    };
    for (const [field, list, labelKey] of this.multiLists) {
      const v = this.partnerPreferenceForm.get(field)?.value;
      (Array.isArray(v) ? v : []).forEach((x) => add(list, x, 'name', labelKey));
    }
    for (const [field, list, valueKey] of this.singleLists) add(list, this.partnerPreferenceForm.get(field)?.value, valueKey);
  }

  private list(table: string, body: any, build: (rows: any[]) => void): Observable<boolean> {
    return this.ApiParameterScript.fetchdata(table, body).pipe(
      map((res: any) => {
        if (res?.success && Array.isArray(res.data) && res.data.length) build(res.data);
        return !!res?.success;
      }),
      catchError(() => of(false))
    );
  }

  private active(rows: any[], label: (o: any) => any): { name: any }[] {
    return rows
      .filter((o: any) => o.status == 1)
      .map((o: any) => ({ name: label(o) }))
      .sort((a: any, b: any) => String(a.name).localeCompare(String(b.name)));
  }

  private masters(): Observable<boolean[]> {
    const active = { projection: ['*'], whereConditions: { status: 1 } };
    return forkJoin([
      this.list('occupation', active, (r) => (this.ocupationOptions = this.active(r, (o) => o.occupation_name))),
      this.list('annual_income', active, (r) => {
        this.anualIncomeOptions = r
          .filter((o: any) => o.status == 1)
          .map((o: any) => ({ name: o.amount + ' ' + o.annualincome_text, value: Number(o.annualincome) }))
          .sort((a: any, b: any) => a.value - b.value);
      }),
      this.list('mother_tongue', { projection: ['*'] }, (r) => (this.motherTounghOptions = this.active(r, (o) => o.mother_tongue_name))),
      this.list('employer_in', { projection: ['*'] }, (r) => (this.employeeInOptions = this.active(r, (o) => o.Employer_in_name))),
      this.list('religion', { projection: ['*'] }, (r) => (this.religionOptions = this.active(r, (o) => o.religion_name))),
      this.list('country', active, (r) => (this.countryOption = this.active(r, (o) => o.name))),
      this.list('gotra', active, (r) => (this.gotraOptions = this.active(r, (o) => o.name))),
      this.list('cast_table', active, (r) => (this.cast = this.active(r, (o) => o.cast_name))),
      this.list('nakshatra', active, (r) => (this.nakshatraOptions = this.active(r, (o) => o.nakshatra_name))),
      this.list('zodiacs', active, (r) => {
        this.zodiacsOptions = r
          .filter((o: any) => o.status == 1)
          .map((o: any) => ({ name: o.name, display: `${o.name} / ${o.odia_name}` }))
          .sort((a: any, b: any) => a.name.localeCompare(b.name));
      }),
      this.list('designation', active, (r) => (this.Designation = this.active(r, (o) => o.designation) as any)),
      this.list('highest_education', active, (r) => (this.Qulification = this.active(r, (o) => o.highest_education_name) as any)),
    ]);
  }

  /** Names as a list: the JSON holds an array, or "" / null for "any". */
  private names(v: any): string[] {
    if (Array.isArray(v)) return v.filter((x) => x !== null && x !== undefined && x !== '').map(String);
    return v ? [String(v)] : [];
  }

  private named(table: string, column: string, names: string[], label: (o: any) => any, extra = ''): Observable<{ name: any }[]> {
    if (!names.length) return of([]);
    const quoted = names.map((n) => `'${n.replace(/\\/g, '\\\\').replace(/'/g, "''")}'`).join(', ');
    return this.ApiParameterScript.fetchDataFormQuery(`SELECT * FROM ${table} WHERE ${extra}${column} IN (${quoted})`).pipe(
      map((res: any) =>
        res?.success && Array.isArray(res.data)
          ? res.data.map((o: any) => ({ name: label(o) })).sort((a: any, b: any) => String(a.name).localeCompare(String(b.name)))
          : []
      ),
      catchError(() => of([]))
    );
  }

  private states$(countries: any) {
    return this.named('state', 'country_name', this.names(countries), (o) => o.name, 'status=1 AND ');
  }

  private cities$(states: any) {
    return this.named('city', 'state_name', this.names(states), (o) => o.city_name);
  }

  /** After the admin changed the countries: states (and cities) no longer offered are dropped. */
  getstatefilter(countries: any) {
    this.listSubs['state']?.unsubscribe();
    this.listSubs['state'] = this.states$(countries).subscribe((states) => {
      this.stateOption = states;
      this.keepOnly('user_state', states);
      this.getcityfilter(this.partnerPreferenceForm.value.user_state);
    });
  }

  getcityfilter(states: any) {
    this.listSubs['city']?.unsubscribe();
    this.listSubs['city'] = this.cities$(states).subscribe((cities) => {
      this.cityOption = cities;
      this.keepOnly('user_city', cities);
    });
  }

  private keepOnly(field: 'user_state' | 'user_city', options: { name: any }[]): void {
    const c = this.partnerPreferenceForm.get(field)!;
    if (!Array.isArray(c.value)) return;
    const allowed = new Set(options.map((o) => o.name));
    const kept = c.value.filter((v: any) => allowed.has(v));
    if (kept.length !== c.value.length) {
      c.setValue(kept as any);
      c.markAsDirty();
    }
  }

  /** Saves (merged into json_data by the API); one request at a time; then shows what is saved. */
  userupartnerpreferenceForm_submit() {
    if (this.saving || this.loading) return;
    if (!this.partnerPreferenceForm.valid) {
      this.partnerPreferenceForm.markAllAsTouched();
      Swal.fire('Check the partner preference', 'Correct the highlighted fields first.', 'warning');
      return;
    }
    if (!this.partnerPreferenceForm.dirty) {
      Swal.fire({ toast: true, position: 'top-end', icon: 'info', title: 'Partner preference: nothing was changed.', showConfirmButton: false, timer: 2200 });
      return;
    }
    this.saving = true;
    const updateData = {
      data: this.partnerPreferenceForm.getRawValue(),
      whereConditions: { user_ID: this.user_id },
      isJsonData: true,
      jsonDataID: { user_ID: this.user_id },
    };
    this.ApiParameterScript.savedata('user_partnerpreference', updateData)
      .pipe(finalize(() => (this.saving = false)))
      .subscribe((res: any) => {
        if (res?.success) {
          this.partnerPreferenceForm.markAsPristine();
          Swal.fire({ toast: true, position: 'top-end', icon: 'success', title: 'Partner preference saved.', showConfirmButton: false, timer: 2200 });
          this.load();
        } else {
          Swal.fire('Partner preference not saved', res?.message || 'Please try again.', 'error');
        }
      });
  }

  userupartnerpreferenceFormSubmitForReg() {
    if (this.partnerPreferenceForm.valid) {
      let updateData = {
        data: this.partnerPreferenceForm.value,
        whereConditions: { user_ID: this.user_id },
        isJsonData: true,
        jsonDataID: { user_ID: this.user_id },
      };
      this.ApiParameterScript.savedata(
        'user_partnerpreference',
        updateData
      ).subscribe((res: any) => {
        if (res.success) {
          Swal.fire({
            icon: 'success',
            title: res.message,
            text: 'success',
            allowOutsideClick: false,
          }).then((result) => {
            if (result.isConfirmed) {
              this.ApiParameterScript.getprofile({
                userid: this.user_id,
              }).subscribe((res: any) => {
                if (res.success) {
                  if (res?.user_profile_status == 'Completed') {
                    let change = {
                      data: {
                        user_all_table_complited: 1,
                      },
                      whereConditions: {
                        user_id: this.user_id,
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
                  }
                }
              });
            }
          });
        } else {
          Swal.fire('No Data Updated', res.message, 'error');
        }
      });
    } else {




    }
  }

  // onFromAgeChange(event: any) {
  //   const FromAge: any = this.partnerPreferenceForm.value.from_user_age;
  //   const ToAge: any = this.partnerPreferenceForm.value.to_user_age;

  //   if (FromAge < ToAge) {
  //     this.partnerPreferenceForm.controls['to_user_age'].setErrors(null);
  //     this.ageerrormsg = false; // Clear validation error
  //   } else {
  //     this.ageerrormsg = true;
  //     this.partnerPreferenceForm.setErrors({ invalidRange: true });
  //   }
  // }

  // onToAgeChange(event: any) {
  //   const FromAge: any = this.partnerPreferenceForm.value.from_user_age;
  //   const ToAge: any = this.partnerPreferenceForm.value.to_user_age;
  //   if (ToAge != null || ToAge != '') {
  //     if (FromAge < ToAge) {
  //       this.partnerPreferenceForm.controls['from_user_age'].setErrors(null); // Clear validation error
  //       this.ageerrormsg = false;
  //     } else {
  //       this.ageerrormsg = true;
  //       this.partnerPreferenceForm.setErrors({ invalidRange: true });
  //     }
  //   }
  // }

  // onMinHeightChange(event: any) {
  //   const minHeight: any = this.partnerPreferenceForm.value.user_min_height;
  //   const maxHeight: any = this.partnerPreferenceForm.value.user_max_height;

  //   if (minHeight < maxHeight) {
  //     this.partnerPreferenceForm.controls['user_max_height'].setErrors(null); // Clear validation error
  //     this.highterror = false;
  //   } else {
  //     this.highterror = true;
  //     this.partnerPreferenceForm.setErrors({ invalidRange: true });
  //   }
  // }

  // onMaxHeightChange(event: any) {
  //   const minHeight: any = this.partnerPreferenceForm.value.user_min_height;
  //   const maxHeight: any = this.partnerPreferenceForm.value.user_max_height;

  //   if (minHeight < maxHeight) {
  //     this.partnerPreferenceForm.controls['user_min_height'].setErrors(null); // Clear validation error
  //     this.highterror = false;
  //   } else {
  //     this.highterror = true;
  //     this.partnerPreferenceForm.setErrors({ invalidRange: true });
  //   }
  // }

  // onMinIncomeChange(event: any) {
  //   const minIncome: any =
  //     this.partnerPreferenceForm.value.user_min_anual_income;
  //   const maxIncome: any =
  //     this.partnerPreferenceForm.value.user_max_anual_income;

  //   if (minIncome < maxIncome) {
  //     this.partnerPreferenceForm.controls['user_max_anual_income'].setErrors(
  //       null
  //     ); // Clear validation error
  //     this.anualincomeerroe = false;
  //   } else {
  //     this.partnerPreferenceForm.controls['user_max_anual_income'].setErrors({
  //       invalidRange: true,
  //     }); // Set validation error
  //     this.anualincomeerroe = true;
  //   }
  // }

  // onMaxIncomeChange(event: any) {
  //   const minIncome: any =
  //     this.partnerPreferenceForm.value.user_min_anual_income;
  //   const maxIncome: any =
  //     this.partnerPreferenceForm.value.user_max_anual_income;

  //   if (minIncome < maxIncome) {
  //     this.partnerPreferenceForm.controls['user_min_anual_income'].setErrors(
  //       null
  //     ); // Clear validation error
  //     this.anualincomeerroe = false;
  //   } else {
  //     this.partnerPreferenceForm.controls['user_min_anual_income'].setErrors({
  //       invalidRange: true,
  //     }); // Set validation error
  //     this.anualincomeerroe = true;
  //   }
  // }
}
