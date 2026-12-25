import { Elysia, t } from 'elysia';
import { walletService } from '../wallet/wallet.service';
import { requireAuthRole, isAuthorizedSalonStaff } from '../security/route-auth';
import { repository } from '../db/repository';
import type { AuthenticatedUser } from '../auth/auth-service';

function normalizeLast10(raw?: string | null): string {
  return String(raw || '').replace(/\D/g, '').slice(-10);
}

async function authorizeWalletRead(
  user: AuthenticatedUser,
  query: { walletType: string; identifier: string; salonId?: string | null },
  set: { status?: number | string }
): Promise<{ ok: true } | { ok: false; body: { success: false; message: string } }> {
  if (user.role === 'SUPER_ADMIN') return { ok: true };

  if (user.role === 'CUSTOMER') {
    const userPhone = normalizeLast10(user.phone);
    const requestedPhone = normalizeLast10(query.identifier);
    if (query.walletType !== 'CONSUMER' || userPhone.length < 10 || userPhone !== requestedPhone) {
      set.status = 403;
      return { ok: false, body: { success: false, message: 'Forbidden: Cross-account wallet access denied' } };
    }
    return { ok: true };
  }

  if (query.walletType === 'OWNER') {
    const allowedIds = new Set<string>(
      [
        user.organizationId || user.organization?.id,
        user.salonId || user.salon?.id,
        ...(Array.isArray(user.branches) ? user.branches.map((b) => b.id) : []),
      ].filter(Boolean) as string[]
    );
    if (!allowedIds.has(query.identifier.trim())) {
      set.status = 403;
      return { ok: false, body: { success: false, message: 'Forbidden: Cross-tenant wallet access denied' } };
    }
    return { ok: true };
  }

  if (query.walletType === 'CONSUMER' && query.salonId) {
    const salon =
      (await repository.getSalonBySlug(query.salonId)) ||
      (await repository.getAllSalons()).find((s) => s.id === query.salonId || s.slug === query.salonId);
    if (salon && isAuthorizedSalonStaff(user, salon.id, salon)) {
      return { ok: true };
    }
  }

  set.status = 403;
  return { ok: false, body: { success: false, message: 'Forbidden: Cross-tenant wallet access denied' } };
}

export const walletRoutes = new Elysia({ prefix: '/api/wallets' })
  // 1. Get Wallet Balance
  .get(
    '/balance',
    async ({ query, headers, cookie, set }) => {
      const auth = await requireAuthRole(headers as any, cookie as any, set, [
        'CUSTOMER',
        'SALON_OWNER',
        'BRANCH_MANAGER',
        'SUPER_ADMIN',
      ]);
      if (!auth.ok) return auth.body;

      const access = await authorizeWalletRead(auth.user, query, set);
      if (!access.ok) return access.body;

      try {
        const result = await walletService.getBalance(
          query.walletType as any,
          query.identifier,
          query.salonId
        );
        return {
          success: true,
          ...result,
        };
      } catch (err: any) {
        set.status = 400;
        return {
          success: false,
          message: err.message || 'Failed to retrieve wallet balance.',
        };
      }
    },
    {
      query: t.Object({
        walletType: t.Union([t.Literal('OWNER'), t.Literal('CONSUMER')]),
        identifier: t.String({ minLength: 1 }),
        salonId: t.Optional(t.Union([t.String(), t.Null()])),
      }),
    }
  )

  // 2. Get Passbook Transactions
  .get(
    '/passbook',
    async ({ query, headers, cookie, set }) => {
      const auth = await requireAuthRole(headers as any, cookie as any, set, [
        'CUSTOMER',
        'SALON_OWNER',
        'BRANCH_MANAGER',
        'SUPER_ADMIN',
      ]);
      if (!auth.ok) return auth.body;

      const access = await authorizeWalletRead(auth.user, query, set);
      if (!access.ok) return access.body;

      try {
        const limit = query.limit ? Number(query.limit) : 50;
        const transactions = await walletService.getPassbook(
          query.walletType as any,
          query.identifier,
          query.salonId,
          limit
        );
        return {
          success: true,
          transactions,
        };
      } catch (err: any) {
        set.status = 400;
        return {
          success: false,
          message: err.message || 'Failed to retrieve passbook history.',
          transactions: [],
        };
      }
    },
    {
      query: t.Object({
        walletType: t.Union([t.Literal('OWNER'), t.Literal('CONSUMER')]),
        identifier: t.String({ minLength: 1 }),
        salonId: t.Optional(t.Union([t.String(), t.Null()])),
        limit: t.Optional(t.String()),
      }),
    }
  )

  // 3. Admin Top-up / Promotional Credit
  .post(
    '/credit',
    async ({ body, headers, cookie, set }) => {
      const auth = await requireAuthRole(headers as any, cookie as any, set, ['SUPER_ADMIN']);
      if (!auth.ok) return auth.body;

      try {
        const result = await walletService.creditBonus({
          walletType: body.walletType as any,
          identifier: body.identifier,
          salonId: body.salonId,
          amount: Number(body.amount),
          reason: body.reason,
          referenceId: body.referenceId,
        });
        return {
          success: true,
          ...result,
        };
      } catch (err: any) {
        set.status = 400;
        return {
          success: false,
          message: err.message || 'Failed to credit wallet.',
        };
      }
    },
    {
      body: t.Object({
        walletType: t.Union([t.Literal('OWNER'), t.Literal('CONSUMER')]),
        identifier: t.String({ minLength: 1 }),
        salonId: t.Optional(t.Union([t.String(), t.Null()])),
        amount: t.Number({ minimum: 1 }),
        reason: t.String({ minLength: 1 }),
        referenceId: t.Optional(t.Union([t.String(), t.Null()])),
      }),
    }
  );
