import { readAnnotation, readInquiryOrigin } from "@/features/dialectic/inquiry";
import { readUnderstandingChange } from "@/features/dialectic/meaning";
import { readNovelty } from "@/features/dialectic/novelty";
import type { AniccaNode, Graph } from "@/types/anicca";

type FieldName = "标题" | "正文" | "摘要" | "引文" | "追问" | "批注原句" | "补充联系" | "理解变化" | "角度" | "来路";
type Field = { name: FieldName; text: string; folded: string };
export type SeedSearchFields = Field[];
export type SeedHit<T> = { item: T; score: number; field?: Field; terms: string[]; scattered: boolean };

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

const separators = /[\s,，。！？!?；;、：“”「」『』（）()\u200b]+/u;
const connectors = /^(?:的|了|在|和|与|是|或|而|吗|呢|怎么|如何|为什么|什么|有没有|能否|可以)$/u;
let chinese: Intl.Segmenter | undefined;

/** Only split a Chinese phrase when it still has at least two distinct,
 * substantial anchors. Never turn a failed phrase into a one-word OR. */
export function phraseParts(phrase: string): string[] {
  if (phrase.length < 4 || phrase.length > 64 || !/^\p{Script=Han}+$/u.test(phrase) ||
    typeof Intl.Segmenter !== "function") return [];
  chinese ??= new Intl.Segmenter("zh", { granularity: "word" });
  const parts = [...new Set(Array.from(chinese.segment(phrase), part => part.segment).filter(term => !connectors.test(term)))];
  return parts.filter(part => part.length >= 2).length >= 2 ? parts : [];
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
    hits.push({ item, score: score - (scattered ? 50 : 0), field: best, terms: matched, scattered });
  }
  // Stable sort preserves chronology in the overview and recency in the picker.
  return hits.sort((a, b) => b.score - a.score);
}

/** Slice the original text, never use normalized offsets as citation ranges. */
export function hitExcerpt(hit: SeedHit<unknown>, radius = 24) {
  if (!hit.field) return;
  const { name, text } = hit.field;
  const symbols = Array.from(text);
  const folded = symbols.map(symbol => symbol.normalize("NFKC").toLowerCase());
  const searchable = folded.join("");
  const term = hit.terms.find(word => searchable.includes(word));
  if (!term) return;
  const offset = searchable.indexOf(term);
  let from = 0, to = 0, cursor = 0;
  for (; from < folded.length && cursor + folded[from].length <= offset; from++) cursor += folded[from].length;
  for (to = from; to < folded.length && cursor < offset + term.length; to++) cursor += folded[to].length;
  return {
    name, before: (from > radius ? "…" : "") + symbols.slice(Math.max(0, from - radius), from).join(""),
    match: symbols.slice(from, to).join(""),
    after: symbols.slice(to, to + radius).join("") + (to + radius < symbols.length ? "…" : "")
  };
}
