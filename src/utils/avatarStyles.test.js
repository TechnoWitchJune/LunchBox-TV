import { describe, it, expect } from "vitest";
import {
  AVATAR_STYLES,
  DEFAULT_STYLE,
  avatarUri,
  seedOf,
  styleOf,
} from "./avatarStyles.js";

const svg = (uri) =>
  decodeURIComponent(uri.replace(/^data:image\/svg\+xml;[^,]*,/, ""));

describe("avatarStyles", () => {
  it("defaults to Shape Face, unknown ids fall back to it", () => {
    expect(DEFAULT_STYLE).toBe("shape-face");
    expect(styleOf("nope").id).toBe("shape-face");
    expect(AVATAR_STYLES.map((s) => s.id)).toEqual([
      "shape-face",
      "bottts",
      "thumbs",
      "pixelbot",
      "voxel-bot",
      "sprouts",
    ]);
  });

  it("seed: kept seed, else the trimmed name, else ?", () => {
    expect(seedOf({ name: "Ana", avatar_seed: "Bo" })).toBe("Bo");
    expect(seedOf({ name: "  Ana " })).toBe("Ana");
    expect(seedOf({ name: "" })).toBe("?");
  });

  it.each(AVATAR_STYLES.map((s) => s.id))(
    "%s draws offline, deterministic per seed, with no animation",
    async (id) => {
      const a = svg(await avatarUri(id, "Ana"));
      expect(a).toMatch(/^<svg/);
      expect(svg(await avatarUri(id, "Ana"))).toBe(a);
      expect(svg(await avatarUri(id, "Zed"))).not.toBe(a);
      expect(a).not.toMatch(/@keyframes|<animate/);
    },
  );
});
