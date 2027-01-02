# UX audit (Phase 1.5): inventory, benchmarks, gaps

Audited 2026-12-26 on `phase-1` @ 14fe687. The main context is a controller on a TV;
mouse and keyboard on a desktop come second. The visual design language is out of scope:
we borrow presentation patterns and features, not styling.

Sources:
- **Inventory:** a code read of every screen (file:line references below), plus a
  screenshot crawl of the running app with fake TMDB data
  (`tools/scenarios/ux-crawl.mjs` → `tools/out/ux/*.png`).
- **Benchmarks:** research on Steam Big Picture (2022+ / Deck UI) and Netflix
  (the TV app, incl. the 2025 redesign and 2026 tests). Links are in §3. Items the
  research couldn't verify are marked *(unverified)*.
- **User-reported pain:**
  1. No secondary/quick actions on Home titles.
  2. Settings isn't grouped in a way that's easy to navigate.
  3. The profile control sits bottom-left instead of an avatar at top-right.

---

## 1. Inventory: what the user sees and can do

### Boot and onboarding
- **Sequence:** profile load (blank screen, no spinner, `Root.jsx:41`) → no profiles:
  "Create your profile" (FirstRunSetup) → TMDB token screen (`SetupScreen.jsx`) → Home.
- **Two disconnected setup screens.** The token screen has its own branding and its
  copy is hard-coded English. It asks for a developer credential (a JWT) and
  explains the TMDB site's menus.
- **Skip leaves Home blank.** Home shows nothing and says nothing about why; the
  only way back is Settings → token (`App.jsx:534-552`).

