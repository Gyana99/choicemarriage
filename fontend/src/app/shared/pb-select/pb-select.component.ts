import {
  ChangeDetectionStrategy, ChangeDetectorRef, Component, ElementRef, EventEmitter,
  HostBinding, HostListener, Input, OnChanges, Output, ViewChild, forwardRef,
} from '@angular/core';
import { ControlValueAccessor, NG_VALUE_ACCESSOR } from '@angular/forms';
import { ConnectedPosition } from '@angular/cdk/overlay';
import { isTouchPointer, primaryInputIsTouch } from './input-modality';

let nextId = 0;

/**
 * Themed single-select that replaces a native <select>.
 *
 * - The panel is rendered in the CDK overlay container (attached to <body>), so parent
 *   cards with overflow/hidden or transforms can never clip it.
 * - Panel width follows the field (optionally wider via `panelMinWidth`) but is capped
 *   to the viewport; it opens upwards automatically when there is no room below.
 * - Works with template-driven forms (`ngModel`, `required`, `[disabled]`) and always
 *   emits string values, exactly like a native <select>, so API payloads stay unchanged.
 * - Keyboard: ↑/↓/Home/End/PageUp/PageDown, Enter/Space, Esc, Tab, type-ahead.
 * - Search box: focused on open with a mouse or the keyboard; opened by touch it is shown but not
 *   focused, so phones do not pop up the on-screen keyboard (see input-modality.ts). Tapping
 *   the search box focuses it as usual.
 */
