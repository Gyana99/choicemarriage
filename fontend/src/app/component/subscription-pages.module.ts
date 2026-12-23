import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';
import { CheckProfileStatusGuard } from './check-profile-status.guard';
import { PaymentPageComponent } from './payment-page/payment-page.component';
import { SubscriptionComponent } from './subscription/subscription.component';
import { SuspendGuard } from './suspend.guard';

/**
 * /subscription/* pages, loaded on demand (they used to be routed from the root, which kept them and
 * everything they use in the first download). The components stay declared in ComponentModule.
 */
const routes: Routes = [
  {
    path: 'plan',
    title: 'Membership Plans | {brand}',
    component: SubscriptionComponent,
  },
  {
    path: 'payment/:plan_id',
    title: 'Payment | {brand}',
    canActivate: [CheckProfileStatusGuard, SuspendGuard],
    component: PaymentPageComponent,
  },
];

@NgModule({
  imports: [RouterModule.forChild(routes)],
})
export class SubscriptionPagesModule {}
