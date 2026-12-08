import { SearchSelectComponent, SelectOptionsPipe } from '@app/shared/components/search-select/search-select.component';
import { QualifiedInspectionComponent } from '../../components/qualified-inspection/qualified-inspection.component';
import { MaintenanceDecisionComponent } from '@app/shared/components/maintenance-decision/maintenance-decision.component';
import { DatePipe } from '@angular/common';
import { Component, DestroyRef, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatRadioModule } from '@angular/material/radio';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { Observable, firstValueFrom } from 'rxjs';
import { SessionService } from '@app/core/auth/session.service';
import { ReportJobEvents } from '@app/core/data/report-job-events.service';
import { toAppError } from '@app/core/http/app-error';
import { MAINTENANCE, WORK_ROLES } from '@app/core/models/user.model';
import { load } from '@app/core/utils/load';
import { SHARED_IMPORTS } from '@app/shared/shared.imports';
import { ReportLocationComponent } from '@app/modules/campus/components/report-location/report-location.component';
import { humanize } from '@app/shared/pipes/humanize.pipe';
import { UiService } from '@app/shared/services/ui.service';
import { AssistantApi } from '@app/layout/assistant/assistant.api';
import { ReassessmentJob } from '@app/layout/assistant/assistant.model';
import { CategoryRef, Decision, URGENCIES } from '../../maintenance.models';
import { MaintenanceService } from '../../maintenance.service';

const REPORT_POLL_MS = 3000;
const INITIAL_DRAFT_WAIT_MS = 5 * 60_000;

const RISKS: [string, string][] = [
  ['RiskImmediateDanger', 'Immediate danger'],
  ['RiskElectricalExposure', 'Electrical exposure'],
  ['RiskFireOrSmokeIndicator', 'Fire or smoke'],
  ['RiskStructuralInstabilityIndicator', 'Structural instability'],
  ['RiskActiveFlooding', 'Active flooding'],
  ['RiskBlockedAccessOrExit', 'Blocked access/exit'],
  ['RiskPublicAccessExposure', 'Public exposure'],
];

/** Draft fields a reviewer may edit; only changed ones are sent. */
const DRAFT_FIELDS = [
  ['requiredService', 'RequiredService', 'Required service'],
  ['requiredCapability', 'RequiredCapability', 'Required capability'],
  ['scopeOfWork', 'ScopeOfWork', 'Scope of work'],
  ['safetyRequirements', 'SafetyRequirements', 'Safety requirements'],
] as const;

@Component({
  selector: 'app-report-detail-page',
  imports: [SearchSelectComponent, SelectOptionsPipe, MaintenanceDecisionComponent, QualifiedInspectionComponent,
    DatePipe, RouterLink, ReactiveFormsModule, MatButtonModule, MatFormFieldModule, MatIconModule, MatInputModule,
    MatRadioModule, MatSelectModule, MatProgressBarModule, ReportLocationComponent, ...SHARED_IMPORTS,
  ],
  templateUrl: './report-detail.page.html',
  styleUrl: './report-detail.page.scss',
})
export class ReportDetailPage {
  private readonly maintenance = inject(MaintenanceService);
  private readonly ui = inject(UiService);
  private readonly assistant = inject(AssistantApi);
  private readonly reportJobs = inject(ReportJobEvents);
  private readonly destroyRef = inject(DestroyRef);
  private draftPollTimer: ReturnType<typeof setTimeout> | null = null;
  private reportPollId: string | null = null;
  private reportPollInFlight = false;
  private initialDraftWaitStartedAt: number | null = null;
  readonly initialDraftWaitExpired = signal(false);
  private reassessmentPollTimer: ReturnType<typeof setTimeout> | null = null;
  private reassessmentRun = 0;
  private needsReportRefresh = false;
  private destroyed = false;
  readonly session = inject(SessionService);
  readonly id = input.required<string>();

  readonly data = load(() => this.maintenance.report(this.id()));
  readonly categories = signal<CategoryRef[]>([]);
  /** Set when GET /api/reference/categories is unavailable (requires seefix-api web-admin support). */
  readonly categoriesError = signal<string | null>(null);
  readonly busy = signal(false);
  readonly urgencies = URGENCIES;
  readonly draftFields = DRAFT_FIELDS;

