import { SearchSelectComponent, SelectOptionsPipe } from '@app/shared/components/search-select/search-select.component';
import { Component, inject, input, output, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatExpansionModule } from '@angular/material/expansion';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { ApiService } from '@app/core/http/api.service';
import { UiService } from '@app/shared/services/ui.service';
import { LocalDatetimePickerComponent } from '@app/shared/components/local-datetime-picker/local-datetime-picker.component';
import { firstValueFrom } from 'rxjs';
interface Proposal {action:string;reason:string;sourceRevision?:string;ruleIds:string[];facts:Record<string,unknown>;policy?:{VerificationMode:string}|null}
interface State {proposal:Proposal;inspectors?:{id:string;name:string}[]}
@Component({selector:'app-maintenance-decision',imports: [SearchSelectComponent, SelectOptionsPipe, LocalDatetimePickerComponent,FormsModule,MatButtonModule,MatCheckboxModule,MatExpansionModule,MatFormFieldModule,MatInputModule,MatSelectModule],templateUrl:'./maintenance-decision.component.html',styles:[`:host{display:block;margin-bottom:12px}.fields{display:grid;gap:8px}.fact{display:flex;justify-content:space-between;gap:8px}.muted{opacity:.75}`]})
export class MaintenanceDecisionComponent implements OnInit{
 readonly entityId=input.required<string>();readonly phase=input.required<'ROUTING'|'COMPLETION'>();readonly supervisor=input(false);readonly changed=output<void>();
 private readonly api=inject(ApiService);private readonly ui=inject(UiService);
 readonly state=signal<State|null>(null);readonly busy=signal(false);readonly error=signal(false);
 kind='SCOPE_CONFIRMED';target='';inspector='';outcome='ACCEPTABLE';reference='';expires='';confirmed=false;
 ngOnInit(){void this.refresh();}
 private endpoint(){return '/api/automation/decisions/'+(this.phase()==='ROUTING'?'reports/':'work-orders/')+this.entityId();}
 facts(){return Object.entries(this.state()?.proposal.facts??{});}
 async refresh(){if(this.busy())return;this.busy.set(true);try{this.state.set(await firstValueFrom(this.api.get<State>(this.endpoint())));this.error.set(false);}catch{this.error.set(true);}finally{this.busy.set(false);}}
 valid(){return !this.busy()&&!this.error()&&!!this.state()?.proposal.sourceRevision&&this.confirmed&&!!this.reference.trim()&&this.reference.trim().length<=500&&Date.parse(this.expires)>Date.now()&&(this.phase()==='ROUTING'?(this.kind!=='DUPLICATE_VERIFIED'||!!this.target.trim()):!!this.inspector);}
 async record(){if(!this.valid()||!this.supervisor())return;
  const expectedRevision=this.state()!.proposal.sourceRevision;
  const base={expectedRevision,evidenceReference:this.reference.trim(),expiresAt:new Date(this.expires).toISOString()};
  const routing=this.phase()==='ROUTING';
  const body=routing?{...base,kind:this.kind,duplicateTargetId:this.kind==='DUPLICATE_VERIFIED'?this.target.trim():null,confirmIndependentEvidence:true}:{...base,inspectorUserId:this.inspector,outcome:this.outcome,confirmIndependentInspection:true};
  if(!await this.ui.confirm({title:routing?'Record independently verified routing facts?':'Record qualified technical sign-off?',message:'Only confirm actual verified institutional evidence. The current revision and policy are revalidated before any autonomous business action.',confirm:'Record',danger:true}))return;
  if(this.busy())return;this.busy.set(true);
  try{await firstValueFrom(this.api.put(this.endpoint()+(routing?'/evidence':'/signoff'),body));this.state.set(await firstValueFrom(this.api.get<State>(this.endpoint())));this.confirmed=false;this.reference='';this.expires='';this.changed.emit();this.ui.toast('Verified evidence recorded.');}catch(e){this.ui.error(e);}finally{this.busy.set(false);}
 }
}
