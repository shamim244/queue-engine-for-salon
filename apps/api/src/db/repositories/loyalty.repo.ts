import { isMySqlConnected, getDb } from '../mysql';
import type { LoyaltyCard, LoyaltyVoucher, CustomerGroomingProfile } from '../../engine/types';
import { memoryStore, toMySqlDatetime } from './store';
import { parseAndValidateMobile } from '../../security/phone-validator';

function normalizePhone(phone?: string | null): string {
  if (!phone || typeof phone !== 'string') return '';
  const cleaned = phone.trim().replace(/[^0-9]/g, '');
  return cleaned.slice(-10);
}

export function canonicalizeLoyaltyPhone(phone?: string | null): string {
  const res = parseAndValidateMobile(phone, '+91');
  return res.isValid ? res.normalizedPhone : '';
}

function mergeMemoryGroomingProfiles(e164: string, last10: string): CustomerGroomingProfile | null {
  let canonical: CustomerGroomingProfile | null = memoryStore.customerProfiles.get(e164) || null;
  const legacyKeys: string[] = [];

  for (const [key, profile] of memoryStore.customerProfiles.entries()) {
    if (key === e164) continue;
    const keyCanonical = canonicalizeLoyaltyPhone(key);
    const profileCanonical = canonicalizeLoyaltyPhone(profile.phone);
    if (keyCanonical === e164 || profileCanonical === e164 || normalizePhone(key) === last10) {
      legacyKeys.push(key);
      if (!canonical) {
        canonical = { ...profile, phone: e164 };
      } else {
        canonical = {
          id: canonical.id || profile.id,
          name:
            canonical.name && canonical.name !== 'Valued Customer' && canonical.name !== 'Valued Client'
              ? canonical.name
              : profile.name || canonical.name,
          phone: e164,
          groomingSpecs: canonical.groomingSpecs || profile.groomingSpecs || null,
          preferredBarberId: canonical.preferredBarberId || profile.preferredBarberId || null,
          preferredBarberName: canonical.preferredBarberName || profile.preferredBarberName || null,
          notes: canonical.notes || profile.notes || null,
        };
      }
    }
  }

  for (const key of legacyKeys) {
    memoryStore.customerProfiles.delete(key);
  }

  if (canonical) {
    canonical = { ...canonical, phone: e164 };
    memoryStore.customerProfiles.set(e164, canonical);
  }

  return canonical;
}

