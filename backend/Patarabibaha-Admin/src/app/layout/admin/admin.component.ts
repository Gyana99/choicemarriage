import { Component, HostListener, OnDestroy, OnInit } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { Subscription, filter } from 'rxjs';

@Component({
  selector: 'app-admin',
  templateUrl: './admin.component.html',
  styleUrls: ['./admin.component.scss']
})
export class AdminComponent implements OnInit, OnDestroy {

  isSidenavCoolapedForSmallScreen:boolean=true
  isSidenavCoolapsed: boolean = false;
  private navigation?: Subscription;
  constructor(private router: Router) { }

  ngOnInit(): void {
    // the small-screen menu must not stay open over the page it led to
    this.navigation = this.router.events
      .pipe(filter((event) => event instanceof NavigationEnd))
      .subscribe(() => this.closeSideNavForSmallScreen());
  }
  ngOnDestroy(): void {
    this.navigation?.unsubscribe();
  }
  Show(data: boolean) {
    
    this.isSidenavCoolapsed = data;
  }

  toggleSideNavForSmallScreen() {
    this.isSidenavCoolapedForSmallScreen = !this.isSidenavCoolapedForSmallScreen;
  }

  @HostListener('document:keydown.escape')
  closeSideNavForSmallScreen() {
    this.isSidenavCoolapedForSmallScreen = true;
  }

  /** A link to the page already shown causes no navigation, but closes the menu too. */
  closeAfterLinkClick(event: Event) {
    if ((event.target as HTMLElement).closest('a[href]')) this.closeSideNavForSmallScreen();
  }
}
