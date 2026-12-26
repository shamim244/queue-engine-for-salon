import { describe, expect, test, beforeAll } from 'bun:test';
import { app } from '../index';
import { authService } from '../src/auth/auth-service';

let adminToken = '';

beforeAll(async () => {
  await authService.seedDefaultUsers();
  const res = await app.handle(
    new Request('http://localhost/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'admin', password: process.env.ADMIN_SEED_PASSWORD || 'Admin@123' }),
    })
  );
  const data = (await res.json()) as any;
  adminToken = data?.token || '';
  expect(adminToken.length).toBeGreaterThan(10);
});

describe('Mobile Config & Client Key APIs', () => {
  test('GET /api/v1/public/app-config returns consumer config without secrets', async () => {
    const res = await app.handle(new Request('http://localhost/api/v1/public/app-config?app=consumer'));
    expect(res.status).toBe(200);
    const data = (await res.json()) as any;
    expect(data.success).toBe(true);
    expect(data.config.app).toBe('consumer');
    expect(data.config.displayName).toBeTruthy();
    expect(data.config.keyHash).toBeUndefined();
  });

  test('GET /api/v1/public/app-config rejects unknown app', async () => {
    const res = await app.handle(new Request('http://localhost/api/v1/public/app-config?app=unknown'));
    expect(res.status).toBe(400);
  });

  test('GET /api/admin/mobile/config blocks unauthenticated requests (401)', async () => {
    const res = await app.handle(new Request('http://localhost/api/admin/mobile/config'));
    expect(res.status).toBe(401);
  });

  test('PUT /api/admin/mobile/config/consumer updates config & invalidates public cache', async () => {
    if (!adminToken) return;
    const badRes = await app.handle(
      new Request('http://localhost/api/admin/mobile/config/consumer', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({
          announcement: { active: true, title: 'Test', body: 'Bad URL', ctaUrl: 'http://insecure.example' },
        }),
      })
    );
    expect(badRes.status).toBe(400);

    const putRes = await app.handle(
      new Request('http://localhost/api/admin/mobile/config/consumer', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({
          minVersionCode: 2,
          latestVersionCode: 3,
          maintenance: true,
          maintenanceMessage: 'Scheduled upgrade',
          announcement: { active: true, title: 'Notice', body: 'Hello', ctaUrl: 'https://example.com' },
        }),
      })
    );
    expect(putRes.status).toBe(200);

    const pubRes = await app.handle(new Request('http://localhost/api/v1/public/app-config?app=consumer'));
    const pubData = (await pubRes.json()) as any;
    expect(pubData.config.minVersionCode).toBe(2);
    expect(pubData.config.latestVersionCode).toBe(3);
    expect(pubData.config.maintenance).toBe(true);
  });

  test('POST/GET/DELETE /api/admin/mobile/clients hashes key and supports revoke', async () => {
    if (!adminToken) return;
    const createRes = await app.handle(
      new Request('http://localhost/api/admin/mobile/clients', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ name: 'Consumer Android Prod', app: 'consumer', notes: 'Play Store build' }),
      })
    );
    expect(createRes.status).toBe(200);
    const created = (await createRes.json()) as any;
    expect(created.apiKey.startsWith('sv_consumer_')).toBe(true);
    expect(created.client.keyHash).toBeUndefined();

    const listRes = await app.handle(
      new Request('http://localhost/api/admin/mobile/clients', {
        headers: { Authorization: `Bearer ${adminToken}` },
      })
    );
    const listData = (await listRes.json()) as any;
    const found = listData.clients.find((c: any) => c.id === created.client.id);
    expect(found).toBeTruthy();
    expect(found.keyHash).toBeUndefined();
    expect(found.apiKey).toBeUndefined();

    const delRes = await app.handle(
      new Request(`http://localhost/api/admin/mobile/clients/${created.client.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${adminToken}` },
      })
    );
    expect(delRes.status).toBe(200);
    const delData = (await delRes.json()) as any;
    expect(delData.client.status).toBe('REVOKED');
  });
});
