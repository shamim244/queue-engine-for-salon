import { describe, it, expect, beforeEach } from 'bun:test';
import { Elysia } from 'elysia';
import { app } from '../index';
import { authService } from '../src/auth/auth-service';
import { seedDemoData } from '../src/db/repository';
import { cacheService } from '../src/cache/cache.service';

describe('Admin & Financial Route Security Lockdown (Fail-Closed)', () => {
  let superAdminToken = '';
  let ownerToken = '';

  beforeEach(async () => {
    seedDemoData();
    await authService.seedDefaultUsers();
    await cacheService.del('landing_page_config');

    const adminAuth = await authService.authenticateUser('admin', 'Admin@123');
    superAdminToken = adminAuth?.session?.token || '';

    const ownerAuth = await authService.authenticateUser('owner', 'Owner@123');
    ownerToken = ownerAuth?.session?.token || '';
  });

  it('rejects unauthenticated requests to /api/admin/security/settings (401)', async () => {
    const getRes = await app.handle(
      new Request('http://localhost/api/admin/security/settings')
    );
    expect(getRes.status).toBe(401);

    const putRes = await app.handle(
      new Request('http://localhost/api/admin/security/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pinMaxAttempts: 1 }),
      })
    );
    expect(putRes.status).toBe(401);
  });

  it('rejects non-SUPER_ADMIN (SALON_OWNER) on /api/admin/settings & /api/admin/users (403)', async () => {
    const resSettings = await app.handle(
      new Request('http://localhost/api/admin/settings', {
        headers: { Authorization: `Bearer ${ownerToken}` },
      })
    );
    expect(resSettings.status).toBe(403);

    const resUsers = await app.handle(
      new Request('http://localhost/api/admin/users', {
        headers: { Authorization: `Bearer ${ownerToken}` },
      })
    );
    expect(resUsers.status).toBe(403);
  });

  it('rejects unauthenticated access to /api/admin/settings, kill-switch, and users (401)', async () => {
    expect((await app.handle(new Request('http://localhost/api/admin/settings'))).status).toBe(401);
    expect(
      (
        await app.handle(
          new Request('http://localhost/api/admin/kill-switch', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ active: true }),
          })
        )
      ).status
    ).toBe(401);
    expect((await app.handle(new Request('http://localhost/api/admin/users'))).status).toBe(401);
  });

  it('rejects unauthenticated access to payment admin, orders, subscription, plan mutation, and wallet credit routes (401)', async () => {
    expect(
      (await app.handle(new Request('http://localhost/api/payments/admin/pending'))).status
    ).toBe(401);
    expect(
      (await app.handle(new Request('http://localhost/api/payments/orders?limit=abc'))).status
    ).toBe(401);
    expect(
      (await app.handle(new Request('http://localhost/api/payments/subscriptions/org-fake'))).status
    ).toBe(401);
    expect(
      (await app.handle(new Request('http://localhost/api/payments/order-fake'))).status
    ).toBe(401);

    expect(
      (
        await app.handle(
          new Request('http://localhost/api/payments/admin/approve', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ orderId: 'fake' }),
          })
        )
      ).status
    ).toBe(401);

    expect(
      (
        await app.handle(
          new Request('http://localhost/api/plans', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              name: 'Hack Plan',
              price1m: 0,
              maxBranches: 99,
              maxStylistsPerBranch: 99,
              features: [],
            }),
          })
        )
      ).status
    ).toBe(401);

    expect(
      (
        await app.handle(
          new Request('http://localhost/api/wallets/credit', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              walletType: 'OWNER',
              identifier: 'org-1',
              amount: 99999,
              reason: 'exploit',
            }),
          })
        )
      ).status
    ).toBe(401);
  });

  it('allows valid SUPER_ADMIN token across /api/admin/security/settings and /api/admin/settings (200)', async () => {
    const secRes = await app.handle(
      new Request('http://localhost/api/admin/security/settings', {
        headers: { Authorization: `Bearer ${superAdminToken}` },
      })
    );
    expect(secRes.status).toBe(200);

    const setRes = await app.handle(
      new Request('http://localhost/api/admin/settings', {
        headers: { Authorization: `Bearer ${superAdminToken}` },
      })
    );
    expect(setRes.status).toBe(200);
  });

  it('GET /api/public/landing-config enables all modern landing sections by default', async () => {
    const res = await app.handle(
      new Request('http://localhost/api/public/landing-config')
    );
    expect(res.status).toBe(200);
    const json: any = await res.json();
    const sections: string[] = json.data?.enabledSections || [];
    expect(sections).toContain('crowd_hero');
    expect(sections).toContain('workflow_circuit');
    expect(sections).toContain('glass_folders');
    expect(sections).toContain('hardware_rail');
    expect(sections).toContain('services_marquee');
  });

  it('rejects unauthenticated & non-SUPER_ADMIN requests to /api/v1/admin/partners/* (401/403)', async () => {
    const unauthList = await app.handle(new Request('http://localhost/api/v1/admin/partners'));
    expect(unauthList.status).toBe(401);

    const ownerList = await app.handle(
      new Request('http://localhost/api/v1/admin/partners', {
        headers: { Authorization: `Bearer ${ownerToken}` },
      })
    );
    expect(ownerList.status).toBe(403);

    const unauthSettings = await app.handle(
      new Request('http://localhost/api/v1/admin/partners/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ defaultCommissionPercent: 99 }),
      })
    );
    expect(unauthSettings.status).toBe(401);
  });

  it('rejects unauthenticated & non-SUPER_ADMIN requests to /api/v1/admin/payouts/* (401/403)', async () => {
    const unauthPayouts = await app.handle(new Request('http://localhost/api/v1/admin/payouts'));
    expect(unauthPayouts.status).toBe(401);

    const ownerPayouts = await app.handle(
      new Request('http://localhost/api/v1/admin/payouts', {
        headers: { Authorization: `Bearer ${ownerToken}` },
      })
    );
    expect(ownerPayouts.status).toBe(403);

    const unauthRelease = await app.handle(
      new Request('http://localhost/api/v1/admin/payouts/pay-fake/release', {
        method: 'POST',
      })
    );
    expect(unauthRelease.status).toBe(401);
  });

  it('rejects unauthenticated & unauthorized requests to /api/auth/staff management endpoints (401/403)', async () => {
    const unauthCreate = await app.handle(
      new Request('http://localhost/api/auth/staff/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          salonId: 'ramesh-barber',
          username: 'rogue_staff',
          password: 'Password@123',
        }),
      })
    );
    expect(unauthCreate.status).toBe(401);

    const unauthReset = await app.handle(
      new Request('http://localhost/api/auth/staff/usr-fake/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ newPassword: 'HackedPassword@123' }),
      })
    );
    expect(unauthReset.status).toBe(401);

    const uname = `cust_sec_${Date.now()}`;
    await authService.createUser({
      username: uname,
      fullName: 'Test Guest',
      phone: `99887${Math.floor(10000 + Math.random() * 89999)}`,
      password: 'Password@123',
      role: 'CUSTOMER',
    });
    const customerAuth = await authService.authenticateUser(uname, 'Password@123');
    const customerToken = customerAuth?.session?.token || '';
    const custCreate = await app.handle(
      new Request('http://localhost/api/auth/staff/create', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${customerToken}`,
        },
        body: JSON.stringify({
          salonId: 'ramesh-barber',
          username: 'rogue_staff_2',
          password: 'Password@123',
        }),
      })
    );
    expect(custCreate.status).toBe(403);
  });

  it('rejects spoofed x-partner-id, ?partnerId=, or forged part_sess_ on /api/v1/partners/me (401)', async () => {
    const { partnerRepo } = await import('../src/db/repositories/partner.repo');
    const realPartner = await partnerRepo.createPartnerApplication({
      fullName: 'Lockdown Real Partner',
      phone: '+919911223344',
      email: 'lockdown_partner@example.com',
      city: 'Delhi',
      persona: 'GROUND_HUSTLER',
    });
    await partnerRepo.updatePartnerStatus(realPartner.id, 'ACTIVE');

    const spoofHeaderRes = await app.handle(
      new Request('http://localhost/api/v1/partners/me', {
        headers: { 'x-partner-id': realPartner.id },
      })
    );
    expect(spoofHeaderRes.status).toBe(401);

    const spoofQueryRes = await app.handle(
      new Request(`http://localhost/api/v1/partners/me?partnerId=${realPartner.id}`)
    );
    expect(spoofQueryRes.status).toBe(401);

    const forgedTokenRes = await app.handle(
      new Request('http://localhost/api/v1/partners/me', {
        headers: { Authorization: `Bearer part_sess_${realPartner.id}_${Date.now()}_000000000000000000000000` },
      })
    );
    expect(forgedTokenRes.status).toBe(401);
  });
});
