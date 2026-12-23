import { NgModule, Pipe, PipeTransform } from '@angular/core';
import { BrandingService } from '../services/branding.service';

/**
 * Fills "{brand}" and "{tagline}" from Website Branding:  {{ 'About {brand}' | brand }}
 * Impure so text follows a branding change without a reload (a string replace: cheap).
 */
@Pipe({ name: 'brand', pure: false })
export class BrandPipe implements PipeTransform {
  constructor(private branding: BrandingService) {}

  transform(text: string | null | undefined): string {
    return this.branding.format(text ?? '{brand}');
  }
}

@NgModule({ declarations: [BrandPipe], exports: [BrandPipe] })
export class BrandPipeModule {}
