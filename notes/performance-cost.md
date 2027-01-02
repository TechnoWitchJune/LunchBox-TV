# Performance cost of LunchBox TV (as of 2026-12-27, `phase-2` working tree)

What it costs to run the app as it is, measured on a Mac and projected onto the
cheap hardware we want to target: Raspberry Pi 4 / 5 and low-end mini PCs.

**Short version**
- **RAM:** the app needs about **450–650 MB** while browsing and **600–800 MB** while
  playing. That's mostly the Chromium/Electron baseline; our own JavaScript heap is only
  10–15 MB. With the OS and desktop on top, **2 GB is the bare minimum and 4 GB is the
  realistic floor**.
- **Idle CPU is the big problem, and it's fixable.** Sitting on Home doing nothing uses
  about **30% of one Apple M3 Max core**, which projects to **one or more full cores on a
  Pi 4**. Two things cause nearly all of it:
  1. the **seasonal snow animation** on the logo (Dec 20 – Jan 5; Halloween has its own),
     which forces a new frame on every screen refresh;
  2. the **gamepad polling loop**, which runs `requestAnimationFrame` every frame even
     with no controller connected.

  With both off, idle drops to **about 1% of a core**. Until they're fixed, users can turn
  on **Reduce animations**, which already stops the snow.
- **Playback:** our own cost is modest. The real constraint on a Pi is **video decoding**:
  stock Electron decodes H.264 in software on both Pi 4 and Pi 5 (the Pi 5 has no H.264
  hardware decoder). Expect **720p to be fine on a Pi 4 and 1080p to be fine on a Pi 5**.
  1080p on a Pi 4 will probably drop frames.
- **Recommended hardware:** **Pi 5 (4 GB or more)** or an **Intel N100-class mini PC
  (8 GB)**. A Pi 4 with 4 GB is usable after the two idle fixes, at 720p. Pi 3 and Zero 2 W
  aren't viable.
- **Packaging gap:** the Linux build only targets **x64**. A Pi needs `arm64` targets
  added to `package.json → build.linux`.

---

## 1. How it was measured

- **Machine:** Apple M3 Max (14 cores), macOS 26.7.5, Electron 45.2.1, built `dist/`.
- **Window:** a 1920×1080 viewport at device-pixel ratio 1 (CDP device-metrics override),
  so it renders the pixel count of a 1080p TV rather than the Mac's Retina 2×. The display
  refreshes at **120 Hz**, so animation-driven costs here are about **2× what a 60 Hz TV
  would see**. That's taken into account in the projections.
- **Scenario:** `tools/scenarios/perf.mjs`, run with `tools/drive.mjs` on a throwaway
  profile. No network: TMDB answers and a 342×513 poster JPEG come from fixtures. A local
  page with a `<video>` stands in for the embed site. Phases:
  - startup;
  - idle on Home;
  - browsing rows with the arrow keys (4 presses/s);
  - a details page;
  - 720p (2.5 Mb/s) and 1080p (5 Mb/s) H.264/AAC playback, 30 fps;
  - Home after 7 play → back cycles (a leak check).

  Each phase is 30 s (20 s in the clean re-runs).
- **CPU** is the CPU time each process used during the phase (from `ps`), divided by
  wall-clock time. So **100% = one core fully busy**.
- **Memory** is the sum of RSS over every process of the app. That **over-counts shared
  pages**; macOS `footprint` was sampled too, but it jumps around a lot, so RSS is used as
  the steady, slightly pessimistic figure.
- **Variants:**
  - Low-RAM mode on (the default) and off (`LUNCHBOX_LOW_RAM=0`);
  - "neither": snow stopped and controller support off;
  - software video decode (`--disable-accelerated-video-decode`).
- **Raw results:** `tools/out/perf-*.json`.
- **What a stand-in can't show:** real embed pages are heavier than a bare `<video>` (the
  site's player JavaScript, HLS segment fetching, and ads, which we block). So the
  playback numbers are a **lower bound**.

## 2. Measured results (M3 Max, Low-RAM mode on = default)

### Startup
| | Time |
|---|---|
| Quit → relaunch → rail + top bar on screen (warm disk cache) | **0.95–1.4 s** |
| Renderer's own clock: navigation → app shell | ~1.6 s |
| Page reload → 12+ posters decoded on Home | **0.7 s** |

