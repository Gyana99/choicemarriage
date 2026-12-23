import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { PagesRoutingModule } from './pages-routing.module';
import { PageNotFoundComponent } from './page-not-found/page-not-found.component';
import { ErrorPageComponent } from './error-page/error-page.component';
import { LandingPageComponent } from './landing-page/landing-page.component';
import { SocialmediaComponent } from './socialmedia/socialmedia.component';
import { FormsModule, ReactiveFormsModule } from '@angular/forms';
import { StateComponent } from './state/state.component';
import { ContryComponent } from './contry/contry.component';
import { ZodiacsComponent } from './zodiacs/zodiacs.component';
import { NakshatraComponent } from './nakshatra/nakshatra.component';
import { AnnualincomeComponent } from './annualincome/annualincome.component';
import { ViweplanComponent } from './viweplan/viweplan.component';
import { AddplanComponent } from './addplan/addplan.component';
import { CityComponent } from './city/city.component';
import { PrivacypolicyComponent } from './privacypolicy/privacypolicy.component';
import { TermandConditionComponent } from './termand-condition/termand-condition.component';
import { AboutusComponent } from './aboutus/aboutus.component';
import { ContactusComponent } from './contactus/contactus.component';
import { PrimengModule } from '../primeng/primeng.module';
import { MaterialModule } from '../material/material.module';
import { MothertongueComponent } from './mothertongue/mothertongue.component';
import { HighestEducationComponent } from './highest-education/highest-education.component';
import { AddionalEducationComponent } from './addional-education/addional-education.component';
import { OccupationComponent } from './occupation/occupation.component';
import { EmployredinComponent } from './employredin/employredin.component';
import { ReligionComponent } from './religion/religion.component';
import { CasteComponent } from './caste/caste.component';
import { SubcasteComponent } from './subcaste/subcaste.component';
import { PrifixidComponent } from './prifixid/prifixid.component';
import { GotraComponent } from './gotra/gotra.component';
import { AddtypeComponent } from './addtype/addtype.component';
import { CustomPipeModule } from '../customPipe/custom-pipe.module';
import { BarcodeComponent } from './barcode/barcode.component';
import { HomepagecontentComponent } from './homepagecontent/homepagecontent.component';
import { HomeiconComponent } from './homeicon/homeicon.component';
import { LogineventComponent } from './loginevent/loginevent.component';
import { HomepageeventComponent } from './homepageevent/homepageevent.component';
import { SharedModule } from '../shared/shared.module';
import { NgbPaginationModule } from '@ng-bootstrap/ng-bootstrap';
import { LikedetailsComponent } from './likedetails/likedetails.component';
import { BannerAdvComponent } from './banner-adv/banner-adv.component';
import { DashboardKitModule } from '../shared/dashboard-kit/dashboard-kit.module';
import { PlanKitModule } from './plan-kit/plan-kit.module';



@NgModule({
  declarations: [
    PageNotFoundComponent,
    ErrorPageComponent,
    LandingPageComponent,
    SocialmediaComponent,
    StateComponent,
    ContryComponent,
    ZodiacsComponent,
    NakshatraComponent,
    AnnualincomeComponent,
    ViweplanComponent,
    AddplanComponent,
    CityComponent,
    PrivacypolicyComponent,
    TermandConditionComponent,
    AboutusComponent,
    ContactusComponent,
    MothertongueComponent,
    HighestEducationComponent,
    AddionalEducationComponent,
    OccupationComponent,
    EmployredinComponent,
    ReligionComponent,
    CasteComponent,
    SubcasteComponent,
    PrifixidComponent,
    GotraComponent,
    AddtypeComponent,
    BarcodeComponent,
    HomepagecontentComponent,
    HomeiconComponent,
    LogineventComponent,
    HomepageeventComponent,
    LikedetailsComponent,
    BannerAdvComponent,
  ],
  imports: [
    CommonModule,
    PagesRoutingModule,
    FormsModule,
    ReactiveFormsModule,
    PrimengModule,
    MaterialModule,
    CustomPipeModule,
    SharedModule,
    DashboardKitModule,
    NgbPaginationModule,
    PlanKitModule,
  ]
})
export class PagesModule { }
