import { SearchSelectComponent, SelectOptionsPipe } from '@app/shared/components/search-select/search-select.component';
import { MaintenanceDecisionComponent } from '@app/shared/components/maintenance-decision/maintenance-decision.component';
import { DatePipe } from '@angular/common';
import { Component, OnDestroy, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatDialog } from '@angular/material/dialog';
import { MatExpansionModule } from '@angular/material/expansion';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatMenuModule } from '@angular/material/menu';
import { MatSelectModule } from '@angular/material/select';
import { Observable, firstValueFrom } from 'rxjs';
import { SessionService } from '@app/core/auth/session.service';
import { NotificationService } from '@app/core/notifications/notification.service';
import { MAINTENANCE, SUPERVISOR } from '@app/core/models/user.model';
import { load } from '@app/core/utils/load';
import { previewImages } from '@app/shared/components/image-preview/image-preview.component';
import { humanize } from '@app/shared/pipes/humanize.pipe';
import { UiService } from '@app/shared/services/ui.service';
import { SHARED_IMPORTS } from '@app/shared/shared.imports';
import { AssignableUser, COMPLETION_UPLOAD, NEXT_STATUS } from '../../work-orders.models';
import { ExternalDispatchComponent } from '../../components/external-dispatch/external-dispatch.component';
import { DispatchReadinessComponent } from '../../components/dispatch-readiness/dispatch-readiness.component';
import { DispatchPreview, WorkOrdersService } from '../../work-orders.service';
import { inspectImageQuality } from '../../image-quality';
import { CompletionImageScreeningService, ScreeningResult, screeningPassed, screeningLabel, screeningReviewable } from '../../completion-image-screening.service';

const { maxFiles: MAX_FILES, maxMb: MAX_MB, maxBytes: MAX_BYTES, types: IMAGE_TYPES } = COMPLETION_UPLOAD;

/** seefix-agents CompletionAssessmentResult, as stored by the API (snake_case). */
interface CompletionAssessment {
  visual_result?: string;
  original_defects?: {id:number; component?:string; condition?:string}[];
  model_response?: {
    location_match?: string;
    image_usability?: string;
    comparison_coverage?: string;
    repair_progress?: string;
    additional_concern?: string;
    visible_issue_improved?: boolean;
    visible_issue_no_longer_observed?: boolean;
    defect_comparisons?: {id:number; outcome:string}[];
    summary?: string;
    observed_changes?: string[];
    limitations?: string[];
    visible_issue_still_present?: boolean;
    additional_visible_concern?: boolean;
    insufficient_completion_image?: boolean;
  };
  planned_vs_actual?: Record<string, unknown>;
  provider?: string;
  model_id?: string;
  prompt_version?: string;
  processing_time_ms?: number;
}

interface PlannedVsActual {
  label: string;
  planned: number | null;
  actual: number | null;
  difference: number | null;
}

@Component({
  selector: 'app-work-order-detail-page',
  imports: [SearchSelectComponent, SelectOptionsPipe, MaintenanceDecisionComponent,
    ExternalDispatchComponent, DispatchReadinessComponent, DatePipe, RouterLink, ReactiveFormsModule, MatButtonModule, MatCheckboxModule, MatExpansionModule,
    MatFormFieldModule, MatIconModule, MatInputModule, MatMenuModule, MatSelectModule, ...SHARED_IMPORTS,
  ],
  templateUrl: './work-order-detail.page.html',
  styleUrl: './work-order-detail.page.scss',
})
export class WorkOrderDetailPage implements OnDestroy {
  private readonly workOrders = inject(WorkOrdersService);
  private readonly realtime = inject(NotificationService);
  private readonly ui = inject(UiService);
  private readonly dialog = inject(MatDialog);
  private readonly fb = inject(FormBuilder);
  readonly session = inject(SessionService);
  readonly id = input.required<string>();

