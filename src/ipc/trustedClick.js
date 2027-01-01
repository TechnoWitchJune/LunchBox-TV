// A click that reaches players nested in cross-site frames (Phase 4 F2).
//
// webContents.sendInputEvent() clicks never reached the play button of
// players that sit in a cross-site iframe (VidSrc's vsembed, Frembed,
// KinoHub): the page stayed on its poster, so the stream search never got a
// stream from them (0 of 86 titles on the 2027-01-01 coverage panel). The
// same click sent through the DevTools protocol (Input.dispatchMouseEvent)
// is routed by Chromium's input pipeline like a real mouse, into whichever
// frame is under the point, and it starts them.
//
// The debugger is attached only for the click and detached straight after.
// It can't attach while DevTools is open on the page (only one client), so
// the caller falls back to sendInputEvent then.

/**
 * Left click at (x, y) in the page's CSS pixels through the DevTools
 * protocol. Resolves true when sent; throws when the debugger can't be used.
 * @param {Electron.WebContents} wc
 */
async function trustedClick(wc, x, y) {
  const dbg = wc.debugger;
  let attachedHere = false;
  if (!dbg.isAttached()) {
    dbg.attach("1.3");
    attachedHere = true;
  }
  try {
    const base = { x, y, modifiers: 0 };
    await dbg.sendCommand("Input.dispatchMouseEvent", {
      ...base,
      type: "mouseMoved",
      button: "none",
    });
    for (const type of ["mousePressed", "mouseReleased"]) {
      await dbg.sendCommand("Input.dispatchMouseEvent", {
        ...base,
        type,
        button: "left",
        buttons: type === "mousePressed" ? 1 : 0,
        clickCount: 1,
      });
    }
    return true;
  } finally {
    if (attachedHere) {
      try {
        dbg.detach();
      } catch {}
    }
  }
}

/** The old way: synthetic events on the page (top frame only in practice). */
function inputEventClick(wc, x, y) {
  wc.sendInputEvent({ type: "mouseMove", x, y });
  wc.sendInputEvent({ type: "mouseDown", x, y, button: "left", clickCount: 1 });
  wc.sendInputEvent({ type: "mouseUp", x, y, button: "left", clickCount: 1 });
  return true;
}

/** Click at (x, y): the DevTools protocol if possible, else input events. */
async function clickAt(wc, x, y) {
  wc.focus();
  try {
    return await trustedClick(wc, x, y);
  } catch {
    return inputEventClick(wc, x, y);
  }
}

module.exports = { clickAt, trustedClick, inputEventClick };
