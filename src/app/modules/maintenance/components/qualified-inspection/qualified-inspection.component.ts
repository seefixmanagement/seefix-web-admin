import { DatePipe } from '@angular/common';
import { Component, effect, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { firstValueFrom } from 'rxjs';
import { ApiService } from '@app/core/http/api.service';
import { SessionService } from '@app/core/auth/session.service';
import { UiService } from '@app/shared/services/ui.service';

interface Inspection {
  Id: string; Status: 'ASSIGNED' | 'SUBMITTED' | 'CANCELLED';
  AssignedUserId: string; InspectorName: string; CurrentRevision: boolean;
  ReportStatus: string; PlannedStartAt: string; PlannedEndAt: string;
  RequiredSkills: { category: string; SkillName: string; level: number }[];
  Findings: string | null; AccessReference: string | null;
}

@Component({
  selector: 'app-qualified-inspection',
  imports: [DatePipe, FormsModule, MatButtonModule],
  template: `
    <section style="border:1px solid var(--mat-sys-outline-variant, #ddd);padding:16px;border-radius:12px;margin:12px 0">
      <h2>Qualified inspection</h2>
      <p>Inspection only. No repair, hazardous entry, safety certification or report resolution is authorized.</p>
      <button mat-stroked-button (click)="refresh()" [disabled]="busy()">Refresh inspection</button>
      @if (error()) { <p role="alert">Inspection status unavailable. Refresh to retry.</p> }
      @if (inspection(); as i) {
        <p><strong>{{ i.Status }}</strong> · {{ i.InspectorName }}</p>
        <p>Scheduled: {{ i.PlannedStartAt | date:'medium' }} – {{ i.PlannedEndAt | date:'shortTime' }}</p>
        <ul>@for (s of i.RequiredSkills; track s.category) { <li>{{ s.SkillName }} (level {{ s.level }})</li> }</ul>
        @if (!i.CurrentRevision) { <p role="alert">Report or draft changed. Do not proceed with this assignment; contact a supervisor.</p> }
        @if (i.Findings) { <p><strong>Recorded findings / reason:</strong> {{ i.Findings }}</p> }
        @if (i.AccessReference) { <p>Access authorization reference: {{ i.AccessReference }}</p> }
        @if (i.Status === 'ASSIGNED' && i.CurrentRevision && i.ReportStatus === 'PENDING_REVIEW' && session.user()?.id === i.AssignedUserId) {
          <p>Confirm actual authorization and safe access independently before visiting. Submit observations only; stop if conditions are hazardous.</p>
          <label>Inspection findings <textarea [(ngModel)]="findings" maxlength="4000" rows="4" style="display:block;width:100%"></textarea></label>
          <label>Independent access and authorization reference <input [(ngModel)]="access" maxlength="500" style="display:block;width:100%"></label>
          <p><label><input type="checkbox" [(ngModel)]="confirmed"> I verified safe access and authorization before inspection, and performed no unauthorized repair or certification.</label></p>
          <button mat-flat-button (click)="finish('submit')" [disabled]="busy() || !confirmed || findings.trim().length < 3 || access.trim().length < 3">Submit inspection findings</button>
        }
        @if (i.Status === 'ASSIGNED' && session.has('ADMIN','MAINTENANCE_SUPERVISOR')) {
          <p><label>Cancellation reason <input [(ngModel)]="reason" maxlength="2000" style="display:block;width:100%"></label></p>
          <button mat-stroked-button (click)="finish('cancel')" [disabled]="busy() || reason.trim().length < 3">Cancel inspection assignment</button>
        }
        @if (i.Status === 'SUBMITTED') { <p>Findings recorded. Maintenance review and repair authorization remain separate.</p> }
      } @else if (!error()) { <p>No qualified inspection assignment recorded.</p> }
    </section>`
})
export class QualifiedInspectionComponent {
  private readonly api = inject(ApiService);
  private readonly ui = inject(UiService);
  readonly session = inject(SessionService);
  readonly reportId = input.required<string>();
  readonly inspection = signal<Inspection | null>(null);
  readonly busy = signal(false);
  readonly error = signal(false);
  findings = ''; access = ''; reason = ''; confirmed = false;
  private run = 0;
  constructor() { effect(() => { const id = this.reportId(); this.inspection.set(null); this.findings=''; this.access=''; this.reason=''; this.confirmed=false; void this.refresh(id); }); }
  async refresh(id = this.reportId()): Promise<void> {
    const run = ++this.run;
    this.busy.set(true); this.error.set(false);
    try {
      const result = await firstValueFrom(this.api.get<{inspection: Inspection | null}>(`/api/automation/decisions/reports/${id}/inspection`));
      if (run === this.run && id === this.reportId()) this.inspection.set(result.inspection);
    } catch { if (run === this.run) { this.error.set(true); this.inspection.set(null); } }
    finally { if (run === this.run) this.busy.set(false); }
  }
  async finish(action: 'submit' | 'cancel'): Promise<void> {
    const i = this.inspection(), id = this.reportId();
    if (!i || this.busy()) return;
    const ok = await this.ui.confirm({title: action === 'submit' ? 'Submit inspection findings?' : 'Cancel inspection assignment?', message: 'This does not approve repair or resolve the report.', confirm: action === 'submit' ? 'Submit' : 'Cancel assignment'});
    if (!ok || id !== this.reportId() || this.inspection()?.Id !== i.Id) return;
    this.busy.set(true);
    try {
      await firstValueFrom(this.api.post(`/api/automation/decisions/reports/${id}/inspection`, {inspectionId:i.Id,action,findings:action === 'submit' ? this.findings : this.reason,accessReference:this.access,confirmInspectionOnly:this.confirmed}));
      this.findings=''; this.access=''; this.reason=''; this.confirmed=false;
      await this.refresh(id);
    } catch (e) { this.ui.error(e); } finally { this.busy.set(false); }
  }
}
