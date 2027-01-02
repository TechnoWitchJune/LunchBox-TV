# Phase 2: Controller, TV UI and branding (branch `phase-2`, off `phase-1.5`)

Spec: design doc §13 (Phase 2), §9 (controller + TV UI), §10 (branding and theming), §17.3 (input contract) and §17.7.
**Gate:** complete a session (pick profile, browse, search, play, resume) with a controller only, on a TV, with the mouse unplugged. Also switch themes and set a background image without restarting.

`phase-2` is stacked on `phase-1.5` (PR #3). Rebase it onto `main` once #3 merges.

## Status (2026-12-27)

### WP0: Logo. Done.
- **Source of truth:** `LunchBox-TV/branding/logo.png`, one colour on transparency. `branding/README.md` explains how to swap it.
- **In the app:** `AppLogo` (`Icons.jsx`) draws it as a CSS mask filled with `--red`. It is always the current accent (preset, custom or theme) and recolours live. Used by the rail and the first-run, downloads and subtitles screens. The glow is a `drop-shadow` in `--red-glow`.
- **Generated assets:** `npm run brand` (`scripts/brand-assets.cjs`, no new dependencies; it uses the installed Electron offscreen) regenerates:
  - `public/icon.png` (512) and the `public/sized/*` Linux set: a rounded dark tile with the logo in the default accent;
  - `public/favicon.png`;
  - `public/installer-sidebar.bmp`: now the proper NSIS 164×314, 24-bit; the old file was 500×500.
  - The colours come from `branding/brand-colors.json`.
- The upstream mark `public/logo.svg` is removed. `index.html` uses `favicon.png`.
- ESLint treats `scripts/**/*.cjs` as Node.
- `topbar.mjs` checks the mark is a mask of the PNG, in the accent, and recolours when `--red` changes.
- **Caution, flagged to the user:** the artwork contains third-party console trademarks (Wii, Xbox, GameCube, GBA, Switch, Steam).

### WP1: Input loop. Done.
- **One core:** `src/utils/padReader.js`, `createPadReader()`. It is self-contained (no imports, no outer refs) so `playerGamepadScript.js` embeds it via `toString()`; the app loop and the player share the same source.
- **Deadzone:** hysteretic, enter 0.50, exit 0.32. **Repeat:** 320 ms, then every 105 ms.
- **All pads:** every connected pad is read; the most recently used one steers.
- **Focus gate:** with the window unfocused or hidden, nothing is emitted. Buttons held when focus returns are a baseline, not presses.
- `gamepad.js` `startGamepadLoop` uses the core and exports `windowHasFocus()`; the old `readFirstPad` and flat deadzone are gone.
- **Tests:** `padReader.test.js` (6) and `playerGamepadScript.test.js` (2, drives the embedded script with fake globals).
- **Scenario:** `tools/scenarios/gamepad.mjs` stubs `navigator.getGamepads` and `document.hasFocus`. It covers D-pad, stick hysteresis, hold-repeat, A/B, a second pad and the focus gate: 11/0.

### WP2: Focus engine. Done (first pass).
- **`src/utils/focusEngine.js`** replaces `gamepadSpatialNav.js` (deleted). It keeps the same API names, so callers only changed their import.
- **Focusables:** only real ones. No more `cursor: pointer` scanning. 13 `<div onClick>` controls went through `pressable()` (`src/utils/pressable.js`: role, tabIndex, Enter/Space). Backdrops and stop-propagation panels stay unfocusable. The Downloads poster stays mouse-only (its title does the same thing).
- **Geometry:** `spatialTarget()` is pure and unit-tested. Score = edge gap + 2.5 × cross gap + a flat 200 for leaving the band.
- **Rows:** `data-focus-row` (+ `data-focus-axis="y"` for the rail).
  - Along a row it stays inside. At the end it leaves only for something in line that isn't a parallel row (judged on the target's row rect, so the whole rail counts).
  - Entering a row: its memory, else `data-focus-default` (the carousel centre, the rail's current page), else geometry.
  - Marked rows: home rows, the hero actions, the rail.
- **Stable keys:** `data-focus-key` on MediaCard and carousel tiles. Duplicate keys (a looping carousel) resolve to the nearest index.
- **Start:** `data-focus-initial` or `[data-primary-action]` (Play). `data-focus-noinitial` on the rail and top bar.
- **First press:** a direction or A press with no ring only shows it. Previously it moved, or clicked unseen.
- **Per-route restore:** `useGamepadNav` subscribes to the router and calls `setFocusRoute(key, liveKeys)`.
  - It runs only if the pad was in use. It waits up to 1.5 s for the page.
  - Popped visits are forgotten.
  - The same descriptor re-finds the element after a re-render.
- **Visibility:** off-screen items count, so rows below the fold are reachable.
- **Carousel:**
  - Arrows and dots are `data-gamepad-ignore`.
  - A fires a cancelable `lbx:activate` before `click()`, and every tile opens its own title on it. The mouse keeps click-to-spin.
  - Auto-advance pauses while focus is inside.
- **Tests:**
  - `focusEngine.test.js` (7);
  - `tools/scenarios/focus.mjs`: start, hero row, carousel default, row memory both ways, row→rail, rail ends, rail→content, Back restore. 12/0.
  - `gamepad.mjs`'s identifiers are now text-based, and its last step presses up (down can be the page end now).
- **Not yet:**
  - PagedGrid rows don't page on right at the last visible card (the arrow is focusable instead);
  - modal scoping still guesses by coverage (WP3);
  - keyboard arrows don't drive the ring (WP4).

### WP3: Dialog primitive. Done.
- **`src/utils/useDialog.js`** (`const ref = useDialog(onClose, opts)` on the dialog's outer element) replaces `useModalBehavior` (deleted). `src/utils/dialogStack.js` is the dependency-free stack the engine reads.
  - **Stack:** z-index `10000 + depth × 10` (above the fullscreen player); toasts moved to 20000. A root that's swapped out and back gets it again.
  - **Esc / B:** close the top dialog only (Esc in capture phase).
  - **Tab:** trapped inside. The engine scopes the ring to the top dialog's root (the coverage guess is gone), and B → `closeTopDialog()`.
  - **Focus in:** `[data-autofocus]`, else the first control that isn't `[data-gamepad-close]`.
  - **Focus out:** DOM focus back to the opener (or `returnFocus`). The ring is restored via `snapshotFocus()` / `restoreFocus()`, so it survives a re-render.
  - Options: `enabled`, `returnFocus`, `autoFocus`, `zIndex`.
- **Adopted by:**
  - all 12 former `useModalBehavior` modals, the download modal's nested SubtitleBrowser (which wasn't registered before, so Esc in it closed the parent), and the search filter pop-over (which used to focus its ✕);
  - QuickActions (Esc / B leave a submenu first), Power, AvatarPicker (all three dropped hand-rolled Esc and focus return), the profile menu's PIN step;
  - the TV episode description pop-up, Add to playlist dropdown, the Downloads progress pop-over and the player's Source list.
  - Inline PIN pads (profile picker, guards) are page content, not dialogs.
- **`src/utils/inputDevice.js`:** "pad" | "keyboard" | "mouse". It switches on presses (trusted pointerdown/keydown, and pad events from `useGamepadNav`), never on movement. The ring follows a dialog, or a route change, only when the pad opened it, so a mouse-opened dialog doesn't drag focus back to an old ring. WP4's glyphs will use it.
- **Driver:** `d.key(key, {shift})` and `d.mouseClick(selector)` send trusted CDP input.
- **Scenario:** `tools/scenarios/dialogs.mjs` covers Power from the rail (ring on the first option), no escape, nested confirm z-index + B closing only the top, QuickActions back to the same tile, Tab trap, Esc top-only and the mixed mouse/pad return. 17/0.

### WP4: Input contract + hint bar. Done.
- **The §17.3 table, checked end to end** (`tools/scenarios/contract.mjs`, 13/0).
  - **Pad:** A, B, View, Start, Y already worked. LB/RB now also step a series' seasons (`useTabStep(step, enabled)` in TVPage, only with more than one season). Settings now uses `useTabStep` rather than its own copy.
  - **Keyboard / mouse** (`src/utils/useKeyboardNav.js`):
    - Arrows drive the ring through `moveFocusByKey()`, which starts from DOM focus when the ring isn't showing. `keyBelongsToField()` keeps typing, select, slider and number keys; up/down still leave a one-line text box.
    - Esc, Backspace (outside text) and the mouse's Back button (button 3) are Back when no dialog is open. The Back check is deferred by `setTimeout(0)`, so a pin pad or page search that claims the key (`preventDefault`) wins. The Downloads search now claims Esc only while it's open.
    - The ring follows DOM focus moved by a component (`syncRingToDomFocus` on focusin).
  - **Enter = A:** on a carousel side tile Enter opens it, like A (`pressable(fn, { onKey })`), while a click still spins.
- **Hint bar** (`src/components/HintBar.jsx`; pure logic and glyph tables in `src/utils/hints.js`, 7 tests).
  - **What it shows:** from the focused element (`describeFocus`: `data-hint`, field type, `[data-primary-action]` text, `[data-qa]` → Open + Options), dialog state (Close only), Back only when the stack has something, LB/RB when a `useTabStep` is active, and the player's own two hints.
  - **Updates** on focus, dialog, player, tab-registry and device changes (each module got a tiny subscribe). It reads the ring with the side-effect-free `peekGamepadFocus()`.
  - **Glyphs:** Xbox / PlayStation / Nintendo (from the Gamepad id via `padFamily`; Xbox is checked first because its id also says "Wireless Controller") / keyboard. The pad index now rides on reader events (`pad` on `dir` too). It's hidden for the mouse.
- **Engine fixes the scenario found:**
  - Descriptors carry their scope root, so an index recorded inside a dialog is never resolved against the page. That bug sent the ring to Home after closing Power when the hint bar re-rendered.
  - `ringActive()` ("ring showing" even if its element just vanished) decides whether a dialog's ring follows.
  - Route restore runs for the keyboard too, not only the pad.
- All rail buttons have `data-rail` ids.
- **Not done:** Home / Guide stays unused and X reserved, per the table; X is used inside the OSK (WP5). On Windows the mouse's Back may arrive as an `app-command` in the main process rather than DOM button 3. That needs checking on the target hardware (WP9 gate).

### WP5: On-screen keyboard. Done.
- **`src/components/osk/OnScreenKeyboard.jsx`**, mounted once in App and driven by `src/utils/osk.js` (`openOsk(el)`, `closeOsk()`, `isTextField`, `writeField`, `submitField`).
  - It's a `useDialog`, docked bottom-centre, so the field and the live results stay visible; its z-index puts it above the search pop-up.
  - Keys are buttons, so the focus engine moves between them with no special code. `data-autofocus` puts the ring on Q.
  - It writes through the native value setter plus an `input` event (React `onChange` fires). Enter dispatches a keydown on the field (and `requestSubmit` for forms).
- **Opening:** A on any text field (`useGamepadNav`), and automatically when the search pop-up opens with the pad (`SearchModal`).
- **Pad buttons** (`useDialog({ onPadButton })`; `useGamepadNav` asks the top dialog first): X backspace, Y space, LB/RB caret, Start done, View swallowed. B closes it (top dialog).
- **Editing:** a real keyboard types into it while open. Its own caret always starts at the end (you can't see the field's caret from a couch), and the preview line shows it.
- **Layouts** (`layouts.js`): `text` (letters with ⇧ one-shot shift, plus symbols) and `base32` (32 keys, with the §16.1 filter `base32Filter`: upper-case, 0→O 1→I 8→B, everything else dropped). The action row always has ⏎ Enter ("Search" on search boxes) and Done.
- **Pure editing** in `src/utils/oskEdit.js` (`applyKey`: insert at caret, backspace, left/right/home/end/clear, maxLength, filter); 6 tests.
- **Hint bar** in the OSK: A Key · X Delete · Y Space · LB RB Move cursor · ≡ Done · B Close. X/Y glyphs added per family (PlayStation □ △, Nintendo Y X).
- **Scenario:** `tools/scenarios/osk.mjs` covers Y → search + OSK, typing "dune" with D-pad + A, X / Y / LB with caret insert, Start keeps the text with the ring on the field, A reopens it, real keys, B closes only the OSK, and Search submits. 15/0.

### WP6: Scaling. Done (rem + overscan + ring); inline → classes deferred.
- **rem on `--ui-scale`:** `html { font-size: calc(16px × --ui-scale) }`.
  - `global.css`: 1,341 px literals → rem, mechanically. The 165 under 2px (hairlines) stay px.
  - JSX: 965 inline-style length values → rem strings by codemod (numbers on length props and px inside strings; unitless props untouched).
  - 47 svg `width` / `height` attributes → rem (`rem()` helper, `src/utils/rem.js`).
  - Prop-driven sizes (Avatar, toggle knobs, titlebar offset) and the carousel's JS `translateX` → `rem()`. Measured positions (the player's source menu) stay px.
  - `webFrame.setZoomFactor` is gone (preload too).
