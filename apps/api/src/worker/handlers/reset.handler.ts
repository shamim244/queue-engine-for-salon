import { repository } from '../../db/repository';
import { websocketHub } from '../../websocket/hub';
import { cacheService } from '../../cache/cache.service';
import { queueEngine } from '../../engine/queue-engine';
import { getEffectiveBusinessDate } from '../../utils/timezone';
import { jobQueue } from '../job-queue';
import type { QueueJob } from '../types';

export interface ResetParams {
  cutoffHours?: number;
  salonId?: string;
  force?: boolean;
  now?: Date;
}

export async function executeMidnightQueueReset(params: ResetParams = {}): Promise<{
  success: boolean;
  skipped?: boolean;
  expiredCount: number;
  carriedOverCount: number;
  affectedSalonIds: string[];
  cutoffTime: string;
  istDate: string;
}> {
  const now = params.now || new Date();
  const settings = repository.getPlatformSettings();
  const platformPolicy = repository.resolveSalonExpiryPolicy(null, settings);

  let targetSalonEffectiveDate: string | null = null;
  const salonEffectiveDates = new Map<string, string>();

  if (params.salonId) {
    const targetSalon = await repository.getSalonById(params.salonId).catch(() => null);
    const policy = repository.resolveSalonExpiryPolicy(targetSalon, settings);
    targetSalonEffectiveDate = getEffectiveBusinessDate({
      timezone: policy.timezone,
      closingTime: policy.closingTime,
      now,
    });
    salonEffectiveDates.set(params.salonId, targetSalonEffectiveDate);
    if (targetSalon?.id && targetSalon.id !== params.salonId) {
      salonEffectiveDates.set(targetSalon.id, targetSalonEffectiveDate);
    }
  } else {
    const allSalons = await repository.getAllSalons().catch(() => []);
    for (const s of allSalons) {
      const policy = repository.resolveSalonExpiryPolicy(s, settings);
      salonEffectiveDates.set(
        s.id,
        getEffectiveBusinessDate({
          timezone: policy.timezone,
          closingTime: policy.closingTime,
          now,
        })
      );
    }
  }

  const istDate =
    targetSalonEffectiveDate ||
    getEffectiveBusinessDate({
      timezone: platformPolicy.timezone,
      closingTime: platformPolicy.closingTime,
      now,
    });
  const lockKey = params.salonId ? `lock:nightly_reset:${istDate}:${params.salonId}` : `lock:nightly_reset:${istDate}`;

  if (!params.force) {
    const acquired = await cacheService.setNx(lockKey, { ts: now.toISOString() }, 300).catch(() => true);
    if (!acquired) {
      return {
        success: true,
        skipped: true,
        expiredCount: 0,
        carriedOverCount: 0,
        affectedSalonIds: [],
        cutoffTime: now.toISOString(),
        istDate,
      };
    }
  }

  let cutoffHours = params.cutoffHours;
  if (!cutoffHours) {
    cutoffHours = settings?.engine?.ticketRetentionHours || 12;
  }

  const cutoffDate = new Date(now.getTime() - cutoffHours * 60 * 60 * 1000);
  const cutoffIso = cutoffDate.toISOString();

  // Strictly isolated to queue_tickets (appointments table is never touched)
  const { expiredTickets, carriedOverCount, affectedSalonIds } = await repository.resetMidnightQueueInStore({
    salonId: params.salonId,
    cutoffDate,
    currentIstDate: istDate,
    salonEffectiveDates,
    now,
    useUtcTimestamp: !params.now,
  });

  const salonsToBroadcast = Array.from(
    new Set(params.salonId ? [...affectedSalonIds, params.salonId] : affectedSalonIds)
  );
  const nowIso = new Date().toISOString();

  for (const sId of salonsToBroadcast) {
    await cacheService.del(`queue:expiry_sweep:${sId}`).catch(() => {});
    const remaining = await queueEngine.recalculateQueue(sId, { skipExpiry: true }).catch(() => []);
    const salon = await repository.getSalonById(sId).catch(() => null);
    if (salon) {
      websocketHub.registerAlias(salon.id, salon.slug);
    }

    for (const expiredTicket of expiredTickets) {
      if (expiredTicket.salonId !== sId) continue;
      websocketHub.broadcastToSalon(
        sId,
        {
          type: 'TICKET_EXPIRED',
          salonId: sId,
          ticket: expiredTicket,
          activeQueueCount: remaining.length,
          timestamp: nowIso,
        },
        salon?.slug
      );
    }

    websocketHub.broadcastToSalon(
      sId,
      {
        type: 'QUEUE_RESET',
        salonId: sId,
        tickets: remaining,
        activeQueueCount: remaining.length,
        timestamp: nowIso,
      },
      salon?.slug
    );

    websocketHub.broadcastToSalon(
      sId,
      {
        type: 'QUEUE_UPDATED',
        salonId: sId,
        tickets: remaining,
        activeQueueCount: remaining.length,
        timestamp: nowIso,
      },
      salon?.slug
    );
  }

  return {
    success: true,
    expiredCount: expiredTickets.length,
    carriedOverCount,
    affectedSalonIds,
    cutoffTime: cutoffIso,
    istDate,
  };
}

export function registerResetHandler() {
  jobQueue.registerHandler('MIDNIGHT_RESET', async (job: QueueJob<ResetParams>) => {
    return await executeMidnightQueueReset(job.payload || {});
  });
}
