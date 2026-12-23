import { Component } from '@angular/core';

/**
 * Route page of Admin → Approve → mobile. The list, filters, details and actions are the shared
 * approval queue (../approval-queue), configured in approval-kinds.ts under 'mobile'.
 */
@Component({
  selector: 'app-mobilenochange',
  templateUrl: './mobilenochange.component.html',
  styleUrls: ['./mobilenochange.component.scss'],
})
export class MobilenochangeComponent {}
