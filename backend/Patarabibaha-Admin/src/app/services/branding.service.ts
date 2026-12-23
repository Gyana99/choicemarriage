import { HttpClient, HttpEvent, HttpEventType } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { BehaviorSubject, Observable, of } from 'rxjs';
import { catchError, distinctUntilChanged, map, shareReplay, tap } from 'rxjs/operators';
import { environment } from 'src/environments/environment';

/** Public-safe branding (GET /api/public/branding). */
export interface PublicBranding {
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

const CACHE_KEY = 'pbBranding';
const FALLBACK_LOGO = 'assets/images/patarabibaha-logo.png';

/** Used before the first answer and whenever the API cannot be reached. */
export const DEFAULT_BRANDING: PublicBranding = {
  version: 0,
  general: {
    websiteName: 'Patarabibaha', shortName: 'Patarabibaha', tagline: 'Find Your Perfect Life Partner', websiteUrl: 'https://patarabibaha.com',
    companyName: 'Patarabibaha', copyrightText: 'All rights reserved.', supportEmail: '', contactNumber: '', whatsappNumber: '', officeAddress: '', description: '',
  },
  logos: {},
  watermark: { enabled: false },
  seo: { title: '', description: '', keywords: '', ogTitle: '', ogDescription: '', ogImage: '' },
  social: { facebook: '', instagram: '', youtube: '', linkedin: '', twitter: '' },
};

/**
 * Website branding for the admin panel: logos, names, browser title and favicon.
 *
 * Starts with the copy stored in localStorage (no logo flicker, no wait), refreshes it once from
 * the API in the background and keeps every component in step through `branding$`. The settings
 * page calls apply() after a save so the panel updates without a reload or a rebuild.
 */
@Injectable({ providedIn: 'root' })
export class BrandingService {
  private readonly api = environment.baseApiURL;
  private readonly state = new BehaviorSubject<PublicBranding>(this.readCache() || DEFAULT_BRANDING);
  private pageTitle = '';

  readonly branding$ = this.state.asObservable();
  readonly fallbackLogo = FALLBACK_LOGO;

  /** Logo of the expanded side bar / top bar. */
  readonly adminLogo$ = this.logo$((l) => l['admin'] || l['main']);
  /** Logo of the collapsed side bar. */
  readonly collapsedLogo$ = this.logo$((l) => l['adminCollapsed'] || l['admin'] || l['main']);
  /** Logo of the sign-in page. */
  readonly loginLogo$ = this.logo$((l) => l['login'] || l['main']);
  readonly name$ = this.branding$.pipe(map((b) => b.general.websiteName || DEFAULT_BRANDING.general.websiteName), distinctUntilChanged());

  constructor(private http: HttpClient, private title: Title) {
    this.applyDocument(this.state.value);
  }

  get snapshot(): PublicBranding {
    return this.state.value;
  }

  /** APP_INITIALIZER: never blocks the start; refreshes in the background. */
  init(): Promise<void> {
    this.refresh().subscribe();
    return Promise.resolve();
  }

  /** Fetch the public branding; keeps the current copy when the API fails. */
  refresh(): Observable<PublicBranding> {
    return this.http.get<any>(`${this.api}api/public/branding`).pipe(
      map((r) => this.normalise(r?.data)),
      tap((b) => this.apply(b)),
      catchError(() => of(this.state.value))
    );
  }