  readonly data = load(() => this.workOrders.get(this.id()));
  readonly completion = load(() => this.workOrders.completionStatus(this.id()));
  readonly assignees = signal<AssignableUser[]>([]);
  /** Set when GET /api/work-orders/assignable-users is unavailable (requires seefix-api web-admin support). */
  readonly assigneesError = signal<string | null>(null);
  readonly dispatchSuggestion = signal<DispatchPreview | null>(null);
  readonly dispatchSuggestionError = signal(false);
  readonly dispatchSuggestionBusy = signal(false);
  private previewSequence = 0;
  async checkDispatchSuggestion(): Promise<void> {
    const id = this.id(), seq = ++this.previewSequence;
    this.dispatchSuggestionBusy.set(true);
    this.dispatchSuggestion.set(null);
    this.dispatchSuggestionError.set(false);
    try {
      const result = await firstValueFrom(this.workOrders.dispatchPreview(id));
      if (seq === this.previewSequence && id === this.id()) this.dispatchSuggestion.set(result.preview);
    } catch {
      if (seq === this.previewSequence && id === this.id()) this.dispatchSuggestionError.set(true);
    } finally {
      if (seq === this.previewSequence) this.dispatchSuggestionBusy.set(false);
    }
  }
  dispatchUserName(id: string): string {
    return this.assignees().find(u => u.id === id)?.fullName ?? id;
  }
  readonly busy = signal(false);
  private readonly imageScreening = inject(CompletionImageScreeningService);
  private scanController: AbortController | null = null;
  readonly screeningBusy = signal(false);
  readonly files = signal<{ file: File; url: string; screening?: ScreeningResult }[]>([]);
  readonly allPhotosScreened = computed(() => this.files().length > 0 && this.files().every(f => f.screening?.workOrderId===this.id()&&screeningPassed(f.screening)));
  readonly canRequestEvidenceReview = computed(() => this.files().some(f=>screeningReviewable(f.screening)) && this.files().every(f=>f.screening?.workOrderId===this.id()&&(screeningPassed(f.screening)||screeningReviewable(f.screening))));
  readonly screeningLabel = screeningLabel;
  readonly completionPhotosReady = computed(() => this.files().length > 0 && this.files().every(f => f.screening?.status!=='invalid'));
  readonly flaggedPhotos = computed(() => this.files().some(f => ['rejected','inconclusive','quality_review'].includes(f.screening?.status??'')));

  readonly wo = computed(() => this.data.value()?.workOrder ?? null);
  readonly status = computed(() => this.wo()?.['Status'] as string | undefined);
  readonly isStaff = computed(() => this.session.has(...MAINTENANCE));
  readonly isSupervisor = computed(() => this.session.has(...SUPERVISOR));
  readonly isAdmin = computed(() => this.session.has('ADMIN'));
  readonly assessment = computed(() => this.completion.value()?.['assessment'] as CompletionAssessment | undefined);
  readonly legacyComparisonConflict = computed(() => {
    const a=this.assessment(), m=a?.model_response, ds=m?.defect_comparisons;
    return !a?.prompt_version?.startsWith('facility-completion-v9') && !!ds?.length &&
      ds.every(d=>d.outcome==='not_visible') &&
      (m?.visible_issue_still_present===true || m?.visible_issue_improved===false || m?.insufficient_completion_image===true);
  });
  readonly completionVisualLabel = computed(() => {
    const m=this.assessment()?.model_response;
    if(this.legacyComparisonConflict())return 'Inconsistent legacy assessment — recheck recommended';
    if(m?.location_match==='different')return 'Different location';
    if(m?.location_match==='uncertain')return 'Location not verified';
    if(m?.additional_visible_concern)return 'Additional visible concern';
    switch(m?.repair_progress){
      case 'resolved': return 'Visible issue no longer observed';
      case 'improved': return 'Visible improvement';
      case 'partial': return 'Partially repaired';
      case 'unchanged': return 'Issue still visible';
      case 'unverifiable': return 'Insufficient comparison evidence';
      default: return humanize(String(this.completion.value()?.['visualResult'] ?? this.wo()?.['CompletionVisualResult'] ?? 'pending'));
    }
  });
  defectOutcomeLabel(outcome:string):string {
    return ({not_visible:'No longer apparent',improved:'Partly improved',remains:'Still visible',unverifiable:'Not verifiable'} as Record<string,string>)[outcome] ?? 'Not verified';
  }
  defectDescription(id:number):string {
    const defect=this.assessment()?.original_defects?.find(d=>d.id===id);
    return [defect?.component,defect?.condition].filter(Boolean).join(' — ') || 'Original finding '+id;
  }
  async recheckCompletion():Promise<void>{
    if(!this.isSupervisor()||this.busy())return;
    const reason=await this.ui.confirm({title:'Recheck completion evidence?',message:'Run the active Completion Agent again using the existing before and after photographs. The previous result is retained in the audit log. Work order status does not change.',confirm:'Recheck',input:{label:'Reason for recheck',required:true}});
    if(typeof reason!=='string'||reason.trim().length<3||reason.trim().length>500)return;
    await this.run(()=>this.workOrders.recheckCompletion(this.id(),reason.trim()),'Completion assessment queued.');
  }
  /** Duration, crew and labor rows, plus material item counts. */
  readonly plannedVsActual = computed((): PlannedVsActual[] => {
    const pva = this.assessment()?.planned_vs_actual ?? {};
    const rows = Object.values(pva).filter((v): v is PlannedVsActual => typeof v === 'object' && v !== null && 'label' in v);
    const planned = pva['plannedMaterialCount'];
    const actual = pva['actualMaterialCount'];
    if (typeof planned === 'number' && typeof actual === 'number') {
      rows.push({ label: 'Material items', planned, actual, difference: actual - planned });
    }
    return rows;
  });
  readonly readOnlyCrew = computed(() => ['READ_ONLY','COORDINATE'].includes(this.data.value()?.accessMode??''));
  readonly closed = computed(() => ['COMPLETED', 'CANCELLED'].includes(this.status() ?? ''));
  readonly isExternal = computed(() => this.wo()?.['RouteType']==='PROCUREMENT' && ['AGENCY','CONTRACTOR','INDIVIDUAL','GROUP'].includes(this.wo()?.['ExecutionType']));
  readonly canAssign = computed(() => this.isStaff() && ['PENDING_ASSIGNMENT', 'ASSIGNED'].includes(this.status() ?? ''));
  readonly executionPermissions = computed(() => this.data.value()?.executionPermissions);
  readonly canOperateWork = computed(() => this.executionPermissions()?.canOperate === true);
  readonly canStartWork = computed(() => this.executionPermissions()?.canStart === true);
  readonly nextStatuses = computed(() => !this.canOperateWork()?[]:NEXT_STATUS[this.status() ?? ''] ?? []);
  readonly completionPhotos = computed(() =>
    (this.data.value()?.images ?? []).filter((i) => i['ImageType'] === 'COMPLETION').map((i) => i['SecureUrl'] as string),
  );
  readonly otherPhotos = computed(() =>
    (this.data.value()?.images ?? []).filter((i) => i['ImageType'] !== 'COMPLETION').map((i) => i['SecureUrl'] as string),
  );

