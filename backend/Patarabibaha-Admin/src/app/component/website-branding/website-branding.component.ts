import { HttpEventType } from '@angular/common/http';
import { Component, HostListener, OnDestroy, OnInit } from '@angular/core';
import { DomSanitizer, SafeHtml, SafeResourceUrl } from '@angular/platform-browser';
import { ImageCroppedEvent } from 'ngx-image-cropper';
import { Subject, Subscription, timer } from 'rxjs';
import { debounceTime, switchMap, takeUntil } from 'rxjs/operators';
import { BrandingService } from 'src/app/services/branding.service';
import Swal from 'sweetalert2';

type TabId = 'general' | 'logos' | 'watermark' | 'pdf' | 'email' | 'seo';

interface ImageSlot {
  /** where the value lives: section + key */
  section: string;
  key: string;
  /** upload slot name on the server */
  slot: string;
  label: string;
  hint: string;
  ico?: boolean;
  dark?: boolean;
}

const RASTER = ['image/png', 'image/jpeg', 'image/webp'];

/**
 * Admin → Settings → Website Branding. Super Admin only (the API refuses everyone else).
 * Everything here is stored on the server; the website, the admin panel, e-mails, PDFs and photo
 * watermarks read it at run time, so no Angular build is needed after a change.
 */
@Component({
  selector: 'app-website-branding',
  templateUrl: './website-branding.component.html',
  styleUrls: ['./website-branding.component.scss'],
})
export class WebsiteBrandingComponent implements OnInit, OnDestroy {
  readonly tabs: { id: TabId; label: string; icon: string; sections: string[] }[] = [
    { id: 'general', label: 'General Information', icon: 'fa-circle-info', sections: ['general'] },
    { id: 'logos', label: 'Logo & Favicon', icon: 'fa-image', sections: ['logos'] },
    { id: 'watermark', label: 'Photo Watermark', icon: 'fa-droplet', sections: ['watermark'] },
    { id: 'pdf', label: 'PDF Branding', icon: 'fa-file-pdf', sections: ['pdf'] },
    { id: 'email', label: 'Email Branding', icon: 'fa-envelope-open-text', sections: ['email'] },
    { id: 'seo', label: 'SEO & Social Media', icon: 'fa-share-nodes', sections: ['seo', 'social'] },
  ];

  readonly logoSlots: ImageSlot[] = [
    { section: 'logos', key: 'main', slot: 'main', label: 'Main website logo', hint: 'Desktop header. PNG/WebP with transparency, about 600 × 200 px.' },
    { section: 'logos', key: 'mobile', slot: 'mobile', label: 'Mobile website logo', hint: 'Mobile header. Falls back to the main logo.' },
    { section: 'logos', key: 'admin', slot: 'admin', label: 'Admin Panel logo', hint: 'Admin side bar and top bar.' },
    { section: 'logos', key: 'adminCollapsed', slot: 'adminCollapsed', label: 'Admin collapsed sidebar logo', hint: 'Square mark, about 128 × 128 px.' },
    { section: 'logos', key: 'login', slot: 'login', label: 'Login page logo', hint: 'Website and admin sign-in pages.' },
    { section: 'logos', key: 'footer', slot: 'footer', label: 'Footer logo', hint: 'Website footer. A light logo suits the dark footer.', dark: true },
    { section: 'logos', key: 'email', slot: 'email', label: 'Email logo', hint: 'E-mail header. Max 600 px wide.' },
    { section: 'logos', key: 'pdf', slot: 'pdf', label: 'PDF logo', hint: 'Bio-data and report PDFs. PNG or JPG.' },
    { section: 'logos', key: 'favicon', slot: 'favicon', label: 'Favicon', hint: 'ICO or square PNG, 64 × 64 px or larger.', ico: true },
    { section: 'logos', key: 'defaultMale', slot: 'defaultMale', label: 'Default male profile image', hint: 'Shown when a groom has no photo.' },
    { section: 'logos', key: 'defaultFemale', slot: 'defaultFemale', label: 'Default female profile image', hint: 'Shown when a bride has no photo.' },
  ];
  readonly watermarkLogoSlot: ImageSlot = { section: 'watermark', key: 'logo', slot: 'watermarkLogo', label: 'Watermark logo', hint: 'Transparent PNG works best.' };
  readonly pdfLogoSlot: ImageSlot = { section: 'pdf', key: 'headerLogo', slot: 'pdfHeaderLogo', label: 'PDF header logo', hint: 'Empty = PDF logo from Logo & Favicon.' };
  readonly emailLogoSlot: ImageSlot = { section: 'email', key: 'headerLogo', slot: 'emailHeaderLogo', label: 'Email header logo', hint: 'Empty = Email logo from Logo & Favicon.' };
  readonly ogImageSlot: ImageSlot = { section: 'seo', key: 'ogImage', slot: 'ogImage', label: 'Social sharing image', hint: '1200 × 630 px is ideal for Facebook / WhatsApp.' };

