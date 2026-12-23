import { Injectable } from '@angular/core';
import { AppService } from './app.service';
import { ApiParameterScript } from '../script/api-parameter';
import * as moment from 'moment';
import { Observable } from 'rxjs';
import { BlockUI, NgBlockUI } from 'ng-block-ui';
import { Roles } from '../auth/roles.enum';
import { NgxPermissionsService, NgxRolesService } from 'ngx-permissions';
import { Notification } from '../appInterface/notification';
import { Router } from '@angular/router';
import { Permission } from '../auth/permissions.enum';
import { ToastrService } from 'ngx-toastr';
import { MembershipService } from './membership.service';

@Injectable({
  providedIn: 'root',
})
export class CommonService {
  @BlockUI() blockUI: NgBlockUI;
  constructor(
    private AppService: AppService,
    private ApiParameterScript: ApiParameterScript,
    private ngxRolesService: NgxRolesService,
    private permissionsService: NgxPermissionsService,
    private router: Router,
    private alert: ToastrService,
    private membership: MembershipService
  ) { }

  // Profile, contact and horoscope views are recorded by the server together with the plan
  // deduction (/membership/profileView, /viewMemberContact, /membership/horoscopeView); members can
  // no longer write those activity tables directly.

  public likeDislikeProfile(data: any) {
    try {
      let loginUserID = this.AppService.authStatus.profile_id;
      this.ApiParameterScript.fetchdata('user_like', {
        projection: ['*'],
        whereConditions: {
          liked_by_profile_id: loginUserID,
          liked_profile: data.user_id || data.auth_ID,
        },
      }).subscribe((res: any) => {
        if (res.success && res['data'].length > 0) {
          let updateData = {
            data: {
              liked_by_profile_id: `${loginUserID}`,
              liked_profile: `${data.user_id || data.auth_ID}`,
              isLiked: data['isLiked'],
              created_At: moment().toISOString(),
            },
            whereConditions: { id: res['data'][0].id },
          };
          this.ApiParameterScript.updatedata('user_like', updateData).subscribe(
            (res: any) => {

              this.alert.success("You Liked This Profile")
             }
          );
        } else {
          let saveData = {
            data: {
              liked_by_profile_id: `${loginUserID}`,
              liked_profile: `${data.user_id || data.auth_ID}`,
              isLiked: data['isLiked'],
              created_At: moment().toISOString(),
            },
          };
          this.ApiParameterScript.savedata('user_like', saveData).subscribe(
            (res: any) => {
              this.alert.success("You Liked This Profile")
             }
          );
        }
      });
      // if (data['isLiked']) {
        this.createNotification(
          data,
          'LIKE_NOTIFICATION_OPERATION',
          'Like your profile'
        );
      // }
    } catch (error) {
    }
  }

  public checkForUserAcceptanceSatus(user_id: any) {
    const simpleObservable = new Observable((observer) => {
      try {
        let query = `SELECT user_privacy,marriage_status,user_status FROM user_info WHERE (user_info.user_status = 'Approved' AND user_info.user_privacy = 'private' AND  user_info.marriage_status = 0 AND user_info.user_id='${user_id}')`;
        this.ApiParameterScript.fetchDataFormQuery(query).subscribe(
          (res: any) => {
            // this.blockUI.stop();
            if (res.success && res['data'].length > 0) {
              var apiData = {
                projection: ['*'],
                whereConditions: {
                  request_by_profile_id: this.AppService.authStatus.profile_id,
                  requested_to_profile_id: user_id,
                  acceptance_status: 'allow',
                },
              };
              this.ApiParameterScript.fetchdata(
                'user_activities_for_profile_privacy',
                apiData
              ).subscribe((res: any) => {
                if (res.success && res['data'].length > 0) {
                  observer.next(true);
                  observer.complete();
                } else {
                  this.ngxRolesService.addRole(Roles.VIEW_PRIVATE_USER, []);
                  observer.next(false);
                  observer.complete();
                }
              });
            } else {
              observer.next(true);
              observer.complete();
            }
          }
        );
      } catch (error) {
        observer.error();
        observer.complete();
      }
    });
    return simpleObservable;
  }

