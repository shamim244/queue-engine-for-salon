import { isMySqlConnected, getDb } from '../mysql';
import type { QueueTicket, TicketStatus } from '../../engine/types';
import { memoryStore, toMySqlDatetime, toIsoStringSafe, resolveSalonExpiryPolicy } from './store';
import { salonRepo } from './salon.repo';
import { cacheService } from '../../cache/cache.service';
import {
  computeTicketExpiryUtc,
  getEffectiveBusinessDate,
} from '../../utils/timezone';

export const ACTIVE_QUEUE_STATUSES: TicketStatus[] = [
  'WAITING',
  'SUMMONED',
  'IN_CHAIR',
  'SOFT_BUMPED',
  'PAUSED',
];

export const EXPIRABLE_QUEUE_STATUSES: TicketStatus[] = [
  'WAITING',
  'SUMMONED',
  'SOFT_BUMPED',
  'PAUSED',
];

export const TERMINAL_QUEUE_STATUSES: TicketStatus[] = [
  'COMPLETED',
  'CANCELLED',
  'NO_SHOW',
  'EXPIRED',
];

export function extractPhoneLast10(phone?: string | null): string {
  if (!phone || typeof phone !== 'string') return '';
  const digits = phone.replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-10) : '';
}

export function activeCustomerCacheKey(salonId: string, phone?: string | null): string | null {
  const last10 = extractPhoneLast10(phone);
  if (!salonId || !last10) return null;
  return `queue:active_customer:${salonId}:${last10}`;
}

export function computeActiveCustomerCacheTtl(ticket: QueueTicket, nowMs: number = Date.now()): number {
  if (ticket.doNotExpire) return 86400;
  if (ticket.expiresAt) {
    const expMs = Date.parse(ticket.expiresAt);
    if (!isNaN(expMs)) {
      const remaining = Math.floor((expMs - nowMs) / 1000);
      return Math.max(60, Math.min(86400, remaining));
    }
  }
  return 86400;
}

export async function syncActiveCustomerCache(ticket: QueueTicket): Promise<void> {
  const key = activeCustomerCacheKey(ticket.salonId, ticket.customerPhone);
  if (!key) return;

  if (TERMINAL_QUEUE_STATUSES.includes(ticket.status)) {
    await cacheService.del(key).catch(() => {});
    return;
  }

  const ttl = computeActiveCustomerCacheTtl(ticket);
  await cacheService
    .set(
      key,
      {
        ticketId: ticket.id,
        ticketNumber: ticket.ticketNumber,
        status: ticket.status,
        expiresAt: ticket.expiresAt || null,
        doNotExpire: Boolean(ticket.doNotExpire),
      },
      ttl
    )
    .catch(() => {});
}

function formatSalonDateOnly(val?: string | Date | null): string | null {
  if (!val) return null;
  if (val instanceof Date) return val.toISOString().slice(0, 10);
  const s = String(val).trim();
  return s ? s.slice(0, 10) : null;
}

function mapTicketRow(r: any): QueueTicket {
  return {
    id: r.id,
    salonId: r.salon_id,
    stylistId: r.stylist_id,
    ticketNumber: Number(r.ticket_number),
    customerName: r.customer_name,
    customerPhone: r.customer_phone,
    customerId: r.customer_id || null,
    serviceId: r.service_id,
    serviceName: r.service_name,
    selectedAddOns:
      typeof r.selected_add_ons === 'string'
        ? JSON.parse(r.selected_add_ons || '[]')
        : r.selected_add_ons || [],
    totalPrice: Number(r.total_price),
    totalDurationMinutes: Number(r.total_duration_minutes),
    status: r.status,
    source: r.source,
    routingPreference: r.routing_preference || 'AUTO_FASTEST',
    estimatedWaitMinutes: Number(r.estimated_wait_minutes || 0),
    checkInTime: toIsoStringSafe(r.check_in_time) || new Date().toISOString(),
    summonedTime: toIsoStringSafe(r.summoned_time),
    startedTime: toIsoStringSafe(r.started_time),
    completedTime: toIsoStringSafe(r.completed_time),
    paymentStatus: r.payment_status,
    paymentAmount: r.payment_amount !== null && r.payment_amount !== undefined ? Number(r.payment_amount) : null,
    positionInQueue: 0,
    notes: r.notes || null,
    groomingTags:
      typeof r.grooming_tags === 'string'
        ? JSON.parse(r.grooming_tags || '[]')
        : r.grooming_tags || [],
    couponCode: r.coupon_code || undefined,
    couponDiscount: r.coupon_discount ? Number(r.coupon_discount) : undefined,
    couponId: r.coupon_id || undefined,
    couponDiscountType: r.coupon_discount_type || undefined,
    couponDiscountValue:
      r.coupon_discount_value !== null && r.coupon_discount_value !== undefined
        ? Number(r.coupon_discount_value)
        : undefined,
    couponMaxDiscount:
      r.coupon_max_discount !== null && r.coupon_max_discount !== undefined
        ? Number(r.coupon_max_discount)
        : undefined,
    expiresAt: toIsoStringSafe(r.expires_at),
    expiredAt: toIsoStringSafe(r.expired_at),
    doNotExpire: Boolean(r.do_not_expire),
    doNotExpireBy: r.do_not_expire_by || null,
    doNotExpireAt: toIsoStringSafe(r.do_not_expire_at),
    doNotExpireReason: r.do_not_expire_reason || null,
    carryOverCount: r.carry_over_count !== undefined && r.carry_over_count !== null ? Number(r.carry_over_count) : 0,
    salonDate: formatSalonDateOnly(r.salon_date),
    appointmentId: r.appointment_id || null,
  };
}

function phoneMatchesTicket(ticketPhone: string | null | undefined, rawTarget: string, last10: string): boolean {
  const digits = (ticketPhone || '').replace(/\D/g, '');
  if (!digits) return false;
  if (last10 && digits.length >= 10) {
    return digits.slice(-10) === last10;
  }
  const targetDigits = rawTarget.replace(/\D/g, '');
  if (!targetDigits) return false;
  return digits === targetDigits || digits.endsWith(targetDigits) || targetDigits.endsWith(digits);
}

function isActiveStatus(status: string): boolean {
  return (
    ACTIVE_QUEUE_STATUSES.includes(status as TicketStatus) ||
    status === 'CALLED' ||
    status === 'IN_SERVICE'
  );
}

