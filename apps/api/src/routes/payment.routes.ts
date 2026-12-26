import { Elysia, t } from 'elysia';
import { paymentService, PaymentError } from '../payment/payment.service';
import { paymentRepo } from '../db/repositories/payment.repo';
import { organizationRepo } from '../db/repositories/organization.repo';
import { salonRepo } from '../db/repositories/salon.repo';
import { authService, type AuthenticatedUser } from '../auth/auth-service';
import { extractSessionToken, isAuthorizedSalonStaff, requireAuthRole } from '../security/route-auth';
import { extractWalkinToken, verifyWalkinToken } from '../security/walkin-token';
import { rateLimiter } from '../security/rate-limiter';
import type { PaymentGatewaySettings, PaymentOrder } from '../engine/types';

const CREATE_ORDER_MAX_PER_HOUR = 20;
const CREATE_ORDER_WINDOW_SECONDS = 3600;

async function resolveSessionUser(
  headers: Record<string, string | undefined>,
  cookie?: Record<string, { value?: unknown }>
): Promise<AuthenticatedUser | null> {
  const token = extractSessionToken(headers, cookie);
  if (!token) return null;
  return authService.validateSession(token);
}

async function isOrgMember(user: AuthenticatedUser, organizationId: string): Promise<boolean> {
  if (user.role === 'SUPER_ADMIN') return true;
  if (user.organizationId && user.organizationId === organizationId) return true;
  if (Array.isArray(user.branches) && user.branches.some((b) => b.organizationId === organizationId)) {
    return true;
  }
  const org = await organizationRepo.getOrganizationById(organizationId);
  return Boolean(org && (org.ownerUserId === user.id || (org as any).ownerId === user.id));
}

async function authorizeOrderMutation(
  order: PaymentOrder,
  headers: Record<string, string | undefined>,
  cookie: Record<string, { value?: unknown }> | undefined,
  set: { status?: number | string }
): Promise<{ ok: true } | { ok: false; body: { success: false; message: string } }> {
  const user = await resolveSessionUser(headers, cookie);
  if (user) {
    if (user.role === 'SUPER_ADMIN') return { ok: true };
    if (order.organizationId && (await isOrgMember(user, order.organizationId))) return { ok: true };
    if (order.salonId) {
      const salon = await salonRepo.getSalonById(order.salonId);
      if (isAuthorizedSalonStaff(user, order.salonId, salon)) return { ok: true };
    }
    if (order.customerId && user.id === order.customerId) return { ok: true };
    set.status = 403;
    return { ok: false, body: { success: false, message: 'Forbidden: Order access denied' } };
  }

  if (order.targetType === 'QUEUE_TICKET') {
    const rawWalkin = extractWalkinToken(headers);
    const walkin = rawWalkin ? verifyWalkinToken(rawWalkin) : null;
    if (!walkin || !walkin.valid) {
      set.status = 401;
      return { ok: false, body: { success: false, message: 'Authentication required' } };
    }
    if (
      walkin.payload.ticketId !== order.targetId ||
      (order.salonId && walkin.payload.salonId !== order.salonId)
    ) {
      set.status = 403;
      return { ok: false, body: { success: false, message: 'Forbidden: Walk-in token does not match order' } };
    }
    return { ok: true };
  }

  set.status = 401;
  return { ok: false, body: { success: false, message: 'Authentication required' } };
}

function handlePaymentError(err: any, set: { status?: number | string }) {
  set.status = err instanceof PaymentError ? err.statusCode : 400;
  return {
    success: false,
    message: err.message,
  };
}

function sanitizeGatewayConfig(settings: PaymentGatewaySettings) {
  const { razorpayKeySecret, ...safe } = settings;
  const secret = typeof razorpayKeySecret === 'string' ? razorpayKeySecret : '';
  return {
    ...safe,
    hasRazorpayKeySecret: secret.length > 0,
    razorpayKeySecretMasked:
      secret.length > 4 ? `****${secret.slice(-4)}` : secret.length > 0 ? '****' : null,
  };
}

