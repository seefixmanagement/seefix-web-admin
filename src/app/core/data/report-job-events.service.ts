import { Injectable, signal } from '@angular/core';

/** Lets the report page react immediately when the assistant queues or cancels a reassessment. */
@Injectable({ providedIn: 'root' })
export class ReportJobEvents {
  readonly changed = signal<{ reportId: string; active: boolean } | null>(null);

  notify(reportId: string, active: boolean): void {
    this.changed.set({ reportId, active });
  }
}
