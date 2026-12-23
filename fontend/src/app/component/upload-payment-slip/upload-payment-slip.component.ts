import { Component } from '@angular/core';
import { PbDocUploadConfig } from 'src/app/shared/pb-upload/pb-doc-upload.component';

@Component({
  selector: 'app-upload-payment-slip',
  templateUrl: './upload-payment-slip.component.html',
  styleUrls: ['./upload-payment-slip.component.scss'],
})
export class UploadPaymentSlipComponent {
  readonly config: PbDocUploadConfig = {
    table: 'use_payment_slip_upload',
    endpoint: 'paymentSlipUplode',
    folder: 'paymentslip',
    docLabel: 'payment slip',
    title: 'Upload Payment Slip',
    lead: 'Upload a clear photo of your payment slip. Our team reviews it before it is marked as verified.',
    icon: 'fa-solid fa-receipt',
    next: { route: '/v1/my-profile', label: 'Done: My Profile' },
    tips: [
      'Make sure the amount, date and reference number are readable.',
      'Upload the complete slip — no cropped corners.',
      'JPG, PNG or GIF images, or PDF files, smaller than 3 MB are accepted.',
    ],
  };
}
