export const NAME_MIN = 3;
export const NAME_MAX = 20;

/**
 * A display name a player may pick: 3-20 characters, letters, numbers and spaces only.
 * Returns the tidied name (outer spaces removed, runs of spaces collapsed) or null when it is not allowed.
 */
export function cleanName(input: string): string | null {
  const name = input.trim().replace(/ {2,}/g, " ");
  if (name.length < NAME_MIN || name.length > NAME_MAX) return null;
  return /^[A-Za-z0-9 ]+$/.test(name) ? name : null;
}

/** Start of the UTC day that contains `now`, in ms. The "Today" board counts rounds that start from here. */
export function utcDayStart(now: number): number {
  const d = new Date(now);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}
