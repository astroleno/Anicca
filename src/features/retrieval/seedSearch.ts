import { readAnnotation, readInquiryOrigin } from "@/features/dialectic/inquiry";
import { readUnderstandingChange } from "@/features/dialectic/meaning";
import { readNovelty } from "@/features/dialectic/novelty";
import type { AniccaNode, Graph } from "@/types/anicca";

type FieldName = "标题" | "正文" | "摘要" | "引文" | "追问" | "批注原句" | "补充联系" | "理解变化" | "角度" | "来路";
type Field = { name: FieldName; text: string; folded: string };
export type SeedSearchFields = Field[];
export type SeedHit<T> = { item: T; score: number; field?: Field; fields?: SeedSearchFields; terms: string[]; scattered: boolean };

export function foldSearchText(text: string) {
  return text.normalize("NFKC").toLowerCase().trim();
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

/** Only split a Chinese phrase when it still has at least two distinct,
 * substantial anchors. Never turn a failed phrase into a one-word OR. */
export function phraseParts(phrase: string): string[] {
  if (phrase.length < 4 || phrase.length > 64 || !/\p{Script=Han}/u.test(phrase) ||
    !/^[\p{Script=Han}a-z0-9]+$/iu.test(phrase) ||
    typeof Intl.Segmenter !== "function") return [];
  chinese ??= new Intl.Segmenter("zh", { granularity: "word" });
  const parts = new Set<string>();
  let singles = "";
  for (const { segment } of chinese.segment(phrase.replace(/^(?:那次|这次)/u, ""))) {
    if (!connectors.test(segment) && /^\p{Script=Han}$/u.test(segment)) {
      singles += segment;
      continue;
    }
    // Some dictionaries split 烧水 into two characters. Join consecutive
    // singles, and keep negation next to its verb even across segmentation.
    const negative = /^(?:不|没|未|别|无)$/u.test(singles);
    if (singles && !negative) parts.add(singles);
    if (negative || !connectors.test(segment)) parts.add((negative ? singles : "") + segment);
    singles = "";
  }
  if (singles) parts.add(singles);
  const words = [...parts];
  return words.filter(part => /\p{Script=Han}{2}|[a-z]{2}/iu.test(part)).length >= 2 ? words : [];
}

export function searchSeeds<T>(items: readonly T[], query: string, fieldsFor: (item: T) => SeedSearchFields): SeedHit<T>[] {
  const phrase = foldSearchText(query.slice(0, 500));
  const terms = [...new Set(phrase.split(separators).filter(Boolean))];
  if (!terms.length && phrase) terms.push(phrase);
  const alternatives = terms.map(phraseParts);
  const hits: SeedHit<T>[] = [];
  for (const item of items) {
    if (!terms.length) {
      hits.push({ item, score: 0, terms, scattered: false });
      continue;
    }
    const fields = fieldsFor(item);
    const contains = (term: string) => fields.some(field => field.folded.includes(term));
    let matched = terms;
    let missing = false;
    for (let index = 0; index < terms.length; index++) {
      if (contains(terms[index])) continue;
      const parts = alternatives[index];
      if (!parts.length || !parts.every(contains)) { missing = true; break; }
      matched = matched.flatMap(term => term === terms[index] ? parts : [term]);
    }
    if (missing) continue;
    const scattered = matched !== terms;
    let best: Field | undefined, score = -1;
    for (const field of fields) {
      const count = matched.reduce((n, term) => n + Number(field.folded.includes(term)), 0);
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
  const start = offset + (text.length - trimmed.length);
  // An earlier ligature can move a folded offset onto a later occurrence.
  if (text.startsWith(term, start) && trimmed.slice(0, offset).normalize("NFKC").toLowerCase().length === offset)
    return [start, start + term.length];
  if (typeof Intl.Segmenter === "function") graphemes ??= new Intl.Segmenter("zh");
  const units = graphemes ? graphemes.segment(trimmed) : Array.from(trimmed);
  let position = 0, cursor = text.length - trimmed.length, from = -1;
  for (const part of units) {
    const original = typeof part === "string" ? part : part.segment;
    position += original.normalize("NFKC").toLowerCase().length;
    if (from < 0 && position > offset) from = cursor;
    cursor += original.length;
    if (position >= offset + term.length) return [from, cursor];
  }
}

/** Slice the original text, never use normalized offsets as citation ranges. */
export function hitExcerpt(hit: SeedHit<unknown>, radius = 24) {
  if (!hit.field) return;
  const { name, text, folded } = hit.field;
  const term = hit.terms.find(word => folded.includes(word));
  if (!term) return;
  const range = originalRange(text, term, folded.indexOf(term));
  if (!range) return;
  const [from, to] = range;
  // Two UTF-16 units suffice per code point, including supplementary Han.
  const before = Array.from(text.slice(Math.max(0, from - radius * 2), from)).slice(-radius).join("");
  const after = Array.from(text.slice(to, to + radius * 2)).slice(0, radius).join("");
  return {
    name, before: (from > before.length ? "…" : "") + before, match: text.slice(from, to),
    after: after + (to + after.length < text.length ? "…" : "")
  };
}

/** A title match alone cannot explain why another search term was required.
 * Surface the other field (or a far-away passage) without rendering the essay. */
export function hitExcerpts(hit: SeedHit<unknown>) {
  const first = hitExcerpt(hit);
  if (!first) return [];
  const visible = foldSearchText(first.before + first.match + first.after);
  const missing = hit.terms.filter(word => !visible.includes(word));
  const excerpts = first.name === "标题" && !hit.scattered ? [] : [first];
  if (missing.length) {
    const field = (hit.fields || [hit.field]).find(candidate =>
      candidate && candidate.name !== "标题" && missing.some(word => candidate.folded.includes(word)));
    const second = hitExcerpt({ ...hit, field, terms: missing });
    if (second) excerpts.push(second);
  }
  return excerpts;
}
