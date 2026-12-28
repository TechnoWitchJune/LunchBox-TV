// Expanding a details page's description (More) shouldn't grow the backdrop
// or push the poster down (feedback). Before it opens, the hero's collapsed
// layout is pinned: the backdrop and its gradient keep their height, the
// poster and info column their top offsets, and the new room below is the
// gradient's dark end colour. Collapsing (or a new title) lets go.

const HERO = ".detail-hero";
const FROZEN = "is-frozen";

/** Pins the hero `fromEl` sits in, at its current (collapsed) layout. */
export function freezeHero(fromEl) {
  const hero = fromEl?.closest?.(HERO);
  if (!hero || hero.classList.contains(FROZEN)) return;
  hero.style.setProperty("--hero-h", `${hero.offsetHeight}px`);
  const content = hero.querySelector(".detail-content");
  if (content) {
    const pad = parseFloat(getComputedStyle(content).paddingTop) || 0;
    for (const child of content.children)
      child.style.setProperty("--frozen-top", `${child.offsetTop - pad}px`);
  }
  hero.classList.add(FROZEN);
}

/** Lets the hero `fromEl` sits in lay itself out again. */
export function unfreezeHero(fromEl) {
  const hero = fromEl?.closest?.(HERO);
  if (!hero) return;
  hero.classList.remove(FROZEN);
  hero.style.removeProperty("--hero-h");
  for (const child of hero.querySelector(".detail-content")?.children || [])
    child.style.removeProperty("--frozen-top");
}
