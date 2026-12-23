import { Component, OnInit } from '@angular/core';
import { ApiParameterScript } from 'src/app/script/api-parameter';
import { AppService } from 'src/app/services/app.service';

/**
 * Dashboard sidebar "My Membership" card.
 * Previously showed hardcoded sample values; now uses the same active-plan
 * query as the My Plan page (MyPlanComponent.getactiveplan).
 */
@Component({
  selector: 'app-package-information',
  templateUrl: './package-information.component.html',
  styleUrls: ['./package-information.component.scss'],
})
export class PackageInformationComponent implements OnInit {
  loading = true;
  plan: any = null;
  daysLeft: number | null = null;

  constructor(private ApiParameterScript: ApiParameterScript, private appService: AppService) {}

  ngOnInit(): void {
    const userId = this.appService.authStatus?.profile_id;
    if (!userId) {
      this.loading = false;
      return;
    }
    const query = `SELECT A.*,B.* FROM user_plan_deatils as A join membership_plan AS B
           ON A.user_plan_id = B.membership_plan_id WHERE
             A.active_status = 1 AND A.user_id = '${userId}'; `;
    this.ApiParameterScript.fetchDataFormQuery(query).subscribe({
      next: (res: any) => {
        if (res?.success && res['data']?.length > 0) {
          this.plan = res['data'][0];
          if (this.plan.plan_ending_date) {
            const ms = new Date(this.plan.plan_ending_date).getTime() - Date.now();
            this.daysLeft = Math.ceil(ms / 86400000);
          }
        }
        this.loading = false;
      },
      error: () => (this.loading = false),
    });
  }
}
