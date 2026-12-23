import { BrandPipeModule } from '../customPipe/brand.pipe';
import { ImgFallbackModule } from '../shared/img-fallback/img-fallback.module';
import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';

import { AuthRoutingModule } from './auth-routing.module';
import { LoginComponent } from './login/login.component';
import { FormsModule, ReactiveFormsModule } from '@angular/forms';
import { MaterialModule } from '../material/material.module';
import { RouterModule } from '@angular/router';
import { NgxUiLoaderModule } from 'ngx-ui-loader';
import { RegisterComponent } from './register/register.component';
import { ForgetComponent } from './forget/forget.component';
import { ForgotpasswordComponent } from './forgotpassword/forgotpassword.component';
import { PrimengModule } from '../primeng/primeng.module';
import { GenerateLinkComponent } from './generate-link/generate-link.component';
import { PbSelectModule } from '../shared/pb-select/pb-select.module';


@NgModule({
  declarations: [
    LoginComponent,
    RegisterComponent,
    ForgetComponent,
    ForgotpasswordComponent,
    GenerateLinkComponent
  ],
  imports: [
    BrandPipeModule,
    ImgFallbackModule,
    CommonModule,
    AuthRoutingModule,
    FormsModule,
    MaterialModule,
    ReactiveFormsModule,
    // no HttpClientModule here: in a lazy module it would give its components an HttpClient
    // without the app's AuthorizationInterceptor
    NgxUiLoaderModule,
    PrimengModule,
    PbSelectModule
  ],
  exports:[
    LoginComponent,
    RegisterComponent,
    ForgetComponent
  ]
})
export class AuthModule { }
