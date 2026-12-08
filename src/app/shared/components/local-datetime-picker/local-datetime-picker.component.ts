import { Component, computed, input, model } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { provideNativeDateAdapter } from '@angular/material/core';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatTimepickerModule } from '@angular/material/timepicker';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';

const pad = (n: number) => String(n).padStart(2, '0');

/** Preserve the existing local datetime string contract. Neither date nor time
 * is silently defaulted: both selections are required before the value is valid. */
@Component({
  selector: 'app-local-datetime-picker',
  imports: [FormsModule, MatDatepickerModule, MatTimepickerModule, MatFormFieldModule, MatInputModule],
  providers: [provideNativeDateAdapter()],
  styles: [`:host{display:block;min-width:0}.pair{display:grid;grid-template-columns:repeat(auto-fit,minmax(135px,1fr));gap:8px}mat-form-field{width:100%;min-width:0}`],
  template: `
    <div class="pair">
      <mat-form-field>
        <mat-label>{{ label() }} date</mat-label>
        <input matInput [matDatepicker]="calendar" [ngModel]="dateValue()" (ngModelChange)="setDate($event)" [disabled]="disabled()" readonly (click)="calendar.open()" />
        <mat-datepicker-toggle matIconSuffix [for]="calendar" />
        <mat-datepicker #calendar />
      </mat-form-field>
      <mat-form-field>
        <mat-label>{{ label() }} time</mat-label>
        <input matInput [matTimepicker]="clock" [ngModel]="timeValue()" (ngModelChange)="setTime($event)" [disabled]="disabled()" />
        <mat-timepicker-toggle matIconSuffix [for]="clock" />
        <mat-timepicker #clock interval="15m" />
      </mat-form-field>
    </div>`
})
export class LocalDatetimePickerComponent {
  readonly label = input.required<string>();
  readonly disabled = input(false);
  readonly value = model('');
  private readonly parts = computed(() => this.value().split('T'));
  readonly dateValue = computed(() => {
    const date = this.parts()[0];
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
    const d = new Date(date + 'T00:00:00');
    return Number.isFinite(d.getTime()) ? d : null;
  });
  readonly timeValue = computed(() => {
    const time = this.parts()[1] ?? '';
    if (!/^\d{2}:\d{2}$/.test(time)) return null;
    const d = new Date('2000-01-01T' + time + ':00');
    return Number.isFinite(d.getTime()) ? d : null;
  });
  setDate(d: Date | null): void {
    const date = d && Number.isFinite(d.getTime()) ? d.getFullYear() + '-' + pad(d.getMonth()+1) + '-' + pad(d.getDate()) : '';
    this.combine(date, this.parts()[1] ?? '');
  }
  setTime(d: Date | null): void {
    const time = d && Number.isFinite(d.getTime()) ? pad(d.getHours()) + ':' + pad(d.getMinutes()) : '';
    this.combine(this.parts()[0] ?? '', time);
  }
  private combine(date: string, time: string): void { this.value.set(date || time ? date + 'T' + time : ''); }
}
