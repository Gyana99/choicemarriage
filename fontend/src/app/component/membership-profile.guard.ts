import { Injectable } from '@angular/core';
import { ActivatedRouteSnapshot, CanActivate, Router, UrlTree } from '@angular/router';
import { firstValueFrom, of } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { MembershipService } from '../services/membership.service';

/**
 * Member profile: ask the server whether the profile may be opened (read-only, nothing deducted)
 * before leaving the current page. Blocked (no plan, expired, profile views used up) -> the upgrade
 * prompt, and the navigation is cancelled, so "Maybe Later" leaves the member where they were.
 * Opening the page counts the view (MemberProfileComponent -> /membership/profileView).
 *
 * Replaces the old check on PROFILE_PHOTO / PROFILE_DETAILS permissions, which were worked out in
 * the browser from the counters and sent every member with 0 views left to /v1/upgrade/plan, even
 * for a profile they had already paid to see.
 */
@Injectable({ providedIn: 'root' })
export class MembershipProfileGuard implements CanActivate {
  constructor(private membership: MembershipService, private router: Router) {}

  async canActivate(route: ActivatedRouteSnapshot): Promise<boolean | UrlTree> {
    const id = route.paramMap.get('user_id') || '';
    if (!id) return true;
    const r = await firstValueFrom(this.membership.check('profile_view', id).pipe(catchError(() => of(null))), { defaultValue: null });
    if (!r || !this.membership.isBlocked(r)) return true; // the page and the server decide the rest
    const upgrading = await this.membership.showUpgradePrompt(r);
    if (upgrading) return false;
    // Opened by URL (nothing to stay on): go to the matches instead of a blank page.
    return this.router.navigated ? false : this.router.parseUrl('/v1/search_match');
  }
}
