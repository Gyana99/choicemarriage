import { Component, Input, OnInit } from '@angular/core';
import { NgbActiveModal } from '@ng-bootstrap/ng-bootstrap';
import * as moment from 'moment';
import { ApiParameterScript } from 'src/app/script/api-parameter';
import { AdminAlertService } from 'src/app/services/admin-alert.service';
import { ApiService } from 'src/app/services/api.service';
import { AppService } from 'src/app/services/app.service';

type PhotoAction = 'approve' | 'reject' | 'setProfile' | 'delete';

interface PhotoRow {
  id: number;
  file: string;
  src: string;
  status: string;
  statusLabel: string;
  uploadedAt: string;
  isProfile: boolean;
}

/**
 * Photo review modal (member profile page and Approvals → Profile Images).
 * Each button only shows when the action is possible for that photo; the server checks it again
 * and refuses a photo that was already processed. The opener reloads when the modal closes.
 */
@Component({
  selector: 'app-image-view-operation',
  templateUrl: './image-view-operation.component.html',
  styleUrls: ['./image-view-operation.component.scss'],
})
export class ImageViewOperationComponent implements OnInit {
  @Input() user_id: string;
  photos: PhotoRow[] = [];
  loading = true;
  loadError = '';
  memberName = '';
  filter: 'all' | 'pending' | 'approved' | 'reject' = 'all';
  /** Changes made while the modal was open (the opener refreshes when > 0). */
  changes = 0;
  busyId: number | null = null;
  private profileFile = '';

  readonly filters: { key: 'all' | 'pending' | 'approved' | 'reject'; label: string }[] = [
    { key: 'all', label: 'All' },
    { key: 'pending', label: 'Pending' },
    { key: 'approved', label: 'Approved' },
    { key: 'reject', label: 'Rejected' },
  ];

  constructor(
    public modal: NgbActiveModal,
    private ApiParameterScript: ApiParameterScript,
    private appservices: AppService,
    private api: ApiService,
    private alert: AdminAlertService
  ) {}

  ngOnInit() {
    this.load();
  }

  get visible(): PhotoRow[] {
    return this.filter === 'all' ? this.photos : this.photos.filter((p) => p.status === this.filter);
  }

  countOf(key: string): number {
    return key === 'all' ? this.photos.length : this.photos.filter((p) => p.status === key).length;
  }

  load(): void {
    this.loading = true;
    this.loadError = '';
    this.ApiParameterScript.fetchdata('user_info', {
      projection: ['user_profile_image', 'user_fname', 'user_lname'],
      whereConditions: { user_id: this.user_id },
    }).subscribe((res: any) => {
      const m = res?.data?.[0];
      this.profileFile = m?.user_profile_image || '';
      this.memberName = [m?.user_fname, m?.user_lname].filter(Boolean).join(' ');
      this.photos.forEach((p) => (p.isProfile = p.file === this.profileFile));
    });
    this.ApiParameterScript.fetchdata('user_profile_images', {
      projection: ['*'],
      whereConditions: { user_ID: this.user_id },
    }).subscribe({
      next: (res: any) => {
        this.loading = false;
        if (!res?.success) {
          this.loadError = this.alert.messageOf(res, 'The photos could not be loaded.');
          return;
        }
        const base = `${this.appservices.getFilePath()}storage/`;
        this.photos = (res.data || [])
          .map((p: any) => {
            const status = String(p.status || 'pending').toLowerCase();
            const at = moment(p.created_At);
            return {
              id: Number(p.id),
              file: p.user_profile_images,
              src: base + p.user_profile_images,
              status,
              statusLabel: status === 'approved' ? 'Approved' : status === 'reject' ? 'Rejected' : status === 'pending' ? 'Pending' : status,
              uploadedAt: at.isValid() ? at.format('DD MMM YYYY, hh:mm A') : '',
              isProfile: p.user_profile_images === this.profileFile,
            };
          })
          .sort((a: PhotoRow, b: PhotoRow) => b.id - a.id);
      },
      error: (err) => {
        this.loading = false;
        this.loadError = this.alert.messageOf(err, 'The photos could not be loaded.');
      },
    });
  }

  async act(photo: PhotoRow, action: PhotoAction): Promise<void> {
    if (this.busyId !== null) return;
    const who = this.memberName ? `${this.memberName} (${this.user_id})` : this.user_id;
    const text: Record<PhotoAction, { title: string; text: string; confirm: string; danger?: boolean }> = {
      approve: { title: 'Approve this photo?', text: `The photo becomes visible on the profile of ${who}.`, confirm: 'Approve' },
      reject: { title: 'Reject this photo?', text: `The photo of ${who} is hidden from other members.`, confirm: 'Reject', danger: true },
      setProfile: { title: 'Use as profile photo?', text: `This photo becomes the main profile photo of ${who}.`, confirm: 'Set as profile photo' },
      delete: { title: 'Delete this photo?', text: `The photo of ${who} is removed permanently. This cannot be undone.`, confirm: 'Delete', danger: true },
    };
    const t = text[action];
    this.busyId = photo.id;
    const res = await this.alert.confirmAction({
      title: t.title,
      text: t.text,
      confirmText: t.confirm,
      danger: t.danger,
      action: () => this.api.reviewPhoto(photo.id, action),
      successTitle: false,
    });
    this.busyId = null;
    if (res) {
      this.changes++;
      this.load();
    }
  }

  close(): void {
    this.modal.close(this.changes);
  }

  onImageError(e: Event): void {
    const img = e.target as HTMLImageElement;
    if (img && !img.dataset['fallback']) {
      img.dataset['fallback'] = '1';
      img.src = 'assets/images/default-avatar.svg';
    }
  }
}
