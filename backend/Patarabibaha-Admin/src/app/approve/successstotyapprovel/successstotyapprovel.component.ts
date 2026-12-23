import { Component, HostListener, OnDestroy, OnInit, TemplateRef, ViewChild } from '@angular/core';
import { AbstractControl, FormControl, FormGroup, ValidationErrors, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { NgbModal, NgbModalRef } from '@ng-bootstrap/ng-bootstrap';
import { Subject, Subscription } from 'rxjs';
import { debounceTime, distinctUntilChanged } from 'rxjs/operators';
import { AdminAlertService } from 'src/app/services/admin-alert.service';
import { ApiService } from 'src/app/services/api.service';
import { AppService } from 'src/app/services/app.service';

export type Approval = 'pending' | 'approved' | 'rejected';
export type StoryFilter = 'all' | Approval | 'published' | 'unpublished';

export interface StoryPerson {
  role: 'submitter' | 'partner';
  name: string | null;
  id: string | null;
  gender: string | null;
  photo: string | null;
  exists: boolean;
}

export interface StoryRow {
  id: number;
  submitter: StoryPerson;
  partner: StoryPerson;
  bride: StoryPerson | null;
  groom: StoryPerson | null;
  marriage_date: string | null;
  ring_exchange_date: string | null;
  submitted_at: string | null;
  photo: string | null;
  approval_status: Approval;
  published: boolean;
  review_note: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  preview?: string;
  how_we_met?: string;
  the_proposal?: string;
  our_wedding_day?: string;
  life_after_marriage?: string;
}

export interface StorySummary {
  total: number;
  pending: number;
  approved: number;
  rejected: number;
  published: number;
  unpublished: number;
}

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const notBlank = (c: AbstractControl): ValidationErrors | null => (String(c.value ?? '').trim() ? null : { required: true });
const notFuture = (c: AbstractControl): ValidationErrors | null => (c.value && c.value > today() ? { future: true } : null);
const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_PHOTO = 5 * 1024 * 1024;

/**
 * Approve → Success Story. Members share their story on /add_success_story; it waits here for an
 * admin. Approve publishes it on the website (/success_story and the home page); Reject needs a
 * reason and keeps it hidden; Unpublish / Publish take an approved story off the website and back.
 *
 * Everything comes from /admin/successStories* (services/api.service.ts). Every change runs through
 * AdminAlertService.confirmAction: Cancel changes nothing, the request runs once inside the popup,
 * and the server refuses a story that is already in the requested state.
 */
@Component({
  selector: 'app-successstotyapprovel',
  templateUrl: './successstotyapprovel.component.html',
  styleUrls: ['./successstotyapprovel.component.scss'],
})
export class SuccessstotyapprovelComponent implements OnInit, OnDestroy {
  @ViewChild('detailTpl') detailTpl!: TemplateRef<any>;
  @ViewChild('editTpl') editTpl!: TemplateRef<any>;

  readonly pageSizes = [10, 25, 50, 100];
  readonly skeletonRows = Array.from({ length: 6 });
  readonly storyParts: { key: 'how_we_met' | 'the_proposal' | 'our_wedding_day' | 'life_after_marriage'; title: string; icon: string }[] = [
    { key: 'how_we_met', title: 'How we met', icon: 'fa-regular fa-comments' },
    { key: 'the_proposal', title: 'The proposal', icon: 'fa-regular fa-gem' },
    { key: 'our_wedding_day', title: 'Our wedding day', icon: 'fa-solid fa-champagne-glasses' },
    { key: 'life_after_marriage', title: 'Our story', icon: 'fa-regular fa-heart' },
  ];
  readonly maxDate = today();

  rows: StoryRow[] = [];
  summary: StorySummary | null = null;
  features = { reject: false, partnerId: false, separatePublish: false };
  total = 0;

  search = '';
  status: StoryFilter = 'pending';
  from = '';
  to = '';
  sort: 'submitted' | 'marriage' | 'name' | 'status' = 'submitted';
  dir: 'asc' | 'desc' = 'desc';
  page = 1;
  pageSize = 10;

  loading = true;
  loadError = '';
  busyId: number | null = null;

  // details
  detail: StoryRow | null = null;
  history: any[] = [];
  detailLoading = false;
  detailError = '';
  lightbox: string | null = null;
  private detailRef?: NgbModalRef;

  // add / edit
  editId: number | null = null;
  editForm = this.buildForm();
  editPhoto: string | null = null;
  editPhotoError = '';
  editSubmitted = false;
  editSaving = false;
  editError = '';
  private editRef?: NgbModalRef;

  readonly storageUrl: string;
  readonly photoUrl: string;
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
    this.storageUrl = `${appService.getFilePath()}storage/`;
    this.photoUrl = `${this.storageUrl}successstory/`;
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
    this.detailRef?.close();
    this.editRef?.close();
  }

  // ------------------------------------------------------------------ data

  load(): void {
    this.loading = true;
    this.loadError = '';
    this.listSub?.unsubscribe();
    this.listSub = this.api
      .successStories({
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
            this.loadError = this.alert.messageOf(res, 'The success stories could not be loaded.');
            return;
          }
          this.rows = res.data;
          this.total = Number(res.total) || 0;
          this.summary = res.summary || null;
          this.features = { ...this.features, ...(res.features || {}) };
          if (!this.rows.length && this.total > 0 && this.page > 1) {
            this.page = Math.max(1, Math.ceil(this.total / this.pageSize));
            this.load();
          }
        },
        error: (err) => {
          this.loading = false;
          this.rows = [];
          this.total = 0;
          this.loadError = this.alert.messageOf(err, 'The success stories could not be loaded.');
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

  setStatus(s: StoryFilter): void {
    if (this.status === s) return;
    this.status = s;
    this.page = 1;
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
    this.from = '';
    this.to = '';
    this.status = 'pending';
    this.sort = 'submitted';
    this.dir = 'desc';
    this.page = 1;
    this.load();
  }

  sortBy(col: 'submitted' | 'marriage' | 'name' | 'status'): void {
    if (this.sort === col) this.dir = this.dir === 'asc' ? 'desc' : 'asc';
    else {
      this.sort = col;
      this.dir = col === 'name' || col === 'status' ? 'asc' : 'desc';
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

  get tabs(): { key: StoryFilter; label: string; count: number | null }[] {
    const s = this.summary;
    const t: { key: StoryFilter; label: string; count: number | null }[] = [
      { key: 'pending', label: 'Pending', count: s ? s.pending : null },
      { key: 'approved', label: 'Approved', count: s ? s.approved : null },
    ];
    if (this.features.reject) t.push({ key: 'rejected', label: 'Rejected', count: s ? s.rejected : null });
    t.push({ key: 'all', label: 'All', count: s ? s.total : null });
    return t;
  }

  // ------------------------------------------------------------------ display helpers

  brideOf(r: StoryRow): StoryPerson {
    return r.bride || r.partner;
  }

  groomOf(r: StoryRow): StoryPerson {
    return r.groom || r.submitter;
  }

  coupleName(r: StoryRow | null): string {
    if (!r) return '';
    return [this.brideOf(r).name, this.groomOf(r).name].map((n) => String(n || '').trim()).filter(Boolean).join(' & ') || 'The couple';
  }

  storyPhoto(r: StoryRow | null): string {
    const f = r?.photo ? String(r.photo).trim() : '';
    return f ? this.photoUrl + encodeURIComponent(f) : 'assets/images/default-avatar.svg';
  }

  onStoryPhotoError(ev: Event): void {
    const img = ev.target as HTMLImageElement;
    if (!img.src.endsWith('default-avatar.svg')) {
      img.src = 'assets/images/default-avatar.svg';
      img.classList.add('is-fallback');
    }
  }

  personPhoto(p: StoryPerson | null): string {
    const f = p?.photo ? String(p.photo).trim() : '';
    if (f && !/^no_profile_picture/i.test(f)) return this.storageUrl + encodeURIComponent(f);
    const g = String(p?.gender || '').toLowerCase();
    return g === 'female' ? 'assets/images/avatar-female.svg' : g === 'male' ? 'assets/images/avatar-male.svg' : 'assets/images/default-avatar.svg';
  }

  onPersonPhotoError(ev: Event, p: StoryPerson | null): void {
    const img = ev.target as HTMLImageElement;
    const g = String(p?.gender || '').toLowerCase();
    const fallback = g === 'female' ? 'assets/images/avatar-female.svg' : g === 'male' ? 'assets/images/avatar-male.svg' : 'assets/images/default-avatar.svg';
    if (!img.src.endsWith(fallback)) img.src = fallback;
  }

  approvalLabel(s: Approval): string {
    return s === 'approved' ? 'Approved' : s === 'rejected' ? 'Rejected' : 'Pending';
  }

  approvalIcon(s: Approval): string {
    return s === 'approved' ? 'fa-circle-check' : s === 'rejected' ? 'fa-circle-xmark' : 'fa-hourglass-half';
  }

  /** "2024-03-21" → a Date at local midnight (no time-zone shift for date-only values). */
  day(v: string | null | undefined): Date | null {
    if (!v) return null;
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v));
    return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
  }

  /** created_At is stored as "YYYY-MM-DD HH:MM:SS" text. */
  stamp(v: string | null | undefined): Date | null {
    if (!v) return null;
    const d = new Date(String(v).replace(' ', 'T'));
    return Number.isNaN(d.getTime()) ? null : d;
  }

  openProfile(p: StoryPerson | null): void {
    if (!p?.id || !p.exists) return;
    this.detailRef?.close();
    this.router.navigate(['/user', p.id]);
  }

  trackRow(_: number, r: StoryRow): number {
    return r.id;
  }

  // ------------------------------------------------------------------ details

  view(r: StoryRow): void {
    this.detail = r;
    this.history = [];
    this.lightbox = null;
    this.detailRef = this.modal.open(this.detailTpl, { size: 'xl', centered: true, scrollable: true, ariaLabelledBy: 'ss-detail-title' });
    this.detailRef.result
      .finally(() => {
        this.detailSub?.unsubscribe();
        this.detailRef = undefined;
        this.lightbox = null;
      })
      .catch(() => undefined);
    this.loadDetail(r.id);
  }

  loadDetail(id: number): void {
    this.detailSub?.unsubscribe();
    this.detailLoading = true;
    this.detailError = '';
    this.detailSub = this.api.successStoryDetail(id).subscribe({
      next: (res: any) => {
        this.detailLoading = false;
        if (!res?.success) {
          this.detailError = this.alert.messageOf(res, 'The story could not be loaded.');
          return;
        }
        this.detail = res.story;
        this.history = res.history || [];
      },
      error: (err) => {
        this.detailLoading = false;
        this.detailError = this.alert.messageOf(err, 'The story could not be loaded.');
      },
    });
  }

  hasText(r: StoryRow | null): boolean {
    return !!r && this.storyParts.some((p) => String(r[p.key] || '').trim());
  }

  openLightbox(src: string): void {
    this.lightbox = src;
  }

  @HostListener('document:keydown.escape', ['$event'])
  closeLightbox(ev?: Event): void {
    if (this.lightbox) {
      this.lightbox = null;
      ev?.stopPropagation();
    }
  }

  // ------------------------------------------------------------------ review actions

  private esc(v: any): string {
    return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' } as any)[c]);
  }

  private async act(r: StoryRow, run: () => Promise<any>): Promise<void> {
    if (this.busyId) return;
    this.busyId = r.id;
    try {
      const res = await run();
      if (res) this.afterChange(r.id);
    } finally {
      this.busyId = null;
    }
  }

  approve(r: StoryRow): Promise<void> {
    return this.act(r, () =>
      this.alert.confirmAction({
        title: 'Approve this success story?',
        html: `<div style="text-align:left;line-height:1.5"><p><b>${this.esc(this.coupleName(r))}</b></p>
               <p>The story is published right away on the website's Success Stories page and the home page.</p></div>`,
        confirmText: 'Approve & publish',
        action: () => this.api.reviewSuccessStory(r.id, 'approve'),
        successTitle: 'Story approved',
      })
    );
  }

  reject(r: StoryRow): Promise<void> {
    if (!this.features.reject) {
      this.alert.info('Rejecting is not available yet', 'The database update database/migrations/20261220_success_story_review.sql has to be run before stories can be rejected.');
      return Promise.resolve();
    }
    return this.act(r, () =>
      this.alert.confirmAction({
        title: 'Reject this success story?',
        html: `<div style="text-align:left;line-height:1.5"><p><b>${this.esc(this.coupleName(r))}</b></p>
               <p>The story stays hidden from the website. The reason is saved with the story.</p></div>`,
        icon: 'question',
        remarks: 'required',
        remarksLabel: 'Reason for rejecting (required, at least 5 characters)',
        confirmText: 'Reject story',
        danger: true,
        action: (reason) =>
          reason.length < 5
            ? Promise.resolve({ success: false, message: 'Please enter a rejection reason of at least 5 characters.' })
            : this.api.reviewSuccessStory(r.id, 'reject', reason),
        successTitle: 'Story rejected',
      })
    );
  }

  setPublished(r: StoryRow, publish: boolean): Promise<void> {
    return this.act(r, () =>
      this.alert.confirmAction({
        title: publish ? 'Publish this story again?' : 'Unpublish this story?',
        html: `<div style="text-align:left;line-height:1.5"><p><b>${this.esc(this.coupleName(r))}</b></p>
               <p>${publish ? 'The story will be shown on the website again.' : 'The story is removed from the website. It stays approved and can be published again later.'}</p></div>`,
        confirmText: publish ? 'Publish' : 'Unpublish',
        danger: !publish,
        action: () => this.api.reviewSuccessStory(r.id, publish ? 'publish' : 'unpublish'),
        successTitle: publish ? 'Story published' : 'Story unpublished',
      })
    );
  }

  remove(r: StoryRow): Promise<void> {
    return this.act(r, async () => {
      const res = await this.alert.confirmAction({
        title: 'Delete this success story?',
        html: `<div style="text-align:left;line-height:1.5"><p><b>${this.esc(this.coupleName(r))}</b></p>
               <p>The story is <b>deleted permanently</b> and disappears from the website. <b>This cannot be undone.</b>
               To only hide it, use Unpublish instead.</p></div>`,
        danger: true,
        confirmText: 'Yes, delete it',
        action: () => this.api.deleteSuccessStory(r.id),
        successTitle: 'Story deleted',
      });
      if (res) this.detailRef?.close();
      return res;
    });
  }

  private afterChange(id: number): void {
    this.load();
    if (this.detailRef) this.loadDetail(id);
  }

  // ------------------------------------------------------------------ add / edit

  private buildForm() {
    return new FormGroup(
      {
        login_name: new FormControl('', [notBlank, Validators.maxLength(100)]),
        login_id: new FormControl('', [Validators.maxLength(45)]),
        partner_name: new FormControl('', [notBlank, Validators.maxLength(100)]),
        partner_id: new FormControl('', [Validators.maxLength(45)]),
        marriage_date: new FormControl('', [Validators.required, notFuture]),
        ring_exchange_date: new FormControl('', [notFuture]),
        how_we_met: new FormControl('', [Validators.maxLength(5000)]),
        the_proposal: new FormControl('', [Validators.maxLength(5000)]),
        our_wedding_day: new FormControl('', [Validators.maxLength(5000)]),
        life_after_marriage: new FormControl('', [Validators.maxLength(5000)]),
        wedding_photo: new FormControl(''),
      },
      {
        validators: (g: AbstractControl) => {
          const v = g.value || {};
          const errors: ValidationErrors = {};
          if (v.ring_exchange_date && v.marriage_date && v.ring_exchange_date > v.marriage_date) errors['ringAfterWedding'] = true;
          if (!['how_we_met', 'the_proposal', 'our_wedding_day', 'life_after_marriage'].some((k) => String(v[k] || '').trim())) errors['noStory'] = true;
          if (v.login_id && v.partner_id && String(v.login_id).trim().toUpperCase() === String(v.partner_id).trim().toUpperCase()) errors['sameId'] = true;
          return Object.keys(errors).length ? errors : null;
        },
      }
    );
  }

  showError(name: string): boolean {
    const c = this.editForm.get(name);
    return !!c && c.invalid && (c.touched || this.editSubmitted);
  }

  openEdit(r: StoryRow | null): void {
    this.editForm = this.buildForm();
    this.editId = r ? r.id : null;
    this.editPhoto = r ? this.storyPhoto(r) : null;
    this.editPhotoError = '';
    this.editSubmitted = false;
    this.editSaving = false;
    this.editError = '';
    this.detailRef?.close();
    this.lockFields();
    if (r) {
      // the list row has no full text: load the story first, then fill the form
      this.editForm.disable();
      this.api.successStoryDetail(r.id).subscribe({
        next: (res: any) => {
          this.editForm.enable();
          this.lockFields();
          if (!res?.success) {
            this.editError = this.alert.messageOf(res, 'The story could not be loaded.');
            return;
          }
          const s: StoryRow = res.story;
          this.editForm.patchValue({
            login_name: s.submitter.name || '',
            login_id: s.submitter.id || '',
            partner_name: s.partner.name || '',
            partner_id: s.partner.id || '',
            marriage_date: s.marriage_date || '',
            ring_exchange_date: s.ring_exchange_date || '',
            how_we_met: s.how_we_met || '',
            the_proposal: s.the_proposal || '',
            our_wedding_day: s.our_wedding_day || '',
            life_after_marriage: s.life_after_marriage || '',
            wedding_photo: '',
          });
        },
        error: (err) => {
          this.editForm.enable();
          this.lockFields();
          this.editError = this.alert.messageOf(err, 'The story could not be loaded.');
        },
      });
    }
    this.editRef = this.modal.open(this.editTpl, { size: 'lg', centered: true, scrollable: true, backdrop: 'static', ariaLabelledBy: 'ss-edit-title' });
    this.editRef.result.finally(() => (this.editRef = undefined)).catch(() => undefined);
  }

  /** The partner profile ID is only stored once the review migration has run. */
  private lockFields(): void {
    if (!this.features.partnerId) this.editForm.controls.partner_id.disable({ emitEvent: false });
  }

  onEditPhoto(ev: Event): void {
    const input = ev.target as HTMLInputElement;
    const file = input.files && input.files[0];
    this.editPhotoError = '';
    if (!file) return;
    if (!PHOTO_TYPES.includes(file.type)) {
      this.editPhotoError = 'Please choose a JPG, PNG or WebP image.';
      input.value = '';
      return;
    }
    if (file.size > MAX_PHOTO) {
      this.editPhotoError = 'The photo is larger than 5 MB. Please choose a smaller one.';
      input.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const url = String(reader.result || '');
      this.editForm.patchValue({ wedding_photo: url });
      this.editPhoto = url;
    };
    reader.onerror = () => (this.editPhotoError = 'The photo could not be read. Please choose another one.');
    reader.readAsDataURL(file);
  }

  async saveEdit(): Promise<void> {
    if (this.editSaving) return;
    this.editSubmitted = true;
    this.editError = '';
    const needsPhoto = !this.editId && !this.editForm.value.wedding_photo;
    if (this.editForm.invalid || needsPhoto) {
      this.editForm.markAllAsTouched();
      if (needsPhoto) this.editPhotoError = 'Please choose a wedding photo.';
      return;
    }
    const v = this.editForm.getRawValue();
    const payload: any = {
      ...v,
      id: this.editId || undefined,
      login_id: String(v.login_id || '').trim(),
      partner_id: this.features.partnerId ? String(v.partner_id || '').trim() : undefined,
    };
    this.editSaving = true;
    try {
      const res = await this.alert.confirmAction({
        title: this.editId ? 'Save the changes to this story?' : 'Add this success story?',
        text: this.editId
          ? 'The approval and publication status stay as they are.'
          : 'The story is saved as pending. Approve it to show it on the website.',
        icon: 'question',
        confirmText: this.editId ? 'Save changes' : 'Add story',
        action: () => this.api.saveSuccessStory(payload),
        successTitle: false,
      });
      if (res) {
        this.editRef?.close();
        this.afterChange(Number(res.id) || 0);
      }
    } finally {
      this.editSaving = false;
    }
  }

  closeEdit(): void {
    this.editRef?.dismiss();
  }
}
