# Phase 1.5 — UX audit and refinement (branch `phase-1.5`, off main d8b4fd4)

The spec is design doc §17. Manual checks are in `notes/manual-test-checklist.md`.

## Status (2026-12-26). Nothing is committed yet; the working tree has everything.

### WP1: quick-actions menu. Mostly done.
- **Model:** `src/utils/titleActions.js` (pure, tested) builds the groups for each surface.
- **UI:**
  - `QuickActionsMenu` is the generic menu. It's a full-screen `.qa-overlay` so pad navigation stays inside, and its ✕ has `data-gamepad-close` for B.
  - `QuickActionsHost` is mounted once in App and runs the actions.
  - `PlaylistPicker` is shared with AddToListButton.
- **Triggers** (`components/quickActions/triggers.js`):
  - Title elements carry `data-qa` = JSON {item, surface, extra} via `qaProps()`, so surfaces need no callbacks and memoised cards stay cheap.
  - Document listeners handle contextmenu, Shift+F10 / the ContextMenu key, and touch/pen long-press.
  - Gamepad View (BTN.BACK) → `openForFocused`. Y and Start → search (Start becomes the profile menu in WP3).
- **Surfaces wired:** hero, carousels (the slot gets a `data-qa` string so memo holds), grid rows, Continue Watching, search pop-up, Library (continue / watchLater / history rows), playlist page, Downloads cards. MediaCard's private mark-watched menu is gone.
- **Actions run in place where possible:** the trailer opens a TrailerModal over the page. Play, Start Over, Download and Details navigate with an intent (`utils/intent.js`, taken once per route params object via a WeakSet).
- **Delete download** goes through a window event (`lunchbox:delete-download`) to DownloadsPage's existing handler, which still uses native `confirm()`; WP8 replaces that.
- **"Remove from Continue Watching":**
  - `watch_state.dismissed_at` (migration 3); merges as max.
  - Repo op `dismissFromContinue(profileId, keys, undo)`.
  - App hides rows where dismissed_at > last_played.
  - The undo toast: `showToast(msg, {label, run})`.
- **Remote records** from older devices lack the newer NOT NULL columns. `ENTITIES.watch_state.defaults` fills them in applyRecord; this was a latent bug for completed_at/positions too.
- The TV page's episode/season menus are on QuickActionsMenu (the old local ContextMenu is gone). Movie collection cards use the menu via MediaCard.

### WP2: smart primary action. Done (movie page, hero, TV page).
- `src/utils/primaryAction.js` (pure, tested) provides movieAction / seriesAction / actionLabel.
- **Movie page:**
  - Primary · Watch Later · Trailer · Download · More ▾.
  - The page Back button and the mark-progress % buttons are gone.
  - There's a Close player button.
  - Download works without pressing Play: it starts the stream, and the dialog opens once the m3u8 is captured. That's the only way to get a stream URL today.
- **Continue Watching tiles** navigate with the play intent.
- **TV page:**
  - Primary (seriesAction over the details, or Restricted / Unreleased) · Watch Later · Trailer · Download / In Downloads · More ▾ (Cast, Add to playlist, show watched/unwatched, Start over).
  - Back button, `onBack` prop and the % row are gone; Close player sits in the player header; the player won't render while restricted.
  - `pendingPlay {season, episode, download}` drives intents and the primary button: it resolves the episode (seriesAction when season is null), selects the season, waits for its episodes, then plays. `pendingDownload` opens the dialog once the m3u8 is captured.
  - Scenario: `tools/scenarios/tv-intents.mjs` (11 ✓); rewatch step 4 now goes through More ▾.

### WP3: top bar, profile menu and clock. Done.
- **Top bar** (`src/components/topbar/TopBar.jsx`): sticky at the top of `.main` (`--topbar: 56px`). It holds the search launcher, `Clock` and the avatar.
  - The search box is a button: a click opens the pop-up; a printable key opens it seeded with that key (`SearchModal initialQuery`).
  - Sticky things inside pages (settings header, API banner) now stick at `var(--topbar)`.
