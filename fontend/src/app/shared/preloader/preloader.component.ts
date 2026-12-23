import { DOCUMENT } from '@angular/common';
import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  ElementRef,
  Inject,
  Input,
  NgZone,
  OnDestroy,
  OnInit,
  ViewChild,
} from '@angular/core';
import { Subscription } from 'rxjs';
import { PageLoadingService, PbLoadError, PbLoadPhase, PbLoadState, PB_LOADER_TIMING } from 'src/app/services/page-loading.service';

/** Messages shown in turn (one every 3.5 s; the timing lives in the shared CSS). */
export const PB_LOADER_MESSAGES = [
  'Every love story begins with a connection...',
  'Finding your perfect life partner...',
  'Two hearts, one beautiful journey...',
  'Your forever begins here...',
  'Bringing hearts and families together...',
  'A beautiful relationship is worth waiting for...',
];

/** The boot copy of the preloader in index.html (see its inline script). */
interface BootLoader {
  el: HTMLElement;
  t0: number;
  stop: () => void;
}

const FADE_MS = 500;

/**
 * Full-screen page preloader: two hearts joining, two rings linking, rose petals and glowing hearts.
 * It follows {@link PageLoadingService}: it appears only when essential requests are still pending after
 * 0.4 s, says so after 10 s, offers Retry on failure, offline or after 30 s, and fades out when ready.
 * CSS and inline SVG only; animations stop under prefers-reduced-motion.
 *
 *   <pb-preloader></pb-preloader>
 */
@Component({
  selector: 'pb-preloader',
  templateUrl: './preloader.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PreloaderComponent implements OnInit, OnDestroy {
  @Input() messages: string[] = PB_LOADER_MESSAGES;

  readonly heart =
    'M16 29s-13-8.2-13-17.1C3 6.4 7.1 3 11.2 3c2.6 0 4 1.3 4.8 2.6C16.8 4.3 18.2 3 20.8 3 24.9 3 29 6.4 29 11.9 29 20.8 16 29 16 29z';
  readonly petals = [
    { gold: false, style: '--x:6%;--s:1.1;--d:15s;--w:-2s;--dx:70px' },
    { gold: true, style: '--x:20%;--s:.8;--d:12s;--w:-7s;--dx:-40px;--r:-380deg' },
    { gold: false, style: '--x:34%;--s:.95;--d:17s;--w:-11s;--dx:50px' },
    { gold: true, style: '--x:52%;--s:1.2;--d:14s;--w:-4s;--dx:-60px;--r:-460deg' },
    { gold: false, style: '--x:68%;--s:.85;--d:13s;--w:-9s;--dx:40px' },
    { gold: true, style: '--x:82%;--s:1;--d:16s;--w:-1s;--dx:-50px;--r:-400deg' },
    { gold: false, style: '--x:93%;--s:.75;--d:12.5s;--w:-6s;--dx:-30px' },
  ];
  readonly glows = [
    '--x:12%;--s:1;--d:11s;--w:-3s;--dx:18px',
    '--x:28%;--s:.7;--d:13s;--w:-8s;--dx:-14px',
    '--x:46%;--s:1.2;--d:12s;--w:-5s;--dx:22px',
    '--x:63%;--s:.8;--d:14s;--w:-10s;--dx:-18px',
    '--x:78%;--s:1.1;--d:10.5s;--w:-1s;--dx:16px',
    '--x:90%;--s:.7;--d:12.5s;--w:-6.5s;--dx:-12px',
  ];

  rendered = false;
  leaving = false;
  phase: PbLoadPhase = 'idle';
  error: PbLoadError | null = null;
  /** Negative animation delay that keeps every animation in step with when this loading cycle began. */
  offset = '0ms';

  @ViewChild('retryBtn') private retryBtn?: ElementRef<HTMLButtonElement>;
  private sub?: Subscription;
  private timers: any[] = [];
  /** performance.now() at which the boot copy started animating (its phase is continued) */
  private bootT0: number | null = null;

  constructor(
    private loading: PageLoadingService,
    private cdr: ChangeDetectorRef,
    private zone: NgZone,
    @Inject(DOCUMENT) private doc: Document
  ) {}

  ngOnInit(): void {
    const boot = (this.doc.defaultView as any)?.__pbBootLoader as BootLoader | undefined;
    if (boot?.el?.isConnected) this.bootT0 = boot.t0;
    this.sub = this.loading.state.subscribe((s) => this.apply(s));
    if (boot?.el?.isConnected) this.takeOver(boot);
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
    this.timers.forEach((t) => clearTimeout(t));
    this.timers = [];
    // never leave the boot copy behind
    const boot = (this.doc.defaultView as any)?.__pbBootLoader as BootLoader | undefined;
    boot?.el?.remove();
  }

  retry(): void {
    this.loading.retry();
  }

  private apply(s: PbLoadState): void {
    const wasError = this.phase === 'error';
    this.phase = s.phase;
    this.error = s.error;
    if (s.visible) {
      this.clearTimers();
      if (!this.rendered || this.leaving) {
        const anchor = s.since === 0 && this.bootT0 !== null ? this.bootT0 : s.since;
        this.offset = `${Math.round(anchor - this.now())}ms`;
      }
      this.rendered = true;
      this.leaving = false;
      if (s.phase === 'error' && !wasError) this.later(() => this.retryBtn?.nativeElement.focus({ preventScroll: true }), 0);
    } else if (this.rendered && !this.leaving) {
      this.leaving = true;
      this.later(() => {
        this.rendered = false;
        this.leaving = false;
      }, FADE_MS);
    }
    this.cdr.markForCheck();
  }

  /**
   * The app has started: hand over from the boot copy in index.html. When this preloader is on screen it
   * looks the same and is already in step, so the boot copy just goes; otherwise it fades out (or goes at
   * once if it had not appeared yet).
   */
  private takeOver(boot: BootLoader): void {
    boot.stop();
    if (this.rendered) {
      boot.el.remove();
      return;
    }
    const shown = this.now() - boot.t0 >= PB_LOADER_TIMING.showAfter;
    if (!shown) {
      boot.el.remove();
      return;
    }
    boot.el.classList.add('is-leaving');
    this.zone.runOutsideAngular(() => this.timers.push(setTimeout(() => boot.el.remove(), FADE_MS)));
  }

  private later(fn: () => void, ms: number): void {
    this.zone.runOutsideAngular(() =>
      this.timers.push(
        setTimeout(() =>
          this.zone.run(() => {
            fn();
            this.cdr.markForCheck();
          }),
          ms
        )
      )
    );
  }

  private clearTimers(): void {
    this.timers.forEach((t) => clearTimeout(t));
    this.timers = [];
  }

  private now(): number {
    return typeof performance !== 'undefined' ? performance.now() : 0;
  }
}
