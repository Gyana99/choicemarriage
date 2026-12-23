import { AfterViewInit, ChangeDetectorRef, Component, ElementRef, NgZone, OnDestroy, OnInit, QueryList, ViewChild, ViewChildren } from '@angular/core';
import { NgbModal, NgbModalConfig } from '@ng-bootstrap/ng-bootstrap';
import { BlockUI, NgBlockUI } from 'ng-block-ui';
import { OwlOptions } from 'ngx-owl-carousel-o';
import { AuthService } from 'src/app/auth/auth.service';
import { RegistrationComponent } from 'src/app/shared/registration/registration.component';
import { ApiParameterScript } from 'src/app/script/api-parameter';
import { environment } from 'src/environments/environment';
import { AppService } from 'src/app/services/app.service';
import { waitForAuthProfile } from 'src/app/shared/profile-ready.util';
import { FormGroup, FormControl, Validators } from '@angular/forms';
import * as moment from 'moment';
import { ToastrService } from 'ngx-toastr';
import { ActivatedRoute, Router } from '@angular/router';
import { ForgetComponent } from 'src/app/auth/forget/forget.component';
import { AppInitializationServiceService } from 'src/app/services/app-initialization-service.service';
import { ApiService } from 'src/app/services/api.service';
import { AD_POSITION, Advertisement, AdvertisementService } from 'src/app/services/advertisement.service';
import { PageLoadingService } from 'src/app/services/page-loading.service';
import { Subscription } from 'rxjs';

/** Hero background photos (existing project photos, resized copies in assets/img/hero-slides). */
interface HeroSlide {
  src: string;
  srcset: string;
  position: string;
}
const HERO_SLIDES: HeroSlide[] = [
  {
    src: 'assets/img/hero-slides/wedding-hands-1920.jpg',
    srcset: 'assets/img/hero-slides/wedding-hands-960.jpg 960w, assets/img/hero-slides/wedding-hands-1920.jpg 1920w',
    position: '55% 45%',
  },
  {
    src: 'assets/img/hero-slides/wedding-couple-1920.jpg',
    srcset: 'assets/img/hero-slides/wedding-couple-960.jpg 960w, assets/img/hero-slides/wedding-couple-1920.jpg 1920w',
    position: '62% 30%',
  },
];
const HERO_SLIDE_MS = 5000;

@Component({
  selector: 'app-home',
  templateUrl: './home.component.html',
  styleUrls: ['./home.component.scss'],
})
export class HomeComponent implements OnInit, AfterViewInit, OnDestroy {
  @BlockUI() blockUI: NgBlockUI;

  isLogin: boolean = false;
  /** true from sign-in until the member area opens: the page shows only a loader */
  redirecting = false;
  authInfo: any;
  applik: any;
  homepagecontent: any;
  homepageicon: any;
  url: any = environment.filePath + 'logo_image/';
  urladv: any = environment.filePath + 'Advertisement/banner/';
  hide: boolean = true;
  loginForm = new FormGroup({
    userID: <any>new FormControl('', [Validators.required]),
    password: <any>new FormControl('', [Validators.required]),
  });
  redirectUrl: any;

  signAndRegisterBtnClick: boolean = true;
  maritalstatus: any[] = [];
  /** Success stories are optional content: skeleton cards while they load, never part of the preloader. */
  storiesLoading = true;
  private subs = new Subscription();
  private removeRetry?: () => void;
  urlsstory: any = environment.filePath + 'successstory/';
  whatsapp: any;
  adv2: Advertisement[] = [];
  adv1: Advertisement[] = [];
  city: any[] = [];
  latitude: number;
  longitude: number;
  // ---- hero background slider ----
  readonly heroSlides = HERO_SLIDES;
  /** Later slides get their src only after the first photo is shown (first photo loads first). */
  heroSlidesReady = false;
  /** Reduced motion: keep the first photo, no automatic rotation (the play button still works). */
  heroPaused = !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  @ViewChildren('heroSlide') private heroSlideEls!: QueryList<ElementRef<HTMLImageElement>>;
  private heroIndex = 0;
  private heroTimer: any = null;
  private onVisibility = () => (document.hidden ? this.stopHeroTimer() : this.startHeroTimer());

