import { Elysia, t } from 'elysia';
import { authService } from '../auth/auth-service';
import { repository } from '../db/repository';
import { isMySqlConnected, getDb } from '../db/mysql';
import { queueEngine } from '../engine/queue-engine';
import { websocketHub } from '../websocket/hub';
import { rateLimiter } from '../security/rate-limiter';
import { securityRepo } from '../db/repositories/security.repo';
import { uniquenessService } from '../security/uniqueness.service';
import {
  requireAuthRole,
  isAuthorizedSalonStaff,
  extractSessionToken,
  setSessionCookie,
  clearSessionCookie,
} from '../security/route-auth';
import { stylistRepo } from '../db/repositories/stylist.repo';

const OWNER_STAFF_ROLES = ['SALON_OWNER', 'BRANCH_MANAGER', 'SUPER_ADMIN'] as const;
const TEAM_VIEW_ROLES = ['SALON_OWNER', 'BRANCH_MANAGER', 'STAFF', 'SUPER_ADMIN'] as const;

function hasTenantStaffAccess(
  actor: { id: string; role: string; salonId?: string | null; organizationId?: string | null; branches?: Array<{ id: string }> },
  targetSalonId?: string | null,
  targetOrgId?: string | null
): boolean {
  if (actor.role === 'SUPER_ADMIN') return true;
  if (targetSalonId && actor.salonId && actor.salonId === targetSalonId) return true;
  if (targetSalonId && Array.isArray(actor.branches) && actor.branches.some((b) => b.id === targetSalonId)) return true;
  if (targetOrgId && actor.organizationId && actor.organizationId === targetOrgId) return true;
  return false;
}

