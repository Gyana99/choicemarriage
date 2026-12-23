import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { ImgFallbackModule } from '../img-fallback/img-fallback.module';
import { PbFileDropComponent } from './pb-file-drop.component';
import { PbDocUploadComponent } from './pb-doc-upload.component';

/** Upload building blocks: <pb-file-drop> (picker) and <pb-doc-upload> (document page body). */
@NgModule({
  declarations: [PbFileDropComponent, PbDocUploadComponent],
  imports: [CommonModule, RouterModule, ImgFallbackModule],
  exports: [PbFileDropComponent, PbDocUploadComponent],
})
export class PbUploadModule {}
