import { Elysia, t } from 'elysia';
import { queueEngine } from '../engine/queue-engine';
import { repository } from '../db/repository';
import { notificationService } from '../notifications/whatsapp';
import { authService, type AuthenticatedUser } from '../auth/auth-service';
import { rateLimiter } from '../security/rate-limiter';
import { securityRepo } from '../db/repositories/security.repo';
import { parseAndValidateMobile } from '../security/phone-validator';
import { extractSessionToken, requireAuthRole, isAuthorizedSalonStaff } from '../security/route-auth';
import {
  issueWalkinToken,
  verifyWalkinToken,
  extractWalkinToken,
  type WalkinTokenPayload,
} from '../security/walkin-token';
import { cacheService } from '../cache/cache.service';
import type { QueueTicket, Salon, UserRole } from '../engine/types';
import {
  ACTIVE_QUEUE_STATUSES,
  TERMINAL_QUEUE_STATUSES,
  extractPhoneLast10,
} from '../db/repositories/queue.repo';

function maskPhoneNumber(phone?: string | null): string {
  if (!phone || typeof phone !== 'string') return '';
  const trimmed = phone.trim();
  if (!trimmed) return '';
  if (trimmed.length <= 5) return '***';
  return `${trimmed.slice(0, 5)} *** ${trimmed.slice(-2)}`;
}

function isCallerTicketOwner(
  auth: AuthenticatedUser | null,
  ticket: { customerId?: string | null; customerPhone?: string | null }
): boolean {
  if (!auth) return false;
  if (auth.id && ticket.customerId && auth.id === ticket.customerId) return true;
  const authLast10 = extractPhoneLast10(auth.phone);
  const ticketLast10 = extractPhoneLast10(ticket.customerPhone);
  return Boolean(authLast10 && ticketLast10 && authLast10 === ticketLast10);
}

function canCallerViewTicketPii(
  auth: AuthenticatedUser | null,
  ticket: { salonId: string; customerId?: string | null; customerPhone?: string | null },
  salon?: { ownerId?: string | null; organizationId?: string | null } | null
): boolean {
  if (!auth) return false;
  if (isAuthorizedSalonStaff(auth, ticket.salonId, salon)) return true;
  if (auth.role === 'CUSTOMER' && isCallerTicketOwner(auth, ticket)) return true;
  return false;
}

function sanitizeTicketForCaller<T extends QueueTicket & Record<string, any>>(
  ticket: T,
  canViewPii: boolean,
  isMine: boolean
): T & { isMine: boolean } {
  if (canViewPii) {
    const { doNotExpireBy: _by, doNotExpireReason: _reason, doNotExpireAt: _at, ...safe } = ticket;
    return { ...(safe as T), isMine };
  }
  const {
    notes: _notes,
    groomingTags: _groomingTags,
    customerId: _customerId,
    doNotExpireBy: _by,
    doNotExpireReason: _reason,
    doNotExpireAt: _at,
    ...rest
  } = ticket;
  return {
    ...(rest as T),
    customerPhone: maskPhoneNumber(ticket.customerPhone),
    isMine: false,
  };
}

function sanitizePublicQueueTicket(ticket: QueueTicket & Record<string, any>) {
  return {
    id: ticket.id,
    salonId: ticket.salonId,
    stylistId: ticket.stylistId,
    ticketNumber: ticket.ticketNumber,
    customerName: ticket.customerName,
    customerPhone: maskPhoneNumber(ticket.customerPhone),
    serviceId: ticket.serviceId,
    serviceName: ticket.serviceName,
    selectedAddOns: ticket.selectedAddOns,
    totalPrice: ticket.totalPrice,
    totalDurationMinutes: ticket.totalDurationMinutes,
    status: ticket.status,
    source: ticket.source,
    routingPreference: ticket.routingPreference,
    estimatedWaitMinutes: ticket.estimatedWaitMinutes,
    checkInTime: ticket.checkInTime,
    summonedTime: ticket.summonedTime,
    startedTime: ticket.startedTime,
    completedTime: ticket.completedTime,
    positionInQueue: ticket.positionInQueue,
    expiresAt: ticket.expiresAt,
    expiredAt: ticket.expiredAt,
    doNotExpire: ticket.doNotExpire,
    carryOverCount: ticket.carryOverCount,
    salonDate: ticket.salonDate,
    salonTimezone: ticket.salonTimezone,
    isMine: false,
  };
}

function maskMutationTicketResponse<T extends QueueTicket | null>(
  ticket: T,
  isStaffOrOwner: boolean
): T {
  if (!ticket || isStaffOrOwner) return ticket;
  const {
    notes: _notes,
    groomingTags: _groomingTags,
    customerId: _customerId,
    doNotExpireBy: _by,
    doNotExpireReason: _reason,
    doNotExpireAt: _at,
    ...rest
  } = ticket as QueueTicket & Record<string, any>;
  return {
    ...rest,
    customerPhone: maskPhoneNumber(ticket.customerPhone),
  } as T;
}

async function resolveOptionalAuth(headers: any, cookie: any): Promise<AuthenticatedUser | null> {
  const token = extractSessionToken(headers, cookie);
  if (!token) return null;
  return await authService.validateSession(token);
}

type TicketActor =
  | { ok: true; auth: AuthenticatedUser | null; walkinPayload: WalkinTokenPayload | null }
  | { ok: false; body: { success: false; message: string } };

async function precheckTicketActor(
  headers: any,
  cookie: any,
  set: any,
  ticketId: string
): Promise<TicketActor> {
  const auth = await resolveOptionalAuth(headers, cookie);
  if (auth) {
    return { ok: true, auth, walkinPayload: null };
  }

  const rawWalkin = extractWalkinToken(headers);
  if (!rawWalkin) {
    set.status = 401;
    return { ok: false, body: { success: false, message: 'Authentication required' } };
  }

  const verified = verifyWalkinToken(rawWalkin);
  if (!verified.valid) {
    set.status = 401;
    return { ok: false, body: { success: false, message: 'Authentication required' } };
  }

  if (verified.payload.ticketId !== ticketId) {
    set.status = 403;
    return { ok: false, body: { success: false, message: 'Forbidden: Walk-in token does not match this ticket' } };
  }

  return { ok: true, auth: null, walkinPayload: verified.payload };
}

