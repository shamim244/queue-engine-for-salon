import { describe, it, expect, afterEach } from "bun:test";
import React from "react";
import { renderToString } from "react-dom/server";
import { api, type AuthUser, type Salon, type Ticket } from "../lib/api";
import {
  CURATED_TIMEZONES,
  CUTOFF_TIME_PRESETS,
  describeExpiryRule,
  formatCompactExpiryPill,
  getTimezoneOptions,
  isNightShiftCutoff,
  isValidClosingTime,
  isValidTimeZone,
} from "../components/queue/expiry-policy-helpers";
import { getTicketExpiryInfo } from "../components/queue/queue-helpers";
import { QueuePocketTicket } from "../components/queue/queue-pocket-ticket";
import { TicketExpiryBadges } from "../components/queue/ticket-expiry-controls";
import { SalonExpiryPolicyCard } from "../components/owner/salon-expiry-policy-card";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

const baseSalon: Salon = {
  id: "salon-royal",
  name: "Royal Barber Studio",
  slug: "royal",
  phone: "+919876543210",
  currency: "INR",
  countryCode: "+91",
  stylists: [
    { id: "st-1", salonId: "salon-royal", name: "Ramesh", avgDurationMinutes: 20, isActive: true },
  ],
  services: [
    {
      id: "srv-1",
      salonId: "salon-royal",
      name: "Royal Fade",
      basePrice: 200,
      estimatedDurationMinutes: 25,
      pricingType: "FIXED",
      isAddOn: false,
    },
  ],
  expiryOverrideEnabled: false,
  timezone: "Asia/Kolkata",
  closingTime: "23:59",
  autoExpireEnabled: true,
  effectiveExpiryPolicy: {
    autoExpireEnabled: true,
    closingTime: "23:59",
    timezone: "Asia/Kolkata",
    source: "PLATFORM_DEFAULT",
    isNightShiftCutoff: false,
  },
};

const baseTicket: Ticket = {
  id: "t-201",
  salonId: "salon-royal",
  salonName: "Royal Barber Studio",
  salonSlug: "royal",
  ticketNumber: 201,
  customerName: "Aarav",
  customerPhone: "+919876543210",
  serviceId: "srv-1",
  serviceName: "Royal Fade",
  stylistId: "st-1",
  stylistName: "Ramesh",
  status: "WAITING",
  positionInQueue: 1,
  estimatedWaitMinutes: 15,
  totalPrice: 200,
  createdAt: "2026-12-22T15:00:00.000Z",
  expiresAt: "2026-12-22T20:30:00.000Z", // 02:00 AM IST next morning
};

