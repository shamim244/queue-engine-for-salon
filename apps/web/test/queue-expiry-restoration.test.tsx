import { describe, it, expect, afterEach } from "bun:test";
import React from "react";
import { renderToString } from "react-dom/server";
import { api, type Ticket, type Salon } from "../lib/api";
import type { QueueSocketEvent } from "../lib/use-salon-socket";
import {
  buildTicketQueueUrl,
  getTicketExpiryInfo,
  resolveConsumerSalonTicket,
} from "../components/queue/queue-helpers";
import { QueuePocketTicket } from "../components/queue/queue-pocket-ticket";
import { QueueLiveFloor } from "../components/queue/queue-live-floor";
import { TicketExpiryBadges } from "../components/queue/ticket-expiry-controls";
import { SalonNavbar } from "../components/salon/salon-navbar";
import { ActiveQueueTable } from "../components/owner/dashboard/active-queue-table";
import { ChairsFloorGrid } from "../components/owner/dashboard/chairs-floor-grid";
import { StationWaitingQueue } from "../components/station/station-waiting-queue";
import { StationSummonedCard } from "../components/station/station-summoned-card";
import { StationInServiceCard } from "../components/station/station-in-service-card";
import { StaffWaitingQueue } from "../components/staff/staff-waiting-queue";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

function createMemoryStorage(initial: Record<string, string> = {}) {
  const store = new Map<string, string>(Object.entries(initial));
  return {
    getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
  };
}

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
};

const baseTicket: Ticket = {
  id: "t-114",
  salonId: "salon-royal",
  salonName: "Royal Barber Studio",
  salonSlug: "royal",
  ticketNumber: 114,
  customerName: "Shamim",
  customerPhone: "+917761015544",
  serviceId: "srv-1",
  serviceName: "Royal Fade",
  stylistId: "st-1",
  stylistName: "Ramesh",
  status: "WAITING",
  positionInQueue: 2,
  estimatedWaitMinutes: 20,
  totalPrice: 200,
  createdAt: "2026-12-22T06:00:00.000Z",
  expiresAt: "2026-12-22T18:29:59.000Z",
};

