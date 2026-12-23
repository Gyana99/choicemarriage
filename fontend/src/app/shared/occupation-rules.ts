import { AbstractControl, FormGroup, Validators } from '@angular/forms';
import { Subscription } from 'rxjs';

/**
 * Education & Occupation rules shared by every form that edits user_education_occupations
 * (profile setup, My Profile). The server applies the same rules (node-backend-api
 * src/services/educationRules.js).
 *
 *   Additional degree         always optional
 *   Occupation without a job  "Preparing for job", "Study continue", "Not Working" (NO_JOB_OCCUPATIONS):
 *                             the five work fields are hidden and optional; Employed in and
 *                             Designation are "NA", details, location and annual income are empty
 *                             (never 0: no income given is not "₹0")
 *   any other occupation      the five fields are shown and required again; values the member had
 *                             before choosing a no-job occupation come back, an automatic "NA" is cleared
 *
 * Only Validators.required is added or removed, so any other validator on a field stays.
 * The profile stores the occupation name (no master id), so the names are compared without case
 * or extra spaces; they are the occupation master's own names.
 */
export const NOT_WORKING = 'Not Working';
export const NO_JOB_OCCUPATIONS = ['Preparing for job', 'Study continue', NOT_WORKING];
export const NA = 'NA';
export const ALWAYS_OPTIONAL = ['user_additional_education'];
export const WORK_FIELDS = ['user_employed_In', 'user_deg', 'user_occupation_details', 'user_occupation_location', 'user_anual_income'];
const NA_FIELDS = ['user_employed_In', 'user_deg'];

const blank = (v: any) => v === null || v === undefined || String(v).trim() === '';
const norm = (v: any) => String(v ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
const NO_JOB = new Set(NO_JOB_OCCUPATIONS.map(norm));

/** True for an occupation without a job (Preparing for job, Study continue, Not Working). */
export function isNoJobOccupation(occupation: any): boolean {
  return !blank(occupation) && NO_JOB.has(norm(occupation));
}
/** @deprecated kept for existing imports: same as isNoJobOccupation. */
export const isNotWorking = isNoJobOccupation;

/** True when the five work fields are hidden for the form's current occupation. */
export function hidesWorkFields(form: FormGroup | null | undefined): boolean {
  return !!form && isNoJobOccupation(form.get('user_occupation')?.value);
}

/** True when the field currently has the required validator (drives the "*" next to its label). */
export function isRequired(form: FormGroup, name: string): boolean {
  const c = form.get(name);
  return !!c && c.hasValidator(Validators.required);
}

/**
 * Applies the rules now and on every occupation change. Returns the subscription; unsubscribe it
 * when the form goes away. After patching saved data into the whole form call
 * reapplyOccupationRules(form): a form-level patchValue sets the occupation before the other fields.
 */
export function bindOccupationRules(form: FormGroup): Subscription {
  for (const f of ALWAYS_OPTIONAL) setRequired(form.get(f), false);

  const before: Record<string, any> = {}; // work details put aside while hidden, shown again if the member works
  const occupation = form.get('user_occupation') as AbstractControl;

  const apply = (value: any) => {
    const noJob = isNoJobOccupation(value);
    if (noJob) {
      // hidden: no stale job details are saved with the new occupation
      for (const f of WORK_FIELDS) {
        const c = form.get(f);
        if (!c) continue;
        const target = NA_FIELDS.includes(f) ? NA : '';
        if (!blank(c.value) && c.value !== NA) before[f] = c.value;
        if (c.value !== target) c.patchValue(target, { emitEvent: false });
      }
    } else {
      // shown again: the details put aside come back, an automatic "NA" is cleared
      for (const f of WORK_FIELDS) {
        const c = form.get(f);
        if (!c) continue;
        if (f in before && (blank(c.value) || c.value === NA)) c.patchValue(before[f], { emitEvent: false });
        else if (NA_FIELDS.includes(f) && c.value === NA) c.patchValue('', { emitEvent: false });
        delete before[f];
      }
    }
    for (const f of WORK_FIELDS) setRequired(form.get(f), !noJob);
    // the messages of fields that just became optional disappear at once
    for (const f of [...WORK_FIELDS, ...ALWAYS_OPTIONAL]) form.get(f)?.updateValueAndValidity({ emitEvent: false });
    form.updateValueAndValidity();
  };

  apply(occupation.value);
  return occupation.valueChanges.subscribe(apply);
}

/** Runs the rules again for the current occupation (after saved data was patched in). */
export function reapplyOccupationRules(form: FormGroup): void {
  form.get('user_occupation')?.updateValueAndValidity();
}

function setRequired(c: AbstractControl | null, required: boolean): void {
  if (!c) return;
  if (required && !c.hasValidator(Validators.required)) c.addValidators(Validators.required);
  if (!required && c.hasValidator(Validators.required)) c.removeValidators(Validators.required);
}

// ------------------------------------------------------------------ annual income

export interface IncomeOption {
  /** Shown in the list. */
  name: string;
  /** Saved value: the amount in lakhs (annual_income.annualincome), as a string for <select>. */
  value: string;
  /** The same amount as a number (for p-dropdown / min-max comparisons). */
  amount: number;
}

/**
 * Annual income master rows -> options from low to high: 0, thousands, lakhs, crores, sorted by the
 * amount (in lakhs), never by the label or the id. Inactive rows and duplicate amounts are left out;
 * rows without an amount (e.g. "Not disclosed") go last.
 */
export function incomeOptions(rows: any[]): IncomeOption[] {
  const seen = new Set<string>();
  return (Array.isArray(rows) ? rows : [])
    .filter((r) => r && Number(r.status) === 1)
    .map((r) => {
      const n = blank(r.annualincome) ? NaN : Number(r.annualincome);
      return { r, n: Number.isFinite(n) ? n : Number.POSITIVE_INFINITY };
    })
    .sort((a, b) => a.n - b.n || Number(a.r.id) - Number(b.r.id))
    .filter((x) => {
      const key = Number.isFinite(x.n) ? String(x.n) : `id:${x.r.id}`;
      return !seen.has(key) && !!seen.add(key);
    })
    .map(({ r, n }) => ({
      name: n === 0 ? '₹0 (No income)' : `${r.amount ?? r.annualincome ?? ''} ${r.annualincome_text || ''}`.trim(),
      value: Number.isFinite(n) ? String(n) : '',
      amount: n,
    }));
}

/** A saved income for a <select> bound to IncomeOption.value: 0 stays "0", empty stays "". */
export function incomeValue(v: any): string {
  return blank(v) || !Number.isFinite(Number(v)) ? '' : String(Number(v));
}
