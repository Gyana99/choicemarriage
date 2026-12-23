import { Component, OnInit } from '@angular/core';
import { FormGroup, FormControl } from '@angular/forms';
import { Router } from '@angular/router';
import * as _ from 'lodash';
import * as moment from 'moment';
import { BlockUI, NgBlockUI } from 'ng-block-ui';
import { OwlOptions } from 'ngx-owl-carousel-o';
import { ApiParameterScript } from 'src/app/script/api-parameter';
import { AppService } from 'src/app/services/app.service';
import { PlanService } from 'src/app/services/plan.service';
import Swal from 'sweetalert2';
import Party from 'party-js';
import { CommonService } from 'src/app/services/common.service';
import { AuthService } from 'src/app/auth/auth.service';
import { SharedDataService } from 'src/app/shared/shared-data-service.service';
import { environment } from 'src/environments/environment';
import { AD_POSITION, Advertisement, AdvertisementService } from 'src/app/services/advertisement.service';
import { ApiService } from 'src/app/services/api.service';

@Component({
  selector: 'app-findmatches',
  templateUrl: './findmatches.component.html',
  styleUrls: ['./findmatches.component.scss'],
})
export class FindmatchesComponent implements OnInit {
  @BlockUI() blockUI: NgBlockUI;
  link: any = '';
  sidebarVisible: boolean;
  loadingSkeltonLoader: boolean = true;
  customOptions: OwlOptions = {
    loop: false,
    mouseDrag: true,
    touchDrag: true,
    pullDrag: true,
    dots: false,
    navSpeed: 600,
    navText: ['&#8249', '&#8250;'],
    responsive: {
      0: {
        items: 2,
      },
      400: {
        items: 2,
      },
      760: {
        items: 2,
      },
      1000: {
        items: 3,
      },
    },
    nav: false,
  };
  customOptionsadv: OwlOptions = {
    loop: true,
    mouseDrag: true,
    touchDrag: true,
    pullDrag: true,
    dots: true,
    navSpeed: 600,
    navText: ['&#8249', '&#8250;'],
    autoplay: true, // Enable auto scroll
    autoplayTimeout: 3000, // Adjust the timing of auto scroll
    responsive: {
      0: {
        items: 1,
        margin: 10,
      },
      400: {
        items: 1,
        margin: 10,
      },
      760: {
        items: 1,
        margin: 10,
      },
      1000: {
        items: 1,
        margin: 10,
      },
    },
    nav: false,
  };

  query: string;
  recommendedProfileList: any[] = [];
  matchSportlightList: any[] = [];
  matchOnlineUserList: any[] = [];
  visible: boolean = false;
  imgURL: string = 'http://localhost/matrimonial/storage/';
  sharedData: any = [];
  /** Match sections per tab (titles as before; apiName and "See all" link are the same route names). */
  readonly yourCasteSections = [
    { title: 'Recommended Matches', api: 'byCastmatchesforindivisual' },
    { title: 'Spotlight Profiles', api: 'byCastgetSpotlightdata' },
    { title: 'Online Profiles', api: 'byCastgetOnlinedata' },
    { title: 'Premium Profiles', api: 'byCastpremimusMatches' },
    { title: 'Recently Joined Profiles', api: 'byCastRecentlyJoinedMatches' },
  ];
  readonly otherCasteSections = [
    { title: 'Recommended Matches', api: 'byOtherCastmatchesforindivisual' },
    { title: 'Spotlight Profiles', api: 'byOtherCastgetSpotlightdata' },
    { title: 'Online Profiles', api: 'byOtherCastgetOnlinedata' },
    { title: 'Premium Profiles', api: 'byOtherCastpremimusMatches' },
    { title: 'Recently Joined Profiles', api: 'byOtherCastRecentlyJoinedMatches' },
  ];
  trackSection = (_i: number, s: { api: string }) => s.api;
  trackAdv = (i: number, a: any) => a?.id ?? a?.image ?? i;
  casteTab: 'own' | 'other' = 'own';
  /** Other Caste was opened at least once; its sections stay mounted from then on. */
  otherCasteOpened = false;
  adv3: Advertisement[] = [];
  latitude: number;
  longitude: number;
  city: any;

