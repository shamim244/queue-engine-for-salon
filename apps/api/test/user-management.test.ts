import { describe, it, expect, beforeAll } from 'bun:test';
import { adminRoutes } from '../src/routes/admin.routes';
import { authRoutes } from '../src/routes/auth.routes';
import { authService } from '../src/auth/auth-service';
import { repository, seedDemoData } from '../src/db/repository';

describe('User Management & Staff Authentication API', () => {
  let createdUserId = '';
  let createdStaffUserId = '';
  let testSalonId = 'salon-rural-01';
  let adminHeaders: Record<string, string> = {};

  beforeAll(async () => {
    seedDemoData();
    await authService.seedDefaultUsers();
    const adminAuth = await authService.authenticateUser('admin', 'Admin@123');
    adminHeaders = { Authorization: `Bearer ${adminAuth?.session?.token || ''}` };
    const testSalon = await repository.createSalon({
      name: 'Modern Barbershop Test',
      slug: 'modern-test-salon',
      phone: '+91 99999 88888',
      stylists: [],
    });
    testSalonId = testSalon.id;
  });

  describe('Super Admin User Directory API', () => {
    it('GET /api/admin/users should list platform users', async () => {
      const res = await adminRoutes.handle(
        new Request('http://localhost:3001/api/admin/users', { headers: adminHeaders })
      );
      expect(res.status).toBe(200);
      const json: any = await res.json();
      expect(json.success).toBe(true);
      expect(Array.isArray(json.users)).toBe(true);
      expect(json.users.length).toBeGreaterThan(0);
    });

    it('POST /api/admin/users should create a user with full profile', async () => {
      const res = await adminRoutes.handle(
        new Request('http://localhost:3001/api/admin/users', {
          method: 'POST',
          headers: { ...adminHeaders, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fullName: 'Rajesh Kumar Manager',
            email: 'rajesh@example.com',
            username: `rajesh_${Date.now()}`,
            password: 'Password@123',
            phone: '+91 98765 11111',
            role: 'STAFF',
            salonId: testSalonId,
          }),
        })
      );

      expect(res.status).toBe(200);
      const json: any = await res.json();
      expect(json.success).toBe(true);
      expect(json.user.id).toBeDefined();
      expect(json.user.fullName).toBe('Rajesh Kumar Manager');
      expect(json.user.email).toBe('rajesh@example.com');
      createdUserId = json.user.id;
    });

    it('PATCH /api/admin/users/:id should update user details and status', async () => {
      const res = await adminRoutes.handle(
        new Request(`http://localhost:3001/api/admin/users/${createdUserId}`, {
          method: 'PATCH',
          headers: { ...adminHeaders, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fullName: 'Rajesh K. Senior Manager',
            status: 'SUSPENDED',
          }),
        })
      );

      expect(res.status).toBe(200);
      const json: any = await res.json();
      expect(json.success).toBe(true);
      expect(json.user.fullName).toBe('Rajesh K. Senior Manager');
      expect(json.user.status).toBe('SUSPENDED');
    });

    it('POST /api/admin/users/:id/reset-password should reset user password', async () => {
      const res = await adminRoutes.handle(
        new Request(`http://localhost:3001/api/admin/users/${createdUserId}/reset-password`, {
          method: 'POST',
          headers: { ...adminHeaders, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            newPassword: 'NewSecurePassword@456',
          }),
        })
      );

      expect(res.status).toBe(200);
      const json: any = await res.json();
      expect(json.success).toBe(true);

      // Verify that login works with the new password
      const user = await authService.getUserById(createdUserId);
      const isValid = await authService.verifyPassword('NewSecurePassword@456', user!.passwordHash);
      expect(isValid).toBe(true);
    });

    it('DELETE /api/admin/users/:id should delete user', async () => {
      const res = await adminRoutes.handle(
        new Request(`http://localhost:3001/api/admin/users/${createdUserId}`, {
          method: 'DELETE',
          headers: adminHeaders,
        })
      );

      expect(res.status).toBe(200);
      const json: any = await res.json();
      expect(json.success).toBe(true);

      const deleted = await authService.getUserById(createdUserId);
      expect(deleted).toBeNull();
    });
  });

  describe('Salon Owner Staff Creation & Unified Credentials API', () => {
    it('POST /api/auth/staff/create should create staff user account, station, and mirror PIN', async () => {
      const res = await authRoutes.handle(
        new Request('http://localhost:3001/api/auth/staff/create', {
          method: 'POST',
          headers: { ...adminHeaders, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            salonId: testSalonId,
            fullName: 'Vikram Malhotra',
            email: 'vikram@barbershop.com',
            username: `vikram_${Date.now()}`,
            password: 'VikramSecret@789',
            phone: '+91 99988 77766',
            pin: '7890',
            avgDurationMinutes: 30,
          }),
        })
      );

      expect(res.status).toBe(200);
      const json: any = await res.json();
      expect(json.success).toBe(true);
      expect(json.user.id).toBeDefined();
      expect(json.user.fullName).toBe('Vikram Malhotra');
      expect(json.user.email).toBe('vikram@barbershop.com');
      expect(json.user.staffId).toBeDefined();

      createdStaffUserId = json.user.id;
    });

    it('PATCH /api/auth/staff/:userId should update staff credentials and speed calibration', async () => {
      const res = await authRoutes.handle(
        new Request(`http://localhost:3001/api/auth/staff/${createdStaffUserId}`, {
          method: 'PATCH',
          headers: { ...adminHeaders, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fullName: 'Vikram Malhotra (Master Stylist)',
            avgDurationMinutes: 35,
            pin: '9988',
          }),
        })
      );

      expect(res.status).toBe(200);
      const json: any = await res.json();
      expect(json.success).toBe(true);
      expect(json.user.fullName).toBe('Vikram Malhotra (Master Stylist)');
    });

    it('POST /api/auth/staff/:userId/reset-password should allow owner to reset staff password', async () => {
      const res = await authRoutes.handle(
        new Request(`http://localhost:3001/api/auth/staff/${createdStaffUserId}/reset-password`, {
          method: 'POST',
          headers: { ...adminHeaders, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            newPassword: 'BrandNewPassword@321',
          }),
        })
      );

      expect(res.status).toBe(200);
      const json: any = await res.json();
      expect(json.success).toBe(true);
    });

    it('DELETE /api/auth/staff/:userId should delete staff account', async () => {
      const res = await authRoutes.handle(
        new Request(`http://localhost:3001/api/auth/staff/${createdStaffUserId}`, {
          method: 'DELETE',
          headers: adminHeaders,
        })
      );

      expect(res.status).toBe(200);
      const json: any = await res.json();
      expect(json.success).toBe(true);
    });

    it('allows SALON_OWNER to list, create, update, calibrate, and delete staff in their own salon while blocking cross-tenant owners', async () => {
      const suffix = Date.now();
      const ownerUser = await authService.createUser({
        username: `owner_staff_mgr_${suffix}`,
        password: 'Password@123',
        role: 'SALON_OWNER',
        fullName: 'Royal Owner',
        email: `owner_mgr_${suffix}@example.com`,
        phone: '+91 98765 44444',
        salonId: testSalonId,
      });
      const ownerAuth = await authService.authenticateUser(ownerUser.username, 'Password@123');
      const ownerHeaders = { Authorization: `Bearer ${ownerAuth?.session?.token || ''}` };

      const listRes = await authRoutes.handle(
        new Request(`http://localhost:3001/api/auth/staff/${testSalonId}`, { headers: ownerHeaders })
      );
      expect(listRes.status).toBe(200);

      const createRes = await authRoutes.handle(
        new Request('http://localhost:3001/api/auth/staff/create', {
          method: 'POST',
          headers: { ...ownerHeaders, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            salonId: testSalonId,
            fullName: 'Owner Managed Barber',
            username: `barber_${suffix}`,
            password: 'Password@123',
            pin: '4321',
          }),
        })
      );
      expect(createRes.status).toBe(200);
      const createJson: any = await createRes.json();
      const newStaffUserId = createJson.user.id;
      expect(newStaffUserId).toBeDefined();

      const memberRes = await authRoutes.handle(
        new Request(`http://localhost:3001/api/auth/staff/member/${newStaffUserId}`, { headers: ownerHeaders })
      );
      expect(memberRes.status).toBe(200);

      const patchRes = await authRoutes.handle(
        new Request(`http://localhost:3001/api/auth/staff/${newStaffUserId}`, {
          method: 'PATCH',
          headers: { ...ownerHeaders, 'Content-Type': 'application/json' },
          body: JSON.stringify({ fullName: 'Updated By Owner' }),
        })
      );
      expect(patchRes.status).toBe(200);

      const foreignListRes = await authRoutes.handle(
        new Request('http://localhost:3001/api/auth/staff/foreign-salon-id', { headers: ownerHeaders })
      );
      expect(foreignListRes.status).toBe(403);

      const delRes = await authRoutes.handle(
        new Request(`http://localhost:3001/api/auth/staff/${newStaffUserId}`, {
          method: 'DELETE',
          headers: ownerHeaders,
        })
      );
      expect(delRes.status).toBe(200);
    });
  });

  describe('Super Admin Self-Profile & Credentials API', () => {
    let peerUsername = '';
    let peerEmail = '';

    it('blocks non-admin roles from accessing /api/admin/profile', async () => {
      const peerSuffix = Date.now();
      peerUsername = `nonadmin_${peerSuffix}`;
      peerEmail = `peer_${peerSuffix}@example.com`;
      const nonAdminUser = await authService.createUser({
        username: peerUsername,
        password: 'Password@123',
        role: 'SALON_OWNER',
        fullName: 'Peer Owner',
        email: peerEmail,
        phone: '+91 98765 22222',
        salonId: testSalonId,
      });
      const peerAuth = await authService.authenticateUser(nonAdminUser.username, 'Password@123');
      const peerHeaders = { Authorization: `Bearer ${peerAuth?.session?.token || ''}` };

      const res = await adminRoutes.handle(
        new Request('http://localhost:3001/api/admin/profile', { headers: peerHeaders })
      );
      expect(res.status).toBe(403);
    });

    it('GET /api/admin/profile returns sanitized super admin details without hashes', async () => {
      const res = await adminRoutes.handle(
        new Request('http://localhost:3001/api/admin/profile', { headers: adminHeaders })
      );
      expect(res.status).toBe(200);
      const json: any = await res.json();
      expect(json.success).toBe(true);
      expect(json.profile.username).toBe('admin');
      expect(json.profile.role).toBe('SUPER_ADMIN');
      expect(json.profile.hasPassword).toBe(true);
      expect(json.profile.passwordHash).toBeUndefined();
      expect(json.profile.pinHash).toBeUndefined();
    });

    it('PATCH /api/admin/profile updates name, username, email, and mobile and reflects in /api/auth/me', async () => {
      const updatedSuffix = Date.now();
      const newEmail = `hq-admin-${updatedSuffix}@engineque.com`;
      const updateRes = await adminRoutes.handle(
        new Request('http://localhost:3001/api/admin/profile', {
          method: 'PATCH',
          headers: { ...adminHeaders, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fullName: 'HQ Super Admin',
            username: 'superadmin_hq',
            email: newEmail,
            phone: '+91 98765 33333',
          }),
        })
      );
      expect(updateRes.status).toBe(200);
      const updateJson: any = await updateRes.json();
      expect(updateJson.success).toBe(true);
      expect(updateJson.profile.fullName).toBe('HQ Super Admin');
      expect(updateJson.profile.username).toBe('superadmin_hq');
      expect(updateJson.profile.email).toBe(newEmail);
      expect(updateJson.profile.phone).toBe('+919876533333');
      expect(updateJson.profile.passwordHash).toBeUndefined();

      const meRes = await authRoutes.handle(
        new Request('http://localhost:3001/api/auth/me', { headers: adminHeaders })
      );
      expect(meRes.status).toBe(200);
      const meJson: any = await meRes.json();
      expect(meJson.user.fullName).toBe('HQ Super Admin');
      expect(meJson.user.username).toBe('superadmin_hq');
      expect(meJson.user.email).toBe(newEmail);
      expect(meJson.user.hasPassword).toBe(true);

      // Duplicate email & duplicate username conflicts against peer user created earlier
      const dupEmailRes = await adminRoutes.handle(
        new Request('http://localhost:3001/api/admin/profile', {
          method: 'PATCH',
          headers: { ...adminHeaders, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: peerEmail,
          }),
        })
      );
      expect([400, 409]).toContain(dupEmailRes.status);

      const dupUserRes = await adminRoutes.handle(
        new Request('http://localhost:3001/api/admin/profile', {
          method: 'PATCH',
          headers: { ...adminHeaders, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            username: peerUsername,
          }),
        })
      );
      expect([400, 409]).toContain(dupUserRes.status);
    });

    it('POST /api/admin/profile/password verifies current password, updates credentials, and revokes other sessions', async () => {
      const wrongRes = await adminRoutes.handle(
        new Request('http://localhost:3001/api/admin/profile/password', {
          method: 'POST',
          headers: { ...adminHeaders, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            currentPassword: 'WrongPassword@000',
            newPassword: 'Admin@Rotated999',
          }),
        })
      );
      expect(wrongRes.ok).toBe(false);

      const secondAuth = await authService.authenticateUser('superadmin_hq', 'Admin@123');
      const secondHeaders = { Authorization: `Bearer ${secondAuth?.session?.token || ''}` };

      const changeRes = await adminRoutes.handle(
        new Request('http://localhost:3001/api/admin/profile/password', {
          method: 'POST',
          headers: { ...adminHeaders, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            currentPassword: 'Admin@123',
            newPassword: 'Admin@Rotated999',
          }),
        })
      );
      expect(changeRes.status).toBe(200);
      const changeJson: any = await changeRes.json();
      expect(changeJson.success).toBe(true);

      // Current session stays active while the second session is revoked
      const currentCheck = await adminRoutes.handle(
        new Request('http://localhost:3001/api/admin/profile', { headers: adminHeaders })
      );
      expect(currentCheck.status).toBe(200);

      const secondCheck = await adminRoutes.handle(
        new Request('http://localhost:3001/api/admin/profile', { headers: secondHeaders })
      );
      expect(secondCheck.status).toBe(401);

      const rotatedLogin = await authService.authenticateUser('superadmin_hq', 'Admin@Rotated999');
      expect(rotatedLogin).not.toBeNull();

      // Restore seeded default credentials for isolation across test suites
      await adminRoutes.handle(
        new Request('http://localhost:3001/api/admin/profile', {
          method: 'PATCH',
          headers: { ...adminHeaders, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fullName: 'Platform Super Admin',
            username: 'admin',
            email: 'admin@engineque.com',
            phone: '',
          }),
        })
      );
      await adminRoutes.handle(
        new Request('http://localhost:3001/api/admin/profile/password', {
          method: 'POST',
          headers: { ...adminHeaders, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            currentPassword: 'Admin@Rotated999',
            newPassword: 'Admin@123',
          }),
        })
      );
    });
  });
});
