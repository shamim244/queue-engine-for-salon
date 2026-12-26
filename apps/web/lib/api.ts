export function getApiBaseUrl(): string {
  if (typeof window !== "undefined" && window.location?.hostname) {
    const hostname = window.location.hostname;
    // When running locally on localhost or 127.0.0.1, always target local Elysia backend directly
    if (hostname === "localhost" || hostname === "127.0.0.1") {
      return process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001";
    }

    // On remote domains, if an explicit remote API URL is specified, honor it
    if (process.env.NEXT_PUBLIC_API_URL && !process.env.NEXT_PUBLIC_API_URL.includes("localhost")) {
      return process.env.NEXT_PUBLIC_API_URL;
    }

    // In production behind reverse proxy, use relative URL so Nginx/Next handles /api/
    return "";
  }

  return process.env.INTERNAL_API_URL || process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001";
}

export function getWsBaseUrl(): string {
  if (typeof window !== "undefined" && window.location) {
    const { protocol, host, hostname } = window.location;
    const isLocalhost = hostname === "localhost" || hostname === "127.0.0.1";
    const isLanIp = /^(\d{1,3}\.){3}\d{1,3}$/.test(hostname) || hostname.startsWith("192.168.") || hostname.startsWith("10.");

    // 1. If explicit NEXT_PUBLIC_WS_URL is provided:
    if (process.env.NEXT_PUBLIC_WS_URL) {
      const explicitWsUrl = process.env.NEXT_PUBLIC_WS_URL.trim();

      // If client is on localhost, always honor explicit WS URL
      if (isLocalhost) {
        return explicitWsUrl;
      }

      // If client is on a local network IP over HTTP, substitute localhost with client hostname to reach Bun API directly
      if (isLanIp && protocol === "http:" && explicitWsUrl.includes("localhost:3001")) {
        return explicitWsUrl.replace("localhost", hostname);
      }

      // If client is on a remote domain and NEXT_PUBLIC_WS_URL points to a real remote host (not localhost), honor it directly
      if (!explicitWsUrl.includes("localhost") && !explicitWsUrl.includes("127.0.0.1")) {
        return explicitWsUrl;
      }
    }

    // 2. On localhost without explicit override, default to local Bun backend
    if (isLocalhost) {
      return "ws://localhost:3001/ws";
    }

    // 3. On local network IP over HTTP without explicit override
    if (isLanIp && protocol === "http:") {
      return `ws://${hostname}:3001/ws`;
    }

    // 4. On remote domain behind SSL (prevents mobile mixed-content block)
    const wsProtocol = protocol === "https:" ? "wss:" : "ws:";
    return `${wsProtocol}//${host}/ws`;
  }

  return process.env.NEXT_PUBLIC_WS_URL || "ws://localhost:3001/ws";
}

export const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001";
export const WS_BASE_URL =
  process.env.NEXT_PUBLIC_WS_URL || "ws://localhost:3001/ws";

export interface Stylist {
  id: string;
  salonId: string;
  name: string;
  phone?: string;
  pin?: string;
  userId?: string;
  isAvailable?: boolean;
  isActive?: boolean;
  isOwner?: boolean;
  currentTicketId?: string | null;
  avgDurationMinutes?: number;
  historicalAvgDurationMinutes?: number;
}

