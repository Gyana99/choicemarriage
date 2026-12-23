import { Component } from '@angular/core';
import { BrandingService } from 'src/app/services/branding.service';

@Component({
  selector: 'app-footer',
  templateUrl: './footer.component.html',
  styleUrls: ['./footer.component.scss']
})
export class FooterComponent {
  readonly year = new Date().getFullYear();

  constructor(public branding: BrandingService) { }

  host(url: string): string {
    try {
      return new URL(url).host;
    } catch (e) {
      return url;
    }
  }
}
