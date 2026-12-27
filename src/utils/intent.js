// Navigation intents (design §17.5 WP1/WP2): "open this title and do X",
// carried in the route params as `intent`, e.g.
//   navigate("tv", { ...item, intent: { action: "play", season, episode } })
//
// A details page takes its intent once. Params objects are unique per
// navigation and kept in the route stack, so coming Back to the same entry
// finds the intent already taken and doesn't replay it.
//
// action: "play" | "download"

const taken = new WeakSet();

export function takeIntent(params) {
  if (!params?.intent || taken.has(params)) return null;
  taken.add(params);
  return params.intent;
}

/** Route params for a title with an intent attached. */
export const withIntent = (item, intent) => ({ ...item, intent });