@Component({
  selector: 'pb-select',
  templateUrl: './pb-select.component.html',
  styleUrls: ['./pb-select.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [{ provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => PbSelectComponent), multi: true }],
})
export class PbSelectComponent implements ControlValueAccessor, OnChanges {
  /** Options: primitives or objects. */
  @Input() options: any[] | null = [];
  /** Object key used as the value (omit for primitive options). */
  @Input() valueKey?: string;
  /** Object key shown in the list (omit for primitive options). */
  @Input() labelKey?: string;
  /** Object key that marks an option as disabled (shown dimmed, not selectable). */
  @Input() disabledKey?: string;
  /** Custom list label (overrides labelKey). */
  @Input() labelWith?: (opt: any) => string;
  /** Custom label for the closed field (defaults to the list label). */
  @Input() displayWith?: (opt: any) => string;
  @Input() placeholder = 'Select';
  /** Text shown when there are no options (e.g. while loading). */
  @Input() emptyText = 'No options available';
  /** Show a search box. Defaults to on when there are more than 12 options. */
  @Input() searchable?: boolean;
  @Input() searchPlaceholder = 'Search…';
  /** Minimum panel width in px (useful for narrow fields such as a dial-code). */
  @Input() panelMinWidth = 0;
  /** id placed on the trigger button so an external <label for> works. */
  @Input() inputId = `pb-select-${++nextId}`;
  @Input('aria-label') ariaLabel: string | null = null;
  @Input('aria-labelledby') ariaLabelledby: string | null = null;
  @Output() opened = new EventEmitter<void>();
  @Output() closed = new EventEmitter<void>();

  @ViewChild('trigger', { static: true }) trigger!: ElementRef<HTMLButtonElement>;
  @ViewChild('list') list?: ElementRef<HTMLElement>;
  @ViewChild('search') search?: ElementRef<HTMLInputElement>;

  @HostBinding('class.is-open') isOpen = false;
  @HostBinding('class.is-disabled') disabled = false;

  readonly listId = `${this.inputId}-list`;
  value: string | null = null;
  query = '';
  activeIndex = -1;
  filtered: any[] = [];
  panelWidth = 0;

  private readonly below: ConnectedPosition[] = [
    { originX: 'start', originY: 'bottom', overlayX: 'start', overlayY: 'top', offsetY: 6 },
    { originX: 'end', originY: 'bottom', overlayX: 'end', overlayY: 'top', offsetY: 6 },
  ];
  private readonly above: ConnectedPosition[] = [
    { originX: 'start', originY: 'top', overlayX: 'start', overlayY: 'bottom', offsetY: -6 },
    { originX: 'end', originY: 'top', overlayX: 'end', overlayY: 'bottom', offsetY: -6 },
  ];
  positions: ConnectedPosition[] = [...this.below, ...this.above];
  /** Panel height cap, computed on open from the space around the field. */
  panelMaxHeight = 320;
  private openedAtWidth = 0;

  /** The panel was opened by a finger / pen (search box not focused automatically). */
  private openedByTouch = false;
  /** pointerType of the press that is about to toggle the panel (null: no pointer event seen). */
  private pressPointer: Event | null = null;

  private typeahead = '';
  private typeaheadTimer: any;
  private onChange: (v: any) => void = () => {};
  private onTouched: () => void = () => {};

  constructor(private cdr: ChangeDetectorRef) {}

  ngOnChanges(): void {
    this.applyFilter();
  }

  get isSearchable(): boolean {
    return this.searchable ?? (this.options?.length || 0) > 12;
  }

  get selectedOption(): any {
    return (this.options || []).find((o) => this.valueOf(o) === this.value);
  }

  get triggerLabel(): string {
    const opt = this.selectedOption;
    if (opt === undefined) return '';
    return this.displayWith ? this.displayWith(opt) : this.labelOf(opt);
  }

  get activeDescendant(): string | null {
    return this.isOpen && this.activeIndex > -1 ? `${this.listId}-${this.activeIndex}` : null;
  }

  valueOf(opt: any): string {
    const v = this.valueKey && opt !== null && typeof opt === 'object' ? opt[this.valueKey] : opt;
    return v === null || v === undefined ? '' : String(v);
  }

  labelOf(opt: any): string {
    if (this.labelWith) return this.labelWith(opt);
    const l = this.labelKey && opt !== null && typeof opt === 'object' ? opt[this.labelKey] : opt;
    return l === null || l === undefined ? '' : String(l);
  }

  isOptionDisabled(opt: any): boolean {
    return !!(this.disabledKey && opt !== null && typeof opt === 'object' && opt[this.disabledKey]);
  }

  isSelected(opt: any): boolean {
    return this.valueOf(opt) === this.value;
  }

  trackByValue = (_: number, opt: any) => this.valueOf(opt);

  // ---------------- ControlValueAccessor ----------------
  writeValue(v: any): void {
    this.value = v === null || v === undefined || v === '' ? null : String(v);
    this.cdr.markForCheck();
  }
  registerOnChange(fn: any): void { this.onChange = fn; }
  registerOnTouched(fn: any): void { this.onTouched = fn; }
  setDisabledState(isDisabled: boolean): void {
    this.disabled = isDisabled;
    if (isDisabled) this.close(false);
    this.cdr.markForCheck();
  }

  // ---------------- Open / close ----------------
  toggle(): void {
    if (this.isOpen) {
      this.close();
      return;
    }
    // a click without a preceding pointerdown (old browsers, assistive tech) falls back to the device type
    this.openedByTouch = this.pressPointer ? isTouchPointer(this.pressPointer) : primaryInputIsTouch();
    this.pressPointer = null;
    this.open();
  }

  /** Remembers how the trigger is pressed (runs before its click). */
  onTriggerPointerDown(event: PointerEvent): void {
    this.pressPointer = event;
  }

  open(): void {
    if (this.disabled || this.isOpen) return;
    const rect = this.trigger.nativeElement.getBoundingClientRect();
    const maxWidth = Math.max(160, window.innerWidth - 16);
    this.panelWidth = Math.min(Math.max(rect.width, this.panelMinWidth), maxWidth);
    this.openedAtWidth = window.innerWidth;

    // Open below when there is reasonable room, otherwise towards the larger space,
    // and cap the height to that space so the panel never covers its own field.
    const MAX = 320, MIN = 120, GAP = 6 + 8; // offset + viewport margin
    const spaceBelow = window.innerHeight - rect.bottom - GAP;
    const spaceAbove = rect.top - GAP;
    const preferBelow = spaceBelow >= Math.min(MAX, 220) || spaceBelow >= spaceAbove;
    this.positions = preferBelow ? [...this.below, ...this.above] : [...this.above, ...this.below];
    this.panelMaxHeight = Math.max(MIN, Math.min(MAX, preferBelow ? spaceBelow : spaceAbove));
    this.query = '';
    this.applyFilter();
    const sel = this.filtered.findIndex((o) => this.isSelected(o));
    this.activeIndex = sel > -1 ? sel : this.firstEnabled();
    this.isOpen = true;
    this.opened.emit();
    this.cdr.markForCheck();
  }

  close(restoreFocus = true): void {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.onTouched();
    this.closed.emit();
    if (restoreFocus) this.trigger.nativeElement.focus({ preventScroll: true });
    // closed by a tap outside: let go of the search box so the on-screen keyboard goes away
    else if (this.search && document.activeElement === this.search.nativeElement) this.search.nativeElement.blur();
    this.cdr.markForCheck();
  }

  /** Called once the overlay is attached: focus search (not when opened by touch), show the active option. */
  onAttached(): void {
    setTimeout(() => {
      if (this.isSearchable && !this.openedByTouch) this.search?.nativeElement.focus({ preventScroll: true });
      this.scrollActiveIntoView('center');
    });
  }

  onOutsideClick(event: MouseEvent): void {
    if (this.trigger.nativeElement.contains(event.target as Node)) return; // trigger handles its own toggle
    this.close(false);
  }

  onTriggerBlur(): void {
    if (!this.isOpen) this.onTouched();
  }

  /** Rotation / window resize: close so the panel never sits misaligned. Height-only
   *  changes are ignored (the on-screen keyboard opening for the search box). */
  @HostListener('window:resize')
  onWindowResize(): void {
    if (this.isOpen && window.innerWidth !== this.openedAtWidth) this.close(false);
  }

  // ---------------- Selection ----------------
  select(opt: any): void {
    if (this.isOptionDisabled(opt)) return;
    const v = this.valueOf(opt);
    if (v !== this.value) {
      this.value = v;
      this.onChange(v);
    }
    this.close();
  }

  // ---------------- Filtering ----------------
  onQuery(q: string): void {
    this.query = q;
    this.applyFilter();
    this.activeIndex = this.firstEnabled();
    this.scrollActiveIntoView();
  }

  private applyFilter(): void {
    const all = this.options || [];
    const q = this.query.trim().toLowerCase();
    this.filtered = q ? all.filter((o) => this.labelOf(o).toLowerCase().includes(q)) : all.slice();
  }

  private firstEnabled(): number {
    return this.filtered.length ? 0 : -1;
  }

  // ---------------- Keyboard ----------------
  onTriggerKeydown(e: KeyboardEvent): void {
    if (this.disabled) return;
    if (!this.isOpen) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' ', 'Alt'].includes(e.key) && !(e.key === ' ' && this.typeahead)) {
        e.preventDefault();
        e.stopPropagation(); // Enter opens the list; it must not advance/submit the form
        this.openedByTouch = false; // keyboard users get the search box focused, as before
        this.open();
        return;
      }
      if (this.isPrintable(e)) {
        // Native-like: type while closed to jump to a matching option.
        e.preventDefault();
        this.typeTo(e.key, true);
      }
      return;
    }
    this.onListKeydown(e);
  }

  onListKeydown(e: KeyboardEvent): void {
    const last = this.filtered.length - 1;
    switch (e.key) {
      case 'ArrowDown': e.preventDefault(); this.moveTo(Math.min(this.activeIndex + 1, last)); break;
      case 'ArrowUp':
        e.preventDefault();
        if (e.altKey) { this.close(); break; }
        this.moveTo(Math.max(this.activeIndex - 1, 0));
        break;
      case 'Home': if (!this.isSearchInput(e)) { e.preventDefault(); this.moveTo(0); } break;
      case 'End': if (!this.isSearchInput(e)) { e.preventDefault(); this.moveTo(last); } break;
      case 'PageDown': e.preventDefault(); this.moveTo(Math.min(this.activeIndex + 8, last)); break;
      case 'PageUp': e.preventDefault(); this.moveTo(Math.max(this.activeIndex - 8, 0)); break;
      case 'Enter':
        e.preventDefault();
        e.stopPropagation(); // don't let the form treat Enter as "next step"
        if (this.activeIndex > -1 && this.filtered[this.activeIndex] !== undefined) this.select(this.filtered[this.activeIndex]);
        break;
      case ' ':
        if (this.isSearchInput(e)) break;
        e.preventDefault();
        if (this.typeahead) { this.typeTo(' ', false); break; }
        if (this.activeIndex > -1) this.select(this.filtered[this.activeIndex]);
        break;
      case 'Escape': e.preventDefault(); e.stopPropagation(); this.close(); break;
      case 'Tab': this.close(false); break;
      default:
        if (!this.isSearchInput(e) && this.isPrintable(e)) this.typeTo(e.key, false);
    }
  }

  private moveTo(i: number): void {
    if (i < 0) return;
    this.activeIndex = i;
    this.cdr.markForCheck();
    this.scrollActiveIntoView();
  }

  private typeTo(char: string, selectDirectly: boolean): void {
    clearTimeout(this.typeaheadTimer);
    this.typeahead += char.toLowerCase();
    this.typeaheadTimer = setTimeout(() => (this.typeahead = ''), 700);
    const list = selectDirectly ? this.options || [] : this.filtered;
    const idx = list.findIndex((o) => !this.isOptionDisabled(o) && this.labelOf(o).toLowerCase().replace(/^\+/, '').startsWith(this.typeahead.replace(/^\+/, '')));
    if (idx < 0) return;
    if (selectDirectly) {
      const v = this.valueOf(list[idx]);
      if (v !== this.value) { this.value = v; this.onChange(v); }
      this.cdr.markForCheck();
    } else {
      this.moveTo(idx);
    }
  }

  private isPrintable(e: KeyboardEvent): boolean {
    return e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey;
  }

  private isSearchInput(e: KeyboardEvent): boolean {
    return e.target === this.search?.nativeElement;
  }

  /** Scrolls only the option list (scrollIntoView would also move the page on phones). */
  private scrollActiveIntoView(block: 'center' | 'nearest' = 'nearest'): void {
    setTimeout(() => {
      const list = this.list?.nativeElement;
      const el = list?.querySelector<HTMLElement>(`[data-index="${this.activeIndex}"]`);
      if (!list || !el) return;
      const top = el.getBoundingClientRect().top - list.getBoundingClientRect().top + list.scrollTop;
      const bottom = top + el.offsetHeight;
      if (block === 'center') list.scrollTop = Math.max(0, top - (list.clientHeight - el.offsetHeight) / 2);
      else if (top < list.scrollTop) list.scrollTop = top;
      else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight;
    });
  }
}
