import { NgTemplateOutlet } from '@angular/common';
import { SearchSelectComponent, SelectOptionsPipe } from '@app/shared/components/search-select/search-select.component';
import { Component, inject, input, signal } from '@angular/core';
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
interface Excerpt {id:string;ordinal?:number;title?:string;publisher?:string;sourceUrl?:string;version?:string;rightsReference?:string;category?:string;route?:string;excerpt:string}
interface Defect {defectCode:string;category:string;observation?:string;conditions?:string;reviewFocus?:string;capability:string;completionEvidence:string;approved:boolean}
interface Catalog {version:string;status:string;total:number;items:Defect[]}
interface Search {available:boolean;advisoryOnly:boolean;documents:Excerpt[];history:Excerpt[]}
interface Candidate {id:string;reference:string;category:string;route:string;revision:string}
interface Managed {available:boolean;documents:{id:string;Title:string;Publisher:string;Version:string;SourceUrl:string;RevokedAt:string|null}[];history:{id:string;Category:string;Summary:string;RevokedAt:string|null}[];candidates:Candidate[]}
@Component({selector:'app-knowledge-management',imports:[NgTemplateOutlet,SearchSelectComponent, SelectOptionsPipe, FormsModule,MatButtonModule,MatCheckboxModule,MatExpansionModule,MatFormFieldModule,MatInputModule,MatSelectModule],templateUrl:'./knowledge-management.component.html',styles:[`:host{display:block;margin-bottom:1rem}.fields{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:8px}.wide{grid-column:1/-1}.entry{border-top:1px solid var(--mat-sys-outline-variant,#ccc);padding:.75rem 0;overflow-wrap:anywhere}.muted{opacity:.75}.results{max-height:360px;overflow:auto}`]})
export class KnowledgeManagementComponent{
 readonly manage=input(false);readonly standaloneView=input(false);private readonly api=inject(ApiService);private readonly ui=inject(UiService);
 private readonly root='/api/automation/knowledge';
 readonly busy=signal(false);readonly result=signal<Search|null>(null);readonly catalog=signal<Catalog|null>(null);readonly state=signal<Managed|null>(null);
 term='';sourceKey='';version='';title='';publisher='';sourceUrl='';rights='';body='';kind='PUBLIC_SUMMARY';confirmRights=false;noPersonal=false;
 selected='';summary='';evidence='';verified=false;historicalNoPersonal=false;
 private async run(action:()=>Promise<unknown>){if(this.busy())return;this.busy.set(true);try{await action();}catch(e){this.ui.error(e);}finally{this.busy.set(false);}}
 async search(){if(!this.term.trim()||this.term.length>200)return;await this.run(async()=>{const q=encodeURIComponent(this.term.trim());const [refs,drafts]=await Promise.all([firstValueFrom(this.api.get<Search>(this.root+'/search?q='+q)),firstValueFrom(this.api.get<Catalog>(this.root+'/catalog?q='+q))]);this.result.set(refs);this.catalog.set(drafts);});}
 private async load(){this.state.set(await firstValueFrom(this.api.get<Managed>(this.root+'/manage')));}
 refresh(){if(this.manage())return this.run(()=>this.load());return Promise.resolve();}
 canIngest(){return !this.busy()&&!!this.state()?.available&&this.confirmRights&&this.noPersonal&&[this.sourceKey,this.version,this.title,this.publisher,this.sourceUrl,this.rights,this.body].every(x=>!!x.trim());}
 async ingest(){if(!this.canIngest())return;await this.run(async()=>{await firstValueFrom(this.api.post(this.root+'/documents',{sourceKey:this.sourceKey,version:this.version,title:this.title,publisher:this.publisher,sourceUrl:this.sourceUrl,rightsReference:this.rights,contentKind:this.kind,body:this.body,confirmRights:true,confirmNoPersonalData:true}));this.body='';this.confirmRights=false;this.noPersonal=false;await this.load();this.ui.toast('Advisory document saved.');});}
 async seed(){if(!this.manage()||this.busy()||!this.state()?.available)return;if(!await this.ui.confirm({title:'Import public reference summaries?',message:'Import six original, linked summaries from the repository registry. Confirm lawful reference use and absence of personal data. No institutional policy is approved.',confirm:'Import'}))return;await this.run(async()=>{await firstValueFrom(this.api.post(this.root+'/public-references',{confirmRights:true,confirmNoPersonalData:true}));await this.load();this.ui.toast('Reference summaries imported.');});}
 async record(){const c=this.state()?.candidates.find(x=>x.id===this.selected);if(!c||!this.verified||!this.historicalNoPersonal||!this.summary.trim()||!this.evidence.trim())return;await this.run(async()=>{await firstValueFrom(this.api.post(this.root+'/history',{workOrderId:c.id,expectedRevision:c.revision,summary:this.summary,evidenceReference:this.evidence,confirmIndependentVerification:true,confirmNoPersonalData:true}));this.selected='';this.summary='';this.evidence='';this.verified=false;this.historicalNoPersonal=false;await this.load();this.ui.toast('Verified advisory history saved.');});}
 async revoke(kind:'DOCUMENT'|'HISTORY',id:string){if(!await this.ui.confirm({title:'Revoke advisory reference?',message:'The reference is removed from retrieval; audit history remains.',confirm:'Revoke',danger:true}))return;await this.run(async()=>{await firstValueFrom(this.api.delete(this.root+'/'+kind+'/'+id));await this.load();this.result.set(null);});}
}
