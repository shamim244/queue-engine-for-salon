import { isMySqlConnected, getDb } from '../mysql';
import { cacheService } from '../../cache/cache.service';
import {
  DEFAULT_CLOSING_TIME,
  DEFAULT_TIMEZONE,
  isNightShiftCutoff,
  isValidTimeZone,
  normalizeClosingTime,
  resolveValidTimeZone,
  safeNormalizeClosingTime,
} from '../../utils/timezone';
import type {
  Salon,
  SalonExpiryPolicy,
  Stylist,
  ServiceDefinition,
  QueueTicket,
  Organization,
  PlatformSettings,
  AuditLog,
  MaintenanceMode,
  StaffLeave,
  SubscriptionPlan,
  PaymentOrder,
  OrganizationSubscription,
  Coupon,
  CouponRedemption,
  Wallet,
  WalletTransaction,
  ReferralAttribution,
  PaymentGatewaySettings,
  Appointment,
  SalonPayoutRecord,
  Partner,
  PartnerSalonAttribution,
  PartnerWalletLedgerEntry,
  PartnerPayoutRequest,
  PartnerNotification,
  PartnerProgramSettings,
  PartnerMarketingContent,
  SecuritySettings,
  LoyaltyCard,
  LoyaltyVoucher,
  CustomerGroomingProfile,
} from '../../engine/types';

export const defaultPlatformSettings: PlatformSettings = {
  general: {
    platformName: 'Engine Que Enterprise',
    supportEmail: 'support@engineque.com',
    supportPhone: '+91 99999 88888',
    defaultCurrency: 'INR',
    defaultTimezone: 'Asia/Kolkata',
    defaultGracePeriodMinutes: 3,
    defaultBufferMinutes: 5,
  },
  appearance: {
    themeAccent: 'blue',
    whiteLabelEnabled: false,
    customCssEnabled: false,
    tvDisplayMode: 'AIRPORT_DEPARTURE',
  },
  engine: {
    heartbeatIntervalSeconds: 10,
    watchdogTimeoutSeconds: 3,
    autoSummonThresholdSeconds: 180,
    ticketRetentionHours: 24,
    defaultQueueAutoExpireEnabled: true,
    defaultClosingTime: DEFAULT_CLOSING_TIME,
  },
  gateway: {
    provider: 'SIMULATOR',
    senderPhone: '+91 98765 00000',
  },
  b2bReferral: {
    commissionPercent: 30,
    refereeDiscountPercent: 20,
    rewardCalculationBasis: 'NET_PAID',
    maxUsesPerReferee: 1,
    enabled: true,
  },
  pwa: {
    autoInstallPrompt: false,
  },
  media: {
    enableAvifDelivery: true,
    enableWebpDelivery: true,
    enableJxlCatalog: true,
    avifQuality: 54,
    webpQuality: 82,
    clientPrecompressUploads: true,
  },
  landingPageConfig: {
    activeTemplate: '2_5D_SCROLL',
    enabledSections: [
      'hero',
      'crowd_hero',
      'workflow_circuit',
      'glass_folders',
      'hardware_rail',
      'services_marquee',
      'simulator',
      'app_snaps',
      'features',
      'tv_mirror',
      'upi_showcase',
      'roi_calculator',
      'testimonials',
      'pricing',
      'partner_banner',
      'faq',
    ],
    brandName: 'SalonView',
    tagline: 'Total Clarity. Effortless Operations.',
    heroBadge: '💈 The Real-Time Salon Operating Engine',
    heroHeadline: 'Turn Weekend Walk-Outs Into Daily Cash.',
    heroSubheadline: 'Zero-app QR waitlists, live TV lounge mirrors, and instant 0% fee UPI payouts. Built to scale from local barbershops to luxury multi-chair chains.',
    heroCtaText: 'Start Free 14-Day Trial',
    pricingStarterMonthly: 699,
    pricingProMonthly: 1499,
    pricingEliteMonthly: 3499,
    partnerCommissionPct: 30,
    supportWhatsapp: '+919876543210',
    supportEmail: 'support@salonview.in',
    socialInstagram: 'salonviewapp',
    socialTwitter: 'salonviewapp',
    socialLinkedin: 'salonviewapp',
  },
};

export const defaultPartnerProgramSettings: PartnerProgramSettings = {
  defaultCommissionModel: 'RECURRING_PERCENT',
  defaultCommissionPercent: 10,
  defaultBountyAmount: 0,
  defaultDurationType: '6_MONTHS',
  defaultReferralDiscountPercent: 10,
  qualificationTicketsThreshold: 15,
  minPayoutThreshold: 500,
  autoApprovePartners: false,
};

