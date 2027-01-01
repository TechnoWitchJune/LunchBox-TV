# Phase 1 — working notes

Branch `phase-1`, stacked on `phase-0` (PR #1). Retarget to main once #1 merges.
Gate (§13): two profiles with independent history, resume and playlists; data survives reinstall via export.

## Key technical decision
- **SQLite = built-in `node:sqlite`** (DatabaseSync). Probed: Electron 45.2.1 bundles Node 24.22 / SQLite 3.53, works in main process. No native module → no electron-rebuild, no allowScripts change, no per-arch builds. Unflagged from Node 22.13 → engines bumped to >=22.13.0 (tests run it under system Node).

## Plan (one commit per step)
1. `src/db/`: open `userData/library.db` (WAL, foreign_keys), `user_version` migrations, repository (single write choke point that stamps `updated_at` and writes tombstones — Phase 5 log hooks in there). Tests on `:memory:`.
2. IPC `library:*` + preload API; renderer library store becomes profile-scoped and hydrated from the DB. Store keeps exposing the legacy shapes (`saved`, `savedOrder`, `progress`, `watched`, `history`) as derived views so pages don't change. One-time localStorage → profile "Me" migration (localStorage left in place, no longer written).
3. Settings split: key registry marks each storage key profile- or device-scoped; `storage.get/set` route profile keys to an in-memory cache of `profile_settings` (hydrated on profile switch). Call sites untouched.
4. Profiles: picker at launch (skipped when only one profile), CRUD, avatars (content-addressed `avatars/<sha256>.png`, resized ≤512), optional PIN (device-local, never synced), kid flag; per-profile partitions `persist:profile-<id>` replacing `persist:player`.
5. Playlists UI. Watchlist ("saved") becomes a built-in playlist per profile.
6. Resume: store position_s/duration_s; Player seeks to the saved position on first valid sample.
7. Export/import bundles (versioned JSON incl. avatars), import merges through `src/sync/merge.js`.

## Schema deviations from §8.1 (decided here, record why)
- `media_meta` (device-local cache; not synced): title/poster/year/rating/episode name keyed by media_key. Saved/history/playlist rows need display data without a TMDB round-trip; upstream denormalised it into each localStorage entry. Other devices re-fetch.
- `watch_state.in_history`: history ≠ watch state upstream — "remove from history" keeps progress, and "history disabled" still records progress. Plain LWW field.
- `profile_settings(profile_id, key, value, updated_at)` for §16.1.4's per-profile settings.
- `playlists.kind` ('user' | 'watchlist') so the migrated "saved" list is a playlist with a stable id per profile.
- `meta(key, value)` for local flags (legacy-migration done, device id).

## Device-scoped (not profile) keys
apikey/secret keys, theme/accent/font/compact/reduceAnimations, downloadPath/downloaderFolder, localFiles, invidiousBase, autoCheckUpdates, updateSource, gamepad, discord RPC, episodeReleaseCache, sourceFailoverCache, dlTime_*/dlDur_* (downloads are files on this machine).

## Status (2026-12-26)
All steps committed on local branch `phase-1` (stacked on `phase-0`, not pushed):
8129c20 db · 060ea96 profiles · 8456ec4 partitions · e068182 resume · d6448f0 playlists · d3e941e bundles.
Gate met: scenarios profiles/resume/reinstall all pass; 205 unit tests; lint 0 errors, no new warnings.

## Decisions made in this phase
- Backup v2 = `{library: <bundle>, device: {...}}`; the bundle is `{format:"lunchbox-tv-library", version:1, records:[change records], meta, avatars}`.
  Import uses the sync merge rules record by record, so it's idempotent and newer local edits win. v1 backups still import (legacy path → active profile).
- PIN hashes are never exported, so PINs are re-set per device. API keys/tokens stay device-local.
- Importing a bundle that has profiles replaces *pristine* local profiles (no watch data, empty watchlist, no playlists), e.g. the fresh "Me".
- Avatars travel as base64 and must match their sha and decode via nativeImage (≤512px) before they're written.
- Kid profiles get ageLimit 12 by default (profile setting).
- Scheduled backups write v2.

## Open questions / known gaps
- RESOLVED (ceba761): §16.1.3 rule doesn't solve its own headline example; `completed` OR is sticky, so a rewatch can't resume. Replaced by per-device positions; see "Rewatch" below.
- RESOLVED (197995c): Kid profile can change its own age limit. Profile settings are now guarded by an adult PIN for kids.
- PIN verify has no rate limiting.
- RESOLVED (c03815e): Upstream `persist:player` cookies aren't migrated into per-profile partitions. They're seeded once per profile.
- Avatar import via the native dialog is untested in automation.
- Intermittent 401 in logs, source unknown, not reproduced.

## Follow-ups after the gate (user requests, 2026-12-26)
- 8943873: delete-profile confirm replaces the editor's Save/Cancel row (focus moves to the confirm's Cancel).
- 197995c: Settings split into **Profile settings** (with the edit-profile controls) and **General settings**.
  The PIN policy lives in `src/ipc/profileGuard.js` and is enforced in main. The user chose: an adult's PIN guards kid profiles, unlocked once per session.
  - Kids can't have their own PIN.
  - Adding any profile needs an adult PIN once one exists (my call, to stop a kid adding an unrestricted profile).
  - At least one adult must remain, and the last adult PIN can't be removed while kids exist.
  - Locked setting keys: ageLimit, ratingCountry, plus clearWatchData; other profile settings write freely.
  - Scenarios: guard.mjs, delete-confirm.mjs (profiles/reinstall updated for the new rules).
