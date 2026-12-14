import { SearchSelectComponent, SelectOptionsPipe } from '@app/shared/components/search-select/search-select.component';
import { Component, inject, input, output, OnChanges, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { ApiService } from '@app/core/http/api.service';
import { UiService } from '@app/shared/services/ui.service';
import { firstValueFrom } from 'rxjs';
interface Candidate {id:string;name:string;role:string}
interface Options {automatic:Candidate[];manual:Candidate[];hybrid:boolean}
interface Dispatch {Id:string;JobId:string|null;Status:string;InternalLeadUserId?:string|null}
@Component({selector:'app-external-dispatch',imports:[SearchSelectComponent,SelectOptionsPipe,FormsModule,MatButtonModule,MatFormFieldModule,MatInputModule],templateUrl:'./external-dispatch.component.html',styles:[`:host{display:block}.panel{display:grid;gap:12px}.fields{display:grid;gap:8px}.muted{opacity:.75}`]})
export class ExternalDispatchComponent implements OnChanges {
 readonly orderId=input.required<string>();readonly status=input.required<string>();readonly supervisor=input(false);readonly changed=output<void>();
 private readonly api=inject(ApiService);private readonly ui=inject(UiService);
 readonly busy=signal(false);readonly error=signal(false);readonly options=signal<Options|null>(null);readonly dispatch=signal<Dispatch|null>(null);
 coordinator='';reason='';resetReason='';
 ngOnChanges(){void this.refresh();}
 private url(suffix:string){return '/api/work-orders/'+this.orderId()+'/'+suffix;}
 async refresh(){if(this.busy())return;this.busy.set(true);this.error.set(false);this.options.set(null);this.dispatch.set(null);try{
  if(this.status()==='PENDING_ASSIGNMENT'){this.options.set(await firstValueFrom(this.api.get<Options>(this.url('external-coordinator-options'))));}
  else if(this.status()==='ASSIGNED'){const d=await firstValueFrom(this.api.get<{delivery:Dispatch|null}>(this.url('external-delivery')));this.dispatch.set(d.delivery);}
 }catch{this.error.set(true);}finally{this.busy.set(false);}}
 valid(){return !this.busy()&&!this.error()&&this.supervisor()&&this.status()==='PENDING_ASSIGNMENT'&&!!this.options()?.manual.some(u=>u.id===this.coordinator)&&this.reason.trim().length>=3&&this.reason.trim().length<=500;}
 async assign(){if(!this.valid())return;if(!await this.ui.confirm({title:'Assign external coordinator?',message:'Confirm that this employee is actually suitable and available to coordinate the approved contractor, even though automatic matching found no candidate. This does not authorize physical work.',confirm:'Assign coordinator'}))return;
  if(this.busy())return;this.busy.set(true);try{await firstValueFrom(this.api.post(this.url('external-coordinator'),{coordinatorUserId:this.coordinator,reason:this.reason.trim(),confirmSuitable:true}));this.changed.emit();this.ui.toast('External coordinator assigned.');}catch(e){this.ui.error(e);}finally{this.busy.set(false);}
 }
 async reset(){const d=this.dispatch();if(!d||!this.supervisor()||this.busy()||!this.resetReason.trim())return;
  if(!await this.ui.confirm({title:'Reset coordinator assignment?',message:d.Status==='PENDING_DELIVERY'?'Return the work order to automatic matching. The approved provider stays unchanged.':'Confirm that the prior external dispatch has actually been cancelled before resetting.',confirm:'Reset',danger:true}))return;
  this.busy.set(true);try{await firstValueFrom(this.api.post(this.url('external-reset'),{dispatchId:String(d.Id),reason:this.resetReason.trim(),confirmExternalCancellation:d.Status!=='PENDING_DELIVERY'}));this.changed.emit();this.ui.toast('Coordinator assignment reset.');}catch(e){this.ui.error(e);}finally{this.busy.set(false);}
 }
}
