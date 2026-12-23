import { Component, NO_ERRORS_SCHEMA } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { CommonModule } from '@angular/common';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { FormsModule, ReactiveFormsModule } from '@angular/forms';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { Router } from '@angular/router';
import { RouterTestingModule } from '@angular/router/testing';
import { BlockUIModule } from 'ng-block-ui';
import { NgxPermissionsModule } from 'ngx-permissions';
import { ToastrModule } from 'ngx-toastr';
import { ConfirmationService } from 'primeng/api';
import { NEVER, Observable, of, throwError, timer } from 'rxjs';
import { map, switchMap } from 'rxjs/operators';
import { AuthService } from 'src/app/auth/auth.service';
import { MaterialModule } from 'src/app/material/material.module';
import { ApiParameterScript } from 'src/app/script/api-parameter';
import { PlanService } from 'src/app/services/plan.service';
import { ImageCropService } from 'src/app/shared/image-crop/image-crop.service';
import { PbSelectModule } from 'src/app/shared/pb-select/pb-select.module';
import { CheckProfileStatusGuard } from '../check-profile-status.guard';
import { SetupAccountComponent } from './setup-account.component';

@Component({ template: '<block-ui><router-outlet></router-outlet></block-ui>' })
class HostComponent {}
@Component({ template: 'matches' })
class MatchesStubComponent {}

const STATES: any = { India: ['Punjab', 'Odisha'], Nepal: ['Bagmati'] };
const CITIES: any = { Odisha: ['Puri', 'Cuttack'], Punjab: ['Amritsar'], Bagmati: ['Kathmandu'] };
const NO_LOCATION = { user_country: null, user_state: null, user_city: null, user_Permanent_country: null, user_Permanent_state: null, user_Permanent_city: null };

/** Required fields of the steps before Location: the stepper is linear, so completed steps need values. */
const STEP_FIELDS: Record<string, string[]> = {
  "user_education_occupations": [
    "user_occupation",
    "user_employed_In",
    "user_anual_income",
    "user_additional_education",
    "user_highest_education",
    "user_occupation_details",
    "user_occupation_location",
    "user_deg"
  ],
  "user_physical_details": [
    "user_height",
    "user_weight",
    "user_body_type",
    "user_complextion",
    "user_physical_status"
  ],
  "user_horoscope_deatils": [
    "user_id",
    "user_horoscope",
    "user_mangalik",
    "user_dateoftime",
    "user_dateofplace",
    "user_gotra",
    "user_zodiacs",
    "user_nakhyatra"
  ],
  "user_family": [
    "user_family_type",
    "user_family_value",
    "user_family_status",
    "user_father_name",
    "user_mother_name",
    "user_father_occupation",
    "user_mothers_occupation",
    "user_no_of_unmarried_brother",
    "user_no_of_unmarried_sister",
    "user_no_of_married_sister",
    "user_no_of_married_brother"
  ]
};

/** Network stand-in; everything above it (component, guard, auth, loader) is real. */
class FakeApi {
  countries = ['India'];
  locations: any = { ...NO_LOCATION };
  completedSteps: string[] = [];
  profileStatus = 'Not Completed';
  userStatus = 'Pending';
  profileFails = false;
  failing = new Set<string>();
  hanging = new Set<string>();
  delays: Record<string, number> = {};
  calls: string[] = [];

  private reply(key: string, body: () => any): Observable<any> {
    this.calls.push(key);
    if (this.hanging.has(key)) return NEVER;
    return timer(this.delays[key] ?? 1).pipe(map(() => (this.failing.has(key) ? new Error('offline') : body())));
  }
  fetchdata(table: string, data: any) {
    const w = data.whereConditions || {};
    const rows = (l: any[] = [], col = 'name') => ({ success: true, data: l.map((n) => ({ [col]: n, status: 1 })) });
    if (table === 'country') return this.reply('country', () => rows(this.countries));
    if (table === 'state') return this.reply('state:' + w.country_name, () => rows(STATES[w.country_name]));
    if (table === 'city') return this.reply('city:' + w.state_name, () => rows(CITIES[w.state_name], 'city_name'));
    return this.reply(table, () => rows());
  }
  unsecuredFatchquary = () => of({ success: true, data: [] });
  fetchDataFormQuery = () => of({ success: true, data: [] });
  getprofile() {
    this.calls.push('getprofile');
    const done = (id: string) => {
      const completed = this.completedSteps.includes(id) ? 1 : 0;
      const values = Object.fromEntries((completed ? STEP_FIELDS[id] || [] : []).map((f) => [f, '1']));
      return { ...values, completed };
    };
    return timer(1).pipe(
      switchMap(() => (this.profileFails ? throwError(() => new Error('offline')) : of({
        success: true,
        user_profile_status: this.profileStatus,
        user_info: { user_status: this.userStatus },
        user_education_occupations: done('user_education_occupations'),
        user_physical_details: done('user_physical_details'),
        user_horoscope_deatils: done('user_horoscope_deatils'),
        user_family: done('user_family'),
        user_locations: { ...this.locations, ...done('user_locations') },
        user_diet_hobbies: [], user_about: [], user_religion: {}, user_profile_images: [], user_partnerpreference: [],
      })))
    );
  }
  count = (key: string) => this.calls.filter((c) => c === key).length;
}

