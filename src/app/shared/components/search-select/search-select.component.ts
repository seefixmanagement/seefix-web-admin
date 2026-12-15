import { Component, computed, forwardRef, input, signal, output, Pipe, PipeTransform } from '@angular/core';
import { ControlValueAccessor, NG_VALUE_ACCESSOR } from '@angular/forms';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatIconModule } from '@angular/material/icon';
import { humanize } from '@app/shared/pipes/humanize.pipe';

export interface SelectOption { value: unknown; label: string; disabled?: boolean; }

/** Convert lists to selectable IDs without changing the business value. */
@Pipe({name:'selectOptions'})
export class SelectOptionsPipe implements PipeTransform {
  transform(items: readonly unknown[] | null | undefined, valueKey = '', labelKeys = '', readable = false): SelectOption[] {
    return (items ?? []).map(item => {
      const row = item as Record<string, unknown>;
      const value = valueKey ? row[valueKey] : item;
      const labels = labelKeys ? labelKeys.split(',').map(key => row[key]).filter(v => v != null && v !== '') : [value];
      return {value, label: labels.map(v => readable ? humanize(v) : String(v ?? '')).join(' · ')};
    });
  }
}

@Component({
 selector:'app-search-select',
 imports:[MatAutocompleteModule,MatFormFieldModule,MatInputModule,MatIconModule],
 providers:[{provide:NG_VALUE_ACCESSOR,useExisting:forwardRef(()=>SearchSelectComponent),multi:true}],
 styles:[`:host{display:block;min-width:0}mat-form-field{width:100%;min-width:0}.option-label{white-space:normal;overflow-wrap:anywhere;line-height:1.35;padding:8px 0}`],
 template:`
 <mat-form-field [subscriptSizing]="showSelectionHint() ? 'fixed' : 'dynamic'">
   <mat-label>{{label()}}</mat-label>
   <input matInput [matAutocomplete]="optionsPanel" [value]="display()" [disabled]="disabled()||formDisabled()" (focus)="begin()" (input)="filter($event)" (blur)="touch()" placeholder="Search or select" [attr.aria-required]="required()"/>
   <mat-icon matIconSuffix>search</mat-icon>
   <mat-autocomplete #optionsPanel="matAutocomplete" [displayWith]="formatOption" [requireSelection]="true" (optionSelected)="choose($event.option.value.value)" (closed)="end()">
     @for(o of filtered();track $index){
       <mat-option [value]="o" [disabled]="!!o.disabled"><span class="option-label">{{o.label}}</span></mat-option>
     }@empty{<mat-option disabled>No matching options</mat-option>}
   </mat-autocomplete>
   @if(hint() || (showSelectionHint() && selectedLabel())){<mat-hint>{{hint() || selectedLabel()}}</mat-hint>}
 </mat-form-field>`
})
export class SearchSelectComponent implements ControlValueAccessor {
 readonly label=input.required<string>();
 readonly options=input<readonly SelectOption[]>([]);
 readonly emptyLabel=input('');
 readonly hint=input('');
 readonly showSelectionHint=input(true);
 readonly emptyValue=input<unknown>(null);
 readonly disabled=input(false);
 readonly required=input(false);
 readonly selectionChange=output<{value:unknown}>();
 readonly formDisabled=signal(false);
 readonly value=signal<unknown>(null);
 readonly query=signal('');
 readonly searching=signal(false);
 readonly all=computed<readonly SelectOption[]>(()=>this.emptyLabel()?[{value:this.emptyValue(),label:this.emptyLabel()},...this.options()]:this.options());
 readonly selectedLabel=computed(()=>this.format(this.value()));
 readonly display=computed(()=>this.searching()?this.query():this.selectedLabel());
 readonly filtered=computed(()=>{const q=this.query().trim().toLocaleLowerCase();return this.all().filter(o=>!q||o.label.toLocaleLowerCase().includes(q));});
 readonly formatOption=(v:SelectOption|null):string=>v?.label??'';
 readonly format=(v:unknown):string=>this.all().find(o=>Object.is(o.value,v))?.label??(v==null||v===''?'':String(v));
 private change:(v:unknown)=>void=()=>{};
 private touched:()=>void=()=>{};
 writeValue(v:unknown):void{this.value.set(v);this.end();}
 registerOnChange(fn:(v:unknown)=>void):void{this.change=fn;}
 registerOnTouched(fn:()=>void):void{this.touched=fn;}
 setDisabledState(v:boolean):void{this.formDisabled.set(v);}
 begin():void{this.query.set('');this.searching.set(true);}
 filter(event:Event):void{this.query.set((event.target as HTMLInputElement).value);this.searching.set(true);}
 end():void{this.searching.set(false);this.query.set('');}
 touch():void{this.touched();}
 choose(v:unknown):void{
   if(this.disabled()||this.formDisabled())return;
   this.value.set(v);this.change(v);this.selectionChange.emit({value:v});this.end();this.touched();
 }
}
