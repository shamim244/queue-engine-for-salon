import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import sharp from 'sharp';
import type { AuthenticatedUser } from '../auth/auth-service';

export type MediaBucket = 'avatars' | 'salons' | 'services' | 'receipts';
export type DetectedRasterFormat = 'png' | 'jpeg' | 'webp' | 'avif' | 'gif';

export const ALLOWED_MEDIA_BUCKETS = new Set<MediaBucket>([
  'avatars',
  'salons',
  'services',
  'receipts',
]);

export const MAX_RAW_UPLOAD_BYTES = 8 * 1024 * 1024; // 8 MB ceiling before in-memory transcode
export const MAX_INPUT_PIXELS = 16_777_216; // 16 MP decompression-bomb limit
const SAFE_FILENAME_REGEX = /^[a-zA-Z0-9][a-zA-Z0-9._-]{4,140}\.(webp|avif)$/;
const SAFE_ID_CHARS = /[^a-zA-Z0-9_-]/g;

export function getMediaRootDir(): string {
  return path.resolve(
    process.env.MEDIA_UPLOAD_DIR || path.resolve(import.meta.dir, '../../uploads/media')
  );
}

/**
 * Inspects real binary headers so spoofed MIME types or SVG/HTML payloads are rejected before decoding.
 */
export function detectRasterFormat(buf: Uint8Array): DetectedRasterFormat | null {
  if (!buf || buf.byteLength < 12) return null;

  // Reject XML / SVG / HTML payloads even if disguised with image/* MIME
  const headText = Buffer.from(buf.subarray(0, Math.min(64, buf.byteLength)))
    .toString('utf8')
    .trimStart()
    .toLowerCase();
  if (headText.startsWith('<svg') || headText.startsWith('<?xml') || headText.startsWith('<!doctype') || headText.startsWith('<html')) {
    return null;
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return 'png';
  }

  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'jpeg';
  }

  // GIF: GIF87a or GIF89a
  if (
    buf[0] === 0x47 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x38 &&
    (buf[4] === 0x37 || buf[4] === 0x39) &&
    buf[5] === 0x61
  ) {
    return 'gif';
  }

  // WebP: RIFF....WEBP
  if (
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf[8] === 0x57 &&
    buf[9] === 0x45 &&
    buf[10] === 0x42 &&
    buf[11] === 0x50
  ) {
    return 'webp';
  }

  // ISO BMFF AVIF / HEIF brands (....ftypavif / avis)
  if (
    buf[4] === 0x66 &&
    buf[5] === 0x74 &&
    buf[6] === 0x79 &&
    buf[7] === 0x70
  ) {
    const brand = Buffer.from(buf.subarray(8, 12)).toString('ascii');
    if (brand === 'avif' || brand === 'avis' || brand === 'mif1' || brand === 'heic') {
      return 'avif';
    }
  }

  return null;
}

function sanitizeScopeId(raw: string): string {
  const cleaned = (raw || 'anon').replace(SAFE_ID_CHARS, '').slice(0, 48);
  return cleaned || 'anon';
}

function resolveBucketDir(bucket: MediaBucket): string {
  const root = getMediaRootDir();
  const dir = path.resolve(root, bucket);
  if (!dir.startsWith(root + path.sep)) {
    throw new Error('Invalid media bucket path');
  }
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function resolveSafeMediaPath(bucket: string, filename: string): string | null {
  if (!ALLOWED_MEDIA_BUCKETS.has(bucket as MediaBucket)) return null;
  if (!SAFE_FILENAME_REGEX.test(filename)) return null;
  const bucketDir = path.resolve(getMediaRootDir(), bucket);
  const fullPath = path.resolve(bucketDir, filename);
  if (!fullPath.startsWith(bucketDir + path.sep)) return null;
  return fullPath;
}

export function canUserMutateMediaFile(user: AuthenticatedUser, bucket: MediaBucket, filename: string): boolean {
  if (user.role === 'SUPER_ADMIN') return true;
  if (bucket === 'salons' || bucket === 'services') {
    if (!['SALON_OWNER', 'BRANCH_MANAGER', 'STAFF'].includes(user.role)) return false;
    const allowedSalonIds = new Set<string>();
    if (user.salonId) allowedSalonIds.add(sanitizeScopeId(user.salonId));
    if (Array.isArray(user.branches)) {
      for (const b of user.branches) {
        if (b?.id) allowedSalonIds.add(sanitizeScopeId(b.id));
      }
    }
    for (const sid of allowedSalonIds) {
      if (filename.startsWith(`s_${sid}__`)) return true;
    }
    return false;
  }
  const uid = sanitizeScopeId(user.id);
  return filename.startsWith(`u_${uid}__`);
}

function safeUnlink(filePath: string | null | undefined): boolean {
  if (!filePath) return false;
  try {
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
      return true;
    }
  } catch {
    // Non-fatal cleanup error
  }
  return false;
}

