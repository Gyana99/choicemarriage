import { Component, OnDestroy, OnInit, TemplateRef, ViewChild } from '@angular/core';
import { Router } from '@angular/router';
import { NgbModal, NgbModalRef } from '@ng-bootstrap/ng-bootstrap';
import { Subject, Subscription } from 'rxjs';
import { debounceTime, distinctUntilChanged } from 'rxjs/operators';
import { AdminAlertService } from 'src/app/services/admin-alert.service';
import { ApiService } from 'src/app/services/api.service';

interface PlanTypeRow {
  id: number;
  type_name: string;
  name: string;
  active: boolean;
  plans: number;
  plan: { id: number; name: string; active: boolean } | null;
}

/**
 * /type-page — membership plan types (table `type`). List with summary, search, status filter and
 * paging from POST /admin/planTypes; add / edit in a window; activate, deactivate and delete through
 * the server, which refuses what would break a plan or subscriber history (a type in use cannot be
 * renamed or deleted, a duplicate name is refused).
 */
@Component({
  selector: 'app-addtype',
  templateUrl: './addtype.component.html',
  styleUrls: ['./addtype.component.scss'],
})
export class AddtypeComponent implements OnInit, OnDestroy {
  @ViewChild('formTpl') formTpl!: TemplateRef<any>;

  readonly pageSizes = [10, 25, 50, 100];
  readonly skeletonRows = Array.from({ length: 5 });

  rows: PlanTypeRow[] = [];
  summary: { total: number; active: number; inactive: number; withPlan: number } | null = null;
  total = 0;
  search = '';
  status: 'all' | 'active' | 'inactive' = 'all';
  sort: 'id' | 'name' | 'status' = 'id';
  dir: 'asc' | 'desc' = 'asc';
  page = 1;
  pageSize = 10;
  loading = true;
  loadError = '';
  busyId: number | null = null;

  // add / edit window
  editing: PlanTypeRow | null = null;
  formName = '';
  formActive = true;
  formError = '';
  saving = false;
  submitted = false;
  private modalRef?: NgbModalRef;

  private readonly search$ = new Subject<string>();
  private listSub?: Subscription;
  private readonly subs = new Subscription();

  constructor(private api: ApiService, private alert: AdminAlertService, private modal: NgbModal, private router: Router) {}

  ngOnInit(): void {
    this.subs.add(
      this.search$.pipe(debounceTime(350), distinctUntilChanged()).subscribe(() => {
        this.page = 1;
        this.load();
      })
    );
    this.load();
  }

  ngOnDestroy(): void {
    this.subs.unsubscribe();
    this.listSub?.unsubscribe();
    this.modalRef?.close();
  }

  load(): void {
    this.loading = true;
    this.loadError = '';
    this.listSub?.unsubscribe();
    this.listSub = this.api
      .planTypes({ search: this.search.trim(), status: this.status, sort: this.sort, dir: this.dir, page: this.page, pageSize: this.pageSize })
      .subscribe({
        next: (res: any) => {
          this.loading = false;
          if (!res?.success) {
            this.loadError = res?.message || 'The plan types could not be loaded.';
            this.rows = [];
            return;
          }
          this.rows = res.rows || [];
          this.total = Number(res.total) || 0;
          this.summary = res.summary;
          if (!this.rows.length && this.total > 0 && this.page > 1) {
            this.page = Math.ceil(this.total / this.pageSize);
            this.load();
          }
        },
        error: (err) => {
          this.loading = false;
          this.rows = [];
          this.loadError = err?.status === 0 ? 'The server could not be reached. Check your connection and try again.' : 'The plan types could not be loaded. Please try again.';
        },
      });
  }

  onSearch(v: string): void {
    this.search = v;
    this.search$.next(v.trim());
  }

  setStatus(s: 'all' | 'active' | 'inactive'): void {
    if (this.status === s) return;
    this.status = s;
    this.page = 1;
    this.load();
  }

  get hasFilters(): boolean {
    return !!(this.search.trim() || this.status !== 'all');
  }

