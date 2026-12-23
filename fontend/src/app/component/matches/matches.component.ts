import { Component, OnDestroy, OnInit } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { Subscription } from 'rxjs';
import { BlockUI, NgBlockUI } from 'ng-block-ui';
import { ApiParameterScript } from 'src/app/script/api-parameter';
import { AppService } from 'src/app/services/app.service';
import { CommonService } from 'src/app/services/common.service';
import { PbListState } from 'src/app/shared/pb-activity/pb-activity-page.component';

type SortBy = 'default' | 'age_asc' | 'age_desc';

/**
 * Match lists: the list (in its received order — Recommended is
 * reshuffled by the API on every call), sort choice and scroll position are kept in memory for
 * a short time, so coming back from a member profile shows the same list at the same place.
 */
interface RecommendCache {
  userId: string;
  searchType: string;
  list: any[];
  sortBy: SortBy;
  scrollY: number;
  at: number;
}
let recommendCache: RecommendCache | null = null;
const CACHE_MS = 10 * 60 * 1000;

/** Layout config for a match list (every search_type uses the compact card layout). */
interface EnhancedView {
  icon: string;
  iconAccent?: 'gold';
  title: string;
  lead: string;
  sortDefaultLabel: string;
  activity: string;
  activityIcon: string;
  /** Show the member's plan name ("Gold Member") with a gold accent instead of the generic badge. */
  planBadge: boolean;
  refresh: boolean;
  emptyIcon: string;
  emptyTitle: string;
  emptyText: string;
  emptyLink: string;
  emptyLinkLabel: string;
  emptyLink2?: string;
  emptyLink2Label?: string;
  /** Mark cards whose member is online right now (row field online_status = 1). */
  onlineMark?: boolean;
}

const EMPTY_TITLE = 'No Matching Profiles Found';
const EMPTY_TEXT = 'Explore other matches or adjust your preferences.';

/**
 * Activity lines only where the API guarantees them. The online lists add offline members when fewer than
 * five are online, so "Online now" is shown per card from that member's own online_status.
 * Kinds of list the API offers; each exists for all members, your caste ("byCast…") and other castes ("byOtherCast…"). */
type Kind = 'recommend' | 'spotlight' | 'online' | 'premium' | 'recent' | 'free';
type Scope = 'all' | 'own' | 'other';

const KIND: Record<Kind, { icon: string; gold?: boolean; name: string; what: string; activity: string; activityIcon: string; plan?: boolean; shuffled?: boolean; online?: boolean }> = {
  recommend: { icon: 'fa-solid fa-heart-circle-check', name: 'Recommended Matches', what: 'profiles that match your partner preferences', activity: 'Matches your preferences', activityIcon: 'fa-solid fa-heart-circle-check', shuffled: true },
  spotlight: { icon: 'fa-solid fa-star', gold: true, name: 'Spotlight', what: 'profiles featured in the spotlight', activity: 'In the spotlight', activityIcon: 'fa-solid fa-star' },
  online: { icon: 'fa-solid fa-signal', name: 'Online Matches', what: 'online members', activity: '', activityIcon: '', online: true },
  premium: { icon: 'fa-solid fa-crown', gold: true, name: 'Premium Matches', what: 'premium member profiles', activity: '', activityIcon: '', plan: true },
  recent: { icon: 'fa-solid fa-user-plus', name: 'Recently Joined', what: 'members who joined recently', activity: '', activityIcon: '' },
  free: { icon: 'fa-solid fa-users', name: 'Matches', what: 'member profiles', activity: '', activityIcon: '' },
};

/** search_type → kind + scope, exactly the backend route names. */
const TYPES: Record<string, [Kind, Scope]> = {
  matches: ['free', 'all'],
  spotlight: ['spotlight', 'all'],
  getOnlinedata: ['online', 'all'],
  RecentlyJoinedMatches: ['recent', 'all'],
  byCastmatchesforindivisual: ['recommend', 'own'],
  byCastgetSpotlightdata: ['spotlight', 'own'],
  byCastgetOnlinedata: ['online', 'own'],
  byCastpremimusMatches: ['premium', 'own'],
  byCastRecentlyJoinedMatches: ['recent', 'own'],
  byCastFreeMatches: ['free', 'own'],
  byOtherCastmatchesforindivisual: ['recommend', 'other'],
  byOtherCastgetSpotlightdata: ['spotlight', 'other'],
  byOtherCastgetOnlinedata: ['online', 'other'],
  byOtherCastpremimusMatches: ['premium', 'other'],
  byOtherCastRecentlyJoinedMatches: ['recent', 'other'],
  byOtherCastFreeMatches: ['free', 'other'],
};

