import { Component, OnDestroy, OnInit } from '@angular/core';
import { ActivatedRoute, NavigationEnd, Router } from '@angular/router';
import { Subscription, filter } from 'rxjs';
import { AuthService } from 'src/app/auth/auth.service';
import { AppService } from 'src/app/services/app.service';
import { waitForAuthProfile } from 'src/app/shared/profile-ready.util';

/**
 * Shell for /auth/* pages: centred neumorphic card with the
 * Register / Sign In segmented switch (login + register routes only).
 */
@Component({
  selector: 'app-auth-view',
  templateUrl: './auth-view.component.html',
  styleUrls: ['./auth-view.component.scss'],
})
export class AuthViewComponent implements OnInit, OnDestroy {
  showTabs = true;
  isRegister = false;
  private subs = new Subscription();
  /** true from sign-in until the member area opens: the page shows only a loader */
  redirecting = false;

  constructor(
    private router: Router,
    private route: ActivatedRoute,
    private auth: AuthService,
    private app: AppService
  ) {}

  ngOnInit(): void {
    this.updateMode(this.router.url);
    this.subs.add(
      this.router.events
        .pipe(filter((e): e is NavigationEnd => e instanceof NavigationEnd))
        .subscribe((e) => this.updateMode(e.urlAfterRedirects))
    );

    // A signed-in member has nothing to do on login/register: send them on,
    // but only once their profile is stored (the member-area guard needs it).
    this.subs.add(
      this.auth.authCredential.subscribe((cred: any) => {
        if (cred?.token && this.showTabs && !this.redirecting) {
          this.redirecting = true;
          const redirect = this.route.snapshot.queryParamMap.get('redirectUrl');
          waitForAuthProfile(this.app).then(() =>
            this.router.navigateByUrl(redirect && redirect !== '/' ? redirect : '/v1/search_match')
          );
        }
      })
    );
  }

  private updateMode(url: string) {
    const path = url.split('?')[0];
    this.isRegister = path.startsWith('/auth/register');
    this.showTabs = this.isRegister || path.startsWith('/auth/login');
  }

  ngOnDestroy(): void {
    this.subs.unsubscribe();
  }
}
