import { SearchSelectComponent, SelectOptionsPipe } from '@app/shared/components/search-select/search-select.component';
import { LocalDatetimePickerComponent } from '@app/shared/components/local-datetime-picker/local-datetime-picker.component';
import { DatePipe } from '@angular/common';
import { Component, inject, input, OnInit, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { ApiService } from '@app/core/http/api.service';
import { UiService } from '@app/shared/services/ui.service';
import { firstValueFrom } from 'rxjs';

interface Readiness {
 MaterialsReady:boolean;EquipmentReady:boolean;AccessReady:boolean;AuthorizationReady:boolean;
 EvidenceReference:string;ExpiresAt:string;VerifiedAt:string;RequiredDepartment?:string|null;SafetyClearanceReference?:string|null;VerifiedScopeOfWork?:string|null;
}
interface State {
 Id:string;Status:string;RouteType:string;ExecutionType:string;UpdatedAt:string;PlannedStartAt:string|null;
 PlannedLaborHours:string|number|null;PlannedCrewSize:number|null;CurrentRevision:boolean|null;AdministrativeInternal?:boolean;AdministrativeExternal?:boolean;readiness:Readiness|null;departments?:string[];departmentSchemaReady?:boolean;
}
@Component({
 selector:'app-dispatch-readiness',
 imports: [SearchSelectComponent, SelectOptionsPipe, LocalDatetimePickerComponent,DatePipe,FormsModule,MatButtonModule,MatCheckboxModule,MatFormFieldModule,MatInputModule,],
 templateUrl:'./dispatch-readiness.component.html',
 styles:[`:host{display:block;margin-bottom:12px}.panel{padding:12px;border:1px solid var(--mat-sys-outline-variant,#ccc);border-radius:8px}.fields{display:grid;gap:8px;grid-template-columns:repeat(auto-fit,minmax(160px,1fr))}.wide{grid-column:1/-1}.checks{display:grid;margin-bottom:8px}.muted{opacity:.75}`]
})
export class DispatchReadinessComponent implements OnInit {
 readonly orderId=input.required<string>();readonly saved=output<void>();
 private readonly api=inject(ApiService);private readonly ui=inject(UiService);
 readonly state=signal<State|null>(null);readonly busy=signal(false);readonly error=signal(false);
 materials=false;equipment=false;access=false;authorization=false;reference='';expiry='';
 clearance='';verifiedScope='';
 department:string|null=null;editPlan=false;start='';hours:number|null=null;crew:number|null=null;
 ngOnInit(){void this.refresh();}
 private endpoint(){return '/api/automation/operations/work-orders/'+this.orderId()+'/readiness';}
 private local(value:string|null|undefined){if(!value)return '';const d=new Date(value);return Number.isFinite(d.getTime())?new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16):'';}
 private async load(){
  const state=await firstValueFrom(this.api.get<State>(this.endpoint()));
  this.state.set(state);this.error.set(false);
  // Do not pre-approve stale or expired attestations for a new work plan.
  const ready=state.CurrentRevision&&Date.parse(state.readiness?.ExpiresAt??'')>Date.now()?state.readiness:null;
  this.materials=ready?.MaterialsReady??false;this.equipment=ready?.EquipmentReady??false;this.access=ready?.AccessReady??false;this.authorization=ready?.AuthorizationReady??false;
  this.department=ready?.RequiredDepartment??null;this.clearance=ready?.SafetyClearanceReference??'';this.verifiedScope=ready?.VerifiedScopeOfWork??'';
  this.reference=ready?.EvidenceReference??'';this.expiry=this.local(ready?.ExpiresAt);
  this.start=this.local(state.PlannedStartAt);this.hours=state.PlannedLaborHours==null?null:Number(state.PlannedLaborHours);this.crew=state.PlannedCrewSize;this.editPlan=this.requiresClearance()&&(!this.start||!this.hours||!this.crew);
 }
 async refresh(){if(this.busy())return;this.busy.set(true);try{await this.load();}catch{this.error.set(true);}finally{this.busy.set(false);}}
 requiresClearance(){return !!(this.state()?.AdministrativeInternal||this.state()?.AdministrativeExternal||(this.state()?.Status==='ASSIGNED'&&this.state()?.RouteType==='INTERNAL'&&this.state()?.ExecutionType==='INTERNAL'));}
 canEditPlan(){return !!this.state()?.AdministrativeExternal||(this.state()?.RouteType==='INTERNAL'&&this.state()?.ExecutionType==='INTERNAL');}
 canSave(){return this.state()?.Status==='PENDING_ASSIGNMENT'||(this.state()?.Status==='ASSIGNED'&&(this.state()?.AdministrativeExternal===true||(this.state()?.RouteType==='INTERNAL'&&this.state()?.ExecutionType==='INTERNAL')));}
 valid(){return (!this.requiresClearance()||!this.materials||!this.equipment||!this.access||!this.authorization||(!!this.clearance.trim()&&this.clearance.trim().length<=500&&!!this.verifiedScope.trim()&&this.verifiedScope.trim().length<=4000))&&!this.busy()&&!this.error()&&this.canSave()&&!!this.reference.trim()&&this.reference.trim().length<=500&&Date.parse(this.expiry)>Date.now()&&(!this.editPlan||(this.canEditPlan()&&Date.parse(this.start)>Date.now()&&typeof this.hours==='number'&&this.hours>0&&this.hours<=24&&Number.isInteger(this.crew)&&Number(this.crew)>=1&&Number(this.crew)<=8));}
 async save(){if(!this.valid())return;const state=this.state()!;
  const body={expectedUpdatedAt:state.UpdatedAt,materialsReady:this.materials,equipmentReady:this.equipment,accessReady:this.access,authorizationReady:this.authorization,...(state.departmentSchemaReady&&state.RouteType==='INTERNAL'&&this.canEditPlan()?{requiredDepartment:this.department}:{}),evidenceReference:this.reference.trim(),...(this.requiresClearance()?{safetyClearanceReference:this.clearance.trim(),verifiedScopeOfWork:this.verifiedScope.trim()}:{}),expiresAt:new Date(this.expiry).toISOString(),...(this.editPlan?{plan:{plannedStartAt:new Date(this.start).toISOString(),plannedLaborHours:this.hours,plannedCrewSize:this.crew}}:{})};
  const ok=await this.ui.confirm({title:'Record verified work readiness?',message:'Only confirm resources and permissions that are actually verified. Internal lead assignment does not require this clearance; physical execution does.',confirm:'Record'});
  if(!ok||this.busy())return;
  this.busy.set(true);try{await firstValueFrom(this.api.put(this.endpoint(),body));await this.load();this.saved.emit();this.ui.toast('Dispatch readiness recorded.');}catch(e){this.ui.error(e);}finally{this.busy.set(false);}
 }
}
