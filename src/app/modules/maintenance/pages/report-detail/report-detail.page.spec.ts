import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { SessionService } from '@app/core/auth/session.service';
import { ReportJobEvents } from '@app/core/data/report-job-events.service';
import { UiService } from '@app/shared/services/ui.service';
import { ReportDetailPage } from './report-detail.page';

const DETAIL = {
  report: {
    Id: 'r1', ReportNo: 'RPT-1', Status: 'PENDING_REVIEW', AgentStatus: 'COMPLETED', ScopeDecision: 'Facility Issue',
    AiCategory: 'Electrical', AiRecommendedUrgency: 'High', screening: { title: 't', message: 'm' }, canCancel: false,
  },
  images: [],
  maintenanceRequest: { Id: 'mr1', Status: 'DRAFT', EffectiveCategory: 'Electrical', EffectiveUrgency: 'High', ScopeOfWork: 'Fix it' },
  maintenanceReview: null,
  procurementHandoff: null,
  workOrder: null,
  duplicateCandidates: [{ Id: 'd', CandidateReportId: 'r0' }],
  statusHistory: [],
};

/** The page, not the API, decides which review fields are sent; these are the rules from seefix-api maintenance.js. */
describe('ReportDetailPage review decision', () => {
  let http: HttpTestingController;
  let toasts: string[];
  let fixture: ComponentFixture<ReportDetailPage>;

  async function setup(detail: Omit<typeof DETAIL, "maintenanceRequest"> & { maintenanceRequest: typeof DETAIL.maintenanceRequest | null; maintenanceRequestDraftJob?: object | null } = DETAIL, jobs: object[] = []) {
    toasts = [];
    TestBed.configureTestingModule({
      imports: [ReportDetailPage],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: UiService, useValue: { confirm: async () => true, toast: (m: string) => toasts.push(m), error: () => undefined } },
      ],
    });
    TestBed.inject(SessionService).user.set({ id: 's', role: 'MAINTENANCE_STAFF' } as never);
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(ReportDetailPage);
    fixture.componentRef.setInput('id', 'r1');
    fixture.detectChanges();
    http.expectOne('/api/reference/categories').flush({ items: [{ code: 'E', name: 'Electrical' }, { code: 'P', name: 'Plumbing' }] });
    http.expectOne('/api/reports/r1').flush(detail);
    http.expectOne((req) => req.url === '/api/assistant/reassessments' && req.params.get('reportId') === 'r1')
      .flush({ reportId: 'r1', jobs, assessments: [] });
    await fixture.whenStable();
    fixture.detectChanges(); // runs the effect that pre-fills the form from the AI draft
    return fixture.componentInstance;
  }

  async function submitAndCapture(page: ReportDetailPage) {
    const done = page.submitReview();
    await new Promise((r) => setTimeout(r));
    const req = http.expectOne('/api/maintenance/reports/r1/review');
    req.flush({ nextStep: { type: 'NONE', automatic: false } });
    await new Promise((r) => setTimeout(r));
    http.expectOne('/api/reports/r1').flush(DETAIL); // always re-reads server state after a write
    await done;
    return req.request.body;
  }

  it('INTERNAL without changes sends the AI category/urgency and no override or draft edits', async () => {
    const page = await setup();
    page.form.patchValue({ decision: 'INTERNAL' });
    expect(await submitAndCapture(page)).toEqual({ decision: 'INTERNAL', notes: undefined, finalCategory: 'Electrical', finalUrgency: 'High' });
  });

  it('requires an override reason when category or urgency changes, then sends only edited draft fields', async () => {
    const page = await setup();
    page.form.patchValue({ decision: 'PROCUREMENT', finalUrgency: 'Critical', scopeOfWork: 'Replace panel' });
    await page.submitReview();
    expect(toasts.at(-1)).toContain('reason');
    http.expectNone('/api/maintenance/reports/r1/review');

    page.form.patchValue({ overrideReason: 'Exposed live wires' });
    expect(await submitAndCapture(page)).toEqual({
      decision: 'PROCUREMENT', notes: undefined, finalCategory: 'Electrical', finalUrgency: 'Critical',
      overrideReason: 'Exposed live wires', scopeOfWork: 'Replace panel',
    });
  });

  it('DUPLICATE needs a reason and the original report id', async () => {
    const page = await setup();
    page.form.patchValue({ decision: 'DUPLICATE', decisionReason: 'Same leak' });
    await page.submitReview();
    expect(toasts.at(-1)).toContain('original report');
    page.form.patchValue({ duplicateReportId: 'r0' });
    expect(await submitAndCapture(page)).toEqual({ decision: 'DUPLICATE', notes: undefined, decisionReason: 'Same leak', duplicateReportId: 'r0' });
  });

  it('automatically refreshes the initial missing draft even without a draft job row', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const page = await setup({ ...DETAIL, maintenanceRequest: null, maintenanceRequestDraftJob: null });
      expect(page.awaitingInitialDraft()).toBe(true);
      expect(page.canRoute()).toBe(false);
      expect(fixture.nativeElement.textContent).toContain('Waiting for the initial Maintenance Request draft');
      page.form.patchValue({ decision: 'NO_ACTION', notes: 'Reviewer note' });

      vi.advanceTimersByTime(3000);
      http.expectOne('/api/reports/r1').flush(DETAIL);
      await fixture.whenStable();
      fixture.detectChanges();
      expect(page.awaitingInitialDraft()).toBe(false);
      expect(page.canRoute()).toBe(true);
      expect(page.form.value.scopeOfWork).toBe('Fix it');
      expect(page.form.value.notes).toBe('Reviewer note');
      expect(page.form.value.decision).toBe('NO_ACTION');
      // The first draft is ready: no further report-detail polling.
      vi.advanceTimersByTime(3000);
      http.expectNone('/api/reports/r1');
      http.match((req) => req.url === '/api/assistant/reassessments').forEach(r => r.flush({ jobs: [], assessments: [] }));
    } finally {
      fixture?.destroy();
      vi.useRealTimers();
    }
  });

  it('refreshes a processing assessment, then continues waiting for its initial draft', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const page = await setup({ ...DETAIL, report: { ...DETAIL.report, Status: 'SUBMITTED', AgentStatus: 'PROCESSING' }, maintenanceRequest: null });
      expect(page.assessmentPending()).toBe(true);
      vi.advanceTimersByTime(3000);
      http.expectOne('/api/reports/r1').flush({ ...DETAIL, maintenanceRequest: null });
      await fixture.whenStable();
      fixture.detectChanges();
      expect(page.canReview()).toBe(true);
      expect(page.awaitingInitialDraft()).toBe(true);
      expect(page.canRoute()).toBe(false);

      vi.advanceTimersByTime(3000);
      http.match((req) => req.url === '/api/assistant/reassessments').forEach(r => r.flush({ jobs: [], assessments: [] }));
      http.expectOne('/api/reports/r1').flush(DETAIL);
      await fixture.whenStable();
      fixture.detectChanges();
      expect(page.canRoute()).toBe(true);
    } finally {
      fixture?.destroy();
      vi.useRealTimers();
    }
  });

  it('does not poll for a known failed draft job', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const page = await setup({ ...DETAIL, maintenanceRequest: null, maintenanceRequestDraftJob: { Id: 'j1', Status: 'FAILED' } });
      expect(page.awaitingInitialDraft()).toBe(false);
      expect(page.canRegenerate()).toBe(true);
      expect(page.canRoute()).toBe(false);
      vi.advanceTimersByTime(3000);
      http.expectNone('/api/reports/r1');
    } finally {
      fixture?.destroy();
      vi.useRealTimers();
    }
  });

  it('does not wait for a draft after a non-facility assessment', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const page = await setup({ ...DETAIL, report: { ...DETAIL.report, ScopeDecision: 'No Visible Maintenance Issue' }, maintenanceRequest: null });
      expect(page.awaitingInitialDraft()).toBe(false);
      expect(page.canRoute()).toBe(false);
      vi.advanceTimersByTime(3000);
      http.expectNone('/api/reports/r1');
    } finally {
      fixture?.destroy();
      vi.useRealTimers();
    }
  });

  it('stops waiting for an untracked initial draft after the bounded window and allows manual retry', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    try {
      const page = await setup({ ...DETAIL, maintenanceRequest: null });
      vi.setSystemTime(Date.now() + 5 * 60_000);
      vi.advanceTimersByTime(3000);
      fixture.detectChanges();
      expect(page.initialDraftWaitExpired()).toBe(true);
      expect(page.canRegenerate()).toBe(true);
      expect(fixture.nativeElement.textContent).toContain('initial AI draft is still unavailable');
      http.expectNone('/api/reports/r1');

      const refresh = page.refreshReport();
      http.expectOne('/api/reports/r1').flush({ ...DETAIL, maintenanceRequest: null });
      await refresh;
      fixture.detectChanges();
      expect(page.initialDraftWaitExpired()).toBe(false);
      vi.advanceTimersByTime(3000);
      http.match((req) => req.url === '/api/assistant/reassessments').forEach(r => r.flush({ jobs: [], assessments: [] }));
      http.expectOne('/api/reports/r1').flush(DETAIL);
      await fixture.whenStable();
      fixture.detectChanges();
      expect(page.canRoute()).toBe(true);
    } finally {
      fixture?.destroy();
      vi.useRealTimers();
    }
  });

  it('accepts a queued draft job and reloads instead of waiting for AI generation', async () => {
    const page = await setup();
    const done = page.regenerate();
    await new Promise((r) => setTimeout(r));
    http.expectOne('/api/maintenance/reports/r1/maintenance-request/regenerate').flush(
      { job: { id: 'j1', status: 'PENDING' } },
      { status: 202, statusText: 'Accepted' },
    );
    await new Promise((r) => setTimeout(r));
    http.expectOne('/api/reports/r1').flush({
      ...DETAIL,
      maintenanceRequestDraftJob: { Id: 'j1', Status: 'PENDING', CreatedAt: new Date().toISOString(), FinishedAt: null },
    });
    await done;
    expect(toasts.at(-1)).toContain('queued');
  });

  it('locks every review decision when a draft job is active after page load', async () => {
    const page = await setup({
      ...DETAIL,
      maintenanceRequestDraftJob: { Id: 'j1', Status: 'PROCESSING', CreatedAt: new Date().toISOString(), FinishedAt: null },
    });
    expect(page.reportLocked()).toBe(true);
    expect(fixture.nativeElement.querySelector('.report-content').hasAttribute('inert')).toBe(true);
    expect(fixture.nativeElement.querySelector('.report-processing')?.textContent).toContain('Maintenance Request draft');
    page.form.patchValue({ decision: 'NO_ACTION', decisionReason: 'test' });
    await page.submitReview();
    http.expectNone('/api/maintenance/reports/r1/review');
    expect(toasts.at(-1)).toContain('paused');
  });

  it('locks review during a queued reassessment and unlocks when status completes', async () => {
    const page = await setup(DETAIL, [{ id: 'a1', status: 'PENDING' }]);
    expect(page.reportLocked()).toBe(true);
    expect(fixture.nativeElement.querySelector('.report-processing')?.textContent).toContain('New AI assessment');
    page.form.patchValue({ decision: 'DUPLICATE', decisionReason: 'test', duplicateReportId: 'r0' });
    await page.submitReview();
    http.expectNone('/api/maintenance/reports/r1/review');

    const status = page.refreshReassessmentStatus();
    http.expectOne((req) => req.url === '/api/assistant/reassessments' && req.params.get('reportId') === 'r1')
      .flush({ reportId: 'r1', jobs: [{ id: 'a1', status: 'COMPLETED' }], assessments: [] });
    await new Promise((r) => setTimeout(r));
    expect(page.reportLocked()).toBe(true);
    http.expectOne('/api/reports/r1').flush(DETAIL);
    await status;
    fixture.detectChanges();
    expect(page.reportLocked()).toBe(false);
  });

  it('locks immediately when the assistant queues a reassessment in the same tab', async () => {
    const page = await setup();
    TestBed.inject(ReportJobEvents).notify('r1', true);
    fixture.detectChanges();
    expect(page.reportLocked()).toBe(true);
    expect(fixture.nativeElement.querySelector('.report-content').hasAttribute('inert')).toBe(true);
    http.expectOne((req) => req.url === '/api/assistant/reassessments' && req.params.get('reportId') === 'r1')
      .flush({ reportId: 'r1', jobs: [{ id: 'a1', status: 'PENDING' }], assessments: [] });
    await fixture.whenStable();
    expect(page.reportLocked()).toBe(true);
  });
});