### Global chrome (`Sidebar.jsx:107-262`)
- **Layout:** an icon-only left rail.
  - Top: logo, Back (only when there's history), Search, Home, Library & History,
    Downloads (badge).
  - Middle: a scrolling column of watchlist posters.
  - Bottom: profile avatar (one click → full-screen picker, no menu), Help, Settings,
    a red Quit.
- **Labels exist only as hover tooltips,** all hard-coded English.
- **Watchlist posters:**
  - Hover shows the title.
  - Drag reorders. This is the only place the watchlist can be reordered.
  - Right-click shows "Remove" with no undo.
- **Keyboard:** Ctrl/⌘+F search, ? shortcuts, Ctrl+Z back. Ctrl+Z is captured even
  inside text fields (`App.jsx:710`).
- **Gamepad:** D-pad moves focus, A selects, B goes back, Start opens search.
  X, Y, LB, RB, View and the triggers are unused (`useGamepadNav.js:15-50`).
- **Back buttons push Home instead of popping** (`App.jsx:970,993`), so the history
  stack grows and sidebar-Back returns to the page you left.
- **Floating UI:** update banner, 2.5 s toasts, a "new episodes" pill (bottom-left),
  and token/offline banners.

### Home (`HomePage.jsx`)
- **Hero:** always trending movie #1. "Watch Now" and "More Info" do the
  **same thing** (open details, `:233-243`).
- **Rows** (order set in Settings): Continue Watching (always a plain grid, even in
  carousel mode), Recommended, Trending Movies, Trending Series, Top Rated.
- **Carousel:**
  - 5 visible, a big centre slot.
  - Click a side slot → it moves to the centre. Click the centre → details.
  - Auto-advances every 4.5 s.
  - **No right-click and no keyboard handling.**
- **Grid card:** click → details. Right-click → Mark watched/unwatched only, and not
  on series cards (`MediaCard.jsx:49-58,88`).
- **Continue Watching click opens details; it doesn't resume.**
- **No Watch Later row on Home.** The watchlist lives in the sidebar poster column.
- **Errors:** fetch errors are swallowed, so the page is blank (`App.jsx:550`). The
  only loading state is a single spinner.
- **Layout and view-mode changes only apply after remounting** (`:40-44`).

### Search (`SearchModal.jsx`)
- A modal text list, capped at **12 results**, people filtered out, 380 ms debounce.
- Recent searches can be removed or cleared.
- API errors read as "No results" (`:51`).
- No arrow-key navigation, no Movies/TV/People filter, no "see all", no genre browsing
  anywhere in the app.

### Movie details (`MoviePage.jsx`)
- **Hero:** poster, type, title, meta, rating pill, overview, progress bar.
- **One action row of up to 9 equal-weight buttons:** Play/Resume/Restart, Start over,
  Trailer, Cast, Save/Saved, Add to list ▾, Mark Watched, "Not Started" (an unclear
  label: it resets progress), Back.
- **The player opens inline below the hero,** with "mark progress 25/50/75/100 %"
  buttons that duplicate the automatic tracking.
- **Download is only reachable from the player overlay** after you start playing.
- No "More like this" row; cast isn't clickable.
- "Save" (watchlist) and "Add to list" (playlists) are two concepts side by side.
- No loading or error state (it renders partial data, `:190,233`).

### TV details (`TVPage.jsx`)
- **There is no Play/Resume/Next-episode button** (`:1428-1477`), even mid-episode
  (screenshot `06-tv-details`). You scroll down to the episode grid and pick one.
- **Season tabs:** right-click → mark season (the only hint is a tooltip).
- **Episode cards:** click → play. Right-click → watched/unwatched, start over,
  mark not started. These are different menus from MediaCard's.
- **The player is inline,** with an Up Next card, skip intro/outro, and markers.

### Player overlay (`Player.jsx`)
- A webview of the source site with its own controls.
- **Our overlay:** Source ▾, Sub/Dub, blocked count, pop-out, download.
- **No visible close button for mouse users.** Only gamepad B exits.
- Keyboard: Space and ←/→ (injected). Gamepad: A, D-pad, LB/RB, Y, B.

### Library & History (`LibraryPage.jsx`)
- **Stacked sections:** Continue Watching (a duplicate of Home), Watchlist (sorted
  only from Settings), Playlists, then History rows (× removes immediately, no undo).
- Watchlist items can't be removed here.
- No tabs or filters. The empty state shows only when *everything* is empty.

### Playlist page
- Reorder uses ↑/↓ buttons, whereas the sidebar uses drag. Remove has no undo.

### Downloads
- Rich, but its own idiom:
  - a filter (Ctrl+K, this page only);
  - sort buttons;
  - a progress popover with an h/m/s editor;
  - native `confirm()` for delete (`:322`).

### Settings (`SettingsPage.jsx`, ~4,900 lines)
- **One long scrolling page.** Search box and a "Jump to Section ▾" dropdown at
  the top. The jump menu fires on `onMouseDown` (`:3613`), so a gamepad's A
  (`.click()`) likely misses it.
- **Grouped by storage scope, not by task.**
  - Profile settings: Profile, Content & language, Playback, Subtitles, Home & start
    page, Library & privacy, Notifications.
  - General settings: App & updates (token, UI language), Appearance (incl.
    *controller support*), Player (Invidious), Subtitle providers, Downloads (incl.
    *device notifications*), Discord, Backup & restore, Storage & data (incl. reset).
- **Tasks are split across both halves:** Subtitles, Notifications and Language
  each appear in two places.
- **Mixed save models:** Home layout, token and folder need Save; everything else
  autosaves.
- Ctrl+F probably opens both the settings search and the global search.

### Modals
- **Ten modals and three close idioms:** backdrop, ×, buttons only.
- **No Esc:** Download, Subtitle downloader, Update, Wyzie.
- **Two native `confirm()`s:** Downloads delete, subtitle downloader.

---

## 2. Cross-cutting findings
1. **Secondary actions are mouse-only and inconsistent.** There are 5 different menus:
   sidebar poster (Remove), grid card (watched), carousel (none), episode (4 items),
   season (2 items). No controller button opens a menu.
2. **Primary actions are buried or wrong:**
   - The TV page has no Play.
   - The hero's Watch Now doesn't play.
   - Continue Watching doesn't resume.
   - Download only appears after you press play.
3. **No undo anywhere.** Confirm styles are mixed: native, inline, custom.
4. **Mouse-only interactions:** drag-reorder, hover-only labels, right-click menus,
   `onMouseDown` jump menu, wheel/swipe carousels.
5. **Unfamiliar layout:**
   - The profile control is bottom-left beside Quit.
   - The watchlist is a poster column in the nav.
   - Settings is one scroll page.
6. **Silent failures:** a Home/Search/Movie fetch error looks like empty content.
7. **Navigation semantics:** Back pushes, Ctrl+Z hijacks text undo, and state isn't
   restored when you return to a page.
8. **Disconnected systems:**
   - The watchlist (sidebar), playlists (Library) and downloads (own page) each show
     watched state and progress differently.
   - Onboarding is two unrelated screens.

---

## 3. Benchmarks: patterns worth borrowing

### Steam Big Picture
1. **One button opens global nav from anywhere.** The Guide button opens a left
   system menu: Home, Library, Downloads, Settings, Power.
2. **The same button means the same thing on every screen.** The Options (≡) button
   on any focused tile opens an anchored context menu:
   - Play, Favourite, Add to collection, Manage, Properties *(menu contents unverified)*;
   - a footer hint "≡ Options" advertises it.
3. **Quick Access panel** from the right, usable over a running game: notifications,
   quick settings, help. [A]
4. **Settings layout:**
   - A left category rail with a detail pane, at most 2 levels deep.
   - Per-item settings live in that item's Properties (from its Options menu or the
     details cog).
   - Categories include System, Display, Home, Customization, Notifications,
     Accessibility, Controller. [E]
