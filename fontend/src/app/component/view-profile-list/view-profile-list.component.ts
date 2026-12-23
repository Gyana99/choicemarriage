import { Component, OnDestroy, OnInit } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { Subscription } from 'rxjs';
import { switchMap } from 'rxjs/operators';
import { ApiParameterScript } from 'src/app/script/api-parameter';
import { AppService } from 'src/app/services/app.service';
import { CommonService } from 'src/app/services/common.service';
import { activityLabel, byNewest } from 'src/app/shared/pb-activity/activity-date';
import { MemberSummaryService, PbMemberSummary } from 'src/app/shared/pb-activity/member-summary.service';
import { PbListState } from 'src/app/shared/pb-activity/pb-activity-page.component';

interface ViewRow {
  id: string;
  image: string;
  activity: string;
  date: string;
}

/** /v1/activity/my_view_profile_list and /v1/activity/who_view_my_profile_list */
@Component({
  selector: 'app-view-profile-list',
  templateUrl: './view-profile-list.component.html',
  styleUrls: ['./view-profile-list.component.scss'],
})
export class ViewProfileListComponent implements OnInit, OnDestroy {
  operationType = '';
  state: PbListState = 'loading';
  rows: ViewRow[] = [];
  summaries: Record<string, PbMemberSummary> = {};

  private paramSub?: Subscription;
  private loadSub?: Subscription;

  constructor(
    private AppService: AppService,
    private ApiParameterScript: ApiParameterScript,
    private commonService: CommonService,
    private summaryService: MemberSummaryService,
    private router: ActivatedRoute
  ) {}

  get mine(): boolean {
    return this.operationType === 'my_view_profile_list';
  }

  ngOnInit(): void {
    this.paramSub = this.router.params.subscribe((p: any) => {
      this.operationType = p.view_profile_type;
      this.load();
    });
  }

  ngOnDestroy(): void {
    this.paramSub?.unsubscribe();
    this.loadSub?.unsubscribe();
  }

  load() {
    this.loadSub?.unsubscribe();
    this.state = 'loading';
    this.rows = [];
    const me = this.AppService.authStatus.profile_id;
    // same table and filters as before
    const apiData = this.mine
      ? { projection: ['*'], whereConditions: { profile_view_by_profile_id: me } }
      : { projection: ['*'], whereConditions: { viewed_profile_id: me } };

    let rows: ViewRow[] = [];
    this.loadSub = this.ApiParameterScript.fetchdata('user_activities_for_view_profile', apiData)
      .pipe(
        switchMap((res: any) => {
          const seen = new Set<string>();
          rows = (res?.success ? res.data || [] : [])
            .map((i: any) => {
              const date = i.modify_date_time || i.created_At;
              return {
                id: this.mine ? i.viewed_profile_id : i.profile_view_by_profile_id,
                image: this.mine ? i.viewed_profile_picture : i.profile_view_by_profile_picture,
                date,
                activity: activityLabel(this.mine ? 'Viewed' : 'Visited your profile', date),
              } as ViewRow;
            })
            .filter((r: ViewRow) => r.id && r.id !== me)
            .sort(byNewest((r: ViewRow) => r.date))
            .filter((r: ViewRow) => (seen.has(r.id) ? false : (seen.add(r.id), true)));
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

  message(id: string) {
    // initiateChatConnection reads both fields; both must be the other member
    this.commonService.initiateChatConnection({ user_id: id, viewed_profile_id: id });
  }

  trackById(_i: number, r: ViewRow) {
    return r.id;
  }
}