- **Profile menu** (`ProfileMenu.jsx`) is built on QuickActionsMenu (items can now carry an `icon`). It opens from the avatar or pad Start; Y stays search.
  - Other profiles switch via the new `sessionStore.switchTo(id)`. A PIN-protected one shows a PinPad overlay first.
  - Manage profiles calls `switchProfile({ manage: true })`, and the picker opens on `pickerMode`.
  - Quit goes through the new generic `ConfirmModal` (focus on Cancel; Esc cancels). WP8 can reuse it to replace native `confirm()`.
- **Rail** (`Sidebar.jsx`) now holds only Back · Home · Library · Downloads. Labels go through `t()` and show when the rail widens on hover or focus-within.
  - I kept Back because the details pages no longer have their own Back buttons.
  - The poster column, its drag-reorder and its Remove menu are gone.
- **Watch Later on Home:** a basic `watchLater` row (`data-row="watchLater"`). `mergeNewRows` slots new row ids in after their default predecessor in saved layouts. WP5 adds the hint card and See all.
- **Clock:** `src/utils/clock.js` (tested). The profile keys are `clockShow`, `clockTimeZone` ("auto" or IANA) and `clockFormat` ("12"/"24"; the default comes from the locale's hour cycle).
  - The settings UI is `ClockSection` in profile settings → Home. It writes instantly and fires `lunchbox:clock-settings-changed`.
  - WP4 will move it under Appearance → Clock.
- **Scenarios:**
  - New: `tools/scenarios/topbar.mjs` (23 ✓).
  - `_lib.mjs` gains `openWatchLater`, `profileMenu`, `toPicker` and `WL_CARDS`, and the older scenarios use them now.
- **Follow-ups:**
  - Watch Later manual reorder has no UI (WP7 Library tabs).
  - SettingsSelect options are mouse-only divs (WP4).
  - The Start button is only verified by hand.

### WP4: settings by task. Done.
- **Layout:** `SettingsPage` is now head (title · scope switch · search) + category rail + panes. The long page, its "Jump to section" menu and the old find-in-page bar are gone.
  - `src/utils/settingsView.js` (tested) holds CATEGORIES per scope, `catsFor`, `firstCat` and `resolveView`. Deep links are route params `{ scope: "profile" | "all", category }`, and the legacy `section` names still map (e.g. `subtitles` → all/subtitles).
  - Every pane stays mounted and inactive ones are `hidden`, so search can look inside them and section state survives switching.
- **Scopes:** ProfileSettingsGroup and GeneralSettingsGroup keep their PIN rules. The general group asks for the adult PIN as soon as All profiles is opened while kids exist, and shows the household banner. The profile header shrank to a one-line note.
- **Deviation from the §17.5 table:** theme, accent, text size, compact and animations are device keys, so they sit under **All profiles → Appearance**; only the Clock is under This profile → Appearance. The spec also says no key changes scope.
- **Controller toggle** split out into `ControllerSection` (All profiles → Controller & input), because AppearanceSection's single save would otherwise clobber it.
- **Autosave:** `src/utils/useAutosave.js` (step logic tested) and `notifySaved()` → the `SavedToast`. Every Save button is gone, Save Layout included.
  - Sections that load asynchronously (scheduled backup, provider keys) pass `skip` until they've loaded.
- **Downloads & storage** now embeds `<DownloadsSetup autosave />`, so the downloader can be installed, located or changed from Settings (the gap noted earlier). The old folder field is removed.
- **SettingsSelect** options are real buttons now, so a pad or keyboard can pick them.
- **LB/RB** (gamepad) and Ctrl+Tab step categories via `TAB_STEP_EVENT` (`src/utils/tabStep.js`). Seasons and Library tabs can listen later.
- **Search** walks pane text (hidden panes too) and groups hits by the nearest `.settings-section-title`. Category names always match. Settings in a locked view aren't searchable until it's unlocked.
- **Scenarios:** `guard.mjs` rewritten for the new layout, with search and autosave checks. `topbar.mjs` goes through Appearance.

## WP5 — Home
- **Spotlight** (`pickSpotlight` in `src/utils/homeRows.js`): in progress → new episode → Watch Later → trending, with a reason line. Details (runtime, seasons, cert) come from one tmdbFetch per spotlight.
- **Feeds** live in `src/utils/useHomeFeeds.js` (`FEED_ROWS`, an `only` param), so the WP6 row page reuses them. `usePagedFeed` exposes `retry` for the row error cards.
- **New Episodes row** replaces the floating pill. App's episode check now covers saved + history shows and always runs (notifications stay behind the pref). The cache stores `lastEp`; old cache entries without it are re-fetched once.
- **HOME_ROWS** gained `newEpisodes`; saved layouts get it via `mergeNewRows`.
- **No token / offline:** an explained card (+ Add token) and only the local rows.
- **See all** navigates to `row` (built in WP6).
- Scenario: `home.mjs` (16 checks).

## WP6 — Search pop-up, row pages, full search page
- **Row model** moved out of HomePage into `src/utils/useHomeRows.js`; Home and `RowPage` both use it, so tiles/captions/quick actions match. `only: id` starts just that row's feed.
- **Local rows** (Continue Watching, New Episodes, Watch Later) went back to plain card grids. WP5 had put them in carousels, which repeat a short list to fill the slots.
- **Routes:** `row {id}` (RowPage, endless via an IntersectionObserver sentinel) and `search {q}` (SearchPage). The rail highlights Home on a row page.
- **Pop-up:** Rows group (`matchRows` + localized names) above Titles; More results / Enter → `search`. Fetch failures show an error + Retry. Query is saved as `searchLastQuery` (profile key) and reselected on open.
- **Search page:** tabs via the new `useTabStep` (`src/utils/tabStep.js`; LB/RB + Ctrl+Tab); sources from `src/utils/searchSources.js` (search / discover by genre / a person's movie+tv credits). Tab, genre and person survive Back via a module-level `lastView` (the router has no replaceParams).
- **WP8 item done early:** Ctrl/⌘+Z is ignored in inputs, textareas and contenteditable.
- **Scenarios:** `search.mjs` (21 checks). `paging.mjs` now matches a row by the title's first text node (See all sits in the header) and uses "Because you watched The Matrix"; `home.mjs` reads card captions.

## WP7 — Library tabs
- `LibraryPage` rewritten around `src/utils/libraryView.js` (tabs, per-tab sorts, filters, pure `applyView`, tested). The tab is stored as `libraryTab` and the view as `libraryView`; both are profile keys. The Watch Later sort reuses `librarySort`, so it stays in sync with Settings and with every surface App sorts.
- **Undo everywhere it removes:**
  - New repo op `restoreToHistory`.
  - Store `restoreHistory`, `playlistKeys`, and `restoreToPlaylist` (re-add, then restore the old order).
  - App's Watch Later toggle, quick actions (history, playlist) and the Library/Playlist pages all toast with Undo.
  - Pages without a `showToast` prop use `src/utils/toast.js` (`TOAST_EVENT`).
- **Reorder idiom:** `ReorderButtons` plus `src/utils/useDragReorder.js` (HTML5 drag), in a Reorder mode, for Watch Later (only when sorted "Your order" with filter All) and the playlist page. The playlist page's old ◀ ✕ ▶ buttons are gone.
- **Playlist delete:** no more inline confirm. It deletes at once with Undo, which recreates the playlist (new id) with the same titles in order.
- **Downloaded tab:** completed downloads; picking one goes to the Downloads page, highlighted.
- **Scenarios:** `library.mjs` (23 checks). `profiles`/`reinstall` open the Playlists tab via `libraryTab()` in `_lib.mjs`.

## WP8 — Consistency sweep
- **Native `confirm()` is gone.** `useConfirm()` (in `ConfirmModal.jsx`) is a promise-style confirm, used for download delete and subtitle delete. `journeys.mjs` scans `src/` to keep it gone.
- **Modals:** `src/utils/useModalBehavior.js` is a stack-aware Esc handler in the capture phase. Only the top modal closes, and focus returns to the opener when nothing else took it. It's used by Search, Shortcuts, Trailer, Cast, Download, Subtitle downloader, Update, BlockedStats, WyzieKey, CloseConfirm and ConfirmModal. The QuickActionsMenu, ProfileMenu and AvatarPicker keep their own handling (submenus).
- **Back pops:** router `goTo(name)` pops back to a top-level page that's already in the stack, else pushes. The rail and logo use it. Ctrl/⌘+Z ignores text fields (done in WP6).
- **Onboarding:** `src/utils/onboarding.js` (in-memory) numbers the first-run screens: Step 1 profile, Step 2 TMDB token, Step 3 downloads (only when needed, so N is 2 or 3).
  - **Deviation from the spec:** it says "Step 2 of 2". The downloads step the user asked for makes it "of 3" when shown.
  - SetupScreen now uses the existing `setup.*` locale keys. `looksLikeToken` (`src/utils/tokenFormat.js`) catches the short API key before any network call.
- **Visible failures:** `DetailsError` with Retry on Movie/TV pages. Movie gets a loading spinner; TV had one. Search and Home were done in WP5/WP6.
- **Undo:** all removals (see WP7), plus the Add-to-playlist picker.
- **Scenarios:** `consistency.mjs` (14 checks) and `journeys.mjs`, the §17.4 gate. Every journey is within budget: resume 1/2, next episode 1/1, Watch Later from a tile 2/2, row by name 2/2, open Settings 2, setting by category 1/2, by search 2/2, switch profile 2/2, undo 1/1.

## Follow-ups (user requests 2026-12-26)
- **Marking watched adds to History.**
  - Store `markWatched` / `markManyWatched(keys, item)` and repo `setCompleted(..., { history })` set `in_history` and `last_played`, unless history is off.
  - An already-watched title that isn't in history is added too.
  - Callers now pass the title (details page `selected`, download, quick-actions item, TVPage `item`), so the row has a name and poster.
  - Tests are in `library.test.js`; `library.mjs` step 4b.
- **Recommendations are tailored to the whole watch record** (`src/utils/recommendations.js`).
  - `tasteWeight` is the single weighting function §8.4 asks for: completion (finished, episodes finished, partial progress) × recency (45-day half-life) × rewatch bonus, × 0.3 if abandoned and removed from Continue Watching.
  - The top 5 titles seed the row. Each source carries its weight, and `PagedFeed` takes a `merge` option. `weightedMerge` scores every suggestion by its seeds' weights and its rank, summed, so titles several seeds suggest rise.
  - **Dislikes:** ratings plug in via `recommendationInputs(watch, { ratings })`, following §16.2: liked 1, neutral 0.3, disliked 0. A disliked title is never a seed and is never suggested; it doesn't penalise similar titles. A liked but unwatched title can seed (cold start). Nothing passes ratings yet, because the rating feature isn't built.
  - **Not done:** the §8.4 genre/keyword vector. Seeding is still per title.
- **Renamed:** the row is always "Recommended" (Home, row page, Settings label, spotlight reason). "Because you watched X" and its `because` spotlight kind are gone. This departs from §17.6 / §8.4, which name the row after a dominant seed. Search still accepts "because" as an alias.

## Second batch of requests (2026-12-26)
- **Custom accent colour.** Settings → Appearance → Accent has a **Custom** swatch.
  - It opens `ColorPicker`: an HSL grid (12 hues × 5 lightnesses, plus a grey row) and a hex field.
  - The accent setting stores a preset id or `#rrggbb`. `resolveAccent()` in `utils/appearance.js` turns either into the colour plus its hover/dim shades, and the player reads it the same way.
  - The custom theme editor's hex readouts are now `HexInput` fields.
- **Subtitle keys in first-run setup** (`SubtitlesSetupScreen`).
  - It comes after the downloads step, only when the SubDL and Wyzie keys aren't both stored. It has **Set up later** (asked once; `subtitlesSetupSeen`).
  - The Wyzie key is validated on save. Keys go to secure storage, the same as Settings.
  - The driver skips this step unless the scenario exports `subtitlesSetup = true` (`consistency.mjs` does).
  - The TMDB token remains step 2. No other API tokens exist today.
- **"Watchlist" → "Watch Later"** in every user-visible string, and in the repo's playlist name. The ✓ after "Watch Later" is gone everywhere; the filled bookmark is the indicator.
- **Liked.** Every profile has a system playlist `liked_<profileId>` (kind `liked`).
  - It's created with the profile and on snapshot for existing profiles. The deterministic id lets sync and backup merge it like Watch Later.
  - It can't be renamed or deleted. The playlist pickers leave it out, because it has its own toggle.
  - Ways to toggle it:
    - the details-page 👍 (`LikeButton`, outline ↔ filled);
    - quick actions **Add to / Remove from Liked** (with Undo);
    - store `toggleLike` / `isLiked`.
  - **Combined with the planned like/dislike (§16.2):** `utils/ratings.js` makes Liked membership *the* "liked" rating.
    - `ratingsFor(likedItems, stored)` feeds `recommendationInputs` today, so liked titles seed Recommended and are never suggested back.
    - When neutral/disliked land (their own table), liking removes the other rating and disliking removes the title from Liked, so the two can't disagree.
    - Ratings are per title; TV is per series.
  - Scenario: `liked.mjs`.
- **Search filters and sorting.** The full search page's tabs are now types: **All · Movies · TV · Anime · People**. There are **Sort** chips (Best match / Popular / Top rated / Newest / Oldest / A–Z). The model is `utils/searchSources.js` (tested).
  - **What TMDB supports.**
    - `/search/{movie,tv,person,multi}` take a text query plus only `year` / `primary_release_year` / `first_air_date_year`, `language`, `region` and `include_adult`. They return relevance order: no genre filter and no sort.
    - `/discover/{movie,tv}` takes no text query, but filters on:
      - genres (AND with `,`, OR with `|`) and keywords;
      - original language and origin country;
      - release / air date ranges;
      - vote average and count;
      - runtime;
      - certification;
      - watch providers and monetization (with `watch_region`);
      - companies and networks.
      - It sorts by popularity, vote average or count, release / air date, revenue and title.
  - **So:**
    - With a query, the type tab picks the search endpoints. All = movie + TV interleaved. Anime is filtered client-side (`isAnimeContent`: Animation + Japanese).
    - Sorting reorders the loaded results without refetching. Top rated sinks titles with under 20 votes, and undated titles go last.
    - With no query (genre browse), filters and sort go to `/discover`. Anime adds `with_genres=16` and `with_original_language=ja`. Top rated, Oldest and A–Z set a vote-count floor to keep out junk, and Newest stops at today.
    - All/Anime genre chips merge the movie and TV genre lists by name. A genre that exists for only one type browses only that type.
  - **Could add later, on the same model:**
    - a year field, which works with a query too (search's year params);
    - with no query: "available on my services" (providers, needs a region), original language, min rating, runtime and certification. These are discover-only.
    - Any filter beyond year turns a query into a client-side filter over search results, which thins out pages.
  - **Our backend:** the local library DB has no search of its own. TMDB is the only catalogue source; the streaming sources take TMDB ids and don't search. Searching your own library (History, Watch Later, playlists) would be local and could support every filter. It isn't built.

## Third batch (2026-12-26)
- **Top-bar title.** `TopBar` starts with `.topbar-title` (`brand.name`), just past the rail and centred with the search box, in `--font-display` (Bebas Neue, as on details titles). It's decorative: not focusable, `aria-hidden`, and the app name is already the window title. `topbar.mjs` checks the order and the alignment.
- **Details description.** `ExpandableText` clamps the movie/series overview to 4 lines with More / Less. The button shows only when the text is actually clipped (measured with a ResizeObserver), and a new title starts collapsed. The overview wasn't clamped before, so a long one (often AniList's) pushed the action row down.
- **Library icon.** The rail uses a new `LibraryIcon` (books on a shelf). `HistoryIcon` stays for history itself.

## Recommended follows history (user request 2026-12-26)
- **Bugs fixed:**
  - Marking a title unwatched left a history row at 0% progress. It still counted as a faint "started" signal, so the title kept seeding.
  - A title removed from history still counted if it was marked watched.
  - When the last seed went, the feed switched off but kept its old items, so the row never disappeared.
  - The feed only restarted when the *size* of the exclude set changed.
- **Rule now** (`tasteWeight`): a row counts only while `in_history` and (`completed` or `progress > 0`). `recommendationInputs` returns no seeds unless at least one watched history title exists, so likes alone don't start the row. Liked-but-unwatched titles still seed next to watched ones.
  - Exclude = titles in history or marked watched, plus rated ones. A title removed from history and never finished can be suggested again.
- `usePagedFeed` empties itself when disabled. Recommended restarts only when its seeds change; newly excluded titles are filtered out of the shown items without a refetch.
- **Consequence:** with watch history turned off nothing is ever `in_history`, so there's no Recommended row. That's consistent with "built on history"; it's flagged to the user.
- Scenario `recommended.mjs`: none → watched → unwatched → watched → removed, the last surviving a restart. `paging.mjs`'s seed is now marked watched.
- The 👍 moved to between Play and Watch Later on both details pages.

## Rail Settings + Power (user request 2026-12-27)
- **Settings** (gear, `goTo("settings")`) sits right under Downloads (user follow-up). **Power** (`data-rail="power"`) is alone at the bottom in `.sidebar-end` and opens `PowerMenu`. That's a centred `.qa-overlay` dialog with Exit LunchBox TV / Sleep / Restart / Shut down. Each choice goes to a `ConfirmModal`; Cancel returns to the menu.
- Exit uses the existing `quitApp`, so the active-downloads close prompt still applies.
- The system actions go through the new `src/ipc/power.js` (IPC `system-power`, preload `systemPower`). `powerCommand()` is a fixed table; anything else is refused. It is unit-tested.
  - **macOS:** `pmset sleepnow`; `osascript … System Events to restart|shut down` (needs the one-time automation permission).
  - **Windows:** `rundll32 powrprof.dll,SetSuspendState 0,1,0` (hibernates instead if hibernation is on); `shutdown /r|/s /t 0`.
  - **Linux:** `systemctl suspend|reboot|poweroff`.
- `LUNCHBOX_POWER_DRY_RUN=1` (always set by `tools/drive.mjs`) runs nothing and shows a "Test mode" toast. Scenario: `power.mjs`. Only the dry run is verified; real sleep/restart/shut down are on the manual checklist for each OS.
- No PIN for Power on kid profiles (user decision 2026-12-27).
- The rail's Back is always rendered (`data-rail="back"`), and `disabled` + greyed when `!canGoBack`. Gamepad navigation skips disabled buttons.
- Settings → Home & library: an ⓘ note under Record watch history says Recommended is built on it. The "history disabled" warning now names Recommended too.

## Search page rework: composable filters (user request 2026-12-27)
- **Problems found:** query / genre / person were three separate modes. A person's credits ignored the type tab and genres. Nothing showed until you typed or picked a genre, so a type couldn't be sorted on its own.
- **Architecture** (`src/utils/searchFilters.js`, replacing `searchSources.js`):
  - **One state:** `{ query, type, filters: { id: value }, sort }`.
  - **`FILTERS` registry.** Each entry has `id`, `kind`, `active(v)`, `discover(v, type)` (query params; `false` means no title of this type can match, so that type's source is dropped), optional `search(v, type)`, and `match(item, v, ctx)` for our side.
  - **`SORTS` registry.** Each entry has `discover(type, now)` and `compare(a, b)`.
  - **`planSearch(state)`** chooses the source:
    - person → their `/person/{id}/{type}_credits`: one complete list per type, cast and crew, deduped. Everything else is applied on our side, including text matched against titles.
    - text → `/search/{type}` (plus the year param for a single year), with the other filters on our side.
    - otherwise → `/discover/{type}`, with filters and sort on the server. So no filters still gives a popular grid.
  - Anime = `with_genres=16` + `with_original_language=ja` on discover, and `isAnimeContent` otherwise.
  - `mergeParams` joins genre lists (AND) and keeps the strictest `vote_count.gte`.
  - Filters discover already applied aren't re-checked on our side. Its date filter uses the *primary* release date, which can differ from `release_date` in the results.
  - Our-side filters and sorting run over the loaded items in the page, so changing them never refetches. Paging keeps going until enough match, then stops after 200 unmatched results.
  - **Adding a filter** = a registry entry (plus an editor in `FilterBar` for a new `kind`, and strings). **Adding a sort** = a `SORTS` entry.
- **Filters now:** person, genres (multi, AND; movie and TV ids merged by name, with aliases Action/Adventure → 10759, Sci-Fi/Fantasy → 10765, War → 10768), year range (decades or From/To), minimum rating, original language, hide watched (library only).
- **UI:** `src/components/search/FilterBar.jsx`.
  - A button per filter opens a small pop-over (`.qa-overlay`, `useModalBehavior`).
  - Active filters show as pills (× removes one), with Clear all, and Sort ▾ on the right.
  - Picking a person on People sets the person filter and goes to All. People with no query shows `/person/popular`.
- **Researched, not added yet** (all discover-only, so they'd also run on our side for text and person searches, where possible):
  - **Streaming on my services:** `with_watch_providers` + `watch_region`, with `/watch/providers/{type}` for the list. Our side can't check it without a per-title lookup.
  - **Runtime** (`with_runtime.gte/lte`): search results carry no runtime, so it would be browse-only.
  - **Certification / age rating** (`certification_country` + `certification.lte`): the app's age-limit logic could reuse it.
  - **Keywords** (`with_keywords`, via `/search/keyword`), e.g. "time travel".
  - **Origin country**, **studio / network** (`with_companies`, TV `with_networks`), and TV status (`with_status`: returning / ended).
  - **Sorts:** most voted (`vote_count.desc`) and revenue (movies).
- Scenario `search.mjs` (37 checks) covers:
  - only TV with an actor;
  - actor AND genre across movies and TV;
  - credits sorted Newest;
  - removing the person keeps the genre and sort (browsing on the server for both types);
  - an unfiltered popular grid;
  - Movies → Top rated with no filter;
  - decade + rating + language + hide watched as pills, in one discover request;
  - Clear all.
- Unit tests: `searchFilters.test.js` (35).

## Downloads setup step (user request 2026-12-26)
- **User decisions:** auto-install the downloader (with "Locate existing" as a fallback); the step is skippable, with a reminder.
- **Order:** first run is profile → TMDB token → **Set up downloads** (`DownloadsSetupScreen`).
  - It's shown once per device (`downloadsSetupSeen`). It's skipped silently where downloads already work.
  - It shows again after Reset app.
- **`src/ipc/downloaderInstall.js`:**
  - Pinned to `truelockmc/vid-dl-cli-only` **v.2.3.3**, with SHA-256 hashes pinned in code from the release's asset digests (2026-10-20).
  - Fetches through `net.fetch`; the final host must be in updateVerify's RELEASE_REDIRECT_HOSTS.
  - Verifies the hash, extracts with our own `src/ipc/unzip.js` (symlinks, exec bits, zip-slip and symlink guards, no zip64), and runs `--help` to prove it starts.
  - Installs to `<userData>/downloader/<tag>/`. The renderer only gets the folder, which then goes through the existing `check-downloader` token flow.
  - **Updating the downloader** means bumping RELEASE (tag + 4 hashes) in that file.
- **Inside the download dialog:** `DownloadsSetup` replaces the old manual instructions and the "no folder" screen whenever downloads aren't ready.
- **Testing:**
  - CDP scenario `downloads-setup.mjs` does a real install into the throwaway profile.
  - The driver auto-clicks "Set up later" on the first-run step unless a scenario exports `downloadsSetup = true`.
  - Verified on macOS arm64 only. Windows, Linux and macOS x64 are unverified: the hashes come from the release API, but nothing has been run there. They're on the manual checklist.
- **Not done:** Settings → Downloads doesn't offer Install yet. It still has the old folder pickers; the dialog's setup covers it for now.

## Generated profile pictures (user requests 2026-12-26)
- With no photo, `Avatar` draws a **DiceBear** picture, rendered locally by `@dicebear/core` 11.2.1 from `@dicebear/styles` 11.2.1 definitions.
  - Both are pinned exact and the definitions load as lazy chunks, so it works offline from a fresh install.
  - No name is sent to api.dicebear.com. The user noted the HTTP API works too, but local was preferred for offline installs.
  - `animation: false` is always passed (user request).
- The styles are in `src/utils/avatarStyles.js`, in picker order: **Shape Face (default)**, Bottts, Thumbs, Pixelbot, Voxel Bot, Sprouts.
  - All are CC0 1.0 except Bottts, which is "free for personal and commercial use" (Pablo Stanley; no formal license text). Credit it in the About screen anyway.
  - boring-avatars was tried first and then removed at the user's request.
- **Choose picture** opens `AvatarPicker`, a labelled 3-column grid. Each style previews the current seed; there's also a Custom photo tile (the old file dialog).
  - It's a `.qa-overlay` scope for pad navigation, with Esc/B/✕ to close.
  - The editor's Remove button is gone: picking a style replaces a photo.
- **Profile columns:**
  - `avatar_style` (migration 5; NULL = default).
  - `avatar_seed` (migration 4): "Keep this generated picture" locks the seed so renaming doesn't change the picture.
  - Both sync and back up with the profile row. Older records read as null.
- The DiceBear core/styles code is MIT; the styles are CC0 except Bottts.
- Scenario: `avatar-generated.mjs` (16 checks).