async function enrichOrdersWithOrgNames(orders: PaymentOrder[], fallbackName: string) {
  const orgIds = Array.from(
    new Set(orders.map((o) => o.organizationId).filter(Boolean) as string[])
  );
  const orgEntries = await Promise.all(
    orgIds.map(async (id) => [id, await organizationRepo.getOrganizationById(id)] as const)
  );
  const orgMap = new Map(orgEntries);
  return orders.map((o) => ({
    ...o,
    organizationName: (o.organizationId && orgMap.get(o.organizationId)?.name) || fallbackName,
  }));
}

export const paymentRoutes = new Elysia({ prefix: '/api/payments' })
  .onBeforeHandle(async ({ request, headers, cookie, set }) => {
    const pathname = new URL(request.url, 'http://localhost').pathname;
    if (pathname.startsWith('/api/payments/admin/')) {
      const auth = await requireAuthRole(headers as any, cookie as any, set, ['SUPER_ADMIN']);
      if (!auth.ok) return auth.body;
    }
  })
  // 1. Get Public Gateway Config
  .get('/config', async () => {
    const settings = await paymentRepo.getGatewaySettings();
    return {
      success: true,
      config: {
        upiManualEnabled: settings.upiManualEnabled,
        upiVpa: settings.upiVpa,
        upiMerchantName: settings.upiMerchantName,
        cashEnabled: settings.cashEnabled,
        cashInstructions: settings.cashInstructions,
        razorpayEnabled: settings.razorpayEnabled,
        razorpayKeyId: settings.razorpayKeyId || '',
      },
    };
  })

  // 2. Create Payment Order (authenticated tenant-scoped, or signed walk-in token for QUEUE_TICKET)
  .post(
    '/create-order',
    async ({ body, headers, cookie, set }) => {
      const clientIp = rateLimiter.getClientIp(headers as Record<string, string | undefined>);
      const ipLimit = rateLimiter.checkLimit(
        `payment:create:ip:${clientIp}`,
        CREATE_ORDER_MAX_PER_HOUR,
        CREATE_ORDER_WINDOW_SECONDS
      );
      if (!ipLimit.allowed) {
        set.status = 429;
        set.headers['Retry-After'] = String(ipLimit.retryAfter || CREATE_ORDER_WINDOW_SECONDS);
        return {
          success: false,
          message: `Too many payment order requests. Retry after ${ipLimit.retryAfter || CREATE_ORDER_WINDOW_SECONDS}s.`,
        };
      }

      const hdrs = headers as Record<string, string | undefined>;
      const user = await resolveSessionUser(hdrs, cookie as any);
      let resolvedOrgId: string | null = null;
      let resolvedSalonId: string | null = null;
      let resolvedCustomerId: string | null = null;

      if (body.targetType === 'SUBSCRIPTION' || body.targetType === 'WALLET_TOPUP') {
        if (!user) {
          set.status = 401;
          return { success: false, message: 'Authentication required' };
        }
        if (body.organizationId) {
          if (!(await isOrgMember(user, body.organizationId))) {
            set.status = 403;
            return { success: false, message: 'Forbidden: Cross-organization order creation denied' };
          }
          resolvedOrgId = body.organizationId;
        } else {
          resolvedOrgId = user.organizationId || null;
        }

        if (body.salonId) {
          const salon = await salonRepo.getSalonById(body.salonId);
          if (!isAuthorizedSalonStaff(user, body.salonId, salon)) {
            set.status = 403;
            return { success: false, message: 'Forbidden: Cross-salon order creation denied' };
          }
          if (
            resolvedOrgId &&
            salon?.organizationId &&
            salon.organizationId !== resolvedOrgId &&
            user.role !== 'SUPER_ADMIN'
          ) {
            set.status = 403;
            return { success: false, message: 'Forbidden: Salon does not belong to target organization' };
          }
          resolvedSalonId = body.salonId;
          if (!resolvedOrgId && salon?.organizationId) {
            resolvedOrgId = salon.organizationId;
          }
        }
        resolvedCustomerId = user.role === 'CUSTOMER' ? user.id : body.customerId || null;
      } else {
        // QUEUE_TICKET order: session user or signed walk-in token matching ticket & salon
        if (user) {
          if (body.salonId) {
            const salon = await salonRepo.getSalonById(body.salonId);
            resolvedSalonId = body.salonId;
            resolvedOrgId = salon?.organizationId || null;
          }
          if (body.organizationId) {
            if (!(await isOrgMember(user, body.organizationId))) {
              set.status = 403;
              return { success: false, message: 'Forbidden: Cross-organization order creation denied' };
            }
            resolvedOrgId = body.organizationId;
          }
          resolvedCustomerId = user.role === 'CUSTOMER' ? user.id : body.customerId || null;
        } else {
          const rawWalkin = extractWalkinToken(hdrs);
          const walkin = rawWalkin ? verifyWalkinToken(rawWalkin) : null;
          if (!walkin || !walkin.valid) {
            set.status = 401;
            return { success: false, message: 'Authentication required' };
          }
          if (
            walkin.payload.ticketId !== body.targetId ||
            (body.salonId && walkin.payload.salonId !== body.salonId)
          ) {
            set.status = 403;
            return { success: false, message: 'Forbidden: Walk-in token does not match ticket or salon' };
          }
          resolvedSalonId = walkin.payload.salonId;
          const salon = await salonRepo.getSalonById(resolvedSalonId);
          resolvedOrgId = salon?.organizationId || null;
        }
      }

      if (resolvedOrgId) {
        const orgLimit = rateLimiter.checkLimit(
          `payment:create:org:${resolvedOrgId}`,
          CREATE_ORDER_MAX_PER_HOUR,
          CREATE_ORDER_WINDOW_SECONDS
        );
        if (!orgLimit.allowed) {
          set.status = 429;
          set.headers['Retry-After'] = String(orgLimit.retryAfter || CREATE_ORDER_WINDOW_SECONDS);
          return {
            success: false,
            message: `Too many payment orders for this organization. Retry after ${orgLimit.retryAfter || CREATE_ORDER_WINDOW_SECONDS}s.`,
          };
        }
      }

      try {
        const order = await paymentService.createPaymentOrder({
          ...(body as any),
          organizationId: resolvedOrgId,
          salonId: resolvedSalonId,
          customerId: resolvedCustomerId,
        });
        set.status = 201;
        return {
          success: true,
          order,
        };
      } catch (err: any) {
        return handlePaymentError(err, set);
      }
    },
    {
      body: t.Object({
        targetType: t.Union([
          t.Literal('SUBSCRIPTION'),
          t.Literal('QUEUE_TICKET'),
          t.Literal('WALLET_TOPUP'),
        ]),
        targetId: t.String(),
        amount: t.Number({ minimum: 0 }),
        provider: t.Union([
          t.Literal('UPI_QR'),
          t.Literal('CASH'),
          t.Literal('RAZORPAY'),
          t.Literal('WALLET'),
        ]),
        currency: t.Optional(t.String()),
        organizationId: t.Optional(t.Union([t.String(), t.Null()])),
        salonId: t.Optional(t.Union([t.String(), t.Null()])),
        customerId: t.Optional(t.Union([t.String(), t.Null()])),
        metadata: t.Optional(t.Any()),
      }),
    }
  )

  // 3. Submit Manual Payment (UTR / Cash Request)
  .post(
    '/submit-manual',
    async ({ body, headers, cookie, set }) => {
      try {
        const existing = await paymentRepo.getOrderById(body.orderId);
        if (!existing) {
          set.status = 404;
          return { success: false, message: `Payment order not found: ${body.orderId}` };
        }
        const authCheck = await authorizeOrderMutation(existing, headers as any, cookie as any, set);
        if (!authCheck.ok) return authCheck.body;

        const result = await paymentService.submitManualPayment(body as any);
        return {
          success: true,
          ...result,
        };
      } catch (err: any) {
        return handlePaymentError(err, set);
      }
    },
    {
      body: t.Object({
        orderId: t.String(),
        provider: t.Union([t.Literal('UPI_QR'), t.Literal('CASH')]),
        utrNumber: t.Optional(t.String()),
        notes: t.Optional(t.String()),
      }),
    }
  )

  // 4. Verify Payment (queues manual UPI/Cash/Wallet as PENDING_APPROVAL; Razorpay requires valid HMAC signature)
  .post(
    '/verify',
    async ({ body, headers, cookie, set }) => {
      try {
        const existing = await paymentRepo.getOrderById(body.orderId);
        if (!existing) {
          set.status = 404;
          return { success: false, message: `Payment order not found: ${body.orderId}` };
        }
        const isRazorpaySignedCallback =
          existing.provider === 'RAZORPAY' && Boolean(body.razorpaySignature?.trim());
        if (!isRazorpaySignedCallback) {
          const authCheck = await authorizeOrderMutation(existing, headers as any, cookie as any, set);
          if (!authCheck.ok) return authCheck.body;
        }

        const result = await paymentService.submitVerificationForReview(body as any);
        if (!result.success) {
          set.status = 400;
        }
        return {
          ...result,
        };
      } catch (err: any) {
        return handlePaymentError(err, set);
      }
    },
    {
      body: t.Object({
        orderId: t.String(),
        provider: t.Union([
          t.Literal('UPI_QR'),
          t.Literal('CASH'),
          t.Literal('RAZORPAY'),
          t.Literal('WALLET'),
        ]),
        transactionRef: t.Optional(t.Union([t.String(), t.Null()])),
        razorpayPaymentId: t.Optional(t.Union([t.String(), t.Null()])),
        razorpaySignature: t.Optional(t.Union([t.String(), t.Null()])),
        notes: t.Optional(t.Union([t.String(), t.Null()])),
      }),
    }
  )

  // 5. Admin: Get Gateway Settings
  .get('/admin/config', async () => {
    const config = await paymentRepo.getGatewaySettings();
    return {
      success: true,
      config: sanitizeGatewayConfig(config),
    };
  })

  // 6. Admin: Update Gateway Settings
  .put(
    '/admin/config',
    async ({ body, set }) => {
      try {
        const updated = await paymentRepo.updateGatewaySettings(body as any);
        return {
          success: true,
          config: sanitizeGatewayConfig(updated),
          message: 'Payment gateway configuration updated successfully.',
        };
      } catch (err: any) {
        set.status = 500;
        return {
          success: false,
          message: err.message,
        };
      }
    },
    {
      body: t.Object({
        upiManualEnabled: t.Optional(t.Boolean()),
        upiVpa: t.Optional(t.String()),
        upiMerchantName: t.Optional(t.String()),
        cashEnabled: t.Optional(t.Boolean()),
        cashInstructions: t.Optional(t.String()),
        razorpayEnabled: t.Optional(t.Boolean()),
        razorpayKeyId: t.Optional(t.Union([t.String(), t.Null()])),
        razorpayKeySecret: t.Optional(t.Union([t.String(), t.Null()])),
      }),
    }
  )

  // 7. Admin: Get Pending Approval Orders
  .get('/admin/pending', async () => {
    const orders = await paymentRepo.getPendingApprovalOrders();
    const enriched = await enrichOrdersWithOrgNames(orders, 'Unknown Salon');
    return {
      success: true,
      orders: enriched,
    };
  })

  // 7b. Admin: Get All Transactions / Orders Ledger
  .get(
    '/admin/transactions',
    async ({ query }) => {
      const orders = await paymentRepo.getAllOrders({
        status: query.status,
        provider: query.provider,
        limit: query.limit ? Number(query.limit) : 100,
      });
      const enriched = await enrichOrdersWithOrgNames(orders, 'Direct Consumer / Global');
      return {
        success: true,
        orders: enriched,
      };
    },
    {
      query: t.Object({
        status: t.Optional(t.String()),
        provider: t.Optional(t.String()),
        limit: t.Optional(t.String()),
      }),
    }
  )

  // 7c. Get Orders by Organization or Salon (strictly authenticated & tenant-scoped)
  .get(
    '/orders',
    async ({ query, headers, cookie, set }) => {
      const auth = await requireAuthRole(headers as any, cookie as any, set, [
        'SUPER_ADMIN',
        'SALON_OWNER',
        'BRANCH_MANAGER',
      ]);
      if (!auth.ok) return auth.body;

      let organizationId = query.organizationId;
      if (auth.user.role !== 'SUPER_ADMIN') {
        if (!auth.user.organizationId) {
          set.status = 403;
          return { success: false, message: 'Forbidden: No organization scope assigned' };
        }
        if (organizationId && organizationId !== auth.user.organizationId) {
          set.status = 403;
          return { success: false, message: 'Forbidden: Cross-tenant order access denied' };
        }
        organizationId = auth.user.organizationId;
      }

      const orders = await paymentRepo.getAllOrders({
        status: query.status,
        provider: query.provider,
        organizationId,
        limit: query.limit ? Number(query.limit) : 50,
      });
      return {
        success: true,
        orders,
      };
    },
    {
      query: t.Object({
        organizationId: t.Optional(t.String()),
        salonId: t.Optional(t.String()),
        status: t.Optional(t.String()),
        provider: t.Optional(t.String()),
        limit: t.Optional(t.String()),
      }),
    }
  )

  // 8. Admin: Approve Pending Order
  .post(
    '/admin/approve',
    async ({ body, set }) => {
      try {
        const result = await paymentService.approvePaymentOrder(body as any);
        return {
          success: true,
          ...result,
        };
      } catch (err: any) {
        set.status = 400;
        return {
          success: false,
          message: err.message,
        };
      }
    },
    {
      body: t.Object({
        orderId: t.String(),
        adminId: t.Optional(t.String()),
      }),
    }
  )

  // 9. Admin: Reject Pending Order
  .post(
    '/admin/reject',
    async ({ body, set }) => {
      try {
        const result = await paymentService.rejectPaymentOrder(body as any);
        return {
          success: true,
          ...result,
        };
      } catch (err: any) {
        set.status = 400;
        return {
          success: false,
          message: err.message,
        };
      }
    },
    {
      body: t.Object({
        orderId: t.String(),
        reason: t.String({ minLength: 1 }),
        adminId: t.Optional(t.String()),
      }),
    }
  )

  // 10. Get Active Subscription for Organization (authenticated & tenant-scoped)
  .get(
    '/subscriptions/:orgId',
    async ({ params, headers, cookie, set }) => {
      const auth = await requireAuthRole(headers as any, cookie as any, set, [
        'SUPER_ADMIN',
        'SALON_OWNER',
        'BRANCH_MANAGER',
      ]);
      if (!auth.ok) return auth.body;
      if (auth.user.role !== 'SUPER_ADMIN' && auth.user.organizationId !== params.orgId) {
        set.status = 403;
        return { success: false, message: 'Forbidden: Cross-tenant subscription access denied' };
      }
      try {
        const subscription = await paymentRepo.getActiveSubscriptionByOrgId(params.orgId);
        return {
          success: true,
          subscription,
        };
      } catch (err: any) {
        set.status = 500;
        return {
          success: false,
          message: err.message,
        };
      }
    },
    {
      params: t.Object({
        orgId: t.String(),
      }),
    }
  )

  // 11. Get Payment Order by ID (authenticated & owner/tenant-scoped)
  .get(
    '/:id',
    async ({ params, headers, cookie, set }) => {
      const auth = await requireAuthRole(headers as any, cookie as any, set, [
        'SUPER_ADMIN',
        'SALON_OWNER',
        'BRANCH_MANAGER',
        'CUSTOMER',
      ]);
      if (!auth.ok) return auth.body;
      try {
        const order = await paymentRepo.getOrderById(params.id);
        if (!order) {
          set.status = 404;
          return {
            success: false,
            message: `Payment order not found: ${params.id}`,
          };
        }
        const isOwner =
          auth.user.role === 'SUPER_ADMIN' ||
          (order.organizationId && auth.user.organizationId === order.organizationId) ||
          (order.salonId && auth.user.salonId === order.salonId) ||
          (order.customerId && auth.user.id === order.customerId);
        if (!isOwner) {
          set.status = 403;
          return { success: false, message: 'Forbidden: Order access denied' };
        }
        return {
          success: true,
          order,
        };
      } catch (err: any) {
        set.status = 500;
        return {
          success: false,
          message: err.message,
        };
      }
    },
    {
      params: t.Object({
        id: t.String(),
      }),
    }
  );
