import { Elysia, t } from 'elysia';
import { loyaltyService } from '../loyalty/loyalty.service';
import { loyaltyRepo, canonicalizeLoyaltyPhone } from '../db/repositories/loyalty.repo';
import { salonRepo } from '../db/repositories/salon.repo';
import { authService, type AuthenticatedUser } from '../auth/auth-service';
import { extractSessionToken, requireAuthRole, isAuthorizedSalonStaff } from '../security/route-auth';
import { extractWalkinToken, verifyWalkinToken, type WalkinTokenPayload } from '../security/walkin-token';
import { parseAndValidateMobile } from '../security/phone-validator';
import { rateLimiter } from '../security/rate-limiter';

const LOYALTY_READ_LIMIT = 60;
const LOYALTY_WRITE_LIMIT = 60;
const LOYALTY_WINDOW_SECONDS = 60;

type LoyaltyCaller =
  | { kind: 'session'; user: AuthenticatedUser }
  | { kind: 'walkin'; payload: WalkinTokenPayload };

function maskPhoneNumber(phone?: string | null): string {
  if (!phone || typeof phone !== 'string') return '';
  const trimmed = phone.replace(/\s+/g, '');
  if (!trimmed) return '';
  if (trimmed.length <= 5) return '***';
  return `${trimmed.slice(0, 5)} *** ${trimmed.slice(-2)}`;
}

function sanitizeProfileText(value: string | undefined, maxLength: number): string | undefined {
  if (value === undefined) return undefined;
  return value
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
    .replace(/<[^>]*>/g, '')
    .replace(/[<>]/g, '')
    .trim()
    .slice(0, maxLength);
}

function enforceRateLimit(
  headers: Record<string, string | undefined>,
  set: { status?: number | string; headers: Record<string, string | number> },
  bucket: string,
  maxAttempts: number
): { ok: true } | { ok: false; body: { success: false; message: string } } {
  const ip = rateLimiter.getClientIp(headers);
  const rl = rateLimiter.checkLimit(`loyalty:${bucket}:${ip}`, maxAttempts, LOYALTY_WINDOW_SECONDS);
  if (!rl.allowed) {
    const retryAfter = rl.retryAfter || LOYALTY_WINDOW_SECONDS;
    set.status = 429;
    set.headers['Retry-After'] = String(retryAfter);
    return {
      ok: false,
      body: {
        success: false,
        message: `Too many requests. Please retry in ${retryAfter} seconds.`,
      },
    };
  }
  return { ok: true };
}

function canonicalizePhoneOrFail(
  raw: string,
  set: { status?: number | string },
  location: 'query' | 'body'
): { ok: true; e164: string; last10: string } | { ok: false; body: any } {
  const res = parseAndValidateMobile(raw, '+91');
  if (!res.isValid) {
    set.status = 422;
    return {
      ok: false,
      body: {
        type: 'validation',
        on: location,
        found: { phone: res.error || 'Invalid 10-digit mobile number' },
      },
    };
  }
  return { ok: true, e164: res.normalizedPhone, last10: res.nationalNumber };
}

async function resolveLoyaltyCaller(
  headers: Record<string, string | undefined>,
  cookie: Record<string, { value?: unknown }> | undefined,
  set: { status?: number | string }
): Promise<{ ok: true; caller: LoyaltyCaller } | { ok: false; body: { success: false; message: string } }> {
  const sessionToken = extractSessionToken(headers, cookie);
  if (sessionToken) {
    const user = await authService.validateSession(sessionToken);
    if (user) {
      return { ok: true, caller: { kind: 'session', user } };
    }
  }

  const walkinToken = extractWalkinToken(headers);
  if (walkinToken) {
    const verified = verifyWalkinToken(walkinToken);
    if (verified.valid) {
      return { ok: true, caller: { kind: 'walkin', payload: verified.payload } };
    }
  }

  set.status = 401;
  return { ok: false, body: { success: false, message: 'Authentication required' } };
}

function callerOwnsPhone(caller: LoyaltyCaller, targetE164: string): boolean {
  if (caller.kind === 'walkin') {
    const tokenE164 = canonicalizeLoyaltyPhone(caller.payload.phone);
    return Boolean(tokenE164 && tokenE164 === targetE164);
  }
  const userE164 = canonicalizeLoyaltyPhone(caller.user.phone);
  return Boolean(userE164 && userE164 === targetE164);
}

