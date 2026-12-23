import { Component, HostListener, Input, OnChanges, OnDestroy, OnInit, SimpleChanges, TemplateRef, ViewChild } from '@angular/core';
import { Router } from '@angular/router';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { NgbModal, NgbModalRef } from '@ng-bootstrap/ng-bootstrap';
import { Observable, Subject, Subscription, firstValueFrom, of } from 'rxjs';
import { catchError, debounceTime, distinctUntilChanged } from 'rxjs/operators';
import { AdminAlertService } from 'src/app/services/admin-alert.service';
import { ApiService } from 'src/app/services/api.service';
import { AppService } from 'src/app/services/app.service';
import { ApiParameterScript } from 'src/app/script/api-parameter';
import { environment } from 'src/environments/environment';
import { ImageViewOperationComponent } from 'src/app/shared/image-view-operation/image-view-operation.component';
import { APPROVAL_KINDS, ApprovalCounts, ApprovalKind, ApprovalKindConfig, ApprovalRow, ApprovalStatus } from './approval-kinds';

type Filter = 'all' | ApprovalStatus;

/**
 * One approval queue of Admin → Approve (users, photos, ID proof, horoscope, SAL, gender / email /
 * mobile / WhatsApp change). Header, summary cards (click = filter), search / status / date
 * filters, table (cards on phones), pagination, details window and the actions of the queue.
 *
 * Lists and counts come from POST /admin/approvals; approving uses the existing actions
 * (/userActivation, /admin/reviewPhoto, /admin/reviewDocument, /admin/reviewChangeRequest), rejecting
 * POST /admin/approvals/reject with a reason. Every action runs through AdminAlertService.confirmAction:
 * nothing happens on Cancel, the request runs once inside the popup, the server refuses a request
 * that is no longer pending, and only the list (not the page) is reloaded afterwards.
 */
@Component({
  selector: 'app-approval-queue',
  templateUrl: './approval-queue.component.html',
  styleUrls: ['./approval-queue.component.scss'],
})
export class ApprovalQueueComponent implements OnInit, OnChanges, OnDestroy {
  @Input() kind: ApprovalKind = 'user';
  @ViewChild('detailTpl') detailTpl!: TemplateRef<any>;

  cfg: ApprovalKindConfig = APPROVAL_KINDS.user;
  readonly pageSizes = [10, 25, 50, 100];
  readonly skeletonRows = Array.from({ length: 6 });
  readonly filters: Filter[] = ['pending', 'approved', 'rejected', 'all'];

  rows: ApprovalRow[] = [];
  summary: ApprovalCounts | null = null;
  features = { reject: false, reason: false, uploadDate: true };
  total = 0;

  search = '';
  status: Filter = 'pending';
  from = '';
  to = '';
  sort: 'date' | 'name' | 'id' | 'status' = 'date';
  dir: 'asc' | 'desc' = 'desc';
  page = 1;
  pageSize = 10;

  loading = true;
  loadError = '';
  /** id of the row whose action is running (all action buttons disabled meanwhile) */
  busyId: number | null = null;

  // details window
  detailRow: ApprovalRow | null = null;
  detail: { others: ApprovalRow[]; activity: any[] } | null = null;
  detailLoading = false;
  detailError = '';
  docLoading = false;
  lightbox: { src: string; alt: string } | null = null;
  private modalRef?: NgbModalRef;

  // bulk actions (document queues, as on the old pages)
  selected = new Set<number>();
  bulkBusy = false;

  // upload for a member (document queues, as on the old pages)
  uploadOpen = false;
  /** every member of user_info, loaded once when the upload panel is first opened */
  memberOptions: { user_id: string; name: string | null; gender: string | null; member_status: string | null; label: string }[] = [];
  membersLoading = false;
  membersError = '';
  uploadMember: any = null;
  uploadFile: { name: string; data: string; isPdf: boolean } | null = null;
  uploading = false;

