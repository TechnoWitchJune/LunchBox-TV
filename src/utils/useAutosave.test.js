import { describe, it, expect } from "vitest";
import { autosaveStep } from "./useAutosave";

describe("autosaveStep", () => {
  it("first value is the baseline, a change saves, the same value doesn't", () => {
    const s = { baseline: null };
    expect(autosaveStep(s, "1", false)).toBe("baseline");
    expect(autosaveStep(s, "1", false)).toBe("same");
    expect(autosaveStep(s, "2", false)).toBe("save");
    // Until the debounced save runs, going back is "same".
    expect(autosaveStep(s, "1", false)).toBe("same");
  });
  it("values loaded while skipped become the baseline", () => {
    const s = { baseline: null };
    expect(autosaveStep(s, '[""]', true)).toBe("reset");
    expect(autosaveStep(s, '["loaded"]', true)).toBe("reset");
    expect(autosaveStep(s, '["loaded"]', false)).toBe("baseline");
    expect(autosaveStep(s, '["edited"]', false)).toBe("save");
  });
});