  readonly assignForm = this.fb.group({
    assignedPartyName: ['', Validators.required],
    responsibleLeadUserId: [''],
    responsibleLeadName: [''],
    responsibleLeadContact: [''],
    responsibleLeadEmail: ['', Validators.email],
    reason: [''],
  });
  readonly updateForm = this.fb.group({
    message: ['', Validators.required],
    updateType: ['PROGRESS'],
    progressPercent: [null as number | null, [Validators.min(0), Validators.max(100)]],
  });
  readonly personForm = this.fb.group({
    fullName: ['', Validators.required],
    roleOrTrade: [''],
    contact: [''],
    isLead: [false],
    notes: [''],
  });
  readonly materialForm = this.fb.group({
    materialName: ['', Validators.required],
    unit: [''],
    quantity: [null as number | null, Validators.min(0)],
    stage: ['ACTUAL'],
    notes: [''],
  });
  readonly maxImageMb = MAX_MB;
  readonly completionForm = this.fb.group({
    repairNotes: ['', Validators.required],
    actualLaborHours: [null as number | null, Validators.min(0)],
    actualCrewSize: [null as number | null, Validators.min(0)],
    actualDurationDays: [null as number | null, Validators.min(0)],
    actualMaterialsNotes: [''],
  });

  constructor() {
    effect(onCleanup => {
      const id = this.id();
      const token = this.session.token();
      if (!token) return;
      let active = true;
      let pending = false;
      let running = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const refresh = async () => {
        if (!active || running) return;
        if (this.busy() || this.data.loading() || this.completion.loading()) {
          timer = setTimeout(() => { timer = undefined; void refresh(); }, 1000);
          return;
        }
        pending = false;
        running = true;
        try {
          await Promise.all([this.data.reload(), this.completion.reload()]);
        } finally {
          running = false;
          if (active && pending) schedule();
        }
      };
      const schedule = () => {
        if (!active) return;
        pending = true;
        if (!running && timer === undefined)
          timer = setTimeout(() => { timer = undefined; void refresh(); }, 250);
      };
      const unsubscribe = this.realtime.watchWorkOrder(id, schedule);
      // Poll even with a healthy socket: an outbox publisher can fail independently.
      const fallback = setInterval(() => {
        if (document.visibilityState !== 'hidden') schedule();
      }, 15000);
      const resume = () => { if (document.visibilityState !== 'hidden') schedule(); };
      document.addEventListener('visibilitychange', resume);
      window.addEventListener('online', resume);
      onCleanup(() => {
        active = false;
        unsubscribe();
        clearInterval(fallback);
        if (timer !== undefined) clearTimeout(timer);
        document.removeEventListener('visibilitychange', resume);
        window.removeEventListener('online', resume);
      });
    });
    effect(() => {
      this.id();
      this.status();
      this.wo()?.['UpdatedAt'];
      untracked(() => {
        this.previewSequence++;
        this.dispatchSuggestion.set(null);
        this.dispatchSuggestionError.set(false);
        this.dispatchSuggestionBusy.set(false);
      });
    });
    // The Reassign form shows the saved assignment (also after a reload or refresh), unless someone is editing it.
    effect(() => {
      const w = this.wo();
      if (w && this.assignForm.pristine) untracked(() => this.prefillAssign());
    });
    if (this.isStaff()) {
      firstValueFrom(this.workOrders.assignableUsers()).then(
        (r) => this.assignees.set(r.items),
        () => this.assigneesError.set('User list unavailable: enter the lead name. Workers will not see this work order until a lead user is set.'),
      );
    }
  }

