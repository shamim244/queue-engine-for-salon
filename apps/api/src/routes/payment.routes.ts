import { Elysia, t } from 'elysia';
import { paymentService } from '../payment/payment.service';
import { paymentRepo } from '../db/repositories/payment.repo';
import { organizationRepo } from '../db/repositories/organization.repo';
import { requireAuthRole } from '../security/route-auth';
import type { PaymentGatewaySettings, PaymentOrder } from '../engine/types';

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

  // 2. Create Payment Order
  .post(
    '/create-order',
    async ({ body, set }) => {
      try {
        const order = await paymentService.createPaymentOrder(body as any);
        set.status = 201;
        return {
          success: true,
          order,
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
    async ({ body, set }) => {
      try {
        const result = await paymentService.submitManualPayment(body as any);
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
        provider: t.Union([t.Literal('UPI_QR'), t.Literal('CASH')]),
        utrNumber: t.Optional(t.String()),
        notes: t.Optional(t.String()),
      }),
    }
  )

  // 4. Verify Payment (Automated / Sandbox)
  .post(
    '/verify',
    async ({ body, set }) => {
      try {
        const result = await paymentService.verifyPayment(body as any);
        if (!result.success) {
          set.status = 400;
        }
        return {
          success: result.success,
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