describe("Configurable Salon Expiry Policy & Multi-Timezone UI Suite", () => {
  describe("expiry-policy-helpers", () => {
    it("pins India (Asia/Kolkata) first, includes global zones, and supports custom valid IANA zones", () => {
      expect(CURATED_TIMEZONES[0].value).toBe("Asia/Kolkata");
      expect(CURATED_TIMEZONES[0].label).toContain("India (IST +05:30)");

      const values = CURATED_TIMEZONES.map((z) => z.value);
      expect(values).toEqual([
        "Asia/Kolkata",
        "Asia/Dubai",
        "Asia/Singapore",
        "Europe/London",
        "America/New_York",
        "America/Los_Angeles",
        "Australia/Sydney",
        "UTC",
      ]);

      expect(isValidTimeZone("Asia/Kolkata")).toBe(true);
      expect(isValidTimeZone("Europe/Berlin")).toBe(true);
      expect(isValidTimeZone("Mars/Olympus")).toBe(false);

      const withCustom = getTimezoneOptions("Europe/Berlin");
      expect(withCustom.some((z) => z.value === "Europe/Berlin")).toBe(true);

      const withInvalid = getTimezoneOptions("Mars/Olympus");
      expect(withInvalid.some((z) => z.value === "Mars/Olympus")).toBe(false);
    });

    it("provides standard and night-shift presets and validates HH:MM cutoffs", () => {
      expect(CUTOFF_TIME_PRESETS.map((p) => p.value)).toEqual([
        "23:59",
        "01:00",
        "02:00",
        "03:00",
        "22:00",
      ]);

      expect(isNightShiftCutoff("01:00")).toBe(true);
      expect(isNightShiftCutoff("02:00")).toBe(true);
      expect(isNightShiftCutoff("03:00")).toBe(true);
      expect(isNightShiftCutoff("00:30")).toBe(true);
      expect(isNightShiftCutoff("23:59")).toBe(false);
      expect(isNightShiftCutoff("22:00")).toBe(false);
      expect(isNightShiftCutoff("00:00")).toBe(false);

      expect(isValidClosingTime("02:00")).toBe(true);
      expect(isValidClosingTime("23:59")).toBe(true);
      expect(isValidClosingTime("25:00")).toBe(false);
    });

    it("generates accurate one-sentence plain-English previews and compact owner header pills", () => {
      const standardRule = describeExpiryRule({
        autoExpireEnabled: true,
        closingTime: "23:59",
        timezone: "Asia/Kolkata",
      });
      expect(standardRule).toContain("11:59 PM IST");
      expect(standardRule).toContain("Do Not Expire");
      expect(standardRule).toContain("appointments");

      const nightShiftRule = describeExpiryRule({
        autoExpireEnabled: true,
        closingTime: "02:00",
        timezone: "Asia/Kolkata",
      });
      expect(nightShiftRule).toContain("2:00 AM IST");
      expect(nightShiftRule).toContain("night-shift cutoff");
      expect(nightShiftRule).toContain("Do Not Expire");
      expect(nightShiftRule).toContain("appointments");

      const disabledRule = describeExpiryRule({
        autoExpireEnabled: false,
        closingTime: "23:59",
        timezone: "Asia/Kolkata",
      });
      expect(disabledRule).toContain("Auto-expiry is off");
      expect(disabledRule).toContain("Do Not Expire");

      expect(
        formatCompactExpiryPill({
          autoExpireEnabled: true,
          closingTime: "02:00",
          timezone: "Asia/Kolkata",
          source: "SALON_OVERRIDE",
          isNightShiftCutoff: true,
        })
      ).toBe("Tokens Expire: 2:00 AM IST (Night Shift)");

      expect(
        formatCompactExpiryPill({
          autoExpireEnabled: true,
          closingTime: "23:59",
          timezone: "Asia/Kolkata",
          source: "PLATFORM_DEFAULT",
          isNightShiftCutoff: false,
        })
      ).toBe("Tokens Expire: 11:59 PM IST (Default)");
    });
  });

  describe("API Client Expiry Policy Endpoints", () => {
    it("calls GET and PATCH /api/salons/:salonId/expiry-policy with exact payload", async () => {
      const calls: Array<{ url: string; method: string; body?: string }> = [];
      globalThis.fetch = (async (input: any, init?: any) => {
        calls.push({
          url: String(input),
          method: init?.method || "GET",
          body: init?.body,
        });
        return new Response(
          JSON.stringify({
            success: true,
            effectivePolicy: {
              autoExpireEnabled: true,
              closingTime: "02:00",
              timezone: "Asia/Kolkata",
              source: "SALON_OVERRIDE",
              isNightShiftCutoff: true,
            },
            platformDefaults: {
              autoExpireEnabled: true,
              closingTime: "23:59",
              timezone: "Asia/Kolkata",
            },
            salonOverride: {
              expiryOverrideEnabled: true,
              timezone: "Asia/Kolkata",
              closingTime: "02:00",
              autoExpireEnabled: true,
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }) as any;

      const getRes = await api.salons.getExpiryPolicy("salon-royal");
      expect(getRes.success).toBe(true);
      expect(getRes.effectivePolicy?.closingTime).toBe("02:00");
      expect(calls[0].url).toContain("/api/salons/salon-royal/expiry-policy");
      expect(calls[0].method).toBe("GET");

      const patchRes = await api.salons.updateExpiryPolicy("salon-royal", {
        expiryOverrideEnabled: true,
        timezone: "Asia/Dubai",
        closingTime: "01:00",
        autoExpireEnabled: true,
      });
      expect(patchRes.success).toBe(true);
      expect(calls[1].url).toContain("/api/salons/salon-royal/expiry-policy");
      expect(calls[1].method).toBe("PATCH");
      expect(JSON.parse(calls[1].body || "{}")).toEqual({
        expiryOverrideEnabled: true,
        timezone: "Asia/Dubai",
        closingTime: "01:00",
        autoExpireEnabled: true,
      });
    });
  });

  describe("SalonExpiryPolicyCard SSR (Inherit vs Custom Override)", () => {
    it("renders Platform Default badge, segmented toggle, and Reset button when inheriting", () => {
      const html = renderToString(<SalonExpiryPolicyCard salon={baseSalon} />);

      expect(html).toContain("Queue Token Expiry &amp; Salon Timezone");
      expect(html).toContain("Platform Default (Admin)");
      expect(html).toContain("Use Admin Platform Default");
      expect(html).toContain("Custom Salon Override (e.g. Mumbai/Delhi Night Shift)");
      expect(html).toContain("Reset to Admin Default");
      expect(html).toContain("India (IST +05:30)");
      expect(html).toContain("11:59 PM IST");
      expect(html).toContain("min-h-[44px]");
    });

    it("renders Custom Salon Override controls with night-shift presets, HH:MM input, and timezone dropdown", () => {
      const overrideSalon: Salon = {
        ...baseSalon,
        expiryOverrideEnabled: true,
        timezone: "Asia/Dubai",
        closingTime: "02:00",
        autoExpireEnabled: true,
        effectiveExpiryPolicy: {
          autoExpireEnabled: true,
          closingTime: "02:00",
          timezone: "Asia/Dubai",
          source: "SALON_OVERRIDE",
          isNightShiftCutoff: true,
        },
      };

      const html = renderToString(<SalonExpiryPolicyCard salon={overrideSalon} />);

      expect(html).toContain("Custom Salon Override (Owner)");
      expect(html).toContain("Salon Local Timezone (IANA)");
      expect(html).toContain("Asia/Kolkata");
      expect(html).toContain("Asia/Dubai");
      expect(html).toContain("America/New_York");
      expect(html).toContain("02:00 AM · Night Shift");
      expect(html).toContain("Night Shift Past-Midnight Mode");
      expect(html).toContain("Custom Cutoff Time (HH:MM)");
      expect(html).toContain("2:00 AM GST");
      expect(html).toContain("Save Custom Expiry Policy");
      expect(html).toContain("min-h-[44px]");
    });
  });

  describe("Consumer Timezone-Accurate Display (getTicketExpiryInfo, QueuePocketTicket, TicketExpiryBadges)", () => {
    it("formats night-shift and multi-timezone expiry timestamps accurately with safe IST fallback", () => {
      const nowMs = Date.parse("2026-12-22T18:00:00.000Z");

      // Night shift 02:00 AM IST
      const nightShiftInfo = getTicketExpiryInfo(baseTicket, nowMs, "Asia/Kolkata");
      expect(nightShiftInfo.formattedExpiryTime).toBe("2:00 AM IST");
      expect(nightShiftInfo.countdownLabel).toBe("2h 30m left");

      // Omitted timezone falls back safely to Asia/Kolkata
      const fallbackInfo = getTicketExpiryInfo(
        { ...baseTicket, expiresAt: "2026-12-22T18:29:59.000Z" },
        nowMs
      );
      expect(fallbackInfo.formattedExpiryTime).toBe("11:59 PM IST");

      // Invalid timezone falls back safely to Asia/Kolkata without throwing
      const invalidTzInfo = getTicketExpiryInfo(
        { ...baseTicket, expiresAt: "2026-12-22T18:29:59.000Z" },
        nowMs,
        "Invalid/Timezone"
      );
      expect(invalidTzInfo.formattedExpiryTime).toBe("11:59 PM IST");

      // International salon timezones
      const nyInfo = getTicketExpiryInfo(
        { ...baseTicket, expiresAt: "2026-12-22T18:29:59.000Z" },
        nowMs,
        "America/New_York"
      );
      expect(nyInfo.formattedExpiryTime).toBe("1:29 PM EST");

      const dubaiInfo = getTicketExpiryInfo(
        { ...baseTicket, expiresAt: "2026-12-22T18:29:59.000Z" },
        nowMs,
        "Asia/Dubai"
      );
      expect(dubaiInfo.formattedExpiryTime).toBe("10:29 PM GST");
    });

    it("renders salon timezone expiry on QueuePocketTicket and TicketExpiryBadges", () => {
      const nowMs = Date.parse("2026-12-22T18:00:00.000Z");
      const nySalon: Salon = {
        ...baseSalon,
        timezone: "America/New_York",
        effectiveExpiryPolicy: {
          autoExpireEnabled: true,
          closingTime: "23:59",
          timezone: "America/New_York",
          source: "SALON_OVERRIDE",
          isNightShiftCutoff: false,
        },
      };

      const pocketHtml = renderToString(
        <QueuePocketTicket
          myTicket={{ ...baseTicket, expiresAt: "2026-12-22T18:29:59.000Z" }}
          salon={nySalon}
          peopleAhead={0}
          myBarberSpecificAhead={0}
          estimatedWaitMin={15}
          estimatedEtaWindow={{
            clockText: "1:15 PM – 1:20 PM",
            exactTarget: "1:17 PM",
            tipText: "Relax nearby!",
            isReady: false,
          }}
          onPlayChime={() => {}}
          onOpenAddServices={() => {}}
          onPauseTicket={() => {}}
          onResumeTicket={() => {}}
          onOpenChangeBarber={() => {}}
          onOpenCancel={() => {}}
          pausingTicket={false}
          resumingTicket={false}
          currentTimeMs={nowMs}
        />
      );
      expect(pocketHtml).toContain("Expires at 1:29 PM EST");

      const liveOverrideHtml = renderToString(
        <QueuePocketTicket
          myTicket={{
            ...baseTicket,
            salonTimezone: "Asia/Dubai",
            expiresAt: "2026-12-22T18:29:59.000Z",
          }}
          salon={nySalon}
          peopleAhead={0}
          myBarberSpecificAhead={0}
          estimatedWaitMin={15}
          estimatedEtaWindow={{
            clockText: "1:15 PM – 1:20 PM",
            exactTarget: "1:17 PM",
            tipText: "Relax nearby!",
            isReady: false,
          }}
          onPlayChime={() => {}}
          onOpenAddServices={() => {}}
          onPauseTicket={() => {}}
          onResumeTicket={() => {}}
          onOpenChangeBarber={() => {}}
          onOpenCancel={() => {}}
          pausingTicket={false}
          resumingTicket={false}
          currentTimeMs={nowMs}
        />
      );
      expect(liveOverrideHtml).toContain("Expires at 10:29 PM GST");

      const branchMgrRole: AuthUser["role"] = "BRANCH_MANAGER";
      expect(branchMgrRole).toBe("BRANCH_MANAGER");

      const meBadgeHtml = renderToString(
        <TicketExpiryBadges
          ticket={{ ...baseTicket, salonTimezone: "Asia/Dubai", expiresAt: "2026-12-22T18:29:59.000Z" }}
          nowMs={nowMs}
          showExpiryTime={true}
        />
      );
      expect(meBadgeHtml).toContain("Expires 10:29 PM GST");
    });

    it("wires SalonExpiryPolicyCard into dedicated /owner/storefront/expiry route, sidebar submenu, and live cutoff pill on /owner", async () => {
      const expiryPageSrc = await Bun.file("apps/web/app/owner/storefront/expiry/page.tsx").text();
      expect(expiryPageSrc).toContain('id="queue-expiry"');
      expect(expiryPageSrc).toContain("SalonExpiryPolicyCard");

      const storefrontSrc = await Bun.file("apps/web/app/owner/storefront/page.tsx").text();
      expect(storefrontSrc).not.toContain("SalonExpiryPolicyCard");
      expect(storefrontSrc).not.toContain("wifiSsid");

      const ownerLayoutSrc = await Bun.file("apps/web/app/owner/layout.tsx").text();
      expect(ownerLayoutSrc).toContain("/owner/storefront/contact");
      expect(ownerLayoutSrc).toContain("/owner/storefront/lounge");
      expect(ownerLayoutSrc).toContain("/owner/storefront/expiry");

      const ownerSrc = await Bun.file("apps/web/app/owner/page.tsx").text();
      expect(ownerSrc).toContain("formatCompactExpiryPill");
      expect(ownerSrc).toContain("resolveFallbackEffectivePolicy");
      expect(ownerSrc).toContain("/owner/storefront/expiry");

      const meSrc = await Bun.file("apps/web/app/me/page.tsx").text();
      expect(meSrc).toContain("salonTimezone={ticket.salonTimezone || salonTimezones[ticket.salonId]}");
    });
  });
});
