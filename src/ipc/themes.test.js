import { describe, it, expect, vi } from "vitest";
import path from "path";

vi.mock("electron", () => ({
  app: {
    getPath: () => "/tmp",
    whenReady: () => new Promise(() => {}),
    on: vi.fn(),
  },
  ipcMain: { handle: vi.fn() },
  dialog: {},
  shell: {},
}));
const { _test } = await import("./themes.js");
const { inside, IMAGE_RE } = _test;

describe("backgrounds stay inside their folder", () => {
  const dir = "/data/backgrounds";
  it("allows a bare image name", () => {
    expect(inside(dir, "beach.jpg", IMAGE_RE)).toBe(
      path.join(dir, "beach.jpg"),
    );
    expect(inside(dir, "My Photo-2.webp", IMAGE_RE)).toBe(
      path.join(dir, "My Photo-2.webp"),
    );
  });
  it.each([
    "../secret.jpg",
    "sub/beach.jpg",
    "/etc/passwd",
    "..\\x.png",
    "https://tracker.example/p.png",
    ".hidden.png",
    "notes.txt",
    "",
    null,
  ])("refuses %s", (name) => {
    expect(inside(dir, name, IMAGE_RE)).toBe(null);
  });
});
