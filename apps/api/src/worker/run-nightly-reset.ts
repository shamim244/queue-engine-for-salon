/**
 * Standalone Multi-Timezone & Night-Shift Queue Reset Worker CLI
 * Intended to run via OS cron / systemd timer (e.g. hourly across international timezones & late-night cutoffs).
 * Zero server-side setInterval loops.
 *
 * Usage:
 *   bun src/worker/run-nightly-reset.ts [--salon=<salonId>] [--cutoff-hours=<n>] [--force] [--now=<iso>]
 */

import { initDatabase, isMySqlConnected, getDb } from '../db/mysql';
import { cacheService } from '../cache/cache.service';
import { websocketHub } from '../websocket/hub';
import { executeMidnightQueueReset, registerResetHandler } from './handlers/reset.handler';

function parseArgs(argv: string[]): { salonId?: string; cutoffHours?: number; force?: boolean; now?: Date } {
  const result: { salonId?: string; cutoffHours?: number; force?: boolean; now?: Date } = {};
  for (const arg of argv) {
    if (arg === '--force') {
      result.force = true;
    } else if (arg.startsWith('--salon=')) {
      const val = arg.slice('--salon='.length).trim();
      if (val) result.salonId = val;
    } else if (arg.startsWith('--cutoff-hours=')) {
      const n = Number(arg.slice('--cutoff-hours='.length));
      if (Number.isFinite(n) && n > 0) result.cutoffHours = n;
    } else if (arg.startsWith('--now=')) {
      const d = new Date(arg.slice('--now='.length).trim());
      if (!isNaN(d.getTime())) result.now = d;
    }
  }
  return result;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  await initDatabase({ skipAutoMigrate: true });
  registerResetHandler();

  try {
    const result = await executeMidnightQueueReset(args);
    console.log(JSON.stringify({ worker: 'run-nightly-reset', ...result }));
  } finally {
    await cacheService.disconnect().catch(() => {});
    websocketHub.disconnect();
    if (isMySqlConnected) {
      await getDb().end().catch(() => {});
    }
  }
}

if (import.meta.main) {
  main()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('[NightlyResetCLI] Fatal error:', err);
      process.exit(1);
    });
}
