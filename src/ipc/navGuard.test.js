import { describe, it, expect } from "vitest";
import { siteOf, leavesSite, installNavGuard } from "./navGuard.js";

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
