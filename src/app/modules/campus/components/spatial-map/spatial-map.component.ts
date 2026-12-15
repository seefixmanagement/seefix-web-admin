import { Component, DestroyRef, ElementRef, ViewEncapsulation, afterNextRender, effect, inject, input, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ApiService } from '@app/core/http/api.service';
import { MapMarker } from '../../campus.models';
import { mountSpatial, SpatialDriver, SpatialView } from './spatial-engine.js';

const markerId = (m: MapMarker) => m.kind + ':' + m.id;

@Component({
  selector: 'app-spatial-map',
  encapsulation: ViewEncapsulation.ShadowDom,
  template: `
    <section class="stage" id="mapStage" aria-label="Spatial campus map" [attr.aria-busy]="loading()">
      <canvas id="scene" aria-label="3D campus buildings and floor plans"></canvas>
      <svg id="roadLabels" class="road-label-layer" aria-hidden="true" focusable="false"></svg>
      <div id="view" aria-label="Map locations"></div>
      <p class="overlay" id="fallback" hidden>WebGL is unavailable. Reports and work orders are still in the table.</p>
      @if (failed()) {
        <p class="overlay" role="status">The spatial map couldn’t load. Reports and work orders are still in the table.</p>
      } @else if (loading()) {
        <p class="overlay" role="status">Loading campus map…</p>
      }
      <div class="camera-keys" aria-label="Map controls" [hidden]="loading() || failed()">
        <button type="button" id="back" aria-label="Campus overview" title="Campus overview">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m3 10 9-7 9 7M5 9v11h5v-6h4v6h5V9"/></svg>
        </button>
        <button type="button" id="mode" aria-label="Switch to 2D map" title="Switch to 2D map">2D</button>
        <button type="button" id="plus" aria-label="Zoom in" title="Zoom in">+</button>
        <button type="button" id="minus" aria-label="Zoom out" title="Zoom out">−</button>
      </div>
    </section>
    <div class="map-caption">
      <p id="status" role="status"></p>
      <p class="gestures"><span id="scaleReadout"></span> Drag to pan · Scroll to zoom · In 3D, hold the mouse wheel and drag to orbit</p>
    </div>
  `,
  styleUrl: './spatial-map.component.scss',
})
export class SpatialMapComponent {
  readonly markers = input.required<MapMarker[]>();
  readonly selectedKey = input<string | null>(null);
  readonly selected = output<MapMarker>();
  readonly viewChanged = output<SpatialView>();
  readonly loading = signal(true);
  readonly failed = signal(false);

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly api = inject(ApiService);
  private readonly destroy = inject(DestroyRef);
  private readonly engine = signal<SpatialDriver | null>(null);
  constructor() {
    afterNextRender(() => {
      this.api.get<Record<string, unknown>>('/api/map/spatial').pipe(takeUntilDestroyed(this.destroy)).subscribe({
        next: model => {
          const root = this.host.nativeElement.shadowRoot;
          if (root && model['version'] === 1 && Array.isArray(model['FLOORS'])) {
            try {
              this.engine.set(mountSpatial(root, model, {
                view: state => this.viewChanged.emit(state),
                selected: id => {
                  const m = this.markers().find(item => markerId(item) === id);
                  if (m) this.selected.emit(m);
                },
                failure: () => undefined,
              }));
            } catch { this.failed.set(true); }
          } else this.failed.set(true);
          this.loading.set(false);
        },
        error: () => { this.failed.set(true); this.loading.set(false); },
      });
    });
    effect(() => {
      const engine = this.engine();
      if (!engine) return;
      engine.update(this.markers().map(m => ({
        key: markerId(m), kind: m.kind, no: m.no, status: m.status, buildingName: m.buildingName,
        buildingCode: m.buildingCode, floor: m.spatialFloor, room: m.spatialRoom,
      })));
      engine.select(this.selectedKey());
    });
    this.destroy.onDestroy(() => this.engine()?.destroy());
  }

  keyOf(building: { name: string; code: string }): string | undefined { return this.engine()?.keyOf(building); }
  focus(building: { name: string; code: string } | null): boolean {
    const engine = this.engine();
    if (!engine) return true;
    const key = building ? engine.keyOf(building) : '';
    if (key === undefined) return false;
    engine.focus(key);
    return true;
  }
  floor(value: string | null): void { this.engine()?.floor(value); }
  room(value: string | null): void { this.engine()?.room(value); }
  plan(value: 'digital' | 'posted'): void { this.engine()?.plan(value); }
}