async function authorizeTicketSelfOrStaff(params: {
  ticket: QueueTicket;
  headers: any;
  cookie: any;
  set: any;
  actionLabel: string;
  actor?: Extract<TicketActor, { ok: true }>;
}): Promise<
  | { ok: true; isStaffOrOwner: boolean; auth: AuthenticatedUser | null }
  | { ok: false; body: { success: false; message: string } }
> {
  let actor = params.actor;
  if (!actor) {
    const checked = await precheckTicketActor(params.headers, params.cookie, params.set, params.ticket.id);
    if (!checked.ok) return checked;
    actor = checked;
  }

  const { auth, walkinPayload } = actor;
  let isStaffOrOwner = false;

  if (auth) {
    if (STATION_STAFF_ROLES.includes(auth.role)) {
      const salon =
        auth.role === 'SUPER_ADMIN'
          ? null
          : await repository.getSalonById(params.ticket.salonId).catch(() => null);
      if (!isAuthorizedSalonStaff(auth, params.ticket.salonId, salon)) {
        params.set.status = 403;
        return { ok: false, body: { success: false, message: 'Forbidden: Cross-tenant access denied' } };
      }
      isStaffOrOwner = true;
    } else if (auth.role === 'CUSTOMER') {
      if (!isCallerTicketOwner(auth, params.ticket)) {
        params.set.status = 403;
        return {
          ok: false,
          body: {
            success: false,
            message: `Forbidden: Customers can only ${params.actionLabel} their own queue ticket`,
          },
        };
      }
    } else {
      params.set.status = 403;
      return { ok: false, body: { success: false, message: 'Forbidden: Insufficient privileges' } };
    }
  } else if (walkinPayload) {
    if (
      walkinPayload.ticketId !== params.ticket.id ||
      walkinPayload.salonId !== params.ticket.salonId
    ) {
      params.set.status = 403;
      return { ok: false, body: { success: false, message: 'Forbidden: Walk-in token does not match this ticket' } };
    }
  } else {
    params.set.status = 401;
    return { ok: false, body: { success: false, message: 'Authentication required' } };
  }

  if (
    !isStaffOrOwner &&
    (params.ticket.status === 'IN_CHAIR' || params.ticket.status === 'IN_SERVICE')
  ) {
    params.set.status = 403;
    return {
      ok: false,
      body: {
        success: false,
        message:
          params.actionLabel === 'cancel'
            ? 'Cannot cancel ticket: Service is currently in progress in the chair. Please settle checkout with your barber.'
            : `Cannot ${params.actionLabel} ticket: Service is currently in progress in the chair. Please ask your barber.`,
      },
    };
  }

  return { ok: true, isStaffOrOwner, auth };
}

const STATION_STAFF_ROLES: UserRole[] = [
  'STAFF',
  'SALON_OWNER',
  'BRANCH_MANAGER',
  'SUPER_ADMIN',
];

async function requireSalonStaffBySalonId(
  salonIdOrSlug: string,
  headers: any,
  cookie: any,
  set: any
): Promise<
  | { ok: true; user: AuthenticatedUser; salonId: string; salon: Salon | null }
  | { ok: false; body: { success: false; message: string } }
> {
  const guard = await requireAuthRole(headers, cookie, set, STATION_STAFF_ROLES);
  if (!guard.ok) return guard;

  const salon =
    (await repository.getSalonById(salonIdOrSlug).catch(() => null)) ||
    (await repository.getSalonBySlug(salonIdOrSlug).catch(() => null));
  const targetSalonId = salon?.id || salonIdOrSlug;

  if (!isAuthorizedSalonStaff(guard.user, targetSalonId, salon)) {
    set.status = 403;
    return { ok: false, body: { success: false, message: 'Forbidden: Cross-tenant access denied' } };
  }

  return { ok: true, user: guard.user, salonId: targetSalonId, salon };
}

async function requireSalonStaffByTicketId(
  ticketId: string,
  headers: any,
  cookie: any,
  set: any
): Promise<
  | { ok: true; user: AuthenticatedUser; ticket: QueueTicket; salon: Salon | null }
  | { ok: false; body: { success: false; message: string } }
> {
  const guard = await requireAuthRole(headers, cookie, set, STATION_STAFF_ROLES);
  if (!guard.ok) return guard;

  const ticket = await repository.getTicketById(ticketId);
  if (!ticket) {
    set.status = 404;
    return { ok: false, body: { success: false, message: 'Ticket not found' } };
  }

  const salon = await repository.getSalonById(ticket.salonId).catch(() => null);
  if (!isAuthorizedSalonStaff(guard.user, ticket.salonId, salon)) {
    set.status = 403;
    return { ok: false, body: { success: false, message: 'Forbidden: Cross-tenant access denied' } };
  }

  return { ok: true, user: guard.user, ticket, salon };
}

async function handleDoNotExpireOverride(params: {
  ticketId: string;
  doNotExpire: boolean;
  reason?: string;
  headers: any;
  cookie: any;
  set: any;
}) {
  const guard = await requireAuthRole(params.headers, params.cookie, params.set, [
    'STAFF',
    'SALON_OWNER',
    'BRANCH_MANAGER',
    'SUPER_ADMIN',
  ]);
  if (!guard.ok) {
    return guard.body;
  }
  const auth = guard.user;

  const existing = await repository.getTicketById(params.ticketId);
  if (!existing) {
    params.set.status = 404;
    return { success: false, message: 'Ticket not found' };
  }

  if (auth.role !== 'SUPER_ADMIN') {
    const salon = await repository.getSalonById(existing.salonId);
    if (!isAuthorizedSalonStaff(auth, existing.salonId, salon)) {
      params.set.status = 403;
      return { success: false, message: 'Forbidden: Cross-tenant access denied' };
    }
  }

  if (TERMINAL_QUEUE_STATUSES.includes(existing.status)) {
    params.set.status = 400;
    return {
      success: false,
      message: `Cannot update do-not-expire lock for ticket in ${existing.status} status`,
    };
  }

  const updated = await queueEngine.setTicketDoNotExpire({
    ticketId: existing.id,
    doNotExpire: params.doNotExpire,
    actorId: auth.id,
    reason: params.reason,
  });

  return {
    success: true,
    ticket: updated,
    message: params.doNotExpire
      ? 'Ticket pinned against same-day auto-expiry'
      : 'Ticket same-day expiry restored',
  };
}

