import { describe, it, expect, beforeEach, vi } from "vitest";

// html[data-input] drives the "selected vs focused" CSS (a tab bar stepped
// with LB/RB shows its current tab solid). vitest runs in node: stub the DOM.
describe("inputDevice → html[data-input]", () => {
  let mod;
  beforeEach(async () => {
    vi.resetModules();
    globalThis.document = { documentElement: { dataset: {} } };
    globalThis.window = { addEventListener: () => {} };
    mod = await import("./inputDevice.js");
  });

  it("writes the starting device when the listeners install", () => {
    mod.installInputDeviceListeners();
    expect(document.documentElement.dataset.input).toBe("mouse");
  });

  it("follows each device change", () => {
    mod.setInputDevice("pad", "ps");
    expect(document.documentElement.dataset.input).toBe("pad");
    mod.setInputDevice("keyboard");
    expect(document.documentElement.dataset.input).toBe("keyboard");
    mod.setInputDevice("mouse");
    expect(document.documentElement.dataset.input).toBe("mouse");
  });
});
