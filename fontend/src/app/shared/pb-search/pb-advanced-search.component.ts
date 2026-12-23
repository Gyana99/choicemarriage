import {
  ChangeDetectionStrategy, ChangeDetectorRef, Component, ElementRef, Input, NgZone, OnDestroy, OnInit, ViewChild,
} from '@angular/core';
import { Subscription } from 'rxjs';
import { AppService } from 'src/app/services/app.service';
import { CommonService } from 'src/app/services/common.service';
import { PbMemberSummary } from '../pb-activity/member-summary.service';
import {
  AdvancedSearchFilters, AdvancedSearchMasters, AdvancedSearchService, AGE_RANGE, HEIGHT_RANGE, PbOpt,
} from './advanced-search.service';
import { LocationService } from './location.service';

const ANY: PbOpt = { value: '', label: 'Any' };

const emptyFilters = (gender = ''): AdvancedSearchFilters => ({
  gender,
  ageMin: '', ageMax: '',
  heightMin: '', heightMax: '',
  complexion: '',
  religion: '', caste: '', subcaste: '',
  marital: [], education: [], occupation: [],
  incomeMin: '', incomeMax: '',
  country: '', state: '', city: '',
  manglik: '', rashi: '', nakshatra: '',
  diet: [],
  photoOnly: false,
});

/**
 * /advance-search (variant "advanced") and /quick-search (variant "quick": one compact card with
 * Bride/Groom for guests, age, height, marital status, Religion → Caste → Sub-caste,
 * Country → State → City, education and photo only). Every filter is applied to the results (AdvancedSearchService builds one
 * whitelisted, read-only query). Results show in the page with the shared member cards and paging.
 * Cascades: Religion → Caste → Sub-caste and Country → State → City; changing a parent clears its
 * children. The filters (and the last results page) are kept for the browser session, so coming back
 * from a profile restores them.
 */