  ngOnDestroy(): void {
    this.scanController?.abort();
    this.files().forEach((f) => URL.revokeObjectURL(f.url));
  }

  prefillAssign(): void {
    const w = this.wo();
    if (!w) return;
    this.assignForm.patchValue({
      assignedPartyName: w['AssignedPartyName'] ?? 'SEEFIX Maintenance',
      responsibleLeadUserId: w['ResponsibleLeadUserId'] ?? '',
      responsibleLeadName: w['ResponsibleLeadName'] ?? '',
      responsibleLeadContact: w['ResponsibleLeadContact'] ?? '',
      responsibleLeadEmail: w['ResponsibleLeadEmail'] ?? '',
    });
    this.assignForm.markAsPristine(); // matches the server again: later refreshes may update it
  }

  pickLead(id: string): void {
    const u = this.assignees().find((x) => x.id === id);
    if (u) this.assignForm.patchValue({ responsibleLeadName: u.fullName, responsibleLeadEmail: u.email, responsibleLeadContact: u.phone ?? '' });
  }

  async assign(): Promise<void> {
    const v = this.assignForm.getRawValue();
    if (this.assignForm.invalid) return this.assignForm.markAllAsTouched();
    if (!v.responsibleLeadUserId && !v.responsibleLeadName?.trim()) return this.ui.toast('Pick a responsible lead or enter a lead name.');
    const automated = this.status() === 'ASSIGNED' && this.wo()?.['AssignedBy'] === 'f3000000-0000-4000-8000-000000000001';
    if(automated && !this.isSupervisor()) return this.ui.toast('Only a Maintenance Supervisor or Admin may override an automated crew.');
    if(automated && (v.reason?.trim().length ?? 0)<3) return this.ui.toast('Enter a reason for overriding the automated crew.');
    const assignedAt = this.wo()?.['AssignedAt'];
    const ok = await this.ui.confirm({
      title: this.status() === 'ASSIGNED' ? 'Reassign work order?' : 'Dispatch work order?',
      message: `${this.wo()?.['WorkOrderNo']} will be assigned to ${v.assignedPartyName} (lead: ${v.responsibleLeadName || 'selected user'}).${automated?' The previous automated crew and its reservations will be released; this is an audited manual override.':''}`,
      confirm: 'Assign',
    });
    if (!ok) return;
    await this.run(
      () =>
        this.workOrders.assign(this.id(), {
          assignedPartyName: v.assignedPartyName ?? '',
          responsibleLeadUserId: v.responsibleLeadUserId || null,
          responsibleLeadName: v.responsibleLeadName || null,
          responsibleLeadContact: v.responsibleLeadContact || null,
          responsibleLeadEmail: v.responsibleLeadEmail || null,
          reason: v.reason || undefined,
          ...(automated ? {overrideAutomation:true,expectedAssignedAt:String(assignedAt)} : {}),
        }),
      'Work order assigned.',
      () => {
        this.assignForm.controls.reason.reset('');
        this.assignForm.markAsPristine(); // the reload below then shows what the server saved
      },
    );
  }