function mapRowToCard(r: any): LoyaltyCard {
  return {
    id: r.id,
    salonId: r.salon_id,
    customerPhone: r.customer_phone,
    customerName: r.customer_name || null,
    currentStamps: Number(r.current_stamps || 0),
    totalLifetimeStamps: Number(r.total_lifetime_stamps || 0),
    completedMilestones: Number(r.completed_milestones || 0),
    lastStampAwardedAt: r.last_stamp_awarded_at || null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

function mapRowToVoucher(r: any): LoyaltyVoucher {
  return {
    id: r.id,
    voucherCode: r.voucher_code,
    salonId: r.salon_id,
    customerPhone: r.customer_phone,
    rewardServiceId: r.reward_service_id,
    rewardServiceName: r.reward_service_name,
    rewardServicePrice: Number(r.reward_service_price || 0),
    status: r.status,
    unlockedAt: r.unlocked_at,
    expiresAt: r.expires_at || null,
    redeemedAt: r.redeemed_at || null,
    redeemedTicketId: r.redeemed_ticket_id || null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export const loyaltyRepo = {
  async getCard(salonId: string, customerPhone: string): Promise<LoyaltyCard | null> {
    const cleanPhone = normalizePhone(customerPhone);
    if (!cleanPhone || !salonId) return null;

    if (isMySqlConnected) {
      try {
        const db = getDb();
        const [rows] = await db.query<any[]>(
          `SELECT * FROM loyalty_cards 
           WHERE salon_id = ? AND customer_phone = ? 
           LIMIT 1`,
          [salonId, cleanPhone]
        );
        if (rows && rows.length > 0) {
          const card = mapRowToCard(rows[0]);
          memoryStore.loyaltyCards.set(`${salonId}:${cleanPhone}`, card);
          return card;
        }
        return null;
      } catch (err: any) {
        console.warn(`[loyaltyRepo.getCard] MySQL error: ${err.message}`);
      }
    }

    return memoryStore.loyaltyCards.get(`${salonId}:${cleanPhone}`) || null;
  },

  async getCardsByPhone(customerPhone: string): Promise<LoyaltyCard[]> {
    const cleanPhone = normalizePhone(customerPhone);
    if (!cleanPhone) return [];

    if (isMySqlConnected) {
      try {
        const db = getDb();
        const [rows] = await db.query<any[]>(
          `SELECT * FROM loyalty_cards 
           WHERE customer_phone = ?
           ORDER BY updated_at DESC`,
          [cleanPhone]
        );
        if (rows) {
          const cards = rows.map(mapRowToCard);
          for (const c of cards) {
            memoryStore.loyaltyCards.set(`${c.salonId}:${cleanPhone}`, c);
          }
          return cards;
        }
      } catch (err: any) {
        console.warn(`[loyaltyRepo.getCardsByPhone] MySQL error: ${err.message}`);
      }
    }

    const cards: LoyaltyCard[] = [];
    for (const card of memoryStore.loyaltyCards.values()) {
      if (normalizePhone(card.customerPhone) === cleanPhone) {
        cards.push(card);
      }
    }
    cards.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
    return cards;
  },

  async upsertCard(card: LoyaltyCard): Promise<LoyaltyCard> {
    const cleanPhone = normalizePhone(card.customerPhone);
    card.customerPhone = cleanPhone;
    const now = new Date();
    card.updatedAt = now;

    if (isMySqlConnected) {
      try {
        const db = getDb();
        await db.query(
          `INSERT INTO loyalty_cards (
            id, salon_id, customer_phone, customer_name, current_stamps,
            total_lifetime_stamps, completed_milestones, last_stamp_awarded_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
          ON DUPLICATE KEY UPDATE
            customer_name = VALUES(customer_name),
            current_stamps = VALUES(current_stamps),
            total_lifetime_stamps = VALUES(total_lifetime_stamps),
            completed_milestones = VALUES(completed_milestones),
            last_stamp_awarded_at = VALUES(last_stamp_awarded_at),
            updated_at = NOW()`,
          [
            card.id,
            card.salonId,
            cleanPhone,
            card.customerName || null,
            card.currentStamps,
            card.totalLifetimeStamps,
            card.completedMilestones,
            card.lastStampAwardedAt ? toMySqlDatetime(new Date(card.lastStampAwardedAt)) : null,
          ]
        );
      } catch (err: any) {
        console.warn(`[loyaltyRepo.upsertCard] MySQL error: ${err.message}`);
      }
    }

    memoryStore.loyaltyCards.set(`${card.salonId}:${cleanPhone}`, card);
    return card;
  },

  async createVoucher(voucher: LoyaltyVoucher): Promise<LoyaltyVoucher> {
    const cleanPhone = normalizePhone(voucher.customerPhone);
    voucher.customerPhone = cleanPhone;

    if (isMySqlConnected) {
      try {
        const db = getDb();
        await db.query(
          `INSERT INTO loyalty_vouchers (
            id, voucher_code, salon_id, customer_phone, reward_service_id,
            reward_service_name, reward_service_price, status, unlocked_at, expires_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            voucher.id,
            voucher.voucherCode,
            voucher.salonId,
            cleanPhone,
            voucher.rewardServiceId,
            voucher.rewardServiceName,
            voucher.rewardServicePrice,
            voucher.status,
            toMySqlDatetime(new Date(voucher.unlockedAt)),
            voucher.expiresAt ? toMySqlDatetime(new Date(voucher.expiresAt)) : null,
          ]
        );
      } catch (err: any) {
        console.warn(`[loyaltyRepo.createVoucher] MySQL error: ${err.message}`);
      }
    }

    memoryStore.loyaltyVouchers.set(voucher.id, voucher);
    return voucher;
  },

  async getVouchersByPhone(customerPhone: string, salonId?: string): Promise<LoyaltyVoucher[]> {
    const cleanPhone = normalizePhone(customerPhone);
    if (!cleanPhone) return [];

    if (isMySqlConnected) {
      try {
        const db = getDb();
        let query = `
          SELECT * FROM loyalty_vouchers 
          WHERE customer_phone = ?
        `;
        const params: any[] = [cleanPhone];
        if (salonId) {
          query += ' AND salon_id = ?';
          params.push(salonId);
        }
        query += ' ORDER BY unlocked_at DESC';

        const [rows] = await db.query<any[]>(query, params);
        if (rows) {
          const vouchers = rows.map(mapRowToVoucher);
          for (const v of vouchers) {
            memoryStore.loyaltyVouchers.set(v.id, v);
          }
          return vouchers;
        }
      } catch (err: any) {
        console.warn(`[loyaltyRepo.getVouchersByPhone] MySQL error: ${err.message}`);
      }
    }

    const result: LoyaltyVoucher[] = [];
    for (const v of memoryStore.loyaltyVouchers.values()) {
      if (normalizePhone(v.customerPhone) === cleanPhone) {
        if (!salonId || v.salonId === salonId) {
          result.push(v);
        }
      }
    }
    result.sort((a, b) => new Date(b.unlockedAt).getTime() - new Date(a.unlockedAt).getTime());
    return result;
  },

  async getVoucherByCode(voucherCode: string, salonId?: string): Promise<LoyaltyVoucher | null> {
    const cleanCode = voucherCode.trim().toUpperCase();

    if (isMySqlConnected) {
      try {
        const db = getDb();
        let query = 'SELECT * FROM loyalty_vouchers WHERE voucher_code = ?';
        const params: any[] = [cleanCode];
        if (salonId) {
          query += ' AND salon_id = ?';
          params.push(salonId);
        }
        query += ' LIMIT 1';

        const [rows] = await db.query<any[]>(query, params);
        if (rows && rows.length > 0) {
          const v = mapRowToVoucher(rows[0]);
          memoryStore.loyaltyVouchers.set(v.id, v);
          return v;
        }
        return null;
      } catch (err: any) {
        console.warn(`[loyaltyRepo.getVoucherByCode] MySQL error: ${err.message}`);
      }
    }

    for (const v of memoryStore.loyaltyVouchers.values()) {
      if (v.voucherCode.toUpperCase() === cleanCode) {
        if (!salonId || v.salonId === salonId) {
          return v;
        }
      }
    }
    return null;
  },

  async redeemVoucher(voucherCode: string, salonId: string, ticketId: string): Promise<LoyaltyVoucher | null> {
    const cleanCode = voucherCode.trim().toUpperCase();
    const now = new Date();

    if (isMySqlConnected) {
      try {
        const db = getDb();
        const [result]: any = await db.query(
          `UPDATE loyalty_vouchers 
           SET status = 'REDEEMED', redeemed_at = ?, redeemed_ticket_id = ? 
           WHERE voucher_code = ? AND salon_id = ? AND status = 'ACTIVE'`,
          [toMySqlDatetime(now), ticketId, cleanCode, salonId]
        );

        if (result && result.affectedRows > 0) {
          const [rows] = await db.query<any[]>(
            'SELECT * FROM loyalty_vouchers WHERE voucher_code = ? LIMIT 1',
            [cleanCode]
          );
          if (rows && rows.length > 0) {
            const updated = mapRowToVoucher(rows[0]);
            memoryStore.loyaltyVouchers.set(updated.id, updated);
            return updated;
          }
        }
        return null;
      } catch (err: any) {
        console.warn(`[loyaltyRepo.redeemVoucher] MySQL error: ${err.message}`);
      }
    }

    for (const v of memoryStore.loyaltyVouchers.values()) {
      if (v.voucherCode.toUpperCase() === cleanCode && v.salonId === salonId && v.status === 'ACTIVE') {
        v.status = 'REDEEMED';
        v.redeemedAt = now;
        v.redeemedTicketId = ticketId;
        v.updatedAt = now;
        return v;
      }
    }
    return null;
  },

  async getCustomerGroomingProfile(phone: string): Promise<CustomerGroomingProfile | null> {
    const e164 = canonicalizeLoyaltyPhone(phone);
    if (!e164) return null;
    const last10 = normalizePhone(e164);

    if (isMySqlConnected) {
      try {
        const db = getDb();
        const [rows] = await db.query<any[]>(
          `SELECT id, name, phone, password_hash, grooming_specs, preferred_barber_id, preferred_barber_name, notes
           FROM customers
           WHERE phone IN (?, ?, ?, ?) OR phone LIKE ?`,
          [e164, last10, `0${last10}`, `91${last10}`, `%${last10}`]
        );
        const matched = (rows || []).filter((r) => canonicalizeLoyaltyPhone(r.phone) === e164);
        if (matched.length > 0) {
          // Prefer exact E.164 row, then password-bearing account row
          matched.sort((a, b) => {
            const aExact = a.phone === e164 ? 1 : 0;
            const bExact = b.phone === e164 ? 1 : 0;
            if (aExact !== bExact) return bExact - aExact;
            const aPwd = a.password_hash ? 1 : 0;
            const bPwd = b.password_hash ? 1 : 0;
            return bPwd - aPwd;
          });
          const primary = matched[0];
          const pickField = (field: string): string | null => {
            for (const r of matched) {
              if (typeof r[field] === 'string' && r[field].trim() !== '') return r[field];
            }
            return null;
          };
          const profile: CustomerGroomingProfile = {
            id: primary.id,
            name: primary.name || 'Valued Customer',
            phone: e164,
            groomingSpecs: pickField('grooming_specs'),
            preferredBarberId: pickField('preferred_barber_id'),
            preferredBarberName: pickField('preferred_barber_name'),
            notes: pickField('notes'),
          };
          // Keep memory cache canonical and deduped
          mergeMemoryGroomingProfiles(e164, last10);
          memoryStore.customerProfiles.set(e164, profile);
          return profile;
        }
      } catch (err: any) {
        console.warn(`[loyaltyRepo.getCustomerGroomingProfile] MySQL error: ${err.message}`);
      }
    }

    return mergeMemoryGroomingProfiles(e164, last10);
  },

  async updateCustomerGroomingProfile(
    phoneOrData: string | ({ phone: string } & Partial<CustomerGroomingProfile>),
    updatesArg?: Partial<CustomerGroomingProfile>
  ): Promise<CustomerGroomingProfile | null> {
    const rawPhone = typeof phoneOrData === 'string' ? phoneOrData : phoneOrData.phone;
    const rawUpdates = typeof phoneOrData === 'string' ? (updatesArg || {}) : phoneOrData;
    const e164 = canonicalizeLoyaltyPhone(rawPhone);
    if (!e164) return null;
    const last10 = normalizePhone(e164);

    // Explicit allowlist prevents mass-assigning id or phone
    const safeUpdates: Partial<Pick<CustomerGroomingProfile, 'name' | 'groomingSpecs' | 'preferredBarberId' | 'preferredBarberName' | 'notes'>> = {};
    if (rawUpdates.name !== undefined) safeUpdates.name = rawUpdates.name;
    if (rawUpdates.groomingSpecs !== undefined) safeUpdates.groomingSpecs = rawUpdates.groomingSpecs;
    if (rawUpdates.preferredBarberId !== undefined) safeUpdates.preferredBarberId = rawUpdates.preferredBarberId;
    if (rawUpdates.preferredBarberName !== undefined) safeUpdates.preferredBarberName = rawUpdates.preferredBarberName;
    if (rawUpdates.notes !== undefined) safeUpdates.notes = rawUpdates.notes;

    let resolvedId = `cust_${last10}`;
    let resolvedName = safeUpdates.name || 'Valued Customer';
    let mergedExisting: CustomerGroomingProfile | null = null;

    if (isMySqlConnected) {
      try {
        const db = getDb();
        const [rows] = await db.query<any[]>(
          `SELECT id, name, phone, password_hash, grooming_specs, preferred_barber_id, preferred_barber_name, notes
           FROM customers
           WHERE phone IN (?, ?, ?, ?) OR phone LIKE ?`,
          [e164, last10, `0${last10}`, `91${last10}`, `%${last10}`]
        );
        const matched = (rows || []).filter((r) => canonicalizeLoyaltyPhone(r.phone) === e164);

        if (matched.length === 0) {
          await db.query(
            `INSERT INTO customers (id, name, phone, grooming_specs, preferred_barber_id, preferred_barber_name, notes)
             VALUES (?, ?, ?, ?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE
               name = VALUES(name),
               grooming_specs = COALESCE(VALUES(grooming_specs), grooming_specs),
               preferred_barber_id = COALESCE(VALUES(preferred_barber_id), preferred_barber_id),
               preferred_barber_name = COALESCE(VALUES(preferred_barber_name), preferred_barber_name),
               notes = COALESCE(VALUES(notes), notes)`,
            [
              resolvedId,
              resolvedName,
              e164,
              safeUpdates.groomingSpecs ?? null,
              safeUpdates.preferredBarberId ?? null,
              safeUpdates.preferredBarberName ?? null,
              safeUpdates.notes ?? null,
            ]
          );
        } else {
          // Prefer exact E.164 row, then password-bearing account row
          matched.sort((a, b) => {
            const aExact = a.phone === e164 ? 1 : 0;
            const bExact = b.phone === e164 ? 1 : 0;
            if (aExact !== bExact) return bExact - aExact;
            const aPwd = a.password_hash ? 1 : 0;
            const bPwd = b.password_hash ? 1 : 0;
            return bPwd - aPwd;
          });
          const primary = matched[0];
          const pickField = (field: string): string | null => {
            for (const r of matched) {
              if (typeof r[field] === 'string' && r[field].trim() !== '') return r[field];
            }
            return null;
          };

          resolvedId = primary.id;
          resolvedName = safeUpdates.name || primary.name || 'Valued Customer';
          const nextSpecs =
            safeUpdates.groomingSpecs !== undefined ? safeUpdates.groomingSpecs : pickField('grooming_specs');
          const nextBarberId =
            safeUpdates.preferredBarberId !== undefined ? safeUpdates.preferredBarberId : pickField('preferred_barber_id');
          const nextBarberName =
            safeUpdates.preferredBarberName !== undefined ? safeUpdates.preferredBarberName : pickField('preferred_barber_name');
          const nextNotes = safeUpdates.notes !== undefined ? safeUpdates.notes : pickField('notes');

          mergedExisting = {
            id: resolvedId,
            name: resolvedName,
            phone: e164,
            groomingSpecs: nextSpecs,
            preferredBarberId: nextBarberId,
            preferredBarberName: nextBarberName,
            notes: nextNotes,
          };

          // Delete non-password duplicate legacy rows first so UNIQUE(phone) allows canonicalizing primary to E.164
          const hasOtherExactE164 = matched.slice(1).some((r) => r.phone === e164);
          const remainingDuplicates: any[] = [];
          for (const dup of matched.slice(1)) {
            if (!dup.password_hash) {
              await db.query(`DELETE FROM customers WHERE id = ?`, [dup.id]);
            } else {
              remainingDuplicates.push(dup);
            }
          }

          const canCanonicalizePhone =
            primary.phone !== e164 &&
            (!hasOtherExactE164 || !remainingDuplicates.some((r) => r.phone === e164));

          await db.query(
            `UPDATE customers
             SET phone = ?,
                 name = ?,
                 grooming_specs = ?,
                 preferred_barber_id = ?,
                 preferred_barber_name = ?,
                 notes = ?
             WHERE id = ?`,
            [
              canCanonicalizePhone ? e164 : primary.phone,
              resolvedName,
              nextSpecs,
              nextBarberId,
              nextBarberName,
              nextNotes,
              primary.id,
            ]
          );

          // Keep any password-bearing duplicate row synchronized without deleting account data
          for (const dup of remainingDuplicates) {
            await db.query(
              `UPDATE customers
               SET grooming_specs = ?,
                   preferred_barber_id = ?,
                   preferred_barber_name = ?,
                   notes = ?
               WHERE id = ?`,
              [nextSpecs, nextBarberId, nextBarberName, nextNotes, dup.id]
            );
          }
        }
      } catch (err: any) {
        console.warn(`[loyaltyRepo.updateCustomerGroomingProfile] MySQL error: ${err.message}`);
      }
    }

    const purgedMem = mergeMemoryGroomingProfiles(e164, last10);
    const baseExisting = mergedExisting || purgedMem || {
      id: resolvedId,
      name: resolvedName,
      phone: e164,
    };

    const updated: CustomerGroomingProfile = {
      id: baseExisting.id || resolvedId,
      name: safeUpdates.name ?? baseExisting.name ?? 'Valued Customer',
      phone: e164,
      groomingSpecs: safeUpdates.groomingSpecs !== undefined ? safeUpdates.groomingSpecs : (baseExisting.groomingSpecs ?? null),
      preferredBarberId:
        safeUpdates.preferredBarberId !== undefined ? safeUpdates.preferredBarberId : (baseExisting.preferredBarberId ?? null),
      preferredBarberName:
        safeUpdates.preferredBarberName !== undefined ? safeUpdates.preferredBarberName : (baseExisting.preferredBarberName ?? null),
      notes: safeUpdates.notes !== undefined ? safeUpdates.notes : (baseExisting.notes ?? null),
    };
    memoryStore.customerProfiles.set(e164, updated);
    return updated;
  },

  async getSalonLoyaltyStats(salonId: string) {
    let totalCards = 0;
    let totalStamps = 0;
    let activeVouchers = 0;
    let redeemedVouchers = 0;

    if (isMySqlConnected) {
      try {
        const db = getDb();
        const [[cardStats], [voucherStats]]: any = await Promise.all([
          db.query(
            `SELECT COUNT(*) as total_cards, SUM(current_stamps) as total_stamps 
             FROM loyalty_cards WHERE salon_id = ?`,
            [salonId]
          ),
          db.query(
            `SELECT 
              SUM(CASE WHEN status = 'ACTIVE' THEN 1 ELSE 0 END) as active_vouchers,
              SUM(CASE WHEN status = 'REDEEMED' THEN 1 ELSE 0 END) as redeemed_vouchers
             FROM loyalty_vouchers WHERE salon_id = ?`,
            [salonId]
          ),
        ]);
        if (cardStats && cardStats.length > 0) {
          totalCards = Number(cardStats[0].total_cards || 0);
          totalStamps = Number(cardStats[0].total_stamps || 0);
        }
        if (voucherStats && voucherStats.length > 0) {
          activeVouchers = Number(voucherStats[0].active_vouchers || 0);
          redeemedVouchers = Number(voucherStats[0].redeemed_vouchers || 0);
        }

        return { totalCards, totalStamps, activeVouchers, redeemedVouchers };
      } catch (err: any) {
        console.warn(`[loyaltyRepo.getSalonLoyaltyStats] MySQL error: ${err.message}`);
      }
    }

    for (const card of memoryStore.loyaltyCards.values()) {
      if (card.salonId === salonId) {
        totalCards++;
        totalStamps += card.currentStamps;
      }
    }
    for (const v of memoryStore.loyaltyVouchers.values()) {
      if (v.salonId === salonId) {
        if (v.status === 'ACTIVE') activeVouchers++;
        if (v.status === 'REDEEMED') redeemedVouchers++;
      }
    }
    return { totalCards, totalStamps, activeVouchers, redeemedVouchers };
  },

  async getPlatformLoyaltyStats() {
    let totalCards = 0;
    let totalStamps = 0;
    let activeVouchers = 0;
    let redeemedVouchers = 0;

    if (isMySqlConnected) {
      try {
        const db = getDb();
        const [[cardStats], [voucherStats]]: any = await Promise.all([
          db.query(
            `SELECT COUNT(*) as total_cards, SUM(total_lifetime_stamps) as total_stamps 
             FROM loyalty_cards`
          ),
          db.query(
            `SELECT 
              SUM(CASE WHEN status = 'ACTIVE' THEN 1 ELSE 0 END) as active_vouchers,
              SUM(CASE WHEN status = 'REDEEMED' THEN 1 ELSE 0 END) as redeemed_vouchers
             FROM loyalty_vouchers`
          ),
        ]);
        if (cardStats && cardStats.length > 0) {
          totalCards = Number(cardStats[0].total_cards || 0);
          totalStamps = Number(cardStats[0].total_stamps || 0);
        }
        if (voucherStats && voucherStats.length > 0) {
          activeVouchers = Number(voucherStats[0].active_vouchers || 0);
          redeemedVouchers = Number(voucherStats[0].redeemed_vouchers || 0);
        }

        return { totalCards, totalStamps, activeVouchers, redeemedVouchers };
      } catch (err: any) {
        console.warn(`[loyaltyRepo.getPlatformLoyaltyStats] MySQL error: ${err.message}`);
      }
    }

    for (const card of memoryStore.loyaltyCards.values()) {
      totalCards++;
      totalStamps += card.totalLifetimeStamps;
    }
    for (const v of memoryStore.loyaltyVouchers.values()) {
      if (v.status === 'ACTIVE') activeVouchers++;
      if (v.status === 'REDEEMED') redeemedVouchers++;
    }
    return { totalCards, totalStamps, activeVouchers, redeemedVouchers };
  },
};
