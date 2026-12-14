import { Injectable, inject } from '@angular/core';
import { concatMap, from, map, of, switchMap, toArray } from 'rxjs';
import { DatasetDef } from '@app/core/data/dataset.store';
import { ApiService } from '@app/core/http/api.service';
import { DirectUploadService } from '@app/core/http/direct-upload.service';
import { Items, Row } from '@app/core/models/api.model';
import { AssignRequest, AssignableUser, WorkOrderDetail, WorkOrderItem } from './work-orders.models';

/** Full list (every page). The API scopes WORKER to lead assignments and active reserved crew assignments; server order is CreatedAt DESC, Id DESC. */
export const WORK_ORDERS: DatasetDef<WorkOrderItem> = {
  key: 'work-orders',
  path: '/api/work-orders',
  idOf: (w) => w.id,
  domains: ['work_orders', 'reports'],
};

export interface DispatchPreview {
  action: string;
  reason: string;
  executionAllowed: false;
  leadUserId?: string | null;
  leadName?: string | null;
  crewUserIds?: string[];
  department?: string | null;
  party?: string;
  coordinatorUserId?: string;
  deliveryChannel?: string;
}

/** seefix-api /api/work-orders/* plus Supervisor closeout under /api/maintenance/work-orders. */
@Injectable({ providedIn: 'root' })
export class WorkOrdersService {
  private readonly api = inject(ApiService);
  private readonly uploads = inject(DirectUploadService);

  get(id: string) {
    return this.api.get<WorkOrderDetail>(`/api/work-orders/${id}`);
  }

  /** Advisory AI completion check (Agent, or DB fallback when the Agent is down). */
  recheckCompletion(id: string, reason: string) {
    return this.api.post(`/api/work-orders/${id}/completion-recheck`, {reason});
  }
  completionStatus(id: string) {
    return this.api.get<Row>(`/api/work-orders/${id}/completion-status`);
  }

  dispatchPreview(id: string) {
    return this.api.get<{ preview: DispatchPreview }>(`/api/work-orders/${id}/dispatch-preview`);
  }

  assignableUsers() {
    return this.api.get<Items<AssignableUser>>('/api/work-orders/assignable-users');
  }

  assign(id: string, body: AssignRequest) {
    return this.api.post(`/api/work-orders/${id}/assign`, body);
  }

  start(id: string, startReference?: string) {
    return this.api.post(`/api/work-orders/${id}/start`, startReference ? {startReference,confirmSafeStart:true} : {});
  }

  setStatus(id: string, status: string, message: string) {
    return this.api.post(`/api/work-orders/${id}/status`, { status, message });
  }

  addUpdate(id: string, body: { message: string | null; updateType: string | null; progressPercent: number | null }) {
    return this.api.post(`/api/work-orders/${id}/updates`, body);
  }

  addPerson(id: string, body: Record<string, unknown>) {
    return this.api.post(`/api/work-orders/${id}/people`, body);
  }

  addMaterial(id: string, body: Record<string, unknown>) {
    return this.api.post(`/api/work-orders/${id}/materials`, body);
  }

  /** Uploads the photos straight to Cloudinary, then submits `repairNotes` (+ optional actuals) with their public IDs. */
  submitCompletion(id: string, images: {file:File;publicId?:string}[], fields: Record<string, unknown>) {
    // Reuse the exact screened original; only review-only photos that never uploaded need a new upload.
    return from(images).pipe(
      concatMap(image=>image.publicId?of(image.publicId):this.uploads.upload('completion-image',[image.file]).pipe(map(uploaded=>uploaded[0].publicId))),
      toArray(),
      switchMap(imagePublicIds=>this.api.post(`/api/work-orders/${id}/completion`,{...fields,imagePublicIds},{timeoutMs:55000})),
    );
  }

  accept(id: string) {
    return this.api.post(`/api/maintenance/work-orders/${id}/complete`);
  }

  rework(id: string, reason: string) {
    return this.api.post(`/api/maintenance/work-orders/${id}/rework`, { reason });
  }
}
