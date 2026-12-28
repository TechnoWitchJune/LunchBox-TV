// Main process: runs a controller action (queued by the injected player
// pad loop, playerGamepadScript.js) on the <video> of a nested player's
// frame. Built with JSON/Number only: nothing from the guest is spliced in.
/** Runs a queued action on the <video> of the frame it's in (main process,
 *  every frame of a nested player; true where it found the video). */
const videoActionJs = (a, v) => {
  const n = Number(v) || 0;
  return `(() => {
  var vid = document.querySelector('video'); if (!vid) return false;
  var a = ${JSON.stringify(String(a))}, n = ${n}, msg = '';
  if (a === 'toggle') { if (vid.paused) { vid.play(); msg = 'Play'; } else { vid.pause(); msg = 'Pause'; } }
  else if (a === 'seek') { vid.currentTime = Math.max(0, Math.min(vid.duration || 1e9, vid.currentTime + n)); msg = (n > 0 ? 'Skip +' : 'Skip -') + Math.abs(n) + 's'; }
  else if (a === 'volume') { vid.muted = false; vid.volume = Math.max(0, Math.min(1, vid.volume + n)); msg = 'Volume ' + Math.round(vid.volume * 100) + '%'; }
  else if (a === 'fullscreen') { if (document.fullscreenElement) document.exitFullscreen().catch(function(){}); else if (vid.requestFullscreen) vid.requestFullscreen().catch(function(){}); }
  else return false;
  if (msg) {
    var el = window.__lbxToast;
    if (!el) { el = window.__lbxToast = document.createElement('div');
      el.style.cssText = 'position:fixed;bottom:24px;left:50%;transform:translateX(-50%);background:rgba(0,0,0,.78);color:#fff;padding:8px 16px;border-radius:8px;font:600 12px system-ui,sans-serif;z-index:2147483647;pointer-events:none;transition:opacity .2s';
      document.documentElement.appendChild(el); }
    el.textContent = msg; el.style.opacity = '1'; clearTimeout(el._t);
    el._t = setTimeout(function(){ el.style.opacity = '0'; }, 900);
  }
  return true; })()`;
};

module.exports = {
  videoActionJs,
  VIDEO_ACTIONS: new Set(["toggle", "seek", "volume", "fullscreen"]),
};
