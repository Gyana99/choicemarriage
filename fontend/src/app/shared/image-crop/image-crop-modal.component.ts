import {
  AfterViewInit,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  ElementRef,
  EventEmitter,
  HostListener,
  NgZone,
  OnDestroy,
  Output,
  ViewChild,
} from '@angular/core';

/** What a saved crop gives back to the caller. */
export interface ImageCropResult {
  /** JPEG data URL (quality 0.94). */
  dataUrl: string;
  blob: Blob;
  /** Same JPEG as a File: the original name with a .jpg extension. */
  file: File;
}

/** Canvas size the crop is drawn and saved at. */
const CW = 600;
const CH = 730;
const MIN_ZOOM = 1;
const MAX_ZOOM = 3;

/**
 * "Crop & Save" bottom sheet. Plain <canvas>, no crop library.
 * Opened only through ImageCropService (it is created on <body>, above headers, nav bars and modals).
 *
 * Engine: the image is drawn in "cover" mode, then
 *   translate(cw/2 + panX*1.6, ch/2 + panY*1.6) → rotate(rot) → scale(zoom) → drawImage.
 * Drag pans (pointer events: down on the stage, move/up on window), two fingers pinch-zoom,
 * the slider zooms (1–3), ↻ turns 90°. Zoom, pan and rotation reset every time it opens.
 */
