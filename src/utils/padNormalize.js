// ── Raw controller layouts → the standard one (Phase 4) ───────────────────────
// While mpv is in front the app is in the background. On macOS the system
// then stops giving the app the controller through GameController (which
// Chromium reports as mapping "standard") and only the raw HID layout comes
// through (mapping ""): an Xbox pad's Y arrives as button 4, LB/RB as 6/7,
// the D-pad as one "hat" axis. This turns such a pad back into the standard
// layout (buttons 0–16, D-pad 12–15) so padReader / padAction work as usual.

// Raw button index → standard index, per family (from SDL's / Chromium's
// tables for these pads over Bluetooth HID).
const LAYOUTS = {
  // Xbox One S / Series over Bluetooth, and most DirectInput pads (8BitDo
  // in D-mode): gaps at 2, 5, 8, 9.
  xbox: {
    0: 0,
    1: 1,
    3: 2,
    4: 3,
    6: 4,
    7: 5,
    10: 8,
    11: 9,
    12: 16,
    13: 10,
    14: 11,
  },
  // DualShock 4 / DualSense: Square, Cross, Circle, Triangle, L1, R1, L2,
  // R2, Share, Options, L3, R3, PS.
  sony: {
    0: 2,
    1: 0,
    2: 1,
    3: 3,
    4: 4,
    5: 5,
    6: 6,
    7: 7,
    8: 8,
    9: 9,
    10: 10,
    11: 11,
    12: 16,
  },
  // Switch Pro: B, A, Y, X, L, R, ZL, ZR, −, +, LS, RS, Home (positions
  // follow the Xbox layout: Nintendo's B is where Xbox's A is).
  nintendo: {
    0: 0,
    1: 1,
    2: 2,
    3: 3,
    4: 4,
    5: 5,
    6: 6,
    7: 7,
    8: 8,
    9: 9,
    10: 10,
    11: 11,
    12: 16,
  },
};

export function layoutFor(id = "") {
  const s = String(id).toLowerCase();
  if (
    /054c|sony|dualshock|dualsense|wireless controller \(/.test(s) &&
    !/045e|xbox/.test(s)
  )
    return "sony";
  if (/057e|nintendo|pro controller|joy-con/.test(s)) return "nintendo";
  return "xbox";
}

/**
 * A hat switch as one axis (-1 … 1 in 8 steps from "up" clockwise; anything
 * outside, typically 1.29, is centred) → { up, down, left, right }.
 */
export function hatDirs(v) {
  const none = { up: false, down: false, left: false, right: false };
  if (typeof v !== "number" || v < -1.05 || v > 1.05) return none;
  const i = Math.round(((v + 1) * 7) / 2); // 0 up, 1 up-right, … 7 up-left
  return {
    up: i === 7 || i === 0 || i === 1,
    right: i >= 1 && i <= 3,
    down: i >= 3 && i <= 5,
    left: i >= 5 && i <= 7,
  };
}

// Which axis holds the hat: Chromium on macOS puts it at 9; else the first
// axis past the sticks that sits at the "centred" value.
function hatAxis(axes) {
  if (axes.length > 9 && typeof axes[9] === "number") return 9;
  for (let i = 4; i < axes.length; i++)
    if (axes[i] > 1.1 && axes[i] < 1.5) return i;
  return -1;
}

const PRESSED = { pressed: true, touched: true, value: 1 };
const RELEASED = { pressed: false, touched: false, value: 0 };

/**
 * The pad in the standard layout. Standard pads come back as they are.
 * @returns {{ pad, unmapped: number[] }} unmapped: raw buttons pressed now
 *   that this layout doesn't know (for a "button N isn't mapped" hint)
 */
export function normalizePad(pad) {
  if (!pad || pad.mapping === "standard") return { pad, unmapped: [] };
  const table = LAYOUTS[layoutFor(pad.id)];
  const buttons = Array.from({ length: 17 }, () => RELEASED);
  const unmapped = [];
  (pad.buttons || []).forEach((b, raw) => {
    const down = !!(b && (b.pressed || (b.value || 0) > 0.5));
    const std = table[raw];
    if (std == null) {
      if (down) unmapped.push(raw);
      return;
    }
    if (down) buttons[std] = PRESSED;
  });
  const axes = pad.axes || [];
  const h = hatAxis(axes);
  if (h >= 0) {
    const d = hatDirs(axes[h]);
    if (d.up) buttons[12] = PRESSED;
    if (d.down) buttons[13] = PRESSED;
    if (d.left) buttons[14] = PRESSED;
    if (d.right) buttons[15] = PRESSED;
  }
  return {
    pad: {
      id: pad.id,
      index: pad.index,
      connected: pad.connected,
      timestamp: pad.timestamp,
      mapping: "standard",
      // The sticks stay on axes 0–3 in both layouts.
      axes: axes.slice(0, 4),
      buttons,
    },
    unmapped,
  };
}
