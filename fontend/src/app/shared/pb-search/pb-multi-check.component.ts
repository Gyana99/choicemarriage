import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  ElementRef,
  Input,
} from '@angular/core';
import { SearchOption } from './search-options';

let nextId = 0;

/**
 * Multi-select as a list of real checkboxes. Each checked box submits `name=value`, exactly
 * like the selected options of the old `<select multiple name="x[]">`, so plain (non-Angular)
 * form posts keep working. Long lists get a filter box (not submitted: it has no name);
 * filtered-out options are only hidden, so earlier choices are still sent.
 */
@Component({
  selector: 'pb-multi-check',
  templateUrl: './pb-multi-check.component.html',
  styleUrls: ['./pb-multi-check.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PbMultiCheckComponent {
  @Input() name = '';
  @Input() label = '';
  @Input() options: SearchOption[] = [];
  /** Show a filter input (for long lists). */
  @Input() searchable = false;
  /** Lay options out as pill chips (short lists) instead of a scrolling list. */
  @Input() chips = false;

  readonly id = `pb-mc-${++nextId}`;
  filter = '';
  count = 0;

  constructor(private el: ElementRef<HTMLElement>, private cdr: ChangeDetectorRef) {}

  matches(o: SearchOption): boolean {
    const f = this.filter.trim().toLowerCase();
    return !f || o.label.toLowerCase().includes(f);
  }

  onChange() {
    this.count = this.boxes().filter((b) => b.checked).length;
  }

  /** Untick everything (used by the page's Reset). */
  clear() {
    this.boxes().forEach((b) => (b.checked = false));
    this.filter = '';
    this.count = 0;
    this.cdr.markForCheck();
  }

  trackByValue(_i: number, o: SearchOption) {
    return o.value;
  }

  private boxes(): HTMLInputElement[] {
    return Array.from(this.el.nativeElement.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'));
  }
}
