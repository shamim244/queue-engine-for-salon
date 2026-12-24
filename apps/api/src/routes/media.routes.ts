import fs from 'node:fs';
import { Elysia, t } from 'elysia';
import { requireAuthRole, isAuthorizedSalonStaff } from '../security/route-auth';
import { rateLimiter } from '../security/rate-limiter';
import { repository } from '../db/repository';
import { defaultPlatformSettings } from '../db/repositories/store';
import { cacheService } from '../cache/cache.service';
import {
  ALLOWED_MEDIA_BUCKETS,
  canUserMutateMediaFile,
  deleteMediaAssetByUrl,
  processAndStoreMedia,
  resolveSafeMediaPath,
  sweepMediaTempFiles,
  type MediaBucket,
} from '../services/media.service';

export const mediaRoutes = new Elysia({ prefix: '/api/media' })
  // 0. Public Cached Image Delivery Policy (sub-5ms RAM/Redis cache, controlled from Admin Panel)
  .get('/policy', async () => {
    return await cacheService.getOrSet(
      'media_delivery_policy',
      async () => {
        const settings = repository.getPlatformSettings();
        const media = {
          ...defaultPlatformSettings.media!,
          ...(settings.media || {}),
        };
        return {
          success: true,
          data: media,
        };
      },
      60
    );
  })

  // 1. Upload & transcode image strictly in RAM -> optimized WebP (+ optional AVIF), zero raw PNG/JPG left on disk
  .post('/upload', async ({ request, headers, cookie, set }) => {
    const guard = await requireAuthRole(headers, cookie, set, [
      'CUSTOMER',
      'STAFF',
      'SALON_OWNER',
      'BRANCH_MANAGER',
      'PARTNER',
      'SUPER_ADMIN',
    ]);
    if (!guard.ok) return guard.body;

    const rate = rateLimiter.checkLimit(`media:upload:${guard.user.id}`, 30, 60);
    if (!rate.allowed) {
      set.status = 429;
      return { success: false, message: 'Too many uploads. Please wait a moment.' };
    }

    let formData: FormData;
    try {
      formData = await request.formData();
    } catch {
      set.status = 400;
      return { success: false, message: 'Multipart form-data expected.' };
    }

    const file = formData.get('file');
    if (!(file instanceof File)) {
      set.status = 400;
      return { success: false, message: 'Missing file field in upload.' };
    }

    const bucketRaw = String(formData.get('bucket') || 'avatars').trim() as MediaBucket;
    if (!ALLOWED_MEDIA_BUCKETS.has(bucketRaw)) {
      set.status = 400;
      return { success: false, message: 'Invalid bucket. Allowed: avatars, salons, services, receipts.' };
    }

    const requestedSalonId = formData.get('salonId') ? String(formData.get('salonId')).trim() : undefined;
    if (bucketRaw === 'salons' || bucketRaw === 'services') {
      const targetSalonId = requestedSalonId || guard.user.salonId;
      if (!targetSalonId) {
        set.status = 400;
        return { success: false, message: 'salonId is required for salon or service media.' };
      }
      const salon = await repository.getSalonById(targetSalonId);
      if (!isAuthorizedSalonStaff(guard.user, targetSalonId, salon)) {
        set.status = 403;
        return { success: false, message: 'Forbidden: You cannot upload media for this salon.' };
      }
    }

    try {
      const mediaPolicy = {
        ...defaultPlatformSettings.media!,
        ...(repository.getPlatformSettings().media || {}),
      };
      const rawBuffer = new Uint8Array(await file.arrayBuffer());
      const requestedAvif = String(formData.get('generateAvif') || '') === 'true';
      const maxDimension = formData.get('maxDimension') ? Number(formData.get('maxDimension')) : undefined;
      const previousUrl = formData.get('previousUrl') ? String(formData.get('previousUrl')).trim() : undefined;

      const result = await processAndStoreMedia({
        rawBuffer,
        bucket: bucketRaw,
        actor: guard.user,
        salonId: requestedSalonId || guard.user.salonId,
        maxDimension: Number.isFinite(maxDimension) ? maxDimension : undefined,
        generateAvif: requestedAvif && mediaPolicy.enableAvifDelivery,
        webpQuality: mediaPolicy.webpQuality,
        avifQuality: mediaPolicy.avifQuality,
        previousUrl,
      });

      return { success: true, ...result };
    } catch (err: any) {
      set.status = 400;
      return { success: false, message: err?.message || 'Image processing failed.' };
    }
  })

  // 2. Serve optimized immutable WebP/AVIF asset safely
  .get('/:bucket/:filename', async ({ params, set }) => {
    const filePath = resolveSafeMediaPath(params.bucket, params.filename);
    if (!filePath || !fs.existsSync(filePath)) {
      set.status = 404;
      return { success: false, message: 'Media asset not found' };
    }

    const contentType = params.filename.endsWith('.avif') ? 'image/avif' : 'image/webp';
    return new Response(Bun.file(filePath), {
      headers: {
        'Content-Type': contentType,
        'Cache-Control': 'public, max-age=31536000, immutable',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  })

  // 3. Delete user-owned or salon-owned media file cleanly to free server space
  .delete('/:bucket/:filename', async ({ params, headers, cookie, set }) => {
    const guard = await requireAuthRole(headers, cookie, set, [
      'CUSTOMER',
      'STAFF',
      'SALON_OWNER',
      'BRANCH_MANAGER',
      'PARTNER',
      'SUPER_ADMIN',
    ]);
    if (!guard.ok) return guard.body;

    if (!ALLOWED_MEDIA_BUCKETS.has(params.bucket as MediaBucket)) {
      set.status = 400;
      return { success: false, message: 'Invalid media bucket.' };
    }
    const bucket = params.bucket as MediaBucket;
    if (!canUserMutateMediaFile(guard.user, bucket, params.filename)) {
      set.status = 403;
      return { success: false, message: 'Forbidden: Cross-tenant or unauthorized media deletion denied.' };
    }

    const removed = deleteMediaAssetByUrl(`/api/media/${bucket}/${params.filename}`, guard.user);
    if (!removed) {
      set.status = 404;
      return { success: false, message: 'Media asset not found.' };
    }
    return { success: true, deleted: true };
  })

  // 4. Super Admin temp/orphan cleanup sweep
  .post(
    '/admin/cleanup',
    async ({ body, headers, cookie, set }) => {
      const guard = await requireAuthRole(headers, cookie, set, ['SUPER_ADMIN']);
      if (!guard.ok) return guard.body;

      const maxAgeMinutes = typeof body?.maxAgeMinutes === 'number' ? Math.max(0, body.maxAgeMinutes) : 15;
      const result = sweepMediaTempFiles(maxAgeMinutes * 60 * 1000);
      return { success: true, ...result };
    },
    {
      body: t.Optional(
        t.Object({
          maxAgeMinutes: t.Optional(t.Number()),
        })
      ),
    }
  );
