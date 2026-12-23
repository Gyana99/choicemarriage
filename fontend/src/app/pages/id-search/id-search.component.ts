import { Component, OnDestroy } from '@angular/core';
import { Router } from '@angular/router';
import { Subscription } from 'rxjs';
import { ApiParameterScript } from 'src/app/script/api-parameter';
import { AppService } from 'src/app/services/app.service';

/** Profile IDs look like "CMB2D3I8722" (some contain "@"). */
const ID_PATTERN = /^[A-Za-z0-9@._-]{4,40}$/;

/**
 * /id-search — looks the ID up (same `user_info` lookup the old sidebar box used, but only the
 * `user_id` column instead of the whole row) and opens /v1/member-profile/:user_id with the ID as
 * stored. That route keeps its own guards and permissions (photo/details, upgrade redirect).
 */
@Component({
  selector: 'app-id-search',
  templateUrl: './id-search.component.html',
  styleUrls: ['./id-search.component.scss'],
})
export class IdSearchComponent implements OnDestroy {
  profileId = '';
  error = '';
  busy = false;
  private sub?: Subscription;

  constructor(private api: ApiParameterScript, private app: AppService, private router: Router) {}

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
  }

  onInput() {
    if (this.error) this.error = '';
  }

  clear() {
    this.profileId = '';
    this.error = '';
  }

  search() {
    if (this.busy) return;
    const id = (this.profileId || '').trim();
    this.profileId = id;
    if (!id) {
      this.error = 'Please enter a profile ID.';
      return;
    }
    if (!ID_PATTERN.test(id)) {
      this.error = 'Profile IDs contain only letters and numbers, e.g. CMB2D3I8722.';
      return;
    }
    const mine = this.app.authStatus?.profile_id;
    if (mine && id.toUpperCase() === String(mine).toUpperCase()) {
      this.error = 'This is your own profile ID.';
      return;
    }

    this.busy = true;
    this.error = '';
    this.sub?.unsubscribe();
    this.sub = this.api
      .fetchdata('user_info', { projection: ['user_id'], whereConditions: { user_id: id } })
      .subscribe({
        next: (res: any) => {
          this.busy = false;
          const found = res?.success && res.data?.length ? res.data[0].user_id : null;
          if (!found) {
            this.error = `We couldn't find a profile with the ID "${id}". Please check it and try again.`;
            return;
          }
          this.router.navigate(['/v1/member-profile', found]);
        },
        error: () => {
          this.busy = false;
          this.error = 'We could not search right now. Please check your connection and try again.';
        },
      });
  }
}