### CPU and memory per phase
| Phase | CPU (% of one core) | RSS total | Processes |
|---|---|---|---|
| Idle on Home | **30–46%** | 525–550 MB | 5 |
| Browsing rows (arrow keys) | 36% | 565 MB | 5 |
| Details page, idle | 25% | 565 MB | 5 |
| Playing 720p H.264 | 38% | 725 MB | 6 |
| Playing 1080p H.264 | 40% | 755 MB | 6 |
| Home after 7 plays | 30% | 620 MB | 5 |

No frames were dropped at 720p or 1080p (about 911 frames in 30 s at 30 fps).

**With the two idle costs removed** (snow stopped and controller support off; 20 s
samples, hardware decode):

| Phase | CPU (% of one core) | RSS total |
|---|---|---|
| Idle on Home | **0.7%** | 537 MB |
| Browsing rows (arrow keys, 4 presses/s) | **21%** | 550 MB |
| Idle again after browsing | 0.6% | 549 MB |
| Details page, idle | 1.6% | 550 MB |
| Playing 720p H.264 | **14.7%** | 701 MB |
| Playing 1080p H.264 | **14%** | 735 MB |

So the real work is browsing and playback; everything else should cost nothing.
Browsing is mostly the focus/scroll transitions and image work per move, at 120 Hz here.

### Where the idle CPU goes
Idle on Home, % of one core, 30 s each:

| Idle on Home | Total | GPU process | App renderer | Main |
|---|---|---|---|---|
| **As is** | **30–46%** | 21–25% | 15–19% | 2% |
| Snow stopped | 12% | 3% | 7% | 2% |
| Controller support off | 30% | 21% | 9% | 0.4% |
| **Both off** | **1.3%** | 0.1% | 0.5% | 0.7% |

- **Snow** (`src/components/seasonalEvents.jsx`, `SnowOverlay`): seven 2–3 px dots in a
  44 px box over the logo, each an `infinite` CSS animation. Tiny on screen, but the
  compositor has to produce a new frame on every refresh, all day.
- **Gamepad loop** (`src/utils/gamepad.js`, `startGamepadLoop`): it calls
  `requestAnimationFrame` → `navigator.getGamepads()` on every frame (120/s here, 60/s on a
  TV), whether or not a pad is connected. The player injects the same loop into the
  webview (`playerGamepadScript.js`) while something is playing.
- Nothing else animates on Home or the details page. `document.getAnimations()` is empty
  once the snow is stopped.

### Memory by process (idle on Home → playing 1080p)
| Process | RSS idle | RSS playing | Notes |
|---|---|---|---|
| Main (browser) | 170–180 MB | 205–220 MB | Electron + our IPC modules |
| GPU | 95–110 MB | 115–120 MB | |
| App renderer | 175–185 MB | 190 MB | Our JS heap is only 10–15 MB of this |
| Player webview renderer | — | 130–200 MB | Exists only while playing |
| Audio service | 40 MB | 40 MB | |
| Video-capture service | 55 MB | 55 MB | Spawned although we never capture. Worth finding out why. |
| Network service | (in main) | (in main) | A separate 48 MB process when Low-RAM mode is off |

**Low-RAM mode** (default on) saves only **~35–40 MB** in total. That's mostly the
network service folded into the main process. Its 256 MB V8 heap cap never comes into
play, because our heap is 10–15 MB. It doesn't change CPU.

**Leak check:** after 7 play → back cycles, Home is **+70 MB RSS** (main +38 MB, renderer
+18 MB). Part of the main-process growth is the test driver itself: it pushes each 19 MB
video through the browser process via CDP. So this is a watch item, not a confirmed leak.
Re-check on real hardware with a long session.

### Video decode
- **Inside the app** (snow and pad loop off, 20 s samples), forcing software decode with
  `--disable-accelerated-video-decode` gives:

  | | Hardware decode | Software decode | Cost of software decode |
  |---|---|---|---|
  | 720p30, 2.5 Mb/s | 14.7% | 24.9% | **+10 points of a core** |
  | 1080p30, 5 Mb/s | 14.0% | 33.0% | **+19 points of a core** |

  No dropped frames either way on the M3. The decode work moves into the player's
  renderer, which grows to about 390 MB RSS at 1080p.