export const defaultPartnerMarketingContent: PartnerMarketingContent = {
  pitchScriptHindi: `Namaste Bhai Sahab! Main Engine Que se hoon. 

Aapke salon mein Sunday ko bohot bheed hoti hai na? Customers wait karke doosri dukaan pe chale jaate hain.

Hum aapke salon ko 2 minute mein digital bana dete hain:
1. Customer bahar se hi WhatsApp ya QR scan karke apna queue number le sakta hai.
2. Chair khali hone se 3 minute pehle customer ko automatic WhatsApp alert milta hai.
3. Chote haircuts se leke advance appointments aur UPI receipts sab auto manage hota hai!

Aapka 1 bhi customer wait karke wapas nahi lautega. Chaliye main aapke phone pe abhi 2 minute mein live karke dikhaata hoon!`,
  pitchScriptEnglish: `Hello Sir! I am representing Engine Que.

Do you lose salon customers during peak hours because they see a crowded waiting lounge?

We digitize your salon in just 2 minutes:
1. Customers join your live queue remotely by scanning your QR code or WhatsApp.
2. They get real-time SMS/WhatsApp alerts when their chair is 3 minutes away.
3. Manage walk-ins, digital appointments, and UPI billing effortlessly!

Let me activate your salon right now on your smartphone in under 2 minutes!`,
  whatsappInviteTemplate: `💈 Namaste! Transform your salon operations with Engine Que. Get live queue management, automated WhatsApp customer alerts, and zero walkaway clients. Register with my partner code for an exclusive 10% discount on your first subscription: {{REFERRAL_LINK}}`,
  objectionHandling: [
    {
      objection: 'Mera salon chota hai, mujhe software ki zaroorat nahi hai.',
      response: 'Chote salon mein hi customer wait nahi karna chahta. Jab customer bahar chai peete hue queue track karega, toh aapka salon bada aur professional lagega bina kisi extra kharche ke.',
    },
    {
      objection: 'Mere barbers technology nahi samajhte.',
      response: "Isme kuch type nahi karna! Sirf ek green button dabana hai: 'Call Next'. Baaki sara WhatsApp alert aur calculation system apne aap karta hai.",
    },
    {
      objection: 'Kya iske liye internet connection compulsory hai?',
      response: 'Yeh basic 3G/4G mobile internet pe seamlessly chalta hai. Agar internet fluctuate bhi hota hai, tab bhi offline ticket counter chalu rehta hai.',
    },
  ],
  posterHeadline: 'Wait in Comfort, Never in Line',
  posterSubheadline: 'Scan QR to get your live queue number and step into your barber chair right on time.',
  posterBulletPoints: [
    'Real-time WhatsApp chair-ready alerts',
    'Digital token booking from anywhere',
    'Zero waiting room crowding',
  ],
};

export const defaultAuditLogs: AuditLog[] = [
  {
    id: 'audit-001',
    timestamp: new Date(Date.now() - 3600000 * 24).toISOString(),
    action: 'SYSTEM_BOOTSTRAP',
    actor: 'SYSTEM',
    details: 'Engine Que enterprise core initialized with multi-tenant schema.',
    category: 'SYSTEM',
  },
  {
    id: 'audit-002',
    timestamp: new Date(Date.now() - 3600000 * 4).toISOString(),
    action: 'SECURITY_AUDIT',
    actor: 'superadmin',
    details: 'SuperAdmin credentials verified and session tokens encrypted.',
    category: 'SECURITY',
  },
  {
    id: 'audit-003',
    timestamp: new Date(Date.now() - 3600000).toISOString(),
    action: 'GATEWAY_HEALTH_CHECK',
    actor: 'SYSTEM',
    details: 'Notification delivery pipeline initialized and operational.',
    category: 'CONFIG',
  },
];

