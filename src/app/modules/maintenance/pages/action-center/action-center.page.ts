import { DatePipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { catchError, exhaustMap, map, of, timer } from 'rxjs';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatSortModule } from '@angular/material/sort';
import { MatTableModule } from '@angular/material/table';
import { Router } from '@angular/router';
import { SessionService } from '@app/core/auth/session.service';
import { KnowledgeManagementComponent } from '../../components/knowledge-management/knowledge-management.component';
import { PolicyManagementComponent } from '../../components/policy-management/policy-management.component';
import { AutomationControlComponent } from '../../components/automation-control/automation-control.component';
import { useDataset } from '@app/core/data/dataset.store';
import { DataTableComponent } from '@app/shared/components/data-table/data-table.component';
import { SHARED_IMPORTS } from '@app/shared/shared.imports';
import { entityLink } from '@app/shared/utils/entity-link';
import { ActionItem, actionKey, exceptionRows } from '../../maintenance.models';
import { ACTION_CENTER, MaintenanceService, ShadowActivity } from '../../maintenance.service';

/** Default order is the API's business ranking (priority, then age). */
@Component({
  selector: 'app-action-center-page',
  imports: [KnowledgeManagementComponent, PolicyManagementComponent, AutomationControlComponent, DatePipe, DataTableComponent, MatButtonModule, MatIconModule, MatSortModule, MatTableModule, ...SHARED_IMPORTS],
  templateUrl: './action-center.page.html',
  styleUrl: './action-center.page.scss',
})
export class ActionCenterPage {
  readonly session = inject(SessionService);
  private readonly router = inject(Router);
  private readonly maintenance = inject(MaintenanceService);
  readonly shadow = toSignal(timer(0, 15000).pipe(
    exhaustMap(() => this.maintenance.shadowActivity().pipe(
      map((activity): { activity: ShadowActivity | null; error: boolean } => ({ activity, error: false })),
      catchError(() => of({ activity: null, error: true })),
    )),
  ), { initialValue: { activity: null, error: false } });
  readonly columns = ['priority', 'ref', 'action', 'role', 'created'];
  readonly data = useDataset(ACTION_CENTER);
  readonly exceptionsOnly=signal(false);
  readonly exceptions=toSignal(timer(0,10000).pipe(exhaustMap(()=>this.maintenance.actionExceptions().pipe(
    map(r=>r.available?r.items:null),catchError(()=>of(null))
  ))),{initialValue:null});
  readonly visibleRows=computed(()=>exceptionRows(this.data.rows(),this.exceptions(),this.exceptionsOnly()));
  readonly exceptionMap=computed(()=>new Map((this.exceptions()??[]).map(a=>[actionKey(a),a])));
  exception(a:ActionItem){return this.exceptionMap().get(actionKey(a));}
  readonly sortBy = {
    priority: (a: ActionItem) => a.PriorityScore,
    ref: (a: ActionItem) => a.ReferenceNo,
    action: (a: ActionItem) => a.ActionType,
    role: (a: ActionItem) => a.AssignedRole,
    created: (a: ActionItem) => a.ActionCreatedAt,
  };
  readonly searchText = (a: ActionItem) => [a.ReferenceNo, a.EntityType, a.ActionType, a.Summary, a.AssignedRole].join(' ');

  open(a: ActionItem): void {
    const link = entityLink(a.EntityType, a.EntityId);
    if (link) void this.router.navigateByUrl(link);
  }
}
