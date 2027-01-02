# LunchBox TV — Design Document

**Status:** Draft 5 · 2026-12-26 (adds Phase 1.5 / §17, the UX audit)
**Base:** fork of `truelockmc/streambert` (GPL-3.0)
**Target:** Windows + Linux desktop, controller-driven, TV-scaled

---

## 1. What we're building

An all-in-one desktop app for watching movies and TV from a couch, with a game controller, on a TV. Playback happens inside the app. Profiles track what each person watched, drive a "recently watched" rail and content-based recommendations, and own playlists. A background sync keeps a registry of FMHY-curated sources current, including which of them are known-unsafe.

Six requirements, restated as acceptance criteria:

| # | Requirement | Done when |
|---|---|---|
| 1 | Controller + TV UI | Every screen reachable and operable from a gamepad, mouse never required, legible at 10 feet |
| 2 | Windows + Linux | CI produces installers for both from a clean checkout |
| 3 | Profiles | Name + avatar, per-profile history/resume/playlists, synced across your machines |
| 4 | FMHY sync | Periodic, incremental, survives upstream churn, feeds trust + catalog |
| 5 | FMHY metadata | Tier, mirrors, capability tags, category path, first-seen all queryable |
| 6 | Branding + theming | Ships as **LunchBox TV** everywhere including installers and taskbar; logo and wordmark present on launch, profiles, sidebar and About; colours and background image swappable without touching component code |

### Non-goals (v1)

Mobile/TV-OS clients. A hosted service. Downloads/offline. Multi-user concurrent playback. Anything that requires us to operate an indexer.

The TV-OS non-goal is load-bearing, not incidental. Fire OS, Android TV, Chromecast with Google TV, Tizen and webOS are all Android or Android-adjacent; Electron requires a desktop OS with X11/Wayland. Targeting any of them is a rewrite as a native app, not a port, and would mean abandoning this fork entirely.

### Deployment target

**A small x86_64 box running Linux, HDMI to the TV** — e.g. an Intel N100/N150 mini PC. This runs the `x64` Linux artifacts we already build, and the Intel iGPU provides VA-API hardware decode for H.264/HEVC/AV1, which matters because the embed backend decodes inside Chromium.

Verified: `package.json` declares `arch: ['x64']` explicitly on all four Linux targets (AppImage, deb, rpm, pacman), and `win` defaults to x64.

> **Therefore arm64 is out of scope for Phase 0.** A Raspberry Pi would need arm64 targets added (config, not porting — Electron ships arm64 Linux) *plus* a third platform kept green in CI, and Chromium hardware video acceleration on ARM Linux is historically unreliable. If a Pi is ever revisited, check its hardware codec support first; Pi 5 reportedly dropped the Pi 4's hardware H.264 decoder, which would be the worst possible gap for this workload. **Unverified — confirm before buying.**

Phase 2's gate is deliberately hardware-agnostic: any laptop plugged into a TV with a paired controller validates the full couch experience before any hardware is bought.

### Development environment — read before the first commit

```bash
git clone https://github.com/truelockmc/streambert.git      # fork base, GPL-3.0
# reference material (read-only; do not npm i / build these):
git clone --depth 1 https://github.com/omeg4-dev/fmhy-android.git     # parser + schema to port
git clone --depth 1 https://github.com/HellHibou/arachnea-stream.git  # hoster-format schema (App. B)
git clone --depth 1 https://github.com/hjelev/webstreamr.git          # extractors to vendor
git clone --depth 1 https://github.com/F-e-n-y-x/streamplay.git       # spatialTarget, stremio client, sync
```

**Node version is actively ambiguous in the fork base — resolve it first.** The README requires `>=22.12.0`, CI pins Node 20, and there is **no `engines` field** in `package.json`. Pick one (Node 22 LTS), add `engines`, and align CI. Expect to hit this before anything builds.

Also stale on arrival: `package.json:189-193` has an `allowScripts` block pinning `electron@40.10.6` while the actual dependency is `^45.2.1`. Electron is a **devDependency only** (correct for electron-builder, but surprising if you grep `dependencies`).

Runtime dependency count is small and worth keeping that way: 7 runtime, 6 dev, 410 transitive. `hls.js@1.5.17` is **already a dependency** — used in exactly one place today (the HiAnime path), which is why Phase 4's direct backend adds no new dep.

---

## 2. Decisions

| Decision | Choice | Section |
|---|---|---|
| Fork base | Streambert shell **and its sourcing**; Arachnea's hoster *format* only | §4, §2.2 |
| Playback | One `<Player>`, two backends: `embed` (now) and `direct` (via harvest) | §7, §2.3 |
| Resolution | 5-tier chain; FMHY is the Tier-5 fallback, not the primary path | §7.4 |
| FMHY's role | Source registry + trust + catalogue, **plus Tier-5 launch**. Not the primary playback path | §6, §7.4 |
| Profiles | Local-first SQLite, synced across machines | §8 |
| Branding | Semantic token rename + JSON themes; rides the Phase 2 sweep | §10 |
| Scope | Full architecture, delivered in phases with usable gates | §13 |

### 2.1 The layer model — the single most important idea here

Three distinct layers get conflated constantly in prior art, and conflating them is what sank most of the projects surveyed:

```
Layer 1  SITES          what FMHY lists         Sleepy, Flixer, Nexa, ZetMoon      ~1,000 entries
   │                    each is a website with its own UI and its own search
   ▼
Layer 2  EMBED HOSTS    what Streambert plays   vidsrc, vidfast, vidnest, voe      ~20-40 that matter
   │                    shared infrastructure; Layer 1 sites are thin skins over these
   ▼
Layer 3  THE FILE       what a player needs     .m3u8 / .mpd / .mp4 + Referer
```

**Verified: Streambert has no FMHY integration** — `grep -ril "fmhy" streambert/` returns 0 files — **and the overlap with `docs/video.md` is zero.** None of `vidsrc|vsembed|vidfast|vidlove|vidrift|vidnest|devideosrc|frembed|kinohub` appear in it.

**Correction to an earlier draft:** the overlap with the *whole wiki* is not zero. `frembed` and `kinohub` both appear in **`docs/non-english.md`** (111 KB, comparable in size to video.md) — so 2 of the 10 sources are FMHY-listed, just not in the category you'd check first. Six other embed hosts (VOE, DoodStream, FileMoon, Uqload, Streamtape, MixDrop) also appear in the wiki, but as **file-upload hosts** — *"5GB / 60 Days / Requires Sign-Up"* — a completely different role, not as streaming sources.

The layer gap is real but it is a tendency, not an absolute. FMHY predominantly curates Layer 1. Streambert resolves Layer 2. When FMHY writes "ZetMoon — 39 Sources" or "VylaTube — 66 Sources", that integer is *a count of Layer 2 hosts that site offers* — FMHY itself telling you those sites are skins over shared infrastructure.

Three consequences that shape the whole design:

1. **Syncing FMHY does not populate a playable source list.** Requirement 4 and the playback path are different subsystems that happen to both be called "sources." We name them differently: **registry entries** (Layer 1) vs **resolvers** (Layer 2).
2. **Coverage leverage lives at Layer 2.** Writing 1,000 site adapters is not hard, it is unachievable. Writing ~20-40 host extractors covers most of the same content, because the sites are skins.
3. **FMHY's best contribution to *playback* is Layer-2 discovery, not Layer-1 scraping.** `non-english.md` already supplied two working sources. The Multi-Server host counts point at which hosters are in circulation. Mining FMHY for *hosters* is cheap; scraping FMHY's *sites* is expensive and arrives back at the same layer.

### 2.2 Why Streambert's sources are solid — and what we're actually replacing

This was initially underrated. `src/utils/api.js:118-128` carries a comment block giving a **documentation URL for every one of the ten sources** (`vsembed.su/api/`, `vidrift.net/docs`, `devideosrc.co/docs`, `frembed.bar/api-docs`, …). The README matches: *"The Application gets video streams from different hosters/aggregators."*

**These are documented embed APIs keyed on TMDB id, not scrape targets.** `https://vsembed.su/embed/tv/{tmdb_id}/{season}/{episode}` is a published contract. There is no regex, no packed-JS unpacking, no Cloudflare solving and no rotating-domain table anywhere in the main path. That is why adding a source is nearly pure data — it isn't luck, it's the consequence of calling documented endpoints.

> **So this architecture is *more* robust than a scraper fleet, not less.** webstreamr's 200 KB changelog and 39 brittle extractors exist precisely *because* it scrapes sites. Swapping documented APIs for hand-written extractors would trade stability for fragility.

**What we are replacing is one hop, for two reasons that have nothing to do with availability.** A documented embed API returns *a page, not a stream*, so:

- Subtitles, quality and audio-track selection live inside their page → **the 10-foot UI stops at the player boundary. Requirement 1 is unachievable inside the player.**
- Progress is `supportsProgress` per-source opt-in via JS injection → **watch history is partial by construction, and Requirement 3's recommendations are built on it.**

Control of the final hop. Not source breadth.

### 2.3 The harvest finding — Phase 4 is much cheaper than first specced

m3u8 capture is **not source-gated**. `index.js:439-447` fires on every request in the player session, for all ten sources:

```js
if (url.includes(".m3u8")) mw.webContents.send("m3u8-found", url);
else if (url.includes(".vtt")) mw.webContents.send("subtitle-found", {...});
```

Header memoization is equally universal, with the reason stated outright at `index.js:455-460`: *"hosts often 403 without Referer/Origin/UA. Cookies are intentionally NOT captured or forwarded."* And this is already load-bearing in shipped functionality — the README confirms downloads work by *"sourcing Links to their .m3u8 Playlist Files."*

> **So the direct-stream path substantially already exists.** Load the embed page in a webview, let *it* resolve, harvest the m3u8 and headers it emits, play that in our own player. Subtitles come free from the `.vtt` capture. **We do not need a site-scraping engine to own the player surface.**

Honest caveats: we still load their page, so adblock still matters and page-load latency is still paid; some sources may need a synthetic play click before emitting; encrypted or non-HLS sources won't yield. It remains a contract with their page — but a far thinner one, depending only on *"they eventually fetch an .m3u8"* rather than on their DOM.

---

## 3. Prior art — what's real and what we take

Every claim below was verified in source, not from a README. Several widely-repeated claims turned out to be false; those are recorded in §3.3 so we don't re-investigate them.

### 3.1 Reusable, by license

| Artifact | Source | License | Use |
|---|---|---|---|
| FMHY parser (29 KB) + SQLite schema | `omeg4-dev/fmhy-android` | GPL-3.0 | **Port.** Compatible with our GPL-3.0 — see §6.3, §6.4 |
| Hoster-definition **schema shape** + `parameters:` domain-rotation pattern | `HellHibou/arachnea-stream` | Apache-2.0 + MIT | **Adopt the format** (Appendix B). Its 34-action scraping vocabulary is reference only — Appendix B-ext, §15.1 |
| Host extractors (39), `Extractor` interface | `hjelev/webstreamr` | MIT | **Deferred** — Appendix C, triggers in §15.1 |
| Multi-site stream scraper, "50+ sources per title" | `cinepro-org/core` (235★) | check before use | **TypeScript**, the most-starred prior art in this space. Unaudited by us — read before writing extractors from scratch |
| FMHY-driven search + liveness probing + mpv playback | `Sakshamcozykun/Kamui` (22k Go LOC) | MIT | Reference for `source_health` probing (§6.4) and ETag-cached fetch |
| Stremio addon client (176 lines) | `F-e-n-y-x/streamplay` | MIT | Reference for **Appendix D** |
| `spatialTarget()` geometric focus (~60 lines) | `F-e-n-y-x/streamplay` | MIT | **Lift**, as the base of our focus engine |
| Sync room model: SSE + LWW + tombstones (342 lines) | `F-e-n-y-x/streamplay` | MIT | Reference for §8.3 |
| Controller tuning constants + focus-gating lesson | `NuvioMedia/NuvioDesktop` | GPL-3.0 | **Read for technique, reimplement** |
| Adblock list (230 hosts), session plumbing, HiAnime native-player path | Streambert | GPL-3.0 | **Inherited** |

**License posture:** Streambert is GPL-3.0, so our fork is GPL-3.0 and public distribution carries source-availability obligations. That is fine, and it is lucky: `fmhy-android` is also GPL-3.0, so porting its parser is clean. Apache-2.0 and MIT both flow into GPL-3.0 without friction.

Two to avoid vendoring:
- **AIOStreams is AGPL-3.0.** Call it over HTTP as a separate service if we ever want it; do not copy code in.
- **`cedya77/aiometadata` is not open source** despite its GitHub badge. `LICENSING.md` states plainly: *"The whole program is therefore not open source."* Its feature modules are under the Functional Source License, converting to Apache-2.0 after two years. Treat as a dependency risk.

### 3.2 Our fork base, honestly assessed

Streambert is React 18 + Vite 7 + Electron 45, ~31k hand-written LOC, one coherent author, 7,669★, and unusually good comments — the kind that explain *why* (why the player-session UA is deliberately not overridden; why webviews must not be manually destroyed; why a stale closure forced functional `setState`). `CONTRIBUTING.md` exists. TODO/FIXME count across the whole tree: **zero**.

What we inherit that is genuinely valuable:
- A **230-entry hostname blocklist** applied via `onBeforeRequest` on player and trailer sessions, with blocked counts surfaced in the UI.
- Popup suppression via `setWindowOpenHandler`, `will-download` hard-blocked, per-site cosmetic CSS injection.
- **A working native-player precedent for 1 of 10 sources.** HiAnime does: m3u8 capture → request-header memoization (so the stream can be replayed with correct Referer/Origin/UA) → token-guarded localhost proxy with playlist rewriting → nonce-CSP page with hls.js. `open-stream-external` already hands streams to mpv with correct headers. **Phase 4 is generalising code that already exists, not inventing it.**
- A progress bridge that already works: a 5s interval that walks every frame in the tree hunting for a `<video>`, returning `{currentTime, duration, recentUserSeek}`.

What we inherit that must be rebuilt:

| Problem | Evidence | Blocks |
|---|---|---|
| No user concept at all | ~50 flat `streambert_`-prefixed localStorage keys, global to install | Req 3 |
| Persistence welded into setState | `App.jsx:872-915` — `storage.set` called *inside* functional updates | Req 3 |
| No store, no router | 32 `useState` in `App.jsx`, manual `navStack` array, `page === "x" &&` chain | Req 1, 3 |
| CSS is not scalable | **929 px literals, 0 `rem`, 0 `@media`**, plus **741 inline `style={{}}`** objects | Req 1 |
| Gamepad is DOM-scraping, not a focus system | `gamepadSpatialNav.js` calls `getComputedStyle` on every `div/span/li/article/section/figure` hunting `cursor: pointer`, because cards are `<div onClick>` with no tabindex | Req 1 |
| God object | `TVPage.jsx` ~2,480 lines in one component, 39 `useState` + 31 `useEffect` | all |
| No `<Player>` component | The webview is copy-pasted into `MoviePage.jsx` *and* `TVPage.jsx`, with source menu, UA keying, PiP, gamepad injection and progress polling duplicated in both | §7 |
| Zero tests, zero lint | No runner, no eslint config — despite 8 `eslint-disable` comments referencing one | all |
| CI builds macOS only | `build.yml` is `workflow_dispatch`-only, macOS-only | Req 2 |

Also: delete `approve@^0.0.12` and `scripts@^0.1.0` from `package.json` — zero imports anywhere, and they read like accidental or typosquat installs.

### 3.3 Claims that are false — do not re-investigate

| Claim | Reality |
|---|---|
| `FMHYWebStremio` is the best backend foundation | **Does not exist.** Zero GitHub results. Its "1,581 commits" were fabricated |
| FMHY announced an alternative frontend (Jan 2026) | Misread. The actual entry: *"Added a backup / frontend for our **Grading Page**"* |
| `fmhy-jellyfin` has 200+ synced sources with quality selection | 458 hardcoded, already-stale literals, zero network fetch. "Quality selection" appends three differently-labelled links to **one invented `/watch/<random-guid>` URL**. Nothing it returns can play |
| `fmhy-cloudstream-extension` parses video.md | Scrapes rendered HTML of a redirecting legacy path with no heading awareness. **All 3 CI builds failed**; its install URL 404s |
| `FMHY-Downloader` is FMHY-directory-driven | Zero FMHY URLs in code. "FMHY" is branding; 3 site specs ever. Dispatcharr integration absent |
| `WebStreamrMBG` is actively maintained | `pushed_at` is Renovate noise. 16 of 17 branches are bot branches; main's HEAD is 7 months old |
| Arachnea's YAML only handles cooperative broadcasters | Wrong. Ships 16 embed-host extractors with packed-JS unpacking, AES-CBC, QuickJS, and an in-process Cloudflare solver |

**Methodological note:** `pushed_at` is not liveness, release count is not velocity, and a README is a wish list. AllStreams' "30 releases in two weeks" was 25 releases on two days, caused by CI auto-tagging every version bump.

---

## 4. Fork strategy: Streambert shell, Streambert sourcing, Arachnea's *format*

We keep Streambert's Electron shell, TMDB layer, adblock/session plumbing, release machinery **and its ten documented-API sources** — which §2.2 establishes are the robust part, not the weak part. What changes is that those sources move into a declarative record (Appendix B) so domain rotation is a data edit, and that we take ownership of the final page→stream hop via harvest (§2.3).

**Revised from Draft 1.** The original plan was to reimplement Arachnea's full YAML scraping engine in TypeScript. §2.3 killed that: m3u8 and header capture are already universal across all ten sources and already power downloads in shipped builds, so owning the player surface needs no scraping engine. We take Arachnea's **schema shape** — hoster definitions and the `parameters:` domain-rotation pattern — and leave its 34-action extraction vocabulary documented but unimplemented (Appendix B-ext, §15.1).

**Why not fork Arachnea directly,** given it has a genuinely better source architecture *and* the better profile model: 266k LOC, of which the part we wanted is ~43k — and after §2.3, the part we actually want is a few hundred lines of schema. Forking means owning a from-scratch DNS resolver (DoT/DoH/DNSSEC/DoQ), a 41k-line geo-routing proxy, a Vue 3 frontend, no CI, no TMDB, and a French-broadcaster content catalogue. The asset is the **English specification plus 45 working definitions**, Apache-2.0/MIT — so we take the asset without the liability.

**Why not a fresh shell:** we'd rewrite TMDB integration, the adblock list, session partitioning, PiP, subtitle fetching, trailer handling, update checking and the installer pipeline — all working today — before anything plays.

**The risk this accepts is now much smaller.** Phase 4 is harvest-and-replay over machinery that already exists, not an engine port. Sequencing still protects it: Phases 0-3 deliver Requirements 1, 2, 3, 5 and 6 on top of Streambert's *existing* playback, so even a total Phase 4 failure leaves a controller-driven TV app with profiles, branding and FMHY sync — it just plays in embeds rather than our own player.

---

## 5. System architecture

```
┌─ main process (Node) ───────────────────────────────────────────────┐
│                                                                      │
│  ipc/            registry/           resolve/          player/      │
│   storage         sync (ETag)         engine (YAML)     probe       │
│   profiles        parser              extractors        proxy       │
│   db (SQLite)     health              addons*           headers     │
│                                                                      │
│  session/: adblock · CSP policy · partition-per-profile · popups     │
└───────────────┬──────────────────────────────────────────────────────┘
                │  preload: contextBridge, typed IPC surface
┌───────────────┴──────────────────────────────────────────────────────┐
│─ renderer (React) ───────────────────────────────────────────────────│
│                                                                      │
│  router  ·  store  ·  FocusEngine  ·  GamepadInput  ·  ScaleProvider │
│                                                                      │
│  screens/: Profiles Home Row Details Player Catalog Search Library   │
│            Downloads Settings  ·  TopBar  ·  QuickActions (§17)      │
│  <Player backend="embed" | "direct" />                               │
└──────────────────────────────────────────────────────────────────────┘
                                                      * = Phase 5+, optional
```

Two SQLite databases, deliberately separate:

- **`registry.db`** — FMHY-derived, disposable, rebuildable from upstream. Schema owned by the parser port.
- **`library.db`** — user-owned, precious, migrated and synced. Profiles, history, playlists, resume.

They never join in SQL. A resolver binding is the only link, and it's a soft reference by stable id.

---

## 6. FMHY sync (Requirements 4 & 5)

### 6.1 Transport

