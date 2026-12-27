// Top-bar clock (§17.5 WP3). Per-profile settings: show/hide, time zone
// ("auto" = this computer's zone, or an IANA zone) and 12/24-hour format.
import { storage } from "./storage";

export const CLOCK_KEYS = {
  SHOW: "clockShow",
  TIME_ZONE: "clockTimeZone",
  FORMAT: "clockFormat",
};
export const CLOCK_CHANGED_EVENT = "lunchbox:clock-settings-changed";

/** "12" or "24" from the locale's usual hour cycle. */
export function localeHourFormat(locale) {
  try {
    const hc = new Intl.DateTimeFormat(locale, {
      hour: "numeric",
    }).resolvedOptions().hourCycle;
    return hc === "h11" || hc === "h12" ? "12" : "24";
  } catch {
    return "12";
  }
}

export function isValidTimeZone(tz) {
  if (!tz || typeof tz !== "string") return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** The settings, normalised. `read` defaults to profile storage. */
export function readClockSettings(read = (k) => storage.get(k), locale) {
  const show = read(CLOCK_KEYS.SHOW);
  const tz = read(CLOCK_KEYS.TIME_ZONE);
  const fmt = read(CLOCK_KEYS.FORMAT);
  return {
    show: !(show === false || show === 0),
    timeZone: tz && tz !== "auto" && isValidTimeZone(tz) ? tz : "auto",
    format: fmt === "12" || fmt === "24" ? fmt : localeHourFormat(locale),
  };
}

/** "3:45 PM" / "15:45". */
export function formatClock(
  date,
  { timeZone = "auto", format = "12" } = {},
  locale = "en-US",
) {
  const opts = {
    hour: "numeric",
    minute: "2-digit",
    hourCycle: format === "24" ? "h23" : "h12",
  };
  if (format === "24") opts.hour = "2-digit";
  if (timeZone && timeZone !== "auto") opts.timeZone = timeZone;
  return new Intl.DateTimeFormat(locale, opts).format(date);
}

/** Every zone the runtime knows, for the picker. */
export function timeZoneList() {
  try {
    return Intl.supportedValuesOf("timeZone");
  } catch {
    return ["UTC"];
  }
}

/** Milliseconds until the next whole minute (for the tick). */
export const msToNextMinute = (now = Date.now()) => 60000 - (now % 60000);
