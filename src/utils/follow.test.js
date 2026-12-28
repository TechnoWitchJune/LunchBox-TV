import { describe, expect, it } from "vitest";
import {
  dayOf,
  daysSince,
  followNews,
  followedTitles,
  isUnreleased,
  markAnnounced,
  markAsked,
  newsKeys,
  newsToastText,
  setDismissed,
  unannounced,
  wasAsked,
} from "./follow";

const NOW = new Date(2026, 11, 27, 12).getTime(); // 27 Dec 2026, noon
const at = (y, m, d) => new Date(y, m - 1, d, 9).getTime();

describe("isUnreleased", () => {
  it("is a movie before its release date, a series before it airs", () => {
    expect(
      isUnreleased(
        { media_type: "movie", release_date: "2027-03-01" },
        null,
        NOW,
      ),
    ).toBe(true);
    expect(
      isUnreleased(
        { media_type: "movie", release_date: "2026-12-27" },
        null,
        NOW,
      ),
    ).toBe(false);
    expect(
      isUnreleased(
        { media_type: "tv", first_air_date: "2027-01-09" },
        null,
        NOW,
      ),
    ).toBe(true);
    expect(
      isUnreleased(
        { media_type: "tv", first_air_date: "2010-01-01" },
        null,
        NOW,
      ),
    ).toBe(false);
  });
  it("uses TMDB details: a dateless movie not Released, a series with nothing aired", () => {
    expect(
      isUnreleased({ media_type: "movie" }, { status: "In Production" }, NOW),
    ).toBe(true);
    expect(
      isUnreleased({ media_type: "movie" }, { status: "Released" }, NOW),
    ).toBe(false);
    expect(
      isUnreleased({ media_type: "tv" }, { last_episode_to_air: null }, NOW),
    ).toBe(true);
    expect(
      isUnreleased(
        { media_type: "tv" },
        {
          last_episode_to_air: { air_date: "2020-01-01" },
          first_air_date: "2020-01-01",
        },
        NOW,
      ),
    ).toBe(false);
  });
});

describe("followedTitles", () => {
  const liked = [
    { media_key: "tv:1", tmdb_id: 1, media_type: "tv", added: at(2026, 6, 1) },
    {
      media_key: "movie:2",
      tmdb_id: 2,
      media_type: "movie",
      added: at(2026, 6, 1),
    },
    { media_key: "tv:3", tmdb_id: 3, media_type: "tv", added: at(2026, 6, 1) },
  ];
  const notify = [
    {
      media_key: "movie:9",
      tmdb_id: 9,
      media_type: "movie",
      added: at(2026, 12, 1),
    },
  ];
  it("liked series and Notify-me titles, not liked movies or muted series", () => {
    const f = followedTitles({ liked, notify, mute: [{ media_key: "tv:3" }] });
    expect(f.map((x) => [x.media_key, x.via])).toEqual([
      ["movie:9", "notify"],
      ["tv:1", "liked"],
    ]);
  });
  it("a title on both lists keeps the earliest follow date", () => {
    const f = followedTitles({
      liked: [
        {
          media_key: "tv:1",
          tmdb_id: 1,
          media_type: "tv",
          added: at(2026, 1, 1),
        },
      ],
      notify: [
        {
          media_key: "tv:1",
          tmdb_id: 1,
          media_type: "tv",
          added: at(2025, 1, 1),
        },
      ],
    });
    expect(f).toHaveLength(1);
    expect(f[0].since).toBe(at(2025, 1, 1));
  });
});

