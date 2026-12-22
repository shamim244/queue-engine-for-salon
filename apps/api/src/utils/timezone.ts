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

export function isValidTimeZone(tz: string): boolean {
  if (typeof tz !== 'string') return false;
  const candidate = tz.trim();
  if (!candidate) return false;
  try {
    Intl.DateTimeFormat(undefined, { timeZone: candidate });
    return true;
  } catch {
    return false;
  }
}

export function resolveValidTimeZone(timeZone?: string | null): string {
  const candidate = (timeZone || '').trim() || DEFAULT_TIMEZONE;
  return isValidTimeZone(candidate) ? candidate : DEFAULT_TIMEZONE;
}

/**
 * Strict HH:MM validator for API boundaries. Throws clear errors on invalid input.
 * Treats undefined/null as DEFAULT_CLOSING_TIME ('23:59').
 */
export function normalizeClosingTime(timeStr?: string | null): string {
  if (timeStr === undefined || timeStr === null) {
    return DEFAULT_CLOSING_TIME;
  }
  if (typeof timeStr !== 'string') {
    throw new Error('Invalid closingTime: expected HH:MM in 24-hour format (00:00 to 23:59).');
  }
  const trimmed = timeStr.trim();
  if (!trimmed) {
    throw new Error('Invalid closingTime: cannot be empty. Expected HH:MM (00:00 to 23:59).');
  }
  const match = /^(\d{1,2}):(\d{2})$/.exec(trimmed);
  if (!match) {
    throw new Error(`Invalid closingTime "${timeStr}": expected HH:MM in 24-hour format (00:00 to 23:59).`);
  }
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (!Number.isInteger(hour) || !Number.isInteger(minute) || hour < 0 || hour > 23 || minute < 0 || minute > 59) {
    throw new Error(`Invalid closingTime "${timeStr}": hour must be 00-23 and minute must be 00-59.`);
  }
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

export function safeNormalizeClosingTime(
  timeStr?: string | null,
  fallback: string = DEFAULT_CLOSING_TIME
): string {
  try {
    return normalizeClosingTime(timeStr);
  } catch {
    try {
      return normalizeClosingTime(fallback);
    } catch {
      return DEFAULT_CLOSING_TIME;
    }
  }
}

/**
 * Returns true when closingTime represents an overnight/late-night shift cutoff (00:01 to 05:59).
 * '00:00' is explicitly treated as end-of-day midnight (23:59:59) so 12:00 AM has zero ambiguity.
 */
export function isNightShiftCutoff(closingTime: string): boolean {
  const match = /^(\d{1,2}):(\d{2})$/.exec((closingTime || '').trim());
  if (!match) return false;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (!Number.isInteger(hour) || !Number.isInteger(minute) || hour < 0 || hour > 23 || minute < 0 || minute > 59) {
    return false;
  }
  return (hour >= 1 && hour <= 5) || (hour === 0 && minute >= 1);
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

export function getEffectiveBusinessDate(options?: {
  timezone?: string | null;
  closingTime?: string | null;
  now?: Date;
}): string {
  const tz = resolveValidTimeZone(options?.timezone);
  const now = options?.now || new Date();
  const salonNow = getSalonNow(tz, now);
  const closing = safeNormalizeClosingTime(options?.closingTime, DEFAULT_CLOSING_TIME);

  if (isNightShiftCutoff(closing)) {
    const { hour, minute } = parseClockTime(closing, DEFAULT_CLOSING_TIME);
    const closingMinutes = hour * 60 + minute;
    if (salonNow.minutesOfDay < closingMinutes) {
      return addDaysToDateStr(salonNow.dateStr, -1);
    }
  }

  return salonNow.dateStr;
}

/**
 * Computes shift expiry timestamp in UTC ISO format (or null when autoExpireEnabled === false).
 * - Night-shift cutoff (00:01-05:59): expires at closingTime:59 on addDaysToDateStr(effDate, 1).
 * - Standard cutoff (06:00-23:59, plus '00:00' mapped to 23:59:59): expires on effDate at closingTime:59;
 *   if current time is already past closingTime on the current day, caps at 23:59:59 TODAY (never tomorrow).
 */
export function computeTicketExpiryUtc(options?: {
  timezone?: string | null;
  closingTime?: string | null;
  now?: Date;
  businessDate?: string | null;
  autoExpireEnabled?: boolean;
}): string | null {
  if (options?.autoExpireEnabled === false) {
    return null;
  }

  const tz = resolveValidTimeZone(options?.timezone);
  const now = options?.now || new Date();
  const closing = safeNormalizeClosingTime(options?.closingTime, DEFAULT_CLOSING_TIME);
  const currentEffectiveDate = getEffectiveBusinessDate({
    timezone: tz,
    closingTime: closing,
    now,
  });
  const effDate = options?.businessDate || currentEffectiveDate;

  if (isNightShiftCutoff(closing)) {
    const expiryDate = addDaysToDateStr(effDate, 1);
    return zonedTimeToUtc(expiryDate, closing, tz, 59).toISOString();
  }

  const targetClock = closing === '00:00' ? '23:59' : closing;
  let expiry = zonedTimeToUtc(effDate, targetClock, tz, 59);

  if (
    expiry.getTime() <= now.getTime() &&
    (!options?.businessDate || options.businessDate === currentEffectiveDate)
  ) {
    const endOfDay = zonedTimeToUtc(effDate, '23:59', tz, 59);
    if (endOfDay.getTime() > expiry.getTime()) {
      expiry = endOfDay;
    }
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