export const defaultPaymentGatewaySettings: PaymentGatewaySettings = {
  id: 'default_gateway_settings',
  upiManualEnabled: true,
  upiVpa: 'salonpayments@icici',
  upiMerchantName: 'Salon Queue SaaS',
  cashEnabled: true,
  cashInstructions: 'Pay at salon head office or deposit cash to our designated bank account.',
  razorpayEnabled: false,
  razorpayKeyId: 'rzp_test_placeholder',
  razorpayKeySecret: '',
  appointmentAdvanceType: 'FIXED_TOKEN',
  appointmentTokenAmount: 100,
  appointmentPercentage: 50,
  appointmentConvenienceFee: 0,
  appointmentAllowFreeBooking: true,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

export const defaultSecuritySettings: SecuritySettings = {
  id: 'default_security_settings',
  pinMaxAttempts: 5,
  pinWindowSeconds: 900,
  loginMaxAttempts: 10,
  loginWindowSeconds: 900,
  checkinMaxAttempts: 10,
  checkinWindowSeconds: 300,
  allowedCustomOrigins: [],
  defaultCountryCode: '+91',
  allowedCountryCodes: ['+91', '+1', '+44', '+971', '+65'],
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

// In-Memory fallback store
export const memoryStore = {
  organizations: new Map<string, Organization>(),
  salons: new Map<string, Salon>(),
  stylists: new Map<string, Stylist>(),
  services: new Map<string, ServiceDefinition>(),
  tickets: new Map<string, QueueTicket>(),
  ticketSequence: new Map<string, number>(),
  stylistServiceDurations: new Map<string, number>(), // key: `${stylistId}:${serviceId}` -> durationMinutes
  staffLeaves: new Map<string, StaffLeave>(),
  plans: new Map<string, SubscriptionPlan>(),
  paymentOrders: new Map<string, PaymentOrder>(),
  organizationSubscriptions: new Map<string, OrganizationSubscription>(),
  coupons: new Map<string, Coupon>(),
  couponRedemptions: new Map<string, CouponRedemption>(),
  wallets: new Map<string, Wallet>(),
  walletTransactions: new Map<string, WalletTransaction>(),
  referralAttributions: new Map<string, ReferralAttribution>(),
  loyaltyCards: new Map<string, LoyaltyCard>(),
  loyaltyVouchers: new Map<string, LoyaltyVoucher>(),
  customerProfiles: new Map<string, CustomerGroomingProfile>(),
  appointments: new Map<string, Appointment>(),
  payoutRecords: new Map<string, SalonPayoutRecord>(),
  partners: new Map<string, Partner>(),
  partnerAttributions: new Map<string, PartnerSalonAttribution>(),
  partnerLedger: new Map<string, PartnerWalletLedgerEntry>(),
  partnerPayouts: new Map<string, PartnerPayoutRequest>(),
  partnerNotifications: new Map<string, PartnerNotification>(),
  partnerProgramSettings: { ...defaultPartnerProgramSettings } as PartnerProgramSettings,
  partnerMarketingContent: { ...defaultPartnerMarketingContent } as PartnerMarketingContent,
  gatewaySettings: { ...defaultPaymentGatewaySettings } as PaymentGatewaySettings,
  securitySettings: { ...defaultSecuritySettings } as SecuritySettings,
  settings: JSON.parse(JSON.stringify(defaultPlatformSettings)) as PlatformSettings,
  auditLogs: [...defaultAuditLogs] as AuditLog[],
  maintenanceMode: {
    active: false,
    message: 'System operational.',
    activatedAt: null as string | null,
  } as MaintenanceMode,
};

// Salon catalog in-memory TTL cache (60 seconds)
export interface SalonCacheEntry {
  salon: Salon;
  cachedAt: number;
}
export const salonCache = new Map<string, SalonCacheEntry>();
export const CACHE_TTL_MS = 60000;

export function mapSalonRow(salonRow: any, stylistRows: any[] = [], serviceRows: any[] = []): Salon {
  return {
    id: salonRow.id,
    organizationId: salonRow.organization_id || null,
    name: salonRow.name,
    slug: salonRow.slug,
    phone: salonRow.phone,
    operatingMode: salonRow.operating_mode,
    countryCode: salonRow.country_code,
    currency: salonRow.currency,
    address: salonRow.address,
    upiPaymentId: salonRow.upi_payment_id,
    tagline: salonRow.tagline || undefined,
    about: salonRow.about || undefined,
    email: salonRow.email || undefined,
    whatsappPhone: salonRow.whatsapp_phone || undefined,
    googleMapsUrl: salonRow.google_maps_url || undefined,
    instagramHandle: salonRow.instagram_handle || undefined,
    operatingHours: salonRow.operating_hours || undefined,
    amenities: typeof salonRow.amenities === 'string' ? JSON.parse(salonRow.amenities) : (salonRow.amenities || undefined),
    announcement: salonRow.announcement || undefined,
    announcementActive: Boolean(salonRow.announcement_active),
    wifiSsid: salonRow.wifi_ssid || undefined,
    wifiPassword: salonRow.wifi_password || undefined,
    enableLoungeWifi: salonRow.enable_lounge_wifi !== undefined && salonRow.enable_lounge_wifi !== null ? Boolean(salonRow.enable_lounge_wifi) : true,
    enableScreenWakeLock: salonRow.enable_screen_wake_lock !== undefined && salonRow.enable_screen_wake_lock !== null ? Boolean(salonRow.enable_screen_wake_lock) : true,
    loyaltyEnabled: salonRow.loyalty_enabled !== undefined && salonRow.loyalty_enabled !== null ? Boolean(salonRow.loyalty_enabled) : true,
    loyaltyStampGoal: salonRow.loyalty_stamp_goal ? Number(salonRow.loyalty_stamp_goal) : 6,
    loyaltyRewardServiceId: salonRow.loyalty_reward_service_id || undefined,
    loyaltyRewardServiceName: salonRow.loyalty_reward_service_name || undefined,
    loyaltyCooldownHours: salonRow.loyalty_cooldown_hours ? Number(salonRow.loyalty_cooldown_hours) : 4,
    loyaltyVoucherValidityDays: salonRow.loyalty_voucher_validity_days ? Number(salonRow.loyalty_voucher_validity_days) : 90,
    loyaltyReferrerBonus: salonRow.loyalty_referrer_bonus !== undefined && salonRow.loyalty_referrer_bonus !== null ? Number(salonRow.loyalty_referrer_bonus) : 50,
    loyaltyRefereeDiscount: salonRow.loyalty_referee_discount !== undefined && salonRow.loyalty_referee_discount !== null ? Number(salonRow.loyalty_referee_discount) : 50,
    loyaltyRewardDescription: salonRow.loyalty_reward_description || 'Free Haircut or Beard Grooming',
    timezone: salonRow.timezone || DEFAULT_TIMEZONE,
    closingTime: salonRow.closing_time || DEFAULT_CLOSING_TIME,
    autoExpireEnabled: salonRow.auto_expire_enabled !== undefined && salonRow.auto_expire_enabled !== null ? Boolean(salonRow.auto_expire_enabled) : true,
    expiryOverrideEnabled: salonRow.expiry_override_enabled !== undefined && salonRow.expiry_override_enabled !== null ? Boolean(salonRow.expiry_override_enabled) : false,
    createdAt: salonRow.created_at,
    stylists: stylistRows.map((r: any) => ({
      id: r.id,
      salonId: r.salon_id,
      name: r.name,
      phone: r.phone,
      isActive: Boolean(r.is_active),
      historicalAvgDurationMinutes: r.historical_avg_duration_minutes,
      customAvgDurationMinutes: r.custom_avg_duration_minutes || null,
    })),
    services: serviceRows.map((r: any) => ({
      id: r.id,
      salonId: r.salon_id,
      name: r.name,
      basePrice: Number(r.base_price),
      estimatedDurationMinutes: Number(r.estimated_duration_minutes),
      pricingType: r.pricing_type || 'FIXED',
      isAddOn: Boolean(r.is_add_on),
      icon: r.icon,
    })),
  };
}

export async function invalidateSalonCache(salonIdOrSlug?: string, pairedIdOrSlug?: string): Promise<void> {
  const promises: Promise<any>[] = [
    cacheService.del('salons:all'),
  ];

  if (!salonIdOrSlug && !pairedIdOrSlug) {
    salonCache.clear();
    promises.push(cacheService.delPattern('salon:catalog:*'));
    await Promise.allSettled(promises);
    return;
  }

  const keysToEvict = new Set<string>();
  const addKey = (key?: string | null) => {
    if (key) keysToEvict.add(key);
  };

  addKey(salonIdOrSlug);
  addKey(pairedIdOrSlug);

  // Read cached entries BEFORE deleting so paired id/slug eviction actually runs
  for (const key of Array.from(keysToEvict)) {
    const entry = salonCache.get(key);
    if (entry) {
      addKey(entry.salon.id);
      addKey(entry.salon.slug);
    }
  }

  for (const [key, val] of salonCache.entries()) {
    if (keysToEvict.has(val.salon.id) || keysToEvict.has(val.salon.slug)) {
      addKey(key);
      addKey(val.salon.id);
      addKey(val.salon.slug);
    }
  }

  // Also check memoryStore to invalidate both id and slug
  for (const key of Array.from(keysToEvict)) {
    const memorySalon = memoryStore.salons.get(key);
    if (memorySalon) {
      addKey(memorySalon.id);
      addKey(memorySalon.slug);
    }
  }

  // Cross-reference MySQL to guarantee both id and slug keys are purged in distributed cache
  if (isMySqlConnected && salonIdOrSlug) {
    try {
      const db = getDb();
      const [rows]: any = await db.query(
        'SELECT id, slug FROM salons WHERE id = ? OR slug = ? LIMIT 1',
        [salonIdOrSlug, salonIdOrSlug]
      );
      if (Array.isArray(rows) && rows.length > 0) {
        addKey(rows[0].id);
        addKey(rows[0].slug);
      }
    } catch {}
  }

  for (const key of keysToEvict) {
    salonCache.delete(key);
    promises.push(cacheService.del(`salon:catalog:${key}`));
  }

  await Promise.allSettled(promises);
}

export function resolveSalonExpiryPolicy(
  salon?: Partial<Salon> | null,
  settings?: Partial<PlatformSettings> | null
): SalonExpiryPolicy {
  const activeSettings = settings || memoryStore.settings || defaultPlatformSettings;
  const platformTimezone = resolveValidTimeZone(
    activeSettings.general?.defaultTimezone || defaultPlatformSettings.general.defaultTimezone
  );
  const platformClosingTime = safeNormalizeClosingTime(
    activeSettings.engine?.defaultClosingTime,
    defaultPlatformSettings.engine.defaultClosingTime
  );
  const platformAutoExpireEnabled =
    activeSettings.engine?.defaultQueueAutoExpireEnabled !== undefined
      ? Boolean(activeSettings.engine.defaultQueueAutoExpireEnabled)
      : defaultPlatformSettings.engine.defaultQueueAutoExpireEnabled;

  if (salon?.expiryOverrideEnabled) {
    const timezone =
      salon.timezone && isValidTimeZone(salon.timezone)
        ? salon.timezone.trim()
        : platformTimezone;
    const closingTime = safeNormalizeClosingTime(salon.closingTime, platformClosingTime);
    const autoExpireEnabled =
      salon.autoExpireEnabled !== undefined && salon.autoExpireEnabled !== null
        ? Boolean(salon.autoExpireEnabled)
        : platformAutoExpireEnabled;
    return {
      autoExpireEnabled,
      closingTime,
      timezone,
      source: 'SALON_OVERRIDE',
      isNightShiftCutoff: isNightShiftCutoff(closingTime),
    };
  }

  return {
    autoExpireEnabled: platformAutoExpireEnabled,
    closingTime: platformClosingTime,
    timezone: platformTimezone,
    source: 'PLATFORM_DEFAULT',
    isNightShiftCutoff: isNightShiftCutoff(platformClosingTime),
  };
}

export async function persistPlatformSettingsToMySql(settings: PlatformSettings): Promise<void> {
  if (!isMySqlConnected) return;
  const db = getDb();
  await db.query(
    `INSERT INTO platform_settings (id, settings, landing_page_config)
     VALUES ('default', ?, ?)
     ON DUPLICATE KEY UPDATE settings = VALUES(settings), landing_page_config = VALUES(landing_page_config)`,
    [JSON.stringify(settings), JSON.stringify(settings.landingPageConfig || null)]
  );
}

export async function loadPlatformSettingsFromMySql(): Promise<void> {
  if (!isMySqlConnected) return;
  try {
    const db = getDb();
    const [rows]: any = await db.query(
      `SELECT settings, landing_page_config FROM platform_settings WHERE id = 'default' LIMIT 1`
    );
    if (Array.isArray(rows) && rows.length > 0) {
      const parsed =
        typeof rows[0].settings === 'string' ? JSON.parse(rows[0].settings) : rows[0].settings;
      const landing = rows[0].landing_page_config
        ? typeof rows[0].landing_page_config === 'string'
          ? JSON.parse(rows[0].landing_page_config)
          : rows[0].landing_page_config
        : undefined;
      if (parsed && typeof parsed === 'object') {
        memoryStore.settings = {
          ...JSON.parse(JSON.stringify(defaultPlatformSettings)),
          ...parsed,
          general: { ...defaultPlatformSettings.general, ...(parsed.general || {}) },
          appearance: { ...defaultPlatformSettings.appearance, ...(parsed.appearance || {}) },
          engine: { ...defaultPlatformSettings.engine, ...(parsed.engine || {}) },
          gateway: { ...defaultPlatformSettings.gateway, ...(parsed.gateway || {}) },
          b2bReferral: { ...defaultPlatformSettings.b2bReferral!, ...(parsed.b2bReferral || {}) },
          media: { ...defaultPlatformSettings.media!, ...(parsed.media || {}) },
          landingPageConfig:
            landing || parsed.landingPageConfig || defaultPlatformSettings.landingPageConfig,
        };
      }
    }
  } catch {
    // Non-fatal if platform_settings table is not yet migrated
  }
}

export function updatePlatformSettings(updates: Partial<PlatformSettings>): PlatformSettings {
  let nextTimezone: string | undefined;
  if (updates.general?.defaultTimezone !== undefined) {
    const tz = String(updates.general.defaultTimezone).trim();
    if (!isValidTimeZone(tz)) {
      throw new Error(
        `Invalid defaultTimezone "${updates.general.defaultTimezone}": expected a valid IANA timezone.`
      );
    }
    nextTimezone = tz;
  }

  let nextClosingTime: string | undefined;
  if (updates.engine?.defaultClosingTime !== undefined) {
    nextClosingTime = normalizeClosingTime(updates.engine.defaultClosingTime);
  }

  if (updates.general) {
    memoryStore.settings.general = {
      ...defaultPlatformSettings.general,
      ...memoryStore.settings.general,
      ...updates.general,
      ...(nextTimezone !== undefined ? { defaultTimezone: nextTimezone } : {}),
    };
  }
  if (updates.appearance) {
    memoryStore.settings.appearance = {
      ...memoryStore.settings.appearance,
      ...updates.appearance,
    };
  }
  if (updates.engine) {
    memoryStore.settings.engine = {
      ...defaultPlatformSettings.engine,
      ...memoryStore.settings.engine,
      ...updates.engine,
      ...(nextClosingTime !== undefined ? { defaultClosingTime: nextClosingTime } : {}),
    };
  }
  if (updates.gateway) {
    memoryStore.settings.gateway = { ...memoryStore.settings.gateway, ...updates.gateway };
  }
  if (updates.b2bReferral) {
    memoryStore.settings.b2bReferral = {
      ...(memoryStore.settings.b2bReferral || {
        commissionPercent: 30,
        refereeDiscountPercent: 20,
        enabled: true,
      }),
      ...updates.b2bReferral,
    };
  }
  if (updates.pwa) {
    memoryStore.settings.pwa = {
      ...(memoryStore.settings.pwa || { autoInstallPrompt: false }),
      ...updates.pwa,
    };
  }
  if (updates.media) {
    const prev = memoryStore.settings.media || defaultPlatformSettings.media!;
    const rawAvifQ = updates.media.avifQuality ?? prev.avifQuality;
    const rawWebpQ = updates.media.webpQuality ?? prev.webpQuality;
    memoryStore.settings.media = {
      ...defaultPlatformSettings.media!,
      ...prev,
      ...updates.media,
      avifQuality: Math.min(80, Math.max(35, Math.round(Number(rawAvifQ) || 54))),
      webpQuality: Math.min(95, Math.max(50, Math.round(Number(rawWebpQ) || 82))),
    };
  }
  if (updates.landingPageConfig) {
    memoryStore.settings.landingPageConfig = {
      ...(memoryStore.settings.landingPageConfig || defaultPlatformSettings.landingPageConfig!),
      ...updates.landingPageConfig,
    };
  }
  if (updates.mobileApps) {
    memoryStore.settings.mobileApps = updates.mobileApps;
  }
  if (updates.mobileClients) {
    memoryStore.settings.mobileClients = updates.mobileClients;
  }

  salonCache.clear();
  invalidateSalonCache().catch(() => {});

  if (isMySqlConnected) {
    persistPlatformSettingsToMySql(memoryStore.settings).catch(() => {});
  }

  return JSON.parse(JSON.stringify(memoryStore.settings));
}

export function toMySqlDatetime(val?: string | Date | null): string | null {
  if (!val) return null;
  const d = typeof val === 'string' ? new Date(val) : val;
  if (isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 19).replace('T', ' ');
}

export function toIsoStringSafe(val?: string | Date | null): string | null {
  if (!val) return null;
  if (val instanceof Date) return val.toISOString();
  const s = String(val).trim();
  if (!s) return null;
  // If MySQL DATETIME string like '2026-11-07 15:58:09' without timezone offset or Z
  if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(\.\d+)?$/.test(s)) {
    return s.replace(' ', 'T') + 'Z';
  }
  return s;
}

export function seedDemoData() {
  salonCache.clear();
  cacheService.clearSync();
  cacheService.clear().catch(() => {});
  memoryStore.tickets.clear();
  memoryStore.ticketSequence.clear();
  memoryStore.salons.clear();
  memoryStore.stylists.clear();
  memoryStore.services.clear();
  memoryStore.stylistServiceDurations.clear();
  memoryStore.staffLeaves.clear();
  memoryStore.organizations.clear();
  memoryStore.plans.clear();
  memoryStore.appointments.clear();
  memoryStore.payoutRecords.clear();
  memoryStore.partners.clear();
  memoryStore.partnerAttributions.clear();
  memoryStore.partnerLedger.clear();
  memoryStore.partnerPayouts.clear();
  memoryStore.partnerNotifications.clear();
  memoryStore.settings = JSON.parse(JSON.stringify(defaultPlatformSettings));
  memoryStore.auditLogs = [...defaultAuditLogs];
  memoryStore.maintenanceMode = {
    active: false,
    message: 'System operational.',
    activatedAt: null,
  };

  // Seed Plans
  const demoPlans: SubscriptionPlan[] = [
    {
      id: 'plan-starter-01',
      name: 'Solo Traditional Barber',
      slug: 'solo-barber',
      badge: 'Starter',
      description: 'Perfect for single-chair barbers and independent grooming stations.',
      price1m: 499,
      price3m: 1347,
      price6m: 2515,
      price1y: 4192,
      discountPct3m: 10,
      discountPct6m: 16,
      discountPct1y: 30,
      cycle1mEnabled: true,
      cycle3mEnabled: true,
      cycle6mEnabled: true,
      cycle1yEnabled: true,
      maxBranches: 1,
      maxStylistsPerBranch: 1,
      features: [
        'station_chair_transfers',
        'station_soft_bump',
        'station_hold_pause',
        'digital_storefront',
      ],
      status: 'ACTIVE',
      isFeatured: false,
      sortOrder: 1,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
    {
      id: 'plan-pro-01',
      name: 'Growth Studio Pro',
      slug: 'growth-studio-pro',
      badge: 'Most Popular',
      description: 'Ideal for fast-paced multi-chair barbershops with TV departure mirrors and speed calibration.',
      price1m: 1499,
      price3m: 4047,
      price6m: 7555,
      price1y: 12592,
      discountPct3m: 10,
      discountPct6m: 16,
      discountPct1y: 30,
      cycle1mEnabled: true,
      cycle3mEnabled: true,
      cycle6mEnabled: true,
      cycle1yEnabled: true,
      maxBranches: 3,
      maxStylistsPerBranch: 10,
      features: [
        'station_chair_transfers',
        'station_soft_bump',
        'station_hold_pause',
        'tv_departure_mirror',
        'whatsapp_sms_notifications',
        'staff_shift_analytics',
        'stylist_duration_overrides',
        'digital_storefront',
        'custom_coupons',
      ],
      status: 'ACTIVE',
      isFeatured: true,
      sortOrder: 2,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
    {
      id: 'plan-enterprise-01',
      name: 'Franchise Scale',
      slug: 'franchise-scale',
      badge: 'Enterprise',
      description: 'Full-featured suite for luxury salon chains, franchises, and regional grooming centers.',
      price1m: 4999,
      price3m: 13497,
      price6m: 25195,
      price1y: 41992,
      discountPct3m: 10,
      discountPct6m: 16,
      discountPct1y: 30,
      cycle1mEnabled: true,
      cycle3mEnabled: true,
      cycle6mEnabled: true,
      cycle1yEnabled: true,
      maxBranches: 10,
      maxStylistsPerBranch: 20,
      features: [
        'station_chair_transfers',
        'station_soft_bump',
        'station_hold_pause',
        'tv_departure_mirror',
        'whatsapp_sms_notifications',
        'staff_shift_analytics',
        'stylist_duration_overrides',
        'staff_leave_recovery',
        'customer_loyalty_stamps',
        'consumer_referrals',
        'digital_storefront',
        'custom_coupons',
      ],
      status: 'ACTIVE',
      isFeatured: false,
      sortOrder: 3,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
  ];

  for (const plan of demoPlans) {
    memoryStore.plans.set(plan.id, plan);
    memoryStore.plans.set(plan.slug, plan);
  }

  // 0. Seed Organizations
  const rameshOrg: Organization = {
    id: 'org-ramesh',
    name: 'Ramesh Traditional Grooming',
    slug: 'ramesh-grooming',
    tier: 'STARTER',
    planId: 'plan-starter-01',
    maxBranches: 1,
    maxStylistsPerBranch: 1,
    createdAt: new Date(),
  };

  memoryStore.organizations.set(rameshOrg.id, rameshOrg);
  memoryStore.organizations.set(rameshOrg.slug, rameshOrg);

  // 1. Primary Operating Salon
  const ruralSalon: Salon = {
    id: 'salon-rural-01',
    organizationId: rameshOrg.id,
    name: 'Ramesh Traditional Barber',
    slug: 'ramesh-barber',
    phone: '+91 98765 43210',
    countryCode: '+91',
    currency: 'INR',
    address: 'Near Main Market, Central Point',
    upiPaymentId: 'rameshbarber@upi',
    tagline: 'Authentic Traditional Barbering, Hot Towel Shaves & Grooming Excellence',
    about: 'Serving the central community with master craftsmanship, hygienic tools, and unmatched traditional hospitality. Whether you need a sharp executive cut, clean razor shave, or a relaxing champi, we ensure you leave refreshed without endless waiting.',
    email: 'contact@rameshbarber.com',
    whatsappPhone: '+91 98765 43210',
    googleMapsUrl: 'https://maps.google.com/?q=Main+Market+Central+Point',
    instagramHandle: '@rameshbarber',
    operatingHours: 'Mon - Sat: 8:00 AM – 9:00 PM | Sun: 8:00 AM – 2:00 PM',
    amenities: [
      'Air Conditioned',
      'High-Speed Wi-Fi',
      'Complimentary Chai',
      'UPI & Cards Accepted',
      '100% Sanitized Tools',
      'Kids & Family Friendly',
    ],
    announcement: '',
    announcementActive: false,
    timezone: DEFAULT_TIMEZONE,
    closingTime: DEFAULT_CLOSING_TIME,
    autoExpireEnabled: true,
    expiryOverrideEnabled: false,
    createdAt: new Date(),
    stylists: [],
    services: [],
  };

  const rameshStylist: Stylist = {
    id: 'stylist-ramesh-01',
    salonId: ruralSalon.id,
    name: 'Ramesh Kumar',
    phone: '+91 98765 43210',
    isActive: true,
    historicalAvgDurationMinutes: 20,
    currentTicketId: null,
  };

  const sureshStylist: Stylist = {
    id: 'stylist-suresh-02',
    salonId: ruralSalon.id,
    name: 'Suresh Verma',
    phone: '+91 98765 43211',
    isActive: true,
    historicalAvgDurationMinutes: 25,
    currentTicketId: null,
  };

  const ruralServices: ServiceDefinition[] = [
    { id: 'srv-r-1', salonId: ruralSalon.id, name: 'Haircut (बाल कटिंग)', basePrice: 80, estimatedDurationMinutes: 20, isAddOn: false, icon: '✂️' },
    { id: 'srv-r-2', salonId: ruralSalon.id, name: 'Clean Shave (दाढ़ी शेव)', basePrice: 40, estimatedDurationMinutes: 15, isAddOn: false, icon: '🪒' },
    { id: 'srv-r-3', salonId: ruralSalon.id, name: 'Hair Cut + Shave Combo', basePrice: 110, estimatedDurationMinutes: 30, isAddOn: false, icon: '💈' },
    { id: 'srv-r-4', salonId: ruralSalon.id, name: 'Beard Styling & Trim', basePrice: 30, estimatedDurationMinutes: 10, isAddOn: true, icon: '🧔' },
    { id: 'srv-r-5', salonId: ruralSalon.id, name: 'Head Massage / Champy (चम्पी)', basePrice: 50, estimatedDurationMinutes: 15, isAddOn: true, icon: '💆' },
  ];

  ruralSalon.stylists = [rameshStylist];
  ruralSalon.services = ruralServices;

  // Save in memory
  memoryStore.salons.set(ruralSalon.id, ruralSalon);
  memoryStore.salons.set(ruralSalon.slug, ruralSalon);

  for (const s of ruralSalon.stylists) memoryStore.stylists.set(s.id, s);
  for (const s of ruralServices) memoryStore.services.set(s.id, s);

  memoryStore.ticketSequence.set(ruralSalon.id, 100);

  // Sync to MySQL if connected
  if (isMySqlConnected) {
    syncDemoToMySql([ruralSalon]).catch((e) =>
      console.warn('[MySQL Seed Warning]', e.message)
    );
  }
}

export async function syncDemoToMySql(salons: Salon[]) {
  const db = getDb();

  // Sync Plans first
  for (const plan of memoryStore.plans.values()) {
    await db.query(
      `INSERT INTO subscription_plans (
        id, name, slug, badge, description,
        price_1m, price_3m, price_6m, price_1y,
        discount_pct_3m, discount_pct_6m, discount_pct_1y,
        cycle_1m_enabled, cycle_3m_enabled, cycle_6m_enabled, cycle_1y_enabled,
        max_branches, max_stylists_per_branch, features,
        status, is_featured, sort_order
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
        name=VALUES(name), badge=VALUES(badge), description=VALUES(description),
        price_1m=VALUES(price_1m), price_3m=VALUES(price_3m), price_6m=VALUES(price_6m), price_1y=VALUES(price_1y),
        discount_pct_3m=VALUES(discount_pct_3m), discount_pct_6m=VALUES(discount_pct_6m), discount_pct_1y=VALUES(discount_pct_1y),
        cycle_1m_enabled=VALUES(cycle_1m_enabled), cycle_3m_enabled=VALUES(cycle_3m_enabled), cycle_6m_enabled=VALUES(cycle_6m_enabled), cycle_1y_enabled=VALUES(cycle_1y_enabled),
        max_branches=VALUES(max_branches), max_stylists_per_branch=VALUES(max_stylists_per_branch), features=VALUES(features),
        status=VALUES(status), is_featured=VALUES(is_featured), sort_order=VALUES(sort_order)`,
      [
        plan.id, plan.name, plan.slug, plan.badge || null, plan.description || null,
        plan.price1m, plan.price3m ?? null, plan.price6m ?? null, plan.price1y ?? null,
        plan.discountPct3m, plan.discountPct6m, plan.discountPct1y,
        plan.cycle1mEnabled, plan.cycle3mEnabled, plan.cycle6mEnabled, plan.cycle1yEnabled,
        plan.maxBranches, plan.maxStylistsPerBranch, JSON.stringify(plan.features),
        plan.status, plan.isFeatured, plan.sortOrder
      ]
    );
  }

  // Sync Organizations
  for (const org of memoryStore.organizations.values()) {
    await db.query(
      `INSERT INTO organizations (id, name, slug, tier, plan_id, max_branches, max_stylists_per_branch)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
        name=VALUES(name), tier=VALUES(tier), plan_id=VALUES(plan_id),
        max_branches=VALUES(max_branches), max_stylists_per_branch=VALUES(max_stylists_per_branch)`,
      [org.id, org.name, org.slug, org.tier, org.planId || null, org.maxBranches, org.maxStylistsPerBranch]
    );
  }

  for (const salon of salons) {
    await db.query(
      `INSERT INTO salons (id, organization_id, name, slug, phone, operating_mode, country_code, currency, address, upi_payment_id, timezone, closing_time, auto_expire_enabled, expiry_override_enabled)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE name=VALUES(name), organization_id=VALUES(organization_id), operating_mode=VALUES(operating_mode)`,
      [
        salon.id,
        salon.organizationId || null,
        salon.name,
        salon.slug,
        salon.phone,
        salon.operatingMode || null,
        salon.countryCode,
        salon.currency,
        salon.address || null,
        salon.upiPaymentId || null,
        salon.timezone || DEFAULT_TIMEZONE,
        salon.closingTime || DEFAULT_CLOSING_TIME,
        salon.autoExpireEnabled !== false,
        Boolean(salon.expiryOverrideEnabled),
      ]
    );

    for (const st of salon.stylists) {
      await db.query(
        `INSERT INTO stylists (id, salon_id, name, phone, is_active, historical_avg_duration_minutes)
         VALUES (?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE name=VALUES(name), is_active=VALUES(is_active)`,
        [st.id, st.salonId, st.name, st.phone, st.isActive, st.historicalAvgDurationMinutes]
      );
    }

    for (const srv of salon.services) {
      await db.query(
        `INSERT INTO services (id, salon_id, name, base_price, estimated_duration_minutes, is_add_on, icon)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE name=VALUES(name), base_price=VALUES(base_price)`,
        [srv.id, srv.salonId, srv.name, srv.basePrice, srv.estimatedDurationMinutes, srv.isAddOn, srv.icon || null]
      );
    }
  }
}
