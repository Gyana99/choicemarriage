import { Directive, HostListener, OnInit, Optional, Self } from '@angular/core';
import { Dropdown } from 'primeng/dropdown';
import { MultiSelect } from 'primeng/multiselect';
import { isTouchPointer } from './input-modality';

/**
 * Shared behaviour of every PrimeNG dropdown / multi-select on the site:
 *
 * - Panels render inline by default, so cards/dialogs with `overflow: hidden` clip them.
 *   Attaching them to <body> lets PrimeNG position the panel against the viewport (it flips
 *   above the field when there is no room below). Templates that set `appendTo` keep their own.
 * - The filter (search) box is focused on open only for mouse and keyboard use. Opened by touch
 *   it is shown but not focused, so phones do not pop up the on-screen keyboard over the options
 *   (see input-modality.ts). PrimeNG reads `autofocusFilter` each time the panel opens, so it is
 *   set from the press that opens it. Templates with `[autofocusFilter]="false"` stay off.
 */
@Directive({
  // eslint-disable-next-line @angular-eslint/directive-selector
  selector: 'p-dropdown, p-multiSelect',
})
export class PbPrimeOverlayDirective implements OnInit {
  private readonly cmp: any;
  /** The template's own autofocusFilter value (PrimeNG default: true). */
  private wanted = true;

  constructor(@Optional() @Self() dropdown: Dropdown, @Optional() @Self() multiSelect: MultiSelect) {
    this.cmp = dropdown || multiSelect;
    if (this.cmp && !this.cmp.appendTo) this.cmp.appendTo = 'body';
  }

  ngOnInit(): void {
    if (this.cmp) this.wanted = this.cmp.autofocusFilter !== false;
  }

  /** Runs before PrimeNG's own click handler opens the panel. */
  @HostListener('pointerdown', ['$event'])
  onPointerDown(event: PointerEvent): void {
    if (this.cmp) this.cmp.autofocusFilter = this.wanted && !isTouchPointer(event);
  }

  /** Opened from the keyboard (Alt+↓, Enter, Space): focus the filter as before. */
  @HostListener('keydown')
  onKeydown(): void {
    if (this.cmp) this.cmp.autofocusFilter = this.wanted;
  }
}
