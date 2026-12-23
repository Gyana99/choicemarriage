
import { ChangeDetectionStrategy, ChangeDetectorRef, Component, ElementRef, Input, NgZone, OnDestroy, OnInit, Output, ViewChild } from '@angular/core';
import { Subject, Subscription } from 'rxjs';
import { takeUntil } from 'rxjs/operators';
import * as _ from 'lodash';
import { BlockUI, NgBlockUI } from 'ng-block-ui';
import { ApiParameterScript } from 'src/app/script/api-parameter';
import { AppService } from 'src/app/services/app.service';
import Party from 'party-js';
import { CommonService } from 'src/app/services/common.service';
import { SharedDataService } from 'src/app/shared/shared-data-service.service';

let railSeq = 0;

/**
 * Last list per member + list type, kept for the session. Re-entering Find Matches or switching the
 * caste tab renders the rail at once; lists older than RAIL_FRESH_MS are refreshed in the background.
 */
const railCache = new Map<string, { list: any[]; at: number }>();
const RAIL_FRESH_MS = 2 * 60 * 1000;
const RAIL_MAX_MS = 15 * 60 * 1000;

@Component({
  selector: 'app-recommended-matches-profile',
  templateUrl: './recommended-matches-profile.component.html',
  styleUrls: ['./recommended-matches-profile.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class RecommendedMatchesProfileComponent implements OnInit, OnDestroy {

  @BlockUI() blockUI: NgBlockUI;
  @Input() sectionNameRequired: boolean = true
  @Input() sectionName: String = "Recommended Matches For You"
  // @Input() sectionCategory: String = "Vegetable"
  @Input() matchUserList: any[] = [];
  @Input() loadingSkeltonLoader: boolean = true;
  @Input() imageURL: string = ""
  @Input() nodataVisible: boolean = false
  @Input() link: any = '';
  @Output() count:number = 0;
  @Input() query: string = 'select'
  @Input() apiName: string = ''
  @Input() requiredApiCall: boolean = true
  @Input() sideScollView: boolean = true
  visible: boolean = false;
  imgURL: string = ""

  // ---- Previous / Next for the side-scroll slider ----
  readonly railId = 'pb-match-rail-' + ++railSeq;
  canPrev = false;
  canNext = false;
  private railEl?: HTMLElement;
  private railCleanup?: () => void;
  private destroy$ = new Subject<void>();
  private fetchSub?: Subscription;

  @ViewChild('rail') set rail(ref: ElementRef<HTMLElement> | undefined) {
    const el = ref?.nativeElement;
    if (el === this.railEl) return;
    this.railCleanup?.();
    this.railCleanup = undefined;
    this.railEl = el;
    // reset after this check (the heading above has already been rendered)
    if (!el) { Promise.resolve().then(() => this.setNav(false, false)); return; }
    // listeners outside Angular: change detection runs only when a button state changes
    this.zone.runOutsideAngular(() => {
      // at most one check per 60ms while scrolling/resizing (plus a final one when it stops)
      let timer: any = 0;
      const update = () => { if (!timer) timer = setTimeout(() => { timer = 0; this.updateNav(); }, 60); };
      el.addEventListener('scroll', update, { passive: true });
      const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(update) : undefined;
      ro?.observe(el);
      window.addEventListener('resize', update);
      update();
      this.railCleanup = () => {
        clearTimeout(timer);
        el.removeEventListener('scroll', update);
        ro?.disconnect();
        window.removeEventListener('resize', update);
      };
    });
  }

  constructor(
    private ApiParameterScript: ApiParameterScript,
    private AppService: AppService,
    private commonService: CommonService,
    private SharedDataService: SharedDataService,
    private zone: NgZone,
    private cdr: ChangeDetectorRef
  ) {
    this.imgURL = this.AppService.getFilePath()
  }

  ngOnInit(): void {
    if (this.requiredApiCall) {
      this.getDynamicApiCallForFetchData()
    } else {
      this.loadingSkeltonLoader = false
    }
  }

  like(data: any, index: number) {
    // this.blockUI.start("Please Wait...")
    data['isLiked'] = data['isLiked'] ? false : true;
    this.matchUserList[index] = data;
    var like = document.getElementById(`profile_animation_id_${index}`);
    if (like != null && data['isLiked']) {
      Party.confetti(like, {
        // Specify further (optional) configuration here.
        count: Party.variation.range(10, 50),
        spread: 10,
        size: Party.variation.range(0.6, 1.4),
      });
    }
    this.matchUserList[index] = data;
    this.commonService.likeDislikeProfile(data)
  }


  getDynamicApiCallForFetchData() {
    // A fixed apiName (every current use) needs one request. Only an unset apiName follows the shared
    // endpoint subject. The old code subscribed to that subject for every rail and never unsubscribed,
    // so each later endpoint change re-fetched every rail ever created, including destroyed ones.
    if (this.apiName) {
      this.fetchRail(this.apiName);
      return;
    }
    this.AppService.generateApiEndPoint
      .pipe(takeUntil(this.destroy$))
      .subscribe((apiendpoint: string) => this.fetchRail(apiendpoint));
  }

  private fetchRail(api: string) {
    this.fetchSub?.unsubscribe();
    const userId = this.AppService.authStatus?.profile_id;
    const key = `${userId}|${api}`;
    const cached = railCache.get(key);
    const age = cached ? Date.now() - cached.at : Infinity;
    if (cached && age < RAIL_MAX_MS) {
      // render the remembered list now; tiles are keyed by member id, so a refresh only patches changes
      this.matchUserList = cached.list;
      this.loadingSkeltonLoader = false;
      this.cdr.markForCheck();
      if (age < RAIL_FRESH_MS) return;
    } else {
      this.loadingSkeltonLoader = true;
      this.matchUserList = [];
      this.cdr.markForCheck();
    }
    const showSkeleton = this.loadingSkeltonLoader;
    this.fetchSub = this.ApiParameterScript.getmatches({ user_id: userId }, api).subscribe(
      (matchData: any) => {
        const list = matchData?.success && matchData['data']?.length > 0 ? matchData['data'] : [];
        railCache.set(key, { list, at: Date.now() });
        this.matchUserList = list;
        this.loadingSkeltonLoader = false;
        this.cdr.markForCheck();
      },
      () => {
        // a failed background refresh keeps the list already on screen
        if (showSkeleton) this.matchUserList = [];
        this.loadingSkeltonLoader = false;
        this.cdr.markForCheck();
      }
    );
  }

  /** Scrolls by the number of tiles fully in view, so the next tile lands at the left edge. */
  slide(dir: 1 | -1) {
    const el = this.railEl;
    if (!el) return;
    const first = el.firstElementChild as HTMLElement | null;
    const gap = parseFloat(getComputedStyle(el).columnGap) || 0;
    const step = first ? first.getBoundingClientRect().width + gap : 0;
    const whole = step ? Math.max(1, Math.floor((el.clientWidth + gap) / step)) : 0;
    const by = whole ? whole * step : el.clientWidth * 0.9;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    el.scrollBy({ left: dir * Math.max(by, 1), behavior: reduce ? 'auto' : 'smooth' });
  }

  private updateNav() {
    const el = this.railEl;
    if (!el) return;
    const max = el.scrollWidth - el.clientWidth;
    // scrollLeft is negative in right-to-left layouts; the 8px tolerance covers the
    // rail's padding / scroll-snap resting point at either end
    const pos = Math.abs(el.scrollLeft);
    const edge = 8;
    this.setNav(max > edge && pos > edge, max > edge && pos < max - edge);
  }

  private setNav(prev: boolean, next: boolean) {
    if (prev === this.canPrev && next === this.canNext) return;
    this.zone.run(() => { this.canPrev = prev; this.canNext = next; this.cdr.markForCheck(); });
  }

  ngOnDestroy(): void {
    this.railCleanup?.();
    this.destroy$.next();
    this.destroy$.complete();
    this.fetchSub?.unsubscribe();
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
