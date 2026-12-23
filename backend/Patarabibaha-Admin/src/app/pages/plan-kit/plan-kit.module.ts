import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { PlanPreviewComponent } from './plan-preview.component';

/** The website-style membership card, shared by the plan pages and Add to Paid / Upgrade. */
@NgModule({
  declarations: [PlanPreviewComponent],
  imports: [CommonModule],
  exports: [PlanPreviewComponent],
})
export class PlanKitModule {}
