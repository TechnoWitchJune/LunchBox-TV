import { describe, it, expect, beforeEach } from "vitest";
import { openDatabase } from "./schema.js";
import { createRepo } from "./repo.js";

const movie = (id) => ({
  media_key: `movie:${id}`,
  tmdb_id: id,
  media_type: "movie",
});
const ep = (id, s, e) => ({
  media_key: `tv:${id}:s${s}e${e}`,
  tmdb_id: id,
  media_type: "tv",
  season: s,
  episode: e,
});

let clock;
const fresh = () => createRepo(openDatabase(":memory:"), { now: () => clock });
const roundTrip = (b) => JSON.parse(JSON.stringify(b)); // what a file does

let src;
let me;
let kid;
let friday;

beforeEach(() => {
  clock = 1_700_000_000_000;
  src = fresh();
  me = src.createProfile({ name: "Me" }).id;
  clock += 1;
  kid = src.createProfile({ name: "Kid", is_kid: true }).id;
  src.updateProfile(kid, { pin_hash: "scrypt$secret" });
  src.recordPlay(me, movie(603));
  src.saveProgress(me, movie(603), {
    progress: 40,
    position_s: 3264,
    duration_s: 8160,
  });
  src.setCompleted(me, ep(1396, 1, 1), true);
  src.addItem(src.watchlistIdFor(me), movie(27205));
  friday = src.createPlaylist(me, "Friday").id;
  src.addItem(friday, movie(603));
  src.addItem(friday, movie(27205));
  src.setSetting(me, "tmdbLang", "de-DE");
  src.upsertMeta([{ ...movie(603), title: "The Matrix" }]);
  const gone = src.createPlaylist(me, "Deleted later").id;
  src.deletePlaylist(gone);
});

const view = (r, pid) => {
  const snap = r.snapshot(pid);
  return {
    profile: { name: snap.profile.name, is_kid: snap.profile.is_kid },
    watch: snap.watch
      .map(({ updated_at: _u, ...w }) => w)
      .sort((a, b) => a.media_key.localeCompare(b.media_key)),
    playlists: snap.playlists.map((p) => [p.name, p.kind, p.item_count]),
    items: Object.fromEntries(
      Object.entries(snap.items).map(([k, v]) => [
        k,
        v.map((i) => i.media_key),
      ]),
    ),
    settings: snap.settings,
  };
};

describe("export → import into a fresh install", () => {
  it("restores every profile's library exactly", () => {
    const bundle = roundTrip(src.exportBundle());
    const dst = fresh();
    dst.createProfile({ name: "Me" }); // what first launch creates
    clock += 60_000;
    const res = dst.importBundle(bundle);
    expect(res.rejected).toBe(0);
    expect(res.replaced).toHaveLength(1); // the empty first-launch "Me"

    expect(dst.listProfiles().map((p) => p.name)).toEqual(["Me", "Kid"]);
    expect(view(dst, me)).toEqual(view(src, me));
    expect(view(dst, kid)).toEqual(view(src, kid));
    expect(dst.metaForProfile(me).map((m) => m.title)).toContain("The Matrix");
  });

  it("never exports PIN hashes", () => {
    const text = JSON.stringify(src.exportBundle());
    expect(text).not.toContain("scrypt$secret");
    const dst = fresh();
    dst.importBundle(roundTrip(src.exportBundle()));
    expect(dst.listProfiles().find((p) => p.id === kid).has_pin).toBe(false);
  });

  it("keeps a local PIN when importing over an existing profile", () => {
    const bundle = roundTrip(src.exportBundle());
    clock += 1000;
    src.importBundle(bundle);
    expect(src.getPinHash(kid)).toBe("scrypt$secret");
  });

  it("carries tombstones, so a deleted playlist stays deleted", () => {
    const bundle = roundTrip(src.exportBundle());
    expect(
      bundle.records.some((r) => r.op === "delete" && r.entity === "playlists"),
    ).toBe(true);
    const dst = fresh();
    dst.importBundle(bundle);
    expect(dst.listPlaylists(me).map((p) => p.name)).not.toContain(
      "Deleted later",
    );
  });
});

describe("import merges, it doesn't overwrite", () => {
  it("re-importing the same bundle changes nothing", () => {
    const bundle = roundTrip(src.exportBundle());
    const before = view(src, me);
    clock += 1000;
    const res = src.importBundle(bundle);
    expect(res.applied).toBe(0);
    expect(view(src, me)).toEqual(before);
  });

  it("newer local edits win over an older export", () => {
    const bundle = roundTrip(src.exportBundle());
    clock += 5000;
    src.renamePlaylist(friday, "Saturday");
    src.removeItem(friday, "movie:27205");
    src.importBundle(bundle);
    expect(src.listPlaylists(me).find((p) => p.id === friday).name).toBe(
      "Saturday",
    );
    expect(src.listItems(friday).map((i) => i.media_key)).toEqual([
      "movie:603",
    ]);
  });

  it("watch progress merges per field (§16.1.3), not by row", () => {
    const bundle = roundTrip(src.exportBundle());
    // Locally: a later non-playback write (completion of another title) is
    // irrelevant; what matters is a newer *older-played* row for 603.
    const dst = fresh();
    dst.importBundle(bundle);
    clock += 10_000;
    dst.setCompleted(me, movie(603), true); // finished it on this device
    dst.importBundle(bundle); // older export says 40% in progress
    expect(dst.getWatch(me, "movie:603")).toMatchObject({ completed: 1 });
  });

  it("rejects future-dated records instead of letting them win forever", () => {
    const bundle = roundTrip(src.exportBundle());
    const r = bundle.records.find(
      (x) => x.entity === "playlists" && x.id === friday,
    );
    r.ts = clock + 48 * 3600 * 1000;
    r.data.name = "From the future";
    const dst = fresh();
    const res = dst.importBundle(bundle);
    expect(res.rejected).toBeGreaterThan(0);
    expect(res.reasons["future-dated"]).toBe(1);
  });

  it("refuses files that aren't library exports, or are from a newer build", () => {
    expect(() => src.importBundle({ version: 1 })).toThrow(/Not a LunchBox/);
    expect(() =>
      src.importBundle({
        format: "lunchbox-tv-library",
        version: 2,
        records: [],
      }),
    ).toThrow(/newer version/);
  });

  it("doesn't replace a profile that has been used", () => {
    const dst = fresh();
    const mine = dst.createProfile({ name: "Me" }).id;
    dst.recordPlay(mine, movie(1));
    dst.importBundle(roundTrip(src.exportBundle()));
    expect(dst.listProfiles().map((p) => p.id)).toContain(mine);
  });
});

describe("upstream (v1) backups merge into the active profile", () => {
  it("adds watch data, watchlist items and settings without duplicates", () => {
    const payload = {
      watch: [
        {
          ...movie(603),
          progress: 80,
          completed: false,
          in_history: true,
          last_played: clock + 1,
        },
      ],
      watchlist: [movie(27205), movie(550)],
      settings: { searchHistory: ["fight club"] },
      meta: [{ ...movie(550), title: "Fight Club" }],
    };
    clock += 1000;
    const res = src.importLegacyInto(me, payload);
    expect(res.rejected).toBe(0);
    expect(
      src.listItems(src.watchlistIdFor(me)).map((i) => i.media_key),
    ).toEqual(["movie:27205", "movie:550"]);
    expect(src.getWatch(me, "movie:603")).toMatchObject({ progress: 80 });
    expect(src.getSettings(me)).toMatchObject({
      searchHistory: ["fight club"],
      tmdbLang: "de-DE",
    });
  });
});
