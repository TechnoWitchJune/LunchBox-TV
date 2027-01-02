# LunchBox TV

A couch-first desktop app for watching movies, TV and anime on a TV with a game controller.
Windows and Linux, with a small x86_64 Linux box on HDMI as the primary target.

LunchBox TV is a fork of [Streambert](https://github.com/truelockmc/streambert) by truelockmc
(GPL-3.0). It keeps Streambert's Electron shell, TMDB integration, ad/tracker blocking and
documented-API stream sources, and builds a 10-foot controller UI, profiles and an
FMHY-backed source registry on top. Huge thanks to the upstream author and contributors.

> **Status:** early development. Phases 0–4 (foundation, profiles, library and home, controller
> and TV UI, branding, theming, the FMHY registry and source fallback, and our own player) are
> done; the on-a-real-TV check is still to come.

## Features

- **Profiles:** several profiles, each with its own history, lists and settings. Adult PINs, kid
  profiles and age limits. A first-run setup covers the TMDB token, downloads and subtitles.
- **Home:** Continue Watching, Watch Later, Recommended, trending and top rated, as shelves of two
  rows of cards (Cards per row in Settings). The cards are sized so a whole shelf fills the screen,
  and **See all** opens a shelf's full page. Recommended is driven by your Library and what you've
  watched.
- **Library:** **Add to Library** (the shelf button on any details page) collects titles in
  Library › All, its first tab. Also Watch Later, Continue Watching, New Episodes, History, your own
  playlists and Downloaded, each with its own sort and filter. Every removal can be undone.
- **New episodes and releases:** series in your Library are followed automatically, and a
  **Notify me** bell does the same for titles that aren't out yet. Library › New Episodes lists
  what's new and coming up. One toast at startup sums it up, and a desktop alert can too.
- **Search:** results open as a grid straight away. Filters and sorts can be combined freely:
  genre, year, rating, language, cast or crew, and hiding watched titles; sort by popularity,
  rating, date or title. With a controller, search is a compact keyboard beside live results.
  Back (B, Esc) or the Back to top button returns from the results to the search field.
- **Details pages:** expandable descriptions, cast, trailers, seasons and episodes, and resume where
  you left off.
- **Controller first:** D-pad/stick navigation everywhere, with a focus engine that remembers
  where you were. A selects, B goes back, View opens quick actions, Y searches, Start opens the side
  menu, LB/RB switch tabs and page shelves, and the right stick scrolls. A footer shows the buttons
  for what's on screen, with glyphs for Xbox, PlayStation or Nintendo pads. An on-screen keyboard
  types into any text field. Every pad works (the last one used steers), and input is ignored while
  another app is in front.
- **TV ready:** Interface size (Auto picks one for the screen), TV overscan, fullscreen by default,
  and a high-contrast theme.
- **Appearance:** themes (built-in or JSON files, contrast-checked), accent presets or a custom
  colour, and a background image or gradient. The logo and highlights follow the accent.
- **Our own player:** titles play in the app's own player, not a site's page. It has quality
  (Auto caps to the screen), audio and subtitle tracks that switch without pausing, subtitle
  styling, "Always start with subtitles", skip intro (AniSkip for anime), an Up Next countdown
  across seasons, and a "Still watching?" check. Resume is accurate to a couple of seconds.
  **Find a better stream** (in Audio & subtitles) switches to a sharper or faster source at the
  same spot.
- **Finding a stream:** hidden pages search the sources for a stream, a few at once, and the one
  that plays a show is tried first next time. The search starts while you're on a details page
  and before the next episode, so Play usually starts in a second or two. A stream that isn't the
  title, episode or length you picked is turned down. A stream that dies mid-play moves to another
  source at the same spot. When no source has it, a few FMHY sites are searched the same way.
  After that, the source's own page plays in the web player, and then FMHY-listed sites that are
  up are offered, with an on-screen controller cursor. Kid profiles don't get the FMHY sites.
- **Sources as signed data:** the source list is a data file, and updates to it are downloaded
  and checked against a signature, so a changed domain doesn't need an app update.
- **Ad blocking and safety:** filter-list ad blocking (EasyList, EasyPrivacy, uBlock Origin lists)
  in the player and trailers. Ads can't navigate the player, or a player frame inside it, to
  another site. Sites on FMHY's unsafe list are blocked with the reason.
- **FMHY site list:** FMHY's streaming list and unsafe list download in the background every
  12 hours (Settings › Sources & accounts shows the status, with Download now).
- **Downloads** through vid-dl, with progress and subtitle fetching.
- **Power menu** on the side menu: log out, exit, sleep, restart or shut down; all but Log out
  ask first.

## Requirements

- A free TMDB API Read Access Token ([guide](tmdb-tutorial.md)) — entered on first launch, stored with the OS keychain.
- For downloading: [vid-dl-cli-only](https://github.com/truelockmc/vid-dl-cli-only/releases/latest) and [ffmpeg](https://ffmpeg.org/download.html).

## Installing

Download the latest release from the [Releases](https://github.com/TechnoWitchJune/LunchBox-TV/releases/latest) page.
Every release publishes a `SHA256SUMS.txt`; the in-app updater refuses to run an installer whose hash doesn't match.

```bash
# Debian / Ubuntu
sudo dpkg -i LunchBoxTV-*-linux-amd64.deb
# Fedora
sudo rpm -i LunchBoxTV-*-linux-x86_64.rpm
# Arch
sudo pacman -U LunchBoxTV-*-linux-x64.pacman
# AppImage
chmod +x LunchBoxTV-*-linux-x86_64.AppImage && ./LunchBoxTV-*-linux-x86_64.AppImage
```

On Windows, run `LunchBoxTV-*-win-x64.exe`.

## Developing

Node.js 22 LTS (`>=22.12.0`, see `.nvmrc`).

```bash
npm ci
npm start              # build renderer + launch Electron
npm run lint           # eslint
npm run format:check   # prettier
npm test               # vitest
npm run dist:linux     # AppImage, deb, rpm, pacman  (needs rpm + libarchive-tools on Debian/Ubuntu)
npm run dist:win       # NSIS installer
npm run brand          # regenerate icons/favicon/installer art from branding/logo.png
```

### Branding

The logo lives in [`branding/logo.png`](branding/logo.png): one colour on transparency. The app
recolours it to the current accent, so its own colour doesn't matter. To swap it, replace the file,
run `npm run brand` and commit the regenerated files under `public/`. See
[`branding/README.md`](branding/README.md).

### CI

CI (`.github/workflows/build.yml`) lints, tests and builds Windows + Linux installers on every push;
pushing a `v*` tag publishes a GitHub release with `SHA256SUMS.txt`.

> [!IMPORTANT]
> Building on Arch Linux may need `libxcrypt-compat` (libcrypt.so.1 errors) and `http-parser` from the AUR.

## License

GPL-3.0, inherited from Streambert — see [LICENSE](LICENSE). Forks must stay open source.
Third-party code and data are credited in [THIRD_PARTY.md](THIRD_PARTY.md).

## Privacy

LunchBox TV collects no data and depends on no central service of ours. The streaming sources,
TMDB, AniList and AniSkip (anime seasons and intro times), GitHub (update checks, FMHY's lists and
source updates) and jsDelivr (the fallback mirror for both lists) may still collect data. Built-in ad/tracker blocking helps but is not perfect.

## Legal

This application is for personal and educational use. It does not host, store or distribute any
content; everything comes from third-party providers. You are responsible for having the right to
access what you watch and for complying with the laws where you live. Please support creators through legal means.
