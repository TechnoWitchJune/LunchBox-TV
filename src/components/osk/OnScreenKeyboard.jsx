// The on-screen keyboard (Phase 2 WP5, design §9.2): types into whatever
// text field opened it, with a controller. A dialog docked at the bottom, so
// the field and its live results (search) stay visible above it.
//
//   D-pad / stick  move between keys      A  press the key
//   X  backspace   Y  space               LB / RB  move the caret
//   Start  done    B  close (keeps what you typed)
//
// A physical keyboard types into it too. Layouts: text, base32 (§16.1).
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useDialog } from "../../utils/useDialog";
import { moveGamepadFocus } from "../../utils/focusEngine";
import { BTN } from "../../utils/gamepad";
import { applyKey } from "../../utils/oskEdit";
import { useOsk, closeOsk, writeField, submitField } from "../../utils/osk";
import { LAYOUTS } from "./layouts";

export default function OnScreenKeyboard() {
  const osk = useOsk();
  if (!osk?.target?.isConnected) return null;
  return <Keyboard target={osk.target} layout={osk.layout} />;
}

const WIDE = {
  space: 4,
  shift: 1.5,
  symbols: 1.5,
  letters: 1.5,
  backspace: 1.5,
  done: 1.5,
  enter: 1.5,
};

function Keyboard({ target, layout }) {
  const { t } = useTranslation();
  const L = LAYOUTS[layout] || LAYOUTS.text;
  const [page, setPage] = useState("letters");
  const [shift, setShift] = useState(false);
  const [st, setSt] = useState(() => ({
    value: target.value || "",
    // Always at the end: from the couch you can't see the field's own caret.
    caret: (target.value || "").length,
  }));
  const stRef = useRef(st);
  const maxLength = target.maxLength > 0 ? target.maxLength : undefined;
  const isSearch =
    target.type === "search" ||
    target.enterKeyHint === "search" ||
    target.classList.contains("search-input");

  const apply = (key) => {
    const next = applyKey(stRef.current, key, { filter: L.filter, maxLength });
    stRef.current = next;
    setSt(next);
    writeField(target, next.value, next.caret);
  };

  const press = (k) => {
    if (k === "shift") return setShift((s) => !s);
    if (k === "symbols" || k === "letters") return setPage(k);
    if (k === "done") return closeOsk();
    if (k === "enter") {
      closeOsk();
      submitField(target);
      return;
    }
    if (k.length === 1) {
      apply(shift ? k.toUpperCase() : k);
      if (shift) setShift(false);
      return;
    }
    apply(k); // space, backspace, left, right
  };

  const dialogRef = useDialog(closeOsk, {
    returnFocus: target,
    onPadButton: (i) => {
      if (i === BTN.X) apply("backspace");
      else if (i === BTN.Y) apply("space");
      else if (i === BTN.LB) apply("left");
      else if (i === BTN.RB) apply("right");
      else if (i === BTN.START) closeOsk();
      else return i === BTN.BACK; // View does nothing here
      return true;
    },
    // UP past the top row leaves the keyboard: back to the field, then on
    // into what's under it (a search box's live results), so picking a
    // result costs a move rather than an extra Done.
    onEdge: (dir) => {
      if (dir !== "up") return;
      closeOsk();
      // After useDialog has put the ring back on the field.
      setTimeout(() => moveGamepadFocus("down"), 50);
    },
  });

  // A real keyboard types too (letters would otherwise go nowhere).
  const onKeyDown = (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === "Backspace") {
      e.preventDefault();
      apply("backspace");
    } else if (e.key.length === 1) {
      e.preventDefault();
      apply(e.key === " " ? "space" : e.key);
    }
  };

  const rows = L.pages[page] || L.pages.letters;
  // Enter on every field (a playlist name has no other way to submit);
  // on a search box it reads "Search".
  const actionRow = (row) =>
    row.includes("done") && !row.includes("enter")
      ? [...row.slice(0, -1), "enter", "done"]
      : row;
  const label = (k) => {
    if (k.length === 1) return shift ? k.toUpperCase() : k;
    if (k === "enter") return isSearch ? t("osk.search") : t("osk.enter");
    return t(`osk.${k}`);
  };

  const before = st.value.slice(0, st.caret);
  const after = st.value.slice(st.caret);
  return (
    <div
      ref={dialogRef}
      className="osk"
      role="dialog"
      aria-label={t("osk.label")}
      onKeyDown={onKeyDown}
    >
      <div className="osk-preview" aria-live="polite">
        {st.value ? (
          <>
            <span>{before}</span>
            <span className="osk-caret" aria-hidden="true" />
            <span>{after}</span>
          </>
        ) : (
          <span className="osk-placeholder">
            {target.placeholder || t("osk.placeholder")}
            <span className="osk-caret" aria-hidden="true" />
          </span>
        )}
      </div>
      <div className="osk-keys">
        {rows.map((row, r) => (
          <div className="osk-row" key={`${page}-${r}`}>
            {(r === rows.length - 1 ? actionRow(row) : row).map((k, c) => (
              <button
                key={k}
                type="button"
                className={`osk-key${k.length > 1 ? " osk-key--action" : ""}${k === "shift" && shift ? " osk-key--on" : ""}`}
                style={{ flexGrow: WIDE[k] || 1 }}
                data-osk-key={k}
                data-autofocus={r === 1 && c === 0 ? "" : undefined}
                aria-pressed={k === "shift" ? shift : undefined}
                onClick={() => press(k)}
              >
                {label(k)}
              </button>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
