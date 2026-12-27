import { readAnnotation, readInquiryOrigin } from "@/features/dialectic/inquiry";
import { readUnderstandingChange } from "@/features/dialectic/meaning";
import { readNovelty } from "@/features/dialectic/novelty";
import type { AniccaNode, Graph } from "@/types/anicca";
import { termIndex, wholeWordContext } from "./wordMatch";

type FieldName = "标题" | "正文" | "摘要" | "引文" | "追问" | "批注原句" | "补充联系" | "理解变化" | "角度" | "来路";
type Field = { name: FieldName; text: string; folded: string };
export type SeedSearchFields = Field[];
export type SeedHit<T> = { item: T; score: number; field?: Field; fields?: SeedSearchFields; terms: string[]; scattered: boolean };

const negativeWord = /不再|不能|不会|不要|不该|不是|不得|不准|不应该|不应|不想|不愿意|不愿|不可以|无需|没有|没能|从未|从不|别再|拒绝|不|没|未|别|无/u;
const negation = new RegExp("^(" + negativeWord.source + ")$", "u");
const negativeGap = new RegExp("(" + negativeWord.source + ")[\\s\\u200b]+(?=\\p{Script=Han})", "gu");
const negativeAction = new RegExp("^(?:" + negativeWord.source + ")\\p{Script=Han}", "u");

export function isNegativeAction(term: string) { return negativeAction.test(term); }

export function foldSearchText(text: string) {
  const folded = text.normalize("NFKC").toLowerCase().trim();
  return /[\s\u200b]/u.test(folded) ? folded.replace(negativeGap, "$1") : folded;
}

// Built only for a picker or an overview, and discarded with its graph revision.
// No reading history, embedding service or model context is involved.
export function seedSearchFields(graph: Graph, node: AniccaNode, phase?: string, lens?: string): SeedSearchFields {
  const fields: Field[] = [];
  const add = (name: FieldName, text?: string) => {
    if (typeof text !== "string" || !text.trim() || fields.some(field => field.text === text)) return;
    fields.push({ name, text, folded: foldSearchText(text) });
  };
  const meta = node.meta;
  const inquiry = readInquiryOrigin(meta?.inquiry, graph);
  const note = readAnnotation(meta?.annotation, graph);
  add("标题", meta?.label);
  add("正文", node.text);
  add("摘要", meta?.summary);
  add("批注原句", note?.quote);
  add("引文", inquiry?.quote);
  add("追问", inquiry?.question);
  add("补充联系", meta?.connectionInput);
  const novelty = readNovelty(meta?.novelty);
  if (!novelty || novelty.status === "new") add("理解变化", readUnderstandingChange(meta?.change));
  add("角度", lens);
  add("来路", phase || node.branchType);
  return fields;
}

