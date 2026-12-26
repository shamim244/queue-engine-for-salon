import { describe, it, expect, beforeEach } from 'bun:test';
import { Elysia } from 'elysia';
import { queueRoutes } from '../src/routes/queue.routes';
import { authRoutes } from '../src/routes/auth.routes';
import { appointmentRoutes } from '../src/routes/appointments';
import { salonRoutes } from '../src/routes/salon.routes';
import { adminRoutes } from '../src/routes/admin.routes';
import { repository, seedDemoData } from '../src/db/repository';
import { authService } from '../src/auth/auth-service';
import { queueEngine } from '../src/engine/queue-engine';
import { calculateWaitTimes } from '../src/engine/wait-time';
import { cacheService } from '../src/cache/cache.service';
import { websocketHub } from '../src/websocket/hub';
import { executeMidnightQueueReset, registerResetHandler } from '../src/worker/handlers/reset.handler';
import {
  DEFAULT_TIMEZONE,
  addDaysToDateStr,
  computeTicketExpiryUtc,
  getIstDayUtcRange,
  getSalonBusinessDate,
  parseSalonDateTimeToUtc,
} from '../src/utils/timezone';
import type { Appointment } from '../src/engine/types';

function makeApp() {
  return new Elysia()
    .use(authRoutes)
    .use(queueRoutes)
    .use(appointmentRoutes)
    .use(salonRoutes)
    .use(adminRoutes);
}

let ipCounter = 10;
function nextIp() {
  ipCounter += 1;
  return `10.77.${Math.floor(ipCounter / 250)}.${(ipCounter % 250) + 1}`;
}

async function registerOrLoginCustomer(app: Elysia, idx: string, phone: string) {
  const username = `cust_exp_${idx}`;
  const password = 'Password@123';
  const regRes = await app.handle(
    new Request('http://localhost/api/auth/customer/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: `Test Customer ${idx}`,
        phone,
        username,
        email: `${username}@example.com`,
        password,
      }),
    })
  );
  if (regRes.status === 200) {
    return await regRes.json();
  }
  const loginRes = await app.handle(
    new Request('http://localhost/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: username, password }),
    })
  );
  return await loginRes.json();
}

