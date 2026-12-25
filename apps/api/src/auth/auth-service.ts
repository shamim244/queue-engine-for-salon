import { isMySqlConnected, getDb } from '../db/mysql';
import { repository } from '../db/repository';
import { cacheService } from '../cache/cache.service';
import type { User, UserRole, UserStatus, Customer, Session, Organization, Salon, Stylist } from '../engine/types';
import { generateSecureId } from '../security/id-generator';
import { parseAndValidateMobile } from '../security/phone-validator';

// In-Memory user & session storage fallback
const memoryUsers = new Map<string, User>();
const memorySessions = new Map<string, Session>();
const memorySessionCachedAt = new Map<string, number>();
const memoryCustomers = new Map<string, Customer>();
const LOCAL_SESSION_CACHE_TTL_MS = 10_000;
const sessionCacheKey = (token: string) => `session:${token}`;

function getSessionTtlSeconds(expiresAt: string | Date): number {
  const remainingMs = new Date(expiresAt).getTime() - Date.now();
  return Math.max(1, Math.floor(remainingMs / 1000));
}

export interface AuthenticatedUser extends User {
  user: User;
  session: Session;
  organization: Organization | null;
  salon: Salon | null;
  staff: Stylist | null;
  branches: Salon[];
}

export const authService = {
  // 1. Password Hashing (Bun Native bcrypt)
  async hashPassword(password: string): Promise<string> {
    return await Bun.password.hash(password, {
      algorithm: 'bcrypt',
      cost: 10,
    });
  },

  async verifyPassword(password: string, hash: string): Promise<boolean> {
    return await Bun.password.verify(password, hash);
  },

  // 2. 4-Digit Mirror Tablet PIN Hashing
  async hashPin(pin: string): Promise<string> {
    return await Bun.password.hash(pin.trim(), {
      algorithm: 'bcrypt',
      cost: 10,
    });
  },

  async verifyPin(pin: string, hash: string): Promise<boolean> {
    return await Bun.password.verify(pin.trim(), hash);
  },

  // 3. User Creation (Multi-Identifier & Additive RBAC)
  async createUser(params: {
    username: string;
    password: string;
    role: UserRole;
    fullName?: string | null;
    organizationId?: string | null;
    salonId?: string | null;
    staffId?: string | null;
    phone?: string | null;
    email?: string | null;
    pin?: string | null;
    status?: UserStatus;
  }): Promise<User> {
    const cleanUsername = params.username.trim().toLowerCase();
    const existing = await this.getUserByUsername(cleanUsername);
    if (existing) {
      throw new Error(`Username '${cleanUsername}' is already taken.`);
    }

    if (params.email && params.email.trim()) {
      const cleanEmail = params.email.trim().toLowerCase();
      const existingEmail = await this.getUserByEmail(cleanEmail);
      if (existingEmail) {
        throw new Error(`Email address '${cleanEmail}' is already registered to another account.`);
      }
    }

    if (params.phone && params.phone.trim()) {
      const phoneValidation = parseAndValidateMobile(params.phone.trim());
      if (!phoneValidation.isValid) {
        throw new Error(phoneValidation.error || 'Invalid mobile phone number format.');
      }
      const cleanPhone = phoneValidation.normalizedPhone;
      if (params.role === 'STAFF') {
        const existingPhones = await this.getUsersByPhone(cleanPhone);
        if (existingPhones && existingPhones.some((u) => u.role === 'STAFF')) {
          throw new Error(`Mobile phone number '${params.phone.trim()}' is already registered to another user account.`);
        }
      }
      params.phone = cleanPhone;
    }

    const id = generateSecureId('usr-', 8);
    const passwordHash = await this.hashPassword(params.password);
    const pinHash = params.pin ? await this.hashPin(params.pin) : null;

    const user: User = {
      id,
      organizationId: params.organizationId || null,
      salonId: params.salonId || null,
      username: cleanUsername,
      fullName: params.fullName ? params.fullName.trim() : null,
      phone: params.phone ? params.phone.trim() : null,
      email: params.email ? params.email.trim().toLowerCase() : null,
      passwordHash,
      pinHash,
      role: params.role,
      staffId: params.staffId || null,
      status: params.status || 'ACTIVE',
      lastLoginAt: null,
      createdAt: new Date().toISOString(),
    };

    memoryUsers.set(user.username, user);
    memoryUsers.set(user.id, user);
    if (user.phone) memoryUsers.set(`phone:${user.phone}`, user);
    if (user.email) memoryUsers.set(`email:${user.email}`, user);

    if (isMySqlConnected) {
      const db = getDb();
      await db.query(
        `INSERT INTO users (id, organization_id, salon_id, username, full_name, phone, email, password_hash, pin_hash, role, staff_id, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          user.id,
          user.organizationId,
          user.salonId,
          user.username,
          user.fullName,
          user.phone,
          user.email,
          user.passwordHash,
          user.pinHash,
          user.role,
          user.staffId,
          user.status,
        ]
      );
    }

    return user;
  },

  // 4. Multi-Identifier Lookup (Username, Phone, or Email)
  async getUserByIdentifier(identifier: string): Promise<User | null> {
    const clean = identifier.trim().toLowerCase();
    const cleanPhone = identifier.trim().replace(/[^0-9+]/g, '');
    const national10 = cleanPhone.replace(/\D/g, '').slice(-10);

    if (isMySqlConnected) {
      const db = getDb();
      let query = 'SELECT * FROM users WHERE username = ? OR email = ?';
      const params: any[] = [clean, clean];

      if (cleanPhone) {
        query += ' OR phone = ? OR phone = ? OR phone LIKE ?';
        params.push(cleanPhone, `+91${national10}`, `%${national10}`);
      }
      query += ' LIMIT 1';

      const [rows]: any = await db.query(query, params);
      if (rows.length === 0) return null;
      return this.mapUserRow(rows[0]);
    }

    // Check memory maps
    return (
      memoryUsers.get(clean) ||
      (cleanPhone ? memoryUsers.get(`phone:${cleanPhone}`) : null) ||
      (national10 ? memoryUsers.get(`phone:+91${national10}`) : null) ||
      memoryUsers.get(`email:${clean}`) ||
      Array.from(memoryUsers.values()).find(
        (u) =>
          u.username === clean ||
          u.email === clean ||
          (cleanPhone && u.phone === cleanPhone) ||
          (national10 && u.phone === `+91${national10}`) ||
          (national10.length === 10 && u.phone?.replace(/\D/g, '').endsWith(national10))
      ) ||
      null
    );
  },

  async getUserByUsername(username: string): Promise<User | null> {
    const clean = username.trim().toLowerCase();
    if (isMySqlConnected) {
      const db = getDb();
      const [rows]: any = await db.query('SELECT * FROM users WHERE username = ? LIMIT 1', [clean]);
      if (rows.length === 0) return null;
      return this.mapUserRow(rows[0]);
    }
    return memoryUsers.get(clean) || null;
  },

  async getUserByEmail(email: string): Promise<User | null> {
    const clean = email.trim().toLowerCase();
    if (!clean) return null;
    if (isMySqlConnected) {
      const db = getDb();
      const [rows]: any = await db.query('SELECT * FROM users WHERE LOWER(email) = ? LIMIT 1', [clean]);
      if (rows.length === 0) return null;
      return this.mapUserRow(rows[0]);
    }
    return (
      memoryUsers.get(`email:${clean}`) ||
      Array.from(memoryUsers.values()).find((u) => u.email?.toLowerCase() === clean) ||
      null
    );
  },

  async getUsersByPhone(phone: string): Promise<User[]> {
    const cleanPhone = phone.trim().replace(/[^0-9+]/g, '');
    if (!cleanPhone) return [];
    const national10 = cleanPhone.replace(/\D/g, '').slice(-10);
    if (isMySqlConnected) {
      const db = getDb();
      const [rows]: any = await db.query(
        'SELECT * FROM users WHERE phone = ? OR phone = ? OR phone LIKE ?',
        [cleanPhone, national10, `%${national10}`]
      );
      return rows.map((r: any) => this.mapUserRow(r));
    }
    return Array.from(memoryUsers.values()).filter(
      (u) =>
        u.phone === cleanPhone ||
        u.phone?.replace(/[^0-9+]/g, '') === cleanPhone ||
        (national10.length === 10 && u.phone?.replace(/\D/g, '').endsWith(national10))
    );
  },

  async getUserById(id: string): Promise<User | null> {
    if (isMySqlConnected) {
      const db = getDb();
      const [rows]: any = await db.query('SELECT * FROM users WHERE id = ? LIMIT 1', [id]);
      if (rows.length === 0) return null;
      return this.mapUserRow(rows[0]);
    }
    return memoryUsers.get(id) || null;
  },

  mapUserRow(r: any): User {
    return {
      id: r.id,
      organizationId: r.organization_id || null,
      salonId: r.salon_id || null,
      username: r.username,
      fullName: r.full_name || null,
      phone: r.phone || null,
      email: r.email || null,
      passwordHash: r.password_hash,
      pinHash: r.pin_hash || null,
      role: r.role,
      staffId: r.staff_id || null,
      status: r.status || 'ACTIVE',
      lastLoginAt: r.last_login_at || null,
      createdAt: r.created_at,
    };
  },

  // 5. Stateful Session Management (Zero-Trust Session Tokens)
  async createSession(userId: string, metadata?: { ip?: string; userAgent?: string }): Promise<Session> {
    const id = generateSecureId('sess-', 10);
    // 64-character crypto token
    const token = crypto.randomUUID().replace(/-/g, '') + crypto.randomUUID().replace(/-/g, '');
    const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000); // 30-day session

    const session: Session = {
      id,
      userId,
      token,
      ipAddress: metadata?.ip || null,
      userAgent: metadata?.userAgent || null,
      expiresAt: expiresAt.toISOString(),
      createdAt: new Date().toISOString(),
    };

    memorySessions.set(token, session);
    memorySessionCachedAt.set(token, Date.now());

    if (cacheService.isRedisAvailable()) {
      await cacheService.set(sessionCacheKey(token), session, getSessionTtlSeconds(expiresAt)).catch(() => {});
    }

    if (isMySqlConnected) {
      const db = getDb();
      await db.query(
        `INSERT INTO sessions (id, user_id, token, ip_address, user_agent, expires_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [session.id, session.userId, session.token, session.ipAddress, session.userAgent, expiresAt]
      );
    }

    return session;
  },

  async validateSession(token: string): Promise<AuthenticatedUser | null> {
    if (!token) return null;

    let session: Session | null = null;
    const key = sessionCacheKey(token);
    const redisAvailable = cacheService.isRedisAvailable();

    if (redisAvailable) {
      // Check centralized Redis first so revocations on other workers take effect immediately
      session = await cacheService.get<Session>(key).catch(() => null);
      if (session) {
        memorySessions.set(token, session);
        memorySessionCachedAt.set(token, Date.now());
      } else {
        memorySessions.delete(token);
        memorySessionCachedAt.delete(token);
      }
    } else {
      const local = memorySessions.get(token) || null;
      const cachedAt = memorySessionCachedAt.get(token) || 0;
      const isLocalFresh = !isMySqlConnected || Date.now() - cachedAt < LOCAL_SESSION_CACHE_TTL_MS;
      if (local && isLocalFresh) {
        session = local;
      } else if (local && isMySqlConnected) {
        memorySessions.delete(token);
        memorySessionCachedAt.delete(token);
      }
    }

    if (!session && isMySqlConnected) {
      try {
        const db = getDb();
        const [rows]: any = await db.query(
          'SELECT * FROM sessions WHERE token = ? AND expires_at > NOW() LIMIT 1',
          [token]
        );
        if (rows.length > 0) {
          const r = rows[0];
          session = {
            id: r.id,
            userId: r.user_id,
            token: r.token,
            ipAddress: r.ip_address,
            userAgent: r.user_agent,
            expiresAt: r.expires_at,
            createdAt: r.created_at,
          };
          memorySessions.set(token, session);
          memorySessionCachedAt.set(token, Date.now());
          if (redisAvailable) {
            await cacheService.set(key, session, getSessionTtlSeconds(session.expiresAt)).catch(() => {});
          }
        }
      } catch (err: any) {
        console.warn(`[authService.validateSession] MySQL lookup error: ${err.message}`);
      }
    }

    if (!session) return null;
    if (new Date(session.expiresAt).getTime() <= Date.now()) {
      memorySessions.delete(token);
      memorySessionCachedAt.delete(token);
      if (redisAvailable) {
        await cacheService.del(key).catch(() => {});
      }
      return null;
    }

    const user = await this.getUserById(session.userId);
    if (!user || user.status !== 'ACTIVE') return null;

    return await this.buildAuthContext(user, session);
  },

  async verifyToken(token: string): Promise<AuthenticatedUser | null> {
    return this.validateSession(token);
  },

  async revokeSession(token: string): Promise<boolean> {
    memorySessions.delete(token);
    memorySessionCachedAt.delete(token);
    if (cacheService.isRedisAvailable()) {
      await cacheService.del(sessionCacheKey(token)).catch(() => {});
    }
    if (isMySqlConnected) {
      const db = getDb();
      await db.query('DELETE FROM sessions WHERE token = ?', [token]);
    }
    return true;
  },

  sanitizeUser<T extends User>(user: T): Omit<T, 'passwordHash' | 'pinHash'> & { hasPassword: boolean } {
    const { passwordHash, pinHash, ...safe } = user;
    return {
      ...safe,
      hasPassword: Boolean(passwordHash),
    };
  },

  async revokeAllOtherSessions(userId: string, keepToken?: string | null): Promise<boolean> {
    const tokensToInvalidate = new Set<string>();
    for (const [t, s] of memorySessions.entries()) {
      if (s.userId === userId && t !== keepToken) {
        tokensToInvalidate.add(t);
        memorySessions.delete(t);
        memorySessionCachedAt.delete(t);
      }
    }
    if (isMySqlConnected) {
      const db = getDb();
      if (cacheService.isRedisAvailable()) {
        const [rows]: any = keepToken
          ? await db.query('SELECT token FROM sessions WHERE user_id = ? AND token <> ?', [userId, keepToken])
          : await db.query('SELECT token FROM sessions WHERE user_id = ?', [userId]);
        for (const r of rows || []) {
          if (r.token) tokensToInvalidate.add(r.token);
        }
      }
      if (keepToken) {
        await db.query('DELETE FROM sessions WHERE user_id = ? AND token <> ?', [userId, keepToken]);
      } else {
        await db.query('DELETE FROM sessions WHERE user_id = ?', [userId]);
      }
    }
    if (cacheService.isRedisAvailable() && tokensToInvalidate.size > 0) {
      await Promise.all(
        Array.from(tokensToInvalidate).map((t) => cacheService.del(sessionCacheKey(t)).catch(() => {}))
      );
    }
    return true;
  },

  async revokeAllUserSessions(userId: string): Promise<boolean> {
    const tokensToInvalidate = new Set<string>();
    for (const [t, s] of memorySessions.entries()) {
      if (s.userId === userId) {
        tokensToInvalidate.add(t);
        memorySessions.delete(t);
        memorySessionCachedAt.delete(t);
      }
    }
    if (isMySqlConnected) {
      const db = getDb();
      if (cacheService.isRedisAvailable()) {
        const [rows]: any = await db.query('SELECT token FROM sessions WHERE user_id = ?', [userId]);
        for (const r of rows || []) {
          if (r.token) tokensToInvalidate.add(r.token);
        }
      }
      await db.query('DELETE FROM sessions WHERE user_id = ?', [userId]);
    }
    if (cacheService.isRedisAvailable() && tokensToInvalidate.size > 0) {
      await Promise.all(
        Array.from(tokensToInvalidate).map((t) => cacheService.del(sessionCacheKey(t)).catch(() => {}))
      );
    }
    return true;
  },

  // 6. User Authentication with Session Issuance
  // Enforces 3-Tier Credential Hierarchy:
  // Tier 1: Email + Password (Primary & strictly unique)
  // Tier 2: Username + Password (Secondary & strictly unique)
  // Tier 3: Mobile Phone + Password (Multi-account disambiguation)
  async authenticateUser(
    identifier: string,
    password: string,
    metadata?: { ip?: string; userAgent?: string }
  ): Promise<AuthenticatedUser | null> {
    const clean = (identifier || '').trim();
    if (!clean || !password) return null;

    let candidateUser: User | null = null;

    // 1. If identifier contains '@', look up strictly by email (Tier 1)
    if (clean.includes('@')) {
      candidateUser = await this.getUserByEmail(clean);
      if (!candidateUser || candidateUser.status !== 'ACTIVE') return null;
      const isValid = await this.verifyPassword(password, candidateUser.passwordHash);
      if (!isValid) return null;
    } else {
      // 2. Try username lookup first (Tier 2)
      const byUsername = await this.getUserByUsername(clean);
      if (byUsername && byUsername.status === 'ACTIVE') {
        const isValid = await this.verifyPassword(password, byUsername.passwordHash);
        if (isValid) {
          candidateUser = byUsername;
        }
      }

      // 3. If not resolved by username, test phone resolution across all matching users (Tier 3)
      if (!candidateUser) {
        const phoneCandidates = await this.getUsersByPhone(clean);
        for (const candidate of phoneCandidates) {
          if (candidate.status === 'ACTIVE') {
            const isValid = await this.verifyPassword(password, candidate.passwordHash);
            if (isValid) {
              candidateUser = candidate;
              break;
            }
          }
        }
      }
    }

    if (!candidateUser) return null;

    // Update last login
    const now = new Date().toISOString();
    candidateUser.lastLoginAt = now;
    if (isMySqlConnected) {
      const db = getDb();
      await db.query('UPDATE users SET last_login_at = NOW() WHERE id = ?', [candidateUser.id]);
    }

    const session = await this.createSession(candidateUser.id, metadata);
    return await this.buildAuthContext(candidateUser, session);
  },

  // 7. 4-Digit PIN Authentication (Shared Mirror Tablet Switcher)
  async authenticateByPin(
    salonId: string,
    staffId: string,
    pin: string,
    metadata?: { ip?: string; userAgent?: string }
  ): Promise<AuthenticatedUser | null> {
    let user: User | null = null;

    if (isMySqlConnected) {
      const db = getDb();
      const [rows]: any = await db.query(
        'SELECT * FROM users WHERE staff_id = ? AND salon_id = ? LIMIT 1',
        [staffId, salonId]
      );
      if (rows.length > 0) user = this.mapUserRow(rows[0]);
    } else {
      user = Array.from(memoryUsers.values()).find(
        (u) => u.staffId === staffId && u.salonId === salonId
      ) || null;
    }

    if (!user || !user.pinHash || user.status !== 'ACTIVE') return null;

    const isPinValid = await this.verifyPin(pin, user.pinHash);
    if (!isPinValid) return null;

    const session = await this.createSession(user.id, metadata);
    return await this.buildAuthContext(user, session);
  },

  async setStaffPin(userId: string, pin: string): Promise<boolean> {
    if (!/^\d{4}$/.test(pin.trim())) {
      throw new Error('PIN must be exactly 4 digits');
    }
    const pinHash = await this.hashPin(pin);
    const user = await this.getUserById(userId);
    if (user) {
      user.pinHash = pinHash;
      memoryUsers.set(user.username, user);
      memoryUsers.set(user.id, user);
    }
    if (isMySqlConnected) {
      const db = getDb();
      await db.query('UPDATE users SET pin_hash = ? WHERE id = ?', [pinHash, userId]);
    }
    return true;
  },

  // 8. Password Management
  async updatePassword(userId: string, newPassword: string): Promise<boolean> {
    const passwordHash = await this.hashPassword(newPassword);
    const user = await this.getUserById(userId);
    if (user) {
      user.passwordHash = passwordHash;
      memoryUsers.set(user.username, user);
      memoryUsers.set(user.id, user);
    }

    if (isMySqlConnected) {
      const db = getDb();
      await db.query('UPDATE users SET password_hash = ? WHERE id = ?', [passwordHash, userId]);
    }
    return true;
  },

  async listStaffUsersBySalon(salonId: string): Promise<User[]> {
    if (isMySqlConnected) {
      const db = getDb();
      const [rows]: any = await db.query(
        'SELECT * FROM users WHERE salon_id = ? AND role = "STAFF"',
        [salonId]
      );
      return rows.map((r: any) => this.mapUserRow(r));
    }
    return Array.from(memoryUsers.values()).filter((u) => u.salonId === salonId && u.role === 'STAFF');
  },

  // 12. Enterprise Platform User Directory (Super Admin)
  async listAllUsers(params?: {
    role?: string;
    salonId?: string;
    search?: string;
  }): Promise<(User & { salonName?: string | null; organizationName?: string | null })[]> {
    let allUsers: User[] = [];
    if (isMySqlConnected) {
      const db = getDb();
      let query = 'SELECT * FROM users WHERE 1=1';
      const queryParams: any[] = [];
      if (params?.role && params.role !== 'ALL') {
        query += ' AND role = ?';
        queryParams.push(params.role);
      }
      if (params?.salonId && params.salonId !== 'ALL') {
        query += ' AND salon_id = ?';
        queryParams.push(params.salonId);
      }
      query += ' ORDER BY created_at DESC';
      const [rows]: any = await db.query(query, queryParams);
      allUsers = rows.map((r: any) => this.mapUserRow(r));
    } else {
      const unique = new Map<string, User>();
      for (const u of memoryUsers.values()) {
        unique.set(u.id, u);
      }
      allUsers = Array.from(unique.values()).filter((u) => {
        if (params?.role && params.role !== 'ALL' && u.role !== params.role) return false;
        if (params?.salonId && params.salonId !== 'ALL' && u.salonId !== params.salonId) return false;
        return true;
      });
    }

    if (params?.search && params.search.trim()) {
      const term = params.search.toLowerCase().trim();
      allUsers = allUsers.filter(
        (u) =>
          u.username.toLowerCase().includes(term) ||
          (u.fullName && u.fullName.toLowerCase().includes(term)) ||
          (u.email && u.email.toLowerCase().includes(term)) ||
          (u.phone && u.phone.includes(term))
      );
    }

    // Attach salon and org names in parallel
    const [salons, orgs] = await Promise.all([
      repository.getAllSalons(),
      repository.getAllOrganizations(),
    ]);
    const salonMap = new Map(salons.map((s) => [s.id, s.name]));
    const orgMap = new Map(orgs.map((o) => [o.id, o.name]));

    return allUsers.map((u) => ({
      ...u,
      salonName: u.salonId ? salonMap.get(u.salonId) || null : null,
      organizationName: u.organizationId ? orgMap.get(u.organizationId) || null : null,
    }));
  },

  async updateUser(
    id: string,
    updates: {
      username?: string;
      fullName?: string | null;
      email?: string | null;
      phone?: string | null;
      role?: UserRole;
      status?: UserStatus;
      salonId?: string | null;
      organizationId?: string | null;
    }
  ): Promise<User | null> {
    const user = await this.getUserById(id);
    if (!user) return null;

    if (updates.username !== undefined) {
      const cleanUsername = updates.username.trim().toLowerCase();
      if (!/^[a-z0-9._-]{3,50}$/.test(cleanUsername)) {
        throw new Error('Username must be 3 to 50 characters using letters, numbers, dots, underscores, or hyphens.');
      }
      if (cleanUsername !== user.username) {
        const existingUsername = await this.getUserByUsername(cleanUsername);
        if (existingUsername && existingUsername.id !== id) {
          throw new Error(`Username '${cleanUsername}' is already taken.`);
        }
        memoryUsers.delete(user.username);
        user.username = cleanUsername;
      }
    }

    if (updates.fullName !== undefined) {
      user.fullName = updates.fullName ? updates.fullName.trim() : null;
    }

    if (updates.email !== undefined) {
      const prevEmail = user.email ? user.email.toLowerCase() : null;
      if (updates.email && updates.email.trim()) {
        const cleanEmail = updates.email.trim().toLowerCase();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
          throw new Error('Please enter a valid email address.');
        }
        const existingEmail = await this.getUserByEmail(cleanEmail);
        if (existingEmail && existingEmail.id !== id) {
          throw new Error(`Email address '${cleanEmail}' is already registered to another account.`);
        }
        if (prevEmail && prevEmail !== cleanEmail) {
          memoryUsers.delete(`email:${prevEmail}`);
        }
        user.email = cleanEmail;
        memoryUsers.set(`email:${cleanEmail}`, user);
      } else {
        if (prevEmail) memoryUsers.delete(`email:${prevEmail}`);
        user.email = null;
      }
    }

    if (updates.phone !== undefined) {
      const prevPhone = user.phone;
      if (updates.phone && updates.phone.trim()) {
        const phoneValidation = parseAndValidateMobile(updates.phone.trim());
        if (!phoneValidation.isValid) {
          throw new Error(phoneValidation.error || 'Invalid mobile phone number format.');
        }
        const cleanPhone = phoneValidation.normalizedPhone;
        const existingPhones = await this.getUsersByPhone(cleanPhone);
        const duplicate = existingPhones.find(
          (u) =>
            u.id !== id &&
            ((user.role === 'STAFF' && u.role === 'STAFF') ||
              (user.role === 'SUPER_ADMIN' && u.role === 'SUPER_ADMIN'))
        );
        if (duplicate) {
          throw new Error(`Mobile phone number '${updates.phone.trim()}' is already registered to another account.`);
        }
        if (prevPhone && prevPhone !== cleanPhone) {
          memoryUsers.delete(`phone:${prevPhone}`);
        }
        user.phone = cleanPhone;
        memoryUsers.set(`phone:${cleanPhone}`, user);
      } else {
        if (prevPhone) memoryUsers.delete(`phone:${prevPhone}`);
        user.phone = null;
      }
    }

    if (updates.role !== undefined) user.role = updates.role;
    if (updates.status !== undefined) user.status = updates.status;
    if (updates.salonId !== undefined) user.salonId = updates.salonId;
    if (updates.organizationId !== undefined) user.organizationId = updates.organizationId;

    memoryUsers.set(user.username, user);
    memoryUsers.set(user.id, user);

    if (isMySqlConnected) {
      const db = getDb();
      await db.query(
        `UPDATE users
         SET username = ?, full_name = ?, email = ?, phone = ?, role = ?, status = ?, salon_id = ?, organization_id = ?
         WHERE id = ?`,
        [
          user.username,
          user.fullName,
          user.email,
          user.phone,
          user.role,
          user.status,
          user.salonId,
          user.organizationId,
          id,
        ]
      );
    }

    return user;
  },

  async deleteUser(id: string): Promise<boolean> {
    const user = await this.getUserById(id);
    if (!user) return false;

    memoryUsers.delete(user.username);
    memoryUsers.delete(user.id);
    if (user.phone) memoryUsers.delete(`phone:${user.phone}`);
    if (user.email) memoryUsers.delete(`email:${user.email}`);

    if (isMySqlConnected) {
      const db = getDb();
      await db.query('DELETE FROM users WHERE id = ?', [id]);
    }
    return true;
  },

  // Context builder for multi-branch organizations
  async buildAuthContext(user: User, session: Session): Promise<AuthenticatedUser> {
    const [organization, branches, directSalon] = await Promise.all([
      user.organizationId ? repository.getOrganizationById(user.organizationId) : Promise.resolve(null),
      user.organizationId ? repository.getSalonsByOrganizationId(user.organizationId) : Promise.resolve([]),
      user.salonId ? repository.getSalonById(user.salonId) : Promise.resolve(null),
    ]);

    let salon: Salon | null = directSalon;
    let staff: Stylist | null = null;

    if (user.salonId) {
      if (user.staffId && salon) {
        staff = salon.stylists.find((st) => st.id === user.staffId) || null;
      }
    } else if (branches.length > 0) {
      salon = branches[0];
    }

    return {
      ...user,
      user,
      session,
      organization,
      salon,
      staff,
      branches,
    };
  },

  // 9. Seed Default System Organizations & Users
  async seedDefaultUsers() {
    // 1. Super Admin (Platform Administrator)
    const adminUser = await this.getUserByUsername('admin');
    if (!adminUser) {
      await this.createUser({
        username: 'admin',
        password: 'Admin@123',
        email: 'admin@engineque.com',
        role: 'SUPER_ADMIN',
      });
      console.log('[Auth] Seeded SuperAdmin: admin / Admin@123');
    }

    // 2. Salon Owner (Primary Salon Operations)
    try {
      const ownerUser = await this.getUserByUsername('owner');
      if (!ownerUser) {
        await this.createUser({
          username: 'owner',
          password: 'Owner@123',
          email: 'owner@rameshbarber.com',
          phone: '9876543210',
          role: 'SALON_OWNER',
          organizationId: 'org-ramesh',
          salonId: 'salon-rural-01',
        });
        console.log('[Auth] Seeded Salon Owner: owner / Owner@123');
      } else if (!ownerUser.organizationId || !ownerUser.salonId) {
        ownerUser.organizationId = 'org-ramesh';
        ownerUser.salonId = 'salon-rural-01';
        memoryUsers.set(ownerUser.username, ownerUser);
        memoryUsers.set(ownerUser.id, ownerUser);
        if (isMySqlConnected) {
          await getDb().query(
            'UPDATE users SET organization_id = ?, salon_id = ? WHERE id = ?',
            ['org-ramesh', 'salon-rural-01', ownerUser.id]
          );
        }
      }
    } catch (err: any) {
      console.warn('[Auth] Note on owner seed:', err?.message);
    }

    // 3. Primary Staff / Stylist (Ramesh Kumar, Station Tablet PIN: 1234)
    const rameshUser = await this.getUserByUsername('ramesh');
    if (!rameshUser) {
      await this.createUser({
        username: 'ramesh',
        password: 'Ramesh@123',
        fullName: 'Ramesh Kumar',
        phone: '9876543212',
        email: 'ramesh@rameshbarber.com',
        role: 'STAFF',
        pin: '1234',
        staffId: 'stylist-ramesh-01',
        salonId: 'salon-rural-01',
        organizationId: 'org-ramesh',
      });
      console.log('[Auth] Seeded Staff: ramesh / Ramesh@123 (PIN: 1234)');
    } else if (!rameshUser.pinHash || !rameshUser.staffId) {
      rameshUser.staffId = 'stylist-ramesh-01';
      rameshUser.salonId = 'salon-rural-01';
      rameshUser.organizationId = 'org-ramesh';
      rameshUser.pinHash = await Bun.password.hash('1234', { algorithm: 'bcrypt', cost: 10 });
      memoryUsers.set(rameshUser.username, rameshUser);
      memoryUsers.set(rameshUser.id, rameshUser);
      if (isMySqlConnected) {
        await getDb().query(
          'UPDATE users SET organization_id = ?, salon_id = ?, staff_id = ?, pin_hash = ? WHERE id = ?',
          ['org-ramesh', 'salon-rural-01', 'stylist-ramesh-01', rameshUser.pinHash, rameshUser.id]
        );
      }
    }

    // 4. Secondary Staff / Stylist (Suresh Verma, Station Tablet PIN: 5678)
    const sureshUser = await this.getUserByUsername('suresh');
    if (!sureshUser) {
      await this.createUser({
        username: 'suresh',
        password: 'Suresh@123',
        fullName: 'Suresh Verma',
        phone: '9876543211',
        email: 'suresh@rameshbarber.com',
        role: 'STAFF',
        pin: '5678',
        staffId: 'stylist-suresh-02',
        salonId: 'salon-rural-01',
        organizationId: 'org-ramesh',
      });
      console.log('[Auth] Seeded Staff: suresh / Suresh@123 (PIN: 5678)');
    } else if (!sureshUser.pinHash || !sureshUser.staffId) {
      sureshUser.staffId = 'stylist-suresh-02';
      sureshUser.salonId = 'salon-rural-01';
      sureshUser.organizationId = 'org-ramesh';
      sureshUser.pinHash = await Bun.password.hash('5678', { algorithm: 'bcrypt', cost: 10 });
      memoryUsers.set(sureshUser.username, sureshUser);
      memoryUsers.set(sureshUser.id, sureshUser);
      if (isMySqlConnected) {
        await getDb().query(
          'UPDATE users SET organization_id = ?, salon_id = ?, staff_id = ?, pin_hash = ? WHERE id = ?',
          ['org-ramesh', 'salon-rural-01', 'stylist-suresh-02', sureshUser.pinHash, sureshUser.id]
        );
      }
    }
  },
};

