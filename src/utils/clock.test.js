import { describe, it, expect } from "vitest";
import {
  formatClock,
  readClockSettings,
  isValidTimeZone,
  msToNextMinute,
  localeHourFormat,
  CLOCK_KEYS,
} from "./clock";

const at = new Date(Date.UTC(2026, 11, 26, 15, 45, 10));

describe("formatClock", () => {
  it("formats 12-hour time in a chosen zone", () => {
    expect(formatClock(at, { timeZone: "UTC", format: "12" })).toBe("3:45 PM");
  });
  it("formats 24-hour time in a chosen zone", () => {
    expect(formatClock(at, { timeZone: "UTC", format: "24" })).toBe("15:45");
    expect(formatClock(at, { timeZone: "Asia/Tokyo", format: "24" })).toBe(
      "00:45",
    );
  });
  it("pads 24-hour times before 10", () => {
    const early = new Date(Date.UTC(2026, 0, 1, 7, 5));
    expect(formatClock(early, { timeZone: "UTC", format: "24" })).toBe("07:05");
  });
});

describe("readClockSettings", () => {
  const reader = (vals) => (k) => vals[k];
  it("defaults: shown, automatic zone, locale format", () => {
    expect(readClockSettings(reader({}), "en-US")).toEqual({
      show: true,
      timeZone: "auto",
      format: "12",
    });
    expect(readClockSettings(reader({}), "en-GB").format).toBe("24");
  });
  it("reads stored values and drops invalid zones", () => {
    expect(
      readClockSettings(
        reader({
          [CLOCK_KEYS.SHOW]: false,
          [CLOCK_KEYS.TIME_ZONE]: "Europe/Paris",
          [CLOCK_KEYS.FORMAT]: "24",
        }),
      ),
    ).toEqual({ show: false, timeZone: "Europe/Paris", format: "24" });
    expect(
      readClockSettings(reader({ [CLOCK_KEYS.TIME_ZONE]: "Mars/Olympus" }))
        .timeZone,
    ).toBe("auto");
  });
});

it("validates zones", () => {
  expect(isValidTimeZone("America/New_York")).toBe(true);
  expect(isValidTimeZone("nope/zone")).toBe(false);
  expect(isValidTimeZone("")).toBe(false);
});

it("locale hour format", () => {
  expect(localeHourFormat("en-US")).toBe("12");
  expect(localeHourFormat("de-DE")).toBe("24");
});

it("ticks on the minute", () => {
  expect(msToNextMinute(60000 * 5 + 15000)).toBe(45000);
  expect(msToNextMinute(60000 * 5)).toBe(60000);
});