  readonly positions = [
    { id: 'top-left', label: 'Top Left' }, { id: 'top-right', label: 'Top Right' }, { id: 'center', label: 'Centre' },
    { id: 'bottom-left', label: 'Bottom Left' }, { id: 'bottom-right', label: 'Bottom Right' }, { id: 'diagonal', label: 'Diagonal' },
    { id: 'repeated', label: 'Repeated' },
  ];

  readonly year = new Date().getFullYear();
  active: TabId = 'general';
  loading = true;
  loadError = '';
  saving = false;
  settings: any = null;
  defaults: any = null;
  meta: any = {};
  history: any[] = [];
  errors: { [field: string]: string } = {};
  private saved = '';

  uploading: { [slot: string]: number } = {};
  dragOver = '';
  cropper: { slot: ImageSlot; file: File; blob?: Blob; name: string } | null = null;

  wmPreview = '';
  wmPreviewLoading = false;
  wmPreviewError = '';
  wmJob: any = null;
  private wmChanges = new Subject<void>();

  pdfUrl: SafeResourceUrl | null = null;
  private pdfObjectUrl = '';
  pdfLoading = false;

  emailHtml: SafeHtml | null = null;
  emailLoading = false;
  testEmailTo = '';
  sendingEmail = false;

  private destroy$ = new Subject<void>();
  private jobPoll: Subscription | null = null;

  constructor(public branding: BrandingService, private sanitizer: DomSanitizer) {}

  ngOnInit(): void {
    this.branding.setPageTitle('Website Branding');
    this.wmChanges.pipe(debounceTime(450), takeUntil(this.destroy$)).subscribe(() => this.refreshWatermarkPreview());
    this.load();
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
    this.jobPoll?.unsubscribe();
    if (this.pdfObjectUrl) URL.revokeObjectURL(this.pdfObjectUrl);
    this.branding.setPageTitle('');
  }

  // ---------------------------------------------------------------- loading / state

  load(): void {
    this.loading = true;
    this.loadError = '';
    this.branding.getAdmin().subscribe({
      next: (r) => {
        this.loading = false;
        if (!r?.success) {
          this.loadError = r?.message || 'The branding settings could not be loaded.';
          return;
        }
        this.take(r.data);
        this.refreshWatermarkPreview();
        if (this.wmJob?.running) this.pollJob();
      },
      error: (e) => {
        this.loading = false;
        this.loadError = e?.status === 403 ? 'Only the Super Admin can manage website branding.' : e?.error?.message || 'The branding settings could not be loaded.';
      },
    });
  }

  private take(data: any): void {
    this.settings = JSON.parse(JSON.stringify(data.settings));
    this.defaults = data.defaults || this.defaults;
    this.meta = data.meta || {};
    this.history = data.history || this.history;
    if (data.watermarkJob) this.wmJob = data.watermarkJob;
    this.saved = JSON.stringify(this.settings);
    this.errors = {};
  }

  get dirty(): boolean {
    return !!this.settings && JSON.stringify(this.settings) !== this.saved;
  }

  sectionDirty(tab: { sections: string[] }): boolean {
    if (!this.settings || !this.saved) return false;
    const saved = JSON.parse(this.saved);
    return tab.sections.some((s) => JSON.stringify(this.settings[s]) !== JSON.stringify(saved[s]));
  }

