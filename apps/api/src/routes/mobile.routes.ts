import crypto from 'crypto';
import { Elysia, t } from 'elysia';
import { repository } from '../db/repository';
import { persistPlatformSettingsToMySql } from '../db/repositories/store';
import { cacheService } from '../cache/cache.service';
import { requireAuthRole } from '../security/route-auth';
import type { MobileAppConfig, MobileAppType, MobileApiClient } from '../engine/types';

const VALID_APPS = new Set<MobileAppType>(['consumer', 'business', 'partner']);

function defaultAppConfigs(): Record<MobileAppType, MobileAppConfig> {
  const settings = repository.getPlatformSettings();
  const supportPhone = settings.general?.supportPhone || '+91 99999 88888';
  const now = new Date().toISOString();
  return {
    consumer: {
      app: 'consumer',
      displayName: 'Salon View',
      minVersionCode: 1,
      latestVersionCode: 1,
      maintenance: false,
      maintenanceMessage: '',
      announcement: { active: false, title: '', body: '', ctaUrl: null },
      features: {
        prepaidBooking: true,
        upiManualSubmit: true,
        guestQrBypass: true,
      },
      supportPhone,
      updatedAt: now,
    },
    business: {
      app: 'business',
      displayName: 'Salon View Business',
      minVersionCode: 1,
      latestVersionCode: 1,
      maintenance: false,
      maintenanceMessage: '',
      announcement: { active: false, title: '', body: '', ctaUrl: null },
      features: {
        pinChairSwitch: true,
        offlineQueueCache: true,
        pushAlerts: true,
      },
      supportPhone,
      updatedAt: now,
    },
    partner: {
      app: 'partner',
      displayName: 'Salon View Partner',
      minVersionCode: 1,
      latestVersionCode: 1,
      maintenance: false,
      maintenanceMessage: '',
      announcement: { active: false, title: '', body: '', ctaUrl: null },
      features: {
        instantSalonOnboard: true,
        payoutRequests: true,
      },
      supportPhone,
      updatedAt: now,
    },
  };
}

function getAllConfigs(): Record<MobileAppType, MobileAppConfig> {
  const defaults = defaultAppConfigs();
  const stored = repository.getPlatformSettings().mobileApps;
  if (!stored) return defaults;
  return {
    consumer: { ...defaults.consumer, ...stored.consumer, app: 'consumer' },
    business: { ...defaults.business, ...stored.business, app: 'business' },
    partner: { ...defaults.partner, ...stored.partner, app: 'partner' },
  };
}

function getStoredClients(): MobileApiClient[] {
  const list = repository.getPlatformSettings().mobileClients;
  return Array.isArray(list) ? list : [];
}

function sanitizeClient(c: MobileApiClient) {
  return {
    id: c.id,
    name: c.name,
    app: c.app,
    keyPrefix: c.keyPrefix,
    status: c.status,
    createdAt: c.createdAt,
    revokedAt: c.revokedAt,
    notes: c.notes,
  };
}

function hashClientKey(rawKey: string): string {
  return crypto.createHash('sha256').update(rawKey).digest('hex');
}

