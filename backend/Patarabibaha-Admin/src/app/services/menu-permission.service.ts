import { Injectable } from '@angular/core';
import * as _ from 'lodash';
import { Observable, map, of } from 'rxjs';
import { AuthService } from '../auth/auth.service';
import { ApiParameterScript } from '../script/api-parameter';
import { AppService } from './app.service';

/**
 * One place that decides which menu entries and routes an admin account gets.
 * SUPER_ADMIN always gets the whole current menu (config.json); every other account gets what was
 * ticked for it in Role Management (admin.permission).
 */
@Injectable({ providedIn: 'root' })
export class MenuPermissionService {
  constructor(
    private auth: AuthService,
    private app: AppService,
    private api: ApiParameterScript
  ) {}

  /** Menu for the side bar. Uses the copy stored at login unless `reload` is set. */
  public getMenu(reload: boolean = false): Observable<any[]> {
    const account: any = this.app.authStatus;
    if (!account) return of([]);

    if (account.role === 'SUPER_ADMIN') {
      const all = _.cloneDeep(this.app.getappconfig?.['navConfig'] || []);
      all.forEach((item: any) => {
        item.permissionGranted = true;
        (item.submenu || []).forEach((sub: any) => (sub.permissionGranted = true));
      });
      return of(this.store(all));
    }

    const stored = this.auth.getAppUrlPermission?.['permissionFoeNavMenu'];
    if (!reload && _.isArray(stored)) return of(stored);

    return this.api
      .fetchdata('admin', { projection: ['permission'], whereConditions: { UserId: account.id } })
      .pipe(map((res: any) => this.store(this.parse(res?.data?.[0]?.permission))));
  }

  private parse(permission: any): any[] {
    try {
      const items = JSON.parse(permission || '[]');
      return _.isArray(items) ? items : [];
    } catch (error) {
      return [];
    }
  }

  private store(items: any[]): any[] {
    const granted = _.filter(items, { permissionGranted: true }).map((item: any) => ({
      ...item,
      ...(_.isArray(item.submenu) ? { submenu: _.filter(item.submenu, { permissionGranted: true }) } : {}),
    }));
    const links = _.compact(_.flatMap(granted, (item: any) => [item.routerLink, ..._.map(item.submenu, 'routerLink')]));
    const menu = _.filter(granted, { displayInSideNav: true });
    this.auth.setAppUrlPermission({ permissionFoeNavMenu: menu, routerLinksPermission: links });
    return menu;
  }
}
