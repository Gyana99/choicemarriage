import { ChangeDetectionStrategy, Component, Input, OnChanges } from '@angular/core';
import { AppService } from 'src/app/services/app.service';
import { PbMemberSummary } from './member-summary.service';

export type PbStatusTone = 'success' | 'pending' | 'muted' | 'brand';

/**
 * Compact horizontal candidate card used on every candidate list (matches, activity, contacts,
 * shortlist, blocked, requests, likes, match dashboard rails).
 * Pages pass the member ID, optional summary, an activity line and a status chip, and
 * project their own buttons (`<ng-container pbCardActions>`): actions and API calls stay
 * in the page.
 */
@Component({
  selector: 'pb-member-card',
  templateUrl: './pb-member-card.component.html',
  styleUrls: ['./pb-member-card.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PbMemberCardComponent implements OnChanges {
  @Input() memberId = '';
  @Input() summary: PbMemberSummary | null | undefined;
  /** Image file name from the activity row, used until/unless the summary has one. */
  @Input() imageFile: string | null | undefined;
  /** Optional display name (only where the page already showed it). */
  @Input() name: string | null | undefined;
  /** e.g. "Viewed today". */
  @Input() activity = '';
  @Input() activityIcon = 'fa-regular fa-clock';
  @Input() statusLabel = '';
  @Input() statusTone: PbStatusTone = 'brand';
  @Input() statusIcon = '';
  /** Make the photo/ID a link to the member profile (the profile route keeps its own guards). */
  @Input() linkable = true;
  @Input() busy = false;
  /**
   * Premium Matches: show the member's actual plan name ("Gold Member") with a champagne-gold
   * accent — only while the plan is active. Off by default, so other pages keep the generic badge.
   */
  @Input() planBadge = false;

  // stable, precomputed view fields
  imageUrl = '';
  gender: string | null = null;
  age = '';
  height = '';
  marital = '';
  community = '';
  profession = '';
  education = '';
  location = '';
  premium = false;
  verified = false;
  planLabel = '';
  /** Member set their profile to private (indicator only — photo handling is unchanged). */
  privateProfile = false;

  constructor(private app: AppService) {}

  get link(): string {
    return '/v1/member-profile/' + this.memberId;
  }

  ngOnChanges(): void {
    const s = this.summary || ({} as PbMemberSummary);
    const file = this.clean(s.user_profile_image) || this.clean(this.imageFile);
    this.imageUrl = file ? this.app.getFilePath() + file : '';
    this.gender = this.clean(s.user_gender) || null;
    this.age = this.ageOf(s.user_dob);
    this.height = this.heightOf(s.user_height);
    this.marital = this.clean(s.user_marital_status);
    this.community = [this.clean(s.user_religion), this.clean(s.user_caste), this.clean((s as any).user_mother_toungh)]
      .filter(Boolean)
      .join(' · ');
    this.profession = this.clean(s.user_deg) || this.clean(s.user_occupation);
    this.education = this.clean(s.user_highest_education);
    const city = this.clean(s.user_city) || this.clean(s.user_Permanent_city);
    const state = this.clean(s.user_state) || this.clean(s.user_Permanent_state);
    this.location = [city, state].filter(Boolean).join(', ');
    this.premium = !!s.user_membership_plan_type && !/^free$/i.test(String(s.user_membership_plan_type));
    this.verified = s.user_status === 'Approved';
    this.privateProfile = String((s as any).user_privacy || '').toLowerCase() === 'private';
    this.planLabel = '';
    if (this.planBadge && this.premium) {
      const active = this.isActive(s.user_membership_plan_active);
      // unknown (field not returned) keeps the old behaviour; explicitly inactive = no premium badge
      if (active === false) this.premium = false;
      else this.planLabel = this.planName(String(s.user_membership_plan_type)) + ' Member';
    }
  }

  private isActive(v: any): boolean | null {
    if (v === undefined || v === null || v === '') return null;
    if (v === true || v === 1 || v === '1' || v === '\u0001') return true;
    if (v === false || v === 0 || v === '0' || v === '\u0000') return false;
    if (typeof v === 'object' && Array.isArray(v.data)) return v.data[0] === 1; // Buffer-like
    return null;
  }

  /** "Give_2_Get_20" -> "Give 2 Get 20", "gold" -> "Gold". */
  private planName(t: string): string {
    const n = t.replace(/_/g, ' ').trim();
    return n.charAt(0).toUpperCase() + n.slice(1);
  }

  private clean(v: any): string {
    if (v === null || v === undefined) return '';
    const t = String(v).trim();
    return !t || /^(na|null|undefined|nan|no_profile_picture_found\.jpg)$/i.test(t) ? '' : t;
  }

  private ageOf(dob: any): string {
    const d = new Date(dob);
    if (!dob || isNaN(d.getTime())) return '';
    const now = new Date();
    let a = now.getFullYear() - d.getFullYear();
    if (now.getMonth() < d.getMonth() || (now.getMonth() === d.getMonth() && now.getDate() < d.getDate())) a--;
    return a > 17 && a < 100 ? `${a} yrs` : '';
  }

  /** Height is stored in cm (same conversion as Search Match). */
  private heightOf(cm: any): string {
    const n = Number(cm);
    if (!n || n < 100 || n > 250) return '';
    const totalIn = Math.round(n / 2.54);
    return `${Math.floor(totalIn / 12)} ft ${totalIn % 12} in`;
  }
}
