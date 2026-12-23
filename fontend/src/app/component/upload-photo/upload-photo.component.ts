import { Component, ElementRef, HostListener, Injector, OnDestroy, OnInit, ViewChild } from '@angular/core';
import { NgbModal } from '@ng-bootstrap/ng-bootstrap';
import { Subscription } from 'rxjs';
import { take, map } from 'rxjs/operators';
import * as _ from 'lodash';
import Swal from 'sweetalert2';
import { ApiParameterScript } from 'src/app/script/api-parameter';
import { AppService } from 'src/app/services/app.service';
import { ImageCroperComponent } from 'src/app/shared/image-croper/image-croper.component';
import { ImageCropService } from 'src/app/shared/image-crop/image-crop.service';
import { ProfilePhotoUploadService } from 'src/app/shared/image-crop/profile-photo-upload.service';

/** Most photos a member can have; one frame each (empty frames are "Add photo" slots). */
export const PHOTO_LIMIT = 7;

type DocState = 'loading' | 'none' | 'pending' | 'verified';
interface DocSlot {
  key: string;
  title: string;
  sub: string;
  icon: string;
  route: string;
  table: string;
  state: DocState;
}

@Component({
  selector: 'app-upload-photo',
  templateUrl: './upload-photo.component.html',
  styleUrls: ['./upload-photo.component.scss'],
})
export class UploadPhotoComponent implements OnInit, OnDestroy {
  @ViewChild('galleryInput') galleryInput?: ElementRef<HTMLInputElement>;
  @ViewChild('cameraInput') cameraInput?: ElementRef<HTMLInputElement>;

  public uploadedFile: any[] = [];
  /** user_info.user_profile_image — file name of the current profile picture. */
  profileimg: any;
  gender: string | null = null;

  loading = true;
  loadError = false;
  /** Row id while a set-as-profile / delete request runs (blocks double clicks). */
  workingId: any = null;
  viewer: any = null;

  /** Photos in display order (profile picture first) and the 8 frames built from them. */
  photos: any[] = [];
  slots: (any | null)[] = new Array(PHOTO_LIMIT).fill(null);
  readonly photoLimit = PHOTO_LIMIT;

  /** Main stage: index into `photos`, plus the photo it is animating away from. */
  active = 0;
  previous: any = null;
  direction: 'next' | 'prev' = 'next';
  animTick = 0;
  dragOver = false;

  /** Verification documents: read-only status; uploads happen on their own pages. */
  docs: DocSlot[] = [
    { key: 'id', title: 'ID Proof', sub: 'Aadhaar / Passport / Voter ID', icon: 'fa-regular fa-id-card', route: '/v1/upload_id_proof', table: 'use_id_upload', state: 'loading' },
    { key: 'horoscope', title: 'Horoscope', sub: 'Kundli / Janampatri document', icon: 'fa-solid fa-moon', route: '/v1/upload-horoscope', table: 'use_horoscope_upload', state: 'loading' },
    { key: 'income', title: 'Income Proof', sub: 'Salary slip / ITR / Form 16', icon: 'fa-solid fa-indian-rupee-sign', route: '/v1/upload_payment_slip', table: 'use_payment_slip_upload', state: 'loading' },
  ];

  private subs = new Subscription();
  private swipeX: number | null = null;

  constructor(
    private modalService: NgbModal,
    private app: AppService,
    private api: ApiParameterScript,
    private injector: Injector,
    private imageCrop: ImageCropService,
    private photoUpload: ProfilePhotoUploadService
  ) {}

  ngOnInit(): void {
    this.load();
    this.loadDocs();
  }

  ngOnDestroy(): void {
    this.subs.unsubscribe();
  }

  load() {
    this.loadError = false;
    const fetchData = {
      projection: ['*'],
      whereConditions: { user_ID: this.app.authStatus.profile_id },
    };
    this.subs.add(
      this.api
        .fetchdata('user_profile_images', fetchData)
        .pipe(
          take(1),
          map((res: any) => {
            if (res.success && res['data'].length > 0) {
              _.map(res['data'], (i: any) => {
                i['file_name'] = i['user_profile_images'];
                i['user_profile_images'] = this.app.getFilePath() + i['user_profile_images'];
                i['user_feature_images'] = this.app.getFilePath() + i['user_feature_images'];
              });
            }
            return res;
          })
        )
        .subscribe({
          next: (res: any) => {
            this.uploadedFile = res.success && res['data'].length > 0 ? res['data'] : [];
            this.loading = false;
            this.rebuild(true);
          },
          error: () => {
            this.loading = false;
            this.loadError = true;
          },
        })
    );

    const fetchProfile = {
      projection: ['user_profile_image', 'user_gender'],
      whereConditions: { user_id: this.app.authStatus.profile_id },
    };
    this.subs.add(
      this.api.fetchdata('user_info', fetchProfile).subscribe((res: any) => {
        if (res.success && res['data'].length > 0) {
          this.profileimg = res['data'][0].user_profile_image;
          this.gender = res['data'][0].user_gender || null;
          this.rebuild(true);
        }
      })
    );
  }

