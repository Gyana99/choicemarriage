import { DOCUMENT } from '@angular/common';
import { Inject, Injectable } from '@angular/core';
import { Meta } from '@angular/platform-browser';
import { BehaviorSubject, Observable } from 'rxjs';
import { distinctUntilChanged, map } from 'rxjs/operators';
import { environment } from 'src/environments/environment';
import { setProfileFallbacks } from '../shared/img-fallback/img-fallback.directive';

/** Public-safe website branding (GET /api/public/branding, also inside GET /setting). */
export interface Branding {
  version: number;
  general: {
    websiteName: string; shortName: string; tagline: string; websiteUrl: string; companyName: string; copyrightText: string;
    supportEmail: string; contactNumber: string; whatsappNumber: string; officeAddress: string; description: string;
  };
  logos: { [slot: string]: string };
  watermark: { enabled: boolean };
  seo: { title: string; description: string; keywords: string; ogTitle: string; ogDescription: string; ogImage: string };
  social: { facebook: string; instagram: string; youtube: string; linkedin: string; twitter: string };
}

/** Bundled brand mark, shown when no logo is set or its file cannot be loaded. */
export const FALLBACK_LOGO = 'assets/img/brand/patarabibaha-logo.png';

/** Safe defaults: used before the first answer and whenever the API is not reachable. */
export const DEFAULT_BRANDING: Branding = {
  version: 0,
  general: {
    websiteName: 'Patarabibaha', shortName: 'Patarabibaha', tagline: 'Find Your Perfect Life Partner', websiteUrl: 'https://patarabibaha.com',
    companyName: 'Patarabibaha', copyrightText: 'All rights reserved.', supportEmail: '', contactNumber: '', whatsappNumber: '', officeAddress: '',
    description: 'A trusted matrimony platform. Create your profile, search compatible brides and grooms, and connect with your life partner.',
  },
  logos: {},
  watermark: { enabled: false },
  seo: { title: '', description: '', keywords: '', ogTitle: '', ogDescription: '', ogImage: '' },
  social: { facebook: '', instagram: '', youtube: '', linkedin: '', twitter: '' },
};

/**
 * Website branding for every page: names, logos, contact details, social links, default profile
 * images, browser title, favicon and default SEO tags.
 *
 * No extra request: the branding arrives inside the start-up settings (GET /setting), which the app
 * already caches in localStorage and refreshes in the background (AppInitializationServiceService).
 * So the stored copy is shown at once (no logo flicker), and a change saved in the admin panel
 * reaches visitors with the next settings refresh — no Angular rebuild.
 */
@Injectable({ providedIn: 'root' })
export class BrandingService {
  private readonly state: BehaviorSubject<Branding>;
  readonly branding$: Observable<Branding>;
  readonly name$: Observable<string>;

  constructor(private meta: Meta, @Inject(DOCUMENT) private doc: Document) {
    this.state = new BehaviorSubject<Branding>(this.fromStoredConfig() || DEFAULT_BRANDING);
    this.branding$ = this.state.asObservable();
    this.name$ = this.branding$.pipe(map((b) => b.general.websiteName), distinctUntilChanged());
    this.applyDocument(this.state.value);
  }

  get snapshot(): Branding {
    return this.state.value;
  }

  get name(): string {
    return this.state.value.general.websiteName || DEFAULT_BRANDING.general.websiteName;
  }

  /** Take the branding block of fresh start-up settings (GET /setting). */
  applyConfig(config: any): void {
    if (config && config.branding) this.apply(config.branding, config);
  }

  apply(raw: any, config?: any): void {
    const next = this.normalise(raw, config);
    if (next.version === this.state.value.version && JSON.stringify(next) === JSON.stringify(this.state.value)) return;
    this.state.next(next);
    this.applyDocument(next);
  }

  /** URL of a stored image path ("branding/x.png", "logo_image/y.png"); '' when empty. */
  url(path: string | null | undefined, version = this.state.value.version): string {
    if (!path) return '';
    if (/^(https?:|data:|assets\/)/i.test(path)) return path;
    return `${environment.filePath}${path}${version ? `?v=${version}` : ''}`;
  }

  /** Logo for a place on the site, with sensible fallbacks; never ''. */
  logo(slot: 'main' | 'mobile' | 'footer' | 'login' | 'email' = 'main'): string {
    const l = this.state.value.logos || {};
    return this.url(l[slot] || l['main']) || FALLBACK_LOGO;
  }

  /** (error) handler for logo images. */
  useFallbackLogo(event: Event): void {
    const img = event.target as HTMLImageElement;
    if (!img.src.endsWith(FALLBACK_LOGO)) img.src = FALLBACK_LOGO;
  }

