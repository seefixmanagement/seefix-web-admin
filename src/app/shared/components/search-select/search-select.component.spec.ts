import { TestBed } from '@angular/core/testing';
import { SearchSelectComponent, SelectOptionsPipe } from './search-select.component';
import { vi } from 'vitest';

describe('Searchable selection',()=>{
  it('filters by readable option label and keeps original IDs including empty values',()=>{
    const f=TestBed.createComponent(SearchSelectComponent);
    f.componentRef.setInput('label','Skill');
    f.componentRef.setInput('options',[{value:'plumbing-id',label:'Inspection: Plumbing and Water Damage'},{value:'wall-id',label:'Structural and Surface Damage'}]);
    f.componentRef.setInput('emptyLabel','All skills');
    const c=f.componentInstance;
    const changed=vi.fn();c.registerOnChange(changed);
    c.writeValue('wall-id');
    expect(c.selectedLabel()).toBe('Structural and Surface Damage');
    c.begin();c.query.set('water');
    expect(c.filtered().map(o=>o.value)).toEqual(['plumbing-id']);
    c.end();expect(c.value()).toBe('wall-id');
    expect(changed).not.toHaveBeenCalled();
    c.choose('plumbing-id');expect(changed).toHaveBeenLastCalledWith('plumbing-id');
    c.choose(null);expect(changed).toHaveBeenLastCalledWith(null);
    expect(c.selectedLabel()).toBe('All skills');
    c.setDisabledState(true);c.choose('wall-id');expect(c.value()).toBeNull();
  });
  it('maps business records without changing values',()=>{
    const pipe=new SelectOptionsPipe();
    expect(pipe.transform([{id:'a',name:'Long name',role:'Worker'}],'id','name,role')).toEqual([{value:'a',label:'Long name · Worker'}]);
    expect(pipe.transform(['WAITING_DEPENDENCY'],'','',true)).toEqual([{value:'WAITING_DEPENDENCY',label:'Waiting dependency'}]);
  });
});
