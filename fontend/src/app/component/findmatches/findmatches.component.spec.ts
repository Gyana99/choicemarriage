import { Component, Input, NO_ERRORS_SCHEMA } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { of } from 'rxjs';
import { AuthService } from 'src/app/auth/auth.service';
import { ApiParameterScript } from 'src/app/script/api-parameter';
import { AdvertisementService } from 'src/app/services/advertisement.service';
import { ApiService } from 'src/app/services/api.service';
import { AppService } from 'src/app/services/app.service';
import { CommonService } from 'src/app/services/common.service';
import { PlanService } from 'src/app/services/plan.service';
import { SharedDataService } from 'src/app/shared/shared-data-service.service';

import { FindmatchesComponent } from './findmatches.component';

/** Stands in for the profile rail; records which lists are requested. */
@Component({ selector: 'app-recommended-matches-profile', template: '' })
class RailStubComponent {
  static created: string[] = [];
  @Input() sectionNameRequired: any;
  @Input() sectionName: any;
  @Input() link: any;
  @Input() set apiName(v: string) { RailStubComponent.created.push(v); }
}

describe('FindmatchesComponent', () => {
  let fixture: ComponentFixture<FindmatchesComponent>;
  const tabs = () => Array.from(fixture.nativeElement.querySelectorAll('[role=tab]')) as HTMLButtonElement[];
  const click = (i: number) => { tabs()[i].click(); fixture.detectChanges(); };
  const selected = () => tabs().map((t) => t.getAttribute('aria-selected'));
  const panelsHidden = () =>
    (Array.from(fixture.nativeElement.querySelectorAll('div')) as HTMLElement[])
      .filter((d) => d.querySelector(':scope > app-recommended-matches-profile')).map((d) => d.hidden);

  beforeEach(async () => {
    RailStubComponent.created = [];
    spyOn(navigator.geolocation, 'getCurrentPosition');
    await TestBed.configureTestingModule({
      declarations: [FindmatchesComponent, RailStubComponent],
      schemas: [NO_ERRORS_SCHEMA],
      providers: [
        { provide: AppService, useValue: { authStatus: { profile_id: 'T1' }, getFilePath: () => '' } },
        { provide: ApiParameterScript, useValue: { getprofile: () => of({ success: true, user_profile_status: 'Completed', user_info: { user_status: 'Approved' } }) } },
        { provide: AdvertisementService, useValue: { getActive: () => of({}) } },
        { provide: Router, useValue: { navigateByUrl: () => {} } },
        ...[PlanService, CommonService, AuthService, SharedDataService, ApiService].map((provide) => ({ provide, useValue: {} })),
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(FindmatchesComponent);
    fixture.detectChanges();
  });

  it('starts on Your Caste and does not request other-caste lists', () => {
    expect(selected()).toEqual(['true', 'false']);
    expect(RailStubComponent.created.length).toBe(5);
    expect(RailStubComponent.created.every((a) => a.startsWith('byCast'))).toBeTrue();
  });

  it('shows other-caste lists in the page, without opening another site', () => {
    const open = spyOn(window, 'open');
    click(1);
    expect(open).not.toHaveBeenCalled();
    expect(selected()).toEqual(['false', 'true']);
    expect(panelsHidden()).toEqual([true, false]);
    expect(RailStubComponent.created.slice(5)).toEqual([
      'byOtherCastmatchesforindivisual', 'byOtherCastgetSpotlightdata', 'byOtherCastgetOnlinedata',
      'byOtherCastpremimusMatches', 'byOtherCastRecentlyJoinedMatches',
    ]);
  });

  it('switches back without loading the lists again', () => {
    click(1);
    click(0);
    click(1);
    click(0);
    expect(selected()).toEqual(['true', 'false']);
    expect(panelsHidden()).toEqual([false, true]);
    expect(RailStubComponent.created.length).toBe(10);
  });
});
