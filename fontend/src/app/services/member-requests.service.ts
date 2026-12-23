import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { AppService } from './app.service';

/** Review state of one request, from the same columns the admin approval pages use. */
export type RequestState = 'not_submitted' | 'pending' | 'approved' | 'rejected';
export type ChangeKind = 'email' | 'mobile' | 'whatsapp' | 'gender';

export interface RequestItem {
  state: RequestState;
  name?: string;
  current?: string | null;
  requested?: string | null;
  previous?: string | null;
  code?: string | null;
  reason?: string | null;
  submittedAt?: string | null;
  reviewedAt?: string | null;
  /** Rejection reason. */
  note?: string | null;
}

export interface MemberRequests {
  success: boolean;
  message?: string;
  profile: { id: string; status: 'approved' | 'pending' };
  documents: { idProof: RequestItem; horoscope: RequestItem; paymentSlip: RequestItem };
  changes: Record<ChangeKind, RequestItem>;
  photos: { total: number; pending: number; approved: number; rejected: number; items: (RequestItem & { id: number; file: string })[] };
  deleteRequest: RequestItem;
  stories: (RequestItem & { id: number; partner: string; published: boolean })[];
}

/** Labels shown to members for each state (rejected: they may send again). */
export const REQUEST_STATE_LABEL: Record<RequestState, string> = {
  not_submitted: 'Not submitted',
  pending: 'Pending approval',
  approved: 'Approved',
  rejected: 'Rejected – resubmission required',
};

/**
 * The member's own approval requests: POST /member/requests (status of every request, with the
 * rejection reason) and POST /member/changeRequest (gender / e-mail / mobile / WhatsApp change,
 * checked by the server and applied only after the admin approves it).
 */
@Injectable({ providedIn: 'root' })
export class MemberRequestsService {
  constructor(private http: HttpClient, private app: AppService) {}

  requests(): Observable<MemberRequests> {
    return this.http.post<MemberRequests>(this.app.getApipath() + 'member/requests', {});
  }

  changeRequest(kind: ChangeKind, value: string, code?: string): Observable<any> {
    return this.http.post(this.app.getApipath() + 'member/changeRequest', { kind, value, code });
  }
}
