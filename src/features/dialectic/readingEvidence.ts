import type { Graph } from "@/types/anicca";
import { fissionPair } from "./seeds";

/** References are stored as short, literal passages. No private reviewer text is retained. */
export type ReadingEvidence = { first: string; second: string; consequence: string };

export function readEvidence(value: unknown): ReadingEvidence | undefined {
  if (!value || typeof value !== "object") return;
  const { first, second, consequence } = value as ReadingEvidence;
  if ([first, second, consequence].every(part => typeof part === "string" && part.trim() && Array.from(part).length <= 220))
    return { first, second, consequence };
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
  return { first, second, synthesis, evidence };
}
