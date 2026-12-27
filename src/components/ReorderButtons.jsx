import { useTranslation } from "react-i18next";

/** Move a list item one step (§17.5 WP7's reorder idiom; mouse can drag). */
export function moveItem(list, from, to) {
  if (to < 0 || to >= list.length || from === to) return list;
  const next = [...list];
  const [x] = next.splice(from, 1);
  next.splice(to, 0, x);
  return next;
}

export default function ReorderButtons({ index, count, onMove, label }) {
  const { t } = useTranslation();
  return (
    <span className="reorder-buttons">
      <button
        type="button"
        className="reorder-btn"
        disabled={index === 0}
        aria-label={t("reorder.up", { name: label })}
        title={t("reorder.upShort")}
        onClick={(e) => {
          e.stopPropagation();
          onMove(index, index - 1);
        }}
      >
        ▲
      </button>
      <button
        type="button"
        className="reorder-btn"
        disabled={index === count - 1}
        aria-label={t("reorder.down", { name: label })}
        title={t("reorder.downShort")}
        onClick={(e) => {
          e.stopPropagation();
          onMove(index, index + 1);
        }}
      >
        ▼
      </button>
    </span>
  );
}
