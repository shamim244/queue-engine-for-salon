import type { Salon, SalonExpiryPolicy } from "@/lib/api";

export const DEFAULT_TIMEZONE = "Asia/Kolkata";
export const DEFAULT_CLOSING_TIME = "23:59";

export interface TimezoneOption {
  value: string;
  label: string;
  shortCode?: string;
}

export const CURATED_TIMEZONES: readonly TimezoneOption[] = [
  { value: "Asia/Kolkata", label: "India (IST +05:30) · Asia/Kolkata", shortCode: "IST" },
  { value: "Asia/Dubai", label: "Dubai / UAE (GST +04:00) · Asia/Dubai", shortCode: "GST" },
  { value: "Asia/Singapore", label: "Singapore (SGT +08:00) · Asia/Singapore", shortCode: "SGT" },
  { value: "Europe/London", label: "London / UK (GMT/BST) · Europe/London", shortCode: "GMT" },
  { value: "America/New_York", label: "New York / US Eastern (EST/EDT) · America/New_York", shortCode: "ET" },
  { value: "America/Los_Angeles", label: "Los Angeles / US Pacific (PST/PDT) · America/Los_Angeles", shortCode: "PT" },
  { value: "Australia/Sydney", label: "Sydney / Australia (AEST/AEDT) · Australia/Sydney", shortCode: "AET" },
  { value: "UTC", label: "UTC (Coordinated Universal Time)", shortCode: "UTC" },
] as const;

export interface CutoffTimePreset {
  value: string;
  label: string;
  shortLabel: string;
  isNightShift: boolean;
}

export const CUTOFF_TIME_PRESETS: readonly CutoffTimePreset[] = [
  { value: "23:59", label: "11:59 PM · Midnight Standard", shortLabel: "11:59 PM", isNightShift: false },
  { value: "01:00", label: "01:00 AM · Night Shift", shortLabel: "1:00 AM", isNightShift: true },
  { value: "02:00", label: "02:00 AM · Night Shift", shortLabel: "2:00 AM", isNightShift: true },
  { value: "03:00", label: "03:00 AM · Late Night", shortLabel: "3:00 AM", isNightShift: true },
  { value: "22:00", label: "10:00 PM · Evening Closing", shortLabel: "10:00 PM", isNightShift: false },
] as const;

const KNOWN_SHORT_TZ_NAMES: Record<string, string> = {
  "Asia/Kolkata": "IST",
  "Asia/Calcutta": "IST",
  "Asia/Dubai": "GST",
  "Asia/Singapore": "SGT",
  UTC: "UTC",
};

/** Validates whether a string is a recognized IANA timezone via Intl.DateTimeFormat. */
export function isValidTimeZone(tz?: string | null): boolean {
  if (!tz || typeof tz !== "string" || !tz.trim()) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz.trim() });
    return true;
  } catch {
    return false;
  }
}

/** Returns a valid IANA timezone, falling back to DEFAULT_TIMEZONE when missing or invalid. */
export function resolveValidTimeZone(
  tz?: string | null,
  fallback: string = DEFAULT_TIMEZONE
): string {
  if (isValidTimeZone(tz)) return tz!.trim();
  return isValidTimeZone(fallback) ? fallback.trim() : DEFAULT_TIMEZONE;
}

/** Returns true when a time string strictly matches 24-hour HH:MM. */
export function isValidClosingTime(timeStr?: string | null): boolean {
  if (!timeStr || typeof timeStr !== "string") return false;
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(timeStr.trim());
}

/** Normalizes HH:MM input or falls back to DEFAULT_CLOSING_TIME ('23:59'). */
export function normalizeClosingTime(
  timeStr?: string | null,
  fallback: string = DEFAULT_CLOSING_TIME
): string {
  if (isValidClosingTime(timeStr)) return timeStr!.trim();
  return isValidClosingTime(fallback) ? fallback.trim() : DEFAULT_CLOSING_TIME;
}

/** Night-shift cutoffs run past midnight between 00:01 and 05:59. */
export function isNightShiftCutoff(closingTime?: string | null): boolean {
  const normalized = normalizeClosingTime(closingTime);
  const [hourStr, minuteStr] = normalized.split(":");
  const hour = Number(hourStr);
  const minute = Number(minuteStr);
  if (hour >= 1 && hour <= 5) return true;
  return hour === 0 && minute > 0;
}

/** Builds the dropdown option list, appending any custom valid IANA timezone if not already curated. */
export function getTimezoneOptions(currentTimezone?: string | null): TimezoneOption[] {
  const list: TimezoneOption[] = [...CURATED_TIMEZONES];
  const trimmed = currentTimezone?.trim();
  if (trimmed && isValidTimeZone(trimmed) && !list.some((item) => item.value === trimmed)) {
    list.push({
      value: trimmed,
      label: `${trimmed} (${getTimezoneShortName(trimmed)}) · Custom IANA`,
      shortCode: getTimezoneShortName(trimmed),
    });
  }
  return list;
}

/** Returns a concise human-readable timezone display label. */
export function getTimezoneDisplayLabel(timezone?: string | null): string {
  const safeTz = resolveValidTimeZone(timezone);
  const match = CURATED_TIMEZONES.find((item) => item.value === safeTz);
  return match ? match.label : `${safeTz} (${getTimezoneShortName(safeTz)})`;
}

