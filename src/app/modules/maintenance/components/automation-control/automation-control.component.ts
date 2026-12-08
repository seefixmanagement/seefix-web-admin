import { DatePipe } from '@angular/common';
import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatTabsModule } from '@angular/material/tabs';
import { MatRadioModule } from '@angular/material/radio';
import { MatIconModule } from '@angular/material/icon';
import { RouterLink } from '@angular/router';
import { SearchSelectComponent } from '@app/shared/components/search-select/search-select.component';
import { HumanizePipe, humanize } from '@app/shared/pipes/humanize.pipe';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { catchError, EMPTY, exhaustMap, firstValueFrom, forkJoin, timer, tap } from 'rxjs';
import { ApiService } from '@app/core/http/api.service';
import { UiService } from '@app/shared/services/ui.service';
type Mode='MANUAL'|'AUTOMATIC';
interface Control {Mode:string;InternalDispatchEnabled:boolean;ExternalDispatchEnabled?:boolean;HybridDispatchEnabled?:boolean;RoutingEnabled?:boolean;CompletionEnabled?:boolean;ApprovalReference:string|null;ExpiresAt:string|null;Revision:string;UpdatedAt:string}
interface ControlResponse {automationMode?:Mode;control:Control;machineExecutionAvailable:boolean}
interface Job {Id:string;TaskType:string;EntityId:string;ReferenceNo?:string;Priority:number;Status:string;Attempts:number;LastReason:string|null;UpdatedAt:string;LeaseUntil:string|null;AdviceAction?:string;AdviceMode?:string}
interface Heartbeat {WorkerId:string;Lane:string;LastSeenAt:string;Status:string;Recent:boolean;DurationMs:number|null;Processed:string}
interface Safety {Id:string;ReportId:string;ReportNo:string;Signal:string;CreatedAt:string}
interface Evidence {Id:string;Purpose:string;PublicId:string;Status:string;CheckedAt:string;Disposition:string|null;EvidenceReference:string|null}
interface Jobs {workers?:Heartbeat[];safety?:Safety[];counts:{Status:string;count:number}[];items:Job[]}
@Component({
 selector:'app-automation-control',
 imports:[DatePipe,FormsModule,MatButtonModule,MatTabsModule,MatRadioModule,MatIconModule,RouterLink,SearchSelectComponent,HumanizePipe,MatFormFieldModule,MatInputModule,MatSelectModule],
 templateUrl:'./automation-control.component.html',
 styleUrl:'./automation-control.component.scss'
})
export class AutomationControlComponent {
 private readonly api=inject(ApiService);
 private readonly ui=inject(UiService);
 private readonly destroy=inject(DestroyRef);
 readonly current=signal<ControlResponse|null>(null);
 readonly inspectionEnabled=signal<boolean|null>(null);
 readonly inspectionSaving=signal(false);
 async loadInspectionSetting():Promise<void>{
  try{const r=await firstValueFrom(this.api.get<{enabled:boolean}>('/api/automation/workflow/inspection-setting'));this.inspectionEnabled.set(r.enabled);}catch{this.inspectionEnabled.set(null);}
 }
 async changeInspectionSetting(enabled:boolean):Promise<void>{
  if(this.inspectionSaving()||this.inspectionEnabled()===null||this.inspectionEnabled()===enabled)return;
  if(!await this.ui.confirm({title:enabled?'Enable optional inspection?':'Disable optional inspection?',message:enabled?'Eligible cases that cannot proceed to direct repair may receive a separate inspection assignment.':'No new separate inspection assignments will be created. Existing assignments and safety requirements are retained.',confirm:enabled?'Enable':'Disable'}))return;
  this.inspectionSaving.set(true);
  try{const r=await firstValueFrom(this.api.put<{enabled:boolean}>('/api/automation/workflow/inspection-setting',{enabled}));this.inspectionEnabled.set(r.enabled);this.ui.toast('Inspection preference updated.');}catch(e){this.ui.error(e);}finally{this.inspectionSaving.set(false);}
 }
 readonly jobs=signal<Jobs|null>(null);
 readonly evidence=signal<Evidence[]>([]);readonly evidenceAvailable=signal(false);readonly evidenceError=signal(false);
 readonly jobFilter=signal<'exceptions'|'inspection'|'all'>('all');
 readonly jobSearch=signal('');
 readonly showHistory=signal(false);
 selectedEvidence='';disposition='';evidenceReference='';
 readonly dispositions=[{value:'REPLACE_REQUIRED',label:'Request a replacement image',description:'A new image must pass a fresh screening check.'},{value:'PROVIDER_RETRY',label:'Retry the screening provider',description:'Use when the screening service needs another attempt.'},{value:'REFER_TO_SUPERVISOR',label:'Refer to a supervisor',description:'Escalate the evidence concern for review.'}];
 readonly evidenceOptions=computed(()=>this.evidence().map(e=>({value:e.Id,label:'Check #'+e.Id+' · '+humanize(e.Purpose)+' · '+humanize(e.Status)+' · '+(e.Disposition?'Reviewed':'Not reviewed')})));
 readonly workers=computed(()=>{const rows=this.jobs()?.workers??[];return ['WORKFLOW','SAFETY'].map(l=>({lane:l,row:rows.find(w=>w.Lane===l&&w.Recent)??rows.find(w=>w.Lane===l)}));});
 readonly visibleJobs=computed(()=>{const q=this.jobSearch().trim().toLowerCase();return (this.jobs()?.items??[]).filter(j=>(this.jobFilter()==='all'||(this.jobFilter()==='inspection'?j.Status==='AWAITING_INSPECTION':['HUMAN_REVIEW_REQUIRED','WAITING_DEPENDENCY','FAILED','RETRY_SCHEDULED'].includes(j.Status)))&&(!q||[j.ReferenceNo,j.EntityId,humanize(j.TaskType),this.jobStatus(j.Status),j.LastReason].join(' ').toLowerCase().includes(q)));});
 readonly exceptionCount=computed(()=>(this.jobs()?.counts??[]).filter(c=>['HUMAN_REVIEW_REQUIRED','WAITING_DEPENDENCY','FAILED','RETRY_SCHEDULED'].includes(c.Status)).reduce((n,c)=>n+c.count,0));
 selectedCheck(){return this.evidence().find(e=>e.Id===this.selectedEvidence);}
 selectEvidence(id:string){this.selectedEvidence=id;this.disposition='';this.evidenceReference='';}
 jobLink(j:Job):string{return j.TaskType==='ROUTING'?'/reports/'+j.EntityId:'/work-orders/'+j.EntityId;}
 jobStatus(status:string):string{return status==='AWAITING_INSPECTION'?'Awaiting inspection findings':status==='WAITING_DEPENDENCY'?'Waiting for prerequisite':status==='HUMAN_REVIEW_REQUIRED'?'Needs human review':humanize(status);}
 jobReason(j:Job):string{return j.LastReason?.includes('Automation paused in MANUAL mode')?'Automatic processing is paused in Manual mode.':j.LastReason||'Awaiting processing';}
 async refresh(){if(this.busy())return;try{await firstValueFrom(this.load());}catch{this.error.set(true);}await this.refreshEvidence();await this.loadInspectionSetting();}

