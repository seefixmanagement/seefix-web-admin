import { SearchSelectComponent, SelectOptionsPipe } from '@app/shared/components/search-select/search-select.component';
import { DatePipe } from '@angular/common';
import { Component, inject, signal, computed } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatTabsModule } from '@angular/material/tabs';
import { MatIconModule } from '@angular/material/icon';
import { UiService } from '@app/shared/services/ui.service';
import { ApiService } from '@app/core/http/api.service';
import { User } from '@app/core/models/user.model';
import { firstValueFrom } from 'rxjs';
import { LocalDatetimePickerComponent } from '@app/shared/components/local-datetime-picker/local-datetime-picker.component';

interface Skill { id: string; name: string; isActive: boolean; }
interface Qualification { SkillId: string; Proficiency: number; EvidenceReference: string; ExpiresAt: string; RevokedAt: string|null; }
interface Availability { Id: string; AvailableFrom: string; AvailableUntil: string; RevokedAt: string|null; }
interface Leave { Id: string; LeaveFrom: string; LeaveUntil: string; EvidenceReference: string; RevokedAt: string|null; }
interface Operations { qualifications: Qualification[]; availability: Availability[]; leave?: Leave[]; leaveSchemaReady?: boolean; }

@Component({
 selector:'app-worker-operations-dialog',
 imports: [SearchSelectComponent, SelectOptionsPipe, DatePipe,FormsModule,MatDialogModule,MatButtonModule,MatFormFieldModule,MatInputModule,MatTabsModule,MatIconModule,LocalDatetimePickerComponent],
 templateUrl:'./worker-operations-dialog.component.html',
 styleUrl:'./worker-operations-dialog.component.scss',
})
export class WorkerOperationsDialogComponent {
 readonly user=inject<User>(MAT_DIALOG_DATA);
 private readonly api=inject(ApiService);
 private readonly ui=inject(UiService);
 private readonly root='/api/automation/operations/workers/'+this.user.id;
 readonly busy=signal(false);
 readonly error=signal('');
 readonly loaded=signal(false);
 readonly skills=signal<Skill[]>([]);
 readonly data=signal<Operations>({qualifications:[],availability:[]});
 readonly activeSkills=computed(()=>this.skills().filter(s=>s.isActive));

