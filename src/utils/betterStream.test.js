import { describe, it, expect } from "vitest";
import {
  speedBand,
  watchKey,
  pickBetter,
  parseMaster,
  parseMedia,
  pickVariant,
  speedTest,
  currentStream,
  compareCap,
  isTop,
} from "./betterStream";

describe("speedBand", () => {
  it("bands × real time", () => {
    expect(speedBand(1.3)).toBe(0);
    expect(speedBand(2)).toBe(1);
    expect(speedBand(8)).toBe(2);
    expect(speedBand(null)).toBe(null);
  });
});

describe("pickBetter", () => {
  const cur = { height: 720, x: 1.3, stalls: 0 }; // DeVideoSrc-like
  it("a 1080p that keeps up beats a 720p that stutters", () => {
    const best = pickBetter(cur, [
      { sourceId: "a", height: 1080, x: 9 },
      { sourceId: "b", height: 720, x: 14 },
    ]);
    expect(best.sourceId).toBe("a");
  });
  it("a 720p that plays beats a 1080p that stutters", () => {
    const best = pickBetter({ height: 1080, x: 1.1 }, [
      { sourceId: "b", height: 720, x: 8 },
    ]);
    expect(best.sourceId).toBe("b");
  });
  it("no switch for the same picture and band (noise)", () => {
    expect(
      pickBetter({ height: 1080, x: 7 }, [
        { sourceId: "a", height: 1080, x: 20 },
      ]),
    ).toBe(null);
  });
  it("4K counts as the screen's 1080p", () => {
    expect(
      pickBetter({ height: 1080, x: 7 }, [
        { sourceId: "a", height: 2160, x: 7 },
      ]),
    ).toBe(null);
    expect(
      pickBetter(
        { height: 1080, x: 7 },
        [{ sourceId: "a", height: 2160, x: 7 }],
        { cap: 2160 },
      )?.sourceId,
    ).toBe("a");
  });
  it("stalls make what's playing poor", () => {
    expect(
      pickBetter({ height: 1080, x: 7, stalls: 3 }, [
        { sourceId: "a", height: 1080, x: 5 },
      ])?.sourceId,
    ).toBe("a");
  });
  it("the minimum: only streams that meet it, unless none does", () => {
    const opts = { min: 1080 };
    expect(
      pickBetter(
        { height: 720, x: 9 },
        [
          { sourceId: "a", height: 720, x: 30 },
          { sourceId: "b", height: 1080, x: 2 },
        ],
        opts,
      )?.sourceId,
    ).toBe("b");
    expect(watchKey({ height: 720, x: 9 }, opts)[0]).toBe(0);
    // Nothing meets it: the best there is.
    expect(
      pickBetter(
        { height: 480, x: 1 },
        [{ sourceId: "a", height: 720, x: 9 }],
        opts,
      )?.sourceId,
    ).toBe("a");
  });
  it("ties go to the more reliable, then the faster", () => {
    const best = pickBetter({ height: 720, x: 2 }, [
      { sourceId: "a", height: 1080, x: 20, rate: 0.5 },
      { sourceId: "b", height: 1080, x: 6, rate: 0.8 },
    ]);
    expect(best.sourceId).toBe("b");
  });
  it("nothing found: null", () => {
    expect(pickBetter(cur, [])).toBe(null);
  });
});

describe("isTop", () => {
  it("at the cap, good band, measured", () => {
    expect(isTop({ height: 2160, x: 8 })).toBe(true);
    expect(isTop({ height: 1080, x: 2 })).toBe(false);
    expect(isTop({ height: 720, x: 9 })).toBe(false);
    expect(isTop({ height: 720, x: 9 }, { cap: 720 })).toBe(true);
    expect(isTop({ height: 1080, x: null })).toBe(false);
  });
});