describe("followNews", () => {
  const show = {
    media_key: "tv:1",
    tmdb_id: 1,
    media_type: "tv",
    since: at(2026, 12, 10),
  };
  const info = {
    "tv:1": {
      title: "Show",
      episodes: [
        { season: 2, episode: 1, name: "Old", airDate: "2026-12-03" },
        { season: 2, episode: 2, name: "Followed day", airDate: "2026-12-10" },
        { season: 2, episode: 3, name: "New A", airDate: "2026-12-17" },
        { season: 2, episode: 4, name: "New B", airDate: "2026-12-24" },
        { season: 2, episode: 5, name: "Next", airDate: "2026-12-31" },
      ],
      next: { season: 2, episode: 5, airDate: "2026-12-31" },
    },
    "movie:9": { title: "Soon", releaseDate: "2026-12-20", status: "Released" },
    "movie:8": {
      title: "Later",
      releaseDate: "2027-03-01",
      status: "Post Production",
    },
  };
  const movie = (id, since) => ({
    media_key: `movie:${id}`,
    tmdb_id: id,
    media_type: "movie",
    since,
  });

  it("only episodes that aired after the follow, up to today, oldest first", () => {
    const { fresh, upcoming } = followNews([show], info, {}, {}, NOW);
    expect(fresh).toHaveLength(1);
    expect(fresh[0].episodes.map((e) => e.name)).toEqual(["New A", "New B"]);
    expect(fresh[0].key).toBe("tv:1:s2e3");
    expect(upcoming).toEqual([
      expect.objectContaining({
        media_key: "tv:1",
        season: 2,
        episode: 5,
        airDate: "2026-12-31",
      }),
    ]);
  });

  it("an episode clears at 75% watched (or marked watched), or when dismissed", () => {
    const watch = {
      "tv:1:s2e3": { progress: 75 },
      "tv:1:s2e4": { progress: 40 },
    };
    let { fresh } = followNews([show], info, watch, {}, NOW);
    expect(fresh[0].episodes.map((e) => e.name)).toEqual(["New B"]);
    ({ fresh } = followNews(
      [show],
      info,
      { "tv:1:s2e4": { completed: 1 } },
      setDismissed({}, ["tv:1:s2e3"], true, NOW),
      NOW,
    ));
    expect(fresh).toEqual([]);
  });

  it("a followed movie is news once released; unreleased it's coming up", () => {
    const { fresh, upcoming } = followNews(
      [movie(9, at(2026, 11, 1)), movie(8, at(2026, 11, 1))],
      info,
      {},
      {},
      NOW,
    );
    expect(fresh.map((f) => f.media_key)).toEqual(["movie:9"]);
    expect(upcoming.map((u) => [u.media_key, u.airDate])).toEqual([
      ["movie:8", "2027-03-01"],
    ]);
    const seen = followNews(
      [movie(9, at(2026, 11, 1))],
      info,
      { "movie:9": { progress: 80 } },
      {},
      NOW,
    );
    expect(seen.fresh).toEqual([]);
  });

  it("a movie already out when followed isn't news", () => {
    expect(
      followNews([movie(9, at(2026, 12, 25))], info, {}, {}, NOW).fresh,
    ).toEqual([]);
  });

  it("newest news first; upcoming soonest first", () => {
    const { fresh, upcoming } = followNews(
      [movie(9, at(2026, 11, 1)), show, movie(8, at(2026, 11, 1))],
      info,
      {},
      {},
      NOW,
    );
    expect(fresh.map((f) => f.media_key)).toEqual(["tv:1", "movie:9"]);
    expect(upcoming.map((u) => u.media_key)).toEqual(["tv:1", "movie:8"]);
  });
});

describe("announcing and asking", () => {
  const fresh = [
    {
      media_key: "tv:1",
      episodes: [{ key: "tv:1:s2e3" }, { key: "tv:1:s2e4" }],
      key: "tv:1:s2e3",
    },
    { media_key: "movie:9", key: "movie:9" },
  ];
  it("each item is announced once", () => {
    expect(newsKeys(fresh)).toEqual(["tv:1:s2e3", "tv:1:s2e4", "movie:9"]);
    let state = {};
    expect(unannounced(fresh, state)).toHaveLength(2);
    state = markAnnounced(state, fresh, NOW);
    expect(unannounced(fresh, state)).toEqual([]);
    const more = [
      { ...fresh[0], episodes: [...fresh[0].episodes, { key: "tv:1:s2e5" }] },
    ];
    expect(unannounced(more, state)).toHaveLength(1);
  });
  it("old marks are pruned", () => {
    const state = markAnnounced(
      { notified: { old: NOW - 400 * 86400000 } },
      [],
      NOW,
    );
    expect(state.notified).toEqual({});
  });
  it("the like prompt is asked once per show", () => {
    expect(wasAsked({}, "tv:1")).toBe(false);
    expect(wasAsked(markAsked({}, "tv:1", NOW), "tv:1")).toBe(true);
  });
  it("dayOf reads TMDB dates as local days", () => {
    expect(dayOf("2026-12-27")).toBe(new Date(2026, 11, 27).getTime());
    expect(dayOf("")).toBeNull();
  });
});

it("the startup toast names one item or counts several", () => {
  const t = (k, o = {}) =>
    ({
      "actions.episodeCode": `S${o.s}:E${o.e}`,
      "library.news.toastOne": `New episode of ${o.title}: ${o.code}`,
      "library.news.toastMovie": `${o.title} is out now`,
      "library.news.toastMany": `${o.count} new, incl. ${o.title}`,
    })[k];
  const ep = {
    media_key: "tv:1",
    title: "Show",
    episodes: [{ season: 1, episode: 2, key: "tv:1:s1e2" }],
  };
  const two = {
    ...ep,
    episodes: [...ep.episodes, { season: 1, episode: 3, key: "tv:1:s1e3" }],
  };
  const mv = { media_key: "movie:2", title: "Film" };
  expect(newsToastText([ep], t)).toBe("New episode of Show: S1:E2");
  expect(newsToastText([mv], t)).toBe("Film is out now");
  expect(newsToastText([two, mv], t)).toBe("3 new, incl. Show");
});

it("daysSince counts calendar days, whatever the time of day", () => {
  const evening = new Date(2026, 11, 27, 20, 29).getTime();
  expect(daysSince("2026-12-27", evening)).toBe(0);
  expect(daysSince("2026-12-26", evening)).toBe(1);
  expect(daysSince("2026-12-25", evening)).toBe(2);
});
