import { ChangeDetectionStrategy, Component, Input, OnChanges } from '@angular/core';
import { AppService } from 'src/app/services/app.service';
import { PbMemberSummary } from './member-summary.service';

/**
 * Vertical profile tile for match carousels (Recommended, Spotlight, Online, Premium,
 * Recently Joined): photo on top, then profile ID, age + height and a "View full profile"
 * button. Other profile facts stay on the profile page. The horizontal <pb-member-card>
 * used by list pages is unchanged.
 */
@Component({
  selector: 'pb-profile-tile',
  templateUrl: './pb-profile-tile.component.html',
  styleUrls: ['./pb-profile-tile.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PbProfileTileComponent implements OnChanges {
  @Input() memberId = '';
  @Input() summary: PbMemberSummary | null | undefined;

  imageUrl = '';
  gender: string | null = null;
  /** "28 Years, 5 ft 3 in" (either part may be missing). */
  facts = '';
  premium = false;

  constructor(private app: AppService) {}

  get link(): string {
    return '/v1/member-profile/' + this.memberId;
  }

  ngOnChanges(): void {
    const s = this.summary || ({} as PbMemberSummary);
    const file = clean(s.user_profile_image);
    this.imageUrl = file ? this.app.getFilePath() + file : '';
    this.gender = clean(s.user_gender) || null;
    this.facts = [ageOf(s.user_dob), heightOf(s.user_height)].filter(Boolean).join(', ');
    // same rule as the list card: a plan other than "free"; explicitly inactive plans get no badge
    this.premium = !!s.user_membership_plan_type && !/^free$/i.test(String(s.user_membership_plan_type))
      && !isInactive(s.user_membership_plan_active);
  }
}

function clean(v: any): string {
  if (v === null || v === undefined) return '';
  const t = String(v).trim();
  return !t || /^(na|null|undefined|nan|no_profile_picture_found\.jpg)$/i.test(t) ? '' : t;
}

function ageOf(dob: any): string {
  const d = new Date(dob);
  if (!dob || isNaN(d.getTime())) return '';
  const now = new Date();
  let a = now.getFullYear() - d.getFullYear();
  if (now.getMonth() < d.getMonth() || (now.getMonth() === d.getMonth() && now.getDate() < d.getDate())) a--;
  return a > 17 && a < 100 ? `${a} Years` : '';
}

/** Height is stored in cm (same conversion as the list card and Search Match). */
function heightOf(cm: any): string {
  const n = Number(cm);
  if (!n || n < 100 || n > 250) return '';
  const totalIn = Math.round(n / 2.54);
  return `${Math.floor(totalIn / 12)} ft ${totalIn % 12} in`;
}

/** bit(1) plan-active flag: only an explicit "off" counts (unknown keeps the badge). */
function isInactive(v: any): boolean {
  return v === false || v === 0 || v === '0' || v === '\u0000'
    || (typeof v === 'object' && v !== null && Array.isArray(v.data) && v.data[0] === 0);
}
