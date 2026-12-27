// ── Session: which profile is active ──────────────────────────────────────────
//
// Startup: bootstrap library.db → (first run) import upstream localStorage
// into "Me", or ask the user to create their own first profile ("setup") →
// pick a profile → activate it.
//
// Activating a profile binds its settings into `storage`, hydrates the library
// store and resets the router; Root then remounts <App key={profileId}>, so
// every component re-reads settings for the new profile from scratch.

import { createStore } from "zustand/vanilla";
import { useStore } from "zustand";
import {
  storage,
  STORAGE_KEYS,
  bindProfileSettings,
  unbindProfileSettings,
} from "../utils/storage";
import { libraryStore } from "./library";
import { buildLegacyPayload, hasLegacyData } from "./legacyImport";
import { resetRouter } from "../router";

const api = () => {
  const lib = typeof window !== "undefined" ? window.electron?.library : null;
  if (!lib) throw new Error("library backend unavailable");
  return lib;
};

/** Skip the picker only for a single profile without a PIN. */
const canAutoEnter = (profiles) =>
  profiles.length === 1 && !profiles[0].has_pin;

/** Partition for a profile's player webviews (must match ipc/playerPartitions). */
export const playerPartitionFor = (profileId) => `persist:profile-${profileId}`;

// ── Settings guard (mirror of src/ipc/profileGuard.js) ─────────────────────
// Main enforces; this only decides when the UI should ask for a PIN.

export const adultsWithPin = (profiles) =>
  profiles.filter((p) => !p.is_kid && p.has_pin);

/** "own" | "adult" | null — whose PIN guards this profile's settings. */
export function settingsGuardOf(profile, profiles) {
  if (!profile) return null;
  if (profile.is_kid) return adultsWithPin(profiles).length ? "adult" : null;
  return profile.has_pin ? "own" : null;
}

/** "adult" while kid profiles exist and an adult has a PIN; otherwise null. */
export const generalGuardOf = (profiles) =>
  profiles.some((p) => p.is_kid) && adultsWithPin(profiles).length
    ? "adult"
    : null;

let startPromise = null;

export const sessionStore = createStore((set, get) => ({
  status: "loading", // loading | setup | picker | ready | error
  profiles: [],
  activeProfileId: null,
  profile: null,
  error: null,
  unlocked: [], // profile ids whose settings are unlocked this session
  pickerMode: "pick", // what the picker opens on: "pick" | "manage"
  adultVerified: false,

  start() {
    // Idempotent: StrictMode runs mount effects twice in development.
    if (!startPromise) startPromise = get()._start();
    return startPromise;
  },

  async _start() {
    try {
      const boot = await api().bootstrap();
      let profiles = boot.profiles;
      if (profiles.length === 0) {
        const readLocal = (k) => storage.getLocal(k);
        if (!boot.legacyMigrated && hasLegacyData(readLocal)) {
          const { payload, skipped } = buildLegacyPayload(readLocal);
          await api().call("importLegacy", payload);
          if (skipped.length) {
            console.warn("[library] legacy import skipped:", skipped);
          }
          profiles = await api().call("listProfiles");
        } else {
          // Fresh install or reset: the user makes their own profile.
          set({ profiles: [], status: "setup" });
          return;
        }
      }
      set({ profiles });

      if (canAutoEnter(profiles)) {
        await get().activate(profiles[0].id);
      } else {
        set({ status: "picker" });
      }
    } catch (e) {
      console.error("[session] start failed", e);
      set({ status: "error", error: String(e?.message || e) });
      startPromise = null; // allow "Try again"
    }
  },

  /** Load a profile and make it active. PIN checks happen before this. */
  async activate(profileId) {
    await get().lockSettings();
    const snap = await api().call("snapshot", profileId);
    if (!snap) throw new Error("No such profile");
    bindProfileSettings(snap.settings, (key, value) => {
      api()
        .call("setSetting", profileId, key, value)
        .catch((e) => console.error("[session] setting write failed", e));
    });
    libraryStore.getState().hydrate(snap);
    resetRouter(storage.get(STORAGE_KEYS.START_PAGE) || "home");
    api().setLastProfile(profileId);
    set({
      status: "ready",
      activeProfileId: profileId,
      profile: snap.profile,
      error: null,
    });
  },

  /** Back to the picker; `{ manage: true }` opens it on Manage profiles. */
  async switchProfile({ manage = false } = {}) {
    await get().lockSettings();
    unbindProfileSettings();
    libraryStore.getState().hydrate(null);
    const profiles = await api().call("listProfiles");
    set({
      status: "picker",
      activeProfileId: null,
      profile: null,
      profiles,
      pickerMode: manage ? "manage" : "pick",
    });
  },

  /** Straight to another profile (profile menu). PIN checks happen before. */
  async switchTo(profileId) {
    if (profileId === get().activeProfileId) return;
    await get().lockSettings();
    unbindProfileSettings();
    libraryStore.getState().hydrate(null);
    await get().activate(profileId);
  },

  async refreshProfiles() {
    const profiles = await api().call("listProfiles");
    const active = profiles.find((p) => p.id === get().activeProfileId);
    set({ profiles, profile: active ?? get().profile });
    return profiles;
  },

  /** First profile created on the setup screen: go straight in. */
  async finishSetup(profileId) {
    const profiles = await api().call("listProfiles");
    set({ profiles });
    await get().activate(profileId);
  },

  // ── Profile management (used by the picker / manage screen) ───────────

  async createProfile(fields) {
    const p = await api().call("createProfile", fields);
    set({ unlocked: [...get().unlocked, p.id] });
    await get().refreshProfiles();
    return p;
  },

  async updateProfile(id, patch) {
    const p = await api().updateProfile(id, patch);
    await get().refreshProfiles();
    return p;
  },

  /** Deleting the active profile (from its Settings) returns to the picker. */
  async deleteProfile(id) {
    await api().call("deleteProfile", id);
    if (id === get().activeProfileId) return get().switchProfile();
    return get().refreshProfiles();
  },

  async setPin(id, pin) {
    await api().setPin(id, pin);
    const p = get().profiles.find((x) => x.id === id);
    set({
      unlocked: [...get().unlocked, id],
      adultVerified: get().adultVerified || (!!pin && !!p && !p.is_kid),
    });
    return get().refreshProfiles();
  },

  verifyPin: (id, pin) => api().verifyPin(id, pin),

  isSettingsUnlocked(id) {
    const { profiles, unlocked } = get();
    const p = profiles.find((x) => x.id === id);
    return settingsGuardOf(p, profiles) === null || unlocked.includes(id);
  },

  async unlockSettings(id, pin) {
    const { profiles } = get();
    const guarded = settingsGuardOf(
      profiles.find((x) => x.id === id),
      profiles,
    );
    const ok = await api().unlockSettings(id, pin);
    if (ok) {
      set({
        unlocked: [...get().unlocked, id],
        adultVerified: get().adultVerified || guarded !== null,
      });
    }
    return ok;
  },

  async verifyAdultPin(pin) {
    const ok = await api().verifyAdultPin(pin);
    if (ok) set({ adultVerified: true });
    return ok;
  },

  /** Forget every settings unlock (profile switch, leaving Manage). */
  async lockSettings() {
    set({ unlocked: [], adultVerified: false });
    await api().lockSettings();
  },
}));

export const useSession = (selector) => useStore(sessionStore, selector);
