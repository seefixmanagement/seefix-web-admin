import { SearchSelectComponent } from '@app/shared/components/search-select/search-select.component';
import { ApiService } from '@app/core/http/api.service';
import { DatePipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatSortModule } from '@angular/material/sort';
import { MatTableModule } from '@angular/material/table';
import { useDataset } from '@app/core/data/dataset.store';
import { ROLE_LABEL, Role, User } from '@app/core/models/user.model';
import { DataTableComponent, newestFirst } from '@app/shared/components/data-table/data-table.component';
import { UiService } from '@app/shared/services/ui.service';
import { SHARED_IMPORTS } from '@app/shared/shared.imports';
import { firstValueFrom } from 'rxjs';
import { WorkerOperationsDialogComponent } from '../../components/worker-operations-dialog/worker-operations-dialog.component';
import { USERS } from '../../admin.service';
import { CreateUserDialogComponent } from '../../components/create-user-dialog/create-user-dialog.component';

/** List + create only: the API has no edit/deactivate endpoints yet. Newest account first; all filtering is local. */
@Component({
  selector: 'app-user-list-page',
  imports: [SearchSelectComponent, DataTableComponent, DatePipe, FormsModule, MatButtonModule, MatFormFieldModule, MatIconModule, MatSortModule, MatTableModule, ...SHARED_IMPORTS],
  templateUrl: './user-list.page.html',
  styleUrl: './user-list.page.scss',
})
export class UserListPage {
  private readonly dialog = inject(MatDialog);
  private readonly ui = inject(UiService);
  private readonly api = inject(ApiService);
  readonly skillCounts = signal<Record<string,number> | null>(null);
  private skillLoad = 0;
  constructor(){void this.refreshSkillCounts();}
  async refreshSkillCounts():Promise<void>{
    const run=++this.skillLoad;
    try{
      const result=await firstValueFrom(this.api.get<{available:boolean;items:{userId:string;savedSkillCount:number}[]}>('/api/admin/users/skill-status'));
      if(run===this.skillLoad)this.skillCounts.set(result.available?Object.fromEntries(result.items.map(i=>[i.userId,i.savedSkillCount])):null);
    }catch{if(run===this.skillLoad)this.skillCounts.set(null);}
  }
  refresh():void{this.data.reload();void this.refreshSkillCounts();}
  skillLabel(u:User):string{
    const count=this.skillCounts()?.[u.id];
    return count===undefined?'View skills':count===0?'Add skills':'Manage skills';
  }
  readonly roles = Object.keys(ROLE_LABEL) as Role[];
  readonly label = ROLE_LABEL;
  readonly roleOptions = this.roles.map(value=>({value,label:ROLE_LABEL[value]}));
  readonly columns = ['name', 'role', 'active', 'login', 'created', 'operations'];
  readonly role = signal<Role | null>(null);
  readonly data = useDataset(USERS);
  readonly rows = computed(() => (this.role() ? this.data.rows().filter((u) => u.role === this.role()) : this.data.rows()));
  readonly order = newestFirst<User>((u) => u.createdAt ?? null, (u) => u.id);
  readonly sortBy = {
    name: (u: User) => u.fullName,
    role: (u: User) => this.roleName(u.role),
    active: (u: User) => (u.isActive ? 1 : 0),
    login: (u: User) => u.lastLoginAt,
    created: (u: User) => u.createdAt,
  };
  readonly searchText = (u: User) => [u.fullName, u.email, u.username, u.jobTitle, u.departmentOrTrade].join(' ');

  roleName(role: Role): string {
    return ROLE_LABEL[role] ?? role;
  }

  canManageOperations(u:User):boolean{return u.isActive&&['WORKER','MAINTENANCE_STAFF','MAINTENANCE_SUPERVISOR'].includes(u.role);}
  async manageOperations(u:User):Promise<void>{if(this.canManageOperations(u)){await firstValueFrom(this.dialog.open(WorkerOperationsDialogComponent,{data:u,width:'1180px',maxWidth:'96vw',maxHeight:'92vh'}).afterClosed());await this.refreshSkillCounts();}}
  async create(): Promise<void> {
    const created = await firstValueFrom(this.dialog.open(CreateUserDialogComponent, { width: '640px' }).afterClosed());
    if (!created) return;
    // The list reloads itself after the write (revalidateInterceptor).
    this.ui.toast('User created.');
    void this.refreshSkillCounts();
  }
}
