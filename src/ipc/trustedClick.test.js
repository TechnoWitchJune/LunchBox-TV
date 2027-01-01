import { describe, it, expect, vi } from "vitest";
import { clickAt } from "./trustedClick.js";

const fakeWc = ({
  attached = false,
  attachThrows = false,
  sendThrows = false,
} = {}) => {
  const calls = [];
  let isAttached = attached;
  const wc = {
    calls,
    focus: vi.fn(),
    sendInputEvent: (e) => calls.push(["input", e.type]),
    debugger: {
      isAttached: () => isAttached,
      attach: () => {
        if (attachThrows)
          throw new Error("Another debugger is already attached");
        isAttached = true;
        calls.push(["attach"]);
      },
      detach: () => {
        isAttached = false;
        calls.push(["detach"]);
      },
      sendCommand: async (m, p) => {
        if (sendThrows) throw new Error("boom");
        calls.push([m, p.type, p.x, p.y, p.button]);
      },
    },
  };
  return wc;
};

describe("clickAt", () => {
  it("clicks through the DevTools protocol and detaches after", async () => {
    const wc = fakeWc();
    expect(await clickAt(wc, 640, 360)).toBe(true);
    expect(wc.focus).toHaveBeenCalled();
    expect(wc.calls).toEqual([
      ["attach"],
      ["Input.dispatchMouseEvent", "mouseMoved", 640, 360, "none"],
      ["Input.dispatchMouseEvent", "mousePressed", 640, 360, "left"],
      ["Input.dispatchMouseEvent", "mouseReleased", 640, 360, "left"],
      ["detach"],
    ]);
  });

  it("leaves a debugger that was already attached alone", async () => {
    const wc = fakeWc({ attached: true });
    await clickAt(wc, 1, 2);
    expect(wc.calls.some(([c]) => c === "attach" || c === "detach")).toBe(
      false,
    );
    expect(wc.calls).toHaveLength(3);
  });

  it("falls back to input events when the debugger can't attach", async () => {
    const wc = fakeWc({ attachThrows: true });
    expect(await clickAt(wc, 5, 6)).toBe(true);
    expect(wc.calls).toEqual([
      ["input", "mouseMove"],
      ["input", "mouseDown"],
      ["input", "mouseUp"],
    ]);
  });

  it("falls back, and still detaches, when a command fails", async () => {
    const wc = fakeWc({ sendThrows: true });
    await clickAt(wc, 5, 6);
    expect(wc.calls).toEqual([
      ["attach"],
      ["detach"],
      ["input", "mouseMove"],
      ["input", "mouseDown"],
      ["input", "mouseUp"],
    ]);
  });
});