- Known: General settings (incl. Reset app, Backup restore) are not PIN-guarded. After restoring a backup on a new device no PINs exist, so kid profiles are unguarded until an adult sets a PIN again.
- Known: new strings are English only; the other locales fall back to English.
- (next commit) General settings need an adult PIN while kid profiles exist. Main refuses reset-app, library:resetAll, library:importBundle and delete-all-downloads without it.
- Popup report (2026-12-26): code review found no regression. The window-open handler, `allowpopups="false"` (inherited from upstream) and request blocking are unchanged from upstream b61acee.
  One behavioural difference: the per-profile partitions start with no cookies or site storage. Not reproduced yet; need the movie/source and the kind of popup.
- Popups and captchas reported in the newest Dune: a captcha was among them, so this was the per-profile partitions starting with empty cookie jars (my Phase 1 change).
  Fixed by a one-time cookie seed from persist:player (src/ipc/cookieSeed.js), tested by the cookies.mjs scenario with real cookie stores.
  Each new profile still solves a site's captcha once (that's isolation). Old clearances may already have expired.

## Rewatch (ceba761). This deviates from design §16.1.3, deliberately.
- `completed` + `completed_at`: last change wins, so unmarking syncs. `play_count` = max, counting finishes.
- Per-device `positions` CRDT (src/sync/watchPositions.js). The displayed position is derived:
  1. Drop any entry another device had already seen (F.b >= E.at).
  2. Of the rest, take the furthest by pct, then seconds; a finish counts as furthest.
  - A device's `b` is fixed per viewing session (5 min gap) and never shrinks.
  - Known edge: when live sync lands mid-session, the device still uses its session-start knowledge. That's intended.
- Finishing resets the position. A later write is a rewatch: it resumes and the title stays watched.
  Credits after the finish don't count (player stops saving after the auto-mark; repo ignores >=90%).
- Pages see a finished title as progress 100, matching upstream.
- Recommendations use watched titles as seeds and exclusions (src/utils/recommendations.js). The §8.4 weighting is still to come.
- Scenario: rewatch.mjs. resume.mjs now expects "Resume" once a position is saved.

## Endless home rows (user request, 2026-12-26)
- Recommended, Trending Movies, Trending Series and Top Rated page through TMDB
  (`src/utils/pagedFeed.js` + `usePagedFeed.js`). Each row is a set of sources;
  each source is a chain of endpoints read in order. Recommended uses one source
  per seed: `/recommendations`, then `/similar` once those run out (recs are
  usually only 1–3 pages). Every round pulls one page per live source,
  interleaves them, and dedupes against what's shown and the exclude set.
  Items are revealed 20 at a time, so a 5-seed round doesn't dump 100 cards or
  100 rating lookups on screen at once. Capped at TMDB's page 500. After a
  failed round it backs off for 5 s.
- Trending page 1 still comes from App (it also drives the hero and the
  30-minute localStorage cache). The feed starts at page 2.
- Carousel: manual navigation within 6 items of the loaded end requests the
  next page. Stepping past the end waits there instead of wrapping. The idle
  auto-cycle never loads; it loops over what's already loaded. The dots are a
  window that follows the active item.
- List view (changed at the user's request): each row keeps the usual
  cards-grid but shows one page of 20 cards at a time, with the carousel's
  ‹ › buttons and dots (components/PagedGrid.jsx). The page after the current
  one is prefetched. › past the loaded end waits for the fetch and then
  advances. A finished list wraps to page 1, and ‹ is disabled on page 1.
  Rows no longer grow, so no row buries the ones below it. This replaced an
  interim version that had a Show more button plus scroll-loading on the
  bottom row.
- useRatings now only looks up titles it hasn't resolved yet. Previously each
  appended page restarted all lookups, and a superseded run dropped its cache
  writes.
- Scenario: tools/scenarios/paging.mjs. drive.mjs fixtures can now be
  functions of the URL, and the driver records `d.tmdbRequests`.
- Not done: search results (SearchModal) still show page 1 only, and nothing
  is virtualised (a long list-view session keeps every card mounted).

## First-run profile setup (user request, 2026-12-26)
- A fresh install, or a launch after Reset App, no longer creates an empty
  "Me". The session goes to `status: "setup"` and shows FirstRunSetup:
  ProfileEditor in `firstRun` mode, titled "Create your profile". It has no
  kid toggle, because a kid needs an adult PIN and no adult exists yet, and
  no Cancel. Creating the profile activates it directly. The API-token screen
  follows, as before.
- The setup screen also has "Restore from a backup" for LunchBox v2 bundles.
  importBundle into an empty library just adds the bundle's profiles. A v1
  (Streambert) backup has no profiles of its own, so the screen asks the user
  to create a profile first and then import it from Settings.
- Upgrading Streambert users still get their localStorage migrated into "Me"
  (design §8.2). That's not a blank first run, so no setup screen is shown.
- If the user creates a profile and then restores in Settings, the new
  profile is replaced while it's still pristine (repo.isPristine), so no
  stray empty profile is left behind.
- Scenarios: `_lib.createFirstProfile(d, name)`. Scenarios that start from
  upstream localStorage (seedLegacy) are unaffected.
