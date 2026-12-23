import { Component, Input, OnDestroy, OnInit } from '@angular/core';
import { Subject, Subscription, of } from 'rxjs';
import { catchError, debounceTime, distinctUntilChanged, switchMap, tap } from 'rxjs/operators';
import { AdminAlertService } from 'src/app/services/admin-alert.service';
import { ApiService } from 'src/app/services/api.service';
import { AppService } from 'src/app/services/app.service';
import { MembershipTheme, assignThemes, themeForSingle } from 'src/app/pages/plan-kit/membership-theme';

type Mode = 'assign' | 'upgrade';

/** Benefit columns of membership_plan with the balance counter they fill (services/membershipService.js). */
export const PLAN_BENEFITS: { col: string; counter: string; label: string; icon: string }[] = [
  { col: 'membership_plan_visibility', counter: 'profile_viwe', label: 'Profile views', icon: 'fa-solid fa-id-card' },
  { col: 'membership_plan_no_of_photo', counter: 'photoviwe', label: 'Photo views', icon: 'fa-solid fa-images' },
  { col: 'membership_plan_no_of_contact', counter: 'contact_view', label: 'Contact views', icon: 'fa-solid fa-address-book' },
  { col: 'membership_plan_show_contact_number_other', counter: 'contact_view_other', label: 'Number shown to others', icon: 'fa-solid fa-phone' },
  { col: 'membership_plan_of_send_message', counter: 'sendmessage', label: 'Messages', icon: 'fa-solid fa-envelope' },
  { col: 'membership_plan_chating', counter: 'chating', label: 'Chats', icon: 'fa-solid fa-comments' },
  { col: 'membership_plan_no_of_horscope', counter: 'horscope', label: 'Horoscope views / Kundali requests', icon: 'fa-solid fa-star-and-crescent' },
];

const MODE_LABELS: Record<string, string> = { online: 'Online', offline: 'Offline', direct: 'Direct', other: 'Other' };
const RECEIPT_MAX = 5 * 1024 * 1024;

/**
 * Add to Paid (/addtopaid, mode "assign") and Upgrade (/upgrade, mode "upgrade"): find a member, choose
 * a plan, see what the existing membership rules will do (server dry run), record the payment and
 * activate. Everything comes from /admin/membership/*; the server checks the price, the payment and
 * duplicates again and does the activation and the payment record in one transaction.
 */
@Component({
  selector: 'app-plan-assign',
  templateUrl: './plan-assign.component.html',
  styleUrls: ['./plan-assign.component.scss'],
})
export class PlanAssignComponent implements OnInit, OnDestroy {
  @Input() mode: Mode = 'assign';

  readonly benefits = PLAN_BENEFITS;
  readonly modeLabels = MODE_LABELS;
  readonly storage: string;

  // A. member
  query = '';
  results: any[] = [];
  searching = false;
  searched = false;
  searchError = '';
  memberLoading = false;
  memberError = '';
  data: any = null; // /admin/membership/member answer
  private readonly search$ = new Subject<string>();

  // B. plans
  plans: any[] = [];
  modes: string[] = [];
  plansLoading = true;
  plansError = '';
  selected: any = null;
  themes: Record<string, MembershipTheme> = {};
  paymentsStored = true;

  // C / D. dry run
  preview: any = null;
  previewLoading = false;
  previewError = '';
  private previewSub?: Subscription;

  // payment
  pay = { mode: '', received: null as number | null, date: '', reference: '', remarks: '', linkSlip: false };
  receipt: { name: string; data: string; size: number } | null = null;
  receiptError = '';
  submitted = false;
  submitting = false;
  private requestKey = '';

  showHistory = false;
  private readonly subs = new Subscription();

  constructor(private api: ApiService, private alert: AdminAlertService, appService: AppService) {
    this.storage = `${appService.getFilePath()}storage/`;
  }

  ngOnInit(): void {
    this.newRequestKey();
    this.pay.date = this.today;
    this.subs.add(
      this.search$
        .pipe(
          debounceTime(350),
          distinctUntilChanged(),
          tap((q) => {
            this.searchError = '';
            this.searching = q.length >= 2;
            if (q.length < 2) {
              this.results = [];
              this.searched = false;
            }
          }),
          switchMap((q) =>
            q.length < 2
              ? of(null)
              : this.api.membershipSearch(q).pipe(
                  catchError(() => {
                    this.searchError = 'The search failed. Check your connection and try again.';
                    return of(null);
                  })
                )
          )
        )
        .subscribe((res: any) => {
          this.searching = false;
          if (!res) return;
          this.searched = true;
          this.results = res?.rows || [];
        })
    );
    this.loadPlans();
  }

  ngOnDestroy(): void {
    this.subs.unsubscribe();
    this.previewSub?.unsubscribe();
  }

