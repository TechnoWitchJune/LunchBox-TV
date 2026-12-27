import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  formatClock,
  readClockSettings,
  msToNextMinute,
  CLOCK_CHANGED_EVENT,
} from "../../utils/clock";

/** Top-bar clock; per-profile settings, updates on the minute. */
export default function Clock() {
  const { i18n } = useTranslation();
  const locale = i18n.language || undefined;
  const [settings, setSettings] = useState(() =>
    readClockSettings(undefined, locale),
  );
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const reload = () => setSettings(readClockSettings(undefined, locale));
    window.addEventListener(CLOCK_CHANGED_EVENT, reload);
    return () => window.removeEventListener(CLOCK_CHANGED_EVENT, reload);
  }, [locale]);

  useEffect(() => {
    if (!settings.show) return;
    let tid;
    const tick = () => {
      setNow(new Date());
      tid = setTimeout(tick, msToNextMinute() + 50);
    };
    tid = setTimeout(tick, msToNextMinute() + 50);
    // Coming back from sleep: catch up straight away.
    const onVis = () =>
      document.visibilityState === "visible" && setNow(new Date());
    document.addEventListener("visibilitychange", onVis);
    return () => {
      clearTimeout(tid);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [settings.show]);

  if (!settings.show) return null;
  let text;
  try {
    text = formatClock(now, settings, locale);
  } catch {
    text = formatClock(now, { ...settings, timeZone: "auto" }, locale);
  }
  return (
    <time
      className="topbar-clock"
      dateTime={now.toISOString()}
      title={settings.timeZone === "auto" ? undefined : settings.timeZone}
    >
      {text}
    </time>
  );
}
