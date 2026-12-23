import { ImgFallbackModule } from '../../../shared/img-fallback/img-fallback.module';
import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { VerificationStatusComponent } from './verification-status.component';

@NgModule({
  declarations: [VerificationStatusComponent],
  imports: [
    ImgFallbackModule,CommonModule],
  exports: [VerificationStatusComponent],
})
export class VerificationStatusModule {}
