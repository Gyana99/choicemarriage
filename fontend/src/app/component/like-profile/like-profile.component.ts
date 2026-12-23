import { Component, OnDestroy, OnInit } from '@angular/core';
import { Subscription } from 'rxjs';
import { switchMap } from 'rxjs/operators';
import { ToastrService } from 'ngx-toastr';
import { ApiParameterScript } from 'src/app/script/api-parameter';
import { AppService } from 'src/app/services/app.service';
import { CommonService } from 'src/app/services/common.service';
import { activityLabel, byNewest } from 'src/app/shared/pb-activity/activity-date';
import { MemberSummaryService, PbMemberSummary } from 'src/app/shared/pb-activity/member-summary.service';
import { PbListState } from 'src/app/shared/pb-activity/pb-activity-page.component';

interface LikeRow {
  /** user_like.id — the row the existing like toggle updates. */
  likeId: number;
  id: string;
  date: string;
  activity: string;
}

/** /v1/like-profile — profiles the logged-in member currently likes (user_like.isLiked = 1). */
@Component({
  selector: 'app-like-profile',
  templateUrl: './like-profile.component.html',
  styleUrls: ['./like-profile.component.scss'],
})
export class LikeProfileComponent implements OnInit, OnDestroy {
  state: PbListState = 'loading';
  LikeProfileList: LikeRow[] = [];
  summaries: Record<string, PbMemberSummary> = {};
  busyId: string | null = null;

  private loadSub?: Subscription;

  constructor(
    private app: AppService,
    private api: ApiParameterScript,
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
    const query = `SELECT id, liked_profile, isLiked, created_At FROM user_like
      WHERE liked_by_profile_id = '${this.app.authStatus.profile_id}' AND isLiked = 1`;
    let rows: LikeRow[] = [];
    this.loadSub = this.api
      .fetchDataFormQuery(query)
      .pipe(
        switchMap((res: any) => {
          const seen = new Set<string>();
          rows = (res?.success || res?.status ? res.data || [] : [])
            .map((l: any) => ({
              likeId: l.id,
              id: l.liked_profile,
              date: l.created_At,
              activity: activityLabel('Liked', l.created_At),
            }))
            .filter((r: LikeRow) => !!r.id)
            .sort(byNewest((r: LikeRow) => r.date))
            .filter((r: LikeRow) => (seen.has(r.id) ? false : (seen.add(r.id), true)));
          return this.summaryService.fetch(rows.map((r) => r.id));
        })
      )
      .subscribe({
        next: (summaries) => {
          this.summaries = summaries;
          this.LikeProfileList = rows;
          this.state = rows.length ? 'ready' : 'empty';
        },
        error: () => (this.state = 'error'),
      });
  }

  unlike(row: LikeRow) {
    if (this.busyId) return;
    this.busyId = row.id;
    const updateData = { data: { isLiked: 0 }, whereConditions: { id: row.likeId } };
    this.api.updatedata('user_like', updateData).subscribe({
      next: (res: any) => {
        this.busyId = null;
        if (res?.success) {
          this.LikeProfileList = this.LikeProfileList.filter((x) => x.id !== row.id);
          if (!this.LikeProfileList.length) this.state = 'empty';
          this.alert.success(`You no longer like ${row.id}.`, 'Likes');
        } else {
          this.alert.error(res?.message || 'Could not update your like. Please try again.', 'Likes');
        }
      },
      error: () => {
        this.busyId = null;
        this.alert.error('Could not update your like. Please try again.', 'Likes');
      },
    });
  }

  message(id: string) {
    this.commonService.initiateChatConnection({ user_id: id, viewed_profile_id: id });
  }

  trackById(_i: number, r: LikeRow) {
    return r.id;
  }
}
