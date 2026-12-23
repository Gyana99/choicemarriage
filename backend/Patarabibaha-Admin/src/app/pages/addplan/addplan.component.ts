import { Component, OnDestroy, OnInit, TemplateRef, ViewChild } from '@angular/core';
import { AbstractControl, FormBuilder, FormGroup, ValidationErrors, Validators } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { NgbModal } from '@ng-bootstrap/ng-bootstrap';
import { Subscription } from 'rxjs';
import { AdminAlertService } from 'src/app/services/admin-alert.service';
import { ApiService } from 'src/app/services/api.service';
import { MembershipTheme, assignThemes, payableAmount, themeForSingle } from '../plan-kit/membership-theme';

type BenefitMode = 'off' | 'limit' | 'unlimited';

interface BenefitDef {
  key: string;
  label: string;
  help: string;
  icon: string;
}

interface TypeOption {
  name: string;
  type_name: string;
  active: boolean;
  plan: { id: number; name: string } | null;
}

/** 0 = not included, -1 = unlimited, n > 0 = n uses (services/membershipService.js on the API). */
const BENEFITS: BenefitDef[] = [
  { key: 'membership_plan_visibility', label: 'Profile views', help: "Other members' full profiles the member can open", icon: 'fa-solid fa-id-card' },
  { key: 'membership_plan_no_of_photo', label: 'Photo views', help: "Other members' photos the member can see", icon: 'fa-solid fa-images' },
  { key: 'membership_plan_no_of_contact', label: 'Contact views', help: "Other members' phone numbers the member can see", icon: 'fa-solid fa-address-book' },
  { key: 'membership_plan_show_contact_number_other', label: 'Your number shown to others', help: "How many members can see this member's number", icon: 'fa-solid fa-phone' },
  { key: 'membership_plan_of_send_message', label: 'Messages', help: 'Members the member can send a message to', icon: 'fa-solid fa-envelope' },
  { key: 'membership_plan_chating', label: 'Chats', help: 'Members the member can start a chat with', icon: 'fa-solid fa-comments' },
  { key: 'membership_plan_no_of_horscope', label: 'Horoscope views', help: "Other members' horoscopes the member can open", icon: 'fa-solid fa-star-and-crescent' },
];

const FIELD_LABELS: Record<string, string> = {
  membership_plan_type: 'Plan type',
  membership_plan_name: 'Plan name',
  membership_plan_amount: 'Price',
  membership_plan_currency: 'Currency',
  membership_plan_dicount: 'Discount',
  membership_plan_validity_date: 'Validity',
  ...Object.fromEntries(BENEFITS.map((b) => [b.key, b.label])),
};

function wholeNumber(min: number, max: number) {
  return (c: AbstractControl): ValidationErrors | null => {
    const v = c.value;
    if (v === null || v === undefined || v === '') return null; // "required" reports it
    const n = Number(v);
    return Number.isInteger(n) && n >= min && n <= max ? null : { range: { min, max } };
  };
}

/**
 * /addplan-page (new) and /addplan-page/:id (edit). Sectioned form with a live website-style
 * preview; saves through POST /admin/plans/save, which validates again, keeps one plan per type and,
 * on edit, writes only the fields that changed. Members who already bought the plan keep their
 * balances (they are copied when a plan is activated).
 */
@Component({
  selector: 'app-addplan',
  templateUrl: './addplan.component.html',
  styleUrls: ['./addplan.component.scss'],
})
export class AddplanComponent implements OnInit, OnDestroy {
  @ViewChild('previewTpl') previewTpl!: TemplateRef<any>;

  readonly benefits = BENEFITS;
  readonly currencies = ['INR'];

  form: FormGroup;
  modes: Record<string, BenefitMode> = {};
  /** Last number typed per benefit, restored when switching back to "Limit". */
  private lastLimit: Record<string, number> = {};

  id: number | null = null;
  loading = false;
  loadError = '';
  saving = false;
  submitted = false;
  serverError = '';
  serverField = '';

  saved: any = null; // the plan as loaded (edit)
  types: TypeOption[] = [];
  typesLoading = false;
  private sitePlans: any[] = [];

  private readonly subs = new Subscription();

