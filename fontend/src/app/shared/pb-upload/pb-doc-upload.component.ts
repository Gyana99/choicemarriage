import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  ElementRef,
  HostListener,
  Input,
  OnDestroy,
  OnInit,
  ViewChild,
} from '@angular/core';
import { HttpEventType } from '@angular/common/http';
import { Subscription } from 'rxjs';
import Swal from 'sweetalert2';
import { ApiService } from 'src/app/services/api.service';
import { AppService } from 'src/app/services/app.service';
import { ApiParameterScript } from 'src/app/script/api-parameter';
import { environment } from 'src/environments/environment';
import { formatBytes } from './pb-file-drop.component';
import { ImageCropService } from '../image-crop/image-crop.service';
import { MemberRequestsService, RequestItem } from 'src/app/services/member-requests.service';

export interface PbDocUploadConfig {
  /** Table holding the user's record(s) (ID_image, status). */
  table: 'use_id_upload' | 'use_horoscope_upload' | 'use_payment_slip_upload';
  endpoint: 'idProofUplode' | 'horoscopeUplode' | 'paymentSlipUplode';
  /** Storage folder the backend writes into. */
  folder: string;
  /** e.g. "ID proof" — used in sentences. */
  docLabel: string;
  title: string;
  lead: string;
  /** Font Awesome classes for the header icon. */
  icon: string;
  tips: string[];
  /** Blur previews until the owner chooses to show them. */
  sensitive?: boolean;
  /** The dock's "next" button. */
  next: { route: string; label: string };
}

/** Frames shown on each document page (the upload limit for documents). */
export const DOC_FRAMES = 3;
/**
 * Files the server keeps per document type. The existing upload endpoints store ONE file and replace
 * it on every upload, so frames 2–3 stay locked. Raise this to DOC_FRAMES once the backend keeps
 * several files — the page already lists every stored row and counts them towards the limit.
 */
export const DOC_SERVER_SLOTS = 1;

/** The backend's existing rules for these three endpoints (unchanged). */
const ACCEPT = ['image/jpeg', 'image/png', 'image/gif', 'application/pdf'];
const MAX_BYTES = 3 * 1024 * 1024;

type DocState = 'pending' | 'verified' | 'rejected';
interface DocFile {
  file: string;
  url: string;
  isImage: boolean;
  isPdf: boolean;
  status: DocState;
}
type Frame =
  | { kind: 'file'; doc: DocFile }
  | { kind: 'empty' }
  | { kind: 'locked' };

/**
 * Shared page body for Upload Horoscope / ID Proof / Payment Slip, in the Upload Photo
 * "studio" design (frames, counter chip, Camera / Gallery / Next dock; styles in _studio.scss).
 * The request body and endpoints are exactly what the old pages sent ({ data: <data URL>, user_Id }).
 * Images go through the site's existing Crop & Save popup ("Crop & Scroll — <document>") before upload.
 */
