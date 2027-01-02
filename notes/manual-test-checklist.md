# Manual test checklist (real app, by hand)

A living list of everything to check by hand in the real app. It covers every flow, every gate and every button/control, each with **mouse/keyboard** and with a **controller**.
Automated CDP scenarios (`tools/scenarios/*.mjs`) cover some of this already. This list is for a person at the actual app: use a real TMDB token, real sources, and a real pad on a TV where possible.

**Keeping it current:** every commit that adds or changes user-visible behaviour adds or updates lines here in the same change. Items for work not built yet are marked _(planned, WPn)_. When a WP lands, drop the tag.

**How to read a line:** `- [ ] 🖱 [ ] 🎮  thing to do → what should happen`
- Tick 🖱 when it works with mouse/keyboard and 🎮 when it works with a controller.
- If a control doesn't apply to a line, write `n/a`.
- Log failures at the bottom, with the date.

**Setup:** see `how-to-test.md` (`npx vite build && npx electron .`).
- Your normal profile data lives in `~/Library/Application Support/lunchbox-tv`.
- For first-run and reset tests, use a throwaway profile dir: `npx electron . --user-data-dir=/tmp/lbtv-manual`.
- Controller used for the 🎮 column: Xbox-layout pad. Note the model and connection (USB/BT) when you log results.

Controller contract under test (design §17.3):

| Pad | Means |
|---|---|
| A | select |
| B | back / close |
| View − | quick actions |
| Start + | side menu (open / close) |
| Y | search |
| LB / RB | tabs: Settings categories, Library tabs, Search, a series' seasons |

Keyboard / mouse: Enter = A · Esc / Backspace / mouse Back button = B · Shift+F10 / Menu key / right-click = View · Ctrl+F = Y · Ctrl+Tab / Ctrl+Shift+Tab = LB / RB · arrows = D-pad.

---

