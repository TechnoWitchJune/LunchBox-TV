// App-wide toast from anywhere (pages without a showToast prop). App listens.
export const TOAST_EVENT = "lunchbox:toast";

/** @param action optional { label, run }, e.g. Undo (§17.4: undo in 1). */
export function toast(msg, action = null) {
  window.dispatchEvent(
    new CustomEvent(TOAST_EVENT, { detail: { msg, action } }),
  );
}