  // ---- Success stories slider (in the hero): Previous / Next ----
  storyCanPrev = false;
  storyCanNext = false;
  private storyRailEl?: HTMLElement;
  private storyRailCleanup?: () => void;
  @ViewChild('storyRail') set storyRail(ref: ElementRef<HTMLElement> | undefined) {
    const el = ref?.nativeElement;
    if (el === this.storyRailEl) return;
    this.storyRailCleanup?.();
    this.storyRailCleanup = undefined;
    this.storyRailEl = el;
    if (!el) return;
    this.zone.runOutsideAngular(() => {
      let timer: any = 0;
      const update = () => {
        if (timer) return;
        timer = setTimeout(() => {
          timer = 0;
          const max = el.scrollWidth - el.clientWidth;
          const prev = el.scrollLeft > 8;
          const next = el.scrollLeft < max - 8;
          if (prev !== this.storyCanPrev || next !== this.storyCanNext) {
            this.zone.run(() => {
              this.storyCanPrev = prev;
              this.storyCanNext = next;
              this.cdr.markForCheck();
            });
          }
        }, 60);
      };
      el.addEventListener('scroll', update, { passive: true });
      const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(update) : undefined;
      ro?.observe(el);
      addEventListener('resize', update);
      update();
      this.storyRailCleanup = () => {
        clearTimeout(timer);
        el.removeEventListener('scroll', update);
        ro?.disconnect();
        removeEventListener('resize', update);
      };
    });
  }
  // **************************
  constructor(
    config: NgbModalConfig,
    private modalService: NgbModal,
    private auth: AuthService,
    private ApiParameter: ApiParameterScript,
    private app: AppService,
    private alert: ToastrService,
    private activeRouter: ActivatedRoute,
    private router: Router,
    private AppInitializationServiceService: AppInitializationServiceService,
    private ApiService: ApiService,
    private advertisementService: AdvertisementService,
    private zone: NgZone,
    private cdr: ChangeDetectorRef,
    private pageLoading: PageLoadingService
  ) { }
  customOptionsMainBanner: OwlOptions = {
    loop: true,
    mouseDrag: true,
    touchDrag: true,
    pullDrag: true,
    dots: false,
    navSpeed: 1200,
    navText: ['&#8249', '&#8250;'],
    responsive: {
      0: {
        items: 1,
      },
      400: {
        items: 1,
      },
      760: {
        items: 1,
      },
      1000: {
        items: 1,
      },
    },
    nav: false,
    autoplay: true,
    autoplaySpeed: 1500,
  };

  customOptions: OwlOptions = {
    loop: true,
    mouseDrag: true,
    touchDrag: true,
    pullDrag: true,
    dots: true,
    navSpeed: 600,
    navText: ['&#8249', '&#8250;'],
    responsive: {
      0: {
        items: 1,
        margin: 10,
      },
      400: {
        items: 2,
        margin: 10,
      },
      760: {
        items: 3,
        margin: 10,
      },
      1000: {
        items: 4,
        margin: 10,
      },
    },
    nav: false,
  };
  /** Advertisement sliders: one whole banner per slide; looping, autoplay, dragging and dots only when there are 2+.
   *  Cached per slider and rebuilt only when its number of banners changes. */
  private adOpts: { [key: string]: { n: number; options: OwlOptions } } = {};
  get topAdOptions(): OwlOptions {
    return this.adOptions('top', this.adv1?.length || 0);
  }
  get bottomAdOptions(): OwlOptions {
    return this.adOptions('bottom', this.adv2?.length || 0);
  }
  private adOptions(key: string, n: number): OwlOptions {
    if (!this.adOpts[key] || this.adOpts[key].n !== n) {
      const many = n > 1;
      this.adOpts[key] = {
        n,
        options: {
          items: 1,
          margin: 0,
          loop: many,
          rewind: false,
          autoplay: many,
          autoplayTimeout: 4000,
          autoplayHoverPause: true,
          autoplaySpeed: 700,
          smartSpeed: 700,
          dragEndSpeed: 450,
          mouseDrag: many,
          touchDrag: many,
          pullDrag: many,
          dots: many,
          nav: false,
        },
      };
    }
    return this.adOpts[key].options;
  }

