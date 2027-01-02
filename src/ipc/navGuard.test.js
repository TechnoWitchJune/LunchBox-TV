import { describe, it, expect } from "vitest";
import { siteOf, leavesSite, framesAway, installNavGuard } from "./navGuard.js";

describe("siteOf", () => {
  it("reduces a host to its site", () => {
    expect(siteOf("https://embed.vidrift.net/embed/tv/1/1/1")).toBe(
      "vidrift.net",
    );
    expect(siteOf("https://aether.st/media/tmdb-tv-1/1/1")).toBe("aether.st");
    expect(siteOf("https://a.b.example.co.uk/x")).toBe("example.co.uk");
    expect(siteOf("http://127.0.0.1:5000/player")).toBe("127.0.0.1");
    expect(siteOf("about:blank")).toBeNull();
    expect(siteOf("not a url")).toBeNull();
  });
});

describe("leavesSite", () => {
  it("blocks an ad sending the player to another site (Aether → viator)", () => {
    expect(
      leavesSite(
        "https://aether.st/media/tmdb-tv-98410/9/1",
        "https://www.viator.com/?pid=P00230118&mcid=42383",
      ),
    ).toBe(true);
  });
  it("allows moving within the site, subdomains included", () => {
    expect(
      leavesSite("https://vidfast.vc/tv/1/1/1", "https://vidfast.vc/tv/1/1/2"),
    ).toBe(false);
    expect(
      leavesSite("https://vidrift.net/a", "https://embed.vidrift.net/b"),
    ).toBe(false);
  });
  it("doesn't judge non-web pages or targets", () => {
    expect(leavesSite("about:blank", "https://x.com")).toBe(false);
    expect(leavesSite("https://x.com", "about:blank")).toBe(false);
    expect(leavesSite("https://x.com", "blob:https://x.com/1")).toBe(false);
  });
});

describe("installNavGuard", () => {
  const fakeWc = (url) => {
    const handlers = {};
    return {
      getURL: () => url,
      on: (ev, fn) => (handlers[ev] = fn),
      fire: (to) => {
        let prevented = false;
        handlers["will-navigate"](
          { preventDefault: () => (prevented = true) },
          to,
        );
        return prevented;
      },
    };
  };
  it("prevents off-site page navigations and reports them", () => {
    const wc = fakeWc("https://aether.st/media/x");
    const blocked = [];
    installNavGuard(wc, (from, to) => blocked.push([from, to]));
    expect(wc.fire("https://www.viator.com/?pid=1")).toBe(true);
    expect(wc.fire("https://aether.st/media/y")).toBe(false);
    expect(blocked).toEqual([
      ["https://aether.st/media/x", "https://www.viator.com/?pid=1"],
    ]);
  });
});

describe("framesAway (inner frames)", () => {
  const top = "https://vidsrc.to/embed/movie/603";
  it("blocks a player frame sending itself to an ad (VidSrc, 2027-01-01)", () => {
    expect(
      framesAway({
        fromUrl: "https://player.vidmario.net/embed/movie/1003596",
        toUrl: "https://fw.liasingskidi.rest/cx/SH0X",
        topUrl: top,
        bySelf: true,
      }),
    ).toBe(true);
  });
  it("allows a parent loading a frame, even cross-site (how players load)", () => {
    expect(
      framesAway({
        fromUrl: "https://stellardraftnexus.com/embed/p/movie/603",
        toUrl: "https://keepfast.st/embed/multi/movie/603",
        topUrl: top,
        bySelf: false,
      }),
    ).toBe(false);
  });
  it("allows new / blank frames, same-site moves and the top page's site", () => {
    const o = { topUrl: top, bySelf: true };
    expect(framesAway({ ...o, fromUrl: "", toUrl: "https://ads.x.com/" })).toBe(
      false,
    );
    expect(
      framesAway({ ...o, fromUrl: "about:blank", toUrl: "https://ads.x.com/" }),
    ).toBe(false);
    expect(
      framesAway({
        ...o,
        fromUrl: "https://a.p.net/1",
        toUrl: "https://b.p.net/2",
      }),
    ).toBe(false);
    expect(
      framesAway({
        ...o,
        fromUrl: "https://p.net/1",
        toUrl: "https://vidsrc.to/x",
      }),
    ).toBe(false);
    expect(
      framesAway({
        ...o,
        fromUrl: "https://p.net/1",
        toUrl: "data:text/html,x",
      }),
    ).toBe(false);
  });
});

describe("installNavGuard (inner frames)", () => {
  const F = (id, url, parent = null) => ({
    processId: 1,
    routingId: id,
    url,
    parent,
  });
  const setup = () => {
    const handlers = {};
    const wc = {
      getURL: () => "https://vidsrc.to/embed/movie/603",
      on: (ev, fn) => (handlers[ev] = fn),
    };
    const blocked = [];
    installNavGuard(wc, (from, to, o) => blocked.push([from, to, o]));
    const fire = (e) => {
      let prevented = false;
      handlers["will-frame-navigate"]({
        ...e,
        preventDefault: () => (prevented = true),
      });
      return prevented;
    };
    return { fire, blocked };
  };
  const mid = F(2, "https://stellardraftnexus.com/embed/p/movie/603");
  const player = F(3, "https://player.vidmario.net/embed/movie/603", mid);
  it("stops a frame navigating itself off-site, and reports it", () => {
    const { fire, blocked } = setup();
    expect(
      fire({
        isMainFrame: false,
        frame: player,
        initiator: player,
        url: "https://fw.liasingskidi.rest/cx",
      }),
    ).toBe(true);
    expect(blocked[0][2]).toEqual({ frame: true });
  });
  it("lets the parent navigate its child frame anywhere", () => {
    const { fire } = setup();
    expect(
      fire({
        isMainFrame: false,
        frame: player,
        initiator: mid,
        url: "https://keepfast.st/embed",
      }),
    ).toBe(false);
  });
  it("leaves main-frame navigations to will-navigate", () => {
    const { fire } = setup();
    expect(
      fire({
        isMainFrame: true,
        frame: null,
        initiator: null,
        url: "https://viator.com/",
      }),
    ).toBe(false);
  });
});
