// The one gamepad input core (design §9.1). Pure: feed it the pads, the
// time and whether the window has focus; it returns input events. The app's
// loop (gamepad.js) and the script injected into the player <webview>
// (playerGamepadScript.js) both run THIS function. The player script embeds
// its source with Function.prototype.toString, so it must stay
// self-contained: no imports, no references to anything outside it.
//
//   const reader = createPadReader();
//   reader.step(navigator.getGamepads(), performance.now(), document.hasFocus())
//     → [{ type: "down" | "up", button, pad }, { type: "dir", dir, pad },
//        { type: "connected", value }]
//
// - Hysteretic stick deadzone: a direction engages past 0.50 and holds until
//   the stick falls back under 0.32 (no chatter at the boundary).
// - Repeat: a held direction fires again after 320 ms, then every 105 ms.
// - Every connected pad works; the most recently used one steers directions.
// - Focus gate: while the window isn't focused nothing is emitted (the
//   Gamepad API reports pads to unfocused apps too, so this stops the app
//   reacting while you play a game). Buttons already down when focus comes
//   back count as held, not as new presses.
export function createPadReader(options) {
  var o = options || {};
  var ENTER = o.enter != null ? o.enter : 0.5;
  var EXIT = o.exit != null ? o.exit : 0.32;
  var DELAY = o.repeatDelay != null ? o.repeatDelay : 320;
  var RATE = o.repeatRate != null ? o.repeatRate : 105;
  var UP = 12,
    DOWN = 13,
    LEFT = 14,
    RIGHT = 15;

  var prev = {}; // pad index → pressed[]
  var stick = {}; // pad index → { x: -1|0|1, y: -1|0|1 } (hysteretic)
  var lastUsed = {}; // pad index → time of its last new press / stick push
  var held = null; // { dir, next }
  var connected = false;
  var hadFocus = true;

  function isDown(b) {
    return !!(b && (b.pressed || (b.value || 0) > 0.5));
  }
  // Hysteresis on one axis: -1 / 0 / 1.
  function axis(v, was) {
    var a = Math.abs(v);
    if (was !== 0 && a >= EXIT && Math.sign(v) === was) return was;
    if (a > ENTER) return v > 0 ? 1 : -1;
    return 0;
  }
  function dirOf(pad, s) {
    var b = pad.buttons;
    if (isDown(b[UP]) || s.y < 0) return "up";
    if (isDown(b[DOWN]) || s.y > 0) return "down";
    if (isDown(b[LEFT]) || s.x < 0) return "left";
    if (isDown(b[RIGHT]) || s.x > 0) return "right";
    return null;
  }

  function step(pads, now, focused) {
    var out = [];
    var list = [];
    for (var i = 0; i < (pads ? pads.length : 0); i++) {
      var p = pads[i];
      if (p && p.connected !== false) list.push(p);
    }
    var isConn = list.length > 0;
    if (isConn !== connected) {
      connected = isConn;
      out.push({ type: "connected", value: isConn });
    }
    var focus = focused !== false;
    var refocused = focus && !hadFocus;
    hadFocus = focus;

    var seen = {};
    for (var k = 0; k < list.length; k++) {
      var pad = list[k];
      var id = pad.index != null ? pad.index : k;
      seen[id] = true;
      // A pad this reader hasn't seen yet (just started, e.g. a screen
      // remounted mid-press, or plugged in): what's down is held, not new.
      var firstSight = !prev[id];
      var before = prev[id] || [];
      var now_ = [];
      var fresh = false;
      for (var bi = 0; bi < pad.buttons.length; bi++) {
        var d = isDown(pad.buttons[bi]);
        now_[bi] = d;
        if (d && !before[bi]) fresh = true;
        if (!focus || refocused || firstSight) continue;
        if (d && !before[bi]) out.push({ type: "down", button: bi, pad: id });
        if (!d && before[bi]) out.push({ type: "up", button: bi, pad: id });
      }
      prev[id] = now_;
      var was = stick[id] || { x: 0, y: 0 };
      var ax = pad.axes || [];
      var s = { x: axis(ax[0] || 0, was.x), y: axis(ax[1] || 0, was.y) };
      if ((s.x && s.x !== was.x) || (s.y && s.y !== was.y)) fresh = true;
      stick[id] = s;
      if (fresh || lastUsed[id] == null) lastUsed[id] = fresh ? now : -1;
    }
    for (var key in prev)
      if (!seen[key]) {
        delete prev[key];
        delete stick[key];
        delete lastUsed[key];
      }
    // The most recently used pad steers directions.
    var active = null;
    for (var key2 in lastUsed)
      if (active == null || lastUsed[key2] > lastUsed[active]) active = key2;

    if (!focus) {
      held = null;
      return out;
    }
    var pad2 = null;
    for (var m = 0; m < list.length; m++) {
      var pid = list[m].index != null ? list[m].index : m;
      if (String(pid) === active) pad2 = list[m];
    }
    var dir = pad2 ? dirOf(pad2, stick[active]) : null;
    if (!dir) {
      held = null;
    } else if (refocused) {
      held = { dir: dir, next: now + DELAY }; // already held: no press
    } else if (!held || held.dir !== dir) {
      held = { dir: dir, next: now + DELAY };
      out.push({ type: "dir", dir: dir, pad: Number(active) });
    } else if (now >= held.next) {
      held.next = now + RATE;
      out.push({ type: "dir", dir: dir, pad: Number(active) });
    }
    return out;
  }

  return { step: step };
}
