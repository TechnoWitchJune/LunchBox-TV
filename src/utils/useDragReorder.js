// Mouse half of the reorder idiom (§17.5 WP7): drag a tile onto another to
// move it there. The controller half is ReorderButtons (Move up / down).
import { useState, useCallback } from "react";
import { moveItem } from "../components/ReorderButtons";

/**
 * @param keys       current order
 * @param onReorder  (newKeys) => void
 * @returns (key, index) => props for the draggable tile
 */
export function useDragReorder(keys, onReorder, enabled = true) {
  const [dragKey, setDragKey] = useState(null);
  return useCallback(
    (key, index) =>
      enabled
        ? {
            draggable: true,
            "data-dragging": dragKey === key ? "true" : undefined,
            onDragStart: (e) => {
              setDragKey(key);
              e.dataTransfer.effectAllowed = "move";
              e.dataTransfer.setData("text/plain", String(key));
            },
            onDragOver: (e) => {
              if (dragKey != null) e.preventDefault();
            },
            onDrop: (e) => {
              e.preventDefault();
              const from = keys.indexOf(dragKey);
              if (from >= 0 && from !== index)
                onReorder(moveItem(keys, from, index));
              setDragKey(null);
            },
            onDragEnd: () => setDragKey(null),
          }
        : {},
    [keys, onReorder, enabled, dragKey],
  );
}