function isStaffRole(user: AuthenticatedUser): boolean {
  return ['STAFF', 'SALON_OWNER', 'BRANCH_MANAGER'].includes(user.role);
}

export const loyaltyRoutes = new Elysia({ prefix: '/api/loyalty' })
  // 1. Get Multi-Salon Loyalty Hub for Consumer (/me)
  .get(
    '/customer-cards',
    async ({ query, headers, cookie, set }) => {
      const rl = enforceRateLimit(headers as any, set as any, 'read', LOYALTY_READ_LIMIT);
      if (!rl.ok) return rl.body;

      const auth = await resolveLoyaltyCaller(headers as any, cookie as any, set);
      if (!auth.ok) return auth.body;

      const phoneCheck = canonicalizePhoneOrFail(query.phone || '', set, 'query');
      if (!phoneCheck.ok) return phoneCheck.body;
      const { e164 } = phoneCheck;

      const isOwner = callerOwnsPhone(auth.caller, e164);
      const isAdmin = auth.caller.kind === 'session' && auth.caller.user.role === 'SUPER_ADMIN';
      const isStaff = auth.caller.kind === 'session' && isStaffRole(auth.caller.user);

      if (!isOwner && !isAdmin && !isStaff) {
        set.status = 403;
        return { success: false, message: 'Forbidden: You can only view your own loyalty cards' };
      }

      try {
        const hub = await loyaltyService.getCustomerLoyaltyHub(e164);
        if (isOwner || isAdmin) {
          return {
            ...hub,
            phone: e164,
            cards: (hub.cards || []).map((c: any) => ({ ...c, customerPhone: e164 })),
            activeVouchers: (hub.activeVouchers || []).map((v: any) => ({ ...v, customerPhone: e164 })),
          };
        }

        // Staff/owner/manager: filter strictly to salons they are authorized for and mask phone PII
        const staffUser = (auth.caller as { kind: 'session'; user: AuthenticatedUser }).user;
        const salonIds = Array.from(new Set((hub.cards || []).map((c: any) => c.salonId)));
        const allowedSalonIds = new Set<string>();
        await Promise.all(
          salonIds.map(async (sid) => {
            const salon = await salonRepo.getSalonById(sid);
            if (isAuthorizedSalonStaff(staffUser, sid, salon)) {
              allowedSalonIds.add(sid);
            }
          })
        );

        const maskedPhone = maskPhoneNumber(e164);
        const filteredCards = (hub.cards || [])
          .filter((c: any) => allowedSalonIds.has(c.salonId))
          .map((c: any) => ({
            ...c,
            customerPhone: maskedPhone,
            activeVouchers: (c.activeVouchers || []).map((v: any) => ({ ...v, customerPhone: maskedPhone })),
          }));
        const filteredVouchers = (hub.activeVouchers || [])
          .filter((v: any) => allowedSalonIds.has(v.salonId))
          .map((v: any) => ({ ...v, customerPhone: maskedPhone }));

        return {
          success: true,
          phone: maskedPhone,
          totalSalonsVisited: filteredCards.length,
          cards: filteredCards,
          activeVouchers: filteredVouchers,
        };
      } catch (err: any) {
        set.status = 400;
        return { success: false, message: err.message };
      }
    },
    {
      query: t.Object({
        phone: t.String(),
      }),
    }
  )

  // 2. Get Single Salon Card & Active Vouchers
  .get(
    '/card',
    async ({ query, headers, cookie, set }) => {
      const rl = enforceRateLimit(headers as any, set as any, 'read', LOYALTY_READ_LIMIT);
      if (!rl.ok) return rl.body;

      const auth = await resolveLoyaltyCaller(headers as any, cookie as any, set);
      if (!auth.ok) return auth.body;

      const { salonId } = query;
      if (!salonId) {
        set.status = 422;
        return { type: 'validation', on: 'query', found: { salonId: 'salonId is required.' } };
      }

      const phoneCheck = canonicalizePhoneOrFail(query.phone || '', set, 'query');
      if (!phoneCheck.ok) return phoneCheck.body;
      const { e164 } = phoneCheck;

      try {
        const salon = await salonRepo.getSalonById(salonId);
        const isOwner = callerOwnsPhone(auth.caller, e164);
        const isAdmin = auth.caller.kind === 'session' && auth.caller.user.role === 'SUPER_ADMIN';
        const isAuthorizedStaff =
          auth.caller.kind === 'session' && isAuthorizedSalonStaff(auth.caller.user, salonId, salon);

        if (auth.caller.kind === 'walkin') {
          if (auth.caller.payload.salonId !== salonId || !isOwner) {
            set.status = 403;
            return { success: false, message: 'Forbidden: Walk-in token is not authorized for this loyalty card' };
          }
        } else if (!isOwner && !isAdmin && !isAuthorizedStaff) {
          set.status = 403;
          return { success: false, message: 'Forbidden: Cross-tenant or cross-customer access denied' };
        }

        const [card, vouchers] = await Promise.all([
          loyaltyRepo.getCard(salonId, e164),
          loyaltyRepo.getVouchersByPhone(e164, salonId),
        ]);

        const goal = salon?.loyaltyStampGoal && salon.loyaltyStampGoal > 0 ? salon.loyaltyStampGoal : 6;
        let rewardServiceName = salon?.loyaltyRewardServiceName || salon?.loyaltyRewardDescription || 'Free Haircut';
        let rewardServicePrice = 0;

        if (salon?.loyaltyRewardServiceId && salon.services) {
          const found = salon.services.find((s) => s.id === salon.loyaltyRewardServiceId);
          if (found) {
            rewardServiceName = found.name;
            rewardServicePrice = found.basePrice;
          }
        }

        const exposeRawPhone = isOwner || isAdmin;
        const displayPhone = exposeRawPhone ? e164 : maskPhoneNumber(e164);
        const activeVouchers = (vouchers || [])
          .filter((v) => v.status === 'ACTIVE')
          .map((v) => ({ ...v, customerPhone: displayPhone }));

        return {
          success: true,
          card: card
            ? { ...card, customerPhone: displayPhone }
            : {
                salonId,
                customerPhone: displayPhone,
                currentStamps: 0,
                totalLifetimeStamps: 0,
                completedMilestones: 0,
              },
          stampGoal: goal,
          rewardServiceName,
          rewardServicePrice,
          activeVouchers,
        };
      } catch (err: any) {
        set.status = 400;
        return { success: false, message: err.message };
      }
    },
    {
      query: t.Object({
        salonId: t.String(),
        phone: t.String(),
      }),
    }
  )

  // 3. Redeem Loyalty Voucher at Station / Checkout
  .post(
    '/redeem',
    async ({ body, headers, cookie, set }) => {
      const guard = await requireAuthRole(headers as any, cookie as any, set, [
        'STAFF',
        'SALON_OWNER',
        'BRANCH_MANAGER',
        'SUPER_ADMIN',
      ]);
      if (!guard.ok) return guard.body;

      try {
        const { voucherCode, salonId, ticketId } = body;
        const salon = await salonRepo.getSalonById(salonId, { skipCache: true });
        if (!salon) {
          set.status = 404;
          return { success: false, message: 'Salon not found.' };
        }
        if (!isAuthorizedSalonStaff(guard.user, salon.id, salon)) {
          set.status = 403;
          return { success: false, message: 'Forbidden: Cross-tenant access denied' };
        }

        const redeemed = await loyaltyService.redeemVoucher(voucherCode, salon.id, ticketId);
        return {
          success: true,
          voucher: redeemed,
          message: `Voucher "${voucherCode}" successfully redeemed for Free ${redeemed.rewardServiceName}!`,
        };
      } catch (err: any) {
        set.status = 400;
        return { success: false, message: err.message };
      }
    },
    {
      body: t.Object({
        voucherCode: t.String(),
        salonId: t.String(),
        ticketId: t.String(),
      }),
    }
  )

  // 4. Get Salon Loyalty Configuration, Services Dropdown & Advocates (/owner/loyalty)
  .get(
    '/salon-settings',
    async ({ query, headers, cookie, set }) => {
      const guard = await requireAuthRole(headers as any, cookie as any, set, [
        'STAFF',
        'SALON_OWNER',
        'BRANCH_MANAGER',
        'SUPER_ADMIN',
      ]);
      if (!guard.ok) return guard.body;

      try {
        const salon = await salonRepo.getSalonById(query.salonId, { skipCache: true });
        if (!salon) {
          set.status = 404;
          return { success: false, message: 'Salon not found.' };
        }
        if (!isAuthorizedSalonStaff(guard.user, salon.id, salon)) {
          set.status = 403;
          return { success: false, message: 'Forbidden: Cross-tenant access denied' };
        }

        // Available catalog services for owner selection
        const availableServices = (salon.services || []).map((s) => ({
          id: s.id,
          name: s.name,
          basePrice: s.basePrice,
          estimatedDurationMinutes: s.estimatedDurationMinutes,
          isAddOn: s.isAddOn,
        }));

        const stats = await loyaltyRepo.getSalonLoyaltyStats(salon.id);

        return {
          success: true,
          salon: {
            id: salon.id,
            name: salon.name,
            slug: salon.slug,
            loyaltyEnabled: salon.loyaltyEnabled !== false,
            loyaltyStampGoal: salon.loyaltyStampGoal || 6,
            loyaltyRewardServiceId: salon.loyaltyRewardServiceId || (availableServices[0]?.id || null),
            loyaltyRewardServiceName: salon.loyaltyRewardServiceName || (availableServices[0]?.name || 'Free Haircut'),
            loyaltyCooldownHours: salon.loyaltyCooldownHours ?? 4,
            loyaltyVoucherValidityDays: salon.loyaltyVoucherValidityDays ?? 90,
            loyaltyReferrerBonus: salon.loyaltyReferrerBonus ?? 50,
            loyaltyRefereeDiscount: salon.loyaltyRefereeDiscount ?? 50,
            loyaltyRewardDescription: salon.loyaltyRewardDescription || 'Free Haircut or Beard Grooming',
          },
          availableServices,
          stats,
        };
      } catch (err: any) {
        set.status = 400;
        return { success: false, message: err.message };
      }
    },
    {
      query: t.Object({
        salonId: t.String(),
      }),
    }
  )

  // 5. Update Salon Loyalty Settings (/owner/loyalty)
  .post(
    '/salon-settings',
    async ({ body, headers, cookie, set }) => {
      const guard = await requireAuthRole(headers as any, cookie as any, set, [
        'SALON_OWNER',
        'BRANCH_MANAGER',
        'SUPER_ADMIN',
      ]);
      if (!guard.ok) return guard.body;

      try {
        const {
          salonId,
          enabled,
          stampGoal,
          rewardServiceId,
          rewardServiceName,
          cooldownHours,
          voucherValidityDays,
          referrerBonus,
          refereeDiscount,
          rewardDescription,
        } = body;

        const existingSalon = await salonRepo.getSalonById(salonId, { skipCache: true });
        if (!existingSalon) {
          set.status = 404;
          return { success: false, message: 'Salon not found.' };
        }
        if (!isAuthorizedSalonStaff(guard.user, existingSalon.id, existingSalon)) {
          set.status = 403;
          return { success: false, message: 'Forbidden: Cross-tenant access denied' };
        }

        const updated = await salonRepo.updateSalon(existingSalon.id, {
          loyaltyEnabled: enabled,
          loyaltyStampGoal: stampGoal,
          loyaltyRewardServiceId: rewardServiceId,
          loyaltyRewardServiceName: rewardServiceName,
          loyaltyCooldownHours: cooldownHours,
          loyaltyVoucherValidityDays: voucherValidityDays,
          loyaltyReferrerBonus: referrerBonus,
          loyaltyRefereeDiscount: refereeDiscount,
          loyaltyRewardDescription: rewardDescription,
        });

        if (!updated) {
          set.status = 404;
          return { success: false, message: 'Failed to update salon loyalty configuration.' };
        }

        return {
          success: true,
          salon: updated,
          message: 'Salon loyalty rules & reward service updated successfully!',
        };
      } catch (err: any) {
        set.status = 400;
        return { success: false, message: err.message };
      }
    },
    {
      body: t.Object({
        salonId: t.String(),
        enabled: t.Optional(t.Boolean()),
        stampGoal: t.Optional(t.Number()),
        rewardServiceId: t.Optional(t.String()),
        rewardServiceName: t.Optional(t.String()),
        cooldownHours: t.Optional(t.Number()),
        voucherValidityDays: t.Optional(t.Number()),
        referrerBonus: t.Optional(t.Number()),
        refereeDiscount: t.Optional(t.Number()),
        rewardDescription: t.Optional(t.String()),
      }),
    }
  )

  // 6. Platform-Wide Super Admin Loyalty Statistics (/admin/loyalty)
  .get('/admin/stats', async ({ headers, cookie, set }) => {
    const guard = await requireAuthRole(headers as any, cookie as any, set, ['SUPER_ADMIN']);
    if (!guard.ok) return guard.body;

    const stats = await loyaltyRepo.getPlatformLoyaltyStats();
    return {
      success: true,
      stats,
    };
  })

  // 7. Customer Grooming Profile & Haircut Specs (/me)
  .get(
    '/customer/profile',
    async ({ query, headers, cookie, set }) => {
      const rl = enforceRateLimit(headers as any, set as any, 'read', LOYALTY_READ_LIMIT);
      if (!rl.ok) return rl.body;

      const auth = await resolveLoyaltyCaller(headers as any, cookie as any, set);
      if (!auth.ok) return auth.body;

      const phoneCheck = canonicalizePhoneOrFail(query.phone || '', set, 'query');
      if (!phoneCheck.ok) return phoneCheck.body;
      const { e164 } = phoneCheck;

      const isOwner = callerOwnsPhone(auth.caller, e164);
      const isAdmin = auth.caller.kind === 'session' && auth.caller.user.role === 'SUPER_ADMIN';
      const isStaff = auth.caller.kind === 'session' && isStaffRole(auth.caller.user);

      let staffAuthorizedForCustomer = false;
      if (!isOwner && !isAdmin && isStaff) {
        const staffUser = (auth.caller as { kind: 'session'; user: AuthenticatedUser }).user;
        const cards = await loyaltyRepo.getCardsByPhone(e164);
        const uniqueSalonIds = Array.from(new Set(cards.map((c) => c.salonId)));
        for (const sid of uniqueSalonIds) {
          const salon = await salonRepo.getSalonById(sid);
          if (isAuthorizedSalonStaff(staffUser, sid, salon)) {
            staffAuthorizedForCustomer = true;
            break;
          }
        }
      }

      if (!isOwner && !isAdmin && !staffAuthorizedForCustomer) {
        set.status = 403;
        return { success: false, message: 'Forbidden: You can only view your own profile' };
      }

      try {
        const profile = await loyaltyRepo.getCustomerGroomingProfile(e164);
        const displayPhone = isOwner || isAdmin ? e164 : maskPhoneNumber(e164);
        return {
          success: true,
          profile: profile
            ? { ...profile, phone: displayPhone }
            : {
                phone: displayPhone,
                name: 'Valued Customer',
                groomingSpecs: '',
                preferredBarberId: null,
                preferredBarberName: '',
                notes: '',
              },
        };
      } catch (err: any) {
        set.status = 400;
        return { success: false, message: err.message };
      }
    },
    {
      query: t.Object({
        phone: t.String(),
      }),
    }
  )

  // 8. Save Customer Grooming Profile & Haircut Specs (/me)
  .put(
    '/customer/profile',
    async ({ body, headers, cookie, set }) => {
      const rl = enforceRateLimit(headers as any, set as any, 'write', LOYALTY_WRITE_LIMIT);
      if (!rl.ok) return rl.body;

      const auth = await resolveLoyaltyCaller(headers as any, cookie as any, set);
      if (!auth.ok) return auth.body;

      const phoneCheck = canonicalizePhoneOrFail(body.phone || '', set, 'body');
      if (!phoneCheck.ok) return phoneCheck.body;
      const { e164 } = phoneCheck;

      const isOwner = callerOwnsPhone(auth.caller, e164);
      const isAdmin = auth.caller.kind === 'session' && auth.caller.user.role === 'SUPER_ADMIN';

      if (!isOwner && !isAdmin) {
        set.status = 403;
        return { success: false, message: 'Forbidden: You can only update your own profile' };
      }

      try {
        const updated = await loyaltyRepo.updateCustomerGroomingProfile(e164, {
          name: sanitizeProfileText(body.name, 100),
          groomingSpecs: sanitizeProfileText(body.groomingSpecs, 500),
          preferredBarberId: sanitizeProfileText(body.preferredBarberId, 64),
          preferredBarberName: sanitizeProfileText(body.preferredBarberName, 100),
          notes: sanitizeProfileText(body.notes, 500),
        });
        return {
          success: true,
          profile: updated,
          message: 'Your grooming specifications & barber notes have been saved!',
        };
      } catch (err: any) {
        set.status = 400;
        return { success: false, message: err.message };
      }
    },
    {
      body: t.Object({
        phone: t.String({ minLength: 10, maxLength: 25 }),
        name: t.Optional(t.String({ maxLength: 100 })),
        groomingSpecs: t.Optional(t.String({ maxLength: 500 })),
        preferredBarberId: t.Optional(t.String({ maxLength: 64 })),
        preferredBarberName: t.Optional(t.String({ maxLength: 100 })),
        notes: t.Optional(t.String({ maxLength: 500 })),
      }),
    }
  );