  constructor(
    private ApiParameterScript: ApiParameterScript,
    private AppService: AppService,
    private _rout: Router,
    private PlanServices: PlanService,
    private commonService: CommonService,
    private AuthService: AuthService,
    private SharedDataService: SharedDataService,
    private ApiService: ApiService,
    private advertisementService: AdvertisementService
  ) {}

  ngOnInit(): void {
    this.promptForLocation();
    this.imgURL = this.AppService.getFilePath();
    this.ApiParameterScript.getprofile({
      userid: this.AppService.authStatus.profile_id,
    }).subscribe((resProfile: any) => {
      // Gate only: members whose profile is not complete/approved go to setup.
      // (The page used to chain user_like -> a large 8-table JOIN here to fill matchSportlightList /
      // matchOnlineUserList, which the template no longer shows; the rails below load their own lists.)
      if (
        resProfile.success &&
        resProfile.user_profile_status == 'Completed' &&
        ['Approved'].includes(resProfile.user_info?.user_status)
      ) {
        this.loadingSkeltonLoader = false;
      } else {
        // Swal.fire('YOU HAVE NOY YET COMPLETED YOUR ACCOUNT','Please active your account first','warning').
        // this.loadingSkeltonLoader = false
        // Swal.fire({
        //   title: 'YOU ARE NOT COMPLETED YOUR ACCOUNT ACCOUNT',
        //   text: "Please active your account first",
        //   icon: 'warning',
        //   backdrop: false,
        //   showCancelButton: false,
        //   confirmButtonColor: '#3085d6',
        //   cancelButtonColor: '#d33',
        //   cancelButtonText: 'Set up profile',
        //   confirmButtonText: 'Check Account Status'
        // }).then((res: any) => {

        //   if (res.isConfirmed) {
        this._rout.navigateByUrl('/v1/setup/profile');
        // }

        // })
      }
    });

    // setTimeout(() => {
    //   this.SharedDataService.sharedData$.subscribe((data: any) => {
    //     this.sharedData.push(data['count'][0]);
    //   });
    // }, 5000);
  }