5. **Details page:** hero art with the logo; a play bar with the primary button
   already focused; secondary icons beside it; sections below.
6. **Library:** tabs switched with LB/RB, a poster grid, sort and filter that are
   remembered, hold-to-accelerate scrolling, jump by letter [F], badges on tiles. [E]
7. **Universal search** grouped by source; the query persists after leaving. [A]
8. **A footer button-hint bar** driven by the focused element; glyphs follow the
   input device (switch on click, not on mouse movement).
9. **Toasts** that collect into a notifications list; important ones can be pinned. [E]
10. **What makes it feel like one product:**
    - one tile, one menu, one settings layout, one hint bar;
    - fixed button meanings;
    - overlays usable anywhere;
    - remembered state.

Sources:
- [A] https://steamcommunity.com/ogg/593110/announcements/detail/3394051164709183117
- [E] https://steamcommunity.com/ogg/593110/announcements/detail/3682291055854286779
- [F] https://steamcommunity.com/ogg/593110/announcements/detail/3682291689318547910
- https://partner.steamgames.com/doc/store/assets/libraryassets

### Netflix
1. **Profile at the top of the nav.**
   - TV (2026 test): a collapsible left sidebar with the profile and Switch Profile
     at the top, then Search, Home, Shows, Movies, My Netflix.
   - Web: an avatar at top-right with a dropdown.
   - Back from content opens the menu.
2. **Home: a fixed "focused title" hero at the top.** Rows of ~6 tiles below it,
   with the hero updating as focus moves. Previews play in the hero, not the tile.
   - Card badges: New episodes, Top 10, Leaving soon.
   - A row order led by Continue Watching / My List *(order unverified)*.
3. **Remove from Continue Watching.** "Remove From Row" on the web hover card; on TV,
   from the details page.
4. **Ratings:** Not for me / Like / Love; selecting the same one again clears it.
5. **"Not interested / Already seen"** removes a title from recommendations.
6. **Details page:**
   - One smart primary button: Play S1:E1 / Resume S2:E3 / Play S2:E4.
   - My List, Rate and Trailer beside it.
   - An episode list with progress, and More Like This *(layout unverified)*.
7. **Search:**
   - a grid keyboard on the left;
   - live poster results on the right;
   - genre/category list *inside* Search;
   - a "top searches" empty state.
8. **Player** (2026 test): controls grouped bottom-left, a big scrubber, and one
   merged Audio & Subtitles overlay that doesn't pause.
   - Skip intro/recap and a next-episode countdown *(timings unverified)*.
   - Autoplay-next is a per-profile toggle.
9. **Profiles:** "Who's watching?", Kids toggle at creation, per-profile lock PIN,
   "require PIN to add profiles". Maturity settings stay behind friction.
