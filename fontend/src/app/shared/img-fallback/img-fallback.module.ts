import { DOCUMENT } from '@angular/common';
import { Inject, NgModule } from '@angular/core';
import { ImgFallbackDirective, installGlobalImgFallback } from './img-fallback.directive';

/** Import into every feature module so all <img> elements get fallback handling. */
@NgModule({
  declarations: [ImgFallbackDirective],
  exports: [ImgFallbackDirective],
})
export class ImgFallbackModule {
  constructor(@Inject(DOCUMENT) doc: Document) {
    installGlobalImgFallback(doc); // idempotent
  }
}