describe('ReportDetailPage map location', () => {
  async function render(role: string) {
    TestBed.configureTestingModule({
      imports: [ReportDetailPage],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    TestBed.inject(SessionService).user.set({ id: 'u', role } as never);
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(ReportDetailPage);
    fixture.componentRef.setInput('id', 'r1');
    fixture.detectChanges();
    http.match('/api/reference/categories').forEach((r) => r.flush({ items: [] }));
    http.expectOne('/api/reports/r1').flush(DETAIL);
    if (role === 'MAINTENANCE_SUPERVISOR') {
      http.expectOne((req) => req.url === '/api/assistant/reassessments' && req.params.get('reportId') === 'r1')
        .flush({ reportId: 'r1', jobs: [], assessments: [] });
    }
    await fixture.whenStable();
    fixture.detectChanges();
    return { http, el: fixture.nativeElement as HTMLElement };
  }

  it('shows the report on its own map for campus-map roles', async () => {
    const { http, el } = await render('MAINTENANCE_SUPERVISOR');
    expect(el.querySelector('app-report-location')).not.toBeNull();
    http.expectOne('/api/map/reports/r1');
  });

  it('does not show it (or call the map API) for Procurement', async () => {
    const { http, el } = await render('PROCUREMENT');
    expect(el.querySelector('app-report-location')).toBeNull();
    http.expectNone('/api/map/reports/r1');
  });
});