  readonly r = computed(() => this.data.value()?.report ?? null);
  readonly mr = computed(() => this.data.value()?.maintenanceRequest ?? null);
  readonly draftJob = computed(() => this.data.value()?.maintenanceRequestDraftJob ?? null);
  readonly draftJobActive = computed(() => ['PENDING', 'PROCESSING'].includes(this.draftJob()?.Status ?? ''));
  readonly reassessmentJob = signal<ReassessmentJob | null>(null);
  readonly reassessmentCheck = signal<'checking' | 'ready' | 'error'>('checking');
  readonly reassessmentError = signal<string | null>(null);
  private readonly reassessmentOptimistic = signal(false);
  readonly reassessmentActive = computed(() => this.reassessmentOptimistic()
    || ['PENDING', 'PROCESSING'].includes(this.reassessmentJob()?.status ?? ''));
  readonly isStaff = computed(() => this.session.has(...MAINTENANCE));
  /** Campus map roles (the map API refuses Procurement and Reporters). */
  readonly showsMap = computed(() => this.session.has(...WORK_ROLES));
  readonly risks = computed(() => RISKS.filter(([k]) => this.r()?.[k]).map(([, label]) => label));
  readonly photos = computed(() => this.data.value()?.images.map((i) => i.secureUrl) ?? []);
  readonly facility = computed(() => this.r()?.['ScopeDecision'] === 'Facility Issue');
  readonly reportLocked = computed(() => this.isStaff() && (
    this.busy() || this.draftJobActive() || this.reassessmentActive() || this.reassessmentCheck() !== 'ready'
  ));
  /** Server checks everything again; this only decides whether to show the form. */
  readonly canReview = computed(
    () => this.isStaff() && this.r()?.['Status'] === 'PENDING_REVIEW' && this.r()?.['AgentStatus'] === 'COMPLETED',
  );
  /**
   * The initial report worker saves assessment completion before generating the
   * first draft inline. Unlike explicit regeneration, it has no draft-job row.
   */
  readonly awaitingInitialDraft = computed(() =>
    this.canReview() && this.facility() && !this.mr()
      && !this.draftJobActive()
      && !['FAILED', 'SUPERSEDED'].includes(this.draftJob()?.Status ?? ''),
  );
  readonly assessmentPending = computed(() =>
    this.isStaff() && this.r()?.['Status'] === 'SUBMITTED'
      && ['PENDING', 'PROCESSING'].includes(this.r()?.['AgentStatus'] ?? ''),
  );
  private readonly shouldPollReport = computed(() =>
    this.r()?.['Id'] === this.id() && (
      this.draftJobActive() || this.assessmentPending()
      || (this.awaitingInitialDraft() && !this.initialDraftWaitExpired())
    ),
  );
  readonly canRoute = computed(() => this.facility() && !this.reportLocked() && this.mr()?.['Status'] === 'DRAFT');
  readonly canRegenerate = computed(
    () => this.isStaff() && this.facility() && this.r()?.['Status'] === 'PENDING_REVIEW'
      && this.r()?.['AgentStatus'] === 'COMPLETED' && !this.reportLocked()
      && (!this.mr() || this.mr()?.['Status'] === 'DRAFT'),
  );

  readonly form = inject(FormBuilder).group({
    decision: ['' as Decision | '', Validators.required],
    finalCategory: [''],
    finalUrgency: [''],
    overrideReason: [''],
    decisionReason: [''],
    duplicateReportId: [''],
    notes: [''],
    requiredService: [''],
    requiredCapability: [''],
    scopeOfWork: [''],
    safetyRequirements: [''],
  });
  readonly decision = signal<Decision | ''>('');

