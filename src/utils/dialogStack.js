// ── The dialog stack (Phase 2 WP3) ───────────────────────────────────────────
// Every open dialog (modal, pop-up menu, pop-over) registers here, newest
// last. No dependencies, so the focus engine can read it: the controller
// ring is scoped to the top dialog's root, and B closes the top dialog.
// See useDialog.js for the hook components use.

const stack = [];
const subs = new Set();
const notify = () => subs.forEach((f) => f());

/** Called whenever a dialog opens or closes. */
export function subscribeDialogs(fn) {
  subs.add(fn);
  return () => subs.delete(fn);
}

/** z-index for the dialog at `depth` (0 = first open). Above the page,
 *  the fullscreen player (9999) and every legacy overlay; toasts sit higher
 *  still (--z-toast). */
export const dialogZ = (depth) => 10000 + depth * 10;

export function pushDialog(entry) {
  stack.push(entry);
  notify();
  return () => {
    const i = stack.indexOf(entry);
    if (i >= 0) stack.splice(i, 1);
    notify();
  };
}

export const topDialog = () => stack[stack.length - 1] || null;
export const isTopDialog = (entry) => topDialog() === entry;
export const dialogDepth = (entry) => stack.indexOf(entry);
export const dialogCount = () => stack.length;

/** The element the controller ring is confined to, or null for the page. */
export function topDialogRoot() {
  for (let i = stack.length - 1; i >= 0; i--) {
    const el = stack[i].root();
    if (el?.isConnected) return el;
  }
  return null;
}

/** B / Esc on the top dialog. Returns false when no dialog is open. */
export function closeTopDialog() {
  const top = topDialog();
  if (!top) return false;
  top.close();
  return true;
}
