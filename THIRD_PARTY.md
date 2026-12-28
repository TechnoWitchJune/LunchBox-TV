# Third-party code

LunchBox TV is GPL-3.0 (see [LICENSE](LICENSE)). It includes or depends on:

| Component | License | Use |
|---|---|---|
| [Streambert](https://github.com/truelockmc/streambert) | GPL-3.0 | The app this is forked from |
| [fmhy-android](https://github.com/omeg4-dev/fmhy-android) | GPL-3.0 | The FMHY page parser and registry schema in `src/registry/` (`parse.js`, `schema.js`, `ids.js`, `slug.js`) are ports of its Python pipeline and Room schema |
| [@ghostery/adblocker-electron](https://github.com/ghostery/adblocker) and its preload | MPL-2.0 | Filter-list ad blocking in the player and trailer sessions (`src/ipc/adblock.js`). Unmodified npm dependency |

Filter lists fetched at runtime (not bundled): EasyList and EasyPrivacy (GPL-3.0 / CC BY-SA 3.0), Peter Lowe's list, and the uBlock Origin filter lists (GPL-3.0).

Site data: the [FMHY](https://fmhy.net) wiki (`docs/video.md`) and FMHYFilterlist, fetched at runtime and stored in `registry.db`.