| Source | Endpoint | Notes |
|---|---|---|
| Primary | `raw.githubusercontent.com/fmhy/edit/main/docs/video.md` | 119 KB, ETag, 300s cache |
| All categories | `fmhy.net/single-page.md` | 2.02 MB, 22,608 lines, ETag, 2h cache, static file |
| Fallback CDN | `cdn.jsdelivr.net/gh/fmhy/edit@main/` | as used by fmhy-android |
| Unsafe domains | `fmhy/FMHYFilterlist` → `filterlist-domains.txt` + `filterlists-reasons.json` | machine-readable form of `docs/unsafe.md` |
| Trust lists | `fmhy/FMHY-SafeGuard` | unsafe / potentially_unsafe / fmhy-starred |
| Hidden links | `rentry.co/FMHYB64` | base64-obscured entries |

Sync is a conditional GET with `If-None-Match`. A no-op costs ~0 bytes. Default interval: 12h, plus on app launch if >6h stale, with a **hard floor of 600s between syncs** (the value `fmhy-android` uses) so a retry loop can't hammer upstream. 12h is deliberately conservative: upstream's own derived-data pipeline refreshes on `cron: "17 */3 * * *"`, so nothing is gained by polling faster than ~3h.

There is **no official structured/JSON FMHY API** — `api/routes/single-page.ts` just concatenates the 25 markdown files. Everyone parses markdown; so do we.

Two derived files are **build-time artifacts that 404 in the repo** — don't waste time fetching them: `docs/recently-removed.md` and `docs/.vitepress/new-sites.json`. The live site serves them as HTML pages only. `docs/.vitepress/added-dates.json` *is* checked in (a small hand-maintained fallback for entries predating the 30-day history window). We derive added/removed ourselves from commit history, which is what `changes` (§6.4) is for.

FMHY's API is Apache-2.0, Nitro on Cloudflare Workers, `origin: '*'`, with per-IP rate limiting. CORS is irrelevant to us (native requests), rate limiting is not — respect it.

### 6.2 Three upstream behaviours that break naive implementations

**1. `docs/video.md` is rewritten by a bot every day at 00:00 UTC.** `streaming-fifo-rotation.yml` runs `rotate-streaming-aggregators.py`, which FIFO-rotates starred entries in the Stream Aggregators section so exposure is shared fairly. Two tiers rotate independently and never mix.

> **Design rule: key entries by stable id derived from URL. Never by line number or position.** A line-diff sync sees churn daily that is pure presentation rotation. Store `meta.source_commit` so we always know which upstream state we're on.

**2. There are three trust tiers, not two.** 🌟 (U+1F31F) super-star, ⭐ (U+2B50) star, and plain. Plus two *kinds*: 🌐 index and ↪ section-link, which are navigational, not sites.

**3. Category structure changes.** The Aug-2025 changelog created "API Frontends" and "Single Server" sections that no longer exist; today's tree has "P-Stream Forks", "Dedicated-Server", "Multi-Server". A parser must tolerate heading renames and must not hardcode a category allowlist — which is precisely the bug in AllStreams' parser, whose 16-entry `SECTION_GROUPS` map silently drops every unlisted section.

### 6.3 What we extract

Per entry, from `* ⭐ **[Ghostflix](https://ghostflix.st/)**, [2](https://redflix.ac/) - 4K / Dual Audio / External Subs / Ad-Toggle / [Status](…) / [Discord](…)`:

```
tier         1            (0 plain, 1 ⭐, 2 🌟)
kind         0            (0 site, 1 🌐 index, 2 ↪ section link)
name         Ghostflix
url          https://ghostflix.st/
mirrors      [{"label":"2","url":"https://redflix.ac/"}]
tags         4K|Dual Audio|External Subs|Ad-Toggle
extra_links  [{"label":"Status",…},{"label":"Discord",…}]
heading_path Streaming Sites › Stream Aggregators
first_seen / last_changed / starred_at
```

This is the answer to Requirement 5. It is **source** metadata, not media metadata — posters, cast and episode lists still come from TMDB.

The parser must also handle, all of which `fmhy-android`'s does and most naive parsers don't:

| Input | Requirement |
|---|---|
| `- 4K / Dual Audio / [Discord](…)` | Split on `" / "` **outside links only**. Splitting naively shreds URLs containing slashes |
| `[Status](…)`, `[Discord](…)`, `[GitHub](…)` | Separate social/meta labels into `extra_links`, not `tags`. Keep an explicit label list |
| `[2](…)`, `[3](…)` | Numeric-labelled links are **mirrors of the preceding entry**, not new entries |
| `rentry.co/FMHYB64#…` | Base64-obscured entries. Resolve to the real URL, keep the original in `original_url`, flag `is_base64` |
| `:::` fences, YAML front matter | Skip |
| `> blockquote`, `**Note** - …` | Becomes a `notes` row (callout), not an entry |
| "back to top" links | Skip |
| Zero-width characters | Strip. FMHY entries contain them |
| Comma-separated "more" paragraphs | Yield entries flagged `is_inline_more` |

**Do not use FMHY's own parser.** `fmhy/bookmarks` → `make_fmhy_bookmarks.py` is bot-maintained and captures the star, but it is a *bookmark-HTML generator*: `description_raw = line[line.rfind(")")+1:]` means any line ending in `/ [Status](…)` **silently loses every capability tag**, and it models no mirrors — every link on a line becomes its own bookmark. `generate.ts` is downstream of the generated HTML, not the markdown.

**Do use `fmhy/edit` → `scripts/lint-markdown.js` (47 KB) as the format grammar.** It is the closest thing to a formal spec for FMHY's entry syntax, and it is what upstream enforces in PR checks.

### 6.4 Schema

Port `omeg4-dev/fmhy-android`'s `schema/dataset.sql` (`PRAGMA user_version = 5`) substantially as-is. It is better than what we'd design. Tables: `meta`, `sections`, `headings`, `entries`, `notes`, `critical_notes`, `note_links`, `changes`, `posts`, `unsafe_domains`, `site_lists`.

Three properties worth calling out:

- `entries.num` is a **stable integer key, assigned once and never reused**, so FTS rowids survive deltas and `VACUUM`.
- Two FTS5 external-content tables kept in sync by triggers: `fts_words` (`unicode61 remove_diacritics 2`, `prefix = '2 3'`) and `fts_tri` (trigram, for substring search). Applying a delta is a plain INSERT/UPDATE/DELETE on `entries`; search updates itself.
- `changes` is the "stay up to date" feed, with `kind IN ('added','removed','starred','unstarred','moved','renamed','url_changed','edited')` and `UNIQUE(commit_sha, kind, url)` for dedupe. It tells us not just *what* changed but *why*.

Sync guards, also ported: reject an update that would drop below 70% of kept entries, 200 entries, or 6 sections. A bad fetch must never wipe the registry.

**Our additions:**

```sql
-- liveness probing, ours not FMHY's
CREATE TABLE source_health (
    entry_id    TEXT PRIMARY KEY REFERENCES entries(id),
    last_probe  INTEGER,
    status      TEXT CHECK (status IN ('ok','slow','dns_fail','http_error','cf_blocked','unsafe')),
    latency_ms  INTEGER,
    fail_streak INTEGER NOT NULL DEFAULT 0
);

-- the ONLY link between Layer 1 and Layer 2
CREATE TABLE resolver_bindings (
    entry_id    TEXT REFERENCES entries(id),
    resolver_id TEXT NOT NULL,
    confidence  REAL NOT NULL DEFAULT 0,
    PRIMARY KEY (entry_id, resolver_id)
);
```

### 6.5 What the sync actually buys us

1. **Trust.** `unsafe_domains` + `site_lists` replace Streambert's hand-maintained 230-hostname blocklist with a synced feed. This is the highest value-per-line change in the entire project: it *removes* an ongoing maintenance tax instead of adding one.
2. **Catalog.** A browsable 10-foot section for what TMDB structurally cannot reach: Live TV, Live Sports, Film Archives, Classics/Public Domain, IPTV. Much of this is legitimately free.
   **Revised 2026-12-28:** narrowed to **Live TV only**, as channels played in our own player (Phase 4.5), not a list of FMHY sites. FMHY's Live TV section is websites, not channels, so it can't feed this; channels come from iptv-org (§15.2). Live Sports, Sports Replays, Film Archives and Classics are dropped: FMHY lists only websites for them, which breaks the media-first model (you pick what to watch, never a source), and legitimate free live sport doesn't exist outside sports channels, which Live TV carries. Internet Archive is not built.
3. **Discovery.** The `changes` feed tells us when a new Layer 2 host becomes popular — i.e. what to add when vidsrc dies.

---

## 7. Playback (Requirement 1, enabling 3)

### 7.1 One interface, two backends

The unification point. Every resolver, regardless of family, returns the same shape:

```ts
type StreamFormat = 'hls' | 'dash' | 'progressive' | 'embed';

interface ResolvedStream {
  url: string;
  format: StreamFormat;
  headers?: Record<string, string>;   // Referer / Origin / User-Agent
  quality?: string;                   // "1080p", "4K"
  audioLang?: string;
  subtitles?: SubtitleTrack[];
  resolverId: string;
}

interface Resolver {
  id: string;
  family: 'embed' | 'extractor' | 'addon' | 'local';
  supports(req: ResolveRequest): boolean;
  resolve(req: ResolveRequest): Promise<ResolvedStream[]>;
}
```

`format: 'embed'` routes to the webview backend. Everything else routes to the native backend. **Adding native coverage is adding resolvers, not changing the player.**

```
<Player stream={ResolvedStream} onProgress={…} onEnded={…} />
   ├── backend=embed   →  <webview> + injected control script   (today)
   └── backend=direct  →  <video> + hls.js, headers applied     (grows)
```

### 7.2 Why this and not "keep the webview"

Streambert's embed approach *works*, and my earlier framing that a gamepad can't drive an embed was wrong — it injects a poll loop into the webview and maps A/D-pad/LB/RB, then polls `window.__gamepadExitRequested` every ~250ms because the webview owns input focus. Credit where due.

The real case for the seam is narrower and specific:

- `supportsProgress` is **per-source opt-in**, so watch history is partial by construction. That directly undermines Requirement 3's recommendations.
- Progress is percentage-granular polling with reset-detection heuristics for players that jump to 0 on quality change. Guards on guards.
- Subtitles, quality and audio-track selection live inside the third-party page, so **the 10-foot UI stops at the player boundary** and looks different per source.
- Each injected script is a DOM contract with someone else's player; markup changes break input *and* history, silently.

The hybrid pays those down incrementally while never regressing.

### 7.3 Native backend mechanics

Generalise the HiAnime path, which already works:

1. Capture m3u8 via `onBeforeRequest` on the player session.
2. **Memoize request headers** so the stream can be replayed with the right Referer/Origin/UA. This already exists as `rememberStreamMeta`.
3. Serve through a token-guarded localhost proxy that rewrites the playlist (relative segment URLs, key URIs).
4. Play in a nonce-CSP page with hls.js, or hand to mpv via the existing `open-stream-external`.

**hls.js first, mpv as an opt-in setting.** hls.js ships no native binary and is already a dependency; mpv gets us HEVC/AV1 and better seeking for users who want it. Not shipping libmpv in v1 avoids per-platform binary packaging and signing work we don't need yet.

### 7.4 The resolver chain

Tiers are **attempt order**. A title is tried top-down and the first tier to yield a playable stream wins. This is where "FMHY as a fallback" actually lives.

| Tier | What | Status in v1 | Serves |
|---|---|---|---|
| **1** | **Hosters** — today's 10, expanded as data. Mine `non-english.md` for more (it already supplied frembed + kinohub). **Grown from the hosts behind FMHY sites by the host audit and host watch (§7.6)** | **Build** | Mainstream (TMDB-keyed) + anime (AniList-keyed routes) |
| **2** | **Webview harvest → native player** — universal m3u8 + `.vtt` capture that already exists (§2.3) | **Build** | Everything Tier 1 reaches, but in *our* player |
| **3** | **Non-API hoster extractors**, in the Arachnea hoster format | **Format only, no extractors** — see §15 | Hosters without published docs |
| **4** | **Legitimate catalogues** — iptv-org (Internet Archive dropped) | **Phase 4.5** — see §15.2 | Live TV channels |
| **5** | **FMHY catalogue launch** — "Watch on ⟨site⟩" in the adblocked webview, no extraction. **Planned (§7.6): first try the host-less FMHY sites by recipe in our own player, then the manual launch** | **Built (launch); recipes planned** | Last resort for anything the above miss |

**Why availability is not the reason for Tiers 3-5.** "Reliability and availability" decomposes into failure modes that FMHY mostly does not address:

| Failure mode | Fixed by FMHY site scraping? | Actually fixed by |
|---|---|---|
| A hoster rotates its domain | **No** — 8 of 10 aren't FMHY-listed | Declared `parameters:` base_url (Appendix B). A data edit |
| A hoster dies permanently | **Indirectly** — Multi-Server counts reveal circulating hosters | Adding documented-API hosters. Also a data edit |
| **A title is on none of the 10** | **Yes — the one real win** | FMHY catalogue breadth (Tier 5) |
| All 10 down at once | No | Nothing. Independent operators |
| An embed API changes contract | No | Documented APIs are the *stable* part |

> **FMHY buys catalogue breadth for the long tail. It does not buy infrastructure redundancy.** Those get conflated under "availability"; only the first is real, and Tier 5 delivers it for ~zero cost because we already ship the webview, blocklist and popup suppression.

**Tier 5 design.** From a title's detail screen, when Tiers 1-4 return nothing, offer the FMHY registry entries whose `heading_path` matches the content type, ranked by `tier` (🌟 > ⭐ > plain) and `source_health`. Selecting one opens it in the player-session webview. No search integration, no extraction, no per-site adapters — the user lands on the site and drives it. It is honest about what it is, and it makes the Phase 3 registry directly useful rather than purely informational.

> **Known UX cost, accept it deliberately:** Tier 5 drops out of the 10-foot controller UI into a mouse-driven website. Mitigate with the injected gamepad cursor Streambert already has for embeds, label the action clearly ("opens ⟨site⟩ — controller support limited"), and make exit a single B press.

### 7.5 One progress contract

Both backends emit `{currentTime, duration, resolverId}`. The embed backend keeps the frame-walking poll; the direct backend uses real `timeupdate`. The store doesn't know or care which. This is what makes watch history trustworthy enough to recommend from.

---

### 7.6 Host-first FMHY: host audit, host watch, host-less sites last (planned, 2026-12-30)

**Why.** Today Tier 5 only opens an FMHY site's home page for the user to drive. The 2026-12-30 probes showed that wasn't enough. House Hunters International (TMDB 29173) and most House Hunters episodes are on none of our sources, and nothing in the app looks for them anywhere else. Most FMHY sites are front-ends over a small set of shared **embed hosts**: the site is a skin, the host serves the player page, a CDN serves the segments. A host whose embed URL is keyed by TMDB/IMDb id can be added to Tier 1 as data (Appendix B, the signed definitions bundle) and searched by the harvest unchanged. That's faster and more direct than visiting the sites.

**Three layers, and which one we can reuse.**

