// First run as one flow (§17.5 WP8): profile → TMDB token → (downloads, when
// they aren't ready) → (subtitle keys, when missing). The step count is shown
// on each screen ("Step 2 of 4").
// In-memory only: a later launch that still has no token isn't "onboarding".
import { storage } from "./storage";
import {
  downloadsReady,
  DOWNLOADS_SETUP_SEEN_KEY,
} from "../components/downloads/DownloadsSetup";
import { subtitlesSetupNeeded } from "../components/SubtitlesSetupScreen";

let active = false;
let total = 2;

/** Called when the first-run profile screen opens. Resolves the step count. */
export async function beginOnboarding() {
  active = true;
  const needsDownloads =
    !!window.electron &&
    !storage.get(DOWNLOADS_SETUP_SEEN_KEY) &&
    !(await downloadsReady().catch(() => false));
  const needsSubtitles = await subtitlesSetupNeeded().catch(() => false);
  total = 2 + (needsDownloads ? 1 : 0) + (needsSubtitles ? 1 : 0);
  return total;
}

export const onboardingStep = (n) => (active ? { n, total } : null);
/** The last step (subtitles, when shown, is always last). */
export const lastOnboardingStep = () => onboardingStep(total);
export const endOnboarding = () => {
  active = false;
};
