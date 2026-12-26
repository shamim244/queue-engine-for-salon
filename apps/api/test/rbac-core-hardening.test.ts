import { describe, it, expect, beforeEach } from 'bun:test';
import { Elysia } from 'elysia';
import { salonRoutes } from '../src/routes/salon.routes';
import { loyaltyRoutes } from '../src/routes/loyalty.routes';
import { queueRoutes } from '../src/routes/queue.routes';
import { couponRoutes } from '../src/routes/coupon.routes';
import { walletRoutes } from '../src/routes/wallet.routes';
import { referralRoutes } from '../src/routes/referral.routes';
import { repository, seedDemoData } from '../src/db/repository';
import { authService } from '../src/auth/auth-service';
import { loyaltyRepo } from '../src/db/repositories/loyalty.repo';
import { planRepo } from '../src/db/repositories/plan.repo';
import { couponRepo } from '../src/db/repositories/coupon.repo';
import { walletService } from '../src/wallet/wallet.service';

describe('Group A RBAC & Multi-Tenant Hardening (Salons, Loyalty, Queue Quick-Add)', () => {
  const app = new Elysia()
    .use(salonRoutes)
    .use(loyaltyRoutes)
    .use(queueRoutes)
    .use(couponRoutes)
    .use(walletRoutes)
    .use(referralRoutes);

  let superAdminHeaders: Record<string, string> = {};
  let ownerAHeaders: Record<string, string> = {};
  let managerAHeaders: Record<string, string> = {};
  let staffAHeaders: Record<string, string> = {};
  let ownerBHeaders: Record<string, string> = {};
  let staffBHeaders: Record<string, string> = {};
  let customerHeaders: Record<string, string> = {};

  let salonAId = '';
  let salonASlug = '';
  let salonAStylistId = '';
  let salonAServiceId = '';
  let salonBId = '';
  let salonBStylistId = '';
  let salonBServiceId = '';
  let salonBLeaveId = '';
  let orgAId = '';

  async function loginHeaders(username: string, password: string): Promise<Record<string, string>> {
    const auth = await authService.authenticateUser(username, password);
    expect(auth).not.toBeNull();
    return { Authorization: `Bearer ${auth!.session.token}` };
  }

  beforeEach(async () => {
    seedDemoData();
    await authService.seedDefaultUsers();

    const suffix = Math.random().toString(36).slice(2, 8);
    const orgA = await repository.createOrganization({
      name: `RBAC Org A ${suffix}`,
      tier: 'PRO',
    });
    orgAId = orgA.id;

    const salonA = await repository.createSalon({
      name: `RBAC Salon A ${suffix}`,
      slug: `rbac-salon-a-${suffix}`,
      organizationId: orgA.id,
      phone: '+91 98111 00001',
      upiPaymentId: 'salona@upi',
      stylists: [{ name: 'Stylist A1', phone: '+91 98111 00002' }],
      services: [{ name: 'Salon A Cut', basePrice: 200, estimatedDurationMinutes: 25 }],
    });
    salonAId = salonA.id;
    salonASlug = salonA.slug;
    salonAStylistId = salonA.stylists[0].id;
    salonAServiceId = salonA.services[0].id;

    const salonB = await repository.createSalon({
      name: `RBAC Salon B ${suffix}`,
      slug: `rbac-salon-b-${suffix}`,
      phone: '+91 98222 00001',
      upiPaymentId: 'salonb@upi',
      stylists: [{ name: 'Stylist B1', phone: '+91 98222 00002' }],
      services: [{ name: 'Salon B Cut', basePrice: 300, estimatedDurationMinutes: 30 }],
    });
    salonBId = salonB.id;
    salonBStylistId = salonB.stylists[0].id;
    salonBServiceId = salonB.services[0].id;

    const leaveB = await repository.createStaffLeave({
      salonId: salonBId,
      stylistId: salonB.stylists[0].id,
      leaveDate: new Date().toISOString().slice(0, 10),
      reason: 'Salon B leave',
      status: 'PENDING',
      appliedBy: 'STAFF',
    });
    salonBLeaveId = leaveB.id;

    const ownerAUser = `rbac_owner_a_${suffix}`;
    const managerAUser = `rbac_mgr_a_${suffix}`;
    const staffAUser = `rbac_staff_a_${suffix}`;
    const ownerBUser = `rbac_owner_b_${suffix}`;
    const staffBUser = `rbac_staff_b_${suffix}`;
    const custUser = `rbac_cust_${suffix}`;

    await authService.createUser({
      username: ownerAUser,
      password: 'Password@123',
      role: 'SALON_OWNER',
      salonId: salonAId,
      organizationId: orgAId,
    });
    await authService.createUser({
      username: managerAUser,
      password: 'Password@123',
      role: 'BRANCH_MANAGER',
      salonId: salonAId,
      organizationId: orgAId,
    });
    await authService.createUser({
      username: staffAUser,
      password: 'Password@123',
      role: 'STAFF',
      salonId: salonAId,
      organizationId: orgAId,
      staffId: salonAStylistId,
    });
    await authService.createUser({
      username: ownerBUser,
      password: 'Password@123',
      role: 'SALON_OWNER',
      salonId: salonBId,
    });
    await authService.createUser({
      username: staffBUser,
      password: 'Password@123',
      role: 'STAFF',
      salonId: salonBId,
      staffId: salonB.stylists[0].id,
    });
    await authService.createUser({
      username: custUser,
      password: 'Password@123',
      role: 'CUSTOMER',
      phone: '9833300001',
    });

    superAdminHeaders = await loginHeaders('admin', 'Admin@123');
    ownerAHeaders = await loginHeaders(ownerAUser, 'Password@123');
    managerAHeaders = await loginHeaders(managerAUser, 'Password@123');
    staffAHeaders = await loginHeaders(staffAUser, 'Password@123');
    ownerBHeaders = await loginHeaders(ownerBUser, 'Password@123');
    staffBHeaders = await loginHeaders(staffBUser, 'Password@123');
    customerHeaders = await loginHeaders(custUser, 'Password@123');
  });

  describe('1. Salon Routes RBAC & Cross-Tenant Isolation', () => {
    it('gates POST /organizations/:id/tier and /plan strictly to SUPER_ADMIN', async () => {
      const plans = await planRepo.getAllPlans();
      const planId = plans[0].id;

      for (const badHeaders of [{}, customerHeaders, ownerAHeaders, staffAHeaders]) {
        const expectedStatus = Object.keys(badHeaders).length === 0 ? 401 : 403;

        const tierRes = await app.handle(
          new Request(`http://localhost/api/salons/organizations/${orgAId}/tier`, {
            method: 'POST',
            headers: { ...badHeaders, 'Content-Type': 'application/json' },
            body: JSON.stringify({ tier: 'ENTERPRISE' }),
          })
        );
        expect(tierRes.status).toBe(expectedStatus);

        const planRes = await app.handle(
          new Request(`http://localhost/api/salons/organizations/${orgAId}/plan`, {
            method: 'POST',
            headers: { ...badHeaders, 'Content-Type': 'application/json' },
            body: JSON.stringify({ planId }),
          })
        );
        expect(planRes.status).toBe(expectedStatus);
      }

      const okTier = await app.handle(
        new Request(`http://localhost/api/salons/organizations/${orgAId}/tier`, {
          method: 'POST',
          headers: { ...superAdminHeaders, 'Content-Type': 'application/json' },
          body: JSON.stringify({ tier: 'ENTERPRISE' }),
        })
      );
      expect(okTier.status).toBe(200);

      const okPlan = await app.handle(
        new Request(`http://localhost/api/salons/organizations/${orgAId}/plan`, {
          method: 'POST',
          headers: { ...superAdminHeaders, 'Content-Type': 'application/json' },
          body: JSON.stringify({ planId }),
        })
      );
      expect(okPlan.status).toBe(200);
    });

    it('gates DELETE /:id strictly to SUPER_ADMIN and prevents owner/customer deletion', async () => {
      for (const badHeaders of [{}, customerHeaders, ownerAHeaders, staffAHeaders]) {
        const expectedStatus = Object.keys(badHeaders).length === 0 ? 401 : 403;
        const res = await app.handle(
          new Request(`http://localhost/api/salons/${salonAId}`, {
            method: 'DELETE',
            headers: badHeaders,
          })
        );
        expect(res.status).toBe(expectedStatus);
      }
      expect(await repository.getSalonById(salonAId, { skipCache: true })).not.toBeNull();

      const okDel = await app.handle(
        new Request(`http://localhost/api/salons/${salonAId}`, {
          method: 'DELETE',
          headers: superAdminHeaders,
        })
      );
      expect(okDel.status).toBe(200);
      expect(await repository.getSalonById(salonAId, { skipCache: true })).toBeNull();
    });

    it('gates PATCH /:id on ALL fields (upiPaymentId, status, loyaltyEnabled) against unauth, staff, customer, and cross-tenant owner', async () => {
      const payload = {
        upiPaymentId: 'hijacked@upi',
        status: 'SUSPENDED',
        loyaltyEnabled: false,
      };

      const unauthRes = await app.handle(
        new Request(`http://localhost/api/salons/${salonAId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        })
      );
      expect(unauthRes.status).toBe(401);

      for (const badHeaders of [customerHeaders, staffAHeaders, ownerBHeaders]) {
        const res = await app.handle(
          new Request(`http://localhost/api/salons/${salonAId}`, {
            method: 'PATCH',
            headers: { ...badHeaders, 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          })
        );
        expect(res.status).toBe(403);
      }

      const unchanged = await repository.getSalonById(salonAId, { skipCache: true });
      expect(unchanged?.upiPaymentId).toBe('salona@upi');
      expect(unchanged?.loyaltyEnabled).not.toBe(false);

      const notFoundRes = await app.handle(
        new Request('http://localhost/api/salons/nonexistent-salon-xyz', {
          method: 'PATCH',
          headers: { ...ownerAHeaders, 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: 'Ghost' }),
        })
      );
      expect(notFoundRes.status).toBe(404);

      const ownerOk = await app.handle(
        new Request(`http://localhost/api/salons/${salonASlug}`, {
          method: 'PATCH',
          headers: { ...ownerAHeaders, 'Content-Type': 'application/json' },
          body: JSON.stringify({ upiPaymentId: 'validowner@upi', loyaltyEnabled: false }),
        })
      );
      expect(ownerOk.status).toBe(200);
      const ownerJson = await ownerOk.json();
      expect(ownerJson.salon.upiPaymentId).toBe('validowner@upi');
      expect(ownerJson.salon.loyaltyEnabled).toBe(false);

      const mgrOk = await app.handle(
        new Request(`http://localhost/api/salons/${salonAId}`, {
          method: 'PATCH',
          headers: { ...managerAHeaders, 'Content-Type': 'application/json' },
          body: JSON.stringify({ loyaltyEnabled: true }),
        })
      );
      expect(mgrOk.status).toBe(200);
    });

    it('gates stylists, mode, and services mutations to authorized owner/manager/admin and blocks cross-salon IDOR', async () => {
      // Unauth -> 401
      const unauthStylist = await app.handle(
        new Request(`http://localhost/api/salons/${salonAId}/stylists`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: 'Rogue Stylist' }),
        })
      );
      expect(unauthStylist.status).toBe(401);

      // Customer / Staff / Cross-tenant owner -> 403
      for (const badHeaders of [customerHeaders, staffAHeaders, ownerBHeaders]) {
        const modeRes = await app.handle(
          new Request(`http://localhost/api/salons/${salonAId}/mode`, {
            method: 'POST',
            headers: { ...badHeaders, 'Content-Type': 'application/json' },
            body: JSON.stringify({ mode: 'STATION_BASED' }),
          })
        );
        expect(modeRes.status).toBe(403);

        const addSrvRes = await app.handle(
          new Request(`http://localhost/api/salons/${salonAId}/services`, {
            method: 'POST',
            headers: { ...badHeaders, 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: 'Hack Cut', basePrice: 1, estimatedDurationMinutes: 5 }),
          })
        );
        expect(addSrvRes.status).toBe(403);

        const patchSrvRes = await app.handle(
          new Request(`http://localhost/api/salons/${salonAId}/services/${salonAServiceId}`, {
            method: 'PATCH',
            headers: { ...badHeaders, 'Content-Type': 'application/json' },
            body: JSON.stringify({ basePrice: 1 }),
          })
        );
        expect(patchSrvRes.status).toBe(403);

        const delSrvRes = await app.handle(
          new Request(`http://localhost/api/salons/${salonAId}/services/${salonAServiceId}`, {
            method: 'DELETE',
            headers: badHeaders,
          })
        );
        expect(delSrvRes.status).toBe(403);
      }

      // Cross-salon serviceId IDOR by Owner A targeting Salon B's service under Salon A's URL -> 404
      const crossSrvPatch = await app.handle(
        new Request(`http://localhost/api/salons/${salonAId}/services/${salonBServiceId}`, {
          method: 'PATCH',
          headers: { ...ownerAHeaders, 'Content-Type': 'application/json' },
          body: JSON.stringify({ basePrice: 1 }),
        })
      );
      expect(crossSrvPatch.status).toBe(404);

      const crossSrvDel = await app.handle(
        new Request(`http://localhost/api/salons/${salonAId}/services/${salonBServiceId}`, {
          method: 'DELETE',
          headers: ownerAHeaders,
        })
      );
      expect(crossSrvDel.status).toBe(404);

      // Nonexistent salon -> 404 cleanly
      const missingSalonRes = await app.handle(
        new Request('http://localhost/api/salons/does-not-exist/services', {
          method: 'POST',
          headers: { ...ownerAHeaders, 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: 'Cut', basePrice: 100, estimatedDurationMinutes: 15 }),
        })
      );
      expect(missingSalonRes.status).toBe(404);

      // Authorized Owner A -> 200
      const okStylist = await app.handle(
        new Request(`http://localhost/api/salons/${salonASlug}/stylists`, {
          method: 'POST',
          headers: { ...ownerAHeaders, 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: 'Valid Stylist' }),
        })
      );
      expect(okStylist.status).toBe(200);

      const okMode = await app.handle(
        new Request(`http://localhost/api/salons/${salonAId}/mode`, {
          method: 'POST',
          headers: { ...managerAHeaders, 'Content-Type': 'application/json' },
          body: JSON.stringify({ mode: 'STATION_BASED' }),
        })
      );
      expect(okMode.status).toBe(200);

      const okAddSrv = await app.handle(
        new Request(`http://localhost/api/salons/${salonAId}/services`, {
          method: 'POST',
          headers: { ...ownerAHeaders, 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: 'Beard Sculpt', basePrice: 120, estimatedDurationMinutes: 15 }),
        })
      );
      expect(okAddSrv.status).toBe(200);
      const createdSrvId = (await okAddSrv.json()).service.id;

      const okPatchSrv = await app.handle(
        new Request(`http://localhost/api/salons/${salonAId}/services/${createdSrvId}`, {
          method: 'PATCH',
          headers: { ...ownerAHeaders, 'Content-Type': 'application/json' },
          body: JSON.stringify({ basePrice: 140 }),
        })
      );
      expect(okPatchSrv.status).toBe(200);

      const okDelSrv = await app.handle(
        new Request(`http://localhost/api/salons/${salonAId}/services/${createdSrvId}`, {
          method: 'DELETE',
          headers: ownerAHeaders,
        })
      );
      expect(okDelSrv.status).toBe(200);
    });

    it('gates metrics, staff-leaves, handle-absence, and stranded-tickets to authorized salon staff/owner/manager/admin', async () => {
      const today = new Date().toISOString().slice(0, 10);

      // Unauth -> 401
      expect(
        (await app.handle(new Request(`http://localhost/api/salons/${salonAId}/metrics`))).status
      ).toBe(401);
      expect(
        (await app.handle(new Request(`http://localhost/api/salons/${salonAId}/staff-leaves`))).status
      ).toBe(401);

      // Customer & cross-tenant Staff B & cross-tenant Owner B -> 403
      for (const badHeaders of [customerHeaders, staffBHeaders, ownerBHeaders]) {
        expect(
          (
            await app.handle(
              new Request(`http://localhost/api/salons/${salonAId}/metrics`, { headers: badHeaders })
            )
          ).status
        ).toBe(403);

        expect(
          (
            await app.handle(
              new Request(`http://localhost/api/salons/${salonAId}/staff-leaves`, {
                method: 'POST',
                headers: { ...badHeaders, 'Content-Type': 'application/json' },
                body: JSON.stringify({ stylistId: salonAStylistId, leaveDate: today }),
              })
            )
          ).status
        ).toBe(403);

        expect(
          (
            await app.handle(
              new Request(
                `http://localhost/api/salons/${salonAId}/stylists/${salonAStylistId}/stranded-tickets`,
                { headers: badHeaders }
              )
            )
          ).status
        ).toBe(403);

        expect(
          (
            await app.handle(
              new Request(`http://localhost/api/salons/${salonAId}/staff-leaves/handle-absence`, {
                method: 'POST',
                headers: { ...badHeaders, 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  stylistId: salonAStylistId,
                  action: 'UNIVERSAL_FAST_LINE',
                }),
              })
            )
          ).status
        ).toBe(403);
      }

      // Cross-salon leaveId IDOR under Salon A URL -> 404
      const crossLeavePatch = await app.handle(
        new Request(`http://localhost/api/salons/${salonAId}/staff-leaves/${salonBLeaveId}`, {
          method: 'PATCH',
          headers: { ...ownerAHeaders, 'Content-Type': 'application/json' },
          body: JSON.stringify({ status: 'REJECTED' }),
        })
      );
      expect(crossLeavePatch.status).toBe(404);

      // Authorized Staff A -> 200 across operational endpoints
      expect(
        (
          await app.handle(
            new Request(`http://localhost/api/salons/${salonAId}/metrics`, { headers: staffAHeaders })
          )
        ).status
      ).toBe(200);

      const createLeaveRes = await app.handle(
        new Request(`http://localhost/api/salons/${salonAId}/staff-leaves`, {
          method: 'POST',
          headers: { ...staffAHeaders, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            stylistId: salonAStylistId,
            leaveDate: today,
            status: 'PENDING',
            appliedBy: 'STAFF',
          }),
        })
      );
      expect(createLeaveRes.status).toBe(200);
      const leaveId = (await createLeaveRes.json()).leave.id;

      expect(
        (
          await app.handle(
            new Request(`http://localhost/api/salons/${salonAId}/staff-leaves`, {
              headers: staffAHeaders,
            })
          )
        ).status
      ).toBe(200);

      expect(
        (
          await app.handle(
            new Request(`http://localhost/api/salons/${salonAId}/staff-leaves/${leaveId}`, {
              method: 'PATCH',
              headers: { ...ownerAHeaders, 'Content-Type': 'application/json' },
              body: JSON.stringify({ status: 'APPROVED' }),
            })
          )
        ).status
      ).toBe(200);

      expect(
        (
          await app.handle(
            new Request(
              `http://localhost/api/salons/${salonAId}/stylists/${salonAStylistId}/stranded-tickets`,
              { headers: staffAHeaders }
            )
          )
        ).status
      ).toBe(200);

      expect(
        (
          await app.handle(
            new Request(`http://localhost/api/salons/${salonAId}/staff-leaves/handle-absence`, {
              method: 'POST',
              headers: { ...staffAHeaders, 'Content-Type': 'application/json' },
              body: JSON.stringify({
                stylistId: salonAStylistId,
                action: 'UNIVERSAL_FAST_LINE',
              }),
            })
          )
        ).status
      ).toBe(200);
    });

    it('blocks cross-salon stylist IDOR in staff-leaves, handle-absence (stylistId & targetStylistId), stranded-tickets, and stylistRepo', async () => {
      const today = new Date().toISOString().slice(0, 10);

      for (const actorHeaders of [ownerAHeaders, staffAHeaders]) {
        // Cross-salon stylistId on POST /:id/staff-leaves -> 404
        const crossLeaveCreate = await app.handle(
          new Request(`http://localhost/api/salons/${salonAId}/staff-leaves`, {
            method: 'POST',
            headers: { ...actorHeaders, 'Content-Type': 'application/json' },
            body: JSON.stringify({
              stylistId: salonBStylistId,
              leaveDate: today,
              status: 'APPROVED',
            }),
          })
        );
        expect(crossLeaveCreate.status).toBe(404);

        // Cross-salon stylistId on POST /:id/staff-leaves/handle-absence -> 404
        const crossAbsenceSource = await app.handle(
          new Request(`http://localhost/api/salons/${salonAId}/staff-leaves/handle-absence`, {
            method: 'POST',
            headers: { ...actorHeaders, 'Content-Type': 'application/json' },
            body: JSON.stringify({
              stylistId: salonBStylistId,
              action: 'UNIVERSAL_FAST_LINE',
            }),
          })
        );
        expect(crossAbsenceSource.status).toBe(404);

        // Cross-salon targetStylistId on POST /:id/staff-leaves/handle-absence -> 404
        const crossAbsenceTarget = await app.handle(
          new Request(`http://localhost/api/salons/${salonAId}/staff-leaves/handle-absence`, {
            method: 'POST',
            headers: { ...actorHeaders, 'Content-Type': 'application/json' },
            body: JSON.stringify({
              stylistId: salonAStylistId,
              action: 'REASSIGN_STYLIST',
              targetStylistId: salonBStylistId,
            }),
          })
        );
        expect(crossAbsenceTarget.status).toBe(404);

        // Cross-salon stylistId on GET /:id/stylists/:stylistId/stranded-tickets -> 404
        const crossStranded = await app.handle(
          new Request(
            `http://localhost/api/salons/${salonAId}/stylists/${salonBStylistId}/stranded-tickets`,
            { headers: actorHeaders }
          )
        );
        expect(crossStranded.status).toBe(404);
      }

      // Direct repository boundary enforcement (defense in depth)
      await expect(
        repository.createStaffLeave({
          salonId: salonAId,
          stylistId: salonBStylistId,
          leaveDate: today,
          status: 'APPROVED',
        })
      ).rejects.toThrow();

      await expect(
        repository.handleStaffAbsenceRecovery({
          salonId: salonAId,
          stylistId: salonBStylistId,
          action: 'UNIVERSAL_FAST_LINE',
        })
      ).rejects.toThrow();

      await expect(
        repository.handleStaffAbsenceRecovery({
          salonId: salonAId,
          stylistId: salonAStylistId,
          action: 'REASSIGN_STYLIST',
          targetStylistId: salonBStylistId,
        })
      ).rejects.toThrow();

      const { stylistRepo } = await import('../src/db/repositories/stylist.repo');
      expect(await stylistRepo.updateStylistPreference(salonBStylistId, { isActive: false }, salonAId)).toBe(false);

      // Verify Salon B's stylist remains active and untouched
      const salonB = await repository.getSalonById(salonBId, { skipCache: true });
      const salonBStylist = salonB?.stylists.find((s) => s.id === salonBStylistId);
      expect(salonBStylist?.isActive).toBe(true);
    });

    it('keeps public storefront and onboarding salon endpoints accessible', async () => {
      expect(
        (await app.handle(new Request('http://localhost/api/salons/check-slug?slug=ramesh-barber'))).status
      ).toBe(200);
      expect(
        (await app.handle(new Request(`http://localhost/api/salons/${salonASlug}`))).status
      ).toBe(200);
      expect(
        (await app.handle(new Request(`http://localhost/api/salons/${salonAId}/quota`))).status
      ).toBe(401);
      expect(
        (
          await app.handle(
            new Request(`http://localhost/api/salons/${salonAId}/quota`, {
              headers: ownerAHeaders,
            })
          )
        ).status
      ).toBe(200);
      expect(
        (await app.handle(new Request(`http://localhost/api/salons/${salonAId}/expiry-policy`))).status
      ).toBe(200);
      expect(
        (
          await app.handle(
            new Request('http://localhost/api/salons/register', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                name: 'Public Onboarding Salon',
                phone: '+91 98444 00001',
              }),
            })
          )
        ).status
      ).toBe(200);
    });
  });

  describe('2. Loyalty Routes RBAC & Cross-Tenant Isolation', () => {
    it('gates POST /api/loyalty/redeem to authorized salon staff/owner/manager/admin', async () => {
      const voucherCode = `REW_RBAC_${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
      await loyaltyRepo.createVoucher({
        id: `v_${voucherCode}`,
        voucherCode,
        salonId: salonAId,
        customerPhone: '9833300001',
        rewardServiceId: salonAServiceId,
        rewardServiceName: 'Salon A Cut',
        rewardServicePrice: 200,
        status: 'ACTIVE',
        unlockedAt: new Date(),
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const unauthRes = await app.handle(
        new Request('http://localhost/api/loyalty/redeem', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ voucherCode, salonId: salonAId, ticketId: 'tkt-rbac-1' }),
        })
      );
      expect(unauthRes.status).toBe(401);

      for (const badHeaders of [customerHeaders, staffBHeaders, ownerBHeaders]) {
        const res = await app.handle(
          new Request('http://localhost/api/loyalty/redeem', {
            method: 'POST',
            headers: { ...badHeaders, 'Content-Type': 'application/json' },
            body: JSON.stringify({ voucherCode, salonId: salonAId, ticketId: 'tkt-rbac-1' }),
          })
        );
        expect(res.status).toBe(403);
      }

      const voucherStillActive = await loyaltyRepo.getVoucherByCode(voucherCode, salonAId);
      expect(voucherStillActive?.status).toBe('ACTIVE');

      const okRes = await app.handle(
        new Request('http://localhost/api/loyalty/redeem', {
          method: 'POST',
          headers: { ...staffAHeaders, 'Content-Type': 'application/json' },
          body: JSON.stringify({ voucherCode, salonId: salonAId, ticketId: 'tkt-rbac-1' }),
        })
      );
      expect(okRes.status).toBe(200);
      expect((await loyaltyRepo.getVoucherByCode(voucherCode, salonAId))?.status).toBe('REDEEMED');
    });

    it('gates GET and POST /api/loyalty/salon-settings properly', async () => {
      expect(
        (
          await app.handle(
            new Request(`http://localhost/api/loyalty/salon-settings?salonId=${salonAId}`)
          )
        ).status
      ).toBe(401);

      for (const badHeaders of [customerHeaders, ownerBHeaders, staffBHeaders]) {
        expect(
          (
            await app.handle(
              new Request(`http://localhost/api/loyalty/salon-settings?salonId=${salonAId}`, {
                headers: badHeaders,
              })
            )
          ).status
        ).toBe(403);
      }

      expect(
        (
          await app.handle(
            new Request(`http://localhost/api/loyalty/salon-settings?salonId=${salonAId}`, {
              headers: staffAHeaders,
            })
          )
        ).status
      ).toBe(200);

      // POST /salon-settings: unauth -> 401; customer / staff / cross-tenant owner -> 403
      expect(
        (
          await app.handle(
            new Request('http://localhost/api/loyalty/salon-settings', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ salonId: salonAId, stampGoal: 9 }),
            })
          )
        ).status
      ).toBe(401);

      for (const badHeaders of [customerHeaders, staffAHeaders, ownerBHeaders]) {
        expect(
          (
            await app.handle(
              new Request('http://localhost/api/loyalty/salon-settings', {
                method: 'POST',
                headers: { ...badHeaders, 'Content-Type': 'application/json' },
                body: JSON.stringify({ salonId: salonAId, stampGoal: 9 }),
              })
            )
          ).status
        ).toBe(403);
      }

      const okPost = await app.handle(
        new Request('http://localhost/api/loyalty/salon-settings', {
          method: 'POST',
          headers: { ...ownerAHeaders, 'Content-Type': 'application/json' },
          body: JSON.stringify({ salonId: salonAId, stampGoal: 8 }),
        })
      );
      expect(okPost.status).toBe(200);
      expect((await okPost.json()).salon.loyaltyStampGoal).toBe(8);
    });

    it('gates GET /api/loyalty/admin/stats strictly to SUPER_ADMIN', async () => {
      expect(
        (await app.handle(new Request('http://localhost/api/loyalty/admin/stats'))).status
      ).toBe(401);

      for (const badHeaders of [customerHeaders, staffAHeaders, ownerAHeaders]) {
        expect(
          (
            await app.handle(
              new Request('http://localhost/api/loyalty/admin/stats', { headers: badHeaders })
            )
          ).status
        ).toBe(403);
      }

      const okRes = await app.handle(
        new Request('http://localhost/api/loyalty/admin/stats', { headers: superAdminHeaders })
      );
      expect(okRes.status).toBe(200);
      expect((await okRes.json()).success).toBe(true);
    });
  });

  describe('3. Queue Quick-Add RBAC & Cross-Tenant Isolation', () => {
    it('gates POST /api/queue/quick-add to authorized salon staff/owner/manager/admin', async () => {
      const unauthRes = await app.handle(
        new Request('http://localhost/api/queue/quick-add', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ salonSlug: salonASlug, customerName: 'Walkin Guest' }),
        })
      );
      expect(unauthRes.status).toBe(401);

      for (const badHeaders of [customerHeaders, staffBHeaders, ownerBHeaders]) {
        const res = await app.handle(
          new Request('http://localhost/api/queue/quick-add', {
            method: 'POST',
            headers: { ...badHeaders, 'Content-Type': 'application/json' },
            body: JSON.stringify({ salonSlug: salonASlug, customerName: 'Walkin Guest' }),
          })
        );
        expect(res.status).toBe(403);
      }

      const notFoundRes = await app.handle(
        new Request('http://localhost/api/queue/quick-add', {
          method: 'POST',
          headers: { ...staffAHeaders, 'Content-Type': 'application/json' },
          body: JSON.stringify({ salonSlug: 'missing-salon-slug', customerName: 'Walkin Guest' }),
        })
      );
      expect(notFoundRes.status).toBe(404);

      for (const goodHeaders of [staffAHeaders, ownerAHeaders, managerAHeaders, superAdminHeaders]) {
        const okRes = await app.handle(
          new Request('http://localhost/api/queue/quick-add', {
            method: 'POST',
            headers: { ...goodHeaders, 'Content-Type': 'application/json' },
            body: JSON.stringify({ salonSlug: salonASlug, customerName: 'Authorized Walkin' }),
          })
        );
        expect(okRes.status).toBe(200);
        const data = await okRes.json();
        expect(data.success).toBe(true);
        expect(data.ticket.salonId).toBe(salonAId);
      }
    });
  });

  describe('4. Multi-Tenant READ/LIST Isolation (Salons, Orgs, Coupons, Wallets, Referrals)', () => {
    it('sanitizes private fields on GET /api/salons and GET /api/salons/:id and scopes owner list', async () => {
      await repository.updateSalon(salonBId, {
        wifiSsid: 'SalonB-Guest',
        wifiPassword: 'secret-wifi-password-b',
        enableLoungeWifi: false,
        email: 'private-b@salon.test',
      });

      // Unauthenticated public directory list: sanitized, zero private fields
      const pubListRes = await app.handle(new Request('http://localhost/api/salons'));
      expect(pubListRes.status).toBe(200);
      const pubList = await pubListRes.json();
      expect(Array.isArray(pubList)).toBe(true);
      const pubB = pubList.find((s: any) => s.id === salonBId);
      expect(pubB).toBeDefined();
      expect(pubB.name).toBeDefined();
      expect(pubB.upiPaymentId).toBeUndefined();
      expect(pubB.wifiPassword).toBeUndefined();
      expect(pubB.email).toBeUndefined();
      expect(pubB.ownerId).toBeUndefined();

      // Authenticated Salon A owner: sees ONLY Salon A (never Salon B)
      const ownerListRes = await app.handle(
        new Request('http://localhost/api/salons', { headers: ownerAHeaders })
      );
      expect(ownerListRes.status).toBe(200);
      const ownerList = await ownerListRes.json();
      expect(ownerList.some((s: any) => s.id === salonAId)).toBe(true);
      expect(ownerList.some((s: any) => s.id === salonBId)).toBe(false);

      // Authenticated Salon A owner with ?directory=true: sanitized, no Salon B secrets
      const dirRes = await app.handle(
        new Request('http://localhost/api/salons?directory=true', { headers: ownerAHeaders })
      );
      expect(dirRes.status).toBe(200);
      const dirList = await dirRes.json();
      const dirB = dirList.find((s: any) => s.id === salonBId);
      expect(dirB).toBeDefined();
      expect(dirB.upiPaymentId).toBeUndefined();
      expect(dirB.wifiPassword).toBeUndefined();
      expect(dirB.email).toBeUndefined();

      // SUPER_ADMIN sees ALL salons with full operational fields
      const adminListRes = await app.handle(
        new Request('http://localhost/api/salons', { headers: superAdminHeaders })
      );
      expect(adminListRes.status).toBe(200);
      const adminList = await adminListRes.json();
      const adminB = adminList.find((s: any) => s.id === salonBId);
      expect(adminB).toBeDefined();
      expect(adminB.upiPaymentId).toBe('salonb@upi');
      expect(adminB.wifiPassword).toBe('secret-wifi-password-b');

      // GET /api/salons/:id blocks private fields for unauthorized caller, strips wifiPassword when disabled
      const unauthDetailRes = await app.handle(new Request(`http://localhost/api/salons/${salonBId}`));
      expect(unauthDetailRes.status).toBe(200);
      const unauthDetail = await unauthDetailRes.json();
      expect(unauthDetail.salon.upiPaymentId).toBeUndefined();
      expect(unauthDetail.salon.wifiPassword).toBeUndefined();
      expect(unauthDetail.salon.email).toBeUndefined();
      expect(unauthDetail.salon.ownerId).toBeUndefined();

      // When enableLoungeWifi is true, public TV/queue detail includes wifiPassword (but still not upiPaymentId/email)
      await repository.updateSalon(salonBId, { enableLoungeWifi: true });
      const loungeDetailRes = await app.handle(new Request(`http://localhost/api/salons/${salonBId}`));
      expect(loungeDetailRes.status).toBe(200);
      const loungeDetail = await loungeDetailRes.json();
      expect(loungeDetail.salon.wifiPassword).toBe('secret-wifi-password-b');
      expect(loungeDetail.salon.upiPaymentId).toBeUndefined();
      expect(loungeDetail.salon.email).toBeUndefined();

      // Authorized owner of Salon B receives full own salon details
      const ownerBDetailRes = await app.handle(
        new Request(`http://localhost/api/salons/${salonBId}`, { headers: ownerBHeaders })
      );
      expect(ownerBDetailRes.status).toBe(200);
      const ownerBDetail = await ownerBDetailRes.json();
      expect(ownerBDetail.salon.upiPaymentId).toBe('salonb@upi');
      expect(ownerBDetail.salon.wifiPassword).toBe('secret-wifi-password-b');
    });

    it('gates GET /api/salons/organizations to SUPER_ADMIN and /organizations/:id to own org or SUPER_ADMIN', async () => {
      const orgB = await repository.createOrganization({
        name: `RBAC Org B ${Math.random().toString(36).slice(2, 6)}`,
        tier: 'PRO',
      });

      expect(
        (await app.handle(new Request('http://localhost/api/salons/organizations'))).status
      ).toBe(401);
      for (const badHeaders of [customerHeaders, staffAHeaders, ownerAHeaders, managerAHeaders]) {
        expect(
          (
            await app.handle(
              new Request('http://localhost/api/salons/organizations', { headers: badHeaders })
            )
          ).status
        ).toBe(403);
      }
      expect(
        (
          await app.handle(
            new Request('http://localhost/api/salons/organizations', { headers: superAdminHeaders })
          )
        ).status
      ).toBe(200);

      // GET /organizations/:id
      expect(
        (await app.handle(new Request(`http://localhost/api/salons/organizations/${orgAId}`))).status
      ).toBe(401);
      expect(
        (
          await app.handle(
            new Request(`http://localhost/api/salons/organizations/${orgAId}`, {
              headers: customerHeaders,
            })
          )
        ).status
      ).toBe(403);
      expect(
        (
          await app.handle(
            new Request(`http://localhost/api/salons/organizations/${orgAId}`, {
              headers: staffAHeaders,
            })
          )
        ).status
      ).toBe(403);
      expect(
        (
          await app.handle(
            new Request(`http://localhost/api/salons/organizations/${orgB.id}`, {
              headers: ownerAHeaders,
            })
          )
        ).status
      ).toBe(403);
      expect(
        (
          await app.handle(
            new Request(`http://localhost/api/salons/organizations/${orgAId}`, {
              headers: ownerAHeaders,
            })
          )
        ).status
      ).toBe(200);
      expect(
        (
          await app.handle(
            new Request(`http://localhost/api/salons/organizations/${orgAId}`, {
              headers: managerAHeaders,
            })
          )
        ).status
      ).toBe(200);
      expect(
        (
          await app.handle(
            new Request(`http://localhost/api/salons/organizations/${orgB.id}`, {
              headers: superAdminHeaders,
            })
          )
        ).status
      ).toBe(200);
    });

    it('strictly scopes GET /api/coupons to authenticated role and own salon/org', async () => {
      const suf = Math.random().toString(36).slice(2, 7).toUpperCase();
      await couponRepo.createCoupon({
        code: `AONLY_${suf}`,
        targetType: 'SALON_SERVICE',
        salonId: salonAId,
        organizationId: orgAId,
        discountType: 'FLAT',
        discountValue: 50,
      });
      await couponRepo.createCoupon({
        code: `BONLY_${suf}`,
        targetType: 'SALON_SERVICE',
        salonId: salonBId,
        discountType: 'FLAT',
        discountValue: 75,
      });
      await couponRepo.createCoupon({
        code: `SUBONLY_${suf}`,
        targetType: 'SUBSCRIPTION',
        discountType: 'PERCENT',
        discountValue: 10,
      });

      // Unauth -> 401, customer/staff -> 403
      expect((await app.handle(new Request('http://localhost/api/coupons'))).status).toBe(401);
      for (const badHeaders of [customerHeaders, staffAHeaders]) {
        expect(
          (await app.handle(new Request('http://localhost/api/coupons', { headers: badHeaders })))
            .status
        ).toBe(403);
      }

      // Owner A querying Salon B -> 403
      expect(
        (
          await app.handle(
            new Request(`http://localhost/api/coupons?salonId=${salonBId}`, {
              headers: ownerAHeaders,
            })
          )
        ).status
      ).toBe(403);
      // Owner A querying another org -> 403
      expect(
        (
          await app.handle(
            new Request('http://localhost/api/coupons?organizationId=org_foreign_999', {
              headers: ownerAHeaders,
            })
          )
        ).status
      ).toBe(403);
      // Owner A querying SUBSCRIPTION -> 403
      expect(
        (
          await app.handle(
            new Request('http://localhost/api/coupons?targetType=SUBSCRIPTION', {
              headers: ownerAHeaders,
            })
          )
        ).status
      ).toBe(403);

      // Owner A unfiltered -> sees ONLY own salon coupon, zero foreign/subscription coupons
      const ownerARes = await app.handle(
        new Request('http://localhost/api/coupons', { headers: ownerAHeaders })
      );
      expect(ownerARes.status).toBe(200);
      const ownerACodes = (await ownerARes.json()).coupons.map((c: any) => c.code);
      expect(ownerACodes).toContain(`AONLY_${suf}`);
      expect(ownerACodes).not.toContain(`BONLY_${suf}`);
      expect(ownerACodes).not.toContain(`SUBONLY_${suf}`);

      // SUPER_ADMIN sees all
      const adminRes = await app.handle(
        new Request('http://localhost/api/coupons', { headers: superAdminHeaders })
      );
      expect(adminRes.status).toBe(200);
      const adminCodes = (await adminRes.json()).coupons.map((c: any) => c.code);
      expect(adminCodes).toContain(`AONLY_${suf}`);
      expect(adminCodes).toContain(`BONLY_${suf}`);
      expect(adminCodes).toContain(`SUBONLY_${suf}`);
    });

    it('strictly isolates GET /api/wallets/balance and /passbook across tenants and customers', async () => {
      await walletService.creditBonus({
        walletType: 'OWNER',
        identifier: orgAId,
        amount: 500,
        reason: 'Org A seed',
      });
      await walletService.creditBonus({
        walletType: 'OWNER',
        identifier: salonBId,
        amount: 900,
        reason: 'Salon B seed',
      });
      await walletService.creditBonus({
        walletType: 'CONSUMER',
        identifier: '9833300001',
        amount: 120,
        reason: 'Customer seed',
      });

      // Unauth -> 401
      expect(
        (
          await app.handle(
            new Request(`http://localhost/api/wallets/balance?walletType=OWNER&identifier=${orgAId}`)
          )
        ).status
      ).toBe(401);
      expect(
        (
          await app.handle(
            new Request(`http://localhost/api/wallets/passbook?walletType=OWNER&identifier=${orgAId}`)
          )
        ).status
      ).toBe(401);

      // Staff -> 403
      expect(
        (
          await app.handle(
            new Request(
              `http://localhost/api/wallets/balance?walletType=OWNER&identifier=${orgAId}`,
              { headers: staffAHeaders }
            )
          )
        ).status
      ).toBe(403);

      // Owner A cannot read Salon B wallet or unscoped consumer wallet
      expect(
        (
          await app.handle(
            new Request(
              `http://localhost/api/wallets/balance?walletType=OWNER&identifier=${salonBId}`,
              { headers: ownerAHeaders }
            )
          )
        ).status
      ).toBe(403);
      expect(
        (
          await app.handle(
            new Request(
              `http://localhost/api/wallets/passbook?walletType=OWNER&identifier=${salonBId}`,
              { headers: ownerAHeaders }
            )
          )
        ).status
      ).toBe(403);
      expect(
        (
          await app.handle(
            new Request(
              'http://localhost/api/wallets/balance?walletType=CONSUMER&identifier=9833300001',
              { headers: ownerAHeaders }
            )
          )
        ).status
      ).toBe(403);

      // Owner A can read own org wallet
      const ownBalRes = await app.handle(
        new Request(`http://localhost/api/wallets/balance?walletType=OWNER&identifier=${orgAId}`, {
          headers: ownerAHeaders,
        })
      );
      expect(ownBalRes.status).toBe(200);
      expect((await ownBalRes.json()).balance).toBe(500);

      // Customer can read own CONSUMER wallet (matching phone and normalized +91 variant), NOT another phone or OWNER wallet
      const custOwnRes = await app.handle(
        new Request(
          'http://localhost/api/wallets/balance?walletType=CONSUMER&identifier=9833300001',
          { headers: customerHeaders }
        )
      );
      expect(custOwnRes.status).toBe(200);
      expect((await custOwnRes.json()).balance).toBe(120);

      const custPrefixedRes = await app.handle(
        new Request(
          'http://localhost/api/wallets/balance?walletType=CONSUMER&identifier=+919833300001',
          { headers: customerHeaders }
        )
      );
      expect(custPrefixedRes.status).toBe(200);

      expect(
        (
          await app.handle(
            new Request(
              'http://localhost/api/wallets/balance?walletType=CONSUMER&identifier=9999999999',
              { headers: customerHeaders }
            )
          )
        ).status
      ).toBe(403);
      expect(
        (
          await app.handle(
            new Request(
              `http://localhost/api/wallets/balance?walletType=OWNER&identifier=${orgAId}`,
              { headers: customerHeaders }
            )
          )
        ).status
      ).toBe(403);

      // SUPER_ADMIN can read any wallet
      const adminBalRes = await app.handle(
        new Request(`http://localhost/api/wallets/balance?walletType=OWNER&identifier=${salonBId}`, {
          headers: superAdminHeaders,
        })
      );
      expect(adminBalRes.status).toBe(200);
      expect((await adminBalRes.json()).balance).toBe(900);
    });

    it('strictly isolates GET /api/referrals/stats and /client-loyalty while keeping /check-code public', async () => {
      // /check-code remains public
      expect(
        (await app.handle(new Request('http://localhost/api/referrals/check-code?code=REF_NEW123')))
          .status
      ).toBe(200);

      // Unauth -> 401
      expect(
        (
          await app.handle(
            new Request(`http://localhost/api/referrals/stats?referrerOrgId=${orgAId}`)
          )
        ).status
      ).toBe(401);
      expect(
        (
          await app.handle(
            new Request(`http://localhost/api/referrals/client-loyalty?salonId=${salonAId}`)
          )
        ).status
      ).toBe(401);

      // Cross-tenant owner & customer blocks on /stats
      expect(
        (
          await app.handle(
            new Request(`http://localhost/api/referrals/stats?salonId=${salonBId}`, {
              headers: ownerAHeaders,
            })
          )
        ).status
      ).toBe(403);
      expect(
        (
          await app.handle(
            new Request('http://localhost/api/referrals/stats?referrerOrgId=org_foreign_999', {
              headers: ownerAHeaders,
            })
          )
        ).status
      ).toBe(403);
      expect(
        (
          await app.handle(
            new Request('http://localhost/api/referrals/stats', { headers: ownerAHeaders })
          )
        ).status
      ).toBe(403);
      expect(
        (
          await app.handle(
            new Request('http://localhost/api/referrals/stats?referrerPhone=9999999999', {
              headers: customerHeaders,
            })
          )
        ).status
      ).toBe(403);
      expect(
        (
          await app.handle(
            new Request(`http://localhost/api/referrals/stats?referrerOrgId=${orgAId}`, {
              headers: customerHeaders,
            })
          )
        ).status
      ).toBe(403);

      // Authorized owner A & customer own-phone & SUPER_ADMIN -> 200
      expect(
        (
          await app.handle(
            new Request(`http://localhost/api/referrals/stats?referrerOrgId=${orgAId}`, {
              headers: ownerAHeaders,
            })
          )
        ).status
      ).toBe(200);
      expect(
        (
          await app.handle(
            new Request('http://localhost/api/referrals/stats?referrerPhone=9833300001', {
              headers: customerHeaders,
            })
          )
        ).status
      ).toBe(200);
      expect(
        (
          await app.handle(
            new Request('http://localhost/api/referrals/stats', { headers: superAdminHeaders })
          )
        ).status
      ).toBe(200);

      // /client-loyalty cross-tenant & role blocks
      expect(
        (
          await app.handle(
            new Request(`http://localhost/api/referrals/client-loyalty?salonId=${salonBId}`, {
              headers: ownerAHeaders,
            })
          )
        ).status
      ).toBe(403);
      expect(
        (
          await app.handle(
            new Request(`http://localhost/api/referrals/client-loyalty?salonId=${salonAId}`, {
              headers: customerHeaders,
            })
          )
        ).status
      ).toBe(403);
      expect(
        (
          await app.handle(
            new Request(`http://localhost/api/referrals/client-loyalty?salonId=${salonAId}`, {
              headers: ownerAHeaders,
            })
          )
        ).status
      ).toBe(200);
      expect(
        (
          await app.handle(
            new Request(`http://localhost/api/referrals/client-loyalty?salonId=${salonBId}`, {
              headers: superAdminHeaders,
            })
          )
        ).status
      ).toBe(200);
    });
  });
});