describe("playlists", () => {
  const master = `#EXTM3U
#EXT-X-STREAM-INF:BANDWIDTH=6000000,RESOLUTION=1920x1080
v1080.m3u8
#EXT-X-STREAM-INF:AVERAGE-BANDWIDTH=1,BANDWIDTH=2800000,RESOLUTION=1280x720
v720.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=20000000,RESOLUTION=3840x2160
v2160.m3u8`;
  it("parses a master and picks the variant under the cap", () => {
    const v = parseMaster(master, "http://127.0.0.1:1/t/a/master.m3u8");
    expect(v.map((x) => [x.height, x.bandwidth])).toEqual([
      [1080, 6000000],
      [720, 2800000],
      [2160, 20000000],
    ]);
    expect(v[0].uri).toBe("http://127.0.0.1:1/t/a/v1080.m3u8");
    expect(pickVariant(v, 1080).height).toBe(1080);
    expect(pickVariant(v, 480).height).toBe(720); // none fits: the smallest
  });
  it("parses a media playlist", () => {
    const s = parseMedia(
      "#EXTM3U\n#EXTINF:6.0,\na.ts\n#EXTINF:4.5,\nb.ts\n#EXT-X-ENDLIST",
      "http://h/x/p.m3u8",
    );
    expect(s).toEqual([
      { uri: "http://h/x/a.ts", d: 6 },
      { uri: "http://h/x/b.ts", d: 4.5 },
    ]);
  });
});

describe("speedTest", () => {
  it("times segments of the variant under the cap", async () => {
    const media =
      "#EXTM3U\n" +
      Array.from({ length: 10 }, (_, i) => `#EXTINF:6,\ns${i}.ts`).join("\n");
    const seen = [];
    const fetchFn = async (u) => {
      seen.push(u.split("/").pop());
      const body = u.endsWith("master.m3u8")
        ? "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=5000000,RESOLUTION=1920x1080\nhd.m3u8\n#EXT-X-STREAM-INF:BANDWIDTH=9000000,RESOLUTION=3840x2160\nuhd.m3u8"
        : u.endsWith(".m3u8")
          ? media
          : "x".repeat(1000);
      return {
        ok: true,
        text: async () => body,
        arrayBuffer: async () => new ArrayBuffer(body.length),
      };
    };
    const r = await speedTest("http://127.0.0.1:1/t/a/master.m3u8", {
      fetchFn,
      random: () => 0.5,
    });
    expect(r.height).toBe(1080);
    expect(r.x).toBeGreaterThan(0);
    // 7 possible starts × 0.5 → from s3
    expect(seen).toEqual(["master.m3u8", "hd.m3u8", "s3.ts", "s4.ts", "s5.ts"]);
  });
  it("out of time: scores what it downloaded (slow)", async () => {
    const media =
      "#EXTM3U\n" +
      Array.from({ length: 10 }, (_, i) => `#EXTINF:6,\ns${i}.ts`).join("\n");
    let n = 0;
    const fetchFn = (u, { signal }) =>
      u.endsWith(".m3u8")
        ? Promise.resolve({ ok: true, text: async () => media })
        : n++ === 0
          ? Promise.resolve({
              ok: true,
              arrayBuffer: async () => new ArrayBuffer(10),
            })
          : new Promise((_, rej) =>
              signal.addEventListener("abort", () => rej(new Error("aborted"))),
            );
    const r = await speedTest("http://x/p.m3u8", { fetchFn, limitMs: 100 });
    expect(r.slow).toBe(true);
    expect(r.x).toBeGreaterThan(0);
    expect(r.x).toBeLessThan(1000);
  });
  it("reports an error", async () => {
    const r = await speedTest("http://x/m.m3u8", {
      fetchFn: async () => ({ ok: false, status: 404 }),
    });
    expect(r.error).toBe("HTTP 404");
  });
});

describe("currentStream", () => {
  it("measures hls.js's estimate against the shown level", () => {
    expect(
      currentStream({
        levels: [
          { height: 2160, bitrate: 20e6 },
          { height: 1080, bitrate: 6e6 },
        ],
        bandwidth: 12e6,
        stalls: 1,
      }),
    ).toEqual({ height: 1080, x: 2, stalls: 1 });
    expect(currentStream({ levels: [], videoHeight: 800 })).toEqual({
      height: 800,
      x: null,
      stalls: 0,
    });
  });
  it("compareCap", () => {
    expect(compareCap(0)).toBe(1080);
    expect(compareCap(720)).toBe(720);
  });
});
