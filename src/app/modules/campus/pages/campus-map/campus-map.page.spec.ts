import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { SessionService } from '@app/core/auth/session.service';
import { MapMarker, MapResponse } from '../../campus.models';
import { CacheSyncService } from '@app/core/data/cache-sync.service';
import { CampusMapPage, MAP_LIVE_MS } from './campus-map.page';

const OLD = {
  id: 'b1', code: 'OLD', name: 'Old Building', defaultLat: 14.6, defaultLng: 121.0, toleranceMeters: 25, geometryRevision: 2,
  perimeter: [[14.6, 121.0], [14.6, 121.001], [14.601, 121.001]] as [number, number][], counts: { reports: 2, workOrders: 1 },
};
const NEW = { ...OLD, id: 'b2', code: 'NEW', name: 'New Building', perimeter: null, defaultLat: null, defaultLng: null, counts: { reports: 1, workOrders: 0 } };

const marker = (over: Partial<MapMarker>): MapMarker => ({
  kind: 'REPORT', id: 'r1', no: 'RPT-1', status: 'PENDING_REVIEW', category: 'PLUMBING', urgency: 'High', buildingId: 'b1', buildingName: 'Old Building',
  buildingMatch: 'LOCATION', route: '/reports/r1',
  location: { source: 'GPS', lat: 14.6004, lng: 121.0004, rawGps: { lat: 14.6004, lng: 121.0004 }, gpsCheck: 'INSIDE' },
  ...over,
});

const MAP: MapResponse = {
  buildings: [OLD, NEW],
  markers: [
    marker({}),
    marker({
      id: 'r2', no: 'RPT-2', category: 'ELECTRICAL', urgency: 'Low',
      location: { source: 'BUILDING_DEFAULT', lat: 14.6, lng: 121.0, rawGps: { lat: 14.7123456, lng: 121.1 }, gpsCheck: 'OUTSIDE', gpsDistanceMeters: 1234.5 },
    }),
    marker({
      id: 'r3', no: 'RPT-3', buildingId: 'b2', buildingName: 'New Building', buildingMatch: 'NAME',
      location: { source: 'NONE', lat: null, lng: null, rawGps: null, gpsCheck: 'NO_GPS' },
    }),
    marker({ kind: 'WORK_ORDER', id: 'w1', no: 'WO-1', status: 'ASSIGNED', route: '/work-orders/w1' }),
  ],
};

const settle = async (fixture: { whenStable(): Promise<unknown> }) => {
  await new Promise((r) => setTimeout(r));
  await fixture.whenStable();
};

