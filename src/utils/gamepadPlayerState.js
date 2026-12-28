// Tiny shared flag: while a video is actively playing, gamepad input is
// handled entirely inside the <webview> (see playerGamepadScript.js)
//
// TVPage / MoviePage call setPlayerGamepadActive(playing) so the app-wide
// menu navigation (useGamepadNav.js) knows to stay out of the way.
let active = false;
const subs = new Set();

export function setPlayerGamepadActive(value) {
  if (active === !!value) return;
  active = !!value;
  subs.forEach((f) => f(active));
}

export function subscribePlayerGamepad(fn) {
  subs.add(fn);
  return () => subs.delete(fn);
}

export function isPlayerGamepadActive() {
  return active;
}
