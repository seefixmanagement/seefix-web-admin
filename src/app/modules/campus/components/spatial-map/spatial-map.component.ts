import { Component, DestroyRef, ElementRef, effect, inject, input, output, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ApiService } from '@app/core/http/api.service';
import { MapMarker } from '../../campus.models';

const markerId = (m: MapMarker) => m.kind + ':' + m.id;

@Component({
  selector: 'app-spatial-map',
  template: `
    @if (!model()) {
      <p role="status">{{ failed() ? 'Spatial map is unavailable. Use the street map or table.' : 'Loading spatial map…' }}</p>
    }
    @if (model()) {
      <iframe #frame title="Campus spatial map" sandbox="allow-scripts" referrerpolicy="no-referrer"
        src="/campus-spatial.html" (load)="onLoad()"></iframe>
    }
  `,
  styles: [`iframe{display:block;width:100%;height:clamp(38rem,75vh,57rem);border:0;border-radius:12px}`],
  host: { '(window:message)': 'onMessage($event)' },
})
export class SpatialMapComponent {
  readonly markers = input.required<MapMarker[]>();
  readonly selectedKey = input<string | null>(null);
  readonly selected = output<MapMarker>();
  readonly unavailable = output<void>();
  readonly model = signal<Record<string, unknown> | null>(null);
  readonly failed = signal(false);

  private readonly frame = viewChild<ElementRef<HTMLIFrameElement>>('frame');
  private readonly ready = signal(false);
  private readonly api = inject(ApiService);
  private readonly destroy = inject(DestroyRef);
  private timeout: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    this.api.get<Record<string, unknown>>('/api/map/spatial').pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: model => {
        if (model['version'] !== 1 || !Array.isArray(model['FLOORS'])) { this.failed.set(true); return; }
        this.model.set(model);
      },
      error: () => this.failed.set(true),
    });
    effect(() => {
      if (!this.ready()) return;
      const items = this.markers().map(m => ({
        key: markerId(m), kind: m.kind, no: m.no, status: m.status,
        buildingName: m.buildingName, buildingCode: m.buildingCode, floor: m.spatialFloor, room: m.spatialRoom,
      }));
      // The sandbox has an opaque origin. Send only to the fixed, first-party iframe's WindowProxy.
      this.frame()?.nativeElement.contentWindow?.postMessage({ type: 'seefix-spatial-items', items, select: this.selectedKey() }, '*');
    });
    this.destroy.onDestroy(() => clearTimeout(this.timeout));
  }

  onLoad(): void {
    if (this.ready()) return;
    this.frame()?.nativeElement.contentWindow?.postMessage({ type: 'seefix-spatial-bootstrap', model: this.model() }, '*');
    clearTimeout(this.timeout);
    this.timeout = setTimeout(() => { if (!this.ready()) this.unavailable.emit(); }, 5000);
  }

  onMessage(event: MessageEvent): void {
    if (event.source !== this.frame()?.nativeElement.contentWindow || event.origin !== 'null') return;
    switch (event.data?.type) {
      case 'seefix-spatial-awaiting': this.onLoad(); break;
      case 'seefix-spatial-ready': clearTimeout(this.timeout); this.ready.set(true); break;
      case 'seefix-spatial-unavailable': this.unavailable.emit(); break;
      case 'seefix-spatial-selected': {
        const m = this.markers().find(item => markerId(item) === event.data.id);
        if (m) this.selected.emit(m);
        break;
      }
    }
  }
}