  /**
    * @param data
    * @param type ['CONTACT_VIEW_NOTIFICATION_OPERATION','SEND_MESSAGE_NOTIFICATION_OPERATION','PROFILE_PRIVATE_ACCOUNT_ACCEPT_NOTIFICATION_OPERATION','PROFILE_VIEW_FOR_PRIVATE_ACCOUNT_NOTIFICATION_OPERATION','PROFILE_VIEW_NOTIFICATION_OPERATION',"LIKE_NOTIFICATION_OPERATION"]
    * @param notify_desc
    * @author Suryanarayan Biswal
    * @since 01-01-2024
    */
  public createNotification(
    data: any,
    type: string,
    notify_desc: string | any
  ) {

    var notification: Notification = {
      notify_by_id: this.AppService.authStatus.profile_id,
      notify_to_id: data.user_ID || data.user_id || data.receiver_id || data,
      notify_created_date_time: moment().toISOString(),
      notify_status_view: false,
      notify_desc: notify_desc,
      notify_type: type,
      notify_url: this.AppService.application_url,
      notify_update_date_time: moment().toISOString(),
      notify_expire_data_time: moment().add(5, 'days').toISOString(),
      notify_action_taken:false
    };
    var query = `SELECT *
    FROM notification
    WHERE notify_desc='${notify_desc}' AND notify_created_date_time < notify_expire_data_time AND TIMESTAMPDIFF(HOUR,notify_created_date_time, '${moment().toISOString()}') <=24 AND notify_by_id='${this.AppService.authStatus.profile_id
      }' AND notify_to_id='${notification.notify_to_id}'`;
    this.ApiParameterScript.fetchDataFormQuery(query).subscribe(
      (previousNotificationData: any) => {
        if (
          previousNotificationData.success &&
          previousNotificationData['data'].length == 0
        ) {
          switch (type) {
            case 'LIKE_NOTIFICATION_OPERATION':
              notification['notify_url'] =
                this.AppService.application_url +
                'v1/member-profile/' +
                this.AppService.authStatus.profile_id;

              this.ApiParameterScript.savedata('notification', {
                data: notification,
              }).subscribe((res: any) => {
              });

              break;
            case 'PROFILE_VIEW_NOTIFICATION_OPERATION':
              notification['notify_url'] =
                this.AppService.application_url +
                'v1/member-profile/' +
                this.AppService.authStatus.profile_id;


              this.ApiParameterScript.savedata('notification', {
                data: notification,
              }).subscribe((res: any) => {
              });

              break;
            case 'PROFILE_VIEW_FOR_PRIVATE_ACCOUNT_NOTIFICATION_OPERATION':
              notification['notify_url'] =
                this.AppService.application_url + 'v1/acceptance';


              this.ApiParameterScript.savedata('notification', {
                data: notification,
              }).subscribe((res: any) => {
              });

              break;
            case 'PROFILE_PRIVATE_ACCOUNT_ACCEPT_NOTIFICATION_OPERATION':
              notification['notify_url'] =
                this.AppService.application_url +
                '/v1/member-profile/' +
                this.AppService.authStatus.profile_id;



              this.ApiParameterScript.savedata('notification', {
                data: notification,
              }).subscribe((res: any) => {
              });

              break;
            case 'SEND_MESSAGE_NOTIFICATION_OPERATION':
              notification['notify_url'] =
                this.AppService.application_url + 'chat/' + data.chat_room_id;
              notification[
                'notify_desc'
              ] = `Send Message that "${notify_desc}"`;


              this.ApiParameterScript.savedata('notification', {
                data: notification,
              }).subscribe((res: any) => {
              });
              break;

            case 'CONTACT_VIEW_NOTIFICATION_OPERATION':
              notification['notify_url'] =
                this.AppService.application_url + 'activity/who_view_my_contact_list/';
              this.ApiParameterScript.savedata('notification', {
                data: notification,
              }).subscribe((res: any) => {
              });
              break;

            default:
              break;
          }
        } else {
        }
      }
    );
  }

