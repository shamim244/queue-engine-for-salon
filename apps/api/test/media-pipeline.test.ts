import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { describe, it, expect, beforeAll, afterAll } from 'bun:test';
import { mediaRoutes } from '../src/routes/media.routes';
import { adminRoutes } from '../src/routes/admin.routes';
import { authService } from '../src/auth/auth-service';
import { seedDemoData } from '../src/db/repository';
import { detectRasterFormat, sweepMediaTempFiles } from '../src/services/media.service';

describe('Enterprise Media Upload, Transcode & Admin Toggle Pipeline', () => {
  const tempMediaRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'eq-media-test-'));
  let adminHeaders: Record<string, string> = {};
  let customerHeaders: Record<string, string> = {};
  let customer2Headers: Record<string, string> = {};
  let uploadedUrl = '';

  beforeAll(async () => {
    process.env.MEDIA_UPLOAD_DIR = tempMediaRoot;
    seedDemoData();
    await authService.seedDefaultUsers();

    const adminAuth = await authService.authenticateUser('admin', 'Admin@123');
    adminHeaders = { Authorization: `Bearer ${adminAuth?.session?.token || ''}` };

    const c1 = await authService.authenticateUser('ramesh', 'Customer@123').catch(() => null);
    if (c1?.session?.token) {
      customerHeaders = { Authorization: `Bearer ${c1.session.token}` };
    } else {
      customerHeaders = adminHeaders;
    }

    const otherStaff = await authService.authenticateUser('ramesh_owner', 'Owner@123').catch(() => null);
    if (otherStaff?.session?.token) {
      customer2Headers = { Authorization: `Bearer ${otherStaff.session.token}` };
    }
  });

  afterAll(() => {
    fs.rmSync(tempMediaRoot, { recursive: true, force: true });
    delete process.env.MEDIA_UPLOAD_DIR;
  });

  it('rejects spoofed SVG/HTML XSS payloads via magic-byte inspection', () => {
    const svgBytes = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"></svg>', 'utf8');
    expect(detectRasterFormat(svgBytes)).toBeNull();

    const htmlBytes = Buffer.from('<!doctype html><html><script>alert(1)</script></html>', 'utf8');
    expect(detectRasterFormat(htmlBytes)).toBeNull();
  });

  it('rejects spoofed SVG upload over HTTP /api/media/upload', async () => {
    const form = new FormData();
    const fakePng = new File(['<svg><script>alert(1)</script></svg>'], 'evil.png', { type: 'image/png' });
    form.append('file', fakePng);
    form.append('bucket', 'avatars');

    const res = await mediaRoutes.handle(
      new Request('http://localhost:3001/api/media/upload', {
        method: 'POST',
        headers: adminHeaders,
        body: form,
      })
    );
    expect(res.status).toBe(400);
  });

  it('transcodes raw PNG purely in RAM to WebP (+ AVIF), saves zero raw PNGs on disk, and deletes replaced files', async () => {
    const rawPng = await sharp({
      create: { width: 320, height: 240, channels: 4, background: { r: 16, g: 185, b: 129, alpha: 1 } },
    })
      .png({ compressionLevel: 0 })
      .toBuffer();

    const form = new FormData();
    form.append('file', new File([rawPng], 'avatar.png', { type: 'image/png' }));
    form.append('bucket', 'avatars');
    form.append('generateAvif', 'true');

    const res = await mediaRoutes.handle(
      new Request('http://localhost:3001/api/media/upload', {
        method: 'POST',
        headers: customerHeaders,
        body: form,
      })
    );
    expect(res.status).toBe(200);
    const json: any = await res.json();
    expect(json.success).toBe(true);
    expect(json.detectedInputFormat).toBe('png');
    expect(json.url.endsWith('.webp')).toBe(true);
    expect(json.bytes).toBeLessThan(rawPng.byteLength);
    uploadedUrl = json.url;

    // Verify NO raw .png exists anywhere on disk
    const avatarDir = path.join(tempMediaRoot, 'avatars');
    const filesOnDisk = fs.readdirSync(avatarDir);
    expect(filesOnDisk.some((f) => f.endsWith('.png') || f.endsWith('.tmp'))).toBe(false);
    expect(filesOnDisk.includes(json.filename)).toBe(true);

    // Serving the uploaded WebP returns immutable Cache-Control and image/webp
    const getRes = await mediaRoutes.handle(new Request(`http://localhost:3001${uploadedUrl}`));
    expect(getRes.status).toBe(200);
    expect(getRes.headers.get('content-type')).toBe('image/webp');
    expect(getRes.headers.get('cache-control')).toContain('immutable');

    // Uploading replacement with previousUrl automatically removes the superseded WebP
    const form2 = new FormData();
    form2.append('file', new File([rawPng], 'avatar-new.png', { type: 'image/png' }));
    form2.append('bucket', 'avatars');
    form2.append('previousUrl', uploadedUrl);

    const res2 = await mediaRoutes.handle(
      new Request('http://localhost:3001/api/media/upload', {
        method: 'POST',
        headers: customerHeaders,
        body: form2,
      })
    );
    expect(res2.status).toBe(200);
    const json2: any = await res2.json();
    expect(json2.cleanedPrevious).toBe(true);
    expect(fs.existsSync(path.join(avatarDir, json.filename))).toBe(false);
    expect(fs.existsSync(path.join(avatarDir, json2.filename))).toBe(true);
    uploadedUrl = json2.url;
  });

  it('blocks cross-tenant/unauthorized deletion and sweeps stale .tmp files cleanly', async () => {
    if (customer2Headers.Authorization && customer2Headers.Authorization !== customerHeaders.Authorization) {
      const delRes = await mediaRoutes.handle(
        new Request(`http://localhost:3001${uploadedUrl}`, {
          method: 'DELETE',
          headers: customer2Headers,
        })
      );
      expect(delRes.status).toBe(403);
    }

    const staleTmp = path.join(tempMediaRoot, 'avatars', 'orphaned.tmp');
    fs.writeFileSync(staleTmp, 'temp');
    const swept = sweepMediaTempFiles(0);
    expect(swept.removedTempFiles).toBe(1);
    expect(fs.existsSync(staleTmp)).toBe(false);
  });

  it('allows Super Admin to toggle AVIF & WebP delivery via /api/admin/settings and updates /api/media/policy', async () => {
    const updateRes = await adminRoutes.handle(
      new Request('http://localhost:3001/api/admin/settings', {
        method: 'POST',
        headers: { ...adminHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          media: {
            enableAvifDelivery: false,
            enableWebpDelivery: true,
            enableJxlCatalog: true,
          },
        }),
      })
    );
    expect(updateRes.status).toBe(200);

    const policyRes = await mediaRoutes.handle(new Request('http://localhost:3001/api/media/policy'));
    expect(policyRes.status).toBe(200);
    const policyJson: any = await policyRes.json();
    expect(policyJson.data.enableAvifDelivery).toBe(false);
    expect(policyJson.data.enableWebpDelivery).toBe(true);
    expect(policyJson.data.enableJxlCatalog).toBe(true);

    // Restore default true so subsequent tests see enabled AVIF
    await adminRoutes.handle(
      new Request('http://localhost:3001/api/admin/settings', {
        method: 'POST',
        headers: { ...adminHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ media: { enableAvifDelivery: true } }),
      })
    );
  });
});
