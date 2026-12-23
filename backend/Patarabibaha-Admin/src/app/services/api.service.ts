import { HttpClient, HttpHeaders, HttpParams } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { AppService } from 'src/app/services/app.service';

@Injectable({
  providedIn: 'root'
})
export class ApiService {

  headers: any;
  constructor(private http: HttpClient,private appservices:AppService,) {
    
    var headers = new HttpHeaders({
      "Content-Type": "application/json"
    })
    this.headers = headers;
  }
  public getdata(apiData:any){
    return this.http.post(this.appservices.getApipath() + 'fetch', apiData, { headers: this.headers });
  }
    public makeActinForMultipulData(apiData:any){
    return this.http.post(this.appservices.getApipath()+ 'makeActinForMultipulData',JSON.stringify(apiData),{ headers: this.headers })
  }
  public makeActinForMultipuldeleteData(apiData:any){
    return this.http.post(this.appservices.getApipath()+ 'makeActinForMultipuldeleteData',JSON.stringify(apiData),{ headers: this.headers })
  }

  public update(apiData: any) {
    return this.http.post(this.appservices.getApipath() + 'update', apiData, { headers: this.headers })

  }




  public save(apiData:any){
    return this.http.post(this.appservices.getApipath() + 'save', apiData, { headers: this.headers })
  }

  public delete(apiData:any){
    const options = {
      body: apiData  // Data to be sent in the body of the request
    };

    return this.http.delete(this.appservices.getApipath() + 'delete', options)
  }






  /** Admin landing dashboard: cards, charts and recent lists in one call ({ from?, to?, tz }). */
  public dashboardStats(filter: any) {
    return this.http.post(this.appservices.getApipath() + 'dashboardStats', filter, { headers: this.headers });
  }

  public fetchDataQueryApi(query:any){
    // return this.http.get(this.appservices.getApipath() + 'generic/getDataFormQuery.php?token='+this.appservices.authStatus._refreshkey+'&query='+encodeURIComponent(JSON.stringify(query)));
    return this.http.post(this.appservices.getApipath() + 'getDataFormQuery', query, { headers: this.headers })
  }

  public deleteImage(apiData:any){
    return this.http.post(this.appservices.getApipath() + `shop/delete_image.php`, apiData)
  }
  public socialMediaLink(apiData:any){
    return this.http.post(this.appservices.getApipath() + `socialMediaLink`, apiData)
  }

  public getSocialMediaLink(){
    return this.http.get(this.appservices.getApipath() + `getsocialMediaLink`)
  }

  public insertCountry(param:any){
    return this.http.post(this.appservices.getApipath()+ `country`,param,{headers:this.headers})
  }
  public state(param:any){
    return this.http.post(this.appservices.getApipath()+ `state`,param,{headers:this.headers})
  }
  public zodiacs(param:any){
    return this.http.post(this.appservices.getApipath()+ `zodiacs`,param,{headers:this.headers})
  }
  public nakshatra(param:any){
    return this.http.post(this.appservices.getApipath()+ `nakshatra`,param,{headers:this.headers})
  }

  public annualincome(param:any){
    return this.http.post(this.appservices.getApipath()+ `annual_income`,param,{headers:this.headers})
  }

  public memberpaln(param:any){
    return this.http.post(this.appservices.getApipath()+ `memberpaln`,param,{headers:this.headers})
  }

  public getAllData(param:any){
    return this.http.post(this.appservices.getApipath()+ `getAllData`,param,{headers:this.headers})
  }
  public city(param:any){
    return this.http.post(this.appservices.getApipath()+ `city`,param,{headers:this.headers})
  }
  public privacypolicy(param:any){
    return this.http.post(this.appservices.getApipath()+ `privacypolicy`,param,{headers:this.headers})
  }
  public contactus(param:any){
    return this.http.post(this.appservices.getApipath()+ `contactus`,param,{headers:this.headers})
  }
  public termandcondition(param:any){
    return this.http.post(this.appservices.getApipath()+ `termandcondition`,param,{headers:this.headers})
  }
  public aboutus(param:any){
    return this.http.post(this.appservices.getApipath()+ `aboutus`,param,{headers:this.headers})
  }

  public userActivation(param:any){
    return this.http.post(this.appservices.getApipath()+ `userActivation`,param,{headers:this.headers})
  }





  public getprofile(param:any){
    return this.http.post(this.appservices.getApipath()+ `getprofile`,JSON.stringify(param),{headers:this.headers})
  }

  /** Admin member profile page: every section, photos, documents and plan usage of one member. */
  public memberProfile(id: string) {
    return this.http.post(this.appservices.getApipath() + 'admin/memberProfile', { id }, { headers: this.headers });
  }

  /** Child websites (integration API): sites, sites/save, sites/key, sites/status, members, lookup, history. */
  public integration(action: string, body: any = {}) {
    return this.http.post(this.appservices.getApipath() + 'admin/integration/' + action, body, { headers: this.headers });
  }

