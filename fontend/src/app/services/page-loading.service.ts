import { DOCUMENT } from '@angular/common';
import { Inject, Injectable, NgZone, OnDestroy } from '@angular/core';
import { HttpContext, HttpContextToken, HttpErrorResponse } from '@angular/common/http';
import { BehaviorSubject, defer, Observable } from 'rxjs';
import { distinctUntilChanged, finalize, tap } from 'rxjs/operators';

/**
 * Marks a request as essential for the page in view: while one is pending the page preloader stays up,
 * and if one fails the preloader shows an error with a Retry button. Everything else (ads, images,
 * optional lists) is never tracked and loads on its own.
 *
 *   this.http.get(url, { context: essentialRequest() })
 */
export const PB_ESSENTIAL = new HttpContextToken<boolean>(() => false);
export function essentialRequest(context = new HttpContext()): HttpContext {
  return context.set(PB_ESSENTIAL, true);
}

/** Timings, in ms from the start of a loading cycle (the first cycle starts with the page itself). */
export const PB_LOADER_TIMING = {
  /** the loader appears only if the page is not ready by then (no flash on fast loads) */
  showAfter: 400,
  /** "Taking a little longer than expected..." */
  slowAfter: 10_000,
  /** give up waiting and offer Retry: the loader never stays up indefinitely */
  failAfter: 30_000,
};

export type PbLoadPhase = 'idle' | 'loading' | 'slow' | 'error';
export type PbLoadError = 'failed' | 'offline' | 'timeout';

export interface PbLoadState {
  phase: PbLoadPhase;
  /** whether a preloader should be on screen (loading phases only after `showAfter`) */
  visible: boolean;
  error: PbLoadError | null;
  /** performance.now() at which the current cycle started: preloaders keep their animations in step with it */
  since: number;
}

const IDLE: PbLoadState = { phase: 'idle', visible: false, error: null, since: 0 };

/**
 * Central page-loading state. Counts essential requests (the HTTP interceptor reports every request
 * marked with {@link PB_ESSENTIAL}; anything else can use {@link track}), handles concurrent requests,
 * and turns them into one state for the preloader: idle → loading → slow → error, with Retry.
 *
 * SSR-safe: the window is reached only through DOCUMENT, and only when it exists.
 */
@Injectable({ providedIn: 'root' })
export class PageLoadingService implements OnDestroy {
  private readonly state$ = new BehaviorSubject<PbLoadState>(IDLE);
  /** Current state; preloaders subscribe to it. */
  readonly state: Observable<PbLoadState> = this.state$.pipe(
    distinctUntilChanged((a, b) => a.phase === b.phase && a.visible === b.visible && a.error === b.error && a.since === b.since)
  );

  private readonly pending = new Map<number, string>();
  private seq = 0;
  private error: PbLoadError | null = null;
  private since = 0;
  private keepVisible = false;
  private timers: any[] = [];
  private readonly retryHandlers = new Set<() => void>();
  private readonly win: (Window & typeof globalThis) | null;
  private readonly onOffline = () => this.zone.run(() => this.pending.size && this.fail('offline'));
  private readonly onOnline = () => this.zone.run(() => this.error === 'offline' && this.retry());

  constructor(@Inject(DOCUMENT) doc: Document, private zone: NgZone) {
    this.win = doc?.defaultView ?? null;
    if (this.win) {
      this.zone.runOutsideAngular(() => {
        this.win!.addEventListener('offline', this.onOffline);
        this.win!.addEventListener('online', this.onOnline);
      });
    }
  }

  ngOnDestroy(): void {
    this.clearTimers();
    this.win?.removeEventListener('offline', this.onOffline);
    this.win?.removeEventListener('online', this.onOnline);
    this.state$.complete();
  }

  get snapshot(): PbLoadState {
    return this.state$.value;
  }

  /** Keeps the preloader up while `source` runs; an error in it shows the error state. */
  track<T>(source: Observable<T>, label = 'request'): Observable<T> {
    return defer(() => {
      const id = this.begin(label);
      let failed = false;
      return source.pipe(
        tap({
          error: (e: unknown) => {
            failed = true;
            this.fail(this.isOffline(e) ? 'offline' : 'failed');
          },
        }),
        finalize(() => this.end(id, !failed))
      );
    });
  }

