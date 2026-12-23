import { Component } from '@angular/core';

/**
 * Route page of Admin → Approve → gender. The list, filters, details and actions are the shared
 * approval queue (../approval-queue), configured in approval-kinds.ts under 'gender'.
 */
@Component({
  selector: 'app-genderchange',
  templateUrl: './genderchange.component.html',
  styleUrls: ['./genderchange.component.scss'],
})
export class GenderchangeComponent {}
