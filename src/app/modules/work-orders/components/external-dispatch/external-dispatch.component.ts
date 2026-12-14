import { SearchSelectComponent, SelectOptionsPipe } from '@app/shared/components/search-select/search-select.component';
import { LocalDatetimePickerComponent } from '@app/shared/components/local-datetime-picker/local-datetime-picker.component';
import { Component, inject, input, output, OnInit, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { ApiService } from '@app/core/http/api.service';
import { UiService } from '@app/shared/services/ui.service';
import { firstValueFrom } from 'rxjs';
interface Delivery {Id:string;AdministrativeOnly?:boolean;InternalLeadUserId?:string|null;Status:'PENDING_DELIVERY'|'DELIVERED'|'ACKNOWLEDGED';CoordinatorUserId:string;DeliveryChannel:string;DeliveredAt:string|null;DeliveryReference:string|null;AcknowledgedAt:string|null;AcknowledgmentReference:string|null}
interface Coordination {CoordinatorUserId:string;DeliveryChannel:string;EvidenceReference:string;ExpiresAt:string;WorkOrderUpdatedAt:string}
interface Setup {order:{Status:string;UpdatedAt:string};coordination:Coordination|null;users:{id:string;name:string;role:string}[]}
@Component({selector:'app-external-dispatch',imports: [SearchSelectComponent, SelectOptionsPipe, LocalDatetimePickerComponent,DatePipe,FormsModule,MatButtonModule,MatFormFieldModule,MatInputModule,MatSelectModule],templateUrl:'./external-dispatch.component.html',styles:[`:host{display:block;margin:12px 0}.panel{padding:12px;border:1px solid var(--mat-sys-outline-variant,#ccc);border-radius:8px}.fields{display:grid;gap:8px}.muted{opacity:.75}`]})
export class ExternalDispatchComponent implements OnInit {
 readonly orderId=input.required<string>();readonly status=input.required<string>();readonly supervisor=input(false);readonly changed=output<void>();
 private readonly api=inject(ApiService);private readonly ui=inject(UiService);
 readonly hybrid=signal<{order:{ExactRevision:string};plan:unknown}|null>(null);
 crewSize=1;department='';hybridReference='';hybridExpiry='';resetReason='';
 private hybridUrl(){return '/api/work-orders/'+this.orderId()+'/hybrid-plan';}
 readonly busy=signal(false);readonly error=signal(false);readonly setup=signal<Setup|null>(null);readonly delivery=signal<Delivery|null>(null);readonly canRecord=signal(false);
 coordinator='';channel='DIRECT_COORDINATION';reference='';expiry='';deliveryReference='';
 ngOnInit(){void this.refresh();}
 private setupUrl(){return '/api/automation/operations/work-orders/'+this.orderId()+'/external-coordination';}
 private deliveryUrl(){return '/api/work-orders/'+this.orderId()+'/external-delivery';}
 private async load(){
  this.error.set(false);this.setup.set(null);this.delivery.set(null);this.hybrid.set(null);
  if(this.status()==='PENDING_ASSIGNMENT'&&this.supervisor()){
   const s=await firstValueFrom(this.api.get<Setup>(this.setupUrl()));this.setup.set(s);
   try{this.hybrid.set(await firstValueFrom(this.api.get<{order:{ExactRevision:string};plan:unknown}>(this.hybridUrl())));}catch{/* earlier schema: coordinator UI remains available */}
   const c=s.coordination;
   if(c&&Date.parse(c.ExpiresAt)>Date.now()&&Date.parse(c.WorkOrderUpdatedAt)===Date.parse(s.order.UpdatedAt)){
    this.coordinator=c.CoordinatorUserId;this.channel=c.DeliveryChannel;this.reference=c.EvidenceReference;
    const d=new Date(c.ExpiresAt);this.expiry=new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16);
   }else{this.coordinator='';this.reference='';this.expiry='';}
  }else{
   const d=await firstValueFrom(this.api.get<{delivery:Delivery|null;canRecord:boolean}>(this.deliveryUrl()));this.delivery.set(d.delivery);this.canRecord.set(d.canRecord);
  }
 }
 async refresh(){if(this.busy())return;this.busy.set(true);try{await this.load();}catch{this.error.set(true);}finally{this.busy.set(false);}}
 validSetup(){return !this.busy()&&!this.error()&&this.setup()?.order.Status==='PENDING_ASSIGNMENT'&&!!this.setup()?.users.some(u=>u.id===this.coordinator)&&!!this.reference.trim()&&this.reference.trim().length<=500&&Date.parse(this.expiry)>Date.now();}
 async save(){if(!this.validSetup())return;const s=this.setup()!;
  if(!await this.ui.confirm({title:'Verify external coordinator?',message:'Only record the actual authorized coordinator and delivery channel for the approved Procurement outcome. This does not attest delivery.',confirm:'Record'}))return;
  if(this.busy())return;this.busy.set(true);try{await firstValueFrom(this.api.put(this.setupUrl(),{coordinatorUserId:this.coordinator,deliveryChannel:this.channel,evidenceReference:this.reference.trim(),expiresAt:new Date(this.expiry).toISOString(),expectedUpdatedAt:s.order.UpdatedAt}));await this.load();this.changed.emit();this.ui.toast('External coordination recorded.');}catch(e){this.ui.error(e);}finally{this.busy.set(false);}
 }
 async saveHybrid(){
  const h=this.hybrid();if(!h||this.busy()||!this.supervisor()||!Number.isInteger(this.crewSize)||this.crewSize<1||this.crewSize>8||!this.hybridReference.trim()||!(Date.parse(this.hybridExpiry)>Date.now()))return;
  if(!await this.ui.confirm({title:'Verify hybrid support plan?',message:'Confirm the approved external scope also requires this internal crew. Actual qualifications and availability are checked before assignment.',confirm:'Record'}))return;
  this.busy.set(true);try{await firstValueFrom(this.api.put(this.hybridUrl(),{expectedRevision:h.order.ExactRevision,internalCrewSize:this.crewSize,requiredDepartment:this.department.trim()||null,evidenceReference:this.hybridReference.trim(),expiresAt:new Date(this.hybridExpiry).toISOString(),confirmApprovedScope:true}));await this.load();this.changed.emit();this.ui.toast('Hybrid plan recorded.');}catch(e){this.ui.error(e);}finally{this.busy.set(false);}
 }
 async reset(){
  const d=this.delivery();if(!d||!this.supervisor()||this.status()!=='ASSIGNED'||this.busy()||!this.resetReason.trim())return;
  if(!await this.ui.confirm({title:'Reset dispatch before work starts?',message:d.Status==='PENDING_DELIVERY'?'Return assignment to pending and release reserved crew.':'Confirm the external assignment has actually been cancelled. Return assignment to pending and release crew.',confirm:'Reset',danger:true}))return;
  this.busy.set(true);try{await firstValueFrom(this.api.post('/api/work-orders/'+this.orderId()+'/external-reset',{dispatchId:String(d.Id),reason:this.resetReason.trim(),confirmExternalCancellation:d.Status!=='PENDING_DELIVERY'}));this.delivery.set(null);this.resetReason='';this.changed.emit();this.ui.toast('Dispatch reset. Refresh to verify new plan.');}catch(e){this.ui.error(e);}finally{this.busy.set(false);}
 }
 async record(){const d=this.delivery();if(!d||!this.canRecord()||this.busy()||!this.deliveryReference.trim()||this.deliveryReference.trim().length>500||d.Status==='ACKNOWLEDGED')return;
  const step=d.Status==='PENDING_DELIVERY'?'DELIVERED':'ACKNOWLEDGED';
  if(!await this.ui.confirm({title:step==='DELIVERED'?'Record actual delivery?':'Record actual acknowledgment?',message:'Confirm this event has already occurred and the reference is verifiable. SEEFIX does not send or acknowledge the external message on your behalf.',confirm:'Record'}))return;
  if(this.busy())return;this.busy.set(true);try{await firstValueFrom(this.api.put(this.deliveryUrl(),{step,reference:this.deliveryReference.trim()}));this.deliveryReference='';await this.load();this.changed.emit();this.ui.toast('External delivery record updated.');}catch(e){this.ui.error(e);}finally{this.busy.set(false);}
 }
}
