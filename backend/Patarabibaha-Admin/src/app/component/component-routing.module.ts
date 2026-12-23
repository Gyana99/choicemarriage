import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';
import { AuthGuard } from '../auth/auth.guard';
import { DashboardComponent } from './dashboard/dashboard.component';
import { UserViewComponent } from './user-view/user-view.component';
import { AlluserdataComponent } from './alluserdata/alluserdata.component';
import { MakepaidComponent } from './makepaid/makepaid.component';
import { UpgradeuserplanComponent } from './upgradeuserplan/upgradeuserplan.component';
import { SpotlightComponent } from './spotlight/spotlight.component';
import { ViewSpotlightComponent } from './view-spotlight/view-spotlight.component';
import { LogoComponent } from './logo/logo.component';
import { BannerComponent } from './banner/banner.component';
import { CouponComponent } from './coupon/coupon.component';
import { MatchmakingComponent } from './matchmaking/matchmaking.component';
import { MatchpageComponent } from './matchpage/matchpage.component';
import { LoginactivityComponent } from './loginactivity/loginactivity.component';
import { LoginactivityallComponent } from './loginactivityall/loginactivityall.component';
import { LikeprofiledetailsComponent } from './likeprofiledetails/likeprofiledetails.component';
import { LikeprofileviewComponent } from './likeprofileview/likeprofileview.component';
import { IgnoreactivityComponent } from './ignoreactivity/ignoreactivity.component';
import { IgnoredeatilsComponent } from './ignoredeatils/ignoredeatils.component';
import { ExpirememberComponent } from './expiremember/expiremember.component';
import { SalesreportComponent } from './salesreport/salesreport.component';
import { WatermarkComponent } from './watermark/watermark.component';
import { WebsiteBrandingComponent } from './website-branding/website-branding.component';
import { ChildWebsitesComponent } from './child-websites/child-websites.component';
import { UnsavedChangesGuard } from './website-branding/unsaved-changes.guard';
import { CreateUserComponent } from './create-user/create-user.component';
import { DesignationComponent } from './designation/designation.component';
import { UserfilterComponent } from './userfilter/userfilter.component';
import { PhonevalidationComponent } from './phonevalidation/phonevalidation.component';
import { EmailvalidationComponent } from './emailvalidation/emailvalidation.component';
import { MarriagestatusComponent } from './marriagestatus/marriagestatus.component';
import { MarriagecombinationComponent } from './marriagecombination/marriagecombination.component';
import { PlanDeatilsComponent } from './plan-deatils/plan-deatils.component';
import { AdminComponent } from '../layout/admin/admin.component';
import { HoroscopeComponent } from './horoscope/horoscope.component';
import { ContactviewComponent } from './contactview/contactview.component';
import { DatabasebackupComponent } from './databasebackup/databasebackup.component';
import { BulkemailsendComponent } from './bulkemailsend/bulkemailsend.component';
import { BulksmssendComponent } from './bulksmssend/bulksmssend.component';
import { DeletedatashowComponent } from './deletedatashow/deletedatashow.component';
import { PrimiumuserComponent } from './primiumuser/primiumuser.component';
import { FreeuserComponent } from './freeuser/freeuser.component';
import { UnderconstractionComponent } from '../shared/underconstraction/underconstraction.component';
import { RoleManagementComponent } from './role-management/role-management.component';
import { OnlineuserComponent } from './onlineuser/onlineuser.component';
import { SuspendeduserComponent } from './suspendeduser/suspendeduser.component';
import { PageNotFoundComponent } from '../pages/page-not-found/page-not-found.component';
import { ErrorPageComponent } from '../pages/error-page/error-page.component';
import { TicketComponent } from './ticket/ticket.component';
import { FeedbackComponent } from './feedback/feedback.component';



