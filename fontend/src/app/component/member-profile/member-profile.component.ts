import { BrandingService } from 'src/app/services/branding.service';
import { HttpClient } from '@angular/common/http';
import {
  AfterContentInit,
  AfterViewInit,
  ChangeDetectorRef,
  Component,
  ElementRef,
  OnDestroy,
  OnInit,
  ViewChild,
} from '@angular/core';
import { MatAccordion } from '@angular/material/expansion';
import { ActivatedRoute, Router } from '@angular/router';
import * as _ from 'lodash';
import * as moment from 'moment';
import { BlockUI, NgBlockUI } from 'ng-block-ui';
import { AuthService } from 'src/app/auth/auth.service';
import { AgePipe } from 'src/app/customPipe/age.pipe';
import { ApiParameterScript } from 'src/app/script/api-parameter';
import { AppService } from 'src/app/services/app.service';
import { CommonService } from 'src/app/services/common.service';
import { PlanService } from 'src/app/services/plan.service';
import Swal from 'sweetalert2';
import { MatDialog } from '@angular/material/dialog';
import { ShowkundaliComponent } from '../showkundali/showkundali.component';
import { LockprofilealertComponent } from '../lockprofilealert/lockprofilealert.component';
import { ApiService } from 'src/app/services/api.service';
import { NgxPermissionsService } from 'ngx-permissions';
import { Subscription } from 'rxjs';
import { Permission } from 'src/app/auth/permissions.enum';
import { MembershipResult, MembershipService } from 'src/app/services/membership.service';

/** Contact fields returned by /viewMemberContact ('' when the member did not add one). */
interface ContactDetails {
  name: string;
  mobile: string;
  whatsapp: string;
  email: string;
  address: string;
  permanentAddress: string;
}