  /**
   * Registers what Retry does for the page in view (re-issue its essential requests).
   * Returns the function that removes it; call it on destroy.
   */
  onRetry(handler: () => void): () => void {
    this.retryHandlers.add(handler);
    return () => this.retryHandlers.delete(handler);
  }

  /** Clears the error and runs the page's retry handlers (or reloads the page if it has none). */
  retry(): void {
    if (!this.retryHandlers.size) {
      this.win?.location.reload();
      return;
    }
    this.error = null;
    this.clearTimers();
    // the preloader is already on screen: it stays up through the retry instead of blinking out and back
    this.keepVisible = true;
    this.retryHandlers.forEach((h) => h());
    // a handler that had nothing to re-issue leaves no request pending: the page is ready
    if (!this.pending.size) this.keepVisible = false;
    this.emit();
  }

  // ---------------------------------------------------------------------------

  private begin(label: string): number {
    const id = ++this.seq;
    const wasIdle = this.pending.size === 0;
    this.pending.set(id, label);
    if (wasIdle && !this.error) {
      // While the boot preloader (index.html) is on screen the visitor has been waiting since the page
      // started loading: count from then. Otherwise count from now.
      this.since = this.bootLoaderShowing() ? 0 : this.now();
      this.schedule();
    }
    if (this.win && this.win.navigator && this.win.navigator.onLine === false) this.fail('offline');
    else this.emit();
    return id;
  }

  private end(id: number, ok: boolean): void {
    if (!this.pending.delete(id)) return;
    // Data that arrives after the 30 s limit still opens the page.
    if (ok && !this.pending.size && this.error === 'timeout') this.error = null;
    if (!this.pending.size) {
      this.clearTimers();
      this.keepVisible = false;
    }
    this.emit();
  }

  private fail(kind: PbLoadError): void {
    // the first reason sticks (an offline device also fails its requests)
    if (!this.error) this.error = kind;
    this.clearTimers();
    this.emit();
  }

  /** One timer per threshold, outside Angular: change detection runs only when the state changes. */
  private schedule(): void {
    this.clearTimers();
    const elapsed = this.now() - this.since;
    const at = (ms: number, fn: () => void) => {
      const wait = ms - elapsed;
      if (wait <= 0) return;
      this.zone.runOutsideAngular(() => this.timers.push(setTimeout(() => this.zone.run(fn), wait)));
    };
    at(PB_LOADER_TIMING.showAfter, () => this.emit());
    at(PB_LOADER_TIMING.slowAfter, () => this.emit());
    at(PB_LOADER_TIMING.failAfter, () => this.pending.size && this.fail('timeout'));
  }

  private clearTimers(): void {
    this.timers.forEach((t) => clearTimeout(t));
    this.timers = [];
  }

  private emit(): void {
    if (this.state$.closed) return;
    const elapsed = this.now() - this.since;
    let next: PbLoadState;
    if (this.error) {
      next = { phase: 'error', visible: true, error: this.error, since: this.since };
    } else if (this.pending.size) {
      if (elapsed >= PB_LOADER_TIMING.failAfter) {
        this.error = 'timeout';
        next = { phase: 'error', visible: true, error: 'timeout', since: this.since };
      } else {
        next = {
          phase: elapsed >= PB_LOADER_TIMING.slowAfter ? 'slow' : 'loading',
          visible: this.keepVisible || elapsed >= PB_LOADER_TIMING.showAfter,
          error: null,
          since: this.since,
        };
      }
    } else {
      next = { ...IDLE, since: this.since };
    }
    this.state$.next(next);
  }

  /** A request that failed while the device reports no connection (status 0 = no response at all). */
  private isOffline(e: unknown): boolean {
    const offline = this.win?.navigator?.onLine === false;
    return offline && (!(e instanceof HttpErrorResponse) || e.status === 0);
  }

  private bootLoaderShowing(): boolean {
    const boot = (this.win as any)?.__pbBootLoader;
    return !!boot?.el?.isConnected;
  }

  private now(): number {
    return typeof performance !== 'undefined' ? performance.now() : 0;
  }
}
