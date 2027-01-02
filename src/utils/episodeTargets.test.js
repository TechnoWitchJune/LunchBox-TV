// episodeTargets.js against TVPage's code from before it moved there (the
// oracle below is that code, verbatim but for the hooks), on real TMDB /
// AniList data (__fixtures__/episodeShows.json, tools/scenarios/
// capture-episode-fixtures.mjs): every shown season and episode of an anime
// split by AniList, anime with more AniList than TMDB seasons, an episode
// group show and a plain one.
import { describe, it, expect, vi, beforeEach } from "vitest";
import fixtures from "./__fixtures__/episodeShows.json";
import { buildAnilistSeasons, isAnimeContent } from "./api";
import { applyEpisodeMapping, buildEpisodeGroupMap } from "./episodeMappings";
import {
  realSeasons,
  usesAnilistSeasons,
  tmdbSeasonFor,
  groupSeasons,
  groupEpisodes,
  sliceAnilistEpisodes,
  sourceEpisode,
  anilistIdFor,
  loadShow,
  resolveEpisode,
} from "./episodeTargets";

// ── The oracle: TVPage (phase-4 aa79abc) ─────────────────────────────────────
function oldPage(show, selectedSeason) {
  const item = show.item;
  const d = show.details;
  const isAnime = isAnimeContent(item, d);
  const anilistData = show.anilistData;
  const built = isAnime ? buildAnilistSeasons(anilistData) : null;
  const anilistSeasons = built?.length ? built : null;
  const episodeGroupData = show.groupData;
  const episodeGroupMap = episodeGroupData
    ? buildEpisodeGroupMap(episodeGroupData)
    : null;

  const tmdbSeasons = (d.seasons || []).filter((s) => s.season_number > 0);
  const useAnilistSeasons =
    isAnime &&
    anilistSeasons?.length > 0 &&
    (tmdbSeasons.length <= 1 || anilistSeasons.length > tmdbSeasons.length);
  const episodeGroupSeasons = !episodeGroupData?.groups
    ? null
    : [...episodeGroupData.groups]
        .sort((a, b) => a.order - b.order)
        .map((g, i) => ({
          season_number: i + 1,
          name: g.name || `Season ${i + 1}`,
          episode_count: (g.episodes || []).length,
        }));
  const seasons = episodeGroupSeasons
    ? episodeGroupSeasons
    : useAnilistSeasons
      ? anilistSeasons.map((s) => ({
          season_number: s.seasonNum,
          name: s.title || `Season ${s.seasonNum}`,
          episode_count: s.episodes || 0,
        }))
      : tmdbSeasons; // (+ specials for non-anime; not played here)

  const tmdbSeasonToFetch =
    isAnime && anilistSeasons?.length > 0 && tmdbSeasons.length <= 1
      ? 1
      : selectedSeason;
  const seasonData = episodeGroupData
    ? null
    : show.seasons[tmdbSeasonToFetch] || null;

  const episodeGroupCurrentEpisodes = (() => {
    if (!episodeGroupData?.groups) return null;
    const sortedGroups = [...episodeGroupData.groups].sort(
      (a, b) => a.order - b.order,
    );
    const group = sortedGroups[selectedSeason - 1];
    if (!group) return null;
    return [...(group.episodes || [])]
      .sort((a, b) => a.order - b.order)
      .map((ep, i) => ({
        ...ep,
        episode_number: i + 1,
        _tmdbSeason: ep.season_number,
        _tmdbAbsolute: ep.episode_number,
      }));
  })();
  const getSeasonEpisodes = (rawEpisodes) => {
    if (!useAnilistSeasons || !rawEpisodes) return rawEpisodes;
    if (tmdbSeasons.length > 1) return rawEpisodes;
    let offset = 0;
    for (const s of anilistSeasons) {
      if (s.seasonNum < selectedSeason) offset += s.episodes || 0;
    }
    const count =
      anilistSeasons.find((s) => s.seasonNum === selectedSeason)?.episodes ||
      rawEpisodes.length;
    return rawEpisodes.slice(offset, offset + count).map((ep, i) => ({
      ...ep,
      episode_number: i + 1,
      _tmdbAbsolute: ep.episode_number,
    }));
  };
  const currentSeasonEpisodes =
    episodeGroupCurrentEpisodes ||
    getSeasonEpisodes(seasonData?.episodes) ||
    [];

  const playEp = (selectedEp) => {
    const playerEp = (() => {
      if (!selectedEp) return { season: selectedSeason, episode: undefined };
      const rawSeason = selectedEp._tmdbSeason ?? selectedSeason;
      const rawEpisode = selectedEp._tmdbAbsolute ?? selectedEp.episode_number;
      return applyEpisodeMapping(
        item.id,
        rawSeason,
        rawEpisode,
        episodeGroupMap,
      );
    })();
    const tmdbEpisodeIds =
      seasonData?.id &&
      selectedEp?.id &&
      seasonData.season_number === playerEp.season &&
      selectedEp.season_number === playerEp.season &&
      selectedEp.episode_number === playerEp.episode
        ? { seasonId: seasonData.id, episodeId: selectedEp.id }
        : null;
    const anilistId =
      anilistSeasons?.find((s) => s.seasonNum === selectedSeason)?.id ??
      anilistData?.id ??
      null;
    return {
      season: playerEp.season,
      episode: playerEp.episode,
      tvIds: tmdbEpisodeIds,
      anilistId,
      animeEpisode: selectedEp?.episode_number,
    };
  };
  return {
    seasons,
    tmdbSeasonToFetch,
    seasonData,
    episodes: currentSeasonEpisodes,
    playEp,
  };
}