  constructor() {
    effect(() => {
      const reportId = this.id();
      const staff = this.isStaff();
      untracked(() => this.startReassessmentStatus(reportId, staff));
    });
    effect(() => {
      const event = this.reportJobs.changed();
      if (event?.reportId === this.id() && this.isStaff()) {
        untracked(() => {
          this.reassessmentOptimistic.set(event.active);
          void this.refreshReassessmentStatus(event.reportId);
        });
      }
    });
    effect(() => {
      const reportId = this.id();
      const waiting = this.r()?.['Id'] === reportId && this.awaitingInitialDraft();
      const shouldPoll = this.shouldPollReport();
      untracked(() => {
        if (this.reportPollId !== reportId) {
          this.stopDraftPoll();
          this.reportPollId = reportId;
          this.initialDraftWaitStartedAt = null;
          this.initialDraftWaitExpired.set(false);
        }
        if (!waiting) {
          this.initialDraftWaitStartedAt = null;
          this.initialDraftWaitExpired.set(false);
        } else if (this.initialDraftWaitStartedAt === null) {
          this.initialDraftWaitStartedAt = Date.now();
        }
        if (shouldPoll || this.shouldPollReport()) this.scheduleDraftPoll();
        else this.stopDraftPoll();
      });
    });
    this.destroyRef.onDestroy(() => {
      this.destroyed = true;
      this.stopDraftPoll();
      if (this.reassessmentPollTimer) clearTimeout(this.reassessmentPollTimer);
      this.reassessmentRun++;
    });
    this.form.controls.decision.valueChanges.subscribe((d) => this.decision.set(d ?? ''));
    // Prefill from the Agent draft each time the report (re)loads.
    effect(() => {
      const r = this.r();
      if (!r) return;
      const mr = this.mr();
      this.form.patchValue({
        finalCategory: mr?.['EffectiveCategory'] ?? r['AiCategory'] ?? '',
        finalUrgency: mr?.['EffectiveUrgency'] ?? r['AiRecommendedUrgency'] ?? '',
        ...Object.fromEntries(DRAFT_FIELDS.map(([k, col]) => [k, mr?.[col] ?? ''])),
      });
    });
    firstValueFrom(this.maintenance.categories()).then(
      (r) => this.categories.set(r.items),
      () => this.categoriesError.set('Category list unavailable; only the AI category can be kept.'),
    );
  }

  private startReassessmentStatus(reportId: string, staff: boolean): void {
    this.reassessmentRun++;
    if (this.reassessmentPollTimer) clearTimeout(this.reassessmentPollTimer);
    this.reassessmentPollTimer = null;
    this.reassessmentJob.set(null);
    this.reassessmentOptimistic.set(false);
    this.needsReportRefresh = false;
    this.reassessmentError.set(null);
    this.reassessmentCheck.set(staff ? 'checking' : 'ready');
    if (staff) void this.refreshReassessmentStatus(reportId);
  }

  async refreshReassessmentStatus(reportId = this.id()): Promise<void> {
    if (this.destroyed || !this.isStaff()) return;
    const run = ++this.reassessmentRun;
    if (this.reassessmentPollTimer) clearTimeout(this.reassessmentPollTimer);
    this.reassessmentPollTimer = null;
    try {
      const history = await this.assistant.reassessments(reportId);
      if (run !== this.reassessmentRun || reportId !== this.id()) return;
      const wasActive = this.reassessmentActive();
      this.reassessmentJob.set(history.jobs.find((job) => ['PENDING', 'PROCESSING'].includes(job.status)) ?? null);
      this.reassessmentOptimistic.set(false);
      this.reassessmentError.set(null);
      if (wasActive && !this.reassessmentActive()) this.needsReportRefresh = true;
      if (this.needsReportRefresh) {
        this.reassessmentCheck.set('checking');
        await this.data.reload();
        if (run !== this.reassessmentRun || reportId !== this.id()) return;
        if (this.data.error()) throw new Error(`Could not refresh report: ${this.data.error()}`);
        this.needsReportRefresh = false;
      }
      this.reassessmentCheck.set('ready');
    } catch (error) {
      if (run !== this.reassessmentRun || reportId !== this.id()) return;
      this.reassessmentError.set(toAppError(error).message);
      this.reassessmentCheck.set('error');
    } finally {
      if (run === this.reassessmentRun && !this.destroyed && reportId === this.id()) {
        this.reassessmentPollTimer = setTimeout(() => void this.refreshReassessmentStatus(reportId), 5000);
      }
    }
  }

  private stopDraftPoll(): void {
    if (this.draftPollTimer !== null) clearTimeout(this.draftPollTimer);
    this.draftPollTimer = null;
  }

  private scheduleDraftPoll(): void {
    if (this.destroyed || this.draftPollTimer !== null || this.reportPollInFlight || !this.shouldPollReport()) return;
    const reportId = this.id();
    this.draftPollTimer = setTimeout(async () => {
      this.draftPollTimer = null;
      if (this.destroyed || reportId !== this.id() || !this.shouldPollReport()) return;
      if (this.awaitingInitialDraft() && this.initialDraftWaitStartedAt !== null
        && Date.now() - this.initialDraftWaitStartedAt >= INITIAL_DRAFT_WAIT_MS) {
        // No job record means we cannot distinguish a slow first draft from a
        // failed generation. Stop the hot poll; keep the explicit retry usable.
        this.initialDraftWaitExpired.set(true);
        return;
      }
      // Do not compete with a manual refresh or a report write/reload.
      if (!this.data.loading() && !this.busy()) {
        this.reportPollInFlight = true;
        try {
          await this.data.reload();
        } finally {
          this.reportPollInFlight = false;
        }
      }
      // load() retains the last value on transient errors. Stop once the
      // draft arrives, the report leaves review, or the page is destroyed.
      this.scheduleDraftPoll();
    }, REPORT_POLL_MS);
  }