- **Interface size** (`src/utils/uiScale.js`, Settings → Appearance; `uiScale` key):
  - **Auto (TV)** is the default: height / 630, clamped 1–2.5, so 1080p ≈ 1.71 and 14px body text → 24px. Auto follows window resizes.
  - Fixed choices: 85–200%.
  - The old `fontSize` (sm / normal / lg zoom) is ignored.
- **TV overscan:** `--overscan` (% per edge, choices 0 / 2.5 / 5 / 7.5 / 10; `tvOverscan` key) → `--safe-x` / `--safe-y`. **Default 0 (fill the window)**, changed after use: a 5% default left black bars round the app on every monitor and on TVs that don't crop. The key moved from `overscan` to `tvOverscan`, because autosave had written the old default there on any Appearance change.
  - Applied to the rail, `.main`, toasts, the saved toast, the hint bar and the OSK. Backdrops and the fullscreen player stay full-bleed.
  - The §9.3 "5% inset" is available as a setting for TVs that crop; it isn't the default.
- **Focus ring:** white outline + accent band + dark halo. It was `var(--accent, red)` with `--accent` undefined, so it was always red.
- **Fixes the scenarios found:**
  - `data-focus-clip` on the carousel wrapper. At large scales the outer tiles sit clipped under the rail and blocked left → rail.
  - Carousels skip auto-advance while `ringActive()`, so row memory isn't stale.
  - `.main::after` spacer so the hint bar never hides the last row.
  - `useAutosave` flushes a pending save on unmount / beforeunload. It used to drop a change made < 400 ms before leaving Settings or reloading (pre-existing bug).
