"use client";

import { useEffect, useState } from "react";

export interface ClientMediaPolicy {
  enableAvifDelivery: boolean;
  enableWebpDelivery: boolean;
  enableJxlCatalog: boolean;
  avifQuality: number;
  webpQuality: number;
  clientPrecompressUploads: boolean;
}

export const DEFAULT_MEDIA_POLICY: ClientMediaPolicy = {
  enableAvifDelivery: true,
  enableWebpDelivery: true,
  enableJxlCatalog: true,
  avifQuality: 54,
  webpQuality: 82,
  clientPrecompressUploads: true,
};

const STORAGE_KEY = "eq_media_policy_cache";
const POLICY_TTL_MS = 60_000;

let cachedPolicy: ClientMediaPolicy = { ...DEFAULT_MEDIA_POLICY };
let lastFetchedAt = 0;
let inflightFetch: Promise<ClientMediaPolicy> | null = null;
const listeners = new Set<(next: ClientMediaPolicy) => void>();

export function getCachedMediaPolicy(): ClientMediaPolicy {
  if (typeof window !== "undefined" && lastFetchedAt === 0) {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed?.policy) {
          cachedPolicy = { ...DEFAULT_MEDIA_POLICY, ...parsed.policy };
          lastFetchedAt = Number(parsed.fetchedAt || 0);
        }
      }
    } catch {}
  }
  return cachedPolicy;
}

export function setLocalMediaPolicy(next: Partial<ClientMediaPolicy>): void {
  cachedPolicy = { ...DEFAULT_MEDIA_POLICY, ...cachedPolicy, ...next };
  lastFetchedAt = Date.now();
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ policy: cachedPolicy, fetchedAt: lastFetchedAt })
      );
    } catch {}
  }
  for (const fn of listeners) {
    fn(cachedPolicy);
  }
}

export async function refreshMediaPolicy(): Promise<ClientMediaPolicy> {
  if (typeof window === "undefined") return DEFAULT_MEDIA_POLICY;
  if (Date.now() - lastFetchedAt < POLICY_TTL_MS && lastFetchedAt > 0) {
    return cachedPolicy;
  }
  if (!inflightFetch) {
    inflightFetch = fetch("/api/media/policy", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (json?.data) {
          setLocalMediaPolicy(json.data);
        }
        return cachedPolicy;
      })
      .catch(() => cachedPolicy)
      .finally(() => {
        inflightFetch = null;
      });
  }
  return inflightFetch;
}

export function useMediaPolicy(): ClientMediaPolicy {
  const [policy, setPolicy] = useState<ClientMediaPolicy>(() => getCachedMediaPolicy());

  useEffect(() => {
    listeners.add(setPolicy);
    void refreshMediaPolicy();
    return () => {
      listeners.delete(setPolicy);
    };
  }, []);

  return policy;
}
