"use client";

import React from "react";
import rawManifest from "@/lib/generated/image-manifest.json";
import { useMediaPolicy, type ClientMediaPolicy } from "@/lib/media-policy";

export interface ImageManifestEntry {
  source: string;
  width: number;
  height: number;
  sourceBytes: number;
  jxl?: string;
  jxlBytes?: number;
  avif?: string;
  avifBytes?: number;
  webp?: string;
  webpBytes?: number;
}

const IMAGE_MANIFEST = rawManifest as Record<string, ImageManifestEntry>;

/**
 * Resolves the lightest universal WebP asset URL for native mobile (Flutter/Android)
 * or fallback consumers, returning original src if not in the manifest or disabled.
 */
export function resolveMobileImageUrl(src: string, enableWebp = true): string {
  if (!enableWebp) return src;
  const entry = IMAGE_MANIFEST[src];
  return entry?.webp || src;
}

export interface SmartPictureProps extends React.ImgHTMLAttributes<HTMLImageElement> {
  src: string;
  alt: string;
  /**
   * "catalog" enables JXL alongside AVIF & WebP (strictly for catalog showcases).
   * "general" serves AVIF -> WebP -> original JPG/PNG.
   */
  role?: "general" | "catalog";
  /** CSS classes applied to the outer <picture> wrapper. Defaults to `contents` so <img> keeps exact parent layout geometry. */
  pictureClassName?: string;
  /** Optional explicit policy override (useful in tests or isolated previews). */
  policyOverride?: Partial<ClientMediaPolicy>;
  /** Bypass modern format <source> injection completely. */
  disableModernFormats?: boolean;
}

/**
 * Multi-format <picture> delivery engine controlled centrally by Admin Media Policy toggles:
 * - General images: AVIF (if enabled) -> WebP (if enabled) -> JPG/PNG fallback
 * - Catalog showcase images: AVIF (if enabled) -> JPEG XL (if enabled) -> WebP (if enabled) -> JPG/PNG fallback
 */
export function SmartPicture({
  src,
  alt,
  role = "general",
  pictureClassName = "contents",
  policyOverride,
  disableModernFormats = false,
  ...imgProps
}: SmartPictureProps) {
  const livePolicy = useMediaPolicy();
  const policy = policyOverride ? { ...livePolicy, ...policyOverride } : livePolicy;
  const entry = disableModernFormats ? undefined : IMAGE_MANIFEST[src];

  const showAvif = Boolean(entry?.avif && policy.enableAvifDelivery);
  const showJxl = Boolean(entry?.jxl && role === "catalog" && policy.enableJxlCatalog);
  const showWebp = Boolean(entry?.webp && policy.enableWebpDelivery);

  if (!entry || (!showAvif && !showJxl && !showWebp)) {
    return <img src={src} alt={alt} {...imgProps} />;
  }

  return (
    <picture className={pictureClassName}>
      {showAvif && <source srcSet={entry.avif} type="image/avif" />}
      {showJxl && <source srcSet={entry.jxl} type="image/jxl" />}
      {showWebp && <source srcSet={entry.webp} type="image/webp" />}
      <img src={src} alt={alt} {...imgProps} />
    </picture>
  );
}