export const authRoutes = new Elysia({ prefix: '/api/auth' })
  // 0. Real-Time Username Availability & Collision Check
  .get('/check-username', async ({ query, headers, set }) => {
    const clientIp = rateLimiter.getClientIp(headers as Record<string, string | undefined>);
    const limit = rateLimiter.checkLimit(`check-username:${clientIp}`, 30, 60);
    if (!limit.allowed) {
      const retryAfter = limit.retryAfter || 60;
      set.status = 429;
      set.headers['Retry-After'] = String(retryAfter);
      return {
        success: false,
        available: false,
        message: `Too many requests. Please wait ${retryAfter} seconds before trying again.`,
      };
    }

    const rawUsername = (query.username || '').trim();
    if (!rawUsername) {
      set.status = 400;
      return {
        available: false,
        username: '',
        reason: 'Username parameter is required.',
        suggestions: [],
      };
    }
    const result = await uniquenessService.checkUsername(rawUsername);
    return {
      success: true,
      ...result,
      username: result.value,
    };
  })
  // 0b. Real-Time Email Uniqueness Check (Tier-1 Primary Login Credential)
  .get('/check-email', async ({ query, headers, set }) => {
    const clientIp = rateLimiter.getClientIp(headers as Record<string, string | undefined>);
    const limit = rateLimiter.checkLimit(`check-email:${clientIp}`, 30, 60);
    if (!limit.allowed) {
      const retryAfter = limit.retryAfter || 60;
      set.status = 429;
      set.headers['Retry-After'] = String(retryAfter);
      return {
        success: false,
        available: false,
        message: `Too many requests. Please wait ${retryAfter} seconds before trying again.`,
      };
    }

    const rawEmail = (query.email || '').trim();
    if (!rawEmail) {
      set.status = 400;
      return {
        available: false,
        email: '',
        reason: 'Email parameter is required.',
        suggestions: [],
      };
    }
    const result = await uniquenessService.checkEmail(rawEmail);
    return {
      success: true,
      ...result,
      email: result.value,
    };
  })
  // 1. User Login (Super Admin, Owner, Staff via Username, Phone, or Email)
  .post('/login', async ({ body, headers, request, set, cookie }) => {
    const b = body as { identifier?: string; username?: string; password: string };
    const identifier = (b.identifier || b.username || '').trim();
    if (!identifier) {
      set.status = 400;
      return { message: 'Username, phone number, or email is required' };
    }

    const clientIp = rateLimiter.getClientIp(headers as Record<string, string | undefined>);
    const normalizedId = identifier.toLowerCase();
    const accountRateKey = `login:acct:${normalizedId}`;
    const ipRateKey = `login:ip:${clientIp}`;
    const securitySettings = await securityRepo.getSettings();
    const windowSeconds = securitySettings.loginWindowSeconds || 900;
    const ipMaxAttempts = securitySettings.loginMaxAttempts || 10;
    const accountMaxAttempts = Math.min(securitySettings.loginMaxAttempts || 5, 5);

    const accountBlock = rateLimiter.isBlocked(accountRateKey, accountMaxAttempts, windowSeconds);
    const ipBlock = rateLimiter.isBlocked(ipRateKey, ipMaxAttempts, windowSeconds);
    if (!accountBlock.allowed || !ipBlock.allowed) {
      const retryAfter = Math.max(accountBlock.retryAfter || 0, ipBlock.retryAfter || 0) || 60;
      set.status = 429;
      set.headers['Retry-After'] = String(retryAfter);
      return {
        success: false,
        message: `Too many failed login attempts. Please wait ${retryAfter} seconds before trying again.`,
        retryAfter,
      };
    }

    const authContext = await authService.authenticateUser(identifier, b.password);
    if (!authContext) {
      const accountAttempt = rateLimiter.checkLimit(accountRateKey, accountMaxAttempts, windowSeconds);
      const ipAttempt = rateLimiter.checkLimit(ipRateKey, ipMaxAttempts, windowSeconds);
      if (!accountAttempt.allowed || !ipAttempt.allowed) {
        const retryAfter = Math.max(accountAttempt.retryAfter || 0, ipAttempt.retryAfter || 0) || 60;
        set.status = 429;
        set.headers['Retry-After'] = String(retryAfter);
        return {
          success: false,
          message: `Too many failed login attempts. Please wait ${retryAfter} seconds before trying again.`,
          retryAfter,
        };
      }
      set.status = 401;
      return { message: 'Invalid credentials' };
    }

    rateLimiter.reset(accountRateKey);

    setSessionCookie(cookie, authContext.session.token, headers as Record<string, string | undefined>, request);

    return {
      success: true,
      token: authContext.session.token,
      user: {
        id: authContext.id,
        username: authContext.username,
        fullName: authContext.fullName,
        role: authContext.role,
        organizationId: authContext.organizationId,
        salonId: authContext.salonId,
        staffId: authContext.staffId,
        phone: authContext.phone,
        email: authContext.email,
        status: authContext.status,
        hasPassword: Boolean(authContext.passwordHash),
        lastLoginAt: authContext.lastLoginAt,
        createdAt: authContext.createdAt,
      },
      organization: authContext.organization,
      salon: authContext.salon,
      staff: authContext.staff,
      branches: authContext.branches,
    };
  }, {
    body: t.Object({
      identifier: t.Optional(t.String()),
      username: t.Optional(t.String()),
      password: t.String(),
    }),
  })

  // 2. Rapid 4-Digit PIN Switch (Shared Mirror Tablet)
  .post('/pin-switch', async ({ body, headers, request, set, cookie }) => {
    const { salonId, staffId, pin } = body as { salonId: string; staffId: string; pin: string };

    const clientIp = rateLimiter.getClientIp(headers);
    const rateKey = `pin:${clientIp}:${salonId}:${staffId}`;
    const securitySettings = await securityRepo.getSettings();

    // Check if client is currently blocked
    const blockCheck = rateLimiter.isBlocked(rateKey, securitySettings.pinMaxAttempts, securitySettings.pinWindowSeconds);
    if (!blockCheck.allowed) {
      set.status = 429;
      set.headers['Retry-After'] = String(blockCheck.retryAfter || 60);
      return { message: `Too many failed PIN attempts. Please wait ${blockCheck.retryAfter} seconds before trying again.` };
    }

    const authContext = await authService.authenticateByPin(salonId, staffId, pin);
    if (!authContext) {
      const attempt = rateLimiter.checkLimit(rateKey, securitySettings.pinMaxAttempts, securitySettings.pinWindowSeconds);
      if (!attempt.allowed) {
        set.status = 429;
        set.headers['Retry-After'] = String(attempt.retryAfter || 60);
        return { message: `Too many failed PIN attempts. Please wait ${attempt.retryAfter} seconds before trying again.` };
      }
      set.status = 401;
      return { message: `Invalid 4-digit PIN for this stylist (${attempt.remaining} attempts remaining)` };
    }

    rateLimiter.reset(rateKey);

    setSessionCookie(cookie, authContext.session.token, headers as Record<string, string | undefined>, request);

    return {
      success: true,
      token: authContext.session.token,
      user: {
        id: authContext.id,
        username: authContext.username,
        role: authContext.role,
        staffId: authContext.staffId,
        salonId: authContext.salonId,
      },
      staff: authContext.staff,
    };
  }, {
    body: t.Object({
      salonId: t.String(),
      staffId: t.String(),
      pin: t.String(),
    }),
  })

  // 3. Inspect Current Session (Zero-Trust Validation)
  .get('/me', async ({ headers, cookie, set }) => {
    const token = extractSessionToken(
      headers as Record<string, string | undefined>,
      cookie as Record<string, { value?: unknown }>
    );

    if (!token) {
      set.status = 401;
      return { message: 'No active session token provided' };
    }

    const authContext = await authService.validateSession(token);
    if (!authContext) {
      set.status = 401;
      return { message: 'Session expired or invalidated' };
    }

    return {
      success: true,
      user: {
        id: authContext.id,
        username: authContext.username,
        fullName: authContext.fullName,
        role: authContext.role,
        organizationId: authContext.organizationId,
        salonId: authContext.salonId,
        staffId: authContext.staffId,
        phone: authContext.phone,
        email: authContext.email,
        status: authContext.status,
        hasPassword: Boolean(authContext.passwordHash),
        lastLoginAt: authContext.lastLoginAt,
        createdAt: authContext.createdAt,
      },
      organization: authContext.organization,
      salon: authContext.salon,
      staff: authContext.staff,
      branches: authContext.branches,
    };
  })

  // 4. Session Revocation / Logout
  .post('/logout', async ({ headers, request, cookie }) => {
    const token = extractSessionToken(
      headers as Record<string, string | undefined>,
      cookie as Record<string, { value?: unknown }>
    );

    if (token) {
      await authService.revokeSession(token);
    }
    clearSessionCookie(cookie, headers as Record<string, string | undefined>, request);

    return { success: true, message: 'Logged out successfully' };
  })

  // 5. Set or Update 4-Digit Quick PIN
  .post('/set-pin', async ({ body, headers, cookie, set }) => {
    const guard = await requireAuthRole(
      headers as Record<string, string | undefined>,
      cookie as Record<string, { value?: unknown }>,
      set,
      [...TEAM_VIEW_ROLES]
    );
    if (!guard.ok) return guard.body;

    const { userId, pin } = body as { userId: string; pin: string };
    if (!/^\d{4}$/.test(pin)) {
      set.status = 400;
      return { success: false, message: 'PIN must be exactly 4 numeric digits' };
    }

    const auth = guard.user;
    if (auth.role === 'STAFF' && auth.id !== userId) {
      set.status = 403;
      return { success: false, message: 'Forbidden: Stylists can only modify their own mirror PIN' };
    }
    if (auth.role !== 'SUPER_ADMIN' && auth.id !== userId) {
      const targetUser = await authService.getUserById(userId);
      if (!targetUser) {
        set.status = 404;
        return { success: false, message: 'Staff user not found' };
      }
      if (!hasTenantStaffAccess(auth, targetUser.salonId, targetUser.organizationId)) {
        set.status = 403;
        return { success: false, message: 'Forbidden: Cross-tenant PIN modification denied' };
      }
    }

    try {
      await authService.setStaffPin(userId, pin);
      return { success: true, message: 'PIN updated successfully' };
    } catch (err: any) {
      set.status = 400;
      return { success: false, message: err.message };
    }
  }, {
    body: t.Object({
      userId: t.String(),
      pin: t.String(),
    }),
  })

  // 6. Owner Kill Switch: Revoke all sessions for a staff member
  .post('/staff/revoke-all', async ({ body, headers, cookie, set }) => {
    const guard = await requireAuthRole(
      headers as Record<string, string | undefined>,
      cookie as Record<string, { value?: unknown }>,
      set,
      [...OWNER_STAFF_ROLES]
    );
    if (!guard.ok) return guard.body;

    const { userId } = body as { userId: string };
    if (guard.user.role !== 'SUPER_ADMIN') {
      const targetUser = await authService.getUserById(userId);
      if (!targetUser) {
        set.status = 404;
        return { success: false, message: 'Staff user not found' };
      }
      if (!hasTenantStaffAccess(guard.user, targetUser.salonId, targetUser.organizationId)) {
        set.status = 403;
        return { success: false, message: 'Forbidden: Cross-tenant session revocation denied' };
      }
    }

    await authService.revokeAllUserSessions(userId);
    return { success: true, message: 'All active sessions for user revoked' };
  }, {
    body: t.Object({
      userId: t.String(),
    }),
  })

  // 7. Change Password (Staff preference panel)
  .post('/change-password', async ({ body, headers, cookie, set }) => {
    const guard = await requireAuthRole(
      headers as Record<string, string | undefined>,
      cookie as Record<string, { value?: unknown }>,
      set,
      ['CUSTOMER', ...TEAM_VIEW_ROLES]
    );
    if (!guard.ok) return guard.body;

    const { userId, newPassword } = body as { userId: string; newPassword: string };
    if (!newPassword || newPassword.length < 6) {
      set.status = 400;
      return { success: false, message: 'Password must be at least 6 characters long' };
    }

    if (guard.user.id !== userId && guard.user.role !== 'SUPER_ADMIN') {
      set.status = 403;
      return { success: false, message: 'Forbidden: You cannot modify credentials for another user' };
    }

    const updated = await authService.updatePassword(userId, newPassword);
    return { success: updated };
  }, {
    body: t.Object({
      userId: t.String(),
      newPassword: t.String(),
    }),
  })

  // 8. Create Staff User Account with Unified Credentials & Station (Owner Panel)
  .post('/staff/create', async ({ body, headers, cookie, set }) => {
    const guard = await requireAuthRole(
      headers as Record<string, string | undefined>,
      cookie as Record<string, { value?: unknown }>,
      set,
      [...OWNER_STAFF_ROLES]
    );
    if (!guard.ok) return guard.body;

    try {
      const { salonId, staffId, fullName, username, password, email, phone, pin, avgDurationMinutes } = body as {
        salonId: string;
        staffId?: string;
        fullName?: string;
        username: string;
        password: string;
        email?: string;
        phone?: string;
        pin?: string;
        avgDurationMinutes?: number;
      };

      const salon = await repository.getSalonBySlug(salonId) || (await repository.getAllSalons()).find(s => s.id === salonId);
      if (!salon) {
        set.status = 404;
        return { success: false, message: 'Salon branch not found' };
      }

      if (!hasTenantStaffAccess(guard.user, salon.id, salon.organizationId)) {
        set.status = 403;
        return { success: false, message: 'Forbidden: Cross-tenant staff creation denied' };
      }

      let finalStaffId = staffId;
      if (!finalStaffId) {
        const createdStylist = await repository.addStylist(salon.id, {
          name: fullName || username,
          phone: phone || '',
          avgDurationMinutes: Number(avgDurationMinutes) || 25,
        });
        finalStaffId = createdStylist.id;
      }

      const user = await authService.createUser({
        username,
        password,
        role: 'STAFF',
        fullName: fullName || username,
        email: email || undefined,
        organizationId: salon.organizationId || null,
        salonId: salon.id,
        staffId: finalStaffId,
        phone,
        pin,
      });

      return {
        success: true,
        user: {
          id: user.id,
          username: user.username,
          fullName: user.fullName,
          email: user.email,
          staffId: user.staffId,
          phone: user.phone,
          status: user.status,
          role: user.role,
        },
      };
    } catch (err: any) {
      set.status = 400;
      return { success: false, message: err.message };
    }
  }, {
    body: t.Object({
      salonId: t.String(),
      staffId: t.Optional(t.String()),
      fullName: t.Optional(t.String()),
      username: t.String(),
      password: t.String(),
      email: t.Optional(t.String()),
      phone: t.Optional(t.String()),
      pin: t.Optional(t.String()),
      avgDurationMinutes: t.Optional(t.Number()),
    }),
  })

  // 9. List Staff Logins for a Salon
  .get('/staff/:salonId', async ({ params, headers, cookie, set }) => {
    const guard = await requireAuthRole(
      headers as Record<string, string | undefined>,
      cookie as Record<string, { value?: unknown }>,
      set,
      [...TEAM_VIEW_ROLES]
    );
    if (!guard.ok) return guard.body;

    const salon = await repository.getSalonBySlug(params.salonId) || (await repository.getAllSalons()).find(s => s.id === params.salonId);
    const targetSalonId = salon ? salon.id : params.salonId;
    if (!hasTenantStaffAccess(guard.user, targetSalonId, salon?.organizationId)) {
      set.status = 403;
      return { success: false, message: 'Forbidden: Cross-tenant staff directory access denied' };
    }
    const staffUsers = await authService.listStaffUsersBySalon(targetSalonId);
    return { staffUsers: staffUsers.map((u) => authService.sanitizeUser(u)) };
  })

  // 9a. Get Single Staff Member Account
  .get('/staff/member/:userId', async ({ params, headers, cookie, set }) => {
    const guard = await requireAuthRole(
      headers as Record<string, string | undefined>,
      cookie as Record<string, { value?: unknown }>,
      set,
      [...TEAM_VIEW_ROLES]
    );
    if (!guard.ok) return guard.body;

    const user = await authService.getUserById(params.userId);
    if (!user) {
      set.status = 404;
      return { success: false, message: 'Staff user not found' };
    }
    if (guard.user.id !== user.id && !hasTenantStaffAccess(guard.user, user.salonId, user.organizationId)) {
      set.status = 403;
      return { success: false, message: 'Forbidden: Cross-tenant staff profile access denied' };
    }
    return {
      success: true,
      user: {
        id: user.id,
        username: user.username,
        fullName: user.fullName,
        email: user.email,
        phone: user.phone,
        role: user.role,
        staffId: user.staffId,
        salonId: user.salonId,
        status: user.status,
        createdAt: user.createdAt,
        hasPin: Boolean(user.pinHash),
      },
    };
  })

  // 9b. Update Staff Member Account (Owner Panel)
  .patch('/staff/:userId', async ({ params, body, headers, cookie, set }) => {
    const guard = await requireAuthRole(
      headers as Record<string, string | undefined>,
      cookie as Record<string, { value?: unknown }>,
      set,
      [...OWNER_STAFF_ROLES]
    );
    if (!guard.ok) return guard.body;

    try {
      const targetUser = await authService.getUserById(params.userId);
      if (!targetUser) {
        set.status = 404;
        return { success: false, message: 'Staff user not found' };
      }
      if (!hasTenantStaffAccess(guard.user, targetUser.salonId, targetUser.organizationId)) {
        set.status = 403;
        return { success: false, message: 'Forbidden: Cross-tenant staff modification denied' };
      }

      const { fullName, email, phone, pin, avgDurationMinutes, status } = body as {
        fullName?: string;
        email?: string;
        phone?: string;
        pin?: string;
        avgDurationMinutes?: number;
        status?: 'ACTIVE' | 'SUSPENDED';
      };

      const updatedUser = await authService.updateUser(params.userId, {
        fullName,
        email,
        phone,
        status,
      });

      if (!updatedUser) {
        set.status = 404;
        return { success: false, message: 'Staff user not found' };
      }

      if (pin && /^\d{4}$/.test(pin)) {
        await authService.setStaffPin(params.userId, pin);
      }

      if (updatedUser.staffId && avgDurationMinutes) {
        await repository.updateStylistPreference(updatedUser.staffId, {
          customAvgDurationMinutes: avgDurationMinutes,
        });
      }

      return { success: true, user: authService.sanitizeUser(updatedUser) };
    } catch (err: any) {
      set.status = 400;
      return { success: false, message: err.message };
    }
  }, {
    body: t.Object({
      fullName: t.Optional(t.String()),
      email: t.Optional(t.String()),
      phone: t.Optional(t.String()),
      pin: t.Optional(t.String()),
      avgDurationMinutes: t.Optional(t.Number()),
      status: t.Optional(t.Union([t.Literal('ACTIVE'), t.Literal('SUSPENDED')])),
    }),
  })

  // 9c. Reset Staff Password (Owner Panel)
  .post('/staff/:userId/reset-password', async ({ params, body, headers, cookie, set }) => {
    const guard = await requireAuthRole(
      headers as Record<string, string | undefined>,
      cookie as Record<string, { value?: unknown }>,
      set,
      [...OWNER_STAFF_ROLES]
    );
    if (!guard.ok) return guard.body;

    try {
      const targetUser = await authService.getUserById(params.userId);
      if (!targetUser) {
        set.status = 404;
        return { success: false, message: 'Staff user not found' };
      }
      if (!hasTenantStaffAccess(guard.user, targetUser.salonId, targetUser.organizationId)) {
        set.status = 403;
        return { success: false, message: 'Forbidden: Cross-tenant password reset denied' };
      }

      const { newPassword } = body as { newPassword: string };
      if (!newPassword || newPassword.length < 6) {
        set.status = 400;
        return { success: false, message: 'Password must be at least 6 characters long' };
      }
      await authService.updatePassword(params.userId, newPassword);
      await authService.revokeAllUserSessions(params.userId);
      return { success: true, message: 'Password updated successfully' };
    } catch (err: any) {
      set.status = 400;
      return { success: false, message: err.message };
    }
  }, {
    body: t.Object({
      newPassword: t.String(),
    }),
  })

  // 9d. Delete Staff Member Account (Owner Panel)
  .delete('/staff/:userId', async ({ params, headers, cookie, set }) => {
    const guard = await requireAuthRole(
      headers as Record<string, string | undefined>,
      cookie as Record<string, { value?: unknown }>,
      set,
      [...OWNER_STAFF_ROLES]
    );
    if (!guard.ok) return guard.body;

    try {
      const user = await authService.getUserById(params.userId);
      if (!user) {
        set.status = 404;
        return { success: false, message: 'Staff user not found' };
      }
      if (!hasTenantStaffAccess(guard.user, user.salonId, user.organizationId)) {
        set.status = 403;
        return { success: false, message: 'Forbidden: Cross-tenant staff deletion denied' };
      }
      await authService.revokeAllUserSessions(params.userId);
      await authService.deleteUser(params.userId);
      return { success: true, message: 'Staff member removed successfully' };
    } catch (err: any) {
      set.status = 400;
      return { success: false, message: err.message };
    }
  })

  // 10. Staff Preference Update (Calibrate personal speed or status)
  .post('/staff/preference', async ({ body, headers, cookie, set }) => {
    const guard = await requireAuthRole(
      headers as Record<string, string | undefined>,
      cookie as Record<string, { value?: unknown }>,
      set,
      [...TEAM_VIEW_ROLES]
    );
    if (!guard.ok) return guard.body;

    const { staffId, customAvgDurationMinutes, isActive } = body as {
      staffId: string;
      customAvgDurationMinutes?: number;
      isActive?: boolean;
    };

    if (customAvgDurationMinutes !== undefined) {
      if (typeof customAvgDurationMinutes !== 'number' || customAvgDurationMinutes < 5 || customAvgDurationMinutes > 120) {
        set.status = 400;
        return { success: false, message: 'Speed calibration pace must be between 5 and 120 minutes' };
      }
    }

    const allSalons = await repository.getAllSalons();
    const salon = allSalons.find((s) => s.stylists.some((st) => st.id === staffId));
    if (guard.user.role !== 'SUPER_ADMIN') {
      if (!salon || !isAuthorizedSalonStaff(guard.user, salon.id, salon)) {
        set.status = 403;
        return { success: false, message: 'Forbidden: Cross-tenant staff preference update denied' };
      }
      if (guard.user.role === 'STAFF' && guard.user.staffId && guard.user.staffId !== staffId) {
        set.status = 403;
        return { success: false, message: 'Forbidden: Stylists can only update their own preference' };
      }
    }

    await repository.updateStylistPreference(staffId, { customAvgDurationMinutes, isActive }, salon?.id);

    // Recalculate queue and broadcast to all connected surfaces
    if (salon) {
      await queueEngine.recalculateQueue(salon.id);
      const activeTickets = await repository.getActiveTickets(salon.id);
      websocketHub.broadcastToSalon(salon.id, {
        type: 'QUEUE_UPDATED',
        salonId: salon.id,
        activeQueueCount: activeTickets.length,
        timestamp: new Date().toISOString(),
      }, salon.slug);
    }

    return { success: true };
  }, {
    body: t.Object({
      staffId: t.String(),
      customAvgDurationMinutes: t.Optional(t.Number()),
      isActive: t.Optional(t.Boolean()),
    }),
  })

  // 10b. Staff Service Duration Overrides (Fetch Stylist Overrides)
  .get('/staff/service-durations/:stylistId', async ({ params, set }) => {
    try {
      const overrides = await repository.getStylistServiceDurations(params.stylistId);
      return { success: true, overrides };
    } catch (err: any) {
      set.status = 500;
      return { success: false, message: err.message || 'Failed to fetch stylist service durations' };
    }
  }, {
    params: t.Object({
      stylistId: t.String(),
    }),
  })

  // 10c. Staff Service Duration Overrides (Save Stylist Overrides)
  .post('/staff/service-durations', async ({ body, headers, cookie, set }) => {
    const guard = await requireAuthRole(
      headers as Record<string, string | undefined>,
      cookie as Record<string, { value?: unknown }>,
      set,
      [...TEAM_VIEW_ROLES]
    );
    if (!guard.ok) return guard.body;

    try {
      const { salonId, stylistId, overrides } = body as {
        salonId: string;
        stylistId: string;
        overrides: Record<string, number | null>;
      };

      if (!salonId || !stylistId) {
        set.status = 400;
        return { success: false, message: 'salonId and stylistId are required' };
      }
      const targetSalon =
        (await repository.getSalonBySlug(salonId)) ||
        (await repository.getAllSalons()).find((s) => s.id === salonId);
      const resolvedSalonId = targetSalon ? targetSalon.id : salonId;
      if (!isAuthorizedSalonStaff(guard.user, resolvedSalonId, targetSalon)) {
        set.status = 403;
        return { success: false, message: 'Forbidden: Cross-tenant service calibration denied' };
      }
      if (!(await stylistRepo.verifyStylistInSalon(resolvedSalonId, stylistId))) {
        set.status = 403;
        return { success: false, message: 'Forbidden: Stylist does not belong to this salon' };
      }

      await repository.saveStylistServiceDurations(resolvedSalonId, stylistId, overrides);

      // Recalculate queue wait times and broadcast
      await queueEngine.recalculateQueue(resolvedSalonId);
      const activeTickets = await repository.getActiveTickets(resolvedSalonId);
      websocketHub.broadcastToSalon(resolvedSalonId, {
        type: 'QUEUE_UPDATED',
        salonId: resolvedSalonId,
        tickets: activeTickets,
        activeQueueCount: activeTickets.length,
        timestamp: new Date().toISOString(),
      }, targetSalon?.slug);

      const updated = await repository.getStylistServiceDurations(stylistId);
      return { success: true, overrides: updated, message: 'Custom service durations saved successfully' };
    } catch (err: any) {
      set.status = 400;
      return { success: false, message: err.message || 'Failed to update service durations' };
    }
  }, {
    body: t.Object({
      salonId: t.String(),
      stylistId: t.String(),
      overrides: t.Record(t.String(), t.Union([t.Number(), t.Null()])),
    }),
  })

  // 11. Customer Account Registration & Session Issuance (From Door QR, Live Ticket, or Register Page)
  .post('/customer/register', async ({ body, headers, request, set, cookie }) => {
    const { name, phone, username, email, password } = body as {
      name: string;
      phone?: string;
      username?: string;
      email?: string;
      password?: string;
    };

    if (!name?.trim() || name.trim().length < 2) {
      set.status = 400;
      return { success: false, message: 'Valid name is required (minimum 2 characters)' };
    }

    const cleanEmail = email?.trim().toLowerCase() || null;
    if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      set.status = 400;
      return { success: false, message: 'Valid email address format is required' };
    }

    let cleanPhone: string | null = null;
    const hasPhoneProvided = phone !== undefined && phone !== null && phone.trim().length > 0;
    if (hasPhoneProvided) {
      const sanitized = phone.trim().replace(/[^0-9+]/g, '');
      const rawDigits = sanitized.replace(/[^0-9]/g, '');
      if (!rawDigits || rawDigits.length < 7 || rawDigits.length > 15) {
        set.status = 400;
        return { success: false, message: 'Valid phone number with 7-15 digits is required' };
      }
      cleanPhone = sanitized;
    }

    if (!cleanPhone && !cleanEmail && !username?.trim()) {
      set.status = 400;
      return { success: false, message: 'Valid email, username, or phone number is required' };
    }

    const cleanName = name.trim();
    const finalPassword = password && password.length >= 6 ? password : 'Customer@123';

    try {
      // 1. Check if user with this email or phone already exists
      if (cleanEmail) {
        const existingEmail = await authService.getUserByEmail(cleanEmail);
        if (existingEmail) {
          set.status = 400;
          return { success: false, message: `An account with email '${cleanEmail}' is already registered. Please sign in instead.` };
        }
      }

      if (cleanPhone) {
        const existingPhones = await authService.getUsersByPhone(cleanPhone);
        if (existingPhones && existingPhones.length > 0) {
          set.status = 400;
          return { success: false, message: `Mobile phone number '${cleanPhone}' is already registered. Please sign in instead.` };
        }
      }

      // 2. Resolve guaranteed unique username
      let targetUsername = username?.trim().toLowerCase();
      if (targetUsername) {
        const existingUser = await authService.getUserByUsername(targetUsername);
        if (existingUser) {
          set.status = 400;
          return { success: false, message: `Username '${targetUsername}' is already taken. Please choose another.` };
        }
      } else {
        const base = (
          (cleanEmail ? cleanEmail.split('@')[0] : null) ||
          (cleanPhone ? `cust_${cleanPhone.replace(/[^0-9]/g, '').slice(-6)}` : null) ||
          'user'
        ).toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 15);
        let candidate = `${base}_${Math.random().toString(36).substring(2, 6)}`;
        let attempts = 0;
        while (attempts < 5) {
          const check = await authService.getUserByUsername(candidate);
          if (!check) break;
          candidate = `${base}_${Math.random().toString(36).substring(2, 6)}`;
          attempts++;
        }
        targetUsername = candidate;
      }

      // 3. Create User account with role 'CUSTOMER'
      const user = await authService.createUser({
        username: targetUsername,
        password: finalPassword,
        fullName: cleanName,
        phone: cleanPhone || '',
        email: cleanEmail,
        role: 'CUSTOMER',
      });

      // 4. Insert or update customers table
      const custId = 'cust-' + Math.random().toString(36).substring(2, 9);
      const custPhone = user.phone || cleanPhone || (cleanEmail ? cleanEmail.replace(/[@.]/g, '_').slice(0, 20) : `c_${custId.slice(-10)}`);
      if (isMySqlConnected) {
        const db = getDb();
        await db.query(
          `INSERT INTO customers (id, name, phone, password_hash)
           VALUES (?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE name = VALUES(name), password_hash = COALESCE(VALUES(password_hash), password_hash)`,
          [custId, cleanName, custPhone, user.passwordHash]
        );
      }

      // 3. Issue hardened session token cookie
      const session = await authService.createSession(user.id);
      setSessionCookie(cookie, session.token, headers as Record<string, string | undefined>, request);

      return {
        success: true,
        token: session.token,
        customer: { id: custId, name: cleanName, phone: cleanPhone || custPhone },
        user: {
          id: user.id,
          username: user.username,
          fullName: user.fullName,
          phone: user.phone,
          email: user.email,
          role: user.role,
          status: user.status,
        },
      };
    } catch (err: any) {
      set.status = 400;
      return { success: false, message: err.message };
    }
  }, {
    body: t.Object({
      name: t.String(),
      phone: t.Optional(t.String()),
      username: t.Optional(t.String()),
      email: t.Optional(t.String()),
      password: t.Optional(t.String()),
    }),
  })

  // 12. Platform Metrics (Super Admin)
  .get('/platform/metrics', async ({ headers, cookie, set }) => {
    const guard = await requireAuthRole(
      headers as Record<string, string | undefined>,
      cookie as Record<string, { value?: unknown }>,
      set,
      ['SUPER_ADMIN']
    );
    if (!guard.ok) return guard.body;
    return await repository.getPlatformMetrics();
  });

