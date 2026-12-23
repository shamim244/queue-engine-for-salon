import { describe, it, expect, beforeAll, beforeEach } from 'bun:test';
import { Elysia } from 'elysia';
import { adminRoutes } from '../src/routes/admin.routes';
import { salonRoutes } from '../src/routes/salon.routes';
import { queueRoutes } from '../src/routes/queue.routes';
import { authRoutes } from '../src/routes/auth.routes';
import { repository, seedDemoData } from '../src/db/repository';
import { authService } from '../src/auth/auth-service';
import { queueEngine } from '../src/engine/queue-engine';
import { cacheService } from '../src/cache/cache.service';
import { websocketHub } from '../src/websocket/hub';
import { executeMidnightQueueReset, registerResetHandler } from '../src/worker/handlers/reset.handler';
import {
  DEFAULT_TIMEZONE,
  addDaysToDateStr,
  computeTicketExpiryUtc,
  getEffectiveBusinessDate,
  isNightShiftCutoff,
  isValidTimeZone,
  normalizeClosingTime,
} from '../src/utils/timezone';

function makeApp() {
  return new Elysia()
    .use(authRoutes)
    .use(adminRoutes)
    .use(salonRoutes)
    .use(queueRoutes);
}

describe('Configurable Expiry Policy, Night-Shift Cutoff & Multi-IANA Timezone Engine', () => {
  const app = makeApp();
  let adminToken = '';
  let ownerToken = '';
  let staffToken = '';
  let otherOwnerToken = '';
  let otherOwnerUserId = '';
  let customerToken = '';

  beforeAll(async () => {
    seedDemoData();
    await authService.seedDefaultUsers();

    const adminAuth = await authService.authenticateUser('admin', 'Admin@123');
    adminToken = adminAuth?.session?.token || '';
    expect(adminToken).toBeTruthy();

    const ownerAuth = await authService.authenticateUser('owner', 'Owner@123');
    ownerToken = ownerAuth?.session?.token || '';
    expect(ownerToken).toBeTruthy();

    const staffAuth = await authService.authenticateUser('ramesh', 'Ramesh@123');
    staffToken = staffAuth?.session?.token || '';
    expect(staffToken).toBeTruthy();

    let foreignOwner = await authService.getUserByUsername('foreign_owner_exp');
    if (!foreignOwner) {
      foreignOwner = await authService.createUser({
        username: 'foreign_owner_exp',
        password: 'Password@123',
        role: 'SALON_OWNER',
        salonId: 'salon-foreign-placeholder',
        email: 'foreign_owner_exp@example.com',
      });
    }
    otherOwnerUserId = foreignOwner.id;
    const otherAuth = await authService.authenticateUser('foreign_owner_exp', 'Password@123');
    otherOwnerToken = otherAuth?.session?.token || '';
    expect(otherOwnerToken).toBeTruthy();

    if (!(await authService.getUserByUsername('cust_policy_test'))) {
      await authService.createUser({
        username: 'cust_policy_test',
        password: 'Password@123',
        role: 'CUSTOMER',
        phone: '9876501234',
      });
    }
    const custAuth = await authService.authenticateUser('cust_policy_test', 'Password@123');
    customerToken = custAuth?.session?.token || '';
    expect(customerToken).toBeTruthy();
  });

  beforeEach(async () => {
    seedDemoData();
    registerResetHandler();

    const otherSalon = await repository.createSalon({
      name: 'Foreign Owner Studio',
      slug: 'foreign-owner-studio',
      phone: '+91 98888 77777',
    });
    if (otherOwnerUserId) {
      await authService.updateUser(otherOwnerUserId, { salonId: otherSalon.id });
    }
  });

  describe('1. Timezone Validation, Night-Shift Cutoff & No-Tomorrow-Loophole Math', () => {
    it('validates IANA timezones, normalizes HH:MM strictly, and handles 00:00 cleanly', () => {
      expect(isValidTimeZone('Asia/Kolkata')).toBe(true);
      expect(isValidTimeZone('America/New_York')).toBe(true);
      expect(isValidTimeZone('Asia/Dubai')).toBe(true);
      expect(isValidTimeZone('UTC')).toBe(true);
      expect(isValidTimeZone('Invalid/Zone')).toBe(false);
      expect(isValidTimeZone('IST')).toBe(false);
      expect(isValidTimeZone('')).toBe(false);

      expect(normalizeClosingTime('23:59')).toBe('23:59');
      expect(normalizeClosingTime('2:00')).toBe('02:00');
      expect(normalizeClosingTime('00:00')).toBe('00:00');
      expect(normalizeClosingTime(undefined)).toBe('23:59');
      expect(() => normalizeClosingTime('')).toThrow();
      expect(() => normalizeClosingTime('24:00')).toThrow();
      expect(() => normalizeClosingTime('22:60')).toThrow();
      expect(() => normalizeClosingTime('invalid')).toThrow();

      expect(isNightShiftCutoff('00:00')).toBe(false);
      expect(isNightShiftCutoff('00:01')).toBe(true);
      expect(isNightShiftCutoff('02:00')).toBe(true);
      expect(isNightShiftCutoff('05:59')).toBe(true);
      expect(isNightShiftCutoff('06:00')).toBe(false);
      expect(isNightShiftCutoff('22:00')).toBe(false);
      expect(isNightShiftCutoff('23:59')).toBe(false);

      // '00:00' resolves cleanly as end-of-day 23:59:59 IST
      const midDayIst = new Date('2026-06-15T09:30:00.000Z'); // 15:00 IST
      expect(
        computeTicketExpiryUtc({ timezone: 'Asia/Kolkata', closingTime: '00:00', now: midDayIst })
      ).toBe('2026-06-15T18:29:59.000Z');
      expect(
        computeTicketExpiryUtc({
          timezone: 'Asia/Kolkata',
          closingTime: '23:59',
          now: midDayIst,
          autoExpireEnabled: false,
        })
      ).toBeNull();
    });

    it('handles Mumbai night-shift 02:00 AM cutoff before midnight, between 00:00-02:00, and after 02:00', () => {
      // 2026-06-15 22:30 IST = 2026-06-15T17:00:00.000Z
      const beforeMidnight = new Date('2026-06-15T17:00:00.000Z');
      expect(
        getEffectiveBusinessDate({ timezone: 'Asia/Kolkata', closingTime: '02:00', now: beforeMidnight })
      ).toBe('2026-06-15');
      expect(
        computeTicketExpiryUtc({ timezone: 'Asia/Kolkata', closingTime: '02:00', now: beforeMidnight })
      ).toBe('2026-06-15T20:30:59.000Z'); // 2026-06-16 02:00:59 IST

      // 2026-06-16 01:15 IST = 2026-06-15T19:45:00.000Z (belongs to 2026-06-15 shift!)
      const postMidnightPreCutoff = new Date('2026-06-15T19:45:00.000Z');
      expect(
        getEffectiveBusinessDate({
          timezone: 'Asia/Kolkata',
          closingTime: '02:00',
          now: postMidnightPreCutoff,
        })
      ).toBe('2026-06-15');
      expect(
        computeTicketExpiryUtc({
          timezone: 'Asia/Kolkata',
          closingTime: '02:00',
          now: postMidnightPreCutoff,
        })
      ).toBe('2026-06-15T20:30:59.000Z'); // Same 2026-06-16 02:00:59 IST

      // 2026-06-16 02:30 IST = 2026-06-15T21:00:00.000Z (starts new 2026-06-16 shift!)
      const afterCutoff = new Date('2026-06-15T21:00:00.000Z');
      expect(
        getEffectiveBusinessDate({ timezone: 'Asia/Kolkata', closingTime: '02:00', now: afterCutoff })
      ).toBe('2026-06-16');
      expect(
        computeTicketExpiryUtc({ timezone: 'Asia/Kolkata', closingTime: '02:00', now: afterCutoff })
      ).toBe('2026-06-16T20:30:59.000Z'); // 2026-06-17 02:00:59 IST
    });

    it('caps late check-ins past standard 22:00 cutoff at 23:59:59 TODAY (never rolls to tomorrow)', () => {
      // 19:00 IST on 2026-06-15 -> expires at 22:00:59 IST
      const evening = new Date('2026-06-15T13:30:00.000Z');
      expect(
        computeTicketExpiryUtc({ timezone: 'Asia/Kolkata', closingTime: '22:00', now: evening })
      ).toBe('2026-06-15T16:30:59.000Z');

      // 22:15 IST on 2026-06-15 -> capped at 23:59:59 IST TODAY (18:29:59Z), NOT tomorrow!
      const afterHours = new Date('2026-06-15T16:45:00.000Z');
      expect(
        computeTicketExpiryUtc({
          timezone: 'Asia/Kolkata',
          closingTime: '22:00',
          now: afterHours,
          businessDate: '2026-06-15',
        })
      ).toBe('2026-06-15T18:29:59.000Z');
    });

    it('computes DST-safe expiry in America/New_York and Asia/Dubai', () => {
      // Winter EST (UTC-5): 2026-01-15 20:00 EST = 2026-01-16T01:00:00Z
      const nyWinter = new Date('2026-01-16T01:00:00.000Z');
      expect(getEffectiveBusinessDate({ timezone: 'America/New_York', closingTime: '23:59', now: nyWinter })).toBe(
        '2026-01-15'
      );
      expect(
        computeTicketExpiryUtc({ timezone: 'America/New_York', closingTime: '23:59', now: nyWinter })
      ).toBe('2026-01-16T04:59:59.000Z');

      // Summer EDT (UTC-4): 2026-06-15 20:00 EDT = 2026-06-16T00:00:00Z
      const nySummer = new Date('2026-06-16T00:00:00.000Z');
      expect(getEffectiveBusinessDate({ timezone: 'America/New_York', closingTime: '23:59', now: nySummer })).toBe(
        '2026-06-15'
      );
      expect(
        computeTicketExpiryUtc({ timezone: 'America/New_York', closingTime: '23:59', now: nySummer })
      ).toBe('2026-06-16T03:59:59.000Z');

      // Dubai (UTC+4): 2026-06-15 20:30Z = 2026-06-16 00:30 GST
      const dubaiAfterMidnight = new Date('2026-06-15T20:30:00.000Z');
      expect(
        getEffectiveBusinessDate({ timezone: 'Asia/Dubai', closingTime: '23:59', now: dubaiAfterMidnight })
      ).toBe('2026-06-16');
      expect(
        computeTicketExpiryUtc({ timezone: 'Asia/Dubai', closingTime: '23:59', now: dubaiAfterMidnight })
      ).toBe('2026-06-16T19:59:59.000Z');

      // DST transition days in America/New_York (spring forward 2026-03-08 & fall back 2026-11-01)
      expect(
        computeTicketExpiryUtc({
          timezone: 'America/New_York',
          closingTime: '23:59',
          now: new Date('2026-03-08T18:00:00.000Z'),
        })
      ).toBe('2026-03-09T03:59:59.000Z');
      expect(
        computeTicketExpiryUtc({
          timezone: 'America/New_York',
          closingTime: '23:59',
          now: new Date('2026-11-01T18:00:00.000Z'),
        })
      ).toBe('2026-11-02T04:59:59.000Z');
    });
  });

  describe('2. Admin Platform Defaults Propagation, Validation & Bulk Sync', () => {
    it('validates Admin timezone/closingTime, propagates defaults to inheriting salons, and syncs active walk-in tickets', async () => {
      const inheritingSalon = (await repository.getSalonBySlug('ramesh-barber'))!;
      const overrideSalon = await repository.createSalon({
        name: 'Override Salon',
        slug: 'override-salon-test',
        phone: '+91 98111 22334',
        timezone: 'America/New_York',
        closingTime: '21:00',
        autoExpireEnabled: true,
        expiryOverrideEnabled: true,
      });

      const walkin = await queueEngine.checkIn({
        salonSlug: inheritingSalon.slug,
        customerName: 'Inherit Client',
        customerPhone: '9876543001',
        serviceId: inheritingSalon.services[0].id,
      });
      const pinned = await queueEngine.checkIn({
        salonSlug: inheritingSalon.slug,
        customerName: 'Pinned Client',
        customerPhone: '9876543002',
        serviceId: inheritingSalon.services[0].id,
        doNotExpire: true,
      });
      const apptTicket = await repository.createTicket({
        id: 'tkt-appt-iso-sync',
        salonId: inheritingSalon.id,
        ticketNumber: 199,
        customerName: 'Booked Appt Client',
        customerPhone: '9876543003',
        serviceId: inheritingSalon.services[0].id,
        serviceName: inheritingSalon.services[0].name,
        selectedAddOns: [],
        totalPrice: 100,
        totalDurationMinutes: 20,
        status: 'WAITING',
        source: 'APPOINTMENT',
        routingPreference: 'AUTO_FASTEST',
        estimatedWaitMinutes: 5,
        checkInTime: new Date().toISOString(),
        paymentStatus: 'PENDING',
        positionInQueue: 3,
        appointmentId: 'appt-fixed-1',
        expiresAt: '2026-06-15T18:29:59.000Z',
      });

      // Invalid timezone -> 400
      const badTzRes = await app.handle(
        new Request('http://localhost/api/admin/settings', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
          body: JSON.stringify({ general: { defaultTimezone: 'Mars/Olympus' } }),
        })
      );
      expect(badTzRes.status).toBe(400);

      // Invalid closing time -> 400
      const badCloseRes = await app.handle(
        new Request('http://localhost/api/admin/settings', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
          body: JSON.stringify({ engine: { defaultClosingTime: '25:99' } }),
        })
      );
      expect(badCloseRes.status).toBe(400);

      // Subscribe WS on slug to verify QUEUE_UPDATED broadcast
      const wsEvents: any[] = [];
      const wsId = `ws-admin-sync-${Date.now()}`;
      websocketHub.addClient(wsId, inheritingSalon.slug, (msg) => wsEvents.push(JSON.parse(msg)));

      try {
        await cacheService.set(`queue:expiry_sweep:${inheritingSalon.id}`, '1', 45);

        const okRes = await app.handle(
          new Request('http://localhost/api/admin/settings', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
            body: JSON.stringify({
              general: { defaultTimezone: 'Asia/Dubai' },
              engine: { defaultClosingTime: '02:00', defaultQueueAutoExpireEnabled: true },
            }),
          })
        );
        expect(okRes.status).toBe(200);
        const okData = await okRes.json();
        expect(okData.general.defaultTimezone).toBe('Asia/Dubai');
        expect(okData.engine.defaultClosingTime).toBe('02:00');
        expect(okData.engine.defaultQueueAutoExpireEnabled).toBe(true);

        // Inheriting salon adopts Admin defaults; Override salon keeps its own!
        const hydratedInherit = (await repository.getSalonBySlug(inheritingSalon.slug))!;
        expect(hydratedInherit.effectiveExpiryPolicy?.source).toBe('PLATFORM_DEFAULT');
        expect(hydratedInherit.effectiveExpiryPolicy?.timezone).toBe('Asia/Dubai');
        expect(hydratedInherit.effectiveExpiryPolicy?.closingTime).toBe('02:00');
        expect(hydratedInherit.effectiveExpiryPolicy?.isNightShiftCutoff).toBe(true);

        const hydratedOverride = (await repository.getSalonBySlug(overrideSalon.slug))!;
        expect(hydratedOverride.effectiveExpiryPolicy?.source).toBe('SALON_OVERRIDE');
        expect(hydratedOverride.effectiveExpiryPolicy?.timezone).toBe('America/New_York');
        expect(hydratedOverride.effectiveExpiryPolicy?.closingTime).toBe('21:00');

        // Walk-in ticket recomputed; pinned ticket stays exempt (null); sweep cleared; WS fired
        const refreshedWalkin = (await repository.getTicketById(walkin.id))!;
        const expectedExpiry = computeTicketExpiryUtc({
          timezone: 'Asia/Dubai',
          closingTime: '02:00',
          now: new Date(walkin.checkInTime),
        });
        expect(refreshedWalkin.expiresAt).toBe(expectedExpiry);
        expect((await repository.getTicketById(pinned.id))?.expiresAt).toBeNull();
        expect((await repository.getTicketById(apptTicket.id))?.expiresAt).toBe(
          '2026-06-15T18:29:59.000Z'
        );
        const cachedActiveCustomer: any = await cacheService.get(
          `queue:active_customer:${inheritingSalon.id}:9876543001`
        );
        expect(cachedActiveCustomer?.expiresAt).toBe(expectedExpiry);
        expect(await cacheService.get(`queue:expiry_sweep:${inheritingSalon.id}`)).toBeNull();
        expect(wsEvents.some((e) => e.type === 'QUEUE_UPDATED')).toBe(true);

        // Disabling global auto-expiry clears expiresAt on inheriting walk-in tickets
        const disableRes = await app.handle(
          new Request('http://localhost/api/admin/settings', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
            body: JSON.stringify({ engine: { defaultQueueAutoExpireEnabled: false } }),
          })
        );
        expect(disableRes.status).toBe(200);
        expect((await repository.getTicketById(walkin.id))?.expiresAt).toBeNull();
      } finally {
        websocketHub.removeClient(wsId);
      }
    });
  });

  describe('3. Salon Owner Expiry Override API, RBAC & Cross-Tenant Isolation', () => {
    it('returns effective policy, enforces 401/403 RBAC & cross-tenant isolation, validates 400, and supports override + reset', async () => {
      const salon = (await repository.getSalonBySlug('ramesh-barber'))!;
      const activeWalkin = await queueEngine.checkIn({
        salonSlug: salon.slug,
        customerName: 'Owner Override Walkin',
        customerPhone: '9876543111',
        serviceId: salon.services[0].id,
      });

      // Public/client GET expiry-policy
      const getRes = await app.handle(new Request(`http://localhost/api/salons/${salon.id}/expiry-policy`));
      expect(getRes.status).toBe(200);
      const getData = await getRes.json();
      expect(getData.success).toBe(true);
      expect(getData.effectivePolicy.source).toBe('PLATFORM_DEFAULT');
      expect(getData.platformDefaults.timezone).toBe('Asia/Kolkata');
      expect(getData.salonOverride.expiryOverrideEnabled).toBe(false);

      // Ticket detail & customer endpoints expose resolved salonTimezone
      const ticketRes = await app.handle(
        new Request(`http://localhost/api/queue/ticket/${activeWalkin.id}`)
      );
      expect(ticketRes.status).toBe(200);
      const ticketData = await ticketRes.json();
      expect(ticketData.salonTimezone).toBe('Asia/Kolkata');

      // Unauthenticated -> 401
      const res401 = await app.handle(
        new Request(`http://localhost/api/salons/${salon.id}/expiry-policy`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ expiryOverrideEnabled: true, closingTime: '02:00' }),
        })
      );
      expect(res401.status).toBe(401);

      // CUSTOMER -> 403
      const resCust403 = await app.handle(
        new Request(`http://localhost/api/salons/${salon.id}/expiry-policy`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${customerToken}` },
          body: JSON.stringify({ expiryOverrideEnabled: true, closingTime: '02:00' }),
        })
      );
      expect(resCust403.status).toBe(403);

      // STAFF -> 403
      const resStaff403 = await app.handle(
        new Request(`http://localhost/api/salons/${salon.id}/expiry-policy`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${staffToken}` },
          body: JSON.stringify({ expiryOverrideEnabled: true, closingTime: '02:00' }),
        })
      );
      expect(resStaff403.status).toBe(403);

      // Cross-tenant SALON_OWNER -> 403
      const resCross403 = await app.handle(
        new Request(`http://localhost/api/salons/${salon.id}/expiry-policy`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${otherOwnerToken}` },
          body: JSON.stringify({ expiryOverrideEnabled: true, closingTime: '02:00' }),
        })
      );
      expect(resCross403.status).toBe(403);

      // Invalid timezone -> 400
      const resBadTz = await app.handle(
        new Request(`http://localhost/api/salons/${salon.id}/expiry-policy`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
          body: JSON.stringify({ expiryOverrideEnabled: true, timezone: 'Not/A_Zone' }),
        })
      );
      expect(resBadTz.status).toBe(400);

      // Invalid closingTime -> 400
      const resBadTime = await app.handle(
        new Request(`http://localhost/api/salons/${salon.id}/expiry-policy`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
          body: JSON.stringify({ expiryOverrideEnabled: true, closingTime: '99:99' }),
        })
      );
      expect(resBadTime.status).toBe(400);

      // Valid owner override -> 200 & recomputes active walk-in ticket
      const okOverrideRes = await app.handle(
        new Request(`http://localhost/api/salons/${salon.id}/expiry-policy`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
          body: JSON.stringify({
            expiryOverrideEnabled: true,
            timezone: 'America/New_York',
            closingTime: '22:00',
            autoExpireEnabled: true,
          }),
        })
      );
      expect(okOverrideRes.status).toBe(200);
      const overrideData = await okOverrideRes.json();
      expect(overrideData.success).toBe(true);
      expect(overrideData.effectivePolicy.source).toBe('SALON_OVERRIDE');
      expect(overrideData.effectivePolicy.timezone).toBe('America/New_York');
      expect(overrideData.effectivePolicy.closingTime).toBe('22:00');
      expect(overrideData.updatedActiveTicketsCount).toBeGreaterThanOrEqual(1);

      const ticketAfterOverride = (await repository.getTicketById(activeWalkin.id))!;
      const expectedNyExpiry = computeTicketExpiryUtc({
        timezone: 'America/New_York',
        closingTime: '22:00',
        now: new Date(activeWalkin.checkInTime),
      });
      expect(ticketAfterOverride.expiresAt).toBe(expectedNyExpiry);

      // Owner resets back to platform default -> inherits Asia/Kolkata 23:59 again
      const resetRes = await app.handle(
        new Request(`http://localhost/api/salons/${salon.id}/expiry-policy`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
          body: JSON.stringify({ expiryOverrideEnabled: false }),
        })
      );
      expect(resetRes.status).toBe(200);
      const resetData = await resetRes.json();
      expect(resetData.effectivePolicy.source).toBe('PLATFORM_DEFAULT');
      expect(resetData.effectivePolicy.timezone).toBe(DEFAULT_TIMEZONE);
      expect(resetData.effectivePolicy.closingTime).toBe('23:59');

      // PATCH /api/salons/:id MUST fail closed (401/403) when mutating expiry fields without authorized owner/admin
      const expiryBeforePatch = (await repository.getTicketById(activeWalkin.id))?.expiresAt;
      const patchUnauthRes = await app.handle(
        new Request(`http://localhost/api/salons/${salon.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ expiryOverrideEnabled: true, autoExpireEnabled: false }),
        })
      );
      expect(patchUnauthRes.status).toBe(401);

      const patchStaffRes = await app.handle(
        new Request(`http://localhost/api/salons/${salon.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${staffToken}` },
          body: JSON.stringify({ closingTime: '02:00' }),
        })
      );
      expect(patchStaffRes.status).toBe(403);

      const patchCrossTenantRes = await app.handle(
        new Request(`http://localhost/api/salons/${salon.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${otherOwnerToken}` },
          body: JSON.stringify({ expiryOverrideEnabled: true, autoExpireEnabled: false }),
        })
      );
      expect(patchCrossTenantRes.status).toBe(403);
      expect((await repository.getSalonById(salon.id))?.effectiveExpiryPolicy?.source).toBe('PLATFORM_DEFAULT');
      expect((await repository.getTicketById(activeWalkin.id))?.expiresAt).toBe(expiryBeforePatch);

      // Authorized SALON_OWNER / SUPER_ADMIN on PATCH /api/salons/:id validates timezone/closingTime & applies policy
      const patchBadRes = await app.handle(
        new Request(`http://localhost/api/salons/${salon.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
          body: JSON.stringify({ timezone: 'Invalid/Tz' }),
        })
      );
      expect(patchBadRes.status).toBe(400);

      const patchOkRes = await app.handle(
        new Request(`http://localhost/api/salons/${salon.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
          body: JSON.stringify({ expiryOverrideEnabled: true, closingTime: '02:00' }),
        })
      );
      expect(patchOkRes.status).toBe(200);
      const patchOkData = await patchOkRes.json();
      expect(patchOkData.salon.effectiveExpiryPolicy?.source).toBe('SALON_OVERRIDE');
      expect(patchOkData.salon.effectiveExpiryPolicy?.isNightShiftCutoff).toBe(true);

      const patchAdminResetRes = await app.handle(
        new Request(`http://localhost/api/salons/${salon.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
          body: JSON.stringify({ expiryOverrideEnabled: false }),
        })
      );
      expect(patchAdminResetRes.status).toBe(200);
      expect((await patchAdminResetRes.json()).salon.effectiveExpiryPolicy?.source).toBe('PLATFORM_DEFAULT');

      // setTicketDoNotExpire honors resolved salon policy when unlocking a past-due ticket
      const unlockTarget = await queueEngine.checkIn({
        salonSlug: salon.slug,
        customerName: 'Unlock Target',
        customerPhone: '9876543222',
        serviceId: salon.services[0].id,
        doNotExpire: true,
      });
      const memTarget = await repository.getTicketById(unlockTarget.id);
      memTarget!.expiresAt = new Date(Date.now() - 3600 * 1000).toISOString();
      const unlocked = await queueEngine.setTicketDoNotExpire({
        ticketId: unlockTarget.id,
        doNotExpire: false,
        actorId: 'owner-1',
      });
      expect(unlocked.doNotExpire).toBe(false);
      expect(unlocked.expiresAt).toBeTruthy();
      expect(Date.parse(unlocked.expiresAt!)).toBeGreaterThan(Date.now());
    });
  });

  describe('4. Multi-TZ Nightly Reset & Idempotent Carry-Over Guard', () => {
    it('respects night-shift & NY timezones during reset and never double-increments carryOverCount on same business day', async () => {
      const mumbaiNightSalon = await repository.createSalon({
        name: 'Mumbai Night Lounge',
        slug: 'mumbai-night-lounge',
        phone: '+91 98222 11100',
        timezone: 'Asia/Kolkata',
        closingTime: '02:00',
        autoExpireEnabled: true,
        expiryOverrideEnabled: true,
      });
      const nySalon = await repository.createSalon({
        name: 'NYC Barber Club',
        slug: 'nyc-barber-club',
        phone: '+1 212 555 0199',
        timezone: 'America/New_York',
        closingTime: '23:59',
        autoExpireEnabled: true,
        expiryOverrideEnabled: true,
      });

      // Mumbai check-in at 2026-06-15 22:30 IST -> expires 2026-06-16 02:00:59 IST (2026-06-15T20:30:59Z)
      const mumbaiCheckInUtc = '2026-06-15T17:00:00.000Z';
      const mumbaiNightTicket = await repository.createTicket({
        id: 'tkt-mumbai-night',
        salonId: mumbaiNightSalon.id,
        ticketNumber: 101,
        customerName: 'Mumbai Night Guest',
        customerPhone: '9822200101',
        serviceId: mumbaiNightSalon.services[0].id,
        serviceName: mumbaiNightSalon.services[0].name,
        totalPrice: 100,
        totalDurationMinutes: 20,
        status: 'WAITING',
        source: 'QR_SCAN',
        routingPreference: 'AUTO_FASTEST',
        selectedAddOns: [],
        estimatedWaitMinutes: 5,
        checkInTime: mumbaiCheckInUtc,
        paymentStatus: 'PENDING',
        positionInQueue: 1,
      });
      expect(mumbaiNightTicket.salonDate).toBe('2026-06-15');
      expect(mumbaiNightTicket.expiresAt).toBe('2026-06-15T20:30:59.000Z');

      // Mumbai pinned VIP ticket from 2026-06-15
      await repository.createTicket({
        id: 'tkt-mumbai-pinned',
        salonId: mumbaiNightSalon.id,
        ticketNumber: 102,
        customerName: 'Mumbai Pinned VIP',
        customerPhone: '9822200102',
        serviceId: mumbaiNightSalon.services[0].id,
        serviceName: mumbaiNightSalon.services[0].name,
        totalPrice: 100,
        totalDurationMinutes: 20,
        status: 'WAITING',
        source: 'QR_SCAN',
        routingPreference: 'AUTO_FASTEST',
        selectedAddOns: [],
        estimatedWaitMinutes: 5,
        checkInTime: mumbaiCheckInUtc,
        paymentStatus: 'PENDING',
        positionInQueue: 2,
        doNotExpire: true,
        carryOverCount: 0,
        salonDate: '2026-06-15',
        expiresAt: null,
      });

      // NY pinned VIP ticket checked in 2026-06-15 14:00 EDT (2026-06-15T18:00:00Z)
      await repository.createTicket({
        id: 'tkt-ny-pinned',
        salonId: nySalon.id,
        ticketNumber: 101,
        customerName: 'NY Pinned VIP',
        customerPhone: '9822200103',
        serviceId: nySalon.services[0].id,
        serviceName: nySalon.services[0].name,
        totalPrice: 100,
        totalDurationMinutes: 20,
        status: 'WAITING',
        source: 'QR_SCAN',
        routingPreference: 'AUTO_FASTEST',
        selectedAddOns: [],
        estimatedWaitMinutes: 5,
        checkInTime: '2026-06-15T18:00:00.000Z',
        paymentStatus: 'PENDING',
        positionInQueue: 1,
        doNotExpire: true,
        carryOverCount: 0,
        salonDate: '2026-06-15',
        expiresAt: null,
      });

      // Reset at 2026-06-16 01:15 IST (before Mumbai 02:00 cutoff) -> Mumbai shift is STILL 2026-06-15
      const preCutoffRun = await executeMidnightQueueReset({
        force: true,
        now: new Date('2026-06-15T19:45:00.000Z'),
      });
      expect(preCutoffRun.success).toBe(true);
      expect((await repository.getTicketById('tkt-mumbai-night'))?.status).toBe('WAITING');
      expect((await repository.getTicketById('tkt-mumbai-pinned'))?.carryOverCount).toBe(0);
      expect((await repository.getTicketById('tkt-ny-pinned'))?.carryOverCount).toBe(0);

      // Reset at 2026-06-16 02:30 IST (after Mumbai 02:00 cutoff, NY still 17:00 EDT on 2026-06-15)
      const postCutoffRun1 = await executeMidnightQueueReset({
        force: true,
        now: new Date('2026-06-15T21:00:00.000Z'),
      });
      expect(postCutoffRun1.success).toBe(true);
      expect((await repository.getTicketById('tkt-mumbai-night'))?.status).toBe('EXPIRED');
      const mumbaiPinnedAfter1 = (await repository.getTicketById('tkt-mumbai-pinned'))!;
      expect(mumbaiPinnedAfter1.carryOverCount).toBe(1);
      expect(mumbaiPinnedAfter1.salonDate).toBe('2026-06-16');

      // NY salon is still on 2026-06-15, so NY pinned ticket is NOT carried over yet!
      const nyPinnedAfter1 = (await repository.getTicketById('tkt-ny-pinned'))!;
      expect(nyPinnedAfter1.carryOverCount).toBe(0);
      expect(nyPinnedAfter1.salonDate).toBe('2026-06-15');

      // Immediate second reset on the SAME Mumbai business day (2026-06-16 03:00 IST) must NOT double-increment!
      const postCutoffRun2 = await executeMidnightQueueReset({
        force: true,
        now: new Date('2026-06-15T21:30:00.000Z'),
      });
      expect(postCutoffRun2.success).toBe(true);
      const mumbaiPinnedAfter2 = (await repository.getTicketById('tkt-mumbai-pinned'))!;
      expect(mumbaiPinnedAfter2.carryOverCount).toBe(1);
      expect(mumbaiPinnedAfter2.salonDate).toBe('2026-06-16');
      expect(addDaysToDateStr('2026-06-15', 1)).toBe('2026-06-16');
    });
  });
});