  tabErrors(tab: { sections: string[] }): number {
    return Object.keys(this.errors).filter((k) => tab.sections.some((s) => k.startsWith(s + '.'))).length;
  }

  err(field: string): string {
    return this.errors[field] || '';
  }

  /** Used by the route guard and the browser's unload prompt. */
  canLeave(): boolean | Promise<boolean> {
    if (!this.dirty) return true;
    return Swal.fire({
      icon: 'warning',
      title: 'Unsaved changes',
      text: 'You have changes that are not saved. Leave this page and lose them?',
      showCancelButton: true,
      confirmButtonText: 'Leave without saving',
      cancelButtonText: 'Stay here',
      confirmButtonColor: '#e2331f',
    }).then((r) => !!r.isConfirmed);
  }

  @HostListener('window:beforeunload', ['$event'])
  beforeUnload(e: BeforeUnloadEvent): void {
    if (this.dirty) {
      e.preventDefault();
      e.returnValue = '';
    }
  }

  // ---------------------------------------------------------------- save / reset

  save(): void {
    if (this.saving || !this.settings) return;
    this.saving = true;
    this.branding.save(this.settings).subscribe({
      next: (r) => {
        this.saving = false;
        if (!r?.success) return this.toast('error', r?.message || 'Not saved.');
        const wmBefore = this.meta?.watermarkHash;
        this.take(r.data);
        this.branding.refresh().subscribe();
        this.toast('success', r.message || 'Saved.');
        if ((r.data.changedSections || []).includes('watermark') && wmBefore !== this.meta.watermarkHash) this.offerRegeneration();
      },
      error: (e) => {
        this.saving = false;
        if (e?.status === 422 && e.error?.errors) {
          this.errors = e.error.errors;
          const first = Object.keys(this.errors)[0] || '';
          const tab = this.tabs.find((t) => t.sections.some((s) => first.startsWith(s + '.')));
          if (tab) this.active = tab.id;
          this.toast('error', e.error.message || 'Please correct the highlighted fields.');
        } else {
          this.toast('error', e?.error?.message || 'The settings could not be saved.');
        }
      },
    });
  }

  discard(): void {
    if (!this.dirty) return;
    Swal.fire({ icon: 'question', text: 'Discard all unsaved changes?', showCancelButton: true, confirmButtonText: 'Discard', confirmButtonColor: '#e2331f' })
      .then((r) => {
        if (!r.isConfirmed) return;
        this.settings = JSON.parse(this.saved);
        this.errors = {};
        this.refreshWatermarkPreview();
      });
  }

  reset(section = ''): void {
    const what = section ? `the ${this.tabs.find((t) => t.sections.includes(section))?.label || section} settings` : 'ALL branding settings';
    Swal.fire({
      icon: 'warning',
      title: 'Reset to default?',
      html: `This resets ${what} to the built-in defaults and saves at once.<br><small>Uploaded images stay on the server and can be chosen again.</small>`,
      showCancelButton: true,
      confirmButtonText: 'Reset',
      confirmButtonColor: '#e2331f',
    }).then((c) => {
      if (!c.isConfirmed) return;
      this.saving = true;
      this.branding.reset(section).subscribe({
        next: (r) => {
          this.saving = false;
          if (!r?.success) return this.toast('error', r?.message || 'Not reset.');
          this.take(r.data);
          this.branding.refresh().subscribe();
          this.refreshWatermarkPreview();
          this.toast('success', r.message);
        },
        error: (e) => {
          this.saving = false;
          this.toast('error', e?.error?.message || 'Could not reset.');
        },
      });
    });
  }

  /** Reset the fields of the open tab in the form only (not saved until Save). */
  resetTabFields(tab: { sections: string[] }): void {
    for (const s of tab.sections) this.settings[s] = JSON.parse(JSON.stringify(this.defaults[s]));
    if (tab.sections.includes('watermark')) this.wmChanged();
  }

  // ---------------------------------------------------------------- images

  imageUrl(path: string): string {
    return this.branding.url(path, this.meta?.version || Date.now());
  }

  value(s: ImageSlot): string {
    return this.settings?.[s.section]?.[s.key] || '';
  }

