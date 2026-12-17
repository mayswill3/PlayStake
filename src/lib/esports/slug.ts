// =============================================================================
// PlayStake — Esports URL slugs
// =============================================================================
// Event pages live at /esports/<game>/<slug>. Slugs are made from the event
// name, kept short, and never change once published without a good reason
// (a changed slug is a changed URL).
// =============================================================================

export const MAX_SLUG_LENGTH = 80;

/** Lower-case letters and digits, separated by single hyphens. */
export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

// Letters that NFKD doesn't split into a base letter plus an accent.
const SPECIAL_LETTERS: Record<string, string> = {
  ß: "ss",
  æ: "ae",
  œ: "oe",
  ø: "o",
  ł: "l",
  đ: "d",
  ð: "d",
  þ: "th",
};

/**
 * "EVO Japan 2026: Tekken 8" → "evo-japan-2026-tekken-8". Accents are dropped
 * (é → e), "&" becomes "and", apostrophes are removed rather than split on,
 * and long names are cut at a word boundary. Returns "" when nothing usable
 * is left, e.g. a name made only of symbols.
 */
export function slugify(input: string, maxLength: number = MAX_SLUG_LENGTH): string {
  const slug = input
    .toLowerCase()
    .replace(/[ßæœøłđðþ]/g, (letter) => SPECIAL_LETTERS[letter] ?? letter)
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/&/g, " and ")
    .replace(/['’‘`]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

  if (slug.length <= maxLength) return slug;

  const cut = slug.slice(0, maxLength);
  const lastHyphen = cut.lastIndexOf("-");
  // Cut at the last whole word, unless that would throw away most of it.
  return (lastHyphen > maxLength / 2 ? cut.slice(0, lastHyphen) : cut).replace(/-+$/, "");
}

export function isValidSlug(value: string): boolean {
  return value.length > 0 && value.length <= MAX_SLUG_LENGTH && SLUG_PATTERN.test(value);
}

/**
 * `base`, or `base-2`, `base-3`, … — the first one not in `taken`. The
 * result never exceeds MAX_SLUG_LENGTH.
 */
export function uniqueSlug(base: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  if (!used.has(base)) return base;
  for (let n = 2; ; n += 1) {
    const suffix = `-${n}`;
    const stem = base.slice(0, MAX_SLUG_LENGTH - suffix.length).replace(/-+$/, "");
    const candidate = `${stem}${suffix}`;
    if (!used.has(candidate)) return candidate;
  }
}
