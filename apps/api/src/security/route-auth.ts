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
