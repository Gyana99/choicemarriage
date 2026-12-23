import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  ElementRef,
  Input,
  OnDestroy,
  OnInit,
  QueryList,
  ViewChild,
  ViewChildren,
} from '@angular/core';
import { forkJoin, Subscription } from 'rxjs';
import { ApiParameterScript } from 'src/app/script/api-parameter';
import { AppService } from 'src/app/services/app.service';
import { PbMultiCheckComponent } from './pb-multi-check.component';
import {
  AGE_OPTIONS,
  COUNTRY_OPTIONS,
  DEFAULT_FROM_AGE,
  DEFAULT_TO_AGE,
  EDUCATION_OPTIONS,
  HEIGHT_OPTIONS,
  MARITAL_OPTIONS,
  MOTHER_TONGUE_OPTIONS,
  OLD_SEARCH_ACTION,
  RELIGION_OPTIONS,
} from './search-options';

/**
 * Quick / Advanced search form. Per the agreed scope this is a UI redesign only: the form still
 * submits as a plain HTML POST to the old site's search endpoint with the same field names and
 * values as before (`ngNoForm`, so Angular does not swallow the submit as it did previously).
 * Client-side checks: age and height "from" must not be above "to".
 *
 * Quick variant, signed-in member: the Gender toggle is replaced by a Caste / Other Caste toggle,
 * posted as `caste_type` = `own` | `other` together with the member's own caste id (`user_caste`).
 * `gender` is still posted (hidden), as the opposite of the member's gender, so the endpoint's
 * existing gender filter keeps working. Guests (no profile, so no caste) keep the Gender toggle.
 */
@Component({
  selector: 'pb-match-search-form',
  templateUrl: './pb-match-search-form.component.html',
  styleUrls: ['./pb-match-search-form.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PbMatchSearchFormComponent implements OnInit, OnDestroy {
  /** quick: compact single card incl. Gender / Caste; advanced: grouped section cards (neither, as before). */
  @Input() variant: 'quick' | 'advanced' = 'quick';

  @ViewChild('form', { static: true }) formRef!: ElementRef<HTMLFormElement>;
  @ViewChildren(PbMultiCheckComponent) multis!: QueryList<PbMultiCheckComponent>;

  readonly action = OLD_SEARCH_ACTION;
  readonly ages = AGE_OPTIONS;
  readonly heights = HEIGHT_OPTIONS;
  readonly marital = MARITAL_OPTIONS;
  readonly religions = RELIGION_OPTIONS;
  readonly tongues = MOTHER_TONGUE_OPTIONS;
  readonly countries = COUNTRY_OPTIONS;
  readonly education = EDUCATION_OPTIONS;
  readonly defaultFromAge = DEFAULT_FROM_AGE;
  readonly defaultToAge = DEFAULT_TO_AGE;

  ageError = '';
  heightError = '';
  submitted = false;
  submitting = false;

  /** Signed-in member's search gender (opposite of theirs) and own caste id; null for guests / not loaded. */
  memberGender: 'Male' | 'Female' | null = null;
  memberCaste = '';

  private subs = new Subscription();

  constructor(private cdr: ChangeDetectorRef, private api: ApiParameterScript, private app: AppService) {}

  /** Show the Caste / Other Caste toggle (instead of Gender) once the member's details are known. */
  get casteMode(): boolean {
    return !!this.memberGender;
  }

  ngOnInit() {
    if (this.isAdvanced) return;
    const id = this.app.authStatus?.profile_id;
    if (!id) return;
    this.subs.add(
      forkJoin({
        info: this.api.fetchdata('user_info', { projection: ['user_gender'], whereConditions: { user_id: id } }),
        rel: this.api.fetchdata('user_religion', { projection: ['user_caste'], whereConditions: { user_ID: id } }),
      }).subscribe(({ info, rel }: any) => {
        const g = String(info?.success && info.data?.[0]?.user_gender || '').toLowerCase();
        const caste = rel?.success && rel.data?.[0]?.user_caste;
        // without both, fall back to the plain Gender toggle
        if (!g || caste === undefined || caste === null || caste === '') return;
        this.memberGender = g === 'female' ? 'Male' : 'Female';
        this.memberCaste = String(caste);
        this.cdr.markForCheck();
      })
    );
  }

  ngOnDestroy() {
    this.subs.unsubscribe();
  }

  get isAdvanced(): boolean {
    return this.variant === 'advanced';
  }

  onSubmit(event: Event) {
    this.submitted = true;
    if (this.submitting || !this.validate()) {
      event.preventDefault();
      this.focusFirstError();
      return;
    }
    // valid: let the browser post the form (no double submits while the page unloads)
    this.submitting = true;
    this.cdr.markForCheck();
    setTimeout(() => {
      this.submitting = false; // e.g. the post opened elsewhere / was blocked
      this.cdr.markForCheck();
    }, 8000);
  }

  onFieldChange() {
    if (this.submitted) this.validate();
  }

  /** Back to the defaults the old form had (age 18–30, everything else empty / any). */
  reset() {
    const f = this.formRef.nativeElement;
    this.setSelect('from_age', this.defaultFromAge);
    this.setSelect('to_age', this.defaultToAge);
    this.setSelect('from_height', '');
    this.setSelect('to_height', '');
    const male = f.querySelector<HTMLInputElement>('input[type="radio"][name="gender"][value="Male"]');
    if (male) male.checked = true;
    const own = f.querySelector<HTMLInputElement>('input[name="caste_type"][value="own"]');
    if (own) own.checked = true;
    const photo = f.querySelector<HTMLInputElement>('input[name="photo_search"]');
    if (photo) photo.checked = false;
    this.multis.forEach((m) => m.clear());
    this.submitted = false;
    this.ageError = '';
    this.heightError = '';
    this.cdr.markForCheck();
  }

  trackByValue(_i: number, o: { value: string }) {
    return o.value;
  }

  private validate(): boolean {
    const num = (n: string) => {
      const v = this.select(n)?.value || '';
      return v === '' ? null : Number(v);
    };
    const fa = num('from_age');
    const ta = num('to_age');
    const fh = num('from_height');
    const th = num('to_height');
    this.ageError = fa !== null && ta !== null && fa > ta ? '"To" age must be the same as or older than "From" age.' : '';
    this.heightError = fh !== null && th !== null && fh > th ? '"To" height must be the same as or taller than "From" height.' : '';
    this.cdr.markForCheck();
    return !this.ageError && !this.heightError;
  }

  private focusFirstError() {
    setTimeout(() => {
      const el = this.formRef.nativeElement.querySelector<HTMLElement>('.is-invalid .pb-select__trigger, .is-invalid select');
      el?.focus();
    });
  }

  private select(name: string): HTMLSelectElement | null {
    return this.formRef.nativeElement.querySelector<HTMLSelectElement>(`select[name="${name}"]`);
  }

  private setSelect(name: string, value: string) {
    const s = this.select(name);
    if (s) s.value = value;
  }
}
