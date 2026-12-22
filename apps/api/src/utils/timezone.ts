export const DEFAULT_TIMEZONE = 'Asia/Kolkata';
export const DEFAULT_CLOSING_TIME = '23:59';

export interface ZonedDateParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  dateStr: string;
  minutesOfDay: number;
  isoUtc: string;
}

const formatterCache = new Map<string, Intl.DateTimeFormat>();

function getFormatter(timeZone: string): Intl.DateTimeFormat {
  const tz = resolveValidTimeZone(timeZone);
  let fmt = formatterCache.get(tz);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });
    formatterCache.set(tz, fmt);
  }
  return fmt;
}

export function resolveValidTimeZone(timeZone?: string | null): string {
  const candidate = (timeZone || '').trim() || DEFAULT_TIMEZONE;
  try {
    Intl.DateTimeFormat(undefined, { timeZone: candidate });
    return candidate;
  } catch {
    return DEFAULT_TIMEZONE;
  }
}

function extractParts(date: Date, timeZone: string): Omit<ZonedDateParts, 'dateStr' | 'minutesOfDay' | 'isoUtc'> {
  const parts = getFormatter(timeZone).formatToParts(date);
  const map: Record<string, number> = {};
  for (const p of parts) {
    if (p.type !== 'literal') {
      map[p.type] = parseInt(p.value, 10);
    }
  }
  return {
    year: map.year,
    month: map.month,
    day: map.day,
    hour: map.hour === 24 ? 0 : map.hour,
    minute: map.minute,
    second: map.second,
  };
}

export function getSalonNow(timeZone?: string | null, now: Date = new Date()): ZonedDateParts {
  const tz = resolveValidTimeZone(timeZone);
  const p = extractParts(now, tz);
  const dateStr = `${String(p.year).padStart(4, '0')}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
  return {
    ...p,
    dateStr,
    minutesOfDay: p.hour * 60 + p.minute,
    isoUtc: now.toISOString(),
  };
}

export function getSalonBusinessDate(timeZone?: string | null, now: Date = new Date()): string {
  return getSalonNow(timeZone, now).dateStr;
}

export function addDaysToDateStr(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split('-').map((n) => parseInt(n, 10));
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + days));
  return dt.toISOString().slice(0, 10);
}

function parseClockTime(timeStr?: string | null, fallback = DEFAULT_CLOSING_TIME): { hour: number; minute: number } {
  const match = /^(\d{1,2}):(\d{2})$/.exec((timeStr || '').trim());
  if (!match) {
    const [fh, fm] = fallback.split(':').map((n) => parseInt(n, 10));
    return { hour: fh, minute: fm };
  }
  const hour = Math.min(23, Math.max(0, parseInt(match[1], 10)));
  const minute = Math.min(59, Math.max(0, parseInt(match[2], 10)));
  return { hour, minute };
}

export function zonedTimeToUtc(
  dateStr: string,
  timeStr: string,
  timeZone?: string | null,
  second: number = 0
): Date {
  const tz = resolveValidTimeZone(timeZone);
  const [year, month, day] = dateStr.split('-').map((n) => parseInt(n, 10));
  const { hour, minute } = parseClockTime(timeStr, '00:00');
  const sec = Math.min(59, Math.max(0, second));

  const targetAsUtc = Date.UTC(year, (month || 1) - 1, day || 1, hour, minute, sec, 0);
  const firstParts = extractParts(new Date(targetAsUtc), tz);
  const firstAsUtc = Date.UTC(
    firstParts.year,
    firstParts.month - 1,
    firstParts.day,
    firstParts.hour,
    firstParts.minute,
    firstParts.second,
    0
  );
  let candidateMs = targetAsUtc - (firstAsUtc - targetAsUtc);

  // Second pass handles DST transition edge cases
  const secondParts = extractParts(new Date(candidateMs), tz);
  const secondAsUtc = Date.UTC(
    secondParts.year,
    secondParts.month - 1,
    secondParts.day,
    secondParts.hour,
    secondParts.minute,
    secondParts.second,
    0
  );
  candidateMs -= secondAsUtc - targetAsUtc;
  return new Date(candidateMs);
}

/**
 * Computes end-of-business-day expiry timestamp in UTC ISO format (default 23:59:59+05:30).
 * If current time is already past today's closing time (and no explicit businessDate was forced),
 * rolls forward to the next business day's closing time.
 */
export function computeTicketExpiryUtc(options?: {
  timezone?: string | null;
  closingTime?: string | null;
  now?: Date;
  businessDate?: string | null;
}): string {
  const tz = resolveValidTimeZone(options?.timezone);
  const now = options?.now || new Date();
  const closing = options?.closingTime?.trim() || DEFAULT_CLOSING_TIME;
  const businessDate = options?.businessDate || getSalonBusinessDate(tz, now);

  let expiry = zonedTimeToUtc(businessDate, closing, tz, 59);
  if (!options?.businessDate && expiry.getTime() <= now.getTime()) {
    const nextDate = addDaysToDateStr(businessDate, 1);
    expiry = zonedTimeToUtc(nextDate, closing, tz, 59);
  }
  return expiry.toISOString();
}

export function getIstDayUtcRange(
  dateStr?: string | null,
  timeZone: string = DEFAULT_TIMEZONE
): {
  dateStr: string;
  startDate: Date;
  endDate: Date;
  startUtc: string;
  endUtc: string;
} {
  const tz = resolveValidTimeZone(timeZone);
  const targetDate = dateStr || getSalonBusinessDate(tz);
  const nextDate = addDaysToDateStr(targetDate, 1);
  const startDate = zonedTimeToUtc(targetDate, '00:00', tz, 0);
  const endDate = zonedTimeToUtc(nextDate, '00:00', tz, 0);
  return {
    dateStr: targetDate,
    startDate,
    endDate,
    startUtc: startDate.toISOString(),
    endUtc: endDate.toISOString(),
  };
}

export function parseSalonDateTimeToUtc(
  dateStr: string,
  timeStr: string,
  timeZone?: string | null
): Date {
  return zonedTimeToUtc(dateStr, timeStr, timeZone || DEFAULT_TIMEZONE, 0);
}
