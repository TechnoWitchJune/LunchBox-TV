# Branding

`logo.png` is the LunchBox TV mark: **one colour on a transparent
background**. Its colour doesn't matter. The app uses it as a mask and
fills it with the current accent colour (the preset, a custom accent or a
theme), so it always matches and recolours live.

## Swapping the logo

1. Replace `logo.png` with the new logo. It should be one colour on
   transparency, square-ish, and at least 512×512 for crisp icons.
2. Run `npm run brand`. This regenerates the app icon, the Linux icon set,
   the favicon and the Windows installer sidebar in `public/` from it.
3. Commit `branding/logo.png` and the regenerated files in `public/`.

The in-app mark (rail, first-run screens) needs no step: it reads
`branding/logo.png` directly at build time.

`brand-colors.json` sets the colours baked into the generated icons: the
default accent and the dark tile behind the logo. Installed icons can't
follow a user's accent, so they use these defaults.