  async start(): Promise<void> {
    if (!this.canStartWork()) return;
    const proxy=this.executionPermissions()?.actorType==='EXTERNAL_COORDINATOR';
    if(proxy){
      const reference=await this.ui.confirm({title:'Record contractor work start?',message:'Confirm the contractor has actually begun work within the approved scope, with qualified site safety clearance and required authorization in place. Record the actual start and clearance reference. You are recording on behalf of the contractor, not granting safety clearance.',confirm:'Record work start',input:{label:'Actual start / safety authorization reference',required:true}});
      if(typeof reference!=='string'||!reference.trim()||reference.trim().length>500)return;
      await this.run(()=>this.workOrders.start(this.id(),reference.trim()),'Contractor work start recorded.');
    }else{
      if(!(await this.ui.confirm({title:'Start work?',message:'Confirm you are starting the assigned work. Status changes to In progress and the reporter is notified.',confirm:'Start'})))return;
      await this.run(()=>this.workOrders.start(this.id()),'Work started.');
    }
  }

  async setStatus(target: string): Promise<void> {
    const message = await this.ui.confirm({
      title: `Set status: ${humanize(target)}`,
      message: 'Add a short note for the activity log.',
      confirm: 'Update status',
      input: { label: 'Note', required: false },
    });
    if (message === false) return;
    await this.run(
      () => this.workOrders.setStatus(this.id(), target, message === true ? '' : message),
      'Status updated.',
    );
  }

  async addUpdate(): Promise<void> {
    if (this.updateForm.invalid) return this.updateForm.markAllAsTouched();
    const v = this.updateForm.getRawValue();
    await this.run(() => this.workOrders.addUpdate(this.id(), v), 'Update added.', () => this.updateForm.reset({ updateType: 'PROGRESS' }));
  }

  async addPerson(): Promise<void> {
    if (this.personForm.invalid) return this.personForm.markAllAsTouched();
    await this.run(() => this.workOrders.addPerson(this.id(), this.personForm.getRawValue()), 'Crew member added.', () =>
      this.personForm.reset({ isLead: false }),
    );
  }

  async addMaterial(): Promise<void> {
    if (this.materialForm.invalid) return this.materialForm.markAllAsTouched();
    await this.run(() => this.workOrders.addMaterial(this.id(), this.materialForm.getRawValue()), 'Material recorded.', () =>
      this.materialForm.reset({ stage: 'ACTUAL' }),
    );
  }

  addFiles(input: HTMLInputElement): void {
    if(this.screeningBusy() || this.busy()){input.value='';return;}
    const picked = Array.from(input.files ?? []);
    input.value = '';
    const bad = picked.find((f) => !IMAGE_TYPES.includes(f.type) || f.size === 0 || f.size > MAX_BYTES);
    if (bad) return this.ui.toast(`${bad.name}: use JPEG, PNG or WebP up to ${MAX_MB} MB.`);
    const next = [...this.files(), ...picked.map((file) => ({ file, url: URL.createObjectURL(file) }))];
    if (next.length > MAX_FILES) {
      next.slice(MAX_FILES).forEach((f) => URL.revokeObjectURL(f.url));
      this.ui.toast(`Up to ${MAX_FILES} photos.`);
    }
    this.files.set(next.slice(0, MAX_FILES));
  }

  previewFile(i: number): void {
    previewImages(this.dialog, this.files().map((f) => f.url), i);
  }

  removeFile(i: number): void {
    if(this.screeningBusy() || this.busy() || !this.files()[i])return;
    URL.revokeObjectURL(this.files()[i].url);
    this.files.update((list) => list.filter((_, j) => j !== i));
  }