  ngOnInit(): void {
    this.city = [];
    this.promptForLocation();
    this.getAllData();
    this.redirectUrl =
      this.activeRouter.snapshot.queryParamMap.get('redirectUrl') || '/';
    // A guest who taps a member-only item (e.g. in the mobile bottom bar) is sent here by AuthGuard
    // with ?redirectUrl=…; show the Sign In panel instead of silently staying on the page.
    this.subs.add(this.activeRouter.queryParamMap.subscribe((q) => {
      const target = q.get('redirectUrl');
      if (target && !this.isLogin) {
        this.redirectUrl = target;
        this.openAuth(true);
      }
    }));
    this.applyConfig();
    // Settings refreshed after the page opened (background refresh, or a first visit that is still waiting).
    this.subs.add(this.AppInitializationServiceService.settingsUpdated.subscribe(() => this.applyConfig()));
    // Preloader Retry: re-request what the page is still missing.
    this.removeRetry = this.pageLoading.onRetry(() => {
      if (!this.app.appConfig) this.AppInitializationServiceService.loadSettings(true).subscribe({ error: () => {} });
      if (!this.maritalstatus.length && !this.storiesLoading) this.getAllData();
    });
    this.subs.add(this.auth.authCredential.subscribe((res: any) => {
      if (res) {
        this.isLogin = res.token ? true : false;
        this.authInfo = this.auth.getAuthStatus()
          ? this.auth.getAuthStatus()
          : res;
        if (this.isLogin && !this.redirecting) {
          // Show only the full-screen loader from now until the member area opens.
          this.redirecting = true;
          // wait for the stored profile, otherwise the member-area guard
          // wrongly sends every member to /v1/setup/profile
          const target = this.redirectUrl && this.redirectUrl !== '/' ? this.redirectUrl : '/v1/search_match';
          waitForAuthProfile(this.app).then(() => this.router.navigateByUrl(target));
        }
      }
    }));
  }

  /** Values the page takes from the admin settings (stored AppConfig), with the previous fallbacks. */
  private applyConfig(): void {
    const config = this.app.appConfig;
    this.applik = config?.socialMediaList?.application_link ?? {};
    this.homepagecontent =
      config?.homePageContent?.home_page_content ??
      '<h1>Connecting <span class="text-danger">Hearts <i class="fa-solid fa-hand-holding-heart" style="color: #ff0505;"></i></span> Creating Futures: Your Matrimonial Destiny!</h1>';
    this.homepageicon = config?.homePageMainImage?.image ?? 'relationship_cuple.png';
    this.whatsapp = config?.socialMediaList?.whatsapp_no;
  }

  // ---------------- Hero background slider ----------------
  ngAfterViewInit(): void {
    if (this.heroSlides.length < 2) return;
    const first = this.heroSlideEls.first?.nativeElement;
    const ready = () =>
      this.zone.run(() => {
        this.heroSlidesReady = true; // the other photos start loading only now
        this.startHeroTimer();
      });
    if (!first || (first.complete && first.naturalWidth)) setTimeout(ready);
    else {
      first.addEventListener('load', ready, { once: true });
      first.addEventListener('error', ready, { once: true });
    }
    document.addEventListener('visibilitychange', this.onVisibility);
  }

  ngOnDestroy(): void {
    this.subs.unsubscribe();
    this.removeRetry?.();
    this.storyRailCleanup?.();
    this.stopHeroTimer();
    document.removeEventListener('visibilitychange', this.onVisibility);
  }

  /** Scrolls the success stories by the number of cards fully in view. */
  slideStories(dir: 1 | -1) {
    const el = this.storyRailEl;
    if (!el) return;
    const first = el.firstElementChild as HTMLElement | null;
    const gap = parseFloat(getComputedStyle(el).columnGap) || 0;
    const step = first ? first.getBoundingClientRect().width + gap : 0;
    const by = step ? Math.max(1, Math.floor((el.clientWidth + gap) / step)) * step : el.clientWidth * 0.9;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    el.scrollBy({ left: dir * by, behavior: reduce ? 'auto' : 'smooth' });
  }

  toggleHeroSlider() {
    this.heroPaused = !this.heroPaused;
    this.heroPaused ? this.stopHeroTimer() : this.startHeroTimer();
  }

  /** One timer at most; runs outside Angular so a slide change does not trigger change detection. */
  private startHeroTimer() {
    if (this.heroTimer || this.heroPaused || !this.heroSlidesReady || document.hidden) return;
    this.zone.runOutsideAngular(() => {
      this.heroTimer = setInterval(() => this.showHeroSlide(this.heroIndex + 1), HERO_SLIDE_MS);
    });
  }

  private stopHeroTimer() {
    if (this.heroTimer) clearInterval(this.heroTimer);
    this.heroTimer = null;
  }

  /** Cross-fade to the next photo (only when it has loaded, so there is never a blank frame). */
  private showHeroSlide(next: number) {
    const els = this.heroSlideEls?.toArray().map((e) => e.nativeElement) || [];
    if (els.length < 2) return;
    const n = next % els.length;
    const img = els[n];
    if (!img.complete || !img.naturalWidth) return; // try again on the next tick
    els[this.heroIndex].classList.remove('is-active');
    img.classList.add('is-active');
    this.heroIndex = n;
  }

  /** Hero / CTA buttons: switch the account panel tab and bring it into view. */
  openAuth(login: boolean) {
    this.signAndRegisterBtnClick = login;
    setTimeout(() => {
      const panel = document.getElementById('account');
      panel?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      (panel?.querySelector('input, select') as HTMLElement | null)?.focus({ preventScroll: true });
    }, 50);
  }

