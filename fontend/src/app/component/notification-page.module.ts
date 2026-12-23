import { NgModule } from '@angular/core';
import { RouterModule } from '@angular/router';
import { NotificationComponent } from './notification/notification.component';

/** /notification, loaded on demand (guards and title stay on the root route). Declared in ComponentModule. */
@NgModule({
  imports: [RouterModule.forChild([{ path: '', component: NotificationComponent }])],
})
export class NotificationPageModule {}