  constructor(
    private fb: FormBuilder,
    private api: ApiService,
    private alert: AdminAlertService,
    private activatedroute: ActivatedRoute,
    private router: Router,
    private modal: NgbModal
  ) {
    this.form = this.fb.group({
      Id: [''],
      membership_plan_type: ['', Validators.required],
      membership_plan_name: ['', [Validators.required, Validators.maxLength(45)]],
      membership_plan_amount: [null, [Validators.required, wholeNumber(0, 10000000)]],
      membership_plan_currency: ['INR', [Validators.required, Validators.pattern(/^[A-Za-z]{2,10}$/)]],
      membership_plan_dicount: [0, [Validators.required, wholeNumber(0, 99)]],
      membership_plan_validity_date: [30, [Validators.required, wholeNumber(1, 3650)]],
      ...Object.fromEntries(BENEFITS.map((b) => [b.key, [0, [Validators.required, wholeNumber(-1, 1000000)]]])),
    });
    BENEFITS.forEach((b) => (this.modes[b.key] = 'off'));
  }

  ngOnInit(): void {
    this.subs.add(
      this.activatedroute.params.subscribe((p: any) => {
        const id = Number(p?.id);
        this.id = Number.isInteger(id) && id > 0 ? id : null;
        if (this.id) this.loadPlan();
        else this.loadTypes();
      })
    );
  }

  ngOnDestroy(): void {
    this.subs.unsubscribe();
    this.modal.dismissAll();
  }

  get savedTypeLabel(): string {
    return this.saved?.type_name || String(this.saved?.membership_plan_type || '').replace(/_/g, ' ');
  }

  get editing(): boolean {
    return this.id !== null;
  }

  // ------------------------------------------------------------------ loading

  loadPlan(): void {
    this.loading = true;
    this.loadError = '';
    this.api.planDetail(this.id as number).subscribe({
      next: (res: any) => {
        this.loading = false;
        if (!res?.success) {
          this.loadError = res?.message || 'The plan could not be loaded.';
          return;
        }
        this.saved = res.plan;
        this.sitePlans = res.sitePlans || [];
        this.fill(res.plan);
      },
      error: (err) => {
        this.loading = false;
        this.loadError = err?.status === 0 ? 'The server could not be reached. Check your connection and try again.' : 'The plan could not be loaded. Please try again.';
      },
    });
  }

  loadTypes(): void {
    this.typesLoading = true;
    this.api.planTypes({ pageSize: 100, sort: 'name' }).subscribe({
      next: (res: any) => {
        this.typesLoading = false;
        this.types = (res?.rows || []).map((t: any) => ({ name: t.name, type_name: t.type_name, active: t.active, plan: t.plan }));
      },
      error: () => {
        this.typesLoading = false;
        this.types = [];
      },
    });
    this.api.plans({ pageSize: 10 }).subscribe({ next: (res: any) => (this.sitePlans = res?.sitePlans || []), error: () => {} });
  }

  /** Types a new plan can use: active and not used by another plan (one plan per type). */
  get freeTypes(): TypeOption[] {
    return this.types.filter((t) => t.active && !t.plan);
  }

  get takenTypes(): TypeOption[] {
    return this.types.filter((t) => !t.active || t.plan);
  }

  /** Puts a saved plan in the form; benefit modes follow the stored numbers. */
  private fill(plan: any): void {
    const value: any = { Id: plan.Id };
    for (const k of Object.keys(FIELD_LABELS)) value[k] = plan[k] ?? null;
    value.membership_plan_currency = plan.membership_plan_currency || 'INR';
    value.membership_plan_dicount = plan.membership_plan_dicount ?? 0;
    for (const b of BENEFITS) {
      const n = plan[b.key] === null || plan[b.key] === undefined || plan[b.key] === '' ? 0 : Number(plan[b.key]);
      value[b.key] = n;
      this.modes[b.key] = n === -1 ? 'unlimited' : n > 0 ? 'limit' : 'off';
      if (n > 0) this.lastLimit[b.key] = n;
    }
    this.form.reset(value);
    this.form.get('membership_plan_type')?.disable();
    this.submitted = false;
    this.serverError = '';
  }

