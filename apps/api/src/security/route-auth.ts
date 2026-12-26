import { authService, type AuthenticatedUser } from '../auth/auth-service';
import type { UserRole } from '../engine/types';

export const SESSION_COOKIE_NAME = '__Host-engine_session';
export const LEGACY_SESSION_COOKIE_NAME = 'engine_session';
export const SESSION_MAX_AGE_SECONDS = 24 * 60 * 60; // 24 hours

function getHeaderValue(
  headers: Record<string, string | undefined> | Headers | undefined,
  name: string
): string | undefined {
  if (!headers) return undefined;
  if (typeof (headers as Headers).get === 'function') {
    return (headers as Headers).get(name) ?? undefined;
  }
  const rec = headers as Record<string, string | undefined>;
  const target = name.toLowerCase();
  for (const key of Object.keys(rec)) {
    if (key.toLowerCase() === target) return rec[key];
  }
  return undefined;
}

/**
 * Determines whether the request arrived over HTTPS or is running in production.
 */
export function isSecureRequest(
  headers?: Record<string, string | undefined> | Headers,
  request?: Request
): boolean {
  if (process.env.NODE_ENV === 'production') return true;
  const forwardedProto = getHeaderValue(headers, 'x-forwarded-proto');
  if (forwardedProto && forwardedProto.split(',')[0].trim().toLowerCase() === 'https') {
    return true;
  }
  const cfVisitor = getHeaderValue(headers, 'cf-visitor');
  if (cfVisitor && /"scheme"\s*:\s*"https"/i.test(cfVisitor)) {
    return true;
  }
  if (request?.url?.startsWith('https://')) {
    return true;
  }
  return false;
}

/**
 * Returns hardened session cookie name and options.
 * Uses __Host-engine_session + Secure on HTTPS/production; falls back to
 * engine_session without Secure on plain HTTP localhost dev/test.
 */
export function getSessionCookieOptions(
  headers?: Record<string, string | undefined> | Headers,
  request?: Request
): {
  name: string;
  httpOnly: true;
  sameSite: 'lax';
  path: '/';
  secure: boolean;
  maxAge: number;
} {
  const secure = isSecureRequest(headers, request);
  return {
    name: secure ? SESSION_COOKIE_NAME : LEGACY_SESSION_COOKIE_NAME,
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    secure,
    maxAge: SESSION_MAX_AGE_SECONDS,
  };
}

/**
 * Applies the hardened session cookie onto an Elysia cookie bag.
 */
export function setSessionCookie(
  cookie: Record<string, any> | undefined,
  token: string,
  headers?: Record<string, string | undefined> | Headers,
  request?: Request
): ReturnType<typeof getSessionCookieOptions> {
  const opts = getSessionCookieOptions(headers, request);
  if (cookie && cookie[opts.name]) {
    const target = cookie[opts.name];
    target.value = token;
    target.httpOnly = opts.httpOnly;
    target.sameSite = opts.sameSite;
    target.path = opts.path;
    target.secure = opts.secure;
    target.maxAge = opts.maxAge;
  }
  return opts;
}

/**
 * Clears session cookies (__Host-engine_session and legacy engine_session).
 */
export function clearSessionCookie(
  cookie: Record<string, any> | undefined,
  headers?: Record<string, string | undefined> | Headers,
  request?: Request
): void {
  if (!cookie) return;
  const secure = isSecureRequest(headers, request);
  const activeName = secure ? SESSION_COOKIE_NAME : LEGACY_SESSION_COOKIE_NAME;
  for (const name of [SESSION_COOKIE_NAME, LEGACY_SESSION_COOKIE_NAME]) {
    if (!cookie[name]?.value && name !== activeName) continue;
    const target = cookie[name];
    if (target) {
      target.value = '';
      target.httpOnly = true;
      target.sameSite = 'lax';
      target.path = '/';
      target.secure = name === SESSION_COOKIE_NAME ? true : secure;
      target.maxAge = 0;
    }
  }
}

/**
 * Extracts session bearer token from Authorization header, __Host-engine_session,
 * or legacy engine_session cookie.
 */
export function extractSessionToken(
  headers: Record<string, string | undefined>,
  cookie?: Record<string, { value?: unknown }>
): string | null {
  const authHeader = headers?.authorization || headers?.Authorization;
  if (typeof authHeader === 'string' && authHeader.trim()) {
    return authHeader.replace(/^Bearer\s+/i, '').trim();
  }
  const hostCookieToken = cookie?.[SESSION_COOKIE_NAME]?.value;
  if (typeof hostCookieToken === 'string' && hostCookieToken.trim()) {
    return hostCookieToken.trim();
  }
  const legacyCookieToken = cookie?.[LEGACY_SESSION_COOKIE_NAME]?.value;
  if (typeof legacyCookieToken === 'string' && legacyCookieToken.trim()) {
    return legacyCookieToken.trim();
  }
  return null;
}

/**
 * Fail-closed RBAC session guard shared across protected API routes.
 */
export async function requireAuthRole(
  headers: Record<string, string | undefined>,
  cookie: Record<string, { value?: unknown }> | undefined,
  set: { status?: number | string },
  allowedRoles: UserRole[]
): Promise<{ ok: true; user: AuthenticatedUser } | { ok: false; body: { success: false; message: string } }> {
  const token = extractSessionToken(headers, cookie);
  if (!token) {
    set.status = 401;
    return { ok: false, body: { success: false, message: 'Authentication required' } };
  }

  const user = await authService.validateSession(token);
  if (!user) {
    set.status = 401;
    return { ok: false, body: { success: false, message: 'Invalid or expired session token' } };
  }

  if (!allowedRoles.includes(user.role)) {
    set.status = 403;
    return { ok: false, body: { success: false, message: 'Forbidden: Insufficient privileges' } };
  }

  return { ok: true, user };
}

/**
 * Verifies whether an authenticated staff/owner/manager user belongs to the target salon or its organization.
 */
export function isAuthorizedSalonStaff(
  auth: AuthenticatedUser | null,
  salonId: string,
  salon?: { ownerId?: string | null; organizationId?: string | null } | null
): boolean {
  if (!auth) return false;
  if (auth.role === 'SUPER_ADMIN') return true;
  if (!['STAFF', 'SALON_OWNER', 'BRANCH_MANAGER'].includes(auth.role)) return false;
  if (auth.salonId && auth.salonId === salonId) return true;
  if (salon?.ownerId && salon.ownerId === auth.id) return true;
  if (Array.isArray(auth.branches) && auth.branches.some((b) => b.id === salonId)) return true;
  if (auth.organizationId && salon?.organizationId && auth.organizationId === salon.organizationId) return true;
  return false;
}
