import type { Graph } from "@/types/anicca";
import { fissionPair } from "./seeds";

/** References are stored as short, literal passages. No private reviewer text is retained. */
export type ReadingEvidence = {
  first: string;
  second: string;
  consequence: string;
  /** The antithesis passage that takes up the first judgment, if distinct. */
  target?: string;
  /** How the result uses each source, in the same order as first and second. */
  uses?: [string, string];
};

function passage(value: unknown): value is string {
  return typeof value === "string" && Boolean(value.trim()) && value.length <= 440 && Array.from(value).length <= 220;
}

export function readEvidence(value: unknown): ReadingEvidence | undefined {
  if (!value || typeof value !== "object") return;
  const { first, second, consequence, uses, target } = value as Partial<ReadingEvidence>;
  if (!passage(first) || !passage(second) || !passage(consequence)) return;
  const evidence: ReadingEvidence = { first, second, consequence };
  if (Array.isArray(uses) && uses.length === 2 && passage(uses[0]) && passage(uses[1]))
    evidence.uses = [uses[0], uses[1]];
  if (passage(target) && !second.includes(target) && !consequence.includes(target)) evidence.target = target;
  return evidence;
}

/** Older workspaces may not contain evidence. Recheck all owners after import or edits. */
export function readingEvidence(graph: Graph, id: string) {
  const node = graph.nodes[id];
  const synthesis = node?.branchType === "合";
  const pair = synthesis ? null : fissionPair(graph, id);
  const ids = synthesis ? node.meta?.sourceNodeIds : pair && [pair.firstId, pair.secondId];
  if (!ids || ids.length !== 2 || ids[0] === ids[1]) return;
  const [first, second] = ids.map(key => graph.nodes[key]);
  const owner = synthesis ? node : second;
  const evidence = readEvidence(owner?.meta?.readingEvidence);
  if (!evidence || !first?.text?.includes(evidence.first) || !second?.text?.includes(evidence.second) ||
    !owner?.text?.includes(evidence.consequence) || (synthesis && !ids.every(key => node.parents.includes(key)))) return;
  if (evidence.uses && (!synthesis || !evidence.uses.every(part => owner.text!.includes(part)))) delete evidence.uses;
  if (evidence.target && (synthesis || !second.text.includes(evidence.target))) delete evidence.target;
  return { first, second, synthesis, evidence };
}