  // ------------------------------------------------------------------ benefits

  setMode(key: string, mode: BenefitMode): void {
    const c = this.form.get(key);
    if (!c || this.modes[key] === mode) return;
    if (this.modes[key] === 'limit' && Number(c.value) > 0) this.lastLimit[key] = Number(c.value);
    this.modes[key] = mode;
    c.setValue(mode === 'off' ? 0 : mode === 'unlimited' ? -1 : this.lastLimit[key] || 10);
    c.markAsDirty();
  }

  limitInvalid(key: string): boolean {
    const c = this.form.get(key);
    if (this.modes[key] !== 'limit' || !c) return false;
    const n = Number(c.value);
    return (c.touched || this.submitted) && !(Number.isInteger(n) && n >= 1 && n <= 1000000);
  }

  // ------------------------------------------------------------------ price

  get amount(): number {
    return Math.max(0, Math.floor(Number(this.form.get('membership_plan_amount')?.value) || 0));
  }

  get discount(): number {
    const d = Number(this.form.get('membership_plan_dicount')?.value);
    return d > 0 && d < 100 ? Math.floor(d) : 0;
  }

  get finalPrice(): number {
    return payableAmount({ membership_plan_amount: this.amount, membership_plan_dicount: this.discount });
  }

  get youSave(): number {
    return this.amount - this.finalPrice;
  }

  get freeWithDiscount(): boolean {
    return this.amount === 0 && Number(this.form.get('membership_plan_dicount')?.value) > 0;
  }

  // ------------------------------------------------------------------ preview

  /** The plan as the form describes it, in the shape the website card reads. */
  get previewPlan(): any {
    const v = this.form.getRawValue();
    const typeName = v.membership_plan_type || this.saved?.membership_plan_type || '';
    return {
      ...v,
      membership_plan_id: this.saved?.membership_plan_id ?? 'new-plan',
      membership_plan_type: typeName || (v.membership_plan_name || 'New plan').replace(/ /g, '_'),
      membership_plan_amount: this.amount,
      membership_plan_dicount: this.discount,
    };
  }

  /** Colour theme as the website would give it among its listed plans. */
  get previewTheme(): MembershipTheme {
    const p = this.previewPlan;
    const willList = this.saved ? this.saved.membership_plan_default !== 1 : true;
    if (!willList) return themeForSingle(p);
    const others = this.sitePlans.filter((x) => x.membership_plan_id !== p.membership_plan_id);
    const id = this.saved?.membership_plan_id ?? '99999999999999';
    const themes = assignThemes([...others, { ...p, membership_plan_id: id }]);
    return themes[id] || themeForSingle(p);
  }

  openPreview(): void {
    this.modal.open(this.previewTpl, { centered: true, scrollable: true, ariaLabelledBy: 'ap-preview-title' });
  }

  // ------------------------------------------------------------------ validation helpers

  invalid(key: string): boolean {
    const c = this.form.get(key);
    return !!c && c.invalid && (c.touched || this.submitted);
  }

  errorOf(key: string): string {
    const c = this.form.get(key);
    if (!c || !c.errors) return '';
    if (c.errors['required']) return key === 'membership_plan_type' ? 'Please choose the plan type.' : `Please enter the ${FIELD_LABELS[key].toLowerCase()}.`;
    if (c.errors['maxlength']) return `At most ${c.errors['maxlength'].requiredLength} characters.`;
    if (c.errors['pattern']) return 'Letters only, for example INR.';
    if (c.errors['range']) {
      const { min, max } = c.errors['range'];
      return `A whole number from ${min.toLocaleString('en-IN')} to ${max.toLocaleString('en-IN')}.`;
    }
    return 'Please check this value.';
  }

  /** Fields whose value differs from the saved plan (edit). */
  private changedFields(): string[] {
    if (!this.saved) return Object.keys(FIELD_LABELS);
    const v = this.form.getRawValue();
    return Object.keys(FIELD_LABELS).filter((k) => k !== 'membership_plan_type' && String(v[k] ?? '').trim() !== String(this.saved[k] ?? '').trim());
  }

  get changedCount(): number {
    return this.saved ? this.changedFields().length : 0;
  }

