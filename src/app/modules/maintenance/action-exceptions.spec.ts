import {describe,it,expect} from 'vitest';
import {ActionItem,ActionException,exceptionRows} from './maintenance.models';
const row=(id:string,action:string,type='REPORT'):ActionItem=>({EntityId:id,EntityType:type,ActionType:action,AssignedRole:'MAINTENANCE_SUPERVISOR',PriorityScore:10,ActionCreatedAt:'2026-12-06',ReferenceNo:id,Summary:null});
describe('Action Center exceptions',()=>{
 const a=row('1','REVIEW_REPORT'),b=row('1','OTHER'),c=row('2','REVIEW_COMPLETION','WORK_ORDER');
 const all=[a,b,c];
 const exceptions:ActionException[]=[{...a,Status:'HUMAN_REVIEW_REQUIRED',LastReason:'review'}, {...c,Status:'FAILED',LastReason:'retry'}];
 it('defaults to every manual task',()=>expect(exceptionRows(all,exceptions,false)).toEqual(all));
 it('matches the exact entity and action without changing priority order',()=>expect(exceptionRows(all,exceptions,true)).toEqual([a,c]));
 it('does not hide tasks on outage',()=>expect(exceptionRows(all,null,true)).toEqual(all));
 it('distinguishes empty from unavailable',()=>expect(exceptionRows(all,[],true)).toEqual([]));
});
