import type { Graph } from "@/types/anicca";
import type { DialogueStageNode, DialogueSynthesisAction } from "./viewModel";
import type { DialecticContextMessage } from "./api";
import { compatibleCoordinates, graphGenerations, seedPerspectiveLabel, type ThinkingSpace } from "@/features/perspectives/model";
import { polarityLabel } from "@/features/perspectives/polarity";
import { savedView, windowLabel } from "@/features/perspectives/johari";
import { readAnnotation } from "./inquiry";

export function seedLabel(graph: Graph, id: string) {
  const node = graph.nodes[id];
  return node?.meta?.label || (node?.text || "想法").slice(0, 14);
}

/** Follow each side back to the nearest written thought. Stop at edits and
 * never substitute an assistant interpretation, a title or an unrelated root. */
export function writtenOrigins(graph: Graph, resultId: string) {
  const result = graph.nodes[resultId];
  if (!result) return [];
  const queue = [...(result.meta?.sourceNodeIds ?? result.parents)];
  const seen = new Set([resultId]);
  const originals: string[] = [];
  for (let i = 0; i < queue.length; i++) {
    const id = queue[i];
    if (seen.has(id) || !Object.prototype.hasOwnProperty.call(graph.nodes, id)) continue;
    seen.add(id);
    const node = graph.nodes[id];
    if (node.kind === "user" && node.text?.trim()) originals.push(id);
    else queue.push(...(node.meta?.sourceNodeIds ?? node.parents));
  }
  return originals;
}

function ordinaryBranchChildren(graph: Graph, sourceId: string) {
  return [...new Set(graph.nodes[sourceId]?.children || [])].map(id => graph.nodes[id]).filter(sibling =>
    sibling?.kind === "assistant" && ["正", "反"].includes(sibling.branchType || "") && !sibling.meta?.polarity &&
    sibling.parents.length === 1 && sibling.parents[0] === sourceId);
}

/** Collect all rounds once for a source with many windows. Never pair different generations. */
export function fissionRounds(graph: Graph, sourceId: string) {
  const groups = new Map<string | undefined, Graph["nodes"][string][]>();
  for (const node of ordinaryBranchChildren(graph, sourceId)) {
    const groupId = node.meta?.fissionGroupId;
    if (groupId !== undefined && (typeof groupId !== "string" || !groupId.trim())) continue;
    const siblings = groups.get(groupId);
    if (siblings) siblings.push(node);
    else groups.set(groupId, [node]);
  }
  return [...groups.values()].flatMap(siblings => {
    if (siblings.length !== 2) return [];
    const first = siblings.find(sibling => sibling.branchType === "正");
    const second = siblings.find(sibling => sibling.branchType === "反");
    return first && second ? [{ sourceId, firstId: first.id, secondId: second.id }] : [];
  });
}

/** Recover an exact fission pair; ambiguous legacy siblings never imply a pairing. */
export function fissionPair(graph: Graph, nodeId: string) {
  const node = graph.nodes[nodeId];
  if (!node || node.kind !== "assistant" || !["正", "反"].includes(node.branchType || "") ||
    node.meta?.polarity || node.parents.length !== 1) return null;
  return fissionRounds(graph, node.parents[0]).find(pair => pair.firstId === nodeId || pair.secondId === nodeId) ?? null;
}

/** Restore a user source only when it identifies a single ordinary round. */
export function ordinarySourcePair(graph: Graph, sourceId: string) {
  if (graph.nodes[sourceId]?.kind !== "user") return null;
  const children = ordinaryBranchChildren(graph, sourceId);
  if (children.length !== 2) return null;
  const pair = fissionPair(graph, children[0].id);
  return pair?.sourceId === sourceId && [pair.firstId, pair.secondId].includes(children[1].id) ? pair : null;
}

// The historical action field names remain compatible with saved views and pending previews.
// They identify source A/B here and do not impose a stance or common-parent constraint.
export function seedPairAction(graph: Graph, left: string, right: string): DialogueSynthesisAction | null {
  if (left === right || !graph.nodes[left]?.text?.trim() || !graph.nodes[right]?.text?.trim()) return null;
  return {
    key: [left, right].sort().join(":"), lineageParentId: "",
    thesisId: left, antithesisId: right, synthesisId: null,
    label: `${seedLabel(graph, left)} / ${seedLabel(graph, right)}`, available: true
  };
}