describe('SetupAccountComponent location dropdowns', () => {
  let api: FakeApi;
  let fixture: ComponentFixture<HostComponent>;
  let router: Router;

  const wait = async (ms = 60) => {
    await new Promise((r) => setTimeout(r, ms));
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r));
    fixture.detectChanges();
  };
  const el = () => fixture.nativeElement as HTMLElement;
  const loaderVisible = () => !!el().querySelector('.block-ui-wrapper.active');
  const options = (id: string) => Array.from(el().querySelectorAll<HTMLOptionElement>(`#${id} option`)).map((o) => o.value).filter(Boolean);
  const select = (id: string) => el().querySelector<HTMLSelectElement>('#' + id)!;
  const pick = async (id: string, value: string, ms?: number) => {
    select(id).value = value;
    select(id).dispatchEvent(new Event('change'));
    await wait(ms);
  };
  /** Sign in exactly as the login form does, then open the page through the router (no refresh). */
  const signIn = async () => {
    TestBed.inject(AuthService).authentication('PB1', 'Test', 'test@example.com', true, 'LOGIN_USER', 'token', Math.floor(Date.now() / 1000) + 3600);
    await wait();
  };
  const open = async (ms = 400) => {
    await fixture.ngZone!.run(() => router.navigateByUrl('/v1/setup/profile'));
    await wait(ms);
  };
  const atLocationStep = () => (api.completedSteps = ['user_education_occupations', 'user_physical_details', 'user_horoscope_deatils', 'user_family']);

  beforeEach(async () => {
    localStorage.clear();
    api = new FakeApi();
    await TestBed.configureTestingModule({
      declarations: [HostComponent, MatchesStubComponent, SetupAccountComponent],
      imports: [
        CommonModule, FormsModule, ReactiveFormsModule, NoopAnimationsModule, HttpClientTestingModule, MaterialModule, PbSelectModule,
        BlockUIModule.forRoot(), ToastrModule.forRoot(), NgxPermissionsModule.forRoot(),
        RouterTestingModule.withRoutes([
          { path: '', pathMatch: 'full', component: MatchesStubComponent },
          { path: 'v1/setup/profile', component: SetupAccountComponent },
          { path: 'v1/search_match', component: MatchesStubComponent, canActivate: [CheckProfileStatusGuard] },
        ]),
      ],
      providers: [
        ConfirmationService,
        { provide: ImageCropService, useValue: {} },
        { provide: ApiParameterScript, useValue: api },
        { provide: PlanService, useValue: { fetchPlanInfo: () => of({ success: false }), refreshPlanInfo: () => of({ success: false }), plan: { next: () => {} } } },
      ],
      schemas: [NO_ERRORS_SCHEMA],
    }).compileComponents();
    fixture = TestBed.createComponent(HostComponent);
    router = TestBed.inject(Router);
    fixture.autoDetectChanges(true);
  });

  afterEach(() => {
    clearTimeout(TestBed.inject(AuthService).deactiveAutoLogout);
    localStorage.clear();
  });

  it('opens matches without a refresh when the admin approved the member after sign-in', async () => {
    api.profileStatus = 'Completed';
    await signIn(); // stored profile says Pending
    api.userStatus = 'Approved';
    await open();
    expect(router.url).toBe('/v1/search_match');
    expect(loaderVisible()).toBe(false);
  });

  it('loads the State list on first navigation and clears the loader', async () => {
    api.locations = { ...NO_LOCATION, user_country: 'India', user_state: 'Odisha', user_city: 'Puri' };
    atLocationStep();
    await signIn();
    await open();
    expect(loaderVisible()).toBe(false);
    expect(options('live-state')).toEqual(['Odisha', 'Punjab']);
    expect(options('live-city')).toEqual(['Cuttack', 'Puri']);
    expect([select('live-country').value, select('live-state').value, select('live-city').value]).toEqual(['India', 'Odisha', 'Puri']);
  });

  it('loads the State list for a new member with no saved address', async () => {
    atLocationStep();
    await signIn();
    await open();
    expect(loaderVisible()).toBe(false);
    expect(options('live-state')).toEqual(['Odisha', 'Punjab']);
  });

  it('does not leave the loader on when the profile request fails', async () => {
    await signIn();
    api.profileFails = true;
    await open();
    expect(loaderVisible()).toBe(false);
  });

  it('does not request the same list twice while opening', async () => {
    api.locations = { ...NO_LOCATION, user_country: 'India', user_state: 'Odisha', user_city: 'Puri', user_Permanent_country: 'Nepal' };
    atLocationStep();
    await signIn();
    await open();
    expect(api.count('state:India')).toBe(1);
    expect(api.count('city:Odisha')).toBe(1);
  });

  it('offers Retry when the profile fails, and recovers from it', async () => {
    await signIn();
    api.profileFails = true;
    await open();
    const retry = document.querySelector<HTMLButtonElement>('.swal2-confirm')!;
    expect(retry.textContent).toBe('Retry');
    api.profileFails = false;
    retry.click();
    await wait(600);
    expect(el().querySelector('.pb-setup')).not.toBeNull();
    expect(loaderVisible()).toBe(false);
  });

  it('opens matches after "Check status" finds the approval', async () => {
    api.profileStatus = 'Completed';
    await signIn();
    await open();
    expect(router.url).toBe('/v1/setup/profile');
    api.userStatus = 'Approved';
    const page: any = fixture.debugElement.query((d) => d.componentInstance instanceof SetupAccountComponent).componentInstance;
    fixture.ngZone!.run(() => page.checkVerificationStatus());
    await wait(400);
    expect(router.url).toBe('/v1/search_match');
  });

  it('shows an error with Retry when states fail, and loads them on Retry', async () => {
    atLocationStep();
    api.failing.add('state:India');
    await signIn();
    await open();
    expect(loaderVisible()).toBe(false);
    const errors = () => Array.from(el().querySelectorAll('.pb-error')).filter((e) => e.textContent!.includes('could not be loaded'));
    expect(errors().length).toBe(2); // living in + permanent
    api.failing.clear();
    errors()[0].querySelector('button')!.click();
    await wait(200);
    expect(options('live-state')).toEqual(['Odisha', 'Punjab']);
    expect(errors().length).toBe(1);
  });

  it('shows an error with Retry when countries fail', async () => {
    atLocationStep();
    api.failing.add('country');
    await signIn();
    await open();
    const btn = () => Array.from(el().querySelectorAll('.pb-error')).find((e) => e.textContent!.includes('Countries'))?.querySelector('button');
    expect(btn()).toBeTruthy();
    api.failing.clear();
    btn()!.click();
    await wait(300);
    expect(btn()).toBeFalsy();
    expect(options('live-state')).toEqual(['Odisha', 'Punjab']);
  });

  it('keeps the newest country when an older, slower reply arrives late', async () => {
    api.countries = ['India', 'Nepal'];
    api.delays['state:India'] = 400;
    atLocationStep();
    await signIn();
    await open();
    await pick('live-country', 'India', 20);
    await pick('live-country', 'Nepal', 700);
    expect(options('live-state')).toEqual(['Bagmati']);
    expect(loaderVisible()).toBe(false);
  });

  it('resets state and city when the parent changes', async () => {
    api.countries = ['India', 'Nepal'];
    api.locations = { ...NO_LOCATION, user_country: 'India', user_state: 'Odisha', user_city: 'Puri' };
    atLocationStep();
    await signIn();
    await open();
    await pick('live-state', 'Punjab', 100);
    expect(options('live-city')).toEqual(['Amritsar']);
    expect(select('live-city').value).toBe('');
    await pick('live-country', 'Nepal', 100);
    expect(options('live-state')).toEqual(['Bagmati']);
    expect(options('live-city')).toEqual([]);
  });

  it('shows "Loading…" inside the State field only, then clears it', async () => {
    const label = () => el().querySelector('#live-state')!.nextElementSibling!.textContent!.trim();
    atLocationStep();
    api.delays['state:India'] = 900;
    await signIn();
    await open(500);
    expect(label()).toBe('Loading…');
    expect(loaderVisible()).toBe(false); // the page stays usable
    await wait(900);
    expect(label()).toBe('Select State');
    expect(options('live-state')).toEqual(['Odisha', 'Punjab']);
  });

  it('clears the page loader when the member leaves during loading', async () => {
    api.hanging.add('country');
    await signIn();
    await open();
    expect(loaderVisible()).toBe(true);
    await fixture.ngZone!.run(() => router.navigateByUrl('/'));
    await wait(200);
    expect(loaderVisible()).toBe(false);
  });
});
