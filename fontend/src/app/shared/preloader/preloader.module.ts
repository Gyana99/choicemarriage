import { BrandPipeModule } from '../../customPipe/brand.pipe';
import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { PreloaderComponent } from './preloader.component';

@NgModule({
  declarations: [PreloaderComponent],
  imports: [
    BrandPipeModule,CommonModule],
  exports: [PreloaderComponent],
})
export class PbPreloaderModule {}
