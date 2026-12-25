import { describe, it, expect, beforeEach, afterEach, mock } from "bun:test";
import {
  api,
  request,
  getAuthToken,
  setAuthToken,
  isPartnerEndpoint,
  pickPublicSalonCache,
} from "../lib/api";
import { resolveAuthRedirect } from "../components/auth-guard";

function installSimulatedBrowser() {
  const store = new Map<string, string>();
  const cookieJar = new Map<string, string>();

  (globalThis as any).window = globalThis;
  (globalThis as any).location = {
    protocol: "https:",
    hostname: "app.example.com",
    host: "app.example.com",
  };
  (globalThis as any).localStorage = {
    get length() {
      return store.size;
    },
    key: (i: number) => Array.from(store.keys())[i] ?? null,
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => {
      store.clear();
    },
  };
  (globalThis as any).document = {
    get cookie() {
      return Array.from(cookieJar.entries())
        .map(([k, v]) => `${k}=${v}`)
        .join("; ");
    },
    set cookie(str: string) {
      if (!str) {
        cookieJar.clear();
        return;
      }
      const first = str.split(";")[0];
      const idx = first.indexOf("=");
      if (idx < 0) return;
      const key = first.slice(0, idx).trim();
      const val = first.slice(idx + 1).trim();
      if (str.includes("max-age=0")) {
        cookieJar.delete(key);
      } else {
        cookieJar.set(key, `${val}${str.includes("Secure") ? ";Secure" : ""}`);
      }
    },
  };

  return { store, cookieJar };
}

