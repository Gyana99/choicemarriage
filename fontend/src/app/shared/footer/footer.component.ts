import { Component, OnInit ,HostListener } from '@angular/core';
import { Router } from '@angular/router';
import { AuthService } from 'src/app/auth/auth.service';
import { ApiParameterScript } from 'src/app/script/api-parameter';
import { AppService } from 'src/app/services/app.service';
import { BrandingService } from 'src/app/services/branding.service';

@Component({
  selector: 'app-footer',
  templateUrl: './footer.component.html',
  styleUrls: ['./footer.component.scss']
})
export class FooterComponent implements OnInit {
  public screenWidth: any;
  Facebook: any;
  Twitter: any;
  YouTube: any;
  Instagram: any;
  LinkedIn: any;
  whatsappthis: any;
  description = '';
  copyright = '';
  contactNumber = '';
  supportEmail = '';
  officeAddress = '';
  @HostListener('window:resize', ['$event'])
  onResizes(event: any) {
    this.screenWidth = window.innerWidth;
  }
  public isLogin: Boolean = false;
  public LoginInformation: any;
  public authInfo: any
  sidebarVisible: boolean = false
  test: Date = new Date();
  socialMediaLink: any;
  logoSrc = '';
  constructor(
    private router: Router,
    private auth: AuthService,
    private app: AppService,
    private ApiParameterScript: ApiParameterScript,
    private branding: BrandingService
  ) { }

  onLogoError(event: Event) {
    this.branding.useFallbackLogo(event);
  }

  ngOnInit() {
    // Logo, text, contact details and social links from Website Branding (no extra request).
    this.branding.branding$.subscribe((b) => {
      this.logoSrc = this.branding.logo('footer');
      this.description = b.general.description;
      this.copyright = this.branding.copyright();
      this.contactNumber = b.general.contactNumber;
      this.supportEmail = b.general.supportEmail;
      this.officeAddress = b.general.officeAddress;
      this.Facebook = b.social.facebook;
      this.Twitter = b.social.twitter;
      this.YouTube = b.social.youtube;
      this.Instagram = b.social.instagram;
      this.LinkedIn = b.social.linkedin;
      this.whatsappthis = (b.general.whatsappNumber || '').replace(/[^0-9]/g, '');
    });
    this.socialMediaLink = this.app['appConfig'] ? this.app['appConfig']['socialMediaList'] : {}
    this.screenWidth = window.innerWidth;
    this.auth.authCredential.subscribe((res: any) => {
      if (res) {
        this.isLogin = res.profile_id != null ? true : false;
        this.authInfo = this.auth.getAuthStatus() ? this.auth.getAuthStatus() : res;
      }
    });
  }
  getPath() {
    return this.router.url;
  }
  getSocialMedia(){
    var fetchData = {
      projection: ['*'],
      whereConditions: { id: 1 },
    };
    this.ApiParameterScript.unsecuredFatchquary('social_media_links',fetchData,true,5 * 60 * 60 * 1000).subscribe((res:any)=>{

      if(res.status){
        this.Facebook  = res['data']?.[0]?.facebook_link;
        this.Twitter = res['data']?.[0]?.twitter_link;
        this.YouTube = res['data']?.[0]?.youtub_link;
        this.Instagram = res['data']?.[0]?.insta_id ;
        this.whatsappthis = res['data']?.[0]?.whatsapp_no;

      }

    });
  }
}