## 0. Launch, first run, reset
- [ ] 🖱 [ ] 🎮 Fresh user-data dir → first-run screen asks you to create a profile (no default "Me").
- [ ] 🖱 [ ] 🎮 First run is one numbered flow: **Step 1 of N · Create your profile** → **Step 2 of N · TMDB token** → **Set up downloads** (only when downloads aren't ready) → **Subtitle keys** (only when the SubDL and Wyzie keys aren't both stored). N counts only the steps that apply (2–4). Later launches without a token show the token screen without a step number.
- [ ] 🖱 [ ] 🎮 Subtitle keys step: a Wyzie key field with **Get key** (opens Wyzie's redeem page) and a SubDL key field with a link to subdl.com. **Save** stays disabled until one key is typed. A bad Wyzie key is caught with a message. Saved keys show in Settings → Subtitles & audio. **Set up later** skips it, and it isn't asked again.
- [ ] 🖱 [ ] 🎮 Token screen validation: pasting the short API key (or anything that isn't an "eyJ…" token) is caught at once with a clear message, without contacting TMDB. A wrong real-looking token gets TMDB's answer (Invalid token / Access denied / Cannot reach TMDB / Timed out). Texts follow the app language.
- [ ] 🖱 [ ] 🎮 **Skip for now** says you can add it later, and lands on Home's explained no-token card.
- [ ] 🖱 [ ] 🎮 Create the first profile (name, avatar, kid/adult) → lands on Home as that profile.
- [ ] 🖱 [ ] 🎮 With no picture chosen, a generated **Shape Face** picture shows and changes live with each letter typed in the name. Works offline (drawn locally).
- [ ] 🖱 [ ] 🎮 **Choose picture** opens a small labelled grid: Shape Face, Bots, Thumbs, Pixelbot, Voxel Bot, Sprouts, Custom photo. Each tile previews the current name, and the current choice is outlined and focused.
- [ ] 🖱 [ ] 🎮 The grid closes with arrows / D-pad between tiles, Enter/A to pick, and Esc / B / ✕ / clicking outside. Focus returns to Choose picture.
- [ ] 🖱 [ ] 🎮 Picking a style puts it where the picture is (replacing a photo). **Custom photo** opens the file dialog as before.
- [ ] 🖱 [ ] 🎮 No generated picture animates (Thumbs, Pixelbot, Voxel Bot and Sprouts have animations in DiceBear; ours are still).
- [ ] 🖱 [ ] 🎮 **Keep this generated picture**: it also works with an empty name (it locks the picture shown, drawn from "?"). Switching it on locks the current picture, so renaming no longer changes it. Unticking makes it follow the name again. It's hidden while a photo is used.
- [ ] 🖱 [ ] 🎮 The profile editor's **Keep this generated picture** and **Kid profile** are on / off switches in the theme's accent colour, the same as the switches in Settings (no plain checkboxes left). Clicking the switch or its text flips it; 🎮: D-pad onto it, then A. It looks right in every theme, including High contrast and Light.
- [ ] 🖱 [ ] 🎮 The same picture (style + kept seed) shows everywhere: profile picker, top-bar avatar, profile menu, profile settings editor. Editing an existing profile shows its style marked and Keep ticked if kept.
- [ ] 🖱 [ ] 🎮 Settings → (your profile) → Profile: one roomy column of rows split by lines: **Kid profile** first, then **Profile PIN**, then Name, then **Picture** (the avatar beside its style choices), with room between them. Nothing feels cramped at 100% or at TV size; 🎮: D-pad walks the rows top to bottom.
- [ ] 🖱 [ ] 🎮 Existing profiles without a photo now show a Shape Face picture.
- [ ] 🖱 [ ] 🎮 Backup → restore on a fresh install keeps the generated picture (`avatar_style` + `avatar_seed` travel with the profile).
- [ ] 🖱 [ ] 🎮 First run → **Restore from backup** with a v2 backup → its profiles appear; a v1 backup is refused with a message.
- [ ] 🖱 [ ] 🎮 No TMDB token → setup screen; paste a token → Home loads. **Skip** → app runs without TMDB.
- [ ] 🖱 [ ] 🎮 An invalid token shows the red "invalid token" banner, and **Update token** works. With TMDB unreachable, the yellow banner shows and **Retry** works.
- [ ] 🖱 [ ] 🎮 After the token: the **Set up downloads** step appears. Its folder is pre-filled with `~/Downloads/LunchBox TV`, and **Continue** stays disabled until the downloader is ready.
- [ ] 🖱 [ ] 🎮 **Install downloader v.2.3.3** → progress (MB / %), then "Unpacking…", "Checking it runs…", then ✓ **Downloader ready**. Try on each OS: macOS arm64/x64, Windows x64, Linux x64.
- [ ] 🖱 [ ] 🎮 Install with the network off → a clear error, and you can retry.
- [ ] 🖱 [ ] 🎮 **Locate existing…** → pick a hand-unzipped vid-dl folder → ✓ ready. Pick a wrong folder → a specific error (missing `_internal`, no program, permission).
- [ ] 🖱 [ ] 🎮 **Change…** picks a different save folder. **Continue** creates the folder if it's missing and lands on Home.
- [ ] 🖱 [ ] 🎮 **Set up later** → Home. It isn't asked again on relaunch. Pressing Download later opens the same setup inside the download dialog.
- [ ] 🖱 [ ] 🎮 An existing user whose downloads already work never sees the step.
- [ ] 🖱 [ ] 🎮 After **Reset app**, the step appears again, and the earlier install is found and reused (no re-download).
- [ ] 🖱 [ ] 🎮 Settings → **Reset app** → back to first-run profile creation (adult PIN asked if kid profiles exist).
- [ ] 🖱 [ ] 🎮 Controller connected → "controller connected" toast once, not repeated.
- [ ] 🖱 [ ] 🎮 Offline at launch → offline screen; going back online recovers.

## 1. Profiles and gates (PINs, kids, age limits)
- [ ] 🖱 [ ] 🎮 Multiple profiles → the picker shows on launch; choosing one opens it.
- [ ] 🖱 [ ] 🎮 Profile picker ("Who's watching?"): hovering or moving onto a profile puts the accent-coloured ring round its **picture** only. No box round the picture and name together. 🎮: the same ring follows the D-pad; every theme shows it in its accent.
- [ ] 🖱 [ ] 🎮 Adult profile with a PIN → the PIN is asked on pick; a wrong PIN is refused; the right one enters.
- [ ] 🖱 [ ] 🎮 Kid profile: can't set its own PIN.
- [ ] 🖱 [ ] 🎮 Kid profile: the age limit / rating country can't be changed without an adult PIN (unlocked once per session).
- [ ] 🖱 [ ] 🎮 Adding a profile needs an adult PIN once one exists.
- [ ] 🖱 [ ] 🎮 The last adult can't be deleted, and the last adult PIN can't be removed while kids exist.
- [ ] 🖱 [ ] 🎮 Delete profile → an inline confirm replaces Save/Cancel, and focus moves to the confirm's Cancel.
- [ ] 🖱 [ ] 🎮 All profiles settings, Reset app, Restore backup, Delete all downloads and Clear watch data all need an adult PIN while kids exist.
- [ ] 🖱 [ ] 🎮 Kid profile: an over-age title shows the 🔒 badge on its card. Its details page shows **Restricted** (disabled), and the trailer button is locked.
- [ ] 🖱 [ ] 🎮 Kid profile: restricted titles in the quick-actions menu have Play greyed out with the reason, and no Download.
- [ ] 🖱 [ ] 🎮 Kid profile: when no source plays, the panel offers no FMHY sites (only Try again).
- [ ] 🖱 [ ] 🎮 Profiles are isolated: watch history, Watch Later, playlists and player cookies don't leak between profiles.
- [ ] 🖱 [ ] 🎮 Switch profile from the **profile menu** (the top-bar avatar): other profiles are listed first with their pictures; picking one without a PIN switches in one step, and Home reloads with that profile's rows.
- [ ] 🖱 [ ] 🎮 Picking a profile with a PIN (🔒) in the profile menu asks for its PIN on a pad; a wrong PIN is refused; Cancel/Esc/B returns to the app as you were.
- [ ] 🖱 [ ] 🎮 Profile menu → **Manage profiles** opens the picker already in Manage mode; **Done** goes to "Who's watching?".

## 2. Home
- [ ] 🖱 [ ] 🎮 **Spotlight** picks, in order: something in progress → the top recommendation → trending #1. A small line says why ("Continue watching", "Recommended", "Trending this week").
- [ ] 🖱 [ ] 🎮 Spotlight meta: year · age rating · runtime (movies) or seasons (series) · ★ rating. Buttons: **Play/Resume** (smart action, plays) · **Watch Later** (toggles; the bookmark fills when saved, no ✓) · **Details**.
- [ ] 🖱 [ ] 🎮 Rows load in this default order: Continue Watching, Watch Later, **Recommended**, Trending Movies, Trending Series, Top Rated.
- [ ] 🖱 [ ] 🎮 The recommendations row is always titled **Recommended** (never "Because you watched …"), on Home, its row page and in Settings → Home & library. A recommended spotlight's reason line reads "Recommended".
- [ ] 🖱 [ ] 🎮 **Recommended** follows your whole watch history, not just the last month: titles you finished, binged (many episodes) or rewatched weigh most; recent ones more than old ones; something you gave up on and removed from Continue Watching barely counts. A title several of your favourites point at comes first. Nothing in your history or marked watched is suggested. Check with two profiles of different taste: their rows differ.
- [ ] 🖱 [ ] 🎮 **Recommended** is driven by your **Library** (Library › All), plus titles in your History that you watched (finished or part-way). Titles in your Library always come first, ahead of anything watched. With something in your Library, the row shows even if you've watched nothing. It updates as soon as you go back to Home after: adding to or removing from your Library, marking a title watched or unwatched, or removing it from History (Library ✕ or quick actions). With an empty Library and nothing watched in History (new profile, Clear watch data), the row isn't shown at all. With watch history turned off, it's built on your Library alone.
- [ ] 🖱 [ ] 🎮 Settings → Home & library → Record watch history: an ⓘ note under it always says Recommended is built on your Library and watch history, and on your Library alone with history off. Turning history off shows the warning: Continue Watching won't work and Recommended uses only your Library.
- [ ] 🖱 [ ] 🎮 Continue Watching tiles carry a caption, e.g. "S1:E2 · 24 min left".
- [ ] 🖱 [ ] 🎮 A show joins Continue Watching as soon as you press Play on any of its episodes (close the player straight away: it's still there). One tile per show, on the episode you played last; play another episode and the same tile moves to it. A finished episode drops out. A movie still needs a few minutes watched (its first 2%).
- [ ] 🖱 [ ] 🎮 Home has **no New Episodes row** any more (§16.3: it moved to Library › New Episodes). A saved Home layout that had it just leaves it out; Settings → Home & library doesn't list it.
- [ ] 🖱 [ ] 🎮 With nothing saved, Home has no Watch Later row at all (no hint card, no "Got it"); it appears as soon as something is saved.
- [ ] 🖱 [ ] 🎮 A row that fails to load shows an error card with **Retry** in its place; the other rows still work.
- [ ] 🖱 [ ] 🎮 No TMDB token (skipped at first run): Home shows a card explaining why it's empty, with **Add token** (opens the token step), plus your local rows (Continue Watching, Watch Later).
- [ ] 🖱 [ ] 🎮 While loading, rows show skeleton tiles, not a blank page.
- [ ] 🖱 [ ] 🎮 Every row has **See all ›**, a small accent pill right after the row's title, centred on the title's letters (it fills in on hover / keyboard focus) → the row's full page: a grid of the same tiles (badges, captions, quick-actions menu) that keeps loading as you scroll. Back returns to Home where you were. Browsing a row on Home (arrows, paging) never opens it. 🎮: the D-pad never stops on it (up / down go card to card); **X** opens See all for the shelf the ring is in, the pill shows an **X** (□ on PlayStation, Y on Nintendo) while a controller is in use, and the footer reads "X See all" in a shelf. ⌨: Shift+Enter does the same. Back from the page puts the ring back in that shelf (🎮: from the page's titles, the first B goes up to its search field, the second comes back).
- [ ] 🖱 [ ] 🎮 A See all page has the search page's tools for that row's titles: a **Search this row…** field, **All · Movies · TV · Anime** tabs (LB/RB), the filter bar (Genre, Year, Rating, Language, Hide watched, Clear all) and **Sort** (Row order first, then Popular, Top rated, Newest, Oldest, A–Z). They combine; the count reads "9 of 20". Nothing left: "Nothing matches these filters" with Clear all. Leaving for a title and coming back (or reopening that row) keeps the row's search, filters and sort. 🎮: the ring starts on the first title.
- [ ] 🖱 [ ] 🎮 Home has **no carousel view** any more: every shelf is the paged grid, and Settings → Home & library has no row-style choice. ‹ › page it, dots show the page, a finished list wraps to the first page. It never moves on its own.
- [ ] 🖱 [ ] 🎮 Endless rows: paging toward the end loads more (no duplicates, no jump back).
- [ ] 🖱 [ ] 🎮 A Home shelf's page is **two rows of cards**, each as many as Settings → Appearance → **Cards per row** (5 by default, so 10 a page), however wide the window is. The cards are as big as they can be while the whole shelf (title, both rows, dots) still fits between the header and the hint footer. The shelf fills that height with no wasted band above or below. If the width runs out first, the cards fill the width instead. The cards use the shelf's full width: ‹ › sit just outside the cards, in the side margin (or right beside the cards when they're narrower than the page), never over them. This is measured, so it holds at any window size, Interface size and Cards per row. Resize the window or change Cards per row, and the cards resize to fit. Switching between the mouse and a controller / keyboard (the hint footer appearing or going) never changes the card size, and with the ring in a shelf the cards hold still: no flickering between two sizes, at any window size or Cards per row. On a widescreen at 5 a row, the cards are smaller than one-row shelves were. 🎮: with the ring anywhere in a shelf, the view is centred on the shelf (its title and both rows). DOWN from the first row goes to the second row, then into the next shelf. LB / RB page 10 cards at a time.
- [ ] 🖱 [ ] 🎮 Settings → All profiles → Appearance → **Cards per row**: a slider from 5 to 9 with the numbers under it (it replaced **Compact card grid**). Moving it changes Home at once: 9 fits nine smaller cards a shelf page; Library, Search and See all grids shrink their cards to match. From 7 up the card text and gaps get smaller too. It's kept after a restart. Someone who had Compact on starts at 7. 🎮: D-pad to it, left / right step it (the ring stays on it), up / down move on. ⌨: arrow keys step it.
- [ ] 🖱 [ ] 🎮 Every Home shelf looks and works the same, your own rows included: **Continue Watching** and **Watch Later** are the same paged grids (‹ ›, dots) as Trending / Popular / Top Rated, each title once. Continue Watching keeps its progress bars and "time left".
- [ ] 🖱 [ ] 🎮 DOWN (pad or ↓) from a shelf into the next lands on its posters in the same column (See all is never a stop); DOWN on the last shelf stays put (no step sideways). ‹ › page through it a page at a time, left to right; dots; prefetch makes paging instant. The ‹ › arrows sit clear of the posters, with a gap.
- [ ] 🖱 [ ] 🎮 Card names get **two lines** before "…" (most titles show whole, e.g. "Finding Nemo" wraps onto a second line). Every card keeps the two-line height, so a row's cards stay level. This applies on Home, Library, Search and See all pages.
- [ ] 🖱 [ ] 🎮 Click/A on a card → its details page.
- [ ] 🖱 [ ] 🎮 Click/A on a **Continue Watching** tile → its **details page** opens; nothing plays by itself. A series opens on the season in progress, and its main button resumes that episode (e.g. "Resume S1:E2"). (The Home spotlight's **Play** still starts playback straight away.)
- [ ] 🖱 [ ] 🎮 Card badges: progress bar, watched ✓, age badge, "Soon" for unreleased, Anime/TV/HD.
- [ ] 🖱 [ ] 🎮 **Watch Later** row (after Continue Watching): your saved titles in your order; hidden when empty; tiles open details and have the quick-actions menu. Existing saved row layouts get it slotted in after Continue Watching.
- [ ] 🖱 [ ] 🎮 Settings → This profile → Home & library → row order/visibility/style saves by itself (no Save Layout button) → Home reflects it.
- [ ] 🖱 [ ] 🎮 Offline: an offline card with Retry, and your local rows still show.
- [ ] 🖱 [ ] 🎮 The spotlight's primary button reads the smart label (Play / Resume · N min left / Watch again) and **plays**.
- [ ] 🖱 [ ] 🎮 The spotlight's **Play / Resume** button is the darkened accent (like the See all pill: accent text and border on a dark accent fill) until it's selected. Hovering it, or moving the ring onto it, fills it with the full accent.
- [ ] 🖱 [ ] 🎮 🎮/⌨: open a card from any shelf (the first, a middle one, the second row of a shelf), then press Back / Esc. The ring is back on that card and the view is centred on its shelf, with no offset after the page settles (about 2 s).
- [ ] 🖱 [ ] 🎮 🎮/⌨: a shelf with only one or two cards (to the left) is never skipped. From the far-right card of the shelf above, DOWN lands on its closest card. UP from the far-right card of the shelf below lands there too.
- [ ] 🖱 [ ] 🎮 Settings → Home & library → row order: each row has **Move up / Move down** buttons (pad-friendly) as well as drag.

## 3. Quick-actions menu (new, WP1) — every surface
Open it on each surface: **right-click**, **Shift+F10** or the **ContextMenu key** on a focused tile (Tab now reaches cards), **long-press** (touch), and **View −** on the pad. **Y** on the pad opens search.
- [ ] 🖱 [ ] 🎮 Surfaces: hero/spotlight · each Home shelf · Continue Watching · search pop-up results · Library tabs (History, Watch Later) · playlist page · Downloads rows · Movie collection cards.
- [ ] 🖱 [ ] 🎮 The menu opens at the pointer (right-click) or on the tile (keys/pad), always fully on screen near the edges.
- [ ] 🖱 [ ] 🎮 Arrow keys / D-pad move through items; Tab stays inside; Enter/A picks.
- [ ] 🖱 [ ] 🎮 Esc / B / clicking outside / ✕ closes it, and focus returns to the same tile (the controller focus ring is back on the tile).
- [ ] 🖱 [ ] 🎮 View − with no title focused does nothing.
- [ ] 🖱 [ ] 🎮 Labels are short: **Play** or **Resume** only, no episode numbers or time left.
- [ ] 🖱 [ ] 🎮 **Play** (movie) → details page opens and playback starts. **Resume** → resumes at the saved spot.
- [ ] 🖱 [ ] 🎮 **Play/Resume** (series) → plays the episode the TV page's big button would play.
- [ ] 🖱 [ ] 🎮 **Start Over** (only when in progress) → plays from 0:00; a watched title stays watched.
- [ ] 🖱 [ ] 🎮 **Details** → details page, no autoplay.
- [ ] 🖱 [ ] 🎮 **Watch trailer** (only when a trailer exists; appears once details load) → trailer modal over the current page; closing it returns to the tile.
- [ ] 🖱 [ ] 🎮 **Download** → opens details, starts the stream, and the download dialog opens once the stream is captured.
- [ ] 🖱 [ ] 🎮 **Delete download** (Downloads page or quick actions) → an in-app confirm (not the system dialog): focus on Cancel, Esc/B cancels, Delete removes the file. Deleting a subtitle in the subtitle manager asks the same way.
- [ ] 🖱 [ ] 🎮 **Add to / Remove from Watch Later** → toggles; a toast confirms; the Watch Later row updates.
- [ ] 🖱 [ ] 🎮 **Add to / Remove from Library** → toggles the title in your Library (Library › All), and the details page's shelf button matches it. Removing shows a toast with **Undo**.
- [ ] 🖱 [ ] 🎮 On an **unreleased** title the menu offers **Notify me / Stop notifying** instead of Add to Library. Stop notifying toasts with **Undo**. _(§16.3)_
- [ ] 🖱 [ ] 🎮 **Add to playlist…** → submenu with your playlists (Watch Later and your Library aren't listed; they have their own items) (✓ on ones containing it), Back row, and **+ New playlist**. Typing a name works by keyboard; by controller, A on the name box opens the on-screen keyboard and its **⏎ Enter** key creates the playlist.
- [ ] 🖱 [ ] 🎮 **Mark as watched / unwatched**: a movie toggles. A series marks every aired episode (or unmarks them all).
- [ ] 🖱 [ ] 🎮 Marking anything watched (movie, episode, season, whole show; from details, quick actions or Downloads) puts it at the top of **History**, with its title and poster, as if you'd just played it. With watch history turned off (Settings → Home & library) it doesn't. Unmarking leaves History alone.
- [ ] 🖱 [ ] 🎮 **Remove from Continue Watching** (Continue Watching only) → the title leaves the row, progress is kept, and an undo toast brings it back. Playing it again also brings it back.
- [ ] 🖱 [ ] 🎮 **Remove from history** (History only) → removed, progress kept.
- [ ] 🖱 [ ] 🎮 **Remove from playlist** (playlist page only) → removed.
- [ ] 🖱 [ ] 🎮 Unreleased title: Play greyed with "Not released yet"; Mark watched greyed.
- [ ] 🖱 [ ] 🎮 Right-click on non-title areas still gives no menu (or the native one inside inputs).

## 4. Movie details
- [ ] 🖱 [ ] 🎮 Movie and series pages show a loading indicator until details arrive. If TMDB fails, a card says the details couldn't load (with what's known still shown) and **Retry** loads them.
- [ ] 🖱 [ ] 🎮 Big primary button with the smart label: **Play** / **Resume · 42 min left** / **Watch again**. While playing it reads **Restart**.
- [ ] 🖱 [ ] 🎮 The action row is Primary · **Add to Library** (shelf icon) · **Watch Later** (the bookmark fills when added, no ✓) · Trailer · **Download** (or **In Downloads**) · **More ▾**. There's no Back button.
- [ ] 🖱 [ ] 🎮 A long description (movie and series pages, AniList descriptions for anime too) is clamped to 4 lines with an ellipsis, and a **More** button under it expands it; **Less** collapses it again. Short descriptions have no button. Opening another title starts collapsed. The button is reachable with the pad.
- [ ] 🖱 [ ] 🎮 **Add to Library** is an outline of a book tilting onto a shelf (tooltip "Add to Library"). Clicking/A shelves it (filled, accent, tooltip "Remove from Library"), toasts "Added to your Library" and adds the movie to Library › All. Clicking again empties it, toasts "Removed from your Library" and removes it. Leaving and coming back (and after a restart) shows it filled. No thumbs up anywhere.
- [ ] 🖱 [ ] 🎮 An **unreleased** movie (future date, or not "Released" yet) shows a 🔔 **Notify me** bell in place of Add to Library. Clicking/A fills it, toasts "We'll let you know when it's out", and adds it to Library › New Episodes › Coming up and Following. Clicking again turns it off. It's still on after leaving and coming back. _(§16.3)_
- [ ] 🖱 [ ] 🎮 **Download** on the details page without pressing Play → playback starts and the download dialog opens by itself once the stream is captured.
- [ ] 🖱 [ ] 🎮 More ▾ opens the same menu style as quick actions: Cast, Add to playlist ›, Mark watched/unwatched, Start over (when in progress), Clear progress (when started, not watched). Esc/B closes it and focus returns to More.
- [ ] 🖱 [ ] 🎮 When watched, "✓ Watched" (or "Watched N times") shows under the actions.
- [ ] 🖱 [ ] 🎮 No 25/50/75/100% buttons under the player any more.
- [ ] 🖱 [ ] 🎮 No page "Back" button; global Back (B / Esc / Backspace / mouse back) returns to where you came from, never pushing Home.
- [ ] 🖱 [ ] 🎮 The trailer plays, is locked when restricted, and closes on Esc/B.
- [ ] 🖱 [ ] 🎮 The Cast modal opens and closes.
- [ ] 🖱 [ ] 🎮 In the Cast modal (movie and series pages) every person is a button. Hover / the ring puts an accent ring round their round photo, and their name turns accent. 🎮: the D-pad moves person to person; the list scrolls to keep the ring in view.
- [ ] 🖱 [ ] 🎮 Click / A on a person → their **actor page**. It shows their photo, name, and details (Known for …, Born … in …, Age / Died). It shows their biography, folded to a few lines with **More / Less** when it's long. Then **N titles**: every movie and show they're in or worked on, once each, **newest first**, undated ones last. Talk and news shows are left out. Each card shows the year and their role(s), e.g. "1999 · Neo, Stunts". 🎮: the ring starts on the first title.
- [ ] 🖱 [ ] 🎮 An actor page's card opens that title's details page; Back returns to the actor page. Back again returns to the details page with the cast list still open, on that person (🎮: the ring is on them). Esc / B then closes the list. A fresh visit to the same title starts with the list closed.
- [ ] 🖱 [ ] 🎮 Kid profile: an actor page marks over-age titles with the 🔒 badge, as search does, and opening one shows it **Restricted**.
- [ ] 🖱 [ ] 🎮 An actor page offline shows an offline card. If loading fails, it shows an error card with Retry.
- [ ] 🖱 [ ] 🎮 Collection row (sequels) shows; its cards open; its quick actions work.
- [ ] 🖱 [ ] 🎮 Age-rating pill shows; restricted titles are blocked.
- [ ] 🖱 [ ] 🎮 Unreleased → **Unreleased** (disabled).

## 5. TV details
- [ ] 🖱 [ ] 🎮 The primary button has the smart label (Play S1·E1 / Resume S1·E2 · N min left / Play next S1·E3 / Watch again) and plays that episode. It reads **Restricted** or **Unreleased** (disabled) when that applies.
- [ ] 🖱 [ ] 🎮 Action row: Primary · **Add to Library** (shelf icon) · **Watch Later** (the bookmark fills when saved, no ✓) · Trailer · **Download** / **In Downloads** · **More ▾**. There's no Back button (use the rail, Esc or B).
- [ ] 🖱 [ ] 🎮 **Add to Library** works as on movies, for the whole show (not per episode): filled when the show is in your Library, and still filled when you come back.
- [ ] 🖱 [ ] 🎮 **More ▾**: Cast · Add to playlist (submenu) · Mark as watched/unwatched (the whole show, aired episodes only) · Start over (only while resuming). Arrows/D-pad move; Esc/B closes; focus returns to More.
- [ ] 🖱 [ ] 🎮 **Download** with nothing playing → the primary episode starts, and the download dialog opens once the stream is captured. With an episode already playing, it downloads that episode.
- [ ] 🖱 [ ] 🎮 The old 25 / 50 / 75 / 100% buttons under the player are gone.
- [ ] 🖱 [ ] 🎮 The primary plays the right episode after finishing one (next), across a season boundary, and after marking episodes watched (skips them).
- [ ] 🖱 [ ] 🎮 Opens on the lowest incomplete season; the season picker switches seasons.
- [ ] 🖱 [ ] 🎮 Scrolled down to the episodes, UP from the season row into the banner scrolls smoothly to the very top of the page (like Home's hero). A movie page's banner does the same.
- [ ] 🖱 [ ] 🎮 An episode's **More** (its full description) is mouse-only: the D-pad, arrow keys and Tab never stop on it. With an episode focused the footer shows "− More" (keyboard: "Shift+F10 More"), and pressing it opens that episode's description; B / Esc closes it and the ring is back on the episode. 🖱: clicking More still opens it.
- [ ] 🖱 [ ] 🎮 Episode click → plays that episode.
- [ ] 🖱 [ ] 🎮 Episode right-click/View → the quick-actions menu, titled with the episode: Mark as watched/unwatched, Start over (watched and part-way through a rewatch), Clear progress. Esc/B closes it and focus returns to the episode.
- [ ] 🖱 [ ] 🎮 Season right-click/View → quick-actions menu: mark the whole season watched/unwatched.
- [ ] 🖱 [ ] 🎮 Anime: AniList data, sub/dub toggle, anime source auto-selected.
- [ ] 🖱 [ ] 🎮 **Add to Library** on a series also follows it: its new episodes show in Library › New Episodes and the startup toast (§16.3). A series that hasn't premiered shows the 🔔 bell instead, like unreleased movies.

## 6. Player

### 6a. Our player (Phase 4) — the default; Settings › Player › Web player only turns it off
- [ ] 🖱 [ ] 🎮 Play (movie or episode): **Finding the best stream…** over the title's backdrop, with the title, the episode line and "Checked ⟨sources⟩"; focus on **Stop**. The video then plays **in the app window**, full window, usually within 5–10 s (faster the second time: the source that worked is tried first). No source page or ad is ever visible.
- [ ] 🖱 [ ] 🎮 Finding screen: D-pad / Tab moves between **Stop** and **Use the web player**, A / Enter presses, B / Esc leaves. **Use the web player** switches to the web player at once.
- [ ] 🖱 [ ] 🎮 It resumes at the saved spot (no jump from 0), progress saves while watching (Continue Watching after a reload), and the end of the threshold marks it watched.
- [ ] 🖱 [ ] 🎮 Anime seasons match AniList whichever way the show is opened (search, Home banner, Continue Watching, Library): Frieren shows **Season 1 (28 episodes)** and **Season 2 (10)**, not one TMDB season or a handful of episodes. Play / Resume from Home's banner or a Continue Watching tile on an anime starts the player (it used to open the page and stop).
- [ ] 🖱 [ ] 🎮 Anime (movie or episode): plays in our player too; HiAnime is searched alongside the other sources (often the first to answer). Audio & subtitles › **Japanese (subtitles)** / **English (dub)** finds the other version and carries on from the saved position.
- [ ] 🖱 [ ] 🎮 Controls: ← Back and the title / episode line at the top; the timeline (buffered part, intro / credits marked on anime) and Play/Pause, −10 s, +10 s, the time, Next episode (series), Episodes (series; two overlapping screens, like the pad's View button), Audio & subtitles (a gear), Volume, More at the bottom. No hover tooltips. They hide after 3 s of playing with no input (the cursor too) and stay while paused, buffering or in a menu.
- [ ] 🎮 Controls hidden: **A** pause / play (paused: the controls stay up with the ring on Play, A plays), **D-pad ←/→** −/+10 s (held: faster), **↑/↓** volume ±10 % (shows the level), **LB/RB** −/+30 s, **Y** Audio & subtitles, **View** Episodes (series; on a movie it shows the controls), **X** play / pause at any time (pausing brings the controls up; resuming with them hidden keeps them hidden), **Menu** shows / hides the controls. **B**: with the controls up (even when paused) it hides them; with them hidden it leaves the player. A seek shows the timeline for a moment without taking the D-pad (press → again to seek again).
- [ ] 🎮 In a menu (Audio & subtitles, Episodes, More): **X** plays / pauses and the menu stays open; **Y, View, Menu** close it (Y no longer opens Search over the player). The ring is never cut off at the menu's edges.
- [ ] 🎮 Controls showing, with the D-pad: ←/→ walk the **whole bottom row** (Play, −10, +10, Next, Episodes, Settings, Volume, More), never jumping up to the timeline. ↑ from the row goes to the timeline (or to Skip / Up next when it shows); ↓ from the timeline goes back to the button you were on (Play at first); ↑ from the timeline is Back, and ↓ from Back is the timeline.
- [ ] 🎮 Controls showing: the D-pad moves the ring between the buttons, A presses; on the timeline ←/→ scrub. LB/RB and Y still work. **B** hides the controls (playing or paused); B again leaves the player. **X** plays / pauses without moving the ring.
- [ ] 🖱 Keys: Space / K pause, ←/→ (or J/L) 10 s, Shift+←/→ 30 s, ↑/↓ volume, M mute, 0–9 jump to 0–90 %, C next subtitles, A Audio & subtitles, E Episodes, N next episode, F full screen, Esc / Backspace back (closes a menu first). Tab moves between the buttons. Mouse: move shows the controls, click the video pauses, double-click full screen, drag / click the timeline, wheel over Volume changes it.
- [ ] 🖱 [ ] 🎮 **Audio & subtitles** (Y / a / the button): two columns; the video keeps playing. The **gear** button opens it. **Audio** shows only when there's a choice: the stream's tracks by language when it has more than one, and on anime **Japanese (subtitles)** / **English (dub)** (finds the other version). With one track and no dub there's no Audio heading at all. **Quality** always shows. With several (most Vidfast movies: 2160p / 1080p / 720p / 480p): Auto (shows the current height) and each height; a pick switches without stopping. With one: a single selected row naming it (e.g. **1080p**, or **Auto** if the height isn't known). Subtitles: Off, the stream's own, ones the source page loaded, **Search online…** (with SubDL / Wyzie keys) → pick one → "Subtitles added". **Timing** −0.5 s / +0.5 s, remembered for the show. The last subtitle language is turned on by itself next time when the stream has it. B / Esc closes.
- [ ] 🖱 [ ] 🎮 Subtitles are drawn by the app: readable over bright scenes, above the controls when they show, in the size / colour / background / position from Settings.
- [ ] 🖱 [ ] 🎮 **Episodes** (View / e / the button) on a series: the season's episodes with stills and progress, the current one marked and focused, unaired ones greyed. **LB/RB** (or the tabs) show other seasons without stopping playback. Picking one stops the old episode at once ("Finding the best stream…") and plays the new one.
- [ ] 🖱 [ ] 🎮 **Up next**: near the end of an episode (autoplay on) a card with the next episode's still, "Season N · E M", its name (just "Season N · E 1" with no second line when it crosses into a new season), **Up next in N**, **Play now** (focused) and **Cancel**. Play now / the countdown plays it; Cancel (or B) leaves it. At the end of a season's last episode it goes on to the **next season's first episode**. Countdown 0 in Settings = the card waits for Play now.
- [ ] 🖱 [ ] 🎮 **Next episode** button (series) plays the next one at once, also across seasons.
- [ ] 🖱 [ ] 🎮 **Start sooner, details page:** stay on a movie's or show's page for a second, then press Play (or Resume / Play next). It plays in about 1–2 s with no "Finding" wait, on the episode Play names. Leaving the page within a second starts nothing. Pressing Play before the search is done still plays as usual (no slower than before).
- [ ] 🖱 [ ] 🎮 **Start sooner, Home banner:** stay on Home for a second, then press the banner's Play (Continue watching / Recommended / Trending). It plays in about 1–2 s on movies, series, anime (Frieren) and re-numbered shows (Money Heist). Opening another title instead drops it within a few seconds. Opening another title from Home **straight away**, while the banner is still searching, still plays it within a few seconds, not after a minute or in the web player (e.g. Smiling Friends ⇄ 1000-lb Sisters). "On a title's page" off turns this off too.
- [ ] 🖱 [ ] 🎮 **Start sooner, next episode:** past three quarters of an episode, **Next** (or Up next) plays the next episode in about 1–2 s, also into the next season (anime split by AniList too: Frieren S1 E28 → S2 E1). The episode playing doesn't stutter while it searches. Try it on the TV box too (the search runs one hidden page).
- [ ] 🖱 [ ] 🎮 **Find a better stream** (gear panel, under Quality): the panel closes and the video keeps playing while "Looking for a better stream… n of N" shows at the top right. Within about 30 s (often under 10) one of three things happens. A better stream (higher picture up to what the screen shows, or one that keeps up where this one stutters) takes over **at the same spot** with "Switched to ⟨height⟩p · ⟨source⟩". Or "This is already the best stream" (no switch). Or "No other stream found". The row is greyed out while it searches. Try it from a weak source, e.g. DeVideoSrc at 800p: it switches to a 1080p one. Next play, the source it switched to is tried first.
- [ ] 🖱 [ ] 🎮 **Minimum quality** (the row under Find a better stream): each press cycles Any → 480p → 720p → 1080p → Any, and it's kept on this device. With 1080p, Find a better stream only takes a stream of 1080p or more (if none has it, the best there is). It doesn't change what Play picks.
- [ ] 🖱 [ ] 🎮 **Remembered sources:** play a title, leave, and play it again (with Start sooner off, to see it): the second search tries the source that played it first, and that source plays as fast or faster. Every profile shares it: switch profile, and the same title starts on the same source. Anime sub and dub are remembered apart. If that source has stopped working, another plays within the usual time and is remembered too. The old source isn't dropped after a single failure.
- [ ] 🖱 [ ] 🎮 End of a movie: back on the movie's details page by itself.
- [ ] 🖱 [ ] 🎮 Anime with intro skip on (Settings › Playback): intro and credits are marked on the timeline, **whichever source plays** (not only HiAnime). **Auto** skips them with an "Intro skipped" note; **Manual** shows **Skip intro** / **Skip credits** (focused: A skips, B dismisses). Check a title AniList lists several entries for (Frieren: shorts, season 2): the timings belong to the right season.
- [ ] 🖱 [ ] 🎮 **Still watching?** After 3 episodes in a row that started by themselves with no input (Settings: off / 2 / 3 / 5), the next one starts paused behind "Still watching?" with **Continue watching** (focused) and **Back to details**. It stays paused until you answer, even if the stream loads after the prompt.
- [ ] 🎮 A prompt that appears while you weren't touching anything (Still watching?, Up next, Skip intro): the **first A** presses its focused button. It doesn't just show the ring.
- [ ] 🖱 [ ] 🎮 **More**: Picture in picture (the video in a floating window), Download (or "View in Downloads"), Open in external player (mpv / VLC, the same stream).
- [ ] 🖱 [ ] 🎮 **Recipe sites** (after the sources): when no source gives a stream, our player looks on FMHY sites for up to ~45 s more: MovieNerds and Atlantic for episodes, plus YouShows for movies. The "Checked …" line names them. If one plays it, it plays in our player as usual. A good test title is This Old House S24E1 (Atlantic). **It's the title and episode you picked:** a stream from a player frame for a different episode (say S1E1 for an S27 episode) or a different title is turned down, never played. This holds on every source, not just the recipe sites: VidSrc's page carries a second "featured" player for another movie. If none plays it, the web player takes over. Opening the same episode again within 30 minutes skips the recipe sites. After a second miss, they're skipped for 6 hours. Kid profiles and anime dubs never use them.
- [ ] 🖱 [ ] 🎮 No stream turns up (a title neither the direct sources nor the recipe sites have): after at most about a minute and a half the web player takes over by itself, starting with the source whose page played; the source chain and Tier 5 sites work as below. When every source is down, "None of the sources could play this" with FMHY sites and **Try again** shows within about a minute.
- [ ] 🖱 [ ] 🎮 A stream that dies while playing (the host stops answering): "The stream stopped. Finding another one…" over the backdrop, and another source carries on **from the same spot** (within a few seconds) on the same episode. Only after several failed replacements, or with no other source left, does the web player take over.
- [ ] 🖱 [ ] 🎮 Discord (if on): "Watching ⟨title⟩ · ⟨episode⟩" with the elapsed time while playing, "Paused · …" while paused.

### 6b. Web player (embed)
- [ ] 🖱 [ ] 🎮 Play opens the player **full screen**: it covers the whole app window (side menu and header too), inside the TV-overscan margin, down to the bottom edge, with **no hint footer** while watching. There is **no Source button** any more (the chain picks the source); the sub-dub / blocked / pop-out buttons still show. **⤡ Exit full screen** (top-left buttons) puts it back on the details page; **⤢** fills again. Leaving the player and playing again starts full screen again. On Windows/Linux the title bar is hidden while it's full screen.
- [ ] 🖱 [ ] 🎮 The controller works in the player straight after pressing Play with **A** (focus is still on the app, not the video): A play/pause, D-pad left/right seek ±10 s, up/down volume, LB/RB skip ±30 s, Y the video's own fullscreen, B leaves the player. It works on top-frame sources (Vidrift) and on nested-iframe ones (VidSrc, 2embed: a beat slower, as the action goes through the app). Switch to another app while it plays: the pad stops controlling it until you come back. 🖱: clicking into the video and using its own controls works as before.
- [ ] 🖱 [ ] 🎮 Source chain (Phase 3 WP1): play something whose default source is down. A pill at the top shows **Trying ⟨source⟩… (n of N)** and it moves on by itself after about 30 s without a playing video, with no button presses, even when the source page hangs or never shows a video. The pill has no button (there is no Next source). A source whose site is down (no DNS, refused) is left within a couple of seconds, not 30. When one plays, the pill goes and that source counts as a success for the show (Remembered sources): the next episode starts on the show's best source. When our player hands over, the chain starts on the page that played a video there. If every source fails, **None of the sources could play this** shows with **Try again**.
- [ ] 🖱 [ ] 🎮 An ad on a source page can't take the player to another site (e.g. Aether used to jump to viator.com). The player stays on the source.
- [ ] 🖱 [ ] 🎮 Nor can an ad take over the player **inside** a source page: a player frame that sends itself to another site (VidSrc's player used to jump to an ad tracker after a click) is stopped, and the video frame stays. Players still load their own frames from other sites as before, so every source still plays.
- [ ] 🖱 [ ] 🎮 Aether: a TV episode opens **that** episode (e.g. 1000-lb Sisters S9E1, not S1E1), and no fake "I'm not a robot" / verification-code screens or card ads appear over the player.
- [ ] 🖱 [ ] 🎮 When no source plays, the "None of the sources could play this" panel lists up to 6 **FMHY sites** (P-Stream sites first, ⭐/🌟 marks) within a couple of seconds. Sites that are down don't appear. Picking one opens it **in the player** on that episode (P-Stream sites) or on its home page, with a bar "On ⟨site⟩ … B: leave". The site may take up to a minute to find a stream itself.
- [ ] 🖱 [ ] 🎮 On an FMHY site in the player: 🎮 a round cursor appears; the left stick moves it (faster the further you push), the D-pad nudges it, A clicks, the right stick scrolls, X goes back a page, B leaves the site (back to the panel). 🖱: the mouse works on the site as normal; **Leave site** leaves.
- [ ] 🖱 [ ] 🎮 On an FMHY site, 🎮 A on a video's play button starts it, including players embedded from another site (a frame inside the page). The click now goes through Chromium's own input path (Phase 4 F2). 🖱 A real mouse click works as before.
- [ ] 🖱 [ ] 🎮 A player page on FMHY's unsafe list doesn't load: "⟨site⟩ is on FMHY's unsafe list, so it was blocked", with FMHY's reason.
- [ ] 🖱 [ ] 🎮 FMHY registry: on first launch it downloads FMHY's streaming list and unsafe list in the background (no visible step; the app works offline without it), and again every 12 h.
- [ ] 🖱 [ ] 🎮 Settings › All profiles › Sources & accounts › **FMHY site list**: "⟨n⟩ sites, ⟨n⟩ unsafe domains · updated ⟨date, time⟩" (today's date, not 1970). **Download now** says "Already up to date" or "Updated"; offline it says it couldn't reach FMHY.
- [ ] 🖱 [ ] 🎮 Settings › All profiles › Sources & accounts › **Source definitions** (Phase 4 WP1): "Version 4 · updated Jan 1, 2027" (or newer). Version 2 moved VidSrc to vidsrc.to and Vidnest to vidnest.org; version 3 added CineLite (its address row shows in the domains list); version 4 removed Frembed and KinoHub (no rows for them). Online updates are on by default with no setup step: on first launch the app checks once in the background, then every 12 h, and nothing shows if that fails. **Check for updates** says "Already up to date" or "Updated", or "Couldn't check" when offline. It also says "Couldn't check" until the bundle has been merged to `main`.
- [ ] 🖱 [ ] 🎮 A new source list reaches the app: after a `bundle_version` bump is merged to `main` and signed by CI, **Check for updates** says "Updated" and the version line shows the new number. A restart keeps it. A bundle with a broken signature is ignored silently.
- [ ] 🖱 [ ] 🎮 **Source addresses** opens a row per source with its current address as the placeholder. Type a new one (say `https://vsembed.example`) and press **Save** (🎮 A on Save; Enter in the field). The toggle shows "(1 changed)" and a **Reset** button appears. That source now loads from the new address in both players, and the change survives a restart. An `http://` address or one with a path shows "That isn't an https:// address". **Reset** goes back to the built-in address.
- [ ] 🖱 [ ] 🎮 Sources play exactly as before the move to data (movie, TV episode, anime on Vidnest, a German title on DeVideoSrc). Vidrift still plays without "Remove sandboxing".
- [ ] 🖱 [ ] 🎮 VidSrc: the first click on the player reaches the player (no invisible full-screen layer eats it).
- [ ] 🖱 [ ] 🎮 Ads are blocked on every source (filter lists): play on each source and watch for overlays or banners. On a fresh profile the lists download in the background on first launch; with no network they're skipped and the player still works.
- [ ] 🖱 [ ] 🎮 Resume starts at the saved spot; progress saves while watching; reloading the app shows it in Continue Watching.
- [ ] 🖱 [ ] 🎮 Reaching the end auto-marks it watched (after the threshold) and the next episode is offered (autoplay setting).
- [ ] 🖱 [ ] 🎮 Rewatch: a watched title playing again resumes its rewatch position and stays watched; credits don't reset it.
- [ ] 🖱 [ ] 🎮 A visible **✕ Close player** button above the player on both the movie and TV pages. B also exits the player on a pad.
- [ ] 🖱 [ ] 🎮 Controller inside the player: play/pause, seek, volume (playerGamepadScript), B exits.
- [ ] 🖱 [ ] 🎮 Popups are blocked; blocked-requests counter and modal; no captcha loops (cookie seed).
- [ ] 🖱 [ ] 🎮 Subtitles: enable, language, search (SubDL/Wyzie keys).
- [ ] 🖱 [ ] 🎮 Discord presence shows what's playing (if enabled).

## 7. Downloads (full flow)
- [ ] 🖱 [ ] 🎮 Downloads not set up (skipped at first run) → Download opens the setup panel (install/locate + folder) in the download dialog; after **Confirm** it goes straight on to the download options.
- [ ] 🖱 [ ] 🎮 Download dialog: "wrong folder? Change" still lets you re-point the downloader.
- [ ] 🖱 [ ] 🎮 Movie: play → player **Download** → dialog with subtitles → start → toast; the sidebar badge counts active downloads.
- [ ] 🖱 [ ] 🎮 Episode download, the same way.
- [ ] 🖱 [ ] 🎮 Download from the **quick-actions menu** and from the details-page **Download** button (movie and series) without manually starting playback.
- [ ] 🖱 [ ] 🎮 Progress updates live on the Downloads page; completion → status completed.
- [ ] 🖱 [ ] 🎮 Already downloaded → the player button reads "In Downloads" and jumps to it, highlighted.
- [ ] 🖱 [ ] 🎮 Downloads page: play a local file (resume, progress, mark watched), search with Ctrl/⌘+K, open folder.
- [ ] 🖱 [ ] 🎮 Delete one download, and delete all (PIN with kids).
- [ ] 🖱 [ ] 🎮 A file deleted outside the app is pruned on next launch.
- [ ] 🖱 [ ] 🎮 Restart mid-download → sensible state (failed/resumable, no ghost).

## 8. Search
- [ ] 🖱 [ ] 🎮 Ctrl/⌘+F, clicking the top-bar search box, and pad **Y** open search: the pop-up for mouse / keyboard, the full-screen controller search for the pad. (Start opens the side menu.)
- [ ] 🖱 [ ] 🎮 **Controller search** (pad **Y**): full screen, a compact keyboard on the left (Space · ⌫ · Clear, then a–z and 0–9) and the results on the right, updating as you type. Nothing covers them, and there is no docked keyboard. The ring starts on **a**. The footer reads A Key · X Delete · Y Space · + Search · B Close. **X** deletes and **Y** adds a space from anywhere. The D-pad goes right into the poster results and left back to the keys, and A on a poster opens the title. **+** (Start) opens the full search page, and **B** closes search with the ring back on the page. With nothing typed, recent searches show on the right. Row matches ("top rated") show as chips above the posters. 🖱: clicking the top-bar box still opens the pop-up.
- [ ] 🖱 [ ] 🎮 Tab to the top-bar search box and type a letter → the pop-up opens with that letter and the cursor after it; keep typing.
- [ ] 🖱 [ ] 🎮 Typing shows results; clicking/A on one opens it; Esc/B closes.
- [ ] 🖱 [ ] 🎮 **Rows** group first: "continue" → Continue Watching; "trend" → Trending Movies + Trending Series; "watch later"/"saved" → Watch Later; "top"/"best" → Top Rated; "because"/"recommended" → recommendations. Picking one opens that row's page, even if the row is hidden on Home.
- [ ] 🖱 [ ] 🎮 **Titles** group below (posters, year, rating, type), with the quick-actions menu on each.
- [ ] 🖱 [ ] 🎮 **More results for "…"** at the bottom (or Enter in the box) → the full search page with the query filled in.
- [ ] 🖱 [ ] 🎮 Full search page: query field; type tabs **All / Movies / TV / Anime / People** (All first; 🎮 LB/RB, ⌨ Ctrl+Tab / Ctrl+Shift+Tab); a poster grid that keeps loading as you scroll. All mixes movies and TV; Movies and TV show only that type; Anime shows only Japanese animation (movies and series). People lists people for the query (popular people with no query).
- [ ] 🖱 [ ] 🎮 Search pages (the full search page and a row's See all page): getting back to the search field and filters from deep in the results. 🎮: UP from the first row of results goes to the filters, and the page scrolls to the very top so the field, tabs and filters all show. Deep in the results, the footer reads **B Back to top**, and **B** puts the ring on the search field with the page at the top. B again leaves the page. ⌨: the same with **Esc** or **Backspace**, and the footer reads "Esc Back to top". Focus lands in the field, so you can type at once (Backspace there deletes). Esc in the field leaves the page. 🖱: once you've scrolled down, a **↑ Back to top** button shows at the bottom centre. Clicking it scrolls to the top with the field focused, and the button goes. It's never shown while a controller is in use. There are no page numbers: results keep loading as you scroll.
- [ ] 🖱 [ ] 🎮 With nothing typed and no filters, the grid already shows popular titles of the tab (All = movies and TV), with recent and trending searches above it. Each tab can be sorted on its own, with no filter (e.g. TV → Sort: Newest).
- [ ] 🖱 [ ] 🎮 Filter bar under the tabs: **Genre ▾** (pick several; titles must have all of them; on All, "Action" also finds TV's Action & Adventure), **Year ▾** (decade chips, or From / To), **Rating ▾** (Any / ★ 6+ / 7+ / 8+), **Language ▾** (original language), **Hide watched** (toggle), and **Sort ▾** on the right. Each opens a small pop-over; Esc / B / ✕ / clicking outside closes it, and the pad moves inside it.
- [ ] 🖱 [ ] 🎮 Every active filter shows as a pill (e.g. "With Keanu Reeves", "Action + Comedy", "1990–1999", "★ 7+", "Japanese", "Hide watched"). Picking a pill removes that filter; **Clear all** removes them all. "Nothing matches these filters" has its own Clear all.
- [ ] 🖱 [ ] 🎮 Everything combines, with or without a query. Picking a person (People tab) adds a **With …** filter and goes to All. Then TV shows only their shows; a genre gives their titles in that genre (movies and shows); Year / Rating / Language / Hide watched and any sort apply too; typing narrows their titles by name. Removing the person keeps the other filters.
- [ ] 🖱 [ ] 🎮 A very strict filter on a text search stops looking after ~200 results and says nothing matches, instead of loading forever.
- [ ] 🖱 [ ] 🎮 **Sort ▾**: Best match (default, only with a query and no person) · Popular · Top rated · Newest · Oldest · A–Z. With a query or a person, sorting reorders the loaded results without reloading. Otherwise TMDB sorts (Popular is the default). Sort and filters are kept when you come back from a title.
- [ ] 🖱 [ ] 🎮 A search that fails (TMDB down) shows an error with **Retry**, never "No results". Offline shows an offline message.
- [ ] 🖱 [ ] 🎮 The last query comes back when you reopen the pop-up (selected, so typing replaces it) and on the search page; it's per profile.
- [ ] 🖱 [ ] 🎮 Back from a title returns to the search page with the same tab, filters and sort.
- [ ] 🖱 [ ] 🎮 Search page buttons (type tabs, the filter buttons, Hide watched, the Sort choices): the chosen / on one is the faint accent tint, the same for all of them; hover only outlines (a filter pill too), never solid. 🎮: A on a tab or Hide watched stays solid (focused) the whole time, with no flash to the tint and back.

## 9. Library, Watch Later, playlists
- [ ] 🖱 [ ] 🎮 Library tabs: **All · Watch Later · Continue Watching · New Episodes · History · Playlists · Downloaded**, each with a count. 🎮 **LB/RB** step tabs (wrapping); ⌨ **Ctrl+Tab / Ctrl+Shift+Tab** too. Leaving and coming back reopens the last tab (per profile).
- [ ] 🖱 [ ] 🎮 Each tab has its own **Sort** chips (Watch Later: Your order / A–Z / Top rated / Newest first; Continue & Downloaded: Most recent / A–Z; History: Most recent / Oldest first / A–Z; Playlists: Your order / A–Z / Most titles) and a **Show** filter (All / Movies / Series). Both are remembered per profile and survive a restart. The Watch Later sort is the same setting as Settings → Home & library.
- [ ] 🖱 [ ] 🎮 Remove from any tab with its ✕ (it appears on hover and when focused with the pad/keyboard): Watch Later, Continue Watching, History. The toast's **Undo** brings it back in its old place.
- [ ] 🖱 [ ] 🎮 History: remove a row with its ✕ using the pad (A) or keyboard (Enter) → the selection moves to the **next** row's ✕ (or the row above's ✕ if it was the last), so you can keep removing; it doesn't jump elsewhere on the page.
- [ ] 🖱 [ ] 🎮 **New Episodes** tab (§16.3): **New** (aired since you followed, not watched yet: "S1:E2 · 2 days ago · +1 more", or "Now available" for a movie), **Coming up** (next episode "S1:E4 on <date>" / "Releases <date>"), and **Following** (each followed title, marked In Library, Notify me or muted). The tab count is the number of New titles. Sort (Most recent / A–Z) and Show filter work.
- [ ] 🖱 [ ] 🎮 You follow every series in your Library, plus anything you turned **Notify me** on. Nothing older than the follow counts as new (adding an old show doesn't flood the tab).
- [ ] 🖱 [ ] 🎮 New: Play/A on a card plays that episode (or the movie). Watching an episode past **75%** (or marking it watched) clears it; the next unseen one takes its place.
- [ ] 🖱 [ ] 🎮 New: ✕ (hover / focused) dismisses an item; the toast's **Undo** brings it back. Empty → "You're all caught up." (or how to follow things, if you follow nothing).
- [ ] 🖱 [ ] 🎮 Following: **Mute** on a series in your Library hides its news but keeps it in your Library (row dims, "In Library · muted"); **Unmute** brings it back. **Stop notifying** on a Notify-me title removes it. Picking a row opens its details.
- [ ] 🖱 [ ] 🎮 Startup: a few seconds after launch (and every 4 hours while open), news is checked. **One toast** sums up what's new ("New episode of Show: S1:E3" / "Film is out now" / "3 new releases, including Show") with **View** → Library › New Episodes, even if Library is already open. Each item is announced once; restart and it doesn't toast again. With Settings → Notifications → new episodes on, an OS notification appears too.
- [ ] 🖱 [ ] 🎮 Caught up: finish (75%) the latest aired episode of a series that isn't in your Library → a toast once asks "Add Show to your Library to get its new episodes?" with **Add to Library**. Not asked again for that show, and never on a kids' profile.
- [ ] 🖱 [ ] 🎮 Notify me, Muted and Library/follow state are per profile: another profile has its own New Episodes tab.
- [ ] 🖱 [ ] 🎮 Watch Later **Reorder**: tiles get Move up / Move down (pad-friendly) and can be dragged with the mouse; **Done** leaves. The order saves at once and shows on Home. With an A–Z sort or a filter on, Reorder is off and a note says why.
- [ ] 🖱 [ ] 🎮 Downloaded: completed downloads as tiles (episode code on episodes); picking one opens it on the Downloads page, highlighted. Empty → an explained empty state.
- [ ] 🖱 [ ] 🎮 Empty tabs explain how things get there.
- [ ] 🖱 [ ] 🎮 Watch Later: add/remove from details, cards and quick actions; it shows in the Home row and the Library tab. Removing anywhere shows a toast with **Undo**.
- [ ] 🖱 [ ] 🎮 Playlists: create, rename, add items; the playlist page opens and plays items.
- [ ] 🖱 [ ] 🎮 Playlists has no Liked playlist any more: only your own playlists (and + New playlist).
- [ ] 🖱 [ ] 🎮 **All** tab (the first tab, left of Watch Later): your Library, everything you've added with Add to Library (details page or quick options), as cards. Library opens on **All** the first time (then on the last tab you used). Sort: Recently added / A–Z / Top rated / Newest first; Show: All / Movies / Series. ✕ removes a title with **Undo** (it returns to its old place). Empty → explains how to add titles. Your Library drives **Recommended** on Home (see Home).
- [ ] 🖱 [ ] 🎮 Playlist page **Reorder**: Move up / Move down and drag, then Done. ✕ removes a title with **Undo** (it returns to its old place).
- [ ] 🖱 [ ] 🎮 **Delete playlist** happens at once (no confirm) and the toast's **Undo** brings it back with its titles in order.
- [ ] 🖱 [ ] 🎮 Remove from history keeps progress; quick actions → Remove from history also offers **Undo**.


- [ ] 🖱 [ ] 🎮 **Live TV** on the side menu: category rows of free channels for the profile's country, a full guide grid (channels × time, about a day ahead), a channel plays in our own player within a few seconds, Up/Down changes channel, a dead stream is skipped by itself, kid profiles see only Kids / Animation / Education. _(planned, Phase 4.5)_

## 10. Settings
- [ ] 🖱 [ ] 🎮 Settings opens on **This profile → Profile**, every time you enter it, even after you were in All profiles.
- [ ] 🖱 [ ] 🎮 "Settings for: **This profile | All profiles**" at the top. It's a labelled two-way choice, and the active side is filled.
- [ ] 🖱 [ ] 🎮 This profile rail: Profile · Kids & content · Playback · Subtitles & audio · Home & library · Appearance · Language & region · Notifications.
- [ ] 🖱 [ ] 🎮 All profiles rail: Playback · Subtitles & audio · Appearance · Controller & input · Language & region · Notifications · Downloads & storage · Sources & accounts · Backup & restore · About & updates.
- [ ] 🖱 [ ] 🎮 All profiles shows the banner "Changes here affect every profile on this device."
- [ ] 🖱 [ ] 🎮 With kid profiles: picking All profiles asks for an adult PIN straight away; Cancel leaves it locked with an Unlock button. Unlocking lasts the session.
- [ ] 🖱 [ ] 🎮 Picking a category shows only that pane. 🎮 **LB/RB** step to the previous/next category; ⌨ **Ctrl+Tab / Ctrl+Shift+Tab** do the same.
- [ ] 🖱 [ ] 🎮 Search settings: type 2+ letters → matches from both views with their category; matches from the other view are tagged (e.g. "All profiles"). Picking one switches view/category, scrolls to it and flashes it. Enter picks the first; ↓/↑ move through results.
- [ ] 🖱 [ ] 🎮 **Autosave:** there are no Save buttons. Toggles and dropdowns save at once, text fields a moment after typing stops. A quiet "✓ Saved" toast shows bottom right. Changes persist across restart.
- [ ] 🖱 [ ] 🎮 Dropdowns (e.g. Start page, Time zone) can be opened and an option picked with the keyboard and the pad, not only the mouse.
- [ ] 🖱 [ ] 🎮 Kids & content: age limit and rating country (adult PIN for a kid profile).
- [ ] 🖱 [ ] 🎮 Playback: watched threshold, autoplay next (countdown, position), skip intro (This profile); Invidious instance with Check (All profiles).
- [ ] 🖱 [ ] 🎮 Subtitles & audio: on/off + language (This profile); SubDL/Wyzie keys stored securely (All profiles).
- [ ] 🖱 [ ] 🎮 All profiles › Playback › **Player** (Phase 4): LunchBox TV player (default) / Web player only (then everything plays in the web player as before). **Highest quality**: as high as the screen allows / up to 1080p / up to 720p (Auto in the player never goes above it, and on the first choice never above the screen: a 4K stream plays at 1080p on a 1080p TV; Audio & subtitles › Quality can still pick higher). **Start sooner**: two switches, both on: **On a title's page** (also Home's banner) and **Next episode**. Off: Play on a details page / Next waits for the usual search again. **Remembered sources**: "⟨n⟩ titles remembered" and **Forget remembered sources**. Forgetting sets the count to 0 and disables the button, and the next play searches in the usual order.
- [ ] 🖱 [ ] 🎮 This profile › Subtitles & audio › **Subtitles** (our player): a preview over a light picture follows each choice; Size S/M/L/XL, Colour white/yellow, Background outline/dark box/none, Position bottom/raised. **Audio language**: my language when there's a choice / original audio. Each profile keeps its own.
- [ ] 🖱 [ ] 🎮 This profile › Subtitles & audio › **Always start with subtitles** (off by default; the text names the profile's subtitle language). On: every video in our player starts with subtitles in that language when there are any. It uses the stream's own track first, then a subtitle file the source loaded in that language (anime from HiAnime, e.g. **Re:Zero S1E2**, starts with its English file, shown as "From the source 1"), then the best online one (needs a Wyzie or SubDL key); "Subtitles added" shows. Videos with none start as before, with no message. Turning subtitles **Off** in the player keeps them off for that video, and the next video starts with them again. Off: the player remembers your last pick as before. Each profile keeps its own.
- [ ] 🖱 [ ] 🎮 This profile › Playback › **Still watching?**: never / after 2 / 3 (default) / 5 episodes.
- [ ] 🖱 [ ] 🎮 Appearance: Clock (This profile); theme, accent, Interface size, TV overscan, fullscreen, cards per row, animations (All profiles; they're device settings).
- [ ] 🖱 [ ] 🎮 Accent → **Custom** swatch (rainbow): opens a colour grid (hues across, light to dark down, plus greys) and a hex field. Picking a cell or typing a 6-digit hex (with or without #) applies at once across the app (buttons, focus rings, the player). An invalid hex is flagged and not applied. The label reads "Custom (#rrggbb)", and it survives a restart.
- [ ] 🖱 [ ] 🎮 Custom theme editor: every colour's hex value is a field you can type into (applies at 6 digits, on Enter or on leaving the field), next to the colour picker.
- [ ] 🖱 [ ] 🎮 This profile → Appearance → **Clock**: Show clock on/off, Time zone (Automatic (your zone) or any zone), Format 12-hour/24-hour. It applies instantly; each profile keeps its own; it survives a restart; the time ticks over on the minute and after waking from sleep.
- [ ] 🖱 [ ] 🎮 Controller & input: Controller support toggle. Off stops pad navigation entirely; on brings it back.
- [ ] 🖱 [ ] 🎮 Language & region: metadata language (This profile); app language (All profiles).
- [ ] 🖱 [ ] 🎮 Downloads & storage: the same folder + downloader panel as first run. The folder autosaves (and is created); Install or Locate stores the downloader as soon as it works; **Change** re-points it. Below that: open install folder, clear cache, delete all downloads (confirm; PIN with kids).
- [ ] 🖱 [ ] 🎮 Sources & accounts: TMDB token change; Discord presence options.
- [ ] 🖱 [ ] 🎮 Backup & restore: export v2, import (merge; newer local edits win; idempotent on re-import), scheduled backups (autosave).
- [ ] 🖱 [ ] 🎮 About & updates: version, update check, **Reset app** (confirm; PIN with kids).
- [ ] 🖱 [ ] 🎮 Home & library: Clear watch data (PIN for kids).
- [ ] 🖱 [ ] 🎮 Links into settings from dialogs (e.g. the download dialog's "Open settings → Subtitles") land on the right view and category.

## 11. Navigation and chrome
- [ ] 🖱 [ ] 🎮 Back never pushes: Home → Movie → Back → Home (not a new Home on top); repeated Back stops at the root.
- [ ] 🖱 [ ] 🎮 The rail's Home / Library / Downloads go **back** to that page when it's underneath, instead of stacking a new one: Home → Movie → rail Home → Back is greyed out (nothing to go back to).
- [ ] 🖱 [ ] 🎮 Ctrl/⌘+Z goes back, but **not while typing in a text field** (there it undoes your typing).
- [ ] 🖱 [ ] 🎮 `?` or profile menu → **Help & shortcuts** opens the shortcuts help; Esc / × / B closes it. Using the keyboard/mouse it's titled KEYBOARD SHORTCUTS (keys first, then the controller list). With a controller in use it's titled CONTROLLER SHORTCUTS and lists the pad's buttons in that pad's glyphs (Xbox / PlayStation / Nintendo), then the on-screen keyboard's, with no keyboard keys; the footer says "Press B to close".
- [ ] 🖱 [ ] 🎮 Ctrl/⌘+R reloads.
- [ ] 🖱 [ ] 🎮 Every modal closes on Esc / B and returns focus to what opened it: search, shortcuts help, trailer, cast, download (and its subtitle browser), subtitles, update, blocked-stats, Wyzie key, confirm dialogs, close-app prompt, quick actions, Power, avatar picker, profile menu (and its PIN step), search filter pop-overs, episode "more" description, Add to playlist dropdown, the Downloads progress pop-over. With two open (e.g. Power + its confirm, subtitles + its delete confirm) Esc / B closes only the top one.
- [ ] 🖱 [ ] 🎮 No page scrollbar on the right: the header, banners (hero, details, API-key warning), rows and the hint footer run to the window's right edge. 🖱 Move the mouse to hug the right edge (under the header) → a thin scrollbar slides in; drag its thumb or click the track to page; move away and it slides out. 🎮 The bar never takes the ring, and the page scrolls as before; it's hidden in the full-window player.
- [ ] 🖱 [ ] 🎮 No pop-up menu has a ✕ in its header: **quick options** (on a title, the details page's More ▾, episode/season menus), **Power**, the **profile menu**. Esc / B, or clicking outside, closes them.
- [ ] 🖱 [ ] 🎮 Quick options always open in the **middle of the screen** (🖱 even right-clicking a poster at the bottom; 🎮 − / View), never under the hint footer or off screen; in a short window the menu fits above the footer and scrolls. The profile menu still drops down from the avatar.
- [ ] 🖱 [ ] 🎮 Details page (movie and series): **More** on a long description shows it all without growing the backdrop or moving the poster or title; the text grows down into the dark fill below. **Less** puts it back.
- [ ] 🖱 [ ] 🎮 Home hero: a long title (wrapping to 3 lines, e.g. KonoSuba) makes the banner taller; the title's top line is never cut off under the header.
- [ ] 🖱 [ ] 🎮 Inside any of those, the controller ring can't leave it (pressing every direction stays inside), and opening one by controller puts the ring on its first real option (not ✕). 🖱: Tab / Shift+Tab cycle inside it and never reach the page behind.
- [ ] 🖱 [ ] 🎮 Stacking: a dialog opened from another (Power → Sleep confirm, a delete confirm in subtitles) always shows on top of it, and toasts (e.g. Undo) show above any dialog.
- [ ] 🖱 [ ] 🎮 Toasts (e.g. "Added to your Library", Undo) show in the **bottom right** corner, above the hint footer. Long messages wrap instead of running off screen. On the profile picker they sit above its Power button.
- [ ] 🖱 [ ] 🎮 Mixed devices: with the controller ring on a tile, open Power with the mouse and close it with Esc; focus goes back to Power (the ring doesn't drag focus back to the tile). With the controller, open quick actions on a tile and press B; the ring is on that tile again.
- [ ] 🖱 [ ] 🎮 No system (native) confirm dialog appears anywhere.
- [ ] 🖱 [ ] 🎮 Every removal offers **Undo** in its toast: Watch Later (anywhere), Continue Watching, history, playlist titles (page, quick actions, the Add-to-playlist picker), deleting a playlist.
- [ ] 🖱 [ ] 🎮 Controller: D-pad reaches every button, card, input and arrow on every page; nothing is a dead end; the focus ring is always visible.
- [ ] 🖱 [ ] 🎮 Stick feel: a firm push moves focus once; easing the stick back part-way and pushing again doesn't move it twice; a worn stick resting slightly off-centre never drifts the focus. 🖱: the mouse and keyboard keep working normally while a pad is plugged in.
- [ ] 🖱 [ ] 🎮 Holding a direction (D-pad or stick) waits about a third of a second, then repeats steadily (about 10 a second) until you let go. 🖱: holding an arrow key moves the same ring (at the keyboard's own repeat rate).
- [ ] 🖱 [ ] 🎮 Two controllers connected: either one navigates, and whichever you touched last is in charge. Unplugging one leaves the other working. 🖱: the mouse still works alongside.
- [ ] 🖱 [ ] 🎮 With another app or game in front (LunchBox TV not focused), pad presses do nothing in LunchBox TV. Coming back while holding A doesn't trigger a press; the next press works. 🖱: same for keys typed in the other app.
- [ ] 🖱 [ ] 🎮 In the player, the stick and held directions feel the same as in the menus (same deadzone and repeat), and a second pad works there too.
- [ ] 🖱 [ ] 🎮 First press on a page only shows the ring, on the page's starting point: Home → the hero's **Play**; a movie/series page → its **Play**. It doesn't move or click anything yet. 🖱: n/a (mouse has no ring).
- [ ] 🖱 [ ] 🎮 Rows: left/right stays inside a row (hero buttons, each home row). At a row's right end the ring stays put; it never jumps diagonally into the next row or up to the top bar. Left at a row's start goes into the side rail. 🖱: scrolling and clicking rows work as before.
- [ ] 🖱 [ ] 🎮 Up / down between shelves go **straight** to the tile above / below, not the row's centre tile or the tile you last left there. UP from the first row reaches the hero buttons even when they're scrolled away, and the header (search, avatar) only from the hero. DOWN at the bottom of the page stops there; it never jumps into the side menu. Coming back from the side menu (left / right) still lands where you were. 🖱: n/a.
- [ ] 🖱 [ ] 🎮 Home: focusing anything in a shelf (a poster, its ‹ ›) scrolls quickly (about 0.3 s) to show that **whole** shelf, title to dots, in the middle of the screen. The hero's buttons scroll to the very top, the last shelf to the very bottom. Moving along a shelf (left/right) doesn't move the page. With Reduce motion on it jumps instead of sliding. DOWN from any poster goes to the one below it, never the page dots (they're mouse-only). 🖱: n/a.
- [ ] 🖱 [ ] 🎮 Side rail: from a row, left lands on the rail; up/down walk it from Back/Home to Power, and stop at its ends (no jump to the search box or the page beside it). Right goes back to the content where you were. 🖱: every rail item clicks as before.
- [ ] 🖱 [ ] 🎮 Rows below the fold are reachable with down, and scroll into view as you go. 🖱: n/a.
- [ ] 🖱 [ ] 🎮 Open a title from a row, then press Back: the ring is on the same tile again. Works from Home, Library and search results. 🖱: n/a.
- [ ] 🖱 [ ] 🎮 Controls that used to be plain clickable boxes are now reachable: search pop-up results and history entries, episode cards and their "downloaded" badge, Downloads card titles, subtitle pills and the progress pill, the Settings sign-up links and intro-skip options, and rows in the subtitle and download pickers. 🖱: Tab reaches each one, and Enter or Space activates it.
- [ ] 🖱 [ ] 🎮 Hint bar: a slim footer across the bottom of the app (right of the side menu, full width), hints on its right. The button glyphs (pad buttons and keyboard keys) are the same height as the hint text, centred on it. Page content, toasts and the Settings "Saved" toast sit above it, never under it. It appears as soon as you press a controller button or a key, and hides when you click with the mouse. It says what each button does right now. On Home's hero: "A Play · Y Search · + Menu" (no Back at the root). In the side menu: "B Close menu" and no + hint. On a title: "A Open · − Options". On a details page: "B Back". On Settings, Library or a series with several seasons: "LB RB Tabs". In any dialog: just "A … · B Close". In the player: no hint bar (watching is full screen).
- [ ] 🖱 [ ] 🎮 Button glyphs on an Xbox-style pad: Start shows as **+** and View/Select as **−** (hint bar, shortcuts help). PlayStation pads still read Options / Create; Nintendo + / −.
- [ ] 🖱 [ ] 🎮 Focus: button-like controls (buttons, tabs, chips, side-menu and settings items, menu items, keyboard keys, the search box) turn solid accent with white text and a flush accent ring, so an already-accent control (Play) reads as growing. Posters, cards, playlist art, the avatar, switches and text fields get only the flush accent ring (no fill: an off switch must not look on). No white rings, no gaps, no double lines. High contrast: yellow fill/ring with black text, thicker. Check it in Light and a custom theme too. 🖱: Tab shows the same.
- [ ] 🖱 [ ] 🎮 Selected vs focused: the chosen item in a group is a faint accent tint with accent text and border, never solid. That covers library/search tabs, filter chips, season buttons, settings categories, settings and gradient options, update source, home layout, the Downloads sort, source-picker items, the avatar picker and the reorder toggle. Solid accent always means "focused". Watched seasons stay green, and Play stays solid. Check it with a custom accent too.
- [ ] 🖱 [ ] 🎮 Stepping tabs with LB/RB (or the keyboard) while the ring is in the content, on Library, Search, Settings or a show's seasons: the current tab is solid accent (it carries the focus look), not the tint. Move the ring into the tab bar and the current tab goes back to the tint while the focused one is solid. 🖱: clicking a tab leaves it as the tint.
- [ ] 🖱 [ ] 🎮 LB/RB with the ring **on** the tabs (Library, Search, Settings categories, seasons): the ring moves with the selection onto the new tab (solid), it doesn't stay behind on the old one. 🖱: n/a (Ctrl+Tab: same).
- [ ] 🖱 [ ] 🎮 Side menu by controller: **Start** puts the ring on the menu (on the page you're on, else Home) and the menu expands; Start again or **B** folds it and the ring goes back to where it was on the page (B doesn't go Back). A on Home / Library / Downloads / Settings goes there and folds the menu; the ring lands on that page, also when it's the page already showing. Coming back to a page never puts the ring back in the menu. Power still opens its menu. 🖱: hover still expands the menu, and clicking works as before.
- [ ] 🖱 [ ] 🎮 Right stick scrolls: on a page it scrolls the page up/down (faster the further you push; a resting stick doesn't drift); in a dialog with a scrolling list (shortcuts help, settings search results, pickers) it scrolls that list. 🖱: the mouse wheel / trackpad still scroll as before.
- [ ] 🖱 [ ] 🎮 Home shelves by controller: with a card focused, **LB / RB** press the shelf's ‹ / › (it pages and the ring stays on a card, never jumping onto the ‹ that just came alive); the hint bar reads "LB RB Scroll row" there, and "LB RB Tabs" elsewhere. Moving right past the last card lands on ›, and left past the first on ‹ when it can page (left again: the side menu); A presses it, the opposite direction goes back to the cards, and up/down never land on an arrow. 🖱: the arrows click as before; Ctrl+Tab still switches tabs.
- [ ] 🖱 [ ] 🎮 Top-bar avatar: a rounded square like the picture, which fills it edge to edge. Hover, the controller ring and the open profile menu all show a rounded-square accent outline round it (no circle cutting the picture's corners).
- [ ] 🖱 [ ] 🎮 Header: the title, search box, clock and avatar sit in a slim solid bar (Surface colour, thin line underneath) across the top, right of the side menu, the twin of the hint footer. The search box and avatar are about the height of the LUNCHBOX TV title's letters, with a thin bar round them. The avatar sits as far from the bar's right edge as from its top and bottom. It stays put while the page scrolls under it. With a background picture or gradient (Settings → Appearance), the picture starts below the header (the header stays solid); the profile picker, which has no header, shows it from the very top.
- [ ] 🖱 [ ] 🎮 Side menu: slim like the header and footer. Its buttons are as tall as the header, and the logo and buttons sit as far from the window's edges as the avatar does in the header; icons and the open menu's labels and wordmark are a size down to match. 🎮 The ring, badges (Downloads count) and the open menu all still fit.
- [ ] 🖱 [ ] 🎮 Home shelves: equal-size cards side by side, all fully inside the row with a clear gap before ‹ ›, posters on one line, at every Interface size, window width and Cards per row.
- [ ] 🖱 [ ] 🎮 Library → Playlists: the focus ring goes round the playlist's artwork square only (not its name and count), and the square grows a little, exactly like on mouse hover. 🖱: Tab shows the same; hover still grows it.
- [ ] 🖱 [ ] 🎮 Home shelves (and other poster grids): the focus ring goes round the poster art only, not the title and year under it. 🖱: Tab shows the same.
- [ ] 🖱 [ ] 🎮 Hint glyphs follow the device you're using: an Xbox pad shows A B Y − + LB RB; a PlayStation pad (DualSense / DualShock) shows ✕ ○ △ Create Options L1 R1; a Switch Pro pad shows its own labels; the keyboard shows Enter, Esc, Shift+F10, Ctrl+F, Ctrl+Tab. Switching device switches them on the next press.
- [ ] 🖱 [ ] 🎮 Keyboard arrows drive the same focus ring as the D-pad: rows, the rail, dialogs. In a text box, left/right move the caret and up/down leave the box; sliders, number boxes and dropdowns keep their arrows. Enter on a card opens it (like A). 🎮: n/a (D-pad covered above).
- [ ] 🖱 [ ] 🎮 Back, everywhere: B, Esc, Backspace (not while typing) and the mouse's side Back button all close the top dialog if one is open, else go back a page. They never push a page. At Home they do nothing. Esc in the Downloads search only closes the search.
- [ ] 🖱 [ ] 🎮 LB / RB (Ctrl+Tab / Ctrl+Shift+Tab): Settings categories, Library tabs and a series' seasons step forward / back and wrap around.
- [ ] 🖱 [ ] 🎮 On-screen keyboard: Y (or A on the top-bar search) opens search with the keyboard docked at the bottom; the ring starts on Q. D-pad + A types into the box and the live results update above it. X deletes, Y adds a space, LB / RB move the caret (the keyboard's own preview line shows it), On a search box, Start or **Done** searches (the full results page) and B closes the keyboard *and* the search pop-up (the ring goes back to the page); Up past the top row closes only the keyboard, keeping the text. On other fields Start / **Done** closes it, keeping the text, and B closes only the keyboard. **Search** / **⏎ Enter** submits. The hint bar's + reads Search on a search box, Done elsewhere. A on any text field (profile name, playlist name, Settings fields, filters) opens it again, with the caret at the end. ⇧ Shift (or pad **LT**) capitalises the next letter; pad **L3** (left-stick click) is Caps lock: the key reads ⇪ Caps and stays lit until L3 or Shift again; hints show LT Shift · L3 Caps lock; **&123** switches to symbols and **ABC** back. 🖱: the keys click too, and a real keyboard types into it while it's open.
- [ ] 🖱 [ ] 🎮 Interface size (Settings → Appearance): **Auto (TV)** is the default. On a 1080p TV everything is about 1.75× (body text easily readable from the couch); on a smaller window it's smaller. 85%–200% fix the size. It changes at once, and everything grows together: text, cards, icons, avatars, dialogs, the keyboard, the hint bar. Thin 1px borders stay thin. It survives a restart, and changing it then pressing B straight away still keeps it.
- [ ] 🖱 [ ] 🎮 TV overscan (Settings → Appearance): default 0%: the app fills the whole window, no margin on any edge. On a TV that crops the picture, 2.5–5% keeps a margin round the whole app (rail, content, toasts, hint bar, keyboard) so nothing is cut off; 10% is the widest. Dialog backdrops and the fullscreen player always fill the screen.
- [ ] 🖱 [ ] 🎮 **Fullscreen** (Settings → All profiles → Appearance, under TV overscan) is **on by default**: a fresh install opens fullscreen straight away, with no windowed flash first. On Windows / Linux there's no title-bar strip or gap at the edges while fullscreen. Switching it off applies at once (a normal window, with the title bar back) and is remembered after a restart, and so is switching it on again. 🎮: D-pad to the switch, then A; the ring stays on it.
- [ ] 🖱 [ ] 🎮 **F11** switches fullscreen too, and the Settings switch follows (F11 is listed in the keyboard shortcuts overview). 🎮: no controller button for this; use the setting.
- [ ] 🖱 [ ] 🎮 Fullscreen + player: a source that uses its own fullscreen (vidsrc / 2embed full-screen button), then leaving it, keeps the app fullscreen. With the setting off, the player's fullscreen still works and you're back in a window afterwards.
- [ ] 🖱 [ ] 🎮 `LUNCHBOX_WINDOWED=1` (developers, the test driver) opens a normal window for that run only. Settings says why, and the saved choice is unchanged.
- [ ] 🖱 [ ] 🎮 Focus ring: white ring, accent band and dark halo, visible over bright and dark posters alike; it's the current accent colour (it was always red before).
- [ ] 🖱 [ ] 🎮 Theme **High contrast** (Settings → Appearance): black background, white text and borders, a thicker yellow focus ring. Switching back to **LunchBox TV** (the default, was "Dark") restores the white ring.
- [ ] 🖱 [ ] 🎮 Accent colour reaches everything that used to stay red regardless: badges, tinted borders, banner backgrounds, card glows. Error screens and the window-close button stay red.
- [ ] 🖱 [ ] 🎮 Theme files: **Open themes folder** opens `…/themes`. Drop a `.json` theme in (see notes/phase-2.md WP7 for the format) and it appears in the theme list within a second, no restart. Edit and save the file while it's selected: the app recolours live. A theme with unreadable text, or a broken file, shows greyed out with ⚠, and the reason is listed under the themes. Unknown colours are listed as ignored.
- [ ] 🖱 [ ] 🎮 A theme file that sets `accent` overrides the accent picker (Settings says "This theme sets its own accent colour"), and the player uses it too.
- [ ] 🖱 [ ] 🎮 Restart with a theme file selected: it's there from the first frame (no flash of the default colours).
- [ ] 🖱 [ ] 🎮 Background image (the section is now just "Background"): **Choose image…** picks a picture (copied into `…/backgrounds`). It shows behind every page under a dark layer, and text stays readable over a bright photo. Dim 50–90% changes the layer. If the chosen dim is too light for the theme it's raised, and Settings says "Dimmed to N%". **None** removes it. It survives a restart.
- [ ] 🖱 [ ] 🎮 Background **Gradient** (Settings → All profiles → Appearance → Background: None · Choose image… · Gradient): it turns on at once with the Midnight preset and shows behind every page. The six presets (Midnight, Ocean, Forest, Dusk, Ember, Aurora) swap it live, and the chosen one is highlighted.
- [ ] 🖱 [ ] 🎮 Custom gradient, no pictures: **Colour 1 / Colour 2** pick which colour the swatch grid (or the hex box) changes. **Swap** flips them. **Angle −/+** turns it 15° at a time (the arrow shows the direction, and it wraps round at 360°). **Balance −/+** moves where the colours meet, 5% at a time between 5% and 95%. Each change shows at once, and no preset is highlighted any more.
- [ ] 🖱 [ ] 🎮 Gradient dim is 0–80% (default 20%). Dark gradients keep 0%. A very light one (e.g. both colours white) is dimmed until text reads, and Settings says "Dimmed to N%". The gradient and your colours survive a restart. Switching to None and back to Gradient brings back the last one you made.
- [ ] 🖱 [ ] 🎮 Every gradient control works by click, by keyboard (Tab / arrows + Enter) and by controller (D-pad + A). 🎮: after A, the ring stays on the button you pressed, even though it restyles as chosen. This applies to any toggle button, e.g. the Dim buttons.
- [ ] 🖱 [ ] 🎮 A theme's `background` (a file name in the backgrounds folder, or a `gradient` with `from`/`to` colours plus optional `angle` and `mid`) shows when you have no background of your own ("Using the theme's background"). A path or URL instead of a file name, or a gradient with a bad colour, is refused with a warning.
- [ ] 🖱 [ ] 🎮 Custom theme: picking colours that make text unreadable shows the contrast problem under the editor as you change them.
- [ ] 🖱 [ ] 🎮 Launch: no white flash. The window appears already in the theme's background colour (after a theme change, on the next launch too).
- [ ] 🖱 [ ] 🎮 Launch animation: the mark pops in at the centre, LUNCHBOX TV grows out of it, then it fades. About 1.5 s, and the screen underneath is already there when it fades.
- [ ] 🖱 [ ] 🎮 Skip it: any key, a click, or any controller button ends it at once, and that press does nothing else (A doesn't open a tile, an arrow doesn't move focus).
- [ ] 🖱 [ ] 🎮 With Reduce animations on (or the OS "reduce motion" setting), the animation is a still logo that fades out sooner.
- [ ] 🖱 [ ] 🎮 Profile picker on a TV: the logo + LUNCHBOX TV header above "Who's watching?", in your theme and at your Interface size (it used to be default colours at 100%).
- [ ] 🖱 [ ] 🎮 Rail: just the mark when collapsed; LUNCHBOX TV appears beside it when the rail expands (hover, or focus moves into it). The mark still goes Home.
- [ ] 🖱 [ ] 🎮 Settings → All profiles → About: logo + wordmark, tagline, and a repo button that opens GitHub. Windows/Linux title bar: small logo + wordmark.
- [ ] 🖱 [ ] 🎮 Profile picker, profile editor and first-run setup work by controller: D-pad moves, A picks, B steps back (PIN → picker, Manage → picker), the on-screen keyboard types the name, hint bar shows. Picking a profile with A doesn't also press something on Home.
- [ ] 🖱 [ ] 🎮 After picking a profile by controller, the ring starts on the spotlight's Resume/Play (not the rail), even if Home takes a moment to load.
- [ ] 🖱 [ ] 🎮 Home on a 1080p TV: the spotlight leaves room for the first row to show below it. Grid-style rows show about 6 posters a line.
- [ ] 🖱 [ ] 🎮 D-pad down through Home rows never jumps into the side rail; LEFT is the way into the rail.
- [ ] 🖱 [ ] 🎮 Search by controller: Y opens search with the keyboard; type; press UP from the keyboard's top row: it closes and the ring is on the first result.
- [ ] 🖱 [ ] 🎮 Window title bar buttons (Windows/Linux) and the shelves' arrows/dots have proper names (hover tooltips / screen reader).
- [ ] 🖱 [ ] 🎮 Top bar on every page: **LunchBox TV** title first, just past the rail, centred vertically with the search box and in the app's title font (the same as details-page titles). It isn't clickable or focusable; the pad goes straight to the search box.
- [ ] 🖱 [ ] 🎮 The logo is the LunchBox mark (the lunchbox with the smiley) in the text colour on a rounded accent square, everywhere it appears (rail, picker header, About, title bar). The rail's square is the size of a focused rail button. The rail logo isn't clickable or focusable (no ring, plain cursor). Change Settings → Appearance → Accent (a preset or Custom): the square recolours at once. The first-run token, downloads and subtitle screens show the same mark.
- [ ] 🖱 [ ] 🎮 Installed app icon (Dock / taskbar / app menu), window icon and Windows installer sidebar show the LunchBox mark in red on a dark rounded tile (not the old clapperboard).
- [ ] 🖱 [ ] 🎮 The rail's **Library** icon is books on a shelf (not the history clock).
- [ ] 🖱 [ ] 🎮 The rail reads Home · Library · Downloads · **Settings** (gear), with **Power** (power symbol) right below Settings (no gap or divider). Settings opens the settings page (highlighted while you're there), the same page as the profile menu's Settings.
- [ ] 🖱 [ ] 🎮 **Power** opens a small menu in the middle of the screen: Log out · Exit LunchBox TV · Sleep · Restart · Shut down, with focus on Log out. Arrows / D-pad move; Esc / B / ✕ / clicking outside close it, and focus returns to Power.
- [ ] 🖱 [ ] 🎮 **Power → Log out** goes straight to the "Who's watching?" profile picker, with no confirmation. 🎮: the ring is already on a profile (no extra press needed), and A on it opens that profile again (asking for its PIN if it has one). Anything playing stops, and nothing from the old profile shows on the picker.
- [ ] 🖱 [ ] 🎮 "Who's watching?" (and Manage profiles) has a **Power** button in the bottom right corner, above the footer. It opens the same Power menu without Log out: Exit · Sleep · Restart · Shut down, each asking first. 🎮: D-pad down from the profiles (via Manage profiles) reaches it, A opens it with the ring on Exit, and B closes it with the ring back on Power. 🖱: Esc or a click outside closes it. If Sleep or Shut down fails, a message says so on the picker.
- [ ] 🖱 [ ] 🎮 Every other Power choice asks for confirmation first. **Cancel** goes back to the menu and does nothing. Confirming does it: Exit closes the app (with downloads running, the usual "downloads will stop" prompt follows); Sleep sleeps the computer; Restart / Shut down ask the OS to restart / shut down (macOS asks once for permission to control System Events). Check on macOS, Windows and Linux.
- [ ] 🖱 [ ] 🎮 Top bar on every page: after the title, the search box fills the width up to the clock, then clock · avatar at the far right; it shrinks cleanly when the window is narrow. It stays put while the page scrolls, and nothing (settings header, API banner) slides under it.
- [ ] 🖱 [ ] 🎮 Avatar click (🎮: D-pad up to the avatar, A) opens the profile menu: other profiles · Manage profiles · Settings · Help & shortcuts · Quit. Arrows/D-pad move, Esc/B closes, and focus returns to the avatar.
- [ ] 🖱 [ ] 🎮 **Quit** asks first (focus on Cancel, so a stray A doesn't quit); Esc/B cancels; Quit closes the app. With downloads running, the existing "cancel downloads?" prompt follows.
- [ ] 🖱 [ ] 🎮 Left rail: Back · Home · Library · Downloads (with its active-downloads badge) · Settings · Power (right under Settings). Hover it or move focus into it and it widens to show text labels over the page. There's no search, profile, help or quit in it.
- [ ] 🖱 [ ] 🎮 **Back** is always in the rail, so nothing shifts. With nothing to go back to (e.g. Home at launch) it's greyed out and disabled: clicking does nothing, it doesn't light up on hover, and the D-pad skips over it. It comes alive as soon as you open something.
- [ ] 🖱 [ ] 🎮 Windows/Linux: the custom title bar's buttons work with the mouse. Windowed, the controller never lands on them (and Tab skips them): D-pad up from Home reaches the search box, right reaches the profile avatar, and A opens the profile menu.
- [ ] 🖱 [ ] 🎮 Update banner appears on startup when a newer release exists, including on a fresh install where the update setting was never touched. _(planned, MVP 1: today it only appears after toggling the setting)_
- [ ] 🖱 [ ] 🎮 The banner's **Install** opens the install dialog: notes, **Download and install** with progress and cancel. ✕ dismisses it. Both are reachable with the D-pad. _(planned, MVP 1)_
- [ ] 🖱 [ ] 🎮 With desktop alerts on, an update also sends a desktop notification. _(planned, MVP 1)_
- [ ] 🖱 [ ] 🎮 After dismissing the banner, Settings › About & updates shows a "new version" badge and **Install ⟨version⟩**. It opens the same dialog and the update installs. _(planned, MVP 1)_
- [ ] 🖱 [ ] 🎮 After an in-app update, everything carries over: all profiles, avatars, PINs and kid settings, Continue Watching and resume positions, Library and playlists, settings, remembered sources, downloads, and the TMDB token (no setup screen). A dated backup of the library exists from before the update. _(planned, MVP 1)_
- [ ] 🖱 [ ] 🎮 The install finishes and the app relaunches on the new version, on the Mac (.dmg) and on the Pi (Linux arm64). Offline, or with a bad checksum, the current install is untouched and the releases page is offered. _(planned, MVP 1)_
- [ ] 🖱 [ ] 🎮 Settings: the **Settings** title, **Settings for** switch and **Search settings** box stay pinned under the header while the page scrolls; the category list stays just below them. A control the ring moves to is never hidden under them. With a background picture it shows through faintly.
- [ ] 🖱 [ ] 🎮 The expanded side menu (hover, or Start) covers the hint footer along the bottom; it doesn't sit under it. Folded again, the footer is back beside it.

## 12. Sync / multi-device (when Phase 3 sync is present; bundles today)
- [ ] 🖱 [ ] 🎮 Export on device A, import on B → watch state, positions, Watch Later, playlists and avatars arrive; PINs are not exported.
- [ ] 🖱 [ ] 🎮 "Remove from Continue Watching" on A survives an import on B and isn't undone by an older record.

## 13. Journey budgets (design §17.4) — count the presses
Automated with mouse/keyboard in `tools/scenarios/journeys.mjs` (all within budget, 2026-12-26); count them by hand with a pad here.
| Journey | Budget | 🖱 count | 🎮 count |
|---|---|---|---|
| Launch (one profile) → resume last show | ≤ 2 after Home loads | | |
| Any tile → add to Watch Later without opening it | 2 | | |
| TV details → play the right next episode | 1 | | |
| Switch profile | 2 + PIN | | |
| Find any setting | ≤ 2 | | |
| Find a home row by name | type + 1 | | |
| Undo an accidental removal | 1 (toast) | | |

---

## TV gate (Phase 2), on the TV
The gate itself is controller-only with the mouse unplugged (🎮); tick 🖱 for the same check with mouse + keyboard.
- [ ] 🖱 [ ] 🎮 Complete a session by controller only: pick profile → browse Home → search (on-screen keyboard) → play → leave → resume from Continue Watching / spotlight.
- [ ] 🖱 [ ] 🎮 Switch theme (Settings → Appearance), then drop a theme file in the themes folder and pick it, then set a background image: all without restarting.
- [ ] 🖱 [ ] 🎮 Text is readable from the couch at Auto size; nothing is cut off at the edges (if it is, set TV overscan to 2.5–5%).
- [ ] 🖱 [ ] 🎮 Each pad you own (Xbox, PlayStation, Switch Pro): glyphs match the pad; Guide/PS button does nothing in the app.
- [ ] 🖱 [ ] 🎮 Windows: the mouse's Back button goes back (it may arrive as an app-command, WP4 note).
- [ ] 🖱 [ ] 🎮 With the app unfocused (alt-tabbed to a game), pad presses don't act on it.

## Results log
<!-- YYYY-MM-DD · build/commit · pad model · item → what happened -->
- 2026-12-28 · phase-4 39ec6d0 · Xbox controller (macOS) · mpv player → Finding screen navigable; in mpv only A and the left stick worked (D-pad, LB/RB, X menus, Start/Select did nothing; Y rewound 30 s). mpv dropped for an in-app player.