function isSafeCtaUrl(url: string | null | undefined): boolean {
  if (!url) return true;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export const mobilePublicRoutes = new Elysia({ prefix: '/api/v1/public' }).get(
  '/app-config',
  async ({ query, set }) => {
    const appParam = String(query.app || 'consumer').toLowerCase() as MobileAppType;
    if (!VALID_APPS.has(appParam)) {
      set.status = 400;
      return { success: false, message: 'Invalid app parameter. Use consumer, business, or partner.' };
    }

    const cacheKey = `mobile_app_config:${appParam}`;
    const cached = await cacheService.get<MobileAppConfig>(cacheKey);
    if (cached) {
      return { success: true, config: cached };
    }

    const cfg = getAllConfigs()[appParam];
    await cacheService.set(cacheKey, cfg, 60);
    return { success: true, config: cfg };
  },
  {
    query: t.Object({
      app: t.Optional(t.String({ maxLength: 32 })),
    }),
  }
);

export const adminMobileRoutes = new Elysia({ prefix: '/api/admin/mobile' })
  .onBeforeHandle(async ({ headers, cookie, set }) => {
    const auth = await requireAuthRole(headers as any, cookie as any, set, ['SUPER_ADMIN']);
    if (!auth.ok) return auth.body;
  })
  .get('/config', () => {
    return { success: true, configs: getAllConfigs() };
  })
  .put(
    '/config/:app',
    async ({ params, body, set }) => {
      const appKey = String(params.app).toLowerCase() as MobileAppType;
      if (!VALID_APPS.has(appKey)) {
        set.status = 400;
        return { success: false, message: 'Invalid app key. Use consumer, business, or partner.' };
      }
      if (!isSafeCtaUrl(body.announcement?.ctaUrl)) {
        set.status = 400;
        return { success: false, message: 'Announcement CTA URL must use https://.' };
      }

      const all = getAllConfigs();
      const current = all[appKey];
      const next: MobileAppConfig = {
        ...current,
        displayName: body.displayName?.trim() || current.displayName,
        minVersionCode: body.minVersionCode ?? current.minVersionCode,
        latestVersionCode: Math.max(
          body.latestVersionCode ?? current.latestVersionCode,
          body.minVersionCode ?? current.minVersionCode
        ),
        maintenance: body.maintenance ?? current.maintenance,
        maintenanceMessage: (body.maintenanceMessage ?? current.maintenanceMessage).slice(0, 300),
        announcement: body.announcement
          ? {
              active: Boolean(body.announcement.active),
              title: String(body.announcement.title || '').slice(0, 120),
              body: String(body.announcement.body || '').slice(0, 400),
              ctaUrl: body.announcement.ctaUrl || null,
            }
          : current.announcement,
        features: body.features ? { ...current.features, ...body.features } : current.features,
        supportPhone: (body.supportPhone ?? current.supportPhone).slice(0, 32),
        updatedAt: new Date().toISOString(),
      };

      const nextAll = { ...all, [appKey]: next };
      const updated = repository.updatePlatformSettings({ mobileApps: nextAll });
      await persistPlatformSettingsToMySql(updated).catch(() => {});
      await cacheService.del(`mobile_app_config:${appKey}`);

      return { success: true, config: next, configs: nextAll };
    },
    {
      body: t.Object({
        displayName: t.Optional(t.String({ minLength: 1, maxLength: 60 })),
        minVersionCode: t.Optional(t.Number({ minimum: 1, maximum: 1000000 })),
        latestVersionCode: t.Optional(t.Number({ minimum: 1, maximum: 1000000 })),
        maintenance: t.Optional(t.Boolean()),
        maintenanceMessage: t.Optional(t.String({ maxLength: 300 })),
        announcement: t.Optional(
          t.Object({
            active: t.Boolean(),
            title: t.String({ maxLength: 120 }),
            body: t.String({ maxLength: 400 }),
            ctaUrl: t.Optional(t.Nullable(t.String({ maxLength: 500 }))),
          })
        ),
        features: t.Optional(t.Record(t.String(), t.Boolean())),
        supportPhone: t.Optional(t.String({ maxLength: 32 })),
      }),
    }
  )
  .get('/clients', () => {
    return { success: true, clients: getStoredClients().map(sanitizeClient) };
  })
  .post(
    '/clients',
    async ({ body, set }) => {
      const appKey = String(body.app).toLowerCase() as MobileAppType;
      if (!VALID_APPS.has(appKey)) {
        set.status = 400;
        return { success: false, message: 'Invalid app key.' };
      }

      const rawSecret = crypto.randomBytes(24).toString('hex');
      const rawKey = `sv_${appKey}_${rawSecret}`;
      const record: MobileApiClient = {
        id: `mc_${crypto.randomBytes(8).toString('hex')}`,
        name: body.name.trim(),
        app: appKey,
        keyPrefix: rawKey.slice(0, 18) + '...',
        keyHash: hashClientKey(rawKey),
        status: 'ACTIVE',
        createdAt: new Date().toISOString(),
        revokedAt: null,
        notes: (body.notes || '').trim().slice(0, 240),
      };

      const nextClients = [record, ...getStoredClients()];
      const updated = repository.updatePlatformSettings({ mobileClients: nextClients });
      await persistPlatformSettingsToMySql(updated).catch(() => {});

      // Raw key returned ONCE at creation; only SHA-256 hash is persisted.
      return {
        success: true,
        client: sanitizeClient(record),
        apiKey: rawKey,
      };
    },
    {
      body: t.Object({
        name: t.String({ minLength: 2, maxLength: 80 }),
        app: t.String({ maxLength: 32 }),
        notes: t.Optional(t.String({ maxLength: 240 })),
      }),
    }
  )
  .delete('/clients/:id', async ({ params, set }) => {
    const clients = getStoredClients();
    const idx = clients.findIndex((c) => c.id === params.id);
    if (idx === -1) {
      set.status = 404;
      return { success: false, message: 'Client key not found.' };
    }

    const updatedList = [...clients];
    updatedList[idx] = {
      ...updatedList[idx],
      status: 'REVOKED',
      revokedAt: new Date().toISOString(),
    };
    const updated = repository.updatePlatformSettings({ mobileClients: updatedList });
    await persistPlatformSettingsToMySql(updated).catch(() => {});

    return { success: true, client: sanitizeClient(updatedList[idx]) };
  });