- ffmpeg on its own (`-threads 1`) decodes the same clips for 3.4% (720p) and 7% (1080p) of
  one core. Chromium's software path costs about **2.7× that**: colour conversion, texture
  upload and threading overhead. The in-app figures are the ones used below.

### Size on disk
- **Electron runtime:** about 250 MB unpacked. An `arm64` AppImage or `.deb` will be
  about 100–120 MB to download.
- **Our UI (`dist/`):** 1.8 MB (1.1 MB of JS, 290 KB gzipped).
- **Disk cache:** capped at 80 MB in Low-RAM mode. Downloads come on top.

## 3. Projection onto cheap hardware

Per-core speed relative to one M3 Max performance core. These are rough, from public
single-core benchmarks (Geekbench 6 class), and are a planning guide, not a promise:

| Device | CPU | RAM | Per-core vs M3 | Notes |
|---|---|---|---|---|
| **Intel N100 mini PC** | 4× Gracemont 3.4 GHz | 8–16 GB | ~2.5× slower | Quick Sync hardware decode (needs VA-API flags in Electron) |
| Celeron N5105 / J4125 mini PC | 4× Tremont / Goldmont+ | 4–8 GB | ~4–5× slower | Hardware decode via VA-API |
| **Raspberry Pi 5** | 4× Cortex-A76 2.4 GHz | 4 / 8 GB | ~3.5–4× slower | **No H.264 hardware decoder** (HEVC only) |
| Raspberry Pi 4 | 4× Cortex-A72 1.8 GHz | 2 / 4 / 8 GB | ~9–11× slower | Has an H.264 decoder, but stock Electron doesn't use it |
| Pi 3B+ / Zero 2 W | 4× Cortex-A53 | 1 GB / 512 MB | ~20× slower | Not enough RAM |

A TV refreshes at 60 Hz, so the per-frame idle costs halve compared with the 120 Hz Mac
before scaling. On a Pi, compositing also leans harder on a much weaker GPU (VideoCore
VI / VII). If the GPU process falls back to software GL (SwiftShader), all of that lands
on the CPU too.

### Projected CPU (share of **one** core on that device; a Pi has 4)
A Mac figure is first halved for a 60 Hz TV where the cost is per frame (idle animation,
transitions, video compositing), then multiplied by the per-core ratio. The ranges are
wide on purpose.

| Situation | Mac M3 (measured, 120 Hz) | N100 | Pi 5 | Pi 4 |
|---|---|---|---|---|
| Idle on Home, **as is** | 30–46% | ~40–55% | ~55–90% | **150–250%** (1½–2½ cores, before any real work) |
| Idle on Home, **snow + pad loop fixed** | 0.7% | ~1–2% | ~2–3% | ~5–8% |
| Browsing rows (fixed) | 21% | ~25–35% | ~40–60% | ~100–150%: **noticeable stutter** without Reduce animations |
| Playback, UI + player + compositing (fixed, hardware decode on the Mac) | 14% | ~20–25% | ~30–40% | ~70–100% |
| **+ software decode 1080p30 H.264** | +19% | (hardware via VA-API: ~0; software: +45–50%) | +65–75% → **~1–1.2 cores in total: OK** (4 cores) | +170–210% → **~2½–3 of its 4 cores: frame drops likely** |
| + software decode 720p30 H.264 | +10% | (hardware: ~0) | +35–40% | +90–110% → ~1½–2 cores: **OK, the realistic limit** |

Real embed pages add their own JavaScript (players, HLS) on top of these, typically
another 10–30% of a Pi core.

### Projected memory
- **App:** 450–650 MB browsing, 600–800 MB playing (Linux arm64 is similar or a bit
  lower than macOS).
- **OS:** Raspberry Pi OS with the desktop is about 300–450 MB.
- **2 GB devices:** they fit, but swap during playback with any other software running.
  **4 GB** is comfortable, and **8 GB** gives room for downloads and long sessions.

### Startup
About 1–1.4 s on the M3 with a warm cache. Expect **~4–6 s on a Pi 5** and **~8–15 s on
a Pi 4**. It's much worse from a slow SD card: boot from USB 3 SSD or NVMe where you can.

