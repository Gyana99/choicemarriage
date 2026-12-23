import { Component } from '@angular/core';

/**
 * Route page of Admin → Approve → horoscope. The list, filters, details and actions are the shared
 * approval queue (../approval-queue), configured in approval-kinds.ts under 'horoscope'.
 */
@Component({
  selector: 'app-horoscopeapproval',
  templateUrl: './horoscopeapproval.component.html',
  styleUrls: ['./horoscopeapproval.component.scss'],
})
export class HoroscopeapprovalComponent {}
