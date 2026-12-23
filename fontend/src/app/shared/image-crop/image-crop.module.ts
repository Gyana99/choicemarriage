import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ImageCropModalComponent } from './image-crop-modal.component';

/**
 * "Crop & Save" popup. Use ImageCropService (providedIn root) to open it; importing this
 * module is not required by callers, it only compiles the component.
 */
@NgModule({
  declarations: [ImageCropModalComponent],
  imports: [CommonModule],
  exports: [ImageCropModalComponent],
})
export class ImageCropModule {}
