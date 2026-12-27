/** Normalize an arbitrary string into a URL-safe slug. */
export function slugify(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}

/**
 * Find an available slug derived from `base`, appending -2, -3, … on collision.
 * `isTaken` reports whether a candidate is already used in the relevant scope.
 */
export async function uniqueSlug(
  base: string,
  isTaken: (candidate: string) => Promise<boolean>
): Promise<string> {
  const root = slugify(base) || "item";
  let candidate = root;
  let suffix = 1;
  while (await isTaken(candidate)) {
    suffix += 1;
    const tail = `-${suffix}`;
    candidate = `${root.slice(0, 40 - tail.length)}${tail}`;
  }
  return candidate;
}