## 4. Verdict per device
| Device | As is | After the two idle fixes |
|---|---|---|
| Intel N100 mini PC, 8 GB | Good (idle wastes ~½ core and makes the fan noisy) | **Best value**: smooth UI, hardware decode with VA-API flags, 4K-capable |
| Celeron N5105 / J4125, 4–8 GB | Usable, warm at idle | Good |
| **Pi 5, 4–8 GB** | Usable, but idle burns most of a core (heat, throttling without a cooler) | **Good**: 1080p H.264 software decode keeps up with about a core to spare; use the active cooler |
| Pi 4, 4 GB | Poor: idle alone eats 1½–2½ cores, and the UI stutters | Usable at **720p** with Reduce animations on; browsing still feels heavy, and 1080p probably drops frames |
| Pi 4, 2 GB | Poor | Marginal (memory) |
| Pi 3B+ / Zero 2 W | No | No (RAM, CPU) |

## 5. What to change, in order of payoff
1. **Stop the snow (and other seasonal animations) looping forever.** Remove it, or run
   it for a few seconds after launch, or skip it when Reduce animations is on, on low-end
   devices, or always on a TV. This saves **~60–70% of idle CPU** on every device.
2. **Poll the gamepad only when a pad is connected.** Start the loop on
   `gamepadconnected` (and check once on start), stop it when the last pad goes, and
   pause it while the window is hidden or unfocused. The player's injected loop can do the
   same. This saves the rest of the idle cost: **~12% of an M3 core, a fifth to a third of
   a Pi core**.
3. **Ship `arm64` Linux builds:** add `arm64` to `build.linux.target[*].arch`, and test
   on Raspberry Pi OS Bookworm 64-bit (Wayland: `--ozone-platform-hint=auto`). Electron
   needs a 64-bit OS on the Pi.
4. **Check that the GPU is really used on the Pi:** `app.getGPUFeatureStatus()`, or
   `chrome://gpu` in a dev build. If it reports software compositing, the UI costs
   multiply.
5. **Hardware video decode on Intel mini PCs:** try
   `--enable-features=VaapiVideoDecoder,VaapiVideoDecodeLinuxGL --ignore-gpu-blocklist`
   (opt-in, behind a setting or an env flag). Measure first, because it varies by driver.
6. **Blur over video:** the player's source list and overlay buttons use
   `backdrop-filter: blur()` over the playing video. That's cheap on a Mac and expensive
   on a Pi GPU. Use a solid translucent background in Low-RAM / low-end mode. The other
   19 uses are modals (cost only while open).
7. **A "low-end device" switch** (or follow `LUNCHBOX_LOW_RAM`): Reduce animations on, no
   blur, no seasonal effects, compact carousel. Today Low-RAM mode only trims memory by
   ~40 MB and does nothing for CPU or GPU.
8. **Find out why a video-capture service process (55 MB) starts.** It might be a webview
   or media-permission side effect, and it's avoidable if so.

Re-run `tools/scenarios/perf.mjs` after each change. On real hardware, run the same
scenario: the process sampling uses `ps`, which works on Linux too, and `footprint`
simply returns nothing there.

## 6. Reproduce
From `LunchBox-TV/`, after `npx vite build`:

```bash
node ../tools/drive.mjs ../tools/scenarios/perf.mjs                                # as is (Low-RAM on)
LUNCHBOX_LOW_RAM=0 node ../tools/drive.mjs ../tools/scenarios/perf.mjs             # Low-RAM off
PERF_VARIANT=neither node ../tools/drive.mjs ../tools/scenarios/perf.mjs           # snow + pad loop off
PERF_VARIANT=nosnow PERF_ONLY_IDLE=1 node ../tools/drive.mjs ../tools/scenarios/perf.mjs   # idle only (also: nopad, neither)
PERF_VARIANT=neither LBTV_EXTRA_ARGS="--disable-accelerated-video-decode" \
  node ../tools/drive.mjs ../tools/scenarios/perf.mjs                              # software decode
node ../tools/drive.mjs ../tools/scenarios/perf-diag.mjs                           # what's animating / calling rAF
```

`PERF_SAMPLE_S=20` shortens each phase and `PERF_NO_LEAK=1` skips the play → back
cycles. Results go to `tools/out/perf-<mode>[-variant][-swdecode].json`.
