import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output } from '@angular/core';
import { DateRange } from '../dashboard.models';
import { DashboardService } from '../dashboard.service';

type Preset = 'all' | 'today' | 'yesterday' | 'last7' | 'last30' | 'thisMonth' | 'lastMonth' | 'thisYear' | 'custom';

/** Date-range presets and a custom range. Emits the chosen range; 'All Time' emits from/to null. */
@Component({
  selector: 'pb-period-filter',
  templateUrl: './period-filter.component.html',
  styleUrls: ['./period-filter.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PeriodFilterComponent {
  @Input() busy = false;
  @Output() changed = new EventEmitter<DateRange>();

  readonly presets: { id: Preset; label: string }[] = [
    { id: 'all', label: 'All Time' },
    { id: 'today', label: 'Today' },
    { id: 'yesterday', label: 'Yesterday' },
    { id: 'last7', label: 'Last 7 Days' },
    { id: 'last30', label: 'Last 30 Days' },
    { id: 'thisMonth', label: 'This Month' },
    { id: 'lastMonth', label: 'Last Month' },
    { id: 'thisYear', label: 'This Year' },
    { id: 'custom', label: 'Custom' },
  ];

  preset: Preset = 'all';
  customFrom = '';
  customTo = '';
  readonly maxDate: string;

  constructor(private ds: DashboardService) {
    this.maxDate = ds.isoDay(new Date());
  }

  get customValid(): boolean {
    return !!this.customFrom && !!this.customTo && this.customFrom <= this.customTo && this.customTo <= this.maxDate;
  }

  select(p: Preset): void {
    if (this.preset === p && p !== 'custom') return;
    this.preset = p;
    if (p === 'custom') {
      const t = new Date();
      if (!this.customFrom) this.customFrom = this.ds.isoDay(new Date(t.getFullYear(), t.getMonth(), 1));
      if (!this.customTo) this.customTo = this.maxDate;
      return; // waits for Apply
    }
    this.emit();
  }

  apply(): void {
    if (this.customValid) this.emit();
  }

  private emit(): void {
    const label = this.presets.find((p) => p.id === this.preset)?.label || '';
    const r = this.range();
    this.changed.emit({ preset: this.preset, label, from: r ? r[0] : null, to: r ? r[1] : null });
  }

  private range(): [string, string] | null {
    const t = new Date();
    const y = t.getFullYear();
    const m = t.getMonth();
    const d = t.getDate();
    const f = (dt: Date) => this.ds.isoDay(dt);
    switch (this.preset) {
      case 'today':
        return [f(t), f(t)];
      case 'yesterday':
        return [f(new Date(y, m, d - 1)), f(new Date(y, m, d - 1))];
      case 'last7':
        return [f(new Date(y, m, d - 6)), f(t)];
      case 'last30':
        return [f(new Date(y, m, d - 29)), f(t)];
      case 'thisMonth':
        return [f(new Date(y, m, 1)), f(t)];
      case 'lastMonth':
        return [f(new Date(y, m - 1, 1)), f(new Date(y, m, 0))];
      case 'thisYear':
        return [f(new Date(y, 0, 1)), f(t)];
      case 'custom':
        return this.customValid ? [this.customFrom, this.customTo] : null;
      default:
        return null;
    }
  }
}