const separators = /[\s,，。！？!?；;、：“”‘’"「」『』（）()【】《》/\u200b]+/u;
const connectors = /^(?:的|了|在|和|与|是|或|而|吗|呢|怎么|怎样|如何|为什么|什么|有没有|能否|可以|关于)$/u;
let chinese: Intl.Segmenter | undefined;

export function searchTerms(folded: string) {
  const words = folded.split(separators).filter(Boolean);
  if (!words.length && folded) return [folded];
  const terms = new Set<string>();
  for (let i = 0; i < words.length; i++) {
    let word = words[i];
    while (negation.test(word) && i + 1 < words.length && /^\p{Script=Han}/u.test(words[i + 1]))
      word += words[++i];
    terms.add(word);
  }
  return [...terms];
}

/** Only split a Chinese phrase when it still has at least two distinct,
 * substantial anchors. Never turn a failed phrase into a one-word OR. */
export function phraseParts(phrase: string): string[] {
  if (phrase.length < 4 || phrase.length > 64 || !/\p{Script=Han}/u.test(phrase) ||
    !/^[\p{Script=Han}a-z0-9]+$/iu.test(phrase) ||
    typeof Intl.Segmenter !== "function") return [];
  chinese ??= new Intl.Segmenter("zh", { granularity: "word" });
  const parts = new Set<string>();
  let singles = "", prefix = "";
  const add = (word: string) => {
    if (negation.test(prefix + word)) prefix += word;
    else if (prefix || !connectors.test(word)) {
      parts.add(prefix + word);
      prefix = "";
    }
  };
  for (const { segment } of chinese.segment(phrase.replace(/^(?:那次|这次)/u, ""))) {
    if (!connectors.test(segment) && !negation.test(segment) && /^\p{Script=Han}$/u.test(segment)) {
      singles += segment;
      continue;
    }
    // Some dictionaries split 烧水 into two characters. Join consecutive
    // singles, and keep negation next to its verb even across segmentation.
    if (singles) add(singles);
    add(segment);
    singles = "";
  }
  if (singles) add(singles);
  if (prefix) return [];
  const words = [...parts];
  return words.filter(part => /\p{Script=Han}{2}|[a-z]{2}/iu.test(part)).length >= 2 ? words : [];
}

export function searchSeeds<T>(items: readonly T[], query: string, fieldsFor: (item: T) => SeedSearchFields): SeedHit<T>[] {
  const phrase = foldSearchText(query.slice(0, 500));
  const terms = searchTerms(phrase);
  const alternatives = terms.map(phraseParts);
  const hits: SeedHit<T>[] = [];
  for (const item of items) {
    if (!terms.length) {
      hits.push({ item, score: 0, terms, scattered: false });
      continue;
    }
    const fields = fieldsFor(item);
    const contains = (term: string, prefix = false) => fields.some(field => termIndex(field.folded, term, prefix) >= 0);
    let matched = terms;
    let missing = false;
    for (let index = 0; index < terms.length; index++) {
      if (contains(terms[index], terms.length === 1)) continue;
      const parts = alternatives[index];
      if (!parts.length || !parts.every(part => contains(part))) { missing = true; break; }
      matched = matched.flatMap(term => term === terms[index] ? parts : [term]);
    }
    if (missing) continue;
    const scattered = matched !== terms;
    let best: Field | undefined, score = -1;
    for (const field of fields) {
      const count = matched.reduce((n, term) => n + Number(termIndex(field.folded, term, matched.length === 1) >= 0), 0);
      if (!count) continue;
      const literal = field.folded === phrase ? 90 : field.folded.startsWith(phrase) ? 70 : field.folded.includes(phrase) ? 50 : 0;
      const weight = field.name === "标题" ? 14 : field.name === "正文" ? 9 : 4;
      const rank = literal + weight + 30 * count / matched.length;
      if (rank > score) { score = rank; best = field; }
    }
    hits.push({ item, score: score - (scattered ? 50 : 0), field: best,
      ...(matched.length > 1 ? { fields } : {}), terms: matched, scattered });
  }
  // Stable sort preserves chronology in the overview and recency in the picker.
  return hits.sort((a, b) => b.score - a.score);
}

let graphemes: Intl.Segmenter | undefined;

/** Fast path for the common case where the text already contains the
 * query verbatim. Work out original boundaries only for a folded match. */
function originalRange(text: string, term: string, offset: number) {
  const trimmed = text.trimStart();
  // Restore the spaces removed between a negation and its action before
  // mapping normalized characters back to the reader's original glyphs.
  let end = offset + term.length;
  if (/[\s\u200b]/u.test(trimmed)) {
    for (const gap of trimmed.normalize("NFKC").toLowerCase().matchAll(negativeGap)) {
      const at = gap.index + gap[1].length;
      if (at >= end) break;
      const length = gap[0].length - gap[1].length;
      if (at <= offset) offset += length;
      end += length;
    }
  }
  const start = offset + (text.length - trimmed.length);
  // An earlier ligature can move a folded offset onto a later occurrence.
  if (end === offset + term.length && text.startsWith(term, start) && trimmed.slice(0, offset).normalize("NFKC").toLowerCase().length === offset)
    return [start, start + term.length];
  if (typeof Intl.Segmenter === "function") graphemes ??= new Intl.Segmenter("zh");
  const units = graphemes ? graphemes.segment(trimmed) : Array.from(trimmed);
  let position = 0, cursor = text.length - trimmed.length, from = -1;
  for (const part of units) {
    const original = typeof part === "string" ? part : part.segment;
    position += original.normalize("NFKC").toLowerCase().length;
    if (from < 0 && position > offset) from = cursor;
    cursor += original.length;
    if (position >= end) return [from, cursor];
  }
}

/** Slice the original text, never use normalized offsets as citation ranges. */
export function hitExcerpt(hit: SeedHit<unknown>, radius = 24, allowPrefix = hit.terms.length === 1) {
  if (!hit.field) return;
  const { name, text, folded } = hit.field;
  for (const term of hit.terms) {
    const at = termIndex(folded, term, allowPrefix);
    if (at < 0) continue;
    const range = originalRange(text, term, at);
    if (range) return { name, ...excerpt(text, range[0], range[1], radius) };
  }
}

export function passageExcerpt(text: string, term: string, radius = 14) {
  const from = termIndex(text, term);
  if (from >= 0) return excerpt(text, from, from + term.length, radius);
}

function excerpt(text: string, from: number, to: number, radius: number) {
  // Include one extra code point to check the real boundaries before clipping.
  const size = (radius + 1) * 2;
  const before = wholeWordContext(Array.from(text.slice(Math.max(0, from - size), from)).reverse(), radius).reverse().join("");
  const after = wholeWordContext(Array.from(text.slice(to, to + size)), radius).join("");
  return {
    before: (from > before.length ? "…" : "") + before, match: text.slice(from, to),
    after: after + (to + after.length < text.length ? "…" : "")
  };
}

/** Show each distinct reason for the hit within this short excerpt. Keep
 * the original match even if part of a longer term overlaps it. */
export function excerptParts({ before, match, after }: ReturnType<typeof excerpt>, terms: string[]) {
  const text = before + match + after;
  const spans = [[before.length, before.length + match.length]];
  if (terms.length > 1) {
    const folded = foldSearchText(text);
    const primary = foldSearchText(match);
    for (const term of terms) {
      if (term === primary) continue;
      const offset = termIndex(folded, term);
      if (offset < 0) continue;
      const range = originalRange(text, term, offset);
      if (range) spans.push(range);
    }
  }
  spans.sort((a, b) => a[0] - b[0]);
  const parts: { text: string; marked: boolean }[] = [];
  let cursor = 0;
  for (const [start, end] of spans) {
    if (end <= cursor) continue;
    if (cursor < start) parts.push({ text: text.slice(cursor, start), marked: false });
    if (start < cursor) parts[parts.length - 1].text += text.slice(cursor, end);
    else parts.push({ text: text.slice(start, end), marked: true });
    cursor = end;
  }
  if (cursor < text.length) parts.push({ text: text.slice(cursor), marked: false });
  return parts;
}

/** A title match alone cannot explain why another search term was required.
 * Surface the other field (or a far-away passage) without rendering the essay. */
export function hitExcerpts(hit: SeedHit<unknown>) {
  const first = hitExcerpt(hit);
  if (!first) return [];
  const visible = foldSearchText(first.before + first.match + first.after);
  const missing = hit.terms.filter(word => termIndex(visible, word, hit.terms.length === 1) < 0);
  const excerpts = first.name === "标题" && !hit.scattered ? [] : [first];
  if (missing.length) {
    const field = (hit.fields || [hit.field]).find(candidate =>
      candidate && candidate.name !== "标题" && missing.some(word => termIndex(candidate.folded, word) >= 0));
    const second = hitExcerpt({ ...hit, field, terms: missing }, 24, false);
    if (second) excerpts.push(second);
  }
  return excerpts;
}
