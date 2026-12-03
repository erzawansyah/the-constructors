/**
 * Abstract text from an OpenAlex inverted index (literature-agent design
 * "The three APIs"). Pure.
 *
 * Each word is placed at every position listed for it; words are joined with
 * single spaces. A gap, a duplicate position, a position that is not a
 * non-negative integer or an empty index gives null.
 */
export function abstractFromInvertedIndex(
  index: Readonly<Record<string, readonly number[]>> | null | undefined,
): string | null {
  if (index === null || index === undefined) return null;
  const placed = new Map<number, string>();
  for (const [word, positions] of Object.entries(index)) {
    for (const position of positions) {
      if (!Number.isSafeInteger(position) || position < 0) return null;
      if (placed.has(position)) return null;
      placed.set(position, word);
    }
  }
  if (placed.size === 0) return null;
  const words: string[] = [];
  for (let i = 0; i < placed.size; i += 1) {
    const word = placed.get(i);
    if (word === undefined) return null;
    words.push(word);
  }
  return words.join(" ");
}
