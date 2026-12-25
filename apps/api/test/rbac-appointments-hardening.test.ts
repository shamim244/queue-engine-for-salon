import { describe, it, expect, beforeEach } from 'bun:test';
import { Elysia } from 'elysia';
import { appointmentRoutes } from '../src/routes/appointments';
import { authRoutes } from '../src/routes/auth.routes';
import { repository, seedDemoData } from '../src/db/repository';
import { authService } from '../src/auth/auth-service';
import { loyaltyRepo } from '../src/db/repositories/loyalty.repo';
import type { Appointment } from '../src/engine/types';

describe('Appointments RBAC, Tenant Isolation & PII Hardening', () => {
  const app = new Elysia().use(authRoutes).use(appointmentRoutes);
  const salonSlug = 'ramesh-barber';
  const targetSalonId = 'salon-rural-01';
  const foreignSalonId = 'salon-foreign-appt-99';

  let ownerToken = '';
  let managerToken = '';
  let staffToken = '';
  let adminToken = '';
  let customerToken = '';
  let foreignOwnerToken = '';
  let foreignStaffToken = '';

  async function ensureUserAndToken(params: {
    username: string;
    password: string;
    role: 'SALON_OWNER' | 'BRANCH_MANAGER' | 'STAFF' | 'CUSTOMER';
    salonId?: string;
    organizationId?: string;
    phone?: string;
  }): Promise<string> {
    if (!(await authService.getUserByUsername(params.username))) {
      await authService.createUser({
        username: params.username,
        password: params.password,
        fullName: params.username,
        role: params.role,
        salonId: params.salonId,
        organizationId: params.organizationId,
        phone: params.phone,
      });
    }
    const auth = await authService.authenticateUser(params.username, params.password);
    if (!auth?.session?.token) {
      throw new Error(`Failed to authenticate test user ${params.username}`);
    }
    return auth.session.token;
  }

  let seedSeq = 0;

  async function seedAppointment(overrides: Partial<Appointment> = {}): Promise<Appointment> {
    seedSeq += 1;
    const salon = (await repository.getSalonById(targetSalonId))!;
    const dayOffset = 10 + seedSeq;
    const appt: Appointment = {
      id: 'appt-rbac-' + Math.random().toString(36).substring(2, 9),
      salonId: salon.id,
      stylistId: salon.stylists[0]?.id || null,
      customerName: 'Hardening Client',
      customerPhone: '9876543210',
      serviceId: salon.services[0]?.id || 'srv-1',
      serviceName: salon.services[0]?.name || 'Haircut',
      scheduledDate: new Date(Date.now() + dayOffset * 24 * 3600 * 1000).toISOString().slice(0, 10),
      slotStartTime: '11:00',
      slotEndTime: '11:30',
      durationMinutes: 30,
      advanceAmount: 100,
      totalPrice: 250,
      paymentMethod: 'RAZORPAY',
      escrowStatus: 'HELD',
      status: 'CONFIRMED',
      ...overrides,
    };
    await repository.createAppointment(appt);
    return appt;
  }

  beforeEach(async () => {
    seedDemoData();
    await authService.seedDefaultUsers();

    ownerToken = (await authService.authenticateUser('owner', 'Owner@123'))?.session?.token || '';
    staffToken = (await authService.authenticateUser('ramesh', 'Ramesh@123'))?.session?.token || '';
    adminToken = (await authService.authenticateUser('admin', 'Admin@123'))?.session?.token || '';

    managerToken = await ensureUserAndToken({
      username: 'ramesh_branch_mgr',
      password: 'Password@123',
      role: 'BRANCH_MANAGER',
      salonId: targetSalonId,
      organizationId: 'org-ramesh',
    });

    customerToken = await ensureUserAndToken({
      username: 'appt_rbac_customer',
      password: 'Password@123',
      role: 'CUSTOMER',
      phone: '9811122233',
    });

    foreignOwnerToken = await ensureUserAndToken({
      username: 'foreign_appt_owner',
      password: 'Password@123',
      role: 'SALON_OWNER',
      salonId: foreignSalonId,
      organizationId: 'org-foreign-99',
    });

    foreignStaffToken = await ensureUserAndToken({
      username: 'foreign_appt_staff',
      password: 'Password@123',
      role: 'STAFF',
      salonId: foreignSalonId,
      organizationId: 'org-foreign-99',
    });
  });

  describe('1. Salon Policy Mutation RBAC (PUT /policy & POST /policy/reset)', () => {
    it('returns 401 for unauthenticated/invalid token and 403 for CUSTOMER, STAFF, and cross-tenant owner', async () => {
      const beforePolicy = await repository.getSalonAppointmentPolicy(targetSalonId);

      // 401 unauthenticated PUT
      const unauthPut = await app.handle(
        new Request(`http://localhost/api/v1/salons/${salonSlug}/appointments/policy`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ policyType: 'FREE', enabled: false }),
        })
      );
      expect(unauthPut.status).toBe(401);

      // 401 invalid bearer token
      const invalidPut = await app.handle(
        new Request(`http://localhost/api/v1/salons/${salonSlug}/appointments/policy`, {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer invalid-token-xyz',
          },
          body: JSON.stringify({ policyType: 'FREE', enabled: false }),
        })
      );
      expect(invalidPut.status).toBe(401);

      // 401 unauthenticated reset
      const unauthReset = await app.handle(
        new Request(`http://localhost/api/v1/salons/${salonSlug}/appointments/policy/reset`, {
          method: 'POST',
        })
      );
      expect(unauthReset.status).toBe(401);

      // 403 for CUSTOMER, STAFF (even same salon), and cross-tenant SALON_OWNER
      for (const token of [customerToken, staffToken, foreignOwnerToken]) {
        const putRes = await app.handle(
          new Request(`http://localhost/api/v1/salons/${salonSlug}/appointments/policy`, {
            method: 'PUT',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({ policyType: 'FREE', enabled: false }),
          })
        );
        expect(putRes.status).toBe(403);

        const resetRes = await app.handle(
          new Request(`http://localhost/api/v1/salons/${salonSlug}/appointments/policy/reset`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${token}` },
          })
        );
        expect(resetRes.status).toBe(403);
      }

      // Ensure policy was NOT mutated
      const afterPolicy = await repository.getSalonAppointmentPolicy(targetSalonId);
      expect(afterPolicy).toEqual(beforePolicy);
    });

    it('allows SALON_OWNER, BRANCH_MANAGER, and SUPER_ADMIN to update and reset policy (200)', async () => {
      for (const token of [ownerToken, managerToken, adminToken]) {
        const putRes = await app.handle(
          new Request(`http://localhost/api/v1/salons/${salonSlug}/appointments/policy`, {
            method: 'PUT',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({ policyType: 'PERCENTAGE', percentage: 35, enabled: true }),
          })
        );
        expect(putRes.status).toBe(200);
        const putData = await putRes.json();
        expect(putData.policy.percentage).toBe(35);

        const resetRes = await app.handle(
          new Request(`http://localhost/api/v1/salons/${salonSlug}/appointments/policy/reset`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${token}` },
          })
        );
        expect(resetRes.status).toBe(200);
        const resetData = await resetRes.json();
        expect(resetData.policy.isCustomized).toBe(false);
      }
    });
  });

  describe('2. Staff Action RBAC (/seat, /no-show, /complete) & Pre-Mutation Fail-Closed Guard', () => {
    it('blocks unauth (401), CUSTOMER (403), and cross-tenant staff/owner (403) BEFORE state mutation, escrow release, or loyalty stamp award', async () => {
      const seatAppt = await seedAppointment({ status: 'CHECKED_IN' });
      const noShowAppt = await seedAppointment({ status: 'CONFIRMED', escrowStatus: 'HELD' });
      const completeAppt = await seedAppointment({
        status: 'IN_CHAIR',
        escrowStatus: 'HELD',
        customerPhone: '9899887766',
        totalPrice: 300,
      });

      const endpoints = [
        { path: `/api/v1/appointments/${seatAppt.id}/seat`, body: JSON.stringify({ stylistId: seatAppt.stylistId }) },
        { path: `/api/v1/appointments/${noShowAppt.id}/no-show` },
        { path: `/api/v1/appointments/${completeAppt.id}/complete` },
      ];

      // 401 unauthenticated
      for (const ep of endpoints) {
        const res = await app.handle(
          new Request(`http://localhost${ep.path}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: ep.body,
          })
        );
        expect(res.status).toBe(401);
      }

      // 403 CUSTOMER, cross-tenant STAFF, cross-tenant SALON_OWNER
      for (const token of [customerToken, foreignStaffToken, foreignOwnerToken]) {
        for (const ep of endpoints) {
          const res = await app.handle(
            new Request(`http://localhost${ep.path}`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${token}`,
              },
              body: ep.body,
            })
          );
          expect(res.status).toBe(403);
        }
      }

      // Verify zero state mutation, zero escrow release, and zero loyalty stamp awarded
      expect((await repository.getAppointmentById(seatAppt.id))?.status).toBe('CHECKED_IN');
      const storedNoShow = await repository.getAppointmentById(noShowAppt.id);
      expect(storedNoShow?.status).toBe('CONFIRMED');
      expect(storedNoShow?.escrowStatus).toBe('HELD');

      const storedComplete = await repository.getAppointmentById(completeAppt.id);
      expect(storedComplete?.status).toBe('IN_CHAIR');
      expect(storedComplete?.escrowStatus).toBe('HELD');
      expect(await loyaltyRepo.getCard(targetSalonId, '9899887766')).toBeNull();
    });

    it('allows authorized salon STAFF, SALON_OWNER, BRANCH_MANAGER, and SUPER_ADMIN (200)', async () => {
      const a1 = await seedAppointment({ status: 'CHECKED_IN' });
      const seatRes = await app.handle(
        new Request(`http://localhost/api/v1/appointments/${a1.id}/seat`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${staffToken}`,
          },
          body: JSON.stringify({ stylistId: a1.stylistId }),
        })
      );
      expect(seatRes.status).toBe(200);
      expect((await seatRes.json()).appointment.status).toBe('IN_CHAIR');

      const a2 = await seedAppointment({ status: 'CONFIRMED', escrowStatus: 'HELD' });
      const noShowRes = await app.handle(
        new Request(`http://localhost/api/v1/appointments/${a2.id}/no-show`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${managerToken}` },
        })
      );
      expect(noShowRes.status).toBe(200);
      const noShowData = await noShowRes.json();
      expect(noShowData.appointment.status).toBe('NO_SHOW');
      expect(noShowData.appointment.escrowStatus).toBe('RELEASED_TO_OWNER');

      const a3 = await seedAppointment({
        status: 'IN_CHAIR',
        escrowStatus: 'HELD',
        customerPhone: '9899887755',
        totalPrice: 250,
      });
      const completeRes = await app.handle(
        new Request(`http://localhost/api/v1/appointments/${a3.id}/complete`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${ownerToken}` },
        })
      );
      expect(completeRes.status).toBe(200);
      const completeData = await completeRes.json();
      expect(completeData.appointment.status).toBe('COMPLETED');
      expect(completeData.appointment.escrowStatus).toBe('RELEASED_TO_OWNER');
    });
  });

  describe('3. Appointment List PII Masking (GET /api/v1/salons/:slug/appointments)', () => {
    it('masks customerPhone keeping last 4 digits for unauth, customer, and cross-tenant callers without mutating store; reveals full phone to authorized salon staff/owner/admin', async () => {
      const appt = await seedAppointment({ customerPhone: '9876543210' });

      for (const headers of [
        {} as Record<string, string>,
        { Authorization: `Bearer ${customerToken}` },
        { Authorization: `Bearer ${foreignStaffToken}` },
        { Authorization: `Bearer ${foreignOwnerToken}` },
      ]) {
        const res = await app.handle(
          new Request(`http://localhost/api/v1/salons/${salonSlug}/appointments`, { headers })
        );
        expect(res.status).toBe(200);
        const data = await res.json();
        const item = data.appointments.find((a: any) => a.id === appt.id);
        expect(item).toBeDefined();
        expect(item.customerPhone).toBe('******3210');
        expect(item.customerPhone).not.toContain('987654');
      }

      // Underlying stored record must remain unmutated
      expect((await repository.getAppointmentById(appt.id))?.customerPhone).toBe('9876543210');

      // Authorized salon staff, manager, owner, and super admin see full phone
      for (const token of [staffToken, managerToken, ownerToken, adminToken]) {
        const res = await app.handle(
          new Request(`http://localhost/api/v1/salons/${salonSlug}/appointments`, {
            headers: { Authorization: `Bearer ${token}` },
          })
        );
        expect(res.status).toBe(200);
        const data = await res.json();
        const item = data.appointments.find((a: any) => a.id === appt.id);
        expect(item).toBeDefined();
        expect(item.customerPhone).toBe('9876543210');
      }
    });
  });

  describe('4. Customer Self-Service Compatibility (/s/[slug]/book & /appointment/[id])', () => {
    it('keeps initiate, confirm, getById, check-in, reschedule, and cancel working for guest/customer flows', async () => {
      const salon = (await repository.getSalonById(targetSalonId))!;
      const targetDate1 = new Date(Date.now() + 3 * 24 * 3600 * 1000).toISOString().slice(0, 10);
      const targetDate2 = new Date(Date.now() + 4 * 24 * 3600 * 1000).toISOString().slice(0, 10);

      const initRes = await app.handle(
        new Request('http://localhost/api/v1/appointments/initiate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            salonSlug,
            serviceId: salon.services[0].id,
            stylistId: salon.stylists[0].id,
            date: targetDate1,
            slotTime: '11:00',
            customerName: 'Guest Flow',
            customerPhone: '9876500001',
            advanceType: 'TOKEN',
          }),
        })
      );
      expect(initRes.status).toBe(200);
      const { appointmentId } = await initRes.json();

      const confirmRes = await app.handle(
        new Request('http://localhost/api/v1/appointments/confirm', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ appointmentId, paymentId: 'pay_guest_rbac_01' }),
        })
      );
      expect(confirmRes.status).toBe(200);

      const getRes = await app.handle(
        new Request(`http://localhost/api/v1/appointments/${appointmentId}`)
      );
      expect(getRes.status).toBe(200);
      expect((await getRes.json()).appointment.id).toBe(appointmentId);

      const reschedRes = await app.handle(
        new Request(`http://localhost/api/v1/appointments/${appointmentId}/reschedule`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ newDate: targetDate2, newSlotTime: '15:00' }),
        })
      );
      expect(reschedRes.status).toBe(200);

      const checkInRes = await app.handle(
        new Request(`http://localhost/api/v1/appointments/${appointmentId}/check-in`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({}),
        })
      );
      expect(checkInRes.status).toBe(200);

      const cancelRes = await app.handle(
        new Request(`http://localhost/api/v1/appointments/${appointmentId}/cancel`, {
          method: 'POST',
        })
      );
      expect(cancelRes.status).toBe(200);
      expect((await cancelRes.json()).appointment.status).toBe('CANCELLED');
    });
  });

  describe('5. Payout Ledger & Customer Appointment Lookup RBAC', () => {
    it('gates GET /api/v1/salons/:slug/payouts strictly to SALON_OWNER, BRANCH_MANAGER, and SUPER_ADMIN of that salon', async () => {
      // Unauthenticated -> 401
      const unauthRes = await app.handle(
        new Request(`http://localhost/api/v1/salons/${salonSlug}/payouts`)
      );
      expect(unauthRes.status).toBe(401);

      // CUSTOMER, same-salon STAFF, and cross-tenant SALON_OWNER -> 403
      for (const token of [customerToken, staffToken, foreignOwnerToken, foreignStaffToken]) {
        const res = await app.handle(
          new Request(`http://localhost/api/v1/salons/${salonSlug}/payouts`, {
            headers: { Authorization: `Bearer ${token}` },
          })
        );
        expect(res.status).toBe(403);
      }

      // Authorized SALON_OWNER, BRANCH_MANAGER, SUPER_ADMIN -> 200
      for (const token of [ownerToken, managerToken, adminToken]) {
        const res = await app.handle(
          new Request(`http://localhost/api/v1/salons/${salonSlug}/payouts`, {
            headers: { Authorization: `Bearer ${token}` },
          })
        );
        expect(res.status).toBe(200);
        const data = await res.json();
        expect(data.success).toBe(true);
        expect(data.salonId).toBe(targetSalonId);
      }
    });

    it('gates GET /api/v1/customer/appointments to authenticated self-customer, authorized salon staff/owner, or SUPER_ADMIN', async () => {
      const myAppt = await seedAppointment({ customerPhone: '9811122233' });
      const otherAppt = await seedAppointment({ customerPhone: '9876543210' });

      // Unauthenticated -> 401
      const unauthRes = await app.handle(
        new Request('http://localhost/api/v1/customer/appointments?phone=9811122233')
      );
      expect(unauthRes.status).toBe(401);

      // CUSTOMER querying another customer's phone -> 403
      const crossCustomerRes = await app.handle(
        new Request('http://localhost/api/v1/customer/appointments?phone=9876543210', {
          headers: { Authorization: `Bearer ${customerToken}` },
        })
      );
      expect(crossCustomerRes.status).toBe(403);

      // CUSTOMER querying own phone (including +91 formatting) -> 200 with only own appointments
      const selfCustomerRes = await app.handle(
        new Request('http://localhost/api/v1/customer/appointments?phone=%2B91%209811122233', {
          headers: { Authorization: `Bearer ${customerToken}` },
        })
      );
      expect(selfCustomerRes.status).toBe(200);
      const selfData = await selfCustomerRes.json();
      expect(selfData.success).toBe(true);
      expect(selfData.appointments.some((a: any) => a.id === myAppt.id)).toBe(true);
      expect(selfData.appointments.some((a: any) => a.id === otherAppt.id)).toBe(false);

      // Cross-tenant owner cannot read targetSalon's customer appointments -> 200 with 0 targetSalon rows
      const foreignOwnerRes = await app.handle(
        new Request('http://localhost/api/v1/customer/appointments?phone=9876543210', {
          headers: { Authorization: `Bearer ${foreignOwnerToken}` },
        })
      );
      expect(foreignOwnerRes.status).toBe(200);
      const foreignData = await foreignOwnerRes.json();
      expect(foreignData.appointments.some((a: any) => a.id === otherAppt.id)).toBe(false);

      // Authorized salon staff/owner and SUPER_ADMIN -> 200 with targetSalon appointments
      for (const token of [staffToken, ownerToken, adminToken]) {
        const res = await app.handle(
          new Request('http://localhost/api/v1/customer/appointments?phone=9876543210', {
            headers: { Authorization: `Bearer ${token}` },
          })
        );
        expect(res.status).toBe(200);
        const data = await res.json();
        expect(data.appointments.some((a: any) => a.id === otherAppt.id)).toBe(true);
      }
    });
  });
});