@Component({
  selector: 'pb-advanced-search',
  templateUrl: './pb-advanced-search.component.html',
  styleUrls: ['./pb-advanced-search.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PbAdvancedSearchComponent implements OnInit, OnDestroy {
  @Input() variant: 'advanced' | 'quick' = 'advanced';
  @ViewChild('resultsEl') resultsRef?: ElementRef<HTMLElement>;
  @ViewChild('formEl', { static: true }) formRef!: ElementRef<HTMLFormElement>;

  readonly ages = [ANY, ...AGE_RANGE];
  readonly heights = [ANY, ...HEIGHT_RANGE];
  readonly manglikOpts: PbOpt[] = [ANY, { value: 'Yes', label: 'Yes (Manglik)' }, { value: 'No', label: 'No (Non-Manglik)' }];
  /** Closed field shows only "5ft 4in", the list also shows cm. */
  readonly heightShort = (o: PbOpt) => (o?.value ? o.label.split(' · ')[0] : 'Any');

  f: AdvancedSearchFilters = emptyFilters();
  masters: AdvancedSearchMasters | null = null;
  mastersLoading = true;

  subcastes: PbOpt[] = [];
  subcastesLoading = false;
  countries: string[] = [];
  states: string[] = [];
  cities: string[] = [];
  countriesLoading = true;
  statesLoading = false;
  citiesLoading = false;
  locationError = '';

  /** Member: search the opposite gender; guest (or unknown): show the Bride / Groom toggle. */
  memberGender: string | null = null;
  profileId: string | null = null;

  ageError = '';
  heightError = '';
  incomeError = '';

  searching = false;
  searched = false;
  searchError = '';
  results: PbMemberSummary[] = [];
  total = 0;
  page = 0;

  private subs = new Subscription();
  private searchSub?: Subscription;
  private restoredPage: number | null = null;
  private genderKnown = false;

  constructor(
    private svc: AdvancedSearchService,
    private loc: LocationService,
    private app: AppService,
    private common: CommonService,
    private cdr: ChangeDetectorRef,
    private zone: NgZone,
  ) {}

  // ------------------------------------------------------------------ option lists for the template
  get religionOpts() { return this.withAny(this.masters?.religions); }
  get casteOpts() { return this.withAny(this.masters?.castes); }
  get subcasteOpts() { return this.withAny(this.subcastes); }
  get complexionOpts() { return this.withAny(this.masters?.complexions); }
  get incomeOpts() { return this.withAny(this.masters?.incomes); }
  get zodiacOpts() { return this.withAny(this.masters?.zodiacs); }
  get nakshatraOpts() { return this.withAny(this.masters?.nakshatras); }
  get countryOpts() { return this.withAny(this.countries.map((c) => ({ value: c, label: c }))); }
  get stateOpts() { return this.withAny(this.states.map((c) => ({ value: c, label: c }))); }
  get cityOpts() { return this.withAny(this.cities.map((c) => ({ value: c, label: c }))); }

  get quick(): boolean { return this.variant === 'quick'; }
  get showGender(): boolean { return !this.memberGender; }
  private get storeKey(): string { return this.quick ? 'pb-quick-search' : 'pb-advanced-search'; }
  get pages(): number { return Math.max(1, Math.ceil(this.total / this.svc.pageSize)); }
  get firstShown(): number { return this.total ? this.page * this.svc.pageSize + 1 : 0; }
  get lastShown(): number { return Math.min(this.total, (this.page + 1) * this.svc.pageSize); }

  get activeCount(): number {
    const f = this.f;
    return [f.ageMin || f.ageMax, f.heightMin || f.heightMax, f.complexion, f.religion, f.caste, f.subcaste,
      f.marital.length, f.education.length, f.occupation.length, f.incomeMin || f.incomeMax, f.country, f.state,
      f.city, f.manglik, f.rashi, f.nakshatra, f.diet.length, f.photoOnly].filter(Boolean).length;
  }

  // ------------------------------------------------------------------ lifecycle
  ngOnInit(): void {
    this.profileId = this.app.authStatus?.profile_id || null;
    const saved = this.readStore();
    if (saved) {
      this.f = { ...emptyFilters(), ...saved.f };
      this.restoredPage = saved.searched ? saved.page || 0 : null;
    }

    this.loadMasters();
    this.subs.add(
      this.loc.countries().subscribe((list) => {
        this.countriesLoading = false;
        if (list === null) this.locationError = 'Countries could not be loaded.';
        this.countries = list || [];
        this.cdr.markForCheck();
        this.maybeRerun();
      })
    );
    // restore dependent lists for restored values
    if (this.f.caste) this.loadSubcastes(this.f.caste, true);
    if (this.f.country) this.loadStates(this.f.country, true);
    if (this.f.state) this.loadCities(this.f.state, true);

    if (this.profileId) {
      this.subs.add(
        this.svc.memberGender(this.profileId).subscribe((g) => {
          this.memberGender = g;
          this.genderKnown = true;
          if (g) this.f.gender = g === 'Male' ? 'Female' : 'Male';
          else if (!this.f.gender) this.f.gender = 'Female';
          this.cdr.markForCheck();
          this.maybeRerun();
        })
      );
    } else {
      if (!this.f.gender) this.f.gender = 'Female';
      this.maybeRerun();
    }
  }

  ngOnDestroy(): void {
    this.subs.unsubscribe();
    this.searchSub?.unsubscribe();
  }

  loadMasters(): void {
    this.mastersLoading = true;
    this.subs.add(
      this.svc.masters().subscribe((m) => {
        this.masters = m;
        this.mastersLoading = false;
        this.cdr.markForCheck();
        this.maybeRerun();
      })
    );
  }

  // ------------------------------------------------------------------ cascades
  onReligionChange(): void {
    this.f.caste = '';
    this.f.subcaste = '';
    this.subcastes = [];
    this.subcastesLoading = false;
    this.onFieldChange();
  }

  onCasteChange(): void {
    this.f.subcaste = '';
    this.subcastes = [];
    this.subcastesLoading = false;
    if (this.f.caste) this.loadSubcastes(this.f.caste);
    this.onFieldChange();
  }

  onCountryChange(): void {
    this.f.state = '';
    this.f.city = '';
    this.states = [];
    this.cities = [];
    this.statesLoading = this.citiesLoading = false;
    if (this.f.country) this.loadStates(this.f.country);
    this.onFieldChange();
  }

  onStateChange(): void {
    this.f.city = '';
    this.cities = [];
    this.citiesLoading = false;
    if (this.f.state) this.loadCities(this.f.state);
    this.onFieldChange();
  }

  private loadSubcastes(caste: string, restoring = false): void {
    this.subcastesLoading = true;
    this.subs.add(
      this.svc.subcastesOf(caste).subscribe((list) => {
        if (caste !== this.f.caste) return; // a newer choice won
        this.subcastesLoading = false;
        this.subcastes = list || [];
        if (restoring && this.f.subcaste && !this.subcastes.some((o) => o.value === this.f.subcaste)) this.f.subcaste = '';
        this.cdr.markForCheck();
        this.maybeRerun();
      })
    );
  }

  private loadStates(country: string, restoring = false): void {
    this.statesLoading = true;
    this.locationError = '';
    this.subs.add(
      this.loc.statesOf(country).subscribe((list) => {
        if (country !== this.f.country) return;
        this.statesLoading = false;
        if (list === null) this.locationError = 'States could not be loaded. Please choose the country again.';
        this.states = list || [];
        if (restoring && this.f.state && !this.states.includes(this.f.state)) { this.f.state = ''; this.f.city = ''; }
        this.cdr.markForCheck();
        this.maybeRerun();
      })
    );
  }

  private loadCities(state: string, restoring = false): void {
    this.citiesLoading = true;
    this.locationError = '';
    this.subs.add(
      this.loc.citiesOf(state).subscribe((list) => {
        if (state !== this.f.state) return;
        this.citiesLoading = false;
        if (list === null) this.locationError = 'Cities could not be loaded. Please choose the state again.';
        this.cities = list || [];
        if (restoring && this.f.city && !this.cities.includes(this.f.city)) this.f.city = '';
        this.cdr.markForCheck();
        this.maybeRerun();
      })
    );
  }

  // ------------------------------------------------------------------ validation
  onFieldChange(): void {
    this.validate();
    this.cdr.markForCheck();
  }

  private validate(): boolean {
    const gt = (a: string, b: string) => a !== '' && b !== '' && Number(a) > Number(b);
    this.ageError = gt(this.f.ageMin, this.f.ageMax) ? 'Minimum age can’t be more than the maximum age.' : '';
    this.heightError = gt(this.f.heightMin, this.f.heightMax) ? 'Minimum height can’t be more than the maximum height.' : '';
    this.incomeError = gt(this.f.incomeMin, this.f.incomeMax) ? 'Minimum income can’t be more than the maximum income.' : '';
    return !this.ageError && !this.heightError && !this.incomeError;
  }

  // ------------------------------------------------------------------ search
  submit(event?: Event): void {
    event?.preventDefault();
    if (!this.validate()) {
      this.cdr.markForCheck();
      setTimeout(() => this.formRef.nativeElement.querySelector<HTMLElement>('.is-invalid .pb-select__trigger')?.focus());
      return;
    }
    this.run(0, true);
  }

  goTo(page: number): void {
    if (page < 0 || page >= this.pages || page === this.page || this.searching) return;
    this.run(page, true);
  }

  retry(): void {
    this.run(this.page, false);
  }

  private run(page: number, scroll: boolean): void {
    if (this.searching || !this.masters) return; // no duplicate requests
    this.searching = true;
    this.searchError = '';
    this.cdr.markForCheck();
    this.searchSub?.unsubscribe();
    this.searchSub = this.svc
      .search(this.f, {
        masters: this.masters,
        subcastes: this.subcastes,
        countries: this.countries,
        states: this.states,
        cities: this.cities,
      }, page, this.profileId)
      .subscribe({
        // always handled in the Angular zone, so the view updates however the response arrives
        next: (res) => this.zone.run(() => {
          this.searching = false;
          this.searched = true;
          this.page = page;
          this.total = res.total;
          this.results = res.rows;
          this.save();
          this.cdr.markForCheck();
          if (scroll) this.scrollToResults();
        }),
        error: () => this.zone.run(() => {
          this.searching = false;
          this.searched = true;
          this.searchError = 'Search could not be completed. Please check your connection and try again.';
          this.cdr.markForCheck();
          if (scroll) this.scrollToResults();
        }),
      });
  }

  /** Re-run the restored search once everything it needs has loaded (each loader calls this). */
  private maybeRerun(): void {
    if (this.restoredPage === null || !this.masters) return;
    if (this.countriesLoading || this.statesLoading || this.citiesLoading || this.subcastesLoading) return;
    if (this.profileId && !this.genderKnown) return;
    const p = this.restoredPage;
    this.restoredPage = null;
    this.run(p, false);
  }

  reset(): void {
    const gender = this.memberGender ? this.f.gender : this.f.gender || 'Female';
    this.f = emptyFilters(gender);
    this.subcastes = [];
    this.states = [];
    this.cities = [];
    this.subcastesLoading = this.statesLoading = this.citiesLoading = false;
    this.ageError = this.heightError = this.incomeError = '';
    this.searchSub?.unsubscribe();
    this.searching = false;
    this.searched = false;
    this.searchError = '';
    this.results = [];
    this.total = 0;
    this.page = 0;
    this.restoredPage = null;
    try { sessionStorage.removeItem(this.storeKey); } catch {}
    this.cdr.markForCheck();
  }

  /** Open (or create) the chat with this member, same as the other candidate lists. */
  chat(id: string): void {
    // initiateChatConnection reads both fields; both must be the other member
    this.common.initiateChatConnection({ user_id: id, viewed_profile_id: id });
  }

  trackById = (_: number, r: PbMemberSummary) => r.user_id;
  trackByValue = (_: number, o: PbOpt) => o.value;

  // ------------------------------------------------------------------ helpers
  private withAny(list?: PbOpt[] | null): PbOpt[] {
    return [ANY, ...(list || [])];
  }

  private scrollToResults(): void {
    setTimeout(() => {
      const el = this.resultsRef?.nativeElement;
      if (!el) return;
      const top = el.getBoundingClientRect().top + window.scrollY - 90; // below the fixed header
      const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      window.scrollTo({ top, behavior: reduce ? 'auto' : 'smooth' });
      el.focus({ preventScroll: true });
    });
  }

  private save(): void {
    try {
      sessionStorage.setItem(this.storeKey, JSON.stringify({ f: this.f, page: this.page, searched: this.searched }));
    } catch {}
  }

  private readStore(): { f: Partial<AdvancedSearchFilters>; page: number; searched: boolean } | null {
    try {
      const raw = sessionStorage.getItem(this.storeKey);
      if (!raw) return null;
      const v = JSON.parse(raw);
      if (!v || typeof v !== 'object' || typeof v.f !== 'object') return null;
      const f: any = {};
      const base = emptyFilters();
      for (const k of Object.keys(base) as (keyof AdvancedSearchFilters)[]) {
        const val = v.f[k];
        if (Array.isArray(base[k])) f[k] = Array.isArray(val) ? val.filter((x: any) => typeof x === 'string') : [];
        else if (typeof base[k] === 'boolean') f[k] = val === true;
        else f[k] = typeof val === 'string' ? val : '';
      }
      return { f, page: Number.isInteger(v.page) ? v.page : 0, searched: v.searched === true };
    } catch {
      return null;
    }
  }
}
