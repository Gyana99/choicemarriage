import { Component, OnInit } from '@angular/core';
import { ApiService } from 'src/app/services/api.service';
ApiService

@Component({
  selector: 'app-about-us',
  templateUrl: './about-us.component.html',
  styleUrls: ['./about-us.component.scss']
})
export class AboutUsComponent implements OnInit {
  privacypalicy: any;

  constructor(
    private ApiService:ApiService
  ) { }

  ngOnInit(): void {
    this.getAllData();
  }

  getAllData() {
    this.ApiService.aboutus({'status':25}).subscribe((res: any) => {

      if (res.success) {

        this.privacypalicy = res.message[0].about_us_content;

      }
    })

  }

}