describe("Queue Expiry, Ticket Restoration, 409 Fallback & /me Pocket Deep-Link Suite", () => {
  describe("API Client Contracts & Socket Types", () => {
    it("calls GET /api/queue/my-active and PATCH /api/queue/ticket/:id/do-not-expire with exact paths", async () => {
      const calls: Array<{ url: string; method: string; body?: string }> = [];
      globalThis.fetch = (async (input: any, init?: any) => {
        calls.push({
          url: String(input),
          method: init?.method || "GET",
          body: init?.body,
        });
        if (String(input).includes("/api/queue/my-active")) {
          return new Response(
            JSON.stringify({
              success: true,
              activeTickets: [baseTicket],
              activeTicketForSalon: baseTicket,
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }
        return new Response(
          JSON.stringify({
            success: true,
            ticket: { ...baseTicket, doNotExpire: true },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }) as any;

      const activeRes = await api.queue.getMyActive({ salonId: "salon-royal", slug: "royal" });
      expect(activeRes.activeTicketForSalon?.id).toBe("t-114");
      expect(calls[0].url).toContain("/api/queue/my-active?salonId=salon-royal&slug=royal");

      const pinRes = await api.queue.toggleDoNotExpire("t-114", true, "Carry over");
      expect(pinRes.ticket.doNotExpire).toBe(true);
      expect(calls[1].url).toContain("/api/queue/ticket/t-114/do-not-expire");
      expect(calls[1].method).toBe("PATCH");
      expect(JSON.parse(calls[1].body || "{}")).toEqual({
        doNotExpire: true,
        reason: "Carry over",
      });
    });

    it("preserves HTTP 409 DUPLICATE_ACTIVE_TICKET payload on checkIn rejection for direct restoration", async () => {
      globalThis.fetch = (async () =>
        new Response(
          JSON.stringify({
            success: false,
            code: "DUPLICATE_ACTIVE_TICKET",
            message: "You already have an active queue ticket at this salon.",
            activeTicket: baseTicket,
          }),
          { status: 409, headers: { "Content-Type": "application/json" } }
        )) as any;

      let caught: any = null;
      try {
        await api.queue.checkIn({
          salonSlug: "royal",
          customerName: "Shamim",
          customerPhone: "+917761015544",
          serviceId: "srv-1",
        });
      } catch (err) {
        caught = err;
      }

      expect(caught).not.toBeNull();
      expect(caught.status).toBe(409);
      expect(caught.data.code).toBe("DUPLICATE_ACTIVE_TICKET");
      expect(caught.data.activeTicket.id).toBe("t-114");
    });

    it("includes TICKET_EXPIRED, TICKET_UPDATED, and QUEUE_RESET in QueueSocketEvent", () => {
      const events: QueueSocketEvent["type"][] = [
        "TICKET_EXPIRED",
        "TICKET_UPDATED",
        "QUEUE_RESET",
      ];
      expect(events).toEqual(["TICKET_EXPIRED", "TICKET_UPDATED", "QUEUE_RESET"]);
    });
  });

  describe("/me Pocket Link & Storefront Navbar Active Ticket Highlighting", () => {
    it("builds exact /s/[slug]/queue?ticketId=... deep links and wires them in /me", async () => {
      expect(buildTicketQueueUrl("royal", "t-114")).toBe("/s/royal/queue?ticketId=t-114");

      const meSource = await Bun.file("apps/web/app/me/page.tsx").text();
      expect(meSource).toContain("Open Live Pocket Board");
      expect(meSource).toContain("buildTicketQueueUrl");
      expect(meSource).toContain("localStorage.setItem(`ticket_${targetSlug}`, ticket.id)");
      expect(meSource).toContain("api.queue.getMyActive()");
      expect(meSource).toContain("TicketExpiryBadges");
    });

    it("highlights active pocket ticket CTA in SalonNavbar instead of Join Queue", () => {
      const html = renderToString(
        <SalonNavbar
          slug="royal"
          salon={baseSalon}
          user={null}
          activeRoute="home"
          activeTicket={baseTicket}
        />
      );
      expect(html).toContain("/s/royal/queue?ticketId=t-114");
      expect(html).toContain("My Ticket #114");
      expect(html).not.toContain("Join Queue");
    });
  });

  describe("/s/[slug]/queue Restoration Priority Order & Expired Cleanup", () => {
    const emptyApiQueue = {
      getTicket: async () => {
        throw new Error("Not found");
      },
      getMyActive: async () => ({
        success: true,
        activeTickets: [],
        activeTicketForSalon: null,
      }),
      getCustomerTickets: async () => ({
        success: true,
        activeTicket: null,
        activeTickets: [],
      }),
    };

    it("(a) restores from URL ?ticketId=, seeds localStorage, and rejects cross-salon tickets", async () => {
      const storage = createMemoryStorage();
      const res = await resolveConsumerSalonTicket({
        salonId: "salon-royal",
        slug: "royal",
        activeTickets: [baseTicket],
        urlTicketId: "t-114",
        apiQueue: emptyApiQueue,
        storage,
      });
      expect(res.ticket?.id).toBe("t-114");
      expect(storage.getItem("ticket_royal")).toBe("t-114");

      const otherSalonStorage = createMemoryStorage();
      const crossSalonRes = await resolveConsumerSalonTicket({
        salonId: "salon-royal",
        slug: "royal",
        activeTickets: [],
        urlTicketId: "t-other",
        apiQueue: {
          ...emptyApiQueue,
          getTicket: async () => ({ ...baseTicket, id: "t-other", salonId: "salon-other" }),
        },
        storage: otherSalonStorage,
      });
      expect(crossSalonRes.ticket).toBeNull();
      expect(otherSalonStorage.getItem("ticket_royal")).toBeNull();
    });

    it("(b) clears stale terminal/expired localStorage ticket and returns expiredTicket state", async () => {
      const storage = createMemoryStorage({ ticket_royal: "t-114" });
      const res = await resolveConsumerSalonTicket({
        salonId: "salon-royal",
        slug: "royal",
        activeTickets: [],
        storedTicketId: "t-114",
        apiQueue: {
          ...emptyApiQueue,
          getTicket: async () => ({ ...baseTicket, status: "EXPIRED" }),
        },
        storage,
      });
      expect(res.ticket).toBeNull();
      expect(res.expiredTicket?.status).toBe("EXPIRED");
      expect(storage.getItem("ticket_royal")).toBeNull();
    });

    it("(c) restores authenticated consumer active ticket via getMyActive when localStorage is empty", async () => {
      const storage = createMemoryStorage();
      const res = await resolveConsumerSalonTicket({
        salonId: "salon-royal",
        slug: "royal",
        activeTickets: [],
        hasAuth: true,
        apiQueue: {
          ...emptyApiQueue,
          getMyActive: async () => ({
            success: true,
            activeTickets: [baseTicket],
            activeTicketForSalon: baseTicket,
          }),
        },
        storage,
      });
      expect(res.ticket?.id).toBe("t-114");
      expect(storage.getItem("ticket_royal")).toBe("t-114");
    });

    it("(d) falls back to getCustomerTickets(phone) when unauthenticated and localStorage empty", async () => {
      const storage = createMemoryStorage({ customer_phone: "+917761015544" });
      const res = await resolveConsumerSalonTicket({
        salonId: "salon-royal",
        slug: "royal",
        activeTickets: [],
        storedPhone: "+917761015544",
        apiQueue: {
          ...emptyApiQueue,
          getCustomerTickets: async () => ({
            success: true,
            activeTicket: baseTicket,
            activeTickets: [baseTicket],
          }),
        },
        storage,
      });
      expect(res.ticket?.id).toBe("t-114");
      expect(storage.getItem("ticket_royal")).toBe("t-114");
    });
  });

  describe("Expiry, Carry-Over & Do-Not-Expire UI Rendering", () => {
    it("renders IST expiry countdown and Kept/Carried Over badges on QueuePocketTicket", () => {
      const nowMs = Date.parse("2026-12-22T16:24:59.000Z"); // 2h 5m before 18:29:59Z (11:59 PM IST)
      const info = getTicketExpiryInfo(baseTicket, nowMs);
      expect(info.formattedExpiryTime).toBe("11:59 PM IST");
      expect(info.countdownLabel).toBe("2h 5m left");

      const expiringHtml = renderToString(
        <QueuePocketTicket
          myTicket={baseTicket}
          salon={baseSalon}
          peopleAhead={1}
          myBarberSpecificAhead={1}
          estimatedWaitMin={20}
          estimatedEtaWindow={{
            clockText: "10:15 PM – 10:20 PM",
            exactTarget: "10:17 PM",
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
      expect(expiringHtml).toContain("Expires at 11:59 PM IST");
      expect(expiringHtml).toContain("2h 5m left");

      const pinnedHtml = renderToString(
        <QueuePocketTicket
          myTicket={{ ...baseTicket, doNotExpire: true, carryOverCount: 2 }}
          salon={baseSalon}
          peopleAhead={1}
          myBarberSpecificAhead={1}
          estimatedWaitMin={20}
          estimatedEtaWindow={{
            clockText: "10:15 PM – 10:20 PM",
            exactTarget: "10:17 PM",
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
      expect(pinnedHtml).toContain("Kept for Tomorrow · No Expiry");
      expect(pinnedHtml).toContain("Carried Over ×2");
    });

    it("renders compact and high-contrast Kept / Carried Over indicators on QueueLiveFloor and Tv badges", () => {
      const pinnedTicket: Ticket = { ...baseTicket, doNotExpire: true, carryOverCount: 1 };
      const floorHtml = renderToString(
        <QueueLiveFloor
          activeTickets={[pinnedTicket]}
          chairsServing={[]}
          waitingSequence={[pinnedTicket]}
          myTicket={null}
        />
      );
      expect(floorHtml).toContain("Kept");
      expect(floorHtml).toContain("Carried Over");

      const tvBadgesHtml = renderToString(
        <TicketExpiryBadges ticket={pinnedTicket} highContrast />
      );
      expect(tvBadgesHtml).toContain("KEPT");
      expect(tvBadgesHtml).toContain("CARRIED OVER");
    });

    it("renders >=44px Keep / Don't Expire toggles and badges across Owner, Station, and Staff components", () => {
      const keptTicket: Ticket = { ...baseTicket, doNotExpire: true, carryOverCount: 1 };
      const normalTicket: Ticket = { ...baseTicket, id: "t-115", ticketNumber: 115 };

      const ownerTableHtml = renderToString(
        <ActiveQueueTable
          activeTickets={[keptTicket, normalTicket]}
          loading={false}
          actionLoadingId={null}
          onRefresh={() => {}}
          onOpenCheckout={() => {}}
          onOpenSeatModal={() => {}}
          onSummon={() => {}}
          onSoftBump={() => {}}
          onToggleDoNotExpire={() => {}}
          onRequestCancel={() => {}}
          onOpenQuickAdd={() => {}}
        />
      );
      expect(ownerTableHtml).toContain("min-h-[44px]");
      expect(ownerTableHtml).toContain("Kept");
      expect(ownerTableHtml).toContain("Keep");
      expect(ownerTableHtml).toContain("Carried Over");

      const chairsHtml = renderToString(
        <ChairsFloorGrid
          stylists={baseSalon.stylists}
          inServiceTickets={[{ ...keptTicket, status: "IN_CHAIR" }]}
          summonedTickets={[]}
          waitingTickets={[normalTicket]}
          onOpenCheckout={() => {}}
          onOpenSeatModal={() => {}}
          onSoftBump={() => {}}
        />
      );
      expect(chairsHtml).toContain("Kept");
      expect(chairsHtml).toContain("Carried Over");

      const stationQueueHtml = renderToString(
        <StationWaitingQueue
          allTickets={[keptTicket, normalTicket]}
          activeStylist={baseSalon.stylists[0]}
          processingAction={false}
          hasCurrentlyServing={false}
          onSummonSpecific={() => {}}
          onToggleDoNotExpire={() => {}}
        />
      );
      expect(stationQueueHtml).toContain("min-h-[44px]");
      expect(stationQueueHtml).toContain("Kept");
      expect(stationQueueHtml).toContain("Keep");

      const summonedCardHtml = renderToString(
        <StationSummonedCard
          summonedTicket={{ ...keptTicket, status: "SUMMONED" }}
          processingAction={false}
          onSeatInChair={() => {}}
          onPauseAndCallNext={() => {}}
          onHoldAndCallNext={() => {}}
          onNoShow={() => {}}
          onReAnnounce={() => {}}
          onToggleDoNotExpire={() => {}}
        />
      );
      expect(summonedCardHtml).toContain("Kept · No Expiry");
      expect(summonedCardHtml).toContain("min-h-[44px]");

      const inServiceHtml = renderToString(
        <StationInServiceCard
          currentlyServing={{ ...normalTicket, status: "IN_CHAIR" }}
          editableBill={200}
          processingAction={false}
          onProceedToCheckout={() => {}}
          onToggleDoNotExpire={() => {}}
        />
      );
      expect(inServiceHtml).toContain("Keep");
      expect(inServiceHtml).toContain("min-h-[44px]");

      const staffQueueHtml = renderToString(
        <StaffWaitingQueue
          waitingTickets={[keptTicket, normalTicket]}
          actionLoading={false}
          hasInChairTicket={false}
          onStartService={() => {}}
          onToggleDoNotExpire={() => {}}
        />
      );
      expect(staffQueueHtml).toContain("Kept");
      expect(staffQueueHtml).toContain("Keep");
      expect(staffQueueHtml).toContain("min-h-[44px]");
    });
  });
});
