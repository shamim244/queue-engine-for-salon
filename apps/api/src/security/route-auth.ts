import { authService, type AuthenticatedUser } from '../auth/auth-service';
import type { UserRole } from '../engine/types';

/**
 * Extracts session bearer token from Authorization header or engine_session cookie.
 */
export function extractSessionToken(
  headers: Record<string, string | undefined>,
  cookie?: Record<string, { value?: unknown }>
): string | null {
  const authHeader = headers?.authorization || headers?.Authorization;
  if (typeof authHeader === 'string' && authHeader.trim()) {
    return authHeader.replace(/^Bearer\s+/i, '').trim();
  }
  const cookieToken = cookie?.engine_session?.value;
  if (typeof cookieToken === 'string' && cookieToken.trim()) {
    return cookieToken.trim();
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