  /** Read-only status of the three verification documents (same tables their pages use). */
  private loadDocs() {
    const me = this.app.authStatus.profile_id;
    for (const d of this.docs) {
      this.subs.add(
        this.api.fetchdata(d.table, { projection: ['ID_image', 'status'], whereConditions: { user_ID: me } }).subscribe({
          next: (res: any) => {
            const row = res?.success && res.data?.length ? res.data[0] : null;
            d.state = !row?.ID_image ? 'none' : Number(row.status) === 1 ? 'verified' : 'pending';
          },
          error: () => (d.state = 'none'),
        })
      );
    }
  }

  /** Profile picture first, then the rest in upload order; 7 frames (members who already have more see them all, with no empty frame). */
  private rebuild(keepActive: boolean) {
    const current = keepActive ? this.photos[this.active] : null;
    const primary = this.uploadedFile.filter((f) => this.isPrimary(f));
    const rest = this.uploadedFile.filter((f) => !this.isPrimary(f));
    this.photos = [...primary, ...rest];
    const frames = Math.max(PHOTO_LIMIT, this.photos.length);
    this.slots = Array.from({ length: frames }, (_v, i) => this.photos[i] || null);
    const idx = current ? this.photos.findIndex((p) => p.id === current.id) : -1;
    this.active = idx >= 0 ? idx : 0;
  }

  // ---------- derived ----------
  get profilePictureUrl(): string {
    return this.profileimg ? this.app.getFilePath() + this.profileimg : '';
  }
  /** Photos that can still be added (existing photos count towards the limit). */
  get remaining(): number {
    return Math.max(0, PHOTO_LIMIT - this.uploadedFile.length);
  }
  get approvedCount(): number {
    return this.uploadedFile.filter((f) => f.user_profile_images_for_approval == 1).length;
  }
  get pendingCount(): number {
    return this.uploadedFile.length - this.approvedCount;
  }
  get activePhoto(): any {
    return this.photos[this.active] || null;
  }
  isApproved(file: any): boolean {
    return file?.user_profile_images_for_approval == 1;
  }
  isPrimary(file: any): boolean {
    const name = String(file?.file_name || '');
    return !!this.profileimg && (name === this.profileimg || name.endsWith('/' + this.profileimg));
  }
  trackById(_i: number, f: any) {
    return f.id;
  }
  trackBySlot(i: number, f: any) {
    return f ? f.id : 'empty-' + i;
  }

  // ---------- main stage ----------
  step(dir: 1 | -1) {
    if (this.photos.length < 2) return;
    this.show((this.active + dir + this.photos.length) % this.photos.length, dir > 0 ? 'next' : 'prev');
  }

  select(i: number) {
    if (i === this.active || !this.photos[i]) return;
    this.show(i, i > this.active ? 'next' : 'prev');
  }

  private show(i: number, dir: 'next' | 'prev') {
    this.previous = this.photos[this.active] || null;
    this.direction = dir;
    this.active = i;
    this.animTick++; // re-keys the stage layers so the 3D in/out animation replays
  }

  onStageDown(e: PointerEvent) {
    if ((e.target as HTMLElement).closest('button')) return;
    this.swipeX = e.clientX;
  }
  onStageUp(e: PointerEvent) {
    if (this.swipeX === null) return;
    const dx = e.clientX - this.swipeX;
    this.swipeX = null;
    if (Math.abs(dx) > 36) this.step(dx < 0 ? 1 : -1);
  }
  @HostListener('keydown.arrowright', ['$event']) onRight(e: Event) {
    if ((e.target as HTMLElement)?.closest('.pb-st-stage')) this.step(1);
  }
  @HostListener('keydown.arrowleft', ['$event']) onLeft(e: Event) {
    if ((e.target as HTMLElement)?.closest('.pb-st-stage')) this.step(-1);
  }

  // ---------- adding photos (camera / gallery / drag & drop → existing 3:4 cropper → upload) ----------
  /** Tells the member the limit is reached; returns false when no photo can be added. */
  private canAdd(): boolean {
    if (this.loading || this.remaining > 0) return true;
    Swal.fire({
      icon: 'info',
      title: 'Photo limit reached',
      text: `You can have up to ${PHOTO_LIMIT} photos. Delete a photo to add a new one.`,
    });
    return false;
  }

  openGallery() {
    if (!this.canAdd()) return;
    const el = this.galleryInput?.nativeElement;
    if (!el) return;
    el.value = '';
    el.click();
  }
  openCamera() {
    if (!this.canAdd()) return;
    const el = this.cameraInput?.nativeElement;
    if (!el) return;
    el.value = '';
    el.click();
  }
  onInput(e: Event) {
    const input = e.target as HTMLInputElement;
    const files = Array.from(input.files || []);
    input.value = ''; // choosing the same photo again still fires (change)
    if (files.length) this.onPhotosChosen(files);
  }

