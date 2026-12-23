import { BrandingTitleStrategy } from './services/branding-title.strategy';
import { ImgFallbackModule } from './shared/img-fallback/img-fallback.module';
import { ImageCropModule } from './shared/image-crop/image-crop.module';
import { NgModule, NO_ERRORS_SCHEMA } from '@angular/core';
import { BrowserModule } from '@angular/platform-browser';

import { AppRoutingModule } from './app-routing.module';
import { AppComponent } from './app.component';
import { NavBarComponent } from './shared/nav-bar/nav-bar.component';
import { FooterComponent } from './shared/footer/footer.component';
import { NgbModule } from '@ng-bootstrap/ng-bootstrap';
import { BlockUiCustomTemplateComponent } from './block-ui-custom-template.component';
import { NgxUiLoaderModule } from 'ngx-ui-loader';
import { LoadingBarRouterModule } from '@ngx-loading-bar/router';
import { BlockUIModule } from 'ng-block-ui';
import { MaterialModule } from './material/material.module';
import { RegistrationComponent } from './shared/registration/registration.component';
import { FormsModule, ReactiveFormsModule } from '@angular/forms';
import { BrowserAnimationsModule } from '@angular/platform-browser/animations';
import { RegisterService } from './services/register.service';
import { AppService } from './services/app.service';
import { HTTP_INTERCEPTORS, HttpClientModule } from '@angular/common/http';
import { ToastrModule } from 'ngx-toastr';
import { PrimengModule } from './primeng/primeng.module';
import { SharedModule } from './shared/shared.module';
import { CarouselModule } from 'ngx-owl-carousel-o';
import { ConfirmationService } from 'primeng/api';
import { NgxPermissionsModule, NgxPermissionsService } from 'ngx-permissions';
import { APP_BOOTSTRAP_LISTENER, APP_INITIALIZER, ErrorHandler } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { NavigationCancel, NavigationEnd, NavigationError, Router, TitleStrategy } from '@angular/router';
import { filter, take } from 'rxjs/operators';
import { AuthService } from './auth/auth.service';
import { ImageCropperModule } from 'ngx-image-cropper';
import { AuthorizationInterceptor } from './utils/authorization.interceptor';
import { AppInitializationServiceService } from './services/app-initialization-service.service';
import { AuthViewComponent } from './layout/auth-view/auth-view.component';
import { DefaultViewComponent } from './layout/default-view/default-view.component';
import { MatDialogModule } from '@angular/material/dialog';
import { ServiceWorkerModule } from '@angular/service-worker';
import { environment } from '../environments/environment';
import { PbErrorHandler } from './services/global-error-handler';
// import { NgMultiSelectDropDownModule } from 'ng-multiselect-dropdown';
export function SettingOfAppConfiguration(appInitializationServiceService: AppInitializationServiceService) {
  return () => {
    // Initialization code, e.g., fetching configuration data
    return appInitializationServiceService.getAppConfiguration();
  };
}


/**
 * Safety net for the boot preloader in index.html: the home page's <pb-preloader> normally takes it over;
 * if the first navigation ends anywhere else (or fails), it fades out here so it can never stay on screen.
 */
export function releaseBootLoader(router: Router, doc: Document) {
  return () => {
    router.events
      .pipe(filter((e) => e instanceof NavigationEnd || e instanceof NavigationCancel || e instanceof NavigationError), take(1))
      .subscribe(() =>
        setTimeout(() => {
          const el = doc.getElementById('pb-boot-loader');
          if (!el || el.classList.contains('is-leaving')) return;
          (doc.defaultView as any)?.__pbBootLoader?.stop?.();
          el.classList.add('is-leaving');
          setTimeout(() => el.remove(), 500);
        })
      );
  };
}

export function checkLoginMode(auth: AuthService) {
  return () => {
    // Initialization code, e.g., fetching configuration data
    return auth.autoSignIn();
  };
}

export function checkPermission(auth: AuthService) {
  return () => {
    // Initialization code, e.g., fetching configuration data
    return auth.setupPermissionForViewProfile();
  };
}
@NgModule({
  declarations: [
    AppComponent,
    AuthViewComponent,
    DefaultViewComponent,

  ],
  // PagesModule, ComponentModule and AuthModule are loaded on demand by their routes (app-routing.module.ts);
  // importing them here put the whole app in main.js.
  imports: [
    ImgFallbackModule,
    ImageCropModule,
    BrowserModule,
    AppRoutingModule,
    BrowserAnimationsModule,
    HttpClientModule,
    MaterialModule,
    PrimengModule,
    FormsModule,
    ReactiveFormsModule,
    NgbModule,
    SharedModule,
    LoadingBarRouterModule,
    NgxUiLoaderModule,
    MatDialogModule,
    BlockUIModule.forRoot(
      {
        template: BlockUiCustomTemplateComponent
      }
    ),
    // NgMultiSelectDropDownModule.forRoot(),
    ToastrModule.forRoot(),
    CarouselModule,
    NgxPermissionsModule.forRoot(),
    ImageCropperModule,
    ServiceWorkerModule.register('ngsw-worker.js', { enabled: environment.production }),
    // NgMultiSelectDropDownModule.forRoot()

  ],
  // schemas: [NO_ERRORS_SCHEMA],
  exports: [FooterComponent],
  providers: [
    // Route titles with "{brand}" filled in from Website Branding.
    { provide: TitleStrategy, useClass: BrandingTitleStrategy },
    AppService,
    RegisterService,
    ConfirmationService,
    AppInitializationServiceService,
    {
      provide: APP_INITIALIZER,
      useFactory: SettingOfAppConfiguration,
      deps: [AppInitializationServiceService],
      multi: true, // Indicates that there can be multiple APP_INITIALIZER functions
    },
    {
      provide: APP_INITIALIZER,
      useFactory: checkLoginMode,
      deps: [AuthService],
      multi: true, // Indicates that there can be multiple APP_INITIALIZER functions
    },
    {
      provide: APP_INITIALIZER,
      useFactory: checkPermission,
      deps: [AuthService],
      multi: true, // Indicates that there can be multiple APP_INITIALIZER functions
    },
    {
      provide: APP_BOOTSTRAP_LISTENER,
      useFactory: releaseBootLoader,
      deps: [Router, DOCUMENT],
      multi: true,
    },
    {
      provide: HTTP_INTERCEPTORS,
      useClass: AuthorizationInterceptor,
      multi: true
    },
    { provide: ErrorHandler, useClass: PbErrorHandler },
  ],
  entryComponents: [BlockUiCustomTemplateComponent, RegistrationComponent],
  bootstrap: [AppComponent]
})
export class AppModule { }
