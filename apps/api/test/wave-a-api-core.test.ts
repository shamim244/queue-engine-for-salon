import { describe, it, expect, beforeEach } from 'bun:test';
import { Elysia } from 'elysia';
import { salonRoutes } from '../src/routes/salon.routes';
import { queueRoutes } from '../src/routes/queue.routes';
import { repository, seedDemoData, memoryStore, salonCache } from '../src/db/repositories';
import { queueRepo } from '../src/db/repositories/queue.repo';
import { authService } from '../src/auth/auth-service';
import { cacheService, InMemoryCacheAdapter, RedisCacheAdapter } from '../src/cache/cache.service';
import { jobQueue } from '../src/worker/job-queue';
import { issueWalkinToken } from '../src/security/walkin-token';
import type { QueueTicket } from '../src/engine/types';

function makeTicket(overrides: Partial<QueueTicket>): QueueTicket {
  return {
    id: 'tkt-' + Math.random().toString(36).slice(2, 9),
    salonId: 'salon-a',
    stylistId: null,
    ticketNumber: 101,
    customerName: 'Test Client',
    customerPhone: '+91 98765 00099',
    serviceId: 'srv-1',
    serviceName: 'Haircut',
    selectedAddOns: [],
    totalPrice: 150,
    totalDurationMinutes: 20,
    status: 'WAITING',
    source: 'QR_SCAN',
    routingPreference: 'AUTO_FASTEST',
    estimatedWaitMinutes: 10,
    checkInTime: new Date().toISOString(),
    paymentStatus: 'PENDING',
    ...overrides,
  };
}

