import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { OverlayModule } from '@angular/cdk/overlay';
import { PbSelectComponent } from './pb-select.component';
import { PbNativeSelectDirective } from './pb-native-select.directive';
import { PbPrimeOverlayDirective } from './pb-prime-overlay.directive';
import { PbTimePickerComponent } from './pb-time-picker.component';

/**
 * Themed dropdowns for the whole site. Importing this module into a feature module:
 *  - provides <pb-select> and <pb-time-picker>;
 *  - upgrades every native single <select> in that module's templates (PbNativeSelectDirective);
 *  - attaches PrimeNG dropdown/multiselect panels to <body> (PbPrimeOverlayDirective).
 */
@NgModule({
  declarations: [PbSelectComponent, PbNativeSelectDirective, PbPrimeOverlayDirective, PbTimePickerComponent],
  imports: [CommonModule, FormsModule, OverlayModule],
  exports: [PbSelectComponent, PbNativeSelectDirective, PbPrimeOverlayDirective, PbTimePickerComponent],
})
export class PbSelectModule {}
