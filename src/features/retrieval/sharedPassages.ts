import type { AniccaNode } from "@/types/anicca";

const generic = /^(?:我[们的]|他们|你们|自己|因为|所以|如果|可以|可能|应该|需要|如何|但是|时候|改变|没有|一个|一种|这个|那个|这些|那些|什么|为什么|还是|就是|只是|不是|已经|是否|而是|同时|以后|之前|之后|问题|想法|理解|关系|情况|其实|这里|这样|那样|之间|认为|something|thing|what|when|will|that|your|this|from|with|have|would|could|should|there|about|their|which|into)$/iu;

let segmenter: Intl.Segmenter | undefined;

function anchors(text: string) {
  if (!text.trim() || typeof Intl.Segmenter !== "function") return [];
  const words = new Set<string>();
  segmenter ??= new Intl.Segmenter("zh", { granularity: "word" });
  // Long thoughts often name the consequence at the end. Reserve a part of
  // the bounded comparison for it, even when the opening is rich in nouns.
  const length = text.length;
  const third = Math.min(640, Math.ceil(length / 3));
  const center = Math.floor(length / 2);
  const radius = Math.min(240, Math.ceil(length / 6));
  const windows = length <= 320 ? [[0, length, 48]] :
    [[0, third, 24], [length - third, length, 16], [center - radius, center + radius, 8]];
  for (const [from, to, limit] of windows) {
    const sample = text.slice(from, to);
    const initial = words.size;
    const units = Array.from(segmenter.segment(sample));
    if (from && to === length) units.reverse();
    for (const { segment, index } of units) {
      if ((from && !index && /[\p{L}\p{N}]/u.test(text[from - 1])) ||
        (to < length && index + segment.length === sample.length && /[\p{L}\p{N}]/u.test(text[to]))) continue;
      if (generic.test(segment) || !/^(?:\p{Script=Han}{2,8}|[a-zA-Z]{4,24})$/u.test(segment)) continue;
      words.add(segment);
      if (words.size - initial === limit) break;
    }
  }
  return [...words];
}

function containsWord(text: string, term: string) {
  if (!/^[a-z]/iu.test(term)) return text.includes(term);
  for (let at = text.indexOf(term); at >= 0; at = text.indexOf(term, at + 1)) {
    if (!/[a-z0-9_]/iu.test(text[at - 1] || "") && !/[a-z0-9_]/iu.test(text[at + term.length] || "")) return true;
  }
  return false;
}

export type PassageOverlap = { id: string; terms: string[] };

/** A reading suggestion is not a graph edge. Only direct, uncommon overlap
 * in both bodies can promote an older idea. Never compare labels or summaries. */
export function sharedPassages(source: AniccaNode, candidates: readonly AniccaNode[]): PassageOverlap[] {
  const words = anchors(source.text ?? "");
  if (words.length < 2) return [];
  const counts = new Map<string, number>();
  const matches: PassageOverlap[] = [];
  for (const other of candidates) {
    const text = other.text;
    if (!text || text === source.text || other.id === source.id ||
        source.parents.includes(other.id) || other.parents.includes(source.id)) continue;
    const terms = words.filter(word => containsWord(text, word));
    for (const word of terms) counts.set(word, (counts.get(word) ?? 0) + 1);
    if (terms.length >= 2) matches.push({ id: other.id, terms });
  }
  const ceiling = Math.max(2, candidates.length / 3);
  const rarity = (word: string) => Math.min(word.length, 4) / Math.sqrt(counts.get(word)!);
  return matches.flatMap(({ id, terms }) => {
    const distinct: string[] = [];
    for (const term of terms.filter(word => counts.get(word)! <= ceiling).sort((a, b) => rarity(b) - rarity(a))) {
      if (!distinct.some(word => word.includes(term) || term.includes(word))) distinct.push(term);
    }
    if (distinct.length < 2) return [];
    const strongest = distinct.slice(0, 3);
    return [{ id, terms: strongest, score: strongest.reduce((sum, word) => sum + rarity(word), 0) }];
  }).sort((a, b) => b.score - a.score).slice(0, 3).map(({ id, terms }) => ({ id, terms }));
}
