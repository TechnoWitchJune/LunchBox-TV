// The search page's filter bar, drawn from the registry in
// utils/searchFilters.js: a button per filter (opening a small pop-over),
// a pill per active filter (× removes it), Clear all, and Sort.
// A new filter needs only its registry entry and, for a new `kind`, an
// editor below.
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useModalBehavior } from "../../utils/useModalBehavior";
import {
  FILTERS,
  SORTS,
  DECADES,
  activeFilters,
} from "../../utils/searchFilters";

const languageName = (code, locale) => {
  try {
    return new Intl.DisplayNames([locale], { type: "language" }).of(code);
  } catch {
    return code;
  }
};

/** Human text for an active filter's pill. */
function describe(f, v, t, locale) {
  switch (f.id) {
    case "person":
      return t("searchPage.filters.withPerson", { name: v.name });
    case "genres":
      return v.map((g) => g.name).join(" + ");
    case "year":
      if (v.from && v.to)
        return v.from === v.to ? String(v.from) : `${v.from}–${v.to}`;
      return v.from
        ? t("searchPage.filters.yearFrom", { year: v.from })
        : t("searchPage.filters.yearTo", { year: v.to });
    case "rating":
      return t("searchPage.filters.ratingAtLeast", { n: v });
    case "language":
      return languageName(v, locale);
    case "hideWatched":
      return t("searchPage.filters.hideWatched");
    default:
      return f.id;
  }
}

export default function FilterBar({
  type,
  filters,
  onChange, // (id, value | undefined)
  onClearAll,
  sort,
  sorts, // sort ids available here
  onSort,
  genres, // genreOptions(type, lists)
}) {
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useState(null); // { id, el }
  const active = activeFilters(filters);
  const editable = FILTERS.filter(
    (f) => f.kind !== "person" && (f.id !== "genres" || genres.length),
  );
  if (type === "person") return null;

  const toggle = (id, el) => setOpen((o) => (o?.id === id ? null : { id, el }));

  return (
    <div className="search-filters" data-filter-bar>
      <div className="search-filter-buttons">
        {editable.map((f) => {
          const on = f.active(filters[f.id]);
          if (f.kind === "toggle")
            return (
              <button
                key={f.id}
                type="button"
                className={`search-filter-btn${on ? " is-on" : ""}`}
                aria-pressed={on}
                data-filter={f.id}
                onClick={() => onChange(f.id, on ? undefined : true)}
              >
                {t(`searchPage.filters.${f.id}`)}
              </button>
            );
          const count = f.id === "genres" && on ? filters.genres.length : 0;
          return (
            <button
              key={f.id}
              type="button"
              className={`search-filter-btn${on ? " is-on" : ""}`}
              aria-haspopup="dialog"
              aria-expanded={open?.id === f.id}
              data-filter={f.id}
              onClick={(e) => toggle(f.id, e.currentTarget)}
            >
              {t(`searchPage.filters.${f.id}`)}
              {count ? ` (${count})` : ""} ▾
            </button>
          );
        })}
        <button
          type="button"
          className="search-filter-btn search-sort-btn"
          aria-haspopup="dialog"
          aria-expanded={open?.id === "sort"}
          data-filter="sort"
          onClick={(e) => toggle("sort", e.currentTarget)}
        >
          {t("searchPage.sortBy")}: {t(`searchPage.sorts.${sort}`)} ▾
        </button>
      </div>

      {active.length > 0 && (
        <div className="search-filter-pills" data-filter-pills>
          {active.map(([f, v]) => (
            <button
              key={f.id}
              type="button"
              className="search-filter-pill"
              data-filter-pill={f.id}
              aria-label={t("searchPage.filters.remove", {
                what: describe(f, v, t, i18n.language),
              })}
              onClick={() => onChange(f.id, undefined)}
            >
              {describe(f, v, t, i18n.language)} <span aria-hidden>×</span>
            </button>
          ))}
          <button
            type="button"
            className="btn btn-ghost search-filter-clear"
            data-filter-clear
            onClick={onClearAll}
          >
            {t("searchPage.filters.clearAll")}
          </button>
        </div>
      )}

      {open && (
        <FilterPopover
          anchorEl={open.el}
          title={
            open.id === "sort"
              ? t("searchPage.sortBy")
              : t(`searchPage.filters.${open.id}`)
          }
          onClose={() => setOpen(null)}
        >
          {open.id === "sort" ? (
            <ChoiceList
              options={sorts}
              value={sort}
              label={(id) => t(`searchPage.sorts.${id}`)}
              attr="data-sort"
              onPick={(id) => {
                onSort(id);
                setOpen(null);
              }}
            />
          ) : (
            <FilterEditor
              f={FILTERS.find((x) => x.id === open.id)}
              value={filters[open.id]}
              genres={genres}
              onChange={(v) => onChange(open.id, v)}
              onDone={() => setOpen(null)}
            />
          )}
        </FilterPopover>
      )}
    </div>
  );
}