  /** Drop a banner whose image cannot be loaded instead of showing a broken box;
   *  the section hides itself (*ngIf on length) once no banner is left. */
  onAdError(which: 'top' | 'bottom', ad: any) {
    const key = ad?.image;
    if (which === 'top' && this.adv1?.length) this.adv1 = this.adv1.filter((a: any) => a?.image !== key);
    if (which === 'bottom' && this.adv2?.length) this.adv2 = this.adv2.filter((a: any) => a?.image !== key);
  }

  promptForLocation(): void {
    this.city = [];
    this.loadAds([]);
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      (position) => {
        this.latitude = position.coords.latitude;
        this.longitude = position.coords.longitude;
        this.ApiService.getcitynamefromlogitudeandlatitude({
          latitude: this.latitude,
          longitude: this.longitude,
        }).subscribe({
          next: (res: any) => {
            this.city = res?.status && Array.isArray(res.city_name) ? res.city_name : [];
            const names = this.city.map((c: any) => c?.city_name).filter(Boolean);
            if (names.length) this.loadAds(names);
          },
          error: () => {},
        });
      },
      () => {},
      { timeout: 10000, maximumAge: 30 * 60 * 1000 }
    );
  }

  public letsBegin() {
    this.blockUI.start('Just Wait..');
    const modalRef = this.modalService.open(RegistrationComponent, {
      size: 'xl',
      backdrop: false,
      scrollable: true,
    });
  }

  login() {


    if (this.loginForm.valid) {
      var loginData: any = this.loginForm.value;
      loginData['login_date_time'] = moment().toISOString();
      this.auth.signIn(loginData).subscribe(
        (authRes: any) => {
          // let authRes = JSON.parse(atob(res.id));

          if (authRes.status) {
            //   var date = moment.utc().format('YYYY-MM-DD HH:mm:ss');
            //   var localTime: any = moment.utc(date).toDate();
            //   localTime = moment().format('YYYY-MM-DD HH:mm:ss');
            //   let logindata = {
            //     "data": {
            //       'user_id': res.profile_id,
            //       'login_date_time': localTime,
            //       'current_login_states': 1
            //     },
            //     'table': 'login_activity'
            //   }
            // this.ApiService.save(logindata).subscribe((res) => { });
            // localStorage.setItem('loginiinfo', JSON.stringify(res))
            // this.PlanService.fetchPlanInfo(res.profile_id).subscribe((plan: any) => {
            //   this.blockUI.stop()
            //   this.alert.success(res.message, "Done");
            //   this.PlanService.plan.next(plan)
            //   secureCryptoStorage.setItem("planInfo", plan);
            // var expiration_date = new Date(new Date().getTime() + 86400 * 1000).toString();
            this.auth.authentication(
              authRes.profile_id,
              authRes.profile_name,
              authRes.profile_email,
              true,
              'LOGIN_USER',
              authRes.token,
              authRes.exp
            );
            location.href = this.redirectUrl;
            // })
          } else {
            this.blockUI.stop();
            this.alert.error(authRes.message);
          }
        },
        (err: any) => {
          this.blockUI.stop();
          this.alert.error('error', 'Error');
        }
      );
    } else {
    }
  }

  getAllData() {
    this.storiesLoading = true;
    this.subs.add(this.ApiParameter.unsecuredFatchquary('success_story_by_user', {
      projection: ['*'],
      whereConditions: { status: 1 },
    }).subscribe({
      next: (res: any) => {
        if (res.success && res['data'].length > 0) {
          this.maritalstatus = res['data'];
        }
        this.storiesLoading = false;
      },
      // optional content: without it the section simply stays hidden
      error: () => (this.storiesLoading = false),
    }));
  }

  /**
   * Home page banners (admin positions 1 = above "How it works", 2 = above the footer).
   * Global ads load at once; when the visitor's nearest cities are known the list is
   * refreshed to add city-wise ads. Only active, started and unexpired ads are returned.
   */
  private adsRequest = 0;
  loadAds(cities: string[] = []) {
    const req = ++this.adsRequest;
    this.advertisementService
      .getActive([AD_POSITION.HOME_TOP, AD_POSITION.HOME_BOTTOM], cities)
      .subscribe((ads) => {
        if (req !== this.adsRequest) return; // a newer request (with cities) already answered
        this.adv1 = ads[AD_POSITION.HOME_TOP];
        this.adv2 = ads[AD_POSITION.HOME_BOTTOM];
      });
  }
  openAd(event: MouseEvent, ad: Advertisement) {
    this.advertisementService.openInternal(event, ad);
  }
  trackAd(_: number, ad: Advertisement) {
    return ad.id;
  }
}
