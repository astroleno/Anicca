const latinWord = /[a-z0-9_]/iu;

/** Never create a word boundary by cutting a longer word at the edge
 * of a preview. Characters are ordered outward from the primary match. */
export function wholeWordContext(units: string[], radius: number) {
  if (units.length <= radius) return units;
  let end = radius;
  if (latinWord.test(units[end].normalize("NFKC"))) {
    while (end && latinWord.test(units[end - 1].normalize("NFKC"))) end--;
  }
  return units.slice(0, end);
}

/** Preserve Chinese substring matches. A Latin fragment must start a word.
 * Only a single query being typed may be a prefix, e.g. Web → WebGL. */
export function termIndex(text: string, term: string, allowPrefix = false) {
  if (!term) return -1;
  const first = text.indexOf(term);
  if (first < 0) return -1;
  const start = latinWord.test(term[0]), end = !allowPrefix && latinWord.test(term[term.length - 1]);
  if (!start && !end) return first;
  for (let at = first; at >= 0; at = text.indexOf(term, at + 1)) {
    if (start && at && latinWord.test(text[at - 1])) continue;
    if (end && at + term.length < text.length && latinWord.test(text[at + term.length])) continue;
    return at;
  }
  return -1;
}
