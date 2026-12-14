import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { environment } from '@env/environment';
import { of, throwError } from 'rxjs';
import { SessionService } from '../auth/session.service';
import { load } from '../utils/load';
import { NotificationService } from './notification.service';

describe('NotificationService', () => {
  let inbox: NotificationService;
  let http: HttpTestingController;
  const n = (id: string, isRead = false) => ({ id, isRead, title: id }) as never;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideRouter([{ path: 'login', children: [] }]), provideHttpClient(), provideHttpClientTesting()] });
    inbox = TestBed.inject(NotificationService);
    http = TestBed.inject(HttpTestingController);
  });

  it('counts unread and marks one read via the API', async () => {
    const loading = inbox.load();
    http.expectOne('/api/notifications').flush({ items: [n('a'), n('b', true)] });
    await loading;
    expect(inbox.unread()).toBe(1);

    const marking = inbox.markRead(inbox.items()[0]);
    http.expectOne({ method: 'POST', url: '/api/notifications/a/read' }).flush({ id: 'a', isRead: true });
    await marking;
    expect(inbox.unread()).toBe(0);
  });

  it('does not call the API for an already-read item', async () => {
    await inbox.markRead(n('x', true));
    http.expectNone('/api/notifications/x/read');
  });

  describe('polling fallback', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    async function startWithRealtime(enabled: boolean) {
      const p = inbox.start();
      http.expectOne('/api/notifications').flush({ items: [] });
      await vi.advanceTimersByTimeAsync(0);
      http.expectOne('/api/realtime/config').flush({ enabled, key: null, cluster: null, userChannel: 'private-user-u' });
      await p;
    }

    it('keeps polling when realtime is unavailable', async () => {
      await startWithRealtime(false);
      await vi.advanceTimersByTimeAsync(environment.pollMs);
      http.expectOne('/api/notifications').flush({ items: [] });
    });

    it('keeps polling when the realtime config request fails', async () => {
      const p = inbox.start();
      http.expectOne('/api/notifications').flush({ items: [] });
      await vi.advanceTimersByTimeAsync(0);
      http.expectOne('/api/realtime/config').flush(null, { status: 503, statusText: 'x' });
      await p;
      await vi.advanceTimersByTimeAsync(environment.pollMs);
      http.expectOne('/api/notifications').flush({ items: [] });
    });

    it('API contract: enabled:false keeps polling and never opens a socket, even if key/cluster are present', async () => {
      const saved = environment.realtime;
      environment.realtime = true;
      onTestFinished(() => void (environment.realtime = saved));
      const seam = inbox as unknown as { createPusher: () => Promise<unknown> };
      const create = vi.spyOn(seam, 'createPusher');
      const p = inbox.start();
      http.expectOne('/api/notifications').flush({ items: [] });
      await vi.advanceTimersByTimeAsync(0);
      // e.g. PUSHER_* set on the API but REALTIME_CLIENTS_ENABLED=off (no confirmed publisher)
      http.expectOne('/api/realtime/config').flush({ enabled: false, key: 'pk', cluster: 'ap1', userChannel: 'private-user-u' });
      await p;
      expect(create).not.toHaveBeenCalled();
      expect(inbox.live()).toBe(false);
      for (let i = 0; i < 3; i += 1) {
        await vi.advanceTimersByTimeAsync(environment.pollMs);
        http.expectOne('/api/notifications').flush({ items: [] });
      }
    });

    it('skips polling only while realtime is actually connected', async () => {
      await startWithRealtime(false);
      inbox.live.set(true);
      await vi.advanceTimersByTimeAsync(environment.pollMs);
      http.expectNone('/api/notifications');
      inbox.live.set(false);
      await vi.advanceTimersByTimeAsync(environment.pollMs);
      http.expectOne('/api/notifications').flush({ items: [] });
    });
  });

  describe('Pusher lifecycle (mocked client)', () => {
    type Handler = (data?: unknown) => void;
    // Minimal stand-in for pusher-js: records handlers so tests can emit lifecycle events.
    class FakePusher {
      readonly handlers = new Map<string, Handler[]>();
      readonly channel = { name: '', subscribed: false, bind: (e: string, cb: Handler) => this.on(`ch:${e}`, cb) };
      readonly connection = { state: 'connecting', bind: (e: string, cb: Handler) => this.on(`conn:${e}`, cb) };
      readonly unsubscribed: string[] = [];
      readonly recordChannels = new Map<string, { bind: (e: string, cb: Handler) => void; bind_global: (cb: (event: string) => void) => void }>();
      disconnected = false;
      constructor(readonly key: string, readonly options: { channelAuthorization: { endpoint: string; headersProvider: () => Record<string, string> } }) {}
      on(e: string, cb: Handler) { this.handlers.set(e, [...(this.handlers.get(e) ?? []), cb]); }
      emit(e: string, data?: unknown) { this.handlers.get(e)?.forEach((cb) => cb(data)); }
      subscribe(name: string) {
        if (name.startsWith('private-work-order-')) {
          const record = {
            bind: (e: string, cb: Handler) => this.on(name + ':' + e, cb),
            bind_global: (cb: (event: string) => void) => this.on(name + ':global', data => cb(String(data))),
          };
          this.recordChannels.set(name, record);
          return record;
        }
        this.channel.name = name;
        return this.channel;
      }
      unsubscribe(name: string) { this.unsubscribed.push(name); }
      disconnect() { this.disconnected = true; }
      // Simulated server-side transitions.
      connected() { this.connection.state = 'connected'; this.emit('conn:state_change', { current: 'connected' }); }
      dropped() { this.connection.state = 'unavailable'; this.emit('conn:state_change', { current: 'unavailable' }); }
      authorized() { this.channel.subscribed = true; this.emit('ch:pusher:subscription_succeeded'); }
      rejected(status = 403) { this.channel.subscribed = false; this.emit('ch:pusher:subscription_error', { type: 'AuthError', status }); }
    }

    let fake: FakePusher;
    const list = () => http.expectOne('/api/notifications').flush({ items: [] });

    beforeEach(async () => {
      vi.useFakeTimers();
      const saved = environment.realtime;
      environment.realtime = true;
      onTestFinished(() => void (environment.realtime = saved));
      TestBed.inject(SessionService).token.set('tok-1');
      const seam = inbox as unknown as { createPusher: (key: string, options: FakePusher['options']) => Promise<unknown> };
      vi.spyOn(seam, 'createPusher').mockImplementation(async (key, options) => (fake = new FakePusher(key, options)));
      const p = inbox.start();
      list();
      await vi.advanceTimersByTimeAsync(0);
      http.expectOne('/api/realtime/config').flush({ enabled: true, key: 'k', cluster: 'ap1', userChannel: 'private-user-u' });
      await p;
    });
    afterEach(() => vi.useRealTimers());

    it('subscribes to the private user channel and authorizes with the current session token', () => {
      expect(fake.key).toBe('k');
      expect(fake.channel.name).toBe('private-user-u');
      expect(fake.options.channelAuthorization.endpoint).toBe('/api/realtime/auth');
      expect(fake.options.channelAuthorization.headersProvider()).toEqual({ Authorization: 'Bearer tok-1' });
    });

    it('goes live only after subscription_succeeded on a connected socket, then pauses polling', async () => {
      fake.connected();
      expect(inbox.live()).toBe(false); // connected but not yet authorized
      fake.authorized();
      expect(inbox.live()).toBe(true);
      list(); // catch-up read on going live
      await vi.advanceTimersByTimeAsync(environment.pollMs * 2);
      http.expectNone('/api/notifications');
    });

    it('refetches the list when notification.created arrives', () => {
      fake.connected();
      fake.authorized();
      list();
      fake.emit('ch:notification.created', { notificationId: 'n1', eventId: 'e1' });
      list();
    });

    it('data.changed is only a "check now" hint: payload ignored, also fired on (re)connect, never after logout', () => {
      const hints = vi.fn();
      inbox.onDataChanged(hints);
      fake.connected();
      fake.authorized();
      list();
      expect(hints).toHaveBeenCalledTimes(1); // going live may have missed hints
      fake.emit('ch:data.changed', { versions: { reports: 1e9 }, rows: ['must not be read'] });
      expect(hints).toHaveBeenCalledTimes(2);
      expect(hints).toHaveBeenLastCalledWith();
      TestBed.inject(SessionService).end();
      fake.emit('ch:data.changed', {});
      expect(hints).toHaveBeenCalledTimes(2);
    });

    it('routes private work-order hints on the shared socket and ignores late callbacks after cleanup', () => {
      const hint = vi.fn();
      const other = vi.fn();
      const name = 'private-work-order-wo1';
      const release = inbox.watchWorkOrder('wo1', hint);
      const releaseOther = inbox.watchWorkOrder('wo2', other);
      expect(fake.recordChannels.has(name)).toBe(true);
      fake.emit(name + ':pusher:subscription_succeeded');
      fake.emit(name + ':global', 'work_order.completion.assessed');
      fake.emit(name + ':global', 'work_order.completion.failed');
      fake.emit(name + ':global', 'pusher:subscription_error');
      expect(hint).toHaveBeenCalledTimes(3);
      expect(other).not.toHaveBeenCalled();
      release();
      expect(fake.unsubscribed).toContain(name);
      fake.emit(name + ':global', 'work_order.completion.assessed');
      expect(hint).toHaveBeenCalledTimes(3);
      TestBed.inject(SessionService).end();
      fake.emit('private-work-order-wo2:global', 'work_order.completion.assessed');
      expect(other).not.toHaveBeenCalled();
      releaseOther();
    });

    it('stays on polling when channel authorization is rejected', async () => {
      fake.connected();
      fake.rejected(403);
      expect(inbox.live()).toBe(false);
      await vi.advanceTimersByTimeAsync(environment.pollMs);
      list();
    });

    it('falls back to polling on disconnect and recovers missed notifications on reconnect', async () => {
      fake.connected();
      fake.authorized();
      list();
      fake.dropped();
      expect(inbox.live()).toBe(false);
      await vi.advanceTimersByTimeAsync(environment.pollMs);
      list(); // polling resumed while offline
      fake.connected(); // pusher-js re-subscribes; channel still authorized
      expect(inbox.live()).toBe(true);
      list(); // missed-notification recovery read
      await vi.advanceTimersByTimeAsync(environment.pollMs);
      http.expectNone('/api/notifications');
    });

    describe('REST reconciliation while live (issue #11)', () => {
      const goLive = () => {
        fake.connected();
        fake.authorized();
        list(); // catch-up read on going live
      };

      it('re-reads REST at the reconcile interval while the socket stays connected but no events arrive', async () => {
        goLive();
        // Publisher died; socket stays connected/subscribed, no notification.created arrives.
        await vi.advanceTimersByTimeAsync(environment.reconcileMs - environment.pollMs);
        http.expectNone('/api/notifications'); // no fast polling while live
        await vi.advanceTimersByTimeAsync(environment.pollMs);
        http.expectOne('/api/notifications').flush({ items: [n('server-new')] });
        await vi.advanceTimersByTimeAsync(0);
        expect(inbox.live()).toBe(true);
        expect(inbox.items().map((x) => x.id)).toEqual(['server-new']);
        await vi.advanceTimersByTimeAsync(environment.reconcileMs);
        list(); // and again one interval later
      });

      it('a live event refetches promptly and resets the reconcile clock', async () => {
        goLive();
        await vi.advanceTimersByTimeAsync(environment.reconcileMs - environment.pollMs);
        fake.emit('ch:notification.created', { notificationId: 'n1' });
        list();
        await vi.advanceTimersByTimeAsync(environment.pollMs * 2);
        http.expectNone('/api/notifications'); // fresh read just happened
      });

      it('no-overlap invariant: a request times out before the next timer read can fall due', () => {
        expect(environment.requestTimeoutMs).toBeLessThan(environment.pollMs / 2);
      });

      it('never overlaps: a timer tick is skipped while a read is in flight', async () => {
        goLive();
        await vi.advanceTimersByTimeAsync(environment.pollMs - 5000);
        fake.emit('ch:notification.created', { notificationId: 'n1' }); // event read, still pending
        const pending = http.expectOne('/api/notifications');
        fake.dropped(); // offline: the next tick would poll, but a read is in flight
        await vi.advanceTimersByTimeAsync(5000);
        http.expectNone('/api/notifications');
        pending.flush({ items: [] });
        await vi.advanceTimersByTimeAsync(environment.pollMs);
        list(); // fast polling resumes once the read settles
      });

      it('logout cancels reconciliation', async () => {
        goLive();
        TestBed.inject(SessionService).end();
        await vi.advanceTimersByTimeAsync(environment.reconcileMs * 2);
        http.expectNone('/api/notifications');
      });
    });

    it('disconnects and clears the inbox when the session ends', () => {
      fake.connected();
      fake.authorized();
      list();
      TestBed.inject(SessionService).end();
      expect(fake.disconnected).toBe(true);
      expect(inbox.live()).toBe(false);
      expect(inbox.items()).toEqual([]);
    });
  });

  describe('session isolation (issue #10)', () => {
    const session = () => TestBed.inject(SessionService);
    type Handler = (data?: unknown) => void;
    const fakes: { disconnected: boolean; subscribed: string[]; handlers: Map<string, Handler>; connection: { state: string } }[] = [];

    beforeEach(() => {
      vi.useFakeTimers();
      const saved = environment.realtime;
      environment.realtime = true;
      onTestFinished(() => void (environment.realtime = saved));
      fakes.length = 0;
      const seam = inbox as unknown as { createPusher: () => Promise<unknown> };
      vi.spyOn(seam, 'createPusher').mockImplementation(async () => {
        const handlers = new Map<string, Handler>();
        const fake = {
          disconnected: false,
          subscribed: [] as string[],
          handlers,
          connection: { state: 'connecting', bind: (e: string, cb: Handler) => void handlers.set(`conn:${e}`, cb) },
          subscribe: (name: string) => (fake.subscribed.push(name), { subscribed: true, bind: (e: string, cb: Handler) => void handlers.set(`ch:${e}`, cb) }),
          disconnect: () => void (fake.disconnected = true),
        };
        fakes.push(fake);
        return fake;
      });
      session().token.set('tok-A');
    });
    afterEach(() => vi.useRealTimers());

    it("drops user A's list response that resolves after logout", async () => {
      const p = inbox.start();
      const pendingA = http.expectOne('/api/notifications'); // A's request still in flight
      session().end();
      pendingA.flush({ items: [n('a-secret')] });
      await vi.advanceTimersByTimeAsync(0);
      await p;
      expect(inbox.items()).toEqual([]);
      http.expectNone('/api/realtime/config'); // the stale start does not continue to connect
    });

    it('creates no socket when logout happens during the realtime config request', async () => {
      const p = inbox.start();
      http.expectOne('/api/notifications').flush({ items: [] });
      await vi.advanceTimersByTimeAsync(0);
      const cfg = http.expectOne('/api/realtime/config');
      session().end();
      cfg.flush({ enabled: true, key: 'k', cluster: 'ap1', userChannel: 'private-user-A' });
      await p;
      expect(fakes).toEqual([]);
      expect(inbox.live()).toBe(false);
    });

    it('disconnects a socket whose creation finishes after logout', async () => {
      let release!: () => void;
      const gate = new Promise<void>((r) => (release = r));
      const seam = inbox as unknown as { createPusher: () => Promise<unknown> };
      const created = vi.mocked(seam.createPusher).getMockImplementation()!;
      vi.mocked(seam.createPusher).mockImplementation(async () => (await gate, created()));
      const p = inbox.start();
      http.expectOne('/api/notifications').flush({ items: [] });
      await vi.advanceTimersByTimeAsync(0);
      http.expectOne('/api/realtime/config').flush({ enabled: true, key: 'k', cluster: 'ap1', userChannel: 'private-user-A' });
      await vi.advanceTimersByTimeAsync(0);
      session().end(); // logout while pusher-js is still loading
      release();
      await p;
      expect(fakes.length).toBe(1);
      expect(fakes[0].disconnected).toBe(true);
      expect(fakes[0].subscribed).toEqual([]);
    });

    it('only the latest start may update the inbox (rapid stop/start, out-of-order responses)', async () => {
      const first = inbox.start(); // user A
      const reqA = http.expectOne('/api/notifications');
      session().token.set('tok-B');
      const second = inbox.start(); // user B (start() resets the previous run)
      const reqB = http.expectOne('/api/notifications');
      reqB.flush({ items: [n('b1')] });
      reqA.flush({ items: [n('a1'), n('a2')] }); // A's response arrives last
      await vi.advanceTimersByTimeAsync(0);
      http.match('/api/realtime/config').forEach((r) => r.flush({ enabled: false, key: null, cluster: null, userChannel: '' }));
      await Promise.all([first, second]);
      expect(inbox.items().map((x) => x.id)).toEqual(['b1']);
    });

    it("ignores user A's already-queued Pusher callbacks after logout and B's start", async () => {
      const startA = inbox.start();
      http.expectOne('/api/notifications').flush({ items: [n('a1')] });
      await vi.advanceTimersByTimeAsync(0);
      http.expectOne('/api/realtime/config').flush({ enabled: true, key: 'k', cluster: 'ap1', userChannel: 'private-user-A' });
      await startA;
      const a = fakes[0];
      session().end();
      session().token.set('tok-B');
      const startB = inbox.start(); // B: realtime off, so B relies on polling
      http.expectOne('/api/notifications').flush({ items: [n('b1')] });
      await vi.advanceTimersByTimeAsync(0);
      http.expectOne('/api/realtime/config').flush({ enabled: false, key: null, cluster: null, userChannel: '' });
      await startB;

      // A's callbacks that were already queued when A logged out now fire.
      a.connection.state = 'connected';
      a.handlers.get('ch:pusher:subscription_succeeded')!();
      a.handlers.get('conn:state_change')!({ current: 'connected' });
      a.handlers.get('ch:notification.created')!({ notificationId: 'x' });
      a.handlers.get('ch:pusher:subscription_error')!({ status: 403 });

      expect(inbox.live()).toBe(false); // B's polling is not suppressed
      http.expectNone('/api/notifications'); // no refetch triggered by A
      expect(inbox.items().map((x) => x.id)).toEqual(['b1']);
      await vi.advanceTimersByTimeAsync(environment.pollMs);
      http.expectOne('/api/notifications').flush({ items: [n('b1')] }); // B still polls
    });

    it("an old run's response does not clear the new run's loading state", async () => {
      const startA = inbox.start();
      const reqA = http.expectOne('/api/notifications');
      session().end();
      expect(inbox.loading()).toBe(false); // logout resets the indicator
      session().token.set('tok-B');
      const startB = inbox.start();
      const reqB = http.expectOne('/api/notifications');
      reqA.flush({ items: [n('a1')] });
      await vi.advanceTimersByTimeAsync(0);
      expect(inbox.loading()).toBe(true); // B's request is still pending
      reqB.flush({ items: [n('b1')] });
      await vi.advanceTimersByTimeAsync(0);
      expect(inbox.loading()).toBe(false);
      http.match('/api/realtime/config').forEach((r) => r.flush({ enabled: false, key: null, cluster: null, userChannel: '' }));
      await Promise.all([startA, startB]);
      expect(inbox.items().map((x) => x.id)).toEqual(['b1']);
    });

    it('ignores a markRead response that resolves after logout', async () => {
      inbox.items.set([n('a')]);
      const p = inbox.markRead(inbox.items()[0]);
      const req = http.expectOne('/api/notifications/a/read');
      session().end();
      req.flush({ id: 'a', isRead: true });
      await p;
      expect(inbox.items()).toEqual([]);
    });
  });

  it('marks all read', async () => {
    inbox.items.set([n('a'), n('b')]);
    const p = inbox.markAllRead();
    http.expectOne({ method: 'POST', url: '/api/notifications/read-all' }).flush({ updated: 2 });
    await p;
    expect(inbox.unread()).toBe(0);
  });
});

describe('load()', () => {
  it('exposes value, then a safe error message on failure', async () => {
    TestBed.configureTestingModule({});
    let fail = false;
    const data = TestBed.runInInjectionContext(() => load(() => (fail ? throwError(() => new Error('boom')) : of(42))));
    await data.reload();
    expect(data.value()).toBe(42);
    expect(data.loading()).toBe(false);

    fail = true;
    await data.reload();
    expect(data.error()).toBeTruthy();
    expect(data.value()).toBe(42);
  });
});