export const queueRoutes = new Elysia({ prefix: '/api/queue' })
  // 1. Customer Check-in via Door QR
  .post('/checkin', async ({ body, headers, cookie, set }) => {
    try {
      const clientIp = rateLimiter.getClientIp(headers);
      const rateKey = `checkin:${clientIp}`;
      const securitySettings = await securityRepo.getSettings();
      const attempt = rateLimiter.checkLimit(rateKey, securitySettings.checkinMaxAttempts, securitySettings.checkinWindowSeconds);
      if (!attempt.allowed) {
        set.status = 429;
        set.headers['Retry-After'] = String(attempt.retryAfter || 60);
        return { message: `Too many check-in requests. Please wait ${attempt.retryAfter} seconds.` };
      }

      const auth = await resolveOptionalAuth(headers, cookie);
      const customerId = auth?.role === 'CUSTOMER' ? auth.id : null;
      let resolvedPhone = typeof body.customerPhone === 'string' ? body.customerPhone.trim() : '';
      if (!resolvedPhone && auth?.role === 'CUSTOMER' && auth.phone) {
        resolvedPhone = auth.phone.trim();
      }

      if (resolvedPhone) {
        const phoneCheck = parseAndValidateMobile(resolvedPhone);
        if (!phoneCheck.isValid) {
          set.status = 400;
          return { message: phoneCheck.error || 'Invalid 10-digit mobile number' };
        }
        resolvedPhone = phoneCheck.normalizedPhone || resolvedPhone;
      }

      const salon = await repository.getSalonBySlug(body.salonSlug);
      if (!salon) {
        set.status = 400;
        return { message: 'Salon not found' };
      }

      await queueEngine.expireOverdueTickets(salon.id).catch(() => {});

      const last10 = extractPhoneLast10(resolvedPhone);
      const identityKey = last10 || customerId;
      const lockKey = identityKey ? `lock:checkin:${salon.id}:${identityKey}` : null;
      let lockAcquired = false;

      if (lockKey) {
        lockAcquired = await cacheService.setNx(lockKey, '1', 10).catch(() => false);
      }

      try {
        if (identityKey) {
          let existingActive = await repository.findActiveDuplicateTicket(salon.id, {
            customerId,
            customerPhone: resolvedPhone || undefined,
          });

          // If cached/stale sweep left an overdue non-exempt ticket inside the 45s throttle window, force expire it
          if (
            existingActive &&
            !existingActive.doNotExpire &&
            existingActive.expiresAt &&
            Date.parse(existingActive.expiresAt) <= Date.now()
          ) {
            await queueEngine.expireOverdueTickets(salon.id, { force: true }).catch(() => {});
            existingActive = await repository.findActiveDuplicateTicket(salon.id, {
              customerId,
              customerPhone: resolvedPhone || undefined,
            });
          }

          if (existingActive) {
            const isMine = isCallerTicketOwner(auth, existingActive);
            const canViewPii = isAuthorizedSalonStaff(auth, salon.id, salon) || isMine;
            const stylistName = existingActive.stylistId
              ? salon.stylists.find((s) => s.id === existingActive.stylistId)?.name || null
              : null;
            const sanitizedActive = sanitizeTicketForCaller(
              {
                ...existingActive,
                position: existingActive.positionInQueue,
                createdAt: (existingActive as any).createdAt || existingActive.checkInTime,
                ...(stylistName ? { stylistName } : {}),
              },
              canViewPii,
              isMine
            );
            set.status = 409;
            return {
              success: false,
              code: 'DUPLICATE_ACTIVE_TICKET',
              message: 'You already have an active queue ticket at this salon.',
              activeTicket: sanitizedActive,
            };
          }

          if (lockKey && !lockAcquired) {
            set.status = 409;
            return {
              success: false,
              code: 'DUPLICATE_ACTIVE_TICKET',
              message: 'You already have an active queue ticket at this salon.',
            };
          }
        }

        const ticket = await queueEngine.checkIn({
          ...body,
          customerPhone: resolvedPhone,
          customerId,
        });
        const walkinToken = issueWalkinToken({
          ticketId: ticket.id,
          salonId: ticket.salonId,
          phone: ticket.customerPhone || resolvedPhone || null,
        });
        return { success: true, ticket, walkinToken };
      } finally {
        if (lockKey && lockAcquired) {
          await cacheService.del(lockKey).catch(() => {});
        }
      }
    } catch (err: any) {
      set.status = 400;
      return { message: err.message };
    }
  }, {
    body: t.Object({
      salonSlug: t.String({ maxLength: 100 }),
      customerName: t.String({ minLength: 1, maxLength: 80 }),
      customerPhone: t.Optional(t.Nullable(t.String({ maxLength: 25 }))),
      serviceId: t.String({ maxLength: 64 }),
      addOnIds: t.Optional(t.Array(t.String({ maxLength: 64 }), { maxItems: 10 })),
      stylistId: t.Optional(t.Nullable(t.String({ maxLength: 64 }))),
      couponCode: t.Optional(t.String({ maxLength: 50 })),
    })
  })

  // 2. Barber 1-Tap Quick Add (for zero-tech or elderly walk-ins)
  .post('/quick-add', async ({ body, headers, cookie, set }) => {
    const guard = await requireAuthRole(headers as any, cookie as any, set, [
      'STAFF',
      'SALON_OWNER',
      'BRANCH_MANAGER',
      'SUPER_ADMIN',
    ]);
    if (!guard.ok) return guard.body;

    try {
      const salon =
        (await repository.getSalonBySlug(body.salonSlug, { skipCache: true })) ||
        (await repository.getSalonById(body.salonSlug, { skipCache: true }));
      if (!salon) {
        set.status = 404;
        return { success: false, message: 'Salon not found' };
      }
      if (!isAuthorizedSalonStaff(guard.user, salon.id, salon)) {
        set.status = 403;
        return { success: false, message: 'Forbidden: Cross-tenant access denied' };
      }

      if (body.customerPhone) {
        const phoneCheck = parseAndValidateMobile(body.customerPhone);
        if (!phoneCheck.isValid) {
          set.status = 400;
          return { message: phoneCheck.error || 'Invalid 10-digit mobile number' };
        }
        body.customerPhone = phoneCheck.normalizedPhone;
      }

      const ticket = await queueEngine.barberQuickAdd({
        ...(body as any),
        salonSlug: salon.slug,
      });
      return { success: true, ticket };
    } catch (err: any) {
      set.status = 400;
      return { message: err.message };
    }
  }, {
    body: t.Object({
      salonSlug: t.String({ maxLength: 100 }),
      customerName: t.String({ minLength: 1, maxLength: 80 }),
      customerPhone: t.Optional(t.String({ maxLength: 25 })),
      serviceId: t.Optional(t.String({ maxLength: 64 })),
    })
  })

  // 3. Get Active Queue for a Salon (PII-masked minimal display fields for public lobby TV; full fields for authorized salon staff/owner)
  .get('/active/:salonId', async ({ params, headers, cookie, set }) => {
    const clientIp = rateLimiter.getClientIp(headers);
    const attempt = rateLimiter.checkLimit(`queue:active:${clientIp}`, 60, 60);
    if (!attempt.allowed) {
      set.status = 429;
      set.headers['Retry-After'] = String(attempt.retryAfter || 60);
      return { success: false, message: `Too many requests. Please wait ${attempt.retryAfter} seconds.` };
    }

    const [salon, auth] = await Promise.all([
      repository
        .getSalonBySlug(params.salonId)
        .catch(() => null)
        .then((s) => s || repository.getSalonById(params.salonId).catch(() => null)),
      resolveOptionalAuth(headers, cookie),
    ]);
    const targetSalonId = salon?.id || params.salonId;
    const rawTickets = await repository.getActiveTickets(targetSalonId);
    const canViewPii = isAuthorizedSalonStaff(auth, targetSalonId, salon);

    const tickets = rawTickets.map((t) => {
      const isMine = isCallerTicketOwner(auth, t);
      if (canViewPii) {
        return { ...t, isMine };
      }
      if (isMine) {
        const { doNotExpireBy: _by, doNotExpireReason: _reason, doNotExpireAt: _at, ...safeMine } = t as QueueTicket & Record<string, any>;
        return { ...safeMine, isMine: true };
      }
      return sanitizePublicQueueTicket(t as QueueTicket & Record<string, any>);
    });

    return {
      count: tickets.length,
      tickets,
    };
  })

  // 3a. Authenticated Consumer Active Ticket Restore (Across All Salons or Filtered by Salon)
  .get('/my-active', async ({ query, headers, cookie, set }) => {
    const auth = await resolveOptionalAuth(headers, cookie);
    if (!auth) {
      set.status = 401;
      return { success: false, message: 'Unauthorized: Valid session required' };
    }

    let targetSalonId: string | null = null;
    if (query?.salonId) {
      const byId = await repository.getSalonById(String(query.salonId)).catch(() => null);
      targetSalonId = byId ? byId.id : String(query.salonId);
    } else if (query?.slug) {
      const bySlug = await repository.getSalonBySlug(String(query.slug)).catch(() => null);
      targetSalonId = bySlug ? bySlug.id : null;
    }

    // Trigger lazy expiry sweep before returning active tickets
    await queueEngine.expireOverdueTickets(targetSalonId || undefined).catch(() => {});

    const rawActive = await repository.getActiveTicketsByCustomer({
      customerId: auth.id,
      phone: auth.phone,
    });
    const allSalons = await repository.getAllSalons();
    const activeBySalonCache = new Map<string, any[]>();

    const activeTickets = await Promise.all(
      rawActive
        .filter((t) => ACTIVE_QUEUE_STATUSES.includes(t.status))
        .map(async (t) => {
          const salon = allSalons.find((s) => s.id === t.salonId);
          const stylist = salon?.stylists.find((st) => st.id === t.stylistId);

          if (!activeBySalonCache.has(t.salonId)) {
            const salonQueue = await repository.getActiveTickets(t.salonId, { skipExpiry: true });
            activeBySalonCache.set(t.salonId, salonQueue);
          }
          const salonQueue = activeBySalonCache.get(t.salonId) || [];
          const matchedInQueue = salonQueue.find((q) => q.id === t.id);
          const waitingList = salonQueue.filter((q) =>
            ['WAITING', 'SUMMONED', 'SOFT_BUMPED', 'PAUSED'].includes(q.status)
          );
          const idx = waitingList.findIndex((q) => q.id === t.id);

          return {
            ...t,
            ...(matchedInQueue || {}),
            positionInQueue: idx >= 0 ? idx + 1 : matchedInQueue?.positionInQueue || t.positionInQueue,
            salonName: salon?.name || 'Engine Que Salon',
            salonSlug: salon?.slug || 'salon',
            salonTimezone: repository.resolveSalonExpiryPolicy(salon).timezone,
            stylistName: stylist?.name || 'Master Barber',
            isMine: true,
          };
        })
    );

    const activeTicketForSalon = targetSalonId
      ? activeTickets.find((t) => t.salonId === targetSalonId) || null
      : null;

    return {
      success: true,
      activeTickets,
      activeTicketForSalon,
    };
  })

  // 3b. Get Staff Daily/Weekly/Monthly Work Report & Analytics
  .get('/staff-report/:salonId', async ({ params, query, headers, cookie, set }) => {
    const authCheck = await requireSalonStaffBySalonId(params.salonId, headers as any, cookie as any, set);
    if (!authCheck.ok) return authCheck.body;

    const stylistId = (query as any)?.stylistId;
    const timeframe = (query as any)?.timeframe || 'day';
    const date = (query as any)?.date;
    const startDate = (query as any)?.startDate;
    const endDate = (query as any)?.endDate;
    return await repository.getStaffDailyReport(authCheck.salonId, stylistId, timeframe, { date, startDate, endDate });
  })

  // 4. Get Ticket Details by ID
  .get('/ticket/:ticketId', async ({ params, headers, cookie, set }) => {
    let ticket = await repository.getTicketById(params.ticketId);
    if (!ticket) {
      set.status = 404;
      return { message: 'Ticket not found' };
    }
    const { expiredCount } = await queueEngine.expireOverdueTickets(ticket.salonId).catch(() => ({ expiredCount: 0 }));
    if (expiredCount > 0) {
      ticket = (await repository.getTicketById(params.ticketId)) || ticket;
    }
    const salon = await repository.getSalonById(ticket.salonId).catch(() => null);
    const auth = await resolveOptionalAuth(headers, cookie);
    const isMine = isCallerTicketOwner(auth, ticket);
    const canViewPii = canCallerViewTicketPii(auth, ticket, salon);
    return {
      ...sanitizeTicketForCaller(ticket, canViewPii, isMine),
      salonTimezone: repository.resolveSalonExpiryPolicy(salon).timezone,
    };
  })

  // 5. Barber 1-Tap [CALL NEXT]
  .post('/call-next', async ({ body, headers, cookie, set }) => {
    try {
      const authCheck = await requireSalonStaffBySalonId(body.salonId, headers as any, cookie as any, set);
      if (!authCheck.ok) return authCheck.body;

      let effectiveStylistId = body.stylistId;
      if (authCheck.user.role === 'STAFF' && !effectiveStylistId && authCheck.user.staffId) {
        effectiveStylistId = authCheck.user.staffId;
      }

      const ticket = await queueEngine.callNext(authCheck.salonId, effectiveStylistId);
      if (!ticket) {
        return { success: false, message: 'No waiting clients in queue' };
      }
      return { success: true, ticket };
    } catch (err: any) {
      console.error('[queueRoutes:call-next] Error:', err);
      set.status = 500;
      return { success: false, message: err.message || 'Internal Server Error' };
    }
  }, {
    body: t.Object({
      salonId: t.String(),
      stylistId: t.Optional(t.String()),
    })
  })

  // 6. Seat Customer in Chair
  .post('/seat', async ({ body, headers, cookie, set }) => {
    try {
      const authCheck = await requireSalonStaffByTicketId(body.ticketId, headers as any, cookie as any, set);
      if (!authCheck.ok) return authCheck.body;

      let effectiveStylistId = body.stylistId;
      if (authCheck.user.role === 'STAFF' && !effectiveStylistId && authCheck.user.staffId) {
        effectiveStylistId = authCheck.user.staffId;
      }

      const ticket = await queueEngine.seatCustomer(body.ticketId, effectiveStylistId);
      if (!ticket) {
        set.status = 404;
        return { success: false, message: 'Ticket not found' };
      }
      return { success: true, ticket };
    } catch (err: any) {
      console.error('[queueRoutes:seat] Error:', err);
      set.status = 500;
      return { success: false, message: err.message || 'Internal Server Error' };
    }
  }, {
    body: t.Object({
      ticketId: t.String(),
      stylistId: t.Optional(t.String()),
    })
  })

  // 7. Finish Service & Log Payment (Cash or Online) - Restricted strictly to Staff / Barber Station
  .post('/finish', async ({ body, headers, cookie, set }) => {
    try {
      const authCheck = await requireSalonStaffByTicketId(body.ticketId, headers as any, cookie as any, set);
      if (!authCheck.ok) return authCheck.body;

      const { ticketId, paymentStatus, paymentAmount, couponCode, couponDiscount } = body as {
        ticketId: string;
        paymentStatus: 'CASH_PAID' | 'ONLINE_PAID';
        paymentAmount?: number;
        couponCode?: string;
        couponDiscount?: number;
      };

      const ticket = await queueEngine.finishService(ticketId, paymentStatus, paymentAmount, couponCode, couponDiscount);
      if (!ticket) {
        set.status = 404;
        return { success: false, message: 'Ticket not found' };
      }
      return { success: true, ticket };
    } catch (err: any) {
      console.error('[queueRoutes:finish] Error:', err);
      set.status = err.message?.toLowerCase().includes('coupon') ? 400 : 500;
      return { success: false, message: err.message || 'Internal Server Error' };
    }
  }, {
    body: t.Object({
      ticketId: t.String(),
      paymentStatus: t.Union([t.Literal('CASH_PAID'), t.Literal('ONLINE_PAID')]),
      paymentAmount: t.Optional(t.Number()),
      couponCode: t.Optional(t.String({ maxLength: 50 })),
      couponDiscount: t.Optional(t.Number()),
    })
  })

  // 8. 3-Minute Soft Bump (No-show grace hold)
  .post('/soft-bump', async ({ body, headers, cookie, set }) => {
    try {
      const authCheck = await requireSalonStaffByTicketId(body.ticketId, headers as any, cookie as any, set);
      if (!authCheck.ok) return authCheck.body;

      const ticket = await queueEngine.softBump(body.ticketId);
      if (!ticket) {
        set.status = 404;
        return { success: false, message: 'Ticket not found' };
      }
      return { success: true, ticket };
    } catch (err: any) {
      console.error('[queueRoutes:soft-bump] Error:', err);
      set.status = 500;
      return { success: false, message: err.message || 'Internal Server Error' };
    }
  }, {
    body: t.Object({
      ticketId: t.String(),
    })
  })

  // 8.05 Hold Spot & Call Next Ticket (Atomic)
  .post('/hold-and-call-next', async ({ body, headers, cookie, set }) => {
    try {
      const authCheck = await requireSalonStaffBySalonId(body.salonId, headers as any, cookie as any, set);
      if (!authCheck.ok) return authCheck.body;

      const currentTicket = await repository.getTicketById(body.currentTicketId);
      if (!currentTicket) {
        set.status = 404;
        return { success: false, message: 'Ticket not found' };
      }
      if (currentTicket.salonId !== authCheck.salonId) {
        set.status = 403;
        return { success: false, message: 'Forbidden: Cross-tenant access denied' };
      }

      const result = await queueEngine.holdAndCallNext({
        salonId: authCheck.salonId,
        currentTicketId: body.currentTicketId,
        stylistId: body.stylistId,
      });
      return { success: true, ...result };
    } catch (err: any) {
      console.error('[queueRoutes:hold-and-call-next] Error:', err);
      set.status = 500;
      return { success: false, message: err.message || 'Internal Server Error' };
    }
  }, {
    body: t.Object({
      salonId: t.String(),
      currentTicketId: t.String(),
      stylistId: t.Optional(t.String()),
    })
  })

  // 8.1 Summon Specific Ticket (Front Desk 1-Tap)
  .post('/summon', async ({ body, headers, cookie, set }) => {
    try {
      const authCheck = await requireSalonStaffByTicketId(body.ticketId, headers as any, cookie as any, set);
      if (!authCheck.ok) return authCheck.body;

      const ticket = await queueEngine.summonTicket(body.ticketId, body.stylistId);
      if (!ticket) {
        set.status = 404;
        return { success: false, message: 'Ticket not found' };
      }
      return { success: true, ticket };
    } catch (err: any) {
      console.error('[queueRoutes:summon] Error:', err);
      set.status = 500;
      return { success: false, message: err.message || 'Internal Server Error' };
    }
  }, {
    body: t.Object({
      ticketId: t.String(),
      stylistId: t.Optional(t.String()),
    })
  })

  // 8.2 Cancel / Remove Ticket (Front Desk Manual Removal / Customer Cancellation)
  .post('/cancel', async ({ body, headers, cookie, set }) => {
    try {
      const { ticketId, reason } = body as { ticketId: string; reason?: string };
      const actor = await precheckTicketActor(headers, cookie, set, ticketId);
      if (!actor.ok) return actor.body;

      const existing = await repository.getTicketById(ticketId);
      if (!existing) {
        set.status = 404;
        return { success: false, message: 'Ticket not found' };
      }

      const authCheck = await authorizeTicketSelfOrStaff({
        ticket: existing,
        headers,
        cookie,
        set,
        actionLabel: 'cancel',
        actor,
      });
      if (!authCheck.ok) return authCheck.body;

      if (TERMINAL_QUEUE_STATUSES.includes(existing.status)) {
        set.status = 400;
        return { success: false, message: `Ticket is already ${existing.status.toLowerCase()}` };
      }

      const ticket = await queueEngine.cancelTicket(ticketId, reason, authCheck.isStaffOrOwner);
      return { success: true, ticket: maskMutationTicketResponse(ticket, authCheck.isStaffOrOwner) };
    } catch (err: any) {
      console.error('[queueRoutes:cancel] Error:', err);
      set.status = 400;
      return { success: false, message: err?.message || 'Failed to cancel ticket' };
    }
  }, {
    body: t.Object({
      ticketId: t.String(),
      reason: t.Optional(t.String()),
    })
  })

  // 8.3 Switch Barber Preference Mid-Queue (Strict FIFO Fairness Preserved)
  .post('/switch-preference', async ({ body, headers, cookie, set }) => {
    try {
      const { ticketId, stylistId } = body as { ticketId: string; stylistId: string | null };
      const actor = await precheckTicketActor(headers, cookie, set, ticketId);
      if (!actor.ok) return actor.body;

      const existing = await repository.getTicketById(ticketId);
      if (!existing) {
        set.status = 404;
        return { success: false, message: 'Ticket not found' };
      }

      const authCheck = await authorizeTicketSelfOrStaff({
        ticket: existing,
        headers,
        cookie,
        set,
        actionLabel: 'modify',
        actor,
      });
      if (!authCheck.ok) return authCheck.body;

      const updated = await queueEngine.switchStylistPreference(ticketId, stylistId || null);
      return { success: true, ticket: maskMutationTicketResponse(updated, authCheck.isStaffOrOwner) };
    } catch (err: any) {
      console.error('[queueRoutes:switch-preference] Error:', err);
      set.status = 400;
      return { success: false, message: err.message || 'Failed to update barber preference' };
    }
  }, {
    body: t.Object({
      ticketId: t.String(),
      stylistId: t.Nullable(t.String()),
    })
  })

  // 8.35 1-Tap Chair Handover / Transfer to Another Barber Chair
  .post('/transfer-chair', async ({ body, headers, cookie, set }) => {
    try {
      const authCheck = await requireSalonStaffByTicketId(body.ticketId, headers as any, cookie as any, set);
      if (!authCheck.ok) return authCheck.body;

      const ticket = await queueEngine.transferChair({
        ticketId: body.ticketId,
        targetStylistId: body.targetStylistId,
        reason: body.reason,
      });
      return { success: true, ticket };
    } catch (err: any) {
      console.error('[queueRoutes:transfer-chair] Error:', err);
      set.status = 400;
      return { success: false, message: err.message || 'Failed to transfer chair' };
    }
  }, {
    body: t.Object({
      ticketId: t.String(),
      targetStylistId: t.String(),
      reason: t.Optional(t.String()),
    })
  })

  // 8.4 Pause Spot (Customer steps out for chai/errands or Barber marks away)
  .post('/pause', async ({ body, headers, cookie, set }) => {
    try {
      const { ticketId, reason } = body as { ticketId: string; reason?: string };
      const actor = await precheckTicketActor(headers, cookie, set, ticketId);
      if (!actor.ok) return actor.body;

      const existing = await repository.getTicketById(ticketId);
      if (!existing) {
        set.status = 404;
        return { success: false, message: 'Ticket not found' };
      }

      const authCheck = await authorizeTicketSelfOrStaff({
        ticket: existing,
        headers,
        cookie,
        set,
        actionLabel: 'pause',
        actor,
      });
      if (!authCheck.ok) return authCheck.body;

      const updated = await queueEngine.pauseTicket(ticketId, reason);
      return { success: true, ticket: maskMutationTicketResponse(updated, authCheck.isStaffOrOwner) };
    } catch (err: any) {
      console.error('[queueRoutes:pause] Error:', err);
      set.status = 400;
      return { success: false, message: err.message || 'Failed to pause ticket' };
    }
  }, {
    body: t.Object({
      ticketId: t.String(),
      reason: t.Optional(t.String()),
    })
  })

  // 8.5 Resume Spot (Customer returns from errand / reports back at salon)
  .post('/resume', async ({ body, headers, cookie, set }) => {
    try {
      const { ticketId } = body as { ticketId: string };
      const actor = await precheckTicketActor(headers, cookie, set, ticketId);
      if (!actor.ok) return actor.body;

      const existing = await repository.getTicketById(ticketId);
      if (!existing) {
        set.status = 404;
        return { success: false, message: 'Ticket not found' };
      }

      const authCheck = await authorizeTicketSelfOrStaff({
        ticket: existing,
        headers,
        cookie,
        set,
        actionLabel: 'resume',
        actor,
      });
      if (!authCheck.ok) return authCheck.body;

      const updated = await queueEngine.resumeTicket(ticketId);
      return { success: true, ticket: maskMutationTicketResponse(updated, authCheck.isStaffOrOwner) };
    } catch (err: any) {
      console.error('[queueRoutes:resume] Error:', err);
      set.status = 400;
      return { success: false, message: err.message || 'Failed to resume ticket' };
    }
  }, {
    body: t.Object({
      ticketId: t.String(),
    })
  })

  // 8.6 Mark No-Show (Barber / Staff marks customer absent)
  // 8.7 Update Ticket Services & Add-Ons Mid-Queue (Self-Service Upsell & Recalculation)
  .post('/update-services', async ({ body, headers, cookie, set }) => {
    try {
      const { ticketId, addOnIds, serviceId } = body as { ticketId: string; addOnIds: string[]; serviceId?: string };
      const actor = await precheckTicketActor(headers, cookie, set, ticketId);
      if (!actor.ok) return actor.body;

      const existing = await repository.getTicketById(ticketId);
      if (!existing) {
        set.status = 404;
        return { success: false, message: 'Ticket not found' };
      }

      const authCheck = await authorizeTicketSelfOrStaff({
        ticket: existing,
        headers,
        cookie,
        set,
        actionLabel: 'modify',
        actor,
      });
      if (!authCheck.ok) return authCheck.body;

      const updated = await queueEngine.updateTicketServices(ticketId, {
        addOnIds,
        serviceId,
      });
      return { success: true, ticket: maskMutationTicketResponse(updated, authCheck.isStaffOrOwner) };
    } catch (err: any) {
      console.error('[queueRoutes:update-services] Error:', err);
      set.status = 400;
      return { success: false, message: err.message || 'Failed to update ticket services' };
    }
  }, {
    body: t.Object({
      ticketId: t.String(),
      addOnIds: t.Array(t.String()),
      serviceId: t.Optional(t.String()),
    })
  })

  // 8.7 Update Ticket Grooming Notes & Tags (Barber Chair-side Customization)
  .post('/update-notes', async ({ body, headers, cookie, set }) => {
    try {
      const authCheck = await requireSalonStaffByTicketId(body.ticketId, headers as any, cookie as any, set);
      if (!authCheck.ok) return authCheck.body;

      const updated = await queueEngine.updateTicketNotes(body.ticketId, {
        notes: body.notes,
        groomingTags: body.groomingTags,
      });
      return { success: true, ticket: updated };
    } catch (err: any) {
      console.error('[queueRoutes:update-notes] Error:', err);
      set.status = 400;
      return { success: false, message: err.message || 'Failed to update ticket notes' };
    }
  }, {
    body: t.Object({
      ticketId: t.String(),
      notes: t.Optional(t.Union([t.String(), t.Null()])),
      groomingTags: t.Optional(t.Array(t.String())),
    })
  })

  // 8.6 Mark No-Show (Barber / Staff marks customer absent)
  .post('/no-show', async ({ body, headers, cookie, set }) => {
    try {
      const authCheck = await requireSalonStaffByTicketId(body.ticketId, headers as any, cookie as any, set);
      if (!authCheck.ok) return authCheck.body;

      const updated = await queueEngine.markNoShow(body.ticketId, body.reason);
      return { success: true, ticket: updated };
    } catch (err: any) {
      console.error('[queueRoutes:no-show] Error:', err);
      set.status = 400;
      return { success: false, message: err.message || 'Failed to mark ticket as no-show' };
    }
  }, {
    body: t.Object({
      ticketId: t.String(),
      reason: t.Optional(t.String()),
    })
  })

  // 9. Inspect WhatsApp Notifications Simulator
  .get('/notifications', async ({ query, headers, cookie, set }) => {
    const guard = await requireAuthRole(headers as any, cookie as any, set, STATION_STAFF_ROLES);
    if (!guard.ok) return guard.body;

    const auth = guard.user;
    const requestedSalonId = typeof query?.salonId === 'string' ? query.salonId.trim() : '';

    if (requestedSalonId) {
      const salon =
        (await repository.getSalonById(requestedSalonId).catch(() => null)) ||
        (await repository.getSalonBySlug(requestedSalonId).catch(() => null));
      const targetSalonId = salon?.id || requestedSalonId;
      if (!isAuthorizedSalonStaff(auth, targetSalonId, salon)) {
        set.status = 403;
        return { success: false, message: 'Forbidden: Cross-tenant access denied' };
      }
      return notificationService.getRecentNotifications(targetSalonId);
    }

    if (auth.role === 'SUPER_ADMIN') {
      return notificationService.getRecentNotifications(undefined);
    }

    const allSalons = await repository.getAllSalons();
    const authorizedIds = new Set(
      allSalons
        .filter((s) => isAuthorizedSalonStaff(auth, s.id, s))
        .map((s) => s.id)
    );
    if (auth.salonId) authorizedIds.add(auth.salonId);
    if (authorizedIds.size === 0) return [];
    return notificationService
      .getRecentNotifications(undefined)
      .filter((n) => authorizedIds.has(n.salonId));
  })

  // 10. Get Customer Tickets, Active Waiting Ticket & Visit History (/me portal)
  .get('/customer/:phone', async ({ params, headers, cookie, set }) => {
    const clientIp = rateLimiter.getClientIp(headers);
    const attempt = rateLimiter.checkLimit(`queue:customer:${clientIp}`, 60, 60);
    if (!attempt.allowed) {
      set.status = 429;
      set.headers['Retry-After'] = String(attempt.retryAfter || 60);
      return { success: false, message: `Too many requests. Please wait ${attempt.retryAfter} seconds.` };
    }

    const auth = await resolveOptionalAuth(headers, cookie);
    let walkinPayload: WalkinTokenPayload | null = null;
    if (!auth) {
      const rawWalkin = extractWalkinToken(headers);
      if (!rawWalkin) {
        set.status = 401;
        return { success: false, message: 'Authentication required' };
      }
      const verified = verifyWalkinToken(rawWalkin);
      if (!verified.valid) {
        set.status = 401;
        return { success: false, message: 'Authentication required' };
      }
      walkinPayload = verified.payload;
    }

    const rawPhone = decodeURIComponent(params.phone || '').trim();
    const cleanDigits = rawPhone.replace(/[^0-9]/g, '');

    if (!cleanDigits || cleanDigits.length < 4) {
      set.status = 400;
      return { success: false, message: 'Valid phone number with at least 4 digits required' };
    }

    if (auth && auth.role === 'CUSTOMER') {
      const userDigits = (auth.phone || '').replace(/[^0-9]/g, '');
      const queryDigits = cleanDigits;
      const matches =
        (userDigits && (userDigits.endsWith(queryDigits.slice(-10)) || queryDigits.endsWith(userDigits.slice(-10)))) ||
        auth.username === rawPhone;
      if (!matches) {
        set.status = 403;
        return { success: false, message: 'Forbidden: Customers cannot access ticket records belonging to other customers' };
      }
    } else if (auth && auth.role !== 'SUPER_ADMIN' && !['STAFF', 'SALON_OWNER', 'BRANCH_MANAGER'].includes(auth.role)) {
      set.status = 403;
      return { success: false, message: 'Forbidden: Insufficient privileges' };
    } else if (walkinPayload) {
      const tokenLast10 = extractPhoneLast10(walkinPayload.phone);
      const queryLast10 = cleanDigits.length >= 10 ? cleanDigits.slice(-10) : '';
      if (!tokenLast10 || !queryLast10 || tokenLast10 !== queryLast10) {
        set.status = 403;
        return { success: false, message: 'Forbidden: Walk-in token does not match this phone number' };
      }
    }

    const rawTickets = await repository.getTicketsByCustomer(rawPhone);
    const allSalons = await repository.getAllSalons();
    const isScopedSalonRole = Boolean(auth && ['STAFF', 'SALON_OWNER', 'BRANCH_MANAGER'].includes(auth.role));

    // Cross-tenant isolation: staff/owners/branch-managers only see tickets belonging to their authorized salons;
    // walk-in tokens only see tickets belonging to the issuing salon
    const visibleTickets = isScopedSalonRole
      ? rawTickets.filter((t) => {
          const salon = allSalons.find((s) => s.id === t.salonId);
          return isAuthorizedSalonStaff(auth, t.salonId, salon);
        })
      : walkinPayload
        ? rawTickets.filter((t) => t.salonId === walkinPayload!.salonId)
        : rawTickets;

    // Map tickets with salon details, stylist names, and caller-scoped PII redaction
    const enrichedTickets = visibleTickets.map((t) => {
      const salon = allSalons.find((s) => s.id === t.salonId);
      const stylist = salon?.stylists.find((st) => st.id === t.stylistId);
      const isMine = walkinPayload ? t.id === walkinPayload.ticketId : isCallerTicketOwner(auth, t);
      const canViewPii = canCallerViewTicketPii(auth, t, salon);
      return {
        ...sanitizeTicketForCaller(t, canViewPii, isMine),
        salonName: salon?.name || 'Engine Que Salon',
        salonSlug: salon?.slug || 'salon',
        salonTimezone: repository.resolveSalonExpiryPolicy(salon).timezone,
        stylistName: stylist?.name || 'Master Barber',
      };
    });

    let activeTicketsList = enrichedTickets.filter((t) =>
      ACTIVE_QUEUE_STATUSES.includes(t.status)
    );

    const salonQueues = new Map<string, any[]>();
    activeTicketsList = await Promise.all(
      activeTicketsList.map(async (item) => {
        if (!salonQueues.has(item.salonId)) {
          const activeSalonTickets = await repository.getActiveTickets(item.salonId, { skipExpiry: true });
          salonQueues.set(item.salonId, activeSalonTickets);
        }
        const activeSalonTickets = salonQueues.get(item.salonId) || [];
        const waitingList = activeSalonTickets.filter((t) =>
          ['WAITING', 'SUMMONED', 'SOFT_BUMPED', 'PAUSED'].includes(t.status)
        );
        const idx = waitingList.findIndex((t) => t.id === item.id);
        return {
          ...item,
          positionInQueue: idx >= 0 ? idx + 1 : item.positionInQueue,
        };
      })
    );

    const active = activeTicketsList[0] || null;
    const history = enrichedTickets.filter((t) =>
      TERMINAL_QUEUE_STATUSES.includes(t.status)
    );

    const completed = enrichedTickets.filter((t) => t.status === 'COMPLETED');
    const totalSpent = completed.reduce((sum, t) => sum + (t.paymentAmount || t.totalPrice || 0), 0);
    const canViewPhoneSummary = Boolean(
      auth &&
        (auth.role === 'SUPER_ADMIN' ||
          auth.role === 'CUSTOMER' ||
          (isScopedSalonRole && enrichedTickets.length > 0))
    );

    return {
      success: true,
      phone: canViewPhoneSummary ? rawPhone : maskPhoneNumber(rawPhone),
      activeTicket: active,
      activeTickets: activeTicketsList,
      history,
      totalVisits: completed.length,
      stampsCount: completed.length % 6,
      totalSpent,
    };
  })

  // 14. Staff/Owner "Do Not Expire" Toggle (PATCH /api/queue/ticket/:ticketId/do-not-expire)
  .patch('/ticket/:ticketId/do-not-expire', async ({ params, body, headers, cookie, set }) => {
    return await handleDoNotExpireOverride({
      ticketId: params.ticketId,
      doNotExpire: body.doNotExpire,
      reason: body.reason,
      headers,
      cookie,
      set,
    });
  }, {
    body: t.Object({
      doNotExpire: t.Boolean(),
      reason: t.Optional(t.String({ maxLength: 240 })),
    }),
  })

  // 14b. Alias POST /api/queue/do-not-expire
  .post('/do-not-expire', async ({ body, headers, cookie, set }) => {
    return await handleDoNotExpireOverride({
      ticketId: body.ticketId,
      doNotExpire: body.doNotExpire,
      reason: body.reason,
      headers,
      cookie,
      set,
    });
  }, {
    body: t.Object({
      ticketId: t.String({ minLength: 1, maxLength: 64 }),
      doNotExpire: t.Boolean(),
      reason: t.Optional(t.String({ maxLength: 240 })),
    }),
  });