  get canLeaveSafely(): boolean {
    return this.saved ? this.changedCount === 0 : !this.form.dirty;
  }

  // ------------------------------------------------------------------ actions

  async onSubmit(): Promise<void> {
    if (this.saving) return;
    this.submitted = true;
    this.serverError = '';
    this.serverField = '';
    this.form.markAllAsTouched();
    const badLimit = BENEFITS.find((b) => this.limitInvalid(b.key));
    if (this.form.invalid || badLimit || this.freeWithDiscount) {
      this.focusFirstError();
      return;
    }
    const v = this.form.getRawValue();
    if (!this.editing) {
      const body: any = {};
      for (const k of Object.keys(FIELD_LABELS)) body[k] = v[k];
      body.membership_plan_name = String(v.membership_plan_name).trim();
      this.send(body);
      return;
    }
    const changed = this.changedFields();
    if (!changed.length) {
      this.alert.info('Nothing to update', 'No value has changed.');
      return;
    }
    const body: any = { Id: this.id };
    for (const k of changed) body[k] = k === 'membership_plan_name' ? String(v[k]).trim() : v[k];
    const subs = Number(this.saved?.active_subscribers) || 0;
    const list = changed.map((k) => `<li>${FIELD_LABELS[k]}</li>`).join('');
    await this.alert.confirmAction({
      title: 'Update this plan?',
      html:
        `<p>Changed: </p><ul class="text-start">${list}</ul>` +
        (subs
          ? `<p><b>${subs} member${subs === 1 ? ' has' : 's have'}</b> this plan now. They keep their current balances and expiry date; the new values apply to members who buy it from now on.</p>`
          : '<p>Nobody has this plan right now.</p>'),
      confirmText: 'Update plan',
      action: () => this.api.savePlan(body),
      successTitle: false,
    }).then((res) => this.afterSave(res, false));
  }

  private send(body: any): void {
    this.saving = true;
    this.api.savePlan(body).subscribe({
      next: (res: any) => {
        this.saving = false;
        if (!res?.success) {
          this.serverError = res?.message || 'The plan could not be saved.';
          this.serverField = res?.field || '';
          return;
        }
        this.afterSave(res);
      },
      error: () => {
        this.saving = false;
        this.serverError = 'The plan could not be saved. Please try again.';
      },
    });
  }

  private afterSave(res: any, toast = true): void {
    if (!res) return; // cancelled, or refused (the popup showed why)
    if (toast) this.alert.toast('success', res.message || 'Saved.');
    this.form.markAsPristine();
    this.saved = null;
    this.router.navigate(['viweplan-page']);
  }

  private focusFirstError(): void {
    setTimeout(() => {
      const el = document.querySelector('.apf .is-invalid, .apf .apf-benefit.is-invalid input') as HTMLElement | null;
      el?.focus();
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  }

  async reset(): Promise<void> {
    if (this.canLeaveSafely) return;
    const ok = await this.alert.ask({
      title: this.editing ? 'Undo your changes?' : 'Clear the form?',
      text: this.editing ? 'The form goes back to the saved plan.' : 'Everything you entered is cleared.',
      confirmText: this.editing ? 'Undo changes' : 'Clear',
    });
    if (!ok) return;
    if (this.editing && this.saved) this.fill(this.saved);
    else {
      this.form.reset({ Id: '', membership_plan_type: '', membership_plan_name: '', membership_plan_amount: null, membership_plan_currency: 'INR', membership_plan_dicount: 0, membership_plan_validity_date: 30, ...Object.fromEntries(BENEFITS.map((b) => [b.key, 0])) });
      BENEFITS.forEach((b) => (this.modes[b.key] = 'off'));
      this.lastLimit = {};
      this.submitted = false;
      this.serverError = '';
    }
  }

  async cancel(): Promise<void> {
    if (!this.canLeaveSafely) {
      const ok = await this.alert.ask({
        title: 'Leave without saving?',
        text: 'Your changes to this plan will be lost.',
        danger: true,
        confirmText: 'Leave',
        cancelText: 'Stay',
      });
      if (!ok) return;
    }
    this.form.markAsPristine();
    this.router.navigate(['viweplan-page']);
  }
}