  resetFilters(): void {
    this.search = '';
    this.search$.next('');
    this.status = 'all';
    this.page = 1;
    this.load();
  }

  sortBy(col: 'id' | 'name' | 'status'): void {
    if (this.sort === col) this.dir = this.dir === 'asc' ? 'desc' : 'asc';
    else {
      this.sort = col;
      this.dir = 'asc';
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

  trackRow(_: number, r: PlanTypeRow): number {
    return r.id;
  }

  openPlan(r: PlanTypeRow): void {
    if (r.plan) this.router.navigate(['/addplan-page', r.plan.id]);
  }

  // ------------------------------------------------------------------ add / edit

  openForm(r: PlanTypeRow | null): void {
    this.editing = r;
    this.formName = r ? r.type_name : '';
    this.formActive = r ? r.active : true;
    this.formError = '';
    this.submitted = false;
    this.modalRef = this.modal.open(this.formTpl, { centered: true, ariaLabelledBy: 'pt-form-title', backdrop: 'static' });
  }

  get storedAs(): string {
    return this.formName.replace(/\s+/g, ' ').trim().replace(/ /g, '_');
  }

  get nameError(): string {
    const v = this.formName.replace(/\s+/g, ' ').trim();
    if (!v) return 'Please enter the plan type name.';
    if (v.length > 45) return 'At most 45 characters.';
    if (!/^[\p{L}\p{N} &+\-()]+$/u.test(v)) return 'Use letters, numbers, spaces and & + - ( ) only.';
    return '';
  }

  /** A type a plan uses cannot be renamed (plans and subscriptions store its name). */
  get renameLocked(): boolean {
    return !!this.editing?.plan;
  }

  async save(modal: NgbModalRef): Promise<void> {
    this.submitted = true;
    if (this.nameError || this.saving) return;
    this.saving = true;
    this.formError = '';
    this.api.savePlanType({ id: this.editing?.id ?? null, type_name: this.formName, active: this.formActive }).subscribe({
      next: (res: any) => {
        this.saving = false;
        if (!res?.success) {
          this.formError = res?.message || 'The plan type could not be saved.';
          return;
        }
        modal.close();
        this.alert.toast('success', res.message || 'Saved.');
        this.load();
      },
      error: () => {
        this.saving = false;
        this.formError = 'The plan type could not be saved. Please try again.';
      },
    });
  }

  // ------------------------------------------------------------------ actions

  async toggle(r: PlanTypeRow): Promise<void> {
    if (this.busyId !== null) return;
    this.busyId = r.id;
    try {
      const res = await this.alert.confirmAction({
        title: r.active ? `Deactivate "${r.type_name}"?` : `Activate "${r.type_name}"?`,
        html: r.active
          ? `<p>It will no longer be offered when adding a new plan.${r.plan ? ` The plan <b>${this.esc(r.plan.name)}</b> that uses it is <b>not</b> changed and stays on the website.` : ''}</p>`
          : '<p>It can be chosen again when adding a new plan.</p>',
        danger: r.active,
        confirmText: r.active ? 'Deactivate' : 'Activate',
        action: () => this.api.setPlanTypeStatus(r.id, !r.active),
        successTitle: false,
      });
      if (res) this.load();
    } finally {
      this.busyId = null;
    }
  }

  async remove(r: PlanTypeRow): Promise<void> {
    if (this.busyId !== null) return;
    if (r.plan) {
      this.alert.warning(
        'This plan type is in use',
        `The plan "${r.plan.name}" uses "${r.type_name}", so it cannot be deleted. You can deactivate it instead, or delete the plan first if nobody ever bought it.`
      );
      return;
    }
    this.busyId = r.id;
    try {
      const res = await this.alert.confirmAction({
        title: `Delete "${r.type_name}"?`,
        html: '<p>The plan type is removed for good. No plan uses it. This cannot be undone.</p>',
        danger: true,
        confirmText: 'Delete',
        action: () => this.api.deletePlanType(r.id),
        successTitle: false,
      });
      if (res) this.load();
    } finally {
      this.busyId = null;
    }
  }

  private esc(v: any): string {
    return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' } as any)[c]);
  }
}
