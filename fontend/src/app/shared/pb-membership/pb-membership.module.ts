import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { PbPlanCardComponent } from './pb-plan-card.component';
import { PbPlanSpecsComponent } from './pb-plan-specs.component';

/** Membership UI shared by Subscription Plans, Payment and My Plan (themes in membership-theme.ts). */
@NgModule({
  declarations: [PbPlanCardComponent, PbPlanSpecsComponent],
  imports: [CommonModule, RouterModule],
  exports: [PbPlanCardComponent, PbPlanSpecsComponent],
})
export class PbMembershipModule {}
