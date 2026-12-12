import type { AniccaNode, Graph } from "@/types/anicca";

export type InquiryIntent = "premise" | "counterexample";
export type InquiryTarget = { sourceNodeId: string; quote: string; quoteStart?: number; intent: InquiryIntent };
export type AnnotationTarget = Omit<InquiryTarget, "intent"> & { intent: "note" };
export type PassageTarget = InquiryTarget | AnnotationTarget;
export type InquiryOrigin = InquiryTarget & { question: string };
export const inquiryLabel = (intent: PassageTarget["intent"]) => intent === "note" ? "我的批注" : intent === "counterexample" ? "寻找反例" : "追问前提";
export const inquiryQuestion = (intent: PassageTarget["intent"]) => intent === "note" ? "" : intent === "counterexample"
  ? "什么具体情形会让这句话不成立？" : "这句话依赖什么尚未说明的前提？";

/** UTF-16 offsets match both String.slice and DOM text ranges. Older records have no offset. */
export function inquiryQuoteStart(text: string, target: Pick<InquiryTarget, "quote" | "quoteStart">): number {
  if (target.quoteStart === undefined) return text.indexOf(target.quote);
  const start = target.quoteStart;
  return Number.isSafeInteger(start) && start >= 0 && text.slice(start, start + target.quote.length) === target.quote ? start : -1;
}

/** Identify an occurrence from a verified offset or an unambiguous legacy quote. */
export function resolveInquiryQuoteStart(text: string, target: Pick<InquiryTarget, "quote" | "quoteStart">): number | undefined {
  const start = inquiryQuoteStart(text, target);
  if (start < 0 || !target.quote) return;
  if (target.quoteStart !== undefined || text.indexOf(target.quote, start + 1) === -1) return start;
}

export function readPassageTarget(value: unknown, graph?: Graph): PassageTarget | undefined {
  if (!value || typeof value !== "object") return;
  const raw = value as Partial<PassageTarget>;
  if (typeof raw.sourceNodeId !== "string" || !raw.sourceNodeId || raw.sourceNodeId.length > 200 ||
    typeof raw.quote !== "string" || raw.quote.trim().length < 2 || raw.quote.length > 600 ||
    (raw.intent !== "premise" && raw.intent !== "counterexample" && raw.intent !== "note")) return;
  const quote = raw.quote.trim();
  if (raw.quoteStart !== undefined && (!Number.isSafeInteger(raw.quoteStart) || raw.quoteStart < 0)) return;
  const target = { sourceNodeId: raw.sourceNodeId, quote, intent: raw.intent,
    ...(raw.quoteStart !== undefined ? { quoteStart: raw.quoteStart } : {}) };
  if (graph && inquiryQuoteStart(graph.nodes[raw.sourceNodeId]?.text || "", target) < 0) return;
  return target;
}

export function readInquiryTarget(value: unknown, graph?: Graph): InquiryTarget | undefined {
  const target = readPassageTarget(value, graph);
  return target?.intent === "note" ? undefined : target;
}

export function readAnnotation(value: unknown, graph: Graph): AnnotationTarget | undefined {
  const target = readPassageTarget(value, graph);
  return target?.intent === "note" ? target : undefined;
}

/** A repeated sentence is not necessarily the same passage. Resolve legacy
 * offsets only when the quote occurs once, and never invent a chronology. */
function locatedAnnotation(graph: Graph, node?: AniccaNode) {
  if (node?.kind !== "user" || !node.text?.trim()) return;
  const note = readAnnotation(node.meta?.annotation, graph);
  if (!note || !node.parents.includes(note.sourceNodeId)) return;
  const source = graph.nodes[note.sourceNodeId];
  if (!source?.children.includes(node.id)) return;
  const start = resolveInquiryQuoteStart(source.text || "", note);
  return { note, start, at: Date.parse(node.createdAt) };
}

export type Rereading = { earlier: "first" | "second"; quote: string };

export function rereadingOf(graph: Graph, first: string, second: string): Rereading | undefined {
  const a = locatedAnnotation(graph, graph.nodes[first]), b = locatedAnnotation(graph, graph.nodes[second]);
  if (!a || !b || a.start === undefined || a.start !== b.start || a.note.sourceNodeId !== b.note.sourceNodeId ||
      a.note.quote !== b.note.quote || !Number.isFinite(a.at) || !Number.isFinite(b.at) || a.at === b.at) return;
  return { earlier: a.at < b.at ? "first" : "second", quote: a.note.quote };
}

export function passageNoteGroups(graph: Graph, source: AniccaNode) {
  type Group = { note: AnnotationTarget; entries: { id: string; text: string; at: number }[] };
  const groups = new Map<string, Group>();
  for (const id of new Set(source.children)) {
    const child = graph.nodes[id];
    const item = locatedAnnotation(graph, child);
    if (!item || item.note.sourceNodeId !== source.id) continue;
    const { note, start, at } = item;
    const key = start === undefined ? "legacy:" + id : start + ":" + note.quote.length;
    const group: Group = groups.get(key) ?? { note: { ...note, quoteStart: start }, entries: [] };
    group.entries.push({ id, text: child.text!, at });
    groups.set(key, group);
  }
  return [...groups.values()].map(({ note, entries }) => {
    const dated = entries.every(entry => Number.isFinite(entry.at));
    if (dated) entries.sort((a, b) => a.at - b.at);
    const first = entries[0], last = entries[entries.length - 1];
    const text = source.text || "";
    let occurrence: number | undefined;
    if (note.quoteStart !== undefined && text.indexOf(note.quote) !== text.lastIndexOf(note.quote)) {
      occurrence = 1;
      for (let pos = text.indexOf(note.quote); pos >= 0 && pos < note.quoteStart; pos = text.indexOf(note.quote, pos + 1)) occurrence++;
    }
    const comparable = dated && first.at < last.at && entries[1].at > first.at && entries[entries.length - 2].at < last.at;
    return { note, entries, first, last, comparable, occurrence };
  });
}

export function readInquiryOrigin(value: unknown, graph?: Graph): InquiryOrigin | undefined {
  const target = readInquiryTarget(value, graph);
  const question = value && typeof value === "object" && "question" in value ? value.question : null;
  return target && typeof question === "string" && question.trim() && question.length <= 2000
    ? { ...target, question: question.trim() } : undefined;
}

/** Exact original substrings; accessible selection never rephrases the quote. */
export function inquirySentences(text: string): string[] {
  return inquirySentenceRanges(text).map(sentence => sentence.quote);
}

export function inquirySentenceRanges(text: string): { quote: string; quoteStart: number }[] {
  return Array.from(text.matchAll(/[^。！？!?\n]+[。！？!?]?/gu)).flatMap(match => {
    const quote = match[0].trim();
    return quote ? [{ quote, quoteStart: match.index + match[0].length - match[0].trimStart().length }] : [];
  });
}