function buildView(kind: Kind, scope: Scope): EnhancedView {
  const k = KIND[kind];
  let title = k.name;
  let lead = `Discover ${k.what}.`;
  if (scope === 'own') {
    title = kind === 'recommend' ? 'Caste-Based Matches' : `${k.name} · Your Caste`;
    lead =
      kind === 'recommend'
        ? 'Discover potential matches from the castes in your partner preferences.'
        : `Discover ${k.what} from the castes in your partner preferences.`;
  } else if (scope === 'other') {
    title = kind === 'recommend' ? 'Other Caste Matches' : `${k.name} · Other Castes`;
    lead =
      kind === 'recommend'
        ? 'Discover potential matches from castes outside your partner preferences.'
        : `Discover ${k.what} from castes outside your partner preferences.`;
  }
  return {
    icon: k.icon,
    iconAccent: k.gold ? 'gold' : undefined,
    title,
    lead,
    sortDefaultLabel: k.shuffled ? 'Recommended order' : 'Default order',
    activity: k.activity,
    activityIcon: k.activityIcon,
    planBadge: !!k.plan,
    refresh: !!k.shuffled,
    emptyIcon: k.icon,
    emptyTitle: EMPTY_TITLE,
    emptyText: EMPTY_TEXT,
    emptyLink: '/v1/search_match',
    emptyLinkLabel: 'Explore all matches',
    emptyLink2: '/v1/my-preference',
    emptyLink2Label: 'Adjust preferences',
    onlineMark: !!k.online,
  };
}

const VIEWS: Record<string, EnhancedView> = {
  // approved earlier — unchanged
  recommend_matches: {
    icon: 'fa-solid fa-heart-circle-check',
    title: 'Recommended Matches',
    lead: 'Discover profiles recommended for you based on your partner preferences.',
    sortDefaultLabel: 'Recommended order',
    activity: 'Matches your preferences',
    activityIcon: 'fa-solid fa-heart-circle-check',
    planBadge: false,
    refresh: true,
    emptyIcon: 'fa-regular fa-heart',
    emptyTitle: 'No recommended matches yet',
    emptyText: 'We could not find profiles that match all your partner preferences right now. Try widening your preferences or explore other matches.',
    emptyLink: '/v1/search_match',
    emptyLinkLabel: 'Explore all matches',
  },
  premium_matches: {
    icon: 'fa-solid fa-crown',
    iconAccent: 'gold',
    title: 'Premium Matches',
    lead: 'Discover premium member profiles that match your partner preferences.',
    sortDefaultLabel: 'Default order',
    activity: '',
    activityIcon: '',
    planBadge: true,
    refresh: false,
    emptyIcon: 'fa-solid fa-crown',
    emptyTitle: 'No premium matches available',
    emptyText: 'There are no premium members matching your partner preferences at the moment. Explore other profiles to discover your potential partner.',
    emptyLink: '/v1/search_match',
    emptyLinkLabel: 'Explore all matches',
    emptyLink2: '/v1/search_match/recommend_matches',
    emptyLink2Label: 'Recommended matches',
  },
};
for (const t of Object.keys(TYPES)) VIEWS[t] = buildView(TYPES[t][0], TYPES[t][1]);
/** Unknown / future search types still get the compact layout. */
const FALLBACK_VIEW = buildView('free', 'all');

@Component({
  selector: 'app-matches',
  templateUrl: './matches.component.html',
  styleUrls: ['./matches.component.scss'],
})
export class MatchesComponent implements OnInit, OnDestroy {
  @BlockUI() blockUI: NgBlockUI;
  // **************************
  matchUserList: any[] = [];
  matchTaitel: any = '';
  loading = true;
  sortBy: SortBy = 'default';
  imgURL = '';

  searchType = '';
  /** Recommended Matches view state (other match lists keep their original template). */
  recState: PbListState = 'loading';
  /** Stable array for the recommended grid (recomputed on load / sort change, not per change detection). */
  recList: any[] = [];

  private paramSub?: Subscription;
  private loadSub?: Subscription;

  get isRecommend(): boolean {
    return this.searchType === 'recommend_matches';
  }

  /** Layout config for this list (stable object per search_type). */
  get view(): EnhancedView {
    return VIEWS[this.searchType] || FALLBACK_VIEW;
  }

  /** Client-side ordering of the results already returned by the API. */
  get sortedList(): any[] {
    return this.sortList(this.matchUserList, this.sortBy);
  }

  constructor(
    private router: ActivatedRoute,
    private app: AppService,
    private ApiParameterScript: ApiParameterScript,
    private commonService: CommonService
  ) {}

