import { ErrorHandler, Injectable } from '@angular/core';
import { pbLogger } from './logger';

const CHUNK_RELOAD_KEY = 'pb-chunk-reload';

/**
 * Last-resort handler for errors nothing else caught (template errors, uncaught promise
 * rejections in the Angular zone, failed lazy-route chunks). Errors are still reported, via
 * pbLogger, so production consoles show a short summary without user data.
 *
 * A failed lazy chunk (usually a new deployment replaced the files) reloads the page once,
 * so the member gets the new version instead of a broken navigation.
 */
@Injectable()
export class PbErrorHandler implements ErrorHandler {
  handleError(error: any): void {
    const err = error?.rejection ?? error; // unwrap "Uncaught (in promise)"
    const text = String(err?.message || err || '');
    if (/Loading chunk [\w-]+ failed|ChunkLoadError|Failed to fetch dynamically imported module/i.test(text)) {
      try {
        if (!sessionStorage.getItem(CHUNK_RELOAD_KEY)) {
          sessionStorage.setItem(CHUNK_RELOAD_KEY, '1');
          location.reload();
          return;
        }
        sessionStorage.removeItem(CHUNK_RELOAD_KEY);
      } catch {}
    }
    pbLogger.error('Unexpected error', err);
  }
}
