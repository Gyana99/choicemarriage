import { Component, EventEmitter, Inject, OnInit, Output } from '@angular/core';
import { AuthService } from 'src/app/auth/auth.service';
import { LogoService } from 'src/app/services/logo.service';
import { DOCUMENT } from '@angular/common';
import * as _ from 'lodash';
import { MenuPermissionService } from 'src/app/services/menu-permission.service';
import { Router } from '@angular/router';
@Component({
  selector: 'app-nav-bar',
  templateUrl: './nav-bar.component.html',
  styleUrls: ['./nav-bar.component.scss']
})
export class NavBarComponent implements OnInit {
  collapsed: boolean = false
  collapsedForSmallScreen: boolean = false
  @Output() isSidenavCoolapsed: EventEmitter<boolean> = new EventEmitter();
  collapsedSideNav() {

    this.collapsed = !this.collapsed;
    this.isSidenavCoolapsed.emit(this.collapsed);
  }

  @Output() isSidenavCoolapedForSmallScreen: EventEmitter<boolean> = new EventEmitter();
  collapedForSmallScreen() {
    this.collapsedForSmallScreen = !this.collapsedForSmallScreen;
    this.isSidenavCoolapedForSmallScreen.emit(this.collapsedForSmallScreen);
  }
  elem: any;
  activeFullScreenMode: boolean = false
  authInfo: any


  searchTerm: any
  filteredItems: any[]
  actualSerchItem:any[]=[]
  constructor(
    public logo: LogoService,
    private auth: AuthService,
    private menuPermission: MenuPermissionService,
    private router:Router,
    @Inject(DOCUMENT) private document: any
  ) { }

  ngOnInit(): void {
    this.authInfo = this.auth.getAuthStatus()
    this.elem = document.documentElement;
    this.menuPermission.getMenu().subscribe((menu: any[]) => {
      this.filteredItems = menu
      this.actualSerchItem = _.flatMap(menu, (i: any) => _.isArray(i.submenu) ? i.submenu : [i])
    })
  }

  openFullscreen() {

    if (!this.activeFullScreenMode) {
      this.activeFullScreenMode = true
      if (this.elem.requestFullscreen) {
        this.elem.requestFullscreen();
      } else if (this.elem.mozRequestFullScreen) {
        /* Firefox */
        this.elem.mozRequestFullScreen();
      } else if (this.elem.webkitRequestFullscreen) {
        /* Chrome, Safari and Opera */
        this.elem.webkitRequestFullscreen();
      } else if (this.elem.msRequestFullscreen) {
        /* IE/Edge */
        this.elem.msRequestFullscreen();
      }
    } else {
      this.activeFullScreenMode = false
      this.closeFullscreen()
    }
  }
  /* Close fullscreen */
  closeFullscreen() {

    if (this.document.exitFullscreen) {
      this.document.exitFullscreen();

    } else if (this.document.mozCancelFullScreen) {
      /* Firefox */
      this.document.mozCancelFullScreen();
    } else if (this.document.webkitExitFullscreen) {
      /* Chrome, Safari and Opera */
      this.document.webkitExitFullscreen();
    } else if (this.document.msExitFullscreen) {
      /* IE/Edge */
      this.document.msExitFullscreen();
    }
  }

  logout() {
    this.auth.logout()
  }
  onSearch() {


    this.filteredItems =_.cloneDeep(this.actualSerchItem.filter(item => item['text'].toLowerCase().includes(this.searchTerm.toLowerCase())));

  }

  highlightMatch(item: string): string {
    if (!this.searchTerm) {
      return item;
    }
    const regex = new RegExp(`(${_.escapeRegExp(this.searchTerm)})`, 'gi');
    return item.replace(regex, '<span class="highlight fw-bold text-danger" >$1</span>');
  }
  clickOnserchItem(i:any){

    this.searchTerm=i.text
    this.router.navigateByUrl(i.routerLink)
    

  }

}
