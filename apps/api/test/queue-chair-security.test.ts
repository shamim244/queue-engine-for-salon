import { describe, it, expect, beforeAll } from 'bun:test';
import { Elysia } from 'elysia';
import { queueRoutes } from '../src/routes/queue.routes';
import { queueEngine } from '../src/engine/queue-engine';
import { repository, seedDemoData } from '../src/db/repositories';
import { authService } from '../src/auth/auth-service';
import { notificationService } from '../src/notifications/whatsapp';

describe('Queue In-Chair Cancellation & Checkout Security Guards', () => {
  let app: Elysia;
  let salonId: string;
  let salonSlug: string;
  let serviceId: string;
  let stylistId: string;
  let stylist2Id: string;
  let otherSalonId: string;
  let staffToken: string;
  let managerToken: string;
  let customerToken: string;
  let otherCustomerToken: string;
  let foreignStaffToken: string;
  let foreignOwnerToken: string;
  let foreignOwnerNoSalonIdToken: string;
  let superAdminToken: string;
  let customerPhone: string;

  beforeAll(async () => {
    seedDemoData();
    await authService.seedDefaultUsers();
    app = new Elysia().use(queueRoutes);

    const ts = Date.now();
    salonSlug = `security-salon-${ts}`;
    customerPhone = `91999${ts.toString().slice(-7)}`;

    // Create a test salon with services and stylists
    const salon = await repository.createSalon({
      name: 'Security Test Salon',
      slug: salonSlug,
      phone: '+91 98765 43210',
      ownerName: 'Test Owner',
      services: [
        {
          name: 'Classic Haircut',
          basePrice: 200,
          estimatedDurationMinutes: 30,
        },
      ],
      stylists: [
        {
          name: 'Master Barber Ravi',
          phone: '+91 98765 43211',
        },
        {
          name: 'Senior Stylist Aman',
          phone: '+91 98765 43212',
        },
      ],
    });
    salonId = salon.id;
    serviceId = salon.services[0].id;
    stylistId = salon.stylists[0].id;
    stylist2Id = salon.stylists[1].id;

    // Create a second isolated salon for cross-tenant tests
    const otherSalon = await repository.createSalon({
      name: 'Foreign Test Salon',
      slug: `foreign-sec-salon-${ts}`,
      phone: '+91 98765 43999',
      ownerName: 'Foreign Owner',
      services: [
        {
          name: 'Trim',
          basePrice: 150,
          estimatedDurationMinutes: 20,
        },
      ],
      stylists: [
        {
          name: 'Foreign Barber',
          phone: '+91 98765 43998',
        },
      ],
    });
    otherSalonId = otherSalon.id;

    // Create a staff user & session token
    const staffUser = await authService.createUser({
      username: `barber_${ts}`,
      password: 'Password@123',
      role: 'STAFF',
      fullName: 'Ravi Barber',
      salonId,
      staffId: stylistId,
    });
    staffToken = (await authService.createSession(staffUser.id)).token;

    // Create a BRANCH_MANAGER user for Salon A
    const managerUser = await authService.createUser({
      username: `mgr_${ts}`,
      password: 'Password@123',
      role: 'BRANCH_MANAGER',
      fullName: 'Branch Manager A',
      salonId,
    });
    managerToken = (await authService.createSession(managerUser.id)).token;

    // Create a customer user & session token
    const customerUser = await authService.createUser({
      username: `cust_${ts}`,
      password: 'Password@123',
      role: 'CUSTOMER',
      fullName: 'Vikram Customer',
      phone: customerPhone,
    });
    customerToken = (await authService.createSession(customerUser.id)).token;

    // Create another customer user
    const otherCustomerUser = await authService.createUser({
      username: `cust_other_${ts}`,
      password: 'Password@123',
      role: 'CUSTOMER',
      fullName: 'Other Customer',
      phone: `91998${ts.toString().slice(-7)}`,
    });
    otherCustomerToken = (await authService.createSession(otherCustomerUser.id)).token;

    // Cross-tenant staff and owner on Salon B
    const foreignStaffUser = await authService.createUser({
      username: `f_staff_${ts}`,
      password: 'Password@123',
      role: 'STAFF',
      fullName: 'Foreign Staff',
      salonId: otherSalonId,
    });
    foreignStaffToken = (await authService.createSession(foreignStaffUser.id)).token;

    const foreignOwnerUser = await authService.createUser({
      username: `f_owner_${ts}`,
      password: 'Password@123',
      role: 'SALON_OWNER',
      fullName: 'Foreign Owner',
      salonId: otherSalonId,
    });
    foreignOwnerToken = (await authService.createSession(foreignOwnerUser.id)).token;

    // SALON_OWNER with null salonId (must fail closed, never bypass!)
    const foreignOwnerNoSalon = await authService.createUser({
      username: `f_owner_null_${ts}`,
      password: 'Password@123',
      role: 'SALON_OWNER',
      fullName: 'Unassigned Owner',
      salonId: null,
    });
    foreignOwnerNoSalonIdToken = (await authService.createSession(foreignOwnerNoSalon.id)).token;

    const adminUser = await authService.getUserByUsername('admin');
    superAdminToken = (await authService.createSession(adminUser!.id)).token;
  });

  it('allows customer to cancel their own ticket while in WAITING status', async () => {
    const ticket = await queueEngine.checkIn({
      salonSlug,
      serviceId,
      customerName: 'Waiting Customer',
      customerPhone,
    });
    expect(ticket.status).toBe('WAITING');

    const res = await app.handle(
      new Request('http://localhost/api/queue/cancel', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${customerToken}`,
        },
        body: JSON.stringify({
          ticketId: ticket.id,
          reason: 'Had an emergency before service started',
        }),
      })
    );

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.success).toBe(true);
    expect(data.ticket.status).toBe('CANCELLED');
  });

  it('rejects customer cancellation when ticket is seated in the chair (IN_CHAIR)', async () => {
    // 1. Join queue with matching customer phone
    const ticket = await queueEngine.checkIn({
      salonSlug,
      serviceId,
      customerName: 'Seated Customer',
      customerPhone,
    });
    expect(ticket.status).toBe('WAITING');

    // 2. Seat customer into chair
    const seated = await queueEngine.seatCustomer(ticket.id, stylistId);
    expect(seated?.status).toBe('IN_CHAIR');

    // 3. Customer attempts to cancel ticket mid-service
    const res = await app.handle(
      new Request('http://localhost/api/queue/cancel', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${customerToken}`,
        },
        body: JSON.stringify({
          ticketId: ticket.id,
          reason: 'Trying to cancel mid-haircut',
        }),
      })
    );

    expect(res.status).toBe(403);
    const data = await res.json();
    expect(data.success).toBe(false);
    expect(data.message).toContain('Service is currently in progress in the chair');

    // Verify ticket status remains in chair
    const currentTicket = await repository.getTicketById(ticket.id);
    expect(currentTicket?.status).toBe('IN_CHAIR');
  });

  it('blocks unauthenticated checkout requests on /api/queue/finish', async () => {
    const ticket = await queueEngine.checkIn({
      salonSlug,
      serviceId,
      customerName: 'Anon Checkout',
      customerPhone: '919998887772',
    });
    await queueEngine.seatCustomer(ticket.id, stylistId);

    const res = await app.handle(
      new Request('http://localhost/api/queue/finish', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          ticketId: ticket.id,
          paymentStatus: 'CASH_PAID',
        }),
      })
    );

    expect(res.status).toBe(401);
    const data = await res.json();
    expect(data.success).toBe(false);
    expect(data.message).toContain('Authentication required');
  });

  it('blocks customer-role users from completing checkout on /api/queue/finish', async () => {
    const ticket = await queueEngine.checkIn({
      salonSlug,
      serviceId,
      customerName: 'Customer Checkout Try',
      customerPhone,
    });
    await queueEngine.seatCustomer(ticket.id, stylistId);

    const res = await app.handle(
      new Request('http://localhost/api/queue/finish', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${customerToken}`,
        },
        body: JSON.stringify({
          ticketId: ticket.id,
          paymentStatus: 'CASH_PAID',
        }),
      })
    );

    expect(res.status).toBe(403);
    const data = await res.json();
    expect(data.success).toBe(false);
    expect(data.message).toContain('Forbidden');
  });

  it('allows authorized staff to finish service and complete checkout', async () => {
    const ticket = await queueEngine.checkIn({
      salonSlug,
      serviceId,
      customerName: 'Legit Finished Customer',
      customerPhone: '919998887773',
    });
    await queueEngine.seatCustomer(ticket.id, stylistId);

    const res = await app.handle(
      new Request('http://localhost/api/queue/finish', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${staffToken}`,
        },
        body: JSON.stringify({
          ticketId: ticket.id,
          paymentStatus: 'CASH_PAID',
          paymentAmount: 200,
        }),
      })
    );

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.success).toBe(true);
    expect(data.ticket.status).toBe('COMPLETED');
    expect(data.ticket.paymentStatus).toBe('CASH_PAID');
  });

  it('allows authorized BRANCH_MANAGER to finish checkout and blocks unassigned SALON_OWNER / cross-tenant staff on /finish', async () => {
    const ticket = await queueEngine.checkIn({
      salonSlug,
      serviceId,
      customerName: 'Manager Finish Customer',
      customerPhone: '919998887774',
    });
    await queueEngine.seatCustomer(ticket.id, stylistId);

    // Unassigned SALON_OWNER (salonId: null) MUST fail closed with 403
    const nullSalonOwnerRes = await app.handle(
      new Request('http://localhost/api/queue/finish', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${foreignOwnerNoSalonIdToken}`,
        },
        body: JSON.stringify({ ticketId: ticket.id, paymentStatus: 'CASH_PAID', paymentAmount: 200 }),
      })
    );
    expect(nullSalonOwnerRes.status).toBe(403);

    // Cross-tenant staff MUST fail closed with 403
    const foreignRes = await app.handle(
      new Request('http://localhost/api/queue/finish', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${foreignStaffToken}`,
        },
        body: JSON.stringify({ ticketId: ticket.id, paymentStatus: 'CASH_PAID', paymentAmount: 200 }),
      })
    );
    expect(foreignRes.status).toBe(403);

    // Authorized BRANCH_MANAGER succeeds with 200
    const mgrRes = await app.handle(
      new Request('http://localhost/api/queue/finish', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${managerToken}`,
        },
        body: JSON.stringify({ ticketId: ticket.id, paymentStatus: 'ONLINE_PAID', paymentAmount: 200 }),
      })
    );
    expect(mgrRes.status).toBe(200);
    const mgrData = await mgrRes.json();
    expect(mgrData.success).toBe(true);
    expect(mgrData.ticket.status).toBe('COMPLETED');
  });

  it('enforces fail-closed 401 unauth and 403 CUSTOMER / cross-tenant RBAC across all station, report, and notification routes', async () => {
    const ticket = await queueEngine.checkIn({
      salonSlug,
      serviceId,
      customerName: 'Station Guard Target',
      customerPhone: '919998887775',
    });

    const staffEndpoints = [
      { method: 'POST', path: '/api/queue/call-next', body: { salonId } },
      { method: 'POST', path: '/api/queue/seat', body: { ticketId: ticket.id, stylistId } },
      { method: 'POST', path: '/api/queue/finish', body: { ticketId: ticket.id, paymentStatus: 'CASH_PAID' } },
      { method: 'POST', path: '/api/queue/soft-bump', body: { ticketId: ticket.id } },
      { method: 'POST', path: '/api/queue/hold-and-call-next', body: { salonId, currentTicketId: ticket.id } },
      { method: 'POST', path: '/api/queue/summon', body: { ticketId: ticket.id, stylistId } },
      { method: 'POST', path: '/api/queue/transfer-chair', body: { ticketId: ticket.id, targetStylistId: stylist2Id } },
      { method: 'POST', path: '/api/queue/update-notes', body: { ticketId: ticket.id, notes: 'VIP trim' } },
      { method: 'POST', path: '/api/queue/no-show', body: { ticketId: ticket.id, reason: 'Absent' } },
      { method: 'GET', path: `/api/queue/staff-report/${salonId}` },
      { method: 'GET', path: `/api/queue/notifications?salonId=${salonId}` },
    ];

    for (const ep of staffEndpoints) {
      // 1. Unauthenticated -> 401
      const unauthRes = await app.handle(
        new Request(`http://localhost${ep.path}`, {
          method: ep.method,
          headers: ep.body ? { 'Content-Type': 'application/json' } : undefined,
          body: ep.body ? JSON.stringify(ep.body) : undefined,
        })
      );
      expect(unauthRes.status).toBe(401);

      // 2. Customer + Cross-tenant staff + Cross-tenant owner -> 403
      for (const badToken of [customerToken, foreignStaffToken, foreignOwnerToken, foreignOwnerNoSalonIdToken]) {
        const forbiddenRes = await app.handle(
          new Request(`http://localhost${ep.path}`, {
            method: ep.method,
            headers: {
              Authorization: `Bearer ${badToken}`,
              ...(ep.body ? { 'Content-Type': 'application/json' } : {}),
            },
            body: ep.body ? JSON.stringify(ep.body) : undefined,
          })
        );
        expect(forbiddenRes.status).toBe(403);
      }
    }

    // Cross-tenant hold-and-call-next using Salon B's salonId + Salon A's currentTicketId MUST return 403
    const crossTicketHoldRes = await app.handle(
      new Request('http://localhost/api/queue/hold-and-call-next', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${foreignStaffToken}`,
        },
        body: JSON.stringify({ salonId: otherSalonId, currentTicketId: ticket.id }),
      })
    );
    expect(crossTicketHoldRes.status).toBe(403);

    // Authorized staff can call-next, summon, transfer-chair, update-notes, and fetch staff-report
    const summonRes = await app.handle(
      new Request('http://localhost/api/queue/summon', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${staffToken}` },
        body: JSON.stringify({ ticketId: ticket.id, stylistId }),
      })
    );
    expect(summonRes.status).toBe(200);

    const transferRes = await app.handle(
      new Request('http://localhost/api/queue/transfer-chair', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${staffToken}` },
        body: JSON.stringify({ ticketId: ticket.id, targetStylistId: stylist2Id, reason: 'Handover' }),
      })
    );
    expect(transferRes.status).toBe(200);

    const reportRes = await app.handle(
      new Request(`http://localhost/api/queue/staff-report/${salonId}`, {
        headers: { Authorization: `Bearer ${staffToken}` },
      })
    );
    expect(reportRes.status).toBe(200);
  });

  it('scopes GET /api/queue/notifications without salonId to authorized salon only (never cross-tenant)', async () => {
    await notificationService.sendWhatsApp({
      salonId,
      salonName: 'Security Test Salon',
      ticketId: 'notif-t-a',
      recipientPhone: '919998880001',
      recipientName: 'Salon A Client',
      type: 'TICKET_CONFIRMATION',
      ticketNumber: 1,
    });
    await notificationService.sendWhatsApp({
      salonId: otherSalonId,
      salonName: 'Foreign Test Salon',
      ticketId: 'notif-t-b',
      recipientPhone: '919998880002',
      recipientName: 'Salon B Client',
      type: 'TICKET_CONFIRMATION',
      ticketNumber: 2,
    });

    const unauthRes = await app.handle(new Request('http://localhost/api/queue/notifications'));
    expect(unauthRes.status).toBe(401);

    const staffRes = await app.handle(
      new Request('http://localhost/api/queue/notifications', {
        headers: { Authorization: `Bearer ${staffToken}` },
      })
    );
    expect(staffRes.status).toBe(200);
    const staffNotifs = await staffRes.json();
    expect(Array.isArray(staffNotifs)).toBe(true);
    expect(staffNotifs.some((n: any) => n.salonId === salonId)).toBe(true);
    expect(staffNotifs.some((n: any) => n.salonId === otherSalonId)).toBe(false);

    const adminRes = await app.handle(
      new Request('http://localhost/api/queue/notifications', {
        headers: { Authorization: `Bearer ${superAdminToken}` },
      })
    );
    expect(adminRes.status).toBe(200);
    const adminNotifs = await adminRes.json();
    expect(adminNotifs.some((n: any) => n.salonId === salonId)).toBe(true);
    expect(adminNotifs.some((n: any) => n.salonId === otherSalonId)).toBe(true);
  });

  it('masks customerPhone and redacts notes on POST /api/queue/checkin 409 DUPLICATE_ACTIVE_TICKET for unauthorized callers', async () => {
    const dupPhone = '919997776661';
    const ticket = await queueEngine.checkIn({
      salonSlug,
      serviceId,
      customerName: 'PII Guard Client',
      customerPhone: dupPhone,
    });
    await queueEngine.updateTicketNotes(ticket.id, {
      notes: 'Confidential scalp allergy note',
      groomingTags: ['Allergy'],
    });

    // 1. Unauthenticated caller triggers 409 -> PII masked, pocket-ticket fields preserved
    const unauthDup = await app.handle(
      new Request('http://localhost/api/queue/checkin', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-forwarded-for': '10.88.1.1',
        },
        body: JSON.stringify({
          salonSlug,
          customerName: 'Probe',
          customerPhone: dupPhone,
          serviceId,
        }),
      })
    );
    expect(unauthDup.status).toBe(409);
    const unauthData = await unauthDup.json();
    expect(unauthData.code).toBe('DUPLICATE_ACTIVE_TICKET');
    expect(unauthData.activeTicket.id).toBe(ticket.id);
    expect(unauthData.activeTicket.ticketNumber).toBe(ticket.ticketNumber);
    expect(unauthData.activeTicket.status).toBe('WAITING');
    expect(unauthData.activeTicket.salonId).toBe(salonId);
    expect(typeof unauthData.activeTicket.estimatedWaitMinutes).toBe('number');
    expect(typeof unauthData.activeTicket.position).toBe('number');
    expect(unauthData.activeTicket.serviceName).toBe('Classic Haircut');
    expect(unauthData.activeTicket.createdAt).toBeTruthy();
    expect(unauthData.activeTicket.customerPhone).toContain('***');
    expect(unauthData.activeTicket.customerPhone).not.toContain('7776661');
    expect(unauthData.activeTicket.notes).toBeUndefined();
    expect(unauthData.activeTicket.groomingTags).toBeUndefined();

    // 2. Different customer & cross-tenant staff also receive masked PII
    for (const badToken of [otherCustomerToken, foreignStaffToken]) {
      const res = await app.handle(
        new Request('http://localhost/api/queue/checkin', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${badToken}`,
            'x-forwarded-for': '10.88.1.2',
          },
          body: JSON.stringify({
            salonSlug,
            customerName: 'Probe',
            customerPhone: dupPhone,
            serviceId,
          }),
        })
      );
      expect(res.status).toBe(409);
      const data = await res.json();
      expect(data.activeTicket.customerPhone).toContain('***');
      expect(data.activeTicket.notes).toBeUndefined();
    }

    // 3. Authorized salon staff receives unmasked PII
    const staffDup = await app.handle(
      new Request('http://localhost/api/queue/checkin', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${staffToken}`,
          'x-forwarded-for': '10.88.1.3',
        },
        body: JSON.stringify({
          salonSlug,
          customerName: 'PII Guard Client',
          customerPhone: dupPhone,
          serviceId,
        }),
      })
    );
    expect(staffDup.status).toBe(409);
    const staffData = await staffDup.json();
    expect(staffData.activeTicket.customerPhone).toContain('9997776661');
    expect(staffData.activeTicket.notes).toBe('Confidential scalp allergy note');

    // 4. Ticket owner (CUSTOMER) receives unmasked PII on their own ticket
    const ownerTicket = await queueEngine.checkIn({
      salonSlug,
      serviceId,
      customerName: 'Vikram Customer',
      customerPhone,
    });
    await queueEngine.updateTicketNotes(ownerTicket.id, {
      notes: 'Own secret preference',
    });
    const ownerDup = await app.handle(
      new Request('http://localhost/api/queue/checkin', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${customerToken}`,
          'x-forwarded-for': '10.88.1.4',
        },
        body: JSON.stringify({
          salonSlug,
          customerName: 'Vikram Customer',
          customerPhone,
          serviceId,
        }),
      })
    );
    expect(ownerDup.status).toBe(409);
    const ownerData = await ownerDup.json();
    expect(ownerData.activeTicket.customerPhone).toContain(customerPhone.slice(-10));
    expect(ownerData.activeTicket.notes).toBe('Own secret preference');
  });
});