  /** "{brand}" / "{tagline}" in route titles and other copy. */
  format(text: string): string {
    const g = this.state.value.general;
    return String(text || '')
      .replace(/\{brand\}/g, g.websiteName || DEFAULT_BRANDING.general.websiteName)
      .replace(/\{tagline\}/g, g.tagline || DEFAULT_BRANDING.general.tagline);
  }

  /** Default page title (no route title). */
  defaultTitle(): string {
    const b = this.state.value;
    return b.seo.title || `${b.general.websiteName} – ${b.general.tagline}`;
  }

  /** Copyright line: "© 2026 Company. All rights reserved." */
  copyright(): string {
    const g = this.state.value.general;
    return `© ${new Date().getFullYear()} ${g.companyName || g.websiteName}. ${g.copyrightText || ''}`.trim();
  }

  /** WhatsApp chat link for the configured number, or ''. */
  whatsappLink(): string {
    const n = (this.state.value.general.whatsappNumber || '').replace(/[^0-9]/g, '');
    return n ? `https://wa.me/${n}` : '';
  }

  // ------------------------------------------------------------------------- internals

  private fromStoredConfig(): Branding | null {
    try {
      const raw = localStorage.getItem('AppConfig');
      const config = raw ? JSON.parse(raw) : null;
      return config && config.branding ? this.normalise(config.branding, config) : null;
    } catch (e) {
      return null;
    }
  }

  /**
   * Merge with defaults. Before the branding migration the older settings still hold the published
   * logo (logoList) and the contact / social links (socialMediaList), so those fill the gaps.
   */
  private normalise(b: any, config?: any): Branding {
    const d = DEFAULT_BRANDING;
    const src = b && typeof b === 'object' ? b : {};
    const out: Branding = {
      version: Number(src.version) || 0,
      general: { ...d.general, ...(src.general || {}) },
      logos: { ...(src.logos || {}) },
      watermark: { ...d.watermark, ...(src.watermark || {}) },
      seo: { ...d.seo, ...(src.seo || {}) },
      social: { ...d.social, ...(src.social || {}) },
    };
    const legacyLogo = config?.logoList?.image;
    if (!out.logos['main'] && legacyLogo) out.logos['main'] = `logo_image/${legacyLogo}`;
    const sm = config?.socialMediaList;
    if (sm && typeof sm === 'object') {
      out.general.contactNumber = out.general.contactNumber || sm.phone_no || '';
      out.general.whatsappNumber = out.general.whatsappNumber || sm.whatsapp_no || '';
      out.general.supportEmail = out.general.supportEmail || sm.gmail_id || '';
      out.social.facebook = out.social.facebook || sm.facebook_link || '';
      out.social.instagram = out.social.instagram || sm.insta_id || '';
      out.social.youtube = out.social.youtube || sm.youtub_link || '';
      out.social.linkedin = out.social.linkedin || sm.linkedin_link || '';
      out.social.twitter = out.social.twitter || sm.twitter_link || '';
    }
    return out;
  }

  private applyDocument(b: Branding): void {
    // Default profile pictures (used by the site-wide image fallback directive).
    setProfileFallbacks(this.url(b.logos['defaultMale'], b.version), this.url(b.logos['defaultFemale'], b.version));

    // Favicon
    if (b.logos['favicon']) {
      let link = this.doc.querySelector<HTMLLinkElement>('link[rel~="icon"]');
      if (!link) {
        link = this.doc.createElement('link');
        link.rel = 'icon';
        this.doc.head.appendChild(link);
      }
      const href = this.url(b.logos['favicon'], b.version);
      if (link.getAttribute('href') !== href) {
        link.removeAttribute('type');
        link.setAttribute('href', href);
      }
    }

    // Default SEO / social tags. Page titles come from the routes (BrandingTitleStrategy).
    const g = b.general;
    const description = b.seo.description || g.description;
    const ogTitle = b.seo.ogTitle || b.seo.title || `${g.websiteName} – ${g.tagline}`;
    const ogImage = this.url(b.seo.ogImage || b.logos['main'], 0);
    const tags: { [name: string]: string } = {
      description,
      keywords: b.seo.keywords,
      'application-name': g.websiteName,
    };
    for (const [name, content] of Object.entries(tags)) if (content) this.meta.updateTag({ name, content });
    const og: { [property: string]: string } = {
      'og:site_name': g.websiteName,
      'og:title': ogTitle,
      'og:description': b.seo.ogDescription || description,
      'og:image': ogImage && !ogImage.startsWith('assets/') ? ogImage : '',
      'og:url': g.websiteUrl,
    };
    for (const [property, content] of Object.entries(og)) if (content) this.meta.updateTag({ property, content });
  }
}
