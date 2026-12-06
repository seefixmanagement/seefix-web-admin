import { DatePipe } from '@angular/common';
import { Component, DestroyRef, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { catchError, EMPTY, exhaustMap, firstValueFrom, forkJoin, timer, tap } from 'rxjs';
import { ApiService } from '@app/core/http/api.service';
import { UiService } from '@app/shared/services/ui.service';
type Mode='MANUAL'|'SHADOW'|'ASSISTED'|'AUTONOMOUS';
interface Control {Mode:Mode;InternalDispatchEnabled:boolean;ExternalDispatchEnabled?:boolean;HybridDispatchEnabled?:boolean;RoutingEnabled?:boolean;CompletionEnabled?:boolean;ApprovalReference:string|null;ExpiresAt:string|null;Revision:string;UpdatedAt:string}
interface ControlResponse {control:Control;machineExecutionAvailable:boolean}
interface Job {Id:string;TaskType:string;EntityId:string;Priority:number;Status:string;Attempts:number;LastReason:string|null;UpdatedAt:string;LeaseUntil:string|null;AdviceAction?:string;AdviceMode?:string}
interface Heartbeat {WorkerId:string;Lane:string;LastSeenAt:string;Status:string;Recent:boolean;DurationMs:number|null;Processed:string}
interface Safety {Id:string;ReportNo:string;Signal:string;CreatedAt:string}
interface Evidence {Id:string;Purpose:string;PublicId:string;Status:string;CheckedAt:string;Disposition:string|null;EvidenceReference:string|null}
interface Jobs {workers?:Heartbeat[];safety?:Safety[];counts:{Status:string;count:number}[];items:Job[]}
@Component({
 selector:'app-automation-control',
 imports:[DatePipe,FormsModule,MatButtonModule,MatCheckboxModule,MatFormFieldModule,MatInputModule,MatSelectModule],
 templateUrl:'./automation-control.component.html',
 styles:[`:host{display:block;margin-bottom:1.5rem}.panel{padding:1rem;border:1px solid var(--mat-sys-outline-variant,#ccc);border-radius:12px}h2{font-size:1.125rem;margin:0 0 .5rem}.controls{display:flex;flex-wrap:wrap;align-items:center;gap:12px}.counts{display:flex;flex-wrap:wrap;gap:12px;margin:1rem 0}.count{padding:.5rem .75rem;border:1px solid var(--mat-sys-outline-variant,#ccc);border-radius:8px}.jobs{max-height:340px;overflow:auto}.job{display:grid;gap:.25rem;border-top:1px solid var(--mat-sys-outline-variant,#ccc);padding:.75rem 0;overflow-wrap:anywhere}.wide{flex:1;min-width:200px}.muted{opacity:.75}`]
})
export class AutomationControlComponent {
 private readonly api=inject(ApiService);
 private readonly ui=inject(UiService);
 private readonly destroy=inject(DestroyRef);
 readonly current=signal<ControlResponse|null>(null);
 readonly jobs=signal<Jobs|null>(null);
 readonly evidence=signal<Evidence[]>([]);readonly evidenceAvailable=signal(false);readonly evidenceError=signal(false);
 exceptionsOnly=false;selectedEvidence='';disposition='REPLACE_REQUIRED';evidenceReference='';
 visibleJobs(){return (this.jobs()?.items??[]).filter(j=>!this.exceptionsOnly||['HUMAN_REVIEW_REQUIRED','WAITING_DEPENDENCY','FAILED','RETRY_SCHEDULED'].includes(j.Status));}
 async refreshEvidence(){try{const r=await firstValueFrom(this.api.get<{available:boolean;items:Evidence[]}>('/api/automation/workflow/evidence-reviews'));this.evidenceAvailable.set(r.available);this.evidence.set(r.items);this.evidenceError.set(false);}catch{this.evidenceError.set(true);}}
 async reviewEvidence(){if(!this.selectedEvidence||!this.evidenceReference.trim()||this.busy())return;
  if(!await this.ui.confirm({title:'Record evidence review?',message:'This records a disposition only. A non-pass verdict cannot be overridden to PASS.',confirm:'Record'}))return;
  this.busy.set(true);try{await firstValueFrom(this.api.post('/api/automation/workflow/evidence-reviews/'+this.selectedEvidence,{disposition:this.disposition,evidenceReference:this.evidenceReference.trim()}));this.evidenceReference='';await this.refreshEvidence();this.ui.toast('Evidence review recorded.');}catch(e){this.ui.error(e);}finally{this.busy.set(false);}
 }
 readonly error=signal(false);
 readonly busy=signal(false);
 readonly modes:Mode[]=['MANUAL','SHADOW','ASSISTED','AUTONOMOUS'];
 mode:Mode='SHADOW'; internal=false;external=false;hybrid=false;routing=false;completion=false; approvalReference=''; expiresAt='';
 constructor(){
  void this.refreshEvidence();
  timer(0,10000).pipe(exhaustMap(()=>this.busy()?EMPTY:this.load().pipe(catchError(()=>{this.error.set(true);return EMPTY;}))),takeUntilDestroyed(this.destroy)).subscribe();
 }
 private load(){return forkJoin({control:this.api.get<ControlResponse>('/api/automation/workflow/control'),jobs:this.api.get<Jobs>('/api/automation/workflow/jobs')}).pipe(tap(r=>{this.current.set(r.control);this.jobs.set(r.jobs);this.error.set(false);}));}
 canSave():boolean{return !this.busy()&&!!this.current()&&!this.error()&&(this.mode!=='AUTONOMOUS'||((this.internal||this.external||this.hybrid||this.routing||this.completion)&&!!this.current()?.machineExecutionAvailable&&!!this.approvalReference.trim()&&Number.isFinite(Date.parse(this.expiresAt))&&Date.parse(this.expiresAt)>Date.now()));}
 async save(pause=false):Promise<void>{
  if(this.busy()||!this.current()||(!pause&&!this.canSave()))return;
  const mode:Mode=pause?'MANUAL':this.mode;
  const enabled=mode==='AUTONOMOUS';
  const payload={mode,internalDispatchEnabled:enabled&&this.internal,externalDispatchEnabled:enabled&&this.external,hybridDispatchEnabled:enabled&&this.hybrid,routingEnabled:enabled&&this.routing,completionEnabled:enabled&&this.completion,...(enabled?{approvalReference:this.approvalReference.trim(),expiresAt:new Date(this.expiresAt).toISOString()}:{} )};
  const confirmed=await this.ui.confirm({title:pause?'Pause automation?':'Change automation mode?',message:enabled?'Enable only selected paths under the exact approved institutional policy. External assignment requires actual delivery acknowledgment, and safety-critical completion requires independent qualified sign-off.':'No new autonomous dispatch will be authorized in this mode. Existing assignments are retained.',confirm:pause?'Pause':'Apply',danger:enabled});
  if(!confirmed||this.busy())return;
  this.busy.set(true);
  try{const r=await firstValueFrom(this.api.put<ControlResponse>('/api/automation/workflow/control',payload));this.current.set(r);this.approvalReference='';this.expiresAt='';await firstValueFrom(this.load());this.ui.toast('Automation control updated.');}
  catch(e){this.ui.error(e);}finally{this.busy.set(false);}
 }
}
