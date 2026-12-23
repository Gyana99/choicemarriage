import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { PbSearchPageComponent } from './pb-search-page.component';
import { PbMultiCheckComponent } from './pb-multi-check.component';
import { PbMatchSearchFormComponent } from './pb-match-search-form.component';
import { OverlayModule } from '@angular/cdk/overlay';
import { PbSelectModule } from '../pb-select/pb-select.module';
import { PbActivityModule } from '../pb-activity/pb-activity.module';
import { PbMultiSelectComponent } from './pb-multi-select.component';
import { PbAdvancedSearchComponent } from './pb-advanced-search.component';

/**
 * Search pages: <pb-search-page> frame + tabs, <pb-match-search-form> (Quick), <pb-advanced-search>
 * (Advanced, in-app results), <pb-multi-check> and <pb-multi-select>.
 */
@NgModule({
  declarations: [PbSearchPageComponent, PbMultiCheckComponent, PbMatchSearchFormComponent, PbMultiSelectComponent, PbAdvancedSearchComponent],
  imports: [CommonModule, FormsModule, RouterModule, OverlayModule, PbSelectModule, PbActivityModule],
  exports: [PbSearchPageComponent, PbMultiCheckComponent, PbMatchSearchFormComponent, PbMultiSelectComponent, PbAdvancedSearchComponent],
})
export class PbSearchModule {}
