// The controller's search (feedback.md): Netflix-style, a compact keyboard
// on the left and the results beside it, live as you type, so nothing
// covers them. SearchModal renders it (instead of its pop-up and the
// docked on-screen keyboard) when the controller opened the search.
//
//   D-pad  keys ⇄ results      A  type the key / open the title
//   X  delete    Y  space      +  all results (the search page)
//   B  close
import { useTranslation } from "react-i18next";
import { imgUrl } from "../../utils/api";
import { qaProps } from "../quickActions/triggers";
import { SearchIcon } from "../Icons";

// a–z then 0–9, six to a row (Netflix's TV layout).
export const TV_KEYS = "abcdefghijklmnopqrstuvwxyz1234567890".split("");
const COLS = 6;

export default function TvSearch({
  query,
  setQuery,
  inputRef,
  onKeyDown,
  offline,
  loading,
  error,
  onRetry,
  results,
  rowHits,
  rowNames,
  onOpenRow,
  onSelect,
  onMoreResults,
  history,
  onHistory,
}) {
  const { t } = useTranslation();
  const type = (k) => setQuery((q) => q + k);
  const rows = [];
  for (let i = 0; i < TV_KEYS.length; i += COLS)
    rows.push(TV_KEYS.slice(i, i + COLS));
  const q = query.trim();

  return (
    <div className="tv-search" data-tv-search>
      <div className="tv-search-left">
        <div className="tv-search-query">
          <SearchIcon />
          {/* The real field: a keyboard still types here, and it's what
              the rest of the search reads. */}
          <input
            ref={inputRef}
            className="search-input tv-search-input"
            placeholder={t("search.placeholder")}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onKeyDown}
            tabIndex={-1}
            data-gamepad-ignore
          />
        </div>
        <div
          className="tv-kb"
          role="group"
          aria-label={t("osk.label")}
          data-hint={t("hints.key")}
        >
          <div className="tv-kb-row tv-kb-row--actions">
            <button
              type="button"
              className="tv-kb-key tv-kb-key--wide"
              data-tv-key="space"
              onClick={() => type(" ")}
            >
              {t("osk.space")}
            </button>
            <button
              type="button"
              className="tv-kb-key"
              data-tv-key="backspace"
              aria-label={t("hints.backspace")}
              onClick={() => setQuery((v) => v.slice(0, -1))}
            >
              ⌫
            </button>
            <button
              type="button"
              className="tv-kb-key"
              data-tv-key="clear"
              onClick={() => setQuery("")}
            >
              {t("search.clear")}
            </button>
          </div>
          {rows.map((row, r) => (
            <div className="tv-kb-row" key={r}>
              {row.map((k, c) => (
                <button
                  key={k}
                  type="button"
                  className="tv-kb-key"
                  data-tv-key={k}
                  data-autofocus={r === 0 && c === 0 ? "" : undefined}
                  onClick={() => type(k)}
                >
                  {k}
                </button>
              ))}
            </div>
          ))}
        </div>
      </div>

      <div className="tv-search-right" data-tv-results>
        {offline && (
          <div className="tv-search-note">🌐 {t("search.offline")}</div>
        )}

        {rowHits.length > 0 && (
          <div className="tv-search-rows">
            {rowHits.map((id) => (
              <button
                key={id}
                type="button"
                className="search-chip"
                data-row-result={id}
                onClick={() => onOpenRow(id)}
              >
                ☰ {rowNames[id]}
              </button>
            ))}
          </div>
        )}

        {!q && history.length > 0 && (
          <div className="tv-search-rows" data-tv-history>
            <div className="tv-search-label">{t("search.recent")}</div>
            {history.map((h) => (
              <button
                key={h}
                type="button"
                className="search-chip"
                onClick={() => onHistory(h)}
              >
                {h}
              </button>
            ))}
          </div>
        )}

        {!q && history.length === 0 && (
          <div className="tv-search-note">{t("search.tvHint")}</div>
        )}

        {q && !offline && error && (
          <div className="search-error" role="alert">
            <span>{t("search.error")}</span>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={onRetry}
            >
              {t("home.offline.retry")}
            </button>
          </div>
        )}

        {q &&
          !loading &&
          !error &&
          !offline &&
          results.length === 0 &&
          rowHits.length === 0 && (
            <div className="tv-search-note">
              {t("search.noResults", { query })}
            </div>
          )}

        {results.length > 0 && (
          <div className="tv-search-grid" aria-busy={loading || undefined}>
            {results.map((r) => (
              <button
                key={`${r.media_type}_${r.id}`}
                type="button"
                className="tv-search-result"
                data-tv-result={`${r.media_type}_${r.id}`}
                onClick={() => onSelect(r)}
                {...qaProps(r, "search")}
              >
                <span className="tv-search-poster">
                  {r.poster_path ? (
                    <img src={imgUrl(r.poster_path, "w185")} alt="" />
                  ) : (
                    <span>{(r.title || r.name || "?").slice(0, 1)}</span>
                  )}
                </span>
                <span className="tv-search-title">{r.title || r.name}</span>
                <span className="tv-search-meta">
                  {(r.release_date || r.first_air_date || "").slice(0, 4)}
                  {" · "}
                  {r.media_type === "tv"
                    ? t("search.series")
                    : t("search.movie")}
                </span>
              </button>
            ))}
          </div>
        )}

        {q && onMoreResults && !offline && (
          <button
            type="button"
            className="search-more tv-search-more"
            data-more-results
            onClick={onMoreResults}
          >
            {t("search.moreResults", { query: q })} ›
          </button>
        )}
      </div>
    </div>
  );
}
