import type { Stylist, Ticket } from "@/lib/api";
import { parseTimestampMs } from "@/lib/utils";
import {
  DEFAULT_TIMEZONE,
  formatTimeInTimezone,
  resolveValidTimeZone,
} from "./expiry-policy-helpers";

export const TERMINAL_TICKET_STATUSES = ["COMPLETED", "CANCELLED", "NO_SHOW", "EXPIRED"] as const;
export const ACTIVE_TICKET_STATUSES = [
  "WAITING",
  "SUMMONED",
  "CALLED",
  "IN_CHAIR",
  "IN_SERVICE",
  "SOFT_BUMPED",
  "PAUSED",
] as const;

export function isTerminalTicketStatus(status?: string | null): boolean {
  return Boolean(status && (TERMINAL_TICKET_STATUSES as readonly string[]).includes(status));
}

export function isActiveTicketStatus(status?: string | null): boolean {
  return Boolean(status && (ACTIVE_TICKET_STATUSES as readonly string[]).includes(status));
}

export function buildTicketQueueUrl(slug: string, ticketId?: string | null): string {
  const safeSlug = encodeURIComponent(slug);
  if (ticketId) {
    return `/s/${safeSlug}/queue?ticketId=${encodeURIComponent(ticketId)}`;
  }
  return `/s/${safeSlug}/queue`;
}

export function normalizeLast10Digits(phone?: string | null): string {
  if (!phone || phone.includes("*")) return "";
  const digits = phone.replace(/\D/g, "");
  return digits.length >= 10 ? digits.slice(-10) : "";
}

export function findMatchingActiveTicket(
  tickets: Ticket[],
  opts: { ticketId?: string | null; userPhone?: string | null }
): Ticket | null {
  const activeOnly = (tickets || []).filter((t) => isActiveTicketStatus(t.status));
  if (opts.ticketId) {
    const byId = activeOnly.find((t) => t.id === opts.ticketId);
    if (byId) return byId;
  }
  const byMine = activeOnly.find((t) => t.isMine === true);
  if (byMine) return byMine;

  const targetLast10 = normalizeLast10Digits(opts.userPhone);
  if (targetLast10) {
    const byPhone = activeOnly.find((t) => normalizeLast10Digits(t.customerPhone) === targetLast10);
    if (byPhone) return byPhone;
  }
  return null;
}

export interface TicketExpiryInfo {
  isPinned: boolean;
  isCarriedOver: boolean;
  carryOverCount: number;
  isExpired: boolean;
  isUrgent: boolean;
  expiresAtMs: number | null;
  formattedExpiryTime: string | null;
  countdownLabel: string | null;
}

export function getTicketExpiryInfo(
  ticket: Partial<Ticket> | null | undefined,
  nowMs: number = Date.now(),
  salonTimezone?: string | null
): TicketExpiryInfo {
  const isPinned = Boolean(ticket?.doNotExpire);
  const carryOverCount = Number(ticket?.carryOverCount || 0);
  const isCarriedOver = carryOverCount > 0;
  const parsedExpiry = parseTimestampMs(ticket?.expiresAt);
  const expiresAtMs = Number.isFinite(parsedExpiry) ? parsedExpiry : null;
  const isExpired =
    ticket?.status === "EXPIRED" || (!isPinned && expiresAtMs !== null && expiresAtMs <= nowMs);
  const effectiveTimezone = resolveValidTimeZone(
    salonTimezone || ticket?.salonTimezone,
    DEFAULT_TIMEZONE
  );

  let formattedExpiryTime: string | null = null;
  let countdownLabel: string | null = null;
  let isUrgent = false;

  if (expiresAtMs !== null) {
    formattedExpiryTime = formatTimeInTimezone(expiresAtMs, effectiveTimezone);

    if (!isPinned && !isExpired) {
      const diffMs = expiresAtMs - nowMs;
      isUrgent = diffMs <= 60 * 60 * 1000;
      if (diffMs < 60 * 1000) {
        countdownLabel = "<1m left";
      } else {
        const totalMins = Math.ceil(diffMs / 60000);
        if (totalMins < 60) {
          countdownLabel = `${totalMins}m left`;
        } else {
          const hrs = Math.floor(totalMins / 60);
          const mins = totalMins % 60;
          countdownLabel = mins > 0 ? `${hrs}h ${mins}m left` : `${hrs}h left`;
        }
      }
    }
  }

  return {
    isPinned,
    isCarriedOver,
    carryOverCount,
    isExpired,
    isUrgent,
    expiresAtMs,
    formattedExpiryTime,
    countdownLabel,
  };
}

