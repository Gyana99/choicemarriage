import {
  ApplicationRef,
  ComponentRef,
  EnvironmentInjector,
  Injectable,
  createComponent,
} from '@angular/core';
import { ImageCropModalComponent, ImageCropResult } from './image-crop-modal.component';

export interface ImageCropOptions {
  /** Shown in the title: "Crop & Scroll — <slot>". */
  slot?: string;
  /** Name for the saved file; defaults to the picked file's name (extension becomes .jpg). */
  fileName?: string;
}

/**
 * One crop popup for the whole site.
 *
 *   const result = await crop.open(file, { slot: 'Profile photo' });
 *   if (result) upload(result.file);   // null = cancelled, nothing saved
 *
 * Several files picked at once: openMany() crops them one after another; Cancel drops the rest.
 */
@Injectable({ providedIn: 'root' })
export class ImageCropService {
  private ref: ComponentRef<ImageCropModalComponent> | null = null;
  private bodyOverflow = '';

  constructor(private appRef: ApplicationRef, private injector: EnvironmentInjector) {}

  /** True while the popup is on screen. */
  get isOpen(): boolean {
    return !!this.ref;
  }

  open(src: File | Blob | string, options: ImageCropOptions = {}): Promise<ImageCropResult | null> {
    return this.show(src, options, '');
  }

  /** Crops each file in turn. Resolves with the saved ones; Cancel stops the queue. */
  async openMany(files: File[], options: ImageCropOptions = {}): Promise<ImageCropResult[]> {
    const saved: ImageCropResult[] = [];
    for (let i = 0; i < files.length; i++) {
      const label = files.length > 1 ? `${i + 1} of ${files.length}` : '';
      const result = await this.show(files[i], { ...options, fileName: files[i].name }, label);
      if (!result) break; // cancel clears the rest of the queue
      saved.push(result);
    }
    return saved;
  }

  private show(src: File | Blob | string, options: ImageCropOptions, queueLabel: string): Promise<ImageCropResult | null> {
    // only one popup at a time: a second request replaces nothing, it just waits its turn
    if (this.ref) return Promise.resolve(null);

    const ref = createComponent(ImageCropModalComponent, { environmentInjector: this.injector });
    const cmp = ref.instance;
    cmp.slot = options.slot || 'Photo';
    cmp.fileName = options.fileName || (src instanceof File ? src.name : 'photo.jpg');
    cmp.queueLabel = queueLabel;
    this.appRef.attachView(ref.hostView);
    document.body.appendChild(ref.location.nativeElement);
    this.ref = ref;
    this.lockScroll(true);
    ref.changeDetectorRef.detectChanges();
    cmp.load(src);

    return new Promise((resolve) => {
      const sub = cmp.done.subscribe((result) => {
        sub.unsubscribe();
        // let the sheet slide away, then remove it
        const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        setTimeout(() => {
          this.appRef.detachView(ref.hostView);
          const el = ref.location.nativeElement as HTMLElement;
          ref.destroy();
          el.remove(); // destroy() does not take the host off <body>
          if (this.ref === ref) this.ref = null;
          this.lockScroll(false);
          resolve(result);
        }, reduce ? 0 : 230);
      });
    });
  }

  private lockScroll(lock: boolean) {
    const body = document.body;
    if (lock) {
      this.bodyOverflow = body.style.overflow;
      body.style.overflow = 'hidden';
    } else {
      body.style.overflow = this.bodyOverflow;
    }
  }
}
