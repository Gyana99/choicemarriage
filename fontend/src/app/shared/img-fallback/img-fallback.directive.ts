import { Directive, ElementRef, HostListener, Input, OnChanges, OnInit, Renderer2, SecurityContext } from '@angular/core';
import { DomSanitizer } from '@angular/platform-browser';

export type ImgFallbackKind = 'profile' | 'story' | 'banner' | 'image';

const FALLBACKS: Record<string, string> = {
  male: 'assets/img/avatars/avatar-male.svg',
  female: 'assets/img/avatars/avatar-female.svg',
  neutral: 'assets/img/avatars/avatar-neutral.svg',
  story: 'assets/img/placeholders/story.svg',
  banner: 'assets/img/placeholders/banner.svg',
  image: 'assets/img/placeholders/image.svg',
};

/**
 * Default male / female profile pictures chosen in Admin → Website Branding (BrandingService).
 * Empty = the bundled avatars above.
 */
let customProfile: { male: string; female: string } = { male: '', female: '' };
export function setProfileFallbacks(male: string, female: string): void {
  customProfile = { male: male || '', female: female || '' };
}
/** Default profile picture for a gender (Website Branding image, else the bundled avatar). */
export function defaultProfileImage(gender: 'male' | 'female'): string {
  return customProfile[gender] || FALLBACKS[gender];
}

/** Images managed by a directive instance (clones made by carousels etc. are not in here). */
const MANAGED = new WeakSet<HTMLImageElement>();

/** Last resort if even the local placeholder fails (inline, so it can never 404). */
const INLINE_FALLBACK =
  'data:image/svg+xml;charset=utf-8,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 3"><rect width="4" height="3" fill="#f1f1f1"/></svg>'
  );

/**
 * Site-wide broken / missing image handling. Matches every <img> (opt out with `pbNoFallback`),
 * so templates need no changes to be protected.
 *
 * - Owns `src`: null, undefined, '' and URLs ending in "/undefined", "/null" or a bare folder "/"
 *   go straight to the placeholder — no wasted request, no broken-image icon.
 * - On a load error it swaps once to a context placeholder:
 *     pbFallback="profile" (+ [pbGender]) → male / female / neutral avatar
 *     pbFallback="story" | "banner" | "image" (default)
 * - If the placeholder itself fails, an inline SVG is used and it stops (no error loops).
 * - Values are sanitized exactly like Angular's own [src] binding (SafeUrl supported).
 */
@Directive({
  // eslint-disable-next-line @angular-eslint/directive-selector
  selector: 'img:not([pbNoFallback])',
})
export class ImgFallbackDirective implements OnChanges, OnInit {
  @Input() src: any;
  @Input() pbFallback: ImgFallbackKind | '' = '';
  @Input() pbGender: string | null | undefined;

  private stage: 0 | 1 | 2 = 0; // 0 = original, 1 = placeholder, 2 = inline last resort

  constructor(private el: ElementRef<HTMLImageElement>, private r: Renderer2, private sanitizer: DomSanitizer) {}

  ngOnInit(): void {
    MANAGED.add(this.el.nativeElement);
    // Static `src="..."` with no binding still arrives through the input; nothing set at all → placeholder.
    if (this.src === undefined && !this.el.nativeElement.getAttribute('src')) this.useFallback();
  }

  ngOnChanges(): void {
    this.stage = 0;
    const url = this.clean(this.src);
    if (url) this.r.setAttribute(this.el.nativeElement, 'src', url);
    else this.useFallback();
  }

  @HostListener('error')
  onError(): void {
    if (this.stage === 0) this.useFallback();
    else if (this.stage === 1) {
      this.stage = 2;
      this.r.setAttribute(this.el.nativeElement, 'src', INLINE_FALLBACK);
    }
  }

  private useFallback(): void {
    this.stage = 1;
    const img = this.el.nativeElement;
    this.r.setAttribute(img, 'src', this.fallbackUrl());
    this.r.addClass(img, 'pb-img-fallback');
  }

  private fallbackUrl(): string {
    const kind = this.pbFallback || 'image';
    if (kind !== 'profile') return FALLBACKS[kind] || FALLBACKS['image'];
    const g = String(this.pbGender || '').trim().toLowerCase();
    if (g === 'male' || g === 'm' || g === 'groom') return customProfile.male || FALLBACKS['male'];
    if (g === 'female' || g === 'f' || g === 'bride') return customProfile.female || FALLBACKS['female'];
    return FALLBACKS['neutral'];
  }

  /** Returns a usable URL or '' when the value is missing / obviously incomplete. */
  private clean(value: any): string {
    if (value === null || value === undefined) return '';
    const url = typeof value === 'string' ? value : this.sanitizer.sanitize(SecurityContext.URL, value) || '';
    const trimmed = url.trim();
    if (!trimmed) return '';
    if (/(^|\/)(undefined|null|NaN)$/i.test(trimmed)) return '';
    if (/^https?:\/\/[^?#]*\/$/i.test(trimmed)) return ''; // base folder with no file name
    return typeof value === 'string' ? this.sanitizer.sanitize(SecurityContext.URL, trimmed) || '' : trimmed;
  }
}

let globalInstalled = false;

/**
 * Safety net for <img> elements Angular never sees: slides cloned by owl-carousel,
 * CMS HTML rendered with [innerHTML], third-party widgets. One capture-phase listener.
 * Uses the element's `pbfallback` attribute when present (clones copy it), otherwise a
 * generic placeholder; a second failure switches to the inline SVG and stops.
 */
export function installGlobalImgFallback(doc: Document): void {
  if (globalInstalled || !doc) return;
  globalInstalled = true;
  doc.addEventListener(
    'error',
    (event: Event) => {
      const img = event.target as HTMLImageElement;
      if (!img || img.tagName !== 'IMG' || MANAGED.has(img) || img.hasAttribute('pbnofallback')) return;
      const tries = Number(img.getAttribute('data-pb-fb') || '0');
      if (tries >= 2) return;
      img.setAttribute('data-pb-fb', String(tries + 1));
      if (tries === 0) {
        const kind = (img.getAttribute('pbfallback') || 'image').toLowerCase();
        img.classList.add('pb-img-fallback');
        img.src = kind === 'profile' ? FALLBACKS['neutral'] : FALLBACKS[kind] || FALLBACKS['image'];
      } else {
        img.src = INLINE_FALLBACK;
      }
    },
    true
  );
}
