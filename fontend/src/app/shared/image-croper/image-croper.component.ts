import { HttpClient, HttpEventType, HttpHeaders } from '@angular/common/http';
import { Component, Input, OnInit } from '@angular/core';
import { DomSanitizer, SafeUrl } from '@angular/platform-browser';
import { NgbActiveModal } from '@ng-bootstrap/ng-bootstrap';
import { BlockUI, NgBlockUI } from 'ng-block-ui';
import { ImageCroppedEvent, ImageTransform, LoadedImage } from 'ngx-image-cropper';
import { ApiParameterScript } from 'src/app/script/api-parameter';
import { AppService } from 'src/app/services/app.service';
import Swal from 'sweetalert2';

/**
 * Shared "crop + preview + upload" modal for profile photos.
 * Crop settings, tools and file checks are the same as the registration page
 * (Profile Setup → Profile Pictures): 3:4 frame, JPEG output, zoom 1–3×, rotate, flip,
 * reset, JPG/PNG only, max 5 MB. Upload goes to the existing `upload?q=<profile_id>` API.
 */
@Component({
  selector: 'app-image-croper',
  templateUrl: './image-croper.component.html',
  styleUrls: ['./image-croper.component.scss']
})
export class ImageCroperComponent implements OnInit {
  @BlockUI() blockUI: NgBlockUI;

  /** Same limits as the registration page and the upload API (5 MB). */
  static readonly ALLOWED_TYPES = ['image/jpeg', 'image/png'];
  static readonly MAX_SIZE = 5 * 1024 * 1024;

  /** Returns a user-facing message, or '' when the file can be cropped. */
  static validate(file: File | null | undefined): string {
    if (!file) return 'Please choose a photo.';
    if (!ImageCroperComponent.ALLOWED_TYPES.includes(file.type)) return 'Only JPG, JPEG and PNG files are allowed.';
    if (file.size > ImageCroperComponent.MAX_SIZE) return 'Please select a file smaller than 5 MB.';
    return '';
  }

  /** Optional: a file the page already picked (camera icon / Upload Photo drop zone) — skips the in-modal picker. */
  @Input() initialFile?: File;
  /** When true, close the modal with 'uploaded' instead of reloading the whole page. */
  @Input() closeOnSuccess = false;

  /** The photo currently in the cropper. */
  cropFile?: File;
  fileSelected = false;
  photoError = '';
  croppedImage: SafeUrl | '' = '';
  crop_imgae: Blob | null = null;
  uploadURL: string;

  uploading = false;
  /** A file is being dragged over the drop zone. */
  dragOver = false;
  /** Measured upload %, null while it cannot be measured. */
  progress: number | null = null;

  // ---------- Crop tools (zoom / rotate / flip / reset) — same as registration ----------
  cropReady = false;
  cropScale = 1;
  /** 90° steps applied to the canvas (keeps the 3:4 frame upright). */
  cropRotation = 0;
  cropTransform: ImageTransform = { scale: 1, flipH: false, translateUnit: 'px' };

  constructor(
    private http: HttpClient,
    private sanitizer: DomSanitizer,
    public activeModal: NgbActiveModal,
    private appservices: AppService,
    private api: ApiParameterScript
  ) {
    this.uploadURL = `${this.appservices.getApipath()}upload?q=${this.appservices.authStatus.profile_id}`;
  }

  ngOnInit(): void {
    if (this.initialFile) this.useFile(this.initialFile);
  }

  /** File picked inside the modal ("Choose photo" / "Choose another photo"). */
  fileChangeEvent(event: any): void {
    const input = event?.target as HTMLInputElement | undefined;
    const file = input?.files?.[0];
    // reset so picking the same file again still fires (change)
    if (input) input.value = '';
    if (!file) return;
    this.useFile(file);
  }

  onDragOver(event: DragEvent) {
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    this.dragOver = true;
  }
  onDrop(event: DragEvent) {
    event.preventDefault();
    this.dragOver = false;
    const file = event.dataTransfer?.files?.[0];
    if (file) this.useFile(file);
  }

  private useFile(file: File) {
    const error = ImageCroperComponent.validate(file);
    if (error) {
      // keep whatever is already in the cropper
      this.photoError = error;
      return;
    }
    this.photoError = '';
    this.resetCrop();
    this.cropReady = false;
    this.croppedImage = '';
    this.crop_imgae = null;
    this.cropFile = file;
    this.fileSelected = true;
  }

  imageCropped(event: ImageCroppedEvent) {
    this.croppedImage = this.sanitizer.bypassSecurityTrustUrl(event.objectUrl ? event.objectUrl : '');
    this.crop_imgae = event.blob || null;
  }
  imageLoaded(_image: LoadedImage) {}
  cropperReady() {
    this.cropReady = true;
  }
  loadImageFailed() {
    this.photoError = 'This photo could not be opened. Please choose a JPG or PNG image.';
    this.fileSelected = false;
    this.cropReady = false;
    this.cropFile = undefined;
    this.crop_imgae = null;
  }

  setZoom(value: number) {
    const scale = Math.min(3, Math.max(1, Math.round((value || 1) * 100) / 100));
    this.cropScale = scale;
    this.cropTransform = { ...this.cropTransform, scale };
  }
  zoomBy(delta: number) {
    this.setZoom(this.cropScale + delta);
  }
  rotate(direction: 1 | -1) {
    this.cropRotation = (this.cropRotation + direction + 4) % 4;
    // Rotating with an offset image would push it out of the frame.
    this.cropTransform = { ...this.cropTransform, translateH: 0, translateV: 0 };
  }
  flipHorizontal() {
    this.cropTransform = { ...this.cropTransform, flipH: !this.cropTransform.flipH };
  }
  resetCrop() {
    this.cropScale = 1;
    this.cropRotation = 0;
    this.cropTransform = { scale: 1, flipH: false, translateH: 0, translateV: 0, translateUnit: 'px' };
  }

  cancel() {
    if (this.uploading) return;
    this.activeModal.dismiss('cancel');
  }

  uploadFile() {
    // one request at a time; nothing to send until the cropper has produced the image
    if (this.uploading || !this.crop_imgae || !this.cropReady) return;
    const uploadData = new FormData();
    uploadData.append('file', this.crop_imgae);
    this.uploading = true;
    this.progress = null;
    this.photoError = '';
    const headers = new HttpHeaders().set('Authorization', `Bearer ${this.appservices.authStatus._refreshkey}`);

    this.http.post<any>(this.uploadURL, uploadData, { headers, reportProgress: true, observe: 'events' }).subscribe(
      (event: any) => {
        if (event.type === HttpEventType.UploadProgress && event.total) {
          this.progress = Math.round((100 * event.loaded) / event.total);
          return;
        }
        if (event.type !== HttpEventType.Response) return;
        const response = event.body;
        this.uploading = false;
        if (response?.success) {
          Swal.fire({
            icon: 'success',
            title: response.message || 'Photo uploaded',
            text: 'New photos are reviewed by our team before they appear on your profile.',
          }).then(() => {
            if (this.closeOnSuccess) this.activeModal.close('uploaded');
            else location.reload();
          });
        } else {
          // keep the modal (and the crop) open so the member can try again
          this.photoError = response?.message || 'Upload failed. Please try again.';
        }
      },
      () => {
        this.uploading = false;
        this.photoError = 'Could not upload your photo. Please check your connection and try again.';
      }
    );
  }
}
