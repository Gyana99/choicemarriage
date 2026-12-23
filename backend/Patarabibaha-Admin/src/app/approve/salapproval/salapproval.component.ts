import { Component } from '@angular/core';

/**
 * Route page of Admin → Approve → sal. The list, filters, details and actions are the shared
 * approval queue (../approval-queue), configured in approval-kinds.ts under 'sal'.
 */
@Component({
  selector: 'app-salapproval',
  templateUrl: './salapproval.component.html',
  styleUrls: ['./salapproval.component.scss'],
})
export class SalapprovalComponent {}
