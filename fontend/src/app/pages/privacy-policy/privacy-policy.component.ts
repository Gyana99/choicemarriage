import { Component, OnInit } from '@angular/core';
import { ApiParameterScript } from 'src/app/script/api-parameter';

@Component({
  selector: 'app-privacy-policy',
  templateUrl: './privacy-policy.component.html',
  styleUrls: ['./privacy-policy.component.scss']
})
export class PrivacyPolicyComponent implements OnInit {
  privacy_policy_context:any;
  constructor(private ApiParameter:ApiParameterScript) { }

  ngOnInit(): void {
    this.ApiParameter.unsecuredFatchquary('privacy_policy', { "projection": ["*"] }).subscribe((res: any) => {

       if (res.success) {

         this.privacy_policy_context = res['data']?.[0]?.privacy_policy_content;


       }
     })
  }

}
