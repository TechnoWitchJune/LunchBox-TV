import { useEffect, useState } from "react";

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

// Stable colour per profile id for the initial-letter fallback.
const HUES = [4, 28, 48, 140, 175, 200, 225, 265, 300, 330];
function hueFor(id = "") {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return HUES[h % HUES.length];
}

export default function Avatar({ profile, size = 96, className = "" }) {
  const url = useAvatarUrl(profile?.avatar);
  const style = { width: size, height: size, fontSize: size * 0.45 };
  if (url) {
    return (
      <img
        className={`profile-avatar ${className}`}
        src={url}
        alt=""
        style={style}
        draggable={false}
      />
    );
  }
  const initial = (profile?.name || "?").trim().charAt(0).toUpperCase();
  return (
    <div
      className={`profile-avatar profile-avatar-initial ${className}`}
      style={{
        ...style,
        background: `hsl(${hueFor(profile?.id)} 55% 38%)`,
      }}
      aria-hidden="true"
    >
      {initial}
    </div>
  );
}
