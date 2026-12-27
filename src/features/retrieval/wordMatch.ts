const latinWord = /[a-z0-9_]/iu;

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