- **Scenario:** `tools/scenarios/scaling.mjs` covers the Auto formula, 100 / 150% live (labels and inline styles scale), overscan 0 / 10% rail and content insets, persistence across reload, Auto restore, and the ring colours following the accent. 13/0. `focus.mjs` now walks direction-aware (its layout depends on the scale).
- **Deferred to WP9:** "inline styles → classes". The rem codemod already makes them scale, which was the reason for converting them, but `SettingsPage.jsx` still has ~300 inline style objects. New WP6 UI uses classes (`.settings-field-label`, `.settings-choice-row`, `.settings-field-hint`).

### WP7: Theming. Done.
- **Semantic tokens:** `--red` / `--red2` / `--red-dim` / `--red-glow` → `--accent` / `--accent-hover` / `--accent-dim` / `--accent-glow` (194 uses).
  - The ~35 hard-coded `rgba(229,9,20,a)` literals became `color-mix(in srgb, var(--accent) a%, transparent)`, so they follow the accent now. Before, they stayed red whatever the accent was.
  - The error screen and the window-close hover keep a literal red (danger, not brand).
  - New tokens: `--focus-ring` (the ring's outline; white by default), `--app-bg-image`, `--app-bg-dim`.
- **Theme files** (`src/utils/themeSchema.js`, pure, 10 tests): `{ name, colors: { bg, surface, surface2, surface3, border, text, text2, text3, accent, accent-hover, focus-ring, rating }, background: { image, dim } }`.
  - Validation: JSON.parse only, never eval. Whitelisted tokens; hex colours only. Unknown keys are dropped with a warning. 64 KB cap. Name cleaned and capped. Colours a theme leaves out inherit the default.
  - **Contrast:** text below WCAG AA (4.5:1) on bg / surface / surface2 refuses the theme. Weak secondary text, dim text, accent or focus ring (3:1) only warns.
  - **Scrim:** `safeDim` raises the dim until text reads at AA over an all-white *and* an all-black photo (0.4–0.9). If even 0.9 isn't enough, the background is dropped.
- **Main process** (`src/ipc/themes.js`, path guard tested):
  - `themes:list` reads `userData/themes/*.json` (≤ 100).
  - `backgrounds:read` takes a bare file name, resolved and re-checked to stay inside `userData/backgrounds`. It returns bytes, and the renderer makes a `blob:` URL. So no remote URL (tracking pixel) and no other file is reachable, and the CSP needs no change.
  - `backgrounds:choose` copies the picked image in under a sanitised name (≤ 25 MB).
  - `themes:open-folder` opens the themes folder.
  - Both folders are `fs.watch`ed, and a change sends `themes:changed` (hot reload).
- **Runtime** (`src/utils/themeRuntime.js`): `applyAppearance()` covers theme + accent + background and is used at startup, by the Settings live preview / save / revert, and on hot reload.
  - The last user theme is cached in localStorage, so startup doesn't flash the default.
  - A theme's own accent beats the accent setting (Settings says so); the player gets the live `--accent`.
  - A theme file that turns invalid falls back to the default but stays selected, so fixing the file brings it back.
- **Background** (`body::before` image + `body::after` scrim of `--bg` at `--app-bg-dim`): only while `body.has-app-bg`, which turns the page backgrounds transparent.
  - Your own image (Settings → Background image, with a dim of 50–90%) wins over the theme's.
  - Settings shows when the dim was raised, when an image is missing, and when the image comes from the theme.
- **Built-ins:** "Dark" renamed **LunchBox TV** (id unchanged). New **High contrast**: black, white text and borders, a yellow `--focus-ring`, and a thicker ring (`body.theme-high-contrast`). Every built-in passes the AA check (tested).
- **Custom theme editor:** shows contrast problems live as you edit.
- **Scenario:** `tools/scenarios/themes.mjs` (9 steps): tokens, High contrast, hot-reloaded files (bad JSON and unreadable themes refused with reasons), theme accent, live file edits, the theme background (blob: URL, raised scrim, page transparent), path refusal (theme and direct IPC), your own background and dim across a restart, and custom contrast warnings.
- **Not done:** the background isn't in backups (the image file lives in userData). Other locales fall back to English for the new strings; WP9 decides the locale set.

### WP8: Brand placement + launch animation. Done.
- **No white flash:** the main window is `show: false` until `ready-to-show`, and `backgroundColor` is the theme's `--bg` from the last run.
  - The renderer sends the bg on every apply (`window:set-background`, hex-checked), and main saves it to `userData/window-bg.json`.
- **Appearance moved from App to Root** (`useDeviceAppearance`): theme, accent, background, Interface size, overscan, compact and reduce-animations.
  - Before this, the profile picker (the first screen on a TV) always showed the default colours at 100% scale, because those were only applied once a profile opened. Fixed.
- **Launch animation** (`src/components/brand/LaunchSplash.jsx`, mounted in Root over whatever loads underneath; it never gates startup):
  - The timeline: the mark pops in dead centre, the wordmark grows out of it, then everything fades. 1.5 s.
  - **Skippable:** any key or click (captured and swallowed, so it doesn't also act on the page), or any pad button. The splash is a `useDialog`, so `padButton` claims the press; B closes it too.
  - **Reduced motion** (the OS setting or Settings → Reduce animations, read from storage because body.no-anim lands an effect later): a static lockup that crossfades away at 0.9 s.
  - It runs once per launch (a reload counts).
  - `drive.mjs` turns it off (`LUNCHBOX_NO_SPLASH=1` → `window.electron.appFlags.noSplash`) unless a scenario exports `splash = true`.
- **`BrandLockup`** (mark + wordmark, sizes sm–xl) is used on:
  - the profile picker header;
  - the title bar (Win/Linux custom bar);
  - Settings → About (with the repo link);
  - the splash.
- **The rail:** the mark collapsed, and the wordmark beside it when the rail expands on hover or focus (`.sidebar-brand`, `data-rail="brand"`).
- **Discord:** with the cover art off, the app icon now carries `large_text` = the brand name.
- **Scenario:** `tools/scenarios/splash.mjs` (10 steps):
  - timing (gone at 1.2–2.6 s after navigation) and the mark → wordmark animation;
  - the app mounted underneath;
  - key, click and pad skip, with nothing else triggered;
  - reduced motion;
  - the rail collapsed/expanded, About, the saved window bg, and the picker header.
- **Not done:** installer sidebar BMP and app icon (Phase 0 / `npm run brand` own those). Empty states keep their icons.

### WP9: Sweep + gate. Done, except the physical TV gate (yours).
- **Locales:** es / fr / it / zh are deleted (never imported, 0% translated; `src/locales/stats.md` trimmed). en + de stay, and new strings are English-only (§9.4 v1).
  - `t()` extraction in the touched components: the title bar (its `titlebar.*` keys existed but weren't used), plus the carousel's rating badge and arrow/dot labels.
- **Controller before a profile opens.** The pad loop, keyboard arrows, OSK and hint bar were all inside `<App>`, so the profile picker, profile editor and first-run setup couldn't be used by controller at all. That would have failed the gate's first step.
  - Root now mounts `PreAppInput` while no profile is open. B there acts as Esc: the PIN pad and the picker's modes step back (pin → pick, unlock → manage, manage → pick; the editor keeps its own Cancel).
  - `initRouter("home")` gives it a placeholder router until the profile's real one exists.
- **Bugs the controller journeys found** (`tools/scenarios/journeys-pad.mjs`):
  - *A pressed on the picker fired again on Home.* App's new pad reader saw A still held on its first frame and counted it as a press. Now any button already down when a reader first sees a pad counts as held (`padReader`, 1 new test), which also covers hot-plugging.
  - *DOWN from a big Continue Watching tile jumped into the rail.* The rail's Power button was the nearest thing "below". Up/down across rows no longer targets a row that runs the same way (the rail) unless there's nothing else; you enter the rail with LEFT.
  - *After a profile opened, the ring settled on the rail.* Route restore gave up after 1.5 s even when only the rail and top bar had rendered. It now keeps waiting (up to 6 s) until the page has content.
  - *The rail's brand item, once the wordmark was added, lined up with the page*, so UP at the top of the rail left it. Its box is now the mark only.
  - *Leaving the on-screen keyboard cost a decision.* UP from its top row now closes it and moves on into what's under the field (the live search results): `useDialog({ onEdge })`, called when a D-pad move finds nothing further inside the dialog.
- **TV layout at 1080p** (Auto size 1.71×):
  - the spotlight took 79% of the screen, so no row was visible. It's now capped at 60vh, and the first row starts at y≈800.
  - the paged-grid rows showed 4 tall posters a line. They're now **6 a line** (`.paged-grid > .cards-grid` minimum 6.25rem; §17.7 "rails density ~6 tiles").
  - The carousel style is unchanged (3 big tiles; it's a per-profile choice).
- **Controller journey results** (1920×1080, pad only; decisions = A/B/View/Start/Y, with typing on the OSK counted as one, as in Phase 1.5):

  | Journey | Decisions / budget | D-pad moves |
  |---|---|---|
  | Pick a profile | 1 / 2 | 1 |
  | Launch → resume the last show | 1 / 2 | 0 (the ring starts on Resume) |
  | TV details → play the right next episode | 1 / 1 | 0 |
  | Any tile → Watch Later without opening it | 2 / 2 | 5 |
  | Find a home row by name | 2 / 2 | 2 |
  | Switch profile (no PIN) | 2 / 2 | 1 |
  | Open Settings + find a setting by category | 3 / 4 | 8 |
  | First row visible under the spotlight | y=798 (< 960) | |
  | Tiles per line (paged grid) | 6 (5–7) | |

  "Undo an accidental removal" (1, the toast's Undo) is pad-reachable via the toast's button, and journeys.mjs still covers it by mouse.
- **Not done / decided:**
  - **Spotlight follows the focused tile** (optional): not built. The spotlight is a hero that scrolls away once you're in the rows, so following would be invisible unless it becomes a sticky backdrop. That's a design call (Phase 6 has autoplay previews there).
  - **Inline styles → classes** (deferred from WP6): still ~300 in `SettingsPage.jsx`. They scale correctly (rem), so this is code quality only.
  - **Cosmetic:** a row title scrolling under the top bar's fade overlaps the top-bar title. This predates Phase 2.
  - **The TV gate itself** is physical and manual: see "TV gate" in `notes/manual-test-checklist.md`. That includes the Windows mouse Back (app-command) and Guide button checks from WP4.

### Extra (user request 2026-12-27): Power → Log out.
- **Log out** is now the first Power choice. It goes straight to the profile picker (`sessionStore.switchProfile()`, the same path the profile menu uses), with no confirmation; Exit / Sleep / Restart / Shut down still ask first.
- With the controller, the ring is now already on the picker when it opens from inside the app (`PreAppInput` calls `ensureInitialFocus` if the pad was the last device). This also helps the profile menu's Switch profile.
- `power.mjs` step 6 covers mouse and pad log-out; `dialogs.mjs` now expects the ring on Log out.

### Extra (user request 2026-12-27): gradient backgrounds.
- **Background** (was "Background image") is now None · Choose image… · **Gradient**. `src/components/settings/GradientEditor.jsx` has:
  - six presets: Midnight, Ocean, Forest, Dusk, Ember, Aurora;
  - the two colours, edited one at a time in the existing swatch grid with darker rows (`ColorPicker rows`), plus Swap;
  - angle −/+ in 15° steps, wrapping at 360°;
  - balance −/+ in 5% steps (5–95%), a CSS colour hint: `linear-gradient(<angle>deg, from, <mid>%, to)`.
  - Every control is a button: no native colour or range inputs, so it's the same for mouse, keyboard and pad.
- **Stored** as `appBackground: { gradient: { from, to, angle, mid }, dim }`, alongside the old `{ image, dim }`.
- **Rendering:** the same `body::before` + scrim as a picture.
- **Scrim:** since the colours are known, `gradientDim` checks text contrast against 5 samples along the gradient instead of a worst-case white/black photo. So the dim may go down to 0 (choices 0–80%, default 20%), and it's still raised when a light gradient needs it.
- **Theme files** accept `background: { gradient: {…}, dim }`, validated by `parseGradient`; a bad colour drops it with a warning.
- **Focus-engine fix found on the way:** A on a button that restyles itself (React rewrites `className`: `active`, ghost → primary) wiped the ring's `gamepad-focused` class, so the ring vanished until the next D-pad press. `confirmGamepadFocus` now puts it back after the click and after the next renders. This was already the case for every toggle in Settings.
- **Tests:** themeSchema gets 5 new tests (parse/normalise, CSS, dim to 0 / raised, all presets readable at 0, theme files). New scenario `tools/scenarios/gradients.mjs` (7 steps, mouse + pad).

### Extra (user requests 2026-12-27): fullscreen by default, switches instead of checkboxes, performance audit.
- **Fullscreen** is on by default: Settings → All profiles → Appearance → Fullscreen, plus F11.
  - The main process owns the choice (`src/ipc/windowPrefs.js`, `userData/window-prefs.json`, 4 tests), so the window opens fullscreen straight away.
  - Only ever pass `fullscreen: true` to `BrowserWindow`: an explicit `false` makes the window un-fullscreenable on macOS. The scenario caught this.
  - While fullscreen, the Windows / Linux title bar and its offsets go (`html[data-app-fullscreen]`, no `data-win-titlebar`).
  - After a player source leaves its own HTML fullscreen, the window is put back to fullscreen.
  - `LUNCHBOX_WINDOWED=1` opens a window for one run. `tools/drive.mjs` sets it unless a scenario exports `fullscreen = true`.
  - Scenario: `tools/scenarios/fullscreen.mjs` (6 steps: default, setting, restart, F11, pad, env).
- **Switches:** the profile editor's "Keep this generated picture" and "Kid profile" checkboxes are now the same accent-coloured switch as in Settings. It's in `src/components/Toggle.jsx`, `role="switch"`, and Settings uses it too.
- **Performance audit:** `notes/performance-cost.md`, `tools/scenarios/perf.mjs` + `perf-diag.mjs`.
  - Idle CPU is almost all the seasonal snow animation and the always-on gamepad rAF loop: 30–46% → 1% of an M3 core with both off.
  - RAM is 450–650 MB browsing, 600–800 MB playing.
  - The fixes are listed there, not made yet.
  - The driver now refuses to start if its CDP port is taken (a leftover app from an aborted run made later runs drive the wrong instance).

### Feedback rounds (user requests 2026-12-27, `notes/feedback.md` › Done)
- **Chrome:** a header (title, search, clock, avatar) and a full-width footer with the button hints; slimmer header, footer and side menu; Power right under Settings; the logo on an accent rounded square, not focusable; an overlay page scrollbar that peeks in at the right edge; footer hidden while playing.
- **Controller:** Start opens the side menu (B closes it, picking an item closes it); the right stick scrolls; LB/RB page a shelf; Controller Shortcuts when a pad is in use; OSK Shift / Caps (as in Steam Big Picture), Done searches; Close fully leaves search.
- **Focus and selection:** accent-only ring; posters ring the art only; one fill style for selected and focused controls; shelves centre in view when focused; DOWN lands in the same column (never on See all), and stays put on the last shelf; History ✕ hands focus to the next row's ✕.
- **Home shelves:** one style for every shelf (Continue Watching, Watch Later and the TMDB rows): carousel, or a paged grid of one row of 5 large cards; short carousels don't repeat; the hero grows for long titles.
- **Details:** More doesn't resize the backdrop or move the poster; UP from the seasons scrolls to the banner; More isn't focusable on episodes.
- **Menus:** no ✕ on the Power, profile and quick-options menus (Esc / B); quick options always centred, above the footer.
- **Continue Watching:** a show joins as soon as you press Play.
- **Settings:** sticky header; a roomier Profile page.

### Follow (design §16.3). Done.
- **Followed** = series in your Library + **Notify me** titles (the bell that replaces Add to Library on unreleased titles), minus **Muted**. Two hidden system lists per profile, kinds `follow` and `mute` (`src/db/repo.js`).
- **Rules** (`src/utils/follow.js`, pure, tested): news is what aired after the follow day, up to today, not seen (75%) or dismissed; movies once released.
- **Checking** (`src/store/follow.js` + `src/utils/useFollowChecks.js`): at startup and every 4 h, TMDB summaries cached per device; one toast per new item (View → Library › New Episodes), plus the OS notification if on; a once-per-show "add to your Library?" offer when you catch up.
- **Library › New Episodes:** New / Coming up / Following, with ✕ + Undo, Mute / Unmute, Stop notifying. Home's New Episodes shelf is removed.
- **Scenario:** `tools/scenarios/follow.mjs` (26).

### Add to Library (user request 2026-12-27). Done.
- **Like → Add to Library:** the 👍 is a book tilting onto a shelf (shelved when added), with a toast; quick options say Add to / Remove from Library.
- **Library › All** (the first tab, where Library first opens) shows it; the Liked playlist is gone from Playlists. Internally it's still the `liked` list, so data carries over (design §16.3 note).
- **Recommended is driven by the Library:** Library titles weigh 1.5 (watched history at most 1.2), and a non-empty Library shows the row even with nothing watched (`src/utils/recommendations.js`). `recommended.mjs` step 6.
- **Scenario:** `tools/scenarios/liked.mjs` (23).

## Plan (proposed order)
1. **WP1 Input loop** (§9.1). Done, see above:
   - hysteretic deadzone (enter 0.50, exit 0.32);
   - repeat 320/105 ms;
   - every pad, preferring the most recently active;
   - poll gated on `document.hasFocus()` / blur;
   - one source for the in-webview copy (`playerGamepadScript.js`).
2. **WP2 Focus engine** (§9.2). Done (first pass), see above:
   - real focusables (`tabindex`, role, registration);
   - geometric scoring;
   - a rails/rows model (left/right within a rail; up/down between rails, remembering each rail's column);
   - per-route focus restore (router keys).
3. **WP3 Dialog primitive.** Done, see above:
   - focus trap and z-index stack;
   - QuickActions, PowerMenu, ConfirmModal, the search pop-overs and all modals adopt it;
   - retires `.qa-overlay` scoping by coverage.
4. **WP4 Input contract (§17.3) + hint bar.** Done, see above:
   - A, B, View, Start, Y and LB/RB everywhere;
   - a persistent hint bar ("Ⓐ Play · ⧉ Options · Ⓑ Back") from the focused element;
   - glyphs follow the device in use (Xbox / PlayStation / keyboard);
   - keyboard arrows drive the same focus ring (outside text fields and sliders).
5. **WP5 On-screen keyboard.** Done, see above: the top-bar search box and every text field become typeable by pad.
6. **WP6 Scaling** (§9.3). Done, see above:
   - `--ui-scale` + `rem`;
   - overscan safe area (5 % default, adjustable);
   - ≥ 24 px body text at 1080p;
   - a high-contrast focus ring;
   - inline styles → classes (SettingsPage first).
7. **WP7 Theming** (§10.3). Done, see above:
   - semantic token rename (`--red` → `--accent`, …);
   - a theme JSON loader with schema and clamping, contrast validation (WCAG AA) and hot reload from `userData/themes`;
   - a background image + mandatory scrim (`--app-bg-dim` ≈ 0.6), restricted to `userData/backgrounds`;
   - built-ins: default + high contrast.
8. **WP8 Brand placement + launch animation** (§10.4–10.5). Done, see above:
   - `backgroundColor` / `show:false` until ready;
   - a 1.2–1.8 s mark → wordmark animation, skippable on any input and with `prefers-reduced-motion`;
   - the profile picker header;
   - a collapsed / expanded rail mark;
   - the titlebar, Settings → About and Discord.
9. **WP9 Sweep + gate.** Done, see above (the physical TV gate is manual):
   - `t()` extraction as components are touched (§9.4: English-only v1, keep en/de, drop the empty locales);
   - per-row focus memory and rail density;
   - optional: the spotlight follows the focused tile;
   - re-measure the §17.4 journey budgets by controller;
   - the TV gate.
