// Who may change which profile (main process; the renderer mirrors this only
// to decide when to show a PIN pad — these checks are the ones that count).
//
// - An adult profile's settings are guarded by its own PIN, if it has one.
// - A kid profile's settings are guarded by an adult's PIN (any adult on this
//   device that has one). Kids open their profile without a PIN.
// - Creating a profile needs an adult's PIN once any adult has one; without
//   that, a kid could just make themselves an unrestricted profile.
// - Kid profiles need an adult with a PIN to exist; the last adult can't be
//   deleted or turned into a kid, and the last adult PIN can't be removed
//   while kid profiles exist.
//
// - While any kid profile exists, General settings (device-wide: reset,
//   restore a backup, delete downloads…) need an adult's PIN too.
//
// Unlocks last until lock() — the renderer calls it on every profile switch,
// which gives "ask once per session".

// Profile settings that only an unlocked session may write. Everything else a
// profile stores (sort order, home rows…) is written from all over the app.
const LOCKED_SETTING_KEYS = new Set(["ageLimit", "ratingCountry"]);

class GuardError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

function createProfileGuard({ repo, checkPin }) {
  const unlocked = new Set();
  let adultVerified = false;

  const profiles = () => repo.listProfiles();
  const find = (id) => profiles().find((p) => p.id === id) ?? null;
  const adults = () => profiles().filter((p) => !p.is_kid);
  const adultsWithPin = (except) =>
    adults().filter((p) => p.has_pin && p.id !== except);
  const matchesPin = (id, pin) => {
    const stored = repo.getPinHash(id);
    return !!stored && typeof pin === "string" && checkPin(pin, stored);
  };
  const matchAdult = (pin) =>
    adultsWithPin().find((a) => matchesPin(a.id, pin)) ?? null;

  /** "own" | "adult" | null — whose PIN guards this profile's settings. */
  function kindOf(id) {
    const p = find(id);
    if (!p) return null;
    if (p.is_kid) return adultsWithPin().length ? "adult" : null;
    return p.has_pin ? "own" : null;
  }

  /** "adult" while kids exist and an adult can vouch; otherwise null. */
  const generalKind = () =>
    profiles().some((p) => p.is_kid) && adultsWithPin().length ? "adult" : null;

  const isUnlocked = (id) => kindOf(id) === null || unlocked.has(id);

  const requireUnlocked = (id) => {
    if (!isUnlocked(id)) {
      throw new GuardError("locked", "Enter the PIN to change this profile");
    }
  };

  const requireAdult = () => {
    if (adultsWithPin().length && !adultVerified) {
      throw new GuardError("adult", "An adult's PIN is required");
    }
  };

  return {
    kindOf,
    generalKind,
    isUnlocked,
    adultVerified: () => adultVerified,

    /** Unlock one profile's settings. */
    unlock(id, pin) {
      const kind = kindOf(id);
      if (kind === null) {
        unlocked.add(id);
        return true;
      }
      const ok =
        kind === "own" ? matchesPin(id, pin) : matchAdult(pin) !== null;
      if (!ok) return false;
      unlocked.add(id);
      adultVerified = true; // own PIN of an adult, or an adult's PIN
      return true;
    },

    /** Prove an adult is present (adding a profile, making a kid profile). */
    verifyAdult(pin) {
      if (!matchAdult(pin)) return false;
      adultVerified = true;
      return true;
    },

    lock() {
      unlocked.clear();
      adultVerified = false;
    },

    beforeCreate(fields = {}) {
      requireAdult();
      if (fields.is_kid && !adultsWithPin().length) {
        throw new GuardError(
          "needAdultPin",
          "Set a PIN on an adult profile before adding a kid profile",
        );
      }
    },
    afterCreate(profile) {
      // Whoever just made it may finish setting it up.
      if (profile?.id) unlocked.add(profile.id);
    },

    beforeUpdate(id, patch = {}) {
      requireUnlocked(id);
      const p = find(id);
      if (p && !p.is_kid && patch.is_kid) {
        if (adults().length <= 1) {
          throw new GuardError("lastAdult", "Keep at least one adult profile");
        }
        if (!adultsWithPin(id).length) {
          throw new GuardError(
            "needAdultPin",
            "Set a PIN on another adult profile before making this a kid profile",
          );
        }
        requireAdult();
      }
    },

    beforeDelete(id) {
      requireUnlocked(id);
      const p = find(id);
      if (p && !p.is_kid && adults().length <= 1) {
        throw new GuardError("lastAdult", "Keep at least one adult profile");
      }
      if (p && !p.is_kid && p.has_pin) {
        const kids = profiles().some((k) => k.is_kid);
        if (kids && !adultsWithPin(id).length) {
          throw new GuardError(
            "lastAdultPin",
            "Kid profiles need an adult's PIN. Set a PIN on another adult first",
          );
        }
      }
    },

    beforeSetPin(id, pin) {
      requireUnlocked(id);
      const p = find(id);
      if (!p) return;
      if (p.is_kid && pin) {
        throw new GuardError(
          "kidPin",
          "Kid profiles are protected by an adult's PIN",
        );
      }
      if (!pin && !p.is_kid && p.has_pin) {
        const kids = profiles().some((k) => k.is_kid);
        if (kids && !adultsWithPin(id).length) {
          throw new GuardError(
            "lastAdultPin",
            "Kid profiles need an adult's PIN. Set a PIN on another adult first",
          );
        }
      }
    },

    afterSetPin(id, pin) {
      // Whoever just chose the PIN knows it.
      unlocked.add(id);
      const p = find(id);
      if (pin && p && !p.is_kid) adultVerified = true;
    },

    beforeSetting(profileId, key) {
      if (LOCKED_SETTING_KEYS.has(key)) requireUnlocked(profileId);
    },

    /** Device-wide actions that destroy or overwrite data. */
    beforeGeneral() {
      if (generalKind() && !adultVerified) {
        throw new GuardError(
          "adult",
          "An adult's PIN is required while there are kid profiles",
        );
      }
    },

    beforeClearWatchData(profileId) {
      requireUnlocked(profileId);
    },
  };
}

module.exports = { createProfileGuard, LOCKED_SETTING_KEYS, GuardError };
