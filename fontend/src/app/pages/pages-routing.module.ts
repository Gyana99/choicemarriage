import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';
import { ErrorPageComponent } from './error-page/error-page.component';
import { HomeComponent } from './home/home.component';
import { AboutUsComponent } from './about-us/about-us.component';
import { ContactUsComponent } from './contact-us/contact-us.component';
import { TermConditionComponent } from './term-condition/term-condition.component';
import { PrivacyPolicyComponent } from './privacy-policy/privacy-policy.component';
import { SuccessStoryComponent } from './success-story/success-story.component';
import { AddsucessstoryComponent } from './addsucessstory/addsucessstory.component';
import { AuthGuard } from '../auth/auth.guard';
import { AdvanceSearchComponent } from './advance-search/advance-search.component';
import { IdSearchComponent } from './id-search/id-search.component';
import { KeywordSearchComponent } from './keyword-search/keyword-search.component';
import { QuickSearchComponent } from './quick-search/quick-search.component';
import { ContactToAdminComponent } from '../component/contact-to-admin/contact-to-admin.component';
import { CheckProfileStatusGuard } from '../component/check-profile-status.guard';
import { SuspendGuard } from '../component/suspend.guard';
// import { AuthGuard } from '../auth/auth.guard';
// import { LandingPageComponent } from './landing-page/landing-page.component';


const routes: Routes = [

  {
    path: "",
    title: '{brand} – {tagline}',
    component: HomeComponent
  },
  {
    path: "home",
    title: '{brand} – {tagline}',
    component: HomeComponent
  },
  {
    path:"error",
    title: 'Page Not Found | {brand}',
    component:ErrorPageComponent
  },
  {
    path:"about-us",
    title: 'About Us | {brand}',
    //canActivate:[CheckProfileStatusGuard],
    component:AboutUsComponent
  },
  {
    path:"contact-us",
    title: 'Contact Us | {brand}',
    //canActivate:[CheckProfileStatusGuard],
    component:ContactUsComponent
  },
  {
    path:"privacy-policy",
    title: 'Return Policy | {brand}',
    //canActivate:[CheckProfileStatusGuard],
    component:ContactUsComponent
  },
  {
    path:"terms_conditions",
    title: 'Terms & Conditions | {brand}',
    //canActivate:[CheckProfileStatusGuard],
    component:TermConditionComponent
  },
  {
    path:"privacy_policy",
    title: 'Privacy Policy | {brand}',
   // canActivate:[CheckProfileStatusGuard],
    component:PrivacyPolicyComponent
  },
  {
    path:"success_story",
    title: 'Success Stories | {brand}',
    //canActivate:[CheckProfileStatusGuard],
    component:SuccessStoryComponent
  },
  {
    path:"success_story/:id",
    title: 'Success Story | {brand}',
    //canActivate:[CheckProfileStatusGuard],
    component:SuccessStoryComponent
  },
  {
    path:'add_success_story',
    title: 'Share Your Story | {brand}',
    canActivate : [AuthGuard , CheckProfileStatusGuard,SuspendGuard],
    component : AddsucessstoryComponent
  },
  {
    path:'quick-search',
    title: 'Quick Search | {brand}',
    canActivate:[CheckProfileStatusGuard],
    component:QuickSearchComponent
  },
  {
    path:'advance-search',
    title: 'Advanced Search | {brand}',
    canActivate:[CheckProfileStatusGuard],
    component:AdvanceSearchComponent
  },
  {
    path:'keyword-search',
    title: 'Keyword Search | {brand}',
    canActivate:[CheckProfileStatusGuard],
    component:KeywordSearchComponent
  },
  {
    path:'id-search',
    title: 'Search by ID | {brand}',
    canActivate:[CheckProfileStatusGuard],
    component:IdSearchComponent
  },
  {
    path:'contact-to-admin',
    title: 'Contact Admin | {brand}',
    canActivate:[CheckProfileStatusGuard],
    component:ContactToAdminComponent
  },



];

@NgModule({
  imports: [RouterModule.forChild(routes)],
  exports: [RouterModule]
})
export class PagesRoutingModule { }