describe('IST Same-Day Expiry, Duplicate-Join Guard, PII Masking & Appointment Isolation', () => {
  const app = makeApp();
  let staffToken = '';
  let otherSalonStaffToken = '';
  let adminToken = '';

  beforeEach(async () => {
    seedDemoData();
    await authService.seedDefaultUsers();
    registerResetHandler();

    // Clear sweep keys so tests remain deterministic
    await cacheService.del('queue:expiry_sweep:salon-rural-01');
    await cacheService.del('queue:expiry_sweep:ramesh-barber-id');
    await cacheService.del('queue:expiry_sweep:all');
    const istToday = getSalonBusinessDate(DEFAULT_TIMEZONE);
    await cacheService.del(`lock:nightly_reset:${istToday}`);
    await cacheService.del(`lock:nightly_reset:${istToday}:salon-rural-01`);
    await cacheService.del(`lock:nightly_reset:${istToday}:ramesh-barber-id`);

    const loginStaff = await app.handle(
      new Request('http://localhost/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: 'ramesh', password: 'Ramesh@123' }),
      })
    );
    const staffData = await loginStaff.json();
    staffToken = staffData.token;
    expect(staffToken).toBeTruthy();

    if (!(await authService.getUserByUsername('foreign_staff'))) {
      await authService.createUser({
        username: 'foreign_staff',
        password: 'Password@123',
        fullName: 'Foreign Salon Barber',
        role: 'STAFF',
        salonId: 'salon-foreign-99',
      });
    }
    const loginOther = await app.handle(
      new Request('http://localhost/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: 'foreign_staff', password: 'Password@123' }),
      })
    );
    const otherData = await loginOther.json();
    otherSalonStaffToken = otherData.token;
    expect(otherSalonStaffToken).toBeTruthy();

    const loginAdmin = await app.handle(
      new Request('http://localhost/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: 'admin', password: 'Admin@123' }),
      })
    );
    const adminData = await loginAdmin.json();
    adminToken = adminData.token;
    expect(adminToken).toBeTruthy();
  });

  describe('1. IST Timezone Helpers & Cache Atomicity', () => {
    it('computes 23:59:59+05:30 as 18:29:59Z UTC ISO across IST rollover boundaries', () => {
      const midDayUtc = new Date('2026-06-15T10:00:00.000Z'); // 15:30 IST on 2026-06-15
      expect(getSalonBusinessDate('Asia/Kolkata', midDayUtc)).toBe('2026-06-15');
      expect(
        computeTicketExpiryUtc({ timezone: 'Asia/Kolkata', closingTime: '23:59', now: midDayUtc })
      ).toBe('2026-06-15T18:29:59.000Z');

      // 19:00 UTC on 2026-06-15 is 00:30 IST on 2026-06-16
      const postMidnightIst = new Date('2026-06-15T19:00:00.000Z');
      expect(getSalonBusinessDate('Asia/Kolkata', postMidnightIst)).toBe('2026-06-16');
      expect(
        computeTicketExpiryUtc({ timezone: 'Asia/Kolkata', closingTime: '23:59', now: postMidnightIst })
      ).toBe('2026-06-16T18:29:59.000Z');

      const range = getIstDayUtcRange('2026-06-15', 'Asia/Kolkata');
      expect(range.startUtc).toBe('2026-06-14T18:30:00.000Z');
      expect(range.endUtc).toBe('2026-06-15T18:30:00.000Z');

      expect(parseSalonDateTimeToUtc('2026-06-15', '14:30', 'Asia/Kolkata').toISOString()).toBe(
        '2026-06-15T09:00:00.000Z'
      );
      expect(addDaysToDateStr('2026-06-15', -1)).toBe('2026-06-14');
    });

    it('supports atomic setNx and incrWithTtl on cacheService', async () => {
      const k = `test:setnx:${Date.now()}`;
      expect(await cacheService.setNx(k, { ok: true }, 30)).toBe(true);
      expect(await cacheService.setNx(k, { ok: false }, 30)).toBe(false);
      await cacheService.del(k);
      expect(await cacheService.setNx(k, { ok: true }, 30)).toBe(true);
      await cacheService.del(k);

      const cntKey = `test:incr:${Date.now()}`;
      expect(await cacheService.incrWithTtl(cntKey, 30)).toBe(1);
      expect(await cacheService.incrWithTtl(cntKey, 30)).toBe(2);
      await cacheService.del(cntKey);
    });
  });

  describe('2. Lazy Expiry Engine, Throttle, Cache Cleanup & WebSocket Slug Broadcast', () => {
    it('expires non-exempt overdue WAITING/SUMMONED/SOFT_BUMPED/PAUSED tickets while preserving IN_CHAIR and doNotExpire=true', async () => {
      const salon = (await repository.getSalonById('salon-rural-01'))!;
      const wsEvents: any[] = [];
      const wsClientId = `ws-test-${Date.now()}`;
      websocketHub.registerAlias(salon.id, salon.slug);
      websocketHub.addClient(wsClientId, salon.slug, (msg) => wsEvents.push(JSON.parse(msg)));

      try {
        const pastExpiry = new Date(Date.now() - 10 * 60 * 1000).toISOString();
        const pastCheckIn = new Date(Date.now() - 14 * 60 * 60 * 1000).toISOString();

        const makeTicket = (id: string, phone: string, status: any, doNotExpire = false) =>
          repository.createTicket({
            id,
            salonId: salon.id,
            ticketNumber: Math.floor(Math.random() * 900) + 100,
            customerName: id,
            customerPhone: phone,
            serviceId: salon.services[0].id,
            serviceName: salon.services[0].name,
            totalPrice: 100,
            totalDurationMinutes: 15,
            status,
            source: 'QR_SCAN',
            estimatedWaitMinutes: 5,
            checkInTime: pastCheckIn,
            paymentStatus: 'PENDING',
            expiresAt: pastExpiry,
            doNotExpire,
          });

        await makeTicket('exp-wait', '9811100001', 'WAITING');
        await makeTicket('exp-summon', '9811100002', 'SUMMONED');
        await makeTicket('exp-bump', '9811100003', 'SOFT_BUMPED');
        await makeTicket('exp-pause', '9811100004', 'PAUSED');
        await makeTicket('keep-chair', '9811100005', 'IN_CHAIR');
        await makeTicket('keep-pin', '9811100006', 'WAITING', true);

        // Cached active customer keys should exist before sweep
        expect(await cacheService.get(`queue:active_customer:${salon.id}:9811100001`)).toBeTruthy();

        // Trigger via getActiveTickets -> lazy expireOverdueTickets
        const active = await repository.getActiveTickets(salon.id);
        const activeIds = active.map((t) => t.id);

        expect(activeIds).not.toContain('exp-wait');
        expect(activeIds).not.toContain('exp-summon');
        expect(activeIds).not.toContain('exp-bump');
        expect(activeIds).not.toContain('exp-pause');
        expect(activeIds).toContain('keep-chair');
        expect(activeIds).toContain('keep-pin');

        expect((await repository.getTicketById('exp-wait'))?.status).toBe('EXPIRED');
        expect((await repository.getTicketById('exp-pause'))?.status).toBe('EXPIRED');
        expect((await repository.getTicketById('exp-wait'))?.expiredAt).toBeTruthy();

        // Cleared from Redis/cache
        expect(await cacheService.get(`queue:active_customer:${salon.id}:9811100001`)).toBeNull();
        expect(await cacheService.get(`queue:active_customer:${salon.id}:9811100006`)).toBeTruthy();

        // Slug-subscribed WS received TICKET_EXPIRED & QUEUE_UPDATED
        expect(wsEvents.some((e) => e.type === 'TICKET_EXPIRED')).toBe(true);
        expect(wsEvents.some((e) => e.type === 'QUEUE_UPDATED')).toBe(true);

        // Second sweep within 45s is throttled unless force=true
        await makeTicket('exp-throttled', '9811100007', 'WAITING');
        const throttledRes = await queueEngine.expireOverdueTickets(salon.id);
        expect(throttledRes.expiredCount).toBe(0);

        const forcedRes = await queueEngine.expireOverdueTickets(salon.id, { force: true });
        expect(forcedRes.expiredCount).toBeGreaterThanOrEqual(1);
        expect((await repository.getTicketById('exp-throttled'))?.status).toBe('EXPIRED');
      } finally {
        websocketHub.removeClient(wsClientId);
      }
    });
  });

  describe('3. Nightly Reset Carry-Over, Idempotency Lock & Appointment Isolation', () => {
    it('advances carryOverCount on doNotExpire=true, expires stale PAUSED/WAITING, acquires day lock, and never touches appointments', async () => {
      const salon = (await repository.getSalonById('salon-rural-01'))!;
      const yesterday = addDaysToDateStr(getSalonBusinessDate(DEFAULT_TIMEZONE), -1);
      const oldCheckIn = new Date(Date.now() - 18 * 60 * 60 * 1000).toISOString();

      await repository.createTicket({
        id: 'nightly-paused-exp',
        salonId: salon.id,
        ticketNumber: 501,
        customerName: 'Paused Guest',
        customerPhone: '9822200001',
        serviceId: salon.services[0].id,
        serviceName: salon.services[0].name,
        totalPrice: 100,
        totalDurationMinutes: 15,
        status: 'PAUSED',
        source: 'QR_SCAN',
        estimatedWaitMinutes: 0,
        checkInTime: oldCheckIn,
        paymentStatus: 'PENDING',
        salonDate: yesterday,
      });

      await repository.createTicket({
        id: 'nightly-pinned',
        salonId: salon.id,
        ticketNumber: 502,
        customerName: 'VIP Carryover',
        customerPhone: '9822200002',
        serviceId: salon.services[0].id,
        serviceName: salon.services[0].name,
        totalPrice: 100,
        totalDurationMinutes: 15,
        status: 'WAITING',
        source: 'QR_SCAN',
        estimatedWaitMinutes: 0,
        checkInTime: oldCheckIn,
        paymentStatus: 'PENDING',
        doNotExpire: true,
        carryOverCount: 0,
        salonDate: yesterday,
        expiresAt: null,
      });

      const appt: Appointment = {
        id: 'appt-iso-1',
        salonId: salon.id,
        stylistId: salon.stylists[0]?.id || null,
        customerName: 'Booked Client',
        customerPhone: '9822200003',
        serviceId: salon.services[0].id,
        serviceName: salon.services[0].name,
        scheduledDate: yesterday,
        slotStartTime: '11:00',
        slotEndTime: '11:30',
        durationMinutes: 30,
        advanceAmount: 50,
        totalPrice: 100,
        paymentMethod: 'RAZORPAY',
        escrowStatus: 'HELD',
        status: 'CONFIRMED',
      };
      await repository.createAppointment(appt);

      const firstRun = await executeMidnightQueueReset({ salonId: salon.id, cutoffHours: 12 });
      expect(firstRun.success).toBe(true);
      expect(firstRun.skipped).toBeUndefined();
      expect(firstRun.expiredCount).toBeGreaterThanOrEqual(1);
      expect(firstRun.carriedOverCount).toBeGreaterThanOrEqual(1);

      expect((await repository.getTicketById('nightly-paused-exp'))?.status).toBe('EXPIRED');
      const pinned = await repository.getTicketById('nightly-pinned');
      expect(pinned?.status).toBe('WAITING');
      expect(pinned?.carryOverCount).toBe(1);
      expect(pinned?.salonDate).toBe(getSalonBusinessDate(DEFAULT_TIMEZONE));

      // Appointment MUST NOT be expired or modified
      expect((await repository.getAppointmentById('appt-iso-1'))?.status).toBe('CONFIRMED');

      // Immediate second call without force is skipped via lock:nightly_reset
      const secondRun = await executeMidnightQueueReset({ salonId: salon.id, cutoffHours: 12 });
      expect(secondRun.skipped).toBe(true);
      expect(secondRun.expiredCount).toBe(0);
    });
  });

  describe('4. Duplicate-Join Guard (409), Session Binding & Re-Join After Terminal Status', () => {
    it('handles null customerPhone safely in queueEngine.checkIn and rejects duplicate active HTTP check-ins with 409', async () => {
      const salon = (await repository.getSalonById('salon-rural-01'))!;
      const walkinNull = await queueEngine.checkIn({
        salonSlug: salon.slug,
        customerName: 'Null Phone Guest',
        customerPhone: null as any,
        serviceId: salon.services[0].id,
      });
      expect(walkinNull.customerPhone).toBe('');
      expect(walkinNull.status).toBe('WAITING');

      const cust = await registerOrLoginCustomer(app, 'dup1', '9833300001');
      const join1 = await app.handle(
        new Request('http://localhost/api/queue/checkin', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${cust.token}`,
            'x-forwarded-for': nextIp(),
          },
          body: JSON.stringify({
            salonSlug: salon.slug,
            customerName: 'Dup One',
            customerPhone: '9833300001',
            serviceId: salon.services[0].id,
          }),
        })
      );
      expect(join1.status).toBe(200);
      const join1Data = await join1.json();
      expect(join1Data.ticket.customerId).toBe(cust.user.id);
      expect(join1Data.ticket.salonDate).toBe(getSalonBusinessDate(DEFAULT_TIMEZONE));

      // Duplicate check-in across raw vs +91 phone & across PAUSED state returns 409 DUPLICATE_ACTIVE_TICKET
      await queueEngine.pauseTicket(join1Data.ticket.id, 'Chai break');
      const dupPaused = await app.handle(
        new Request('http://localhost/api/queue/checkin', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-forwarded-for': nextIp(),
          },
          body: JSON.stringify({
            salonSlug: salon.slug,
            customerName: 'Dup One Again',
            customerPhone: '+91 98333 00001',
            serviceId: salon.services[0].id,
          }),
        })
      );
      expect(dupPaused.status).toBe(409);
      const dupData = await dupPaused.json();
      expect(dupData.code).toBe('DUPLICATE_ACTIVE_TICKET');
      expect(dupData.activeTicket.id).toBe(join1Data.ticket.id);

      // Once cancelled / terminal, customer can re-join cleanly
      await queueEngine.cancelTicket(join1Data.ticket.id, 'Done', true);
      const rejoin = await app.handle(
        new Request('http://localhost/api/queue/checkin', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${cust.token}`,
            'x-forwarded-for': nextIp(),
          },
          body: JSON.stringify({
            salonSlug: salon.slug,
            customerName: 'Dup One Rejoin',
            customerPhone: '9833300001',
            serviceId: salon.services[0].id,
          }),
        })
      );
      expect(rejoin.status).toBe(200);
    });

    it('allows walk-in check-in even when the same customer has an active CONFIRMED appointment', async () => {
      const salon = (await repository.getSalonById('salon-rural-01'))!;
      await repository.createAppointment({
        id: 'appt-walkin-iso',
        salonId: salon.id,
        stylistId: salon.stylists[0]?.id || null,
        customerName: 'Walkin Plus Appt',
        customerPhone: '9844400001',
        serviceId: salon.services[0].id,
        serviceName: salon.services[0].name,
        scheduledDate: addDaysToDateStr(getSalonBusinessDate(DEFAULT_TIMEZONE), 1),
        slotStartTime: '17:00',
        slotEndTime: '17:30',
        durationMinutes: 30,
        advanceAmount: 0,
        totalPrice: 100,
        paymentMethod: 'PAY_AT_SALON',
        escrowStatus: 'HELD',
        status: 'CONFIRMED',
      });

      const res = await app.handle(
        new Request('http://localhost/api/queue/checkin', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-forwarded-for': nextIp() },
          body: JSON.stringify({
            salonSlug: salon.slug,
            customerName: 'Walkin Plus Appt',
            customerPhone: '9844400001',
            serviceId: salon.services[0].id,
          }),
        })
      );
      expect(res.status).toBe(200);
    });
  });

  describe('5. Consumer Restore (/my-active), Customer Lookup (/customer/:phone) & PII Masking (/active/:salonId)', () => {
    it('enforces 401 on /my-active and returns activeTickets across salons + PAUSED + isMine + masks public phones', async () => {
      const unauth = await app.handle(new Request('http://localhost/api/queue/my-active'));
      expect(unauth.status).toBe(401);

      const salon = (await repository.getSalonById('salon-rural-01'))!;
      const cust = await registerOrLoginCustomer(app, 'restore1', '9855500001');
      const otherTicket = await queueEngine.checkIn({
        salonSlug: salon.slug,
        customerName: 'Another Guest',
        customerPhone: '9855500009',
        serviceId: salon.services[0].id,
      });

      const joinRes = await app.handle(
        new Request('http://localhost/api/queue/checkin', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${cust.token}`,
            'x-forwarded-for': nextIp(),
          },
          body: JSON.stringify({
            salonSlug: salon.slug,
            customerName: 'Restore Client',
            customerPhone: '9855500001',
            serviceId: salon.services[0].id,
          }),
        })
      );
      const { ticket: myTicket, walkinToken } = await joinRes.json();
      expect(typeof walkinToken).toBe('string');
      await queueEngine.updateTicketNotes(myTicket.id, {
        notes: 'Mid fade with scissor trim',
        groomingTags: ['mid-fade'],
      });
      await queueEngine.pauseTicket(myTicket.id, 'Stepped out');

      // Consumer restore with ?slug=
      const myActiveRes = await app.handle(
        new Request(`http://localhost/api/queue/my-active?slug=${salon.slug}`, {
          headers: { Authorization: `Bearer ${cust.token}` },
        })
      );
      expect(myActiveRes.status).toBe(200);
      const myActiveData = await myActiveRes.json();
      expect(myActiveData.success).toBe(true);
      expect(myActiveData.activeTicketForSalon?.id).toBe(myTicket.id);
      expect(myActiveData.activeTicketForSalon?.status).toBe('PAUSED');
      expect(myActiveData.activeTicketForSalon?.isMine).toBe(true);

      // Authenticated owner GET /api/queue/customer/:phone includes PAUSED, notes, groomingTags, activeTickets
      const histAuthRes = await app.handle(
        new Request('http://localhost/api/queue/customer/9855500001', {
          headers: { Authorization: `Bearer ${cust.token}` },
        })
      );
      expect(histAuthRes.status).toBe(200);
      const histAuthData = await histAuthRes.json();
      expect(histAuthData.activeTicket?.id).toBe(myTicket.id);
      expect(histAuthData.activeTickets?.length).toBeGreaterThanOrEqual(1);
      expect(histAuthData.activeTicket?.notes).toBe('Mid fade with scissor trim');
      expect(histAuthData.activeTicket?.groomingTags).toEqual(['mid-fade']);

      // Unauthenticated GET /api/queue/customer/:phone fails closed with 401 (F-02)
      const histAnonRes = await app.handle(
        new Request('http://localhost/api/queue/customer/9855500001')
      );
      expect(histAnonRes.status).toBe(401);

      // Walk-in token GET /api/queue/customer/:phone returns salon-scoped recovery while stripping notes/groomingTags & masking phone
      const histWalkinRes = await app.handle(
        new Request('http://localhost/api/queue/customer/9855500001', {
          headers: { 'X-Walkin-Token': walkinToken },
        })
      );
      expect(histWalkinRes.status).toBe(200);
      const histWalkinData = await histWalkinRes.json();
      expect(histWalkinData.activeTicket?.id).toBe(myTicket.id);
      expect(histWalkinData.activeTicket?.customerPhone).toContain('***');
      expect(histWalkinData.activeTicket?.notes).toBeUndefined();
      expect(histWalkinData.activeTicket?.groomingTags).toBeUndefined();
      expect(histWalkinData.phone).toContain('***');

      // Cross-tenant foreign staff GET /api/queue/customer/:phone filters out tickets from unauthorized salons
      const histForeignRes = await app.handle(
        new Request('http://localhost/api/queue/customer/9855500001', {
          headers: { Authorization: `Bearer ${otherSalonStaffToken}` },
        })
      );
      expect(histForeignRes.status).toBe(200);
      const histForeignData = await histForeignRes.json();
      expect(histForeignData.activeTicket).toBeNull();
      expect(histForeignData.activeTickets).toEqual([]);
      expect(histForeignData.history).toEqual([]);

      // GET /api/queue/ticket/:ticketId masks PII & omits notes/groomingTags unless owner or authorized salon staff
      const ticketAnonRes = await app.handle(
        new Request(`http://localhost/api/queue/ticket/${myTicket.id}`)
      );
      expect(ticketAnonRes.status).toBe(200);
      const ticketAnon = await ticketAnonRes.json();
      expect(ticketAnon.customerPhone).toContain('***');
      expect(ticketAnon.notes).toBeUndefined();
      expect(ticketAnon.groomingTags).toBeUndefined();
      expect(ticketAnon.isMine).toBe(false);

      const ticketForeignRes = await app.handle(
        new Request(`http://localhost/api/queue/ticket/${myTicket.id}`, {
          headers: { Authorization: `Bearer ${otherSalonStaffToken}` },
        })
      );
      const ticketForeign = await ticketForeignRes.json();
      expect(ticketForeign.customerPhone).toContain('***');
      expect(ticketForeign.notes).toBeUndefined();

      const ticketOwnerRes = await app.handle(
        new Request(`http://localhost/api/queue/ticket/${myTicket.id}`, {
          headers: { Authorization: `Bearer ${cust.token}` },
        })
      );
      const ticketOwner = await ticketOwnerRes.json();
      expect(ticketOwner.customerPhone).toBe('+919855500001');
      expect(ticketOwner.notes).toBe('Mid fade with scissor trim');
      expect(ticketOwner.groomingTags).toEqual(['mid-fade']);
      expect(ticketOwner.isMine).toBe(true);

      const ticketStaffRes = await app.handle(
        new Request(`http://localhost/api/queue/ticket/${myTicket.id}`, {
          headers: { Authorization: `Bearer ${staffToken}` },
        })
      );
      const ticketStaff = await ticketStaffRes.json();
      expect(ticketStaff.customerPhone).toBe('+919855500001');
      expect(ticketStaff.notes).toBe('Mid fade with scissor trim');

      // Public GET /api/queue/active masks all phones without leaking memoryStore mutation
      const publicRes = await app.handle(new Request('http://localhost/api/queue/active/salon-rural-01'));
      const publicData = await publicRes.json();
      const pubMine = publicData.tickets.find((t: any) => t.id === myTicket.id);
      const pubOther = publicData.tickets.find((t: any) => t.id === otherTicket.id);
      expect(pubMine.customerPhone).toContain('***');
      expect(pubMine.customerPhone).not.toContain('9855500001');
      expect(pubMine.isMine).toBe(false);
      expect(pubOther.customerPhone).toContain('***');

      // Customer sees isMine=true and full own phone while other remains masked
      const custViewRes = await app.handle(
        new Request('http://localhost/api/queue/active/salon-rural-01', {
          headers: { Authorization: `Bearer ${cust.token}` },
        })
      );
      const custView = await custViewRes.json();
      expect(custView.tickets.find((t: any) => t.id === myTicket.id).isMine).toBe(true);
      expect(custView.tickets.find((t: any) => t.id === myTicket.id).customerPhone).toBe('+919855500001');
      expect(custView.tickets.find((t: any) => t.id === otherTicket.id).customerPhone).toContain('***');

      // Cross-tenant staff (Suresh at another salon) still receives masked PII on salon-rural-01
      const crossStaffRes = await app.handle(
        new Request('http://localhost/api/queue/active/salon-rural-01', {
          headers: { Authorization: `Bearer ${otherSalonStaffToken}` },
        })
      );
      const crossStaff = await crossStaffRes.json();
      expect(crossStaff.tickets.find((t: any) => t.id === otherTicket.id).customerPhone).toContain('***');

      // Authorized Salon Staff (Ramesh) and Super Admin receive full unmasked customerPhone
      const staffViewRes = await app.handle(
        new Request('http://localhost/api/queue/active/salon-rural-01', {
          headers: { Authorization: `Bearer ${staffToken}` },
        })
      );
      const staffView = await staffViewRes.json();
      expect(staffView.tickets.find((t: any) => t.id === otherTicket.id).customerPhone).toBe('+919855500009');
    });
  });

  describe('6. Do-Not-Expire Override RBAC, Terminal Guard & Carry-Over Mid-Shift Unlock', () => {
    it('guards endpoints with RBAC/tenant isolation, pins ticket against reset, and sets today end expiry on unlock', async () => {
      const salon = (await repository.getSalonById('salon-rural-01'))!;
      const ticket = await queueEngine.checkIn({
        salonSlug: salon.slug,
        customerName: 'Override Target',
        customerPhone: '9866600001',
        serviceId: salon.services[0].id,
      });

      const cust = await registerOrLoginCustomer(app, 'ovr1', '9866600001');

      // Unauthenticated -> 401
      const res401 = await app.handle(
        new Request(`http://localhost/api/queue/ticket/${ticket.id}/do-not-expire`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ doNotExpire: true }),
        })
      );
      expect(res401.status).toBe(401);

      // Customer -> 403
      const resCust403 = await app.handle(
        new Request(`http://localhost/api/queue/ticket/${ticket.id}/do-not-expire`, {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${cust.token}`,
          },
          body: JSON.stringify({ doNotExpire: true }),
        })
      );
      expect(resCust403.status).toBe(403);

      // Cross-tenant staff (Suresh) -> 403
      const resTenant403 = await app.handle(
        new Request(`http://localhost/api/queue/ticket/${ticket.id}/do-not-expire`, {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${otherSalonStaffToken}`,
          },
          body: JSON.stringify({ doNotExpire: true }),
        })
      );
      expect(resTenant403.status).toBe(403);

      // Authorized staff (Ramesh) pins ticket
      const pinRes = await app.handle(
        new Request(`http://localhost/api/queue/ticket/${ticket.id}/do-not-expire`, {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${staffToken}`,
          },
          body: JSON.stringify({ doNotExpire: true, reason: 'VIP client requested carry-over' }),
        })
      );
      expect(pinRes.status).toBe(200);
      const pinData = await pinRes.json();
      expect(pinData.ticket.doNotExpire).toBe(true);
      expect(pinData.ticket.doNotExpireReason).toBe('VIP client requested carry-over');

      // Simulate past-due carry-over state and unlock via alias POST /api/queue/do-not-expire
      const mem = await repository.getTicketById(ticket.id);
      mem!.expiresAt = new Date(Date.now() - 3600 * 1000).toISOString();
      const unpinRes = await app.handle(
        new Request('http://localhost/api/queue/do-not-expire', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminToken}`,
          },
          body: JSON.stringify({ ticketId: ticket.id, doNotExpire: false }),
        })
      );
      expect(unpinRes.status).toBe(200);
      const unpinData = await unpinRes.json();
      expect(unpinData.ticket.doNotExpire).toBe(false);
      // Expiry pushed to end of current IST day (future) so it does not evaporate mid-shift
      expect(Date.parse(unpinData.ticket.expiresAt)).toBeGreaterThan(Date.now());

      // Rejects terminal status
      await queueEngine.cancelTicket(ticket.id, 'Done', true);
      const termRes = await app.handle(
        new Request(`http://localhost/api/queue/ticket/${ticket.id}/do-not-expire`, {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${staffToken}`,
          },
          body: JSON.stringify({ doNotExpire: true }),
        })
      );
      expect(termRes.status).toBe(400);
    });
  });

  describe('7. Appointment Seating Transition & Chair Conflict Isolation + Bridge', () => {
    it('enforces state transitions & chair conflicts on /seat and prevents wait-time double-counting when bridged', async () => {
      const salon = (await repository.getSalonById('salon-rural-01'))!;
      const stylistId = salon.stylists[0].id;
      const today = getSalonBusinessDate(DEFAULT_TIMEZONE);

      // Occupy chair with an active walk-in IN_CHAIR ticket
      const walkin = await queueEngine.checkIn({
        salonSlug: salon.slug,
        customerName: 'Chair Occupant',
        customerPhone: '9877700001',
        serviceId: salon.services[0].id,
        stylistId,
      });
      await queueEngine.seatCustomer(walkin.id, stylistId);

      // Create CONFIRMED appointment
      const appt: Appointment = {
        id: 'appt-seat-guard-1',
        salonId: salon.id,
        stylistId,
        customerName: 'Appointment VIP',
        customerPhone: '9877700002',
        serviceId: salon.services[0].id,
        serviceName: salon.services[0].name,
        scheduledDate: today,
        slotStartTime: '16:00',
        slotEndTime: '16:30',
        durationMinutes: 30,
        advanceAmount: 50,
        totalPrice: 100,
        paymentMethod: 'RAZORPAY',
        escrowStatus: 'HELD',
        status: 'CONFIRMED',
      };
      await repository.createAppointment(appt);

      // Cannot seat CONFIRMED appointment directly without check-in
      const badConfirmed = await app.handle(
        new Request(`http://localhost/api/v1/appointments/${appt.id}/seat`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${staffToken}`,
          },
          body: JSON.stringify({ stylistId }),
        })
      );
      expect(badConfirmed.status).toBe(400);

      // Check-in with bridgeToQueue creates a linked APPOINTMENT ticket without double-counting wait time
      const checkInRes = await app.handle(
        new Request(`http://localhost/api/v1/appointments/${appt.id}/check-in`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ bridgeToQueue: true }),
        })
      );
      expect(checkInRes.status).toBe(200);
      const checkInData = await checkInRes.json();
      expect(checkInData.linkedTicket?.source).toBe('APPOINTMENT');
      expect(checkInData.linkedTicket?.appointmentId).toBe(appt.id);
      expect(checkInData.appointment?.linkedTicketId).toBe(checkInData.linkedTicket.id);

      // Verify wait time calculator ignores appointment already linked in tickets
      const waitMap = calculateWaitTimes(
        [walkin, checkInData.linkedTicket],
        salon.stylists,
        [checkInData.appointment],
        new Date(),
        DEFAULT_TIMEZONE
      );
      expect(waitMap.has(checkInData.linkedTicket.id)).toBe(true);

      // Seating while stylist chair is occupied by walk-in returns 409 Conflict
      const conflictRes = await app.handle(
        new Request(`http://localhost/api/v1/appointments/${appt.id}/seat`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${staffToken}`,
          },
          body: JSON.stringify({ stylistId }),
        })
      );
      expect(conflictRes.status).toBe(409);

      // Finish walk-in -> chair frees up -> seat succeeds (200) -> repeat seat fails (400)
      await queueEngine.finishService(walkin.id, 'CASH_PAID', 100);
      const okSeat = await app.handle(
        new Request(`http://localhost/api/v1/appointments/${appt.id}/seat`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${staffToken}`,
          },
          body: JSON.stringify({ stylistId }),
        })
      );
      expect(okSeat.status).toBe(200);

      const repeatSeat = await app.handle(
        new Request(`http://localhost/api/v1/appointments/${appt.id}/seat`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${staffToken}`,
          },
          body: JSON.stringify({ stylistId }),
        })
      );
      expect(repeatSeat.status).toBe(400);
    });
  });
});
