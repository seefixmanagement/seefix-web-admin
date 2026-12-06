import { Component, inject, OnInit, signal } from '@angular/core';
import { DatePipe, JsonPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatExpansionModule } from '@angular/material/expansion';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { ApiService } from '@app/core/http/api.service';
import { UiService } from '@app/shared/services/ui.service';
import { firstValueFrom } from 'rxjs';
interface Rule {id:string;phase:string;action:string;when:Record<string,unknown>;reason:string}
interface Approval {Id:string;Version:string;ApprovalReference:string;ExpiresAt:string;Active:boolean;RevokedAt:string|null}
interface Capability {Id:string;PolicyApprovalId:string;CategoryName:string;DefectCode:string;RequiredService:string;RequiredCapability:string;Route:string;ScopeReference:string;ScopeConditions:string;ExactScopeOfWork?:string|null;RevokedAt:string|null}
interface CompletionRule {Id:string;CapabilityPolicyId:string;DefectCode:string;VerificationMode:string;MinimumImages:number;AllowRoutineRework:boolean;RevokedAt:string|null}
interface Category {id:string;name:string;service:string|null;capability:string|null}
interface State {available:boolean;draft:{version:string;status:string;rules:Rule[]};active:Approval|null;approvals:Approval[];capabilities:Capability[];categories:Category[]}
@Component({selector:'app-policy-management',imports:[DatePipe,JsonPipe,FormsModule,MatButtonModule,MatCheckboxModule,MatExpansionModule,MatFormFieldModule,MatInputModule,MatSelectModule],templateUrl:'./policy-management.component.html',styles:[`:host{display:block;margin-bottom:1rem}.fields{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px}.wide{grid-column:1/-1}.row{border-top:1px solid var(--mat-sys-outline-variant,#ccc);padding:12px 0;overflow-wrap:anywhere}.rules{max-height:350px;overflow:auto}pre{white-space:pre-wrap;font-size:.85rem}.muted{opacity:.75}`]})
export class PolicyManagementComponent implements OnInit {
 private readonly api=inject(ApiService);private readonly ui=inject(UiService);
 private readonly url='/api/automation/policies';
 readonly state=signal<State|null>(null);readonly busy=signal(false);readonly error=signal(false);
 reference='';expiry='';reviewed=false;
 categoryId='';defectCode='';requiredService='';requiredCapability='';route='INTERNAL';scopeReference='';scopeConditions='';exactScope='';
 readonly completionRules=signal<CompletionRule[]>([]);completionCapability='';verificationMode='QUALIFIED_SIGNOFF';minimumImages=1;allowRework=false;completionReference='';
 ngOnInit(){void this.refresh();}
 private async load(){this.state.set(await firstValueFrom(this.api.get<State>(this.url)));if(this.state()?.available){const c=await firstValueFrom(this.api.get<{items:CompletionRule[]}>('/api/automation/decisions/completion-policies'));this.completionRules.set(c.items);}this.error.set(false);}
 async refresh(){if(this.busy())return;this.busy.set(true);try{await this.load();}catch{this.error.set(true);}finally{this.busy.set(false);}}
 private async mutate(title:string,message:string,action:()=>Promise<unknown>){
  if(this.busy())return;
  if(!await this.ui.confirm({title,message,confirm:'Confirm',danger:true}))return;
  if(this.busy())return;this.busy.set(true);try{await action();await this.load();this.ui.toast('Policy record updated.');}catch(e){this.ui.error(e);}finally{this.busy.set(false);}
 }
 validApproval(){return !this.busy()&&this.reviewed&&!!this.reference.trim()&&this.reference.trim().length<=500&&Date.parse(this.expiry)>Date.now();}
 approve(){if(!this.validApproval()||!this.state()?.available)return;const payload={version:this.state()!.draft.version,approvalReference:this.reference.trim(),expiresAt:new Date(this.expiry).toISOString(),confirmReviewed:true};return this.mutate('Record institutional approval?','Only do this after authorized institutional review of the exact displayed matrix. Approval does not activate automation.',async()=>{await firstValueFrom(this.api.post(this.url+'/approvals',payload));this.reference='';this.expiry='';this.reviewed=false;});}
 activate(a:Approval){return this.mutate('Activate approved matrix?','This selects the exact reviewed version and returns automation to shadow mode. Enable dispatch separately after verification.',()=>firstValueFrom(this.api.post(this.url+'/approvals/'+a.Id+'/activate',{})));}
 revoke(a:Approval){return this.mutate('Revoke matrix approval?','Revocation disables autonomous execution and retains history.',()=>firstValueFrom(this.api.post(this.url+'/approvals/'+a.Id+'/revoke',{})));}
 pickCategory(id:string){const c=this.state()?.categories.find(x=>x.id===id);this.requiredService=c?.service??'';this.requiredCapability=c?.capability??'';}
 validCapability(){return !this.busy()&&!!this.state()?.active&&!!this.categoryId&&[this.defectCode,this.requiredService,this.requiredCapability,this.scopeReference,this.scopeConditions].every(v=>!!v.trim());}
 addCapability(){if(!this.validCapability())return;const body={categoryId:this.categoryId,defectCode:this.defectCode.trim(),requiredService:this.requiredService.trim(),requiredCapability:this.requiredCapability.trim(),route:this.route,scopeReference:this.scopeReference.trim(),scopeConditions:this.scopeConditions.trim(),exactScopeOfWork:this.exactScope.trim()||null};return this.mutate('Approve operational capability?','Use actual UCLM-authorized service scope and current category skill definitions. No fictional capability or material availability is assumed.',()=>firstValueFrom(this.api.post(this.url+'/capabilities',body)));}
 validCompletion(){return !this.busy()&&!!this.state()?.active&&!!this.completionCapability&&Number.isInteger(this.minimumImages)&&this.minimumImages>=1&&this.minimumImages<=5&&!!this.completionReference.trim();}
 addCompletion(){if(!this.validCompletion())return;return this.mutate('Approve completion policy?','Visual-only closure is restricted to verified routine work; qualified sign-off is mandatory for safety-critical or uncertain cases.',()=>firstValueFrom(this.api.post('/api/automation/decisions/completion-policies',{capabilityPolicyId:this.completionCapability,verificationMode:this.verificationMode,minimumImages:this.minimumImages,allowRoutineRework:this.allowRework,evidenceReference:this.completionReference.trim()})));}
 revokeCompletion(p:CompletionRule){return this.mutate('Revoke completion policy?','Future automatic completion will require review.',()=>firstValueFrom(this.api.delete('/api/automation/decisions/completion-policies/'+p.Id)));}
 revokeCapability(c:Capability){return this.mutate('Revoke capability?','The rule will not be retrieved for future routing decisions; audit history is retained.',()=>firstValueFrom(this.api.delete(this.url+'/capabilities/'+c.Id)));}
}
