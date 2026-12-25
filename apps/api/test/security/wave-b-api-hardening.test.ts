import { describe, it, expect, beforeEach } from 'bun:test';
import { Elysia } from 'elysia';
import { authRoutes } from '../../src/routes/auth.routes';
import {
  partnerRoutes,
  issuePartnerSessionToken,
  verifyPartnerSessionToken,
} from '../../src/routes/partner.routes';
import { paymentRoutes } from '../../src/routes/payment.routes';
import { appointmentRoutes } from '../../src/routes/appointments';
import { referralRoutes } from '../../src/routes/referral.routes';
import { authService } from '../../src/auth/auth-service';
import { partnerRepo } from '../../src/db/repositories/partner.repo';
import { paymentRepo } from '../../src/db/repositories/payment.repo';
import { walletRepo } from '../../src/db/repositories/wallet.repo';
import { repository, seedDemoData } from '../../src/db/repository';
import { memoryStore } from '../../src/db/repositories/store';

const app = new Elysia()
  .use(authRoutes)
  .use(partnerRoutes)
  .use(paymentRoutes)
  .use(appointmentRoutes)
  .use(referralRoutes);

describe('Wave B API Hardening Regressions', () => {
  beforeEach(async () => {
    seedDemoData();
    await authService.seedDefaultUsers();
    await partnerRepo.resetForTesting();
  });

  it('rejects unauthenticated requests on auth mutation & platform metrics routes', async () => {
    const cases: Array<[string, string, unknown?]> = [
      ['POST', '/api/auth/set-pin', { userId: 'usr-x', pin: '1234' }],
      ['POST', '/api/auth/staff/revoke-all', { userId: 'usr-x' }],
      ['POST', '/api/auth/change-password', { userId: 'usr-x', newPassword: 'Password123' }],
      ['POST', '/api/auth/staff/preference', { staffId: 'stylist-ramesh-01', customAvgDurationMinutes: 20 }],
      ['GET', '/api/auth/platform/metrics'],
    ];

    for (const [method, path, body] of cases) {
      const res = await app.handle(
        new Request(`http://localhost${path}`, {
          method,
          headers: body ? { 'Content-Type': 'application/json' } : undefined,
          body: body ? JSON.stringify(body) : undefined,
        })
      );
      expect(res.status).toBe(401);
    }

    const ownerAuth = await authService.authenticateUser('owner', 'Owner@123');
    const nonAdminMetrics = await app.handle(
      new Request('http://localhost/api/auth/platform/metrics', {
        headers: { Authorization: `Bearer ${ownerAuth!.session.token}` },
      })
    );
    expect(nonAdminMetrics.status).toBe(403);

    const adminAuth = await authService.authenticateUser('admin', 'Admin@123');
    const adminMetrics = await app.handle(
      new Request('http://localhost/api/auth/platform/metrics', {
        headers: { Authorization: `Bearer ${adminAuth!.session.token}` },
      })
    );
    expect(adminMetrics.status).toBe(200);
  });

  it('sanitizes passwordHash/pinHash in staff list and update responses and checks verifyStylistInSalon', async () => {
    const ownerAuth = await authService.authenticateUser('owner', 'Owner@123');
    const ownerHeaders = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${ownerAuth!.session.token}`,
    };

    const listRes = await app.handle(
      new Request('http://localhost/api/auth/staff/salon-rural-01', { headers: ownerHeaders })
    );
    expect(listRes.status).toBe(200);
    const listData = await listRes.json();
    expect(Array.isArray(listData.staffUsers)).toBe(true);
    expect(listData.staffUsers.length).toBeGreaterThan(0);
    for (const u of listData.staffUsers) {
      expect(u.passwordHash).toBeUndefined();
      expect(u.pinHash).toBeUndefined();
      expect(typeof u.hasPassword).toBe('boolean');
    }

    const targetId = listData.staffUsers[0].id;
    const patchRes = await app.handle(
      new Request(`http://localhost/api/auth/staff/${targetId}`, {
        method: 'PATCH',
        headers: ownerHeaders,
        body: JSON.stringify({ fullName: 'Ramesh Kumar' }),
      })
    );
    expect(patchRes.status).toBe(200);
    const patchData = await patchRes.json();
    expect(patchData.user.passwordHash).toBeUndefined();
    expect(patchData.user.pinHash).toBeUndefined();
    expect(patchData.user.hasPassword).toBe(true);

    // Cross-salon stylist override must be rejected
    const foreignSalon = await repository.createSalon({
      name: 'Foreign Salon',
      slug: `foreign-wb-${Date.now()}`,
      phone: '+919900112233',
      stylists: [{ name: 'Foreign Stylist', phone: '+919900112234' }],
      services: [{ name: 'Cut', basePrice: 100, estimatedDurationMinutes: 20 }],
    });
    const crossRes = await app.handle(
      new Request('http://localhost/api/auth/staff/service-durations', {
        method: 'POST',
        headers: ownerHeaders,
        body: JSON.stringify({
          salonId: 'salon-rural-01',
          stylistId: foreignSalon.stylists[0].id,
          overrides: { 'srv-r-1': 99 },
        }),
      })
    );
    expect(crossRes.status).toBe(403);
  });

  it('enforces partner password login, token expiry, currentPassword, and notification ownership', async () => {
    const p1 = await partnerRepo.createPartnerApplication({
      fullName: 'Partner One',
      phone: '+919876501111',
      email: 'p1-wb@example.com',
      password: 'Password@123',
      city: 'Pune',
      persona: 'GROUND_HUSTLER',
    });
    const p2 = await partnerRepo.createPartnerApplication({
      fullName: 'Partner Two',
      phone: '+919876502222',
      email: 'p2-wb@example.com',
      password: 'Password@456',
      city: 'Delhi',
      persona: 'CREATOR',
    });
    await partnerRepo.updatePartnerStatus(p1.id, 'ACTIVE');
    await partnerRepo.updatePartnerStatus(p2.id, 'ACTIVE');

    // Passwordless login rejected
    const noPwdLogin = await app.handle(
      new Request('http://localhost/api/v1/partners/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: '+919876501111' }),
      })
    );
    expect(noPwdLogin.status).toBe(400);

    // Valid token verifies; legacy/expired token rejected
    const validToken = issuePartnerSessionToken(p1.id);
    expect(verifyPartnerSessionToken(validToken)).toBe(p1.id);
    expect(verifyPartnerSessionToken(`part_sess_${p1.id}_1000000000000_${'a'.repeat(24)}`)).toBeNull();

    // PUT /me/password requires currentPassword
    const missingCurrPwd = await app.handle(
      new Request('http://localhost/api/v1/partners/me/password', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${validToken}`,
        },
        body: JSON.stringify({ newPassword: 'NewPassword@789' }),
      })
    );
    expect(missingCurrPwd.status).toBe(400);

    // Notification IDOR blocked
    const p2Notif = await partnerRepo.createNotification({
      partnerId: p2.id,
      title: 'Private',
      message: 'Only for P2',
      type: 'SYSTEM',
    });
    const idorRes = await app.handle(
      new Request(`http://localhost/api/v1/partners/me/notifications/${p2Notif.id}/read`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${validToken}` },
      })
    );
    expect(idorRes.status).toBe(404);
    expect(memoryStore.partnerNotifications.get(p2Notif.id)?.isRead).toBe(false);
  });

  it('masks razorpayKeySecret in payment admin config and clamps paymentRepo.getAllOrders limit', async () => {
    await paymentRepo.updateGatewaySettings({
      razorpayEnabled: true,
      razorpayKeyId: 'rzp_test_12345',
      razorpayKeySecret: 'super_secret_abcd',
    });

    const adminAuth = await authService.authenticateUser('admin', 'Admin@123');
    const configRes = await app.handle(
      new Request('http://localhost/api/payments/admin/config', {
        headers: { Authorization: `Bearer ${adminAuth!.session.token}` },
      })
    );
    expect(configRes.status).toBe(200);
    const configData = await configRes.json();
    expect(configData.config.razorpayKeySecret).toBeUndefined();
    expect(configData.config.hasRazorpayKeySecret).toBe(true);
    expect(configData.config.razorpayKeySecretMasked).toBe('****abcd');

    // Clamp limit (non-positive clamps to 1, huge clamps safely)
    for (let i = 0; i < 3; i++) {
      await paymentRepo.createOrder({
        id: `po_clamp_${i}_${Date.now()}`,
        targetType: 'SUBSCRIPTION',
        targetId: 'plan-x',
        amount: 100,
        currency: 'INR',
        provider: 'UPI_QR',
        status: 'PENDING',
        expiresAt: new Date(Date.now() + 60000),
        createdAt: new Date(),
        updatedAt: new Date(),
      });
    }
    const clampedMin = await paymentRepo.getAllOrders({ limit: 0 });
    expect(clampedMin.length).toBe(1);
    const clampedMax = await paymentRepo.getAllOrders({ limit: 9999 });
    expect(clampedMax.length).toBeLessThanOrEqual(500);
  });

  it('normalizes consumer phone numbers in walletRepo.getOrCreateWallet', async () => {
    const suffix = String(Math.floor(100000 + Math.random() * 899999));
    const phone10 = `9876${suffix}`;
    const w1 = await walletRepo.getOrCreateWallet('CONSUMER', `+91 ${phone10}`, 'salon-norm-1');
    const w2 = await walletRepo.getOrCreateWallet('CONSUMER', phone10, 'salon-norm-1');
    expect(w2.id).toBe(w1.id);
    expect(w1.consumerPhone).toBe(phone10);
  });

  it('masks customerPhone and strips private salon fields in GET /api/v1/appointments/:id for unauth callers', async () => {
    const salon = await repository.createSalon({
      name: 'Privacy Salon',
      slug: `privacy-wb-${Date.now()}`,
      phone: '+919800001122',
      email: 'private-owner@salon.test',
      upiPaymentId: 'secret@upi',
      wifiPassword: 'secret-wifi-password',
      stylists: [{ name: 'Stylist P', phone: '+919800009999' }],
      services: [{ name: 'Trim', basePrice: 150, estimatedDurationMinutes: 20 }],
    });

    const apptId = `appt_priv_${Date.now()}`;
    await repository.createAppointment({
      id: apptId,
      salonId: salon.id,
      customerName: 'Aarav',
      customerPhone: '+919876543210',
      serviceId: salon.services[0].id,
      stylistId: salon.stylists[0].id,
      scheduledDate: new Date().toISOString().slice(0, 10),
      slotStartTime: '11:00',
      slotEndTime: '11:20',
      durationMinutes: 20,
      servicePrice: 150,
      advanceAmount: 0,
      status: 'CONFIRMED',
      escrowStatus: 'HELD',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    } as any);

    const unauthRes = await app.handle(new Request(`http://localhost/api/v1/appointments/${apptId}`));
    expect(unauthRes.status).toBe(200);
    const unauthData = await unauthRes.json();
    expect(unauthData.appointment.customerPhone).not.toBe('+919876543210');
    expect(unauthData.appointment.customerPhone.endsWith('3210')).toBe(true);
    expect(unauthData.salon.upiPaymentId).toBeUndefined();
    expect(unauthData.salon.email).toBeUndefined();
    expect(unauthData.salon.wifiPassword).toBeUndefined();
    expect(unauthData.salon.ownerId).toBeUndefined();
    expect(unauthData.salon.stylists[0].phone).toBe('');

    const adminAuth = await authService.authenticateUser('admin', 'Admin@123');
    const adminRes = await app.handle(
      new Request(`http://localhost/api/v1/appointments/${apptId}`, {
        headers: { Authorization: `Bearer ${adminAuth!.session.token}` },
      })
    );
    expect(adminRes.status).toBe(200);
    const adminData = await adminRes.json();
    expect(adminData.appointment.customerPhone).toBe('+919876543210');
    expect(adminData.salon.upiPaymentId).toBe('secret@upi');
  });

  it('requires authentication on POST /api/referrals/attribute', async () => {
    const res = await app.handle(
      new Request('http://localhost/api/referrals/attribute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          referralType: 'B2B_OWNER',
          referrerCode: 'REF_SOMECODE',
          referredOrgId: 'org-fake',
        }),
      })
    );
    expect(res.status).toBe(401);
  });
});
