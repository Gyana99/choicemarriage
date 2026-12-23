import { Component, EventEmitter, Input, OnInit, Output } from '@angular/core';
import { LogoService } from 'src/app/services/logo.service';
import { ApiParameterScript } from 'src/app/script/api-parameter';
import { MenuPermissionService } from 'src/app/services/menu-permission.service';
import { CryptographyService } from 'src/app/services/cryptography.service';

@Component({
  selector: 'app-side-nav',
  templateUrl: './side-nav.component.html',
  styleUrls: ['./side-nav.component.scss'],
})
export class SideNavComponent implements OnInit {
  @Input() isSidenavCoolapedForSmallScreen = false;
  @Input() isSidenavCoolapsed = false;
  usercount: number = 0;
  profilephotocount: number = 0;
  deliteeeqest: number = 0;
  phoneapprovedata: number = 0;
  navConfig: any = []

  collapsed: boolean = false
  collapsedForSmallScreen:boolean=false

  constructor(
    public logo: LogoService,
    private ApiParameter: ApiParameterScript,
    private cryptographyservice: CryptographyService,
    private menuPermission: MenuPermissionService
  ) { }

  ngOnInit(): void {

    this.loadSideNav()
    this.getuserAprrove();
    this.getProfileImageAprrove();
    this.getDeleteRequestdata();
    this.phoneapprove();
    
    
  }


  loadSideNav() {
    this.menuPermission.getMenu().subscribe((menu: any[]) => {
      this.navConfig = menu
    })
  }

  getuserAprrove() {
    this.ApiParameter.fetchdata('user_info', {
      projection: ['*'],
      whereConditions: { user_status: 'Pending' },
    }).subscribe((res: any) => {
      if (res.success && res['data'].length > 0) {
        this.usercount = res['data'].length;

      }
    });
  }
  getProfileImageAprrove() {
    this.ApiParameter.fetchdata('user_profile_images', {
      projection: ['*'],
      whereConditions: { user_profile_images_for_approval: 0 },
    }).subscribe((res: any) => {
      if (res.success && res['data'].length > 0) {
        this.profilephotocount = res['data'].length;
      }
    });
  }
  getDeleteRequestdata() {
    this.ApiParameter.fetchdata('user_delete_request', {
      projection: ['*'],
      whereConditions: { states: 0 },
    }).subscribe((res: any) => {
      if (res.success && res['data'].length > 0) {
        this.deliteeeqest = res['data'].length;
      }
    });
  }
  phoneapprove() {
    this.ApiParameter.fetchdata('user_info', {
      projection: ['*'],
      whereConditions: { phone_no_request: 1 },
    }).subscribe((res: any) => {
      if (res.success && res['data'].length > 0) {


        this.phoneapprovedata = res['data'].length;

      }
    });
  }

  public activeSubmenu(index: number) {
    this.navConfig[index];

    if (this.navConfig[index].submenuActive) {
      this.navConfig[index]['submenuActive'] = false;
    } else {
      this.navConfig[index]['submenuActive'] = true;
    }
  }
}
