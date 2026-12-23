import { Component, OnInit } from '@angular/core';
import { ApiParameterScript } from 'src/app/script/api-parameter';

@Component({
  selector: 'app-term-condition',
  templateUrl: './term-condition.component.html',
  styleUrls: ['./term-condition.component.scss']
})
export class TermConditionComponent implements OnInit {

  termsCondition:any
  constructor(private ApiParameter:ApiParameterScript) { }

  ngOnInit(): void {
    this.ApiParameter.unsecuredFatchquary('termand_condition', { "projection": ["*"] }).subscribe((res: any) => {

       if (res.success) {

         this.termsCondition = res['data']?.[0]?.termand_condition_content;


       }
     })
  }

}