// ── The same through episodeTargets.js ───────────────────────────────────────
function newPage(show, season) {
  const isAnime = isAnimeContent(show.item, show.details);
  const built = isAnime ? buildAnilistSeasons(show.anilistData) : null;
  const anilistSeasons = built?.length ? built : null;
  const tmdbSeasons = realSeasons(show.details);
  const ctx = { isAnime, anilistSeasons, tmdbSeasons };
  const groupMap = show.groupData ? buildEpisodeGroupMap(show.groupData) : null;
  const fetchS = tmdbSeasonFor({ ...ctx, season });
  const seasonData = show.groupData ? null : show.seasons[fetchS] || null;
  const episodes =
    groupEpisodes(show.groupData, season) ||
    sliceAnilistEpisodes(seasonData?.episodes, {
      useAnilist: usesAnilistSeasons(ctx),
      tmdbSeasonCount: tmdbSeasons.length,
      anilistSeasons,
      season,
    }) ||
    [];
  const seasons =
    groupSeasons(show.groupData) ||
    (usesAnilistSeasons(ctx)
      ? anilistSeasons.map((s) => ({
          season_number: s.seasonNum,
          name: s.title || `Season ${s.seasonNum}`,
          episode_count: s.episodes || 0,
        }))
      : tmdbSeasons);
  return {
    seasons,
    tmdbSeasonToFetch: fetchS,
    seasonData,
    episodes,
    playEp: (ep) => ({
      ...sourceEpisode({
        tmdbId: show.item.id,
        ep,
        season,
        groupMap,
        seasonData,
      }),
      anilistId: anilistIdFor({
        anilistSeasons,
        anilistData: show.anilistData,
        season,
      }),
      animeEpisode: ep?.episode_number,
    }),
  };
}

const shows = fixtures.shows;

describe("episodeTargets: same as TVPage's own code", () => {
  for (const show of shows) {
    it(`${show.item.name} (${show.what})`, () => {
      const first = oldPage(show, 1);
      expect(newPage(show, 1).seasons).toEqual(first.seasons);
      let checked = 0;
      for (const s of first.seasons) {
        const n = s.season_number;
        const a = oldPage(show, n);
        const b = newPage(show, n);
        expect(b.tmdbSeasonToFetch).toBe(a.tmdbSeasonToFetch);
        expect(b.episodes.map((e) => e.episode_number)).toEqual(
          a.episodes.map((e) => e.episode_number),
        );
        for (let i = 0; i < a.episodes.length; i++) {
          expect(b.playEp(b.episodes[i])).toEqual(a.playEp(a.episodes[i]));
          checked++;
        }
        expect(b.playEp(null)).toEqual(a.playEp(null));
      }
      expect(checked).toBeGreaterThan(5);
    });
  }

  it("covers each kind of numbering", () => {
    const kinds = shows.map((s) => {
      const isAnime = isAnimeContent(s.item, s.details);
      const ani = isAnime ? buildAnilistSeasons(s.anilistData) : null;
      const ctx = {
        isAnime,
        anilistSeasons: ani,
        tmdbSeasons: realSeasons(s.details),
      };
      if (s.groupData) return "group";
      if (usesAnilistSeasons(ctx))
        return ctx.tmdbSeasons.length <= 1 ? "anilist-split" : "anilist-more";
      return isAnime ? "anime-tmdb" : "plain";
    });
    expect(kinds).toContain("group");
    expect(kinds).toContain("anilist-split");
    expect(kinds).toContain("plain");
  });
});

// ── loadShow / resolveEpisode fetch the same (api mocked on the fixtures) ────
vi.mock("./api", async (orig) => {
  const real = await orig();
  return {
    ...real,
    tmdbFetch: vi.fn(),
    fetchAnilistData: vi.fn(),
    fetchEpisodeGroup: vi.fn(),
  };
});
const api = await import("./api");

describe("loadShow + resolveEpisode", () => {
  beforeEach(() => vi.clearAllMocks());
  for (const show of shows) {
    it(`${show.item.name}: every episode as the page plays it`, async () => {
      api.tmdbFetch.mockImplementation(async (p) => {
        if (p === `/tv/${show.item.id}`) return show.details;
        const m = p.match(/\/season\/(\d+)$/);
        if (m) return show.seasons[m[1]];
        throw new Error("unexpected " + p);
      });
      api.fetchAnilistData.mockResolvedValue(show.anilistData);
      api.fetchEpisodeGroup.mockResolvedValue(show.groupData);
      const loaded = await loadShow(show.item, "key");
      const first = oldPage(show, 1);
      for (const s of first.seasons) {
        const page = oldPage(show, s.season_number);
        for (const ep of page.episodes) {
          const r = await resolveEpisode(
            loaded,
            s.season_number,
            ep.episode_number,
            "key",
          );
          const want = page.playEp(ep);
          expect({
            season: r.season,
            episode: r.episode,
            tvIds: r.tvIds,
            anilistId: r.anilistId,
            animeEpisode: r.animeEpisode,
          }).toEqual(want);
        }
      }
      expect(
        await resolveEpisode(
          loaded,
          first.seasons[0].season_number,
          9999,
          "key",
        ),
      ).toBeNull();
    });
  }
});