  onFile(slot: ImageSlot, input: HTMLInputElement): void {
    const file = input.files && input.files[0];
    input.value = '';
    if (file) this.pick(slot, file);
  }

  onDrop(slot: ImageSlot, e: DragEvent): void {
    e.preventDefault();
    this.dragOver = '';
    const file = e.dataTransfer?.files?.[0];
    if (file) this.pick(slot, file);
  }

  onDragOver(slot: ImageSlot, e: DragEvent): void {
    e.preventDefault();
    this.dragOver = slot.slot;
  }

  private pick(slot: ImageSlot, file: File): void {
    const isIco = /\.ico$/i.test(file.name) || file.type === 'image/x-icon' || file.type === 'image/vnd.microsoft.icon';
    if (isIco && !slot.ico) return this.toast('error', 'ICO files can only be used as the favicon.');
    if (!isIco && !RASTER.includes(file.type)) return this.toast('error', 'Please choose a PNG, JPG or WebP image.');
    if (file.size > 2 * 1024 * 1024) return this.toast('error', 'The image is larger than 2 MB.');
    if (isIco) return this.upload(slot, file, file.name);
    // Offer cropping; "Use original" uploads the file as it is.
    this.cropper = { slot, file, name: file.name };
  }

  imageCropped(e: ImageCroppedEvent): void {
    if (this.cropper && e.blob) this.cropper.blob = e.blob;
  }

  useCropped(original: boolean): void {
    if (!this.cropper) return;
    const { slot, file, blob } = this.cropper;
    this.cropper = null;
    if (original || !blob) return this.upload(slot, file, file.name);
    return this.upload(slot, blob, file.name.replace(/\.[^.]+$/, '') + '.png');
  }

  private upload(slot: ImageSlot, file: Blob, name: string): void {
    this.uploading[slot.slot] = 0;
    this.branding.upload(slot.slot, file, name).subscribe({
      next: (ev) => {
        if (ev.type === HttpEventType.UploadProgress && ev.total) this.uploading[slot.slot] = Math.round((ev.loaded / ev.total) * 100);
        if (ev.type === HttpEventType.Response) {
          delete this.uploading[slot.slot];
          const r: any = ev.body;
          if (!r?.success) return this.toast('error', r?.message || 'Upload failed.');
          this.settings[slot.section][slot.key] = r.data.path;
          delete this.errors[`${slot.section}.${slot.key}`];
          if (slot.section === 'watermark') this.wmChanged();
          this.toast('success', 'Image uploaded. Click Save Changes to publish it.');
        }
      },
      error: (e) => {
        delete this.uploading[slot.slot];
        this.toast('error', e?.error?.message || 'Upload failed.');
      },
    });
  }

  remove(slot: ImageSlot): void {
    this.settings[slot.section][slot.key] = '';
    if (slot.section === 'watermark') this.wmChanged();
  }

  resetImage(slot: ImageSlot): void {
    this.settings[slot.section][slot.key] = this.defaults?.[slot.section]?.[slot.key] || '';
    if (slot.section === 'watermark') this.wmChanged();
  }

  isUploading(slot: ImageSlot): boolean {
    return this.uploading[slot.slot] !== undefined;
  }

  // ---------------------------------------------------------------- watermark

  wmChanged(): void {
    this.wmChanges.next();
  }

  refreshWatermarkPreview(): void {
    if (!this.settings) return;
    this.wmPreviewLoading = true;
    this.wmPreviewError = '';
    this.branding.previewWatermark(this.settings.watermark).subscribe({
      next: (img) => {
        this.wmPreview = img;
        this.wmPreviewLoading = false;
      },
      error: (e) => {
        this.wmPreviewLoading = false;
        this.wmPreviewError = e?.error?.message || 'Preview not available.';
      },
    });
  }

  private offerRegeneration(): void {
    Swal.fire({
      icon: 'question',
      title: 'Update profile photos?',
      text: 'The watermark settings changed. Redraw the watermark on all member profile photos now? Originals are kept; this runs in the background.',
      showCancelButton: true,
      confirmButtonText: 'Update photos now',
      cancelButtonText: 'Later',
    }).then((r) => r.isConfirmed && this.regenerate(false));
  }