  /** Photo review: approve | reject | setProfile | delete (one transaction, refused when already done). */
  public reviewPhoto(photoId: number, action: 'approve' | 'reject' | 'setProfile' | 'delete') {
    return this.http.post(this.appservices.getApipath() + 'admin/reviewPhoto', { photoId, action }, { headers: this.headers });
  }

  /** Document verification: kind horoscope | idProof | paymentSlip, action approve | reject. */
  public reviewDocument(kind: 'horoscope' | 'idProof' | 'paymentSlip', docId: number, action: 'approve' | 'reject') {
    return this.http.post(this.appservices.getApipath() + 'admin/reviewDocument', { kind, docId, action }, { headers: this.headers });
  }

  /** Approves an e-mail / mobile / WhatsApp / gender change request. */
  public reviewChangeRequest(kind: 'email' | 'mobile' | 'whatsapp' | 'gender', requestId: number) {
    return this.http.post(this.appservices.getApipath() + 'admin/reviewChangeRequest', { kind, requestId }, { headers: this.headers });
  }

  /** Delete request page: one page of requests with the summary counts. */
  // ------------------------------------------------------------------ Add to Paid / Upgrade

  public membershipSearch(q: string) {
    return this.http.post(this.appservices.getApipath() + 'admin/membership/search', { q }, { headers: this.headers });
  }

  public membershipMember(id: string) {
    return this.http.post(this.appservices.getApipath() + 'admin/membership/member', { id }, { headers: this.headers });
  }

  public membershipPlans() {
    return this.http.post(this.appservices.getApipath() + 'admin/membership/plans', {}, { headers: this.headers });
  }

  /** What activating `planId` for member `id` would do (server dry run, nothing saved). */
  public membershipPreview(id: string, planId: string) {
    return this.http.post(this.appservices.getApipath() + 'admin/membership/preview', { id, planId }, { headers: this.headers });
  }

  public membershipActivate(body: { id: string; planId: string; action: 'assign' | 'upgrade'; requestKey: string; expectedPayable: number; payment: any }) {
    return this.http.post(this.appservices.getApipath() + 'admin/membership/activate', body, { headers: this.headers });
  }

  // ------------------------------------------------------------------ membership plans and plan types

  public plans(filter: { search?: string; type?: string; status?: string; minPrice?: number | null; maxPrice?: number | null; sort?: string; dir?: string; page?: number; pageSize?: number }) {
    return this.http.post(this.appservices.getApipath() + 'admin/plans', filter, { headers: this.headers });
  }

  public planDetail(id: number) {
    return this.http.post(this.appservices.getApipath() + 'admin/plans/detail', { id }, { headers: this.headers });
  }

  /** Create (no Id) or update (Id) a plan; the server checks every value. */
  public savePlan(plan: any) {
    return this.http.post(this.appservices.getApipath() + 'admin/plans/save', { plan }, { headers: this.headers });
  }

  public setPlanStatus(id: number, active: boolean) {
    return this.http.post(this.appservices.getApipath() + 'admin/plans/status', { id, active }, { headers: this.headers });
  }

  public deletePlan(id: number) {
    return this.http.post(this.appservices.getApipath() + 'admin/plans/delete', { id }, { headers: this.headers });
  }

  public planTypes(filter: { search?: string; status?: string; sort?: string; dir?: string; page?: number; pageSize?: number }) {
    return this.http.post(this.appservices.getApipath() + 'admin/planTypes', filter, { headers: this.headers });
  }

  public savePlanType(body: { id?: number | null; type_name: string; active?: boolean }) {
    return this.http.post(this.appservices.getApipath() + 'admin/planTypes/save', body, { headers: this.headers });
  }

  public setPlanTypeStatus(id: number, active: boolean) {
    return this.http.post(this.appservices.getApipath() + 'admin/planTypes/status', { id, active }, { headers: this.headers });
  }

  public deletePlanType(id: number) {
    return this.http.post(this.appservices.getApipath() + 'admin/planTypes/delete', { id }, { headers: this.headers });
  }

  /** Approve pages: one queue (users, photos, ID proof, horoscope, SAL, gender / email / mobile / WhatsApp changes). */
  public approvals(filter: { kind: string; status?: string; search?: string; from?: string; to?: string; sort?: string; dir?: string; page?: number; pageSize?: number }) {
    return this.http.post(this.appservices.getApipath() + 'admin/approvals', filter, { headers: this.headers });
  }

  /** Counts of every approval queue and the latest review actions (admin home page). */
  public approvalSummary() {
    return this.http.post(this.appservices.getApipath() + 'admin/approvals/summary', {}, { headers: this.headers });
  }

  public approvalDetail(kind: string, id: number) {
    return this.http.post(this.appservices.getApipath() + 'admin/approvals/detail', { kind, id }, { headers: this.headers });
  }

  /** Central sync state of approval records: { items: { "<table>:<id>": event } } (only events this website recorded). */
  public centralSyncStatus(items: { table: string; id: string | number }[]) {
    return this.http.post(this.appservices.getApipath() + 'admin/centralSync/status', { items }, { headers: this.headers });
  }

