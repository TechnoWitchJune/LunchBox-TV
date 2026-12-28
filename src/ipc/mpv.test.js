import { describe, it, expect, vi } from "vitest";
import { EventEmitter } from "node:events";

vi.mock("electron", () => ({
  ipcMain: { handle: vi.fn() },
  app: { on: vi.fn() },
}));
const { _chaptersFile, _allowed, _spawnArgs, _optValue, MpvClient } =
  await import("./mpv.js");

describe("chaptersFile", () => {
  it("fills the gaps around intro and credits", () => {
    const out = _chaptersFile(
      [
        { title: "Intro", start: 90, end: 180 },
        { title: "Credits", start: 1300, end: 1390 },
      ],
      1420,
    );
    const titles = [...out.matchAll(/title=(.*)/g)].map((m) => m[1]);
    expect(titles).toEqual([
      "Episode",
      "Intro",
      "Episode",
      "Credits",
      "Episode",
    ]);
    expect(out).toContain("START=90000\nEND=180000\ntitle=Intro");
    expect(out.startsWith(";FFMETADATA1\n")).toBe(true);
  });
  it("is null without chapters, and strips metadata syntax from titles", () => {
    expect(_chaptersFile([])).toBe(null);
    expect(_chaptersFile([{ title: "a=b\n[x]", start: 0 }], 10)).toContain(
      "title=a b [x]",
    );
  });
});

describe("allowed", () => {
  const relay = (u) => u.startsWith("http://127.0.0.1:1/t/");
  it.each([
    [["seek", 30, "relative"], true],
    [["seek", "30"], false],
    [["set_property", "pause", true], true],
    [["set_property", "aid", "2"], true],
    [["set_property", "aid", "no"], true],
    [["set_property", "input-ipc-server", "/tmp/x"], false],
    [["set_property", "sid", "a;b"], false],
    [["add", "volume", 10], true],
    [["cycle", "pause"], true],
    [["keypress", "DOWN"], true],
    [["keypress", "q"], false],
    [["script-message-to", "uosc", "open-menu", "{}"], true],
    [["script-message-to", "other", "open-menu", "{}"], false],
    [["script-binding", "uosc/flash-ui"], true],
    [["script-binding", "uosc/download-subtitles"], false],
    [["sub-add", "https://subs.example/a.vtt", "select", "English"], true],
    [["sub-add", "file:///etc/passwd"], false],
    [["sub-add", "http://127.0.0.1:1/t/a/u/1/x.vtt"], true],
    [["loadfile", "https://x"], false],
    [["run", "sh"], false],
    [["stop"], true],
    ["stop", false],
  ])("%j → %s", (args, ok) => {
    expect(_allowed(args, { isRelayUrl: relay })).toBe(ok);
  });
});

describe("spawnArgs", () => {
  it("passes the socket, config and safe options", () => {
    const a = _spawnArgs({
      socket: "/tmp/s.sock",
      config: "/c",
      fullscreen: false,
      bounds: { x: 1, y: 2, width: 800, height: 450 },
      hwdec: "auto-safe; rm",
      accent: "#ff8800",
    });
    expect(a).toContain("--input-ipc-server=/tmp/s.sock");
    expect(a).toContain("--config-dir=/c");
    expect(a).toContain("--geometry=800x450+1+2");
    expect(a).toContain("--hwdec=auto-safe");
    expect(a).toContain("--script-opts=uosc-color=foreground=ff8800");
    expect(a).not.toContain("--input-gamepad=yes");
    expect(_spawnArgs({ socket: "s", config: "c", gamepad: true })).toContain(
      "--input-gamepad=yes",
    );
  });
  it("escapes option values with %len%", () => {
    expect(_optValue("a,b")).toBe("%3%a,b");
  });
});

describe("MpvClient", () => {
  const fakeSock = () => {
    const s = new EventEmitter();
    s.written = [];
    s.setEncoding = () => {};
    s.write = (d) => s.written.push(JSON.parse(d));
    s.destroy = () => {};
    return s;
  };
  it("matches replies by request_id and passes events on", async () => {
    const sock = fakeSock();
    const c = new MpvClient(sock);
    const events = [];
    c.onEvent = (e) => events.push(e);
    const p = c.command("get_property", "pause");
    const { request_id } = sock.written[0];
    expect(sock.written[0].command).toEqual(["get_property", "pause"]);
    sock.emit(
      "data",
      `{"event":"property-change","name":"pause","data":true}\n{"request_id":${request_id},"error":"success","data":false}\n`,
    );
    expect(await p).toMatchObject({ error: "success", data: false });
    expect(events).toEqual([
      { event: "property-change", name: "pause", data: true },
    ]);
  });
  it("splits replies across chunks and fails pending calls on close", async () => {
    const sock = fakeSock();
    const c = new MpvClient(sock);
    const p = c.command("a");
    sock.emit("data", `{"request_id":1,"err`);
    sock.emit("data", `or":"success"}\n`);
    expect((await p).error).toBe("success");
    const q = c.command("b");
    sock.emit("close");
    expect((await q).error).toBe("closed");
  });
});