  regenerate(force: boolean): void {
    this.branding.regenerateWatermarks(force).subscribe({
      next: (r) => {
        this.wmJob = r?.data;
        this.toast(r?.success ? 'success' : 'error', r?.message || '');
        if (this.wmJob?.running) this.pollJob();
      },
      error: (e) => this.toast('error', e?.error?.message || 'Could not start the update.'),
    });
  }

  private pollJob(): void {
    this.jobPoll?.unsubscribe();
    this.jobPoll = timer(1500, 2000)
      .pipe(switchMap(() => this.branding.watermarkStatus()), takeUntil(this.destroy$))
      .subscribe((r) => {
        this.wmJob = r?.data;
        if (!this.wmJob?.running) {
          this.jobPoll?.unsubscribe();
          this.toast('success', `Photos updated: ${this.wmJob.done} watermarked, ${this.wmJob.plain} plain, ${this.wmJob.skipped} unchanged, ${this.wmJob.failed} failed.`);
        }
      });
  }

  get jobPercent(): number {
    return this.wmJob?.total ? Math.round((this.wmJob.processed / this.wmJob.total) * 100) : 0;
  }

  // ---------------------------------------------------------------- pdf

  previewPdf(download = false): void {
    this.pdfLoading = true;
    this.branding.previewPdf({ general: this.settings.general, logos: this.settings.logos, pdf: this.settings.pdf, download }).subscribe({
      next: (blob) => {
        this.pdfLoading = false;
        if (this.pdfObjectUrl) URL.revokeObjectURL(this.pdfObjectUrl);
        this.pdfObjectUrl = URL.createObjectURL(blob);
        if (download) {
          const a = document.createElement('a');
          a.href = this.pdfObjectUrl;
          a.download = 'branding-sample.pdf';
          a.click();
        } else {
          this.pdfUrl = this.sanitizer.bypassSecurityTrustResourceUrl(this.pdfObjectUrl);
        }
      },
      error: async (e) => {
        this.pdfLoading = false;
        let msg = 'The sample PDF could not be created.';
        try {
          msg = JSON.parse(await (e.error as Blob).text()).message || msg;
        } catch (x) {
          /* keep default */
        }
        this.toast('error', msg);
      },
    });
  }

  // ---------------------------------------------------------------- email

  previewEmail(): void {
    this.emailLoading = true;
    this.branding.previewEmail(this.settings).subscribe({
      next: (html) => {
        this.emailLoading = false;
        // Rendered by our server from sanitised settings; shown in a sandboxed iframe without scripts.
        this.emailHtml = this.sanitizer.bypassSecurityTrustHtml(html);
      },
      error: (e) => {
        this.emailLoading = false;
        if (e?.status === 422 && e.error?.errors) this.errors = e.error.errors;
        this.toast('error', e?.error?.message || 'Preview not available.');
      },
    });
  }

  sendTestEmail(): void {
    const to = (this.testEmailTo || '').trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return this.toast('error', 'Enter a valid e-mail address.');
    this.sendingEmail = true;
    this.branding.sendTestEmail(to, this.settings).subscribe({
      next: (r) => {
        this.sendingEmail = false;
        this.toast(r?.success ? 'success' : 'error', r?.message || '');
      },
      error: (e) => {
        this.sendingEmail = false;
        this.toast('error', e?.error?.message || 'The test e-mail could not be sent.');
      },
    });
  }

  // ---------------------------------------------------------------- misc

  sectionLabel(s: string): string {
    const map: { [k: string]: string } = { general: 'General', logos: 'Logos', watermark: 'Watermark', pdf: 'PDF', email: 'Email', seo: 'SEO', social: 'Social' };
    return map[s] || s;
  }

  trackSlot(_: number, s: ImageSlot): string {
    return s.slot;
  }

  private toast(icon: 'success' | 'error', text: string): void {
    if (!text) return;
    Swal.fire({ toast: true, position: 'top-end', icon, text, showConfirmButton: false, timer: icon === 'error' ? 5000 : 3000, timerProgressBar: true });
  }
}