describe('CampusMapPage', () => {
  async function setup(map: MapResponse = MAP) {
    TestBed.configureTestingModule({
      imports: [CampusMapPage],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    TestBed.inject(SessionService).user.set({ id: 'a', role: 'ADMIN', fullName: 'Ada Admin' } as never);
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(CampusMapPage);
    await fixture.whenStable();
    http.expectOne('/api/map').flush(map);
    const spatial = http.match('/api/map/spatial');
    for (const request of spatial) request.flush({ error: { code: 'UNAVAILABLE', message: 'No geometry in page fixture' } }, { status: 503, statusText: 'Unavailable' });
    await settle(fixture);
    await settle(fixture);
    const el = fixture.nativeElement as HTMLElement;
    const cells = (col: string) => [...el.querySelectorAll(`td.mat-column-${col}`)].map((td) => td.textContent?.replace(/\s+/g, ' ').trim());
    return { http, fixture, el, page: fixture.componentInstance, cells };
  }

  it('labels every item by provenance and shows raw GPS, also for missing GPS', async () => {
    const { cells, el } = await setup();
    expect(cells('ref')).toEqual(['RPT-1Report', 'RPT-2Report', 'RPT-3Report', 'WO-1Work order']);
    const location = cells('location');
    expect(location[0]).toBe('Submitted GPSGPS is inside the building perimeter');
    expect(location[1]).toBe("Building locationGPS is 1234.5 m outside the building perimeter; shown at the building's default pin");
    expect(location[2]).toBe('Not pinnedNo GPS submitted and no building location to show it at');
    expect(cells('gps')).toEqual(['14.6004, 121.0004', '14.7123456, 121.1', 'No GPS submitted', '14.6004, 121.0004']);
    expect(cells('building')[2]).toBe('New BuildingMatched by building name');
    expect(el.querySelector('[data-banner="unpinned"]')?.textContent).toContain('1 shown item has no map position');
  });

  it('mounts the native spatial map as the default while retaining the Buildings panel and table', async () => {
    const { el } = await setup();
    expect(el.querySelectorAll('app-spatial-map')).toHaveLength(1);
    expect(el.querySelector('iframe')).toBeNull();
    expect(el.querySelector('app-campus-map-view')).toBeNull();
    expect(el.querySelector('[data-panel="buildings"]')).not.toBeNull();
    expect(el.querySelector('#map-table')).not.toBeNull();
    expect(el.textContent).not.toContain('Street map');
  });

  it('shows existing item details, building counts and filtered rows without writes', async () => {
    const { fixture, el, page, http, cells } = await setup();
    page.select(MAP.markers[1]);
    await fixture.whenStable();
    const details = el.querySelector('[data-panel="marker"]')!;
    expect(details.querySelector('[data-field="source"]')?.textContent).toBe('Building location');
    expect(details.querySelector('[data-field="raw-gps"]')?.textContent).toBe('14.7123456, 121.1');
    expect(details.querySelector('[data-field="indoor-note"]')?.textContent).toContain('no floor or room recorded');

    page.openBuilding('b1');
    await fixture.whenStable();
    const counts = [...el.querySelectorAll('[data-panel="building"] .counts span')].map((x) => x.textContent?.replace(/\s+/g, ' ').trim());
    expect(counts).toEqual(['2 active reports', '1 active work orders']);
    expect(cells('ref')).toEqual(['RPT-1Report', 'RPT-2Report', 'WO-1Work order']);
    page.clearFilters();
    page.setFilter('category', 'ELECTRICAL');
    await fixture.whenStable();
    expect(cells('ref')).toEqual(['RPT-2Report']);
    http.verify();
  });

  it('adds floor and location choices in the native filter row', async () => {
    const { page, fixture, el } = await setup();
    expect(el.textContent).toContain('Floor');
    page.spatialChanged({ key: 'old', floor: '1', room: null, report: null, summary: 'Example', planVersion: 'digital', canSwitchPlan: false,
      floors: [{ value: '1', label: 'Ground Floor' }], rooms: [{ value: 'office', label: 'Office' }] });
    await fixture.whenStable();
    expect(el.textContent).toContain('Location');
    expect(page.floorOptions()[0].label).toBe('Ground Floor');
    expect(page.roomOptions()[0].label).toBe('Office');
  });

  it('keeps secondary filters tucked away without losing their values or active count', async () => {
    const { el, page, fixture, cells } = await setup();
    const panel = el.querySelector('#map-advanced-filters') as HTMLElement;
    const toggle = el.querySelector('[aria-controls="map-advanced-filters"]') as HTMLButtonElement;
    expect(panel.hidden).toBe(true);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    toggle.click();
    await fixture.whenStable();
    expect(panel.hidden).toBe(false);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    page.setFilter('category', 'ELECTRICAL');
    toggle.click();
    await fixture.whenStable();
    expect(panel.hidden).toBe(true);
    expect(toggle.querySelector('.active-count')?.textContent?.trim()).toBe('1');
    expect(cells('ref')).toEqual(['RPT-2Report']);
    page.clearFilters();
    await fixture.whenStable();
    expect(toggle.querySelector('.active-count')).toBeNull();
    expect(cells('ref')).toHaveLength(4);
    expect(el.querySelectorAll('app-search-select mat-hint')).toHaveLength(0);
  });

  it('asks for changes every 15 s while the page is open, and stops when it closes', async () => {
    vi.useFakeTimers();
    try {
      TestBed.configureTestingModule({
        imports: [CampusMapPage],
        providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
      });
      const poll = vi.spyOn(TestBed.inject(CacheSyncService), 'poll');
      const fixture = TestBed.createComponent(CampusMapPage);
      expect(MAP_LIVE_MS).toBe(15_000);
      const entry = poll.mock.calls.length; // the module-entry check
      vi.advanceTimersByTime(MAP_LIVE_MS * 2);
      expect(poll).toHaveBeenCalledTimes(entry + 2);
      fixture.destroy();
      vi.advanceTimersByTime(MAP_LIVE_MS * 2);
      expect(poll).toHaveBeenCalledTimes(entry + 2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps the existing table usable if spatial geometry is unavailable', async () => {
    const { el, cells } = await setup();
    expect(el.querySelector('app-spatial-map')?.shadowRoot?.textContent).toContain('spatial map couldn’t load');
    expect(cells('ref')).toHaveLength(4);
  });

  it('handles 5,000 records: table is paged and filters remain fast', async () => {
    const markers = Array.from({ length: 5000 }, (_, i) =>
      marker({
        id: `r${i}`, no: `RPT-${i}`, status: i % 2 ? 'PENDING_REVIEW' : 'SUBMITTED', category: i % 3 ? 'PLUMBING' : 'ELECTRICAL',
        location: { source: 'GPS', lat: 14.6 + (i % 100) / 1e5, lng: 121 + i / 1e6, rawGps: { lat: 14.6, lng: 121 }, gpsCheck: 'INSIDE' },
      }),
    );
    const started = performance.now();
    const { cells, page, fixture } = await setup({ buildings: [OLD], markers });
    expect(cells('ref')).toHaveLength(25); // MatPaginator: only one page of rows in the DOM
    const t = performance.now();
    page.setFilter('category', 'ELECTRICAL');
    await fixture.whenStable();
    expect(page.filtered()).toHaveLength(1667);
    expect(performance.now() - t).toBeLessThan(1500);
    expect(performance.now() - started).toBeLessThan(10000);
  });
});