export async function resolveConsumerSalonTicket(params: {
  salonId: string;
  slug: string;
  activeTickets: Ticket[];
  urlTicketId?: string | null;
  storedTicketId?: string | null;
  hasAuth?: boolean;
  userPhone?: string | null;
  storedPhone?: string | null;
  apiQueue: {
    getTicket: (id: string) => Promise<Ticket>;
    getMyActive: (q: {
      salonId?: string;
      slug?: string;
    }) => Promise<{ success: boolean; activeTickets: Ticket[]; activeTicketForSalon: Ticket | null }>;
    getCustomerTickets: (phone: string) => Promise<{
      success: boolean;
      activeTicket: Ticket | null;
      activeTickets?: Ticket[];
    }>;
  };
  storage?: Pick<Storage, "getItem" | "setItem" | "removeItem"> | null;
}): Promise<{ ticket: Ticket | null; expiredTicket: Ticket | null }> {
  const {
    salonId,
    slug,
    activeTickets,
    urlTicketId,
    storedTicketId,
    hasAuth = false,
    userPhone,
    storedPhone,
    apiQueue,
    storage,
  } = params;

  const storageKey = `ticket_${slug}`;
  const persistTicket = (ticket: Ticket) => {
    try {
      storage?.setItem(storageKey, ticket.id);
    } catch {}
    return { ticket, expiredTicket: null };
  };

  let expiredCandidate: Ticket | null = null;

  // (a) URL ?ticketId= parameter
  if (urlTicketId) {
    const activeMatch = activeTickets.find(
      (t) => t.id === urlTicketId && isActiveTicketStatus(t.status)
    );
    if (activeMatch) return persistTicket(activeMatch);

    const fetched = await apiQueue.getTicket(urlTicketId).catch(() => null);
    if (fetched && fetched.salonId === salonId) {
      if (isActiveTicketStatus(fetched.status)) {
        return persistTicket(fetched);
      }
      if (storedTicketId === urlTicketId) {
        try {
          storage?.removeItem(storageKey);
        } catch {}
      }
      if (fetched.status === "EXPIRED") {
        expiredCandidate = fetched;
      }
    }
  }

  // (b) localStorage ticket_${slug}
  if (storedTicketId && storedTicketId !== urlTicketId) {
    const activeMatch = activeTickets.find(
      (t) => t.id === storedTicketId && isActiveTicketStatus(t.status)
    );
    if (activeMatch) return persistTicket(activeMatch);

    const fetched = await apiQueue.getTicket(storedTicketId).catch(() => null);
    if (fetched && fetched.salonId === salonId) {
      if (isActiveTicketStatus(fetched.status)) {
        return persistTicket(fetched);
      }
      try {
        storage?.removeItem(storageKey);
      } catch {}
      if (fetched.status === "EXPIRED" && !expiredCandidate) {
        expiredCandidate = fetched;
      }
    } else {
      try {
        storage?.removeItem(storageKey);
      } catch {}
    }
  }

  // (c) Authenticated api.queue.getMyActive({ salonId, slug })
  if (hasAuth) {
    const mineInFloor = activeTickets.find(
      (t) => t.isMine === true && isActiveTicketStatus(t.status)
    );
    if (mineInFloor) return persistTicket(mineInFloor);

    const myActiveRes = await apiQueue.getMyActive({ salonId, slug }).catch(() => null);
    const matched =
      myActiveRes?.activeTicketForSalon ||
      myActiveRes?.activeTickets?.find(
        (t) => t.salonId === salonId && isActiveTicketStatus(t.status)
      ) ||
      null;
    if (matched && isActiveTicketStatus(matched.status)) {
      return persistTicket(matched);
    }
  }

  // (d) user.phone or localStorage('customer_phone') -> api.queue.getCustomerTickets(phone) fallback
  const candidatePhone = (userPhone || storedPhone || "").trim();
  const floorPhoneMatch = findMatchingActiveTicket(activeTickets, { userPhone: candidatePhone });
  if (floorPhoneMatch) return persistTicket(floorPhoneMatch);

  if (normalizeLast10Digits(candidatePhone)) {
    const custRes = await apiQueue.getCustomerTickets(candidatePhone).catch(() => null);
    const listMatch =
      custRes?.activeTickets?.find(
        (t) => t.salonId === salonId && isActiveTicketStatus(t.status)
      ) ||
      (custRes?.activeTicket &&
      custRes.activeTicket.salonId === salonId &&
      isActiveTicketStatus(custRes.activeTicket.status)
        ? custRes.activeTicket
        : null);
    if (listMatch) return persistTicket(listMatch);

    if (
      !expiredCandidate &&
      custRes?.activeTicket?.salonId === salonId &&
      custRes.activeTicket.status === "EXPIRED"
    ) {
      expiredCandidate = custRes.activeTicket;
    }
  }

  return { ticket: null, expiredTicket: expiredCandidate };
}

