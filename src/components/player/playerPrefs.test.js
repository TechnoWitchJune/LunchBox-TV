import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { alwaysSubsLang, langMatches, guessSubLang } from "./playerPrefs";
import {
  storage,
  STORAGE_KEYS,
  bindProfileSettings,
  unbindProfileSettings,
} from "../../utils/storage";

describe("langMatches", () => {
  it.each([
    ["en", "en"],
    ["eng", "en"],
    ["en-US", "en"],
    ["EN", "en"],
    ["ger", "de"],
    ["deu", "de"],
    ["spa", "es"],
    ["jpn", "ja"],
    ["zh", "zh-CN"],
    ["chi", "zh-CN"],
    ["zho-Hans", "zh-CN"],
  ])("%s means %s", (tag, want) => {
    expect(langMatches(tag, want)).toBe(true);
  });

  it.each([
    ["fr", "en"],
    ["spa", "pt"],
    ["", "en"],
    [undefined, "en"],
    ["en", ""],
  ])("%s doesn't mean %s", (tag, want) => {
    expect(langMatches(tag, want)).toBe(false);
  });
});

describe("alwaysSubsLang", () => {
  // Both are profile settings: they only exist with a profile open.
  beforeEach(() => bindProfileSettings({}, () => {}));
  afterEach(() => unbindProfileSettings());

  it("is off by default", () => {
    expect(alwaysSubsLang()).toBe(null);
    storage.set(STORAGE_KEYS.PLAYER_SUBS_ALWAYS, false);
    expect(alwaysSubsLang()).toBe(null);
  });

  it("uses the profile's subtitle language, English if unset", () => {
    storage.set(STORAGE_KEYS.PLAYER_SUBS_ALWAYS, true);
    storage.set(STORAGE_KEYS.SUBTITLE_LANG, "");
    expect(alwaysSubsLang()).toBe("en");
    storage.set(STORAGE_KEYS.SUBTITLE_LANG, "de");
    expect(alwaysSubsLang()).toBe("de");
  });
});

describe("guessSubLang", () => {
  it("reads the language a captured subtitle URL names", () => {
    expect(guessSubLang("https://cdn.x/subs/eng-2.vtt")).toBe("en");
    expect(guessSubLang("https://cdn.x/a/English.vtt")).toBe("en");
    expect(guessSubLang("https://cdn.x/sub.vtt?lang=es")).toBe("es");
    expect(guessSubLang("https://cdn.x/t/ger/1.srt")).toBe("de");
    expect(guessSubLang("https://cdn.x/Spanish%20(Latin).vtt")).toBe("es");
  });
  it("null when it doesn't say", () => {
    expect(guessSubLang("https://cdn.x/abc123/track.vtt")).toBe(null);
    expect(guessSubLang("")).toBe(null);
  });
});
