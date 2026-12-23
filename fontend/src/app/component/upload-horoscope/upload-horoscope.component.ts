import { Component } from '@angular/core';
import { PbDocUploadConfig } from 'src/app/shared/pb-upload/pb-doc-upload.component';

@Component({
  selector: 'app-upload-horoscope',
  templateUrl: './upload-horoscope.component.html',
  styleUrls: ['./upload-horoscope.component.scss'],
})
export class UploadHoroscopeComponent {
  readonly config: PbDocUploadConfig = {
    table: 'use_horoscope_upload',
    endpoint: 'horoscopeUplode',
    folder: 'horoscope',
    docLabel: 'horoscope',
    title: 'Upload Horoscope',
    lead: 'Share a clear photo of your horoscope (kundali) so families can review it. Our team checks every upload.',
    icon: 'fa-solid fa-moon',
    next: { route: '/v1/upload_payment_slip', label: 'Next: Income Proof' },
    tips: [
      'Upload a photo or scan of the full horoscope page.',
      'Make sure the writing is sharp and the whole page is visible.',
      'JPG, PNG or GIF images, or PDF files, smaller than 3 MB are accepted.',
    ],
  };
}
