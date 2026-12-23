import { Component, OnDestroy, OnInit, TemplateRef, ViewChild } from '@angular/core';
import { Router } from '@angular/router';
import { NgbModal } from '@ng-bootstrap/ng-bootstrap';
import { Subject, Subscription } from 'rxjs';
import { debounceTime } from 'rxjs/operators';
import { AdminAlertService } from 'src/app/services/admin-alert.service';
import { ApiService } from 'src/app/services/api.service';
import { MembershipTheme, assignThemes, planSpecs, themeForSingle } from '../plan-kit/membership-theme';

interface PlanTypeOption {
  id: number;
  type_name: string;
  name: string;
  active: boolean;
}

/**
 * /viweplan-page — membership plans. Summary, search, filters, sorting and paging from
 * POST /admin/plans; a website-style preview; edit (→ /addplan-page/:Id), activate / deactivate and
 * delete through the server, which keeps the default plan and plans with members safe.
 */
@Component({
  selector: 'app-viweplan',
  templateUrl: './viweplan.component.html',
  styleUrls: ['./viweplan.component.scss'],
})
export class ViweplanComponent implements OnInit, OnDestroy {
  @ViewChild('previewTpl') previewTpl!: TemplateRef<any>;

  readonly pageSizes = [10, 25, 50, 100];
  readonly skeletonRows = Array.from({ length: 5 });

  rows: any[] = [];
  types: PlanTypeOption[] = [];
  summary: { total: number; active: number; inactive: number; types: number; subscribers: number; paidSubscribers: number } | null = null;
  total = 0;
  /** Colour themes as the website assigns them (over the plans it lists). */
  themes: Record<string, MembershipTheme> = {};

  search = '';
  type = '';
  status: 'all' | 'active' | 'inactive' = 'all';
  minPrice: number | null = null;
  maxPrice: number | null = null;
  sort = 'price';
  dir: 'asc' | 'desc' = 'asc';
  page = 1;
  pageSize = 10;

  loading = true;
  loadError = '';
  busyId: number | null = null;
  previewPlan: any = null;

  private readonly filter$ = new Subject<void>();
  private listSub?: Subscription;
  private readonly subs = new Subscription();

  constructor(private api: ApiService, private alert: AdminAlertService, private modal: NgbModal, private router: Router) {}

  ngOnInit(): void {
    this.subs.add(
      this.filter$.pipe(debounceTime(350)).subscribe(() => {
        this.page = 1;
        this.load();
      })
    );
    this.load();
  }

  ngOnDestroy(): void {
    this.subs.unsubscribe();
    this.listSub?.unsubscribe();
    this.modal.dismissAll();
  }

  load(): void {
    this.loading = true;
    this.loadError = '';
    this.listSub?.unsubscribe();
    this.listSub = this.api
      .plans({
        search: this.search.trim(),
        type: this.type,
        status: this.status,
        minPrice: this.validPrice(this.minPrice),
        maxPrice: this.validPrice(this.maxPrice),
        sort: this.sort,
        dir: this.dir,
        page: this.page,
        pageSize: this.pageSize,
      })
      .subscribe({
        next: (res: any) => {
          this.loading = false;
          if (!res?.success) {
            this.rows = [];
            this.loadError = res?.message || 'The plans could not be loaded.';
            return;
          }
          this.rows = res.rows || [];
          this.total = Number(res.total) || 0;
          this.summary = res.summary;
          this.types = res.types || [];
          this.themes = assignThemes(res.sitePlans || []);
          if (!this.rows.length && this.total > 0 && this.page > 1) {
            this.page = Math.ceil(this.total / this.pageSize);
            this.load();
          }
        },
        error: (err) => {
          this.loading = false;
          this.rows = [];
          this.loadError = err?.status === 0 ? 'The server could not be reached. Check your connection and try again.' : 'The plans could not be loaded. Please try again.';
        },
      });
  }

  private validPrice(v: any): number | null {
    const n = Number(v);
    return v === null || v === '' || v === undefined || !Number.isFinite(n) || n < 0 ? null : Math.floor(n);
  }

  get priceRangeError(): string {
    const a = this.validPrice(this.minPrice);
    const b = this.validPrice(this.maxPrice);
    return a !== null && b !== null && a > b ? 'The minimum price is above the maximum.' : '';
  }

  onFilter(): void {
    this.filter$.next();
  }

  applyNow(): void {
    this.page = 1;
    this.load();
  }

  setStatus(s: 'all' | 'active' | 'inactive'): void {
    if (this.status === s) return;
    this.status = s;
    this.applyNow();
  }

  get hasFilters(): boolean {
    return !!(this.search.trim() || this.type || this.status !== 'all' || this.validPrice(this.minPrice) !== null || this.validPrice(this.maxPrice) !== null);
  }

  resetFilters(): void {
    this.search = '';
    this.type = '';
    this.status = 'all';
    this.minPrice = null;
    this.maxPrice = null;
    this.applyNow();
  }