  async verifyPhotos(): Promise<void> {
    if(this.screeningBusy() || this.busy() || !this.files().length || this.allPhotosScreened())return;
    this.screeningBusy.set(true);
    const controller=new AbortController(),workOrderId=this.id();this.scanController=controller;
    try{
      const ok=await this.ui.confirm({title:'Verify completion photos?',message:'Original photos will be uploaded to SEEFIX evidence storage and screened by DeepAI through the SEEFIX API. Only use photos approved for third-party transfer. Results are probabilistic.',confirm:'Verify photos'});
      if(!ok||controller.signal.aborted||workOrderId!==this.id())return;
      for(const item of this.files()){
        if(controller.signal.aborted||workOrderId!==this.id())break;
        if(item.screening?.workOrderId===workOrderId && (screeningPassed(item.screening) || ['quality_review','rejected','invalid'].includes(item.screening?.status??'')))continue;
        const screening=await this.imageScreening.scan(workOrderId,item.file,controller.signal,item.screening);
        if(controller.signal.aborted||workOrderId!==this.id())break;
        this.files.update(list=>list.map(f=>f.file===item.file?{...f,screening}:f));
        if(screening.status==='unavailable')break;
      }
    }catch{if(!controller.signal.aborted)this.ui.toast('Image verification unavailable. Retry or replace the photo.');}
    finally{if(this.scanController===controller){this.scanController=null;this.screeningBusy.set(false);}}
  }

  async submitCompletion(reviewOnly = false): Promise<void> {
    if (this.screeningBusy() || this.busy()) return;
    if (!this.files().length) return this.ui.toast('Add at least one completion photo.');
    if (!this.completionPhotosReady()) return this.ui.toast('Replace invalid photos before submitting.');
    if (this.completionForm.invalid) return this.completionForm.markAllAsTouched();
    const photos=this.files();
    const workOrderId=this.id();
    let imageDigests:string[];
    this.screeningBusy.set(true);
    try {
      // Local decoding and quality checks never transmit an image to a provider.
      const local=await Promise.all(photos.map(async f=>{
        const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await f.file.arrayBuffer())),b=>b.toString(16).padStart(2,'0')).join('');
        if(f.screening?.digest && f.screening.digest!==digest)throw Error('Photo changed.');
        const quality=await inspectImageQuality(f.file,AbortSignal.timeout(10000));
        return {digest,quality};
      }));
      imageDigests=local.map(f=>f.digest);
      reviewOnly=reviewOnly||this.flaggedPhotos()||local.some(f=>f.quality.status!=='PASS');
      const ok=await this.ui.confirm({
        title:reviewOnly?'Submit for human evidence review?':'Submit completion?',
        message:reviewOnly?'Flagged or poor-quality photos require independent supervisor review. Retake where possible.':'Photos and notes go to the Maintenance Supervisor for acceptance. Optional AI screening is advisory.',
        confirm:reviewOnly?'Submit for review':'Submit completion',
      });
      if(!ok||this.files()!==photos||this.id()!==workOrderId||this.busy())return;
    }catch{this.ui.toast('A photo could not be decoded or its original bytes changed. Remove it and attach a valid photo.');return;}
    finally{this.screeningBusy.set(false);}
    const fields=Object.fromEntries(Object.entries(this.completionForm.getRawValue()).filter(([,v])=>v!==null&&v!==''));
    const images=photos.map(f=>({file:f.file,publicId:f.screening?.publicId}));
    await this.run(() => this.workOrders.submitCompletion(this.id(), images, { ...fields, imageDigests, ...(reviewOnly?{evidenceReviewRequested:true}:{}) }), 'Completion submitted.', () => {
      this.files().forEach((f) => URL.revokeObjectURL(f.url));
      this.files.set([]);
      this.completionForm.reset();
    });
  }

  async accept(): Promise<void> {
    const ok = await this.ui.confirm({
      title: 'Accept completion?',
      message: 'The work order closes as Completed and the report is Resolved. This is the final human acceptance.',
      confirm: 'Accept & close',
    });
    if (!ok) return;
    await this.run(() => this.workOrders.accept(this.id()), 'Completion accepted.');
  }

  async rework(): Promise<void> {
    const reason = await this.ui.confirm({
      title: 'Return for rework?',
      message: 'The responsible lead is notified and must resume the work.',
      confirm: 'Request rework',
      danger: true,
      input: { label: 'Rework reason', required: true },
    });
    if (typeof reason !== 'string') return;
    await this.run(() => this.workOrders.rework(this.id(), reason), 'Rework requested.');
  }

  private async run(call: () => Observable<unknown>, done: string, after?: () => void): Promise<void> {
    this.busy.set(true);
    try {
      await firstValueFrom(call());
      this.ui.toast(done);
      after?.();
    } catch (e) {
      this.ui.error(e);
    } finally {
      this.busy.set(false);
      await Promise.all([this.data.reload(), this.completion.reload()]);
    }
  }
}
