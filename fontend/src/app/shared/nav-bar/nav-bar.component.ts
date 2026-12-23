import {
  Component,
  EventEmitter,
  HostListener,
  Inject,
  Input,
  ElementRef,
  NgZone,
  OnDestroy,
  OnInit,
  Output,
} from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { NavigationEnd, NavigationStart, Router } from '@angular/router';
import { Location, PopStateEvent } from '@angular/common';
import { NgbModal } from '@ng-bootstrap/ng-bootstrap';
import { LoginComponent } from 'src/app/auth/login/login.component';
import { AuthService } from 'src/app/auth/auth.service';
import { AppService } from 'src/app/services/app.service';
import { BrandingService } from 'src/app/services/branding.service';
import { ApiParameterScript } from 'src/app/script/api-parameter';
import { BlockUI, NgBlockUI } from 'ng-block-ui';
import * as moment from 'moment';
import { ApiService } from 'src/app/services/api.service';
import Swal from 'sweetalert2';
import { AppInitializationServiceService } from 'src/app/services/app-initialization-service.service';
import { CompletionUploads, completionColor, computeProfileCompletion } from 'src/app/shared/profile-completion.util';

@Component({
  selector: 'app-nav-bar',
  templateUrl: './nav-bar.component.html',
  styleUrls: ['./nav-bar.component.scss'],
})
export class NavBarComponent implements OnInit, OnDestroy {
  @BlockUI() blockUI: NgBlockUI;
  // **************************
  public isCollapsed = true;
  private lastPoppedUrl: any;
  private yScrollStack: number[] = [];
  public version: any;
  public screenWidth: any;
  public navBtnCollapse: Boolean = false;
  public isLogin: Boolean = false;
  public LoginInformation: any;
  public authInfo: any;
  public profile_image = '';
  @Input() sidebarVisible: boolean = false;
  perfectshoe: boolean = false;
  applicationlinkios: any;
  applicationlinkand: any;
  @HostListener('window:resize', ['$event'])
  onResizes(event: any) {
    this.screenWidth = window.innerWidth;
    if (this.openDrop) this.positionDrop(this.openDrop);
  }
  /**
   * Header shadow on scroll. Listened to outside Angular (passive, once per frame): a window:scroll
   * HostListener ran change detection for the whole app on every scroll event.
   */
  private scrollCleanup?: () => void;
  private watchScroll() {
    this.zone.runOutsideAngular(() => {
      let frame = 0;
      const check = () => {
        frame = 0;
        // dead zone (on past 16px, off below 4px) so small scroll jitter near the top can't flip it
        const y = window.scrollY;
        const scrolled = this.isScrolled ? y > 4 : y > 16;
        if (scrolled !== this.isScrolled) this.zone.run(() => (this.isScrolled = scrolled));
      };
      const onScroll = () => { if (!frame) frame = requestAnimationFrame(check); };
      window.addEventListener('scroll', onScroll, { passive: true });
      check();
      this.scrollCleanup = () => {
        cancelAnimationFrame(frame);
        window.removeEventListener('scroll', onScroll);
      };
    });
  }

  ngOnDestroy(): void {
    this.scrollCleanup?.();
  }

  @HostListener('document:keydown.escape')
  onEscape() {
    if (this.openDrop) this.closeDrop(true);
    if (this.menuOpen) this.closeMenu();
  }

  // ---- Desktop header dropdowns (Water Drop) ----
  /** Key of the one open header dropdown ('account' = profile menu); null when all are closed. */
  openDrop: string | null = null;

  readonly accountItems = [
    { label: 'My Profile', link: '/v1/my-profile', icon: 'fa-regular fa-user' },
    { label: 'Change Password', link: '/v1/change-password', icon: 'fa-solid fa-key' },
    { label: 'Delete Profile', link: '/v1/delete-profile', icon: 'fa-regular fa-trash-can' },
  ];

  toggleDrop(key: string) {
    this.openDrop === key ? this.closeDrop() : this.openDropdown(key);
  }

