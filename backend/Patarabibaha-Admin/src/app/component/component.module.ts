import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';

import { ComponentRoutingModule } from './component-routing.module';
import { DashboardComponent } from './dashboard/dashboard.component';
import { UserViewComponent } from './user-view/user-view.component';
import { PrimengModule } from '../primeng/primeng.module';
import { CustomPipeModule } from '../customPipe/custom-pipe.module';
import { MaterialModule } from '../material/material.module';
import { ReactiveFormsModule, FormsModule } from '@angular/forms';
import { NgbActiveModal, NgbModule, NgbPaginationModule} from '@ng-bootstrap/ng-bootstrap';
import { ImageViewOperationComponent } from '../shared/image-view-operation/image-view-operation.component';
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
import { PartnerPreferenceComponent } from './partner-preference/partner-preference.component';
import { LoginactivityComponent } from './loginactivity/loginactivity.component';
import { LoginactivityallComponent } from './loginactivityall/loginactivityall.component';
import { LikeprofileviewComponent } from './likeprofileview/likeprofileview.component';
import { LikeprofiledetailsComponent } from './likeprofiledetails/likeprofiledetails.component';
import { IgnoreactivityComponent } from './ignoreactivity/ignoreactivity.component';
import { IgnoredeatilsComponent } from './ignoredeatils/ignoredeatils.component';
import { ExpirememberComponent } from './expiremember/expiremember.component';
import { SalesreportComponent } from './salesreport/salesreport.component';
import { WatermarkComponent } from './watermark/watermark.component';
import { WebsiteBrandingComponent } from './website-branding/website-branding.component';
import { ChildWebsitesComponent } from './child-websites/child-websites.component';
import { ImageCropperModule } from 'ngx-image-cropper';
import { CreateUserComponent } from './create-user/create-user.component';
import { SharedModule } from '../shared/shared.module';
import { AgePipe } from '../customPipe/age.pipe';
import { GraphDataViewComponent } from './graph-data-view/graph-data-view.component';
import { DashboardKitModule } from '../shared/dashboard-kit/dashboard-kit.module';
import { DesignationComponent } from './designation/designation.component';
import { UserfilterComponent } from './userfilter/userfilter.component';
import { PhonevalidationComponent } from './phonevalidation/phonevalidation.component';
import { EmailvalidationComponent } from './emailvalidation/emailvalidation.component';
import { MarriagestatusComponent } from './marriagestatus/marriagestatus.component';
import { MarriagecombinationComponent } from './marriagecombination/marriagecombination.component';
import { ViewchatingpageComponent } from './viewchatingpage/viewchatingpage.component';
import { PlanDeatilsComponent } from './plan-deatils/plan-deatils.component';
import { ContactviewComponent } from './contactview/contactview.component';
import { HoroscopeComponent } from './horoscope/horoscope.component';
import { FormatannualPipe } from './formatannual.pipe';
import { DatabasebackupComponent } from './databasebackup/databasebackup.component';
import { BulkemailsendComponent } from './bulkemailsend/bulkemailsend.component';
import { BulksmssendComponent } from './bulksmssend/bulksmssend.component';
import { DeletedatashowComponent } from './deletedatashow/deletedatashow.component';
import { PrimiumuserComponent } from './primiumuser/primiumuser.component';
import { FreeuserComponent } from './freeuser/freeuser.component';
import { RoleManagementComponent } from './role-management/role-management.component';
import { OnlineuserComponent } from './onlineuser/onlineuser.component';
import { SuspendeduserComponent } from './suspendeduser/suspendeduser.component';
import { FeedbackComponent } from './feedback/feedback.component';
import { TicketComponent } from './ticket/ticket.component';
import { ViewsubfeedbackComponent } from './viewsubfeedback/viewsubfeedback.component';
import { TicketviewComponent } from './ticket/ticketview/ticketview.component';
import { EmailphonecheckComponent } from './user-view/emailphonecheck/emailphonecheck.component';


import { PlanKitModule } from '../pages/plan-kit/plan-kit.module';
import { PlanAssignComponent } from './plan-assign/plan-assign.component';

@NgModule({
  declarations: [
    PlanAssignComponent,
    DashboardComponent,
    UserViewComponent,
    AlluserdataComponent,
    MakepaidComponent,
    UpgradeuserplanComponent,
    SpotlightComponent,
    ViewSpotlightComponent,
    LogoComponent,
    BannerComponent,
    CouponComponent,
    MatchmakingComponent,
    MatchpageComponent,
    PartnerPreferenceComponent,
    LoginactivityComponent,
    LoginactivityallComponent,
    LikeprofileviewComponent,
    LikeprofiledetailsComponent,
    IgnoreactivityComponent,
    IgnoredeatilsComponent,
    ExpirememberComponent,
    SalesreportComponent ,
    WatermarkComponent,
    WebsiteBrandingComponent,
    ChildWebsitesComponent,
    CreateUserComponent,
    GraphDataViewComponent,
    DesignationComponent,
    UserfilterComponent,
    PhonevalidationComponent,
    EmailvalidationComponent,
    MarriagestatusComponent,
    MarriagecombinationComponent,
    ViewchatingpageComponent,
    PlanDeatilsComponent,
    ContactviewComponent,
    HoroscopeComponent,
    FormatannualPipe,
    DatabasebackupComponent,
    BulkemailsendComponent,
    BulksmssendComponent,
    DeletedatashowComponent,
    PrimiumuserComponent,
    FreeuserComponent,
    RoleManagementComponent,
    OnlineuserComponent,
    SuspendeduserComponent,
    FeedbackComponent,
    TicketComponent,
    ViewsubfeedbackComponent,
    TicketviewComponent,
    EmailphonecheckComponent,

  ],
  imports: [
    ImageCropperModule,
    CommonModule,
    ComponentRoutingModule,
    ReactiveFormsModule,
    FormsModule,
    PrimengModule,
    MaterialModule,
    CustomPipeModule,
    NgbPaginationModule,
    NgbModule,
    SharedModule,
    DashboardKitModule,
    PlanKitModule,
  ],
  providers:[AgePipe],
  entryComponents:[ImageViewOperationComponent]
})
export class ComponentModule { }
