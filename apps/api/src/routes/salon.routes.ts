import { Elysia, t } from 'elysia';
import { repository } from '../db/repository';
import { stylistRepo } from '../db/repositories/stylist.repo';
import { queueRepo } from '../db/repositories/queue.repo';
import { uniquenessService } from '../security/uniqueness.service';
import { queueEngine } from '../engine/queue-engine';
import { requireAuthRole, isAuthorizedSalonStaff, extractSessionToken } from '../security/route-auth';
import { authService, type AuthenticatedUser } from '../auth/auth-service';
import {
  DEFAULT_CLOSING_TIME,
  DEFAULT_TIMEZONE,
  isNightShiftCutoff,
  isValidTimeZone,
  normalizeClosingTime,
  resolveValidTimeZone,
} from '../utils/timezone';
import type { Salon, SubscriptionTier, UserRole } from '../engine/types';

const SALON_OPERATIONAL_ROLES: UserRole[] = [
  'STAFF',
  'SALON_OWNER',
  'BRANCH_MANAGER',
  'SUPER_ADMIN',
];

async function resolveOptionalAuth(
  headers: Record<string, string | undefined>,
  cookie?: Record<string, { value?: unknown }>
): Promise<AuthenticatedUser | null> {
  const token = extractSessionToken(headers, cookie);
  if (!token) return null;
  return await authService.validateSession(token);
}

function stripInternalSalonFields(salon: Salon): Salon {
  const copy = { ...salon } as Salon & { ownerId?: unknown; passwordHash?: unknown };
  delete copy.ownerId;
  delete copy.passwordHash;
  return copy;
}

function sanitizeSalonPublic(salon: Salon, includeEnabledWifiPassword = false): Salon {
  const copy = { ...salon } as Salon & { ownerId?: unknown; passwordHash?: unknown };
  delete copy.ownerId;
  delete copy.passwordHash;
  delete copy.upiPaymentId;
  delete copy.email;
  if (!includeEnabledWifiPassword || salon.enableLoungeWifi === false) {
    delete copy.wifiPassword;
  }
  if (Array.isArray(salon.stylists)) {
    copy.stylists = salon.stylists.map(({ phone: _phone, ...stylist }) => ({
      ...stylist,
      phone: '',
    }));
  }
  return copy;
}

function buildSalonExpiryPolicyResponse(salon: Salon) {
  const settings = repository.getPlatformSettings();
  const effectivePolicy = repository.resolveSalonExpiryPolicy(salon, settings);
  const platformClosingTime = normalizeClosingTime(
    settings.engine?.defaultClosingTime || DEFAULT_CLOSING_TIME
  );
  const platformDefaults = {
    timezone: resolveValidTimeZone(settings.general?.defaultTimezone || DEFAULT_TIMEZONE),
    closingTime: platformClosingTime,
    autoExpireEnabled: settings.engine?.defaultQueueAutoExpireEnabled !== false,
    isNightShiftCutoff: isNightShiftCutoff(platformClosingTime),
  };
  const salonOverride = {
    expiryOverrideEnabled: Boolean(salon.expiryOverrideEnabled),
    timezone: salon.timezone || DEFAULT_TIMEZONE,
    closingTime: salon.closingTime || DEFAULT_CLOSING_TIME,
    autoExpireEnabled: salon.autoExpireEnabled !== false,
  };
  return { effectivePolicy, platformDefaults, salonOverride };
}

async function authorizeSalonPolicyMutation(
  salonIdOrSlug: string,
  headers: any,
  cookie: any,
  set: any,
  allowedRoles: UserRole[] = ['SALON_OWNER', 'BRANCH_MANAGER', 'SUPER_ADMIN']
): Promise<{ ok: true; user: AuthenticatedUser; salon: Salon } | { ok: false; body: any }> {
  const guard = await requireAuthRole(headers, cookie, set, allowedRoles);
  if (!guard.ok) return { ok: false, body: guard.body };

  const existingSalon =
    (await repository.getSalonBySlug(salonIdOrSlug, { skipCache: true })) ||
    (await repository.getAllSalons()).find((s) => s.id === salonIdOrSlug || s.slug === salonIdOrSlug);
  if (!existingSalon) {
    set.status = 404;
    return { ok: false, body: { success: false, message: 'Salon not found' } };
  }

  if (!isAuthorizedSalonStaff(guard.user, existingSalon.id, existingSalon)) {
    set.status = 403;
    return { ok: false, body: { success: false, message: 'Forbidden: Cross-tenant access denied' } };
  }

  return { ok: true, user: guard.user, salon: existingSalon };
}

