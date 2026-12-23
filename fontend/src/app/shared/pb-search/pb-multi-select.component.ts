import {
  ChangeDetectionStrategy, ChangeDetectorRef, Component, ElementRef, EventEmitter, HostBinding, Input, OnChanges,
  Output, ViewChild,
} from '@angular/core';
import { ConnectedPosition } from '@angular/cdk/overlay';
import { PbOpt } from './advanced-search.service';

let nextId = 0;

/**
 * Multi-select dropdown in the same Water Drop style as <pb-select>: the trigger is a `.pb-field`,
 * the panel lives in the CDK overlay (never clipped, above the page) with an optional search box,
 * checkbox options and a Clear / Done footer. Two-way binding: [(values)].
 */
@Component({
  selector: 'pb-multi-select',
  templateUrl: './pb-multi-select.component.html',
  styleUrls: ['./pb-multi-select.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PbMultiSelectComponent implements OnChanges {
  @Input() options: PbOpt[] = [];
  @Input() values: string[] = [];
  @Output() valuesChange = new EventEmitter<string[]>();
  @Input() placeholder = 'Any';
  @Input() emptyText = 'No options available';
  /** Defaults to on when there are more than 10 options. */
  @Input() searchable?: boolean;
  @Input() inputId = `pb-ms-${++nextId}`;
  @Input('aria-labelledby') ariaLabelledby: string | null = null;
  @Input() @HostBinding('class.is-disabled') disabled = false;

  @ViewChild('trigger', { static: true }) trigger!: ElementRef<HTMLButtonElement>;
  @ViewChild('search') search?: ElementRef<HTMLInputElement>;
  @ViewChild('list') list?: ElementRef<HTMLElement>;

  @HostBinding('class.is-open') isOpen = false;
  readonly listId = `${this.inputId}-list`;
  query = '';
  filtered: PbOpt[] = [];
  activeIndex = -1;
  panelWidth = 0;
  panelMaxHeight = 340;

  private readonly below: ConnectedPosition[] = [
    { originX: 'start', originY: 'bottom', overlayX: 'start', overlayY: 'top', offsetY: 6 },
    { originX: 'end', originY: 'bottom', overlayX: 'end', overlayY: 'top', offsetY: 6 },
  ];
  private readonly above: ConnectedPosition[] = [
    { originX: 'start', originY: 'top', overlayX: 'start', overlayY: 'bottom', offsetY: -6 },
    { originX: 'end', originY: 'top', overlayX: 'end', overlayY: 'bottom', offsetY: -6 },
  ];
  positions: ConnectedPosition[] = [...this.below, ...this.above];

  constructor(private cdr: ChangeDetectorRef) {}

  ngOnChanges(): void {
    this.applyFilter();
  }

  get isSearchable(): boolean {
    return this.searchable ?? (this.options?.length || 0) > 10;
  }

  /** Selected labels in option order (values that are not in the list are ignored). */
  get selectedLabels(): string[] {
    const set = new Set(this.values || []);
    return (this.options || []).filter((o) => set.has(o.value)).map((o) => o.label);
  }

  get summary(): string {
    const l = this.selectedLabels;
    if (!l.length) return '';
    return l.length <= 2 ? l.join(', ') : `${l[0]}, ${l[1]}`;
  }

  get extraCount(): number {
    return Math.max(0, this.selectedLabels.length - 2);
  }

  isSelected(o: PbOpt): boolean {
    return (this.values || []).includes(o.value);
  }

  trackByValue = (_: number, o: PbOpt) => o.value;

  toggle(): void {
    this.isOpen ? this.close() : this.open();
  }

  open(): void {
    if (this.disabled || this.isOpen) return;
    const rect = this.trigger.nativeElement.getBoundingClientRect();
    this.panelWidth = Math.min(Math.max(rect.width, 240), Math.max(200, window.innerWidth - 16));
    const MAX = 360, MIN = 160, GAP = 14;
    const below = window.innerHeight - rect.bottom - GAP;
    const above = rect.top - GAP;
    const preferBelow = below >= Math.min(MAX, 240) || below >= above;
    this.positions = preferBelow ? [...this.below, ...this.above] : [...this.above, ...this.below];
    this.panelMaxHeight = Math.max(MIN, Math.min(MAX, preferBelow ? below : above));
    this.query = '';
    this.applyFilter();
    this.activeIndex = this.filtered.length ? 0 : -1;
    this.isOpen = true;
    this.cdr.markForCheck();
  }

  close(restoreFocus = true): void {
    if (!this.isOpen) return;
    this.isOpen = false;
    if (restoreFocus) this.trigger.nativeElement.focus({ preventScroll: true });
    this.cdr.markForCheck();
  }

  onAttached(): void {
    setTimeout(() => {
      if (this.isSearchable) this.search?.nativeElement.focus({ preventScroll: true });
      else this.list?.nativeElement.focus({ preventScroll: true });
    });
  }

  onOutsideClick(e: MouseEvent): void {
    if (this.trigger.nativeElement.contains(e.target as Node)) return;
    this.close(false);
  }

  pick(o: PbOpt): void {
    const cur = this.values || [];
    const next = cur.includes(o.value) ? cur.filter((v) => v !== o.value) : [...cur, o.value];
    this.values = next;
    this.valuesChange.emit(next);
    this.cdr.markForCheck();
  }

  clear(): void {
    this.values = [];
    this.valuesChange.emit([]);
    this.cdr.markForCheck();
  }

  onQuery(q: string): void {
    this.query = q;
    this.applyFilter();
    this.activeIndex = this.filtered.length ? 0 : -1;
  }

  onTriggerKeydown(e: KeyboardEvent): void {
    if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) {
      e.preventDefault();
      this.open();
    }
  }

  onPanelKeydown(e: KeyboardEvent): void {
    const n = this.filtered.length;
    switch (e.key) {
      case 'ArrowDown': e.preventDefault(); if (n) this.activeIndex = (this.activeIndex + 1) % n; break;
      case 'ArrowUp': e.preventDefault(); if (n) this.activeIndex = (this.activeIndex - 1 + n) % n; break;
      case 'Home': if (!this.isSearchable || !this.query) { e.preventDefault(); this.activeIndex = n ? 0 : -1; } break;
      case 'End': if (!this.isSearchable || !this.query) { e.preventDefault(); this.activeIndex = n - 1; } break;
      case 'Enter': e.preventDefault(); if (this.activeIndex > -1) this.pick(this.filtered[this.activeIndex]); break;
      case ' ':
        if (!this.isSearchable || document.activeElement !== this.search?.nativeElement) {
          e.preventDefault();
          if (this.activeIndex > -1) this.pick(this.filtered[this.activeIndex]);
        }
        break;
      case 'Escape': e.preventDefault(); this.close(); return;
      case 'Tab': this.close(false); return;
      default: return;
    }
    this.scrollActive();
  }

  get activeDescendant(): string | null {
    return this.isOpen && this.activeIndex > -1 ? `${this.listId}-${this.activeIndex}` : null;
  }

  private scrollActive(): void {
    setTimeout(() => {
      const el = this.list?.nativeElement.querySelector<HTMLElement>(`[data-index="${this.activeIndex}"]`);
      el?.scrollIntoView({ block: 'nearest' });
    });
  }

  private applyFilter(): void {
    const q = this.query.trim().toLowerCase();
    this.filtered = (this.options || []).filter((o) => !q || o.label.toLowerCase().includes(q));
  }
}
