/** Parses a `since` value from a URL. Returns null if it is not a non-negative integer. */
export function parseSeq(raw: unknown): number | null {
  if (typeof raw !== "string" || !/^\d+$/.test(raw)) return null;
  const seq = Number(raw);
  return Number.isSafeInteger(seq) ? seq : null;
}