10. **TV settings stay minimal and per profile:** playback (autoplay next/previews),
    maturity, lock, language, subtitle appearance, viewing activity.

Sources:
- https://www.whats-on-netflix.com/news/netflix-tv-app-redesign-test-sidebar-menu/
- https://www.whats-on-netflix.com/news/netflix-unveils-tv-interface-overhaul-with-new-search-powered-by-openai-and-tiktok-style-feed/
- https://www.whats-on-netflix.com/news/first-look-netflix-new-tv-video-player-redesign/
- https://www.whats-on-netflix.com/news/netflix-ai-discover-tab-launch/
- https://help.netflix.com/en/node/115312
- https://help.netflix.com/en/node/9898
- https://help.netflix.com/en/node/10421
- https://help.netflix.com/en/node/114275
- https://help.netflix.com/node/122551
- https://help.netflix.com/en/node/121518
- https://help.netflix.com/en/node/2102

---

## 4. Gap list

**Severity:**
- H: breaks a core journey or is user-reported.
- M: friction on a common path.
- L: polish.

**Owner:**
- 1.5: fix now.
- P2: needs the focus engine, styling or the dialog primitive. 1.5 specifies it, P2
  builds it.
- P4: native player.
- P6: recommendations/taste.

| ID | Gap | Seen in | Borrow from | Sev | Owner |
|---|---|---|---|---|---|
| G1 | No quick actions on Home tiles; 5 inconsistent menus elsewhere; none reachable by controller | Home, sidebar, episodes | Steam Options (≡) menu; Netflix web hover card | H | 1.5 |
| G2 | Profile control bottom-left, beside Quit; switching always means the full picker | sidebar | Netflix avatar menu (web top-right; TV top of nav) | H | 1.5 |
| G3 | Settings: one scroll page grouped by scope, not task; split topics; jump menu ignores gamepad | Settings | Steam left rail + pane, task categories | H | 1.5 |
| G4 | TV page has no Play/Resume/Next; hero Watch Now doesn't play; Continue Watching doesn't resume | TV, Home | Netflix smart primary button; Steam focused play bar | H | 1.5 |
| G5 | Details action row: up to 9 equal-weight buttons, "Not Started" unclear, Save vs Add to list | Movie, TV | Netflix/Steam: primary + few secondaries + More | M | 1.5 |
| G6 | Onboarding: two disconnected screens; Skip → blank Home with no explanation | first run | Netflix "who's watching" first | M | 1.5 |
| G7 | Search: modal, 12-item text list, no type filter, no genres, errors look like no results | Search | Netflix search page with genres; Steam grouped results | M | 1.5 |
| G8 | Library: stacked sections, no tabs/sort/filter in page; can't remove from watchlist there | Library | Steam library tabs + remembered sort; Netflix My Netflix | M | 1.5 |
| G9 | No undo; mixed confirm styles (native/inline/custom); some modals ignore Esc | everywhere | Steam toasts; Netflix | M | 1.5 (primitive: P2) |
| G10 | Silent failures and a single spinner; no skeletons, no error + retry | Home, Search, Movie | both: skeleton rows, friendly empty states | M | 1.5 |
| G11 | Back pushes instead of popping; Ctrl+Z inside text fields; no restore of row/scroll | global | Steam: strict Back, remembered position | M | 1.5 (restore: P2) |
| G12 | No Watch Later row on Home; watchlist lives in the nav | Home, sidebar | Netflix My List row, My Netflix | M | 1.5 |
| G13 | Hero always trending #1, not personal; rows say nothing about *why* | Home | Netflix focused-title hero, "Because you watched X" | M | 1.5 (label) / P6 (rails) |
| G14 | Download only after pressing Play; mark-progress buttons duplicate auto-tracking; no visible close-player | Movie, TV, Player | both: actions on the details page | M | 1.5 |
| G15 | Icon-only nav, labels only as hover tooltips; hard-coded English | sidebar, titlebar | Netflix collapsible rail: labels on focus | M | 1.5 (labels) / P2 (behaviour) |
| G16 | No button-hint bar; X/Y/LB/RB unused; no global nav or quick panel button | gamepad | Steam footer hints, Guide menu, QAM | H | P2 (contract defined in 1.5) |
| G17 | Carousel: 5 visible, one step at a time, no focus memory per row | Home | Netflix ~6-tile rows; Steam shelves | M | P2 (rails model) |
| G18 | No on-screen keyboard for search/text | Search, editor | Netflix grid keyboard; Steam OSK | H | P2 |
| G19 | Player: skip/next countdown, merged audio/subtitle overlay, "still watching?" | Player | Netflix player | M | P4 |
| G20 | Ratings, "not interested / already seen", autoplay previews in the hero | Home, details | Netflix | M | P6 |
| G21 | Settings saved inconsistently (Save button vs autosave) | Settings | Steam: immediate apply | L | 1.5 |
| G22 | Reorder idioms differ (drag in sidebar, ↑/↓ in playlists, drag in Home layout) | sidebar, playlist, settings | one reorder mode (Steam "move" mode) | L | 1.5 |
| G23 | Quit is one click away with no confirm | sidebar | Steam Power menu | L | 1.5 |
| G24 | Cast isn't clickable; no More Like This on details | details | Netflix More Like This | L | 1.5 (More Like This) |

