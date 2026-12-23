import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { BrandingService } from './branding.service';

/**
 * Logos of the admin panel (side nav, top bar, sign-in page).
 * Kept for the existing templates; the values come from Website Branding (BrandingService).
 */
@Injectable({ providedIn: 'root' })
export class LogoService {
  readonly fallbackLogo: string;
  /** Expanded side bar / top bar logo. */
  readonly logoUrl$: Observable<string>;
  /** Collapsed side bar logo. */
  readonly collapsedLogoUrl$: Observable<string>;
  /** Sign-in page logo. */
  readonly loginLogoUrl$: Observable<string>;
  /** Website name. */
  readonly name$: Observable<string>;

  constructor(private branding: BrandingService) {
    this.fallbackLogo = branding.fallbackLogo;
    this.logoUrl$ = branding.adminLogo$;
    this.collapsedLogoUrl$ = branding.collapsedLogo$;
    this.loginLogoUrl$ = branding.loginLogo$;
    this.name$ = branding.name$;
  }

  /** (error) handler for logo images. */
  useFallback(event: Event): void {
    this.branding.useFallback(event);
  }
}