  private readonly storage: string;
  private readonly search$ = new Subject<string>();
  private listSub?: Subscription;
  private detailSub?: Subscription;
  private readonly subs = new Subscription();
  private readonly safeUrls = new Map<string, SafeResourceUrl>();

  constructor(
    private api: ApiService,
    private alert: AdminAlertService,
    private modal: NgbModal,
    private router: Router,
    private sanitizer: DomSanitizer,
    private params: ApiParameterScript,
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

  ngOnChanges(ch: SimpleChanges): void {
    if (ch['kind']) this.cfg = APPROVAL_KINDS[this.kind] || APPROVAL_KINDS.user;
  }

  ngOnDestroy(): void {
    this.subs.unsubscribe();
    this.listSub?.unsubscribe();
    this.detailSub?.unsubscribe();
    this.syncSub?.unsubscribe();
    this.originSub?.unsubscribe();
    this.modalRef?.close();
  }

  // ------------------------------------------------------------------ list

  load(): void {
    this.loading = true;
    this.loadError = '';
    this.listSub?.unsubscribe();
    this.listSub = this.api
      .approvals({
        kind: this.kind,
        status: this.status,
        search: this.search.trim(),
        from: this.from,
        to: this.to,
        sort: this.sort,
        dir: this.dir,
        page: this.page,
        pageSize: this.pageSize,
      })
      .subscribe({
        next: (res: any) => {
          this.loading = false;
          if (!res?.success) {
            this.loadError = res?.message || 'The list could not be loaded.';
            this.rows = [];
            return;
          }
          this.rows = res.rows || [];
          this.total = Number(res.total) || 0;
          this.summary = res.summary || null;
          this.features = { ...this.features, ...(res.features || {}) };
          // a page past the end after an action: go back to the last page
          if (!this.rows.length && this.total > 0 && this.page > 1) {
            this.page = Math.max(1, Math.ceil(this.total / this.pageSize));
            this.load();
          }
          this.selected.forEach((id) => {
            if (!this.rows.some((r) => r.id === id)) this.selected.delete(id);
          });
          this.loadSync();
          this.loadOrigins();
        },
        error: (err) => {
          this.loading = false;
          this.rows = [];
          this.loadError =
            err?.status === 0
              ? 'The server could not be reached. Check your connection and try again.'
              : err?.status === 401 || err?.status === 403
              ? 'Your session has ended or you are not allowed to see this list. Please sign in again.'
              : 'The list could not be loaded. Please try again.';
        },
      });
  }

  // ------------------------------------------------------------------ child websites

  /** Website and original id of the members on this page that a child website registered, by profile id. */
  origins: Record<string, { siteName: string; originalUserId: string }> = {};
  private originSub?: Subscription;

  private loadOrigins(): void {
    this.originSub?.unsubscribe();
    const ids = Array.from(new Set(this.rows.map((r) => r.user_id).filter(Boolean)));
    this.origins = {};
    if (!ids.length) return;
    this.originSub = this.api.integration('lookup', { ids }).subscribe({
      next: (res: any) => (this.origins = res?.items || {}),
      // the approval list stays usable without it
      error: () => (this.origins = {}),
    });
  }

  // ------------------------------------------------------------------ central sync state

  /** Sync state of the approved rows on this page, by syncKey(); empty when the sync is off. */
  sync: Record<string, CentralSyncView> = {};
  retryingSync: number | null = null;
  private syncSub?: Subscription;

  syncKey(r: ApprovalRow): string {
    // user approvals are recorded by profile id, the others by their request / file id
    return `${this.cfg.syncTable}:${this.cfg.group === 'user' ? r.user_id : r.id}`;
  }

  syncOf(r: ApprovalRow): CentralSyncView | null {
    return r.status === 'approved' && this.cfg.syncTable ? this.sync[this.syncKey(r)] || null : null;
  }

  private loadSync(): void {
    this.syncSub?.unsubscribe();
    const approved = this.rows.filter((r) => r.status === 'approved');
    if (!this.cfg.syncTable || !approved.length) {
      this.sync = {};
      return;
    }
    const items = approved.map((r) => ({ table: this.cfg.syncTable as string, id: this.cfg.group === 'user' ? r.user_id : r.id }));
    this.syncSub = this.api.centralSyncStatus(items).subscribe({
      next: (res: any) => (this.sync = res?.success && res.enabled ? res.items || {} : {}),
      // the approval list stays usable when the sync state cannot be read
      error: () => (this.sync = {}),
    });
  }

  syncLabel(v: CentralSyncView): string {
    return v.state === 'synchronized' ? 'Synchronized' : v.state === 'failed' ? 'Sync failed' : 'Sync pending';
  }

  syncTitle(v: CentralSyncView): string {
    if (v.state === 'synchronized') return `Sent to the central platform${v.sentAt ? ' on ' + v.sentAt : ''}.`;
    if (v.state === 'failed') return `Not synchronized: ${v.error || 'unknown error'}`;
    return v.error ? `Waiting to be sent (${v.attempts} attempt(s)): ${v.error}` : 'Waiting to be sent to the central platform.';
  }

  retrySync(v: CentralSyncView): void {
    if (this.retryingSync !== null) return;
    this.retryingSync = v.id;
    this.api.centralSyncRetry(v.id).subscribe({
      next: (res: any) => {
        this.retryingSync = null;
        this.alert.toast(res?.success ? 'success' : 'warning', res?.message || 'The sync could not be retried.');
        this.loadSync();
      },
      error: () => {
        this.retryingSync = null;
        this.alert.toast('error', 'The sync could not be retried. Please try again.');
      },
    });
  }

  onSearch(v: string): void {
    this.search = v;
    this.search$.next(v.trim());
  }

  clearSearch(): void {
    this.onSearch('');
  }

  setStatus(s: Filter): void {
    if (this.status === s) return;
    this.status = s;
    this.page = 1;
    this.selected.clear();
    this.load();
  }

  onDateChange(): void {
    if (this.from && this.to && this.from > this.to) [this.from, this.to] = [this.to, this.from];
    this.page = 1;
    this.load();
  }

  get hasFilters(): boolean {
    return !!(this.search.trim() || this.from || this.to || this.status !== 'pending');
  }

  resetFilters(): void {
    this.search = '';
    this.search$.next('');
    this.from = this.to = '';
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
    return this.sort !== col ? 'fa-sort' : this.dir === 'asc' ? 'fa-sort-up' : 'fa-sort-down';
  }

  ariaSort(col: string): string {
    return this.sort !== col ? 'none' : this.dir === 'asc' ? 'ascending' : 'descending';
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

  countOf(f: Filter): number {
    if (!this.summary) return 0;
    return f === 'all' ? this.summary.total : this.summary[f];
  }

  filterLabel(f: Filter): string {
    return f === 'all' ? 'All' : this.cfg.labels[f];
  }

  trackRow(_: number, r: ApprovalRow): number {
    return r.id;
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

  /** An image that does not load shows the default picture once (no loop). */
  onPhotoError(ev: Event, gender?: string | null): void {
    const img = ev.target as HTMLImageElement;
    if (img.dataset['fallback']) return;
    img.dataset['fallback'] = '1';
    img.src = this.avatarOf(gender);
    img.classList.add('is-broken');
  }

  /** Uploaded files that could not be loaded (missing on the server): shown as "file not found". */
  readonly brokenFiles = new Set<string>();

  onFileError(url: string): void {
    this.brokenFiles.add(url);
    this.docLoading = false;
  }

  /** The uploaded photo / document of a row (photo and document queues). */
  fileUrl(r: ApprovalRow | null): string {
    if (!r?.file) return '';
    const folder = this.cfg.group === 'doc' ? `${this.cfg.folder}/` : '';
    return `${this.storage}${folder}${encodeURIComponent(r.file)}`;
  }

  isPdf(r: ApprovalRow | null): boolean {
    return /\.pdf$/i.test(String(r?.file || ''));
  }

  safeUrl(url: string): SafeResourceUrl {
    let s = this.safeUrls.get(url);
    if (!s) {
      s = this.sanitizer.bypassSecurityTrustResourceUrl(url);
      this.safeUrls.set(url, s);
    }
    return s;
  }

  statusLabel(s: ApprovalStatus): string {
    return this.cfg.labels[s] || s;
  }

  statusIcon(s: ApprovalStatus): string {
    return s === 'approved' ? 'fa-circle-check' : s === 'rejected' ? 'fa-circle-xmark' : 'fa-hourglass-half';
  }

  /** "+91 9876543210" — the country code only when there is one. */
  withCode(code: any, value: any): string {
    const v = value === null || value === undefined ? '' : String(value).trim();
    if (!v) return '';
    const c = code === null || code === undefined ? '' : String(code).replace(/^\+/, '').trim();
    return c ? `+${c} ${v}` : v;
  }

  currentOf(r: ApprovalRow): string {
    return this.cfg.hasCode ? this.withCode(r.current_code, r.current_value) : String(r.current_value ?? '');
  }

  requestedOf(r: ApprovalRow): string {
    return this.cfg.hasCode ? this.withCode(r.new_code, r.new_value) : String(r.new_value ?? '');
  }

  /** The value the member had when asking, when it differs from the value on the profile now. */
  askedFrom(r: ApprovalRow): string {
    const old = String(r.old_value ?? '').trim();
    return old && old !== String(r.current_value ?? '').trim() ? old : '';
  }

  ageOf(r: ApprovalRow): string {
    if (r.dob && /^\d{4}-\d{2}-\d{2}/.test(r.dob)) {
      const d = new Date(r.dob.slice(0, 10) + 'T00:00:00');
      const now = new Date();
      let a = now.getFullYear() - d.getFullYear();
      if (now < new Date(now.getFullYear(), d.getMonth(), d.getDate())) a--;
      if (a > 0 && a < 120) return `${a} yrs`;
    }
    return r.age ? `${r.age} yrs` : '';
  }

  /** "Name not available" rows link to nothing: the profile is gone. */
  openProfile(r: ApprovalRow, tab?: 'edit'): void {
    if (!r.profile_exists) return;
    this.modalRef?.close();
    this.router.navigate(['/user', r.user_id], tab ? { fragment: 'edit' } : {});
  }

  // ------------------------------------------------------------------ details

  view(r: ApprovalRow): void {
    this.detailRow = r;
    this.detail = null;
    this.lightbox = null;
    this.docLoading = !!r.file;
    this.modalRef = this.modal.open(this.detailTpl, {
      size: this.cfg.group === 'doc' || this.cfg.group === 'photo' ? 'xl' : 'lg',
      centered: true,
      scrollable: true,
      ariaLabelledBy: 'aq-detail-title',
    });
    this.modalRef.result.finally(() => {
      this.detailSub?.unsubscribe();
      this.modalRef = undefined;
      this.lightbox = null;
      this.detailRow = null;
    });
    this.loadDetail(r.id);
  }

  loadDetail(id: number): void {
    this.detailLoading = true;
    this.detailError = '';
    this.detailSub?.unsubscribe();
    this.detailSub = this.api.approvalDetail(this.kind, id).subscribe({
      next: (res: any) => {
        this.detailLoading = false;
        if (res?.success) {
          this.detailRow = res.row;
          this.detail = { others: res.others || [], activity: res.activity || [] };
        } else {
          this.detailError = res?.message || 'The details could not be loaded.';
          if (res?.gone) this.load();
        }
      },
      error: () => {
        this.detailLoading = false;
        this.detailError = 'The details could not be loaded. Showing what the list has.';
      },
    });
  }

  openLightbox(src: string, alt: string): void {
    if (src) this.lightbox = { src, alt };
  }

  @HostListener('document:keydown.escape')
  closeLightbox(): void {
    this.lightbox = null;
  }

  // ------------------------------------------------------------------ actions

  /** Who the action is about, for the popups (escaped). */
  private who(r: ApprovalRow): string {
    return `<b>${this.esc(r.name || 'Name not available')}</b> &middot; ${this.esc(r.user_id)}`;
  }

  private async runAction(r: ApprovalRow, fn: () => Promise<any>): Promise<void> {
    if (this.busyId !== null) return;
    this.busyId = r.id;
    try {
      const res = await fn();
      if (res) this.afterAction(r);
    } finally {
      this.busyId = null;
    }
  }

  approve(r: ApprovalRow): void {
    if (r.status === 'approved') return;
    this.runAction(r, () => {
      switch (this.cfg.group) {
        case 'user':
          return this.alert.confirmAction({
            title: 'Approve this member?',
            html: `<div class="aq-swal">${this.who(r)}<p>The profile becomes visible on the website and the default membership plan is activated.</p></div>`,
            confirmText: 'Approve & activate',
            action: () => this.api.userActivation({ id: r.user_id }),
            successTitle: 'Member approved',
          });
        case 'photo':
          return this.alert.confirmAction({
            title: 'Approve this photo?',
            html: `<div class="aq-swal">${this.who(r)}<p>The photo can be shown on the website${r.is_profile ? ' (it is the profile photo)' : ''}.</p></div>`,
            confirmText: 'Approve photo',
            action: () => this.api.reviewPhoto(r.id, 'approve'),
            successTitle: false,
          });
        case 'doc':
          return this.alert.confirmAction({
            title: `Verify this ${this.cfg.noun}?`,
            html: `<div class="aq-swal">${this.who(r)}<p>The ${this.esc(this.cfg.noun)} is marked as verified.</p></div>`,
            confirmText: 'Verify',
            action: () => this.api.reviewDocument(this.cfg.docKind!, r.id, 'approve'),
            successTitle: false,
          });
        default:
          return this.approveChange(r);
      }
    });
  }

  private async approveChange(r: ApprovalRow): Promise<any> {
    const label = this.cfg.valueLabel || 'Value';
    const res = await this.alert.confirmAction({
      title: `Approve this ${this.cfg.noun}?`,
      html: `<div class="aq-swal">${this.who(r)}
        <table class="aq-swal-cmp"><tr><th>Current ${this.esc(label.toLowerCase())}</th><td>${this.esc(this.currentOf(r)) || '—'}</td></tr>
        <tr><th>Requested</th><td><b>${this.esc(this.requestedOf(r)) || '—'}</b></td></tr></table>
        <p>The profile${this.kind === 'email' || this.kind === 'mobile' ? ' and the login' : ''} will use the requested ${this.esc(label.toLowerCase())}. The member is told by e-mail.</p></div>`,
      confirmText: 'Approve change',
      action: () => this.api.reviewChangeRequest(this.kind as any, r.id),
      successTitle: 'Changed',
    });
    if (res) {
      // the member is told, as the old pages did
      this.api
        .sendMailForChange({ user_id: res.user_id, type: this.cfg.mailType, olddata: res.old_value, newdata: res.new_value, filepath: environment.filePath })
        .subscribe({ error: () => this.alert.toast('warning', 'Changed, but the e-mail to the member could not be sent.') });
    }
    return res;
  }

  reject(r: ApprovalRow): void {
    if (r.status !== 'pending') return;
    if (!this.features.reject) {
      this.alert.info(
        'Rejecting is not available yet',
        'The database update database/migrations/20261221_approval_review.sql has to be run before requests can be rejected with a reason.'
      );
      return;
    }
    const effect =
      this.cfg.group === 'change'
        ? `The request is closed and the current ${this.esc((this.cfg.valueLabel || 'value').toLowerCase())} stays as it is.`
        : this.cfg.group === 'doc'
        ? `The ${this.esc(this.cfg.noun)} stays unverified. The member can upload a new one.`
        : 'The photo is not shown on the website.';
    this.runAction(r, () =>
      this.alert.confirmAction({
        title: `Reject this ${this.cfg.noun}?`,
        html: `<div class="aq-swal">${this.who(r)}<p>${effect}</p></div>`,
        icon: 'question',
        danger: true,
        remarks: this.features.reason ? 'required' : undefined,
        remarksLabel: 'Reason (required, at least 5 characters — the member may see it)',
        confirmText: 'Reject',
        action: (reason) =>
          this.features.reason && reason.length < 5
            ? Promise.resolve({ success: false, message: 'Please enter a reason of at least 5 characters.' })
            : this.api.rejectApproval(this.kind, r.id, reason),
        successTitle: false,
      })
    );
  }

  /** Verified document back to "pending review" (the old Unverify). */
  unverify(r: ApprovalRow): void {
    if (this.cfg.group !== 'doc' || r.status !== 'approved') return;
    this.runAction(r, () =>
      this.alert.confirmAction({
        title: `Mark this ${this.cfg.noun} as not verified?`,
        html: `<div class="aq-swal">${this.who(r)}<p>It goes back to "Pending review".</p></div>`,
        danger: true,
        confirmText: 'Mark not verified',
        action: () => this.api.reviewDocument(this.cfg.docKind!, r.id, 'reject'),
        successTitle: false,
      })
    );
  }

  setProfilePhoto(r: ApprovalRow): void {
    if (this.cfg.group !== 'photo' || r.status !== 'approved' || r.is_profile) return;
    this.runAction(r, () =>
      this.alert.confirmAction({
        title: 'Use this as the profile photo?',
        html: `<div class="aq-swal">${this.who(r)}<p>This photo becomes the member's main photo on the website.</p></div>`,
        confirmText: 'Set as profile photo',
        action: () => this.api.reviewPhoto(r.id, 'setProfile'),
        successTitle: false,
      })
    );
  }

  /** Every photo of the member (the existing photo manager). */
  managePhotos(r: ApprovalRow): void {
    this.modalRef?.close();
    const ref = this.modal.open(ImageViewOperationComponent, { size: 'xl', scrollable: true });
    ref.componentInstance.user_id = r.user_id;
    ref.hidden.subscribe(() => this.load());
  }

  /** Refreshes the list and counts, and an open details window, without reloading the page. */
  private afterAction(r: ApprovalRow): void {
    this.load();
    if (this.modalRef && this.detailRow?.id === r.id) this.loadDetail(r.id);
  }

  // ------------------------------------------------------------------ bulk (document queues)

  toggle(r: ApprovalRow, on: boolean): void {
    on ? this.selected.add(r.id) : this.selected.delete(r.id);
  }

  get allSelected(): boolean {
    return this.rows.length > 0 && this.rows.every((r) => this.selected.has(r.id));
  }

  toggleAll(on: boolean): void {
    this.rows.forEach((r) => (on ? this.selected.add(r.id) : this.selected.delete(r.id)));
  }

  /** Verify / unverify the selected documents one by one (each one checked and audited by the server). */
  async bulkReview(action: 'approve' | 'reject'): Promise<void> {
    const ids = this.rows.filter((r) => this.selected.has(r.id) && (action === 'approve' ? r.status !== 'approved' : r.status === 'approved')).map((r) => r.id);
    if (!ids.length) {
      this.alert.info('Nothing to do', action === 'approve' ? 'None of the selected documents is waiting for verification.' : 'None of the selected documents is verified.');
      return;
    }
    this.bulkBusy = true;
    const res = await this.alert.confirmAction({
      title: action === 'approve' ? `Verify ${ids.length} document(s)?` : `Mark ${ids.length} document(s) as not verified?`,
      text: 'Each document is processed separately; one that was changed in the meantime is skipped.',
      danger: action === 'reject',
      confirmText: action === 'approve' ? 'Verify selected' : 'Mark not verified',
      action: async () => {
        let done = 0;
        for (const id of ids) {
          const r: any = await firstValueFrom(this.api.reviewDocument(this.cfg.docKind!, id, action).pipe(catchError(() => of(null))));
          if (r?.success) done++;
        }
        return { success: true, message: `${done} of ${ids.length} document(s) updated.` };
      },
      successTitle: false,
    });
    this.bulkBusy = false;
    if (res) {
      this.selected.clear();
      this.load();
    }
  }

  /** Deletes the selected document records (the old Delete button: the records are removed). */
  async bulkDelete(): Promise<void> {
    const ids = [...this.selected];
    if (!ids.length) return;
    this.bulkBusy = true;
    const res = await this.alert.confirmAction({
      title: `Delete ${ids.length} document record(s)?`,
      html: '<p>The selected records are <b>removed</b>. The members will have to upload the document again. This cannot be undone.</p>',
      danger: true,
      confirmText: 'Delete',
      action: () =>
        this.params.makeActinForMultipuldeleteData(this.tableOf(), { data: { deleted: 0 }, type: 'Delete', whereConditions: ids }) as Observable<any>,
      successTitle: false,
    });
    this.bulkBusy = false;
    if (res) {
      this.selected.clear();
      this.load();
    }
  }

  private tableOf(): string {
    return { idProof: 'use_id_upload', horoscope: 'use_horoscope_upload', sal: 'use_payment_slip_upload' }[this.kind as 'idProof'] || '';
  }

  // ------------------------------------------------------------------ upload for a member (document queues)

  toggleUpload(): void {
    this.uploadOpen = !this.uploadOpen;
    if (this.uploadOpen && !this.memberOptions.length && !this.membersLoading) this.loadMembers();
  }

  loadMembers(): void {
    this.membersLoading = true;
    this.membersError = '';
    this.api.approvalAllMembers().subscribe({
      next: (res: any) => {
        this.membersLoading = false;
        if (!res?.success) {
          this.membersError = res?.message || 'The member list could not be loaded.';
          return;
        }
        this.memberOptions = (res.rows || []).map((m: any) => ({
          ...m,
          label: `${m.user_id} — ${m.name || 'Name not available'}${m.member_status && m.member_status !== 'Approved' ? ' (' + m.member_status + ')' : ''}`,
        }));
      },
      error: () => {
        this.membersLoading = false;
        this.membersError = 'The member list could not be loaded.';
      },
    });
  }

  onUploadFile(ev: Event): void {
    const input = ev.target as HTMLInputElement;
    const file = input.files && input.files[0];
    this.uploadFile = null;
    if (!file) return;
    const okType = /^(image\/(jpeg|png|gif|webp)|application\/pdf)$/.test(file.type);
    if (!okType) {
      this.alert.warning('This file type is not accepted', 'Choose a JPG, PNG, GIF, WEBP image or a PDF.');
      input.value = '';
      return;
    }
    if (file.size > 3 * 1024 * 1024) {
      this.alert.warning('The file is too large', 'The limit is 3 MB.');
      input.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = () => (this.uploadFile = { name: file.name, data: String(reader.result), isPdf: file.type === 'application/pdf' });
    reader.readAsDataURL(file);
  }

  async submitUpload(): Promise<void> {
    if (!this.uploadMember || !this.uploadFile || this.uploading || !this.cfg.upload) return;
    this.uploading = true;
    const m = this.uploadMember;
    const res = await this.alert.confirmAction({
      title: `Upload this ${this.cfg.noun}?`,
      html: `<div class="aq-swal"><b>${this.esc(m.name || 'Member')}</b> &middot; ${this.esc(m.user_id)}<p>It replaces the member's current ${this.esc(this.cfg.noun)} and waits for verification.</p></div>`,
      confirmText: 'Upload',
      action: () => (this.api as any)[this.cfg.upload!]({ data: this.uploadFile!.data, user_Id: m.user_id }),
      successTitle: false,
    });
    this.uploading = false;
    if (res) {
      this.uploadFile = null;
      this.uploadMember = null;
      this.uploadOpen = false;
      this.load();
    }
  }

  private esc(v: any): string {
    return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' } as any)[c]);
  }
}

/** One central sync event as /admin/centralSync/status returns it. */
interface CentralSyncView {
  id: number;
  type: string;
  state: 'synchronized' | 'pending' | 'failed';
  status: string;
  attempts: number;
  error: string | null;
  sentAt: string | null;
}
