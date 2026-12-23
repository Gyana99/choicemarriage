import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { ImgFallbackModule } from '../img-fallback/img-fallback.module';
import { PbMemberCardComponent } from './pb-member-card.component';
import { PbActivityPageComponent } from './pb-activity-page.component';
import { PbProfileTileComponent } from './pb-profile-tile.component';

/** Activity / interaction list building blocks: <pb-activity-page> frame, <pb-member-card> and the vertical <pb-profile-tile>. */
@NgModule({
  declarations: [PbMemberCardComponent, PbActivityPageComponent, PbProfileTileComponent],
  imports: [CommonModule, RouterModule, ImgFallbackModule],
  exports: [PbMemberCardComponent, PbActivityPageComponent, PbProfileTileComponent],
})
export class PbActivityModule {}