  get isUpgrade(): boolean {
    return this.mode === 'upgrade';
  }

  get today(): string {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  get minDate(): string {
    const d = new Date(Date.now() - 365 * 86400000);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  private newRequestKey(): void {
    const rnd = (window.crypto as any)?.randomUUID ? (window.crypto as any).randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    this.requestKey = String(rnd).replace(/[^A-Za-z0-9-]/g, '').slice(0, 64);
  }

  // ------------------------------------------------------------------ A. member

  onQuery(v: string): void {
    this.query = v;
    this.search$.next(v.trim());
  }

  searchNow(): void {
    const q = this.query.trim();
    if (q.length < 2) {
      this.alert.info('Type at least 2 characters', 'Search by profile ID, name, mobile number or email address.');
      return;
    }
    // exact profile ID typed: open it straight away
    const exact = this.results.find((r) => r.user_id.toLowerCase() === q.toLowerCase());
    if (exact) this.selectMember(exact.user_id);
    else this.search$.next(q + ' ');
  }

  selectMember(id: string): void {
    this.results = [];
    this.searched = false;
    this.query = id;
    this.loadMember(id);
  }

  loadMember(id: string, keepPlan = false): void {
    this.memberLoading = true;
    this.memberError = '';
    if (!keepPlan) this.clearPlan();
    this.api.membershipMember(id).subscribe({
      next: (res: any) => {
        this.memberLoading = false;
        if (!res?.success) {
          this.data = null;
          this.memberError = res?.message || 'The member could not be loaded.';
          if (res?.notFound) this.alert.warning('Member not found', res.message);
          return;
        }
        this.data = res;
        this.paymentsStored = !!res.features?.payments;
        if (this.selected) this.runPreview();
      },
      error: (err) => {
        this.memberLoading = false;
        this.memberError = err?.status === 0 ? 'The server could not be reached. Check your connection and try again.' : 'The member could not be loaded. Please try again.';
      },
    });
  }

  clearMember(): void {
    this.data = null;
    this.query = '';
    this.memberError = '';
    this.clearPlan();
  }

  get m(): any {
    return this.data?.member;
  }

  get ms(): any {
    return this.data?.membership;
  }

  photoUrl(file: string | null): string {
    return file && !/^no_profile_picture/i.test(file) ? this.storage + encodeURIComponent(file) : '';
  }

  receiptUrl(file: string): string {
    return `${this.storage}paymentslip/${encodeURIComponent(file)}`;
  }

  initials(name: string): string {
    return String(name || '?')
      .split(' ')
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0].toUpperCase())
      .join('');
  }

  /** none | free | active | expired: the member's plan right now. */
  get planState(): string {
    if (!this.ms || this.ms.status === 'none') return 'none';
    if (this.ms.status === 'expired') return 'expired';
    return this.ms.free ? 'free' : 'active';
  }

  stateLabel(s: string): string {
    return { none: 'No plan', free: 'Free plan', active: 'Paid plan active', expired: 'Plan expired' }[s] || s;
  }

  stateClass(s: string): string {
    return { none: 'is-plain', free: 'is-plain', active: 'is-approved', expired: 'is-rejected' }[s] || 'is-plain';
  }

  /** Add to Paid on a running paid plan, or Upgrade from Free: allowed (same rules), but say so. */
  get modeHint(): string {
    if (!this.data || !this.m?.approved) return '';
    if (!this.isUpgrade && this.planState === 'active') return 'upgrade';
    if (this.isUpgrade && (this.planState === 'free' || this.planState === 'none' || this.planState === 'expired')) return 'assign';
    return '';
  }

  // ------------------------------------------------------------------ B. plans

  loadPlans(): void {
    this.plansLoading = true;
    this.plansError = '';
    this.api.membershipPlans().subscribe({
      next: (res: any) => {
        this.plansLoading = false;
        if (!res?.success) {
          this.plansError = res?.message || 'The plans could not be loaded.';
          return;
        }
        this.plans = res.rows || [];
        this.modes = res.modes || [];
        this.paymentsStored = !!res.features?.payments;
        this.themes = assignThemes(this.plans);
      },
      error: () => {
        this.plansLoading = false;
        this.plansError = 'The plans could not be loaded. Please try again.';
      },
    });
  }

  themeOf(p: any): MembershipTheme {
    return (p && this.themes[p.membership_plan_id]) || themeForSingle(p);
  }

  isCurrent(p: any): boolean {
    return !!this.ms && this.ms.status === 'active' && this.ms.planId === p.membership_plan_id;
  }

  isLower(p: any): boolean {
    const cur = this.data?.currentPlan;
    return !!cur && this.planState === 'active' && p.payable < cur.payable;
  }