  promptForLocation(): void {
    this.city = '';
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
            this.city = res?.status && Array.isArray(res.city_name) ? res.city_name : '';
            const names = (Array.isArray(this.city) ? this.city : []).map((c: any) => c?.city_name).filter(Boolean);
            if (names.length) this.loadAds(names);
          },
          error: () => {},
        });
      },
      () => {},
      { timeout: 10000, maximumAge: 30 * 60 * 1000 }
    );
  }

  viewProfile(data: any) {
    this.AuthService.setupPermissionForViewProfile().subscribe(
      (permission: any) => {
        if (permission) {
          this._rout.navigate(['/member-profile/' + data?.user_ID]);
        }
      }
    );
  }
  apply() {
    //
    this.query = 'SELECT * FROM user_info WHERE 	user_membership_plan_active=1';
  }

  openDeatailsModel() {
    this.visible = true;
  }
  ignoreProfile(userid: any) {
    this.blockUI.start('Please Wait...');
    let loginuserid = this.AppService.authStatus.profile_id;
    this.ApiParameterScript.fetchdata('user_activities', {
      projection: ['*'],
      whereConditions: { user_id: loginuserid },
    }).subscribe((res: any) => {
      if (res.success && res['data'].length > 0) {
        var updatedblocklistarray: any[] = [];
        var updatedblocklistString;
        //

        if (
          res['data'][0].user_block_list &&
          res['data'][0].user_block_list != ''
        ) {
          updatedblocklistarray = _.split(res['data'][0].user_block_list, ',');
          updatedblocklistarray.push(userid);
          updatedblocklistString = _.join(updatedblocklistarray, ',');
        } else {
          updatedblocklistString = userid;
        }

        let updateData = {
          data: {
            user_block_list: updatedblocklistString,
          },
          whereConditions: { user_id: loginuserid },
        };
        this.ApiParameterScript.updatedata(
          'user_activities',
          updateData
        ).subscribe((res: any) => {
          this.blockUI.stop();
          if (res.success) {
            Swal.fire(
              'Success',
              'You successfully ignore this profile, as it may not appear in your matches.',
              'success'
            ).then((ress: any) => {
              this.ngOnInit();
            });
          } else {
            Swal.fire({
              icon: 'warning',
              text: res.message,
            });
          }
        });
      } else {
        let saveData = {
          data: {
            user_id: loginuserid,
            user_block_list: userid,
          },
        };
        this.ApiParameterScript.savedata('user_activities', saveData).subscribe(
          (res: any) => {
            this.blockUI.stop();
            if (res.success) {
              Swal.fire(
                'Success',
                'You successfully ignore this profile, as it may not appear in your matches.',
                'success'
              ).then((ress: any) => {
                this.ngOnInit();
              });
            } else {
              Swal.fire({
                icon: 'warning',
                text: res.message,
              });
            }
          }
        );
      }
    });
  }

  sprtLightProfilelike(data: any, index: number) {
    // this.blockUI.start("Please Wait...")
    data['isLiked'] = data['isLiked'] ? false : true;
    this.recommendedProfileList[index] = data;
    var like = document.getElementById(`spotlight_container_id_${index}`);
    if (like != null && data['isLiked']) {
      Party.confetti(like, {
        // Specify further (optional) configuration here.
        count: Party.variation.range(50, 100),
        size: Party.variation.range(0.6, 1.4),
      });
    }
    this.recommendedProfileList[index] = data;

    this.commonService.likeDislikeProfile(data);
  }

  onlineProfilelike(data: any, index: number) {
    // this.blockUI.start("Please Wait...")
    data['isLiked'] = data['isLiked'] ? false : true;
    this.matchOnlineUserList[index] = data;
    var like = document.getElementById(`online_container_id_${index}`);
    if (like != null && data['isLiked']) {
      Party.confetti(like, {
        // Specify further (optional) configuration here.
        count: Party.variation.range(50, 100),
        size: Party.variation.range(0.6, 1.4),
      });
    }
    this.matchOnlineUserList[index] = data;

    this.commonService.likeDislikeProfile(data);
  }
  selectCasteTab(tab: 'own' | 'other') {
    this.casteTab = tab;
    if (tab === 'other') this.otherCasteOpened = true;
  }
  /**
   * "After Login" banners (admin position 3): active, started, unexpired, global or matching
   * the member's nearest cities. Global ads show at once; city-wise ads are added when known.
   */
  private adsRequest = 0;
  loadAds(cities: string[]) {
    const req = ++this.adsRequest;
    this.advertisementService.getActive([AD_POSITION.AFTER_LOGIN], cities).subscribe((ads) => {
      if (req !== this.adsRequest) return;
      this.adv3 = ads[AD_POSITION.AFTER_LOGIN];
    });
  }
  openAd(event: MouseEvent, ad: Advertisement) {
    this.advertisementService.openInternal(event, ad);
  }
  onAdError(ad: Advertisement) {
    this.adv3 = (this.adv3 || []).filter((a) => a.id !== ad.id);
  }
  /** One banner per slide; loop, autoplay, drag and dots only when there are 2 or more. */
  private adOpts?: { n: number; options: OwlOptions };
  get afterLoginAdOptions(): OwlOptions {
    const n = this.adv3?.length || 0;
    if (!this.adOpts || this.adOpts.n !== n) {
      const many = n > 1;
      this.adOpts = {
        n,
        options: {
          items: 1,
          margin: 0,
          loop: many,
          autoplay: many,
          autoplayTimeout: 4000,
          autoplayHoverPause: true,
          smartSpeed: 700,
          mouseDrag: many,
          touchDrag: many,
          pullDrag: many,
          dots: many,
          nav: false,
        },
      };
    }
    return this.adOpts.options;
  }
}
