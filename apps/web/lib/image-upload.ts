"use client";

import { getCachedMediaPolicy } from "@/lib/media-policy";

export type MediaUploadBucket = "avatars" | "salons" | "services" | "receipts";

export interface PreparedImageResult {
  blob: Blob;
  filename: string;
  mimeType: string;
  originalBytes: number;
  compressedBytes: number;
  wasCompressedClientSide: boolean;
}

export interface MediaUploadResponse {
  success: boolean;
  bucket: MediaUploadBucket;
  filename: string;
  url: string;
  webpUrl: string;
  avifUrl?: string;
  width: number;
  height: number;
  bytes: number;
  originalBytes: number;
  savedBytes: number;
  cleanedPrevious: boolean;
}

const ALLOWED_INPUT_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/jpg",
  "image/webp",
  "image/avif",
  "image/gif",
]);

/**
 * Offloads image downscaling and WebP conversion onto client RAM/CPU before upload
 * so rural 3G/4G connections transfer compact payloads instead of multi-megabyte raw PNG/JPG files.
 */
export async function prepareImageForUpload(
  file: File,
  options: { maxDimension?: number; quality?: number } = {}
): Promise<PreparedImageResult> {
  const maxDimension = options.maxDimension ?? 1600;
  const quality = options.quality ?? 0.85;

  if (file.type && !ALLOWED_INPUT_TYPES.has(file.type.toLowerCase())) {
    throw new Error(`Unsupported image format (${file.type}). Allowed: PNG, JPEG, WebP, AVIF, GIF.`);
  }

  // Respect Admin kill-switch or skip in non-DOM/SSR environments or tiny WebP files already under 25 KB
  const policy = getCachedMediaPolicy();
  if (
    !policy.clientPrecompressUploads ||
    typeof document === "undefined" ||
    (file.type === "image/webp" && file.size <= 25 * 1024)
  ) {
    return {
      blob: file,
      filename: file.name,
      mimeType: file.type || "application/octet-stream",
      originalBytes: file.size,
      compressedBytes: file.size,
      wasCompressedClientSide: false,
    };
  }

  try {
    const bitmap = await createImageBitmap(file);
    try {
      const longest = Math.max(bitmap.width, bitmap.height);
      const scale = longest > maxDimension ? maxDimension / longest : 1;
      const targetWidth = Math.max(1, Math.round(bitmap.width * scale));
      const targetHeight = Math.max(1, Math.round(bitmap.height * scale));

      const canvas = document.createElement("canvas");
      canvas.width = targetWidth;
      canvas.height = targetHeight;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        throw new Error("Canvas 2D context unavailable");
      }
      ctx.drawImage(bitmap, 0, 0, targetWidth, targetHeight);

      const webpBlob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/webp", quality)
      );

      if (webpBlob && webpBlob.size > 0 && webpBlob.size < file.size) {
        const cleanBase = (file.name || "upload").replace(/\.[^.]+$/, "");
        return {
          blob: webpBlob,
          filename: `${cleanBase}.webp`,
          mimeType: "image/webp",
          originalBytes: file.size,
          compressedBytes: webpBlob.size,
          wasCompressedClientSide: true,
        };
      }
    } finally {
      bitmap.close();
    }
  } catch {
    // Graceful fallback: upload raw file and let server sharp pipeline sanitize & convert
  }

  return {
    blob: file,
    filename: file.name,
    mimeType: file.type || "application/octet-stream",
    originalBytes: file.size,
    compressedBytes: file.size,
    wasCompressedClientSide: false,
  };
}

/**
 * Compresses client-side when possible and uploads to the authenticated backend media pipeline.
 * Raw upload bytes are never retained on the server.
 */
export async function uploadMediaImage(
  file: File,
  options: {
    bucket: MediaUploadBucket;
    previousUrl?: string;
    generateAvif?: boolean;
    maxDimension?: number;
    token?: string | null;
  }
): Promise<MediaUploadResponse> {
  const prepared = await prepareImageForUpload(file, {
    maxDimension: options.maxDimension ?? 1600,
  });

  const form = new FormData();
  form.append("file", prepared.blob, prepared.filename);
  form.append("bucket", options.bucket);
  if (options.previousUrl) form.append("previousUrl", options.previousUrl);
  if (options.generateAvif) form.append("generateAvif", "true");
  if (options.maxDimension) form.append("maxDimension", String(options.maxDimension));

  const headers: Record<string, string> = {};
  if (options.token) {
    headers["Authorization"] = `Bearer ${options.token}`;
  }

  const res = await fetch("/api/media/upload", {
    method: "POST",
    credentials: "include",
    headers,
    body: form,
  });

  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error || data?.message || `Upload failed (${res.status})`);
  }
  return data as MediaUploadResponse;
}