@Component({
  selector: 'pb-doc-upload',
  templateUrl: './pb-doc-upload.component.html',
  styleUrls: ['./pb-doc-upload.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PbDocUploadComponent implements OnInit, OnDestroy {
  @Input() config!: PbDocUploadConfig;
  @ViewChild('galleryInput') galleryInput?: ElementRef<HTMLInputElement>;
  @ViewChild('cameraInput') cameraInput?: ElementRef<HTMLInputElement>;

  readonly accept = ACCEPT.join(',');
  readonly limit = DOC_FRAMES;

  loading = true;
  loadError = false;
  files: DocFile[] = [];
  frames: Frame[] = [];

  /** Upload in progress: local preview + measured percentage (null = indeterminate). */
  busy = false;
  progress: number | null = null;
  previewUrl: string | null = null;
  previewName = '';

  revealed = false;
  viewer: DocFile | null = null;
  dragOver = false;

  private subs = new Subscription();

  constructor(
    private api: ApiService,
    private app: AppService,
    private apiParams: ApiParameterScript,
    private imageCrop: ImageCropService,
    private cdr: ChangeDetectorRef,
    private requestsApi: MemberRequestsService
  ) {}

  /** Review of the stored document (POST /member/requests): rejected ones carry the admin's reason. */
  review: RequestItem | null = null;
  private loadReview() {
    const key = ({ use_id_upload: 'idProof', use_horoscope_upload: 'horoscope', use_payment_slip_upload: 'paymentSlip' } as const)[this.config.table];
    this.subs.add(
      this.requestsApi.requests().subscribe({
        next: (res) => {
          this.review = res?.success ? res.documents?.[key] || null : null;
          if (this.review?.state === 'rejected') this.files = this.files.map((f) => (f.status === 'verified' ? f : { ...f, status: 'rejected' }));
          this.buildFrames();
          this.cdr.markForCheck();
        },
        error: () => {},
      })
    );
  }

  /** Crop popup title, e.g. "Crop & Scroll — ID proof". */
  get cropSlot(): string {
    const l = this.config?.docLabel || 'Document';
    return l.charAt(0).toUpperCase() + l.slice(1);
  }
  private cropping = false;

  ngOnInit(): void {
    this.buildFrames();
    this.load();
  }

  ngOnDestroy(): void {
    this.subs.unsubscribe();
    this.revokePreview();
  }

  /** Overall state for the header pill: verified only when every stored file is verified. */
  get overall(): 'none' | DocState {
    if (!this.files.length) return 'none';
    if (this.files.every((f) => f.status === 'verified')) return 'verified';
    return this.files.some((f) => f.status === 'rejected') ? 'rejected' : 'pending';
  }

  /** Can another file be stored without replacing one? */
  get hasFreeSlot(): boolean {
    return this.files.length < Math.min(DOC_SERVER_SLOTS, DOC_FRAMES);
  }

  get sizeLabel(): string {
    return formatBytes(MAX_BYTES);
  }

  load() {
    this.loading = true;
    this.loadError = false;
    this.cdr.markForCheck();
    const req = {
      projection: ['ID_image', 'status'],
      whereConditions: { user_ID: this.app.authStatus?.profile_id },
    };
    this.subs.add(
      this.apiParams.fetchdata(this.config.table, req).subscribe({
        next: (res: any) => {
          const rows: any[] = res?.success && Array.isArray(res.data) ? res.data : [];
          this.files = rows
            .filter((r) => r?.ID_image)
            .map((r) => {
              const name = String(r.ID_image);
              return {
                file: name,
                url: environment.filePath + this.config.folder + '/' + name,
                isImage: /\.(jpe?g|png|gif|webp)$/i.test(name),
                isPdf: /\.pdf$/i.test(name),
                status: Number(r.status) === 1 || r.status === true ? 'verified' : 'pending',
              } as DocFile;
            });
          this.loading = false;
          this.buildFrames();
          this.cdr.markForCheck();
          if (this.files.length) this.loadReview();
        },
        error: () => {
          this.loading = false;
          this.loadError = true;
          this.cdr.markForCheck();
        },
      })
    );
  }

  /** Stored files first, then addable frames, then frames the server cannot hold yet (locked). */
  private buildFrames() {
    const total = Math.max(DOC_FRAMES, this.files.length);
    const addable = Math.min(DOC_SERVER_SLOTS, DOC_FRAMES);
    this.frames = Array.from({ length: total }, (_v, i): Frame =>
      i < this.files.length ? { kind: 'file', doc: this.files[i] } : i < addable ? { kind: 'empty' } : { kind: 'locked' }
    );
  }

  trackFrame(i: number, f: Frame) {
    return f.kind === 'file' ? f.doc.file : f.kind + i;
  }

  // ---------- choosing a file ----------
  openGallery() {
    this.pick(this.galleryInput);
  }
  openCamera() {
    this.pick(this.cameraInput);
  }
  private pick(ref?: ElementRef<HTMLInputElement>) {
    if (this.busy || !ref) return;
    ref.nativeElement.value = '';
    ref.nativeElement.click();
  }

  onInput(e: Event) {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0] || null;
    input.value = '';
    if (file) this.onFileChosen(file);
  }

  @HostListener('dragover', ['$event']) onDragOver(e: DragEvent) {
    if (this.busy || !e.dataTransfer?.types?.includes('Files')) return;
    e.preventDefault();
    if (!this.dragOver) {
      this.dragOver = true;
      this.cdr.markForCheck();
    }
  }
  @HostListener('dragleave', ['$event']) onDragLeave(e: DragEvent) {
    if (!e.relatedTarget || !(e.currentTarget as HTMLElement)?.contains(e.relatedTarget as Node)) {
      this.dragOver = false;
      this.cdr.markForCheck();
    }
  }
  @HostListener('drop', ['$event']) onDrop(e: DragEvent) {
    if (!e.dataTransfer?.files?.length) return;
    e.preventDefault();
    this.dragOver = false;
    this.cdr.markForCheck();
    this.onFileChosen(e.dataTransfer.files[0]);
  }

  /** Validates the type, confirms a replacement when no free frame is left, crops, checks the size, then uploads. */
  async onFileChosen(file: File) {
    if (this.busy || this.cropping) return;
    if (!ACCEPT.includes(file.type)) {
      Swal.fire({ icon: 'warning', title: 'File not supported', text: 'Please choose a JPG, PNG or GIF image, or a PDF file.' });
      return;
    }
    if (!(await this.confirmReplace())) return;
    // a PDF is uploaded as it is (the crop popup is for images)
    if (file.type === 'application/pdf') {
      this.checkAndUpload(file);
      return;
    }
    const cropped = await this.crop(file, file.name);
    if (cropped) this.checkAndUpload(cropped);
  }

  /** "Crop" on a stored image: crop it again and upload the result as its replacement. */
  async recrop(doc: DocFile) {
    if (!doc.isImage || this.busy || this.cropping) return;
    if (!(await this.confirmReplace())) return;
    const cropped = await this.crop(doc.url, doc.file);
    if (cropped) this.checkAndUpload(cropped);
  }

  /** Existing Crop & Save popup; null when cancelled (nothing is uploaded). */
  private async crop(src: File | string, fileName: string): Promise<File | null> {
    this.cropping = true;
    try {
      const result = await this.imageCrop.open(src, { slot: this.cropSlot, fileName });
      return result?.file || null;
    } finally {
      this.cropping = false;
    }
  }

  private async confirmReplace(): Promise<boolean> {
    if (this.hasFreeSlot || !this.files.length) return true;
    const res = await Swal.fire({
      icon: 'question',
      title: `Replace your ${this.config.docLabel}?`,
      text:
        this.files.length >= DOC_FRAMES
          ? `You can keep up to ${DOC_FRAMES} files. Uploading replaces your current ${this.config.docLabel}, and it will be verified again.`
          : `Uploading replaces your current ${this.config.docLabel}, and it will be verified again.`,
      showCancelButton: true,
      confirmButtonText: 'Yes, replace it',
      cancelButtonText: 'Cancel',
      reverseButtons: true,
    });
    return !!res.isConfirmed;
  }

  private checkAndUpload(file: File) {
    if (file.size >= MAX_BYTES) {
      Swal.fire({ icon: 'warning', title: 'File too large', text: `Please choose a file smaller than ${this.sizeLabel}.` });
      return;
    }
    this.upload(file);
  }

  private upload(file: File) {
    this.busy = true;
    this.progress = null;
    this.revokePreview();
    this.previewUrl = file.type.startsWith('image/') ? URL.createObjectURL(file) : null;
    this.previewName = file.name;
    this.cdr.markForCheck();

    const reader = new FileReader();
    reader.onerror = () => this.fail('We could not read this file. Please choose it again.');
    reader.onload = () => {
      const param = { data: reader.result, user_Id: this.app.authStatus?.profile_id };
      this.subs.add(
        this.api.documentUploadWithProgress(this.config.endpoint, param).subscribe({
          next: (ev: any) => {
            if (ev.type === HttpEventType.UploadProgress && ev.total) {
              this.progress = Math.round((100 * ev.loaded) / ev.total);
              this.cdr.markForCheck();
            } else if (ev.type === HttpEventType.Response) {
              const body: any = ev.body;
              if (body?.success) {
                this.finish();
                this.revealed = false;
                Swal.fire({
                  icon: 'success',
                  title: 'Uploaded',
                  text: `Your ${this.config.docLabel} was uploaded and is waiting for verification.`,
                });
                this.load();
              } else {
                this.fail(body?.message || 'The upload was not accepted. Please try again.');
              }
            }
          },
          error: (err: any) =>
            this.fail(err?.error?.message || 'We could not upload your file. Please check your connection and try again.'),
        })
      );
    };
    reader.readAsDataURL(file);
  }

  private finish() {
    this.busy = false;
    this.progress = null;
    this.revokePreview();
    this.cdr.markForCheck();
  }

  private fail(msg: string) {
    this.finish();
    Swal.fire({ icon: 'error', title: 'Upload failed', text: msg });
  }

  private revokePreview() {
    if (this.previewUrl) URL.revokeObjectURL(this.previewUrl);
    this.previewUrl = null;
    this.previewName = '';
  }

  // ---------- viewing ----------
  openViewer(doc: DocFile) {
    if (doc.isImage) this.viewer = doc;
  }

  @HostListener('document:keydown.escape')
  closeViewer() {
    if (this.viewer) {
      this.viewer = null;
      this.cdr.markForCheck();
    }
  }
}