  /**
   * Open the chat with a member (lists, notifications, likes...): the server checks the plan and
   * counts one chat per new member; reopening an existing chat is free. Plan problems show the
   * upgrade prompt and leave the page as it is.
   */
  initiateChatConnection(profile: any) {
    const id = profile?.viewed_profile_id || profile?.user_id;
    if (!id) return;
    this.membership.startChat(id).subscribe({
      next: (res: any) => {
        if (res?.status && res.connection_id) {
          this.router.navigate(['/chat/' + res.connection_id]);
        } else if (this.membership.isBlocked(res)) {
          this.membership.showUpgradePrompt(res);
        } else {
          this.alert.warning(res?.message || 'Could not open the chat. Please try again.');
        }
      },
      error: () => this.alert.error('Could not open the chat. Please try again.'),
    });
  }

  generateUniqueString() {
    const timestamp = new Date().getTime();
    const randomString = Math.random().toString(36).substring(2); // Generate a random string

    return `${randomString}_${timestamp}_${randomString}`;
  }
  public createLogHistoryForHoroscope(viewProfile: any) {

    try {
      if (viewProfile && viewProfile.user_ID != '') {
        var apiData = {
          projection: ['*'],
          whereConditions: {
            profile_view_by_profile_id: `${this.AppService.authStatus.profile_id}`,
            viewed_profile_id: `${viewProfile.user_ID}`,
          },
        };
        this.ApiParameterScript.fetchdata(
          'user_activities_for_horoscope_details',
          apiData
        ).subscribe((res: any) => {
          if (res.success && res['data'].length > 0) {
            var updatedata = {
              data: {
                profile_view_by_profile_id: `${this.AppService.authStatus.profile_id}`,
                profile_view_by_name: `${this.AppService.authStatus.profile_name}`,
                viewed_profile_id: `${viewProfile.user_ID}`,
                viewed_profile_name: `${viewProfile.user_fname} ${viewProfile.user_lname}`,
                created_At: moment().toISOString(),
                viewed_contact: Number(viewProfile.contact_view_states),
                contact_view_reason: `${viewProfile.contact_view_reason}`,
                profile_view_by_profile_picture: `${this.AppService.authProfile.user_info.user_profile_image}`,
                // "viewed_profile_picture": `${viewProfile.user_profile_image}`
              },
              whereConditions: { id: res['data'][0]['id'] },
            };
            this.ApiParameterScript.updatedata(
              'user_activities_for_horoscope_details',
              updatedata
            ).subscribe((res: any) => {
            });
          } else {
            var savedata = {
              data: {
                profile_view_by_profile_id: `${this.AppService.authStatus.profile_id}`,
                profile_view_by_name: `${this.AppService.authStatus.profile_name}`,
                viewed_profile_id: `${viewProfile.user_ID}`,
                viewed_profile_name: `${viewProfile.user_fname} ${viewProfile.user_lname}`,
                viewed_contact: Number(viewProfile.contact_view_states),
                contact_view_reason: `${viewProfile.contact_view_reason}`,
                created_At: moment().toISOString(),
                profile_view_by_profile_picture: `${this.AppService.authProfile.user_info.user_profile_image}`,
                // "viewed_profile_picture": `${viewProfile.user_profile_image}`
              },
              whereConditions: {},
            };
            this.ApiParameterScript.savedata(
              'user_activities_for_contact_details',
              savedata
            ).subscribe((res: any) => {
            });
          }
          // if (viewProfile.contact_view_states == 1) {
          //   this.createNotification(
          //     viewProfile,
          //     'CONTACT_VIEW_NOTIFICATION_OPERATION',
          //     'Viewed your CONTACT'
          //   );
          // }
        });
      }
    } catch (error) {
      //   'Error In CommonService.createLogHistoryForViewProfile',
      //   error
      // );
    }
  }
}