export const queueRepo = {
  async getNextTicketNumber(salonId: string, salonDate?: string): Promise<number> {
    let dateKey = salonDate;
    if (!dateKey) {
      const salon =
        memoryStore.salons.get(salonId) ||
        (await salonRepo.getSalonById(salonId).catch(() => null));
      const policy = resolveSalonExpiryPolicy(salon);
      dateKey = getEffectiveBusinessDate({
        timezone: policy.timezone,
        closingTime: policy.closingTime,
      });
    }
    const seqKey = `queue:seq:${salonId}:${dateKey}`;

    if (isMySqlConnected) {
      const db = getDb();
      const [rows]: any = await db.query(
        `SELECT COALESCE(MAX(ticket_number), 100) AS max_num
         FROM queue_tickets
         WHERE salon_id = ?
           AND (salon_date = ? OR status IN ('WAITING', 'SUMMONED', 'IN_CHAIR', 'SOFT_BUMPED', 'PAUSED'))`,
        [salonId, dateKey]
      );
      const dbMax = Math.max(100, Number(rows?.[0]?.max_num || 100));
      if (cacheService.isRedisAvailable()) {
        await cacheService.setNx(seqKey, dbMax, 172800);
        const next = await cacheService.incrWithTtl(seqKey, 172800);
        memoryStore.ticketSequence.set(salonId, next);
        return next;
      }
      const base = Math.max(dbMax, memoryStore.ticketSequence.get(salonId) || 100);
      const next = base + 1;
      memoryStore.ticketSequence.set(salonId, next);
      return next;
    }

    const baseMem = memoryStore.ticketSequence.get(salonId) || 100;
    if (cacheService.isRedisAvailable()) {
      await cacheService.setNx(seqKey, baseMem, 172800);
      const next = await cacheService.incrWithTtl(seqKey, 172800);
      memoryStore.ticketSequence.set(salonId, next);
      return next;
    }
    const next = baseMem + 1;
    memoryStore.ticketSequence.set(salonId, next);
    return next;
  },

  async createTicket(ticket: QueueTicket): Promise<QueueTicket> {
    const salon =
      memoryStore.salons.get(ticket.salonId) || (await salonRepo.getSalonById(ticket.salonId));
    const policy = resolveSalonExpiryPolicy(salon);
    const refDate = ticket.checkInTime ? new Date(ticket.checkInTime) : new Date();
    const validRef = isNaN(refDate.getTime()) ? new Date() : refDate;

    const explicitBusinessDate = ticket.salonDate || null;
    if (!ticket.salonDate) {
      ticket.salonDate = getEffectiveBusinessDate({
        timezone: policy.timezone,
        closingTime: policy.closingTime,
        now: validRef,
      });
    }
    if (ticket.expiresAt === undefined) {
      ticket.expiresAt = computeTicketExpiryUtc({
        timezone: policy.timezone,
        closingTime: policy.closingTime,
        now: validRef,
        businessDate: explicitBusinessDate || (validRef.getTime() < Date.now() - 60000 ? ticket.salonDate : null),
        autoExpireEnabled: policy.autoExpireEnabled,
      });
    }
    ticket.doNotExpire = Boolean(ticket.doNotExpire);
    ticket.carryOverCount = ticket.carryOverCount ?? 0;

    if (isMySqlConnected) {
      const db = getDb();
      await db.query(
        `INSERT INTO queue_tickets 
          (id, salon_id, stylist_id, ticket_number, customer_name, customer_phone, customer_id, service_id, service_name, 
           selected_add_ons, total_price, total_duration_minutes, status, source, routing_preference, estimated_wait_minutes, payment_status, check_in_time, notes, grooming_tags, coupon_code, coupon_discount, coupon_id, coupon_discount_type, coupon_discount_value, coupon_max_discount,
           expires_at, expired_at, do_not_expire, do_not_expire_by, do_not_expire_at, do_not_expire_reason, carry_over_count, salon_date, appointment_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, COALESCE(?, NOW()), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          ticket.id,
          ticket.salonId,
          ticket.stylistId || null,
          ticket.ticketNumber,
          ticket.customerName,
          ticket.customerPhone || '',
          ticket.customerId || null,
          ticket.serviceId || 'srv-haircut-01',
          ticket.serviceName || 'Haircut',
          JSON.stringify(ticket.selectedAddOns || []),
          ticket.totalPrice !== undefined ? ticket.totalPrice : 100,
          ticket.totalDurationMinutes || ticket.estimatedWaitMinutes || 20,
          ticket.status || 'WAITING',
          ticket.source || 'QR_SCAN',
          ticket.routingPreference || 'AUTO_FASTEST',
          ticket.estimatedWaitMinutes || 0,
          ticket.paymentStatus || 'PENDING',
          toMySqlDatetime(ticket.checkInTime),
          ticket.notes || null,
          ticket.groomingTags ? JSON.stringify(ticket.groomingTags) : null,
          ticket.couponCode || null,
          ticket.couponDiscount !== undefined ? ticket.couponDiscount : 0,
          ticket.couponId || null,
          ticket.couponDiscountType || null,
          ticket.couponDiscountValue !== undefined ? ticket.couponDiscountValue : null,
          ticket.couponMaxDiscount !== undefined ? ticket.couponMaxDiscount : null,
          toMySqlDatetime(ticket.expiresAt),
          toMySqlDatetime(ticket.expiredAt),
          ticket.doNotExpire ? 1 : 0,
          ticket.doNotExpireBy || null,
          toMySqlDatetime(ticket.doNotExpireAt),
          ticket.doNotExpireReason || null,
          ticket.carryOverCount || 0,
          ticket.salonDate || null,
          ticket.appointmentId || null,
        ]
      );
    }

    memoryStore.tickets.set(ticket.id, ticket);
    await syncActiveCustomerCache(ticket);
    return ticket;
  },

  async findActiveDuplicateTicket(
    salonId: string,
    identity: { customerId?: string | null; customerPhone?: string | null }
  ): Promise<QueueTicket | null> {
    const customerId = identity.customerId?.trim() || '';
    const rawPhone = identity.customerPhone?.trim() || '';
    const last10 = extractPhoneLast10(rawPhone);

    if (!customerId && !last10) {
      return null;
    }

    if (isMySqlConnected) {
      const db = getDb();
      const matchParts: string[] = [];
      const params: any[] = [salonId];

      if (customerId) {
        matchParts.push('customer_id = ?');
        params.push(customerId);
      }
      if (last10) {
        matchParts.push('RIGHT(customer_phone, 10) = ?');
        params.push(last10);
      }

      const [rows]: any = await db.query(
        `SELECT * FROM queue_tickets
         WHERE salon_id = ?
           AND status IN ('WAITING', 'SUMMONED', 'IN_CHAIR', 'SOFT_BUMPED', 'PAUSED', 'CALLED', 'IN_SERVICE')
           AND (${matchParts.join(' OR ')})
         ORDER BY check_in_time DESC
         LIMIT 1`,
        params
      );
      if (Array.isArray(rows) && rows.length > 0) {
        const mapped = mapTicketRow(rows[0]);
        memoryStore.tickets.set(mapped.id, mapped);
        return mapped;
      }
      return null;
    }

    const candidates = Array.from(memoryStore.tickets.values())
      .filter((t) => {
        if (t.salonId !== salonId || !isActiveStatus(t.status)) return false;
        if (customerId && t.customerId && t.customerId === customerId) return true;
        if (last10 && extractPhoneLast10(t.customerPhone) === last10) return true;
        return false;
      })
      .sort((a, b) => new Date(b.checkInTime).getTime() - new Date(a.checkInTime).getTime());

    return candidates[0] || null;
  },

  async getActiveTicketsByCustomer(identity: {
    customerId?: string | null;
    phone?: string | null;
  }): Promise<QueueTicket[]> {
    const customerId = identity.customerId?.trim() || '';
    const last10 = extractPhoneLast10(identity.phone);
    if (!customerId && !last10) return [];

    let tickets: QueueTicket[] = [];
    if (isMySqlConnected) {
      const db = getDb();
      const matchParts: string[] = [];
      const params: any[] = [];
      if (customerId) {
        matchParts.push('customer_id = ?');
        params.push(customerId);
      }
      if (last10) {
        matchParts.push('RIGHT(customer_phone, 10) = ?');
        params.push(last10);
      }
      const [rows]: any = await db.query(
        `SELECT * FROM queue_tickets
         WHERE status IN ('WAITING', 'SUMMONED', 'IN_CHAIR', 'SOFT_BUMPED', 'PAUSED', 'CALLED', 'IN_SERVICE')
           AND (${matchParts.join(' OR ')})
         ORDER BY check_in_time DESC`,
        params
      );
      tickets = (rows || []).map(mapTicketRow);
    } else {
      tickets = Array.from(memoryStore.tickets.values())
        .filter((t) => {
          if (!isActiveStatus(t.status)) return false;
          if (customerId && t.customerId && t.customerId === customerId) return true;
          if (last10 && extractPhoneLast10(t.customerPhone) === last10) return true;
          return false;
        })
        .sort((a, b) => new Date(b.checkInTime).getTime() - new Date(a.checkInTime).getTime());
    }

    return tickets;
  },

  async getActiveTickets(
    salonId: string,
    options?: { skipExpiry?: boolean }
  ): Promise<QueueTicket[]> {
    if (!options?.skipExpiry) {
      try {
        const { queueEngine } = await import('../../engine/queue-engine');
        await queueEngine.expireOverdueTickets(salonId);
      } catch {}
    }

    let tickets: QueueTicket[] = [];
    if (isMySqlConnected) {
      const db = getDb();
      const [rows]: any = await db.query(
        `SELECT * FROM queue_tickets 
         WHERE salon_id = ? AND status IN ('WAITING', 'SUMMONED', 'IN_CHAIR', 'SOFT_BUMPED', 'PAUSED')
         ORDER BY check_in_time ASC`,
        [salonId]
      );
      tickets = rows.map(mapTicketRow);
    } else {
      tickets = Array.from(memoryStore.tickets.values())
        .filter(
          (t) =>
            t.salonId === salonId &&
            ['WAITING', 'SUMMONED', 'IN_CHAIR', 'SOFT_BUMPED', 'PAUSED'].includes(t.status)
        )
        .sort((a, b) => new Date(a.checkInTime).getTime() - new Date(b.checkInTime).getTime());
    }

    // Self-healing guard: ensure any in-chair or summoned ticket with invalid/foreign stylistId is aligned to salon
    if (tickets.length > 0) {
      try {
        const salon = await salonRepo.getSalonById(salonId);
        if (salon?.stylists && salon.stylists.length > 0) {
          const validIds = new Set(salon.stylists.map((s) => s.id));
          for (const t of tickets) {
            if ((t.status === 'IN_CHAIR' || t.status === 'SUMMONED') && (!t.stylistId || !validIds.has(t.stylistId))) {
              const fallbackStylist = salon.stylists.find((s) => s.isActive) || salon.stylists[0];
              t.stylistId = fallbackStylist.id;
              if (isMySqlConnected) {
                getDb()
                  .query('UPDATE queue_tickets SET stylist_id = ? WHERE id = ?', [fallbackStylist.id, t.id])
                  .catch(() => {});
              }
            }
          }
        }
      } catch {}
    }

    return await this.enrichTicketsIntelligence(tickets, salonId);
  },

  async getTicketById(ticketId: string): Promise<QueueTicket | null> {
    let ticket: QueueTicket | null = null;
    if (isMySqlConnected) {
      const db = getDb();
      const [rows]: any = await db.query('SELECT * FROM queue_tickets WHERE id = ? LIMIT 1', [ticketId]);
      if (rows.length === 0) return null;
      ticket = mapTicketRow(rows[0]);
    } else {
      ticket = memoryStore.tickets.get(ticketId) || null;
    }

    if (!ticket) return null;
    const [enriched] = await this.enrichTicketsIntelligence([ticket], ticket.salonId);
    return enriched || ticket;
  },

  async countActiveTickets(salonId: string): Promise<number> {
    if (isMySqlConnected) {
      const db = getDb();
      const [rows]: any = await db.query(
        `SELECT COUNT(*) AS cnt FROM queue_tickets
         WHERE salon_id = ? AND status IN ('WAITING', 'SUMMONED', 'IN_CHAIR', 'SOFT_BUMPED', 'PAUSED')`,
        [salonId]
      );
      return Number(rows?.[0]?.cnt || 0);
    }

    let count = 0;
    for (const t of memoryStore.tickets.values()) {
      if (t.salonId === salonId && ACTIVE_QUEUE_STATUSES.includes(t.status)) {
        count++;
      }
    }
    return count;
  },

  async countActiveTicketsBySalon(): Promise<Map<string, number>> {
    const counts = new Map<string, number>();
    if (isMySqlConnected) {
      const db = getDb();
      const [rows]: any = await db.query(
        `SELECT salon_id, COUNT(*) AS cnt FROM queue_tickets
         WHERE status IN ('WAITING', 'SUMMONED', 'IN_CHAIR', 'SOFT_BUMPED', 'PAUSED')
         GROUP BY salon_id`
      );
      if (Array.isArray(rows)) {
        for (const r of rows) {
          counts.set(r.salon_id, Number(r.cnt || 0));
        }
      }
      return counts;
    }

    for (const t of memoryStore.tickets.values()) {
      if (ACTIVE_QUEUE_STATUSES.includes(t.status)) {
        counts.set(t.salonId, (counts.get(t.salonId) || 0) + 1);
      }
    }
    return counts;
  },

  async enrichTicketsIntelligence(tickets: QueueTicket[], salonId?: string): Promise<QueueTicket[]> {
    if (!tickets || tickets.length === 0) return tickets;

    // Group by effective salonId to guarantee strict tenant isolation even on mixed batches
    const bySalon = new Map<string, QueueTicket[]>();
    for (const ticket of tickets) {
      if (!ticket.customerPhone) {
        ticket.visitCount = 1;
        continue;
      }
      const effectiveSalonId = ticket.salonId || salonId;
      if (!effectiveSalonId) {
        ticket.visitCount = 1;
        ticket.lastVisitedAt = null;
        ticket.lastServiceName = null;
        continue;
      }
      const group = bySalon.get(effectiveSalonId) || [];
      group.push(ticket);
      bySalon.set(effectiveSalonId, group);
    }

    if (bySalon.size === 0) return tickets;

    const enrichGroupInMemory = (groupSalonId: string, groupTickets: QueueTicket[]) => {
      const salonTickets = Array.from(memoryStore.tickets.values()).filter(
        (t) => t.salonId === groupSalonId
      );

      for (const ticket of groupTickets) {
        const phoneDigits = ticket.customerPhone.replace(/[^0-9]/g, '');
        const last10 = phoneDigits.slice(-10);

        const completedForCustomer = salonTickets
          .filter((t) => {
            if (t.status !== 'COMPLETED') return false;
            const td = (t.customerPhone || '').replace(/[^0-9]/g, '');
            return td && (td.endsWith(last10) || last10.endsWith(td));
          })
          .sort(
            (a, b) =>
              new Date(b.completedTime || b.checkInTime).getTime() -
              new Date(a.completedTime || a.checkInTime).getTime()
          );

        ticket.visitCount = completedForCustomer.length + 1;
        if (completedForCustomer.length > 0) {
          ticket.lastVisitedAt = completedForCustomer[0].completedTime || completedForCustomer[0].checkInTime;
          ticket.lastServiceName = completedForCustomer[0].serviceName;
        } else {
          ticket.lastVisitedAt = null;
          ticket.lastServiceName = null;
        }

        if (!ticket.groomingTags || ticket.groomingTags.length === 0) {
          const prevWithTags = salonTickets
            .filter((t) => {
              const td = (t.customerPhone || '').replace(/[^0-9]/g, '');
              return (
                td &&
                (td.endsWith(last10) || last10.endsWith(td)) &&
                t.groomingTags &&
                t.groomingTags.length > 0
              );
            })
            .sort((a, b) => new Date(b.checkInTime).getTime() - new Date(a.checkInTime).getTime());
          if (prevWithTags.length > 0) {
            ticket.groomingTags = prevWithTags[0].groomingTags;
          }
        }
      }
    };

    for (const [groupSalonId, groupTickets] of bySalon.entries()) {
      const phones = Array.from(new Set(groupTickets.map((t) => t.customerPhone).filter(Boolean)));
      if (phones.length === 0) continue;

      if (isMySqlConnected) {
        try {
          const db = getDb();
          const placeholders = phones.map(() => '?').join(', ');
          const [[counts], [lastServices]]: any = await Promise.all([
            db.query(
              `SELECT customer_phone, COUNT(*) AS completed_count, MAX(completed_time) AS last_visited_at
               FROM queue_tickets
               WHERE salon_id = ? AND status = 'COMPLETED' AND customer_phone IN (${placeholders})
               GROUP BY customer_phone`,
              [groupSalonId, ...phones]
            ),
            db.query(
              `SELECT t.customer_phone, t.service_name
               FROM queue_tickets t
               INNER JOIN (
                 SELECT customer_phone, MAX(completed_time) AS max_time
                 FROM queue_tickets
                 WHERE salon_id = ? AND status = 'COMPLETED' AND customer_phone IN (${placeholders})
                 GROUP BY customer_phone
               ) latest ON t.customer_phone = latest.customer_phone AND t.completed_time = latest.max_time
               WHERE t.salon_id = ? AND t.status = 'COMPLETED'`,
              [groupSalonId, ...phones, groupSalonId]
            ),
          ]);

          const countMap = new Map<string, { count: number; lastVisitedAt: string | null }>();
          for (const row of counts) {
            countMap.set(row.customer_phone, {
              count: Number(row.completed_count),
              lastVisitedAt: toIsoStringSafe(row.last_visited_at),
            });
          }

          const serviceMap = new Map<string, string>();
          for (const row of lastServices) {
            if (!serviceMap.has(row.customer_phone)) {
              serviceMap.set(row.customer_phone, row.service_name);
            }
          }

          for (const ticket of groupTickets) {
            const stats = countMap.get(ticket.customerPhone);
            const completedCount = stats?.count || 0;
            ticket.visitCount = completedCount + 1;
            ticket.lastVisitedAt = stats?.lastVisitedAt || null;
            ticket.lastServiceName = serviceMap.get(ticket.customerPhone) || null;
          }
          continue;
        } catch (err) {
          console.warn('[QueueRepo] MySQL enrichTicketsIntelligence warning:', err);
        }
      }

      enrichGroupInMemory(groupSalonId, groupTickets);
    }

    return tickets;
  },

  async getTicketsByCustomer(phone: string, options?: { skipExpiry?: boolean }): Promise<QueueTicket[]> {
    const rawClean = (phone || '').trim().replace(/[^0-9]/g, '');
    if (!rawClean || rawClean.length < 4) {
      return [];
    }
    const last10 = rawClean.slice(-10);

    const loadMatching = async (): Promise<QueueTicket[]> => {
      if (isMySqlConnected) {
        const db = getDb();
        const [rows]: any = await db.query(
          `SELECT * FROM queue_tickets 
           WHERE customer_phone LIKE ? 
           ORDER BY check_in_time DESC`,
          [`%${last10}`]
        );
        return rows.map(mapTicketRow);
      }

      return Array.from(memoryStore.tickets.values())
        .filter((t) => phoneMatchesTicket(t.customerPhone, rawClean, last10.length === 10 ? last10 : ''))
        .sort((a, b) => new Date(b.checkInTime).getTime() - new Date(a.checkInTime).getTime());
    };

    let tickets = await loadMatching();

    if (!options?.skipExpiry && tickets.length > 0) {
      const nowMs = Date.now();
      const salonsToSweep = new Map<string, boolean>();
      for (const t of tickets) {
        if (EXPIRABLE_QUEUE_STATUSES.includes(t.status) && !t.doNotExpire) {
          const isOverdue = Boolean(t.expiresAt && Date.parse(t.expiresAt) <= nowMs);
          salonsToSweep.set(t.salonId, Boolean(salonsToSweep.get(t.salonId)) || isOverdue);
        }
      }
      if (salonsToSweep.size > 0) {
        try {
          const { queueEngine } = await import('../../engine/queue-engine');
          let expiredAny = false;
          for (const [sId, force] of salonsToSweep.entries()) {
            const res = await queueEngine.expireOverdueTickets(sId, { force });
            if (res.expiredCount > 0) expiredAny = true;
          }
          if (expiredAny) {
            tickets = await loadMatching();
          }
        } catch {}
      }
    }

    return tickets;
  },

  async updateTicketStatus(
    ticketId: string,
    status: TicketStatus,
    metadata?: {
      stylistId?: string;
      summonedTime?: string;
      startedTime?: string;
      completedTime?: string;
      expiredAt?: string;
      paymentStatus?: 'PENDING' | 'CASH_PAID' | 'ONLINE_PAID';
      paymentAmount?: number;
      couponCode?: string | null;
      couponDiscount?: number;
      couponId?: string | null;
    }
  ): Promise<QueueTicket | null> {
    const ticket = await this.getTicketById(ticketId);
    if (!ticket) return null;
    const oldStatus = ticket.status;

    if (isMySqlConnected) {
      const db = getDb();
      await db.query(
        `UPDATE queue_tickets 
         SET status = ?, stylist_id = COALESCE(?, stylist_id), 
             summoned_time = COALESCE(?, summoned_time),
             started_time = COALESCE(?, started_time),
             completed_time = COALESCE(?, completed_time),
             expired_at = COALESCE(?, expired_at),
             payment_status = COALESCE(?, payment_status),
             payment_amount = COALESCE(?, payment_amount),
             coupon_code = COALESCE(?, coupon_code),
             coupon_discount = COALESCE(?, coupon_discount),
             coupon_id = COALESCE(?, coupon_id)
         WHERE id = ?`,
        [
          status,
          metadata?.stylistId || null,
          toMySqlDatetime(metadata?.summonedTime),
          toMySqlDatetime(metadata?.startedTime),
          toMySqlDatetime(metadata?.completedTime),
          toMySqlDatetime(metadata?.expiredAt),
          metadata?.paymentStatus || null,
          metadata?.paymentAmount !== undefined ? metadata.paymentAmount : null,
          metadata?.couponCode !== undefined ? metadata.couponCode : null,
          metadata?.couponDiscount !== undefined ? metadata.couponDiscount : null,
          metadata?.couponId !== undefined ? metadata.couponId : null,
          ticketId,
        ]
      );
    }

    ticket.status = status;
    if (metadata?.stylistId !== undefined) ticket.stylistId = metadata.stylistId;
    if (metadata?.summonedTime) ticket.summonedTime = metadata.summonedTime;
    if (metadata?.startedTime) ticket.startedTime = metadata.startedTime;
    if (metadata?.completedTime) ticket.completedTime = metadata.completedTime;
    if (metadata?.expiredAt) ticket.expiredAt = metadata.expiredAt;
    if (metadata?.paymentStatus) ticket.paymentStatus = metadata.paymentStatus;
    if (metadata?.paymentAmount !== undefined) ticket.paymentAmount = metadata.paymentAmount;
    if (metadata?.couponCode !== undefined) ticket.couponCode = metadata.couponCode;
    if (metadata?.couponDiscount !== undefined) ticket.couponDiscount = metadata.couponDiscount;
    if (metadata?.couponId !== undefined) ticket.couponId = metadata.couponId;

    if (oldStatus !== 'COMPLETED' && status === 'COMPLETED' && ticket.salonId) {
      const { partnerRepo } = await import('./partner.repo');
      await partnerRepo.incrementSalonTicketCount(ticket.salonId, ticketId).catch(() => {});
    }

    memoryStore.tickets.set(ticketId, ticket);
    await syncActiveCustomerCache(ticket);
    return ticket;
  },

  async updateTicketDoNotExpire(
    ticketId: string,
    params: {
      doNotExpire: boolean;
      doNotExpireBy?: string | null;
      doNotExpireAt?: string | null;
      doNotExpireReason?: string | null;
      expiresAt?: string | null;
      salonDate?: string | null;
    }
  ): Promise<QueueTicket | null> {
    const ticket = await this.getTicketById(ticketId);
    if (!ticket) return null;

    const shouldUpdateExpiresAt = params.expiresAt !== undefined;
    const nextExpiresAtSql = shouldUpdateExpiresAt ? toMySqlDatetime(params.expiresAt) : undefined;

    if (isMySqlConnected) {
      const db = getDb();
      await db.query(
        `UPDATE queue_tickets
         SET do_not_expire = ?,
             do_not_expire_by = ?,
             do_not_expire_at = ?,
             do_not_expire_reason = ?,
             ${shouldUpdateExpiresAt ? 'expires_at = ?,' : ''}
             salon_date = COALESCE(?, salon_date)
         WHERE id = ?`,
        shouldUpdateExpiresAt
          ? [
              params.doNotExpire ? 1 : 0,
              params.doNotExpireBy || null,
              toMySqlDatetime(params.doNotExpireAt),
              params.doNotExpireReason || null,
              nextExpiresAtSql,
              params.salonDate || null,
              ticketId,
            ]
          : [
              params.doNotExpire ? 1 : 0,
              params.doNotExpireBy || null,
              toMySqlDatetime(params.doNotExpireAt),
              params.doNotExpireReason || null,
              params.salonDate || null,
              ticketId,
            ]
      );
    }

    ticket.doNotExpire = params.doNotExpire;
    ticket.doNotExpireBy = params.doNotExpireBy || null;
    ticket.doNotExpireAt = params.doNotExpireAt || null;
    ticket.doNotExpireReason = params.doNotExpireReason || null;
    if (shouldUpdateExpiresAt) {
      ticket.expiresAt = params.expiresAt ?? null;
    }
    if (params.salonDate !== undefined && params.salonDate !== null) {
      ticket.salonDate = params.salonDate;
    }

    memoryStore.tickets.set(ticketId, ticket);
    await syncActiveCustomerCache(ticket);
    return ticket;
  },

  async syncSalonTicketsExpiry(
    salonId: string,
    computeForTicket: (ticket: QueueTicket) => { expiresAt: string | null; salonDate: string }
  ): Promise<{ updatedCount: number; updatedTickets: QueueTicket[] }> {
    const updatedTickets: QueueTicket[] = [];

    if (isMySqlConnected) {
      const db = getDb();
      const [rows]: any = await db.query(
        `SELECT * FROM queue_tickets
         WHERE salon_id = ?
           AND status IN ('WAITING', 'SUMMONED', 'SOFT_BUMPED', 'PAUSED')
           AND do_not_expire = FALSE
           AND (appointment_id IS NULL OR appointment_id = '')`,
        [salonId]
      );
      if (Array.isArray(rows) && rows.length > 0) {
        for (const row of rows) {
          const mapped = mapTicketRow(row);
          const { expiresAt, salonDate } = computeForTicket(mapped);
          await db.query(
            `UPDATE queue_tickets SET expires_at = ?, salon_date = ? WHERE id = ?`,
            [toMySqlDatetime(expiresAt), salonDate, mapped.id]
          );
          mapped.expiresAt = expiresAt;
          mapped.salonDate = salonDate;
          memoryStore.tickets.set(mapped.id, mapped);
          updatedTickets.push(mapped);
          await syncActiveCustomerCache(mapped);
        }
      }
      return { updatedCount: updatedTickets.length, updatedTickets };
    }

    for (const ticket of memoryStore.tickets.values()) {
      if (ticket.salonId !== salonId) continue;
      if (!EXPIRABLE_QUEUE_STATUSES.includes(ticket.status)) continue;
      if (ticket.doNotExpire || ticket.appointmentId) continue;

      const { expiresAt, salonDate } = computeForTicket(ticket);
      ticket.expiresAt = expiresAt;
      ticket.salonDate = salonDate;
      memoryStore.tickets.set(ticket.id, ticket);
      updatedTickets.push(ticket);
      await syncActiveCustomerCache(ticket);
    }

    return { updatedCount: updatedTickets.length, updatedTickets };
  },

  async expireOverdueTicketsInStore(params?: {
    salonId?: string;
    now?: Date;
  }): Promise<{ expiredTickets: QueueTicket[]; affectedSalonIds: string[] }> {
    const now = params?.now || new Date();
    const nowIso = now.toISOString();
    const nowSql = toMySqlDatetime(now);
    const expiredTickets: QueueTicket[] = [];
    const affectedSalonIds = new Set<string>();
    const platformDefaultAutoExpire = resolveSalonExpiryPolicy(null).autoExpireEnabled;

    if (isMySqlConnected) {
      const db = getDb();
      const expiryComparison = params?.now ? `qt.expires_at <= ?` : `qt.expires_at <= UTC_TIMESTAMP()`;
      let selectSql = `
        SELECT qt.*
        FROM queue_tickets qt
        LEFT JOIN salons s ON s.id = qt.salon_id
        WHERE qt.status IN ('WAITING', 'SUMMONED', 'SOFT_BUMPED', 'PAUSED')
          AND qt.do_not_expire = FALSE
          AND qt.expires_at IS NOT NULL
          AND ${expiryComparison}
          AND CASE
            WHEN COALESCE(s.expiry_override_enabled, FALSE) = TRUE THEN COALESCE(s.auto_expire_enabled, TRUE)
            ELSE ?
          END = TRUE
      `;
      const queryParams: any[] = params?.now
        ? [nowSql, platformDefaultAutoExpire ? 1 : 0]
        : [platformDefaultAutoExpire ? 1 : 0];
      if (params?.salonId) {
        selectSql += ` AND qt.salon_id = ?`;
        queryParams.push(params.salonId);
      }

      const [candidates]: any = await db.query(selectSql, queryParams);
      if (Array.isArray(candidates) && candidates.length > 0) {
        const ids = candidates.map((r: any) => r.id);
        const placeholders = ids.map(() => '?').join(', ');
        const [updateRes]: any = await db.query(
          `UPDATE queue_tickets
           SET status = 'EXPIRED', expired_at = ?
           WHERE id IN (${placeholders})
             AND status IN ('WAITING', 'SUMMONED', 'SOFT_BUMPED', 'PAUSED')
             AND do_not_expire = FALSE`,
          [nowSql, ...ids]
        );
        if ((updateRes?.affectedRows || 0) > 0) {
          for (const row of candidates) {
            const mapped = mapTicketRow(row);
            mapped.status = 'EXPIRED';
            mapped.expiredAt = nowIso;
            memoryStore.tickets.set(mapped.id, mapped);
            expiredTickets.push(mapped);
            affectedSalonIds.add(mapped.salonId);
            await syncActiveCustomerCache(mapped);
          }
        }
      }
      return { expiredTickets, affectedSalonIds: Array.from(affectedSalonIds) };
    }

    const nowMs = now.getTime();
    for (const ticket of memoryStore.tickets.values()) {
      if (params?.salonId && ticket.salonId !== params.salonId) continue;
      if (!EXPIRABLE_QUEUE_STATUSES.includes(ticket.status)) continue;
      if (ticket.doNotExpire) continue;
      if (!ticket.expiresAt) continue;
      const expMs = Date.parse(ticket.expiresAt);
      if (isNaN(expMs) || expMs > nowMs) continue;

      const salon = memoryStore.salons.get(ticket.salonId);
      const policy = resolveSalonExpiryPolicy(salon);
      if (!policy.autoExpireEnabled) continue;

      ticket.status = 'EXPIRED';
      ticket.expiredAt = nowIso;
      memoryStore.tickets.set(ticket.id, ticket);
      expiredTickets.push(ticket);
      affectedSalonIds.add(ticket.salonId);
      await syncActiveCustomerCache(ticket);
    }

    return { expiredTickets, affectedSalonIds: Array.from(affectedSalonIds) };
  },

  async resetMidnightQueueInStore(params: {
    salonId?: string;
    cutoffDate: Date;
    currentIstDate: string;
    salonEffectiveDates?: Map<string, string>;
    now?: Date;
    useUtcTimestamp?: boolean;
  }): Promise<{
    expiredTickets: QueueTicket[];
    carriedOverCount: number;
    affectedSalonIds: string[];
  }> {
    const now = params.now || new Date();
    const nowIso = now.toISOString();
    const nowSql = toMySqlDatetime(now);
    const cutoffSql = toMySqlDatetime(params.cutoffDate);
    const expiredTickets: QueueTicket[] = [];
    const affectedSalonIds = new Set<string>();
    let carriedOverCount = 0;
    const platformDefaultPolicy = resolveSalonExpiryPolicy(null);

    if (isMySqlConnected) {
      const db = getDb();
      const expiryComparison = params.useUtcTimestamp ? `qt.expires_at <= UTC_TIMESTAMP()` : `qt.expires_at <= ?`;
      let expireSelectSql = `
        SELECT qt.*
        FROM queue_tickets qt
        LEFT JOIN salons s ON s.id = qt.salon_id
        WHERE qt.status IN ('WAITING', 'SUMMONED', 'SOFT_BUMPED', 'PAUSED')
          AND qt.do_not_expire = FALSE
          AND CASE
            WHEN COALESCE(s.expiry_override_enabled, FALSE) = TRUE THEN COALESCE(s.auto_expire_enabled, TRUE)
            ELSE ?
          END = TRUE
          AND (
            (qt.expires_at IS NOT NULL AND ${expiryComparison})
            OR (qt.expires_at IS NULL AND qt.check_in_time <= ?)
          )
      `;
      const expireParams: any[] = params.useUtcTimestamp
        ? [platformDefaultPolicy.autoExpireEnabled ? 1 : 0, cutoffSql]
        : [platformDefaultPolicy.autoExpireEnabled ? 1 : 0, nowSql, cutoffSql];
      if (params.salonId) {
        expireSelectSql += ` AND qt.salon_id = ?`;
        expireParams.push(params.salonId);
      }

      const [expireRows]: any = await db.query(expireSelectSql, expireParams);
      if (Array.isArray(expireRows) && expireRows.length > 0) {
        const ids = expireRows.map((r: any) => r.id);
        const placeholders = ids.map(() => '?').join(', ');
        const [updateRes]: any = await db.query(
          `UPDATE queue_tickets
           SET status = 'EXPIRED', expired_at = ?
           WHERE id IN (${placeholders})
             AND status IN ('WAITING', 'SUMMONED', 'SOFT_BUMPED', 'PAUSED')
             AND do_not_expire = FALSE`,
          [nowSql, ...ids]
        );
        if ((updateRes?.affectedRows || 0) > 0) {
          for (const row of expireRows) {
            const mapped = mapTicketRow(row);
            mapped.status = 'EXPIRED';
            mapped.expiredAt = nowIso;
            memoryStore.tickets.set(mapped.id, mapped);
            expiredTickets.push(mapped);
            affectedSalonIds.add(mapped.salonId);
            await syncActiveCustomerCache(mapped);
          }
        }
      }

      let carrySelectSql = `
        SELECT * FROM queue_tickets
        WHERE status IN ('WAITING', 'SUMMONED', 'IN_CHAIR', 'SOFT_BUMPED', 'PAUSED')
          AND do_not_expire = TRUE
      `;
      const carryParams: any[] = [];
      if (params.salonId) {
        carrySelectSql += ` AND salon_id = ?`;
        carryParams.push(params.salonId);
      }
      const [carryRows]: any = await db.query(carrySelectSql, carryParams);
      if (Array.isArray(carryRows) && carryRows.length > 0) {
        for (const row of carryRows) {
          const mapped = mapTicketRow(row);
          const targetDate = params.salonEffectiveDates?.get(mapped.salonId) || params.currentIstDate;
          if (mapped.salonDate === targetDate) continue;
          if (mapped.salonDate && mapped.salonDate > targetDate) continue;

          const [carryRes]: any = await db.query(
            `UPDATE queue_tickets
             SET carry_over_count = carry_over_count + 1,
                 salon_date = ?
             WHERE id = ?
               AND do_not_expire = TRUE
               AND (salon_date IS NULL OR salon_date < ?)`,
            [targetDate, mapped.id, targetDate]
          );
          if ((carryRes?.affectedRows || 0) > 0) {
            carriedOverCount++;
            mapped.carryOverCount = (mapped.carryOverCount || 0) + 1;
            mapped.salonDate = targetDate;
            memoryStore.tickets.set(mapped.id, mapped);
            affectedSalonIds.add(mapped.salonId);
            await syncActiveCustomerCache(mapped);
          }
        }
      }

      return {
        expiredTickets,
        carriedOverCount,
        affectedSalonIds: Array.from(affectedSalonIds),
      };
    }

    const nowMs = now.getTime();
    const cutoffMs = params.cutoffDate.getTime();

    for (const ticket of memoryStore.tickets.values()) {
      if (params.salonId && ticket.salonId !== params.salonId) continue;

      const salon = memoryStore.salons.get(ticket.salonId);
      const policy = resolveSalonExpiryPolicy(salon);
      const targetEffectiveDate =
        params.salonEffectiveDates?.get(ticket.salonId) ||
        getEffectiveBusinessDate({ timezone: policy.timezone, closingTime: policy.closingTime, now });

      if (ticket.doNotExpire && isActiveStatus(ticket.status)) {
        if (ticket.salonDate !== targetEffectiveDate && (!ticket.salonDate || ticket.salonDate < targetEffectiveDate)) {
          ticket.carryOverCount = (ticket.carryOverCount || 0) + 1;
          ticket.salonDate = targetEffectiveDate;
          memoryStore.tickets.set(ticket.id, ticket);
          carriedOverCount++;
          affectedSalonIds.add(ticket.salonId);
          await syncActiveCustomerCache(ticket);
        }
        continue;
      }

      if (!EXPIRABLE_QUEUE_STATUSES.includes(ticket.status) || ticket.doNotExpire) {
        continue;
      }

      if (!policy.autoExpireEnabled) continue;

      const expMs = ticket.expiresAt ? Date.parse(ticket.expiresAt) : NaN;
      const checkInMs = ticket.checkInTime ? Date.parse(ticket.checkInTime) : NaN;
      const shouldExpire = !isNaN(expMs) ? expMs <= nowMs : (!isNaN(checkInMs) && checkInMs <= cutoffMs);

      if (shouldExpire) {
        ticket.status = 'EXPIRED';
        ticket.expiredAt = nowIso;
        memoryStore.tickets.set(ticket.id, ticket);
        expiredTickets.push(ticket);
        affectedSalonIds.add(ticket.salonId);
        await syncActiveCustomerCache(ticket);
      }
    }

    return {
      expiredTickets,
      carriedOverCount,
      affectedSalonIds: Array.from(affectedSalonIds),
    };
  },

  async updateTicketStylist(ticketId: string, stylistId: string | null): Promise<QueueTicket | null> {
    const ticket = await this.getTicketById(ticketId);
    if (!ticket) return null;

    if (isMySqlConnected) {
      const db = getDb();
      await db.query(
        'UPDATE queue_tickets SET stylist_id = ? WHERE id = ?',
        [stylistId || null, ticketId]
      );
    }

    ticket.stylistId = stylistId;
    memoryStore.tickets.set(ticketId, ticket);
    return ticket;
  },

  async updateTicketServices(
    ticketId: string,
    params: {
      serviceId?: string;
      serviceName?: string;
      selectedAddOns: Array<{ id: string; name: string; price: number; durationMinutes: number }>;
      totalPrice: number;
      totalDurationMinutes: number;
      couponDiscount?: number;
      couponDiscountType?: any;
      couponDiscountValue?: number | null;
      couponMaxDiscount?: number | null;
    }
  ): Promise<QueueTicket | null> {
    const ticket = await this.getTicketById(ticketId);
    if (!ticket) return null;

    if (isMySqlConnected) {
      const db = getDb();
      await db.query(
        `UPDATE queue_tickets 
         SET service_id = COALESCE(?, service_id),
             service_name = COALESCE(?, service_name),
             selected_add_ons = ?,
             total_price = ?,
             total_duration_minutes = ?,
             coupon_discount = COALESCE(?, coupon_discount),
             coupon_discount_type = COALESCE(?, coupon_discount_type),
             coupon_discount_value = COALESCE(?, coupon_discount_value),
             coupon_max_discount = COALESCE(?, coupon_max_discount)
         WHERE id = ?`,
        [
          params.serviceId || null,
          params.serviceName || null,
          JSON.stringify(params.selectedAddOns),
          params.totalPrice,
          params.totalDurationMinutes,
          params.couponDiscount !== undefined ? params.couponDiscount : null,
          params.couponDiscountType !== undefined ? params.couponDiscountType : null,
          params.couponDiscountValue !== undefined ? params.couponDiscountValue : null,
          params.couponMaxDiscount !== undefined ? params.couponMaxDiscount : null,
          ticketId,
        ]
      );
    }

    if (params.serviceId) ticket.serviceId = params.serviceId;
    if (params.serviceName) ticket.serviceName = params.serviceName;
    ticket.selectedAddOns = params.selectedAddOns;
    ticket.totalPrice = params.totalPrice;
    ticket.totalDurationMinutes = params.totalDurationMinutes;
    if (params.couponDiscount !== undefined) ticket.couponDiscount = params.couponDiscount;
    if (params.couponDiscountType !== undefined) ticket.couponDiscountType = params.couponDiscountType;
    if (params.couponDiscountValue !== undefined) ticket.couponDiscountValue = params.couponDiscountValue;
    if (params.couponMaxDiscount !== undefined) ticket.couponMaxDiscount = params.couponMaxDiscount;

    memoryStore.tickets.set(ticketId, ticket);
    return ticket;
  },

  async updateTicketNotes(
    ticketId: string,
    params: {
      notes?: string | null;
      groomingTags?: string[];
    }
  ): Promise<QueueTicket | null> {
    const ticket = await this.getTicketById(ticketId);
    if (!ticket) return null;

    if (isMySqlConnected) {
      const db = getDb();
      await db.query(
        `UPDATE queue_tickets 
         SET notes = ?,
             grooming_tags = ?
         WHERE id = ?`,
        [
          params.notes !== undefined ? params.notes : (ticket.notes || null),
          params.groomingTags !== undefined ? JSON.stringify(params.groomingTags) : JSON.stringify(ticket.groomingTags || []),
          ticketId,
        ]
      );
    }

    if (params.notes !== undefined) ticket.notes = params.notes;
    if (params.groomingTags !== undefined) ticket.groomingTags = params.groomingTags;

    memoryStore.tickets.set(ticketId, ticket);
    return ticket;
  },

  async updateTicketWaitTime(ticketId: string, estimatedMinutes: number): Promise<void> {
    if (isMySqlConnected) {
      const db = getDb();
      await db.query(
        'UPDATE queue_tickets SET estimated_wait_minutes = ? WHERE id = ?',
        [estimatedMinutes, ticketId]
      );
    }
    const ticket = memoryStore.tickets.get(ticketId);
    if (ticket) {
      ticket.estimatedWaitMinutes = estimatedMinutes;
    }
  },

  async updateTicketWaitTimesBatch(
    updates: Array<{ id: string; estimatedWaitMinutes: number }>
  ): Promise<void> {
    if (updates.length === 0) return;

    if (isMySqlConnected) {
      const db = getDb();
      const cases = updates.map(() => 'WHEN ? THEN ?').join(' ');
      const placeholders = updates.map(() => '?').join(', ');
      const params: any[] = [];
      for (const u of updates) {
        params.push(u.id, u.estimatedWaitMinutes);
      }
      for (const u of updates) {
        params.push(u.id);
      }

      await db.query(
        `UPDATE queue_tickets 
         SET estimated_wait_minutes = CASE id ${cases} END
         WHERE id IN (${placeholders})`,
        params
      );
    }

    for (const u of updates) {
      const mem = memoryStore.tickets.get(u.id);
      if (mem) {
        mem.estimatedWaitMinutes = u.estimatedWaitMinutes;
      }
    }
  },
};
