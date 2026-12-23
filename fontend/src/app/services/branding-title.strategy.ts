import { Injectable } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { RouterStateSnapshot, TitleStrategy } from '@angular/router';
import { BrandingService } from './branding.service';

/**
 * Page titles from the routes, with "{brand}" / "{tagline}" filled in from Website Branding.
 * Pages without a route title get the default SEO title. Titles update when the branding changes.
 */
@Injectable({ providedIn: 'root' })
export class BrandingTitleStrategy extends TitleStrategy {
  private raw: string | undefined;

  constructor(private title: Title, private branding: BrandingService) {
    super();
    this.branding.branding$.subscribe(() => this.apply());
  }

  override updateTitle(snapshot: RouterStateSnapshot): void {
    this.raw = this.buildTitle(snapshot);
    this.apply();
  }

  private apply(): void {
    this.title.setTitle(this.raw ? this.branding.format(this.raw) : this.branding.defaultTitle());
  }
}