export interface StaffLeave {
  id: string;
  salonId: string;
  stylistId: string;
  leaveDate: string;
  endDate?: string | null;
  reason?: string | null;
  status: "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED";
  appliedBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface StaffAbsencePayload {
  stylistId: string;
  action: "UNIVERSAL_FAST_LINE" | "REASSIGN_STYLIST";
  targetStylistId?: string;
  reason?: string;
}

export interface Service {
  id: string;
  salonId: string;
  name: string;
  basePrice: number;
  estimatedDurationMinutes: number;
  pricingType: "FIXED" | "STARTING_AT" | "FLEXIBLE_CHAIR";
  isAddOn: boolean;
  icon?: string;
}

export interface SalonExpiryPolicy {
  autoExpireEnabled: boolean;
  closingTime: string;
  timezone: string;
  source: "PLATFORM_DEFAULT" | "SALON_OVERRIDE";
  isNightShiftCutoff: boolean;
}

export interface SalonExpiryPolicyResponse {
  success: boolean;
  effectivePolicy?: SalonExpiryPolicy;
  effectiveExpiryPolicy?: SalonExpiryPolicy;
  platformDefaults?: {
    autoExpireEnabled: boolean;
    closingTime: string;
    timezone: string;
  };
  salonOverride?: {
    expiryOverrideEnabled: boolean;
    timezone?: string | null;
    closingTime?: string | null;
    autoExpireEnabled?: boolean | null;
  };
  salon?: Salon;
  updatedActiveTicketsCount?: number;
}

export interface Salon {
  id: string;
  organizationId?: string | null;
  name: string;
  slug: string;
  phone: string;
  address?: string;
  operatingMode?: string;
  currency: string;
  countryCode: string;
  expiryOverrideEnabled?: boolean;
  timezone?: string;
  closingTime?: string;
  autoExpireEnabled?: boolean;
  effectiveExpiryPolicy?: SalonExpiryPolicy;
  upiPaymentId?: string;
  tagline?: string;
  about?: string;
  email?: string;
  whatsappPhone?: string;
  googleMapsUrl?: string;
  instagramHandle?: string;
  operatingHours?: string;
  amenities?: string[];
  announcement?: string;
  announcementActive?: boolean;
  status?: "ACTIVE" | "SUSPENDED" | "MAINTENANCE";
  wifiSsid?: string;
  wifiPassword?: string;
  enableLoungeWifi?: boolean;
  enableScreenWakeLock?: boolean;
  loyaltyEnabled?: boolean;
  loyaltyStampGoal?: number;
  loyaltyReferrerBonus?: number;
  loyaltyRefereeDiscount?: number;
  loyaltyRewardDescription?: string;
  stylists: Stylist[];
  services: Service[];
  createdAt?: string;
}

export type BillingCycle = '1m' | '3m' | '6m' | '1y';

export type PlanStatus = 'ACTIVE' | 'DRAFT' | 'ARCHIVED';

export interface SubscriptionPlan {
  id: string;
  name: string;
  slug: string;
  badge?: string | null;
  description?: string | null;
  price1m: number;
  price3m?: number | null;
  price6m?: number | null;
  price1y?: number | null;
  discountPct3m: number;
  discountPct6m: number;
  discountPct1y: number;
  cycle1mEnabled: boolean;
  cycle3mEnabled: boolean;
  cycle6mEnabled: boolean;
  cycle1yEnabled: boolean;
  maxBranches: number;
  maxStylistsPerBranch: number;
  features: string[];
  status: PlanStatus;
  isFeatured: boolean;
  sortOrder: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface CreatePlanPayload {
  name: string;
  slug?: string;
  badge?: string | null;
  description?: string | null;
  price1m: number;
  price3m?: number | null;
  price6m?: number | null;
  price1y?: number | null;
  discountPct3m?: number | null;
  discountPct6m?: number | null;
  discountPct1y?: number | null;
  cycle1mEnabled?: boolean;
  cycle3mEnabled?: boolean;
  cycle6mEnabled?: boolean;
  cycle1yEnabled?: boolean;
  maxBranches: number;
  maxStylistsPerBranch: number;
  features: string[];
  status?: PlanStatus;
  isFeatured?: boolean;
  sortOrder?: number;
}

export type PaymentProvider = "UPI_QR" | "CASH" | "RAZORPAY" | "WALLET";

export type PaymentTargetType = "SUBSCRIPTION" | "QUEUE_TICKET" | "WALLET_TOPUP";

export type PaymentOrderStatus =
  | "PENDING"
  | "PENDING_APPROVAL"
  | "COMPLETED"
  | "FAILED"
  | "EXPIRED"
  | "REFUNDED"
  | "REJECTED";

export interface PaymentGatewayConfig {
  upiManualEnabled: boolean;
  upiVpa: string;
  upiMerchantName: string;
  cashEnabled: boolean;
  cashInstructions: string;
  razorpayEnabled: boolean;
  razorpayKeyId?: string;
  razorpayKeySecret?: string;
  appointmentAdvanceType?: "FREE" | "FIXED_TOKEN" | "PERCENTAGE" | "FULL";
  appointmentTokenAmount?: number;
  appointmentPercentage?: number;
  appointmentConvenienceFee?: number;
  appointmentAllowFreeBooking?: boolean;
}

export interface PaymentOrder {
  id: string;
  targetType: PaymentTargetType;
  targetId: string;
  organizationId?: string | null;
  organizationName?: string | null;
  salonId?: string | null;
  customerId?: string | null;
  amount: number;
  currency: string;
  provider: PaymentProvider;
  providerOrderId?: string | null;
  transactionRef?: string | null;
  utrNumber?: string | null;
  paymentProofNote?: string | null;
  reviewedBy?: string | null;
  reviewedAt?: string | null;
  rejectionReason?: string | null;
  status: PaymentOrderStatus;
  paymentData?: Record<string, any> | null;
  metadata?: Record<string, any> | null;
  expiresAt: string;
  completedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PaymentOrderResult {
  orderId: string;
  provider: PaymentProvider;
  amount: number;
  currency: string;
  expiresAt: string;
  paymentData: {
    upiString?: string;
    upiIntentUrl?: string;
    vpa?: string;
    payeeName?: string;
    razorpayOrderId?: string;
    razorpayKeyId?: string;
    cashInstructions?: string;
    [key: string]: any;
  };
}

export interface OrganizationSubscription {
  id: string;
  organizationId: string;
  planId: string;
  cycle: BillingCycle | "custom";
  startsAt: string;
  expiresAt: string;
  basePrice: number;
  couponId?: string | null;
  couponDiscount: number;
  walletDeducted: number;
  netAmountPaid: number;
  paymentMethod: string;
  paymentOrderId?: string | null;
  transactionRef?: string | null;
  status: "ACTIVE" | "EXPIRED" | "CANCELLED" | "GRACE_PERIOD";
  createdAt: string;
  updatedAt: string;
}

export type CouponTargetType = "SUBSCRIPTION" | "SALON_SERVICE";
export type CouponDiscountType = "PERCENT" | "FLAT";
export type CouponStatus = "ACTIVE" | "INACTIVE" | "EXPIRED";

export interface Coupon {
  id: string;
  code: string;
  targetType: CouponTargetType;
  organizationId?: string | null;
  salonId?: string | null;
  discountType: CouponDiscountType;
  discountValue: number;
  maxDiscountAmount?: number | null;
  minOrderAmount: number;
  maxUses?: number | null;
  usedCount: number;
  maxUsesPerUser: number;
  isFirstTimeOnly?: boolean;
  validFrom: string;
  validUntil?: string | null;
  status: CouponStatus;
  createdAt?: string;
  updatedAt?: string;
}

export interface ApplyCouponInput {
  code: string;
  targetType: CouponTargetType;
  orderAmount: number;
  userId?: string | null;
  organizationId?: string | null;
  salonId?: string | null;
}

export interface ApplyCouponResult {
  valid: boolean;
  message?: string;
  coupon?: {
    id: string;
    code: string;
    discountType: CouponDiscountType;
    discountValue: number;
    maxDiscountAmount?: number | null;
  };
  discountAmount: number;
  netPayable: number;
}

export interface CreateCouponPayload {
  code: string;
  targetType: CouponTargetType;
  organizationId?: string | null;
  salonId?: string | null;
  discountType: CouponDiscountType;
  discountValue: number;
  maxDiscountAmount?: number | null;
  minOrderAmount?: number;
  maxUses?: number | null;
  maxUsesPerUser?: number;
  isFirstTimeOnly?: boolean;
  validFrom?: string;
  validUntil?: string | null;
  status?: CouponStatus;
}

export type WalletType = "OWNER" | "CONSUMER";
export type WalletTransactionType = "CREDIT" | "DEBIT";

export interface WalletTransaction {
  id: string;
  walletId: string;
  walletType: WalletType;
  ownerOrgId?: string | null;
  consumerPhone?: string | null;
  salonId?: string | null;
  type: WalletTransactionType;
  amount: number;
  balanceAfter: number;
  reason: string;
  referenceId?: string | null;
  createdAt: string;
}

export interface WalletBalanceResult {
  success: boolean;
  walletId: string;
  walletType: WalletType;
  balance: number;
  currency: string;
}

export interface ReferralStatsResult {
  success: boolean;
  code: string;
  commissionPercent?: number;
  friendDiscountPercent?: number;
  rewardCalculationBasis?: "NET_PAID" | "ORIGINAL_PRICE";
  totalReferred: number;
  convertedCount: number;
  pendingCount: number;
  totalEarned: number;
  totalFriendDiscounts: number;
  recentAttributions: Array<{
    id: string;
    referralType: string;
    referrerCode: string;
    referrerOrgId?: string | null;
    referrerOrgName?: string | null;
    referrerOrgSlug?: string | null;
    referredOrgId?: string | null;
    referredOrgName?: string | null;
    referredOrgSlug?: string | null;
    rewardAmount: number;
    originalAmount?: number;
    subscriptionDiscount?: number;
    friendDiscount?: number;
    netEligibleAmount?: number;
    rewardPercentage?: number;
    friendDiscountPercentage?: number;
    calculationBasis?: "NET_PAID" | "ORIGINAL_PRICE";
    status: string;
    createdAt: string;
  }>;
}

export interface Organization {
  id: string;
  name: string;
  slug: string;
  tier: "FREE" | "STARTER" | "PRO" | "ENTERPRISE" | "SOLO";
  planId?: string | null;
  maxBranches: number;
  maxStylistsPerBranch: number;
  allowCustomSmsGateway?: boolean;
  allowWhiteLabeling?: boolean;
  branchCount?: number;
  branches?: { id: string; name: string; slug: string; stylistsCount: number }[];
}

export interface Ticket {
  id: string;
  salonId: string;
  ticketNumber: number;
  customerName: string;
  customerPhone: string;
  serviceId: string;
  serviceName?: string;
  salonName?: string;
  salonSlug?: string;
  stylistName?: string;
  addOnIds?: string[];
  stylistId?: string | null;
  status:
    | "WAITING"
    | "CALLED"
    | "IN_SERVICE"
    | "COMPLETED"
    | "CANCELLED"
    | "NO_SHOW"
    | "EXPIRED"
    | "SUMMONED"
    | "IN_CHAIR"
    | "SOFT_BUMPED"
    | "PAUSED";
  positionInQueue: number;
  estimatedWaitMinutes: number;
  servedByStylistId?: string | null;
  callCount?: number;
  calledAt?: string | null;
  seatedAt?: string | null;
  completedAt?: string | null;
  expiresAt?: string | null;
  expiredAt?: string | null;
  doNotExpire?: boolean;
  doNotExpireBy?: string | null;
  doNotExpireAt?: string | null;
  doNotExpireReason?: string | null;
  carryOverCount?: number;
  salonDate?: string | null;
  salonTimezone?: string | null;
  appointmentId?: string | null;
  isMine?: boolean;
  totalPrice?: number;
  totalDurationMinutes?: number;
  selectedAddOns?: Array<{ id: string; name: string; price: number; durationMinutes: number }>;
  paymentStatus?: "UNPAID" | "CASH_PAID" | "ONLINE_PAID";
  createdAt: string;
  checkInTime?: string;
  notes?: string | null;
  groomingTags?: string[];
  visitCount?: number;
  lastVisitedAt?: string | null;
  lastServiceName?: string | null;
  couponCode?: string | null;
  couponDiscount?: number;
  couponId?: string | null;
  couponDiscountType?: "PERCENT" | "FLAT" | null;
  couponDiscountValue?: number | null;
  couponMaxDiscount?: number | null;
}

export interface AuthUser {
  id: string;
  username: string;
  fullName?: string | null;
  role: "SUPER_ADMIN" | "SALON_OWNER" | "BRANCH_MANAGER" | "STAFF" | "CUSTOMER";
  organizationId?: string | null;
  salonId?: string | null;
  staffId?: string | null;
  phone?: string | null;
  email?: string | null;
  pin?: string | null;
  hasPassword?: boolean;
  status: "ACTIVE" | "SUSPENDED" | "TERMINATED" | "INACTIVE";
  salonName?: string | null;
  organizationName?: string | null;
  createdAt?: string;
  lastLoginAt?: string | null;
}

export interface AuthSessionResponse {
  success: boolean;
  token: string;
  user: AuthUser;
  organization?: Organization;
  salon?: Salon;
  staff?: Stylist;
  branches?: Salon[];
}

export interface MediaDeliveryPolicy {
  enableAvifDelivery: boolean;
  enableWebpDelivery: boolean;
  enableJxlCatalog: boolean;
  avifQuality: number;
  webpQuality: number;
  clientPrecompressUploads: boolean;
}

export interface PlatformSettings {
  general: {
    platformName: string;
    supportEmail: string;
    supportPhone: string;
    defaultCurrency: string;
    defaultTimezone: string;
    defaultGracePeriodMinutes: number;
    defaultBufferMinutes: number;
  };
  appearance: {
    themeAccent: string;
    whiteLabelEnabled: boolean;
    customCssEnabled: boolean;
    tvDisplayMode: string;
  };
  engine: {
    heartbeatIntervalSeconds: number;
    watchdogTimeoutSeconds: number;
    autoSummonThresholdSeconds: number;
    ticketRetentionHours: number;
    defaultQueueAutoExpireEnabled?: boolean;
    defaultClosingTime?: string;
  };
  gateway: {
    provider: string;
    senderPhone: string;
  };
  b2bReferral?: {
    commissionPercent: number;
    refereeDiscountPercent: number;
    rewardCalculationBasis?: "NET_PAID" | "ORIGINAL_PRICE";
    maxUsesPerReferee?: number;
    enabled: boolean;
  };
  pwa?: {
    autoInstallPrompt: boolean;
  };
  media?: MediaDeliveryPolicy;
  landingPageConfig?: {
    activeTemplate: "2_5D_SCROLL" | "BENTO_OBSIDIAN" | "MINIMALIST_LUXE";
    enabledSections?: string[];
    brandName: string;
    tagline: string;
    heroBadge: string;
    heroHeadline: string;
    heroSubheadline: string;
    heroCtaText: string;
    pricingStarterMonthly: number;
    pricingProMonthly: number;
    pricingEliteMonthly: number;
    partnerCommissionPct: number;
    supportWhatsapp: string;
    supportEmail: string;
    socialInstagram: string;
    socialTwitter: string;
    socialLinkedin: string;
  };
}

export interface AdminStats {
  totalSalons: number;
  totalStylists: number;
  totalTicketsToday: number;
  socketClientsCount: number;
  uptimeSeconds: number;
  systemHealth: string;
}

export interface AuditLog {
  id: string;
  timestamp: string;
  action: string;
  actor: string;
  details: string;
  category: string;
}

export interface MaintenanceMode {
  active: boolean;
  message: string;
  activatedAt?: string | null;
}

export interface OnboardSalonPayload {
  salonName?: string;
  name?: string;
  slug?: string;
  operatingMode?: string;
  phone: string;
  address?: string;
  currency?: string;
  countryCode?: string;
  upiPaymentId?: string;
  organizationName?: string;
  organizationSlug?: string;
  tier?: "FREE" | "STARTER" | "PRO" | "ENTERPRISE" | "SOLO";
  planId?: string;
  billingCycle?: string;
  ownerUser?: {
    username: string;
    password: string;
    phone?: string;
    email?: string;
  };
  stylists?: Array<{
    name: string;
    phone?: string;
    avgDurationMinutes?: number;
    pin?: string;
  }>;
  services?: Array<{
    name: string;
    basePrice: number;
    estimatedDurationMinutes: number;
    isAddOn?: boolean;
    icon?: string;
  }>;
  partnerCode?: string;
}

const SESSION_STORAGE_KEYS = [
  "engine_token",
  "engine_session",
  "engine_partner_token",
  "engine_partner_data",
  "customer_phone",
  "customer_name",
];

const SESSION_STORAGE_PREFIXES = [
  "ticket_",
  "walkin_token_",
  "station_offline_cache_",
  "station_daily_summary_",
  "station_cash_tips_",
  "station_shift_closed_",
  "eq_owner_station:",
  "eq_cache:",
  "salon_cache_",
];

const REQUEST_TIMEOUT_MS = 15000;
const inFlightGetRequests = new Map<string, Promise<any>>();

function getCookieSecureFlag(): string {
  return typeof window !== "undefined" && window.location?.protocol === "https:"
    ? "; Secure"
    : "";
}

export function isPartnerEndpoint(endpoint: string): boolean {
  let path = endpoint;
  try {
    if (endpoint.startsWith("http://") || endpoint.startsWith("https://")) {
      path = new URL(endpoint).pathname;
    } else {
      path = endpoint.split("?")[0].split("#")[0];
    }
  } catch {
    path = endpoint.split("?")[0].split("#")[0];
  }
  if (/\/admin(?:\/|$)/.test(path)) return false;
  return /(?:^|\/)partners(?:\/|$)/.test(path);
}

export function pickPublicSalonCache(salon: Salon): Salon {
  return {
    id: salon.id,
    name: salon.name,
    slug: salon.slug,
    phone: salon.phone,
    address: salon.address,
    operatingMode: salon.operatingMode,
    currency: salon.currency,
    countryCode: salon.countryCode,
    timezone: salon.timezone,
    effectiveExpiryPolicy: salon.effectiveExpiryPolicy,
    tagline: salon.tagline,
    about: salon.about,
    email: salon.email,
    whatsappPhone: salon.whatsappPhone,
    googleMapsUrl: salon.googleMapsUrl,
    instagramHandle: salon.instagramHandle,
    operatingHours: salon.operatingHours,
    amenities: salon.amenities,
    announcement: salon.announcement,
    announcementActive: salon.announcementActive,
    status: salon.status,
    enableLoungeWifi: salon.enableLoungeWifi,
    enableScreenWakeLock: salon.enableScreenWakeLock,
    loyaltyEnabled: salon.loyaltyEnabled,
    loyaltyStampGoal: salon.loyaltyStampGoal,
    loyaltyRewardDescription: salon.loyaltyRewardDescription,
    stylists: (salon.stylists || []).map((st) => ({
      id: st.id,
      salonId: st.salonId,
      name: st.name,
      isAvailable: st.isAvailable,
      isActive: st.isActive,
      isOwner: st.isOwner,
      currentTicketId: st.currentTicketId,
      avgDurationMinutes: st.avgDurationMinutes,
      historicalAvgDurationMinutes: st.historicalAvgDurationMinutes,
    })),
    services: salon.services || [],
  };
}

export function clearClientSessionStorage() {
  if (typeof window === "undefined") return;
  try {
    for (const key of SESSION_STORAGE_KEYS) {
      localStorage.removeItem(key);
    }
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && SESSION_STORAGE_PREFIXES.some((prefix) => k.startsWith(prefix))) {
        keysToRemove.push(k);
      }
    }
    for (const k of keysToRemove) {
      localStorage.removeItem(k);
    }
  } catch {}
  const secure = getCookieSecureFlag();
  if (secure) {
    document.cookie = `__Host-engine_session=; path=/; max-age=0; SameSite=Lax; Secure`;
  }
  document.cookie = `engine_token=; path=/; max-age=0; SameSite=Lax${secure}`;
  document.cookie = `engine_session=; path=/; max-age=0; SameSite=Lax${secure}`;
  document.cookie = `auth_token=; path=/; max-age=0; SameSite=Lax${secure}`;
}

const WALKIN_TOKEN_PREFIX = "walkin_token_";

export function setWalkinToken(ticketId: string, token: string | null) {
  if (typeof window === "undefined" || !ticketId) return;
  try {
    if (token) {
      localStorage.setItem(`${WALKIN_TOKEN_PREFIX}${ticketId}`, token);
    } else {
      localStorage.removeItem(`${WALKIN_TOKEN_PREFIX}${ticketId}`);
    }
  } catch {}
}

function decodeJwtPayloadUnsafe(token: string): Record<string, any> | null {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
    return JSON.parse(atob(padded));
  } catch {
    return null;
  }
}

