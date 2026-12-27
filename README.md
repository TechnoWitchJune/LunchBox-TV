# LunchBox TV

A couch-first desktop app for watching movies, TV and anime on a TV with a game controller.
Windows and Linux, with a small x86_64 Linux box on HDMI as the primary target.

LunchBox TV is a fork of [Streambert](https://github.com/truelockmc/streambert) by truelockmc
(GPL-3.0). It keeps Streambert's Electron shell, TMDB integration, ad/tracker blocking and
documented-API stream sources, and builds a 10-foot controller UI, profiles and an
FMHY-backed source registry on top. Huge thanks to the upstream author and contributors.

> **Status:** early development. Phases 0–1.5 (foundation, profiles, library and home) are done;
> Phase 2 (controller and TV UI, branding, theming) is in progress.

## Features

- **Profiles:** several profiles, each with its own history, lists and settings. Adult PINs, kid
  profiles and age limits. A first-run setup covers the TMDB token, downloads and subtitles.
- **Home:** trending, Continue Watching, Watch Later, and a Recommended row built from what you've
  watched. It updates as you watch or remove titles, and hides until you've watched something.
- **Library:** history, Watch Later, Liked (👍 on any details page) and your own playlists. Every
  removal can be undone.
- **Search:** results open as a grid straight away. Filters and sorts can be combined freely:
  genre, year, rating, language, cast or crew, and hiding watched titles; sort by popularity,
  rating, date or title.
- **Details pages:** expandable descriptions, cast, trailers, seasons and episodes, and resume where
  you left off.
- **Controller:** D-pad/stick navigation everywhere, with A to select, B to go back, View for quick
  actions and Y for search. The stick has a deadzone, a held direction repeats, every pad works
  (the last one used steers), and input is ignored while another app is in front.
- **Downloads** through vid-dl, with progress and subtitle fetching.
- **Appearance:** accent presets or a custom colour. The logo and highlights follow it.
- **Power menu** on the side rail: exit, sleep, restart or shut down, each with a confirmation.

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

## Privacy

LunchBox TV collects no data and depends on no central service of ours. The streaming sources,
TMDB, and GitHub (for update checks) may still collect data. Built-in ad/tracker blocking helps but is not perfect.

## Legal

This application is for personal and educational use. It does not host, store or distribute any
content; everything comes from third-party providers. You are responsible for having the right to
access what you watch and for complying with the laws where you live. Please support creators through legal means.
