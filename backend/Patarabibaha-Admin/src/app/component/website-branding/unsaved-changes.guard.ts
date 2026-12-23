import { Injectable } from '@angular/core';
import { CanDeactivate } from '@angular/router';

/** A page that can veto leaving it (e.g. unsaved changes). */
export interface LeavePrompt {
  canLeave(): boolean | Promise<boolean>;
}

@Injectable({ providedIn: 'root' })
export class UnsavedChangesGuard implements CanDeactivate<LeavePrompt> {
  canDeactivate(component: LeavePrompt): boolean | Promise<boolean> {
    return component && typeof component.canLeave === 'function' ? component.canLeave() : true;
  }
}