function normalizePhoneTail(phone?: string | null): string {
  if (!phone) return "";
  const digits = phone.replace(/\D/g, "");
  return digits.length >= 10 ? digits.slice(-10) : digits;
}

export function getWalkinToken(opts?: {
  ticketId?: string;
  salonId?: string;
  phone?: string;
}): string | null {
  if (typeof window === "undefined") return null;
  try {
    if (opts?.ticketId) {
      return localStorage.getItem(`${WALKIN_TOKEN_PREFIX}${opts.ticketId}`);
    }
    const targetSalon = opts?.salonId || "";
    const targetPhone = normalizePhoneTail(opts?.phone);
    let opaqueFallback: string | null = null;
    let salonMatch: string | null = null;
    let phoneMatch: string | null = null;
    let anyJwt: string | null = null;

    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key || !key.startsWith(WALKIN_TOKEN_PREFIX)) continue;
      const token = localStorage.getItem(key);
      if (!token) continue;
      const payload = decodeJwtPayloadUnsafe(token);
      if (!payload) {
        if (!opaqueFallback) opaqueFallback = token;
        continue;
      }
      if (!anyJwt) anyJwt = token;
      const payloadPhone = normalizePhoneTail(payload.phone);
      const matchesSalon = Boolean(targetSalon && payload.salonId === targetSalon);
      const matchesPhone = Boolean(targetPhone && payloadPhone && payloadPhone === targetPhone);
      if (matchesSalon && matchesPhone) return token;
      if (matchesSalon && !salonMatch) salonMatch = token;
      if (matchesPhone && !phoneMatch) phoneMatch = token;
    }

    if (targetSalon || targetPhone) {
      return salonMatch || phoneMatch || opaqueFallback;
    }
    return anyJwt || opaqueFallback;
  } catch {
    return null;
  }
}

function buildWalkinHeaders(opts?: {
  ticketId?: string;
  salonId?: string;
  phone?: string;
}): Record<string, string> | undefined {
  const token = getWalkinToken(opts);
  return token ? { "X-Walkin-Token": token } : undefined;
}

