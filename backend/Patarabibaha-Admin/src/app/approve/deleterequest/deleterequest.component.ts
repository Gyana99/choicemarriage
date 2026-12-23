import { Component, OnDestroy, OnInit, TemplateRef, ViewChild } from '@angular/core';
import { Router } from '@angular/router';
import { NgbModal, NgbModalRef } from '@ng-bootstrap/ng-bootstrap';
import { Subject, Subscription } from 'rxjs';
import { debounceTime, distinctUntilChanged } from 'rxjs/operators';
import { AdminAlertService } from 'src/app/services/admin-alert.service';
import { ApiService } from 'src/app/services/api.service';
import { AppService } from 'src/app/services/app.service';

export type DeleteStatus = 'pending' | 'approved' | 'rejected';

export interface DeleteRequestRow {
  request_id: number;
  user_id: string;
  name: string | null;
  email: string | null;
  phone: string | null;
  whatsapp: string | null;
  photo: string | null;
  gender: string | null;
  reason: string | null;
  created_at: string | null;
  status: DeleteStatus;
  review_note: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  account_status: string | null;
  profile_exists: boolean;
}

export interface DeleteSummary {
  total: number;
  pending: number;
  approved: number;
  rejected: number;
}

/**
 * Approve → Delete Request. Members ask for their profile to be deleted (POST /save on
 * user_delete_request from the member site); the admin approves or rejects here.
 *
 * Every number on the page comes from POST /admin/deleteRequests (one page of rows, the total for the
 * current filters and the summary counts). Approve removes the profile on the server exactly as
 * before (contact details kept on the request); Reject needs a reason and keeps the profile.
 * Both run through AdminAlertService.confirmAction: nothing happens on Cancel, the request runs
 * once inside the popup, and the server refuses a request that is no longer pending.
 */
@Component({
  selector: 'app-deleterequest',
  templateUrl: './deleterequest.component.html',
  styleUrls: ['./deleterequest.component.scss'],
})
export class DeleterequestComponent implements OnInit, OnDestroy {
  @ViewChild('detailTpl') detailTpl!: TemplateRef<any>;

  readonly pageSizes = [10, 25, 50, 100];
  readonly statusTabs: { key: 'all' | DeleteStatus; label: string }[] = [
    { key: 'pending', label: 'Pending' },
    { key: 'approved', label: 'Approved' },
    { key: 'rejected', label: 'Rejected' },
    { key: 'all', label: 'All' },
  ];
  readonly skeletonRows = Array.from({ length: 6 });

  rows: DeleteRequestRow[] = [];
  summary: DeleteSummary | null = null;
  canReject = false;
  total = 0;

  search = '';
  status: 'all' | DeleteStatus = 'pending';
  from = '';
  to = '';
  sort: 'date' | 'name' | 'id' | 'status' = 'date';
  dir: 'asc' | 'desc' = 'desc';
  page = 1;
  pageSize = 10;

  loading = true;
  loadError = '';
  /** request id of a row whose action is running (buttons disabled) */
  busyId: number | null = null;

  detail: any = null;
  detailRow: DeleteRequestRow | null = null;
  detailLoading = false;
  detailError = '';
  private modalRef?: NgbModalRef;

  private readonly storage: string;
  private readonly search$ = new Subject<string>();
  private listSub?: Subscription;
  private detailSub?: Subscription;
  private readonly subs = new Subscription();

