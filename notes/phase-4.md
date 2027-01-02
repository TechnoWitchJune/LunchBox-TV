# Phase 4: our own player (direct backend) + resolver chain — PLAN (draft, 2026-12-28)

Spec: design doc §2.3 (harvest), §7.1–7.5 (one `<Player>`, two backends, resolver chain, one progress contract), §9.1 (one gamepad source), §13 Phase 4, §17.7 (player UX owed by Phase 4), Appendix A (flags to retire), Appendix B (hoster format).
Branch: `phase-4`, off `phase-3` (PR #5 still open; rebase onto main when it merges). Commit and push each WP; no PR until asked.

**Gate (design §13):** a mainstream title and an anime title both play in *our* player, with the right Referer, accurate resume and our own subtitle UI; a title that resolves nowhere offers a working Tier 5 launch. Probe three sources before converting all of them.

## What exists today (inventory, 2026-12-28)
- **Transport is the embed's.** Play/pause, scrubber, volume, captions, quality and audio are whatever each source site draws. The app adds:
  - controller injection: A play/pause, D-pad ←/→ ±10 s, ↑/↓ volume, LB/RB ±15 s, Y fullscreen, B exit;
  - a HiAnime-only ±15 s overlay;
  - resume, auto-mark, AniSkip and the reset guard, all as seeks into the embed.
- **The one native player is HiAnime's.** A localhost page with token, nonce CSP, `/proxy` (Referer replay, playlist rewrite) and hls.js, with bare Chromium `<video controls>`: one subtitle track, no quality or audio picker.
- **Already universal:**
  - m3u8 and `.vtt` capture in the player session;
  - `rememberStreamMeta` (Referer/Origin/UA);
  - `open-stream-external` (mpv with headers and subs, else VLC);
  - downloads from the captured m3u8.
- **Carry-overs:**
  - the source menu, the source chain and Tier 5;
  - the unsafe-site block, the blocked counter and pop-out (PiP window);
  - Sub/Dub, the autoplay-next countdown (current season only), AniSkip (HiAnime only) and the watched threshold;
  - Discord presence (driven by page, not playback);
  - macOS audio-device recovery, kid/age gating and per-profile partitions.

## Work packages

### WP0 — Harvest spike (decides everything else)
**Status: done (2026-12-28). Results below, in "WP0 results".**

For each built-in source, on three titles (1000-lb Sisters S9E1, a movie such as The Matrix, an anime episode), measure:
1. Does the page fetch an `.m3u8` by itself, after one play nudge, or never?
2. Time to the m3u8.
3. Is it the **content** master and not an ad?
   - Check the variants, the `EXT-X-STREAM-INF` resolutions, and a duration within ±10% of the TMDB runtime.
4. Does it **replay outside the page**, through the proxy with memoized headers?
   - Segments return 200 and hls.js plays 10 s.
   - Is the token bound to IP, cookie or time? Does it still work 2 min later, with the page closed?
5. What's in the master: audio renditions, `SUBTITLES` groups, quality levels. Are any `.vtt` files captured?
6. Encrypted (`EXT-X-KEY` AES-128 is fine, SAMPLE-AES/DRM is not), DASH, or progressive?

Output: a table in this file, and a per-source verdict of `direct`, `direct-with-page-alive` or `embed-only`.

### WP1 — Hoster definitions (Tier 1 as data, Appendix B)
- Move the sources from `PLAYER_SOURCES` into a versioned record each (`schema_version: 1`):
  - `id`, `label`, `docs`;
  - a `base_url` parameter, so a domain rotation is a data edit;
  - `templates.movie/tv/anime` and `id_space` (tmdb, imdb, kinopoisk, anilist);
  - `query_params` (autoplay, lang, colour);
  - `harvest`, from WP0's verdict: `expect_hls`, `nudge`, `keep_page_alive`, `clean_user_agent`;
  - `embed` quirks: `progress_via_frames`, `skip_reset_guard`, `needs_intercept`, `popup_stub_hosts`.
- `NEEDS_INTERCEPT` and `POPUP_STUB_HOSTS` fold into the record. One file per source, validated on load, never `eval`'d.
- **Remote, signed definition updates (B.5): building (decided 2026-12-28).**
  - **Format:** one JSON bundle of every definition, with `bundle_version` (always increasing) and `schema_version`, plus a detached **Ed25519** signature (`sources.json` + `sources.json.sig`). It lives in the repo under `sources/`.
  - **Signing in CI:** a GitHub Actions job signs the bundle on push to `main` with a repo secret, so the private key never sits on a laptop. Signing is *verified* locally with `npm run sources:verify`.
  - **App side:**
    - The public key(s) are built into the app. Accepting a list of keys makes rotation possible.
    - It fetches like the FMHY sync: ETag, a jsDelivr fallback, every 12 h, plus at launch when stale.
    - It checks the signature, checks the version is newer than what it holds (no downgrades), and validates the schema: known fields only, `https` templates only, no code.
    - Then it stores the bundle in `userData`.
    - The built-in copy is the fallback, and a newer *built-in* version beats an older downloaded one.
  - **Precedence:** a domain the user set by hand > the downloaded bundle > the built-in copy.
  - **Settings › Sources & accounts:** shows the "Source definitions vN, updated ⟨date⟩" line and an Update now button.
- **Built (2026-12-28):**
  - **Data:** `sources/sources.json` (bundle v1, the 9 sources, in the app via `files`). One bundle instead of one file per source: it's what gets signed. The fields are as above, except that `harvest` is just top-level `clean_user_agent`. WP0's per-source verdicts aren't fields: the harvest tries every source and learns the order (decision 7), so nothing reads them.
  - **Renderer:** `src/utils/sourceDefs.js` turns a bundle into the old `PLAYER_SOURCES` shape. api.js builds `PLAYER_SOURCES`, `NEEDS_INTERCEPT` and `TV_SOURCES` from it, then swaps them in place on `source-defs-changed`. A unit test checks it produces the URLs and flags of the old hand-written list (`__fixtures__/sourceUrls.gold.json`, captured before the move).
  - **Main:** `src/ipc/sourceSchema.js` checks the bundle: known fields only; https origin-only base URLs on DNS names; templates must start at `{base}` and use only their own placeholders, so a template can't change host; caps on sizes and counts. It also checks Ed25519 signatures. `sourceDefsStore.js` does the choosing and sync: a higher version wins, nothing older is taken, a stored copy is re-verified on load, the `.sig` comes from the same mirror, there's an ETag, and the 12 h / 6 h / 600 s timing applies. `sourceDefs.js` wires in Electron and IPC. `POPUP_STUB_HOSTS` is now in the data, and it and the site tweaks follow a source's current domain.
  - **Hand-set addresses:** stored in the main process (`userData/source-defs/state.json`), so popup stubs and site tweaks follow them too. Settings › Sources & accounts › Source definitions › Source addresses.
  - **Scripts / CI:** `npm run sources:check|verify|sign|keygen` (`scripts/sources.cjs`). CI runs `sources:check`. `.github/workflows/sources-sign.yml` signs on push to `main` with the `SOURCES_SIGNING_KEY` secret and commits `sources/sources.json.sig`.
  - **On by default (user, 2026-12-28: "work seamlessly from the user end"):** the key pair was made on 2026-12-28. The public half is in `src/ipc/sourceKeys.js`, the private half is only in the `SOURCES_SIGNING_KEY` repo secret (deleted locally), and there's no user setting. The first launch checks within a second, then the 12 h schedule takes over; failures are silent. Until phase-4 is merged, `main` has no `sources/sources.json`, so checks get a 404 and the built-in copy stays in use. The first push to `main` that touches the bundle runs the sign workflow.
  - **To bump the bundle:** edit `sources/sources.json`, raise `bundle_version`, merge to `main`, and CI signs it. Apps pick it up within 12 h.

### WP2 — Direct backend core
- **Stream proxy:** generalise `hianime.js`'s server into `src/ipc/streamProxy.js`.
  - Register a stream (`{url, headers}`) and get back a token-guarded `http://127.0.0.1:<port>/s/<id>/…` URL.
  - Rewrite playlists: variants, segments, `EXT-X-KEY` URIs, audio and subtitle renditions.
  - Keep the existing hardening: public hosts only, a Host check, per-session token.
  - HiAnime moves onto it.
- **Harvest resolver:**
  - Load the embed in a **hidden, muted** webview in the profile's player partition. All the Phase 3 protection applies: ad blocking, unsafe block, nav guard, no popups.
  - Nudge play if needed, wait for the content master (WP0's filter), take the URL plus memoized headers, and hand them to the proxy.
  - Then close the page, or keep it alive if that source's definition says so.
  - Time limit: the chain's 30 s.
- **`<video>` + hls.js in the app renderer**, not a separate page, so the overlay is React and the focus engine drives it.
  - hls.js comes from the existing dependency; the source is the proxy URL.
  - Recovery: `NETWORK_ERROR` retries, `MEDIA_ERROR` uses `recoverMediaError`, and a fatal error fails this source in the chain.
- **Chain: our player first, with every shortcut (decided 2026-12-28).**
  - **Three at once:** up to 3 sources load in hidden, muted pages at the same time. Each answers both questions from one load: did it give a usable stream (→ our player), and does its own page play (→ embed candidate)?
  - **Learned order:** per-source stats (harvest successes and failures, time to stream) are kept per device. A source that rarely gives a usable stream moves to the back of the first pass. A source that has never given one in its last N tries joins only the embed stage.
  - **60 s cap:** if nothing has worked in our player after 60 s, the best embed candidate seen so far plays (the one that started fastest), reopened in the visible player. The chain pill says so.
  - **Embed stage:** when every source has been tried and none worked in our player, the best embed candidate plays at once. Only if no page played at all does it go to Tier 5.
  - **Memory:** the winner is remembered per title with its backend (direct/embed), and tried first and alone next time.
  - **Cleanup:** once a winner is chosen the other hidden pages are closed, unless the winner's definition says the page must stay alive for its stream.
  - **Time limits per page:** as now (30 s, +20 s once something is found, about 1 s for a dead site).

### WP3 — Player controls and overlay (the big one)
One surface for both backends. For embed, only what we can honestly drive: the top bar, Close, the chain pill, and the controller mapping as today.

**Layout (Netflix 2026 / Steam Big Picture pattern, our styling):**
- **Top:** ← Back, plus a title line ("1000-lb Sisters · S9E1 · ⟨episode name⟩").
- **Bottom cluster**, left to right:
  - Play/Pause, −10 s, +10 s;
  - **scrubber**: elapsed / remaining, buffered range, intro/credit markers, chapter ticks if the stream has them;
  - Next episode (TV), Episodes, **Audio & Subtitles**, Quality (inside A&S, or its own button), Volume;
  - **More ▾**: Pop-out, Download, Open in external player. **No source picker (decided 2026-12-28):** the chain chooses; the user never picks a source.
- **Auto-hide:** after 3 s without input while playing. Always visible while paused, buffering or in a menu. The cursor hides with it.
- **States:**
  - Loading: poster backdrop, title, "Finding a stream…", the chain pill.
  - Buffering: a spinner over the frame, controls usable.
  - Error: handled by the chain, with no dead-end screen.
  - Ended: Up Next, or back to details.

**Bindings (both backends unless marked; pad column decided 2026-12-28):**

| Action | 🖱 / ⌨ | 🎮 |
|---|---|---|
| Show controls | mouse move / any key | any button (the first press only shows controls, except A) |
| Play / pause | click video, Space, K | A (while hidden); A on the Play button |
| Seek ±10 s | ←/→, J/L | D-pad ←/→ while hidden (hold: accelerating scrub, preview time over the scrubber, commit on release) |
| Seek ±30 s | Shift+←/→ | LB / RB |
| Scrub | drag the scrubber, click a point | focus the scrubber, D-pad ←/→ (1% steps, hold accelerates), A commits |
| Volume / mute | ↑/↓, wheel over video, M | D-pad ↑/↓ while hidden (±10%, as today); the Volume control in the cluster (←/→) |
| Jump to % | 0–9 | — |
| Audio & Subtitles | C (cycle captions), A&S button | Y |
| Next episode | N, Next button | Next button in the cluster |
| Episodes panel | E, Episodes button | View/Select (−) |
| Fullscreen window | F, double-click | — (the player is always full-window on TV) |
| Close overlay → leave player | Esc / Backspace / mouse back | B (closes the menu, then hides controls, then leaves; progress saved) |
| Side menu | — | Start (pauses first) |

**Menus (direct backend), all panels over the video that don't pause it:**
- **Audio & Subtitles** (§17.7): two columns.
  - **Audio:** hls.js `audioTracks`, by language and name.
  - **Subtitles:** Off, the stream's own `SUBTITLES` tracks, captured `.vtt` files, and **Search for subtitles…** (Wyzie/SubDL through `subtitles.js`, in the profile's subtitle language).
  - **Subtitle style:** size, colour, background, position. These are profile settings, also in Settings.
  - **Timing ±0.5 s:** a per-title offset.
- **Quality:** Auto (ABR), then each level (1080p / 720p …), showing the current level while on Auto.
- **Episodes:** season tabs (LB/RB) and episode tiles with progress. Picking one plays it.
- ~~Source~~ — removed (decided 2026-12-28). The source menu, `manualPick` and the saved `playerSource` choice go; the chain always decides.

### WP4 — Episode flow (§17.7)
- **Skip intro / recap / credits.** A button above the cluster takes focus automatically, so A skips. It disappears at the end of the segment, and B dismisses it.
  - **Anime:** AniSkip (exists), now on every anime source in the direct backend, not only HiAnime.
  - **Non-anime: credits only (decided 2026-12-28, no intro database).** The Up Next card at the watched threshold acts as "skip credits".
  - The `introSkipMode` setting stays off / auto / manual.
- **Next-episode countdown card:**
  - Shows in the last `watchedThreshold` seconds, or at the credits marker if one is known.
  - Shows the still, SxE and name, with "Next episode in 5" and a ring, plus Play now (focused) and Cancel (watch the credits).
  - It **crosses seasons** (S1 finale → S2E1; today it stops at the season end).
  - It respects `autoplayNextEnabled`, `autoplayNextDuration` (0 = manual), age limits and unaired episodes.
- **Still watching?** After N autoplayed episodes in a row with no input (default 3, or about 2.5 h), the player pauses at the next episode's start and asks: "Continue watching" (focused) or "Back to details".
  - A profile setting: off / after 2 / 3 / 5 episodes.
- **End of a movie:** back to the details page when it ends (decided 2026-12-28).

### WP5 — One progress contract (§7.5)
- Both backends emit `{currentTime, duration, resolverId, backend}`.
  - Direct: real `timeupdate`.
  - Embed: today's frame-walk poll.
- The store doesn't care which. Resume, the watched threshold, credit skipping and reset-guard logic sit on top.
- **Resume in direct:** start the hls.js load at the saved position (`startPosition`), with no seek after load.
- **Retire for direct streams:** `supportsProgress`, `progressViaFrames`, `skipResetGuard`, and the reset guard itself (we own the player). They stay for embed.
- Duration sanity: if hls.js's duration differs from TMDB's runtime by >25%, distrust the stream (an ad or the wrong episode) and fail it in the chain.

### WP6 — Carry-overs onto the new surface
| Today | In Phase 4 |
|---|---|
| Source menu + chain pill + Tier 5 + unsafe block | Source menu removed; chain pill, Tier 5, unsafe block stay; the chain also chooses the backend |
| Pop-out window (embed) | Direct: `video.requestPictureInPicture()` (native PiP, no second session); embed: today's window |
| Download / external player | From the harvested stream (already how it works); in More ▾ |
| Sub/Dub (HiAnime, Vidnest anime) | Becomes the Audio column for anime: "Japanese (sub)" / "English (dub)" re-resolves |
| Blocked counter | Embed only (direct has no page) |
| Discord presence | Driven by real playback: paused/playing, elapsed |
| macOS audio-device recovery | Direct: re-attach `MediaSource` on device change if needed; keep embed path |
| Controller injection (`playerGamepadScript`) | Embed only; direct uses the app's pad reader + focus engine (one source, §9.1) |
| Fill/⤢ button | Direct: always full-window; keep for embed + mouse |

### WP7 — Settings
Under Player in Settings, per profile unless noted:
- subtitle style (size, colour, background, position);
- "Still watching?" (off / 2 / 3 / 5);
- the default audio language (the profile language), with "Prefer original audio";
- the default quality (Auto / highest / Data saver 720p);
- the existing autoplay, intro-skip and watched-threshold settings move here unchanged;
- (device scope) "Use external player (mpv) for playback" — *deferred, question 4*.

### WP8 — Sweep + gate
- **Scenarios:**
  - a direct play on a mainstream title and an anime title (real network);
  - resume accuracy: save at 12:34 → reopen → position within ±2 s;
  - subtitle pick, quality pick, an audio switch without pause;
  - skip intro, Up Next across a season, Still watching;
  - B layering (menu → controls → leave);
  - the Tier 5 fallback when nothing harvests;
  - a dead stream mid-play → next source.
- Then the checklist (🖱 + 🎮 for each control above), README, and the full suite.

## Decisions (2026-12-28)
1. Intro skip for non-anime: **no** intro database; credits only (the Up Next card). Anime keeps AniSkip.
2. Manual source choice: **removed**. The chain decides; no Source menu.
3. Pad while watching: **D-pad ↑/↓ = volume**, **LB/RB = ±30 s**, **Y = Audio & Subtitles**, **View = Episodes**.
6. End of a movie: **back to details**.

5. Remote signed source definitions: **build** (WP1).
7. Our player first across all sources: **build**, with 3 in parallel, learned order, a 60 s cap and per-title memory (WP2).

## Still open
4. ~~mpv as THE player for everything~~ ~~decided: mpv + uosc is the player~~ **Reversed (2026-12-28, after the real-controller test): no mpv.** We play in the app window, as WP2/WP3 above describe (`<video>` + hls.js, React overlay, the app's own focus engine and pad reader). Why: with mpv in front, macOS hands the app the controller in its raw layout (only A and the left stick worked), every fix was a workaround for mpv being a separate window, and it would come back on other platforms. The mpv code was removed; see "Where we are" at the end. Upstream streambert, for comparison, plays the source's page in a webview, has its own hls.js player only for anime, and mpv/VLC only as an "Open in external player" button (which we still have).
- Whether to drop the embed fallback entirely (kept for now: last step before Tier 5).

## Brainstorm: mpv as the one player (2026-12-28) — superseded, kept for the record
**The idea:** every stream we harvest plays in mpv, and our 10-foot UI (controls, menus, skip, Up Next) is drawn on top of it.
- **What it can't unify:** sources that only play inside their own page (embed-only, MSE/blob or DRM) still need the webview. That's no different from hls.js.

**Why it's attractive:**
- **Formats:** it plays everything Chromium can't: HEVC, AV1 on old GPUs, 10-bit and HDR tone-mapping, and Dolby/DTS passthrough to a receiver. Hardware decoding is reliable on Linux.
- **Anime subtitles:** libass renders styled ASS subtitles properly. hls.js plus browser `<track>` can't.
- **No proxy and no CORS:** headers go straight in with `--http-header-fields` / `http-header-fields`. There's no localhost proxy, no playlist rewriting, and no CORS problem (e.g. Pluto for Live TV in Phase 4.5).
- **Control is a clean API:** `--input-ipc-server` gives JSON IPC with `observe_property time-pos/duration/pause/track-list`, `seek`, `set aid/sid`, `sub-add`, `loadfile … start=`. Exact progress and resume come from that.
- **Precedent for this design:** Jellyfin Media Player and Plex HTPC are both a web 10-foot UI over mpv, both built in Qt for this reason. Stremio desktop is also mpv.
- **The target suits it:** a Linux box on HDMI is mpv's home ground.

**The hard part is drawing our UI over mpv in Electron.** The options:
1. **Two windows:** mpv's borderless fullscreen window underneath, with a transparent, always-on-top Electron overlay window for the controls. The overlay takes input (keyboard and Gamepad API), lets mouse clicks through where it's empty (`setIgnoreMouseEvents(true, {forward:true})`), and drives mpv over IPC.
   - **Windows:** works.
   - **Linux X11:** works with a compositor (`--enable-transparent-visuals`). Without one it fails.
   - **Linux Wayland:** clients can't place or stack windows. Run Electron and mpv under XWayland, or use a compositor/kiosk setup that stacks them.
   - **Costs:** focus and stacking juggling (alt-tab, notifications), a flash during transitions, and keeping the two windows' geometry in step.
2. **`--wid` into the app window:** mpv draws into the Electron window's native handle (`getNativeWindowHandle()`). That draws *over* the web content (the "airspace" problem), so our overlay still needs a separate window. It isn't better than option 1.
3. **libmpv render API into the page:** a native add-on renders frames to a texture or shared memory, and we paint them into a `<canvas>` (the old `mpv.js` did this through the now-removed PPAPI).
   - The truest "one window" result.
   - **Costs:** a native add-on per platform and Electron version, GPU texture plumbing, and copy costs at 4K. That's months of risk.
4. **Leave Electron for Qt** (the Jellyfin Media Player route): a rewrite of the shell. Out of scope.

**Packaging:**
- **Linux:** a `mpv` package dependency in deb, rpm and pacman builds, with a bundled static build for AppImage.
- **Windows:** ship `mpv.exe` and its DLLs, about 30–40 MB.
- **macOS (dev only):** `brew install mpv`.
- **Licence:** mpv is GPL-2.0+ or LGPL (depending on the build). We're GPL-3.0, so that's fine.

**What changes in the plan if mpv is the player:**
- WP2's proxy and hls.js player become an mpv controller (`src/ipc/mpv.js`) plus an overlay window.
- WP3's controls are the same React UI, hosted in the overlay window and driving mpv over IPC.
- Audio, subtitle and quality menus read mpv's `track-list`. For quality, HLS variants are chosen with `hls-bitrate` or by loading the chosen variant URL.
- Progress comes from `time-pos` and resume from `start=`.
- Pop-out becomes mpv `--ontop --geometry` with a small window.

**What would decide it (a spike before WP2):**
- On the actual TV box (distro, X11 or Wayland, which compositor), does a transparent always-on-top Electron overlay sit over fullscreen mpv?
- Does the pad still work, and does alt-tab or returning to the app behave?
- Does it run for 30 min without a flash or the stacking breaking?
- The same checks on Windows.

**Options to decide:**
- **A:** mpv for everything, via the overlay window.
- **B:** mpv by default, with hls.js as a fallback where the overlay can't work (no compositor, Wayland without XWayland).
- **C:** hls.js by default, with mpv only for streams Chromium can't decode.

## Brainstorm 2: mpv with its *own* controls, no overlay (2026-12-28) — superseded
**The user's question:** if mpv's controls cover what we need, the controller only has to drive them. Then there's no overlay window, no transparency and no stacking problem. mpv is one full-screen window on top of the app, and the app comes back when it closes.

**What mpv provides (from my knowledge of mpv/uosc; the spike must verify versions and details):**
- **Built-in controls (the OSC):** a seek bar, play/pause, track buttons and a title. It's mouse-oriented: the keyboard can't move between its buttons, so the controller can't "navigate" it as such. Keys and pad buttons call commands directly instead (`seek`, `cycle sub`…).
- **uosc** (third-party Lua script, LGPL-2.1): a modern OSC with **menus a keyboard or pad can navigate** (up/down/enter/esc):
  - built-in Audio, Subtitles, Quality (stream variants), Chapters and Playlist menus;
  - a timeline with chapter markers;
  - themable colours, font and scale, so it can be sized for 10 feet and use our accent.
  - Our app can open **custom menus** by sending uosc a JSON menu over mpv's control socket. Picking an item sends a message back to our app.
- **Controller input in mpv itself:** mpv can read pads through SDL2 (`input-gamepad`), mapped in `input.conf` like keys. Whether distro builds include it varies, so this is a spike item.
- **The control socket (`input-ipc-server`):** our app stays the brain. It watches position, duration, pause and tracks, sends commands, binds keys on the fly (`keybind`), shows text (`show-text` / `osd-overlay`), and adds subtitles (`sub-add`) and chapters.

**Feature by feature, with mpv + uosc + the app driving it over the socket:**

| Planned control | How it would work |
|---|---|
| Play/pause, ±10 s, ±30 s, volume | Pad/keys bound to mpv commands (A, D-pad, LB/RB, ↑/↓) |
| Scrub | Hold ←/→ (accelerating seeks, on-screen time); uosc timeline for the mouse |
| Audio & Subtitles (Y) | uosc's audio and subtitle menus; our extra items (Wyzie/SubDL search results) added over the socket as a custom menu; `sub-add` loads the pick |
| Quality | uosc's stream-quality menu (HLS variants) |
| Subtitle style | mpv options set from our Settings (`sub-scale`, `sub-color`, `sub-back-color`, `sub-pos`); no in-player style menu |
| Episodes (View) | A custom uosc menu built by our app (season → episodes, with progress); picking one makes the app resolve it and `loadfile` it |
| Skip intro/credits (anime) | AniSkip times pushed in as chapters (markers on the timeline). During the intro the app binds A to "skip" and shows "Ⓐ Skip intro"; the binding is released after |
| Up Next countdown | A custom uosc menu or OSD card ("Next: S2E1 · in 5", Play now / Cancel) shown by the app at the threshold; the next episode is pre-resolved meanwhile |
| Still watching? | The app pauses mpv and opens a small menu (Continue / Back to details) |
| Progress / resume | `time-pos` and `duration` observed exactly; resume with `loadfile … start=` |
| B / Back | Closes the menu, then the OSC, then quits mpv. The app saves progress and shows the details page |
| Pop-out | mpv `ontop` with a small `geometry` (no second session) |
| Download / external player | From the details page, not inside the player |

**Who reads the controller while mpv has the screen?**
1. **mpv reads it itself (SDL2).**
   - Pros: no focus tricks.
   - Cons: needs an mpv build with SDL gamepad support. It would be a second controller mapping, separate from ours, with no remapping and no glyph switching.
2. **Our app keeps reading it and forwards commands over the socket.**
   - Pros: one mapping, our pad code.
   - Cons: the app window is covered and unfocused. Today's loop runs on animation frames with background throttling on (`src/utils/gamepad.js:83`, `index.js:573`), so it would stop. It needs `backgroundThrottling: false`, a timer-based poll while mpv plays, and a check that Chromium still reports pads to an unfocused, covered window. This is also the opposite of our "pad only while focused" rule, so it must apply only while *our* mpv is in front.
   - The spike decides between 1 and 2.

**Pros of this route vs. our own controls over mpv:**
- **Much less to build:** WP3's control surface mostly becomes key bindings, uosc menus and a handful of app-driven menus.
- **No overlay window:** none of its fragility (X11 compositor, Wayland stacking, focus juggling).
- **The player itself is mature:** mpv's tracks, subtitles and quality handling are well tested.

**Cons:**
- **It looks like mpv/uosc, not LunchBox.** It's themable (accent, font, scale), but the layout, the motion and the button-hint footer aren't ours, so there are two visual languages.
- **Our "smart" moments are less polished:** skip, Up Next and Still watching are small OSD menus, not designed cards.
- **The embed-only sources** still show their site's player, as with every option.
- **Packaging:** we'd ship uosc as well as mpv, and pin both versions so the menus and socket commands we rely on don't change under us.
- **A visible handover:** mpv launching takes a moment. Keeping one idle mpv running (`--idle --force-window=no`) and using `loadfile` hides most of it.

**A middle path, if uosc's look isn't enough:** write our own Lua OSC for mpv, styled like the app (ASS drawing) and fully pad-navigable, with the app still the brain over the socket.
- It stays one window and one process.
- It's more work than uosc, but well under our own React overlay plus a second window.

**Spike for this route (on the TV box and Windows):**
- mpv + uosc full screen over the app.
- The pad drives play/seek/volume and opens the Audio/Subtitles/Quality menus.
- An app-built Episodes menu round-trips (pick → the app gets the message → `loadfile`).
- A chapter-based "Skip intro" with a temporary A binding.
- Test both pad-reading options.
- 30 min of playback, then B back to the app, with focus and the pad returning to the app.

## WP0 results (2026-12-28, dev Mac; `tools/scenarios/harvest-probe.mjs`, `tools/mpv-spike/spike.mjs`)

### Harvest
Each source was tried for 30–40 s on a TV episode (1000-lb Sisters S9E1), a movie (The Matrix) and an anime episode (Frieren S1E1). Streams were replayed from Node with only Referer/Origin/UA, then again after 2 min with the page closed.

| Source | TV | Movie | Anime | Notes |
|---|---|---|---|---|
| Vidfast | direct | direct | direct | Every run. 1080p H.264, fMP4/TS, no encryption. Replays with the page closed. Needs Origin/Referer/UA (403 without) |
| Vidrift | none / – | direct (one run) / embed-only | direct | Segments disguised as `image/jpeg`. Anime: two audio tracks (Japanese, Hindi) |
| Vidnest | none | direct | embed-only / none | Its own Cloudflare-worker relay; variants up to **3840×2160**; segments served as `text/javascript`. One variant (720p) returned 502 while others worked |
| Aether | embed-only | embed-only | embed-only | The stream answers 403 from Node, even with every page header. **Through the Electron session it's 200** (`session.fetch`, no custom headers). It's bound to Chromium's stack or cookies, not a one-time token. Has segmented WebVTT subtitles (`seg-N.vtt`) |
| DeVideoSrc | – | 403 | – | `dropcdn.io`, 403 from Node; not tried through the session yet |
| VidSrc, Frembed, KinoHub | none | none | none | Nothing in 30–40 s, not even an embed video. Nested players that probably need a click on their own play button (the nudge only touches `<video>`) |
| HiAnime | native | native | native | Already through its own local proxy |

- **Results vary between runs** (Vidrift: TV none, movie direct once and embed-only once). The learned source order and parallel tries are justified.
- **Subtitles:** no `SUBTITLES` groups in any master that replayed. Aether and DeVideoSrc fetch `.vtt` files; Vidfast fetches only `thumbs.vtt` (seek thumbnails). External subtitles (Wyzie/SubDL) will matter.
- **Codecs:** H.264 + AAC everywhere it could be read. Vidnest's 4K has no CODECS attribute (possibly HEVC).

### mpv + uosc over the IPC socket (mpv 0.42.0 Homebrew, uosc 5.13.0)
- ✓ **Headers:** set as properties before `loadfile` (`http-header-fields` as a JSON array, plus `user-agent`). Per-file `loadfile` options broke on the comma in the UA; `%len%` escaping fixed the parse, but nested lists inside `http-header-fields` still didn't apply. Also `--ytdl=no`, or ytdl_hook grabs the URL.
- ✓ **Resume:** `start=600` → time-pos 602.5. Duration exact. About 30 `time-pos` events/s (throttle in the app).
- ✓ **Tracks:** track-list (video/audio, codecs). Both of Vidrift's audio tracks show in uosc's Audio menu by name.
- ✓ **Chapters:** from an ffmetadata `chapters-file` (Recap/Intro/Episode); `set chapter 1` → 90.0 s. Usable for AniSkip markers and Skip intro.
- ✓ **App-built uosc menu:** `script-message-to uosc open-menu <json>` → `keypress DOWN DOWN ENTER` → our client gets `client-message ["lbx-pick","3"]`. So the app can drive uosc menus by forwarding the controller as key presses.
- ✓ **uosc menus:** subtitles, audio, stream-quality and chapters open. ✓ Pause is observed.
- ✓ **`keybind` works** (bare mpv: `a` and `F13` both fire). In the spike a still-open uosc menu took the key. The app must close menus itself and prefer unused keys or messages over letters.
- ✓ **Disguised segments:** `.jpg` segments (Vidrift) played; this ffmpeg build didn't need `extension_picky=0`. Keep the option ready for other builds.
- ✗ **Vidnest:** mpv picked the variant that 502'd and gave up. The relay should check variants and drop broken ones, and cap resolution per device.
- **Not testable here:** the controller (Homebrew mpv has no SDL gamepad: no `input-gamepad` option), hardware decoding (`hwdec=no` by default; set `--hwdec=auto`), and the TV box.

### What this means for the design
- **One relay for everything:** a main-process relay that fetches **through the player's Electron session** (Chromium TLS + cookies), serving mpv from `127.0.0.1`.
  - It turns Aether-style streams into playable ones.
  - It hides disguised segment names from ffmpeg.
  - It can drop broken variants and cap resolution.
  - The player session's ad and request filters must exempt the relay's own requests: they have no page behind them, and Ghostery blocked them.
- **mpv + uosc, with the app as the brain over the socket, is feasible** for everything except the controller question, which needs real hardware.
- **Sources that need a click** (VidSrc, Frembed, KinoHub) need a "click the play button" nudge in the hidden page (e.g. a centre click via `sendInputEvent`) before they're worth probing again.

## Where we are (2026-12-28, after dropping mpv)

**Kept from the mpv work** (player-agnostic, tested, not wired to the UI yet; the in-app player will use them):
- **WP2 stream proxy → done as `src/ipc/streamRelay.js` + `src/ipc/hls.js`** (relay-open/info/variants/set-variant/close; fetches through the player session, Referer/Origin/UA injection, variant checks, height cap, disguised-TS stripping). HiAnime has *not* moved onto it.
- **WP2 harvest resolver → done as `useHarvest.js` + `utils/harvest.js` + `utils/harvestTargets.js`**: 3 hidden pages at once, learned order, 60 s cap, per-title memory, content check (decision 7). Needs a host component again (the mpv stage that hosted it is gone).
- `media-found` events tagged with webContentsId, `streamMetaFor`, the relay's filter bypass in `index.js`.
- Decision 2 (no Source menu / manualPick / saved source) and decision 3's ±30 s LB/RB in the web player.

**Removed:** `src/ipc/mpv.js`, `resources/mpv` (uosc), `MpvStage.jsx`, `useMpvPlayback.js`, `utils/mpvMenus.js`, `utils/padNormalize.js`, the Settings › Player section and its storage keys, the mpv strings, packaging (`mpv` dependency, extraResources), THIRD_PARTY rows. `tools/scenarios/mpv-*.mjs` moved to `tools/scenarios/retired/` (the relay checks in `mpv-relay.mjs` are worth porting). The external-player button from upstream (`open-stream-external`) stays.

**Next, in order:**
1. **WP2 rest:** `<video>` + hls.js in the renderer, fed by the relay URL; allow `http://127.0.0.1:*` in index.html's CSP `connect-src` / `media-src` (today only `https:`); a host component that runs the harvest with a visible "Finding a stream…" state and falls back to the embed player (as the mpv stage did). hls.js recovery rules.
2. **WP5** progress from `timeupdate`, resume via `startPosition`.
3. **WP3** overlay and bindings (the table above; the pad goes through the app's own reader, so no background-pad problem).
4. **WP4** Skip intro, Up Next across seasons, Still watching; **WP6** carry-overs; **WP7** settings; **WP1** signed definitions (built, on by default); **WP8** sweep + gate.

**WP6 / WP8 status (2026-12-29):**
- **macOS audio-device recovery:** our player was already covered by player.js's device-change nudge (pause, seek, play in every page). It now targets `video[data-direct-video]` in the app window, not the first `<video>` it finds.
- **A dead stream mid-play** now goes to the next source, not straight to the web player. The search runs again without the dead source(s), "The stream stopped. Finding another one…" shows, and playback resumes at the same spot, up to 4 times (sources can share a rate-limiting CDN: Vidfast and Aether both returned 429 in the test). After that, or with no source left, the web player takes over. A retry doesn't count as an auto-start for Still watching.
- **Fixed by the sweep:**
  - Still watching didn't actually hold the video (the stream started after the pause).
  - A on a prompt with no ring only showed the ring.
  - AniSkip only ran when HiAnime was the source.
  - The AniList match took the search's first hit, so Frieren matched its 2025 ONA shorts (no MAL id, wrong seasons and Vidnest links). It's now picked by TMDB date, format and month (`pickAnilistMatch`), with each season's MAL id for AniSkip and a fresh cache key.
  - The cross-season Up Next card repeated "Season N".
- **Scenarios:**
  - `direct-sweep.mjs` (real network): media, dead, season, still, intro. Quality, audio and subtitle picks SKIP when the stream has one level / one track / no subtitles (1000-lb Sisters on Vidfast has none; online search needs SubDL/Wyzie keys).
  - `direct-tier5.mjs`: every source refused → handover → chain exhausted at ~37 s → FMHY sites + Try again.
  - **Quality was never offered** because the search took the first playlist that passed. Vidfast's page loads a 1080p *variant* playlist just before its *master* (2160/1080/720/480). A variant now waits up to 1.5 s for a master from the same page (`MASTER_WAIT_MS` in useHarvest), so Quality lists every height. Auto now caps to the player's size (`capLevelToPlayerSize` when Settings has no cap), so a 4K master plays at 1080p on a 1080p screen. Start time is unchanged (~5–6 s). `MEDIA_MOVIE="The Matrix" ONLY=media` checks the pick.
  - Still untested for real: switching between several audio tracks (no stream seen with more than one yet) and picking a stream's own subtitles (none seen; online search needs SubDL/Wyzie keys).
- **Resume accuracy** (save at 12:34 → within ±2 s): covered by direct-player's second play (resumes at the saved spot) and the embed `resume` scenario.

**TODO — spike later in Phase 4 (user, 2026-12-28), after WP8's core is in:**
- [x] **S1 — built (2026-12-29).** Built as a pre-search: `components/player/preSearch.js` (the store), `PreSearchHost.jsx` (one hidden page at a time, at app level) and `useDetailsPreSearch.js`.
  - **When it starts:** after 1 s on a details page, for what Play would start. For the next episode, at 75 % of the one playing (DirectPlayer `preSearchNext`, from TVPage, including the next season's E1 for plain seasons).
  - **Claims:** the player claims it. A found stream plays at once. If it's still searching, the player searches the other sources alongside it and the first find wins. An unclaimed find is dropped after 8 min.
  - **Settings:** Settings › Player › Start sooner (device keys `playerPreSearchDetails` / `playerPreSearchNext`).
  - **Measured on the Mac:**
    - Play → first frame went from 3.4–6.5 s to 0.7–1.6 s.
    - Next → 1.3 s.
  - **Scenarios:** `tools/scenarios/presearch.mjs` (27 checks) and `load-timing.mjs` (the breakdown).
  - Still to try on the Pi: the CPU cost while browsing.
- [ ] ~~**S1. Start the search on the details page.**~~ (original note) Begin the harvest (or its first page) while the user is on a title's details page, before Play, so Play starts in ~0–2 s. Questions: when to start (page open? focus on Play? after N s?), what it costs (3 hidden pages per details visit, bandwidth, CPU on the Pi), and throwing the result away if they never press Play or pick another episode. Measure Play → first frame before/after.
- [x] **S2a — built (2026-12-29).** `src/utils/sourceCache.js` (the scoring, plus an in-memory copy loaded at startup), and library.db migration 6, the `source_cache` table (repo `listSourceStats` / `saveSourceStats` / `forgetSourceStats`, synced like the other tables). `harvestOrder(base, stats, board)` puts the show's board ahead of the global stats.
  - **Recording (in useHarvest):** results go on the board once per run, when the run is won, given up or left. The winner gets ok + ms. A page that loaded but gave nothing usable in 25 s gets fail 1. A page that didn't load (did-fail-load), never reached dom-ready, or whose streams were turned away (HTTP 429 / 5xx, or a relay timeout) gets fail 0.5. Nothing is recorded when no page loaded at all and nothing won (the network is down), or for pages still open when the run ended.
  - **Other paths:** a stream dying mid-play (onFatal) gets fail 1. The web player's chain records an ok for the source it got playing (no time: it's a different measure).
  - **Not recorded:** HiAnime's resolver isn't a page, so it isn't on our player's board.
  - **Handoff:** our player's "page that played" handoff to the web player is now in memory only (`setEmbedHandoff` / `takeEmbedHandoff`), so it's no longer saved as if it were a success.
  - **Migration:** `harvestMemory` and the `chain:<titleKey>` entries in `sourceFailoverCache` come in once as one ok each, then they're removed. The rest of `sourceFailoverCache` is kept: it's the web player's per-episode "HiAnime doesn't have this" skip, a different thing.
  - **Manual pick:** there's no manual source picker in the web player today. When one is added, it gets an ok through the same `recordResults` once it plays.
  - **Old results:** they halve once a source has more than 20 for a show. That's no expiry; it just keeps a source that has died from staying on top for ever.
  - **Downgrade:** a library.db on schema v6 won't open in an older build ("newer than this build").
  - **Measured (scenario `source-cache.mjs`, 16 checks, The Matrix):**
    - The first play recorded vidfast (3.4 s). The second play tried it first.
    - With vidfast's page made unreachable, vidnest played and vidfast got +0.5 fail.
    - vidfast stays the cached source (rate 0.79 vs 0.67): reliability first, as decided.
    - **Forget** empties the board and library.db.
- [ ] ~~**S2a. Per-show source cache: plan (user decisions 2026-12-29).**~~ (the plan, kept)
  - **The design:**
    - **Scoreboard:** for each household and show (movies per movie; anime sub and dub kept apart), a scoreboard per source: ok, fail (weighted), and ms to a stream (EWMA).
    - **The cached source:** the best on the board. Reliability comes first (smoothed success rate); speed breaks ties when two rates are within about 10 %.
    - **Order:** the cached source goes first in the search order; the usual 3 pages still open at once (no head start). Then the rest of the board by score, then global `harvestStats`, then the base order.
  - **What gets recorded:**
    - **Winner:** ok + ms.
    - **Clear failure** (no stream, rejected stream, the stream dying mid-play): fail 1.0.
    - **Rate limit (429) or timeout:** fail 0.5.
    - **Network down** (every page failing at once): nothing.
    - **Still loading when another source won:** nothing.
    - **Web-player fallback:** its source counts as ok.
    - **A source picked by hand in the web player:** an ok when it plays, never a pin.
    - **S3 "find a better source":** will feed the same board.
  - **Storage:**
    - A `source_cache` table in library.db, keyed by `account_id` + `title_key` + `source_id`, with `updated_at`, ready for household sync.
    - No time expiry. A source removed by a definitions update is skipped.
    - `harvestMemory` and `sourceFailoverCache` are migrated in, then retired.
  - **UI:** a Settings › Player › **Forget remembered sources** button.
  - **Tests:** unit tests (scoring, weights, migration) and a scenario: a hit, a miss that writes the new source, a dead cached source that drops down.
- **Fix (2026-12-29): "no sources" / slow starts after Home.** Reported for House Hunters, House Hunters International, Smiling Friends and 1000-lb Sisters. The diagnostics are `no-source-probe.mjs` and `source-pages-probe.mjs`.
  - **Cause, in useHarvest:**
    - Page keys were `${source}-${n}`, with n counting from 1 in every run.
    - When a run was replaced while its pages were open, the next run's first page often had the same key (e.g. `vidfast-1`). This happens when the Home banner's pre-search is replaced by a details page's, or one pre-search by another.
    - React then kept the old `<webview>` (only its src changed), and the cached ref callback never ran again. So the new slot never learned its element or webContents id, missed every stream, and timed out after 25 s.
    - The player had left that source to the pre-search, so it never tried it either. The result was a slow find on a lesser source, or the web player after a minute.
  - **When it became common:** the bug dates from WP2, but it only shows when a run is replaced mid-search. That became routine with S1's Home-banner and details-page pre-searches.
  - **S2a made it worse:** those blind pages were recorded as the source's failure for the show, which pushed a working source down the order next time.
  - **Fix:**
    - Keys include a run id (`${source}-${run}-${n}`), and the refs are cleared per run.
    - A page that never got its element / webContents records nothing (`unbound` in the log).
    - Measured on the same sequence: Smiling Friends S1E2 went from 14.8 s (Vidnest at 12.9 s, Vidfast blind) to 3.3 s.
    - On a real profile, results recorded before the fix can still rank a source low: Settings › Player › **Forget remembered sources** clears them.
  - **Not a bug:**
    - House Hunters International (29173) has no stream on Vidfast, Vidnest, Vidrift or VidSrc, for S1E1 (2006) or S207E1 (2026).
    - House Hunters (6480) S1E1 is on Vidfast only; S281E1 (2026) is on none of them.
    - Smiling Friends S1E1 is on Vidfast and Vidnest.
  - **Unexplained, once:** a play whose pre-search found the stream at 2.4 s only started moving at 53 s. It wasn't seen again in 3 re-runs; to watch for.
- [ ] ~~**S2b (later). Cache the stream itself.**~~ **Deferred out of Phase 4 (2027-01-01).** The S3 probe found Vidfast and Vidrift streams return 403 after ~8 min, so a stored stream can't be counted on past a quick resume. S1's pre-search (Play → first frame 0.7–1.6 s) and S2a's per-show source memory already cover most of the gain. Revisit only if start-up time on the Pi is a problem. (Original note:) For shows anyone on this device's account (across profiles) has watched, remember which source worked and maybe the stream itself (relay URL + headers), so the next episode / rewatch starts at once. Questions: how long captured streams stay valid (WP0: Vidfast replays after 2 min with the page closed — measure hours/days), per-episode vs per-show (next episode from the same source), whether sharing across profiles leaks what another profile watched (kid profiles; keep it source-level, not history-level, and respect age gating), storage location (device-level like HARVEST_STATS, not profile-scoped).
- [x] **S3 — built (2026-12-29).** "Find a better stream" / a minimum quality bar (user, 2026-12-28).** Two shapes were compared; **the user chose the button** (2026-12-29, see the probe results below).
  - **User decisions (2026-12-29):**
    - The **Find a better stream** button is a row in the player's gear panel (Audio & subtitles). No shortcut.
    - It switches only when you press it, then by itself, at the same spot.
    - A minimum resolution goes in Settings.
  - **Built (2026-12-29):**
    - The rules: `src/utils/betterStream.js`.
    - The run: DirectPlayer, using a second `useHarvest` in `collect` mode that doesn't stop at the first stream (`totalMs` 30 s).
    - The live numbers: useHlsVideo `connection()`, i.e. hls.js's bandwidth estimate, its levels and its stall count.
    - **The search:** every source but the one playing, 3 pages at a time. Each stream found gets a speed test: 3 segments of the variant at or under the cap, picked at random from the middle so a repeat isn't served from the cache, with an 8 s deadline. A test that runs out of time scores what it downloaded.
    - **Relay limit:** only the best candidate so far stays open, because the relay holds 8 streams.
    - **Early stop:** the search stops as soon as a candidate is at the cap with a good speed band (`isTop`). In the scenario a switch took about 6 s.
    - **Ranking (`watchKey`):** meets the minimum, then keeps up (band > poor), then height capped at Settings' Highest quality (else 1080), then the speed band. Ties go to reliability on the show, then speed. A tie with what's playing doesn't switch.
    - **What's playing:** scored as hls.js's estimate ÷ the bitrate of the level shown; 2+ stalls count as poor.
    - **The switch:** replaces `found` with `startAt` = the current time (hls.js reloads there; a brief rebuffer, not a seamless swap). The source switched to gets one more ok, with its height.
    - **Remembered sources:** they now store each source's best height (migration 7, `source_cache.height`). It's a tiebreak after reliability (capped at 1080, so 2160 = 1080), before speed.
    - **Minimum quality:** a row under the button, cycling Any/480/720/1080. Device key `playerBetterMin`. Only for the button.
    - **Scenario** `better-stream.mjs` (19 checks): The Matrix forced onto DeVideoSrc (800p), then Find → "Switched to 1080p · Vidfast" at the same spot. Again → "This is already the best stream". Minimum cycles and is kept. `direct-player.mjs` now checks the board instead of `harvestMemory`.
  - **Probe** `tools/scenarios/quality-probe.mjs` (2026-12-29, the dev Mac on home broadband). Titles: The Matrix, Dune: Part Two, Severance S1E1, Breaking Bad S1E1. Each source's page was opened in a hidden webview, and the top variant (≤ 1080p) was speed-tested: 3 segments from the middle, measured in "× real time" (seconds of video per second of download). Raw data: `tools/out/quality-probe.json`.
    - **Resolutions:**
      - Vidfast and Vidnest: 2160/1080/720/480 on every title (Severance on Vidfast: 1600).
      - Vidrift: up to 1080. Didn't give Severance or Breaking Bad.
      - DeVideoSrc: a single 620–1080p rendition.
      - VidSrc, Aether, Frembed, KinoHub: no stream in the probe's pages.
      - At the 1080p screen cap, the 2–3 good sources are **all 1080p**. Resolution only separates them from DeVideoSrc.
    - **Speed:**
      - Vidfast, Vidnest and Vidrift: 6–22× real time (35–75 Mb/s, against 5.5–13 Mb/s needed).
      - DeVideoSrc: 1.3–4.7× (3–5 Mb/s), with 3–7 s for the first segment. At 1.3× it barely keeps up.
      - So the test clearly separates "will stutter" from "fine". Between the good sources on this connection it's noise. It would matter more on the Pi over Wi-Fi.
    - **Stable?** A second test after 4–8 minutes was mostly within ±30% (DeVideoSrc on Severance: 4.7× → 1.9×; one Vidrift reading of 397× was cached or a fluke). The ranking held: good sources stayed good and DeVideoSrc stayed marginal. Rounding to bands (< 1.5× poor, 1.5–3× marginal, > 3× good) is safer than comparing raw numbers.
    - **Cost:** 3 segments of 1080p ≈ 10–20 MB and 1–3 s per candidate.
    - **Stream lifetime (for S2b):**
      - Vidfast and Vidrift streams for The Matrix returned **403 after ~8 min**.
      - All the others still opened after 4–7 min.
      - So a stored stream address can't be counted on past a few minutes. S2b needs to fall back to the page search, and would only help a quick resume.
  - a **Find a better stream** button (in More ▾ or Audio & subtitles › Quality) that keeps the current stream playing while hidden pages look for another source with a higher resolution or a faster connection, then offers to switch at the same position;
  - or the search **keeps going after the first hit** when the found stream misses a minimum (resolution below e.g. 720p, or measured throughput below what its bitrate needs), for a few more seconds, and takes the better one.
  Questions: how to measure connection quality cheaply (the relay's segment fetch times / bytes per second; hls.js's bandwidth estimate), what the minimum is per device (the Pi on Wi-Fi vs the Mac), how long the extra search may delay start (vs S1), and switching without a visible jump (preload the new stream, swap at a keyframe). Interacts with WP7's default quality and S2's cache (remember the better source).

**Start-up time:** the harvest took 5–8 s to a playing stream in the mpv tests; the web player shows the site's page at once. The in-app player has the same wait (it is the search, not mpv). Ideas for later: start the search on the details page before Play, and show the backdrop + title while it runs.

## Old build status: mpv + uosc player (2026-12-28, commits 78f86e6, 322ec41, …) — removed, kept for the record

Ready for the controller test on real hardware. What's built:

- **Relay** `src/ipc/streamRelay.js` + `src/ipc/hls.js`: 127.0.0.1, token in the path, Host check; it only fetches URLs it was given or found in their playlists (by number, not an open proxy). Fetches with the profile's player session; index.js lets its requests past the filters (Ghostery) and adds the page's Referer/Origin/UA in `onBeforeSendHeaders` (and across redirects). Rewrites playlists with neutral names (`.ts`/`.m4s`/`.vtt`), drops variants whose playlist doesn't load, caps the height (Settings, default 1080), pins a variant (Quality), strips fake image headers in front of TS segments, passes byte ranges for plain files.
- **mpv** `src/ipc/mpv.js`: finds mpv (Settings path, bundled `resources/mpv/bin`, PATH, usual places), starts it with **our config dir** `resources/mpv/config` (uosc 5.13.0 without ziggy, TV `uosc.conf`, `input.conf` routing back/menus to the app as `script-message lbx-*`), `--hwdec`, accent + scale via `--script-opts`, `extension_picky=0`. JSON IPC client; observed properties → `mpv-event`; whitelisted commands only; chapters via ffmetadata. While mpv runs, the app window's background throttling is off (pad keeps working); focus returns to the app when mpv closes. `LBX_MPV_TEST_MUTE=1` for UI tests.
- **Harvest** `useHarvest.js` + `utils/harvest.js`: hidden muted `<webview>`s in the profile partition (3 at once, +1 at 10 s and 18 s, 25 s per page, 60 s overall), `media-found` events tagged with the page's webContentsId, play nudges at 6/12/18 s and a centre click at the second; each stream goes through `relay.info` + `acceptStream` (loads, VOD, ≥ 60 % of the TMDB runtime, not a short ad). Per-title memory and per-source stats order the next search. `window.__lbxHarvestLog` keeps the last 80 events.
- **Player** `Player.jsx` → `MpvStage.jsx` + `useMpvPlayback.js`: mpv first when installed (Settings › Player can force the web player), embed fallback starting with the page that played, then the existing chain / Tier 5. Progress contract from mpv events (resume via `start=`, save every 5 s, watched, Up Next trigger). Menus as uosc menus (`utils/mpvMenus.js`): Audio & subtitles (flat list: audio, subtitles + online search, quality), Episodes, Up Next with countdown. AniSkip: chapters + auto skip / A prompt. Another episode stops the old file and keeps mpv open. Movie end → details.
- **Controller** (app forwarding, timer poll, no focus gate): A pause, ←/→ 10 s, ↑/↓ volume, LB/RB 30 s, X toggle UI, Y A&S, View episodes, B back; in a menu ↑/↓/A drive uosc's own menu commands, B/Y/View close. Setting for mpv's own SDL input (used only when that mpv has it; Homebrew's doesn't). The web player's LB/RB is now ±30 s too.
- **Removed**: Source menu, `manualPick`, the saved `playerSource` (decision 2).
- **Packaging**: `resources/mpv` as an extra resource; `mpv` is a deb/rpm/pacman dependency; THIRD_PARTY lists uosc (LGPL-2.1) and mpv. Windows/macOS bundling of mpv itself is not done (uses the installed one).

Tests: unit `hls.test.js`, `mpv.test.js`, `utils/harvest.test.js`, `utils/mpvMenus.test.js`. Scenarios (dev Mac, real network unless noted): `mpv-relay` 16/16, `mpv-player` 17/17 (Matrix plays in ~6 s, 1000-lb Sisters S9E1 ~6 s, E2 in the same mpv ~5 s; simulated pad), `mpv-fallback` (fixtures: embed takes over at ~52 s with a page that played, mpv never opens), `mpv-settings`; embed regressions `resume`, `player-pad`, `chain-dead`, `chain-stall` pass. `tools/drive.mjs` now sets the web player unless the scenario exports `mpv = true`; `_lib.mjs presetSource()` replaces picking a source.

Fixed along the way: a search started with the previous episode's pages for a moment (targets now tagged with their run key) — it made E2 wait 25 s per page; uosc's "back" does nothing at the top of a menu the app opened, so menus are flat and B sends Esc.

Not done yet / next:
- Real-controller test on the user's machine (the pad was simulated). Then the TV box checks (Wayland, hwdec, uosc scale at 1080p/4K).
- HiAnime isn't searched for mpv (its own resolver); anime goes via Vidrift/Vidnest anime routes, HiAnime only in the embed fallback.
- Click-nudge sources (VidSrc/Frembed/KinoHub) rarely give a stream; DeVideoSrc's dropcdn untested via the relay.
- Captured `.vtt` side subtitles are passed straight to mpv (no relay headers).
- Up Next doesn't cross into the next season yet; Episodes menu shows the current season only.
- "Still watching?" prompt; WP1 signed source definitions; README for Phase 4 (at PR time).

## Phase 4 additions (2027-01-01, from the FMHY coverage work, design §7.6)
Decided by the user: all three are part of Phase 4, built in this order.
- [x] **F1 — built (2027-01-01, c88949a).** It's in the real search order after Vidfast, with URLs checked in the app's search pages (5/5, 2–10 s, up to 1080p). Progress reporting for the web-player fallback is off (unverified). Original item: Add `embed.cinelite.st` to `sources/sources.json` (bundle v3): tv `/{id}/{s}/{e}`, movie `/{id}`. It played 65/86 on the panel, with 2 titles no current source plays.
- [x] **F2 — built (2027-01-01).** `src/ipc/trustedClick.js`: `player-pointer` clicks go through the DevTools protocol (`Input.dispatchMouseEvent`), falling back to `sendInputEvent`. Both the search's nudge and the Tier 5 pad cursor use it. Scenario `pad-click.mjs` (offline, 3/3) covers a top-frame button and one in a cross-site frame.
  - **Measured:** vsembed (VidSrc's old player) started with the new click 2/2 and stayed on its poster with the old one 0/3. A plain mock frame accepts both, so the gain is with real players' stricter checks.
  - **Frembed and KinoHub were removed (2027-01-01, 8572a88, bundle v4)** for these reasons:
    - **KinoHub** is geo-blocked ("content unavailable in your region", a Russian player). It can't work from the US. It holds a page slot on every movie search, so consider dropping it or keeping it only for the web player.
    - **Frembed**'s play button sits above the centre (about 640, 298 of 1280×720), so the centre click misses it. It's also French-audio only. It would need a per-source click point.
  - **Found on the way:**
    - vsembed's playlist is plain text at a URL with no `.m3u8` (`/plp/…`), which URL-based detection can't see. If a future source does this, detection needs content sniffing.
    - The nav guard checks only the top frame. An ad can still take over a full-size inner frame (vsembed → viator.com).
  - Original item: The search's centre click (`player-pointer` → `sendInputEvent`) doesn't reach play buttons inside cross-site frames. A DevTools-protocol click (`Input.dispatchMouseEvent`) does. Fix it, then re-measure Frembed and KinoHub (0/86 today).
- [x] **F3 — built (2027-01-01).** The recipe sites are in the bundle's new `recipes` list (bundle v5, checked like sources: `sourceSchema.js`). They are **movienerds**, **youshows** and **atlantic**: these three reach everything the 27 recipe sites and the candidate hosts add on the panel (current sources 70/86 → 78/86). **Correction (2027-01-01):** some of that gain was wrong-episode streams. youshows' and movienerds' TV URLs played S1E1 (see "Follow-up" under "Loose ends investigated"), so the real gain is lower until the panel is re-run with the episode check. In `DirectPlayer`, when the source search gives up, a second search runs on the recipe pages. It has its own limit (`RECIPE_MS` 45 s) and uses board keys `fmhy:<site>`. If that finds nothing too, the web player takes over, and "found nowhere" is remembered per episode for 6 h (`utils/recipeTier.js`), so a re-open skips the recipe sites. Kid profiles and dub runs skip them. Scenarios: `direct-fallback.mjs` (offline: recipes searched, nowhere remembered, skipped on re-open) and `recipe-live.mjs` (live).
  - Dead on the panel, left out: coreflix.tv, zoryva.me, movi47.site (0 plays). Weak, all on surge.flooderrr.store: 7stream, cine-nest, kinora, vidlink.
  - Cost: a title that's nowhere now waits up to ~45 s more before the web player, once per 6 h.
  - **Live (2027-01-01, `recipe-live.mjs`):** This Old House S24E1 played from `fmhy:atlantic` in 56–69 s (3 of 3 runs). Top Chef S12E1 now plays on VidNest, one of the regular sources. NOVA S27E1, Modern Marvels S12E1 and MasterChef S8E1 played nowhere today, though the panel had found them earlier the same day. Site availability moves quickly, which is the case for H6's regular re-checks.
  - Original item: **F3 — the recipe tier, starting with movienerds.site.** After Tiers 1-2 fail, search host-less FMHY sites by URL recipe in our player, with their own time budget and `fmhy:<site>` board keys. Remember "found nowhere". The manual FMHY panel stays last. movienerds played 66/86 and has 4 unique titles; comvie.lol is the backup.

## Loose ends investigated (2027-01-01, findings; nothing built yet)
Scenarios: `tools/scenarios/time-visit.mjs`, `nav-frames.mjs` and `nav-playlists.mjs`. The coverage panel now takes `KEYS=` and `OUT=`.

**1. NOVA / Modern Marvels / MasterChef "played nowhere".** The sites do have them, but the app's search misses them.
- **Re-probe (all sources and the 28 recipe sites):**
  - MasterChef S8E1 plays on 12, including Aether, Vidnest and movienerds.
  - Modern Marvels S12E1 plays on movienerds, youshows and comvie.
  - NOVA S27E1 plays only on youshows.
- **In the app (`recipe-live`):**
  - Modern Marvels played from `fmhy:movienerds`.
  - MasterChef played from cinelite, a regular source.
  - NOVA failed: youshows hit the recipe time limit (45 s).
- **Cause: youshows has a first-visit ad gate.**
  - In a fresh profile, the first visit never gives a stream: 45, 60, 70 and 90 s all failed, and extra clicks at 20–32 s didn't help.
  - Every later visit plays in 22–28 s, for any show or episode. So it's once per session or profile, not a backend cache.
  - A short first visit (8 s or 14 s, on the show page or the home page) doesn't warm it. A first visit of 20 s or more, which gets both centre clicks, does.
  - The site's storage holds only an ad script's keys (`__apktc__` goes 1 → 2, with impressions logged). The first clicks feed its pop-under, which we block; the player only works after a reload.
  - The player partition persists per profile, but ad caps usually reset after some hours.
  - Once it fails, `markNowhere` stops retries for 6 h, so the title stays unplayable.
- **Wrong-episode risk:** on the cold visit, youshows' page embeds `vidy.st/tv/3562/1/1` (S1E1) for an S27E6 request. If that frame gave a stream, the duration check wouldn't catch the wrong episode.
- **movienerds** plays in 1–2 s every time. Single visits are noisy: in the same run, one movienerds entry played MasterChef and the other didn't.

**2. Inner-frame ad takeover.** Electron 45's `will-frame-navigate` gives the frame being navigated, where it's going, and `initiator` (the frame that started it).
- **Candidate rule R:** block a navigation when all of these hold:
  - it's an inner frame already showing an http(s) page;
  - that frame, or a frame inside it, started the navigation;
  - the target is a different site from both that frame and the top page.
- **Why it's safe:** players load their frames by having the parent set the `src`, and R never blocks that.
- **Measured on 12 player pages, with clicks:**
  - R caught a real takeover on VidSrc. The `player.vidmario.net` frame (depth 3) sent itself to `liasingskidi.rest`, then to a `gotrackier.com` click tracker.
  - It blocked nothing else: 0 false positives out of about 20 inner-frame navigations.

**3. Playlists without `.m3u8` in the URL.** I watched every response from the player pages, including inner frames, over DevTools.
- Only 2 playlists out of about 55 lacked `.m3u8` in the URL: VidSrc TV's `planetaryodyssey.xyz/seg/…` and Aether's `/content?v=…` variant.
- **Both had `Content-Type: application/vnd.apple.mpegurl`**, and none was found only by reading the body. So a Content-Type check would catch every case seen.
- vsembed's old `/plp/` playlist no longer appears; vsembed now only loads `stellarconductornexus.com`, with no stream.

**Follow-up (built 2027-01-01):** item 1's cause was wrong. The real problem was **wrong-episode false positives**.
- **youshows:** its TV pages always embed `vidy.st/tv/<id>/1/1`. It has no episode links; the episode is picked inside vidy's own player.
  - For NOVA it served the same 5,186 s stream for S27E1, S27E9 and S1E1. Severance S1E1 and S1E3 gave the same 3,519 s stream.
  - The "ad gate" only showed on that fallback server (warmsquare), and it was S1E1 too.
  - youshows is now **movie-only** (bundle v6).
- **movienerds:** our template `/tv/{id}?season=…` is the show's details page, which auto-plays S1E1.
  - Its episode pages are `/watch/tv/{id}?season=…&episode=…`. There, Severance E1 is 3,435 s and E3 is 3,400 s, matching atlantic's E3.
  - Template fixed (bundle v6).
- **So NOVA S27 and Modern Marvels S12 are on none of our sites.** The panel's "unique gain" from youshows and movienerds was S1E1 streams that passed the length check. atlantic honours episodes.
- **Built:**
  - **The wrong-title check (`wrongTitle` in `utils/harvest.js`).** `media-found` now carries the URL of the frame that asked for the stream.
    - A stream is turned down when its frame names a different TMDB movie or show, or this show's other season/episode. It's logged as "another title (movie 1003596)" or "another episode (S1E1)".
    - It applies to recipe sites and to TMDB-keyed sources. IMDb, Kinopoisk and anime routes use other numbers, so they're left alone.
    - It caught youshows live before the bundle fix.
    - Why titles too: VidSrc's movie page loads a second "featured" player for Avengers: Doomsday (TMDB 1003596, 152 min) beside The Matrix (136 min), and the length check passes either. In 4 tries the winning VidSrc stream came from the 603 frame, but the check makes sure.
    - No false rejects live: Severance S1E3, Breaking Bad S1E1 and The Matrix all played.
  - **Softer "found nowhere"** (`recipeTier.js`): one miss skips the recipe sites for 30 min; a second miss within a day skips them for 6 h. Old entries read as two misses.
  - **The inner-frame guard** (rule R in `navGuard.js`, `will-frame-navigate`). Logged as "[player] blocked an inner frame leaving". Live re-run of the 12 pages: it blocked VidSrc's takeover, blocked nothing else, and every source that played before still played.
- **Tried, then taken out:** a per-site reload-once with a longer page limit, and letting a site's frame ads through (youshows' gate). Both were built for youshows' warmsquare path, which only ever gave S1E1.
- **For the dev tool (H6):**
  - A recipe must give different streams for two episodes. Identical lengths mean it ignores the episode.
  - The panel should use the episode check before it credits a play.
  - Re-probe the recipe candidates this way before trusting their unique gain.

**Side findings:**
- VidSrc movie 603 now goes through `keepfast.st`, and its page also loads a player for TMDB 1003596 (Avengers: Doomsday), a "featured" second player. The wrong-title check (below) covers it.
- Vidrift gave no stream for The Matrix in two runs.
- The recipe templates in the bundle match the panel's.

## Plan: host-first FMHY (2026-12-30) — design §7.6

The user's vision:
1. A one-time audit of the hosts behind FMHY sites; add the ones with a usable contract to our sources.
2. The periodic FMHY sync checks changed sites for new hosts.
3. Sites with no host stay as the final native fallback, by recipe.

**Answer to "do any FMHY sites have no source?": yes.** In the partial audit (30/203, `tools/out/fmhy-probe.json`):
- **P-Stream forks (6):** multi-provider scrapers, no single host. They use the known `/media/tmdb-tv-…` route.
- **Own-player sites:** they play with no iframe. flystream.net; dulo.foo / atlantic.st / fprime.at (one shared backend, totallyacdn.fun); thugtv.cc (knight.thugtvrelay.icu).
- **Aggregators with a separate embed host:** 4 of the 10 that played. Candidates: player.cinezo.live (2 sites), embed.cinelite.st, player.vidqueen.st, vidcore.to/.net, vidly.pro.
- **Duplicates:** moon.goldenkite.top is Vidfast's CDN, so those sites duplicate a source we already have.
- **Page-only (10):** need clicks, a search or a Cloudflare check.
- **Not yet probed:** dedicated-server (own servers) and free-w-ads (official services, often DRM).

So the host audit shrinks the site layer but doesn't remove it. Recipes stay for the host-less sites.

### Full audit results (2026-12-31) — details in design §7.6
- **Recipes:** 203 sites → 86 with a recipe (6 P-Stream, 28 play in our harvest, 12 embed a player, 40 page only). 117 had no guessable pattern, 9 Cloudflare.
- **New embed-host candidates:** vidlink.pro (4 sites), player.cinezo.live, vidy.st (2 each), vidcore.to/.net (probably Vidfast mirrors: Vidfast's CDN), embed.cinelite.st, player.vidqueen.st, vidly.pro, vidstuck.cc, 1337embed.wtf, player.anthra.to, embed.pstream.cfd, whyworry.site, candlestream.xyz.
- **Shared no-iframe backends:** jordanblackwell.bid (4 sites), totallyacdn.fun (3 sites).
- **Coverage:**
  - HHI S207E1: on no FMHY site.
  - House Hunters S281E1: youshows.org via **vidy.st**, comvie.lol via **embed.pstream.cfd**, movienerds.site (own backend).
  - 1000-lb S9E1: 13 sites.
- **Probe fixes made along the way:** timeouts on page/relay calls, a 150 s cap per visit, errors logged and saved, `RESUME=1`. "No pattern" sites are now marked done, so a resume skips them.

### H2 host vetting (2026-12-31) — table in design §7.6
- **Add (5):** embed.cinelite.st (4/6, best), player.cinezo.live (3/6), vidlink.pro (2/6; documented; MAL anime route), player.vidqueen.st (2/6), 1337embed.wtf (2/6, 1080p). All use their own CDNs, none are unsafe, none hijack.
- **Duplicates:** vidcore.to/.net and vidy.st run on Vidfast's CDN. Use them only as Vidfast mirror domains.
- **Parent-locked:** embed.pstream.cfd plays only inside comvie.lol, which makes comvie.lol a recipe candidate.
- **Reject:** vidly, vidstuck, anthra, whyworry, nxsha, vidnext (0/6 standalone).
- **Unique coverage from new hosts: none on the panel.** The only unique episodes came from recipes: movienerds.site and comvie.lol for House Hunters S281, 2/2 each. So H5 (the recipe tier) is worth building.
- **Fix in our sources:** VidSrc 0/6 (dead or rotated?); Vidnest redirects to vidnest.org.
- **Before shipping H3:** run a larger coverage panel (about 60–100 titles). Six titles can't show unique gain well.

### H4 coverage panel (2027-01-01) — table in design §7.6
- **Coverage:** 86 titles. Current sources 68 (79%); with everything 74 (86%). All the gain is in reality, docs, kids and foreign TV. Movies and mainstream TV are already 100%.
- **Sources to add:** **embed.cinelite.st** (host, 65 plays) and **movienerds.site** (recipe, 66 plays). Together they cover all 6 extra titles. cinezo and comvie are redundancy only. Drop vidqueen, 1337embed and vidlink.
- **Nowhere (12):** live, news, sport, awards and public-TV titles.
- **Current sources:** VidSrc on vidsrc.to has 5 unique titles, so the fix paid off. Frembed and KinoHub 0: they're click-to-play, so fix the synthetic click (use a trusted, CDP-style input that reaches nested frames) and re-measure.
- **Probe robustness:** the test app got stuck 4 times during the run. The probe now stops after 12 hangs in a row and a loop resumes it (`RESUME=1`).

### Build order (proposed)
1. **H1 — finish the audit run.** Re-run `fmhy-probe.mjs` (PAR=6, about 45 min for 203 sites) and collect the embed-host list.
2. **H2 — vet each candidate host.**
   - Find its URL contract (documented page if any, else the iframe `src` pattern).
   - Check that it plays standalone (no parent Referer, content check passes).
   - Check its CDN against our existing sources for duplicates.
   - Check it against FMHY's unsafe list.
   - Note ad/popup behaviour.
   - Output: a review list. The user approves each host.
3. **H3 — add the approved hosts.** Add them as Tier 1 definitions (`origin: fmhy-audit`), each with a contract test. New hosts start at the back of the harvest order and the board (S2a) promotes winners.
4. **H4 — coverage panel.** About 60–100 titles across the catalogue (popular and long-tail TV, reality, old and new, movies, anime, non-English; HHI S207, House Hunters S281 and 1000-lb Sisters S9 included).
   - Measure the share of panel episodes the current sources find.
   - Measure each candidate host's and each recipe site's **unique gain**.
   - Approve hosts by unique gain.
   - Build H5 if host-less sites still add unique coverage.
   - Re-run on every audit, so coverage is tracked over time.
5. **H5 — recipe tier.**
   - The harvest tries host-less FMHY sites by recipe after Tiers 1-2, with its own budget.
   - Board keys `fmhy:<site>`.
   - Remember "found nowhere" per episode for a few hours.
   - The manual panel stays last.
   - Checklist lines when built.
6. **H6 — host and recipe watch.** **Requirement (user, 2027-01-01):** The dev tool must update both the hosts and as many recipe sites as possible that are tested to work, for maximum redundancy, while keeping one unified, all-in-one frontend browsing experience. So the tool re-tests and updates recipe sites too, keeping every one that passes as a backup, not only those with unique titles. The user runs a dev tool on their Mac (CI later) → we make the source changes → ship them in an app update runs after the FMHY sync diff. It re-probes only new/changed entries and re-checks the audited hosts. It proposes new hosts for review and flags dead ones. Users receive changes through the signed bundle (WP1). The app never probes sites from users' machines.