/** Returns short timezone label (e.g. IST, GST, EST/EDT, UTC) using Intl with ICU fallback mapping. */
export function getTimezoneShortName(
  timezone?: string | null,
  dateMs: number = Date.now()
): string {
  const safeTz = resolveValidTimeZone(timezone);
  if (KNOWN_SHORT_TZ_NAMES[safeTz]) {
    return KNOWN_SHORT_TZ_NAMES[safeTz];
  }
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: safeTz,
      timeZoneName: "short",
    }).formatToParts(new Date(dateMs));
    const part = parts.find((p) => p.type === "timeZoneName")?.value;
    return part || safeTz;
  } catch {
    return "IST";
  }
}

/** Formats a UTC timestamp in the salon's target IANA timezone (e.g. "2:00 AM IST"). */
export function formatTimeInTimezone(
  timestampMs: number,
  timezone?: string | null
): string {
  const safeTz = resolveValidTimeZone(timezone);
  const formattedClock = new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
    timeZone: safeTz,
  })
    .format(new Date(timestampMs))
    .replace(/\s+/g, " ")
    .toUpperCase();
  const tzShort = getTimezoneShortName(safeTz, timestampMs);
  return `${formattedClock} ${tzShort}`;
}

/** Formats 24-hour HH:MM into 12-hour clock label (e.g. "23:59" -> "11:59 PM", "02:00" -> "2:00 AM"). */
export function formatClosingTimeLabel(closingTime?: string | null): string {
  const normalized = normalizeClosingTime(closingTime);
  if (normalized === "00:00") {
    return "11:59 PM";
  }
  const [hourStr, minuteStr] = normalized.split(":");
  const hour24 = Number(hourStr);
  const ampm = hour24 >= 12 ? "PM" : "AM";
  const hour12 = hour24 % 12 || 12;
  return `${hour12}:${minuteStr} ${ampm}`;
}

/** One-sentence plain-English preview explaining walk-in, night-shift, Do-Not-Expire, and appointment behavior. */
export function describeExpiryRule(params: {
  autoExpireEnabled?: boolean | null;
  closingTime?: string | null;
  timezone?: string | null;
}): string {
  const enabled = params.autoExpireEnabled !== false;
  const safeTz = resolveValidTimeZone(params.timezone);
  const tzShort = getTimezoneShortName(safeTz);
  const normalizedTime = normalizeClosingTime(params.closingTime);
  const timeLabel = formatClosingTimeLabel(normalizedTime);

  if (!enabled) {
    return `Auto-expiry is off in ${tzShort}: walk-in queue tokens stay active until served or manually cleared, while staff "Do Not Expire" carry-overs and scheduled appointments also remain protected.`;
  }

  if (isNightShiftCutoff(normalizedTime)) {
    return `Walk-in tokens stay active past midnight through the ${timeLabel} ${tzShort} night-shift cutoff next morning before expiring, while staff "Do Not Expire" carry-overs and scheduled appointments never expire.`;
  }

  return `Walk-in tokens expire automatically after ${timeLabel} ${tzShort} each day (never rolling over automatically), while staff "Do Not Expire" carry-overs and scheduled appointments stay protected.`;
}

/** Derives effective policy synchronously from a Salon object before async policy hydration finishes. */
export function resolveFallbackEffectivePolicy(salon?: Partial<Salon> | null): SalonExpiryPolicy {
  if (salon?.effectiveExpiryPolicy) {
    return {
      autoExpireEnabled: salon.effectiveExpiryPolicy.autoExpireEnabled !== false,
      closingTime: normalizeClosingTime(salon.effectiveExpiryPolicy.closingTime),
      timezone: resolveValidTimeZone(salon.effectiveExpiryPolicy.timezone),
      source: salon.effectiveExpiryPolicy.source === "SALON_OVERRIDE" ? "SALON_OVERRIDE" : "PLATFORM_DEFAULT",
      isNightShiftCutoff: Boolean(
        salon.effectiveExpiryPolicy.isNightShiftCutoff ||
          isNightShiftCutoff(salon.effectiveExpiryPolicy.closingTime)
      ),
    };
  }
  const closingTime = normalizeClosingTime(salon?.closingTime);
  return {
    autoExpireEnabled: salon?.autoExpireEnabled !== false,
    closingTime,
    timezone: resolveValidTimeZone(salon?.timezone),
    source: salon?.expiryOverrideEnabled ? "SALON_OVERRIDE" : "PLATFORM_DEFAULT",
    isNightShiftCutoff: isNightShiftCutoff(closingTime),
  };
}

/** Compact pill label for Owner dashboard header (e.g. "Tokens Expire: 2:00 AM IST (Night Shift)"). */
export function formatCompactExpiryPill(policy?: Partial<SalonExpiryPolicy> | null): string {
  const autoExpireEnabled = policy?.autoExpireEnabled !== false;
  const timezone = resolveValidTimeZone(policy?.timezone);
  const tzShort = getTimezoneShortName(timezone);
  if (!autoExpireEnabled) {
    return `Tokens Expire: Off · ${tzShort} (Manual)`;
  }
  const closingTime = normalizeClosingTime(policy?.closingTime);
  const timeLabel = formatClosingTimeLabel(closingTime);
  const nightShift = policy?.isNightShiftCutoff ?? isNightShiftCutoff(closingTime);
  const suffix = nightShift
    ? "Night Shift"
    : policy?.source === "SALON_OVERRIDE"
    ? "Custom"
    : "Default";
  return `Tokens Expire: ${timeLabel} ${tzShort} (${suffix})`;
}
