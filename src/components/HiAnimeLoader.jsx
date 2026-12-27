import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

// Loading overlay content shown while the main process scrapes HiAnime.
// Subscribes to "hianime-progress" events and renders the lookup steps.

const STEPS = [
  { id: "search", labelKey: "hianimeLoader.steps.search" },
  { id: "episodes", labelKey: "hianimeLoader.steps.episodes" },
  { id: "stream", labelKey: "hianimeLoader.steps.stream" },
  { id: "player", labelKey: "hianimeLoader.steps.player" },
];

export default function HiAnimeLoader({ what = "episode", playerStarting }) {
  const { t } = useTranslation();
  const [stage, setStage] = useState("search");

  useEffect(() => {
    setStage("search");
    const off = window.electron?.onHiAnimeProgress?.((s) => {
      if (s) setStage(s);
    });
    return () => {
      if (typeof off === "function") off();
    };
  }, []);

  const current = playerStarting
    ? STEPS.length - 1
    : Math.max(
        0,
        STEPS.findIndex((s) => s.id === stage),
      );

  return (
    <>
      <div className="spinner" />
      <span style={{ fontSize: "0.875rem", color: "var(--text2)" }}>
        {what === "movie"
          ? t("hianimeLoader.lookingUpMovie")
          : t("hianimeLoader.lookingUpEpisode")}
      </span>
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: "0.375rem",
          minWidth: "11.875rem",
        }}
        role="status"
        aria-live="polite"
      >
        {STEPS.map((step, i) => (
          <div
            key={step.id}
            style={{
              display: "flex",
              alignItems: "center",
              gap: "0.5rem",
              fontSize: "0.75rem",
              color:
                i < current
                  ? "var(--text2)"
                  : i === current
                    ? "var(--text)"
                    : "var(--text3)",
              opacity: i > current ? 0.5 : 1,
              fontWeight: i === current ? 600 : 400,
            }}
          >
            <span style={{ width: "0.875rem", textAlign: "center" }}>
              {i < current ? "✓" : i === current ? "●" : "○"}
            </span>
            {t(step.labelKey)}
          </div>
        ))}
      </div>
    </>
  );
}
