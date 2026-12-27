// Generated profile pictures (design: phase-1.5 notes). DiceBear styles drawn
// locally from @dicebear/styles definitions — no network, so they work on a
// fresh offline install and no profile name leaves the machine.
//
// A profile with no photo shows `avatar_style` (default DEFAULT_STYLE) drawn
// from `avatar_seed` if the user kept one, else from its current name.
// Animations are always off (user request): a still picture on a TV.

import { Avatar, Style } from "@dicebear/core";

// Order is the picker's order. Licenses (from each definition's meta):
// all CC0 1.0 except Bottts ("free for personal and commercial use",
// Pablo Stanley).
export const AVATAR_STYLES = [
  {
    id: "shape-face",
    label: "Shape Face",
    load: () => import("@dicebear/styles/shape-face.json"),
  },
  {
    id: "bottts",
    label: "Bots",
    load: () => import("@dicebear/styles/bottts.json"),
  },
  {
    id: "thumbs",
    label: "Thumbs",
    load: () => import("@dicebear/styles/thumbs.json"),
  },
  {
    id: "pixelbot",
    label: "Pixelbot",
    load: () => import("@dicebear/styles/pixelbot.json"),
  },
  {
    id: "voxel-bot",
    label: "Voxel Bot",
    load: () => import("@dicebear/styles/voxel-bot.json"),
  },
  {
    id: "sprouts",
    label: "Sprouts",
    load: () => import("@dicebear/styles/sprouts.json"),
  },
];

export const DEFAULT_STYLE = "shape-face";

export const styleOf = (id) =>
  AVATAR_STYLES.find((s) => s.id === id) ||
  AVATAR_STYLES.find((s) => s.id === DEFAULT_STYLE);

/** The seed a profile's generated picture is drawn from. */
export const seedOf = (profile) =>
  profile?.avatar_seed || (profile?.name || "").trim() || "?";

const styles = new Map(); // id → Promise<Style>
const uris = new Map(); // `${id}|${seed}` → data URI

function loadStyle(id) {
  const s = styleOf(id);
  if (!styles.has(s.id)) {
    styles.set(
      s.id,
      s.load().then((m) => new Style(m.default || m)),
    );
  }
  return styles.get(s.id);
}

/** Cached data: URI if this picture was drawn already, else null. */
export const cachedAvatarUri = (styleId, seed) =>
  uris.get(`${styleOf(styleId).id}|${seed}`) ?? null;

/** Draw a picture: Promise<data: URI of an SVG>. */
export async function avatarUri(styleId, seed) {
  const id = styleOf(styleId).id;
  const key = `${id}|${seed}`;
  if (uris.has(key)) return uris.get(key);
  const style = await loadStyle(id);
  const uri = new Avatar(style, { seed, animation: false }).toDataUri();
  if (uris.size > 300) uris.clear();
  uris.set(key, uri);
  return uri;
}
