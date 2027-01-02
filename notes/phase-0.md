# Phase 0 — working notes

Branch: `phase-0` in `LunchBox-TV/` (origin = TechnoWitchJune/LunchBox-TV, upstream = truelockmc/streambert).
Reference clones (read-only, never npm i / build): `../reference/{fmhy-android,arachnea-stream,webstreamr,streamplay}`.

## Decisions taken (defaults, revisit if user objects)
- Node 22 LTS: `engines.node >=22.12.0`, `.nvmrc` = 22, CI on 22.
- Rename first, clean `userData` slate (design doc open decision 5). localStorage `streambert_` prefix untouched until Phase 1 migration.
- Updater: GitHub `TechnoWitchJune/LunchBox-TV` only; Codeberg removed. Main process verifies SHA-256 (asset `digest` from GitHub API, else `SHA256SUMS.txt` release asset) before running any installer. No hash → refuse.
- Logo: existing Streambert artwork kept as placeholder until user supplies LunchBox SVG.
- Store: zustand. Router: hand-rolled stack router (file:// app, custom back-stack semantics).

## Findings while reading
- MoviePage/TVPage progress loops diverged (TV polled regardless of supportsProgress) — moot, all 10 sources have supportsProgress: true.
- Original `useLayoutEffect` "set webview src to about:blank when playing stops" was effectively a no-op: the webview is unmounted in the same commit, so the ref is already null.
- Player extraction: setting the webview to about:blank on unmount (even done "correctly" from Player's own layout-effect) aborts with ERR_FAILED because the element is detaching. Dropped — removal destroys the guest anyway. Matches upstream's effective behaviour.

## Status (end of session 2026-12-26)
All §13 Phase 0 items done on `phase-0` (10 commits, 118 tests). Clean-clone `npm ci` + lint + format:check + test + vite build all pass. Local electron-builder produced AppImage/deb/exe.
Player extraction verified with `tools/scenarios/player.mjs` — DOM snapshots identical to pre-refactor baseline (`tools/out/player-before.json`).
Not verified: CI on GitHub (branch not pushed yet — needs user OK); WM_CLASS/app_id on a real X11/Wayland session; Windows install/run.

## Behaviour deltas from upstream (accepted)
- Movie webview gets tabIndex -1 + black bg (TV already had them).
- Stream-resolve effect re-runs on item change (upstream could get stuck).
- TV progress tick no longer restarts when skipTimings identity changes.
- Upstream bug preserved: MoviePage clears anilistData on source switch and never refetches.

## Sync merge (src/sync/) — open design questions
1. **RESOLVED in phase-1 ceba761 (per-device positions, see notes/phase-1.md "rewatch").** §16.1.3 headline scenario is NOT solved by the rule as written: if the laptop genuinely plays later, its last_played is also later, so position still rewinds to 2:00. Test pins the as-specified result. Needs a decision (e.g. prefer max position within the same "session"/when neither completed? keep as is?).
2. **RESOLVED in phase-1 ceba761 (completed_at, last-change-wins).** `completed = a OR b` is sticky forever → a rewatch can never resume mid-title once any device completed it. Probably needs a "rewatch" generation counter or `completed` reset tied to last_played.
3. Implementation choices made: tombstones are never cleared by resurrecting upserts (needed for order-independent convergence); equal last_played breaks on greater position_s (needed for associativity).

## Follow-ups
- Maintainer email in package.json linux.maintainer is a noreply placeholder.
- Old movie.*/tv.* i18n keys now unused (moved to player.*) — prune with Phase 1 i18n pass.
- eslint 9 is EOL; move to 10 once eslint-plugin-react(-hooks) support confirmed.