function writeAtomic(targetPath: string, data: Buffer): void {
  const tmpPath = `${targetPath}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  try {
    fs.writeFileSync(tmpPath, data);
    fs.renameSync(tmpPath, targetPath);
  } finally {
    safeUnlink(tmpPath);
  }
}

export function parseMediaUrl(url: string): { bucket: MediaBucket; filename: string } | null {
  const clean = (url || '').split('?')[0].trim();
  const match = clean.match(/^\/api\/media\/([a-z]+)\/([a-zA-Z0-9][a-zA-Z0-9._-]+\.(?:webp|avif))$/);
  if (!match) return null;
  const [, bucket, filename] = match;
  if (!ALLOWED_MEDIA_BUCKETS.has(bucket as MediaBucket)) return null;
  return { bucket: bucket as MediaBucket, filename };
}

export function deleteMediaAssetByUrl(url: string, actor: AuthenticatedUser): boolean {
  const parsed = parseMediaUrl(url);
  if (!parsed) return false;
  if (!canUserMutateMediaFile(actor, parsed.bucket, parsed.filename)) {
    return false;
  }
  const fullPath = resolveSafeMediaPath(parsed.bucket, parsed.filename);
  if (!fullPath) return false;

  const baseNoExt = fullPath.replace(/\.(webp|avif)$/, '');
  const removedWebp = safeUnlink(`${baseNoExt}.webp`);
  const removedAvif = safeUnlink(`${baseNoExt}.avif`);
  return removedWebp || removedAvif;
}

export interface ProcessMediaInput {
  rawBuffer: Uint8Array;
  bucket: MediaBucket;
  actor: AuthenticatedUser;
  salonId?: string;
  maxDimension?: number;
  generateAvif?: boolean;
  webpQuality?: number;
  avifQuality?: number;
  previousUrl?: string;
}

export interface ProcessMediaResult {
  bucket: MediaBucket;
  filename: string;
  url: string;
  webpUrl: string;
  avifUrl?: string;
  width: number;
  height: number;
  bytes: number;
  originalBytes: number;
  savedBytes: number;
  detectedInputFormat: DetectedRasterFormat;
  cleanedPrevious: boolean;
}

/**
 * Transcodes raw uploaded raster images purely in RAM (never writing raw PNG/JPEG to disk),
 * strips EXIF/GPS metadata, prevents decompression bombs, and writes immutable WebP (+ optional AVIF).
 */
export async function processAndStoreMedia(input: ProcessMediaInput): Promise<ProcessMediaResult> {
  if (!ALLOWED_MEDIA_BUCKETS.has(input.bucket)) {
    throw new Error('Invalid upload bucket');
  }
  if (!input.rawBuffer || input.rawBuffer.byteLength === 0) {
    throw new Error('Empty image payload');
  }
  if (input.rawBuffer.byteLength > MAX_RAW_UPLOAD_BYTES) {
    throw new Error(`Image exceeds ${Math.round(MAX_RAW_UPLOAD_BYTES / (1024 * 1024))} MB limit`);
  }

  const detected = detectRasterFormat(input.rawBuffer);
  if (!detected) {
    throw new Error('Unsupported or unsafe image binary. Allowed: PNG, JPEG, WebP, AVIF, GIF.');
  }

  const maxDim = Math.min(1920, Math.max(256, Math.round(input.maxDimension || 1600)));

  // sharp strips EXIF GPS/metadata automatically when withMetadata() is omitted
  const pipeline = sharp(Buffer.from(input.rawBuffer), {
    limitInputPixels: MAX_INPUT_PIXELS,
    failOn: 'error',
  })
    .rotate()
    .resize({
      width: maxDim,
      height: maxDim,
      fit: 'inside',
      withoutEnlargement: true,
    });

  const webpQuality = Math.min(95, Math.max(50, Math.round(input.webpQuality ?? 82)));
  const avifQuality = Math.min(80, Math.max(35, Math.round(input.avifQuality ?? 54)));

  const { data: webpBuffer, info } = await pipeline
    .clone()
    .webp({ quality: webpQuality, effort: 5 })
    .toBuffer({ resolveWithObject: true });

  const bucketDir = resolveBucketDir(input.bucket);
  const scopePrefix =
    input.bucket === 'salons' || input.bucket === 'services'
      ? `s_${sanitizeScopeId(input.salonId || input.actor.salonId || input.actor.id)}`
      : `u_${sanitizeScopeId(input.actor.id)}`;
  const uniqueStem = `${scopePrefix}__${Date.now().toString(36)}_${crypto.randomBytes(5).toString('hex')}`;
  const webpFilename = `${uniqueStem}.webp`;
  const webpDiskPath = path.join(bucketDir, webpFilename);

  writeAtomic(webpDiskPath, webpBuffer);

  let avifUrl: string | undefined;
  if (input.generateAvif) {
    const avifBuffer = await pipeline
      .clone()
      .avif({ quality: avifQuality, effort: 4 })
      .toBuffer();
    if (avifBuffer.byteLength > 0 && avifBuffer.byteLength < webpBuffer.byteLength) {
      const avifFilename = `${uniqueStem}.avif`;
      writeAtomic(path.join(bucketDir, avifFilename), avifBuffer);
      avifUrl = `/api/media/${input.bucket}/${avifFilename}`;
    }
  }

  const cleanedPrevious = input.previousUrl
    ? deleteMediaAssetByUrl(input.previousUrl, input.actor)
    : false;

  const webpUrl = `/api/media/${input.bucket}/${webpFilename}`;
  return {
    bucket: input.bucket,
    filename: webpFilename,
    url: webpUrl,
    webpUrl,
    avifUrl,
    width: info.width,
    height: info.height,
    bytes: webpBuffer.byteLength,
    originalBytes: input.rawBuffer.byteLength,
    savedBytes: Math.max(0, input.rawBuffer.byteLength - webpBuffer.byteLength),
    detectedInputFormat: detected,
    cleanedPrevious,
  };
}

/**
 * Reclaims orphaned .tmp staging files across media buckets so server storage stays clean.
 */
export function sweepMediaTempFiles(maxTmpAgeMs = 15 * 60 * 1000): {
  removedTempFiles: number;
  reclaimedBytes: number;
} {
  const root = getMediaRootDir();
  if (!fs.existsSync(root)) return { removedTempFiles: 0, reclaimedBytes: 0 };

  const now = Date.now();
  let removedTempFiles = 0;
  let reclaimedBytes = 0;

  for (const bucket of ALLOWED_MEDIA_BUCKETS) {
    const dir = path.join(root, bucket);
    if (!fs.existsSync(dir)) continue;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.endsWith('.tmp')) continue;
      const full = path.join(dir, entry.name);
      try {
        const stat = fs.statSync(full);
        if (maxTmpAgeMs <= 0 || now - stat.mtimeMs >= maxTmpAgeMs) {
          reclaimedBytes += stat.size;
          fs.unlinkSync(full);
          removedTempFiles++;
        }
      } catch {}
    }
  }

  return { removedTempFiles, reclaimedBytes };
}
