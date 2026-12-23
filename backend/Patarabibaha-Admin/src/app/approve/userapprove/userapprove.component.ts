import { Component } from '@angular/core';

/**
 * Route page of Admin → Approve → user. The list, filters, details and actions are the shared
 * approval queue (../approval-queue), configured in approval-kinds.ts under 'user'.
 */
@Component({
  selector: 'app-userapprove',
  templateUrl: './userapprove.component.html',
  styleUrls: ['./userapprove.component.scss'],
})
export class UserapproveComponent {}
