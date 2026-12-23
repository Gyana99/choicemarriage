import { Component } from '@angular/core';
import { PbDocUploadConfig } from 'src/app/shared/pb-upload/pb-doc-upload.component';

@Component({
  selector: 'app-upload-id-proof',
  templateUrl: './upload-id-proof.component.html',
  styleUrls: ['./upload-id-proof.component.scss'],
})
export class UploadIdProofComponent {
  readonly config: PbDocUploadConfig = {
    table: 'use_id_upload',
    endpoint: 'idProofUplode',
    folder: 'idproof',
    docLabel: 'ID proof',
    title: 'Identity Verification',
    lead: 'Upload a government-issued photo ID. It is only used by our team to verify your profile.',
    icon: 'fa-solid fa-shield-halved',
    sensitive: true,
    next: { route: '/v1/upload-horoscope', label: 'Next: Horoscope' },
    tips: [
      'Use a valid government photo ID with your name clearly visible.',
      'You may cover all but the last 4 digits of your ID number.',
      'Take the photo in good light, without glare or cropped edges.',
      'JPG, PNG or GIF images, or PDF files, smaller than 3 MB are accepted.',
    ],
  };
}
