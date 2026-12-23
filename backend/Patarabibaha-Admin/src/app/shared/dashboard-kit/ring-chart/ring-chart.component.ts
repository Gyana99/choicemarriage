import { ChangeDetectionStrategy, Component, Input, OnChanges } from '@angular/core';
import { RingItem } from '../dashboard.models';
import { DashboardService } from '../dashboard.service';

/** Doughnut or pie with a legend listing each slice's count and share. */
@Component({
  selector: 'pb-ring-chart',
  template: `
    <div class="pb-ring" *ngIf="data; else empty">
      <div class="pb-ring__chart">
        <p-chart [type]="type" [data]="data" [options]="options" [height]="height"></p-chart>
      </div>
      <ul class="pb-legend">
        <li *ngFor="let l of legend">
          <i [style.background]="l.color"></i><span>{{ l.label }}</span><b>{{ ds.n(l.value) }}</b><em>{{ l.pct }}</em>
        </li>
      </ul>
    </div>
    <ng-template #empty><div class="pb-ring-empty"><i class="fa-solid fa-chart-pie"></i>{{ emptyText }}</div></ng-template>
  `,
  styleUrls: ['./ring-chart.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RingChartComponent implements OnChanges {
  @Input() items: RingItem[] = [];
  @Input() type: 'doughnut' | 'pie' = 'doughnut';
  @Input() height = '200px';
  @Input() emptyText = 'No data for this range';

  data: any = null;
  legend: { label: string; value: number; color: string; pct: string }[] = [];
  options: any;

  constructor(public ds: DashboardService) {}

  ngOnChanges(): void {
    const items = (this.items || []).map((i) => ({ ...i, value: Number(i.value) || 0 }));
    const total = items.reduce((s, i) => s + i.value, 0);
    this.legend = items.map((i) => ({ ...i, pct: this.ds.pct(i.value, total) }));
    this.data = total
      ? {
          labels: items.map((i) => i.label),
          datasets: [{ data: items.map((i) => i.value), backgroundColor: items.map((i) => i.color), borderWidth: 2, borderColor: '#fff', hoverOffset: 6 }],
        }
      : null;
    this.options = {
      responsive: true,
      maintainAspectRatio: false,
      cutout: this.type === 'pie' ? 0 : '68%',
      plugins: {
        legend: { display: false },
        tooltip: { callbacks: { label: (ctx: any) => ` ${ctx.label}: ${this.ds.n(ctx.parsed)} (${this.ds.pct(ctx.parsed, total)})` } },
      },
    };
  }
}
