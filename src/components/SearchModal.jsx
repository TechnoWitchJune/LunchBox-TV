import { useState, useEffect, useRef, useCallback } from "react";
import { pressable } from "../utils/pressable";
import { useDialog } from "../utils/useDialog";
import { getInputDevice } from "../utils/inputDevice";
import { openOsk, OSK_CANCEL_EVENT } from "../utils/osk";
import { tmdbFetch, imgUrl } from "../utils/api";
import { SearchIcon, CloseIcon } from "./Icons";
import { qaProps } from "./quickActions/triggers";
import TvSearch from "./search/TvSearch";
import { BTN } from "../utils/gamepad";
import { useTranslation, Trans } from "react-i18next";
import {
  loadHistory,
  saveHistory,
  pushHistory,
  loadLastQuery,
  saveLastQuery,
} from "../utils/searchHistory";
import { matchRows } from "../utils/homeRows";
import { rowNames } from "../utils/useHomeRows";

export default function SearchModal({
  apiKey,
  onSelect,
  onClose,
  offline,
  initialQuery = "",
  onOpenRow,
  onMoreResults,
}) {
  // Opened from the controller: the TV layout (keyboard beside the
  // results) instead of the pop-up plus the docked on-screen keyboard.
  const [tv] = useState(() => getInputDevice() === "pad");
  const padRef = useRef(null);
  const dialogRef = useDialog(onClose, {
    onPadButton: tv ? (i) => padRef.current?.(i) : null,
  });
  const { t } = useTranslation();
  // A typed key seeds the query; otherwise the last query comes back,
  // selected, so typing replaces it.
  const [query, setQuery] = useState(() => initialQuery || loadLastQuery());
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [history, setHistory] = useState(loadHistory);
  const inputRef = useRef();

  useEffect(() => {
    if (tv) return; // the dialog puts the ring on the "a" key
    const tid = setTimeout(() => {
      const el = inputRef.current;
      if (!el) return;
      el.focus();
      // Opened from the controller: type with the on-screen keyboard.
      if (getInputDevice() === "pad") openOsk(el);
      if (initialQuery) {
        // Carry on typing after what was typed into the top-bar launcher.
        el.setSelectionRange?.(el.value.length, el.value.length);
      } else {
        el.select?.();
      }
    }, 50);
    return () => clearTimeout(tid);
  }, []);

  // Close on the on-screen keyboard (B) leaves the search altogether,
  // rather than stranding the ring on the field.
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    const close = () => onCloseRef.current?.();
    el.addEventListener(OSK_CANCEL_EVENT, close);
    return () => el.removeEventListener(OSK_CANCEL_EVENT, close);
  }, []);

  useEffect(() => {
    saveLastQuery(query);
    if (!query.trim()) {
      setResults([]);
      setError(false);
      return;
    }
    let mounted = true;
    const timer = setTimeout(async () => {
      setLoading(true);
      setError(false);
      try {
        const data = await tmdbFetch(
          `/search/multi?query=${encodeURIComponent(query)}&page=1`,
          apiKey,
        );
        if (mounted) {
          setResults(
            (data.results || [])
              .filter((r) => r.media_type !== "person")
              .slice(0, 12),
          );
        }
      } catch {
        // A failure is an error, not "no results".
        if (mounted) {
          setResults([]);
          setError(true);
        }
      }
      if (mounted) setLoading(false);
    }, 380);
    return () => {
      mounted = false;
      clearTimeout(timer);
    };
  }, [query, apiKey, attempt]);

  const rowHits = onOpenRow ? matchRows(query, rowNames(t)) : [];
  const names = rowNames(t);

  const addToHistory = useCallback((term) => {
    setHistory((prev) => {
      const next = pushHistory(prev, term);
      saveHistory(next);
      return next;
    });
  }, []);

  const removeFromHistory = useCallback((e, term) => {
    e.stopPropagation();
    setHistory((prev) => {
      const next = prev.filter((h) => h !== term);
      saveHistory(next);
      return next;
    });
  }, []);

  const clearHistory = useCallback(() => {
    setHistory([]);
    saveHistory([]);
  }, []);

  const handleSelect = (r) => {
    addToHistory(query);
    onSelect(r);
    onClose();
  };

  const openRow = (id) => {
    onOpenRow(id);
    onClose();
  };

  const moreResults = () => {
    addToHistory(query);
    onMoreResults(query.trim());
    onClose();
  };

  const handleHistoryClick = useCallback(
    (term) => {
      setQuery(term);
      if (!tv) inputRef.current?.focus();
    },
    [tv],
  );

  const handleKey = (e) => {
    if (e.key === "Escape") onClose();
    if (e.key === "Enter" && query.trim()) {
      // Enter opens the full results (or just remembers the query).
      if (onMoreResults) moreResults();
      else addToHistory(query);
    }
  };

  const showHistory = !query && history.length > 0;

  // X deletes, Y types a space, Start opens all the results.
  padRef.current = (i) => {
    if (i === BTN.X) return (setQuery((q) => q.slice(0, -1)), true);
    if (i === BTN.Y) return (setQuery((q) => q + " "), true);
    if (i === BTN.START) {
      if (query.trim() && onMoreResults && !offline) moreResults();
      return true;
    }
    return false;
  };

  if (tv)
    return (
      <div ref={dialogRef} className="modal-overlay tv-search-overlay">
        <TvSearch
          query={query}
          setQuery={setQuery}
          inputRef={inputRef}
          onKeyDown={handleKey}
          offline={offline}
          loading={loading}
          error={error}
          onRetry={() => setAttempt((a) => a + 1)}
          results={results}
          rowHits={rowHits}
          rowNames={names}
          onOpenRow={openRow}
          onSelect={handleSelect}
          onMoreResults={onMoreResults ? moreResults : null}
          history={history}
          onHistory={handleHistoryClick}
        />
      </div>
    );

  return (
    <div
      ref={dialogRef}
      className="modal-overlay"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="search-box">
        <div className="search-input-wrap">
          <SearchIcon />
          <input
            ref={inputRef}
            className="search-input"
            placeholder={t("search.placeholder")}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKey}
          />
          {query ? (
            <button
              className="btn btn-ghost btn-icon"
              onClick={() => setQuery("")}
            >
              <CloseIcon />
            </button>
          ) : (
            <button className="btn btn-ghost btn-icon" onClick={onClose}>
              <CloseIcon />
            </button>
          )}
        </div>

        <div className="search-results">
          {offline && (
            <div
              style={{
                padding: "0.75rem 1.25rem",
                background: "rgba(255,165,0,0.1)",
                borderBottom: "1px solid var(--border)",
                fontSize: "0.8125rem",
                color: "#ff9800",
                display: "flex",
                alignItems: "center",
                gap: "0.5rem",
              }}
            >
              🌐 {t("search.offline")}
            </div>
          )}

          {!offline && loading && (
            <div className="loader">
              <div className="spinner" />
            </div>
          )}

          {rowHits.length > 0 && (
            <div className="search-group" data-group="rows">
              <div className="search-group-title">{t("search.rows")}</div>
              {rowHits.map((id) => (
                <button
                  key={id}
                  type="button"
                  className="search-result search-row-result"
                  data-row-result={id}
                  onClick={() => openRow(id)}
                >
                  <span className="search-row-icon" aria-hidden>
                    ☰
                  </span>
                  <div className="search-result-info">
                    <div className="search-result-title">{names[id]}</div>
                    <div className="search-result-meta">
                      {t("search.rowMeta")}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}

          {!loading && error && !offline && (
            <div className="search-error" role="alert">
              <span>{t("search.error")}</span>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setAttempt((n) => n + 1)}
              >
                {t("home.offline.retry")}
              </button>
            </div>
          )}

          {!loading &&
            !error &&
            query.trim() &&
            results.length === 0 &&
            rowHits.length === 0 && (
              <div className="search-empty">
                {t("search.noResults", { query })}
              </div>
            )}

          {!loading && results.length > 0 && rowHits.length > 0 && (
            <div className="search-group-title">{t("search.titles")}</div>
          )}

          {!loading &&
            results.map((r) => (
              <div
                key={`${r.media_type}_${r.id}`}
                className="search-result"
                {...pressable(() => handleSelect(r))}
                {...qaProps(r, "search")}
              >
                <img
                  src={
                    r.poster_path
                      ? imgUrl(r.poster_path, "w92")
                      : "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='40' height='58'%3E%3Crect fill='%23222' width='40' height='58'/%3E%3C/svg%3E"
                  }
                  alt=""
                />
                <div className="search-result-info">
                  <div className="search-result-title">{r.title || r.name}</div>
                  <div className="search-result-meta">
                    {(r.release_date || r.first_air_date || "").slice(0, 4)}
                    {r.vote_average ? ` · ★ ${r.vote_average.toFixed(1)}` : ""}
                  </div>
                </div>
                <span
                  className={`search-result-type ${r.media_type === "tv" ? "type-tv" : "type-movie"}`}
                >
                  {r.media_type === "tv"
                    ? t("search.series")
                    : t("search.movie")}
                </span>
              </div>
            ))}

          {!loading && query.trim() && onMoreResults && !offline && (
            <button
              type="button"
              className="search-more"
              data-more-results
              onClick={moreResults}
            >
              {t("search.moreResults", { query: query.trim() })} ›
            </button>
          )}

          {showHistory && (
            <div className="search-history">
              <div className="search-history-header">
                <span className="search-history-label">
                  {t("search.recent")}
                </span>
                <button className="search-history-clear" onClick={clearHistory}>
                  {t("search.clearAll")}
                </button>
              </div>
              {history.map((term) => (
                <div
                  key={term}
                  className="search-history-item"
                  {...pressable(() => handleHistoryClick(term))}
                >
                  <span className="search-history-icon">
                    <SearchIcon />
                  </span>
                  <span className="search-history-term">{term}</span>
                  <button
                    className="search-history-remove"
                    onClick={(e) => removeFromHistory(e, term)}
                    title={t("search.remove")}
                  >
                    <CloseIcon />
                  </button>
                </div>
              ))}
            </div>
          )}

          {!query && history.length === 0 && (
            <div className="search-hint">
              <Trans i18nKey="search.hint" components={{ kbd: <kbd /> }} />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