| Layer | Example | Reusable as a source? |
|---|---|---|
| FMHY site | cinezo.st | Only by recipe (a per-site URL pattern), slow |
| Embed host | player.cinezo.live, vidcore.to, embed.cinelite.st | **Yes**, if the URL is id-keyed and works outside the parent site |
| Stream host / CDN | media.punkflix.net, moon.goldenkite.top | No. URLs are tokenised and short-lived. Useful only to spot duplicates (moon.goldenkite.top is Vidfast's CDN) |

**The plan.**

1. **One-time host audit.** Load every FMHY video site (p-stream-forks, stream-aggregators, multi-server, dedicated-server, free-w-ads; 203 sites on 2026-12-30) with a known title. Record the iframes and the stream host. For each new embed host:
   - find its URL contract (a published API page if there is one, otherwise the pattern seen in the site's iframe `src`);
   - check that it plays **standalone**: our own URL, no parent-site Referer, passing the content check;
   - check that it is not a duplicate of an existing source (same CDN);
   - check it against FMHY's unsafe list.

   Hosts that pass become Tier 1 entries in the definitions bundle, marked `origin: fmhy-audit`, the site(s) that led to them, and the date.

   **"Documented API" is rare.** Treat it as a bonus, not the bar. The bar is: *id-keyed URL, works standalone, passes the content check, has a contract test.*
2. **Host and recipe watch, folded into the FMHY sync.** (Covers recipe sites as well as hosts; see MVP 1 › the source-update dev tool: *The dev tool must update both the hosts and as many recipe sites as possible that are tested to work, for maximum redundancy, while keeping one unified, all-in-one frontend browsing experience.*) The Phase 3 sync already diffs FMHY's `video.md` and knows which entries are new or changed. For those entries only, re-run the audit step. A new host found there becomes a **proposed** source, never an automatic one:
   - It runs **on our side**: the maintainer runs it on their own machine (throwaway profile), we turn the approved results into source-definition changes, and users get them in the next app update (later through the signed bundle, without a full release). CI could run it later. It does not run in users' apps. Finding a host needs a full page load of third-party sites, which is slow and should not come from users' IPs. Users get new hosts through the signed bundle (WP1), the same way a domain rotation arrives.
   - A human approves each new host, because a new host means running that page's JS for every household. The tool produces a review list (host, URL pattern, sample play, duplicate check, ad/popup behaviour). Approval adds the definition and a contract test.
   - Each run also re-checks the existing audited hosts. A host that stops playing is flagged for removal or a domain update.
3. **Host-less FMHY sites stay as the last native fallback, by recipe.** Some sites have no reusable host (below). Those stay in Tier 5, in this order:
   1. **Recipe search in our player.** A per-site URL pattern found by the audit (e.g. `/tv/{id}/{s}/{e}`, the P-Stream `/media/tmdb-tv-…` route). The harvest loads it hidden, captures the stream and plays it in DirectPlayer, under its own time budget after Tiers 1-2 fail.
   2. **Manual launch** (today's panel) for sites with no recipe, with stream capture offering "Play in LunchBox player" when the page emits an m3u8.

   Recipe sites and audited hosts are ranked on the remembered-sources board (S2a) like any source, as `fmhy:<site>` and `host:<name>`. A site that keeps failing for a show sinks.

**Do all FMHY sites have a reusable host? No.** From the full 2026-12-31 audit (203 sites; results below the table):

| Kind | Examples | Why there's no host to add | Fallback |
|---|---|---|---|
| P-Stream forks | basementx.pro + 5 others | They scrape many providers client- or server-side. There's no single embed | Recipe (known deep-link route) |
| Own-player sites (no iframe) | flystream.net; dulo.foo / atlantic.st / fprime.at (one shared backend, totallyacdn.fun); thugtv.cc | The player is part of the site, fed by a private, signed backend API | Recipe |
| Embed host locked to its parent | possible for player.cinezo.live and others; checked in the audit | Referer/origin checks fail standalone | Recipe on the parent site |
| Dedicated-server sites | (not yet probed) | Their own servers by definition | Recipe |
| Free-with-ads official services | Tubi, Pluto, Plex (heading `free-w-ads`) | Own catalogues, often Widevine DRM, which the harvest can't play | Manual launch only, or a legitimate integration later (§15.2) |
| Page-only (no stream found) | cinejoy.pk, popcornmovies.st, watch.corsflix.net, 4movie.in | Need clicks, a search, or a Cloudflare check | Manual launch |

**Audit results (2026-12-31, `tools/out/fmhy-probe.json`).**

Recipe discovery used Severance S1E1:

| Heading | Sites | With a recipe | Recipe plays in our harvest |
|---|---|---|---|
| P-Stream forks | 6 | 6 (known route) | n/a (slow, multi-provider) |
| Stream aggregators | 96 | 56 | 23 |
| Multi-server | 41 | 16 | 3 |
| Dedicated server | 31 | 6 | 2 |
| Free with ads | 29 | 2 | 0 |
| **Total** | **203** | **86** | **28** |

The other 117 sites had no URL pattern we could guess (they need a search or slug routes), 9 were behind Cloudflare, and 1 was offline. Results vary between runs by a few sites.

- **Embed hosts behind the sites that we don't use yet:**
  - vidlink.pro (4 sites);
  - player.cinezo.live, vidy.st (2 each);
  - vidcore.to, vidcore.net, embed.cinelite.st, player.vidqueen.st, vidly.pro, vidstuck.cc, 1337embed.wtf, player.anthra.to, embed.pstream.cfd, whyworry.site, candlestream.xyz (1 each).

  embed.vidrift.net is already ours. vidcore.to/.net stream from moon.goldenkite.top, Vidfast's CDN, so they are probably Vidfast mirrors, and the duplicate check matters.
- **Shared backends with no iframe:** source/proxy2.jordanblackwell.bid (stellar.rip, lightflix.app, afterdusk.app, mapple.fun) and totallyacdn.fun (dulo.foo, atlantic.st, fprime.at). Each group is one backend behind several skins. Keep one recipe per group, not one per site.
- **Coverage pass (86 sites × 3 episodes, all 258 visits answered):**
  - **House Hunters International S207E1: on no FMHY site at all.** 59 sites showed the title page, but none played it. More hosts won't fix this one; it's a real gap in the whole ecosystem.
  - **House Hunters S281E1: 3 sites, none of our sources.** youshows.org (embed **vidy.st**), comvie.lol (embed **embed.pstream.cfd**) and movienerds.site (own backend). So two candidate hosts add unique coverage, which backs the host audit. The third hit would need a recipe.
  - **1000-lb Sisters S9E1:** 13 sites play it full length. We already cover it.

**Host vetting (H2, 2026-12-31; `tools/scenarios/host-vet.mjs`, `host-vet2.mjs` → `tools/out/host-vet*.json`).** Each host's embed URL was loaded **standalone** in the player partition, on 6 titles: Severance S1E1, Breaking Bad S1E1, House Hunters S281E1, House Hunters International S207E1, 1000-lb Sisters S9E1, and The Matrix. Our sources ran the same titles as a baseline.

| Host | URL contract | Plays (of 6) | CDN | Verdict |
|---|---|---|---|---|
| embed.cinelite.st | `/{id}/{s}/{e}`, movie `/{id}` | 4 (one at 1080p) | media.vumeto.live, vedge.cursed.st | **Add**. Best of the set, own CDNs |
| player.cinezo.live | `/embed/tv/{id}/{s}/{e}`, `/embed/movie/{id}` | 3 | media.punkflix.net, q.vidgold.vip | **Add**. Used by 2 FMHY sites |
| vidlink.pro | `/tv/{id}/{s}/{e}`, `/movie/{id}`, `/anime/{MALid}/{ep}/{sub\|dub}`. **Documented on its home page** | 2 | surge.flooderrr.store | **Add**. Behind 4 FMHY sites. The MAL-keyed anime route is a bonus for anime. Breaking Bad miss to re-check |
| player.vidqueen.st | `/embed/tv/{id}/{s}/{e}`, `/embed/movie/{id}` (examples on its home page) | 2 | cdn2.ngcloud.app | **Add** (backup) |
| 1337embed.wtf | `/embed/series/{id}/{s}/{e}`, `/embed/movie/{id}`, anime route | 2 (both 1080p) | totallynotsegments.site | **Add** (backup) |
| vidcore.to (= vidcore.net, which redirects), vidy.st | `/tv/{id}/{s}/{e}` | 3–4 | moon.goldenkite.top = **Vidfast's CDN** | **Duplicate.** Keep only as Vidfast mirror domains for failover |
| candlestream.xyz | `/player/v2/tv/{id}/{s}/{e}` | 1 | own | Skip (the site's own player, weak) |
| embed.pstream.cfd | `/tv/{id}/{s}/{e}` | 0 standalone; plays House Hunters S281 **inside comvie.lol** 2/2 | vedge.cursed.st | **Parent-locked** (redirects away standalone) → recipe on comvie.lol |
| vidly.pro, vidstuck.cc, player.anthra.to, whyworry.site, web.nxsha.app, vidnext.pro | see the audit | 0 | none | Reject (parent-locked or dead standalone) |

None of the hosts is on FMHY's unsafe list. None tried to hijack the page, other than pstream.cfd's redirect and vidcore.net → vidcore.to.

**What it means for coverage.** On this panel, the 5 hosts to add bring **no unique episodes**: everything they play, a current source already plays. Their value is **redundancy on independent CDNs**. The only unique coverage in the whole audit came from the host-less layer: House Hunters S281E1 plays reliably on **movienerds.site** (own backend, 2/2) and **comvie.lol** (parent-locked pstream.cfd, 2/2). youshows.org's earlier hit did not reproduce. **So the recipe tier (H5) is where the long-tail coverage is, and it is worth building.** House Hunters International S207 is on nothing.

**Baseline health found on the way:**
- **VidSrc (vsembed.su) played 0 of 6.** It is probably dead or rotated; check it.
- **Vidnest redirects to vidnest.org.** That's a domain move; update it with a data edit.

**Coverage panel (H4, 2027-01-01; `tools/scenarios/coverage-panel.mjs`, panel `tools/out/panel.json`, results `tools/out/coverage-panel.json`).** 86 titles across 12 groups, picked once from TMDB and kept fixed. TV uses a mid-series season's E1. There are 15 sources. Each visit is one 40 s try in the search's hidden page, so results are a single sample.

| Group | Current sources | + candidates + recipes |
|---|---|---|
| TV popular / classic / anime | 10/10 · 8/8 · 6/6 | same |
| TV reality | 6/12 | 9/12 |
| TV docs · kids · foreign | 3/5 · 4/6 · 4/8 | 4/5 · 5/6 · 5/8 |
| TV long-tail | 2/6 | 2/6 |
| Movies (popular, old, foreign, recent) | 25/25 | same |
| **Total** | **68/86 (79%)** | **74/86 (86%)** |

| Source | Plays | Titles no current source plays |
|---|---|---|
| **movienerds.site** (recipe) | 66 (the most of any) | Top of the Pops, Top Chef, MasterChef, Modern Marvels |
| **embed.cinelite.st** (candidate) | 65 | Cyberchase, Hasta que el dinero nos separe |
| comvie.lol (recipe) | 47 | Top of the Pops, Top Chef, Modern Marvels, Cyberchase |
| player.cinezo.live (candidate) | 40 | MasterChef |
| 1337embed.wtf · player.vidqueen.st · vidlink.pro (candidates) | 33 · 27 · 4 | none |
| Current: Aether 49, Vidfast 47, VidSrc (vidsrc.to) 43, Vidnest 32, DeVideoSrc 31, Vidrift 25, Frembed 0, KinoHub 0 | | VidSrc alone has 5 titles no other current source has, so the move to vidsrc.to pays off. Aether alone has 3 |

- **Everything new in 2 additions:** cinelite (host) + movienerds (recipe) reach all 6 extra titles. cinezo and comvie add redundancy only. vidqueen, 1337embed and vidlink add nothing on this panel. vidlink played only 4 of 86, worse than in vetting.
- **Played nowhere (12):** Raw, Golden Globe Awards, This Old House, Independent Lens, The Penguins of Madagascar, Tomorrow Is Ours, Tagesschau, Caméra Café, Watch What Happens Live, NOVA, Horizon, Match of the Day. These are live, news, sport, awards and public-TV shows: a genuine gap across the ecosystem.
- **Frembed and KinoHub played 0.** Frembed is French-only. Both are click-to-play sources hit by the synthetic-click bug (the app's click doesn't reach a nested frame's play button).

So the host audit **shrinks** the site layer but does not remove it. Of the 28 sites that played, about half did so through a reusable embed host; the rest used their own backend. The sites skipped as redundant are the ones whose host is now a Tier 1 source.

**Costs and risks.**
- **The goal is maximum coverage, measured.** Keep a fixed **coverage panel**, a sample of about 60–100 titles across the catalogue: popular and long-tail TV, reality, old and new, movies, anime, non-English. Each audit reports the share of panel episodes our current sources find, then each candidate's **unique gain** (episodes only it finds). Approve hosts in order of unique gain. A host that adds nothing unique is only a redundancy pick. Build the recipe tier if the host-less sites add a meaningful unique gain on top of all hosts. The show-specific misses (House Hunters International S207, House Hunters S281, 1000-lb Sisters S9) are in the panel. Tier 5 recipe searches also cost time on titles that are nowhere. Cap the budget and remember "found nowhere" per episode on the board for a few hours, so a re-open doesn't wait again.
- **Churn.** Hosts rotate domains and die. Use the `parameters:` base_url pattern (Appendix B), contract tests, and the per-run re-check. Expect several data edits a month.
- **Search time.** More Tier 1 sources means more pages per search. Harvest order is learned per show (S2a), so new hosts start at the back and move up only when they win. Run at most PARALLEL=3, as today.
- **Safety.** Everything plays inside the player session, with the unsafe-domain block, popup suppression and the content check. Kid profiles never reach Tier 5.

**Tools.** `tools/scenarios/fmhy-probe.mjs` is the audit's first draft. It covers the recipe discovery, the iframe/stream-host capture, and a coverage pass, writing to `tools/out/fmhy-probe.json`. The host-watch step reuses it, limited to the entries the sync reports as changed.

## 8. Profiles, library and sync (Requirement 3)

### 8.1 Schema (`library.db`)

```sql
CREATE TABLE profiles (
    id         TEXT PRIMARY KEY,
    name       TEXT NOT NULL,
    avatar     TEXT,                    -- relative path under userData/avatars/
    pin_hash   TEXT,                    -- NULL = no PIN
    is_kid     INTEGER NOT NULL DEFAULT 0,
    created    INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);

CREATE TABLE watch_state (
    profile_id   TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    media_key    TEXT NOT NULL,         -- 'movie:603' | 'tv:1396:s2e5'
    tmdb_id      INTEGER NOT NULL,
    media_type   TEXT NOT NULL,
    season       INTEGER,
    episode      INTEGER,
    position_s   REAL NOT NULL DEFAULT 0,
    duration_s   REAL,
    completed    INTEGER NOT NULL DEFAULT 0,
    last_played  INTEGER NOT NULL,
    play_count   INTEGER NOT NULL DEFAULT 0,
    dismissed_at INTEGER NOT NULL DEFAULT 0, -- Phase 1.5: "Remove from Continue Watching";
                                          -- hidden while dismissed_at > last_played
    updated_at   INTEGER NOT NULL,
    PRIMARY KEY (profile_id, media_key)
);
-- Phase 1 also added completed_at, position_at and positions (per-device resume
-- positions so rewatches work); see notes/phase-1.md "Rewatch".
CREATE INDEX watch_recent ON watch_state(profile_id, last_played DESC);

CREATE TABLE playlists (
    id TEXT PRIMARY KEY, profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    name TEXT NOT NULL, created INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
CREATE TABLE playlist_items (
    playlist_id TEXT NOT NULL REFERENCES playlists(id) ON DELETE CASCADE,
    media_key TEXT NOT NULL, tmdb_id INTEGER NOT NULL, media_type TEXT NOT NULL,
    ord REAL NOT NULL,                  -- fractional, so reorder is one UPDATE
    added INTEGER NOT NULL,
    PRIMARY KEY (playlist_id, media_key)
);

CREATE TABLE tombstones (                -- deletions must beat stale re-adds
    entity TEXT NOT NULL, entity_id TEXT NOT NULL, deleted_at INTEGER NOT NULL,
    PRIMARY KEY (entity, entity_id)
);
```

Every syncable row carries `updated_at`. Every deletion writes a tombstone.

> **Two additions land in Phase 1 even though they serve post-MVP features.** Both are cheap now and migrations across synced devices later:
> - **`accounts`**, with a single implicit household, and `profiles.account_id` referencing it (§16.1). Account→profile is 1:many.
> - **Settings split into profile-scoped and device-scoped stores.** Theme, background and display scale are per-device; taste preferences (the §16.2 prompt toggle was one; §16.2 is no longer planned) are per-profile and sync. One undifferentiated settings blob makes this unexpressible (§16.1.4).
>
> `media_rating` and `rating_prompts` (§16.2, now not being built) are *not* needed in Phase 1 — they add tables rather than altering existing ones, so they carry no migration cost.

### 8.2 Migration from localStorage

Streambert's existing keys (`saved`, `history`, `progress`, `watched`, `dlTime_*`, `searchHistory`) migrate into a profile named "Me" on first launch. Progress keys already encode `movie_<id>` / `tv_<id>_s<S>e<E>`, which maps cleanly onto `media_key`.

The harder half: **persistence is currently welded into the setState updaters** (`App.jsx:872-915` calls `storage.set` inside functional updates). Phase 1 extracts a repository layer so the store is the only writer and the backend is swappable. This refactor is unavoidable and should not be deferred.

Per-profile session partitions (`persist:profile-<id>`) isolate cookies, which matters for sources with accounts. Note the current `persist:player` partition is shared and HiAnime's server holds `_currentVideoUrl` as module state — concurrent profiles are not expressible until that's fixed.

### 8.3 Cross-machine sync — recommended mechanism

**Local-first, last-write-wins on `updated_at`, with tombstones.** The data is small, conflicts are rare in a single household, and nothing here justifies real CRDTs.

Transport, in order of preference:

1. **Phase 1-4: export/import.** Extend the existing `backup.js` key-dump into versioned profile bundles. Zero infrastructure, impossible to corrupt, and it validates the merge logic before anything automatic runs.
2. ~~**Phase 5: self-hosted sync service.**~~ **Superseded by §16.1 — do not build this.** A small HTTP service owning per-room state, pushing via SSE; StreamPlay's `routes/sync.ts` was the reference (rooms keyed by a sync code, union-find bridging, LWW merge, tombstones, atomic debounced persistence, corrupt-file quarantine). Retained here because its *merge* half survives intact as §16.1.3 and the quarantine idea became `sync_rejects`; only the room transport is rejected. The reasoning is below and in §16.1.

> **Security note, inherited from reading StreamPlay, and the reason the room model lost:** there, the sync code *is* the only credential — anyone who guesses a code joins the room and reads a household's viewing history. Any room-based design would need codes of ≥128 bits (never user-chosen) and rooms pinned to the first device's key on creation; the 8-character-minimum variant is unshippable. Syncthing's pairwise trust removes the entire problem rather than hardening it (§16.1).

**Explicitly rejected:** syncing a SQLite file over Syncthing/Dropbox. Two machines open at once corrupts the DB, and SQLite + file-sync is a well-known way to lose data.

**Open decision:** whether Trakt/Simkl becomes an additional sync target. It gets cross-device, recommendations and ecosystem integration for free, at the cost of watch history leaving the machine. Deferred to Phase 5; the schema above does not preclude it.

> **Post-MVP (§16.1) supersedes the room model.** Household accounts sync via per-device append-only logs carried by an embedded Syncthing, whose pairwise trust gives strictly stronger isolation than a guessable sync code. Build Phase 5 so the *merge semantics* (LWW on `updated_at`, tombstones) are transport-independent — then swapping the room service for log files is a transport change, not a rewrite.

### 8.4 Recommendations

Content-based, local, no server, no collaborative filtering (which needs a corpus we will never have).

Build a weighted profile vector from `watch_state`: TMDB genres and keywords, weighted by completion fraction and recency. Score candidates from TMDB `/discover` and `/similar` against it. Cold start falls back to trending, filtered by the profile's `is_kid` flag.

This is deliberately modest. "Because you watched X" rails from genre/keyword overlap are most of the perceived value and ~200 lines of code. Phase 1.5 already names the Home recommendations row after its seed when one seed dominates ("Because you watched The Matrix"), and the Home spotlight explains its pick with the same reason line (§17.6).

> **Superseded (2026-12-27):** the explicit signal is your Library (Add to Library, §16.3 note), not the ratings below; §16.2 is not being built.
>
> **Post-MVP (§16.2) replaces the inference with explicit signal** — like / neutral / disliked, prompted after 3 episodes or a movie's credits, and settable manually from any title's details view or its quick-actions menu (§17.5). That last part also fixes the cold-start problem above: you can seed taste from titles you never watched here. Keep the weighting in one function so swapping inferred weight for explicit rating is a local change.

---

## 9. Controller + TV UI (Requirement 1)

**Verified across every project surveyed: nobody has solved this.** Grep for `tvMode|isTv|leanback|10-foot` returns zero hits in Arachnea, StreamPlay and NuvioDesktop alike. All of them leave TV scaling to ordinary responsive layout. This layer is ours to build regardless of fork base — which is exactly why the fork decision was made on everything *else*.

### 9.1 Input

**Keep `navigator.getGamepads()`.** Streambert's `gamepad.js` is already the right shape: a `requestAnimationFrame` poll with rising/falling edge detection, deadzone and key-repeat. Do not follow NuvioDesktop into XInput/SDL2 — it needs native bindings only because Compose Desktop (JVM) has no gamepad API. Electron gives us the Web Gamepad API for free.

Three fixes to the existing loop:

| Current | Change to | Why |
|---|---|---|
| `AXIS_DEADZONE = 0.45` flat | **Hysteretic: enter 0.50, exit 0.32** | Flat deadzones chatter at the boundary. Values from NuvioDesktop, which tuned them in production |
| `DIR_REPEAT_DELAY 420ms / RATE 140ms` | 320ms / 105ms | Current values feel sluggish on a rail of 20 posters |
| First connected pad only | Enumerate, prefer most-recently-active | Two controllers on a couch is the normal case |

**Button meanings are fixed by the input contract in §17.3** (decided in Phase 1.5): A select · B back · View/Select quick actions · Start profile menu · Y search · LB/RB tabs · X reserved. **Do not rely on the Guide/Home button.** On Windows the Xbox Game Bar or Steam Input usually takes it, and Chromium often doesn't report it (standard mapping button 16). Verify every binding on the target hardware.

**The bug to pre-empt**, from NuvioDesktop's own header comment: *"Both XInput and SDL2 report the pad to every process, focused or not."* The Web Gamepad API has the same property. Gate the poll on `document.hasFocus()` and window blur, or the app eats input while someone is playing a game.

Duplication to remove: `playerGamepadScript.js` is a *second copy* of the whole poll loop, as a template string, injected into the webview. Once `<Player>` exists with a direct backend, the injected copy is only needed for the embed backend, and both should be generated from one source.

**Interim embed-player behaviour (2026-12-27, Phase 2 feedback) — revisit when `<Player>` gets its own controls.**
- *Play opens the player filling the app window* (`player-wrap--filled`, above the hint footer, inside overscan), because on the details page the embed started below the fold, and once the webview owns input the controller can't scroll the page or reach the embed's own fullscreen. An ⤡/⤢ button returns it to the page for the mouse. Our own player should own this properly: a real fullscreen surface, our own overlay (title, scrubber, source and audio menus reachable by D-pad), and a visible Close player (§ Close player below).
- *Focus handoff:* the shared input core drops input while its document isn't focused (§9.1). Pressing Play with A leaves focus on the app page, so the host now tells the guest whether the app window is focused (`window.__lbxAppFocused`, sent with the B-exit poll). A direct backend won't need this; keep the rule "the pad only drives the player while the app window is focused".
- *Nested players* (VidSrc, 2embed): the `<video>` is in a cross-origin iframe the injected loop can't reach, so it queues the action and the host forwards it to the `video-control` IPC (main-process frame walk, like `seek-video`), costing up to ~120 ms. The embed backend keeps this; the direct backend doesn't need it.
- *Still missing for a controller-only player:* the embeds' own menus (quality, subtitles, servers) and their ads/overlays aren't D-pad reachable; B leaves the player rather than first closing an embed menu; there's no on-screen indication of the pad mapping beyond the hint footer.

### 9.2 Focus engine

Throw away `gamepadSpatialNav.js`. Calling `getComputedStyle` on every `div`/`span`/`li`/`article`/`section`/`figure` hunting for `cursor: pointer` on each D-pad press is not a focus system; it's a symptom of cards being non-focusable `<div onClick>`.

Replace with:

- **Real focusables.** Every interactive element gets `tabindex`, a role, and registers with the engine. This is a sweeping but mechanical change.
- **Geometric scoring** as the base case — lift StreamPlay's `spatialTarget()` (~60 lines, MIT): nearest focusable in the arrow's direction with a band tolerance.
- **A rails/rows model** on top. Netflix-style navigation is not purely geometric: left/right moves within a rail and scrolls it; up/down moves between rails and *remembers each rail's last column*. NuvioDesktop's `ControllerFocusEngine.kt` is **2,917 lines** — strong evidence that a framework's built-in focus system is not sufficient here. Budget for this honestly.
- **Per-route focus restore**, which requires the router from Phase 0.
- **A shared dialog primitive with a focus trap.** Streambert has 10 independently hand-rolled modals with no shared primitive and no z-index system, which is *why* its spatial nav resorts to measuring viewport coverage to guess modal scope.
- **On-screen button hints**, as a persistent affordance bar. This is what makes a desktop app feel console-native. Hints come from the focused element against the §17.3 contract, e.g. "Ⓐ Play · − Options · Ⓑ Back". Glyphs follow the input device actually in use, switching on a button press or click, not on mouse movement (Steamworks guidance).
- **QuickActions (§17.5 WP1) becomes a client of the dialog primitive**, as do all modals.

### 9.3 Scaling

The CSS is the work: **929 px literals, 0 `rem`, 0 media queries, 741 inline style objects.**

- A root `--ui-scale`, with type and spacing on a `rem` scale derived from it. Replaces the current `webFrame.setZoomFactor` approach (`{sm: 0.85, normal: 1, lg: 1.15}`), which scales everything including things that shouldn't scale.
- **Overscan safe area** — 5% inset by default, user-adjustable. Non-negotiable on real TVs.
- Minimum legible type at 10 feet: body text ≥ 24px equivalent at 1080p.
- A high-contrast focus ring that survives over poster art.
- Convert inline styles to classes mechanically; `SettingsPage.jsx` alone has 317 of them.

### 9.4 i18n — decide the policy before Phase 2, not during

Phase 2 touches every component's markup and nearly every string. The existing i18n state is half-wired, so a decision deferred here becomes a second full sweep later.

Current reality in the fork base:

- `src/locales/` ships **en, de, es, fr, it, zh** (974 lines each), but `src/i18n.js:9-29` **registers only `en` and `de`**.
- `src/locales/stats.md` reports every non-English locale at **0.0%** — es/fr/it/zh are 974 lines of empty strings.
- **Components with zero `t()` calls:** `SetupScreen.jsx`, `Sidebar.jsx`, `TrendingCarousel.jsx`, `WyzieKeyModal.jsx`, `WindowTitlebar.jsx`, `seasonalEvents.jsx`, `Icons.jsx`. `HOME_ROWS` labels are English literals in `src/utils/homeLayout.js:6-12`. `UpdateModal.jsx` has **1 `t()` call across 876 LOC**. Error text is inline (e.g. `SetupScreen.jsx:49`).
- Comments in the injected player script are in German (`TVPage.jsx:342-362`).

**Recommendation: English-only for v1, but route every string through `t()` as you rewrite it.** Drop the four empty locale files, keep `en` and `de`, and let Phase 2's component sweep do the extraction as a side effect. The marginal cost during a rewrite you're doing anyway is near zero; retrofitting later is a second pass over the same 20+ files.

---

## 10. Branding and theming (Requirement 6)

The app is **LunchBox TV**. Two separable jobs: a one-time *identity rename* that touches build config, and an ongoing *theme system* that makes colours and background art data rather than code.

> **Sequencing: the theme system rides the Phase 2 sweep, it does not get its own phase.** §9.3 already requires converting 741 inline `style={{}}` objects and 929 px literals to classes for TV scaling. Inline styles bypass CSS custom properties, so an app with 741 of them cannot be themed at all. The scaling sweep and the theming sweep are *the same pass over the same files* — doing them separately means doing them twice.

### 10.1 Identity rename — Phase 0, before CI is finalised

Renaming is not cosmetic. Three things break silently if it's done carelessly.

> **⚠️ `productName` determines Electron's `userData` directory.** Changing `Streambert` → `LunchBox TV` relocates the entire data directory, orphaning any existing install. **Do the Phase 1 localStorage→SQLite migration against the old path, or rename first and accept a clean slate.** Decide deliberately; don't discover it.

> **⚠️ Two hardcoded upstream URLs will keep pointing at Streambert after a rename.** The updater polls the GitHub *and* Codeberg release APIs for `truelockmc/streambert` (`src/utils/updates.js`), and Discord Rich Presence loads its image from `raw.githubusercontent.com/truelockmc/streambert/main/public/icon.png` (`src/utils/discordPresence.js:9`). Left alone, your app offers users *Streambert's* updates — which, given §12.1's unverified-artifact problem, means downloading and running someone else's installer.

Full checklist, with verified current values:

| Key | Current | Notes |
|---|---|---|
| `build.appId` | `com.truelockmc.streambert` | Also the Windows AppUserModelID — wrong value breaks taskbar identity |
| `build.productName` | `Streambert` | **Drives `userData` path** — see warning above |
| `name` | `streambert` | |
| `build.nsis.uninstallDisplayName` | `Uninstall Streambert` | Appears in Add/Remove Programs |
| `build.nsis.installerSidebar` | `public/installer-sidebar.bmp` | **Asset slot already exists** — replace the BMP |
| `build.win.icon` | `public/icon.png` | electron-builder rasterises to `.ico` |
| `build.linux.icon` | `public/sized` | Directory of 7 PNGs: 16/32/48/64/128/256/512 — regenerate all from the SVG |
| `build.linux.desktop.entry.Name` / `.Comment` / `.Icon` | `Streambert` / `Streambert Desktop App` / `streambert` | |
| `build.linux.desktop.entry.StartupWMClass` | `Streambert` | **Must match the window class or Linux taskbar grouping breaks** |
| Updater endpoints | `truelockmc/streambert` on GitHub + Codeberg | Repoint or disable |
| Discord presence image | hardcoded upstream raw URL | Repoint |
| localStorage prefix | `streambert_` | Leave until Phase 1 migration reads it, *then* retire |

**Asset pipeline.** `public/logo.svg` already exists as a slot — drop the LunchBox TV SVG there. Produce two variants, because one does not serve both uses:

- **Mark** — square, legible at 16×16. Feeds the app icon, the 72px collapsed sidebar (`--sidebar: 72px`), and the favicon.
- **Wordmark** — mark + "LunchBox TV" lockup. Feeds the splash, the expanded sidebar, profile selection and About.

Rasterise the mark to the 7-size PNG set plus a 1024px master for electron-builder. Follow the existing `src/components/Icons.jsx` inline-SVG component pattern for in-app use rather than `<img>` — inline SVG inherits `currentColor`, so the logo themes itself.

### 10.2 The token problem — why rebranding needs a rename, not a repaint

Current `:root` at `src/styles/global.css:50-65` is 15 colour variables plus two fonts. The blocker is that **they are named for their appearance, not their role**:

```css
--red: #e50914;      /* this is Netflix's brand red, verbatim */
--red2: #ff1a24;
--red-dim: rgba(229, 9, 20, 0.15);
--red-glow: 0 0 30px rgba(229, 9, 20, 0.3);
--gold: #c8a84b;
```

If LunchBox TV isn't red, every `--red` reference in 4,059 lines of CSS becomes a lie. You cannot swap a palette by changing values when the variable *names* encode the old brand. So step one is a mechanical rename to semantic roles:

| Current | Becomes |
|---|---|
| `--red`, `--red2`, `--red-dim`, `--red-glow` | `--accent`, `--accent-hover`, `--accent-dim`, `--accent-glow` |
| `--gold` | `--accent-alt` |
| `--bg`, `--surface`, `--surface2`, `--surface3` | keep — already role-named |
| `--text`, `--text2`, `--text3` | keep |

Then add what a themeable TV UI needs and the current set lacks:

```css
--focus-ring;        /* high-contrast, must survive over poster art (§9.3) */
--scrim;             /* overlay darkening, used over the background image */
--app-bg-image;      /* url() or none */
--app-bg-dim;        /* 0–1; how hard the scrim bites */
--overscan;          /* safe-area inset (§9.3) */
--font-display;      /* currently "Bebas Neue" */
--font-body;         /* currently "DM Sans" */
```

### 10.3 Theme system

A theme is **data, not code**: a JSON object of token values, applied by setting custom properties on `:root`. No CSS-in-JS, no rebuild, no component changes.

- **Built-ins** ship in-repo (default LunchBox TV, plus a high-contrast variant).
- **User themes** live in `userData/themes/*.json`, hot-reloaded on change, selectable from Settings.
- **Background image** is a user-chosen file copied into `userData/backgrounds/`, exposed as `--app-bg-image`, always composited under a `--scrim` layer.

> **A background image is the single easiest way to make a TV UI unreadable.** Poster rails and body text over a photo lose contrast badly at 10 feet. The scrim is mandatory, not optional, and `--app-bg-dim` must default high (≈0.6). **Validate contrast on theme load** — compute the ratio for text-on-surface and focus-ring-on-surface, and refuse or warn below WCAG AA. A theme that reads fine on a monitor at arm's length can be unusable from a couch.

> **Security (§12): never `eval` a theme.** Parse JSON, validate against a schema, clamp colour values, and reject anything that isn't a recognised token. A theme file is untrusted input for exactly the same reason a fetched source definition is. `url()` values must be restricted to paths inside `userData/backgrounds/` — do not let a theme reference a remote URL, or a theme becomes a tracking pixel.

There is prior art inside the fork worth reading before building this: `src/utils/seasonalEvents.jsx` is an existing, if ad-hoc, conditional-theming mechanism, and `global.css:469-483` has a `compact-mode` body class showing how a mode-wide override is already done here.

### 10.4 Launch animation

A short branded animation over a Home screen that is **already loading** — it must not gate startup.

- Set `BrowserWindow.backgroundColor` to the theme's `--bg` and keep `show: false` until `ready-to-show`. This kills the white flash before anything else matters.
- Animate the mark into the wordmark in CSS/SVG. Target **1.2–1.8s**.
- **Skippable on any button or key press, always.** This is a TV app launched daily; an unskippable splash becomes the most-hated thing in the product by week two.
- Honour `prefers-reduced-motion` — fall back to a static wordmark crossfade.
- Phase 3's TMDB cache (§11) lets Home render from disk, so after Phase 3 the splash can be genuinely brief rather than covering a network wait.

### 10.5 Where the brand appears

Launch animation · profile selection header · sidebar (mark collapsed, wordmark expanded) · `WindowTitlebar.jsx` · empty states · Settings → About · installer sidebar BMP · app icon and Linux desktop entry · Discord Rich Presence.

Note `WindowTitlebar.jsx` is one of the components with **zero `t()` calls** (§9.4), so it's being touched in Phase 2 regardless.

---

## 11. Metadata

TMDB stays the spine — v4 Read Access Token, user-supplied on first run, stored encrypted via Electron `safeStorage`. Never bundled. AniList stays for anime (season chains, absolute vs seasonal numbering). AniSkip for intro/outro. Wyzie + SubDL for subtitles.

One change: Streambert has **no metadata database** — three ad-hoc cache layers (in-memory Map with 5-min TTL capped at 80 entries, localStorage blobs with 7-day TTL, and a forced `Cache-Control` rewrite on `image.tmdb.org`). Cold start is a network round-trip per browse screen, which is visible on a TV. Add a TMDB cache table in `library.db` with proper TTLs so Home renders offline.

---

## 12. Security posture

Inherited and worth being deliberate about:

- `contextIsolation: true`, `nodeIntegration: false`. Keep.
- **The main process strips `X-Frame-Options` and `Content-Security-Policy` from every response in the player and trailer sessions.** This is load-bearing for embeds and cannot simply be removed, but it must stay scoped to those partitions and never apply to the app renderer.
- **There is no CSP on the app renderer.** Add one. It's a pure win.
- If we vendor webstreamr extractors: `Fetcher.ts:200` sets `rejectUnauthorized: false` on every non-proxied request, disabling TLS verification globally. Do not inherit that — scope it per-host or drop it.
- Never execute a source definition or site list fetched from the network. AllStreams gets this right and is worth copying: it parses its remote `sites.js` with a hand-written safe literal parser that rejects `__proto__`/`constructor` rather than `eval`.
- Addon URLs, if ever used, are secrets — the Stremio protocol has no auth and embeds per-user tokens in the URL path. Never log a manifest URL.

### 12.1 The updater is the sharpest inherited edge — fix it in Phase 0

Streambert does **not** use `electron-updater`. It hand-rolls updates: the renderer polls the GitHub *and* Codeberg release APIs (`src/utils/updates.js:12-27`, `:60-106`), maps assets by file extension (`:86-94`), and the main process downloads to `os.tmpdir()` and **launches the installer** (`src/ipc/player.js:505-560+`).

There are guards — a file-format allowlist and a trusted-host/redirect check — but:

> **There is no signature or hash verification of the downloaded artifact, and no code signing is configured anywhere** (no `certificateFile`, `csc*`, `identity`, `notarize`, `entitlements` or `afterSign` key in the build config). The app downloads an executable over the network and runs it.

Phase 0 should either adopt `electron-updater` with proper signature checks, or at minimum verify a published SHA-256 against the release before execution. This is the one inherited behaviour that is a genuine user-security problem rather than a code-quality one.

---

## 13. Phases

Each phase ends in an app you would actually use. Stopping after any gate leaves a coherent product.

### Phase 0 — Foundation
Resolve the Node version ambiguity and add `engines`. Fork, delete the two junk deps, add eslint + prettier + a test runner, **CI building Windows + Linux installers** (currently macOS-only, `workflow_dispatch`-only — note CodeQL is the *only* workflow that runs automatically today). Add a router and a state store. Extract `<Player>` from the duplicated webview code in both page components. Fix the unverified-artifact updater (§12.1). Add a CSP to the app renderer. Complete the identity rename (§10.1) **before** CI is finalised.
**Gate:** CI produces Win + Linux installers from a clean checkout; app behaves identically to upstream. *(Requirement 2 complete.)*

**Testing strategy — what's worth testing in a codebase with zero tests.** Do not chase coverage. Three targets earn their keep:

1. **The FMHY parser (Phase 3) — highest value by far.** `fmhy-android` ships `FmhyParserFuzzTest` plus real markdown fixtures and a Kotlin↔Python *parity* test asserting two independent parsers agree. Port the fixtures. **Fixtures must be frozen snapshots committed to the repo** — `video.md` is rewritten daily by the rotation bot, so a test that fetches live upstream is a test that fails randomly.
2. **Resolver definitions (Phase 4).** webstreamr ships fixtures and snapshot tests per extractor; vendor those too. They are what make host breakage *detectable* instead of a user bug report.
3. **Sync merge logic (Phase 1/5).** LWW-with-tombstones is small, subtle, and corrupts user data when wrong. Table-driven tests over conflicting `updated_at` pairs — and specifically over the **per-field exceptions in §16.1.3**, since plain LWW on `position_s` silently rewinds playback and no UI test will catch it. Include a torn-final-line log fixture and a future-dated record (§16.1.1-16.1.3).

Everything else — UI, focus engine, scaling — is validated by the phase gates, which are manual and physical by design.

### Phase 1 — Profiles, library, playlists
`library.db`, repository layer, localStorage migration, profile CRUD with avatars, per-profile partitions, playlists, resume. Export/import bundles. **Include the `accounts` table with a single implicit household (§16.1)** — modelling account→profile as 1:many now costs almost nothing and avoids a migration across synced devices later.
**Gate:** two profiles with independent history, resume and playlists; data survives reinstall via export.

### Phase 1.5 — UX audit and refinement
Take stock of every screen and interaction from the user's point of view, benchmark against Steam Big Picture and Netflix, and fix the gaps in *function, flow, layout and organisation* before Phase 2 rewrites the markup. The full specification is §17. It's controller-on-a-TV first, with no new visual language; Phase 2 owns styling and the focus engine. Slotted between Phase 1 and Phase 2 at the user's request, and numbered 1.5 so existing phase references stay valid.

Work packages, in order (§17.5):
1. **Quick-actions menu** on every title surface: right-click / View-Select. Play·Resume, Start Over, Details, Watch trailer, Download | Watch Later, Add to playlist | Mark watched, Remove from Continue Watching/history/playlist.
2. **Smart primary action** ("Resume S1:E2 · 23 min left"). The TV page gains a Play button, Continue Watching resumes on click, and the details action rows are trimmed.
3. **Top bar,** right-aligned: search box · clock (per-profile time zone and 12/24-hour) · avatar opening the **profile menu**. The rail keeps Home/Library/Downloads, and the sidebar poster column is removed.
4. **Settings by task:** a category rail, plus a *This profile | All profiles* switch that always opens on This profile (adult PIN for All profiles while kids exist). Autosave everywhere.
5. **Home** (§17.6): a personal spotlight; rows Continue Watching, New Episodes, Watch Later, Because you watched…, Trending ×2, Top Rated; "See all" row pages; row order and visibility in Settings; skeleton and error states.
6. **Search pop-up** that also finds home rows by name, plus "More results" → a full search page.
7. **Library tabs:** Watch Later, Continue Watching, History, Playlists, Downloaded. One reorder idiom.
8. **Consistency sweep:** undo toasts, no native confirms, Esc everywhere, Back pops, one onboarding flow, visible errors.

It also fixes the **names** (§17.2: "Watch Later", "Playlists") and the **input contract** (§17.3) that Phase 2 implements. Schema: `watch_state.dismissed_at` (§8.1, §16.1.3).
**Gate:** the journey budgets in §17.4 pass as scripted CDP scenarios with mouse and keyboard; every title surface opens the same quick-actions menu; no native `confirm()` remains; every modal closes on Esc.

### Phase 2 — Controller, TV UI, and branding
Focus engine, rails model, focusable conversion, dialog primitive, `rem` scale, overscan, button hints, gamepad retune + focus gating. **In the same sweep** (§10): semantic token rename, theme JSON loader with contrast validation, background-image + scrim, logo/wordmark placement, launch animation, and opportunistic `t()` extraction (§9.4).
Implements the Phase 1.5 input contract (§17.3): View/Select = quick actions, Start = profile menu, Y = search, LB/RB = tabs, Guide unused. It also builds the button-hint bar, the on-screen keyboard (the top-bar search box becomes typeable), per-row focus memory and rail density, and the dialog primitive that QuickActions and every modal adopt. Optionally the Home spotlight follows the focused tile. It re-measures the §17.4 journey budgets with a controller (§17.7).
**Gate:** complete a session — pick profile, browse, search, play, resume — with a controller only, on a TV, mouse unplugged; and switch themes plus set a background image without restarting. *(Requirements 1 and 6 complete.)*

### Phase 3 — FMHY registry, trust, catalog
Port the parser and schema, ETag sync with guards, unsafe-domain feed replacing the 230-host list, `changes` feed, catalog browse, source health probing.
**Gate:** sync runs incrementally and survives the daily rotation bot without spurious churn; blocklist is fed from FMHY. ~~Live TV / Archives / Public Domain browsable.~~ *(Revised 2026-12-28: Live TV moves to Phase 4.5 as channels; archives and public domain are dropped. Phase 3 ships no Live TV page; an interim one listing FMHY's sites was built and removed.)* *(Requirements 4 and 5 complete.)*

### Phase 4 — Native player via harvest, plus the resolver chain
**Substantially smaller than the first draft, because of §2.3.** No site-scraping engine.

- **Tier 2 — the actual work.** Hidden webview pre-resolves a title: load the embed page, let it emit its `.m3u8`, harvest URL + memoized headers, then play in our own player with those headers replayed. Subtitles from the universal `.vtt` capture. This is generalising `rememberStreamMeta` and the HiAnime proxy, both of which already ship.
- **Tier 1 — move the 10 sources into the declarative hoster format** (Appendix B), including the `parameters:` base_url pattern so a domain rotation is a data edit. Mine `non-english.md` for additional documented-API hosters.
- **Tier 5 — FMHY catalogue launch** (§7.4), which is mostly UI over the Phase 3 registry.
- **FMHY coverage additions (decided 2027-01-01, §7.6):** add embed.cinelite.st as a built-in source; make the search's click reach players in nested frames (revives Frembed and KinoHub); build the recipe tier starting with movienerds.site.
- **Host-first FMHY (§7.6, planned 2026-12-30):** a one-time host audit of the FMHY sites; approved hosts become Tier 1 data; a host watch on FMHY sync changes; host-less sites tried by recipe in our player before the manual launch.
- Retire `supportsProgress` / `progressViaFrames` / `skipResetGuard` for `direct` streams — they become dead concepts (Appendix A).

- **Player UX from the Phase 1.5 audit (§17.7):**
  - skip intro/credits buttons that take focus automatically;
  - a next-episode countdown card;
  - one Audio & Subtitles overlay that changes tracks without pausing;
  - an idle "still watching?" check;
  - controls grouped in one bottom cluster.

**Gate:** a mainstream title and an anime title both play in *our* player, with correct Referer, accurate resume and our own subtitle UI; and a title that resolves nowhere offers a working Tier 5 launch. *(Probe with three sources before converting all ten.)*

### Phase 4.5 — Live TV
**After Phase 4, because it plays in Phase 4's own player** (hls.js `direct` backend). Adds Live TV as **channels** (Phase 3 shipped none; an interim page of FMHY sites was removed): you pick a channel, it plays in our player, like everything else in the app.

- **Channels:** iptv-org's API (`channels`, `streams`, `logos`, `feeds`, `categories`, `blocklist` JSON from iptv-org.github.io/api), synced into the disposable `registry.db`, daily, with ETag / conditional GET. Filter by the **profile's country** (the rating country) and language. Drop NSFW, blocklisted and closed channels.
- **Free channels only, behind one switch.** Allowed streams come from an **allowlist of stream hosts** for free ad-supported and broadcaster services: Pluto (`jmp2.uk` → pluto.tv), Samsung TV Plus, Roku, Plex, Amagi, Wurl, broadcasters' own CDNs. Bare-IP hosts and unknown restreams are excluded. The allowlist is data, so allowing all of iptv-org later (if it can be licensed) is a policy change, not a rebuild. Measured 2026-12-28: US has 1,668 channels; 75 of 80 sampled streams were live and 74 sent CORS headers.
- **Playback:** our player, live mode (no resume, no progress). Pluto restricts CORS to pluto.tv, so the main process adds the header for the live session, or streams go through the HiAnime-style token-guarded proxy (also needed for the ~1,000 streams that need a User-Agent or Referer). A dead stream falls through to the channel's next stream by itself, like the source chain. In-stream (server-side) ads can't be blocked; accepted.
- **10-foot UI:** the app's own rows and focus engine, not a website. Category rows (News, Sports, Movies, Kids, Comedy, Classic…) of channel tiles: logo, what's on now, a bar for how far into it. 🎮 Up/Down changes channel while watching, A shows Now/Next, B goes back.
- **Guide data:** Matt Huisman's XMLTV at i.mjh.nz (Pluto, Samsung TV Plus, Plex, Roku): title, season/episode, description, image, start/stop, about 28 h ahead. Pluto ids match iptv-org's `jmp2.uk/plu-<id>` streams directly (391 of 466 US guide channels). Channels outside those services have no guide: name and logo only.
- **Guide grid (decided 2026-12-28: the full grid, not Now/Next only).** Channels down the left, time across the top in half-hour columns, each programme a block sized by its length, a "now" line, scrolling right to the end of the guide data. D-pad moves between blocks (moving up/down picks the block under the focused block's start time, not a fixed column); A on a programme airing now tunes to it, A on a later one shows its details. Only the visible window is rendered (hundreds of channels × ~28 h). Tiles in the category rows still show Now and a progress bar; A while watching shows Now/Next. No recording or reminders.
- **Kid profiles:** only the Kids, Animation and Education categories.
- **Out of scope:** live sport events (no legitimate free source), Internet Archive, FMHY-site scraping (§15.3).

**Gate:** from a controller only, open Live TV, pick a channel, it plays in our player within a few seconds; Up/Down changes channel; a dead stream is skipped by itself; a kid profile sees only Kids / Animation / Education.

### Phase 5 — Cross-machine sync
Per-device append-only logs, replay with checkpoints, LWW + tombstone merge with the per-field rules for progress, compaction. Then the transport: embedded Syncthing, device pairing, Settings → Sync. Optional: Trakt/Simkl, Stremio addon client.

> **Build the merge layer before the transport, and gate on it separately.** The merge semantics are transport-independent by design (§8.3) and are the part that corrupts user data when wrong; Syncthing is swappable plumbing. Phases 1-4 already ship export/import bundles, so the merge code can be exercised against hand-written log fixtures and two local folders with no networking at all.
>
> **This supersedes the self-hosted room service** sketched in §8.3 — do not build the room-code service first and then replace it. §8.3's transport list is retained as rationale for *why* the room model was rejected, not as a plan. The full specification is §16.1.1-16.1.6.

**Gate:** two machines converge after offline edits on both, including a deletion, and including the same episode watched further on the offline machine — resume lands on the furthest position, not the last write.

### Phase 6 — Recommendations and polish
Profile vectors, "because you watched" rails, kid-profile filtering, EPG for live TV if wanted. ~~Then taste feedback (§16.2): `media_rating` + `rating_prompts`, the post-play prompt, manual rating in the details view and the quick-actions menu (§17.5 WP1), and the per-profile prompt toggle.~~ *Not building (2026-12-27): your Library is the taste signal (§16.2 status).* **Not interested / Already seen** in the quick-actions menu are still open, but they'd need their own small store now that `media_rating` isn't coming. Optional: autoplay trailer previews in the Home spotlight, with a per-profile toggle (§17.7).
**Gate:** recommendation rails are non-trivially better than trending; a title rated manually and never watched visibly influences them.

---

### MVP 1 — release requirements (added 2026-12-30)

MVP 1 is all phases above complete, plus these two. Both are required: without them, sources go stale and users can't get the fixes.

**1. The source-update dev tool (§7.6).** Shipped in the repo as a maintainer tool, not in the app.
- **Goal (user requirement, 2027-01-01):** The dev tool must update both the hosts and as many recipe sites as possible that are tested to work, for maximum redundancy, while keeping one unified, all-in-one frontend browsing experience. The user never browses an FMHY site to find something. Every host and recipe site that passes is searched behind the same Play button and plays in our player. The manual site list stays only as the last resort.
- **What it keeps current, each run:**
  - **Hosts:** new ones behind changed FMHY sites, plus re-checks of the ones we ship.
  - **Recipe sites:** every FMHY site whose episode/movie URL pattern plays in our search. Re-test them, add the new ones that pass, and drop or flag the ones that stop playing.
  - **Judged on the coverage panel:** coverage *and* redundancy. A site that adds no unique titles is still kept if it passes, as a backup. It's dropped only when it fails, duplicates a backend we already have (same stream CDN), or misbehaves (hijacks, unsafe list).
- The maintainer runs it on their own Mac with a throwaway profile. It:
  - reads the FMHY sync diff;
  - re-probes new and changed sites;
  - re-checks every audited host;
  - runs the coverage panel.
- It writes a review list: new hosts with their unique coverage gain, dead or moved hosts, and recipe changes for host-less sites.
- Approved items become source-definition edits plus contract tests, committed like any change, and ship in the next app update. Later, the signed sources bundle (`sources-sign.yml`) can ship them without a full app release.
- **Done when:** one full cycle (run → review → commit → release → a user's app picks up the new host) has been done for real.

**2. In-app updates, targeting LunchBox TV.** Inherited from upstream and already retargeted (`src/utils/updates.js` reads `brand.repo` = `TechnoWitchJune/LunchBox-TV`). The installer verifies each download's SHA-256 against the release's `digest` / `SHA256SUMS.txt` (`src/ipc/updateVerify.js`), and `build.yml` publishes a release with `SHA256SUMS.txt` on a `v*` tag. Required behaviour:
- On startup, the app checks the repo's latest stable GitHub release (drafts and pre-releases skipped). If it is newer than the running version, a notification appears. The startup check is on by default.
- **Notification.** The top banner ("Version ⟨x⟩ is available", **Install**, ✕) shows on startup when an update exists. **Install** (🖱 click, 🎮 A) opens the install dialog: release notes, **Download and install**, progress, cancel. It must be reachable with the controller, since it is fixed at the top of the screen today and not in the focus ring. While Notifications › desktop alerts are on, a desktop notification is sent too.
- **Settings, if the notification was missed.** Settings › About & updates shows the current version and **Check for updates**. When an update exists, it shows **Install ⟨version⟩**, which opens the same install dialog. It also shows a "new version" badge on that category while an update is pending, even after the banner is dismissed.
- Install works per platform: macOS `.dmg` (the dev Mac), Linux `.AppImage` / `.deb` including **arm64 for the Raspberry Pi**, and Windows `.exe` if shipped.
- Fails safely: offline, rate-limited (GitHub's unauthenticated API allows 60 requests an hour), a missing checksum, or a checksum mismatch all leave the current install untouched and offer the releases page.
- No account or token needed. Kid profiles never see the update action. Updates are household-level, so they sit behind the parent PIN like other household settings.

**User data must survive every update.** An update replaces only the app bundle. Everything a household owns lives in `userData` and is never touched by an install:
- profiles, watch state and the remembered-sources board (`library.db`);
- settings (localStorage);
- the TMDB token and other secrets (`secure-store`, encrypted with the OS keychain via `safeStorage`);
- downloads, themes, the FMHY registry and the source definitions.

The post-update `clearAppCaches()` clears only caches (HTTP cache, shader cache, service workers, cache storage, and the AniList / episode-group / AniSkip lookups). It must never clear storage or cookies. Rules:
- **Never change the app's identity.** `name: lunchbox-tv` sets the `userData` path, `appId: tv.lunchbox.app`, and `productName` names the keychain entry. Changing any of them strands every user's data.
- **Back up before migrating.** On the first launch of a new version, copy `library.db` (and the secure store) to a dated backup before running schema migrations. Keep the last 3.
- **Migrations are forward-only and additive.** An older build opening a newer database must refuse with a clear message, not overwrite it. Rollback = reinstall the old version + restore the backup.
- **Keychain risk on macOS.** `safeStorage` keys are guarded by the app's code signature. An unsigned or ad-hoc-signed build may lose access after an update. Today a failed decrypt returns `null` silently, so the TMDB token would vanish and the household would be asked to set up again. MVP 1 needs either stable signing, or a check that warns on a failed decrypt instead of wiping it. Test this explicitly on the Mac.

**Gaps found 2026-12-30, to close before MVP 1:**
- No GitHub release has been published yet, so the check has never found anything. Cut a first `v*` release.
- Verify that `build.yml`'s matrix produces a Linux arm64 build for the Pi.
- Test macOS installs of an unsigned or un-notarized `.dmg` (Gatekeeper may block the relaunch).
- **Bug: the startup check never runs on a fresh install.** `App.jsx` skips it unless `autoCheckUpdates` is stored as truthy, while Settings shows it as on when unset. Treat unset as on in both places.
- Add the pre-migration backup and the newer-schema refusal. Handle a failed keychain decrypt (macOS signing).
- Put the banner's **Install** and ✕ in the controller focus ring. Add the desktop notification and the pending-update badge in Settings.
- Add manual-checklist lines: startup notification → Settings → install → relaunch on the new version, plus the offline and bad-checksum cases.
- **Done when:** an installed build updates itself to the next tagged release on the Mac and on the Pi using only the controller. After the update, every profile, PIN, watch position, setting and the TMDB token are still there. That must work both from the notification and from Settings after dismissing it.

## 14. Risks

| Risk | Severity | Mitigation |
|---|---|---|
| ~~Phase 4 engine port stalls~~ | ~~High~~ → **Retired** | **Resolved by §2.3.** Universal m3u8 + header capture already ships, so Phase 4 is harvest-and-replay, not an engine port. The YAML site-scraping engine moved to §15 as optional |
| Embed hosts die / rotate domains | **Medium** (was High) | Domain is a declared `parameters:` value — a data edit, not a release. The `changes` feed surfaces replacements, and `non-english.md` is an untapped source of documented-API hosters |
| A watched title is on none of the 10 sources | Medium | Tier 5 (§7.4) launches the FMHY site directly. Cheap because the webview, blocklist and popup suppression already ship |
| Harvest yields nothing for some source | Medium | Encrypted, non-HLS, or play-click-gated sources won't emit. Tier 1 embed playback remains the fallback *within* the player, so nothing regresses — it just isn't native for that source |
| Adblock treadmill | Medium | Phase 3 converts it from hand-maintained to synced. This is a net *reduction* |
| TV UI is bigger than it looks | Medium | 929 px literals and 741 inline styles are a known, countable quantity. NuvioDesktop's 2,917-line focus engine is the honest benchmark |
| Rename orphans user data | Low, but silent | `productName` drives the `userData` path (§10.1). Sequence the rename against the Phase 1 migration, or take a clean slate knowingly |
| Renamed app serves upstream's updates | **High if missed** | Two hardcoded `truelockmc/streambert` URLs survive a rename (§10.1). Combined with §12.1's unverified artifacts, this means running someone else's installer. Fix in Phase 0 |
| Upstream Streambert diverges | Medium | GPL-3.0, one author, 8 contributors. Rebase early and often in Phase 0, or accept the fork |
| We rebuild something that exists | Medium | **Spend 30 minutes on AIOStreams' `packages/{desktop,smart-tv,webos,tizen}` before Phase 4.** Directories verified to exist; contents unverified |
| Sync merge silently loses watch progress | **High if missed** | Plain LWW on `position_s` rewinds resume when a device watched further while offline. Per-field merge rules in §16.1.3, with table-driven tests as a Phase 0 commitment. No UI test catches this |
| Append-only logs grow without bound | Medium | Progress ticks are the dominant write. Rate-limit logging, then snapshot-compact (§16.1.5). Easy to defer, expensive to retrofit once users have year-old logs |
| Bundled Syncthing is a support burden | Medium | ~28 MB, a supervised second process, and Windows antivirus false positives. App must stay fully functional with it dead (§16.1.6); fallback to a plain synced folder keeps the log format as the contract |
| Legal exposure | Real | Design keeps the source layer pluggable so legitimate sources (public domain, Internet Archive, own Jellyfin, paid IPTV) work. Phase 3's unsafe-domain feed actively protects users. Resolver maintenance is the operator's choice |

### Open decisions

1. ~~**Sync transport**~~ — **decided 2026-12-26: per-device append-only logs over an embedded Syncthing (§16.1).** Export/import bundles carry Phases 1-4. Trakt/Simkl remains open as an *additional* target, not the primary one. The open sub-question is whether bundling the binary proves painful enough to fall back to a plain synced folder (§16.1, "Fallback").
2. **mpv** as an opt-in player backend — deferred; hls.js first.
3. **Stremio addon client** as a breadth tier — genuinely cheap (5 endpoints, no breaking change in years). Full spec in **Appendix D** so this is decidable without re-research. Revisit after Phase 4 proves the resolver seam. The gating sub-decision is **debrid vs. embedding a torrent engine**, which determines whether every stream is an HTTPS URL or whether we ship a BitTorrent client.
4. **i18n policy** (§9.4) — recommendation is English-only for v1 with `t()` routing done opportunistically during the Phase 2 sweep. Decide *before* Phase 2 starts, not during.
5. **Rename vs. data migration ordering** (§10.1) — whether to migrate Streambert's existing `userData` before renaming, or start clean. Only matters if there's an existing Streambert install worth keeping.
6. **Accent colour and background treatment** — the SVG will imply a palette; the semantic token rename (§10.2) must land before anyone picks hex values, or we re-encode a brand into variable names a second time.

---

## 15. Optional next steps — deferred, with trigger conditions

Everything here is **specified but deliberately not built in v1**. Each entry says what would make it worth doing, so the decision is evidence-driven rather than re-litigated from scratch.

### 15.1 Tier 3 — non-API hoster extractors

**Deferred because:** Tier 1's documented APIs already cover mainstream (TMDB-keyed) and anime (AniList-keyed) — the two content types this app is actually for. Extractors would be redundancy against a failure mode (a documented API changing its contract) that is rarer than the failure modes the extractors themselves introduce.

**What v1 ships instead:** the declarative hoster *format* (Appendix B) with the 10 documented sources in it. That already buys the two things that matter — domain rotation as data, and retiring the "a source with any quirk is a code change across 3-4 files" problem — without any extractor maintenance.

**Costs you would be importing** (all verified, Appendix C): a **200 KB changelog** worth of churn from hardcoded rotating-domain tables; **9 of 21 hosts hard-require MediaFlow Proxy**, an external service the README under-reports as 7; and `Fetcher.ts:200` globally disables TLS verification.

> **Build it when:** two or more Tier-1 sources break contract in the same quarter, *or* Tier 5 launch telemetry shows users repeatedly leaving the app for titles that a known hoster could have served. Seed from `hjelev/webstreamr` (39 extractors, MIT), ~55 LOC median per host, and vendor their per-extractor snapshot tests so breakage stays detectable.

### 15.2 Tier 4 — legitimate catalogues

**Deferred because:** Internet Archive is archival and serves progressive MP4/OGV from non-CDN infrastructure — slow, no adaptive bitrate, and holding almost no mainstream content. iptv-org is fast and properly HLS, but it is live TV. **Neither serves mainstream movies/TV or anime**, so the gap they fill isn't one this app has.

**Slot is reserved in the chain** (§7.4) so either is a drop-in later, and the `Resolver` interface (§7.1) needs no change to accept them.

> **Decided 2026-12-28: building iptv-org as Phase 4.5 Live TV** (free channels only, behind a host allowlist; see Phase 4.5). Internet Archive is not built.
>
> **Build it when:** the content mix shifts toward classics, public domain or archives, *or* you want Live TV from the Phase 3 catalogue to play in-app rather than launch out. **Start with iptv-org** — broadcaster CDNs are fast, the playlists are machine-readable, and it is unambiguously legal. Internet Archive second, and only with lower-bitrate derivative selection, since a 2 GB progressive MP4 with no ABR buffers badly on a TV.

### 15.3 Full Layer-1 site scraping

**Deferred because:** it is the expensive rung with the worst effort-to-availability ratio. Each FMHY site needs its own search, title-page and host-discovery logic, and host discovery lands you back at Layer 2 — where Tier 1 already is. FMHY's own Multi-Server host counts ("39 Sources", "66 Sources") are FMHY stating that those sites are skins over shared infrastructure.

**Appendix B-ext** holds the complete 55-primitive vocabulary for this, unimplemented.

> **Partly superseded (2026-12-30) by §7.6.** Host discovery is now a dev-side audit feeding Tier 1. Only the host-less sites get per-site *recipes* (a URL pattern, not search/title-page logic). Full per-site search scraping stays deferred.
>
> **Build it when:** Tier 5 telemetry identifies a *small, specific* set of sites — three or four, not a thousand — that users keep launching out to and that carry content no hoster serves. Then write definitions for exactly those. `source_health` plus Tier 5 click-through is precisely the evidence needed, and Phase 3 collects it for free.

### 15.4 Stremio addon client

**Deferred because:** the resolver seam must be proven first, and the gating sub-decision (debrid subscription vs. embedding a BitTorrent client) is a product decision, not a technical one.

**Fully specified in Appendix D** — 5 endpoints, no breaking protocol change in years, and cheap to implement. Non-debrid paths exist and are the code-level default on Comet and MediaFusion.

> **Build it when:** you want breadth beyond embed hosts — torrents, usenet, IPTV — or a debrid subscription already exists. **Check AIOStreams' `packages/{desktop,smart-tv,webos,tizen}` first** (§14); it may already do this and I have not verified its contents.

### 15.5 Also parked

- **mpv backend** — hls.js first; mpv adds HEVC/AV1 and better seeking, at the cost of shipping and signing a native binary per platform.
- **Trakt/Simkl sync** — would give cross-device, recommendations and ecosystem integration free, at the cost of watch history leaving the machine. Schema (§8.1) does not preclude it.
- **arm64 / Raspberry Pi** — see §1; needs arm64 targets plus a third CI platform, and Chromium hardware video acceleration on ARM Linux is unreliable.
- **Android / TV-OS client** — not a port. If ever wanted, build a thin native client against the Phase 5 sync service rather than dragging Electron onto a phone OS.

---

## 16. Post-MVP enhancements

Distinct from §15: those are *deferred pieces of the MVP architecture*. These are **new capability** beyond it, specified now so the MVP schema doesn't foreclose them.

### 16.1 Household accounts and multi-device sync

**The model.** Accounts and profiles are **one-to-many**: one household account, one profile per person. Today's §8.1 schema has profiles with no parent.

> **Do this much in Phase 1, not post-MVP:** add the `accounts` table locally with a single implicit household. Modelling account→profile as 1:many costs almost nothing up front and saves a migration across synced devices later — which is the worst time to discover you need one. Arachnea already models this exact hierarchy if you want prior art.

```sql
CREATE TABLE accounts (
    id         TEXT PRIMARY KEY,       -- household id
    name       TEXT NOT NULL,          -- "The Scott House"
    created    INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);
-- profiles gains:  account_id TEXT NOT NULL REFERENCES accounts(id)
```

**Storage: per-device append-only logs, synced by an embedded Syncthing.**

Each device writes **only its own log** — `device-<id>.jsonl` — into a synced folder. Every device reads all logs and replays them into its local SQLite, newest `updated_at` winning, tombstones suppressing resurrection. Because no two devices ever write the same file, there is nothing to conflict.

> **This is why Syncthing is safe here, and it is not incidental.** Syncthing resolves same-file edits by creating `.sync-conflict-*` files. Syncing the SQLite database would produce exactly that, plus corruption — which is why §8.3 rejects file-syncing the DB outright. Per-device logs are the specific pattern that makes file-sync transport viable at all.

**Why this over the alternatives** (decided 2026-12-26 for friends/family scope, possibly public later):

| Rejected | Reason |
|---|---|
| Firebase / Firestore | **Google sign-in does not move storage to the user.** Data would live in *our* project — we'd own the database, pay as it grows, and hold every household's viewing history. The opposite of "fewer security concerns" |
| One self-hosted service for everyone | Makes us the bottleneck *and* the data custodian — the scaling worry, and it's real |
| Google Drive `appDataFolder` | Genuinely does put data in the user's own account, but ties us to Google accounts. **Unverified OAuth apps are capped around 100 test users and show an "unverified app" warning** — fine for friends/family, a hard gate for public. *(Verify whether `drive.appdata` triggers Google's full security assessment or only standard verification.)* |
| SQLite file on Syncthing/Dropbox | Corrupts when two devices have it open. See §8.3 |

**Cross-household isolation is automatic, and stronger than §8.3's room model.** Syncthing's trust is pairwise — a device syncs only with devices it has added, and only folders explicitly shared. No global namespace, no guessable code, no shared infrastructure. Two households cannot reach each other even by accident. The current sync-code design, by contrast, lets anyone who guesses a code into the room.

**Device pairing — four methods, in order of preference:**

1. **LAN discovery.** Syncthing's local discovery finds devices on the same network. The app offers "Found *living-room-htpc* — add to household?" and you approve on one side. This is the household common case.
2. **Pair from a desktop**, where a real keyboard exists. Most people set up an HTPC from another machine anyway.
3. **Pairing file** for off-LAN: export, move by USB or messaging, import.
4. **Manual device-ID entry** — the universal escape hatch, always available when the other three fail or aren't practical.

The principle is *never **require** typing a device ID on a TV* — but it must always be **possible**.

**Manual entry design.** A Syncthing device ID is 56 base32 characters, displayed as **8 groups of 7 separated by dashes** (63 characters total):

```
P56IOI7-MZJNU2Y-IQGDREY-DM2MGTI-MGL3BXN-PQ6W5BM-TBBZ4TJ-XZWICQ2
```

*(That is Syncthing's own documented example ID. Use a real one in fixtures — an invented ID fails its own check digits, which will look like a parser bug.)*

Three properties make this far less painful than it looks, and the entry UI should exploit all of them:

- **The alphabet is RFC 4648 base32 — `A-Z` and `2-7` only** (`base32.StdEncoding`, padding stripped). That's a **32-key on-screen keyboard**, not 60+. Syncthing's own parser normalises input before decoding, and we should mirror it exactly: uppercase, then substitute **`0`→`O`, `1`→`I`, `8`→`B`**, then strip dashes and spaces. Note it is three substitutions, not two — `8`→`B` is included, while `9` has no mapping and is simply invalid.
- **There are four check digits, one per 13 data characters — not one per displayed group.** The 52 data characters are split into 4 groups of 13; each gets a Luhn-mod-32 check digit appended, giving 56; *then* the result is chunked into 8 groups of 7 for display. So check digits land at character positions 14, 28, 42 and 56 — the end of every **second** displayed group. Validation is therefore possible **every two groups as they're typed** (highlight the pair, let the user fix 14 characters instead of 56). Per-displayed-group validation is not possible; don't design the UI around it.
- **Dashes and case are presentation.** Auto-uppercase, auto-insert dashes every 7 characters, strip whitespace, and accept OS clipboard paste.

Reuses the controller text-entry component built for search in Phase 2 (§9.2), specialised to the 32-key alphabet.

*Verified against `lib/protocol/deviceid.go` (`luhnify`/`unluhnify`/`untypeoify`/`chunkify`) — Syncthing's own docs page states "four groups" while its example shows eight, which is the display-vs-checksum distinction above. Don't reimplement the checksum: pass the normalised string to Syncthing's REST API and let it reject bad IDs. Client-side validation is a UX affordance only.*

**Exposing this device's own ID — Settings → Sync → This Device:**

- The ID rendered in **grouped monospace, wrapped across 2-4 lines** so it's legible at 10 feet. 63 characters on one line is not readable from a couch.
- **Copy to clipboard** for desktop-to-desktop.
- **QR code**, which enables the practical cross-room workflow: photograph the TV with a phone, then paste on the other machine. Worth having even though no phone is being paired.
- **Export to pairing file** (method 3 above).
- The device's friendly name, editable — it's what the other end sees in the LAN-discovery prompt, so `living-room-htpc` beats `DESKTOP-4QK2P`.

Settings → Sync also lists **paired devices** with name, ID, last-seen time and sync status, and allows removing one. Removal must be explicit and confirmed — it is the only way to evict a device from the household.

Syncthing's own web GUI is disabled and its REST API bound to localhost with a random key. Users never see Syncthing — they see "Devices" in LunchBox settings.

**There are no login credentials, which deviates from the original request.** The account *is* the synced folder plus the paired device set. No email, no password, no recovery. Simpler, and it removes a class of security concern — but losing every device loses the household, so export/import bundles (§8.3) remain the backstop. Adopting real logins would reverse the storage decision above.

**Honest costs of bundling Syncthing** (MPL-2.0 — GPL-3.0 compatible; an unmodified bundled binary is mere aggregation regardless):

- **~28 MB** added for Windows + Linux x64 (verified: ~14 MB compressed per platform, v2.2.0) on a ~100 MB app.
- A **second process to supervise** — start, stop, crash-restart, port conflicts.
- **Off-LAN depends on Syncthing's public discovery and relay servers.** Free and third-party, but "no server" is true for *us*, not absolutely. LAN-only operation is possible but then remote devices never connect.
- Syncthing version upgrades become our maintenance.
- **Antivirus false positives on a bundled networking binary are a real Windows support burden.** Budget for it.
- Syncthing v2.x is recent — check its migration notes before pinning a version.

**Fallback if bundling proves painful:** write the logs to a plain folder and let the user point *any* sync tool at it. Loses seamless pairing, costs nothing, and keeps the transport interchangeable — the log format is the contract, not Syncthing.

#### 16.1.1 The log format

The contract. Everything else here is replaceable; this is not.

One JSON object per line, append-only, UTF-8, `\n`-terminated. One file per device, named `device-<syncthing-device-id>.jsonl`, inside the synced folder.

```jsonc
{"v":1,"op":"upsert","entity":"watch_state","id":"p_7a1c|tv:1396:s2e5","ts":1766745600123,
 "dev":"P56IOI7","seq":4182,"data":{"profile_id":"p_7a1c","media_key":"tv:1396:s2e5",
 "tmdb_id":1396,"media_type":"tv","season":2,"episode":5,"position_s":1442.5,
 "duration_s":2820,"completed":0,"last_played":1766745600,"play_count":1}}
{"v":1,"op":"delete","entity":"playlists","id":"pl_9f32","ts":1766745611001,"dev":"P56IOI7","seq":4183}
```

| Field | Meaning |
|---|---|
| `v` | Format version. Bump on any breaking change; readers **skip records with a higher `v` than they understand** rather than failing, so a newer device can't brick an older one |
| `op` | `upsert` \| `delete` |
| `entity` | Target table name |
| `id` | The row's primary key, `\|`-joined for composite keys, in the column order declared in §8.1 |
| `ts` | Logical timestamp — becomes the row's `updated_at`; a `delete` writes a tombstone with `deleted_at = ts` |
| `dev` | Originating device, first group of its ID. Debugging and tie-breaking only |
| `seq` | Monotonic per-device counter. Gap detection and the replay checkpoint |
| `data` | Full row for `upsert`; absent for `delete`. **Whole rows, not field deltas** — merge stays comparison-only, with no need to reconstruct state from partial updates |

**Writes must be atomic per line.** Open with `O_APPEND` and write each record in a single `write()` call. A line is only valid if it parses *and* ends in `\n`; a reader that hits a trailing partial line stops there and resumes from that byte offset next pass. This is the one failure mode file sync will actually produce — a file copied mid-write.

#### 16.1.2 Replay and checkpoints

```sql
CREATE TABLE sync_checkpoint (        -- local only, never synced
    device_id  TEXT PRIMARY KEY,
    byte_offset INTEGER NOT NULL,     -- resume point in that device's log
    last_seq   INTEGER NOT NULL,
    applied_at INTEGER NOT NULL
);
```

On startup, and on a debounced file-watch of the synced folder: for each `device-*.jsonl` other than our own, read from `byte_offset`, apply each record, advance the checkpoint in the **same transaction** as the applied rows. Crash-safety falls out of SQLite — either the rows and the checkpoint both commit or neither does, so replay is idempotent and a torn run simply repeats.

Our own log is never replayed; local writes go to SQLite and the log together.

#### 16.1.3 Merge rules — LWW, but not uniformly

LWW on `ts` is the default. **`watch_state.position_s` is the exception, and getting it wrong is a visible data-loss bug:**

- Watch 40 minutes on the HTPC while offline, then open the laptop and watch 2 minutes. The laptop's record has the later `ts`. Plain LWW rewinds you to 00:02:00.
- Rule: on conflict take the row with the greater `ts` for every field **except** `position_s`, `completed`, `play_count` and `last_played`, where the merge is `completed = a OR b`, `play_count = max`, `last_played = max`, and `position_s` = the position belonging to the greater `last_played` — **unless either side is `completed`, in which case the title is finished and position resets to 0.**
- `playlist_items.ord` stays plain LWW. Two people reordering the same playlist offline is rare and harmless.
- `watch_state.dismissed_at` (Phase 1.5, "Remove from Continue Watching") merges as `max`. A title shows in Continue Watching only while `last_played > dismissed_at`, so playing it again on any device brings it back without a special rule.
- *As built in Phase 1:* the `completed = a OR b` / position rule above was replaced by per-device positions, so a rewatch can resume and the headline example converges. See `notes/phase-1.md` ("Rewatch").

**Clock skew breaks all of this.** `ts` is wall-clock from whichever device wrote it, and a TV box that boots with a bad RTC and no NTP yet can stamp records hours off, letting a stale write win permanently. Mitigations, in order: stamp `ts` only after the OS reports time synchronised; on replay, **reject records dated more than ~24 h in the future** and quarantine them to a `sync_rejects` table rather than discarding; and break exact `ts` ties on `dev` so merges are deterministic. Do not attempt vector clocks — the per-field rules above absorb the realistic conflicts.

#### 16.1.4 What syncs and what does not

| Data | Syncs? | Note |
|---|---|---|
| `accounts`, `profiles` | **Yes** | Minus `pin_hash` — see below |
| `watch_state`, `playlists`, `playlist_items`, `tombstones` | **Yes** | The point of the feature |
| ~~`media_rating`, `rating_prompts` (§16.2)~~ *not building* | **Yes** | Taste is the profile's. Prompt state must sync or the desktop re-asks what you dismissed on the TV |
| Profile avatars (binary) | **Yes, as files** | See below |
| `registry.db` entirely | **No** | FMHY-derived and disposable (§6). Each device syncs it from upstream itself; shipping it would be the largest payload here and buy nothing |
| `source_health`, `resolver_bindings` | **No** | Device- and network-local. A host blocked on one network is reachable on another |
| `sync_checkpoint`, `sync_rejects` | **No** | Local bookkeeping about the sync itself |
| Theme, background image, display scale (§10) | **No** | Per-device by nature — the TV and the laptop want different scales |
| ~~Prompt-disable toggle (§16.2)~~ *not building* | **Yes** | Per-*profile* preference, not per-device. Distinguish these two categories of setting when building the settings store, or this choice becomes unexpressible |

**`pin_hash` is deliberately excluded.** Syncing it would push a password hash into a folder replicated to every device and sitting in plaintext on disk. PINs guard a profile on *this* screen; set one per device.

**Avatars are the one binary case, and the one genuine conflict risk.** Store them content-addressed — `avatars/<sha256>.png` — and let `profiles.avatar` hold the hash. Two devices setting the same profile's picture then write *different* files and the pointer resolves by normal LWW, so Syncthing never sees a same-file edit and never writes a `.sync-conflict-*`. Cap dimensions on import (512×512 is generous at 10 feet) and garbage-collect unreferenced blobs after a grace period, only once every known device's checkpoint is past the record that dropped the reference.

#### 16.1.5 Compaction

**Append-only plus a progress tick every few seconds is unbounded growth, and this is the detail most likely to be missed.** A single evening of viewing writes hundreds of `watch_state` upserts for the same handful of keys. Three measures, in order of importance:

1. **Don't log every tick.** Persist progress to SQLite as often as you like, but append to the log only on pause, seek, exit, episode boundary, and otherwise at most once every ~60 s per `media_key`. Progress is already the dominant row type; this alone keeps the log small.
2. **Rewrite, don't trim.** When a device's own log passes a threshold (~5 MB or ~50k records), write a compacted replacement containing the current state of each live `id` plus unexpired tombstones, as one `op:"snapshot"` header record followed by upserts, with `seq` continuing from the previous maximum. Write to a temp name in the same folder and rename over the old one. Peers detect `seq` continuity and a shrunken file, reset their checkpoint for that device to 0, and replay the compacted file whole — which is safe precisely because records are full rows and replay is idempotent.
3. **Expire tombstones** after a retention window (90 days suggested) and refuse to compact away a tombstone newer than the oldest peer checkpoint, or a device offline for months will resurrect deleted rows on return. A device whose checkpoint is older than the retention window must re-bootstrap from a snapshot instead of resuming.

#### 16.1.6 Driving the embedded Syncthing

Verified against Syncthing's docs; re-check against `syncthing serve --help` for the pinned version, since flags do move.

- **Launch:** `syncthing serve --home=<userData>/sync --gui-address=127.0.0.1:0 --gui-apikey=<random> --no-browser`. Generate the API key per install (≥128 bits, stored in `userData`, never in the repo or logs). Bind the GUI to loopback on an ephemeral port and read back the actual port; a fixed port collides with a user's own Syncthing install, which is a real scenario on an HTPC.
- **First run:** `syncthing generate --home=...` creates the device certificate and config without serving. Verify no default `~/Sync` folder is created, and remove it from the config if one is; do not rely on a remembered env-var name for this.
- **Auth:** header `X-API-Key: <key>` on every request (a `Bearer` token in `Authorization` also works).
- **Endpoints actually needed** — a small surface:

| Purpose | Call |
|---|---|
| This device's own ID (§16.1 "This Device") | `GET /rest/system/status` → `myID` |
| Add a paired device | `POST /rest/config/devices` (single object; `PUT` replaces the whole array — don't) |
| List / remove a device | `GET /rest/config/devices`, `DELETE /rest/config/devices/<id>` |
| Create the household folder | `POST /rest/config/folders`, seeded from `GET /rest/config/defaults/folder` |
| Disable the web GUI | `PATCH /rest/config/gui` |
| Pairing and sync status for the settings screen | `GET /rest/config/devices`, plus connection state from `GET /rest/system/status` |

- **`PATCH` overwrites arrays rather than merging them** — read, modify, write the whole child object.
- **Supervision:** treat the process as crash-restartable with backoff, surface "sync offline" in settings rather than a modal, and make the app fully functional with Syncthing dead. Sync is an enhancement; local playback must never block on it.
- **Shutdown:** stop the child explicitly on app quit, including on Windows where an orphaned background networking process is exactly what triggers the antivirus complaints noted above.

### 16.2 Taste feedback for recommendations

> **Status: not building (decided 2026-12-27).** The Add to Library change (§16.3 note) replaced this. "Like" became **Add to Library**, and your Library is the explicit taste signal: it drives Recommended (Library titles outweigh anything inferred from history) and fixes the cold start, because you can add titles you never watched here. A separate like / neutral / dislike rating would compete with Add to Library for the same meaning, so nothing below is planned: no `media_rating` or `rating_prompts` tables, no post-play prompt, no Rate buttons and no prompt toggle. The recommender already ignores the `neutral` / `disliked` values (nothing produces them), and that leftover handling can be removed. The section is kept as a record of the design.

Today's recommender (§8.4) infers taste from completion fraction and recency alone. This adds explicit signal.

```sql
CREATE TABLE media_rating (
    profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    media_key  TEXT NOT NULL,          -- SERIES-level: 'movie:603' | 'tv:1396' (never per-episode)
    tmdb_id    INTEGER NOT NULL,
    media_type TEXT NOT NULL,
    rating     TEXT NOT NULL CHECK (rating IN ('liked','neutral','disliked')),
    origin     TEXT NOT NULL CHECK (origin IN ('prompt','manual')),
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (profile_id, media_key)
);

CREATE TABLE rating_prompts (          -- so we never ask twice
    profile_id   TEXT NOT NULL,
    media_key    TEXT NOT NULL,
    asked_at     INTEGER NOT NULL,
    dismiss_count INTEGER NOT NULL DEFAULT 0,
    answered     INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (profile_id, media_key)
);
```

Ratings are **per-profile** (taste is personal) and **series-level** — you rate a show, not episode 7. Note the `media_key` shape differs from `watch_state`: ratings use `tv:1396`, watch state uses `tv:1396:s2e5`. **Derive the rating key by truncating at the second colon**; one helper function, used everywhere, or the two key spaces will drift.

`origin` exists for one reason: **a `prompt` rating may be re-prompted after a format change, a `manual` one never may.** It also makes "did this user ever engage with prompts?" answerable before changing prompt behaviour. If neither use materialises, drop the column rather than leaving it unread.

**When the prompt fires:**

- **Movies** — after the credits, i.e. completion ≥ ~90%.
- **Series** — after **3 distinct completed episodes** of that series. Past the pilot, before a season commitment, and roughly where people have actually decided. The trigger is a count over `watch_state`, evaluated when an episode completes:

  ```sql
  SELECT COUNT(*) FROM watch_state
   WHERE profile_id = ?1 AND media_type = 'tv' AND tmdb_id = ?2 AND completed = 1;
  ```

  *Distinct* means distinct `media_key`, which the primary key already guarantees — rewatching one episode three times does not trigger it. Episodes completed on another device count as soon as they sync, so the prompt can fire on first launch after a sync; hold it until the user is idle at a menu rather than firing it at startup.
- **Once per title per profile, ever**, unless unanswered.
- **B / dismiss** records `dismiss_count` and defers ~30 days; **two dismissals stop asking for that title permanently.**
- **Must not interrupt auto-next-episode.** If the next episode is queued, the prompt either shares the countdown overlay or defers to the details screen — it never steals focus mid-playback.

**TV-UI requirements:** three large focusable buttons, default focus on **Neutral** (the least destructive choice), B always exits, `prefers-reduced-motion` honoured, and it must be legible at 10 feet like everything else (§9.3).

**How it changes scoring:**

| State | Weight in the genre/keyword tally |
|---|---|
| `liked` | Full |
| `neutral` | Reduced (~0.3) |
| `disliked` | **Zero — excluded entirely.** Does not suppress similar content |
| Unrated | Falls back to today's completion × recency weighting |

**Dislikes are ignored, not penalising** — as specified. The rejected alternative was subtracting from the tally, which makes the button feel more responsive but lets a few bad picks prune a whole genre, and makes "why did this disappear?" unanswerable.

**Manual rating from the details view**, and from the quick-actions menu on any tile (§17.5 WP1), is the feature that makes this worth building: rate anything, including titles never watched in LunchBox at all. That seeds the recommender from your existing taste instead of requiring months of watch history, and it fixes the cold-start problem in §8.4. A manual rating with no watch data uses its explicit weight directly, with no completion factor.

**Settings toggle** disables prompts entirely, in which case the recommender reverts to exactly today's behaviour. Manual rating from the details view **stays available** regardless — disabling prompts should silence interruptions, not remove a capability.

The toggle is **per-profile and synced** (§16.1.4), not per-device: one housemate opting out of prompts shouldn't silence them for everyone on the living-room box. It therefore belongs in a profile-scoped settings table, not in the device-local store that holds theme and display scale — a distinction worth establishing when the settings store is first built in Phase 1, because retrofitting it means a migration across synced devices.

**Kid profiles never see the prompt.** Where `is_kid = 1`, skip prompting and let an adult rate from the details view; a modal asking a six-year-old to grade a show is noise, and their ratings are not the signal the household recommender wants.

### 16.3 Follow: new-episode and release notifications

> **Naming (2026-12-27):** "Like" (👍) is now **Add to Library** (a book going onto a shelf), and the Liked list is shown as **Library › All**, the Library's first tab (left of Watch Later) and where it first opens; it's no longer a playlist on the Playlists tab. Internally nothing moved: it's still the system list of kind `'liked'` (id `liked_<profile>`), and §16.2 still reads membership as the `liked` rating. Your Library **drives Recommended**: its titles weigh 1.5, above anything inferred from history (at most 1.2), and a non-empty Library shows the row even with nothing watched. Below, "liked" means "in your Library". §16.2's neutral / dislike ratings are **not being built** (see its status note): your Library is the taste signal.

Replaces the Home **New Episodes** shelf, which filled a whole row with one show you might not care about. News reaches you as a Library tab and a toast, only for what you follow.

**What's followed.**
- **Liked series** (👍, the per-profile Liked list): liking a show follows it. There's no separate bell for released titles.
- **Unreleased titles** (Coming Soon movies, series that haven't premiered): liking something you haven't seen makes no sense, so on these the 👍 button is replaced by **Notify me** (a bell), in quick actions and on the details page. Once the title is out, the button goes back to 👍 and the follow carries on like any other (a released movie notifies once, then it's done).

Notify-me follows are stored per profile as a hidden playlist of kind `'follow'` (beside `'watchlist'` and `'liked'`), so they sync, tombstone and undo like the other lists, and never show on the Playlists tab. **Mutes** are a second hidden list (kind `'mute'`): a liked show you don't want news about, without unliking it (which would also change Recommended).

Each follow keeps a **baseline**: for a series, the latest episode that had aired when it was followed (liked, or Notify me); for a movie, its release date then.

**What counts as new.** Only what comes after the baseline: an episode that airs after you follow the show, or a followed movie that has since been released. Liking an old show never floods you with its back catalogue.

**Checking.** At startup (after a profile is chosen) and every few hours while the app is open, each followed, unmuted title is looked up on TMDB: a series' `last_episode_to_air` / `next_episode_to_air`, a movie's `release_date` / `status`. Cached like the episode cache; offline or no token: skipped quietly.

**Library → New Episodes tab.**
- *New*: one entry per show ("S3:E2 · aired 2 days ago · +2 more") and newly released movies ("Now available"); opening one goes straight to that episode / the movie.
- *Coming up*: dates for what you follow ("S3:E3 on Jan 9", "Releases Mar 3"). Only followed titles: shows you watched but didn't like never appear here.
- *Following*: everything followed (liked series and Notify-me titles), each with **Mute** / Unmute (liked) or **Stop notifying** (Notify-me).

An entry clears once you've watched **75%** of it (that episode / the movie), or with its ✕ (with Undo, like the other tabs).

**Startup toast.** If anything is new, one toast after the profile is chosen: "3 new episodes · KonoSuba S3:E2 and 2 more" with **View** (opens the tab). Shown once per new item, not on every launch. (Optional: a count badge on the side menu's Library icon.)

**Suggested like.** Finishing the latest aired episode of a show you haven't liked asks once, in a toast: "Like this show to get new episodes?" (👍 / No). Never asked again for that show; not on kid profiles (an adult likes it for them).

**Removed.** The Home New Episodes shelf and its layout setting (old layouts drop the row).

**Build order:** (1) Notify me on unreleased titles (in place of 👍), the follow and mute lists; (2) checking + the Library tab (liked series and Notify-me titles); (3) startup toast, suggested like, shelf removal. Each with checklist lines, unit tests and a scenario.

---

## 17. UX audit and refinement (Phase 1.5)

The app works, but it reads as separate systems bolted together. The 2026-12-26 audit (§17.8) found:
- five different context menus, none of them reachable by controller;
- a TV page with no Play button;
- a hero whose two buttons do the same thing;
- settings grouped by storage scope rather than by task;
- the profile control tucked bottom-left beside Quit.

Phase 1.5 fixes flow, layout and organisation while the markup is still cheap to change. Phase 2 then restyles and adds the focus engine on top of a coherent structure.

The main context is a **controller on a TV**; mouse and keyboard come second. **No new visual design language:** we borrow presentation patterns and features from Steam Big Picture and Netflix, not their styling.

Every decision below was reviewed with the user over four rounds on 2026-12-26. The supporting material lives in `notes/ux-audit.md`:
- the inventory of every screen, with file:line references;
- the benchmark research, with sources;
- the gap table G1-G24.

Screenshots come from `tools/scenarios/ux-crawl.mjs` → `tools/out/ux/`.

### 17.1 Principles
- **One item, one menu.** A single quick-actions menu is used for every title wherever it appears, filtered by context. *(Steam's Options button; Netflix's hover card.)*
- **A does the most likely thing.** Each title has one smart primary action, which every big Play button uses. *(Netflix's details button; Steam's focused play bar.)*
- **Profile at the top right.**
  - The avatar sits at the top right, the clock to its left, and the search box to the left of that.
  - The avatar opens the profile menu.
  - *(Netflix web; Netflix TV's 2026 sidebar test also puts the profile at the top.)*
- **Settings by task, scope by choice.**
  - A category rail with one pane per category.
  - Above it, a *This profile | All profiles* switch, so nobody changes a setting for the whole household by accident.
  - *(Steam settings, plus a household guard Steam doesn't need.)*
- **Nothing gets buried.**
  - Every home row has a "See all" page.
  - Search finds rows by name.
  - Browsing a row on Home keeps paging in place.
- **Remembered state, strict Back.** Back pops and never pushes. Sort, tab and the last search query persist. *(Steam.)*
- **Never silent.** Removals get an undo toast. Errors look like errors, not like "no results". *(Both.)*
- **Keep Phase 2's sweep cheap.** Use real `<button>`s and roles, and route every new string through `t()` (§9.4).

### 17.2 Names
| Concept | Name in the UI | Notes |
|---|---|---|
| Save-for-later list | **Watch Later** | YouTube's term. It replaces "Save/Saved", "Watchlist" and the sidebar poster column. The label is UI only; storage stays the `wl_<profile>` playlist (§8.1). The toggle button reads **Watch Later**, with ✓ when added. |
| User-made lists | **Playlists** | The button reads **Add to playlist** (today: "Add to list"). |
| Netflix's "My List" | not used | It would collide with Playlists. |
| Avatar menu | **Profile menu** | §17.5 WP3. |

### 17.3 Input contract
One meaning per control, on every screen. Phase 1.5 wires the keyboard/mouse column and whatever gamepad bindings fit today's spatial nav; Phase 2 implements the whole contract with the focus engine and hint bar (§9.2).

| Gamepad | Keyboard / mouse | Meaning |
|---|---|---|
| A | Enter / click | Select: the item's primary action |
| B | Esc / Backspace / mouse back | Back: close the overlay, else pop the route (never push) |
| View / Select (−) | right-click / Shift+F10 / ContextMenu key / long-press | **Quick-actions menu** for the focused title; does nothing when no title is focused |
| Start (+) | — | **Side menu**: opens it on the current page; Start or B again folds it (feedback 2026-12-27; the profile menu is on the top-bar avatar) |
| Y | Ctrl/⌘+F, or click the top-bar search box | Search pop-up |
| LB / RB | Ctrl+Tab / Ctrl+Shift+Tab | Previous/next tab (seasons, Library tabs, Settings categories) |
| Home / Guide | — | Not used |
| X | — | Reserved |

**Why not Guide.** On Windows the Xbox Guide button is usually taken by the Xbox Game Bar or Steam Input. Chromium's Gamepad API often doesn't report it either (standard mapping button 16). Start is reported by every pad, so the profile menu lives there. Phase 2 verifies the whole table on the target hardware.

### 17.4 Journey budgets (the gate)
| Journey | Budget |
|---|---|
| Launch (single profile) → resume the last show | ≤ 2 actions after Home loads (hero or Continue Watching) |
| Any title tile → add to Watch Later without opening it | 2 (quick actions, then pick) |
| TV details → play the right next episode | 1 |
| Switch profile | 2 (avatar or Start, then profile) + PIN |
| Find any setting | ≤ 2 by category, or settings search |
| Find a home row by name | type its name in search, then 1 to open its row page |
| Undo an accidental removal | 1 (toast) |

**Also checked:**
- every title surface opens the same quick-actions menu;
- no native `confirm()` is left;
- every modal closes on Esc and returns focus.

**How:** each journey is a CDP scenario that counts steps. Phase 2 re-runs them with a controller.

### 17.5 Work packages (built in this order)

#### WP1 — Quick-actions menu everywhere (G1)
- **One model, one component.** A single `titleActions(item, context)` model and one `QuickActions` pop-up, used on every title outside its own details page:
  - Home: spotlight, carousels and grids;
  - search results (pop-up and full page);
  - row pages;
  - Library tabs;
  - playlist pages;
  - Downloads rows.
- **Shared with the TV details page.** The episode and season menus there use the same component with episode-specific entries. This replaces today's five inconsistent menus.
- **Opening it:** right-click, Shift+F10 / ContextMenu key, long-press, or gamepad **View/Select**.
- **Behaviour:** it anchors to the tile and navigates by arrows/D-pad. Esc or B closes it and returns focus to the tile.
- **Labels are deliberately short.** No episode numbers or time left in this menu; that's information overload in a quick menu. The detailed labels live on the big Play buttons (WP2).
- **Same items for movies and series.** Only items that apply are shown, at most about 9 on any surface, in groups split by separators:

| Group | Item | Shown when |
|---|---|---|
| Play | **Play** or **Resume** (series: the episode the details page would play) | always; greyed out with the reason if age-restricted or unreleased |
| | **Start Over** | in progress |
| | **Details** | always |
| | **Watch trailer** | a trailer exists |
| | **Download** (series: the episode Play would play) / **Delete download** (on Downloads) | downloads available |
| Lists | **Add to Watch Later** / **Remove from Watch Later** | always |
| | **Add to playlist…** (submenu: your playlists with ✓, + New playlist) | always |
| Progress | **Mark as watched** / **Mark as unwatched** (series: the whole series; single episodes are marked on the details page) | always |
| | **Remove from Continue Watching** | on the Continue Watching row/tab only |
| | **Remove from history** | on History only |
| | **Remove from playlist** | on a playlist page only |

- **Remove from Continue Watching** hides the title from the row without touching its progress or watched state. It comes back the next time it's played. *(Schema: `watch_state.dismissed_at`, §8.1; merge: §16.1.3.)*
- **Not included:**
  - **Episodes…** was dropped, because it duplicated Details.
  - ~~**Rate**~~ isn't coming (§16.2 is not being built; Add to Library covers it). **Not interested** is still open for Phase 6.
- **Done when:** every title surface opens the same menu, and it works by mouse, keyboard and gamepad.

#### WP2 — Smart primary action and leaner details pages (G4, G5, G14)
- **One `primaryActionFor(title, watchState)` function** decides what Play means.
- **Detailed labels for big Play buttons:**
  - **Play S1:E1**
  - **Resume S1:E2 · 23 min left**
  - **Play next: S1:E3**
  - **Resume · 42 min left**
  - **Watch again**
- **The quick-actions menu shows the short form:** Play / Resume.
- **Used by:**
  - the Home spotlight;
  - **Continue Watching tiles** (a click now *resumes*; details are one step away in the menu);
  - the Movie details page;
  - the **TV details page**, which gains a primary button;
  - WP1.
- **Details action row:**
  - Primary · Watch Later · Trailer · Download · **More ▾**.
  - More holds Cast, Add to playlist, Mark watched/unwatched, Start over, and **Clear progress** (today's unclear "Not Started").
  - Drop the page "Back" buttons, since global Back exists.
  - Drop the "mark progress 25/50/75/100 %" buttons, which duplicate automatic tracking.
  - Download becomes available on the details page without starting playback.
- **Close player.** A visible **Close player** button; today only gamepad B exits.

#### WP3 — Top bar, profile menu and clock (G2, G15, G23)
- **A thin top bar on every page.** Right-aligned, left to right: **[ 🔍 Search titles and rows… ] [ clock ] [ avatar ]**.
- **Search box.**
  - Clicking or selecting it, typing into it, Ctrl/⌘+F or gamepad Y opens the search pop-up (WP6) with the query in it.
  - Until Phase 2 adds the on-screen keyboard, the box is a launcher for the pop-up rather than a field typed into with a controller.
- **Profile menu.** Opened from the avatar, or gamepad Start:
  - the other profiles (one-click switch, PIN if needed);
  - Manage profiles;
  - Settings;
  - Help & shortcuts;
  - Quit (now with a confirm).
- **Left rail.**
  - It keeps only navigation: **Home, Library, Downloads**. Search moves to the top bar.
  - Avatar, Settings and Quit leave the bottom of the rail.
  - **The Watch Later poster column is removed;** Watch Later lives in its Home row and Library tab.
  - Labels go through `t()` and show as text when the rail is expanded or focused; today they exist only as hover tooltips.
- **Clock.** A profile setting under Appearance → Clock:
  - **Show clock next to my profile:** on/off, default on.
  - **Time zone:** **Automatic** (this computer's time zone) or a zone chosen from a list. On a desktop, "automatic" and "local" are the same thing, so the choice is automatic vs a chosen zone.
  - **Format:** **12-hour** (3:45 PM) or **24-hour** (15:45).
  - It's per profile, so each person picks their own. It updates on the minute.

#### WP4 — Settings by task, with a This profile | All profiles switch (G3, G21)
- **Layout.**
  - At the top, a two-way switch: **Settings for: This profile | All profiles**.
  - Below it, a left category rail with one pane per category.
  - Deep links take the form `settings/<scope>/<category>`.
  - The "Jump to section" dropdown and the single long scroll page go away.
- **The switch.**
  - It's a clearly labelled two-way choice, not a show/hide slider: hiding settings invites "where did that setting go?"
  - It **opens on This profile every time** Settings is entered, so a global change always takes a deliberate switch.
  - **All profiles** shows a banner: *Changes here affect every profile on this device.*
  - While kid profiles exist, switching to All profiles asks for an adult PIN. That's today's General-settings rule, enforced in main by `profileGuard`.
  - Profile-settings PIN rules are unchanged. An adult profile needs its own PIN; a kid profile needs any adult's PIN.
- **Same task categories in both views.** A category with nothing in the current view is hidden.

| Category | This profile | All profiles |
|---|---|---|
| Profile | name, picture, PIN, delete | — |
| Kids & content | kid profile, age limit, rating country | — |
| Playback | autoplay next, skip intro, watched threshold | player (Invidious instance) |
| Subtitles & audio | languages, appearance | subtitle providers |
| Home & library | home rows (order and visibility), row style, start page, Watch Later sort, history | — |
| Appearance | clock, theme, accent, text size, compact, animations | — |
| Controller & input | — | controller support, button glyphs |
| Language & region | metadata language | app language |
| Notifications | new-episode alerts | download and system notifications |
| Downloads & storage | — | folder, tools, clear cache, delete downloads |
| Sources & accounts | — | TMDB token, Discord |
| Backup & restore | — | export, import, scheduled backups |
| About & updates | — | version, updates, reset app |

  The table moves settings between categories, not between scopes. Each key's scope stays as `settingsScope.js` defines it today.
- **Search covers both views.** A result from the other view is tagged ("All profiles") and switches the view when picked.
- **Autosave everywhere,** Home layout and download folder included, with a quiet "Saved" toast.

#### WP5 — Home (G10, G12, G13). Full specification in §17.6.

#### WP6 — Search pop-up, row search and full search page (G7)
- **The pop-up stays,** opened from the top-bar search box (or Ctrl/⌘+F, or Y).
- **Results are grouped:**
  1. **Rows:** home rows whose name, or an alias, matches.
     - "continue" → Continue Watching.
     - "trend" → Trending Movies and Trending Series.
     - "watch later" / "saved" → Watch Later.
     - "new" → New Episodes.
     - "top" / "best" → Top Rated.
     - "recommended" / "because" → the recommendations row.
  2. **Titles:** movies and series with posters, as today.
- **Row pages open only on an explicit choice:** a row result in search, or a row's **See all** link on Home.
  - Browsing a row on Home (arrows, carousel steps, paging, scrolling) never navigates away. Rows keep paging in place, as built in Phase 1: endless carousels and paged grids.
  - A row page shows that row as a full-page grid, endless where the row is, with the same tiles and quick-actions menu.
  - Rows hidden on Home are still reachable this way.
- **More results** at the bottom of the pop-up opens the **full search page**:
  - query field;
  - Movies / Series / People tabs;
  - poster grid with endless paging;
  - genre chips plus recent and trending searches in the empty state.
- **Errors look like errors,** not like "no results". The last query persists.

#### WP7 — Library tabs (G8, G22)
- **Tabs, switched with LB/RB:** **Watch Later · Continue Watching · History · Playlists · Downloaded**.
- **In-page sort and filter,** remembered per profile.
- **Removing an item** works from the tab, with an undo toast.
- **One reorder idiom app-wide:** a **Reorder** mode with Move up/Move down (controller-friendly), plus drag for the mouse. It's used for Watch Later, playlists and home rows. Watch Later reordering moves here from the old sidebar drag.

#### WP8 — Consistency sweep (G6, G9, G11)
- **Undo toasts** for every removal.
- **No native `confirm()`** is left.
- **Every modal closes on Esc and returns focus** to whatever opened it.
- **Back pops instead of pushing.** Fix the `navigate("home")` back buttons. Ctrl/⌘+Z is ignored inside text fields.
- **Onboarding is one flow:**
  - "Create your profile", then "Step 2 of 2: TMDB token", with validation.
  - **Skip** lands on a Home empty state that explains what's missing and links to the fix, instead of a blank page.
- **Failures are visible.** Silent fetch failures (Home, Search, details) become error states with Retry. Details pages get a loading state.

### 17.6 Home screen specification
- **Chrome:**
  - Left rail: Home, Library, Downloads. Icons when collapsed, labels when expanded or focused.
  - Top bar, right-aligned: search box · clock (optional) · avatar.
- **Spotlight (hero).** One title, chosen by priority:
  1. the most recent in-progress title;
  2. else the top recommendation;
  3. else trending #1.
- **Spotlight content.**
  - A reason line says why it's there: "Continue watching", "Because you watched The Matrix" or "Trending this week".
  - Backdrop, title, then meta: year · age rating · runtime or seasons · ★ rating.
  - A two-line synopsis.
- **Spotlight buttons:**
  - the smart primary action (e.g. **Resume S1:E2 · 23 min left**), which plays;
  - Watch Later;
  - Details.
- **Spotlight behaviour.** It's static in Phase 1.5. Phase 2 may make it follow the focused tile, as in Netflix's 2026 TV test.
- **Rows** (default order; reorder and hide in Settings → Home & library → Home rows):
  1. **Continue Watching.** In-progress titles, most recent first. Tiles show a progress bar and "S1:E2 · 23 min left". A click resumes, and its menu adds "Remove from Continue Watching".
  2. **New Episodes.** Shows you watch, or have in Watch Later, that have new episodes. It replaces today's floating "new episodes" pill and is hidden when empty.
  3. **Watch Later.** Your saved titles, in your order. It's hidden when empty, apart from a one-time hint card ("Add titles to Watch Later to find them here").
  4. **Because you watched [title] / Recommended for you.** The seeded recommendations (§8.4), endless. The row is named after the seed when one seed dominates.
  5. **Trending Movies.** Endless.
  6. **Trending Series.** Endless.
  7. **Top Rated.** Endless.
- **Row style.**
  - Every row, Continue Watching included, uses the chosen style: carousel, or a paged grid with ‹ › arrows and dots.
  - The tile is the same everywhere: poster, title, year/type, progress bar, watched ✓, badges (New episodes).
  - Every row title has a **See all** link (§17.5 WP6).
- **Ordering rows.**
  - It exists today: drag to reorder, show/hide and **Save Layout**.
  - Phase 1.5 adds **Move up/Move down** (keyboard and controller) and **autosave**.
  - It adds the new rows (New Episodes, Watch Later) to the list, and changes apply to Home live instead of on the next mount.
- **States.**
  - **Loading:** skeleton spotlight and rows.
  - **A row fails:** an error card with Retry in its place.
  - **No TMDB token:** an explanation card with **Add token**.
  - **Offline:** today's offline screen, plus Continue Watching from the local library.

### 17.7 Ownership and hand-offs
Phase 1.5 *specifies* the following and later phases *build* them. Markup in 1.5 stays compatible.

| Item | Owner | Why |
|---|---|---|
| Focus engine, per-row focus memory, rails density (~6 tiles), the whole input contract | Phase 2 (§9.2) | needs the focus engine |
| Button-hint bar (glyphs follow the input device: change on press, not on mouse movement) | Phase 2 | §9.2 "on-screen button hints" |
| On-screen keyboard for the search box and text fields | Phase 2 | §16.1 reuses it for pairing codes |
| Dialog primitive with focus trap, shared by QuickActions and the modals | Phase 2 | §9.2 |
| Spotlight following the focused tile | Phase 2 | needs focus events |
| Skip intro/credits with auto-focus, next-episode countdown, one Audio & Subtitles overlay that doesn't pause, "still watching?" | Phase 4 | needs our own player |
| ~~Rate (Not for me / Like / Love)~~ (not building: Add to Library replaced it, §16.2). Not interested / Already seen in the quick-actions menu and on details pages | Phase 6 | needs its own small store (no `media_rating`) |
| Autoplay trailer previews in the spotlight (per-profile toggle) | Phase 6 | polish |

### 17.8 Audit summary
The full table is in `notes/ux-audit.md` §4. Each gap has a severity, H (high), M (medium) or L (low), and an owning phase.
- **High:**
  - G1: no quick actions and inconsistent menus.
  - G2: profile control bottom-left.
  - G3: Settings grouped by scope on one scroll page.
  - G4: no TV Play button; the hero's Watch Now doesn't play; Continue Watching doesn't resume.
  - G16: no hint bar and unused buttons (Phase 2).
  - G18: no on-screen keyboard (Phase 2).
- **Medium:**
  - G5: crowded details action row.
  - G6: two-screen onboarding.
  - G7: limited search.
  - G8: stacked Library.
  - G9: no undo and mixed confirms.
  - G10: silent failures.
  - G11: Back pushes.
  - G12: Watch Later lives in the nav.
  - G13: impersonal hero.
  - G14: Download only after Play.
  - G15: icon-only, English-only rail.
  - G17: carousel density (Phase 2).
  - G19: player (Phase 4).
  - G20: ratings (Phase 6).
- **Low:**
  - G21: mixed save models.
  - G22: three reorder idioms.
  - G23: one-click Quit.
  - G24: no More Like This; cast not clickable.


---

## Appendix A — key file references in the fork base

| Concern | Location |
|---|---|
| Source definitions | `src/utils/api.js:136-297` (`PLAYER_SOURCES`, 10 entries) |
| URL construction | `src/utils/api.js:302-344` (`getSourceUrl`) |
| Adblock list | `index.js:51-279` (230 hostnames), applied `index.js:402-453` |
| CSP/XFO stripping | `index.js:369-371` |
| Header memoization | `index.js:461-485` (`rememberStreamMeta`) |
| Native player precedent | `src/ipc/hianime.js:533-581` (playlist rewrite + hls.js page) |
| Progress probe | `src/ipc/player.js:860-918` (frame walk) |
| Persistence welded to setState | `src/App.jsx:872-915` |
| Gamepad poll | `src/utils/gamepad.js:54-123` |
| Spatial nav to replace | `src/utils/gamepadSpatialNav.js` |
| Injected player gamepad | `src/utils/playerGamepadScript.js:8-130` |
| Webview (duplicated) | `src/pages/MoviePage.jsx:1121-1151`, `src/pages/TVPage.jsx:2230` |
| Design tokens | `src/styles/global.css:50-65` |
| **ID translation — already exists, don't rebuild** | `fetchImdbId` `src/utils/api.js:371-389`; `fetchKinopoiskId` via **Wikidata SPARQL** `:412-453`; selected by `idType: "imdb" \| "kinopoisk"` |
| Subtitle fetching (Wyzie + SubDL) | `src/ipc/subtitles.js` (529 LOC) |
| Secure storage (`safeStorage`) | `src/ipc/storage.js:13-61` → `secure-store.json`; AppImage key re-encryption `:68-126` |
| Hand-rolled updater | `src/utils/updates.js:12-27`, `:60-106`; installer launch `src/ipc/player.js:505-560+` |
| i18n registration | `src/i18n.js:9-29` (registers en + de only) |
| Home row labels (hardcoded EN) | `src/utils/homeLayout.js:6-12` |
| Safe remote-literal parser to copy | AllStreams `src/main/services/site-list.js:13-101` (rejects `__proto__`/`constructor`, depth cap 20) |

**Other state in `userData/` that Phase 1's migration must account for** (not just localStorage): `secure-store.json`, `downloads.json`, `blockStats.json`, `scheduled-backup-settings.json`, and the transient `.secret-migration.json`. `src/utils/backup.js:8-56` enumerates 34 keys and is the closest thing to an existing manifest.

**Per-source capability flags that the `Resolver` abstraction must subsume or retire.** These are the reason "adding a source is just data" is not quite true today:

`supportsProgress` · `progressViaFrames` · `skipResetGuard` · `supportsAnime` · `colorParam` · `langParam` · `params` · `async`

Plus two further hardcoded lists outside `PLAYER_SOURCES`: `NEEDS_INTERCEPT` (`src/utils/api.js:300`) and `POPUP_STUB_HOSTS` (`index.js:308`). A source with any quirk is currently a code change across 3-4 files. Under the new engine, `supportsProgress`/`progressViaFrames`/`skipResetGuard` all become dead concepts for `direct` streams — they only persist for the `embed` backend.

---

## Appendix B — Hoster definition format (what we build)

**Scope note — read this first.** An earlier draft specced Arachnea's *full* site-scraping engine here. §2.3 made most of that unnecessary: because m3u8 and header capture are already universal, we do not need to scrape pages to own the player surface. So Appendix B is now **only the thin half** — the declarative hoster-definition format, which earns its place for two reasons that have nothing to do with scraping:

1. **Domain rotation becomes a data edit** (B.2), which is the real failure mode from §7.4's table.
2. **It retires the "a source with any quirk is a code change across 3-4 files" problem** — `supportsProgress`, `progressViaFrames`, `NEEDS_INTERCEPT`, `POPUP_STUB_HOSTS` and the rest (Appendix A) collapse into one declarative record.

**v1 populates this format with the 10 documented-API sources and nothing else.** The extraction-action vocabulary that would let a definition crack a *non*-documented host lives in **Appendix B-ext**, unimplemented, with build-triggers in §15.1.

Source schema: `HellHibou/arachnea-stream` (Apache-2.0 + MIT). Authoritative references in that repo: `docs/specifications/arachnea-stream-hoster-en.md` (373 lines) and `arachnea-scrapyfy-en.md` (2,746 lines). Validate any implementation against its 45 existing YAML definitions — that corpus is the real asset.

### B.1 Service classes and the chain

```
SITE   (Layer 1)  search, browse, seasons/episodes    ← NOT BUILT (see §15.3)
  └─ emits embed-link ─────┐
                           ▼
HOST   (Layer 2)  embed page → stream URL             ← v1 builds this
```

A site definition never extracts video; it yields an `embed-link` and the hoster re-enters with it. **Keep the spec's fallback rule even though we skip sites:** *"If the shared fetch succeeded but no HTML recognizer matched, return an iframe fallback with both `embed-link` and `web-link` equal to the original target."* That rule is exactly what lets an unresolvable host degrade to the `embed` player backend (§7.1) instead of failing — it is the in-player equivalent of Tier 5.

### B.2 Domain rotation as declared data — the pattern to copy

The highest-value single idea in Arachnea for our purposes:

```yaml
parameters:
  - name: base_url
    value: https://vsembed.su
    description: "Base URL — update on domain change"
    editor:
      type: regex
      pattern: '^https?://[^\s/?#]+(?:/[^\s?#]*)?$'
```

A rotated domain becomes a settings edit, or a synced definition update — not a release. Pair it with the `changes` feed (§6.4) and FMHY's Multi-Server host counts to learn *what* to point at.

### B.3 A documented-API source in this format

What the 10 current sources become. Note there is no extraction at all — just URL construction, which is the whole point of §2.2:

```yaml
id: vidsrc
label: VidSrc
service_types: [hoster]
docs: https://vsembed.su/api/
parameters:
  - name: base_url
    value: https://vsembed.su
capabilities: [resolve_embed]
id_space: tmdb                      # or `anilist` for anime routes
templates:
  movie: "{base_url}/embed/movie/{id}"
  tv:    "{base_url}/embed/tv/{id}/{season}/{episode}"
query_params:
  autoplay: "1"
  lang_param: ds_lang               # ISO 639-1
harvest:
  expect_hls: true                  # Tier 2 webview harvest applies
  clean_user_agent: false           # Electron UA minus Electron/app tokens
```

**Version this schema from day one.** Arachnea's own is unversioned — only 2 of 45 definitions carry `schema_version`, and neither is a stream service. Inheriting an unversioned contract across a growing corpus is a trap we can decline for free.

### B.4 Reference: a scraping host definition (not built in v1)

This is the canonical pipeline (*fetch → unpack → regex m3u8 → replay with Referer*) expressed as data:

```yaml
id: uqload
service_types: [arachnea-stream-hoster]
queries:
  - name: resolve_stream
    scraper_type: html
    base_url: "{url}"
    row_selector: "html"
    entries:
      - name: streams > url
        type: string[]
        actions:
          - type: get_response_body
          - type: unpack_packer
          - type: regex_find_all
            pattern: 'file:\s*"((?:https?://)[^"]+\.m3u8[^"]*)"'
            format: "{1}"
          - type: resolve_url
            proxy: true
            proxy_headers:
              Referer: "{base_url}"
              Origin: "{request_origin}"
```

Multi-stage decode is expressible too; VOE requires `caesar_shift 13` → strip junk tokens → `base64_decode` → `bytes_shift -3` → `reverse` → `base64_decode` → `json_extract_text /source`, all declaratively.

### B.5 Two gaps in Arachnea we close even in v1

| Gap | Our change |
|---|---|
| **No remote source fetch.** Definitions ship as bundle resources; adding a source means shipping a file. (Hot-reload plumbing exists — an admin reload API — but no update channel.) | Fetch definitions from a signed, versioned channel so a rotated domain is fixed without a release. **Never `eval` a fetched definition** (§12) — parse YAML to a validated AST |
| **No TMDB.** Metadata comes from each source's own catalogue | We keep TMDB as the spine (§11); resolvers only ever answer "given this id, give me streams" |

---

## Appendix B-ext — Full extraction vocabulary (reference, not implemented)

**Not built in v1.** Retained because §15.1 and §15.3 may trigger it, and because re-deriving this cost real investigation. This is what a definition needs to crack a host that *doesn't* publish an API — i.e. everything Tier 1 doesn't need.

### B-ext.1 Query vocabulary

```yaml
capabilities:
  expected: [service_stream_metadata, load_home, get_category, get_section,
             search, get_entry, get_live, get_season, list_lives, resolve_stream]
```

Hosters implement a much smaller set — typically `can_resolve_html` + `resolve_stream`. The long list above is the *site* (Layer 1) surface, which is §15.3's territory.

### B-ext.2 Primitives (~55 total)

- **4 scraper types:** `html`, `json`, `static`, `text`
- **34 extraction actions.** The ones that matter for embed hosts:

| Action | Purpose |
|---|---|
| `get_response_body` | raw body |
| `unpack_packer` | Dean Edwards `eval(function(p,a,c,k,e,d)…)` unpacking |
| `regex_find_all` / `regex_replace_all` | with capture-group `format: "{1}{2}"` |
| `resolve_url` | re-fetch, with `proxy:` and `proxy_headers:` |
| `json_extract_text` | JSON pointer, e.g. `path: /source` |
| `extract_next_data` | Next.js `__NEXT_DATA__` |
| `base64_decode`, `caesar_shift`, `bytes_shift`, `reverse` | obfuscation decode chain |
| `aes_cbc_decrypt` | `{key, iv}` |
| `math_formula` | expression evaluation |
| `exec_js` | QuickJS sandbox — see the constraint below |

- **21 post-processes:** `ZipFields`, `ApplyActionsToField`, `FetchActionsToField`, `PivotItemsByIndex`, `GroupItemsByHeader`, `MergeItemsByField`, `DerivePagination`, `SortItems`, `FilterItems`, `ProjectJsonRelations`, …

### B-ext.3 The constraint that shapes every pipeline

**The JS sandbox cannot do network I/O.** Quoted from Arachnea's `exec_js.rs`: *"Native asynchronous host APIs are not installed; only returned JavaScript promises are awaited."* So pipelines must **alternate declarative fetch and JS decode** — decode in JS, then re-fetch declaratively. All 16 of their hoster definitions live within this. Keep the rule; it is what keeps the sandbox safe.

### B-ext.4 Anti-bot

Where even the engine fails, Arachnea drives an **in-process Cloudflare solver in a real webview** — self-contained, versus webstreamr's and StreamPlay's external FlareSolverr *container*. We already ship a webview, so if §15.1 ever triggers, this is the pattern to follow rather than adding a Docker dependency to a desktop app.

---

## Appendix C — Vendoring webstreamr extractors (deferred — see §15.1)

The fallback resolver family for Phase 4, and the fastest route to breadth. **MIT** (`LICENSE.txt`: `Copyright (c) 2025 WebStreamr`) — attribution only, vendoring permitted.

**Use `hjelev/webstreamr`.** Upstream `webstreamr/webstreamr` is **archived**; `newman2x/WebStreamrMBG` looks alive but its `pushed_at` is Renovate noise (16 of 17 branches are bot branches; main's HEAD is ~7 months old). `hjelev` has 39 extractors vs upstream's 23, 40 sources vs 20, a TLS-fingerprint fallback via `got-scraping` that upstream lists as an unsolved gap, a built-in HLS segment relay, and commits from within the last week. Cross-check against `WebStreamrMBG`'s 191 commits of Cloudflare/HubCloud work.

**The entire per-host contract is four members:**

```ts
export abstract class Extractor {
  public abstract readonly id: string;
  public abstract readonly label: string;
  public readonly ttl: number = 900000;              // 15m
  public readonly viaMediaFlowProxy: boolean = false;
  public abstract supports(ctx: Context, url: URL): boolean;
  public normalize(url: URL): URL { return url; }
  protected abstract extractInternal(ctx, url, meta): Promise<InternalUrlResult[]>;
}
```

**Cost per host: ~40-100 lines, median ~55.** One extractor covers many domains — `FileMoon.ts` lists 17 rotating domains, `DoodStream.ts` is one regex over 15 brand variants.

**The vendoring seam is one file.** `stremio-addon-sdk` appears only in `devDependencies` as `@types/` — types-only, no runtime SDK. Extractors return a neutral `UrlResult`, never a Stremio `Stream`; `StreamResolver` is the sole adapter.

> **Delete `StreamResolver`, keep `ExtractorRegistry` + `createExtractors` + `Fetcher`, and you have a library.** Map `UrlResult` onto our `ResolvedStream` (§7.1) instead.

Practical notes:
- `"private": true` — **copy files, don't `npm i`**. CJS, Node ^22||^24.
- Axios is **injected**, not constructed — supply our own instance.
- `src/utils/index.ts` is a barrel that transitively pulls in `sqlite3`. Trim it.
- **Vendor the per-extractor fixtures and snapshot tests.** They are what make host breakage detectable.
- Runtime deps actually needed: axios, cheerio, unpacker, rot13-cipher, bytes, tough-cookie, async-mutex, cacheable, winston.

**Two costs to accept consciously:**

1. **9 of 21 upstream hosts hard-require MediaFlow Proxy** — the README lists 7, the code gates 9 (DoodStream and Uqload also require it). Either run MediaFlow Proxy, or lose those hosts. Budget for this.
2. `Fetcher.ts:200` sets `rejectUnauthorized: false` on **every non-proxied request**, disabling TLS verification globally. Do not inherit it; scope per-host or drop it (§12).

Their CHANGELOG is **200 KB**. That is the honest churn rate of hardcoded rotating-domain tables — which is exactly why Arachnea's declared `parameters:` pattern (B.4) is the better long-run shape, and webstreamr is the stopgap that buys coverage now.

---

## Appendix D — Stremio addon protocol (for Open Decision 3)

Only needed if the breadth tier is adopted. Included so the decision is executable without re-research. Design against `Stremio/stremio-addon-sdk` `docs/` plus `Stremio/stremio-core` `src/types/resource/stream.rs` — **not** the npm package, which was last published 2022-10-30 while the docs and core keep moving.

**Endpoints** (client calls five):
```
GET /manifest.json
GET /catalog/{type}/{id}.json          GET /catalog/{type}/{id}/{extraArgs}.json
GET /meta/{type}/{id}.json
GET /stream/{type}/{videoId}.json      e.g. /stream/series/tt0898266:9:17.json
GET /subtitles/{type}/{id}/{extraArgs}.json
```

**`extra` encoding is the easiest thing to get wrong:** it is a querystring *inside the path segment*, with a literal `&` between pairs and `.json` appended — `…/catalog/movie/top/genre=Action&skip=100.json`. An `&` inside a *value* must be `%26`. The SDK parses it from the raw URL specifically to avoid double-decoding. `skip` pages by 100; fewer than 100 results means end-of-catalog.

**Manifest gotchas:**
- `resources` may be **strings or objects** `{name, types, idPrefixes}`. Torrentio uses the object form and leaves top-level `idPrefixes: null` — a client reading only `manifest.idPrefixes` concludes Torrentio accepts nothing.
- `types` is an **open string** in practice. Docs say `movie|series|channel|tv`; production uses `anime`, `events`, `anime.movie`, `collection`, `person`.
- **Hard 8 KB manifest limit**, enforced by the SDK builder.
- `behaviorHints.configurationRequired: true` is the "unusable until configured" signal.
- `config[]` is the protocol's **only machine-readable config schema** — if an addon declares it, render a native controller UI instead of a web wizard. Most large addons don't.

**The stream object is an untagged union discriminated purely by which field is present**, in this declaration order: `url` → `ytId` → `rarUrls` → `zipUrls` → `7zipUrls` → `tgzUrls` → `tarUrls` → `nzbUrl` → `infoHash` → `playerFrameUrl` → `externalUrl`/`androidTvUrl`/`tizenUrl`/`webosUrl`. Parse in that order.

- `url` → the only case we can hand straight to the player.
- `infoHash` (+ `fileIdx`) → **requires a torrent engine.** Must be exactly 40 hex chars; nothing else deserialises. If `fileIdx` is absent, pick the largest file.
- `externalUrl`, `ytId`, archive/usenet forms → reject for v1.
- `description` and `title` are **the same field** (`title` deprecated, kept as an alias).

**★ Header passing — the mechanism our native player needs.** `behaviorHints.proxyHeaders.request`, a plain string map, and it **must** be accompanied by `notWebReady: true`.

> **Apply those headers directly to the player** (e.g. mpv `--http-header-fields`). Do **not** replicate Stremio's behaviour of rewriting the URL through a local `/proxy` endpoint — that exists only because Stremio ships a streaming server. With no such server, core silently falls through to the bare URL, so a Referer-locked m3u8 breaks unless we apply the headers ourselves. Expect addons to under-populate this (webstreamr sets it on 6 of 21 extractors); keep our own per-host header table.

**ID space: only `tt` is specified; everything else is convention, with no registry.** `tt1234567` for movies, `tt1234567:S:E` for episodes. **Map TMDB → IMDb before requesting streams** — we already have `fetchImdbId` (Appendix A), or TMDB `/external_ids`, or the TMDB addon's meta response which returns `imdb_id` without a key. Anime needs `kitsu:` via Anime Kitsu. Build a small cached id-translation layer.

**Operational:** no authentication exists — per-user tokens are embedded in the URL path, so **manifest URLs are secrets** (§12). No specified rate limit; respect the `cacheMaxAge` / `staleRevalidate` / `staleError` the handler returns. CORS is mandatory server-side and irrelevant to a native client.

**Ecosystem facts that affect the decision:** of ~600 listed addons, 361 advertise a `stream` resource, and the category split is **http-streams 188 > torrents 89 > live-tv 85 > debrid 80**. Torrentio, Comet and MediaFusion — the three largest resolvers — all have a verified **non-debrid** path, and on Comet and MediaFusion non-debrid is the code-level default. Debrid is a quality upgrade, not a hard gate; the hard gates are thin wrappers like Jackettio (which is also ~2 years stale).

> **Supply-chain warning:** the archived `stremio-addons-list` README documents real malicious-addon abuse that forced a moderation system. **Never auto-ingest a community addon list.** Curate an allowlist with 2-3 defaults and failover.
