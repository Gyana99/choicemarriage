import { Component, OnInit } from '@angular/core';

@Component({
  selector: 'app-block-ui-custom-template',
  styles: [`
    :host {
      text-align: center;
      color: white;
      
    }
    img{
      display:unset
    }
  `],
  template: `
    <div class="block-ui-template">
    <!-- <img src="../resources/logo.png" style="width:70px"> -->
      <img [attr.src]="loaderLogo" style="width:90px"
      onerror="this.onerror=null;this.style.display='none'" alt="" />
      <div><strong>{{message}}</strong></div>
    </div>
  `


})
export class BlockUiCustomTemplateComponent {

  public message:any='Please Wait...'
  public loaderLogo='assets/img/loader/loader.svg'

}
