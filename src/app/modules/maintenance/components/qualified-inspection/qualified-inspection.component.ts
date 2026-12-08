import { DatePipe } from '@angular/common';
import { Component, effect, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatIconModule } from '@angular/material/icon';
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
  imports: [DatePipe, FormsModule, MatButtonModule, MatFormFieldModule, MatInputModule, MatCheckboxModule, MatIconModule],
  styles: [`:host{display:block}.inspection-card{border:1px solid var(--mat-sys-outline-variant,#ddd);padding:20px;border-radius:12px;margin:12px 0}.heading,.footer{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}.heading h2{margin:0;font-size:1.125rem}.muted{color:var(--sf-muted,#62666e)}.state{display:inline-block;padding:4px 9px;border-radius:6px;background:var(--mat-sys-surface-container-high,#eee);font-weight:600}.details{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px;margin:16px 0}.details dt{font-size:.8rem;color:var(--sf-muted,#62666e)}.details dd{margin:5px 0 0;overflow-wrap:anywhere}.footer{border-top:1px solid var(--mat-sys-outline-variant,#ddd);padding-top:12px;margin-top:16px}.form{display:grid;gap:10px}.form mat-form-field{width:100%}.danger{color:var(--mat-sys-error,#b3261e)}.findings{white-space:pre-wrap;overflow-wrap:anywhere}`],
  template: `
    <section class="inspection-card">
      <div class="heading"><h2>Qualified inspection</h2><button mat-stroked-button (click)="refresh()" [disabled]="busy()"><mat-icon>refresh</mat-icon>Refresh</button></div>
      <p class="muted">Inspection only. No repair, hazardous entry, safety certification or report resolution is authorized.</p>
      @if (error()) { <p role="alert">Inspection status unavailable. Refresh to retry.</p> }
      @if (inspection(); as i) {
        <p><span class="state">{{ !i.CurrentRevision && i.Status==='ASSIGNED' ? 'Assignment requires attention' : i.Status==='ASSIGNED' ? 'Awaiting inspection findings' : i.Status==='SUBMITTED' ? 'Findings submitted' : 'Cancelled' }}</span></p>
        <dl class="details"><div><dt>Assigned inspector</dt><dd>{{ i.InspectorName }}</dd></div><div><dt>Scheduled start</dt><dd>{{ i.PlannedStartAt | date:'medium' }}</dd></div><div><dt>Scheduled end</dt><dd>{{ i.PlannedEndAt | date:'medium' }}</dd></div></dl>
        <strong>Required qualifications</strong><ul>@for (s of i.RequiredSkills; track s.category) { <li>{{ s.SkillName }} (level {{ s.level }})</li> }</ul>
        @if(i.Status==='ASSIGNED' && i.CurrentRevision){<p class="muted">Assignment is complete. The next step is for the assigned inspector to submit findings; no routing approval is needed now.</p>}
        @if (!i.CurrentRevision) { <p role="alert">Report or draft changed. Do not proceed with this assignment; contact a supervisor.</p> }
        @if (i.Findings) { <p class="findings"><strong>{{ i.Status==='CANCELLED'?'Cancellation reason':'Recorded findings' }}:</strong> {{ i.Findings }}</p> }
        @if (i.AccessReference) { <p>Access authorization reference: {{ i.AccessReference }}</p> }
        @if (i.Status === 'ASSIGNED' && i.CurrentRevision && i.ReportStatus === 'PENDING_REVIEW' && session.user()?.id === i.AssignedUserId) {
          <p>Confirm actual authorization and safe access independently before visiting. Submit observations only; stop if conditions are hazardous.</p>
          <div class="form"><mat-form-field><mat-label>Inspection findings</mat-label><textarea matInput [(ngModel)]="findings" maxlength="4000" rows="4"></textarea></mat-form-field>
          <mat-form-field><mat-label>Access and authorization reference</mat-label><input matInput [(ngModel)]="access" maxlength="500"></mat-form-field>
          <mat-checkbox [(ngModel)]="confirmed">I verified safe access and authorization before inspection, and performed no unauthorized repair or certification.</mat-checkbox></div>
          <button mat-flat-button (click)="finish('submit')" [disabled]="busy() || !confirmed || findings.trim().length < 3 || access.trim().length < 3">Submit inspection findings</button>
        }
        @if (i.Status === 'ASSIGNED' && session.has('ADMIN','MAINTENANCE_SUPERVISOR')) {
          <div class="footer"><span class="muted">Cancel only if this assignment should not proceed.</span><button mat-stroked-button class="danger" (click)="finish('cancel')" [disabled]="busy()"><mat-icon>cancel</mat-icon>Cancel assignment</button></div>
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
  findings = ''; access = ''; confirmed = false;
  private run = 0;
  constructor() { effect(() => { const id = this.reportId(); this.inspection.set(null); this.findings=''; this.access=''; this.confirmed=false; void this.refresh(id); }); }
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
    const ok = await this.ui.confirm(action==='cancel' ? {title:'Cancel inspection assignment?',message:'The assigned inspector will be notified not to proceed. The report remains open. Enter the reason for cancellation.',confirm:'Cancel assignment',danger:true,input:{label:'Cancellation reason',required:true,minLength:3,maxLength:2000,hint:'Explain why this assignment should not proceed.'}} : {title:'Submit inspection findings?',message:'This does not approve repair or resolve the report.',confirm:'Submit'});
    if (!ok || id !== this.reportId() || this.inspection()?.Id !== i.Id || this.busy()) return;
    if(action==='cancel' && (typeof ok!=='string'||ok.trim().length<3||ok.trim().length>2000))return;
    this.busy.set(true);
    try {
      await firstValueFrom(this.api.post(`/api/automation/decisions/reports/${id}/inspection`, {inspectionId:i.Id,action,findings:action === 'submit' ? this.findings : String(ok).trim(),accessReference:this.access,confirmInspectionOnly:this.confirmed}));
      this.findings=''; this.access=''; this.confirmed=false;
      await this.refresh(id);
      this.ui.toast(action==='cancel'?'Inspection assignment cancelled.':'Inspection findings submitted.');
    } catch (e) { this.ui.error(e); } finally { this.busy.set(false); }
  }
}
