import { Component, OnDestroy, OnInit } from '@angular/core';
import { Subscription } from 'rxjs';
import { switchMap } from 'rxjs/operators';
import Swal from 'sweetalert2';
import { ToastrService } from 'ngx-toastr';
import { ApiParameterScript } from 'src/app/script/api-parameter';
import { AppService } from 'src/app/services/app.service';
import { MemberSummaryService, PbMemberSummary } from 'src/app/shared/pb-activity/member-summary.service';
import { PbListState } from 'src/app/shared/pb-activity/pb-activity-page.component';

/**
 * /v1/ignore_profile_list — the member's block list (user_activities.user_block_list,
 * a comma-separated list of profile IDs). The table stores no dates or photos.
 */
@Component({
  selector: 'app-ignore-profile-list',
  templateUrl: './ignore-profile-list.component.html',
  styleUrls: ['./ignore-profile-list.component.scss'],
})
export class IgnoreProfileListComponent implements OnInit, OnDestroy {
  state: PbListState = 'loading';
  ignoreProfileData: string[] = [];
  summaries: Record<string, PbMemberSummary> = {};
  busyId: string | null = null;

  private loadSub?: Subscription;

  constructor(
    private AppService: AppService,
    private ApiParameterScript: ApiParameterScript,
    private alert: ToastrService,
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
      projection: ['user_block_list'],
      whereConditions: { user_id: this.AppService.authStatus.profile_id },
    };
    let ids: string[] = [];
    this.loadSub = this.ApiParameterScript.fetchdata('user_activities', apiData)
      .pipe(
        switchMap((res: any) => {
          const raw = res?.success && res.data?.length ? res.data[0].user_block_list : '';
          ids = Array.from(new Set(String(raw || '').split(',').map((s) => s.trim()).filter(Boolean)));
          return this.summaryService.fetch(ids);
        })
      )
      .subscribe({
        next: (summaries) => {
          this.summaries = summaries;
          this.ignoreProfileData = ids;
          this.state = ids.length ? 'ready' : 'empty';
        },
        error: () => (this.state = 'error'),
      });
  }

  /** Same update as before: write the list back without this ID (only after confirmation). */
  removeFromIgnoreList(profile_id: string) {
    if (this.busyId) return;
    Swal.fire({
      title: 'Unblock this member?',
      text: `${profile_id} will be removed from your block list.`,
      icon: 'question',
      showCancelButton: true,
      confirmButtonText: 'Unblock',
      cancelButtonText: 'Cancel',
      reverseButtons: true,
    }).then((r) => {
      if (!r.isConfirmed) return;
      this.busyId = profile_id;
      const remaining = this.ignoreProfileData.filter((id) => id !== profile_id);
      const updateData = {
        data: { user_block_list: remaining.join(',') },
        whereConditions: { user_id: this.AppService.authStatus.profile_id },
      };
      this.ApiParameterScript.updatedata('user_activities', updateData).subscribe({
        next: (res: any) => {
          this.busyId = null;
          if (res?.success) {
            this.ignoreProfileData = remaining;
            if (!remaining.length) this.state = 'empty';
            this.alert.success(`${profile_id} has been unblocked.`, 'Block list');
          } else {
            this.alert.error(res?.message || 'Could not unblock this member. Please try again.', 'Block list');
          }
        },
        error: () => {
          this.busyId = null;
          this.alert.error('Could not unblock this member. Please try again.', 'Block list');
        },
      });
    });
  }

  trackById(_i: number, id: string) {
    return id;
  }
}