export const SORT_IDS = SORTS.map((s) => s.id);

/** The editor for one filter kind. */
function FilterEditor({ f, value, genres, onChange, onDone }) {
  const { t, i18n } = useTranslation();
  if (f.kind === "multi") {
    const picked = new Set((value || []).map((g) => g.name));
    return (
      <div className="search-chips search-filter-options">
        {genres.map((g) => (
          <button
            key={g.name}
            type="button"
            className={`search-chip${picked.has(g.name) ? " active" : ""}`}
            aria-pressed={picked.has(g.name)}
            data-genre={g.name}
            onClick={() => {
              const next = picked.has(g.name)
                ? (value || []).filter((x) => x.name !== g.name)
                : [...(value || []), g];
              onChange(next.length ? next : undefined);
            }}
          >
            {g.name}
          </button>
        ))}
      </div>
    );
  }
  if (f.kind === "choice") {
    const label = (o) =>
      f.id === "rating"
        ? t("searchPage.filters.ratingAtLeast", { n: o })
        : languageName(o, i18n.language);
    return (
      <ChoiceList
        options={[null, ...f.options]}
        value={value ?? null}
        label={(o) => (o == null ? t("searchPage.filters.any") : label(o))}
        attr={`data-${f.id}`}
        onPick={(o) => {
          onChange(o ?? undefined);
          onDone();
        }}
      />
    );
  }
  if (f.kind === "year")
    return <YearEditor value={value} onChange={onChange} />;
  return null;
}

function YearEditor({ value, onChange }) {
  const { t } = useTranslation();
  const v = value || {};
  const set = (next) =>
    onChange(next.from || next.to ? { ...next } : undefined);
  const num = (s) => {
    const n = Number(String(s).slice(0, 4));
    return n >= 1870 && n <= 2100 ? n : undefined;
  };
  return (
    <div className="search-year">
      <div className="search-chips">
        {DECADES.map((d) => {
          const on = v.from === d && v.to === d + 9;
          return (
            <button
              key={d}
              type="button"
              className={`search-chip${on ? " active" : ""}`}
              aria-pressed={on}
              data-decade={d}
              onClick={() => set(on ? {} : { from: d, to: d + 9 })}
            >
              {t("searchPage.filters.decade", { decade: d })}
            </button>
          );
        })}
      </div>
      <div className="search-year-range">
        <label>
          {t("searchPage.filters.from")}
          <input
            className="apikey-input"
            inputMode="numeric"
            placeholder="1990"
            defaultValue={v.from || ""}
            data-year-from
            onChange={(e) => set({ ...v, from: num(e.target.value) })}
          />
        </label>
        <label>
          {t("searchPage.filters.to")}
          <input
            className="apikey-input"
            inputMode="numeric"
            placeholder="2026"
            defaultValue={v.to || ""}
            data-year-to
            onChange={(e) => set({ ...v, to: num(e.target.value) })}
          />
        </label>
      </div>
    </div>
  );
}

function ChoiceList({ options, value, label, attr, onPick }) {
  return (
    <div className="search-choice-list" role="listbox">
      {options.map((o) => (
        <button
          key={String(o)}
          type="button"
          role="option"
          aria-selected={o === value}
          className={`search-choice${o === value ? " active" : ""}`}
          {...{ [attr]: o ?? "any" }}
          onClick={() => onPick(o)}
        >
          {label(o)}
        </button>
      ))}
    </div>
  );
}

/** A small pop-over under its button; Esc / B / outside click closes. */
function FilterPopover({ anchorEl, title, onClose, children }) {
  const { t } = useTranslation();
  const ref = useRef(null);
  const [pos, setPos] = useState({ left: 0, top: 0 });
  useModalBehavior(onClose);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !anchorEl) return;
    const a = anchorEl.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    const m = 8;
    let top = a.bottom + 6;
    if (top + r.height > window.innerHeight - m)
      top = Math.max(m, a.top - r.height - 6);
    setPos({
      left: Math.max(m, Math.min(a.left, window.innerWidth - r.width - m)),
      top,
    });
    el.querySelector("button, input")?.focus({ preventScroll: true });
  }, [anchorEl]);
  const style = useMemo(() => ({ left: pos.left, top: pos.top }), [pos]);
  return (
    <div
      className="qa-overlay"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        ref={ref}
        className="search-popover"
        role="dialog"
        aria-label={title}
        style={style}
        data-filter-popover
      >
        <div className="qa-menu-head">
          <span className="qa-menu-title">{title}</span>
          <button
            type="button"
            className="qa-menu-close"
            data-gamepad-close
            aria-label={t("actions.close")}
            onClick={onClose}
          >
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
