import { useEffect, useState } from "react";
import { rem } from "../../utils/rem";
import { avatarUri, cachedAvatarUri, seedOf } from "../../utils/avatarStyles";

// Avatar images come from the main process as data: URLs; cache them for the
// session so the picker and sidebar don't re-read files.
const urlCache = new Map();

function useAvatarUrl(sha) {
  const [url, setUrl] = useState(() => (sha ? urlCache.get(sha) : null));
  useEffect(() => {
    if (!sha) {
      setUrl(null);
      return;
    }
    if (urlCache.has(sha)) {
      setUrl(urlCache.get(sha));
      return;
    }
    let cancelled = false;
    window.electron?.library
      ?.avatarUrl(sha)
      .then((u) => {
        urlCache.set(sha, u);
        if (!cancelled) setUrl(u);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [sha]);
  return url;
}

// Generated pictures (DiceBear, drawn locally): the profile's style, from the
// kept seed if the user locked one, else from the current name.
export function GeneratedAvatar({ styleId, seed, size = 96, className = "" }) {
  const [uri, setUri] = useState(() => cachedAvatarUri(styleId, seed));
  useEffect(() => {
    let live = true;
    const hit = cachedAvatarUri(styleId, seed);
    if (hit) setUri(hit);
    else
      avatarUri(styleId, seed)
        .then((u) => live && setUri(u))
        .catch(() => {});
    return () => {
      live = false;
    };
  }, [styleId, seed]);
  const style = { width: rem(size), height: rem(size) };
  return uri ? (
    <img
      className={`profile-avatar profile-avatar-generated ${className}`}
      src={uri}
      alt=""
      style={style}
      draggable={false}
    />
  ) : (
    <span
      className={`profile-avatar profile-avatar-generated ${className}`}
      style={style}
      aria-hidden="true"
    />
  );
}

export default function Avatar({ profile, size = 96, className = "" }) {
  const url = useAvatarUrl(profile?.avatar);
  if (url) {
    return (
      <img
        className={`profile-avatar ${className}`}
        src={url}
        alt=""
        style={{ width: rem(size), height: rem(size) }}
        draggable={false}
      />
    );
  }
  return (
    <GeneratedAvatar
      styleId={profile?.avatar_style}
      seed={seedOf(profile)}
      size={size}
      className={className}
    />
  );
}