  constructor(
    private api: ApiService,
    private alert: AdminAlertService,
    private modal: NgbModal,
    private router: Router,
    appService: AppService
  ) {
    this.storage = `${appService.getFilePath()}storage/`;
  }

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
    this.detailSub?.unsubscribe();
    this.modalRef?.close();
  }

  // ------------------------------------------------------------------ data

  load(): void {
    this.loading = true;
    this.loadError = '';
    this.listSub?.unsubscribe();
    this.listSub = this.api
      .deleteRequests({
        search: this.search.trim() || undefined,
        status: this.status,
        from: this.from || undefined,
        to: this.to || undefined,
        sort: this.sort,
        dir: this.dir,
        offset: (this.page - 1) * this.pageSize,
        limit: this.pageSize,
      })
      .subscribe({
        next: (res: any) => {
          this.loading = false;
          if (!res?.success || !Array.isArray(res.data)) {
            this.rows = [];
            this.total = 0;
            this.loadError = this.alert.messageOf(res, 'The delete requests could not be loaded.');
            return;
          }
          this.rows = res.data;
          this.total = Number(res.total) || 0;
          this.summary = res.summary || null;
          this.canReject = !!res.features?.reject;
          // the last row of a page was processed: show the previous page instead of an empty one
          if (!this.rows.length && this.total > 0 && this.page > 1) {
            this.page = Math.max(1, Math.ceil(this.total / this.pageSize));
            this.load();
          }
        },
        error: (err) => {
          this.loading = false;
          this.rows = [];
          this.total = 0;
          this.loadError = this.alert.messageOf(err, 'The delete requests could not be loaded.');
        },
      });
  }

  // ------------------------------------------------------------------ filters

  onSearch(value: string): void {
    this.search = value;
    this.search$.next(value.trim());
  }

  clearSearch(): void {
    this.onSearch('');
  }

  setStatus(s: 'all' | DeleteStatus): void {
    if (this.status === s) return;
    this.status = s;
    this.page = 1;
    this.load();
  }

  onDateChange(): void {
    if (this.from && this.to && this.from > this.to) {
      [this.from, this.to] = [this.to, this.from];
    }
    this.page = 1;
    this.load();
  }

  get hasFilters(): boolean {
    return !!(this.search.trim() || this.from || this.to || this.status !== 'pending');
  }

  resetFilters(): void {
    this.search = '';
    this.search$.next('');
    this.from = '';
    this.to = '';
    this.status = 'pending';
    this.sort = 'date';
    this.dir = 'desc';
    this.page = 1;
    this.load();
  }

  sortBy(col: 'date' | 'name' | 'id' | 'status'): void {
    if (this.sort === col) this.dir = this.dir === 'asc' ? 'desc' : 'asc';
    else {
      this.sort = col;
      this.dir = col === 'date' ? 'desc' : 'asc';
    }
    this.page = 1;
    this.load();
  }

  sortIcon(col: string): string {
    if (this.sort !== col) return 'fa-sort';
    return this.dir === 'asc' ? 'fa-sort-up' : 'fa-sort-down';
  }

  ariaSort(col: string): string {
    if (this.sort !== col) return 'none';
    return this.dir === 'asc' ? 'ascending' : 'descending';
  }

  onPageSize(): void {
    this.page = 1;
    this.load();
  }

  onPage(p: number): void {
    this.page = p;
    this.load();
  }

  get firstShown(): number {
    return this.total ? (this.page - 1) * this.pageSize + 1 : 0;
  }

  get lastShown(): number {
    return Math.min(this.page * this.pageSize, this.total);
  }

  // ------------------------------------------------------------------ display helpers

  photoOf(r: { photo?: string | null; gender?: string | null } | null): string {
    const file = r?.photo ? String(r.photo).trim() : '';
    if (file && !/^no_profile_picture/i.test(file)) return this.storage + encodeURIComponent(file);
    return this.avatarOf(r?.gender);
  }

  avatarOf(gender?: string | null): string {
    const g = String(gender || '').toLowerCase();
    return g === 'female' ? 'assets/images/avatar-female.svg' : g === 'male' ? 'assets/images/avatar-male.svg' : 'assets/images/default-avatar.svg';
  }

  /** A photo that does not load falls back to the default avatar once. */
  onPhotoError(ev: Event, gender?: string | null): void {
    const img = ev.target as HTMLImageElement;
    const fallback = this.avatarOf(gender);
    if (!img.src.endsWith(fallback)) img.src = fallback;
  }

  statusLabel(s: DeleteStatus | string): string {
    return s === 'approved' ? 'Approved' : s === 'rejected' ? 'Rejected' : 'Pending';
  }

  statusIcon(s: DeleteStatus | string): string {
    return s === 'approved' ? 'fa-circle-check' : s === 'rejected' ? 'fa-circle-xmark' : 'fa-hourglass-half';
  }

  accountLabel(r: DeleteRequestRow): string {
    if (!r.profile_exists) return 'Profile removed';
    if (!r.account_status) return 'No login';
    return r.account_status.charAt(0).toUpperCase() + r.account_status.slice(1);
  }

  trackRow(_: number, r: DeleteRequestRow): number {
    return r.request_id;
  }

  openProfile(r: DeleteRequestRow): void {
    if (!r.profile_exists) return;
    this.modalRef?.close();
    this.router.navigate(['/user', r.user_id]);
  }

  // ------------------------------------------------------------------ details

  view(r: DeleteRequestRow): void {
    this.detailRow = r;
    this.detail = null;
    this.detailError = '';
    this.detailLoading = true;
    this.modalRef = this.modal.open(this.detailTpl, { size: 'lg', centered: true, scrollable: true, ariaLabelledBy: 'ap-detail-title' });
    this.modalRef.result.finally(() => {
      this.detailSub?.unsubscribe();
      this.modalRef = undefined;
    }).catch(() => undefined);
    this.loadDetail(r.request_id);
  }

  loadDetail(id: number): void {
    this.detailSub?.unsubscribe();
    this.detailLoading = true;
    this.detailError = '';
    this.detailSub = this.api.deleteRequestDetail(id).subscribe({
      next: (res: any) => {
        this.detailLoading = false;
        if (!res?.success) {
          this.detailError = this.alert.messageOf(res, 'The request details could not be loaded.');
          return;
        }
        this.detail = res;
        this.detailRow = res.request;
      },
      error: (err) => {
        this.detailLoading = false;
        this.detailError = this.alert.messageOf(err, 'The request details could not be loaded.');
      },
    });
  }

  // ------------------------------------------------------------------ actions

  async approve(r: DeleteRequestRow): Promise<void> {
    if (r.status !== 'pending' || this.busyId) return;
    this.busyId = r.request_id;
    try {
      const res = await this.alert.confirmAction({
        title: 'Approve this delete request?',
        html: `
          <div style="text-align:left;line-height:1.5">
            <p><b>${this.esc(r.name || 'This member')}</b> &middot; ${this.esc(r.user_id)}</p>
            <p>Approving <b>permanently removes</b> this member's profile, login, photos, preferences and likes.
               The member can no longer sign in and will disappear from all searches and matches.</p>
            <p>Only the name, e-mail, phone and WhatsApp number are kept on this request for the records.
               <b>This cannot be undone.</b></p>
          </div>`,
        danger: true,
        confirmText: 'Yes, approve and delete',
        action: () => this.api.reviewDeleteRequest(r.request_id, 'approve'),
        successTitle: 'Request approved',
      });
      if (res) this.afterAction();
    } finally {
      this.busyId = null;
    }
  }

  async reject(r: DeleteRequestRow): Promise<void> {
    if (r.status !== 'pending' || this.busyId) return;
    if (!this.canReject) {
      this.alert.info(
        'Rejecting is not available yet',
        'The database update database/migrations/20261220_delete_request_review.sql has to be run before requests can be rejected.'
      );
      return;
    }
    this.busyId = r.request_id;
    try {
      const res = await this.alert.confirmAction({
        title: 'Reject this delete request?',
        html: `
          <div style="text-align:left;line-height:1.5">
            <p><b>${this.esc(r.name || 'This member')}</b> &middot; ${this.esc(r.user_id)}</p>
            <p>The profile stays active and nothing is deleted. The reason is saved with the request.</p>
          </div>`,
        icon: 'question',
        remarks: 'required',
        remarksLabel: 'Reason for rejecting (required, at least 5 characters)',
        confirmText: 'Reject request',
        action: (reason) =>
          reason.length < 5
            ? Promise.resolve({ success: false, message: 'Please enter a rejection reason of at least 5 characters.' })
            : this.api.reviewDeleteRequest(r.request_id, 'reject', reason),
        successTitle: 'Request rejected',
      });
      if (res) this.afterAction();
    } finally {
      this.busyId = null;
    }
  }

  /** Refreshes the table, the summary cards and an open details window. */
  private afterAction(): void {
    this.load();
    if (this.modalRef && this.detailRow) this.loadDetail(this.detailRow.request_id);
  }

  private esc(v: any): string {
    return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' } as any)[c]);
  }
}
