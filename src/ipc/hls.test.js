import { describe, it, expect } from "vitest";
const {
  parseAttrs,
  parseMaster,
  rewriteMaster,
  rewriteMedia,
  stripDisguise,
  capVariants,
  isMaster,
} = await import("./hls.js");

const MASTER = `#EXTM3U
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="aud",NAME="Japanese",LANGUAGE="ja",DEFAULT=YES,URI="audio/ja.m3u8"
#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="subs",NAME="English",LANGUAGE="en",URI="subs/en.m3u8"
#EXT-X-STREAM-INF:BANDWIDTH=800000,RESOLUTION=640x360,CODECS="avc1.4d401e,mp4a.40.2",AUDIO="aud"
low/index.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=5000000,RESOLUTION=1920x1080,AUDIO="aud"
https://cdn.example.com/hi/index.m3u8?sig=1
#EXT-X-STREAM-INF:BANDWIDTH=12000000,RESOLUTION=3840x2160
uhd.m3u8
#EXT-X-I-FRAME-STREAM-INF:BANDWIDTH=100000,URI="iframes.m3u8"
`;

const BASE = "https://host.example.com/path/master.m3u8";

describe("parseAttrs", () => {
  it("handles quoted commas", () => {
    expect(parseAttrs('A=1,B="x, y",C=z')).toEqual({
      A: "1",
      B: "x, y",
      C: "z",
    });
  });
});

describe("parseMaster", () => {
  it("reads variants and renditions with absolute URIs", () => {
    const { variants, media } = parseMaster(MASTER, BASE);
    expect(isMaster(MASTER)).toBe(true);
    expect(variants.map((v) => v.height)).toEqual([360, 1080, 2160]);
    expect(variants[0].uri).toBe(
      "https://host.example.com/path/low/index.m3u8",
    );
    expect(variants[1].uri).toBe("https://cdn.example.com/hi/index.m3u8?sig=1");
    expect(variants[0].codecs).toBe("avc1.4d401e,mp4a.40.2");
    expect(media).toHaveLength(2);
    expect(media[0]).toMatchObject({
      type: "AUDIO",
      language: "ja",
      isDefault: true,
    });
    expect(media[1].uri).toBe("https://host.example.com/path/subs/en.m3u8");
  });
});

describe("rewriteMaster", () => {
  it("maps every URI, drops trick-play and unkept variants", () => {
    const seen = [];
    const out = rewriteMaster(
      MASTER,
      BASE,
      (u, kind) => {
        seen.push(kind);
        return `R(${u})`;
      },
      (v) => v.index !== 2,
    );
    expect(out).toContain(
      'URI="R(https://host.example.com/path/audio/ja.m3u8)"',
    );
    expect(out).toContain("R(https://host.example.com/path/low/index.m3u8)");
    expect(out).not.toContain("uhd");
    expect(out).not.toContain("3840x2160");
    expect(out).not.toContain("I-FRAME");
    expect(seen).toEqual(["media", "media", "variant", "variant"]);
  });
});

describe("rewriteMedia", () => {
  it("renames disguised segments, totals the duration", () => {
    const text = `#EXTM3U
#EXT-X-TARGETDURATION:6
#EXT-X-KEY:METHOD=AES-128,URI="/k/key.bin"
#EXTINF:6.0,
seg-1.jpg
#EXTINF:4.5,
https://other.example.com/seg-2.js?x=1
#EXT-X-ENDLIST
`;
    const calls = [];
    const r = rewriteMedia(text, BASE, (u, kind, ext) => {
      calls.push([kind, ext]);
      return `R/${calls.length}.${ext}`;
    });
    expect(r.durationS).toBeCloseTo(10.5);
    expect(r.segments).toBe(2);
    expect(r.ended).toBe(true);
    expect(r.encrypted).toBe(true);
    expect(r.fmp4).toBe(false);
    expect(calls).toEqual([
      ["key", "key"],
      ["segment", "ts"],
      ["segment", "ts"],
    ]);
    expect(r.text).toContain('URI="R/1.key"');
    expect(r.text).toContain("R/2.ts");
  });

  it("uses .m4s with an init section, .vtt for subtitle segments", () => {
    const fm = rewriteMedia(
      `#EXTM3U\n#EXT-X-MAP:URI="init.mp4"\n#EXTINF:4,\na.bin\n`,
      BASE,
      (u, kind, ext) => `${kind}.${ext}`,
    );
    expect(fm.fmp4).toBe(true);
    expect(fm.text).toContain('URI="init.mp4"');
    expect(fm.text).toContain("segment.m4s");
    const vtt = rewriteMedia(
      `#EXTM3U\n#EXTINF:10,\nseg-1.vtt\n`,
      BASE,
      (u, kind, ext) => `${kind}.${ext}`,
    );
    expect(vtt.text).toContain("segment.vtt");
  });
});

describe("stripDisguise", () => {
  const ts = (n) => {
    const b = Buffer.alloc(188 * n);
    for (let i = 0; i < n; i++) b[i * 188] = 0x47;
    return b;
  };
  it("leaves a real TS segment alone", () => {
    const b = ts(4);
    expect(stripDisguise(b)).toBe(b);
  });
  it("cuts a fake image header", () => {
    const fake = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3,
    ]);
    const out = stripDisguise(Buffer.concat([fake, ts(4)]));
    expect(out.length).toBe(188 * 4);
    expect(out[0]).toBe(0x47);
  });
  it("returns non-TS data unchanged", () => {
    const b = Buffer.alloc(2000, 1);
    expect(stripDisguise(b)).toBe(b);
  });
});

describe("capVariants", () => {
  const v = [
    { height: 360 },
    { height: 1080 },
    { height: 2160 },
    { height: 0 },
  ];
  it("drops variants taller than the cap, keeps unknown heights", () => {
    expect(capVariants(v, 1080).map((x) => x.height)).toEqual([360, 1080, 0]);
  });
  it("keeps the shortest when nothing fits", () => {
    expect(capVariants([{ height: 2160 }, { height: 1440 }], 720)).toEqual([
      { height: 1440 },
    ]);
  });
  it("no cap keeps everything", () => {
    expect(capVariants(v, 0)).toBe(v);
  });
});
