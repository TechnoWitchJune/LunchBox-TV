# LunchBox TV

A couch-first desktop app for watching movies, TV and anime on a TV with a game controller.
Windows and Linux, with a small x86_64 Linux box on HDMI as the primary target.

LunchBox TV is a fork of [Streambert](https://github.com/truelockmc/streambert) by truelockmc
(GPL-3.0). It keeps Streambert's Electron shell, TMDB integration, ad/tracker blocking and
documented-API stream sources, and builds a 10-foot controller UI, profiles and an
FMHY-backed source registry on top. Huge thanks to the upstream author and contributors.

> **Status:** early development (Phase 0 — foundation). Behaviour currently matches upstream Streambert.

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
```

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