@Component({
  selector: 'pb-image-crop-modal',
  templateUrl: './image-crop-modal.component.html',
  styleUrls: ['./image-crop-modal.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ImageCropModalComponent implements AfterViewInit, OnDestroy {
  /** Shown in the title: "Crop & Scroll — <slot>". */
  slot = 'Photo';
  /** Name for the saved file (extension becomes .jpg). */
  fileName = 'photo.jpg';
  /** "2 of 3" when several photos were picked at once. */
  queueLabel = '';

  /** Fires once: the result, or null when cancelled. */
  @Output() done = new EventEmitter<ImageCropResult | null>();

  @ViewChild('canvas', { static: true }) canvasRef!: ElementRef<HTMLCanvasElement>;
  @ViewChild('stage', { static: true }) stageRef!: ElementRef<HTMLElement>;
  @ViewChild('saveBtn', { static: true }) saveBtn!: ElementRef<HTMLButtonElement>;

  readonly minZoom = MIN_ZOOM;
  readonly maxZoom = MAX_ZOOM;

  ready = false;
  saving = false;
  closing = false;
  dragging = false;
  error = '';
  zoom = 1;

  private img: HTMLImageElement | null = null;
  private objectUrl: string | null = null;
  private panX = 0;
  private panY = 0;
  private rot = 0; // 0 / 90 / 180 / 270 degrees
  private frame = 0;
  private finished = false;
  private restoreFocus: HTMLElement | null = null;

  // pointer / pinch state
  private pointers = new Map<number, { x: number; y: number }>();
  private pinchStartDist = 0;
  private pinchStartZoom = 1;
  private cleanup: Array<() => void> = [];

  constructor(private zone: NgZone, private cdr: ChangeDetectorRef, private host: ElementRef<HTMLElement>) {}

  get rotation(): number {
    return this.rot;
  }

  ngAfterViewInit(): void {
    this.restoreFocus = document.activeElement as HTMLElement | null;
    this.zone.runOutsideAngular(() => {
      const stage = this.stageRef.nativeElement;
      const opts = { passive: false } as AddEventListenerOptions;
      const touchStart = (e: TouchEvent) => this.onTouchStart(e);
      const touchMove = (e: TouchEvent) => this.onTouchMove(e);
      const wheel = (e: WheelEvent) => this.onWheel(e);
      const move = (e: PointerEvent) => this.onPointerMove(e);
      const up = (e: PointerEvent) => this.onPointerUp(e);
      stage.addEventListener('touchstart', touchStart, opts);
      stage.addEventListener('touchmove', touchMove, opts);
      stage.addEventListener('wheel', wheel, opts);
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
      window.addEventListener('pointercancel', up);
      this.cleanup.push(
        () => stage.removeEventListener('touchstart', touchStart),
        () => stage.removeEventListener('touchmove', touchMove),
        () => stage.removeEventListener('wheel', wheel),
        () => window.removeEventListener('pointermove', move),
        () => window.removeEventListener('pointerup', up),
        () => window.removeEventListener('pointercancel', up)
      );
    });
    setTimeout(() => this.host.nativeElement.querySelector<HTMLElement>('.pc-x')?.focus());
  }

  ngOnDestroy(): void {
    this.cleanup.forEach((fn) => fn());
    cancelAnimationFrame(this.frame);
    if (this.objectUrl) URL.revokeObjectURL(this.objectUrl);
  }

  /** Loads a File, data URL or image URL and resets zoom, pan and rotation. */
  load(src: File | Blob | string) {
    this.reset();
    this.ready = false;
    this.error = '';
    if (this.objectUrl) URL.revokeObjectURL(this.objectUrl);
    this.objectUrl = null;

    let url: string;
    if (typeof src === 'string') {
      url = src;
    } else {
      this.objectUrl = URL.createObjectURL(src);
      url = this.objectUrl;
    }
    const img = new Image();
    // remote images must allow CORS, otherwise the canvas cannot be saved
    if (/^https?:/i.test(url)) img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    // run inside Angular so the view updates however the popup was opened
    img.onload = () =>
      this.zone.run(() => {
        this.img = img;
        this.ready = true;
        this.draw();
        this.cdr.detectChanges();
      });
    img.onerror = () =>
      this.zone.run(() => {
        this.error = 'This image could not be opened. Please choose a JPG or PNG photo.';
        this.cdr.detectChanges();
      });
    img.src = url;
    this.cdr.markForCheck();
  }

  // ---------------- engine ----------------
  private reset() {
    this.zoom = 1;
    this.panX = 0;
    this.panY = 0;
    this.rot = 0;
    this.pointers.clear();
    this.dragging = false;
  }

  /** Coalesces redraws to one per frame. */
  private requestDraw() {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.draw();
    });
  }

  private draw() {
    const canvas = this.canvasRef.nativeElement;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#141218';
    ctx.fillRect(0, 0, CW, CH);
    const img = this.img;
    if (!img) return;
    // cover the frame; on a quarter turn the image's sides swap, so cover with the turned size
    const quarter = this.rot % 180 !== 0;
    const iw = quarter ? img.naturalHeight : img.naturalWidth;
    const ih = quarter ? img.naturalWidth : img.naturalHeight;
    const ratio = Math.max(CW / iw, CH / ih);
    const w = img.naturalWidth * ratio;
    const h = img.naturalHeight * ratio;
    ctx.imageSmoothingQuality = 'high';
    ctx.translate(CW / 2 + this.panX * 1.6, CH / 2 + this.panY * 1.6);
    ctx.rotate((this.rot * Math.PI) / 180);
    ctx.scale(this.zoom, this.zoom);
    ctx.drawImage(img, -w / 2, -h / 2, w, h);
  }

  // ---------------- controls ----------------
  setZoom(value: number) {
    const z = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Number(value) || 1));
    if (z === this.zoom) return;
    this.zoom = z;
    this.requestDraw();
  }

  onSlider(event: Event) {
    this.setZoom((event.target as HTMLInputElement).valueAsNumber);
  }

  rotate() {
    if (!this.ready || this.saving) return;
    this.rot = (this.rot + 90) % 360;
    this.draw();
  }

  onPointerDown(e: PointerEvent) {
    if (!this.ready || this.saving) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    this.dragging = true;
  }

  private onPointerMove(e: PointerEvent) {
    const last = this.pointers.get(e.pointerId);
    if (!last) return;
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.pointers.size !== 1) return; // two fingers = pinch (handled by touch events)
    this.panX += e.clientX - last.x;
    this.panY += e.clientY - last.y;
    this.requestDraw();
  }

  private onPointerUp(e: PointerEvent) {
    if (!this.pointers.delete(e.pointerId)) return;
    if (!this.pointers.size && this.dragging) {
      this.zone.run(() => {
        this.dragging = false;
        this.cdr.markForCheck();
      });
    }
  }

  private onTouchStart(e: TouchEvent) {
    if (e.touches.length === 2) {
      e.preventDefault();
      this.pinchStartDist = this.touchDist(e);
      this.pinchStartZoom = this.zoom;
    }
  }

  private onTouchMove(e: TouchEvent) {
    e.preventDefault(); // the page must not scroll or zoom under the sheet
    if (e.touches.length !== 2 || !this.pinchStartDist) return;
    const next = this.pinchStartZoom * (this.touchDist(e) / this.pinchStartDist);
    this.zone.run(() => {
      this.setZoom(next);
      this.cdr.markForCheck(); // keeps the slider in sync
    });
  }

  private onWheel(e: WheelEvent) {
    if (!this.ready) return;
    e.preventDefault();
    this.zone.run(() => {
      this.setZoom(this.zoom - e.deltaY * 0.002);
      this.cdr.markForCheck();
    });
  }

  private touchDist(e: TouchEvent): number {
    const a = e.touches[0];
    const b = e.touches[1];
    return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
  }

  // ---------------- save / cancel ----------------
  async save() {
    if (!this.ready || this.saving) return;
    this.saving = true;
    this.cdr.markForCheck();
    try {
      this.draw();
      const dataUrl = this.canvasRef.nativeElement.toDataURL('image/jpeg', 0.94);
      const blob = dataUrlToBlob(dataUrl);
      const name = jpgName(this.fileName);
      const file = new File([blob], name, { type: 'image/jpeg', lastModified: Date.now() });
      this.finish({ dataUrl, blob, file });
    } catch {
      // a remote image without CORS taints the canvas
      this.saving = false;
      this.error = 'This image cannot be edited here. Please choose the photo again from your device.';
      this.cdr.markForCheck();
    }
  }

  cancel() {
    if (this.saving && !this.error) return;
    this.finish(null);
  }

  @HostListener('document:keydown.escape')
  onEscape() {
    this.cancel();
  }

  /** Keyboard: arrows nudge the photo, +/- zoom, R rotates. */
  onStageKey(e: KeyboardEvent) {
    const step = e.shiftKey ? 20 : 6;
    switch (e.key) {
      case 'ArrowLeft': this.panX -= step; break;
      case 'ArrowRight': this.panX += step; break;
      case 'ArrowUp': this.panY -= step; break;
      case 'ArrowDown': this.panY += step; break;
      case '+': case '=': this.setZoom(this.zoom + 0.1); break;
      case '-': this.setZoom(this.zoom - 0.1); break;
      case 'r': case 'R': this.rotate(); break;
      default: return;
    }
    e.preventDefault();
    this.requestDraw();
  }

  private finish(result: ImageCropResult | null) {
    if (this.finished) return;
    this.finished = true;
    this.closing = true;
    this.cdr.markForCheck();
    this.restoreFocus?.focus?.({ preventScroll: true });
    this.done.emit(result);
  }
}

/** data:image/jpeg;base64,… → Blob (synchronous, no fetch). */
export function dataUrlToBlob(dataUrl: string): Blob {
  const [head, body] = dataUrl.split(',');
  const mime = /data:([^;]+)/.exec(head)?.[1] || 'image/jpeg';
  const bin = atob(body);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

/** "IMG_2034.PNG" → "IMG_2034.jpg"; empty → "photo.jpg". */
export function jpgName(name: string): string {
  const base = (name || 'photo').replace(/\.[^./\\]+$/, '') || 'photo';
  return base + '.jpg';
}