---

## 5. The input contract (defined now, built in Phase 2). Final version: design doc §17.3

One meaning per control, on every screen. Phase 1.5 wires the keyboard/mouse
equivalents, plus any gamepad bindings that fit the current nav. Phase 2's focus
engine and hint bar implement it fully.

| Gamepad | Keyboard / mouse | Meaning |
|---|---|---|
| A | Enter / click | Select: run the item's primary action |
| B | Esc / Backspace / mouse back | Back: close the overlay, else pop the route (never push) |
| View / Select (⧉) | right-click / Shift+F10 / ContextMenu key / long-press | **Quick actions** for the focused title; does nothing when no title is focused |
| Start (≡) | — | **Profile menu** (avatar menu: switch profile, manage, Settings, help, quit) |
| Y | Ctrl/⌘+F | Search |
| LB / RB | Ctrl+Tab / Ctrl+Shift+Tab | Previous/next tab (seasons, library tabs, settings categories) |
| Home / Guide (Xbox ⓧ, PS) | — | Not used. Windows often keeps it for Game Bar/Steam, and Chromium may not report it. |
| X | — | Unassigned (reserved) |

**Why not Guide.** On Windows, the Xbox Guide button is usually taken by the
Xbox Game Bar or Steam Input, and Chromium's Gamepad API often doesn't report
it (standard mapping button 16). So the profile menu is on Start, which every
pad reports. This was decided with the user, 2026-12-26.

---

## 6. Phase 1.5 work packages (built in this order)

> **The authoritative spec is now `lunchbox-tv-design.md` §17.** This section
> records how it was reached. If the two disagree, the design doc wins.

Refined with user feedback, 2026-12-26 (two rounds).

**Naming.**
- **Watch Later** is the save-for-later list, named after YouTube's. Today it's
  the Save/Saved button and the sidebar poster column. The label is UI only;
  storage stays the `wl_` playlist.
