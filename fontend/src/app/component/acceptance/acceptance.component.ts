import { Component, OnDestroy, OnInit } from '@angular/core';
import { Subscription } from 'rxjs';
import { switchMap } from 'rxjs/operators';
import Swal from 'sweetalert2';
import { ToastrService } from 'ngx-toastr';
import { ApiParameterScript } from 'src/app/script/api-parameter';
import { AppService } from 'src/app/services/app.service';
import { CommonService } from 'src/app/services/common.service';
import { activityLabel, byNewest } from 'src/app/shared/pb-activity/activity-date';
import { MemberSummaryService, PbMemberSummary } from 'src/app/shared/pb-activity/member-summary.service';
import { PbListState } from 'src/app/shared/pb-activity/pb-activity-page.component';
import { PbStatusTone } from 'src/app/shared/pb-activity/pb-member-card.component';

type Decision = 'pending' | 'allowed' | 'declined';

interface RequestRow {
  id: string;
  name: string;
  image: string;
  date: string;
  activity: string;
  decision: Decision;
  raw: any;
}

/**
 * /v1/acceptance — requests from members to view the logged-in member's private profile
 * (user_activities_for_profile_privacy.acceptance_status: 'pending' | 'Allow' | 'Not Allow').
 */
@Component({
  selector: 'app-acceptance',
  templateUrl: './acceptance.component.html',
  styleUrls: ['./acceptance.component.scss'],
})
export class AcceptanceComponent implements OnInit, OnDestroy {
  state: PbListState = 'loading';
  rows: RequestRow[] = [];
  summaries: Record<string, PbMemberSummary> = {};
  busyId: string | null = null;

  readonly statusText: Record<Decision, string> = { pending: 'Pending', allowed: 'Allowed', declined: 'Declined' };
  readonly statusTone: Record<Decision, PbStatusTone> = { pending: 'pending', allowed: 'success', declined: 'muted' };
  readonly statusIcon: Record<Decision, string> = {
    pending: 'fa-regular fa-clock',
    allowed: 'fa-solid fa-circle-check',
    declined: 'fa-solid fa-circle-xmark',
  };

  private loadSub?: Subscription;

  constructor(
    private AppService: AppService,
    private ApiParameterScript: ApiParameterScript,
    private CommonService: CommonService,
    private alert: ToastrService,
    private summaryService: MemberSummaryService
  ) {}

  get pendingCount(): number {
    return this.rows.filter((r) => r.decision === 'pending').length;
  }

  ngOnInit(): void {
    this.load();
  }

  ngOnDestroy(): void {
    this.loadSub?.unsubscribe();
  }

  load() {
    this.loadSub?.unsubscribe();
    this.state = 'loading';
    const apiData = {
      projection: ['*'],
      whereConditions: { requested_to_profile_id: this.AppService.authStatus.profile_id },
    };
    let rows: RequestRow[] = [];
    this.loadSub = this.ApiParameterScript.fetchdata('user_activities_for_profile_privacy', apiData)
      .pipe(
        switchMap((res: any) => {
          rows = (res?.success ? res.data || [] : [])
            .map((p: any) => ({
              id: p.request_by_profile_id,
              name: (p.request_by_name || '').trim(),
              image: p.requested_by_profile_img,
              date: p.created_At,
              activity: activityLabel('Requested', p.created_At),
              decision: this.decisionOf(p.acceptance_status),
              raw: p,
            }))
            .filter((r: RequestRow) => !!r.id)
            .sort(byNewest((r: RequestRow) => r.date));
          return this.summaryService.fetch(rows.map((r) => r.id));
        })
      )
      .subscribe({
        next: (summaries) => {
          this.summaries = summaries;
          this.rows = rows;
          this.state = rows.length ? 'ready' : 'empty';
        },
        error: () => (this.state = 'error'),
      });
  }

  private decisionOf(v: any): Decision {
    const s = String(v || '').trim().toLowerCase();
    if (s === 'allow') return 'allowed';
    if (s === 'not allow') return 'declined';
    return 'pending';
  }

  /** Same update as before ('Allow' | 'Not Allow'); never automatic. */
  allow(row: RequestRow, status: 'Allow' | 'Not Allow') {
    if (this.busyId) return;
    const go = () => {
      this.busyId = row.id;
      const apiData = {
        data: { acceptance_status: status },
        whereConditions: {
          request_by_profile_id: row.id,
          requested_to_profile_id: this.AppService.authStatus.profile_id,
        },
      };
      this.ApiParameterScript.updatedata('user_activities_for_profile_privacy', apiData).subscribe({
        next: (res: any) => {
          this.busyId = null;
          if (res?.success) {
            // The "accepted your request" notification is only sent for Allow
            // (it used to be sent for Not Allow as well).
            if (status === 'Allow') {
              this.CommonService.createNotification(
                { user_id: row.id },
                'PROFILE_PRIVATE_ACCOUNT_ACCEPT_NOTIFICATION_OPERATION',
                'Is accept your request to view profile'
              );
            }
            row.decision = status === 'Allow' ? 'allowed' : 'declined';
            this.rows = [...this.rows];
            this.alert.success(status === 'Allow' ? `${row.id} can now view your profile.` : `Request from ${row.id} declined.`, 'Requests');
          } else {
            this.alert.error(res?.message || 'Could not update this request. Please try again.', 'Requests');
          }
        },
        error: () => {
          this.busyId = null;
          this.alert.error('Could not update this request. Please try again.', 'Requests');
        },
      });
    };

    if (status === 'Not Allow') {
      Swal.fire({
        title: 'Decline this request?',
        text: `${row.id} will not be able to view your private profile.`,
        icon: 'question',
        showCancelButton: true,
        confirmButtonText: 'Decline',
        cancelButtonText: 'Cancel',
        reverseButtons: true,
      }).then((r) => r.isConfirmed && go());
    } else {
      go();
    }
  }

  trackById(_i: number, r: RequestRow) {
    return r.id;
  }
}
