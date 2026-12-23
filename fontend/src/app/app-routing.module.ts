import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';
import { AuthGuard } from './auth/auth.guard';
import { RegistrationPageComponent } from './shared/registration-page/registration-page.component';

import { AuthViewComponent } from './layout/auth-view/auth-view.component';
import { CheckProfileStatusGuard } from './component/check-profile-status.guard';
import { SuspendGuard } from './component/suspend.guard';
import { IdlePreloadStrategy } from './utils/idle-preload.strategy';

const routes: Routes = [

  {
    path: '',
    // component:DefaultViewComponent,
    // loadChildren: () => import('./component/component.module').then(m => m.ComponentModule),

    children: [
      {
        path: '',
        loadChildren: () => import('./pages/pages.module').then(m => m.PagesModule)
      },
      {
        path:'v1',
        canActivate: [AuthGuard],
        // the member-area layout (DashboardViewComponent) is part of ComponentModule's routes
        loadChildren: () => import('./component/component.module').then(m => m.ComponentModule),
      }



    ]
  },


  {
    path: "auth",
    component: AuthViewComponent,
    loadChildren: () => import('./auth/auth.module').then(m => m.AuthModule)
  },

  {
    path: "chat",
    title: 'Messages | {brand}',
    canActivate: [AuthGuard,CheckProfileStatusGuard,SuspendGuard],
    loadChildren: () => import('./feature/chat/chat.module').then(m => m.ChatModule)
  },
  // {
  //   path: "user",
  //   loadChildren: () => import('./component/component.module').then(m => m.ComponentModule),
  //   canActivate: [AuthGuard]
  // },

  {
    // /subscription/plan and /subscription/payment/:plan_id (titles and guards are on the child routes)
    path: 'subscription',
    loadChildren: () => import('./component/subscription-pages.module').then(m => m.SubscriptionPagesModule)
  },
  {
    path: 'register',
    title: 'Register Free | {brand}',
    component: RegistrationPageComponent
  },


  {
    path: 'notification',
    title: 'Notifications | {brand}',
    canActivate: [AuthGuard,CheckProfileStatusGuard,SuspendGuard],
    loadChildren: () => import('./component/notification-page.module').then(m => m.NotificationPageModule)
  },
  {
    path: "**",
    redirectTo: "error",
    pathMatch: 'full'
  }
];

@NgModule({
  imports: [RouterModule.forRoot(routes, { scrollPositionRestoration: 'top', preloadingStrategy: IdlePreloadStrategy })],
  exports: [RouterModule]
})
export class AppRoutingModule { }
