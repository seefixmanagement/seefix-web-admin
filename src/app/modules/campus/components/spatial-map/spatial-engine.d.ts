export interface SpatialOption { value: string; label: string; }
export interface SpatialView {
  key: string;
  floor: string | null;
  room: string | null;
  report: string | null;
  summary: string;
  planVersion: 'digital' | 'posted';
  canSwitchPlan: boolean;
  floors: SpatialOption[];
  rooms: SpatialOption[];
}
export interface SpatialRecord {
  key: string;
  kind: 'REPORT' | 'WORK_ORDER';
  no: string;
  status: string;
  buildingName: string | null;
  buildingCode?: string | null;
  floor?: string | null;
  room?: string | null;
  floorCode?: string | null;
  campusArea?: string | null;
}
export interface SpatialDriver {
  keyOf(b: { code?: string | null; name?: string | null }): string | undefined;
  update(records: SpatialRecord[]): void;
  focus(key: string): void;
  select(id: string | null): void;
  floor(id: string | null): void;
  room(name: string | null): void;
  plan(value: 'digital' | 'posted'): void;
  destroy(): void;
}
export function mountSpatial(root: ShadowRoot, model: Record<string, unknown>, hooks: {
  view(state: SpatialView): void;
  selected(id: string): void;
  failure(): void;
}): SpatialDriver;