@Component({
  selector: 'app-member-profile',
  templateUrl: './member-profile.component.html',
  styleUrls: ['./member-profile.component.scss'],
})
export class MemberProfileComponent
  implements OnInit, OnDestroy, AfterViewInit
{
  // @ViewChild(MatAccordion) accordion: MatAccordion;
  @ViewChild(MatAccordion) accordion: MatAccordion;
  @BlockUI() blockUI: NgBlockUI;
  member_profile_Data: any = {};
  imgURL: string = 'http://localhost/matrimonial/';
  member_profile_picture: any[] = [];
  selecteduploadedFiles: any[] = [];
  displayBasic: boolean = false;
  valueforshowhide: boolean = false;
  responsiveOptions: any[] = [
    {
      breakpoint: '1024px',
      numVisible: 2,
    },
    {
      breakpoint: '768px',
      numVisible: 2,
    },
    {
      breakpoint: '560px',
      numVisible: 2,
    },
  ];
  preferenceuserid: any;
  showContact: boolean = false;
  hororsopebtn: boolean = true;
  hororsopecon: boolean = false;
  contactbtn: boolean = true;
  contactcontent: boolean = false;
  contact: any;
  watermarkimg: any;
  filteredArray: any[] = [];
  likecount: number = 0;
  profileviewcount: number = 0;
  viewadminbtn:boolean = false;

  // ---- Membership (server answers of /membership/profileView) ----
  /** Profile details may be shown (profile view counted or already paid for this member). */
  canSeeDetails = false;
  /** Photos may be shown (photo view counted, already paid, or nothing to show). */
  canSeePhotos = false;
  /** Photo answer (code / usage) for the locked-photo panel. */
  photoAccess: any = null;
  /** Set when the plan blocks this profile (limit reached, expired, no plan). */
  planBlocked: MembershipResult | null = null;

  // ---- Redesign: page state ----
  loading = true;
  notFound = false;
  /** The profile could not be loaded (server or network error): show Retry, not "unavailable". */
  loadError = false;
  activePhoto = 0;
  private paramSub?: Subscription;
  private viewSub?: Subscription;
  constructor(
    private ApiParameterScript: ApiParameterScript,
    private AppService: AppService,
    private _rout: ActivatedRoute,
    private roter: Router,
    private AgePipe: AgePipe,
    private CommonService: CommonService,
    private AuthService: AuthService,
    private plan: PlanService,
    private dialog: MatDialog,
    private ApiService: ApiService,
    private permissions: NgxPermissionsService,
    private cdr: ChangeDetectorRef,
    private membership: MembershipService,
    private branding: BrandingService
  ) {}

  ngOnInit(): void {
    // The plan is checked on the server for every member opened (MembershipProfileGuard + profileView).
    this.loadMember();
  }
  contactAdmin(){
    this.dialog.open(LockprofilealertComponent, {
      width: '400px', // Adjust width as needed
    });
  }
  viewContact(): void {
    // Ensure that the expansion panel containing Contact Details is expanded
    this.accordion?.openAll();
    const contactPanel = document.getElementById('contactPanel');
    if (contactPanel) {
      contactPanel.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    // not unlocked yet: run the same server check as the card's "View contact" button
    if (!this.contactDetails) this.showContactDetails();
  }

  viewContactHoroscop(): void {
    // Ensure that the expansion panel containing Contact Details is expanded
    this.accordion?.openAll();
    const contactPanel = document.getElementById('HoroscopeDetails');
    if (contactPanel) {
      contactPanel.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  ngOnDestroy() {
    this.paramSub?.unsubscribe();
    this.viewSub?.unsubscribe();
    this.accessSub?.unsubscribe();
    clearTimeout(this.leaveTimer);
  }

  ngAfterViewInit(): void {
  }
  loadMember() {
    this.imgURL = this.AppService.getFilePath();
    // page shows skeletons while loading (no full-screen overlay)
    this.getWotermark();

    this.paramSub = this._rout.params.subscribe((res: any) => {
      this.preferenceuserid = res.user_id;
      if (this.preferenceuserid == this.AppService.authStatus.profile_id) {
        this.roter.navigate(['v1/my-profile']);
        return;
      }
      this.openMember(res.user_id);
    });

  }

  /** Retry button of the load-error state (same member, nothing else changes). */
  retryLoad() {
    if (this.preferenceuserid) this.openMember(this.preferenceuserid);
  }

  private openMember(user_id: string) {
    this.resetForMember();
    this.profileView(user_id);
    this.profileLike(user_id);
    // The server checks the plan, counts the profile view (and photo view) once per member and
    // records it; the page shows what the answer allows. See membershipService.js.
    this.viewSub?.unsubscribe();
    this.viewSub = this.membership.profileView(user_id).subscribe({
      next: (view: MembershipResult) => {
        if (user_id !== this.preferenceuserid) return; // a newer profile was opened
        if (view?.code === 'PRIVATE_PROFILE') {
          this.roter.navigate(['v1/request/' + user_id]);
          return;
        }
        if (!view?.status) {
          this.loading = false;
          if (this.membership.isBlocked(view)) {
            this.planBlocked = view;
            this.membership.showUpgradePrompt(view);
          } else {
            this.showFailure(view);
          }
          return;
        }
        this.canSeeDetails = true;
        this.photoAccess = view['photos'] || null;
        this.canSeePhotos = !!view['photos']?.allowed;
        if (this.canSeePhotos) this.profileImageSlider(user_id);
        this.afterProfileUnlocked(user_id);
      },
      error: (err: any) => {
        if (user_id !== this.preferenceuserid) return;
        this.loading = false;
        // HTTP errors (500, network, expired session) carry the server's answer in err.error
        this.showFailure(err?.error);
      },
    });
  }

  /**
   * "This profile isn't available" only when the server says so (member missing, not approved,
   * blocked, or a bad link). Server / network errors get a retry instead, so a temporary failure
   * is never shown as a removed profile.
   */
  private showFailure(res: any) {
    if (res?.code === 'NOT_FOUND' || res?.code === 'INVALID') {
      this.notFound = true;
    } else {
      this.loadError = true;
    }
  }

  /** Contact / Kundali state, horoscope state and the profile data, once the view is allowed. */
  private afterProfileUnlocked(user_id: string) {
    // Contact + Kundali request state come from the server (contact details only once unlocked).
    this.loadAccess(user_id);
    const query = `SELECT viewed_horoscope
    FROM user_activities_for_horoscope_details
    WHERE viewed_profile_id = '${user_id}' AND profile_view_by_profile_id = '${this.AppService.authStatus.profile_id}'`;
    this.ApiParameterScript.fetchDataFormQuery(query).subscribe((responce: any) => {
      if (user_id !== this.preferenceuserid) return;
      const seen = responce?.success && responce['data'].length > 0 && responce['data'][0].viewed_horoscope == 1;
      this.hororsopebtn = !seen;
      this.hororsopecon = seen;
    });
    this.CommonService.checkForUserAcceptanceSatus(user_id).subscribe((satus: any) => {
      if (!satus) {
        this.roter.navigate(['v1/request/' + user_id]);
        return;
      }
      // Explicit columns, same table order as before (identical merge of same-named
      // columns) but without auth_user.* — the login record (incl. password hash)
      // must never reach the browser. Contact columns (e-mail, phone, WhatsApp, addresses)
      // are left out too: they come only from /viewMemberContact once the plan allows it.
      const query = `SELECT user_info.Id, user_info.user_profileType, user_info.user_id, user_info.user_fname,
        user_info.user_lname, user_info.user_full_name, user_info.deleted, user_info.status, user_info.user_creation_date_time,
        user_info.updateon, user_info.user_has_complete_profile, user_info.user_dob, user_info.user_age, user_info.user_gender,
        user_info.user_profile_image, user_info.user_mother_toungh, user_info.user_marital_status,
        user_info.user_membership_plan_active, user_info.user_membership_plan_type, user_info.user_ready_for_active_account,
        user_info.user_status, user_info.online_status, user_info.spotlight, user_info.marriage_status, user_info.user_privacy,
        user_info.user_mail_varification, user_info.user_phone_varification,
        user_religion.*, auth_user.auth_ID,
        user_locations.user_ID, user_locations.user_country, user_locations.user_state, user_locations.user_city,
        user_locations.completed, user_locations.user_Permanent_city, user_locations.user_Permanent_state,
        user_locations.user_Permanent_country, user_locations.user_current_and_permanent_address_same,
        user_family.*, user_physical_details.*, user_about.*, user_diet_hobbies.*,
        user_education_occupations.*, user_horoscope.*
        FROM user_info
        LEFT JOIN user_religion ON user_info.user_id = user_religion.user_ID
        LEFT JOIN auth_user ON user_info.user_id = auth_user.auth_ID
        LEFT JOIN user_locations ON user_info.user_id = user_locations.user_ID
        LEFT JOIN user_family ON user_info.user_id = user_family.user_ID
        LEFT JOIN user_physical_details ON user_info.user_id = user_physical_details.user_ID
        LEFT JOIN user_about ON user_info.user_id = user_about.user_ID
        LEFT JOIN user_diet_hobbies ON user_info.user_id = user_diet_hobbies.user_ID
        LEFT JOIN user_education_occupations ON user_info.user_id = user_education_occupations.user_ID
        LEFT JOIN user_horoscope ON user_info.user_id = user_horoscope.user_ID
        WHERE (user_info.user_status = 'Approved' AND user_info.status = 1 AND user_info.deleted = 1 AND user_info.user_id='${user_id}')`;
      // Not cached: the cache keeps whatever came back, so a failed request would keep showing
      // the error for minutes after the server recovered.
      this.ApiParameterScript.fetchDataFormQuery(query, false).subscribe((res: any) => {
        this.blockUI.stop();
        if (user_id !== this.preferenceuserid) return; // stale response
        this.loading = false;
        if (res?.success && Array.isArray(res['data']) && res['data'].length > 0) {
          this.member_profile_Data = res['data'][0];
        } else if (res?.success && Array.isArray(res['data'])) {
          this.notFound = true; // the query ran: the member is not (or no longer) approved, or not active
        } else {
          this.loadError = true; // request failed or was refused
        }
      });
    });
  }

  /** Blocking hides this member from you; ask first (it was a one-tap action). */
  confirmBlock(userid: any) {
    if (!userid) return;
    Swal.fire({
      title: 'Block this profile?',
      text: 'You will no longer see this member in your matches. You can unblock them later from Blocked Profiles.',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'Yes, block',
      cancelButtonText: 'Cancel',
      reverseButtons: true,
    }).then((result: any) => {
      if (result.isConfirmed) this.ignoreProfile(userid);
    });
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

  shortlistedProfile(memberProfileData: any) {
    this.blockUI.start('Please Wait...');
    let loginuserid = this.AppService.authStatus.profile_id;
    this.ApiParameterScript.fetchdata(
      'user_activities_for_shortlisted_profile',
      {
        projection: ['*'],
        whereConditions: {
          shortlisted_by_user_id: loginuserid,
          shortlist_user_id: memberProfileData.user_id,
        },
      }
    ).subscribe((res: any) => {
      if (res.success && res['data'].length > 0) {
        let updateData = {
          data: {
            shortlisted_by_user_id: loginuserid,
            shortlist_user_id: memberProfileData.user_id,
            shortlisted_by_profile_images: `${this.AppService.authProfile.user_info.user_profile_image}`,
            shortlisted_profile_images: memberProfileData.user_profile_image,
            created_At: moment().toISOString(),
          },
          whereConditions: {
            shortlisted_by_user_id: loginuserid,
            shortlist_user_id: memberProfileData.user_id,
          },
        };
        this.ApiParameterScript.updatedata(
          'user_activities_for_shortlisted_profile',
          updateData
        ).subscribe((res: any) => {
          this.blockUI.stop();
          if (res.success) {
            Swal.fire(
              'Success',
              'You Already Shortlisted This Profile',
              'success'
            ).then((ress: any) => {});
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
            shortlisted_by_user_id: loginuserid,
            shortlist_user_id: memberProfileData.user_id,
            shortlisted_by_profile_images: `${this.AppService.authProfile.user_info.user_profile_image}`,
            shortlisted_profile_images: memberProfileData.user_profile_image,
            created_At: moment().toISOString(),
          },
        };
        this.ApiParameterScript.savedata(
          'user_activities_for_shortlisted_profile',
          saveData
        ).subscribe((res: any) => {
          this.blockUI.stop();
          if (res.success) {
            Swal.fire(
              'Success',
              'You Shortlisted This Profile',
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
      }
    });
  }

  getPicture(userid: any) {
    var apiData = {
      projection: ['*'],
      whereConditions: {
        user_ID: userid,
        status: 'approved',
      },
    };
    this.member_profile_picture = [];
    this.selecteduploadedFiles = [];
    this.blockUI.start('Loading Profile Photo..');
    this.ApiParameterScript.fetchdata('user_profile_images', apiData).subscribe(
      (res: any) => {
        this.blockUI.stop();

        if (res.success && res['data'].length > 0) {
          this.displayBasic = true;
          this.member_profile_picture = res['data'];
          res['data'].forEach((element: any) => {
            this.selecteduploadedFiles.push({
              previewImageSrc: `${this.AppService.getFilePath()}${
                element.user_profile_images
              }`,
              thumbnailImageSrc: `${this.AppService.getFilePath()}${
                element.user_profile_images
              }`,
              alt: element.user_profile_images,
              title: element.user_profile_images,
            });
          });
        }
      }
    );
  }
  generateIntroduction(profile: any) {
    //

    // return `${profile.user_fname} ${profile.user_lname} is a ${this.AgePipe.transform(profile.user_dob)} year old ${profile.user_occupation} residing at ${profile.user_Permanent_city} in ${profile.user_Permanent_state}, ${profile.user_Permanent_country}.`
    return `<h1 class="fw-600 text_name text-uppercase" >${
      profile.user_fname
    } ${profile.user_lname},</h1>
                    <p  class=" text-justify ">
                        Is a ${this.AgePipe.transform(
                          profile.user_dob
                        )}-year-old ${profile.user_gender} from <strong>${
      profile.user_Permanent_city
    }, ${profile.user_Permanent_state}, ${
      profile.user_Permanent_country
    }.</strong> she hold a <strong class="text-danger">${
      profile.user_highest_education
    }</strong>  degree and additional education with an <strong class="text-danger">${
      profile.user_additional_education
    }</strong>. Currently, she is  employed as a <strong class="text-success">${
      profile.user_occupation
    }</strong> at a private company in ${profile.user_occupation_location}.
                    </p>`;
  }

  /** Open the chat with this member: the server counts one chat per new member (reopening is free). */
  chatLoading = false;
  initiateChatConnection(profile: any) {
    const id = profile?.user_id || this.preferenceuserid;
    if (!id || this.chatLoading) return;
    this.chatLoading = true;
    this.membership.startChat(id).subscribe({
      next: (res: MembershipResult) => {
        this.chatLoading = false;
        if (res?.status && res['connection_id']) {
          this.roter.navigate(['/chat/' + res['connection_id']]);
          return;
        }
        this.showAccessMessage(res, 'Send Message');
      },
      error: (err: any) => {
        this.chatLoading = false;
        this.showAccessMessage(err?.error, 'Send Message');
      },
    });
  }

  generateUniqueString() {
    const timestamp = new Date().getTime();
    const randomString = Math.random().toString(36).substring(2); // Generate a random string

    return `${randomString}_${timestamp}_${randomString}`;
  }

  like(data: any) {
    data['isLiked'] = data['isLiked'] ? false : true;
    this.CommonService.likeDislikeProfile(data);
  }

  openModal(): void {
    let data = {
      id: this.preferenceuserid,
    };
    const dialogRef = this.dialog.open(ShowkundaliComponent, {
      width: '400px',
      data, // Adjust width as needed
    });

    dialogRef.afterClosed().subscribe((result) => {
    });
  }

  /**
   * View the member's approved Kundali: the server checks the plan and counts one horoscope view
   * per member (a member already viewed is free), then the Kundali opens.
   */
  horoscopeLoading = false;
  showHoroscopeDetails() {
    if (this.horoscopeLoading || !this.preferenceuserid) return;
    const userId = this.preferenceuserid;
    this.horoscopeLoading = true;
    this.membership.horoscopeView(userId).subscribe({
      next: (res: MembershipResult) => {
        this.horoscopeLoading = false;
        if (userId !== this.preferenceuserid) return;
        if (res?.status) {
          this.hororsopebtn = false;
          this.hororsopecon = true;
          this.openModal();
          return;
        }
        if (res?.code === 'KUNDALI_NOT_AVAILABLE') {
          this.kundaliAvailable = false;
          Swal.fire({ icon: 'info', title: 'Kundali not available', text: res.message });
          return;
        }
        this.showAccessMessage(res, 'View Kundali');
      },
      error: (err: any) => {
        this.horoscopeLoading = false;
        this.showAccessMessage(err?.error, 'View Kundali');
      },
    });
  }
  // =====================================================================
  // View Contact / Request for Kundali
  // Every plan check, deduction and record is done by the server (/viewMemberContact,
  // /requestKundali); the page only shows the result. See memberAccessController.js.
  // =====================================================================
  /** Contact details of this member, only after the server unlocked them. */
  contactDetails: ContactDetails | null = null;
  contactLoading = false;
  kundaliAvailable = false;
  kundaliRequested = false;
  kundaliLoading = false;
  private accessSub?: Subscription;

  /** Label of the Kundali button: View (uploaded), Requested (sent) or Request. */
  get kundaliLabel(): string {
    if (this.kundaliAvailable) return 'View Kundali';
    return this.kundaliRequested ? 'Requested' : 'Request for Kundali';
  }

  /** Button state when the page opens: saved on the server, so it survives refresh and re-login. */
  loadAccess(userId: string) {
    this.accessSub?.unsubscribe();
    this.accessSub = this.plan.memberProfileAccess(userId).subscribe({
      next: (res: any) => {
        if (userId !== this.preferenceuserid || !res?.success) return;
        this.applyContactState(res.contact?.state, res.contact?.details);
        this.kundaliAvailable = !!res.kundali?.available;
        this.kundaliRequested = !!res.kundali?.requested;
      },
      error: () => {}, // buttons keep their default state; a click shows any error
    });
  }

  private applyContactState(state: string, details: ContactDetails | null) {
    this.contactDetails = state === 'unlocked' && details ? details : null;
    this.contactcontent = !!this.contactDetails;
    this.contactbtn = !this.contactDetails;
    this.viewadminbtn = state === 'admin' || !!this.contactDetails;
  }

  showContactDetails() {
    if (this.contactLoading || !this.preferenceuserid) return;
    const userId = this.preferenceuserid;
    this.contactLoading = true;
    this.plan.viewMemberContact(userId).subscribe({
      next: (res: any) => {
        this.contactLoading = false;
        if (userId !== this.preferenceuserid) return;
        if (res?.success && res.details) {
          this.applyContactState('unlocked', res.details);
          setTimeout(() => this.scrollToSection('contactPanel'));
          if (res.code === 'UNLOCKED') {
            this.membership.refresh();
            const left = typeof res.remaining === 'number' ? ` You have ${res.remaining} contact view${res.remaining === 1 ? '' : 's'} left.` : '';
            Swal.fire({ icon: 'success', title: 'Contact unlocked', text: `${res.message}${left}`, timer: 2600, showConfirmButton: false });
          }
          return;
        }
        if (res?.contactAdmin) {
          this.applyContactState('admin', null);
          this.dialog.open(LockprofilealertComponent, { width: '400px' });
          return;
        }
        this.showAccessMessage(res, 'View contact');
      },
      error: (err: any) => {
        this.contactLoading = false;
        this.showAccessMessage(err?.error, 'View contact');
      },
    });
  }

  /** Request for Kundali, or open it when the member has uploaded one. */
  onKundaliClick() {
    if (this.kundaliAvailable) {
      this.showHoroscopeDetails();
      return;
    }
    if (this.kundaliRequested || this.kundaliLoading || !this.preferenceuserid) return;
    const userId = this.preferenceuserid;
    this.kundaliLoading = true;
    this.plan.requestKundali(userId).subscribe({
      next: (res: any) => {
        this.kundaliLoading = false;
        if (userId !== this.preferenceuserid) return;
        if (res?.code === 'KUNDALI_REQUESTED' || res?.code === 'ALREADY_REQUESTED') {
          this.kundaliRequested = true;
          Swal.fire({ icon: 'success', title: 'Requested', text: res.message, timer: 2600, showConfirmButton: false });
          return;
        }
        if (res?.code === 'KUNDALI_AVAILABLE') {
          this.kundaliAvailable = true;
          this.showHoroscopeDetails();
          return;
        }
        this.showAccessMessage(res, 'Request for Kundali');
      },
      error: (err: any) => {
        this.kundaliLoading = false; // the button stays "Request for Kundali"
        this.showAccessMessage(err?.error, 'Request for Kundali');
      },
    });
  }

  /** Refused or failed action: plan problems show the shared upgrade prompt, anything else a short message. */
  private showAccessMessage(res: any, title: string) {
    if (this.membership.isBlocked(res)) {
      this.membership.showUpgradePrompt(res);
      return;
    }
    const text = res?.message && res.code ? res.message : 'Something went wrong. Please try again.';
    Swal.fire({ icon: res?.code ? 'info' : 'error', title, text });
  }

  /** Locked photos: show the same upgrade prompt the server answered with. */
  unlockPhotos() {
    if (this.photoAccess && this.membership.isBlocked(this.photoAccess)) {
      this.membership.showUpgradePrompt({ ...this.photoAccess, activity: 'photo_view' });
    } else {
      this.roter.navigateByUrl('/subscription/plan');
    }
  }

  hight(data: number) {
    let flore = data * 0.0328084;
    let inc = ((data * 0.0328084) % 1) * 12;
    return Math.floor(flore) + ' ft ' + Math.ceil(inc) + ' in';
  }
  getWotermark() {
    // With the server-side watermark on, every photo already carries it: no second overlay.
    if (this.branding.snapshot.watermark.enabled) {
      this.watermarkimg = '';
      return;
    }
    var query = `
    SELECT image FROM watermark WHERE status = 1`;
    this.ApiParameterScript.fetchDataFormQuery(query).subscribe(
      (reponce: any) => {
        if (reponce.status && reponce['data'].length > 0) {
          this.watermarkimg =
            this.imgURL + 'watermark/' + reponce['data'][0].image;
        }
      }
    );
  }
  profileImageSlider(data: any) {
    this.filteredArray = [];

    // First query to get approved user profile images
    var query = `
    SELECT user_profile_images FROM user_profile_images WHERE status = 'approved' AND user_ID = '${data}'`;

    this.ApiParameterScript.fetchDataFormQuery(query).subscribe(
      (response: any) => {
        if (response.status && response['data'].length > 0) {
          const approvedImages = response['data'];

          // Second query to get user profile image from user_info
          var queryr = `
          SELECT user_profile_image FROM user_info WHERE user_id = '${data}'`;

          this.ApiParameterScript.fetchDataFormQuery(queryr).subscribe(
            (responseFromUser: any) => {
              if (
                responseFromUser.status &&
                responseFromUser['data'].length > 0
              ) {
                const userImages = responseFromUser['data'];

                // Filter and prioritize images
                userImages.forEach((ele: any) => {
                  const match = approvedImages.find(
                    (ele1: any) =>
                      ele1.user_profile_images === ele.user_profile_image
                  );
                  if (match) {
                    this.filteredArray.push(match);
                  }
                });

                // Add remaining approved images that are not matched
                approvedImages.forEach((ele: any) => {
                  const match = userImages.find(
                    (ele1: any) =>
                      ele.user_profile_images === ele1.user_profile_image
                  );
                  if (!match) {
                    this.filteredArray.push(ele);
                  }
                });
              } else {
                // If no user images, just add all approved images
                this.filteredArray = approvedImages;
              }
            }
          );
        }
      }
    );
  }
  profileLike(data: any) {
    var queryr = `
    SELECT count(1) as count  FROM user_like WHERE liked_profile = '${data}'`;
    this.ApiParameterScript.fetchDataFormQuery(queryr).subscribe(
      (responseFromUser: any) => {
        if (responseFromUser.status && responseFromUser['data'].length > 0) {
          this.likecount = responseFromUser['data'][0].count;
        }
      }
    );
  }
  profileView(data: any) {
    var queryr = `
    SELECT count(1) as count FROM user_activities_for_view_profile WHERE viewed_profile_id = '${data}'`;
    this.ApiParameterScript.fetchDataFormQuery(queryr).subscribe(
      (responseFromUser: any) => {
        if (responseFromUser.status && responseFromUser['data'].length > 0) {
          this.profileviewcount = responseFromUser['data'][0].count;
        }
      }
    );
  }

  // =====================================================================
  // Redesign helpers
  // =====================================================================
  /** Clear everything from the previously viewed member (no stale data between profiles). */
  private resetForMember() {
    this.loading = true;
    this.notFound = false;
    this.loadError = false;
    this.member_profile_Data = {};
    this.filteredArray = [];
    this.activePhoto = 0;
    this.photoLeaving = -1;
    this.photoStaged = -1;
    this.likecount = 0;
    this.profileviewcount = 0;
    this.contactbtn = true;
    this.contactcontent = false;
    this.viewadminbtn = false;
    this.hororsopebtn = true;
    this.hororsopecon = false;
    this.contactDetails = null;
    this.contactLoading = false;
    this.kundaliAvailable = false;
    this.kundaliRequested = false;
    this.kundaliLoading = false;
    this.canSeeDetails = false;
    this.canSeePhotos = false;
    this.photoAccess = null;
    this.planBlocked = null;
    this.horoscopeLoading = false;
    this.chatLoading = false;
  }

  get fullName(): string {
    const d = this.member_profile_Data || {};
    const n = [d.user_fname, d.user_lname].filter(Boolean).join(' ').trim();
    return n || d.user_full_name || '';
  }

  /** Text for a profile value; '' for null / undefined / 'NA' / 'null' / NaN. */
  val(v: any): string {
    if (v === null || v === undefined) return '';
    const s = String(v).trim();
    return !s || /^(na|null|undefined|nan)$/i.test(s) ? '' : s;
  }

  join(...parts: any[]): string {
    return parts.map((p) => this.val(p)).filter(Boolean).join(', ');
  }

  /** Annual income is stored in lakhs (the old page multiplied by 100000). */
  income(v: any): string {
    const n = Number(v);
    if (this.val(v) && n === 0) return '₹0 (No income)'; // 0 is a real income, not "not given"
    if (!this.val(v) || isNaN(n) || n <= 0) return this.val(v);
    return '₹' + (n * 100000).toLocaleString('en-IN');
  }

  photoUrl(p: any): string {
    return p?.user_profile_images ? this.imgURL + p.user_profile_images : '';
  }

  // =====================================================================
  // Photo viewer: card-stack transition (transform + opacity only)
  // ---------------------------------------------------------------------
  // All photos share one frame. Each slide has a state class:
  //   is-active  – on top, in place
  //   is-next    – waiting off to the right (comes in over the current photo when going forward)
  //   is-prev    – waiting behind, slightly smaller (revealed when going back)
  //   is-far     – not near the current photo (image not rendered)
  // Going forward the incoming photo glides in from the right over the current one, which sinks
  // back; going back the top photo lifts off to the right, revealing the previous one.
  // Buttons, dots, thumbnails, arrow keys and swipes all go through goToPhoto(), so they animate
  // the same way. Only the current photo and its neighbours are rendered, so the next/previous
  // images are already loaded and decoded before they animate in.
  // =====================================================================
  @ViewChild('photoViewer') photoViewer?: ElementRef<HTMLElement>;
  /** Slide that is animating out (-1 = none). */
  photoLeaving = -1;
  /** Slide placed at its start position just before it animates in (-1 = none). */
  photoStaged = -1;
  /** Direction of the last change, also used while dragging. */
  photoDir: 'next' | 'prev' = 'next';
  private leaveTimer: any;

  get photoCount(): number {
    return this.filteredArray.length;
  }

  private wrap(i: number): number {
    const n = this.photoCount;
    return n ? (i + n) % n : 0;
  }

  /** State class for slide i (see above). */
  slideState(i: number): string {
    const n = this.photoCount;
    const a = this.activePhoto;
    if (i === a) return 'is-active';
    if (i === this.photoStaged || i === this.photoLeaving) {
      // staged: where it comes in from; leaving: where it goes to
      const goesForward = this.photoDir === 'next';
      if (i === this.photoStaged) return goesForward ? 'is-next' : 'is-prev';
      return goesForward ? 'is-prev' : 'is-next';
    }
    if (n === 2) {
      // the only other photo is both neighbours: put it where the current drag / last move needs it
      return this.photoDragX > 0 || (this.photoDragX === 0 && this.photoDir === 'prev') ? 'is-prev' : 'is-next';
    }
    if (i === this.wrap(a + 1)) return 'is-next';
    if (i === this.wrap(a - 1)) return 'is-prev';
    return 'is-far';
  }

  /** Render the image only for the current photo, its neighbours and any photo animating. */
  slideRendered(i: number): boolean {
    return this.slideState(i) !== 'is-far';
  }

  goToPhoto(target: number, dir?: 'next' | 'prev') {
    const n = this.photoCount;
    if (n < 2) return;
    target = this.wrap(target);
    const from = this.activePhoto;
    if (target === from) return;
    const prevDir = this.photoDir;
    this.photoDir = dir || (target > from ? 'next' : 'prev');
    const startState = this.photoDir === 'next' ? 'is-next' : 'is-prev';
    // 1) a photo that is not already waiting at its start position (a dot/thumbnail jump, or the
    //    2-photo case after a direction change) is first placed there without animation ...
    const savedDir = this.photoDir;
    this.photoDir = prevDir;
    const waiting = this.slideState(target) === startState;
    this.photoDir = savedDir;
    this.photoLeaving = from;
    if (!waiting) {
      this.photoStaged = target;
      this.cdr.detectChanges();
      void this.photoViewer?.nativeElement.offsetWidth; // commit the start position before animating
    }
    // 2) ... then it becomes active: CSS transitions move it in and the old one out
    this.activePhoto = target;
    this.photoStaged = -1;
    clearTimeout(this.leaveTimer);
    this.leaveTimer = setTimeout(() => {
      this.photoLeaving = -1;
    }, 420);
  }

  prevPhoto() {
    this.goToPhoto(this.activePhoto - 1, 'prev');
  }

  nextPhoto() {
    this.goToPhoto(this.activePhoto + 1, 'next');
  }

  onPhotoKey(e: KeyboardEvent) {
    if (e.key === 'ArrowRight') { e.preventDefault(); this.nextPhoto(); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); this.prevPhoto(); }
  }

  /** 0..1 drag progress for the CSS (how far the next/previous photo has come in). */
  get photoDragProgress(): number {
    const w = this.photoViewer?.nativeElement.clientWidth || 320;
    return Math.min(1, Math.abs(this.photoDragX) / (w * 0.6));
  }

  // ---- touch swipe on the photo (phones / tablets) ----
  /** Live drag offset in px while a finger moves the photo (0 = not dragging). */
  photoDragX = 0;
  private touchStartX = 0;
  private touchStartY = 0;
  private touchAxis: 'x' | 'y' | null = null;
  private swipedAt = 0;

  onPhotoTouchStart(e: TouchEvent) {
    if (this.photoCount < 2 || e.touches.length !== 1) return;
    this.touchStartX = e.touches[0].clientX;
    this.touchStartY = e.touches[0].clientY;
    this.touchAxis = null;
    this.photoDragX = 0;
  }

  onPhotoTouchMove(e: TouchEvent) {
    if (this.photoCount < 2 || e.touches.length !== 1) return;
    const dx = e.touches[0].clientX - this.touchStartX;
    const dy = e.touches[0].clientY - this.touchStartY;
    // decide once per gesture: sideways drags move the photo, vertical ones scroll the page
    if (!this.touchAxis && (Math.abs(dx) > 8 || Math.abs(dy) > 8)) this.touchAxis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
    if (this.touchAxis === 'x') this.photoDragX = dx;
  }

  onPhotoTouchEnd() {
    if (this.touchAxis === 'x') {
      const dx = this.photoDragX;
      // release: change photo while the drag offset is still known, then transitions run from
      // the dragged position to the final one (or back, for a short drag)
      if (dx < -50) this.nextPhoto();
      else if (dx > 50) this.prevPhoto();
      this.swipedAt = Date.now();
    }
    this.touchAxis = null;
    this.photoDragX = 0;
  }

  /** Tap opens the full-screen viewer (not after a swipe). */
  onPhotoClick() {
    if (Date.now() - this.swipedAt < 400) return;
    this.getPicture(this.member_profile_Data?.user_id);
  }

  scrollToSection(id: string) {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}
