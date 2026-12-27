/** Quick local check before asking TMDB: the Read Access Token is a JWT. */
export function looksLikeToken(token) {
  return /^eyJ[\w-]*\.[\w-]+\.[\w-]+$/.test(String(token || "").trim());
}