  openDropdown(key: string, focus: 'first' | 'last' | null = null) {
    this.openDrop = key;
    this.positionDrop(key);
    if (focus) setTimeout(() => this.focusItem(key, focus === 'first' ? 0 : -1));
  }

  closeDrop(returnFocus = false) {
    const key = this.openDrop;
    this.openDrop = null;
    if (returnFocus && key) this.dropEl(key, '.pb-dd__toggle')?.focus();
  }

  /** Clicks/taps outside every header dropdown close the open one. */
  @HostListener('document:click', ['$event'])
  onDocumentClick(event: Event) {
    if (!this.openDrop) return;
    const target = event.target as Element | null;
    if (!target?.closest?.('.pb-dd')) this.closeDrop();
  }

  /** Arrow keys on a toggle open its menu and move into it. */
  onToggleKey(event: KeyboardEvent, key: string) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      this.openDropdown(key, event.key === 'ArrowDown' ? 'first' : 'last');
    }
  }

  /** Roving focus inside an open menu: arrows, Home/End; Tab leaves and closes. */
  onMenuKey(event: KeyboardEvent, key: string) {
    const items = this.dropItems(key);
    const i = items.indexOf(this.document.activeElement as HTMLElement);
    switch (event.key) {
      case 'ArrowDown': event.preventDefault(); this.focusItem(key, i < 0 ? 0 : (i + 1) % items.length); break;
      case 'ArrowUp': event.preventDefault(); this.focusItem(key, i <= 0 ? items.length - 1 : i - 1); break;
      case 'Home': event.preventDefault(); this.focusItem(key, 0); break;
      case 'End': event.preventDefault(); this.focusItem(key, items.length - 1); break;
      case 'Tab': this.closeDrop(); break;
    }
  }

  private dropEl(key: string, sel = ''): HTMLElement | null {
    return this.host.nativeElement.querySelector(`[data-dd="${key}"] ${sel}`.trim());
  }

  private dropItems(key: string): HTMLElement[] {
    const menu = this.dropEl(key, '.pb-dd__menu');
    return menu ? Array.from(menu.querySelectorAll<HTMLElement>('.pb-dd__item')) : [];
  }

  private focusItem(key: string, index: number) {
    const items = this.dropItems(key);
    if (!items.length) return;
    items[(index + items.length) % items.length].focus();
  }

  /**
   * Centres the menu under its toggle, then nudges it back inside the viewport near screen edges.
   * The pointer keeps pointing at the toggle. Uses layout widths (not the animated, scaled rect).
   */
  private positionDrop(key: string) {
    const wrap = this.dropEl(key);
    const toggle = wrap?.querySelector<HTMLElement>('.pb-dd__toggle');
    const menu = wrap?.querySelector<HTMLElement>('.pb-dd__menu');
    if (!wrap || !toggle || !menu) return;
    const vw = this.document.documentElement.clientWidth;
    const t = toggle.getBoundingClientRect();
    const w = menu.offsetWidth;
    const centre = t.left + t.width / 2;
    const edge = 12;
    let left = centre - w / 2;
    left = Math.max(edge, Math.min(left, vw - edge - w));
    const shift = Math.round(left - (centre - w / 2));
    menu.style.setProperty('--dd-shift', shift + 'px');
  }

  // ---- Revamp: header / drawer state ----
  menuOpen = false;
  isScrolled = false;
  openGroup: string | null = null;
  /** Logo published in the admin panel; falls back to the bundled brand mark. */
  logoSrc = '';
  mobileLogoSrc = '';
  brandTag = 'Trusted Matrimony';

  readonly guestLinks = [
    { label: 'Home', link: '/', exact: true },
    { label: 'Membership', link: '/subscription/plan' },
    { label: 'Success Stories', link: '/success_story' },
    { label: 'About Us', link: '/about-us' },
    { label: 'Contact Us', link: '/contact-us' },
  ];

  /**
   * Logged-in navigation groups — one definition for desktop dropdowns and the mobile drawer.
   * Stored as a property (NOT a getter): *ngFor over a getter that returns new objects
   * recreates every routerLinkActive link on each change-detection pass, which loops forever.
   */
  memberGroups: any[] = this.buildMemberGroups();

  private buildMemberGroups(): any[] {
    const matches: any[] = [
      { label: 'Recommended Matches', link: '/v1/search_match/recommend_matches', icon: 'fa-solid fa-wand-magic-sparkles' },
      { label: 'Premium Matches', link: '/v1/search_match/premium_matches', icon: 'fa-solid fa-crown' },
      { label: 'Match of the Day', link: '/v1/search_match/premium_matches', icon: 'fa-regular fa-calendar-check' },
    ];
    if (this.perfectshoe) {
      matches.push({ label: 'Perfect Match', link: '/v1/search_match/Perfect_Match', icon: 'fa-solid fa-heart-circle-check' });
    }
    return [
      {
        key: 'profile', label: 'Profile', icon: 'fa-regular fa-user',
        items: [
          { label: 'View Profile', link: '/v1/my-profile', icon: 'fa-regular fa-id-card' },
          { label: 'My Messages', link: '/chat', icon: 'fa-regular fa-comment-dots' },
          { label: 'Upload Photo', link: '/v1/upload_photo', icon: 'fa-regular fa-image' },
          { label: 'Upload Horoscope', link: '/v1/upload-horoscope', icon: 'fa-regular fa-sun' },
          { label: 'Upload ID Proof', link: '/v1/upload_id_proof', icon: 'fa-regular fa-address-card' },
          { label: 'Upload Payment Slip', link: '/v1/upload_payment_slip', icon: 'fa-solid fa-receipt' },
        ],
      },
      {
        key: 'activity', label: 'Activity', icon: 'fa-regular fa-eye',
        items: [
          { label: 'I Viewed Profile', link: '/v1/activity/my_view_profile_list', icon: 'fa-regular fa-eye' },
          { label: 'Viewed My Profile', link: '/v1/activity/who_view_my_profile_list', icon: 'fa-regular fa-user' },
          { label: 'I Viewed Contact', link: '/v1/contact/i_viewed', icon: 'fa-solid fa-address-book' },
          { label: 'Viewed My Contact', link: '/v1/contact/viewed_my_contact', icon: 'fa-solid fa-phone' },
          { label: 'Shortlisted Profiles', link: '/v1/shortlisted_profile_list', icon: 'fa-regular fa-bookmark' },
          { label: 'Blocked Profiles', link: '/v1/ignore_profile_list', icon: 'fa-solid fa-ban' },
          { label: 'Requested Profiles', link: '/v1/acceptance', icon: 'fa-regular fa-paper-plane' },
          { label: 'Liked Profiles', link: '/v1/like-profile', icon: 'fa-regular fa-thumbs-up' },
        ],
      },
      { key: 'matches', label: 'Matches', icon: 'fa-regular fa-heart', items: matches },
      {
        key: 'search', label: 'Search', icon: 'fa-solid fa-magnifying-glass',
        items: [
          { label: 'Quick Search', link: '/quick-search', icon: 'fa-solid fa-bolt' },
          { label: 'Advanced Search', link: '/advance-search', icon: 'fa-solid fa-sliders' },
          { label: 'Keyword Search', link: '/keyword-search', icon: 'fa-regular fa-keyboard' },
          { label: 'ID Search', link: '/id-search', icon: 'fa-solid fa-hashtag' },
        ],
      },
      {
        key: 'membership', label: 'Membership', icon: 'fa-regular fa-gem',
        items: [
          { label: 'Current Plan & Expiry', link: '/v1/my-plan', icon: 'fa-regular fa-calendar' },
          { label: 'Upgrade Plan & Offers', link: '/subscription/plan', icon: 'fa-solid fa-arrow-trend-up' },
        ],
      },
      {
        key: 'story', label: 'Stories', icon: 'fa-regular fa-star',
        items: [
          { label: 'View Success Stories', link: '/success_story', icon: 'fa-solid fa-book-open' },
          { label: 'Add Your Story', link: '/add_success_story', icon: 'fa-regular fa-pen-to-square' },
        ],
      },
      {
        key: 'help', label: 'Help', icon: 'fa-regular fa-circle-question',
        items: [
          { label: 'Contact Us', link: '/contact-us', icon: 'fa-regular fa-envelope' },
          { label: 'Contact Admin', link: '/contact-to-admin', icon: 'fa-solid fa-headset' },
          { label: 'Privacy Policy', link: '/privacy_policy', icon: 'fa-solid fa-shield-halved' },
          { label: 'Terms & Conditions', link: '/terms_conditions', icon: 'fa-regular fa-file-lines' },
        ],
      },
    ];
  }

  get profileImageUrl(): string {
    return this.profile_image ? this.app.getFilePath() + this.profile_image : 'assets/img/border-male.gif';
  }

  get completion(): number {
    return Math.min(100, this.persentage || 0);
  }

  get completionColor(): string {
    return completionColor(this.completion);
  }

  private updateCompletion() {
    if (this.completionProfile) {
      this.persentage = computeProfileCompletion(this.completionProfile, this.completionUploads).percent;
    }
  }

  toggleMenu() {
    this.menuOpen ? this.closeMenu() : this.openMenu();
  }

  openMenu() {
    this.openDrop = null;
    this.menuOpen = true;
    this.document.body.style.overflow = 'hidden';
    this.borgerclicked();
  }

  closeMenu() {
    this.menuOpen = false;
    this.openGroup = null;
    this.document.body.style.overflow = '';
  }

  toggleGroup(key: string) {
    this.openGroup = this.openGroup === key ? null : key;
  }

  onLogoError(event: Event) {
    this.branding.useFallbackLogo(event);
  }
  /** Profile completion for the drawer — same calculation and colour as My Profile. */
  persentage: number = 0;
  private completionProfile: any = null;
  private completionUploads: CompletionUploads = { photos: false, horoscope: false, idProof: false, paymentSlip: false };
  activeServiceDropDown: boolean = false;
  user_privacy: any;
  notificationCount: any = 0;
  elem: any;
  // @Inject(DOCUMENT) private document: any
  activeFullScreenMode: boolean = false;
  constructor(
    private appservices: AppService,
    public location: Location,
    private router: Router,
    private modalService: NgbModal,
    private auth: AuthService,
    private app: AppService,
    private branding: BrandingService,
    private ApiParameterScript: ApiParameterScript,
    private ApiService: ApiService,
    private AppInitializationServiceService: AppInitializationServiceService,
    @Inject(DOCUMENT) private document: any,
    private zone: NgZone,
    private host: ElementRef<HTMLElement>
  ) {}

  openFullscreen() {
    if (!this.activeFullScreenMode) {
      this.activeFullScreenMode = true;
      if (this.elem.requestFullscreen) {
        this.elem.requestFullscreen();
      } else if (this.elem.mozRequestFullScreen) {
        /* Firefox */
        this.elem.mozRequestFullScreen();
      } else if (this.elem.webkitRequestFullscreen) {
        /* Chrome, Safari and Opera */
        this.elem.webkitRequestFullscreen();
      } else if (this.elem.msRequestFullscreen) {
        /* IE/Edge */
        this.elem.msRequestFullscreen();
      }
    } else {
      this.activeFullScreenMode = false;
      this.closeFullscreen();
    }
  }
  /* Close fullscreen */
  closeFullscreen() {
    if (this.document.exitFullscreen) {
      this.document.exitFullscreen();
    } else if (this.document.mozCancelFullScreen) {
      /* Firefox */
      this.document.mozCancelFullScreen();
    } else if (this.document.webkitExitFullscreen) {
      /* Chrome, Safari and Opera */
      this.document.webkitExitFullscreen();
    } else if (this.document.msExitFullscreen) {
      /* IE/Edge */
      this.document.msExitFullscreen();
    }
  }

  ngOnInit() {
    this.watchScroll();
    this.getSocialMedia();
    // Desktop / mobile logo and the short line under the name, from Website Branding.
    this.branding.branding$.subscribe((b) => {
      this.logoSrc = this.branding.logo('main');
      this.mobileLogoSrc = this.branding.logo('mobile');
      this.brandTag = b.general.shortName && b.general.shortName !== b.general.websiteName ? b.general.shortName : 'Trusted Matrimony';
    });
    this.elem = document.documentElement;
    this.auth.authCredential.subscribe((res: any) => {
      if (res) {
        this.isLogin = res.token ? true : false;
        this.authInfo = this.auth.getAuthStatus()
          ? this.auth.getAuthStatus()
          : res;


        this.ApiParameterScript.fetchdata('user_info', {
          projection: ['user_privacy', 'user_profile_image'],
          whereConditions: { user_id: this.app.authStatus?.profile_id },
        }).subscribe((res: any) => {
          if (res.success && res['data'].length > 0) {
            this.ApiParameterScript.fetchdata('user_profile_images', {
              projection: ['user_profile_images'],
              whereConditions: { user_id: this.app.authStatus?.profile_id },
            }).subscribe((res: any) => {
              if (res.success && res['data'].length > 0) {

                let profile_image_array = res['data'].map((ele: any) => {
                  return ele.user_profile_images;
                });
                if (profile_image_array.includes(this.app.authProfile.user_info.user_profile_image)){
                  this.profile_image = this.app.authProfile.user_info.user_profile_image;
                }else{
                  this.profile_image = profile_image_array[0];
                }
              }
            });
            this.user_privacy =
              res['data'][0].user_privacy == 'public' ? true : false;
          }
        });
        this.matchPerfect();
      }
    });
    this.router.events.subscribe((event) => {
      this.isCollapsed = true;
      if (event instanceof NavigationStart) {
        if (event.url != this.lastPoppedUrl)
          this.yScrollStack.push(window.scrollY);
      } else if (event instanceof NavigationEnd) {
        if (this.menuOpen) this.closeMenu();
        this.openDrop = null;
        if (event.url == this.lastPoppedUrl) {
          this.lastPoppedUrl = undefined;
          //    window.scrollTo(0, this.yScrollStack.pop());
        } else window.scrollTo(0, 0);
      }
    });
    this.location.subscribe((ev: PopStateEvent) => {
      this.lastPoppedUrl = ev.url;
    });

    const notification = setInterval(() => {
      if (!this.app.authStatus) {
        clearInterval(notification);
      } else {
        var query = `SELECT COUNT(notify_status_view) as count FROM notification INNER JOIN user_info ON notification.notify_by_id=user_info.user_id AND notification.notify_to_id='${this.app.authStatus?.profile_id}' AND notification.notify_status_view=0`;
        this.ApiParameterScript.fetchDataFormQuery(query).subscribe(
          (res: any) => {
            if (res.success) {
              this.notificationCount = res['data'][0].count;
              this.app.notificationCount.next(parseInt(res['data'][0].count));
            }
          }
        );
      }
    }, 15000);

    
  }
  matchPerfect() {
    let param = {
      user_id: this.appservices.authStatus?.profile_id,
    };
    this.ApiService.perfactMatch(param).subscribe((res: any) => {
      if (res.success) {
        this.perfectshoe = true;
        this.memberGroups = this.buildMemberGroups();
      } else {
        this.perfectshoe = false;
        this.memberGroups = this.buildMemberGroups();
        //this.router.navigate(['v1/search_match/recommend_matches']);
      }
    });
  }

  isHome() {
    var titlee = this.location.prepareExternalUrl(this.location.path());

    if (titlee === '#/home') {
      return true;
    } else {
      return false;
    }
  }
  isDocumentation() {
    var titlee = this.location.prepareExternalUrl(this.location.path());
    if (titlee === '#/documentation') {
      return true;
    } else {
      return false;
    }
  }

  public toggleNavBtn() {
    // if (this.isLogin) {
    this.sidebarVisible = true;
    // } else {
    //   this.navBtnCollapse = !this.navBtnCollapse;
    // }
  }

  activeDropDownForMobail() {
    if (this.activeServiceDropDown) {
      this.activeServiceDropDown = false;
    } else {
      this.activeServiceDropDown = true;
    }
  }
  onclickHideNav() {
    if (this.navBtnCollapse) {
      this.navBtnCollapse = !this.navBtnCollapse;
    }

    var navbar = document.getElementById('navbar');
    navbar?.classList.remove('navbar-mobile');
  }

  public logout() {
    var date = moment.utc().format('YYYY-MM-DD HH:mm:ss');
    var localTime: any = moment.utc(date).toDate();
    localTime = moment(localTime).format('YYYY-MM-DD HH:mm:ss');
    let logindata = {
      data: {
        logout_date_time: localTime,
        current_login_states: 0,
      },
      whereConditions: {
        user_id: this.app.authStatus.profile_id,
        current_login_states: 1,
      },
    };

    this.ApiParameterScript.updatedata('login_activity', logindata).subscribe(
      (res) => {}
    );
    var apidata = {
      data: { online_status: 0 },
      whereConditions: { user_id: this.app.authStatus.profile_id },
    };

    this.blockUI.start('Please Wait We Are Reverting Your Access');
    this.ApiParameterScript.updatedata('user_info', apidata).subscribe(
      (res: any) => {
        this.blockUI.stop();
        // if(res.success){
        this.auth.logout();
        // }
      }
    );
  }

  public changePrivacy() {
    //this.blockUI.start('Please wait...')
    this.ApiParameterScript.updatedata('user_info', {
      data: { user_privacy: this.user_privacy ? 'public' : 'private' },
      whereConditions: { user_id: this.app.authStatus.profile_id },
    }).subscribe((res: any) => {
      this.blockUI.stop();
    });
  }

  requestForDeletemyAcount() {
    this.sidebarVisible = false;
    let alldata = this.auth.getAuthStatus();
    Swal.fire({
      html: `
          <p>
          ID: <strong>${alldata.profile_id}</strong>
          </p>
          <p>
          Name: <strong>${alldata.profile_name}</strong>
          </p>
          <p>
          Name: <strong>${alldata.profile_email}</strong>
          </p>

          `,
    });
  }

  getSocialMedia() {
    var fetchData = {
      projection: ['application_link_ios', 'application_link_and'],
      whereConditions: { id: 1 },
    };
    this.ApiParameterScript.unsecuredFatchquary(
      'social_media_links',
      fetchData,
      true,5 * 60 * 60 * 1000

    ).subscribe((res: any) => {
      if (res.status) {
        this.applicationlinkios = res['data']?.[0]?.application_link_ios;
        this.applicationlinkand = res['data']?.[0]?.application_link_and;
      }
    });
  }
  /** Refreshes the drawer's "Profile completed" bar (same weights and tables as My Profile). */
  borgerclicked() {
    const profileId = this.isLogin ? this.appservices.authStatus?.profile_id : null;
    if (!profileId) return;
    this.ApiParameterScript.getprofile({ userid: profileId }).subscribe({
      next: (res: any) => {
        if (res?.success || res?.status) {
          this.completionProfile = res;
          this.updateCompletion();
        }
      },
      error: () => {},
    });
    const where = { projection: ['*'], whereConditions: { user_ID: profileId } };
    const check = (table: string, key: keyof CompletionUploads) =>
      this.ApiParameterScript.fetchdata(table, where).subscribe({
        next: (r: any) => {
          this.completionUploads[key] = !!(r?.success && r['data']?.length > 0);
          this.updateCompletion();
        },
        error: () => {},
      });
    check('user_profile_images', 'photos');
    check('use_horoscope_upload', 'horoscope');
    check('use_id_upload', 'idProof');
    check('use_payment_slip_upload', 'paymentSlip');
  }
}
