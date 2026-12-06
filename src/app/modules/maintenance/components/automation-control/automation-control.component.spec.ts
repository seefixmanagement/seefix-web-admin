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
 it('does not request execution without a selected path, approval reference and future expiry',async()=>{
  component.mode='AUTONOMOUS';
  expect(component.canSave()).toBe(false);
  await component.save();
  expect(put).not.toHaveBeenCalled();
  component.routing=true;component.approvalReference='fixture policy';component.expiresAt=new Date(Date.now()+86400000).toISOString();
  expect(component.canSave()).toBe(true);
  component.current.set({...control,machineExecutionAvailable:false});
  await component.save();
  expect(put).not.toHaveBeenCalled();
 });
 it('pause disables every path even if the form contains prior autonomous selections',async()=>{
  component.mode='AUTONOMOUS';component.internal=true;component.external=true;component.hybrid=true;component.routing=true;component.completion=true;
  await component.save(true);
  expect(put).toHaveBeenCalledWith('/api/automation/workflow/control',{mode:'MANUAL',internalDispatchEnabled:false,externalDispatchEnabled:false,hybridDispatchEnabled:false,routingEnabled:false,completionEnabled:false});
 });
 it('cancelled confirmation and rejected API response never pretend activation succeeded',async()=>{
  component.mode='AUTONOMOUS';component.routing=true;component.approvalReference='fixture policy';component.expiresAt=new Date(Date.now()+86400000).toISOString();
  confirm.mockResolvedValueOnce(false);
  await component.save();
  expect(put).not.toHaveBeenCalled();
  put.mockReturnValueOnce(throwError(()=>new Error('approval rejected')));
  await component.save();
  expect(component.current()?.control.Mode).toBe('SHADOW');
  expect(component.busy()).toBe(false);
  expect(TestBed.inject(UiService).error).toHaveBeenCalled();
 });
});