  @HostListener('dragover', ['$event']) onDragOver(e: DragEvent) {
    if (!e.dataTransfer?.types?.includes('Files')) return;
    e.preventDefault();
    this.dragOver = true;
  }
  @HostListener('dragleave', ['$event']) onDragLeave(e: DragEvent) {
    if (!e.relatedTarget || !(e.currentTarget as HTMLElement)?.contains(e.relatedTarget as Node)) this.dragOver = false;
  }
  @HostListener('drop', ['$event']) onDrop(e: DragEvent) {
    if (!e.dataTransfer?.files?.length) return;
    e.preventDefault();
    this.dragOver = false;
    const files = Array.from(e.dataTransfer.files).filter((f) => f.type.startsWith('image/'));
    if (files.length) this.onPhotosChosen(files);
    else Swal.fire('Not an image', 'Please choose a JPG, PNG or GIF photo.', 'info');
  }

  private cropping = false;

  /** One photo picked (kept for existing callers). */
  onPhotoChosen(file: File | null) {
    if (file) this.onPhotosChosen([file]);
  }

  /**
   * Photos picked (gallery allows several, camera one): each opens the Crop & Save popup in turn
   * (Cancel drops the rest), then the cropped JPEGs go to the existing upload endpoint one by one.
   */
  async onPhotosChosen(files: File[]) {
    if (this.cropping || !files.length) return;
    if (!this.canAdd()) return;
    const valid = files.filter((f) => !ImageCroperComponent.validate(f));
    const rejected = files.length - valid.length;
    if (!valid.length) {
      Swal.fire('Photo not supported', ImageCroperComponent.validate(files[0]), 'warning');
      return;
    }
    // existing photos count towards the limit: only the first `remaining` new photos are used
    const room = this.remaining;
    const ok = valid.slice(0, room);
    const overLimit = valid.length - ok.length;
    this.cropping = true;
    try {
      const cropped = await this.imageCrop.openMany(ok, { slot: 'Profile photo' });
      if (!cropped.length) return; // cancelled: nothing uploaded
      const uploaded = await this.photoUpload.upload(cropped.map((r) => r.file));
      if (uploaded) this.load();
      const notes: string[] = [];
      if (overLimit) notes.push(`${overLimit} photo(s) were not added because you can have up to ${PHOTO_LIMIT} photos.`);
      if (rejected) notes.push(`${rejected} file(s) were not JPG/PNG or were larger than 5 MB.`);
      if (notes.length) Swal.fire({ icon: 'info', title: 'Some photos were skipped', text: notes.join(' ') });
    } finally {
      this.cropping = false;
    }
  }

  /** Kept for the old "Upload Photo" entry point (opens the cropper with its own picker). */
  loadUploadComponent() {
    this.openGallery(); // pick → Crop & Save → upload
  }

  setAsProfilePicture(file: any) {
    if (this.workingId) return;
    Swal.fire({
      title: 'Set as profile picture?',
      text: 'This photo will be shown on your profile and in search results.',
      icon: 'question',
      showCancelButton: true,
      confirmButtonText: 'Yes, use this photo',
      cancelButtonText: 'Cancel',
      reverseButtons: true,
    }).then((result) => {
      if (!result.isConfirmed) return;
      this.workingId = file.id;
      const updateData = {
        // same value the old page stored: the last path segment of the file name
        data: { user_profile_image: String(file.file_name).split('/').pop() },
        whereConditions: { user_id: this.app.authStatus.profile_id },
      };
      this.api.updatedata('user_info', updateData).subscribe({
        next: (res: any) => {
          this.workingId = null;
          if (res.success) {
            this.profileimg = String(file.file_name).split('/').pop();
            this.rebuild(false); // the new profile picture moves to frame 1 and the stage
            Swal.fire('Done', 'Your profile picture has been updated.', 'success');
          } else {
            Swal.fire('Error', res.message || 'Could not update your profile picture.', 'error');
          }
        },
        error: () => {
          this.workingId = null;
          Swal.fire('Error', 'Could not update your profile picture. Please try again.', 'error');
        },
      });
    });
  }

  deletePhoto(file: any) {
    if (this.workingId) return;
    Swal.fire({
      title: 'Delete this photo?',
      text: this.isPrimary(file)
        ? "This is your current profile picture. You won't be able to undo this."
        : "You won't be able to undo this.",
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'Yes, delete it',
      cancelButtonText: 'Cancel',
      reverseButtons: true,
    }).then((result) => {
      if (!result.isConfirmed) return;
      this.workingId = file.id;
      this.api.deletedata('user_profile_images', { whereConditions: { id: file.id } }).subscribe({
        next: (res: any) => {
          this.workingId = null;
          if (res.success) {
            this.uploadedFile = this.uploadedFile.filter((f) => f.id !== file.id);
            this.previous = null;
            this.rebuild(true);
            Swal.fire('Deleted', 'Your photo has been deleted.', 'success');
          } else {
            Swal.fire('Error', res.message || 'Could not delete the photo.', 'error');
          }
        },
        error: () => {
          this.workingId = null;
          Swal.fire('Error', 'Could not delete the photo. Please try again.', 'error');
        },
      });
    });
  }

  openViewer(file: any) {
    this.viewer = file;
  }
  @HostListener('document:keydown.escape')
  closeViewer() {
    this.viewer = null;
  }
}