const routes: Routes = [
  {
    path: '',
    component:AdminComponent,
    children: [
      {
        path: '',
        redirectTo: 'landing-page',
        pathMatch: 'full'
        // component: DashboardComponent
      },
      {
        path: 'dashboard',
        canActivate: [AuthGuard],
        component: DashboardComponent
      },
      {
        path: 'user/:profile_id',
        canActivate: [AuthGuard],
        canDeactivate: [UnsavedChangesGuard],
        component: UserViewComponent
      },
      {
        path: 'alluserdata',
        canActivate: [AuthGuard],
        component: AlluserdataComponent
      },
      {
        path: 'addtopaid',
        canActivate: [AuthGuard],
        component: MakepaidComponent
      },
      {
        path: 'upgrade',
        canActivate: [AuthGuard],
        component: UpgradeuserplanComponent
      },
      {
        path: 'spotlight',
        canActivate: [AuthGuard],
        component: SpotlightComponent
      },
      {
        path: 'view-spotlight',
        canActivate: [AuthGuard],
        component: ViewSpotlightComponent
      },
      {
        path: 'logo-page',
        canActivate: [AuthGuard],
        component: LogoComponent
      },
      {
        path: 'banner-page',
        canActivate: [AuthGuard],
        component: BannerComponent
      },
      {
        path: 'deatils-page',
        canActivate: [AuthGuard],
        component: CouponComponent
      },
      {
        path: 'match-makng-page',
        canActivate: [AuthGuard],
        component: MatchmakingComponent
      },
      {
        path: 'matches-page/:id',
        canActivate: [AuthGuard],
        component: MatchpageComponent
      },
      {
        path: 'login-activity',
        canActivate: [AuthGuard],
        component: LoginactivityComponent
      },
      {
        path: 'login-activity/details/:id',
        canActivate: [AuthGuard],
        component: LoginactivityallComponent
      },
      {
        path: 'like-activity',
        canActivate: [AuthGuard],
        component: LikeprofileviewComponent
      },
      {
        path: 'like-activity/details/:id',
        canActivate: [AuthGuard],
        component: LikeprofiledetailsComponent
      },
      {
        path: 'ignore-activity',
        canActivate: [AuthGuard],
        component: IgnoreactivityComponent
      },
      {
        path: 'ignore-activity-details/:id',
        canActivate: [AuthGuard],
        component: IgnoredeatilsComponent
      },
      {
        path: 'expire-member',
        canActivate: [AuthGuard],
        component: ExpirememberComponent
      },
      {
        path: 'sales-report',
        canActivate: [AuthGuard],
        component: SalesreportComponent
      }, {
        path: 'water-page',
        canActivate: [AuthGuard],
        component: WatermarkComponent
      },
      {
        // Settings → Website Branding (the API allows SUPER_ADMIN only)
        path: 'website-branding',
        canActivate: [AuthGuard],
        canDeactivate: [UnsavedChangesGuard],
        component: WebsiteBrandingComponent
      },
      {
        // Settings → Child Websites (credentials: SUPER_ADMIN only, checked by the API)
        path: 'child-websites',
        canActivate: [AuthGuard],
        component: ChildWebsitesComponent
      },
      {
        path: 'create_user',
        canActivate: [AuthGuard],
        component: CreateUserComponent
      },
      {
        path: 'designation',
        canActivate: [AuthGuard],
        component: DesignationComponent
      }, {
        path: 'filter',
        canActivate: [AuthGuard],
        component: UserfilterComponent
      }, {
        path: 'phone-validation',
        canActivate: [AuthGuard],
        component: PhonevalidationComponent
      }, {
        path: 'email-validation',
        canActivate: [AuthGuard],
        component: EmailvalidationComponent
      }, {
        path: 'marriage',
        canActivate: [AuthGuard],
        component: MarriagestatusComponent
      }, {
        path: 'marriage-combine/:id',
        canActivate: [AuthGuard],
        component: MarriagecombinationComponent
      },

      {
        path: 'chatingpage/:id',
        redirectTo: '/chating',
        pathMatch: 'full'
      }, {
        path: 'plan-Deatils/:id',
        canActivate: [AuthGuard],
        component: PlanDeatilsComponent
      },
      {
        path: 'horoscope-view',
        canActivate: [AuthGuard],
        component: HoroscopeComponent
      },{
        path: 'contact-view',
        canActivate: [AuthGuard],
        component: ContactviewComponent
      },{
        path: 'database-backup',
        canActivate: [AuthGuard],
        component: DatabasebackupComponent
      },{
        path: 'bulkemail',
        canActivate: [AuthGuard],
        component: BulkemailsendComponent
      },{
        path: 'bulksms',
        canActivate: [AuthGuard],
        component: BulksmssendComponent
      },{
        path: 'deleteddata',
        canActivate: [AuthGuard],
        component: DeletedatashowComponent
      },{
        path: 'primeuser',
        canActivate: [AuthGuard],
        component: PrimiumuserComponent
      },{
        path: 'freeuser',
        canActivate: [AuthGuard],
        component: FreeuserComponent
      },{
        path:'u-c',
        canActivate: [AuthGuard],
        component: UnderconstractionComponent
      },

      {
        path:'role_management',
        canActivate: [AuthGuard],
        component: RoleManagementComponent
      },
      {
        path:'onlineuser',
        canActivate: [AuthGuard],
        component: OnlineuserComponent
      },
      {
        path:'suspenduser',
        canActivate: [AuthGuard],
        component: SuspendeduserComponent
      },
      {
        path: 'page_not_found',
        canActivate: [AuthGuard],
        component: PageNotFoundComponent
      },{
        path: 'support-ticket',
        canActivate: [AuthGuard],
        component: TicketComponent
      },{
        path: 'feedback',
        canActivate: [AuthGuard],
        component: FeedbackComponent
      },


























    ]
  }

];

@NgModule({
  imports: [RouterModule.forChild(routes)],
  exports: [RouterModule]
})
export class ComponentRoutingModule { }