describe("Wave C: Public Web Security & Reliability Hardening", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    installSimulatedBrowser();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  describe("api.ts mutation retry, dedup, encoding, and partner isolation", () => {
    it("never retries POST mutations on network error or 503", async () => {
      let calls = 0;
      globalThis.fetch = mock(async () => {
        calls++;
        return new Response(JSON.stringify({ message: "Unavailable" }), {
          status: 503,
          headers: { "Content-Type": "application/json" },
        });
      }) as any;

      await expect(
        request("https://api.example.com/api/queue/checkin", {
          method: "POST",
          body: JSON.stringify({ salonSlug: "demo" }),
        })
      ).rejects.toThrow();
      expect(calls).toBe(1);

      calls = 0;
      globalThis.fetch = mock(async () => {
        calls++;
        throw new TypeError("Failed to fetch");
      }) as any;

      await expect(
        request("https://api.example.com/api/queue/checkin", {
          method: "POST",
          body: JSON.stringify({ salonSlug: "demo" }),
        })
      ).rejects.toThrow();
      expect(calls).toBe(1);
    });

    it("retries idempotent GET on 503 and dedupes concurrent identical GETs", async () => {
      let calls = 0;
      globalThis.fetch = mock(async () => {
        calls++;
        if (calls === 1) {
          return new Response(JSON.stringify({ message: "Reloading" }), { status: 503 });
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }) as any;

      const res = await request<{ ok: boolean }>("https://api.example.com/api/salons/retry-test");
      expect(res.ok).toBe(true);
      expect(calls).toBe(2);

      let dedupCalls = 0;
      globalThis.fetch = mock(async () => {
        dedupCalls++;
        await new Promise((r) => setTimeout(r, 25));
        return new Response(JSON.stringify({ value: 42 }), { status: 200 });
      }) as any;

      const [a, b] = await Promise.all([
        request<{ value: number }>("https://api.example.com/api/salons/dedup-test"),
        request<{ value: number }>("https://api.example.com/api/salons/dedup-test"),
      ]);
      expect(a.value).toBe(42);
      expect(b.value).toBe(42);
      expect(dedupCalls).toBe(1);
    });

    it("attaches x-partner-id and partner token ONLY on partner endpoints", async () => {
      expect(isPartnerEndpoint("/api/v1/partners/me")).toBe(true);
      expect(isPartnerEndpoint("/api/partners/stats?x=1")).toBe(true);
      expect(isPartnerEndpoint("/api/v1/admin/partners")).toBe(false);
      expect(isPartnerEndpoint("/api/v1/admin/partners/123/payouts")).toBe(false);
      expect(isPartnerEndpoint("/api/salons/partnerships")).toBe(false);
      expect(isPartnerEndpoint("/api/queue/active/123")).toBe(false);

      localStorage.setItem("engine_partner_token", "ptok_123");
      localStorage.setItem("engine_partner_data", JSON.stringify({ id: "partner_9" }));

      expect(getAuthToken()).toBeNull();
      expect(getAuthToken({ includePartner: true })).toBe("ptok_123");

      const seenHeaders: Array<{ url: string; auth?: string; partnerId?: string }> = [];
      globalThis.fetch = mock(async (url: string, init?: RequestInit) => {
        const h = (init?.headers || {}) as Record<string, string>;
        seenHeaders.push({
          url: String(url),
          auth: h["Authorization"],
          partnerId: h["x-partner-id"],
        });
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }) as any;

      await request("https://api.example.com/api/salons/royal");
      await request("https://api.example.com/api/v1/partners/me");

      expect(seenHeaders[0].auth).toBeUndefined();
      expect(seenHeaders[0].partnerId).toBeUndefined();
      expect(seenHeaders[1].auth).toBe("Bearer ptok_123");
      expect(seenHeaders[1].partnerId).toBe("partner_9");
    });

    it("encodes path parameters and sets Secure cookie on HTTPS", async () => {
      setAuthToken("jwt_secure_test");
      expect(document.cookie).toContain("Secure");

      let requestedUrl = "";
      globalThis.fetch = mock(async (url: string) => {
        requestedUrl = String(url);
        return new Response(JSON.stringify({ salon: null, activeQueueCount: 0 }), { status: 200 });
      }) as any;

      await api.salons.get("a/b?c=1");
      expect(requestedUrl).toContain("/api/salons/a%2Fb%3Fc%3D1");
    });

    it("clears all scoped/PII/partner localStorage keys on setAuthToken(null)", () => {
      const keysToClear = [
        "engine_token",
        "engine_session",
        "engine_partner_token",
        "engine_partner_data",
        "customer_phone",
        "customer_name",
        "ticket_royal",
        "station_offline_cache_u1:royal",
        "station_daily_summary_u1:royal",
        "station_cash_tips_u1:royal_st1_2026-12-26",
        "station_shift_closed_royal",
        "eq_owner_station:royal",
        "eq_cache:salons",
        "salon_cache_royal",
      ];
      for (const k of keysToClear) localStorage.setItem(k, "secret");
      localStorage.setItem("unrelated_pref", "keep");

      setAuthToken(null);

      for (const k of keysToClear) {
        expect(localStorage.getItem(k)).toBeNull();
      }
      expect(localStorage.getItem("unrelated_pref")).toBe("keep");
    });

    it("pickPublicSalonCache strips private fields", () => {
      const sanitized = pickPublicSalonCache({
        id: "s1",
        name: "Studio",
        slug: "studio",
        phone: "9999999999",
        currency: "INR",
        countryCode: "+91",
        upiPaymentId: "owner@upi",
        wifiPassword: "secret-wifi-password",
        stylists: [
          {
            id: "st1",
            salonId: "s1",
            name: "Ramesh",
            phone: "8888888888",
            pin: "4321",
            userId: "user-1",
            avgDurationMinutes: 20,
          },
        ],
        services: [],
      });

      expect((sanitized as any).wifiPassword).toBeUndefined();
      expect((sanitized as any).upiPaymentId).toBeUndefined();
      expect(sanitized.stylists[0].pin).toBeUndefined();
      expect(sanitized.stylists[0].phone).toBeUndefined();
      expect(sanitized.stylists[0].userId).toBeUndefined();
      expect(sanitized.stylists[0].name).toBe("Ramesh");
    });
  });

  describe("open-redirect & static security invariants", () => {
    it("blocks protocol-relative, backslash, scheme, and whitespace open redirects", () => {
      for (const bad of [
        "//evil.com",
        " //evil.com",
        "/\\evil.com",
        "https://evil.com/phish",
        "javascript:alert(1)",
        "/\t/evil.com",
      ]) {
        expect(resolveAuthRedirect(bad, "CUSTOMER")).toBe("/me");
        expect(resolveAuthRedirect(bad, "SALON_OWNER")).toBe("/owner");
        expect(resolveAuthRedirect(bad, "STAFF")).toBe("/staff");
      }
    });

    it("verifies login/register/salon-login route redirects through resolveAuthRedirect", async () => {
      for (const file of [
        "apps/web/app/login/page.tsx",
        "apps/web/app/register/page.tsx",
        "apps/web/app/salon/login/page.tsx",
      ]) {
        const src = await Bun.file(file).text();
        expect(src).toContain("resolveAuthRedirect");
        expect(src).not.toContain('redirectParam || "/me"');
      }
    });

    it("verifies auth-context clears session only on 401 and has no hardcoded demo credentials", async () => {
      const src = await Bun.file("apps/web/lib/auth-context.tsx").text();
      expect(src).toContain("err?.status === 401");
      expect(src).not.toContain("Admin@123");
      expect(src).not.toContain("Owner@123");
      expect(src).not.toContain("Customer@123");
      expect(src).not.toContain("cust-session-01");
    });

    it("verifies station PIN bypass removed, dev route gated, and /me drops wasted coupons call", async () => {
      const stationSrc = await Bun.file("apps/web/app/s/[slug]/station/page.tsx").text();
      expect(stationSrc).not.toContain('pin === "1234"');
      expect(stationSrc).not.toContain('activeStylist.pin || "0000"');

      const staffLoginSrc = await Bun.file("apps/web/components/station/station-staff-login.tsx").text();
      expect(staffLoginSrc).not.toContain("barber123");

      const devSrc = await Bun.file("apps/web/app/dev/page.tsx").text();
      expect(devSrc).toContain('process.env.NODE_ENV === "production"');
      expect(devSrc).toContain("notFound()");

      const meSrc = await Bun.file("apps/web/app/me/page.tsx").text();
      expect(meSrc).not.toContain("api.coupons.getAll");
    });
  });
});