/** Bounded ancestry from BOTH sources, including direct assistant-to-assistant splits. */
export function buildSeedContext(graph: Graph, sourceIds: string[]): DialecticContextMessage[] {
  const seen = new Set<string>();
  const ancestry: { id: string; depth: number }[] = [];
  const queue = sourceIds.map((id) => ({ id, depth: 0 }));
  // Walk only relevant ancestors, including user origins beyond the recent window.
  // A cursor avoids repeated array shifts on long histories; seen also handles cycles.
  for (let cursor = 0; cursor < queue.length; cursor++) {
    const { id, depth } = queue[cursor];
    if (seen.has(id)) continue;
    const node = graph.nodes[id];
    if (!node) continue;
    seen.add(id);
    ancestry.push({ id, depth });
    for (const parent of node.parents) queue.push({ id: parent, depth: depth + 1 });
  }
  // Keep the same 16-node transport budget. Sources, user origins and subsequent
  // user corrections take precedence over older model-generated interpretations.
  const retained = new Set<string>();
  const priorities = [
    ...sourceIds,
    ...ancestry.filter(({ id }) => graph.nodes[id].kind === "user" && graph.nodes[id].parents.length === 0).map(({ id }) => id),
    ...ancestry.filter(({ id }) => graph.nodes[id].kind === "user").map(({ id }) => id),
    // A split occupies a level between syntheses, so the third prior 合 can
    // sit beyond depth four. Preserve it within the same budget, after users.
    ...ancestry.filter(({ id, depth }) => depth > 0 && graph.nodes[id].branchType === "合").slice(0, 3).map(({ id }) => id),
    ...ancestry.filter(({ depth }) => depth <= 4).map(({ id }) => id)
  ];
  for (const id of priorities) {
    if (retained.size >= 16) break;
    if (seen.has(id)) retained.add(id);
  }
  return ancestry.filter(({ id }) => retained.has(id)).reverse().flatMap(({ id }) => {
    const node = graph.nodes[id];
    const text = node.text || node.meta?.summary || "";
    const excerpt = text.length <= 1200 ? text : `${text.slice(0, 800)}\n[中段省略]\n${text.slice(-400)}`;
    const lens = windowLabel(savedView(node)) || seedPerspectiveLabel(node.meta?.perspective);
    const citation = node.meta?.inquiry ?? readAnnotation(node.meta?.annotation, graph);
    return [...(node.meta?.connectionInput ? [{ role: "user" as const, content: `[用户为本次联结补充] ${node.meta.connectionInput.slice(0, 2000)}` }] : []),
      ...(node.kind === "user" && citation ? [{ role: "user" as const,
        content: `[引用种子 ${citation.sourceNodeId}] ${citation.quote}` }] : []),
      { role: node.kind === "user" ? "user" as const : "assistant" as const,
      ...(node.branchType === "合" && !sourceIds.includes(id) ? { priorSynthesisId: id } : {}),
      content: `[${node.branchType || (polarityLabel(node.meta?.polarity) ? "极性视角" : "想法")} · ${seedLabel(graph, id)} · id=${id} · 来源=${node.parents.join(",") || "无"}${lens ? ` · 当时选择的角度=${lens}` : ""}] ${excerpt}` }];
  });
}

/** Eight visible seeds is a drawing budget; every other seed remains accessible in history. */
export function buildSeedScene(graph: Graph, focusId: string | null, pinnedId: string | null, thinkingSpace?: ThinkingSpace, budget = 8, requiredIds: string[] = [], generations = graphGenerations(graph)): DialogueStageNode[] {
  const all = Object.keys(graph.nodes);
  const limit = Math.max(3, Math.min(8, budget));
  const selected = new Set<string>();
  const retain = (id: string | null | undefined) => { if (id && graph.nodes[id] && selected.size < limit) selected.add(id); };
  requiredIds.forEach(retain);
  retain(focusId); retain(pinnedId);
  for (const id of [focusId, pinnedId]) if (id && graph.nodes[id]) {
    const node = graph.nodes[id];
    for (const parent of node.meta?.sourceNodeIds || node.parents) retain(parent);
  }
  for (const id of [focusId, pinnedId]) if (id && graph.nodes[id]) {
    for (const child of [...graph.nodes[id].children].reverse()) retain(child);
  }
  // A question's synthesis sits one step beyond its two branches. Keep that
  // completed thought visible together with the question and its sources.
  for (const id of [focusId, pinnedId]) if (id && graph.nodes[id]) {
    for (const child of [...graph.nodes[id].children].reverse()) {
      for (const descendant of [...(graph.nodes[child]?.children || [])].reverse()) {
        if (graph.nodes[descendant]?.branchType === "合") retain(descendant);
      }
    }
  }
  if (focusId && graph.nodes[focusId]) for (const parent of graph.nodes[focusId].parents) {
    for (const sibling of graph.nodes[parent]?.children || []) retain(sibling);
  }
  for (let i = all.length - 1; i >= 0 && selected.size < limit; i--) retain(all[i]);
  const visible = all.filter(id => selected.has(id));
  const positions = visible.length <= 3
    ? [[50, 36], [28, 61], [72, 61]]
    : visible.length <= 6 ? [[22, 27], [50, 27], [78, 27], [22, 72], [50, 72], [78, 72]]
    : [[22, 22], [50, 22], [78, 22], [22, 51], [50, 51], [78, 51], [35, 80], [65, 80]];
  return visible.map((id, index) => {
    const node = graph.nodes[id];
    const generation = generations.get(id) || 0;
    const coordinates = thinkingSpace && node.kind !== "user" ? compatibleCoordinates(node.meta?.perspective, thinkingSpace) : undefined;
    const positioned = coordinates && Object.values(coordinates).some(value => Math.abs(value || 0) > .05);
    return { id, label: seedLabel(graph, id), preview: node.text, summary: node.meta?.summary,
      originNodeIds: node.meta?.sourceNodeIds || node.parents,
      kind: node.kind, branchType: node.branchType, relation: id === focusId ? "focus" : "child",
      generation, perspective: node.meta?.perspective, polarity: node.meta?.polarity,
      seedZ: coordinates?.z !== undefined ? coordinates.z * .46 : Math.min(.24, generation * .065) - .12,
      ...(positioned ? { spatialCoordinates: coordinates } : {}),
      seedX: positions[index][0], seedY: positions[index][1],
      compactSeedX: visible.length <= 3 ? positions[index][0] : (index % 2 ? 73 : 27),
      compactSeedY: visible.length <= 3 ? positions[index][1] : 16 + Math.floor(index / 2) * (visible.length <= 6 ? 30 : 22) };
  });
}
