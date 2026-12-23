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

interface ShortRow {
  id: string;
  image: string;
  date: string;
  activity: string;
}

@Component({
  selector: 'app-shortlist-profile-list',
  templateUrl: './shortlist-profile-list.component.html',
  styleUrls: ['./shortlist-profile-list.component.scss'],
})
export class ShortlistProfileListComponent implements OnInit, OnDestroy {
  state: PbListState = 'loading';
  rows: ShortRow[] = [];
  summaries: Record<string, PbMemberSummary> = {};
  /** Member ID whose removal is in flight (blocks duplicate requests). */
  busyId: string | null = null;

  private loadSub?: Subscription;

  constructor(
    private AppService: AppService,
    private ApiParameterScript: ApiParameterScript,
    private alert: ToastrService,
    private commonService: CommonService,
    private summaryService: MemberSummaryService
  ) {}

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
      whereConditions: { shortlisted_by_user_id: this.AppService.authStatus.profile_id },
    };
    let rows: ShortRow[] = [];
    this.loadSub = this.ApiParameterScript.fetchdata('user_activities_for_shortlisted_profile', apiData)
      .pipe(
        switchMap((res: any) => {
          const seen = new Set<string>();
          rows = (res?.success ? res.data || [] : [])
            .map((p: any) => ({
              id: p.shortlist_user_id,
              image: p.shortlisted_profile_images,
              date: p.created_At,
              activity: activityLabel('Shortlisted', p.created_At),
            }))
            .filter((r: ShortRow) => !!r.id)
            .sort(byNewest((r: ShortRow) => r.date))
            .filter((r: ShortRow) => (seen.has(r.id) ? false : (seen.add(r.id), true)));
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

  remove(row: ShortRow) {
    if (this.busyId) return;
    Swal.fire({
      title: 'Remove from shortlist?',
      text: `${row.id} will be removed from your shortlist. You can shortlist them again from their profile.`,
      icon: 'question',
      showCancelButton: true,
      confirmButtonText: 'Remove',
      cancelButtonText: 'Keep',
      reverseButtons: true,
    }).then((r) => {
      if (!r.isConfirmed) return;
      this.busyId = row.id;
      // same request as before
      const apiData = {
        whereConditions: {
          shortlisted_by_user_id: this.AppService.authStatus.profile_id,
          shortlist_user_id: row.id,
        },
      };
      this.ApiParameterScript.deletedata('user_activities_for_shortlisted_profile', apiData).subscribe({
        next: (res: any) => {
          this.busyId = null;
          if (res?.success) {
            this.rows = this.rows.filter((x) => x.id !== row.id);
            if (!this.rows.length) this.state = 'empty';
            this.alert.success('Removed from your shortlist.', 'Shortlist');
          } else {
            this.alert.error(res?.message || 'Could not remove this profile. Please try again.', 'Shortlist');
          }
        },
        error: () => {
          this.busyId = null;
          this.alert.error('Could not remove this profile. Please try again.', 'Shortlist');
        },
      });
    });
  }

  message(id: string) {
    this.commonService.initiateChatConnection({ user_id: id, viewed_profile_id: id });
  }

  trackById(_i: number, r: ShortRow) {
    return r.id;
  }
}