export interface StylistQueueMetric {
  waitingCount: number;
  isInChair: boolean;
  inChairCustomer?: string;
  estWaitMin: number;
  diffFromAuto: number;
  isFreeNow: boolean;
  dedicatedCount: number;
  universalShare: number;
}

export interface QueueLoadMetrics {
  activeChairs: number;
  freeChairs: number;
  totalWaiting: number;
  automated: {
    waitingCount: number;
    estWaitMin: number;
    freeChairs: number;
  };
  byStylist: Record<string, StylistQueueMetric>;
}

/**
 * Calculates real-time queue load distribution adhering to strict FIFO rules.
 * Prevents the "0 wait / 0 ahead" glitch where universal walk-ins ahead were ignored.
 */
export function calculateQueueLoadMetrics(
  stylists: Stylist[] = [],
  activeTickets: Ticket[] = []
): QueueLoadMetrics {
  const activeStylists = stylists.filter((s) => s.isActive !== false);
  const chairCount = Math.max(1, activeStylists.length);

  const inChairTickets = activeTickets.filter(
    (t) => t.status === "IN_CHAIR" || t.status === "IN_SERVICE"
  );
  const waitingTickets = activeTickets.filter(
    (t) => t.status === "WAITING" || t.status === "SUMMONED" || t.status === "CALLED" || t.status === "SOFT_BUMPED"
  );

  const totalWaitingCount = waitingTickets.length;
  const occupiedChairs = inChairTickets.length;
  const freeChairs = Math.max(0, chairCount - occupiedChairs);

  // Universal/pooled walk-in clients (who take whichever chair opens first)
  const universalWaiting = waitingTickets.filter((t) => !t.stylistId);

  // Automated / fastest-available line wait calculation
  const automatedEstWaitMin = freeChairs > 0 && totalWaitingCount === 0
    ? 0
    : Math.max(5, Math.ceil(((totalWaitingCount + 1) / chairCount) * 15));

  const byStylist: Record<string, StylistQueueMetric> = {};

  for (const st of activeStylists) {
    const stInChair = inChairTickets.find((t) => t.stylistId === st.id);
    const dedicatedWaiting = waitingTickets.filter((t) => t.stylistId === st.id);
    const dedicatedCount = dedicatedWaiting.length;
    const avgDuration = st.avgDurationMinutes || 20;

    // FIFO Rule: Earlier universal clients will also be routed to this chair!
    // Distribute universal line share across available chairs
    const universalShare = Math.ceil(universalWaiting.length / chairCount);
    const totalEffectiveAhead = dedicatedCount + universalShare;

    // Barber is ONLY free now if:
    // 1) Their chair is not occupied,
    // 2) No dedicated clients are waiting, AND
    // 3) No universal walk-ins are waiting in the lounge ahead of new arrivals!
    const isFreeNow = !stInChair && totalWaitingCount === 0;

    let estWait = 0;
    if (isFreeNow) {
      estWait = 0;
    } else {
      const inChairRemain = stInChair ? Math.max(5, Math.round(avgDuration * 0.5)) : 0;
      estWait = inChairRemain + (totalEffectiveAhead > 0 ? totalEffectiveAhead * avgDuration : (stInChair ? 0 : avgDuration));
      // Under strict FIFO, specific barber wait can never be less than fastest available
      estWait = Math.max(automatedEstWaitMin, estWait);
    }

    byStylist[st.id] = {
      waitingCount: totalEffectiveAhead,
      dedicatedCount,
      universalShare,
      isInChair: !!stInChair,
      inChairCustomer: stInChair ? stInChair.customerName : undefined,
      estWaitMin: estWait,
      diffFromAuto: estWait - automatedEstWaitMin,
      isFreeNow,
    };
  }

  return {
    activeChairs: chairCount,
    freeChairs,
    totalWaiting: totalWaitingCount,
    automated: {
      waitingCount: totalWaitingCount,
      estWaitMin: automatedEstWaitMin,
      freeChairs,
    },
    byStylist,
  };
}