  refreshReport(): Promise<void> {
    if (this.awaitingInitialDraft()) {
      this.initialDraftWaitStartedAt = Date.now();
      this.initialDraftWaitExpired.set(false);
    }
    return this.data.reload();
  }

  overridden(): boolean {
    const r = this.r();
    const v = this.form.value;
    return !!r && (v.finalCategory !== r['AiCategory'] || v.finalUrgency !== r['AiRecommendedUrgency']);
  }

  async regenerate(): Promise<void> {
    if (this.reportLocked()) return;
    const ok = await this.ui.confirm({
      title: 'Regenerate AI draft?',
      message: 'The Agent will rebuild the Maintenance Request DRAFT from the assessment. This is advisory; nothing is approved.',
      confirm: 'Regenerate',
    });
    if (!ok) return;
    if (this.reportLocked()) return;
    await this.run(() => this.maintenance.regenerateDraft(this.id()), 'AI draft job queued. The page will update when it finishes.');
  }

  async submitReview(): Promise<void> {
    if (this.reportLocked()) return this.ui.toast('Report controls are paused while AI work is running or status is being checked.');
    const v = this.form.getRawValue();
    const decision = v.decision as Decision;
    const err = this.validate(decision);
    if (err) return this.ui.toast(err);

    const body: Record<string, unknown> = { decision, notes: v.notes || undefined };
    if (decision === 'INTERNAL' || decision === 'PROCUREMENT') {
      body['finalCategory'] = v.finalCategory;
      body['finalUrgency'] = v.finalUrgency;
      if (this.overridden()) body['overrideReason'] = v.overrideReason;
      for (const [k, col] of DRAFT_FIELDS) if ((v[k] ?? '') !== (this.mr()?.[col] ?? '')) body[k] = v[k] || null;
    } else {
      body['decisionReason'] = v.decisionReason;
      if (decision === 'DUPLICATE') body['duplicateReportId'] = v.duplicateReportId?.trim();
    }

    const ok = await this.ui.confirm({
      title: `Confirm decision: ${humanize(decision)}`,
      message: `${this.r()?.['ReportNo']} will be ${CONSEQUENCE[decision]}. This human decision is recorded and cannot be undone here.`,
      confirm: 'Submit decision',
      danger: decision === 'NO_ACTION' || decision === 'DUPLICATE',
    });
    if (!ok) return;
    if (this.reportLocked()) return this.ui.toast('Report controls are paused while AI work is running or status is being checked.');
    await this.run(
      () => this.maintenance.submitReview(this.id(), body),
      'Review decision recorded.',
    );
  }

  private validate(d: Decision): string | null {
    const v = this.form.getRawValue();
    if (!d) return 'Choose a decision.';
    if ((d === 'INTERNAL' || d === 'PROCUREMENT') && !this.canRoute()) return 'Routing needs a Facility Issue with an AI Maintenance Request draft.';
    if ((d === 'INTERNAL' || d === 'PROCUREMENT') && this.overridden() && !v.overrideReason?.trim())
      return 'Give a reason for changing the AI category or urgency.';
    if ((d === 'NO_ACTION' || d === 'DUPLICATE') && !v.decisionReason?.trim()) return 'A decision reason is required.';
    if (d === 'DUPLICATE' && !v.duplicateReportId?.trim()) return 'Select the original report this duplicates.';
    return null;
  }

  private async run(call: () => Observable<unknown>, done: string): Promise<void> {
    this.busy.set(true);
    try {
      await firstValueFrom(call());
      this.ui.toast(done);
      this.form.controls.decision.reset('');
    } catch (e) {
      this.ui.error(e);
    } finally {
      // Always re-read: a 409 means someone else changed the report.
      await this.data.reload();
      this.busy.set(false);
    }
  }

  yes(v: unknown): string {
    return v === true ? 'Yes' : v === false ? 'No' : '—';
  }

  scroll(): void {
    document.getElementById('review')?.scrollIntoView({ behavior: 'smooth' });
  }
}

const CONSEQUENCE: Record<Decision, string> = {
  INTERNAL: 'routed to INTERNAL maintenance and a Work Order prepared for dispatch',
  PROCUREMENT: 'handed off to Procurement',
  NO_ACTION: 'closed with no maintenance action',
  DUPLICATE: 'closed as a duplicate of the selected report',
};
