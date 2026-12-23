import { Component, OnDestroy, OnInit } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { Subscription } from 'rxjs';
import { ApiParameterScript } from 'src/app/script/api-parameter';
import { environment } from 'src/environments/environment';

interface StoryPart {
  title: string;
  icon: string;
  text: string;
}

/**
 * /success_story (list) and /success_story/:id (detail) — published stories only (status = 1),
 * from the same public endpoint as before. Only the public columns are requested
 * (no login_id / member ID).
 */
@Component({
  selector: 'app-success-story',
  templateUrl: './success-story.component.html',
  styleUrls: ['./success-story.component.scss'],
})
export class SuccessStoryComponent implements OnInit, OnDestroy {
  maritalstatus: any[] = [];
  url: any = environment.filePath + 'successstory/';
  loading = true;
  error = false;
  isDetail = false;
  storyId = '';
  parts: StoryPart[] = [];
  readonly skeletons = [1, 2, 3];

  private paramSub?: Subscription;
  private loadSub?: Subscription;

  constructor(private ApiParameter: ApiParameterScript, private activatedroute: ActivatedRoute) {}

  ngOnInit(): void {
    this.paramSub = this.activatedroute.params.subscribe((p: any) => {
      this.storyId = p.id !== undefined && p.id !== '' ? String(p.id) : '';
      this.getAllData();
    });
  }

  ngOnDestroy(): void {
    this.paramSub?.unsubscribe();
    this.loadSub?.unsubscribe();
  }

  get story(): any {
    return this.maritalstatus[0];
  }

  getAllData() {
    this.loading = true;
    this.error = false;
    this.isDetail = !!this.storyId;
    this.loadSub?.unsubscribe();
    this.loadSub = this.ApiParameter.unsecuredFatchquary('success_story_by_user', {
      projection: [
        'id', 'login_name', 'partner_name', 'ring_exchange_date', 'marriage_date', 'how_we_met',
        'the_proposal', 'our_wedding_day', 'life_after_marriage', 'wedding_photo', 'created_At',
      ],
      whereConditions: { status: 1 },
    }).subscribe({
      next: (res: any) => {
        const all = res?.success && Array.isArray(res['data']) ? res['data'] : [];
        // newest first (by id); the detail view shows one story
        const sorted = [...all].sort((a: any, b: any) => Number(b.id) - Number(a.id));
        this.maritalstatus = this.isDetail ? sorted.filter((s: any) => String(s.id) === this.storyId) : sorted;
        this.parts = this.isDetail && this.story ? this.storyParts(this.story) : [];
        this.loading = false;
      },
      error: () => {
        this.maritalstatus = [];
        this.loading = false;
        this.error = true;
      },
    });
  }

  couple(s: any): string {
    return [s?.login_name, s?.partner_name].map((n) => String(n || '').trim()).filter(Boolean).join(' & ') || 'Happy couple';
  }

  /** Preview text: the first non-empty part of the story, as written by the couple. */
  preview(s: any): string {
    return String(s?.life_after_marriage || s?.how_we_met || s?.our_wedding_day || s?.the_proposal || '').trim();
  }

  trackById(_i: number, s: any) {
    return s?.id;
  }

  private storyParts(s: any): StoryPart[] {
    return [
      { title: 'How we met', icon: 'fa-regular fa-comments', text: s.how_we_met },
      { title: 'The proposal', icon: 'fa-regular fa-gem', text: s.the_proposal },
      { title: 'Our wedding day', icon: 'fa-solid fa-champagne-glasses', text: s.our_wedding_day },
      { title: 'Our story', icon: 'fa-regular fa-heart', text: s.life_after_marriage },
    ].filter((p) => String(p.text || '').trim());
  }
}