  choose(p: any): void {
    if (!this.data || !this.m?.approved) {
      this.alert.info('Choose a member first', 'Search for the member who paid, then choose the plan.');
      return;
    }
    if (this.selected?.membership_plan_id === p.membership_plan_id) return;
    this.selected = p;
    this.pay.received = p.payable;
    this.submitted = false;
    this.runPreview();
  }

  clearPlan(): void {
    this.selected = null;
    this.preview = null;
    this.previewError = '';
    this.previewSub?.unsubscribe();
    this.pay = { mode: '', received: null, date: this.today, reference: '', remarks: '', linkSlip: false };
    this.receipt = null;
    this.receiptError = '';
    this.submitted = false;
  }

  private runPreview(): void {
    if (!this.data || !this.selected) return;
    this.previewLoading = true;
    this.previewError = '';
    this.preview = null;
    this.previewSub?.unsubscribe();
    this.previewSub = this.api.membershipPreview(this.m.user_id, this.selected.membership_plan_id).subscribe({
      next: (res: any) => {
        this.previewLoading = false;
        if (!res?.success) {
          this.previewError = res?.message || 'This plan cannot be given to this member.';
          return;
        }
        this.preview = res;
      },
      error: () => {
        this.previewLoading = false;
        this.previewError = 'The result could not be worked out. Please try again.';
      },
    });
  }

  // ------------------------------------------------------------------ display helpers

  limit(v: any): { text: string; cls: string } {
    if (v === null || v === undefined || v === '') return { text: 'Not set', cls: 'is-none' };
    const n = Number(v);
    if (n === -1) return { text: 'Unlimited', cls: 'is-unlimited' };
    if (!(n > 0)) return { text: 'Not included', cls: 'is-none' };
    return { text: n.toLocaleString('en-IN'), cls: '' };
  }

  /** New plan vs current plan for one benefit: better / same / less. */
  compare(col: string): 'better' | 'same' | 'less' | '' {
    const cur = this.data?.currentPlan;
    if (!cur || !this.selected) return '';
    const rank = (v: any) => (Number(v) === -1 ? Infinity : Math.max(0, Number(v) || 0));
    const a = rank(this.selected[col]);
    const b = rank(cur[col]);
    return a > b ? 'better' : a < b ? 'less' : 'same';
  }

  typeLabel(t: any): string {
    return String(t || '').replace(/_/g, ' ');
  }

  money(v: any): string {
    const n = Number(v) || 0;
    return n ? `₹${n.toLocaleString('en-IN')}` : 'Free';
  }

  ruleText(rule: string): string {
    switch (rule) {
      case 'fresh':
        return "The member starts the new plan today: its balances replace the old ones and its validity counts from today.";
      case 'add_keep_date':
        return "The current plan is still running and has more days left than the new plan: the new plan's balances are added to what is left, and the expiry date stays the same.";
      case 'add_new_date':
        return "The current plan is still running: the new plan's balances are added to what is left, and the validity counts from today.";
      default:
        return '';
    }
  }

  days(from: string, to: string): number | null {
    const a = Date.parse(String(from || '').replace(' ', 'T'));
    const b = Date.parse(String(to || '').replace(' ', 'T'));
    return Number.isFinite(a) && Number.isFinite(b) ? Math.max(0, Math.round((b - a) / 86400000)) : null;
  }

  counterChange(counter: string): { before: any; after: any; up: boolean } {
    const before = this.preview?.before?.counters?.[counter];
    const after = this.preview?.after?.counters?.[counter];
    const r = (v: any) => (Number(v) === -1 ? Infinity : Number(v) || 0);
    return { before, after, up: r(after) > r(before) };
  }

  // ------------------------------------------------------------------ payment

  get due(): number {
    return this.selected ? Number(this.selected.payable) || 0 : 0;
  }

  get referenceNeeded(): boolean {
    return this.paymentsStored && this.due > 0 && this.pay.mode !== 'direct';
  }

