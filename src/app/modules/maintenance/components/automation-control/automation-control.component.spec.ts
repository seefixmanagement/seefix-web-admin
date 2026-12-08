import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { vi } from 'vitest';
import { ApiService } from '@app/core/http/api.service';
import { UiService } from '@app/shared/services/ui.service';
import { AutomationControlComponent } from './automation-control.component';

const control = {control:{Mode:'SHADOW' as const,InternalDispatchEnabled:false,ApprovalReference:null,ExpiresAt:null,Revision:'1',UpdatedAt:'2026-12-06T00:00:00Z'},machineExecutionAvailable:true};
describe('Automation control release gates',()=>{
 let component:AutomationControlComponent;
 let put:ReturnType<typeof vi.fn>, confirm:ReturnType<typeof vi.fn>, get:ReturnType<typeof vi.fn>;
 beforeEach(()=>{
  get=vi.fn((path:string)=>of(path.endsWith('/control')?control:path.endsWith('/jobs')?{counts:[],items:[]}:{available:true,items:[]}));
  put=vi.fn(()=>of(control));confirm=vi.fn(async()=>true);
  TestBed.configureTestingModule({providers:[{provide:ApiService,useValue:{get,put}},{provide:UiService,useValue:{confirm,toast:vi.fn(),error:vi.fn()}}]});
  component=TestBed.runInInjectionContext(()=>new AutomationControlComponent());
  component.current.set(control);
 });
 it('enables automatic mode with only the simple mode payload',async()=>{
  component.mode='AUTOMATIC';expect(component.canSave()).toBe(true);
  await component.save();expect(put).toHaveBeenCalledWith('/api/automation/workflow/control',{mode:'AUTOMATIC'});
 });
 it('blocks enabling when machine connection is unavailable but permits pause',async()=>{
  component.mode='AUTOMATIC';component.current.set({...control,machineExecutionAvailable:false});
  await component.save();expect(put).not.toHaveBeenCalled();
  await component.save(true);expect(put).toHaveBeenCalledWith('/api/automation/workflow/control',{mode:'MANUAL'});
 });
 it('cancelled confirmation and rejected API response do not pretend activation succeeded',async()=>{
  component.mode='AUTOMATIC';confirm.mockResolvedValueOnce(false);await component.save();expect(put).not.toHaveBeenCalled();
  put.mockReturnValueOnce(throwError(()=>new Error('not enabled')));await component.save();
  expect(component.current()?.control.Mode).toBe('SHADOW');expect(component.busy()).toBe(false);expect(TestBed.inject(UiService).error).toHaveBeenCalled();
 });
 it('shows assigned inspection progress without counting it as a review exception',()=>{
  const base={Id:'1',TaskType:'ROUTING',EntityId:'r',Priority:50,Attempts:1,LastReason:'Qualified inspection assigned; awaiting findings.',UpdatedAt:'2026-12-08T00:00:00Z',LeaseUntil:null};
  component.jobs.set({counts:[{Status:'AWAITING_INSPECTION',count:1},{Status:'HUMAN_REVIEW_REQUIRED',count:1}],items:[{...base,Status:'AWAITING_INSPECTION'},{...base,Id:'2',Status:'HUMAN_REVIEW_REQUIRED',LastReason:'Inspection findings submitted; supervisor review required.'}]});
  expect(component.exceptionCount()).toBe(1);
  expect(component.jobStatus('AWAITING_INSPECTION')).toBe('Awaiting inspection findings');
  component.jobFilter.set('exceptions');expect(component.visibleJobs().map(j=>j.Id)).toEqual(['2']);
  component.jobFilter.set('inspection');expect(component.visibleJobs().map(j=>j.Id)).toEqual(['1']);
 });
});