 readonly editingId=signal<string|null>(null);
 readonly notice=signal('');
 readonly selectableSkills=computed(()=>this.activeSkills().filter(s=>s.id===this.editingId()||!this.data().qualifications.some(q=>q.SkillId===s.id)));
 readonly skillSearch=signal('');
 readonly showRevokedSkills=signal(false);
 readonly showRevokedAvailability=signal(false);
 readonly showRevokedLeave=signal(false);
 readonly currentSkillCount=computed(()=>this.data().qualifications.filter(q=>!q.RevokedAt).length);
 readonly revokedSkillCount=computed(()=>this.data().qualifications.filter(q=>!!q.RevokedAt).length);
 readonly revokedAvailabilityCount=computed(()=>this.data().availability.filter(a=>!!a.RevokedAt).length);
 readonly revokedLeaveCount=computed(()=>(this.data().leave??[]).filter(l=>!!l.RevokedAt).length);
 readonly visibleQualifications=computed(()=>{const q=this.skillSearch().trim().toLowerCase();return this.data().qualifications.filter(x=>(this.showRevokedSkills()||!x.RevokedAt)&&(!q||[this.skillName(x.SkillId),x.EvidenceReference,String(x.Proficiency),this.qualificationStatus(x)].join(' ').toLowerCase().includes(q)));});
 readonly visibleAvailability=computed(()=>this.data().availability.filter(a=>this.showRevokedAvailability()||!a.RevokedAt));
 readonly visibleLeave=computed(()=>(this.data().leave??[]).filter(l=>this.showRevokedLeave()||!l.RevokedAt));
 canEditSkill(q:Qualification):boolean{return this.activeSkills().some(s=>s.id===q.SkillId);}
 toggleRevokedSkills():void{this.showRevokedSkills.update(v=>!v);if(!this.showRevokedSkills()&&this.data().qualifications.some(q=>q.SkillId===this.editingId()&&q.RevokedAt))this.startAdd();}
 qualificationStatus(q:Qualification):string{return q.RevokedAt?'Revoked':Date.parse(q.ExpiresAt)<=Date.now()?'Expired':'Active';}
 readonly hasSkills=computed(()=>this.currentSkillCount()>0);
 startAdd():void{this.resetSkill();}
 closeSkillForm():void{this.resetSkill();}
 private resetSkill():void{this.editingId.set(null);this.skillId='';this.proficiency=3;this.evidence='';this.expiry='';}
 skillValidationMessage():string{
  if(!this.skillId)return 'Select a skill.';
  if(!this.evidence.trim())return 'Enter how the qualification was verified.';
  if(!this.validDate(this.expiry))return 'Select an expiry date and time.';
  if(Date.parse(this.expiry)<=Date.now())return 'Expiry must be in the future.';
  return this.qualificationValid()?'':'Check the selected skill and proficiency.';
 }
 skillId=''; proficiency=3; evidence=''; expiry=''; from=''; until='';
 leaveFrom='';leaveUntil='';leaveEvidence='';
 constructor(){void this.refresh();}
 private async fetch():Promise<void>{
  const [data,skills]=await Promise.all([firstValueFrom(this.api.get<Operations>(this.root)),firstValueFrom(this.api.get<{items:Skill[]}>('/api/admin/knowledge/skills'))]);
  const first=!this.loaded();this.data.set(data);this.skills.set(skills.items);this.loaded.set(true);
  if(first)this.startAdd();
 }
 private async run(action:()=>Promise<unknown>):Promise<void>{
  if(this.busy())return;
  this.busy.set(true);this.error.set('');this.notice.set('');
  try{await action();}catch(e){this.error.set(e instanceof Error?e.message:String((e as {message?:string})?.message||'Operation failed. Refresh and retry.'));}
  finally{this.busy.set(false);}
 }
 refresh():Promise<void>{return this.run(()=>this.fetch());}
 skillName(id:string):string{return this.skills().find(s=>s.id===id)?.name??id;}
 validDate(value:string):boolean{return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)&&Number.isFinite(Date.parse(value));}
 qualificationValid():boolean{return this.selectableSkills().some(s=>s.id===this.skillId)&&Number.isInteger(this.proficiency)&&this.proficiency>=1&&this.proficiency<=5&&!!this.evidence.trim()&&this.evidence.trim().length<=500&&this.validDate(this.expiry)&&Date.parse(this.expiry)>Date.now();}
 availabilityValidationMessage():string{
  if(!this.validDate(this.from)||!this.validDate(this.until))return 'Select both start and end dates and times.';
  const start=Date.parse(this.from),end=Date.parse(this.until);
  if(end<=start)return 'End must be after start.';
  if(end<=Date.now())return 'End must be in the future.';
  if(end-start>31*86400000)return 'Each availability period can span at most 31 days. Shorten the date range or record additional periods.';
  return '';
 }
 availabilityValid():boolean{return !this.availabilityValidationMessage();}
 edit(q:Qualification):void{
  if(!this.canEditSkill(q))return;
  this.editingId.set(q.SkillId);this.skillId=q.SkillId;this.proficiency=q.Proficiency;this.evidence=q.EvidenceReference;
  const d=new Date(q.ExpiresAt);this.expiry=new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16);
 }
 saveQualification():Promise<void>{return this.run(async()=>{
  if(!this.qualificationValid())return;
  await firstValueFrom(this.api.put(this.root+'/qualifications/'+this.skillId,{proficiency:this.proficiency,evidenceReference:this.evidence.trim(),expiresAt:new Date(this.expiry).toISOString()}));
  await this.fetch();this.closeSkillForm();this.notice.set('Skill saved successfully.');
 });}
 async revokeQualification(q:Qualification):Promise<void>{
  if(!await this.ui.confirm({title:'Revoke this skill?',message:'This removes the worker’s current qualification from future assignment eligibility. The saved record remains in history under Show revoked.',confirm:'Revoke',danger:true}))return;
  return this.run(async()=>{
  await firstValueFrom(this.api.put(this.root+'/qualifications/'+q.SkillId,{revoked:true}));await this.fetch();if(this.editingId()===q.SkillId)this.startAdd();this.notice.set('Qualification revoked.');
 });}
 addAvailability():Promise<void>{return this.run(async()=>{
  if(!this.availabilityValid())return;
  await firstValueFrom(this.api.post(this.root+'/availability',{availableFrom:new Date(this.from).toISOString(),availableUntil:new Date(this.until).toISOString()}));
  await this.fetch();this.from='';this.until='';this.notice.set('Availability added.');
 });}
 leaveValid():boolean{return this.validDate(this.leaveFrom)&&this.validDate(this.leaveUntil)&&Date.parse(this.leaveUntil)>Math.max(Date.parse(this.leaveFrom),Date.now())&&Date.parse(this.leaveUntil)-Date.parse(this.leaveFrom)<=366*86400000&&!!this.leaveEvidence.trim()&&this.leaveEvidence.trim().length<=500;}
 addLeave():Promise<void>{return this.run(async()=>{
  if(!this.leaveValid()||!this.data().leaveSchemaReady)return;
  await firstValueFrom(this.api.post(this.root+'/leave',{leaveFrom:new Date(this.leaveFrom).toISOString(),leaveUntil:new Date(this.leaveUntil).toISOString(),evidenceReference:this.leaveEvidence.trim()}));
  await this.fetch();this.leaveFrom='';this.leaveUntil='';this.leaveEvidence='';this.notice.set('Leave recorded.');
 });}
 revokeLeave(l:Leave):Promise<void>{return this.run(async()=>{await firstValueFrom(this.api.delete(this.root+'/leave/'+l.Id));await this.fetch();});}
 revokeAvailability(a:Availability):Promise<void>{return this.run(async()=>{
  await firstValueFrom(this.api.delete(this.root+'/availability/'+a.Id));await this.fetch();
 });}
}
