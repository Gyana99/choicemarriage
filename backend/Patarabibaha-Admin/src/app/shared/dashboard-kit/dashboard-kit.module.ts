import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { ChartModule } from 'primeng/chart';
import { StatCardComponent } from './stat-card/stat-card.component';
import { PanelComponent } from './panel/panel.component';
import { RingChartComponent } from './ring-chart/ring-chart.component';
import { PeriodFilterComponent } from './period-filter/period-filter.component';
import { RecentListComponent } from './recent-list/recent-list.component';
import { ApprovalCenterComponent } from './approval-center/approval-center.component';

/** Building blocks of the landing page and the analytics dashboard. */
@NgModule({
  declarations: [StatCardComponent, PanelComponent, RingChartComponent, PeriodFilterComponent, RecentListComponent, ApprovalCenterComponent],
  imports: [CommonModule, FormsModule, RouterModule, ChartModule],
  exports: [StatCardComponent, PanelComponent, RingChartComponent, PeriodFilterComponent, RecentListComponent, ApprovalCenterComponent, ChartModule],
})
export class DashboardKitModule {}