- The toggle reads **Watch Later** (✓ when added).
- User-made lists are **Playlists**, and their button reads **Add to playlist**.
- "My List" (Netflix's name) isn't used.

### WP1: Quick actions everywhere (G1)
- **One model, one component.** A single `titleActions(item, context)` model
  and one `QuickActions` pop-up menu, used on every title outside its details
  page:
  - Home rows: hero, carousels, grids;
  - search results;
  - Library tabs;
  - playlist pages;
  - Downloads rows.
- **How it opens:**
  - right-click;
  - Shift+F10 or the ContextMenu key;
  - long-press;
  - gamepad View/Select ⧉ (input contract, §5).
- **Behaviour:** the menu anchors to the tile and is keyboard/arrow navigable.
  Esc or B closes it and returns focus to the tile.
- **Menu (shown only when it applies; groups split by separators):**

Labels are deliberately short. No episode numbers or time left in this menu:
that's information overload in a quick menu. The detailed labels live on the
big Play buttons (hero and details pages, WP2). Movies and series get the same
items.

| Group | Item | Shown when |
|---|---|---|
| Play | **Play** or **Resume** (series: plays the episode the details page would) | always (greyed out with the reason if age-restricted or unreleased) |
| | **Start Over** | in progress |
| | **Details** | always |
| | **Watch trailer** | a trailer exists |
| | **Download** (series: the episode Play would play) / **Delete download** (on Downloads) | downloads enabled |
| Lists | **Add to Watch Later** / **Remove from Watch Later** | always |
| | **Add to playlist…** (submenu: your playlists with ✓, + New playlist) | always |
| Progress | **Mark as watched** / **Mark as unwatched** (series: the whole series; single episodes are marked on the details page) | always |
| | **Remove from Continue Watching** | on the Continue Watching row/tab only |
| | **Remove from history** | on History only |
| | **Remove from playlist** | on a playlist page only |

  "Episodes…" is dropped; it only duplicated Details. At most 9 items are
  visible on any one surface. Episode and season menus on the TV details page
  use the same component, with episode-specific entries.
- **Remove from Continue Watching** hides the title from the row without
  touching its progress or watched state. It comes back the next time you play
  it. *(Needs a small `dismissed_at` on watch_state, merged last-write-wins,
  like the Netflix behaviour.)*
- **Deferred to Phase 6:** Rate (Not for me / Like / Love) and Not interested.
- **Done when:** every title surface opens the same menu (filtered by context),
  and it works by mouse, keyboard and gamepad View/Select.

### WP2: Smart primary action (G4, G5, G14)
- **One `primaryActionFor(title, watch)` function** produces the detailed
  labels for big Play buttons:
  - Play S1:E1 / Resume S1:E2 · 23 min left / Play next: S1:E3;
  - Resume · 42 min left / Watch again.

  The quick menu uses the short form of the same decision (Play / Resume).
  The function is used by:
  - the Home hero;
  - Continue Watching (a click now **resumes**; details open via the menu or
    "Details");
  - Movie and TV details pages (the TV page gains the button);
  - WP1.
- **Details action row:**
  - Primary · Watch Later toggle · Trailer · Download · **More ▾**.
  - More ▾ holds: Cast, Add to playlist, Mark watched/unwatched, Start over.
  - The page "Back" buttons go (global Back exists), as do the "mark progress %"
    buttons.
  - "Not Started" becomes "Clear progress" under More.
- **A visible "Close player" button.**

### WP3: Top bar with search, clock and profile menu (G2, G23, G15)
- **A thin top bar on every page.** Right-aligned, left to right:
  **[ 🔍 Search titles and rows… ] [ 3:45 PM ] [ avatar ]**
- **Search moves out of the left rail into this bar.**
  - Clicking or selecting the bar, Ctrl/⌘+F, or gamepad Y opens the search
    pop-up with the cursor in it; typing in the bar opens it too.
  - Until Phase 2 adds the on-screen keyboard, the bar is a launcher for the
    pop-up rather than a field you type into with a controller.
- **The avatar opens the profile menu:**
  - the other profiles (one-click switch, PIN if needed);
  - Manage profiles;
  - Settings;
  - Help & shortcuts;
  - Quit (with a confirm).
- **The left rail keeps only navigation:** Home, Library, Downloads.
  - The Watch Later poster column is **removed** (user confirmed); Watch Later
    lives in its Home row and Library tab.
  - Avatar, Settings and Quit leave the bottom of the rail.
  - Labels go through `t()` and show when the rail is expanded or focused.
- **Clock.** Profile settings → Appearance → Clock:
  - Show clock next to my profile: on/off (default on).
  - Time zone: **Automatic (this computer's time zone)** or a zone picked from
    a list.
  - Format: **12-hour (3:45 PM)** or **24-hour (15:45)**.

  It's profile-scoped, so each person picks their own format. "Automatic" and
  "local" are the same thing on a desktop, so the choice is automatic vs a
  chosen zone. The clock updates on the minute.

### WP4: Settings by task, with a profile / all-profiles switch (G3, G21)
- **Layout:**
  - At the top, a two-way switch: **Settings for: This profile | All profiles**.
  - Below it, a left category rail with one category per pane.
  - Deep-linkable as `settings/<scope>/<category>`.
- **The switch (user request), refined:**
  - A clearly labelled two-way switch rather than a show/hide slider: "where did
    that setting go?" is the risk with hiding.
  - **Opens on "This profile" every time** Settings is entered, so a global
    change always takes a deliberate switch.
  - "All profiles" shows a banner: *Changes here affect every profile on this
    device.*
  - While kid profiles exist, switching to it asks for an adult PIN (today's
    rule, enforced in main).
- **Same task categories in both views;** a category with nothing in the
  current view is hidden.

| Category | This profile | All profiles |
|---|---|---|
| Profile | name, picture, PIN, delete | — |
| Kids & content | kid profile, age limit, rating country | — |
| Playback | autoplay next, skip intro, watched threshold | player (Invidious instance) |
| Subtitles & audio | languages, appearance | subtitle providers |
| Home & library | home rows, row style, start page, watchlist sort, history | — |
| Appearance | clock, theme, accent, text size, compact, animations | — |
| Controller & input | — | controller support, button glyphs |
| Language & region | metadata language | app language |
| Notifications | new-episode alerts | download/system notifications |
| Downloads & storage | — | folder, tools, clear cache, delete downloads |
| Sources & accounts | — | TMDB token, Discord |
| Backup & restore | — | export, import, scheduled backups |
| About & updates | — | version, updates, reset app |

  *(Whether theme/appearance is per profile follows today's split in
  `settingsScope.js`; the table moves rows, not scopes.)*
- **Search covers both views.** A result in the other view says so ("All
  profiles") and switches the view when picked.
- **Autosave everywhere** (Home layout and folder included), with a quiet
  "Saved" toast. The jump dropdown goes away.

### WP5: Home coherence (G12, G13, G10). Full description in §6a.

### WP6: Search pop-up, row search, and a full results page (G7)
- **The search pop-up stays** (user decision), opened from the top-bar search
  box.
- **Results are grouped:**
  1. **Rows:** home rows whose name matches. "continue" → *Continue Watching*;
     "trend" → *Trending Movies* and *Trending Series*. Aliases help:
     "watch later" / "saved" → *Watch Later*; "new" → *New Episodes*;
     "top" / "best" → *Top Rated*; "recommended" / "because" → the
     recommendations row.
  2. **Titles:** movies and series, as today, with posters.
- **Row pages open only on an explicit choice:** picking a row result in
  search, or a row's **See all** link. Browsing a row on Home (arrows, paging,
  carousel steps, scrolling) never navigates away. Rows keep paging in place
  exactly as they do now (endless carousels, paged grids).
- **A row page is:**
  - that row as a full-page grid, endless where the row is;
  - same tiles and quick-actions menu as on Home.
  - Rows hidden on Home are still findable this way.
  - Each row's title on Home also gets a **See all** link to the same page.
- **"More results"** at the bottom of the pop-up opens the **full search
  page**:
  - query field;
  - Movies / Series / People tabs;
  - poster grid with endless paging;
  - genre chips plus recent and trending searches in the empty state.
- **Errors look like errors,** not like "no results". **The last query
  persists.**

### WP7: Library tabs (G8, G22)
- **Tabs:** **Watch Later** · **Continue Watching** · **History** ·
  **Playlists** · **Downloaded**.
- **In-page sort and filter,** remembered per profile.
- **Undo toast** on removals.
- **One reorder idiom:** a "Reorder" mode with move up/down, plus drag.
- **The sidebar poster column is removed** (user confirmed). Watch Later
  reordering moves to the tab's Reorder mode.

### WP8: Consistency sweep (G6, G9, G11)
- **Undo toasts** for removals.
- **No native `confirm()`.**
- **Every modal closes on Esc and returns focus.**
- **Back pops:** fix the `navigate("home")` back buttons. Ctrl+Z is ignored in
  text fields.
- **Onboarding is one flow:**
  1. Profile.
  2. TMDB token ("Step 2 of 2"), with validation.

  Skipping goes to a Home empty state that explains what's missing and links to
  the fix.

**Out of scope for 1.5 (handed to Phase 2):**
- focus engine;
- rails/row focus memory;
- hint bar;
- on-screen keyboard;
- `rem`/overscan/styling;
- dialog primitive with focus trap;
- a hero that follows focus.

1.5 keeps its markup compatible with that sweep: real `<button>`s, roles, and
`t()` for every new string.

### 6a. Proposed Home screen

**Chrome**
- Left rail: Home, Library, Downloads. Icons when collapsed; labels when
  expanded or focused.
- Top bar, right-aligned: search box, clock (optional), avatar (opens the
  profile menu).

**Spotlight (hero)**
- **One title, chosen by priority:**
  1. the most recent in-progress title;
  2. else the top recommendation;
  3. else trending #1.
- **A reason line says why it's there:** "Continue watching" / "Because you
  watched The Matrix" / "Trending this week".
- **Content:**
  - backdrop;
  - title;
  - meta: year · age rating · runtime or seasons · ★ rating;
  - a two-line synopsis.
- **Buttons:**
  - the smart primary action ("Resume S1:E2 · 23 min left"), which **plays**;
  - Watch Later toggle;
  - Details.
- **Static in 1.5.** Phase 2 can make it follow the focused tile, Netflix-style.

**Rows (default order; each can be reordered or hidden in Settings)**
1. **Continue Watching.**
   - Titles in progress, most recent first.
   - Cards show a progress bar and "S1:E2 · 23 min left".
   - A click resumes. The menu adds "Remove from Continue Watching".
2. **New Episodes.**
   - Shows you watch or have in Watch Later that have new episodes.
   - Replaces today's floating "new episodes" pill. Hidden when empty.
3. **Watch Later.**
   - Your saved titles, in your order.
   - Hidden when empty, except for a one-time hint card: "Add titles to Watch
     Later to find them here".
4. **Because you watched [title] / Recommended for you.**
   - The seeded recommendations, endless.
   - Named after the seed when one dominates.
5. **Trending Movies** (endless).
6. **Trending Series** (endless).
7. **Top Rated** (endless).

**Finding and ordering rows**
- Every row title has a **See all** link to its full row page.
- Any row can be found by name from search, including rows hidden on Home.
- **Order and visibility** are set in Settings → Home & library → Home rows.
  - This exists today as drag to reorder, a show/hide toggle and a Save Layout
    button (`SettingsPage.jsx`, Home & start page section).
  - Phase 1.5 adds **Move up / Move down** buttons (keyboard and controller
    friendly, the same reorder idiom as WP7) and **autosave**.
  - It adds the new rows (New Episodes, Watch Later) to the list, and changes
    apply to Home **live**.

**Row style**
- Every row uses the chosen style (carousel or paged grid), Continue Watching
  included.
- Same tile everywhere: poster, title, year/type, progress bar, watched ✓,
  badges (New episodes).
- Same quick-actions menu everywhere.

**States**
- Skeleton spotlight and rows while loading.
- An error card with Retry in place of a failed row.
- No TMDB token: an explanation card with "Add token" instead of a blank page.
- Offline: today's offline screen, plus Continue Watching from the local
  library.

## 7. Gate: journey budgets (mouse/keyboard now; controller re-measured in Phase 2)

| Journey | Budget |
|---|---|
| Launch (single profile) → resume the last show | ≤ 2 actions after Home loads (hero or Continue Watching) |
| Any title tile → add to Watch Later without opening it | 2 (quick actions, then pick) |
| TV details → play the right next episode | 1 |
| Switch profile | 2 (avatar, then profile) + PIN |
| Find any setting | ≤ 2 by category, or search |
| Undo an accidental removal | 1 (toast) |

**Also checked:**
- every title surface opens the same quick menu;
- no native `confirm()`;
- every modal closes on Esc.

**How:** each journey becomes a CDP scenario that counts steps.