export const salonRoutes = new Elysia({ prefix: '/api/salons' })
  .get('/', async ({ query, headers, cookie }) => {
    const [allSalons, user] = await Promise.all([
      repository.getAllSalons(),
      resolveOptionalAuth(headers as any, cookie as any),
    ]);

    if (user?.role === 'SUPER_ADMIN') {
      return allSalons.map(stripInternalSalonFields);
    }

    const wantDirectory = (query as any)?.directory === 'true';
    if (!wantDirectory && user && SALON_OPERATIONAL_ROLES.includes(user.role)) {
      return allSalons
        .filter((s) => isAuthorizedSalonStaff(user, s.id, s))
        .map(stripInternalSalonFields);
    }

    return allSalons.map((s) => sanitizeSalonPublic(s, false));
  })

  // 0. Real-Time Slug Availability & Collision Check
  .get('/check-slug', async ({ query, set }) => {
    const rawSlug = (query.slug || '').trim();
    if (!rawSlug) {
      set.status = 400;
      return {
        available: false,
        slug: '',
        reason: 'Slug parameter is required.',
        suggestions: [],
      };
    }
    const result = await uniquenessService.checkSlug(rawSlug);
    return {
      success: true,
      ...result,
      slug: result.value,
    };
  })

  // 1. Salon Self-Registration (Static route first)
  .post('/register', async ({ body, headers, cookie, set }) => {
    try {
      if (body.organizationId) {
        const user = await resolveOptionalAuth(headers as any, cookie as any);
        if (!user) {
          set.status = 401;
          return {
            success: false,
            message: 'Authentication required to register a salon under an existing organization',
          };
        }
        if (user.role !== 'SUPER_ADMIN') {
          const userOrgId = user.organizationId || user.organization?.id || null;
          if (
            !['SALON_OWNER', 'BRANCH_MANAGER'].includes(user.role) ||
            !userOrgId ||
            userOrgId !== body.organizationId
          ) {
            set.status = 403;
            return {
              success: false,
              message: 'Forbidden: Cannot register salon under another organization',
            };
          }
        }
      }

      const salon = await repository.createSalon({
        name: body.name,
        slug: body.slug,
        organizationId: body.organizationId,
        phone: body.phone,
        operatingMode: body.operatingMode,
        currency: body.currency,
        countryCode: body.countryCode,
        address: body.address,
        upiPaymentId: body.upiPaymentId,
        stylists: body.stylists,
        services: body.services,
      });
      return {
        success: true,
        salon,
        links: {
          poster: `/poster.html?salon=${salon.slug}`,
          customer: `/s/${salon.slug}`,
          station: `/s/${salon.slug}/station`,
          barber: `/s/${salon.slug}/station`,
          desk: `/s/${salon.slug}/station`,
          tv: `/s/${salon.slug}/tv`,
        }
      };
    } catch (err: any) {
      set.status = 400;
      return { message: err.message };
    }
  }, {
    body: t.Object({
      name: t.String(),
      slug: t.Optional(t.String()),
      organizationId: t.Optional(t.String()),
      phone: t.String(),
      operatingMode: t.Optional(t.String()),
      currency: t.Optional(t.String()),
      wifiSsid: t.Optional(t.String()),
      wifiPassword: t.Optional(t.String()),
      enableLoungeWifi: t.Optional(t.Boolean()),
      enableScreenWakeLock: t.Optional(t.Boolean()),
      countryCode: t.Optional(t.String()),
      address: t.Optional(t.String()),
      upiPaymentId: t.Optional(t.String()),
      stylists: t.Optional(t.Array(t.Object({
        name: t.String(),
        phone: t.Optional(t.String()),
        avgDurationMinutes: t.Optional(t.Number()),
      }))),
      services: t.Optional(t.Array(t.Object({
        name: t.String(),
        basePrice: t.Number(),
        estimatedDurationMinutes: t.Number(),
        isAddOn: t.Optional(t.Boolean()),
        icon: t.Optional(t.String()),
      }))),
    })
  })

  // 1.1 List All Organizations (Optimized: O(1) single batch lookup)
  .get('/organizations', async ({ headers, cookie, set }) => {
    const guard = await requireAuthRole(headers as any, cookie as any, set, ['SUPER_ADMIN']);
    if (!guard.ok) return guard.body;

    const [orgs, allSalons] = await Promise.all([
      repository.getAllOrganizations(),
      repository.getAllSalons(),
    ]);

    // Group salons by organizationId in O(1) map
    const orgSalonsMap = new Map<string, typeof allSalons>();
    for (const salon of allSalons) {
      if (!salon.organizationId) continue;
      const list = orgSalonsMap.get(salon.organizationId) || [];
      list.push(salon);
      orgSalonsMap.set(salon.organizationId, list);
    }

    const result = orgs.map((org) => {
      const branches = orgSalonsMap.get(org.id) || [];
      return {
        ...org,
        branchCount: branches.length,
        branches: branches.map(b => ({
          id: b.id,
          name: b.name,
          slug: b.slug,
          stylistsCount: b.stylists?.length || 0,
        })),
      };
    });

    return { organizations: result };
  })

  // 1.2 Get Specific Organization and Quota Usage
  .get('/organizations/:id', async ({ params, headers, cookie, set }) => {
    const guard = await requireAuthRole(headers as any, cookie as any, set, [
      'SUPER_ADMIN',
      'SALON_OWNER',
      'BRANCH_MANAGER',
    ]);
    if (!guard.ok) return guard.body;

    const org = (await repository.getOrganizationById(params.id)) || (await repository.getOrganizationBySlug(params.id));
    if (!org) {
      set.status = 404;
      return { message: 'Organization not found' };
    }
    if (guard.user.role !== 'SUPER_ADMIN') {
      const userOrgId = guard.user.organizationId || guard.user.organization?.id || null;
      if (!userOrgId || userOrgId !== org.id) {
        set.status = 403;
        return { success: false, message: 'Forbidden: Cross-tenant access denied' };
      }
    }
    const branches = await repository.getSalonsByOrganizationId(org.id);
    return {
      organization: org,
      usage: {
        currentBranches: branches.length,
        maxBranches: org.maxBranches,
        tier: org.tier,
      },
      branches: branches.map(stripInternalSalonFields),
    };
  })

  // 1.3 Upgrade or Downgrade Organization Tier
  .post('/organizations/:id/tier', async ({ params, body, headers, cookie, set }) => {
    const guard = await requireAuthRole(headers as any, cookie as any, set, ['SUPER_ADMIN']);
    if (!guard.ok) return guard.body;

    const rawTier = (body as any).tier;
    const tier: SubscriptionTier = rawTier === 'PRO' || rawTier === 'ENTERPRISE' ? rawTier : 'STARTER';
    const updated = await repository.updateOrganizationTier(params.id, tier);
    if (!updated) {
      set.status = 404;
      return { message: 'Organization not found' };
    }
    return {
      success: true,
      message: `Organization tier updated to ${tier}`,
      organization: updated,
    };
  }, {
    body: t.Object({
      tier: t.Union([t.Literal('STARTER'), t.Literal('PRO'), t.Literal('ENTERPRISE'), t.Literal('SOLO')]),
    })
  })

  // 1.3.1 Assign Dynamic Subscription Plan to Organization
  .post('/organizations/:id/plan', async ({ params, body, headers, cookie, set }) => {
    const guard = await requireAuthRole(headers as any, cookie as any, set, ['SUPER_ADMIN']);
    if (!guard.ok) return guard.body;

    const { planId } = body as any;
    const updated = await repository.updateOrganizationPlan(params.id, planId);
    if (!updated) {
      set.status = 404;
      return { success: false, message: 'Organization or Subscription Plan not found' };
    }
    return {
      success: true,
      message: `Organization plan updated to ${updated.planId}`,
      organization: updated,
    };
  }, {
    body: t.Object({
      planId: t.String({ minLength: 1 }),
    })
  })

  // 1.4 Add Stylist to Salon (Gated by Tier Limits)
  .post('/:id/stylists', async ({ params, body, headers, cookie, set }) => {
    const auth = await authorizeSalonPolicyMutation(params.id, headers, cookie, set);
    if (!auth.ok) return auth.body;

    try {
      const stylist = await repository.addStylist(auth.salon.id, body as any);
      return { success: true, stylist };
    } catch (err: any) {
      set.status = 400;
      return { message: err.message };
    }
  }, {
    body: t.Object({
      name: t.String(),
      phone: t.Optional(t.String()),
      avgDurationMinutes: t.Optional(t.Number()),
    })
  })

  // 1.4 Get Salon Stylist & Station Quota
  .get('/:id/quota', async ({ params, set }) => {
    const salon = (await repository.getSalonBySlug(params.id)) ||
                  (await repository.getAllSalons()).find(s => s.id === params.id);
    if (!salon) {
      set.status = 404;
      return { success: false, message: 'Salon not found' };
    }
    const quota = await repository.checkSalonStylistQuota(salon.id);
    return {
      success: true,
      ...quota,
    };
  })

  // 1.5 Get Effective Queue Expiry Policy (Platform Default vs Salon Owner Override)
  .get('/:id/expiry-policy', async ({ params, set }) => {
    const salon =
      (await repository.getSalonBySlug(params.id, { skipCache: true })) ||
      (await repository.getAllSalons()).find((s) => s.id === params.id || s.slug === params.id);
    if (!salon) {
      set.status = 404;
      return { success: false, message: 'Salon not found' };
    }
    const { effectivePolicy, platformDefaults, salonOverride } = buildSalonExpiryPolicyResponse(salon);
    return {
      success: true,
      effectivePolicy,
      platformDefaults,
      salonOverride,
    };
  })

  // 1.6 Update Salon Expiry Policy Override (Strictly RBAC + Tenant Isolated)
  .patch(
    '/:id/expiry-policy',
    async ({ params, body, headers, cookie, set }) => {
      const auth = await authorizeSalonPolicyMutation(params.id, headers, cookie, set);
      if (!auth.ok) return auth.body;

      try {
        const existingSalon = auth.salon;

        if (body.timezone !== undefined && !isValidTimeZone(body.timezone)) {
          set.status = 400;
          return { success: false, message: `Invalid IANA timezone: "${body.timezone}"` };
        }

        const normalizedClosingTime =
          body.closingTime !== undefined ? normalizeClosingTime(body.closingTime) : undefined;

        const updatedSalon = await repository.updateSalon(existingSalon.id, {
          expiryOverrideEnabled: body.expiryOverrideEnabled,
          ...(body.timezone !== undefined ? { timezone: body.timezone.trim() } : {}),
          ...(normalizedClosingTime !== undefined ? { closingTime: normalizedClosingTime } : {}),
          ...(body.autoExpireEnabled !== undefined ? { autoExpireEnabled: body.autoExpireEnabled } : {}),
        });

        if (!updatedSalon) {
          set.status = 404;
          return { success: false, message: 'Salon not found' };
        }

        const syncResult = await queueEngine.syncSalonTicketsExpiryPolicy(updatedSalon.id);
        const { effectivePolicy, platformDefaults } = buildSalonExpiryPolicyResponse(updatedSalon);

        repository.addAuditLog(
          'SALON_EXPIRY_POLICY_UPDATED',
          auth.user.username,
          `Updated expiry policy for salon '${updatedSalon.slug}' (override=${Boolean(updatedSalon.expiryOverrideEnabled)}, source=${effectivePolicy.source}, closingTime=${effectivePolicy.closingTime}, tz=${effectivePolicy.timezone})`,
          'CONFIG'
        );

        return {
          success: true,
          salon: updatedSalon,
          effectivePolicy,
          platformDefaults,
          updatedActiveTicketsCount: syncResult.updatedCount,
        };
      } catch (err: any) {
        set.status = 400;
        return { success: false, message: err.message || 'Failed to update salon expiry policy' };
      }
    },
    {
      body: t.Object({
        expiryOverrideEnabled: t.Boolean(),
        timezone: t.Optional(t.String({ maxLength: 64 })),
        closingTime: t.Optional(t.String({ maxLength: 10 })),
        autoExpireEnabled: t.Optional(t.Boolean()),
      }),
    }
  )

  // 2. Get Salon by Slug or ID
  .get('/:id', async ({ params, headers, cookie, set }) => {
    const [salon, user] = await Promise.all([
      repository.getSalonBySlug(params.id),
      resolveOptionalAuth(headers as any, cookie as any),
    ]);
    if (!salon) {
      set.status = 404;
      return { message: 'Salon not found' };
    }
    const activeQueueCount = await queueRepo.countActiveTickets(salon.id);
    const isAuthorized = Boolean(user && isAuthorizedSalonStaff(user, salon.id, salon));
    if (!user) {
      set.headers['Cache-Control'] = 'public, max-age=15, stale-while-revalidate=30';
    } else {
      set.headers['Cache-Control'] = 'private, no-store';
    }
    return {
      salon: isAuthorized ? stripInternalSalonFields(salon) : sanitizeSalonPublic(salon, true),
      activeQueueCount,
    };
  })

  // 3. Update Operating Mode (Deprecated compatibility endpoint)
  .post('/:id/mode', async ({ params, body, headers, cookie, set }) => {
    const auth = await authorizeSalonPolicyMutation(params.id, headers, cookie, set);
    if (!auth.ok) return auth.body;

    const { mode } = body as { mode?: string };
    if (mode) {
      await repository.updateSalonOperatingMode(auth.salon.id, mode);
    }
    return { success: true, mode: mode || 'STANDARD' };
  }, {
    body: t.Object({
      mode: t.Optional(t.String()),
    })
  })

  // 3.1 Update Salon Details (Admin / Owner)
  .patch('/:id', async ({ params, body, headers, cookie, set }) => {
    try {
      const auth = await authorizeSalonPolicyMutation(params.id, headers, cookie, set);
      if (!auth.ok) return auth.body;

      const b = body as any;
      const mutatesExpiryPolicy =
        b.expiryOverrideEnabled !== undefined ||
        b.timezone !== undefined ||
        b.closingTime !== undefined ||
        b.autoExpireEnabled !== undefined;

      if (b.timezone !== undefined && !isValidTimeZone(b.timezone)) {
        set.status = 400;
        return { success: false, message: `Invalid IANA timezone: "${b.timezone}"` };
      }
      const updates: Parameters<typeof repository.updateSalon>[1] = {};
      if (b.name !== undefined) updates.name = b.name;
      if (b.phone !== undefined) updates.phone = b.phone;
      if (b.address !== undefined) updates.address = b.address;
      if (b.upiPaymentId !== undefined) updates.upiPaymentId = b.upiPaymentId;
      if (b.tagline !== undefined) updates.tagline = b.tagline;
      if (b.about !== undefined) updates.about = b.about;
      if (b.email !== undefined) updates.email = b.email;
      if (b.whatsappPhone !== undefined) updates.whatsappPhone = b.whatsappPhone;
      if (b.googleMapsUrl !== undefined) updates.googleMapsUrl = b.googleMapsUrl;
      if (b.instagramHandle !== undefined) updates.instagramHandle = b.instagramHandle;
      if (b.operatingHours !== undefined) updates.operatingHours = b.operatingHours;
      if (b.amenities !== undefined) updates.amenities = b.amenities;
      if (b.announcement !== undefined) updates.announcement = b.announcement;
      if (b.announcementActive !== undefined) updates.announcementActive = b.announcementActive;
      if (b.operatingMode !== undefined) updates.operatingMode = b.operatingMode;
      if (b.status !== undefined) updates.status = b.status;
      if (b.currency !== undefined) updates.currency = b.currency;
      if (b.wifiSsid !== undefined) updates.wifiSsid = b.wifiSsid;
      if (b.wifiPassword !== undefined) updates.wifiPassword = b.wifiPassword;
      if (b.enableLoungeWifi !== undefined) updates.enableLoungeWifi = b.enableLoungeWifi;
      if (b.enableScreenWakeLock !== undefined) updates.enableScreenWakeLock = b.enableScreenWakeLock;
      if (b.loyaltyEnabled !== undefined) updates.loyaltyEnabled = b.loyaltyEnabled;
      if (b.loyaltyStampGoal !== undefined) updates.loyaltyStampGoal = b.loyaltyStampGoal;
      if (b.loyaltyReferrerBonus !== undefined) updates.loyaltyReferrerBonus = b.loyaltyReferrerBonus;
      if (b.loyaltyRefereeDiscount !== undefined) updates.loyaltyRefereeDiscount = b.loyaltyRefereeDiscount;
      if (b.loyaltyRewardDescription !== undefined) updates.loyaltyRewardDescription = b.loyaltyRewardDescription;
      if (b.timezone !== undefined) updates.timezone = b.timezone;
      if (b.closingTime !== undefined) updates.closingTime = normalizeClosingTime(b.closingTime);
      if (b.autoExpireEnabled !== undefined) updates.autoExpireEnabled = b.autoExpireEnabled;
      if (b.expiryOverrideEnabled !== undefined) updates.expiryOverrideEnabled = b.expiryOverrideEnabled;
      const salon = await repository.updateSalon(auth.salon.id, updates);
      if (!salon) {
        set.status = 404;
        return { success: false, message: 'Salon not found' };
      }
      if (mutatesExpiryPolicy) {
        await queueEngine.syncSalonTicketsExpiryPolicy(salon.id);
      }
      return { success: true, salon };
    } catch (err: any) {
      set.status = 400;
      return { success: false, message: err.message };
    }
  }, {
    body: t.Object({
      name: t.Optional(t.String()),
      phone: t.Optional(t.String()),
      address: t.Optional(t.String()),
      upiPaymentId: t.Optional(t.String()),
      tagline: t.Optional(t.String()),
      about: t.Optional(t.String()),
      email: t.Optional(t.String()),
      whatsappPhone: t.Optional(t.String()),
      googleMapsUrl: t.Optional(t.String()),
      instagramHandle: t.Optional(t.String()),
      operatingHours: t.Optional(t.String()),
      amenities: t.Optional(t.Array(t.String())),
      announcement: t.Optional(t.String()),
      announcementActive: t.Optional(t.Boolean()),
      operatingMode: t.Optional(t.String()),
      status: t.Optional(t.Union([t.Literal('ACTIVE'), t.Literal('SUSPENDED'), t.Literal('MAINTENANCE')])),
      currency: t.Optional(t.String()),
      wifiSsid: t.Optional(t.String()),
      wifiPassword: t.Optional(t.String()),
      enableLoungeWifi: t.Optional(t.Boolean()),
      enableScreenWakeLock: t.Optional(t.Boolean()),
      loyaltyEnabled: t.Optional(t.Boolean()),
      loyaltyStampGoal: t.Optional(t.Number()),
      loyaltyReferrerBonus: t.Optional(t.Number()),
      loyaltyRefereeDiscount: t.Optional(t.Number()),
      loyaltyRewardDescription: t.Optional(t.String()),
      timezone: t.Optional(t.String({ maxLength: 64 })),
      closingTime: t.Optional(t.String({ maxLength: 10 })),
      autoExpireEnabled: t.Optional(t.Boolean()),
      expiryOverrideEnabled: t.Optional(t.Boolean()),
    })
  })

  // 3.2 Delete / Archive Salon (Admin)
  .delete('/:id', async ({ params, headers, cookie, set }) => {
    const guard = await requireAuthRole(headers as any, cookie as any, set, ['SUPER_ADMIN']);
    if (!guard.ok) return guard.body;

    const success = await repository.deleteSalon(params.id);
    if (!success) {
      set.status = 404;
      return { success: false, message: 'Salon not found' };
    }
    return { success: true, message: 'Salon removed successfully' };
  })

  // 4. Add Service (Salon Owner)
  .post('/:id/services', async ({ params, body, headers, cookie, set }) => {
    const auth = await authorizeSalonPolicyMutation(params.id, headers, cookie, set);
    if (!auth.ok) return auth.body;

    try {
      const b = body as {
        name: string;
        basePrice: number;
        estimatedDurationMinutes: number;
        pricingType?: 'FIXED' | 'STARTING_AT' | 'FLEXIBLE_CHAIR';
        isAddOn?: boolean;
        icon?: string;
      };
      const serviceId = 'srv-' + Math.random().toString(36).substring(2, 9);
      const service = await repository.addService({
        id: serviceId,
        salonId: auth.salon.id,
        name: b.name.trim(),
        basePrice: b.basePrice,
        estimatedDurationMinutes: b.estimatedDurationMinutes,
        pricingType: b.pricingType || 'FIXED',
        isAddOn: Boolean(b.isAddOn),
        icon: b.icon || '✂️',
      });
      return { success: true, service };
    } catch (err: any) {
      set.status = 400;
      return { message: err.message };
    }
  }, {
    body: t.Object({
      name: t.String(),
      basePrice: t.Number(),
      estimatedDurationMinutes: t.Number(),
      pricingType: t.Optional(t.Union([t.Literal('FIXED'), t.Literal('STARTING_AT'), t.Literal('FLEXIBLE_CHAIR')])),
      isAddOn: t.Optional(t.Boolean()),
      icon: t.Optional(t.String()),
    })
  })

  // 5. Delete Service (Salon Owner)
  .delete('/:id/services/:serviceId', async ({ params, headers, cookie, set }) => {
    const auth = await authorizeSalonPolicyMutation(params.id, headers, cookie, set);
    if (!auth.ok) return auth.body;

    if (!auth.salon.services?.some((s) => s.id === params.serviceId)) {
      set.status = 404;
      return { success: false, message: 'Service not found' };
    }

    await repository.deleteService(params.serviceId);
    return { success: true };
  })

  // 5b. Update Service (Salon Owner)
  .patch('/:id/services/:serviceId', async ({ params, body, headers, cookie, set }) => {
    const auth = await authorizeSalonPolicyMutation(params.id, headers, cookie, set);
    if (!auth.ok) return auth.body;

    if (!auth.salon.services?.some((s) => s.id === params.serviceId)) {
      set.status = 404;
      return { success: false, message: 'Service not found' };
    }

    const b = body as {
      name?: string;
      basePrice?: number;
      estimatedDurationMinutes?: number;
      pricingType?: 'FIXED' | 'STARTING_AT' | 'FLEXIBLE_CHAIR';
      isAddOn?: boolean;
      icon?: string;
    };
    await repository.updateService(params.serviceId, b);
    return { success: true };
  }, {
    body: t.Object({
      name: t.Optional(t.String()),
      basePrice: t.Optional(t.Number()),
      estimatedDurationMinutes: t.Optional(t.Number()),
      pricingType: t.Optional(t.Union([
        t.Literal('FIXED'),
        t.Literal('STARTING_AT'),
        t.Literal('FLEXIBLE_CHAIR'),
      ])),
      isAddOn: t.Optional(t.Boolean()),
      icon: t.Optional(t.String()),
    })
  })

  // 6. Salon Performance Metrics
  .get('/:id/metrics', async ({ params, headers, cookie, set }) => {
    const auth = await authorizeSalonPolicyMutation(
      params.id,
      headers,
      cookie,
      set,
      SALON_OPERATIONAL_ROLES
    );
    if (!auth.ok) return auth.body;

    return await repository.getSalonMetrics(auth.salon.id);
  })

  // 7.1 Handle Late-Detected Staff Absence & Queue Recovery (Static sub-path first)
  .post('/:id/staff-leaves/handle-absence', async ({ params, body, headers, cookie, set }) => {
    const auth = await authorizeSalonPolicyMutation(
      params.id,
      headers,
      cookie,
      set,
      SALON_OPERATIONAL_ROLES
    );
    if (!auth.ok) return auth.body;

    try {
      const b = body as {
        stylistId: string;
        action: 'UNIVERSAL_FAST_LINE' | 'REASSIGN_STYLIST';
        targetStylistId?: string;
        reason?: string;
      };
      if (!(await stylistRepo.verifyStylistInSalon(auth.salon.id, b.stylistId))) {
        set.status = 404;
        return { success: false, message: 'Stylist not found in this salon' };
      }
      if (b.targetStylistId && !(await stylistRepo.verifyStylistInSalon(auth.salon.id, b.targetStylistId))) {
        set.status = 404;
        return { success: false, message: 'Target stylist not found in this salon' };
      }
      const result = await repository.handleStaffAbsenceRecovery({
        salonId: auth.salon.id,
        stylistId: b.stylistId,
        action: b.action,
        targetStylistId: b.targetStylistId,
        reason: b.reason,
      });
      return result;
    } catch (err: any) {
      set.status = 400;
      return { success: false, message: err.message };
    }
  }, {
    body: t.Object({
      stylistId: t.String(),
      action: t.Union([t.Literal('UNIVERSAL_FAST_LINE'), t.Literal('REASSIGN_STYLIST')]),
      targetStylistId: t.Optional(t.String()),
      reason: t.Optional(t.String()),
    })
  })

  // 7.2 Get Salon Staff Leaves
  .get('/:id/staff-leaves', async ({ params, query, headers, cookie, set }) => {
    const auth = await authorizeSalonPolicyMutation(
      params.id,
      headers,
      cookie,
      set,
      SALON_OPERATIONAL_ROLES
    );
    if (!auth.ok) return auth.body;

    const leaves = await repository.getStaffLeaves(auth.salon.id, {
      stylistId: (query as any)?.stylistId,
      date: (query as any)?.date,
    });
    return { success: true, leaves };
  })

  // 7.3 Create / Apply for Staff Leave
  .post('/:id/staff-leaves', async ({ params, body, headers, cookie, set }) => {
    const auth = await authorizeSalonPolicyMutation(
      params.id,
      headers,
      cookie,
      set,
      SALON_OPERATIONAL_ROLES
    );
    if (!auth.ok) return auth.body;

    try {
      const b = body as {
        stylistId: string;
        leaveDate: string;
        endDate?: string;
        reason?: string;
        status?: 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED';
        appliedBy?: string;
      };
      if (!(await stylistRepo.verifyStylistInSalon(auth.salon.id, b.stylistId))) {
        set.status = 404;
        return { success: false, message: 'Stylist not found in this salon' };
      }
      const leave = await repository.createStaffLeave({
        salonId: auth.salon.id,
        stylistId: b.stylistId,
        leaveDate: b.leaveDate,
        endDate: b.endDate,
        reason: b.reason,
        status: b.status,
        appliedBy: b.appliedBy,
      });
      return { success: true, leave };
    } catch (err: any) {
      set.status = 400;
      return { success: false, message: err.message };
    }
  }, {
    body: t.Object({
      stylistId: t.String(),
      leaveDate: t.String(),
      endDate: t.Optional(t.String()),
      reason: t.Optional(t.String()),
      status: t.Optional(t.Union([
        t.Literal('PENDING'),
        t.Literal('APPROVED'),
        t.Literal('REJECTED'),
        t.Literal('CANCELLED'),
      ])),
      appliedBy: t.Optional(t.String()),
    })
  })

  // 7.4 Update Staff Leave Status
  .patch('/:id/staff-leaves/:leaveId', async ({ params, body, headers, cookie, set }) => {
    const auth = await authorizeSalonPolicyMutation(
      params.id,
      headers,
      cookie,
      set,
      SALON_OPERATIONAL_ROLES
    );
    if (!auth.ok) return auth.body;

    try {
      const salonLeaves = await repository.getStaffLeaves(auth.salon.id);
      if (!salonLeaves.some((l) => l.id === params.leaveId)) {
        set.status = 404;
        return { success: false, message: 'Leave record not found' };
      }
      const b = body as { status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED' };
      const updated = await repository.updateStaffLeaveStatus(params.leaveId, b.status);
      if (!updated) {
        set.status = 404;
        return { success: false, message: 'Leave record not found' };
      }
      return { success: true, leave: updated };
    } catch (err: any) {
      set.status = 400;
      return { success: false, message: err.message };
    }
  }, {
    body: t.Object({
      status: t.Union([
        t.Literal('PENDING'),
        t.Literal('APPROVED'),
        t.Literal('REJECTED'),
        t.Literal('CANCELLED'),
      ]),
    })
  })

  // 7.5 Inspect Stylist Stranded Queue Tickets
  .get('/:id/stylists/:stylistId/stranded-tickets', async ({ params, headers, cookie, set }) => {
    const auth = await authorizeSalonPolicyMutation(
      params.id,
      headers,
      cookie,
      set,
      SALON_OPERATIONAL_ROLES
    );
    if (!auth.ok) return auth.body;

    if (!(await stylistRepo.verifyStylistInSalon(auth.salon.id, params.stylistId))) {
      set.status = 404;
      return { success: false, message: 'Stylist not found in this salon' };
    }

    const tickets = await repository.getStylistStrandedTickets(auth.salon.id, params.stylistId);
    return {
      success: true,
      count: tickets.length,
      tickets,
    };
  });