  sortBy(col: string): void {
    if (this.sort === col) this.dir = this.dir === 'asc' ? 'desc' : 'asc';
    else {
      this.sort = col;
      this.dir = col === 'subscribers' || col === 'created' ? 'desc' : 'asc';
    }
    this.load();
  }

  sortIcon(col: string): string {
    return this.sort !== col ? 'fa-sort' : this.dir === 'asc' ? 'fa-sort-up' : 'fa-sort-down';
  }

  ariaSort(col: string): string {
    return this.sort !== col ? 'none' : this.dir === 'asc' ? 'ascending' : 'descending';
  }

  onPage(p: number): void {
    this.page = p;
    this.load();
  }

  onPageSize(): void {
    this.page = 1;
    this.load();
  }

  get firstShown(): number {
    return this.total ? (this.page - 1) * this.pageSize + 1 : 0;
  }

  get lastShown(): number {
    return Math.min(this.page * this.pageSize, this.total);
  }

  trackRow(_: number, r: any): number {
    return r.Id;
  }

  // ------------------------------------------------------------------ display helpers

  typeLabel(r: any): string {
    return r.type_name || String(r.membership_plan_type || '').replace(/_/g, ' ');
  }

  money(v: any, currency?: string): string {
    const n = Number(v) || 0;
    const c = String(currency || 'INR').toUpperCase();
    return c === 'INR' ? `₹${n.toLocaleString('en-IN')}` : `${c} ${n.toLocaleString('en-IN')}`;
  }

  /** 0 / empty = not included, -1 = unlimited, n = n uses (services/membershipService.js). */
  limit(v: any): { text: string; cls: string } {
    if (v === null || v === undefined || v === '') return { text: '—', cls: 'is-none' };
    const n = Number(v);
    if (n === -1) return { text: 'Unlimited', cls: 'is-unlimited' };
    if (!(n > 0)) return { text: 'No', cls: 'is-none' };
    return { text: n.toLocaleString('en-IN'), cls: '' };
  }

  themeOf(r: any): MembershipTheme {
    return this.themes[r.membership_plan_id] || themeForSingle(r);
  }

  benefitCount(r: any): number {
    return planSpecs(r).filter((s) => s.key !== 'validity' && s.state === 'available').length;
  }

  // ------------------------------------------------------------------ actions

  add(): void {
    this.router.navigate(['/addplan-page']);
  }

  edite(Id: number): void {
    this.router.navigate(['/addplan-page', Id]);
  }

  view(r: any): void {
    this.previewPlan = r;
    this.modal.open(this.previewTpl, { centered: true, scrollable: true, size: 'lg', ariaLabelledBy: 'vp-preview-title' });
  }

  async publish(r: any): Promise<void> {
    if (this.busyId !== null) return;
    const activating = Number(r.membership_plan_status) !== 1;
    if (!activating && r.membership_plan_default === 1) {
      this.alert.warning('This is the default plan', 'Every newly approved member gets this plan, so it cannot be deactivated.');
      return;
    }
    const subs = Number(r.active_subscribers) || 0;
    this.busyId = r.Id;
    try {
      const res = await this.alert.confirmAction({
        title: activating ? `Activate "${r.membership_plan_name}"?` : `Deactivate "${r.membership_plan_name}"?`,
        html: activating
          ? '<p>The plan will be shown on the website and members can buy it.</p>'
          : `<p>The plan will be hidden from the website, so nobody can buy it.</p>${
              subs
                ? `<p><b>${subs} member${subs === 1 ? '' : 's'}</b> currently on this plan ${subs === 1 ? 'keeps' : 'keep'} it, with the remaining balance${subs === 1 ? '' : 's'}, until it expires.</p>`
                : ''
            }`,
        danger: !activating,
        confirmText: activating ? 'Activate' : 'Deactivate',
        action: () => this.api.setPlanStatus(r.Id, activating),
        successTitle: false,
      });
      if (res) this.load();
    } finally {
      this.busyId = null;
    }
  }

  async remove(r: any): Promise<void> {
    if (this.busyId !== null) return;
    if (r.membership_plan_default === 1) {
      this.alert.warning('This is the default plan', 'Every newly approved member gets this plan, so it cannot be deleted.');
      return;
    }
    if (Number(r.activations) > 0) {
      this.alert.warning(
        'This plan cannot be deleted',
        `${r.activations} member subscription${Number(r.activations) === 1 ? '' : 's'} refer to "${r.membership_plan_name}". Deactivate it instead: it disappears from the website and members who have it keep it.`
      );
      return;
    }
    this.busyId = r.Id;
    try {
      const res = await this.alert.confirmAction({
        title: `Delete "${r.membership_plan_name}"?`,
        html: '<p>Nobody has ever bought this plan. It is removed for good and its plan type can be used for a new plan. This cannot be undone.</p>',
        danger: true,
        confirmText: 'Delete',
        action: () => this.api.deletePlan(r.Id),
        successTitle: false,
      });
      if (res) this.load();
    } finally {
      this.busyId = null;
    }
  }
}