export function getAuthToken(options?: { includePartner?: boolean }): string | null {
  if (typeof window === "undefined") return null;
  const local = localStorage.getItem("engine_token") || localStorage.getItem("engine_session");
  if (local) return local;
  if (options?.includePartner) {
    const partnerToken = localStorage.getItem("engine_partner_token");
    if (partnerToken) return partnerToken;
  }
  for (const name of ["__Host-engine_session", "engine_session", "engine_token", "auth_token"]) {
    const match = document.cookie.match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`));
    if (match) return decodeURIComponent(match[1]);
  }
  return null;
}

export function setAuthToken(token: string | null) {
  if (typeof window === "undefined") return;
  if (token) {
    const secure = getCookieSecureFlag();
    localStorage.setItem("engine_token", token);
    document.cookie = `engine_token=${encodeURIComponent(token)}; path=/; max-age=2592000; SameSite=Lax${secure}`;
  } else {
    clearClientSessionStorage();
  }
}

function getRetryDelayMs(baseMs: number, attempt: number): number {
  return baseMs * Math.pow(2, attempt - 1) + Math.floor(Math.random() * 150);
}

export async function request<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const base = getApiBaseUrl();
  const path = endpoint.startsWith("/") ? endpoint : `/${endpoint}`;
  const url =
    endpoint.startsWith("http://") || endpoint.startsWith("https://")
      ? endpoint
      : `${base}${path}`;

  const method = (options.method || "GET").toUpperCase();
  const isIdempotent = method === "GET" || method === "HEAD" || method === "OPTIONS";
  const isPartner = isPartnerEndpoint(url);

  const token = getAuthToken({ includePartner: isPartner });
  const isFormData = typeof FormData !== "undefined" && options.body instanceof FormData;

  const headers: Record<string, string> = {
    ...(isFormData ? {} : { "Content-Type": "application/json" }),
    Accept: "application/json",
    ...(options.headers as Record<string, string>),
  };

  if (token && !headers["Authorization"]) {
    headers["Authorization"] = `Bearer ${token}`;
  }

  if (isPartner && typeof window !== "undefined" && !headers["x-partner-id"]) {
    try {
      const rawPartner = localStorage.getItem("engine_partner_data");
      if (rawPartner) {
        const p = JSON.parse(rawPartner);
        if (p?.id) headers["x-partner-id"] = p.id;
      }
    } catch {}
  }

  const canDedup = method === "GET" && !options.signal;
  const dedupKey = canDedup
    ? `${url}|${headers["Authorization"] || ""}|${headers["X-Walkin-Token"] || ""}|${headers["x-partner-id"] || ""}`
    : "";

  if (canDedup) {
    const existing = inFlightGetRequests.get(dedupKey);
    if (existing) {
      return existing as Promise<T>;
    }
  }

  const execute = async (): Promise<T> => {
    const MAX_RETRIES = isIdempotent ? 2 : 0;
    let attempt = 0;
    let response: Response;

    while (true) {
      const controller = new AbortController();
      let timedOut = false;
      const onCallerAbort = () => controller.abort();
      if (options.signal) {
        if (options.signal.aborted) {
          controller.abort();
        } else {
          options.signal.addEventListener("abort", onCallerAbort, { once: true });
        }
      }
      const timeoutId = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, REQUEST_TIMEOUT_MS);

      try {
        response = await fetch(url, {
          ...options,
          method,
          headers,
          credentials: "include",
          signal: controller.signal,
        });
      } catch (fetchErr: any) {
        const callerAborted = Boolean(options.signal?.aborted);
        const isTransient =
          timedOut ||
          fetchErr?.name === "TypeError" ||
          Boolean(fetchErr?.message?.includes("fetch"));
        if (isIdempotent && !callerAborted && attempt < MAX_RETRIES && isTransient) {
          attempt++;
          await new Promise((resolve) => setTimeout(resolve, getRetryDelayMs(350, attempt)));
          continue;
        }
        if (timedOut) {
          const timeoutErr = new Error(`Request to ${url} timed out after ${REQUEST_TIMEOUT_MS}ms.`);
          (timeoutErr as any).name = "AbortError";
          throw timeoutErr;
        }
        if (fetchErr?.name === "TypeError" && fetchErr?.message?.includes("fetch")) {
          const enhanced = new TypeError(
            `Failed to reach API at ${url}. Ensure the backend server (port 3001) is running and accessible.`
          );
          (enhanced as any).cause = fetchErr;
          throw enhanced;
        }
        throw fetchErr;
      } finally {
        clearTimeout(timeoutId);
        if (options.signal) {
          options.signal.removeEventListener("abort", onCallerAbort);
        }
      }

      // Auto-retry transient gateway drops during zero-downtime worker reloads (idempotent only)
      if (
        isIdempotent &&
        (response.status === 502 || response.status === 503 || response.status === 504) &&
        attempt < MAX_RETRIES
      ) {
        attempt++;
        await new Promise((resolve) => setTimeout(resolve, getRetryDelayMs(400, attempt)));
        continue;
      }

      break;
    }

    if (!response.ok) {
      let errorMsg = `HTTP ${response.status} ${response.statusText}`;
      let errorData: any = null;
      try {
        const errJson = await response.json();
        errorData = errJson;
        if (errJson.message) errorMsg = errJson.message;
        else if (errJson.error) errorMsg = errJson.error;
      } catch {}
      const err = new Error(errorMsg);
      (err as any).status = response.status;
      (err as any).data = errorData;
      const retryAfter = response.headers?.get?.("Retry-After");
      if (retryAfter) {
        (err as any).retryAfter = retryAfter;
      }
      throw err;
    }

    if (response.status === 204) {
      return {} as T;
    }

    const text = await response.text();
    if (!text) {
      return {} as T;
    }

    try {
      return JSON.parse(text) as T;
    } catch {
      return text as unknown as T;
    }
  };

  const promise = execute();
  if (canDedup) {
    inFlightGetRequests.set(dedupKey, promise);
    promise.finally(() => {
      inFlightGetRequests.delete(dedupKey);
    });
  }
  return promise;
}

export function isSalonNotFoundError(err: any): boolean {
  if (!err) return false;
  if (err.status === 404) return true;
  const msg = typeof err.message === "string" ? err.message.toLowerCase() : "";
  return (
    msg.includes("salon not found") ||
    msg.includes("not found") ||
    msg.includes("404")
  );
}

function serializeBody(body: any): BodyInit | undefined {
  if (body === undefined) return undefined;
  if (typeof body === "string") return body;
  if (typeof FormData !== "undefined" && body instanceof FormData) return body;
  return JSON.stringify(body);
}

export const apiClient = {
  get: <T>(endpoint: string, options?: RequestInit) =>
    request<T>(endpoint, { ...options, method: "GET" }),
  post: <T>(endpoint: string, body?: any, options?: RequestInit) =>
    request<T>(endpoint, {
      ...options,
      method: "POST",
      body: serializeBody(body),
    }),
  put: <T>(endpoint: string, body?: any, options?: RequestInit) =>
    request<T>(endpoint, {
      ...options,
      method: "PUT",
      body: serializeBody(body),
    }),
  patch: <T>(endpoint: string, body?: any, options?: RequestInit) =>
    request<T>(endpoint, {
      ...options,
      method: "PATCH",
      body: serializeBody(body),
    }),
  delete: <T>(endpoint: string, options?: RequestInit) =>
    request<T>(endpoint, { ...options, method: "DELETE" }),
  request,
};

export async function markTicketNoShow(ticketId: string, reason?: string) {
  return request<{ success: boolean; ticket: Ticket }>("/api/queue/no-show", {
    method: "POST",
    body: JSON.stringify({ ticketId, reason }),
  });
}

export async function getCompressionStatus(): Promise<any> {
  return request<any>("/api/admin/compression");
}

export async function updateCompressionSettings(settings: any): Promise<any> {
  return request<any>("/api/admin/compression", {
    method: "POST",
    body: JSON.stringify(settings),
  });
}

export async function runCompressionBenchmark(payload?: string): Promise<any> {
  return request<any>("/api/admin/compression/benchmark", {
    method: "POST",
    body: JSON.stringify({ payload }),
  });
}

export interface SecuritySettings {
  id?: string;
  pinMaxAttempts: number;
  pinWindowSeconds: number;
  loginMaxAttempts: number;
  loginWindowSeconds: number;
  checkinMaxAttempts: number;
  checkinWindowSeconds: number;
  allowedCustomOrigins: string[];
  defaultCountryCode: string;
  allowedCountryCodes: string[];
  updatedAt?: string;
}

export const api = {
  auth: {
    checkUsername: (username: string) =>
      request<{
        success: boolean;
        available: boolean;
        username: string;
        reason?: string;
        suggestions: string[];
      }>(`/api/auth/check-username?username=${encodeURIComponent(username)}`),

    checkEmail: (email: string) =>
      request<{
        success: boolean;
        available: boolean;
        email: string;
        reason?: string;
      }>(`/api/auth/check-email?email=${encodeURIComponent(email)}`),

    login: (identifier: string, password: string) =>
      request<AuthSessionResponse>("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ identifier, password }),
      }),

    pinSwitch: (salonId: string, staffId: string, pin: string) =>
      request<{ success: boolean; token: string; user: AuthUser; staff: Stylist }>(
        "/api/auth/pin-switch",
        {
          method: "POST",
          body: JSON.stringify({ salonId, staffId, pin }),
        }
      ),

    getMe: () => request<AuthSessionResponse>("/api/auth/me"),

    logout: () =>
      request<{ success: boolean }>("/api/auth/logout", {
        method: "POST",
      }),

    setPin: (userId: string, pin: string) =>
      request<{ success: boolean; message: string }>("/api/auth/set-pin", {
        method: "POST",
        body: JSON.stringify({ userId, pin }),
      }),

    changePassword: (userId: string, newPassword: string) =>
      request<{ success: boolean }>("/api/auth/change-password", {
        method: "POST",
        body: JSON.stringify({ userId, newPassword }),
      }),

    createStaff: (data: {
      salonId: string;
      staffId?: string;
      fullName?: string;
      username: string;
      password: string;
      email?: string;
      phone?: string;
      pin?: string;
      avgDurationMinutes?: number;
    }) =>
      request<{ success: boolean; user: Partial<AuthUser> }>("/api/auth/staff/create", {
        method: "POST",
        body: JSON.stringify(data),
      }),

    updateStaff: (
      userId: string,
      data: {
        fullName?: string;
        email?: string;
        phone?: string;
        pin?: string;
        avgDurationMinutes?: number;
        status?: "ACTIVE" | "SUSPENDED";
      }
    ) =>
      request<{ success: boolean; user: AuthUser }>(`/api/auth/staff/${encodeURIComponent(userId)}`, {
        method: "PATCH",
        body: JSON.stringify(data),
      }),

    resetStaffPassword: (userId: string, newPassword: string) =>
      request<{ success: boolean; message: string }>(
        `/api/auth/staff/${encodeURIComponent(userId)}/reset-password`,
        {
          method: "POST",
          body: JSON.stringify({ newPassword }),
        }
      ),

    deleteStaff: (userId: string) =>
      request<{ success: boolean; message: string }>(`/api/auth/staff/${encodeURIComponent(userId)}`, {
        method: "DELETE",
      }),

    listStaff: (salonId: string) =>
      request<{ staffUsers: any[] }>(`/api/auth/staff/${encodeURIComponent(salonId)}`),

    getStaffMember: (userId: string) =>
      request<{ success: boolean; user: AuthUser & { hasPin?: boolean } }>(
        `/api/auth/staff/member/${encodeURIComponent(userId)}`
      ),

    revokeAll: (userId: string) =>
      request<{ success: boolean; message: string }>("/api/auth/staff/revoke-all", {
        method: "POST",
        body: JSON.stringify({ userId }),
      }),

    updateStaffPreference: (data: {
      staffId: string;
      customAvgDurationMinutes?: number;
      isActive?: boolean;
    }) =>
      request<{ success: boolean; message: string }>("/api/auth/staff/preference", {
        method: "POST",
        body: JSON.stringify(data),
      }),

    getStaffServiceDurations: (stylistId: string) =>
      request<{ success: boolean; overrides: Record<string, number> }>(
        `/api/auth/staff/service-durations/${encodeURIComponent(stylistId)}`
      ),

    updateStaffServiceDurations: (data: {
      salonId: string;
      stylistId: string;
      overrides: Record<string, number | null>;
    }) =>
      request<{ success: boolean; overrides: Record<string, number>; message: string }>(
        "/api/auth/staff/service-durations",
        {
          method: "POST",
          body: JSON.stringify(data),
        }
      ),

    registerCustomer: (data: {
      name: string;
      email?: string;
      username?: string;
      phone?: string;
      password?: string;
    }) =>
      request<{
        success: boolean;
        token?: string;
        user?: AuthUser;
        customer?: { id: string; name: string; phone: string };
        message?: string;
      }>("/api/auth/customer/register", {
        method: "POST",
        body: JSON.stringify(data),
      }),
  },

  salons: {
    checkSlug: (slug: string) =>
      request<{
        success: boolean;
        available: boolean;
        slug: string;
        reason?: string;
        suggestions: string[];
      }>(`/api/salons/check-slug?slug=${encodeURIComponent(slug)}`),

    getAll: () => request<Salon[]>("/api/salons"),

    get: (slugOrId: string) =>
      request<{ salon: Salon; activeQueueCount: number }>(`/api/salons/${encodeURIComponent(slugOrId)}`),

    getQuota: (slugOrId: string) =>
      request<{
        success: boolean;
        allowed: boolean;
        current: number;
        max: number;
        tier: string;
        planId?: string | null;
      }>(`/api/salons/${encodeURIComponent(slugOrId)}/quota`),

    register: (data: any) =>
      request<{ success: boolean; salon: Salon; links: Record<string, string> }>(
        "/api/salons/register",
        {
          method: "POST",
          body: JSON.stringify(data),
        }
      ),

    getOrganizations: () =>
      request<{ organizations: Organization[] }>("/api/salons/organizations"),

    getOrganization: (id: string) =>
      request<{
        organization: Organization;
        usage: { currentBranches: number; maxBranches: number; tier: string };
        branches: Salon[];
      }>(`/api/salons/organizations/${encodeURIComponent(id)}`),

    updateTier: (orgId: string, tier: "STARTER" | "PRO" | "ENTERPRISE") =>
      request<{ success: boolean; organization: Organization }>(
        `/api/salons/organizations/${encodeURIComponent(orgId)}/tier`,
        {
          method: "POST",
          body: JSON.stringify({ tier }),
        }
      ),

    updatePlan: (orgId: string, planId: string) =>
      request<{ success: boolean; organization: Organization; message: string }>(
        `/api/salons/organizations/${encodeURIComponent(orgId)}/plan`,
        {
          method: "POST",
          body: JSON.stringify({ planId }),
        }
      ),

    updateMode: (salonId: string, mode: string) =>
      request<{ success: boolean; mode: string }>(`/api/salons/${encodeURIComponent(salonId)}/mode`, {
        method: "POST",
        body: JSON.stringify({ mode }),
      }),

    update: (
      salonId: string,
      data: {
        name?: string;
        phone?: string;
        address?: string;
        upiPaymentId?: string;
        tagline?: string;
        about?: string;
        email?: string;
        whatsappPhone?: string;
        googleMapsUrl?: string;
        instagramHandle?: string;
        operatingHours?: string;
        amenities?: string[];
        announcement?: string;
        announcementActive?: boolean;
        operatingMode?: string;
        status?: "ACTIVE" | "SUSPENDED" | "MAINTENANCE";
  wifiSsid?: string;
  wifiPassword?: string;
  enableLoungeWifi?: boolean;
  enableScreenWakeLock?: boolean;
  loyaltyEnabled?: boolean;
  loyaltyStampGoal?: number;
  loyaltyReferrerBonus?: number;
  loyaltyRefereeDiscount?: number;
  loyaltyRewardDescription?: string;
        currency?: string;
      }
    ) =>
      request<{ success: boolean; salon: Salon }>(`/api/salons/${encodeURIComponent(salonId)}`, {
        method: "PATCH",
        body: JSON.stringify(data),
      }),

    delete: (salonId: string) =>
      request<{ success: boolean; message: string }>(`/api/salons/${encodeURIComponent(salonId)}`, {
        method: "DELETE",
      }),

    addStylist: (
      salonId: string,
      data: { name: string; phone?: string; avgDurationMinutes?: number }
    ) =>
      request<{ success: boolean; stylist: Stylist }>(`/api/salons/${encodeURIComponent(salonId)}/stylists`, {
        method: "POST",
        body: JSON.stringify(data),
      }),

    addService: (
      salonId: string,
      data: {
        name: string;
        basePrice: number;
        estimatedDurationMinutes: number;
        pricingType?: "FIXED" | "STARTING_AT" | "FLEXIBLE_CHAIR";
        isAddOn?: boolean;
        icon?: string;
      }
    ) =>
      request<{ success: boolean; service: Service }>(`/api/salons/${encodeURIComponent(salonId)}/services`, {
        method: "POST",
        body: JSON.stringify(data),
      }),

    deleteService: (salonId: string, serviceId: string) =>
      request<{ success: boolean }>(`/api/salons/${encodeURIComponent(salonId)}/services/${encodeURIComponent(serviceId)}`, {
        method: "DELETE",
      }),

    updateService: (
      salonId: string,
      serviceId: string,
      data: {
        name?: string;
        basePrice?: number;
        estimatedDurationMinutes?: number;
        pricingType?: "FIXED" | "STARTING_AT" | "FLEXIBLE_CHAIR";
        isAddOn?: boolean;
        icon?: string;
      }
    ) =>
      request<{ success: boolean }>(`/api/salons/${encodeURIComponent(salonId)}/services/${encodeURIComponent(serviceId)}`, {
        method: "PATCH",
        body: JSON.stringify(data),
      }),

    getMetrics: (salonId: string) =>
      request<{
        todayServedCount: number;
        todayRevenue: number;
        averageServiceDurationMinutes: number;
        stylistBreakdown: Record<string, number>;
      }>(`/api/salons/${encodeURIComponent(salonId)}/metrics`),

    getStaffLeaves: (salonId: string, options?: { stylistId?: string; date?: string }) => {
      const q = new URLSearchParams();
      if (options?.stylistId) q.set("stylistId", options.stylistId);
      if (options?.date) q.set("date", options.date);
      const queryStr = q.toString() ? `?${q.toString()}` : "";
      return request<{ success: boolean; leaves: StaffLeave[] }>(`/api/salons/${encodeURIComponent(salonId)}/staff-leaves${queryStr}`);
    },

    createStaffLeave: (
      salonId: string,
      data: {
        stylistId: string;
        leaveDate: string;
        endDate?: string;
        reason?: string;
        status?: "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED";
        appliedBy?: string;
      }
    ) =>
      request<{ success: boolean; leave: StaffLeave }>(`/api/salons/${encodeURIComponent(salonId)}/staff-leaves`, {
        method: "POST",
        body: JSON.stringify(data),
      }),

    updateStaffLeaveStatus: (
      salonId: string,
      leaveId: string,
      status: "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED"
    ) =>
      request<{ success: boolean; leave: StaffLeave }>(`/api/salons/${encodeURIComponent(salonId)}/staff-leaves/${encodeURIComponent(leaveId)}`, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      }),

    getStylistStrandedTickets: (salonId: string, stylistId: string) =>
      request<{ success: boolean; count: number; tickets: Ticket[] }>(
        `/api/salons/${encodeURIComponent(salonId)}/stylists/${encodeURIComponent(stylistId)}/stranded-tickets`
      ),

    handleStaffAbsence: (salonId: string, data: StaffAbsencePayload) =>
      request<{ success: boolean; affectedCount: number; message: string; tickets: Ticket[] }>(
        `/api/salons/${encodeURIComponent(salonId)}/staff-leaves/handle-absence`,
        {
          method: "POST",
          body: JSON.stringify(data),
        }
      ),

    getExpiryPolicy: (salonId: string) =>
      request<SalonExpiryPolicyResponse>(`/api/salons/${encodeURIComponent(salonId)}/expiry-policy`),

    updateExpiryPolicy: (
      salonId: string,
      data: {
        expiryOverrideEnabled: boolean;
        timezone?: string;
        closingTime?: string;
        autoExpireEnabled?: boolean;
      }
    ) =>
      request<SalonExpiryPolicyResponse>(`/api/salons/${encodeURIComponent(salonId)}/expiry-policy`, {
        method: "PATCH",
        body: JSON.stringify(data),
      }),
  },

  queue: {
    checkIn: async (data: {
      salonSlug: string;
      customerName: string;
      customerPhone?: string;
      serviceId: string;
      addOnIds?: string[];
      stylistId?: string | null;
      couponCode?: string;
    }) => {
      const res = await request<{ success: boolean; ticket: Ticket; walkinToken?: string }>(
        "/api/queue/checkin",
        {
          method: "POST",
          body: JSON.stringify(data),
        }
      );
      if (res?.walkinToken && res?.ticket?.id) {
        setWalkinToken(res.ticket.id, res.walkinToken);
      }
      return res;
    },

    quickAdd: (data: {
      salonSlug: string;
      customerName: string;
      customerPhone?: string;
      serviceId?: string;
    }) =>
      request<{ success: boolean; ticket: Ticket }>("/api/queue/quick-add", {
        method: "POST",
        body: JSON.stringify(data),
      }),

    getActive: (salonId: string) =>
      request<{ count: number; tickets: Ticket[] }>(`/api/queue/active/${encodeURIComponent(salonId)}`),

    getMyActive: (params?: { salonId?: string; slug?: string }) => {
      const query = new URLSearchParams();
      if (params?.salonId) query.set("salonId", params.salonId);
      if (params?.slug) query.set("slug", params.slug);
      const qs = query.toString();
      return request<{
        success: boolean;
        activeTickets: Ticket[];
        activeTicketForSalon: Ticket | null;
      }>(`/api/queue/my-active${qs ? `?${qs}` : ""}`);
    },

    toggleDoNotExpire: (ticketId: string, doNotExpire: boolean, reason?: string) =>
      request<{ success: boolean; ticket: Ticket; message?: string }>(
        `/api/queue/ticket/${encodeURIComponent(ticketId)}/do-not-expire`,
        {
          method: "PATCH",
          body: JSON.stringify({ doNotExpire, ...(reason !== undefined ? { reason } : {}) }),
        }
      ),

    getStaffReport: (
      salonId: string,
      stylistId?: string,
      timeframe?: string,
      options?: { date?: string; startDate?: string; endDate?: string }
    ) => {
      const queryParams = new URLSearchParams();
      if (stylistId) queryParams.set("stylistId", stylistId);
      if (timeframe) queryParams.set("timeframe", timeframe);
      if (options?.date) queryParams.set("date", options.date);
      if (options?.startDate) queryParams.set("startDate", options.startDate);
      if (options?.endDate) queryParams.set("endDate", options.endDate);
      const qs = queryParams.toString();
      return request<{
        success: boolean;
        timeframe?: string;
        selectedDate?: string;
        totalServedToday: number;
        totalRevenueToday: number;
        cashRevenue?: number;
        onlineRevenue?: number;
        avgActualMinutes: number;
        servicesCountMap: Record<string, number>;
        dailyTrends?: Array<{ date: string; served: number; revenue: number; cash: number; online: number }>;
        completedTickets: any[];
      }>(`/api/queue/staff-report/${encodeURIComponent(salonId)}${qs ? `?${qs}` : ""}`);
    },

    getStaffDailyReport: (salonId: string, stylistId?: string) =>
      request<{
        success: boolean;
        totalServedToday: number;
        totalRevenueToday: number;
        avgActualMinutes: number;
        servicesCountMap: Record<string, number>;
        completedTickets: any[];
      }>(`/api/queue/staff-report/${encodeURIComponent(salonId)}${stylistId ? `?stylistId=${encodeURIComponent(stylistId)}` : ""}`),

    getTicket: (ticketId: string) => request<Ticket>(`/api/queue/ticket/${encodeURIComponent(ticketId)}`),

    callNext: (salonId: string, stylistId?: string) =>
      request<{ success: boolean; ticket?: Ticket; message?: string }>(
        "/api/queue/call-next",
        {
          method: "POST",
          body: JSON.stringify({ salonId, stylistId }),
        }
      ),

    seat: (ticketId: string, stylistId?: string) =>
      request<{ success: boolean; ticket: Ticket }>("/api/queue/seat", {
        method: "POST",
        body: JSON.stringify({ ticketId, stylistId }),
      }),

    finish: (
      ticketId: string,
      paymentStatus: "CASH_PAID" | "ONLINE_PAID",
      paymentAmount?: number,
      couponCode?: string,
      couponDiscount?: number
    ) =>
      request<{ success: boolean; ticket: Ticket }>("/api/queue/finish", {
        method: "POST",
        body: JSON.stringify({ ticketId, paymentStatus, paymentAmount, couponCode, couponDiscount }),
      }),

    softBump: (ticketId: string) =>
      request<{ success: boolean; ticket: Ticket }>("/api/queue/soft-bump", {
        method: "POST",
        body: JSON.stringify({ ticketId }),
      }),

    holdAndCallNext: (data: { salonId: string; currentTicketId: string; stylistId?: string }) =>
      request<{ success: boolean; bumpedTicket: Ticket; nextTicket: Ticket | null }>(
        "/api/queue/hold-and-call-next",
        {
          method: "POST",
          body: JSON.stringify(data),
        }
      ),

    summon: (ticketId: string, stylistId?: string) =>
      request<{ success: boolean; ticket: Ticket }>("/api/queue/summon", {
        method: "POST",
        body: JSON.stringify({ ticketId, stylistId }),
      }),

    switchPreference: (ticketId: string, stylistId: string | null) =>
      request<{ success: boolean; ticket: Ticket }>("/api/queue/switch-preference", {
        method: "POST",
        body: JSON.stringify({ ticketId, stylistId }),
      }),

    transferChair: (data: { ticketId: string; targetStylistId: string; reason?: string }) =>
      request<{ success: boolean; ticket: Ticket }>("/api/queue/transfer-chair", {
        method: "POST",
        body: JSON.stringify(data),
      }),

    updateServices: (ticketId: string, addOnIds: string[], serviceId?: string) =>
      request<{ success: boolean; ticket: Ticket }>("/api/queue/update-services", {
        method: "POST",
        body: JSON.stringify({ ticketId, addOnIds, serviceId }),
      }),

    updateNotes: (ticketId: string, params: { notes?: string; groomingTags?: string[] }) =>
      request<{ success: boolean; ticket: Ticket }>("/api/queue/update-notes", {
        method: "POST",
        body: JSON.stringify({ ticketId, ...params }),
      }),

    pause: (ticketId: string, reason?: string) =>
      request<{ success: boolean; ticket: Ticket }>("/api/queue/pause", {
        method: "POST",
        headers: buildWalkinHeaders({ ticketId }),
        body: JSON.stringify({ ticketId, reason }),
      }),

    resume: (ticketId: string) =>
      request<{ success: boolean; ticket: Ticket }>("/api/queue/resume", {
        method: "POST",
        headers: buildWalkinHeaders({ ticketId }),
        body: JSON.stringify({ ticketId }),
      }),

    noShow: (ticketId: string, reason?: string) => markTicketNoShow(ticketId, reason),

    cancel: (ticketId: string, reason?: string) =>
      request<{ success: boolean; ticket: Ticket }>("/api/queue/cancel", {
        method: "POST",
        headers: buildWalkinHeaders({ ticketId }),
        body: JSON.stringify({ ticketId, reason }),
      }),

    getNotifications: (salonId?: string) =>
      request<any[]>(
        `/api/queue/notifications${salonId ? `?salonId=${encodeURIComponent(salonId)}` : ""}`
      ),

    getCustomerTickets: (phone: string) =>
      request<{
        success: boolean;
        phone: string;
        activeTicket: Ticket | null;
        activeTickets?: Ticket[];
        history: Ticket[];
        totalVisits: number;
        stampsCount: number;
        totalSpent: number;
      }>(`/api/queue/customer/${encodeURIComponent(phone)}`, {
        headers: buildWalkinHeaders({ phone }),
      }),
  },


  admin: {
    getStats: () => request<AdminStats>("/api/admin/stats"),
    getSettings: () => request<PlatformSettings>("/api/admin/settings"),
    updateSettings: (data: Partial<PlatformSettings>) =>
      request<{ success: boolean; settings: PlatformSettings }>("/api/admin/settings", {
        method: "POST",
        body: JSON.stringify(data),
      }),
    getAuditLogs: () => request<AuditLog[]>("/api/admin/audit-logs"),
    cleanupMediaTemp: (maxAgeMinutes = 15) =>
      request<{ success: boolean; removedTempFiles: number; reclaimedBytes: number }>(
        "/api/media/admin/cleanup",
        {
          method: "POST",
          body: JSON.stringify({ maxAgeMinutes }),
        }
      ),
    getPaymentConfig: () =>
      request<{ success: boolean; config: PaymentGatewayConfig }>("/api/payments/admin/config"),
    updatePaymentConfig: (payload: Partial<PaymentGatewayConfig>) =>
      request<{ success: boolean; config: PaymentGatewayConfig; message: string }>(
        "/api/payments/admin/config",
        {
          method: "PUT",
          body: JSON.stringify(payload),
        }
      ),
    getPendingPayments: () =>
      request<{ success: boolean; orders: PaymentOrder[] }>("/api/payments/admin/pending"),
    getAllTransactions: (options?: { status?: string; provider?: string; limit?: number }) => {
      const params = new URLSearchParams();
      if (options?.status && options.status !== "ALL") params.set("status", options.status);
      if (options?.provider && options.provider !== "ALL") params.set("provider", options.provider);
      if (options?.limit) params.set("limit", String(options.limit));
      const qs = params.toString() ? `?${params.toString()}` : "";
      return request<{ success: boolean; orders: PaymentOrder[] }>(`/api/payments/admin/transactions${qs}`);
    },
    approvePayment: (orderId: string, adminId?: string) =>
      request<{
        success: boolean;
        orderId: string;
        status: PaymentOrderStatus;
        subscription?: OrganizationSubscription | null;
        message: string;
      }>("/api/payments/admin/approve", {
        method: "POST",
        body: JSON.stringify({ orderId, adminId }),
      }),
    rejectPayment: (orderId: string, reason: string, adminId?: string) =>
      request<{
        success: boolean;
        orderId: string;
        status: PaymentOrderStatus;
        message: string;
      }>("/api/payments/admin/reject", {
        method: "POST",
        body: JSON.stringify({ orderId, reason, adminId }),
      }),
    toggleKillSwitch: (active: boolean, message?: string) =>
      request<{ success: boolean; active: boolean; message: string; activatedAt?: string | null }>(
        "/api/admin/kill-switch",
        {
          method: "POST",
          body: JSON.stringify({ active, message }),
        }
      ),
    onboard: (payload: OnboardSalonPayload) =>
      request<{
        success: boolean;
        salon: Salon;
        organization?: Organization | null;
        ownerUser?: any;
        message?: string;
      }>("/api/admin/onboard", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    getCompressionStatus: () => getCompressionStatus(),
    updateCompressionSettings: (settings: any) => updateCompressionSettings(settings),
    runCompressionBenchmark: (payload?: string) => runCompressionBenchmark(payload),
    testNotification: (phone?: string, message?: string) =>
      request<{ success: boolean; provider: string; notificationId?: string; timestamp?: string }>(
        "/api/admin/test-notification",
        {
          method: "POST",
          body: JSON.stringify({ phone, message }),
        }
      ),
    getSecuritySettings: () =>
      request<{ success: boolean; settings: SecuritySettings }>("/api/admin/security/settings"),
    updateSecuritySettings: (payload: Partial<SecuritySettings>) =>
      request<{ success: boolean; settings: SecuritySettings }>("/api/admin/security/settings", {
        method: "PUT",
        body: JSON.stringify(payload),
      }),

    users: {
      list: (params?: { role?: string; salonId?: string; search?: string }) => {
        const q = new URLSearchParams();
        if (params?.role) q.set("role", params.role);
        if (params?.salonId) q.set("salonId", params.salonId);
        if (params?.search) q.set("search", params.search);
        const queryStr = q.toString();
        return request<{ success: boolean; users: AuthUser[] }>(
          `/api/admin/users${queryStr ? `?${queryStr}` : ""}`
        );
      },

      create: (data: {
        username: string;
        password: string;
        role: "SUPER_ADMIN" | "SALON_OWNER" | "STAFF";
        fullName?: string;
        email?: string;
        phone?: string;
        salonId?: string;
        organizationId?: string;
      }) =>
        request<{ success: boolean; user: AuthUser }>("/api/admin/users", {
          method: "POST",
          body: JSON.stringify(data),
        }),

      update: (
        id: string,
        data: {
          username?: string;
          fullName?: string;
          email?: string;
          phone?: string;
          role?: "SUPER_ADMIN" | "SALON_OWNER" | "STAFF";
          status?: "ACTIVE" | "SUSPENDED" | "TERMINATED" | "INACTIVE";
          salonId?: string;
        }
      ) =>
        request<{ success: boolean; user: AuthUser }>(`/api/admin/users/${encodeURIComponent(id)}`, {
          method: "PATCH",
          body: JSON.stringify(data),
        }),

      resetPassword: (id: string, newPassword: string) =>
        request<{ success: boolean; message: string }>(
          `/api/admin/users/${encodeURIComponent(id)}/reset-password`,
          {
            method: "POST",
            body: JSON.stringify({ newPassword }),
          }
        ),

      delete: (id: string) =>
        request<{ success: boolean; message: string }>(`/api/admin/users/${encodeURIComponent(id)}`, {
          method: "DELETE",
        }),
    },

    profile: {
      get: () =>
        request<{ success: boolean; profile: AuthUser }>("/api/admin/profile"),

      update: (data: {
        fullName?: string;
        username?: string;
        email?: string;
        phone?: string;
      }) =>
        request<{ success: boolean; profile: AuthUser; message: string }>(
          "/api/admin/profile",
          {
            method: "PATCH",
            body: JSON.stringify(data),
          }
        ),

      changePassword: (data: { currentPassword: string; newPassword: string }) =>
        request<{ success: boolean; message: string }>(
          "/api/admin/profile/password",
          {
            method: "POST",
            body: JSON.stringify(data),
          }
        ),
    },
  },

  plans: {
    getAll: (options?: { status?: string }) => {
      const q = new URLSearchParams();
      if (options?.status) q.set("status", options.status);
      const queryStr = q.toString();
      return request<{ success: boolean; plans: SubscriptionPlan[] }>(
        `/api/plans${queryStr ? `?${queryStr}` : ""}`
      );
    },
    get: (idOrSlug: string) =>
      request<{ success: boolean; plan: SubscriptionPlan }>(`/api/plans/${encodeURIComponent(idOrSlug)}`),
    create: (data: CreatePlanPayload) =>
      request<{ success: boolean; plan: SubscriptionPlan }>("/api/plans", {
        method: "POST",
        body: JSON.stringify(data),
      }),
    update: (id: string, data: Partial<CreatePlanPayload>) =>
      request<{ success: boolean; plan: SubscriptionPlan }>(`/api/plans/${encodeURIComponent(id)}`, {
        method: "PATCH",
        body: JSON.stringify(data),
      }),
    archive: (id: string) =>
      request<{ success: boolean; message: string }>(`/api/plans/${encodeURIComponent(id)}`, {
        method: "DELETE",
      }),
    subscribe: (organizationId: string, planId: string) =>
      request<{ success: boolean; organization: Organization; message: string }>(
        `/api/salons/organizations/${encodeURIComponent(organizationId)}/plan`,
        {
          method: "POST",
          body: JSON.stringify({ planId }),
        }
      ),
  },

  payments: {
    getConfig: () =>
      request<{ success: boolean; config: PaymentGatewayConfig }>("/api/payments/config"),

    createOrder: (payload: {
      targetType: PaymentTargetType;
      targetId: string;
      amount: number;
      provider: PaymentProvider;
      currency?: string;
      organizationId?: string | null;
      salonId?: string | null;
      customerId?: string | null;
      metadata?: Record<string, any>;
    }) =>
      request<{ success: boolean; order: PaymentOrderResult }>("/api/payments/create-order", {
        method: "POST",
        body: JSON.stringify(payload),
      }),

    submitManual: (payload: {
      orderId: string;
      provider: "UPI_QR" | "CASH";
      utrNumber?: string;
      notes?: string;
    }) =>
      request<{
        success: boolean;
        orderId: string;
        status: PaymentOrderStatus;
        utrNumber?: string | null;
        message: string;
      }>("/api/payments/submit-manual", {
        method: "POST",
        body: JSON.stringify(payload),
      }),

    verify: (payload: {
      orderId: string;
      provider: PaymentProvider;
      transactionRef?: string;
      razorpayPaymentId?: string;
      razorpaySignature?: string;
      notes?: string;
    }) =>
      request<{
        success: boolean;
        orderId: string;
        status: PaymentOrderStatus;
        transactionRef: string;
        message?: string;
        subscription?: OrganizationSubscription | null;
      }>("/api/payments/verify", {
        method: "POST",
        body: JSON.stringify(payload),
      }),

    getOrder: (id: string) =>
      request<{ success: boolean; order: PaymentOrder }>(`/api/payments/${encodeURIComponent(id)}`),

    getSubscription: (orgId: string) =>
      request<{ success: boolean; subscription: OrganizationSubscription | null }>(
        `/api/payments/subscriptions/${encodeURIComponent(orgId)}`
      ),

    getOrders: (params?: { organizationId?: string; salonId?: string; status?: string; limit?: number }) => {
      const q = new URLSearchParams();
      if (params?.organizationId) q.set("organizationId", params.organizationId);
      if (params?.salonId) q.set("salonId", params.salonId);
      if (params?.status) q.set("status", params.status);
      if (params?.limit) q.set("limit", String(params.limit));
      const qs = q.toString();
      return request<{ success: boolean; orders: PaymentOrder[] }>(`/api/payments/orders${qs ? `?${qs}` : ""}`);
    },
  },

  coupons: {
    getAutoReferral: (params?: { salonId?: string; organizationId?: string; cookieCode?: string }) => {
      const q = new URLSearchParams();
      if (params?.salonId) q.set("salonId", params.salonId);
      if (params?.organizationId) q.set("organizationId", params.organizationId);
      if (params?.cookieCode) q.set("cookieCode", params.cookieCode);
      const qs = q.toString();
      return request<{
        success: boolean;
        hasReferralDiscount: boolean;
        partnerCode?: string | null;
        partnerName?: string | null;
        discountPercent: number;
        message?: string;
      }>(`/api/coupons/auto-referral${qs ? `?${qs}` : ""}`);
    },

    apply: (payload: ApplyCouponInput) =>
      request<{
        success: boolean;
        valid: boolean;
        message?: string;
        coupon?: {
          id: string;
          code: string;
          discountType: CouponDiscountType;
          discountValue: number;
          maxDiscountAmount?: number | null;
        };
        discountAmount: number;
        netPayable: number;
      }>("/api/coupons/apply", {
        method: "POST",
        body: JSON.stringify(payload),
      }),

    getAll: (params?: {
      targetType?: CouponTargetType;
      salonId?: string;
      organizationId?: string;
      status?: CouponStatus;
    }) => {
      const q = new URLSearchParams();
      if (params?.targetType) q.set("targetType", params.targetType);
      if (params?.salonId) q.set("salonId", params.salonId);
      if (params?.organizationId) q.set("organizationId", params.organizationId);
      if (params?.status) q.set("status", params.status);
      const qs = q.toString();
      return request<{ success: boolean; coupons: Coupon[] }>(`/api/coupons${qs ? `?${qs}` : ""}`);
    },

    create: (data: CreateCouponPayload) =>
      request<{ success: boolean; coupon: Coupon }>("/api/coupons", {
        method: "POST",
        body: JSON.stringify(data),
      }),

    update: (id: string, data: Partial<CreateCouponPayload>) =>
      request<{ success: boolean; coupon: Coupon }>(`/api/coupons/${encodeURIComponent(id)}`, {
        method: "PATCH",
        body: JSON.stringify(data),
      }),

    delete: (id: string) =>
      request<{ success: boolean; message: string }>(`/api/coupons/${encodeURIComponent(id)}`, {
        method: "DELETE",
      }),
  },

  wallets: {
    getBalance: (walletType: WalletType, identifier: string, salonId?: string) => {
      const q = new URLSearchParams({ walletType, identifier });
      if (salonId) q.set("salonId", salonId);
      return request<WalletBalanceResult>(`/api/wallets/balance?${q.toString()}`);
    },

    getPassbook: (walletType: WalletType, identifier: string, salonId?: string, limit?: number) => {
      const q = new URLSearchParams({ walletType, identifier });
      if (salonId) q.set("salonId", salonId);
      if (limit) q.set("limit", limit.toString());
      return request<{ success: boolean; transactions: WalletTransaction[] }>(
        `/api/wallets/passbook?${q.toString()}`
      );
    },

    credit: (data: {
      walletType: WalletType;
      identifier: string;
      amount: number;
      reason: string;
      salonId?: string;
      referenceId?: string;
    }) =>
      request<{ success: boolean; wallet: any; transaction: WalletTransaction }>(
        "/api/wallets/credit",
        {
          method: "POST",
          body: JSON.stringify(data),
        }
      ),
  },

  referrals: {
    getCode: (params: { orgId?: string; slug?: string; phone?: string }) => {
      const q = new URLSearchParams();
      if (params.orgId) q.set("orgId", params.orgId);
      if (params.slug) q.set("slug", params.slug);
      if (params.phone) q.set("phone", params.phone);
      return request<{ success: boolean; code: string; shareUrl: string }>(
        `/api/referrals/code?${q.toString()}`
      );
    },

    getStats: (params: { referrerOrgId?: string; referrerPhone?: string; salonId?: string }) => {
      const q = new URLSearchParams();
      if (params.referrerOrgId) q.set("referrerOrgId", params.referrerOrgId);
      if (params.referrerPhone) q.set("referrerPhone", params.referrerPhone);
      if (params.salonId) q.set("salonId", params.salonId);
      return request<ReferralStatsResult>(`/api/referrals/stats?${q.toString()}`);
    },

    attribute: (data: {
      referralType: "B2B_OWNER" | "B2C_CONSUMER";
      referrerCode: string;
      referredOrgId?: string;
      referredPhone?: string;
      salonId?: string;
    }) =>
      request<{ success: boolean; attribution: any }>("/api/referrals/attribute", {
        method: "POST",
        body: JSON.stringify(data),
      }),

    getClientLoyalty: (salonId: string) =>
      request<{
        success: boolean;
        salonId: string;
        salonName: string;
        loyaltySettings: {
          enabled: boolean;
          stampGoal: number;
          referrerBonus: number;
          refereeDiscount: number;
          rewardDescription: string;
        };
        customerAdvocates: Array<{
          name: string;
          phone: string;
          referredCount: number;
          totalEarned: number;
          completedVisits: number;
        }>;
        stats: {
          totalCompletedVisits: number;
          totalLoyalClients: number;
          totalReferrals: number;
          totalRewardsDisbursed: number;
        };
      }>(`/api/referrals/client-loyalty?salonId=${encodeURIComponent(salonId)}`),
  },

  loyalty: {
    getCustomerCards: (phone: string) =>
      request<{
        success: boolean;
        phone: string;
        totalSalonsVisited: number;
        cards: Array<{
          id: string;
          salonId: string;
          salonName: string;
          salonSlug: string;
          currentStamps: number;
          stampGoal: number;
          totalLifetimeStamps: number;
          completedMilestones: number;
          rewardServiceName: string;
          rewardServicePrice: number;
          progressPercent: number;
          activeVouchers: Array<{
            id: string;
            voucherCode: string;
            salonId: string;
            rewardServiceId: string;
            rewardServiceName: string;
            rewardServicePrice: number;
            status: string;
            unlockedAt: string;
            expiresAt?: string | null;
          }>;
        }>;
        activeVouchers: Array<{
          id: string;
          voucherCode: string;
          salonId: string;
          rewardServiceId: string;
          rewardServiceName: string;
          rewardServicePrice: number;
          status: string;
          unlockedAt: string;
          expiresAt?: string | null;
        }>;
      }>(`/api/loyalty/customer-cards?phone=${encodeURIComponent(phone)}`, {
        headers: buildWalkinHeaders({ phone }),
      }),

    getCard: (salonId: string, phone: string) =>
      request<{
        success: boolean;
        card: {
          salonId: string;
          customerPhone: string;
          currentStamps: number;
          totalLifetimeStamps: number;
          completedMilestones: number;
        };
        stampGoal: number;
        rewardServiceName: string;
        rewardServicePrice: number;
        activeVouchers: Array<any>;
      }>(`/api/loyalty/card?salonId=${encodeURIComponent(salonId)}&phone=${encodeURIComponent(phone)}`, {
        headers: buildWalkinHeaders({ salonId, phone }),
      }),

    redeem: (data: { voucherCode: string; salonId: string; ticketId: string }) =>
      request<{ success: boolean; voucher: any; message: string }>("/api/loyalty/redeem", {
        method: "POST",
        body: JSON.stringify(data),
      }),

    getSalonSettings: (salonId: string) =>
      request<{
        success: boolean;
        salon: {
          id: string;
          name: string;
          slug: string;
          loyaltyEnabled: boolean;
          loyaltyStampGoal: number;
          loyaltyRewardServiceId?: string | null;
          loyaltyRewardServiceName?: string | null;
          loyaltyCooldownHours: number;
          loyaltyVoucherValidityDays: number;
          loyaltyReferrerBonus: number;
          loyaltyRefereeDiscount: number;
          loyaltyRewardDescription: string;
        };
        availableServices: Array<{
          id: string;
          name: string;
          basePrice: number;
          estimatedDurationMinutes: number;
          isAddOn: boolean;
        }>;
        stats: {
          totalCards: number;
          totalStamps: number;
          activeVouchers: number;
          redeemedVouchers: number;
        };
      }>(`/api/loyalty/salon-settings?salonId=${encodeURIComponent(salonId)}`),

    updateSalonSettings: (data: {
      salonId: string;
      enabled?: boolean;
      stampGoal?: number;
      rewardServiceId?: string;
      rewardServiceName?: string;
      cooldownHours?: number;
      voucherValidityDays?: number;
      referrerBonus?: number;
      refereeDiscount?: number;
      rewardDescription?: string;
    }) =>
      request<{ success: boolean; salon: any; message: string }>("/api/loyalty/salon-settings", {
        method: "POST",
        body: JSON.stringify(data),
      }),

    getAdminStats: () =>
      request<{
        success: boolean;
        stats: {
          totalCards: number;
          totalStamps: number;
          activeVouchers: number;
          redeemedVouchers: number;
        };
      }>("/api/loyalty/admin/stats"),
  },

  customer: {
    getProfile: (phone: string) =>
      request<{
        success: boolean;
        profile: {
          phone: string;
          name: string;
          groomingSpecs?: string | null;
          preferredBarberId?: string | null;
          preferredBarberName?: string | null;
          notes?: string | null;
        };
      }>(`/api/loyalty/customer/profile?phone=${encodeURIComponent(phone)}`, {
        headers: buildWalkinHeaders({ phone }),
      }),

    updateProfile: (data: {
      phone: string;
      groomingSpecs?: string;
      preferredBarberId?: string;
      preferredBarberName?: string;
      notes?: string;
    }) =>
      request<{ success: boolean; profile: any; message: string }>("/api/loyalty/customer/profile", {
        method: "PUT",
        headers: buildWalkinHeaders({ phone: data.phone }),
        body: JSON.stringify(data),
      }),
  },

  appointments: {
    getPolicy: (slug: string) =>
      request<{
        success: boolean;
        salonId: string;
        salonName: string;
        policy: {
          enabled: boolean;
          policyType: "FREE" | "FIXED_TOKEN" | "PERCENTAGE" | "FULL";
          tokenAmount: number;
          percentage?: number;
          convenienceFee: number;
          allowFreeBooking: boolean;
          cancellationCutoffHours: number;
          isCustomized?: boolean;
        };
      }>(`/api/v1/salons/${encodeURIComponent(slug)}/appointments/policy`),

    updatePolicy: (slug: string, policy: any) =>
      request<{
        success: boolean;
        message: string;
        policy: any;
      }>(`/api/v1/salons/${encodeURIComponent(slug)}/appointments/policy`, {
        method: "PUT",
        body: JSON.stringify(policy),
      }),

    resetPolicyToDefault: (slug: string) =>
      request<{
        success: boolean;
        message: string;
        policy: any;
      }>(`/api/v1/salons/${encodeURIComponent(slug)}/appointments/policy/reset`, {
        method: "POST",
      }),

    getSlots: (slug: string, date: string, stylistId?: string) => {
      const q = new URLSearchParams({ date });
      if (stylistId) q.set("stylistId", stylistId);
      return request<{ date: string; slots: AppointmentSlot[] }>(
        `/api/v1/salons/${encodeURIComponent(slug)}/appointments/slots?${q.toString()}`
      );
    },

    list: (slug: string, params?: { date?: string; status?: string; stylistId?: string }) => {
      const q = new URLSearchParams();
      if (params?.date) q.set("date", params.date);
      if (params?.status) q.set("status", params.status);
      if (params?.stylistId) q.set("stylistId", params.stylistId);
      return request<{ success: boolean; count: number; appointments: Appointment[] }>(
        `/api/v1/salons/${encodeURIComponent(slug)}/appointments?${q.toString()}`
      );
    },

    getByCustomer: (phone: string) =>
      request<{
        success: boolean;
        count: number;
        appointments: (Appointment & {
          salonName: string;
          salonSlug: string;
          salonAddress?: string;
        })[];
      }>(`/api/v1/customer/appointments?phone=${encodeURIComponent(phone)}`),

    getById: (id: string) =>
      request<{ success: boolean; appointment: Appointment; salon: Salon }>(
        `/api/v1/appointments/${encodeURIComponent(id)}`
      ),

    initiate: (data: {
      salonSlug: string;
      serviceId: string;
      addOnIds?: string[];
      stylistId?: string | null;
      date: string;
      slotTime: string;
      customerName: string;
      customerPhone: string;
      advanceType?: "PARTIAL" | "MINIMUM" | "TOKEN" | "FULL" | "FREE" | "CUSTOM" | "PAY_AT_SALON";
      customAdvanceAmount?: number;
      couponCode?: string;
    }) =>
      request<{
        success: boolean;
        appointment: Appointment;
        appointmentId: string;
        advanceAmount: number;
        policy?: any;
        minRequiredAdvance?: number;
        isFree?: boolean;
        razorpayOrderId: string;
        upiQrString: string;
      }>("/api/v1/appointments/initiate", {
        method: "POST",
        body: JSON.stringify(data),
      }),

    confirm: (data: { appointmentId: string; paymentId?: string; signature?: string }) =>
      request<{ success: boolean; appointment: Appointment }>("/api/v1/appointments/confirm", {
        method: "POST",
        body: JSON.stringify(data),
      }),

    reschedule: (
      id: string,
      data: { newDate: string; newSlotTime: string; newStylistId?: string | null }
    ) =>
      request<{ success: boolean; appointment: Appointment }>(
        `/api/v1/appointments/${encodeURIComponent(id)}/reschedule`,
        {
          method: "POST",
          body: JSON.stringify(data),
        }
      ),

    checkIn: (id: string) =>
      request<{ success: boolean; appointment: Appointment }>(
        `/api/v1/appointments/${encodeURIComponent(id)}/check-in`,
        {
          method: "POST",
        }
      ),

    cancel: (id: string) =>
      request<{ success: boolean; appointment: Appointment; refundPercentage: number }>(
        `/api/v1/appointments/${encodeURIComponent(id)}/cancel`,
        {
          method: "POST",
        }
      ),

    noShow: (id: string) =>
      request<{ success: boolean; appointment: Appointment }>(
        `/api/v1/appointments/${encodeURIComponent(id)}/no-show`,
        {
          method: "POST",
        }
      ),

    seat: (id: string, stylistId?: string) =>
      request<{ success: boolean; appointment: Appointment }>(
        `/api/v1/appointments/${encodeURIComponent(id)}/seat`,
        {
          method: "POST",
          body: JSON.stringify({ stylistId }),
        }
      ),

    complete: (id: string) =>
      request<{ success: boolean; appointment: Appointment }>(
        `/api/v1/appointments/${encodeURIComponent(id)}/complete`,
        {
          method: "POST",
        }
      ),

    getPayouts: (slug: string, status?: string) => {
      const q = new URLSearchParams();
      if (status) q.set("status", status);
      return request<{
        success: boolean;
        salonId: string;
        salonName: string;
        payoutVpa: string;
        summary: {
          grossTotal: number;
          netTotal: number;
          gatewayTotal: number;
          platformTotal: number;
          payoutCount: number;
        };
        payouts: PayoutRecord[];
      }>(`/api/v1/salons/${encodeURIComponent(slug)}/payouts?${q.toString()}`);
    },

    getAdminPayouts: (status?: string) => {
      const q = new URLSearchParams();
      if (status) q.set("status", status);
      return request<{
        success: boolean;
        summary: {
          grossTotal: number;
          netDisbursed: number;
          pendingDisbursal: number;
          platformRevenue: number;
          gatewayFees: number;
          totalBatches: number;
        };
        payouts: PayoutRecord[];
      }>(`/api/v1/admin/payouts?${q.toString()}`);
    },

    settleDaily: (date?: string, salonId?: string) =>
      request<{ success: boolean; settledBatchesCount: number; batches: PayoutRecord[] }>(
        "/api/v1/admin/payouts/settle-daily",
        {
          method: "POST",
          body: JSON.stringify({ date, salonId }),
        }
      ),

    releasePayout: (id: string) =>
      request<{ success: boolean; payout: PayoutRecord }>(
        `/api/v1/admin/payouts/${encodeURIComponent(id)}/release`,
        {
          method: "POST",
        }
      ),
  },
};

export type AppointmentStatus =
  | "PENDING_PAYMENT"
  | "CONFIRMED"
  | "CHECKED_IN"
  | "IN_CHAIR"
  | "COMPLETED"
  | "CANCELLED"
  | "NO_SHOW"
  | "RESCHEDULED";

export type EscrowStatus = "HELD" | "RELEASED_TO_OWNER" | "REFUNDED_TO_CUSTOMER" | "PARTIAL_SPLIT";

export interface Appointment {
  id: string;
  salonId: string;
  stylistId?: string | null;
  customerName: string;
  customerPhone: string;
  serviceId: string;
  serviceName: string;
  scheduledDate: string;
  slotStartTime: string;
  slotEndTime: string;
  durationMinutes: number;
  advanceAmount: number;
  totalPrice: number;
  paymentMethod: string;
  gatewayOrderId?: string | null;
  gatewayPaymentId?: string | null;
  escrowStatus: EscrowStatus;
  status: AppointmentStatus;
  rescheduledFromId?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface AppointmentSlot {
  time: string;
  available: boolean;
  reason?: string;
  stylistId?: string;
}

export interface PayoutRecord {
  id: string;
  salonId: string;
  periodStart: string;
  periodEnd: string;
  grossAmount: number;
  gatewayFee: number;
  platformFee: number;
  netPayout: number;
  payoutVpa?: string | null;
  payoutReferenceId?: string | null;
  status: "PENDING" | "PROCESSING" | "SETTLED" | "FAILED";
  settledAt?: string | null;
  createdAt?: string;
}