describe('Wave A: API Core Performance, Cache & Security Hardening', () => {
  let app: Elysia;
  let salonAId: string;
  let salonASlug: string;
  let salonAServiceId: string;
  let salonAStylistId: string;
  let salonBId: string;
  let salonBSlug: string;
  let orgAId: string;
  let ownerAToken: string;
  let ownerBToken: string;
  let staffBToken: string;
  let partnerToken: string;

  beforeEach(async () => {
    seedDemoData();
    await cacheService.clear();
    await authService.seedDefaultUsers();

    app = new Elysia().use(salonRoutes).use(queueRoutes);

    const ts = Date.now() + Math.floor(Math.random() * 10000);
    const orgA = await repository.createOrganization({
      name: `Org A ${ts}`,
      slug: `org-a-${ts}`,
      tier: 'PRO',
    });
    orgAId = orgA.id;

    const orgB = await repository.createOrganization({
      name: `Org B ${ts}`,
      slug: `org-b-${ts}`,
      tier: 'PRO',
    });

    const salonA = await repository.createSalon({
      name: `Salon A ${ts}`,
      slug: `salon-a-${ts}`,
      organizationId: orgA.id,
      phone: '+91 91111 00001',
      stylists: [{ name: 'Barber A1' }, { name: 'Barber A2' }],
      services: [
        { name: 'Cut A', basePrice: 200, estimatedDurationMinutes: 20, isAddOn: false },
        { name: 'Wash A', basePrice: 100, estimatedDurationMinutes: 10, isAddOn: true },
      ],
    });
    salonAId = salonA.id;
    salonASlug = salonA.slug;
    salonAServiceId = salonA.services[0].id;
    salonAStylistId = salonA.stylists[0].id;

    const salonB = await repository.createSalon({
      name: `Salon B ${ts}`,
      slug: `salon-b-${ts}`,
      organizationId: orgB.id,
      phone: '+91 91111 00002',
      stylists: [{ name: 'Barber B1' }],
      services: [{ name: 'Cut B', basePrice: 250, estimatedDurationMinutes: 25, isAddOn: false }],
    });
    salonBId = salonB.id;
    salonBSlug = salonB.slug;

    const ownerA = await authService.createUser({
      username: `own_a_${ts}`,
      password: 'Password@123',
      role: 'SALON_OWNER',
      salonId: salonA.id,
      organizationId: orgA.id,
    });
    ownerAToken = (await authService.createSession(ownerA.id)).token;

    const ownerB = await authService.createUser({
      username: `own_b_${ts}`,
      password: 'Password@123',
      role: 'SALON_OWNER',
      salonId: salonB.id,
      organizationId: orgB.id,
    });
    ownerBToken = (await authService.createSession(ownerB.id)).token;

    const staffB = await authService.createUser({
      username: `stf_b_${ts}`,
      password: 'Password@123',
      role: 'STAFF',
      salonId: salonB.id,
      organizationId: orgB.id,
    });
    staffBToken = (await authService.createSession(staffB.id)).token;

    const partner = await authService.createUser({
      username: `prt_${ts}`,
      password: 'Password@123',
      role: 'PARTNER',
    });
    partnerToken = (await authService.createSession(partner.id)).token;
  });

  it('isolates enrichTicketsIntelligence strictly per salon (including mixed batches and groomingTags)', async () => {
    const sharedPhone = '+91 98888 12345';

    memoryStore.tickets.set(
      'hist-a-1',
      makeTicket({
        id: 'hist-a-1',
        salonId: salonAId,
        customerPhone: sharedPhone,
        serviceName: 'Royal Shave A',
        status: 'COMPLETED',
        completedTime: new Date(Date.now() - 86400000).toISOString(),
        groomingTags: ['SecretTagA'],
      })
    );
    memoryStore.tickets.set(
      'hist-a-2',
      makeTicket({
        id: 'hist-a-2',
        salonId: salonAId,
        customerPhone: sharedPhone,
        serviceName: 'Executive Cut A',
        status: 'COMPLETED',
        completedTime: new Date(Date.now() - 3600000).toISOString(),
      })
    );

    const waitingA = makeTicket({ id: 'wait-a', salonId: salonAId, customerPhone: sharedPhone });
    const waitingB = makeTicket({ id: 'wait-b', salonId: salonBId, customerPhone: sharedPhone });

    await queueRepo.enrichTicketsIntelligence([waitingA, waitingB]);

    expect(waitingA.visitCount).toBe(3);
    expect(waitingA.lastServiceName).toBe('Executive Cut A');
    expect(waitingA.groomingTags).toEqual(['SecretTagA']);

    // Salon B MUST see zero history or tags from Salon A
    expect(waitingB.visitCount).toBe(1);
    expect(waitingB.lastVisitedAt).toBeNull();
    expect(waitingB.lastServiceName).toBeNull();
    expect(waitingB.groomingTags).toBeUndefined();
  });

  it('counts active tickets accurately via countActiveTickets and countActiveTicketsBySalon', async () => {
    memoryStore.tickets.set('c1', makeTicket({ id: 'c1', salonId: salonAId, status: 'WAITING' }));
    memoryStore.tickets.set('c2', makeTicket({ id: 'c2', salonId: salonAId, status: 'IN_CHAIR' }));
    memoryStore.tickets.set('c3', makeTicket({ id: 'c3', salonId: salonAId, status: 'PAUSED' }));
    memoryStore.tickets.set('c4', makeTicket({ id: 'c4', salonId: salonAId, status: 'COMPLETED' }));
    memoryStore.tickets.set('c5', makeTicket({ id: 'c5', salonId: salonAId, status: 'EXPIRED' }));
    memoryStore.tickets.set('c6', makeTicket({ id: 'c6', salonId: salonBId, status: 'SUMMONED' }));

    expect(await queueRepo.countActiveTickets(salonAId)).toBe(3);
    expect(await queueRepo.countActiveTickets(salonBId)).toBe(1);

    const map = await queueRepo.countActiveTicketsBySalon();
    expect(map.get(salonAId)).toBe(3);
    expect(map.get(salonBId)).toBe(1);
  });

  it('evicts paired id and slug entries in invalidateSalonCache (read-before-delete fix)', async () => {
    const salon = (await repository.getSalonById(salonAId))!;
    salonCache.set(salon.id, { salon, cachedAt: Date.now() });
    salonCache.set(salon.slug, { salon, cachedAt: Date.now() });
    await cacheService.set(`salon:catalog:${salon.id}`, salon, 60);
    await cacheService.set(`salon:catalog:${salon.slug}`, salon, 60);

    await repository.invalidateSalonCache(salon.id);

    expect(salonCache.has(salon.id)).toBe(false);
    expect(salonCache.has(salon.slug)).toBe(false);
    expect(await cacheService.get(`salon:catalog:${salon.id}`)).toBeNull();
    expect(await cacheService.get(`salon:catalog:${salon.slug}`)).toBeNull();
  });

  it('incrWithTtl increments atomically with TTL preservation in memory and Lua eval in Redis adapter', async () => {
    const mem = new InMemoryCacheAdapter();
    expect(await mem.incrWithTtl('rl:test', 1)).toBe(1);
    expect(await mem.incrWithTtl('rl:test', 1)).toBe(2);
    await new Promise((r) => setTimeout(r, 1100));
    expect(await mem.incrWithTtl('rl:test', 1)).toBe(1);

    // Verify RedisCacheAdapter uses single atomic eval (not separate incr + expire)
    const adapter = new RedisCacheAdapter('');
    let evalCalls = 0;
    let capturedScript = '';
    let capturedArgs: any[] = [];
    (adapter as any).isConnected = true;
    (adapter as any).client = {
      status: 'ready',
      eval: async (script: string, numKeys: number, ...args: any[]) => {
        evalCalls++;
        capturedScript = script;
        capturedArgs = [numKeys, ...args];
        return 1;
      },
      incr: async () => {
        throw new Error('Should not call separate incr()');
      },
      expire: async () => {
        throw new Error('Should not call separate expire()');
      },
    };

    const next = await adapter.incrWithTtl('queue:seq:salon:2026-01-01', 120);
    expect(next).toBe(1);
    expect(evalCalls).toBe(1);
    expect(capturedScript).toContain("redis.call('INCR'");
    expect(capturedScript).toContain("redis.call('EXPIRE'");
    expect(capturedArgs).toEqual([1, 'queue:seq:salon:2026-01-01', 120]);
  });

  it('GET /api/salons/:id uses lightweight countActiveTickets, returns 404 on missing, and sets safe Cache-Control', async () => {
    memoryStore.tickets.set('g1', makeTicket({ id: 'g1', salonId: salonAId, status: 'WAITING' }));
    memoryStore.tickets.set('g2', makeTicket({ id: 'g2', salonId: salonAId, status: 'COMPLETED' }));

    const pubRes = await app.handle(new Request(`http://localhost/api/salons/${salonASlug}`));
    expect(pubRes.status).toBe(200);
    expect(pubRes.headers.get('cache-control')).toBe('public, max-age=15, stale-while-revalidate=30');
    const pubData = await pubRes.json();
    expect(pubData.activeQueueCount).toBe(1);

    const authRes = await app.handle(
      new Request(`http://localhost/api/salons/${salonASlug}`, {
        headers: { Authorization: `Bearer ${ownerAToken}` },
      })
    );
    expect(authRes.status).toBe(200);
    expect(authRes.headers.get('cache-control')).toBe('private, no-store');

    const missRes = await app.handle(new Request('http://localhost/api/salons/does-not-exist-xyz'));
    expect(missRes.status).toBe(404);
  });

  it('hardens POST /api/salons/register against unauth/cross-tenant organizationId binding and PATCH mass assignment', async () => {
    // 1. Unauthenticated caller supplying existing organizationId -> 401
    const unauthOrgRes = await app.handle(
      new Request('http://localhost/api/salons/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Hijack Branch',
          phone: '+91 90000 00001',
          organizationId: orgAId,
        }),
      })
    );
    expect(unauthOrgRes.status).toBe(401);

    // 2. Owner of Org B trying to register under Org A -> 403
    const crossOrgRes = await app.handle(
      new Request('http://localhost/api/salons/register', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${ownerBToken}`,
        },
        body: JSON.stringify({
          name: 'Cross Tenant Branch',
          phone: '+91 90000 00002',
          organizationId: orgAId,
        }),
      })
    );
    expect(crossOrgRes.status).toBe(403);

    // 3. Owner of Org A registering branch under Org A -> 200
    const legitOrgRes = await app.handle(
      new Request('http://localhost/api/salons/register', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${ownerAToken}`,
        },
        body: JSON.stringify({
          name: 'Legit Branch A2',
          phone: '+91 90000 00003',
          organizationId: orgAId,
        }),
      })
    );
    expect(legitOrgRes.status).toBe(200);

    // 4. PATCH /api/salons/:id ignores disallowed mass-assignment fields
    const patchRes = await app.handle(
      new Request(`http://localhost/api/salons/${salonAId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${ownerAToken}`,
        },
        body: JSON.stringify({
          name: 'Renamed Salon A',
          organizationId: 'org-evil-tamper',
          slug: 'evil-slug-tamper',
          id: 'evil-id-tamper',
        }),
      })
    );
    expect(patchRes.status).toBe(200);
    const updated = await repository.getSalonById(salonAId, { skipCache: true });
    expect(updated?.name).toBe('Renamed Salon A');
    expect(updated?.organizationId).toBe(orgAId);
    expect(updated?.slug).toBe(salonASlug);
  });

  it('blocks cross-tenant staff/owner and non-staff IN_CHAIR mutations on queue action routes', async () => {
    const waitingTicket = makeTicket({
      id: 'tkt-wait-sec',
      salonId: salonAId,
      serviceId: salonAServiceId,
      customerPhone: '+91 97777 00001',
      status: 'WAITING',
    });
    const chairTicket = makeTicket({
      id: 'tkt-chair-sec',
      salonId: salonAId,
      serviceId: salonAServiceId,
      stylistId: salonAStylistId,
      customerPhone: '+91 97777 00002',
      status: 'IN_CHAIR',
    });
    memoryStore.tickets.set(waitingTicket.id, waitingTicket);
    memoryStore.tickets.set(chairTicket.id, chairTicket);

    const actions = [
      { path: '/api/queue/cancel', body: (id: string) => ({ ticketId: id }) },
      { path: '/api/queue/switch-preference', body: (id: string) => ({ ticketId: id, stylistId: null }) },
      { path: '/api/queue/pause', body: (id: string) => ({ ticketId: id, reason: 'Errand' }) },
      { path: '/api/queue/resume', body: (id: string) => ({ ticketId: id }) },
      { path: '/api/queue/update-services', body: (id: string) => ({ ticketId: id, addOnIds: [] }) },
    ];

    // Cross-tenant staff, cross-tenant owner, and partner MUST get 403 on WAITING ticket
    for (const token of [staffBToken, ownerBToken, partnerToken]) {
      for (const act of actions) {
        const res = await app.handle(
          new Request(`http://localhost${act.path}`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify(act.body(waitingTicket.id)),
          })
        );
        expect(res.status).toBe(403);
      }
    }

    // Unauthenticated requests MUST fail closed with 401 across all 5 actions (F-04)
    for (const act of actions) {
      const res = await app.handle(
        new Request(`http://localhost${act.path}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(act.body(chairTicket.id)),
        })
      );
      expect(res.status).toBe(401);
    }

    const chairWalkinToken = issueWalkinToken({
      ticketId: chairTicket.id,
      salonId: chairTicket.salonId,
      phone: chairTicket.customerPhone,
    });
    const waitingWalkinToken = issueWalkinToken({
      ticketId: waitingTicket.id,
      salonId: waitingTicket.salonId,
      phone: waitingTicket.customerPhone,
    });

    // Walk-in guest with valid token MUST get 403 on IN_CHAIR ticket across all 5 actions
    for (const act of actions) {
      const res = await app.handle(
        new Request(`http://localhost${act.path}`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Walkin-Token': chairWalkinToken,
          },
          body: JSON.stringify(act.body(chairTicket.id)),
        })
      );
      expect(res.status).toBe(403);
    }

    // Walk-in guest with valid token can still pause their WAITING ticket
    const guestPauseRes = await app.handle(
      new Request('http://localhost/api/queue/pause', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Walkin-Token': waitingWalkinToken,
        },
        body: JSON.stringify({ ticketId: waitingTicket.id, reason: 'Quick chai' }),
      })
    );
    expect(guestPauseRes.status).toBe(200);

    // Matching salon owner CAN resume/cancel their own salon ticket
    const ownerResumeRes = await app.handle(
      new Request('http://localhost/api/queue/resume', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${ownerAToken}`,
        },
        body: JSON.stringify({ ticketId: waitingTicket.id }),
      })
    );
    expect(ownerResumeRes.status).toBe(200);
  });

  it('startWorker and stopWorker work cleanly with adaptive timeout loop', async () => {
    let ran = false;
    jobQueue.registerHandler('WAVE_A_TEST', async () => {
      ran = true;
    });
    await jobQueue.enqueue('WAVE_A_TEST', { ok: true });
    jobQueue.startWorker(50);
    await new Promise((r) => setTimeout(r, 120));
    jobQueue.stopWorker();
    expect(ran).toBe(true);
  });

  it('getAllSalons returns all salons with stylists and services intact', async () => {
    const salons = await repository.getAllSalons();
    const a = salons.find((s) => s.id === salonAId);
    const b = salons.find((s) => s.id === salonBId);
    expect(a?.stylists.length).toBe(2);
    expect(a?.services.length).toBe(2);
    expect(b?.stylists.length).toBe(1);
    expect(b?.services.length).toBe(1);
  });
});
