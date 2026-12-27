import { describe, it, expect } from "vitest";
import {
  movieAction,
  seriesAction,
  airedEpisodes,
  actionLabel,
} from "./primaryAction.js";

const mv = (id, f = {}) => ({
  [`movie:${id}`]: {
    media_key: `movie:${id}`,
    media_type: "movie",
    tmdb_id: id,
    season: null,
    episode: null,
    position_s: 0,
    duration_s: 0,
    progress: 0,
    completed: 0,
    completed_at: 0,
    position_at: 0,
    last_played: 0,
    ...f,
  },
});

const ep = (id, s, e, f = {}) => ({
  [`tv:${id}:s${s}e${e}`]: {
    media_key: `tv:${id}:s${s}e${e}`,
    media_type: "tv",
    tmdb_id: id,
    season: s,
    episode: e,
    position_s: 0,
    duration_s: 0,
    progress: 0,
    completed: 0,
    completed_at: 0,
    position_at: 0,
    last_played: 0,
    ...f,
  },
});
const fin = (at) => ({ completed: 1, completed_at: at, last_played: at });

// 2 seasons × 3 episodes, S2E3 not aired yet.
const details = {
  seasons: [
    { season_number: 0, episode_count: 4 },
    { season_number: 1, episode_count: 3 },
    { season_number: 2, episode_count: 3 },
  ],
  last_episode_to_air: { season_number: 2, episode_number: 2 },
};

describe("movieAction", () => {
  it("play when never started", () => {
    expect(movieAction({}, 1)).toEqual({ kind: "play" });
  });
  it("resume with minutes left", () => {
    const w = mv(1, { position_s: 600, duration_s: 3000, last_played: 5 });
    expect(movieAction(w, 1)).toEqual({
      kind: "resume",
      seconds: 600,
      minutesLeft: 40,
    });
  });
  it("watch again once finished", () => {
    expect(movieAction(mv(1, fin(5)), 1)).toEqual({ kind: "watchAgain" });
  });
  it("a rewatch in progress resumes", () => {
    const w = mv(1, {
      ...fin(5),
      position_s: 60,
      position_at: 9,
      progress: 2,
      duration_s: 6000,
    });
    expect(movieAction(w, 1).kind).toBe("resume");
  });
});

describe("airedEpisodes", () => {
  it("skips specials and stops at the last aired", () => {
    expect(airedEpisodes(details)).toEqual([
      { season: 1, episode: 1 },
      { season: 1, episode: 2 },
      { season: 1, episode: 3 },
      { season: 2, episode: 1 },
      { season: 2, episode: 2 },
    ]);
  });
});

describe("seriesAction", () => {
  it("play the first episode when never started", () => {
    expect(seriesAction({}, 7, details)).toEqual({
      kind: "play",
      season: 1,
      episode: 1,
    });
  });
  it("resume the episode in progress", () => {
    const w = {
      ...ep(7, 1, 1, fin(1)),
      ...ep(7, 1, 2, { position_s: 300, duration_s: 1800, last_played: 2 }),
    };
    expect(seriesAction(w, 7)).toMatchObject({
      kind: "resume",
      season: 1,
      episode: 2,
      minutesLeft: 25,
    });
  });
  it("play next across a season boundary", () => {
    const w = { ...ep(7, 1, 3, fin(3)) };
    expect(seriesAction(w, 7, details)).toEqual({
      kind: "playNext",
      season: 2,
      episode: 1,
    });
  });
  it("skips episodes already marked watched", () => {
    const w = { ...ep(7, 1, 1, fin(5)), ...ep(7, 1, 2, fin(1)) };
    expect(seriesAction(w, 7, details)).toMatchObject({
      kind: "playNext",
      season: 1,
      episode: 3,
    });
  });
  it("caught up with a gap → the first unwatched", () => {
    const w = { ...ep(7, 2, 2, fin(5)), ...ep(7, 1, 1, fin(1)) };
    expect(seriesAction(w, 7, details)).toEqual({
      kind: "play",
      season: 1,
      episode: 2,
    });
  });
  it("everything aired watched → watch again from the start", () => {
    let w = {};
    for (const a of airedEpisodes(details))
      w = {
        ...w,
        ...ep(7, a.season, a.episode, fin(a.season * 10 + a.episode)),
      };
    expect(seriesAction(w, 7, details)).toEqual({
      kind: "watchAgain",
      season: 1,
      episode: 1,
    });
  });
  it("without details, only play / resume", () => {
    expect(seriesAction(ep(7, 1, 3, fin(3)), 7).kind).toBe("play");
  });
  it("ignores other shows", () => {
    const w = ep(8, 1, 1, { position_s: 10, last_played: 1 });
    expect(seriesAction(w, 7, details).kind).toBe("play");
  });
});

describe("actionLabel", () => {
  const t = (k, o = {}) =>
    ({
      "actions.play": "Play",
      "actions.resume": "Resume",
      "actions.watchAgain": "Watch again",
      "actions.playNext": `Play next: ${o.ep}`,
      "actions.episodeCode": `S${o.s}:E${o.e}`,
      "actions.minutesLeft": `${o.count} min left`,
    })[k];
  it("long labels", () => {
    expect(actionLabel({ kind: "play", season: 1, episode: 1 }, t)).toBe(
      "Play S1:E1",
    );
    expect(
      actionLabel(
        { kind: "resume", season: 1, episode: 2, minutesLeft: 23 },
        t,
      ),
    ).toBe("Resume S1:E2 · 23 min left");
    expect(actionLabel({ kind: "resume", minutesLeft: 42 }, t)).toBe(
      "Resume · 42 min left",
    );
    expect(actionLabel({ kind: "playNext", season: 1, episode: 3 }, t)).toBe(
      "Play next: S1:E3",
    );
    expect(actionLabel({ kind: "watchAgain" }, t)).toBe("Watch again");
  });
  it("short labels are just Play / Resume", () => {
    expect(
      actionLabel({ kind: "resume", minutesLeft: 3 }, t, { short: true }),
    ).toBe("Resume");
    expect(actionLabel({ kind: "playNext" }, t, { short: true })).toBe("Play");
  });
});