/**
 * Accurately calculates how many clients are ahead of a ticket.
 * Correctly includes earlier universal walk-ins so specific barber selection doesn't falsely report "0 ahead".
 */
export function calculatePeopleAhead(
  myTicket: Ticket | null,
  waitingSequence: Ticket[] = []
): { peopleAhead: number; myBarberSpecificAhead: number } {
  if (!myTicket) return { peopleAhead: 0, myBarberSpecificAhead: 0 };

  const myCheckInMs = new Date(myTicket.checkInTime || myTicket.createdAt).getTime();

  // Total people in the entire shop who checked in before me
  const earlierInShop = waitingSequence.filter((t) => {
    if (t.id === myTicket.id) return false;
    const tMs = new Date(t.checkInTime || t.createdAt).getTime();
    return tMs < myCheckInMs;
  });
  const peopleAhead = earlierInShop.length;

  // People ahead who are eligible for my barber's chair (earlier same-barber + earlier universal)
  if (!myTicket.stylistId) {
    return { peopleAhead, myBarberSpecificAhead: peopleAhead };
  }

  const aheadForMyBarber = earlierInShop.filter(
    (t) => !t.stylistId || t.stylistId === myTicket.stylistId
  );

  return {
    peopleAhead,
    myBarberSpecificAhead: aheadForMyBarber.length,
  };
}

/**
 * Calculates arrival time window based on current local device clock.
 */
export function calculateArrivalWindow(
  currentTimeMs: number,
  estimatedWaitMin: number,
  myTicket: Ticket | null
) {
  if (!myTicket || estimatedWaitMin <= 0) {
    return {
      clockText: "Ready Now · Step In",
      exactTarget: "Now",
      tipText: "Please step directly up to your station chair.",
      isReady: true,
    };
  }

  const formatTime = (date: Date) => {
    let hours = date.getHours();
    const minutes = date.getMinutes();
    const ampm = hours >= 12 ? "PM" : "AM";
    hours = hours % 12;
    hours = hours ? hours : 12;
    const minsStr = minutes < 10 ? `0${minutes}` : `${minutes}`;
    return `${hours}:${minsStr} ${ampm}`;
  };

  const targetDate = new Date(currentTimeMs + estimatedWaitMin * 60000);
  const windowStartDate = new Date(currentTimeMs + Math.max(0, estimatedWaitMin - 2) * 60000);
  const windowEndDate = new Date(currentTimeMs + (estimatedWaitMin + 3) * 60000);

  const clockText = `${formatTime(windowStartDate)} – ${formatTime(windowEndDate)}`;
  const exactTarget = formatTime(targetDate);

  let tipText = `Relax nearby! Plan to be back at salon by ${formatTime(new Date(currentTimeMs + Math.max(0, estimatedWaitMin - 3) * 60000))}.`;
  if (estimatedWaitMin <= 4) {
    tipText = "You are up next! Please remain seated in the waiting lounge.";
  }

  return {
    clockText,
    exactTarget,
    tipText,
    isReady: false,
  };
}