 async refreshEvidence(){try{const r=await firstValueFrom(this.api.get<{available:boolean;items:Evidence[]}>('/api/automation/workflow/evidence-reviews'));this.evidenceAvailable.set(r.available);this.evidence.set(r.items);this.evidenceError.set(false);}catch{this.evidenceError.set(true);}}
 async reviewEvidence(){if(!this.selectedCheck()||!this.dispositions.some(d=>d.value===this.disposition)||!this.evidenceReference.trim()||this.busy())return;
  if(!await this.ui.confirm({title:'Record evidence review?',message:'This records a disposition only. A non-pass verdict cannot be overridden to PASS.',confirm:'Record'}))return;
  this.busy.set(true);try{await firstValueFrom(this.api.post('/api/automation/workflow/evidence-reviews/'+this.selectedEvidence,{disposition:this.disposition,evidenceReference:this.evidenceReference.trim()}));this.selectedEvidence='';this.disposition='';this.evidenceReference='';await this.refreshEvidence();this.ui.toast('Evidence review recorded.');}catch(e){this.ui.error(e);}finally{this.busy.set(false);}
 }
 readonly error=signal(false);
 readonly busy=signal(false);
 readonly modes:Mode[]=['MANUAL','AUTOMATIC'];
 mode:Mode='MANUAL';
 private initialized=false;
 displayedMode():string {const state=this.current();return state?.automationMode==='AUTOMATIC'?'Automatic':state?.control.Mode==='AUTONOMOUS'?'Legacy automation (pause or replace)':'Manual';}
 constructor(){
  void this.refreshEvidence();
  void this.loadInspectionSetting();
  timer(0,10000).pipe(exhaustMap(()=>this.busy()?EMPTY:this.load().pipe(catchError(()=>{this.error.set(true);return EMPTY;}))),takeUntilDestroyed(this.destroy)).subscribe();
 }
 private load(){return forkJoin({control:this.api.get<ControlResponse>('/api/automation/workflow/control'),jobs:this.api.get<Jobs>('/api/automation/workflow/jobs')}).pipe(tap(r=>{this.current.set(r.control);if(!this.initialized){this.mode=r.control.automationMode??'MANUAL';this.initialized=true;}this.jobs.set(r.jobs);this.error.set(false);}));}
 canSave():boolean{return !this.busy()&&!!this.current()&&!this.error()&&(this.mode==='MANUAL'||!!this.current()?.machineExecutionAvailable);}
 async save(pause=false):Promise<void>{
  if(this.busy()||!this.current()||(!pause&&!this.canSave()))return;
  const mode:Mode=pause?'MANUAL':this.mode;
  const enabled=mode==='AUTOMATIC';
  const confirmed=await this.ui.confirm({title:enabled?'Enable automatic maintenance?':'Pause automation?',message:enabled?'Eligible work can be created and assigned when safety, skills, availability and readiness checks pass. Separate inspection is optional. Repair authorization and unresolved safety concerns remain under human review.':'No new automatic routing or assignment. Existing orders and safety alerts remain available.',confirm:enabled?'Enable':'Pause',danger:enabled});
  if(!confirmed||this.busy())return;
  this.busy.set(true);
  try{const r=await firstValueFrom(this.api.put<ControlResponse>('/api/automation/workflow/control',{mode}));this.current.set(r);this.mode=r.automationMode??'MANUAL';await firstValueFrom(this.load());this.ui.toast('Automation control updated.');}
  catch(e){this.ui.error(e);}finally{this.busy.set(false);}
 }
}