  /** Publish new branding to every component (after a save on the settings page). */
  apply(b: PublicBranding): void {
    const next = this.normalise(b);
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify(next));
    } catch (e) {
      /* storage full / disabled: keep it in memory */
    }
    this.state.next(next);
    this.applyDocument(next);
  }

  /** URL of a stored image path ("branding/x.png"); '' when not set. Versioned so a change is never served stale. */
  url(path: string | null | undefined, version = this.state.value.version): string {
    if (!path) return '';
    if (/^(https?:|data:|assets\/)/i.test(path)) return path;
    return `${environment.filePath}storage/${path}${version ? `?v=${version}` : ''}`;
  }

  /** (error) handler for logo images. */
  useFallback(event: Event): void {
    const img = event.target as HTMLImageElement;
    if (!img.src.endsWith(FALLBACK_LOGO)) img.src = FALLBACK_LOGO;
  }

  /** Browser title "<page> | <website name> Admin". */
  setPageTitle(page: string): void {
    this.pageTitle = page || '';
    this.applyDocument(this.state.value);
  }

  // ------------------------------------------------------------------------- admin API

  getAdmin(): Observable<any> {
    return this.http.get<any>(`${this.api}api/admin/branding`);
  }

  save(settings: any): Observable<any> {
    return this.http.put<any>(`${this.api}api/admin/branding`, { settings });
  }

  reset(section = ''): Observable<any> {
    return this.http.post<any>(`${this.api}api/admin/branding/reset`, { section });
  }

  /** Multipart upload with progress events. */
  upload(slot: string, file: Blob, name: string): Observable<HttpEvent<any>> {
    const form = new FormData();
    form.append('slot', slot);
    form.append('file', file, name);
    return this.http.post<any>(`${this.api}api/admin/branding/upload`, form, { reportProgress: true, observe: 'events' });
  }

  previewWatermark(watermark: any): Observable<string> {
    return this.http.post<any>(`${this.api}api/admin/branding/preview-watermark`, { watermark }).pipe(map((r) => r?.data?.image || ''));
  }

  previewPdf(body: any): Observable<Blob> {
    return this.http.post(`${this.api}api/admin/branding/preview-pdf`, body, { responseType: 'blob' });
  }

  previewEmail(settings: any): Observable<string> {
    return this.http.post<any>(`${this.api}api/admin/branding/test-email`, { previewOnly: true, settings }).pipe(map((r) => r?.data?.html || ''));
  }

  sendTestEmail(to: string, settings: any): Observable<any> {
    return this.http.post<any>(`${this.api}api/admin/branding/test-email`, { to, settings });
  }

  regenerateWatermarks(force = false): Observable<any> {
    return this.http.post<any>(`${this.api}api/admin/branding/regenerate-watermarks`, { force });
  }

  watermarkStatus(): Observable<any> {
    return this.http.get<any>(`${this.api}api/admin/branding/regenerate-watermarks`);
  }

  static isUploadDone(e: HttpEvent<any>): boolean {
    return e.type === HttpEventType.Response;
  }

  // ------------------------------------------------------------------------- internals

  private logo$(pick: (logos: { [slot: string]: string }) => string): Observable<string> {
    return this.branding$.pipe(
      map((b) => this.url(pick(b.logos || {}), b.version) || FALLBACK_LOGO),
      distinctUntilChanged(),
      shareReplay({ bufferSize: 1, refCount: false })
    );
  }

  private normalise(b: any): PublicBranding {
    const d = DEFAULT_BRANDING;
    if (!b || typeof b !== 'object') return this.state ? this.state.value : d;
    return {
      version: Number(b.version) || 0,
      general: { ...d.general, ...(b.general || {}) },
      logos: { ...(b.logos || {}) },
      watermark: { ...d.watermark, ...(b.watermark || {}) },
      seo: { ...d.seo, ...(b.seo || {}) },
      social: { ...d.social, ...(b.social || {}) },
    };
  }

  private readCache(): PublicBranding | null {
    try {
      const raw = localStorage.getItem(CACHE_KEY);
      return raw ? this.normalise(JSON.parse(raw)) : null;
    } catch (e) {
      return null;
    }
  }

  private applyDocument(b: PublicBranding): void {
    const name = b.general.websiteName || DEFAULT_BRANDING.general.websiteName;
    this.title.setTitle(this.pageTitle ? `${this.pageTitle} | ${name} Admin` : `${name} Admin Panel`);
    const fav = b.logos['favicon'];
    if (fav) {
      let link = document.querySelector<HTMLLinkElement>('link[rel~="icon"]');
      if (!link) {
        link = document.createElement('link');
        link.rel = 'icon';
        document.head.appendChild(link);
      }
      const href = this.url(fav, b.version);
      if (link.href !== href) {
        link.removeAttribute('type');
        link.href = href;
      }
    }
  }
}