  /** Sends failed central sync events again. */
  public centralSyncRetry(id: number) {
    return this.http.post(this.appservices.getApipath() + 'admin/centralSync/retry', { id }, { headers: this.headers });
  }

  /** Rejects one pending request with a reason (the member may see the reason). */
  public rejectApproval(kind: string, id: number, reason: string) {
    return this.http.post(this.appservices.getApipath() + 'admin/approvals/reject', { kind, id, reason }, { headers: this.headers });
  }

  /** Members by profile ID, name or phone (at most 10), for "upload for a member". */
  public approvalMembers(q: string) {
    return this.http.post(this.appservices.getApipath() + 'admin/approvals/members', { q }, { headers: this.headers });
  }

  /** Every member (ID, name, gender, status) for the "upload for a member" dropdown. */
  public approvalAllMembers() {
    return this.http.post(this.appservices.getApipath() + 'admin/approvals/members', { all: true }, { headers: this.headers });
  }

  public deleteRequests(filter: { search?: string; status?: string; from?: string; to?: string; sort?: string; dir?: string; offset?: number; limit?: number }) {
    return this.http.post(this.appservices.getApipath() + 'admin/deleteRequests', filter, { headers: this.headers });
  }

  /** Delete request counts: total / pending / approved / rejected. */
  public deleteRequestSummary() {
    return this.http.post(this.appservices.getApipath() + 'admin/deleteRequests/summary', {}, { headers: this.headers });
  }

  /** One delete request with the member's account details and earlier requests / admin actions. */
  public deleteRequestDetail(requestId: number) {
    return this.http.post(this.appservices.getApipath() + 'admin/deleteRequests/detail', { requestId }, { headers: this.headers });
  }

  /** Approves a delete request (the server removes the profile, as before) or rejects it with a reason. */
  public reviewDeleteRequest(requestId: number, action: 'approve' | 'reject', reason?: string) {
    return this.http.post(this.appservices.getApipath() + `admin/deleteRequests/${action}`, { requestId, reason }, { headers: this.headers });
  }

  /** Success story page: one page of stories with the summary counts. */
  public successStories(filter: { search?: string; status?: string; from?: string; to?: string; sort?: string; dir?: string; offset?: number; limit?: number }) {
    return this.http.post(this.appservices.getApipath() + 'admin/successStories', filter, { headers: this.headers });
  }

  /** One success story with its full text and admin history. */
  public successStoryDetail(storyId: number) {
    return this.http.post(this.appservices.getApipath() + 'admin/successStories/detail', { storyId }, { headers: this.headers });
  }

  /** approve (publishes) | reject (reason required) | publish | unpublish. */
  public reviewSuccessStory(storyId: number, action: 'approve' | 'reject' | 'publish' | 'unpublish', reason?: string) {
    return this.http.post(this.appservices.getApipath() + 'admin/successStories/review', { storyId, action, reason }, { headers: this.headers });
  }

  /** Adds (no id) or edits a success story; wedding_photo is a data URL or empty to keep the current one. */
  public saveSuccessStory(story: any) {
    return this.http.post(this.appservices.getApipath() + 'admin/successStories/save', story, { headers: this.headers });
  }

  public deleteSuccessStory(storyId: number) {
    return this.http.post(this.appservices.getApipath() + 'admin/successStories/delete', { storyId }, { headers: this.headers });
  }

  /** Member activity: counts (no type) or one paged list. */
  public memberActivity(id: string, type?: string, offset = 0, limit = 20) {
    return this.http.post(this.appservices.getApipath() + 'admin/memberActivity', { id, type, offset, limit }, { headers: this.headers });
  }

  /** Admin change of a member's login e-mail or phone (validated, unique, one transaction). */
  public updateMemberContact(id: string, kind: 'email' | 'phone', value: string, countryCode?: string) {
    return this.http.post(this.appservices.getApipath() + 'admin/updateMemberContact', { id, kind, value, countryCode }, { headers: this.headers });
  }

  public successStory(param: any) {
    return this.http.post(this.appservices.getApipath() + 'successStory', param, { headers: this.headers })
  }
  public dataBaseBackup() {
    return this.http.post(this.appservices.getApipath() + 'dataBaseBackup', null, { headers: this.headers })
  }
  public idProofUplode(param:any){
    return this.http.post(this.appservices.getApipath() + 'idProofUplode', param, { headers: this.headers })
  }
  public horoscopeUplode(param:any){
    return this.http.post(this.appservices.getApipath() + 'horoscopeUplode', param, { headers: this.headers })
  }
  public paymentSlipUplode(param:any){
    return this.http.post(this.appservices.getApipath() + 'paymentSlipUplode', param, { headers: this.headers })
  }
  public sendMailForChange(param:any){
    return this.http.post(this.appservices.getApipath() + 'sendMailForChange', param, { headers: this.headers })
  }
  public sendCustmMail(param:any){
    return this.http.post(this.appservices.getApipath() + 'sendCustmMail', param, { headers: this.headers })
  }
  public eventImageUplode(param:any){
    return this.http.post(this.appservices.getApipath() + 'eventImageUplode', param, { headers: this.headers })
  }















}
