import { describe, it, expect, beforeEach } from "vitest";
import { openDatabase } from "../db/schema.js";
import { createRepo } from "../db/repo.js";
import { createProfileGuard } from "./profileGuard.js";

// Stand-in for scrypt: the tests are about policy, not hashing.
const checkPin = (pin, stored) => stored === `pin$${pin}`;

let repo;
let guard;
let mom;
let dad;
const setPin = (id, pin) =>
  repo.updateProfile(id, { pin_hash: pin ? `pin$${pin}` : null });
const kidOf = (name = "Kid") => {
  guard.verifyAdult("1111");
  const k = repo.createProfile({ name, is_kid: true });
  guard.lock();
  return k.id;
};

beforeEach(() => {
  let t = 1_700_000_000_000;
  repo = createRepo(openDatabase(":memory:"), { now: () => t++ });
  guard = createProfileGuard({ repo, checkPin });
  mom = repo.createProfile({ name: "Mom" }).id;
  dad = repo.createProfile({ name: "Dad" }).id;
});

describe("whose PIN guards a profile", () => {
  it("an adult without a PIN is open; with one, its own PIN", () => {
    expect(guard.kindOf(mom)).toBe(null);
    setPin(mom, "1111");
    expect(guard.kindOf(mom)).toBe("own");
    expect(guard.isUnlocked(mom)).toBe(false);
    expect(guard.unlock(mom, "9999")).toBe(false);
    expect(guard.unlock(mom, "1111")).toBe(true);
    expect(guard.isUnlocked(mom)).toBe(true);
  });

  it("a kid is guarded by any adult's PIN, not by itself", () => {
    setPin(mom, "1111");
    setPin(dad, "2222");
    const kid = kidOf();
    expect(guard.kindOf(kid)).toBe("adult");
    expect(guard.unlock(kid, "2222")).toBe(true);
    guard.lock();
    expect(guard.unlock(kid, "1111")).toBe(true);
    guard.lock();
    expect(guard.unlock(kid, "3333")).toBe(false);
  });

  it("an adult's PIN doesn't open another adult", () => {
    setPin(mom, "1111");
    setPin(dad, "2222");
    expect(guard.unlock(dad, "1111")).toBe(false);
  });

  it("lock() forgets every unlock", () => {
    setPin(mom, "1111");
    guard.unlock(mom, "1111");
    guard.lock();
    expect(guard.isUnlocked(mom)).toBe(false);
    expect(guard.adultVerified()).toBe(false);
  });
});

describe("changes need the right unlock", () => {
  beforeEach(() => setPin(mom, "1111"));

  it("locked profile: no rename, PIN change, delete, age limit or clear", () => {
    const kid = kidOf();
    for (const id of [mom, kid]) {
      expect(() => guard.beforeUpdate(id, { name: "x" })).toThrow(/PIN/);
      expect(() => guard.beforeSetPin(id, null)).toThrow(/PIN/);
      expect(() => guard.beforeDelete(id)).toThrow(/PIN/);
      expect(() => guard.beforeSetting(id, "ageLimit")).toThrow(/PIN/);
      expect(() => guard.beforeClearWatchData(id)).toThrow(/PIN/);
    }
    // Everyday profile settings are written from all over the app.
    expect(() => guard.beforeSetting(kid, "librarySort")).not.toThrow();
  });

  it("unlocked kid: an adult may change it", () => {
    const kid = kidOf();
    guard.unlock(kid, "1111");
    expect(() => guard.beforeSetting(kid, "ageLimit")).not.toThrow();
    expect(() => guard.beforeUpdate(kid, { is_kid: false })).not.toThrow();
    expect(() => guard.beforeDelete(kid)).not.toThrow();
  });

  it("kids can't have a PIN of their own", () => {
    const kid = kidOf();
    guard.unlock(kid, "1111");
    expect(() => guard.beforeSetPin(kid, "4444")).toThrow(/adult/);
  });
});

describe("creating profiles", () => {
  it("anyone may add a profile until an adult has a PIN", () => {
    expect(() => guard.beforeCreate({ name: "x" })).not.toThrow();
  });

  it("a kid profile needs an adult PIN to exist", () => {
    expect(() => guard.beforeCreate({ is_kid: true })).toThrow(
      /Set a PIN on an adult/,
    );
  });

  it("once an adult has a PIN, adding any profile needs it", () => {
    setPin(mom, "1111");
    expect(() => guard.beforeCreate({ name: "x" })).toThrow(/adult's PIN/);
    expect(() => guard.beforeCreate({ is_kid: true })).toThrow(/adult's PIN/);
    expect(guard.verifyAdult("0000")).toBe(false);
    expect(guard.verifyAdult("1111")).toBe(true);
    expect(() => guard.beforeCreate({ is_kid: true })).not.toThrow();
  });

  it("the new profile is unlocked for whoever made it", () => {
    setPin(mom, "1111");
    guard.verifyAdult("1111");
    const k = repo.createProfile({ name: "K", is_kid: true });
    guard.afterCreate(k);
    expect(() => guard.beforeSetting(k.id, "ageLimit")).not.toThrow();
  });

  it("setting your own PIN keeps you unlocked and counts as an adult", () => {
    guard.afterSetPin(mom, "1111");
    setPin(mom, "1111");
    expect(guard.isUnlocked(mom)).toBe(true);
    expect(guard.adultVerified()).toBe(true);
  });
});

describe("there is always an adult with a PIN while kids exist", () => {
  it("the last adult can't be deleted or turned into a kid", () => {
    repo.deleteProfile(dad);
    expect(() => guard.beforeDelete(mom)).toThrow(/at least one adult/);
    expect(() => guard.beforeUpdate(mom, { is_kid: true })).toThrow(
      /at least one adult/,
    );
  });

  it("turning an adult into a kid needs another adult's PIN", () => {
    expect(() => guard.beforeUpdate(dad, { is_kid: true })).toThrow(
      /another adult/,
    );
    setPin(mom, "1111");
    expect(() => guard.beforeUpdate(dad, { is_kid: true })).toThrow(
      /adult's PIN/,
    );
    guard.verifyAdult("1111");
    expect(() => guard.beforeUpdate(dad, { is_kid: true })).not.toThrow();
  });

  it("the last adult PIN can't be removed while kids exist", () => {
    setPin(mom, "1111");
    kidOf();
    guard.unlock(mom, "1111");
    expect(() => guard.beforeSetPin(mom, null)).toThrow(/Kid profiles need/);
    expect(() => guard.beforeDelete(mom)).toThrow(/Kid profiles need/);
    setPin(dad, "2222");
    expect(() => guard.beforeSetPin(mom, null)).not.toThrow();
  });
});

describe("General settings while kids exist", () => {
  it("open until there is a kid profile", () => {
    setPin(mom, "1111");
    expect(guard.generalKind()).toBe(null);
    expect(() => guard.beforeGeneral()).not.toThrow();
  });

  it("with a kid profile, an adult's PIN is needed", () => {
    setPin(mom, "1111");
    kidOf();
    expect(guard.generalKind()).toBe("adult");
    expect(() => guard.beforeGeneral()).toThrow(/adult's PIN/);
    expect(guard.verifyAdult("1111")).toBe(true);
    expect(() => guard.beforeGeneral()).not.toThrow();
    guard.lock();
    expect(() => guard.beforeGeneral()).toThrow(/adult's PIN/);
  });

  it("unlocking an adult's own settings with its PIN counts", () => {
    setPin(mom, "1111");
    kidOf();
    guard.unlock(mom, "1111");
    expect(() => guard.beforeGeneral()).not.toThrow();
  });
});