  ngOnInit(): void {
    this.imgURL = this.app.getFilePath();
    this.paramSub = this.router.params.subscribe((res: any) => {
      this.searchType = res.search_type;
      this.app.generateApiEndPoint.next(res.search_type);
      this.matchTaitel = this.titleFor(res.search_type);

      if (this.view && this.restoreRecommend()) return;
      this.load();
    });
  }

  ngOnDestroy(): void {
    if (this.view && this.recState === 'ready') {
      recommendCache = {
        userId: this.app.authStatus.profile_id,
        searchType: this.searchType,
        list: this.matchUserList,
        sortBy: this.sortBy,
        scrollY: window.scrollY,
        at: Date.now(),
      };
    }
    this.paramSub?.unsubscribe();
    this.loadSub?.unsubscribe();
  }

  /** Same request as before; recommendation order is whatever the API returns. */
  load() {
    this.loadSub?.unsubscribe();
    this.loading = true;
    this.recState = 'loading';
    this.matchUserList = [];
    this.recList = [];
    this.loadSub = this.ApiParameterScript.getmatches(
      { user_id: this.app.authStatus.profile_id },
      this.searchType
    ).subscribe(
      (matchData: any) => {
        this.loading = false;
        const rows = matchData?.success && matchData['data']?.length > 0 ? matchData['data'] : [];
        // never show the same member twice
        const seen = new Set<string>();
        this.matchUserList = rows.filter((p: any) => {
          const id = p?.user_id || p?.auth_ID;
          if (!id || seen.has(id)) return false;
          seen.add(id);
          return true;
        });
        this.recList = this.sortList(this.matchUserList, this.sortBy);
        this.recState = this.matchUserList.length ? 'ready' : 'empty';
      },
      (eror: any) => {
        this.loading = false;
        this.matchUserList = [];
        this.recList = [];
        this.recState = 'error';
      }
    );
  }

  /** Force a new recommendation list (drops the remembered one). */
  refreshRecommend() {
    recommendCache = null;
    this.load();
  }

  onSortChange(value: SortBy) {
    this.sortBy = value;
    this.recList = this.sortList(this.matchUserList, value);
  }

  private restoreRecommend(): boolean {
    const c = recommendCache;
    recommendCache = null;
    if (
      !c ||
      c.userId !== this.app.authStatus.profile_id ||
      c.searchType !== this.searchType ||
      Date.now() - c.at > CACHE_MS
    ) {
      return false;
    }
    this.matchUserList = c.list;
    this.sortBy = c.sortBy;
    this.recList = this.sortList(c.list, c.sortBy);
    this.loading = false;
    this.recState = c.list.length ? 'ready' : 'empty';
    // after the router's own scroll-to-top and the grid's first render
    // 'instant': the site sets `scroll-behavior: smooth` globally, which 'auto' would follow
    setTimeout(() => window.scrollTo({ top: c.scrollY, behavior: 'instant' as ScrollBehavior }), 60);
    return true;
  }

  private sortList(list: any[], sortBy: SortBy): any[] {
    if (sortBy === 'default') return list;
    const t = (p: any) => (p?.user_dob ? new Date(p.user_dob).getTime() : 0);
    // younger first = later DOB first
    return [...list].sort((a, b) => (sortBy === 'age_asc' ? t(b) - t(a) : t(a) - t(b)));
  }

  private titleFor(type: string): string {
    switch (type) {
      case 'premium_matches':
      case 'byCastpremimusMatches':
      case 'byOtherCastpremimusMatches':
        return 'Premium Recommended Matches';
      case 'RecentlyJoinedMatches':
      case 'byCastRecentlyJoinedMatches':
      case 'byOtherCastRecentlyJoinedMatches':
        return 'Recently Joined';
      case 'spotlight':
      case 'byOtherCastgetSpotlightdata':
      case 'byCastgetSpotlightdata':
        return 'Spotlight';
      case 'getOnlinedata':
      case 'byOtherCastgetOnlinedata':
      case 'byCastgetOnlinedata':
        return 'Online';
      default:
        return 'Recommended Matches';
    }
  }

  intialtedChat(profile: any) {
    this.commonService.initiateChatConnection(profile);
  }

  /** Recommended cards: the chat helper needs the other member in both fields. */
  message(profile: any) {
    const id = profile?.user_id || profile?.auth_ID;
    if (id) this.commonService.initiateChatConnection({ ...profile, user_id: id, viewed_profile_id: id });
  }

  isOnline(p: any): boolean {
    return String(p?.online_status) === '1';
  }

  trackById(_i: number, p: any) {
    return p?.user_id || p?.auth_ID;
  }

  hight(data:number){
    let flore = data * 0.0328084
    let inc = (data * 0.0328084 % 1) * 12;
    return Math.floor(flore)+' ft '+ Math.ceil(inc)+' in'
  }
}