  get errors(): Record<string, string> {
    const e: Record<string, string> = {};
    if (!this.pay.mode) e['mode'] = 'Please choose the payment mode.';
    const r = this.pay.received;
    if (r === null || r === undefined || String(r) === '') e['received'] = 'Please enter the amount received.';
    else if (!Number.isInteger(Number(r)) || Number(r) < 0) e['received'] = 'A whole number of rupees.';
    else if (Number(r) !== this.due) e['received'] = `Must equal the amount payable, ${this.money(this.due)}. Part payments are not supported.`;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(this.pay.date)) e['date'] = 'Please enter the payment date.';
    else if (this.pay.date > this.today) e['date'] = 'The payment date cannot be in the future.';
    else if (this.pay.date < this.minDate) e['date'] = 'At most a year ago.';
    const ref = this.pay.reference.trim();
    if (this.referenceNeeded && !ref) e['reference'] = 'Please enter the transaction or reference number.';
    else if (ref && (ref.length > 100 || !/^[A-Za-z0-9 ._/#:-]+$/.test(ref))) e['reference'] = 'Letters, numbers and . _ / # : - only (at most 100).';
    if (this.pay.remarks.length > 500) e['remarks'] = 'At most 500 characters.';
    return e;
  }

  err(k: string): string {
    return this.submitted ? this.errors[k] || '' : '';
  }

  onReceipt(ev: Event): void {
    const input = ev.target as HTMLInputElement;
    const file = input.files && input.files[0];
    this.receiptError = '';
    this.receipt = null;
    if (!file) return;
    if (!/^(image\/(jpeg|png|webp)|application\/pdf)$/.test(file.type)) {
      this.receiptError = 'Choose a JPG, PNG, WEBP or PDF file.';
      input.value = '';
      return;
    }
    if (file.size > RECEIPT_MAX) {
      this.receiptError = 'The file is larger than 5 MB.';
      input.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = () => (this.receipt = { name: file.name, data: String(reader.result), size: file.size });
    reader.onerror = () => (this.receiptError = 'The file could not be read.');
    reader.readAsDataURL(file);
  }

  removeReceipt(input: HTMLInputElement): void {
    this.receipt = null;
    input.value = '';
  }

  get canSubmit(): boolean {
    return !!this.data && !!this.m?.approved && !!this.selected && !!this.preview && !this.previewLoading && !this.submitting;
  }

  async submit(): Promise<void> {
    if (this.submitting) return;
    this.submitted = true;
    if (!this.data || !this.selected) {
      this.alert.warning('Invalid plan selection', 'Choose a member and a plan first.');
      return;
    }
    if (!this.preview) {
      this.alert.warning('This plan cannot be given', this.previewError || 'Wait for the result to be worked out, then try again.');
      return;
    }
    const errs = Object.values(this.errors);
    if (errs.length) {
      this.alert.warning('Check the payment details', errs[0]);
      setTimeout(() => document.querySelector('.pa-pay .is-invalid')?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
      return;
    }
    const p = this.selected;
    const name = p.membership_plan_name || p.membership_plan_type;
    const warn =
      this.isCurrent(p)
        ? '<p class="pa-swal-warn">This is the member\'s current plan: it is bought again and the balances are added.</p>'
        : this.isLower(p)
        ? '<p class="pa-swal-warn">This plan costs less than the member\'s current plan.</p>'
        : '';
    const esc = (v: any) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' } as any)[c]);
    this.submitting = true;
    try {
      const res = await this.alert.confirmAction({
        title: this.isUpgrade ? 'Upgrade this membership?' : 'Assign this paid membership?',
        html: `
          <table class="pa-swal-table">
            <tr><th>Member</th><td>${esc(this.m.name)} (${esc(this.m.user_id)})</td></tr>
            <tr><th>${this.isUpgrade ? 'From' : 'Current'}</th><td>${esc(this.ms?.name || 'No plan')}</td></tr>
            <tr><th>${this.isUpgrade ? 'To' : 'Plan'}</th><td><b>${esc(name)}</b></td></tr>
            <tr><th>Amount</th><td><b>${this.money(this.due)}</b> · ${esc(MODE_LABELS[this.pay.mode] || this.pay.mode)}${this.pay.reference ? ' · ' + esc(this.pay.reference) : ''}</td></tr>
            <tr><th>Valid</th><td>${esc(String(this.preview.after.startsAt).slice(0, 10))} → <b>${esc(String(this.preview.after.endsAt).slice(0, 10))}</b></td></tr>
          </table>${warn}
          <p class="pa-swal-note">The plan is activated now and the payment is recorded as received.</p>`,
        confirmText: this.isUpgrade ? 'Upgrade membership' : 'Assign membership',
        action: () =>
          this.api.membershipActivate({
            id: this.m.user_id,
            planId: p.membership_plan_id,
            action: this.isUpgrade ? 'upgrade' : 'assign',
            requestKey: this.requestKey,
            expectedPayable: this.due,
            payment: {
              mode: this.pay.mode,
              received: Number(this.pay.received),
              date: this.pay.date,
              reference: this.pay.reference.trim(),
              remarks: this.pay.remarks.trim(),
              linkSlip: this.pay.linkSlip,
              receipt: this.paymentsStored && this.receipt ? this.receipt.data : null,
            },
          }),
        successTitle: 'Membership activated',
      });
      if (res) {
        this.newRequestKey();
        this.clearPlan();
        this.showHistory = true;
        this.loadMember(this.m.user_id); // refresh the member's plan, balances and history in place
      }
    } finally {
      this.submitting = false;
    }
  }

  trackId(_: number, r: any): string {
    return r.user_id || r.membership_plan_id || r.id || r.key;
  }
}
