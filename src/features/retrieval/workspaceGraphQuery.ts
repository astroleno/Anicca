import { AniccaNode, BranchType, Edge, Graph } from "@/types/anicca";
import { normalizeSeedPerspective, perspectiveLabel, readThinkingSpaceRequest, seedPerspectiveLabel } from "@/features/perspectives/model";
import { normalizePolarityOrigin, polarityAxis, polarityLabel } from "@/features/perspectives/polarity";
import { foldSearchText, isNegativeAction, phraseParts, searchTerms } from "./seedSearch";
import { termIndex } from "./wordMatch";
import { readInquiryOrigin } from "@/features/dialectic/inquiry";
import {
  RetrievalClampedOptions,
  RetrievalConfidence,
  RetrievalEdge,
  RetrievalGraphView,
  RetrievalNode,
  RetrievalNodeMatch,
  RetrievalRelation,
  RetrievalSubgraph
} from "./types";

type MatchField = RetrievalNodeMatch["matchedFields"][number];
type MatchKind = RetrievalNodeMatch["bestMatch"];
type RelationResolution = {
  relation: RetrievalRelation;
  confidence: RetrievalConfidence;
};
type SelectedNodeMeta = {
  seedRank: number;
  isSeed: boolean;
  distance: number;
  score: number;
};
type SelectedEdgeMeta = {
  edge: RetrievalEdge;
  seedRank: number;
  distance: number;
};

type NormalizeStats = {
  danglingEdges: number;
  duplicateEdges: number;
};

type NormalizedGraph = {
  view: RetrievalGraphView;
  stats: NormalizeStats;
};

type QueryOptions = {
  depth?: number;
  maxDepth?: number;
  maxNodes?: number;
  maxEdges?: number;
  seedLimit?: number;
  maxQueryChars?: number;
  relations?: RetrievalRelation[];
  direction?: "in" | "out" | "both";
  excludeNodeIds?: string[];
};

const DEFAULT_RELATIONS: RetrievalRelation[] = ["thesis", "antithesis", "polarity", "synthesis", "continuation", "inquiry"];
const ALL_RELATIONS: RetrievalRelation[] = [
  "lineage",
  "thesis",
  "antithesis",
  "polarity",
  "inquiry",
  "synthesis",
  "continuation",
  "source",
  "merge",
  "artifact",
  "growth:expand",
  "growth:counter_aha",
  "growth:merge_promote",
  "growth:resonate",
  "growth:reframe"
];
const EXPLICIT_REASON_RELATIONS: Record<string, RetrievalRelation> = {
  正: "thesis",
  反: "antithesis",
  polarity: "polarity",
  inquiry: "inquiry",
  continue: "continuation",
  synthesis: "synthesis",
  merge: "merge",
  "growth:expand": "growth:expand",
  "growth:counter_aha": "growth:counter_aha",
  "growth:merge_promote": "growth:merge_promote",
  "growth:resonate": "growth:resonate",
  "growth:reframe": "growth:reframe"
};
const RELATION_ORDER: Record<RetrievalRelation, number> = {
  thesis: 0,
  antithesis: 1,
  polarity: 1.5,
  inquiry: 3.5,
  synthesis: 2,
  continuation: 3,
  source: 4,
  merge: 5,
  artifact: 6,
  "growth:resonate": 7,
  "growth:expand": 8,
  "growth:counter_aha": 9,
  "growth:reframe": 10,
  "growth:merge_promote": 11,
  lineage: 12
};
const FIELD_ORDER: MatchField[] = [
  "label",
  "summary",
  "text",
  "viewpoint",
  "growthOperator",
  "growthArtworkId",
  "growthEventId",
  "branchType"
];
const FIELD_BONUS: Record<MatchField, number> = {
  label: 30,
  summary: 20,
  text: 10,
  viewpoint: 17,
  growthOperator: 18,
  growthArtworkId: 16,
  growthEventId: 14,
  branchType: 5
};
const MATCH_BASE: Record<MatchKind, number> = {
  exact: 100,
  prefix: 70,
  substring: 40
};
const MATCH_ORDER: Record<MatchKind, number> = {
  exact: 0,
  prefix: 1,
  substring: 2
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function asStringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

function isBranchType(value: unknown): value is BranchType {
  return value === "正" || value === "反" || value === "合";
}

function isRetrievalRelation(value: unknown): value is RetrievalRelation {
  return typeof value === "string" && ALL_RELATIONS.includes(value as RetrievalRelation);
}

function safeNodes(graph: Graph): Record<string, AniccaNode> {
  const maybeGraph = graph as unknown;
  if (!isRecord(maybeGraph) || !isRecord(maybeGraph.nodes)) {
    return {};
  }

  return maybeGraph.nodes as Record<string, AniccaNode>;
}

function safeEdges(graph: Graph): Record<string, Edge> {
  const maybeGraph = graph as unknown;
  if (!isRecord(maybeGraph) || !isRecord(maybeGraph.edges)) {
    return {};
  }

  return maybeGraph.edges as Record<string, Edge>;
}

function toRetrievalNode(id: string, node: AniccaNode, warnings: string[]): RetrievalNode | null {
  if (!node || !["user", "assistant", "merge"].includes(node.kind)) {
    warnings.push(`skipped node ${id}: unsupported kind`);
    return null;
  }

  const text = typeof node.text === "string" ? node.text : "";
  const summary = typeof node.meta?.summary === "string" ? node.meta.summary : undefined;
  const branchType = isBranchType(node.branchType) ? node.branchType : undefined;
  const label = [node.meta?.label, branchType, text, id]
    .find((value): value is string => typeof value === "string" && value.trim().length > 0)!
    .trim();

  return {
    id,
    label,
    text,
    summary,
    kind: node.kind,
    branchType,
    polarity: normalizePolarityOrigin(node.meta?.polarity),
    perspective: normalizeSeedPerspective(node.meta?.perspective),
    fissionFrame: readThinkingSpaceRequest(node.meta?.fissionFrame),
    inquiry: readInquiryOrigin(node.meta?.inquiry),
    ...(node.meta?.growth
      ? {
          growth: {
            operator: node.meta.growth.operator,
            artworkId: node.meta.growth.artworkId,
            sourceArtworkIds: asStringArray(node.meta.growth.sourceArtworkIds),
            eventId: node.meta.growth.eventId
          }
        }
      : {}),
    createdAt: typeof node.createdAt === "string" ? node.createdAt : ""
  };
}

function relationFromReason(reason: string | undefined): RetrievalRelation | null {
  if (!reason) {
    return null;
  }

  if (Object.prototype.hasOwnProperty.call(EXPLICIT_REASON_RELATIONS, reason)) {
    return EXPLICIT_REASON_RELATIONS[reason];
  }

  return null;
}

function inferRelationFromShape(from: RetrievalNode | undefined, to: RetrievalNode | undefined): RetrievalRelation | null {
  if (!from || !to) {
    return null;
  }

  if (to.polarity && to.branchType) return null;
  if (to.inquiry && !to.branchType) return "inquiry";

  if (to.kind === "assistant" && to.growth?.operator) {
    const growthRelation = `growth:${to.growth.operator}`;
    if (isRetrievalRelation(growthRelation)) {
      return growthRelation;
    }
  }

  if (to.kind === "merge") {
    return "merge";
  }

  if (to.kind === "assistant") {
    if (to.polarity && !to.branchType) return "polarity";
    if (to.branchType === "正") return "thesis";
    if (to.branchType === "反") return "antithesis";
  }

  if (from.kind === "assistant" && to.kind === "user") {
    return "continuation";
  }

  if (to.kind === "assistant" && to.branchType === "合") {
    return "synthesis";
  }

  return null;
}

function hasTargetMembership(fromId: string, toId: string, relation: RetrievalRelation, rawNodes: Record<string, AniccaNode>) {
  const target = rawNodes[toId];
  if (!target) {
    return false;
  }

  if (relation === "synthesis") {
    return asStringArray(target.parents).includes(fromId) || asStringArray(target.meta?.sourceNodeIds).includes(fromId);
  }

  if (relation.startsWith("growth:")) {
    return asStringArray(target.parents).includes(fromId) || asStringArray(target.meta?.sourceNodeIds).includes(fromId);
  }

  if (relation === "thesis" || relation === "antithesis" || relation === "polarity" || relation === "inquiry" || relation === "continuation" || relation === "merge") {
    return asStringArray(target.parents).includes(fromId);
  }

  return false;
}

function validateExplicitRelation(
  relation: RetrievalRelation,
  fromId: string,
  toId: string,
  from: RetrievalNode | undefined,
  to: RetrievalNode | undefined,
  rawNodes: Record<string, AniccaNode>
) {
  if (!from || !to || !hasTargetMembership(fromId, toId, relation, rawNodes)) {
    return false;
  }

  if (relation.startsWith("growth:")) {
    return to.kind === "assistant" && `growth:${to.growth?.operator}` === relation;
  }

  if (relation === "thesis") {
    return to.kind === "assistant" && to.branchType === "正" && !to.polarity;
  }

  if (relation === "antithesis") {
    return to.kind === "assistant" && to.branchType === "反" && !to.polarity;
  }

  if (relation === "polarity") {
    return to.kind === "assistant" && Boolean(to.polarity) && !to.branchType;
  }

  if (relation === "inquiry") {
    const origin = readInquiryOrigin(rawNodes[toId]?.meta?.inquiry, { nodes: rawNodes } as Graph);
    return Boolean(origin && !to.branchType && (to.kind === "user" ? origin.sourceNodeId === fromId
      : to.kind === "assistant" && from.kind === "user" && from.inquiry?.sourceNodeId === origin.sourceNodeId));
  }

  if (relation === "synthesis") {
    return to.kind === "assistant" && to.branchType === "合";
  }

  if (relation === "continuation") {
    return from.kind === "assistant" && to.kind === "user";
  }

  if (relation === "merge") {
    return to.kind === "merge";
  }

  return false;
}

function resolveEdgeRelation(
  reason: string | undefined,
  fromId: string,
  toId: string,
  from: RetrievalNode | undefined,
  to: RetrievalNode | undefined,
  rawNodes: Record<string, AniccaNode>,
  warnings: string[],
  edgeId: string
): RelationResolution | null {
  const explicit = relationFromReason(reason);
  if (explicit) {
    if (!validateExplicitRelation(explicit, fromId, toId, from, to, rawNodes)) {
      warnings.push(`edge ${edgeId}: explicit ${explicit} failed endpoint validation`);
      return null;
    }

    return {
      relation: explicit,
      confidence: "explicit"
    };
  }

  if (reason?.startsWith("growth:")) {
    warnings.push(`edge ${edgeId}: unknown growth edge reason "${reason}" skipped`);
    return null;
  }

  if (reason && isRetrievalRelation(reason)) {
    warnings.push(`edge ${edgeId}: unsupported reserved edge reason "${reason}" skipped`);
    return null;
  }

  const inferred = inferRelationFromShape(from, to);
  if (reason && inferred) {
    warnings.push(`edge ${edgeId}: unknown edge reason "${reason}", checking endpoint membership`);
  } else if (reason && !inferred) {
    warnings.push(`edge ${edgeId}: unknown edge reason "${reason}"`);
  }

  if (!inferred) {
    return null;
  }

  if (inferred === "inquiry" && !validateExplicitRelation(inferred, fromId, toId, from, to, rawNodes)) return null;

  if (!hasTargetMembership(fromId, toId, inferred, rawNodes)) {
    warnings.push(`edge ${edgeId}: skipped inferred ${inferred} because ${toId} does not declare ${fromId}`);
    return null;
  }

  return {
    relation: inferred,
    confidence: "derived"
  };
}

function compareEdges(left: RetrievalEdge, right: RetrievalEdge) {
  const confidenceDelta = confidenceOrder(left.confidence) - confidenceOrder(right.confidence);
  if (confidenceDelta !== 0) return confidenceDelta;
  const relationDelta = RELATION_ORDER[left.relation] - RELATION_ORDER[right.relation];
  if (relationDelta !== 0) return relationDelta;
  const fromDelta = left.from.localeCompare(right.from);
  if (fromDelta !== 0) return fromDelta;
  const toDelta = left.to.localeCompare(right.to);
  if (toDelta !== 0) return toDelta;
  return left.id.localeCompare(right.id);
}

function confidenceOrder(confidence: RetrievalConfidence) {
  if (confidence === "explicit") return 0;
  if (confidence === "derived") return 1;
  return 2;
}

function normalizeRetrievalNodes(rawNodes: Record<string, AniccaNode>, warnings: string[]) {
  const nodes: Record<string, RetrievalNode> = Object.create(null);
  for (const [nodeId, node] of Object.entries(rawNodes)) {
    const normalized = toRetrievalNode(typeof node?.id === "string" ? node.id : nodeId, node, warnings);
    if (normalized) {
      nodes[normalized.id] = normalized;
    }
  }

  return nodes;
}

function normalizeGraphInternal(graph: Graph): NormalizedGraph {
  const rawNodes = safeNodes(graph);
  const rawEdges = safeEdges(graph);
  const warnings: string[] = [];
  const stats: NormalizeStats = {
    danglingEdges: 0,
    duplicateEdges: 0
  };
  const nodes = normalizeRetrievalNodes(rawNodes, warnings);
  const edges: RetrievalEdge[] = [];
  const seenKeys = new Set<string>();
  const explicitPairs = new Map<string, Set<RetrievalRelation>>();

  function pairKey(from: string, to: string) {
    return `${from}->${to}`;
  }

  function rememberExplicitPair(from: string, to: string, relation: RetrievalRelation) {
    const key = pairKey(from, to);
    const relations = explicitPairs.get(key) || new Set<RetrievalRelation>();
    relations.add(relation);
    explicitPairs.set(key, relations);
  }

  function addEdge(edge: RetrievalEdge, source: "explicit" | "derived") {
    const key = `${edge.from}->${edge.to}:${edge.relation}`;
    if (seenKeys.has(key)) {
      stats.duplicateEdges += 1;
      warnings.push(`duplicate edge skipped: ${key}`);
      return false;
    }

    seenKeys.add(key);
    edges.push(edge);
    if (source === "explicit") {
      rememberExplicitPair(edge.from, edge.to, edge.relation);
    }
    return true;
  }

  for (const [edgeKey, edge] of Object.entries(rawEdges)) {
    const edgeId = typeof edge?.id === "string" ? edge.id : edgeKey;
    const from = typeof edge?.from === "string" ? edge.from : "";
    const to = typeof edge?.to === "string" ? edge.to : "";
    const fromNode = nodes[from];
    const toNode = nodes[to];
    if (!from || !to || !fromNode || !toNode) {
      stats.danglingEdges += 1;
      warnings.push(`edge ${edgeId}: dangling endpoint ${from || "<missing>"} -> ${to || "<missing>"}`);
      continue;
    }

    const resolution = resolveEdgeRelation(edge.reason, from, to, fromNode, toNode, rawNodes, warnings, edgeId);
    if (!resolution) {
      warnings.push(`edge ${edgeId}: skipped because relation could not be inferred`);
      continue;
    }

    addEdge(
      {
        id: edgeId,
        from,
        to,
        relation: resolution.relation,
        confidence: resolution.confidence,
        reason: edge.reason
      },
      resolution.confidence === "explicit" ? "explicit" : "derived"
    );
  }

  function addDerivedEdge(from: string, to: string, reason: string, relation: RetrievalRelation, sourceId: string) {
    if (!nodes[from] || !nodes[to]) {
      stats.danglingEdges += 1;
      warnings.push(`derived edge ${sourceId}: dangling endpoint ${from} -> ${to}`);
      return;
    }

    if (seenKeys.has(`${from}->${to}:${relation}`)) {
      return;
    }

    const explicitRelations = explicitPairs.get(pairKey(from, to));
    if (explicitRelations) {
      if (!explicitRelations.has(relation)) {
        warnings.push(`derived edge ${sourceId}: graph.edges conflict for ${from} -> ${to}, kept explicit edge`);
      }
      return;
    }

    addEdge(
      {
        id: sourceId,
        from,
        to,
        relation,
        confidence: "derived",
        reason
      },
      "derived"
    );
  }

  for (const [nodeId, node] of Object.entries(rawNodes)) {
    const normalizedNode = nodes[typeof node?.id === "string" ? node.id : nodeId];
    if (!normalizedNode) {
      continue;
    }

    for (const parentId of asStringArray(node.parents)) {
      const relation = inferRelationFromShape(nodes[parentId], normalizedNode);
      if (!relation) {
        stats.danglingEdges += nodes[parentId] ? 0 : 1;
        warnings.push(`parent backfill ${parentId} -> ${normalizedNode.id}: dangling or unsupported relation`);
        continue;
      }
      addDerivedEdge(parentId, normalizedNode.id, "parent", relation, `derived_parent:${parentId}->${normalizedNode.id}:${relation}`);
    }

    for (const childId of asStringArray(node.children)) {
      const relation = inferRelationFromShape(normalizedNode, nodes[childId]);
      if (!relation) {
        stats.danglingEdges += nodes[childId] ? 0 : 1;
        warnings.push(`child backfill ${normalizedNode.id} -> ${childId}: dangling or unsupported relation`);
        continue;
      }
      addDerivedEdge(normalizedNode.id, childId, "child", relation, `derived_child:${normalizedNode.id}->${childId}:${relation}`);
    }

    if (normalizedNode.kind === "assistant" && normalizedNode.branchType === "合") {
      for (const sourceNodeId of asStringArray(node.meta?.sourceNodeIds)) {
        if (!nodes[sourceNodeId]) {
          stats.danglingEdges += 1;
          warnings.push(`sourceNodeIds backfill ${sourceNodeId} -> ${normalizedNode.id}: dangling source`);
          continue;
        }
        addDerivedEdge(
          sourceNodeId,
          normalizedNode.id,
          "sourceNodeIds",
          "synthesis",
          `derived_source:${sourceNodeId}->${normalizedNode.id}:synthesis`
        );
      }

      if (typeof node.meta?.lineageParentId === "string") {
        const lineageParentId = node.meta.lineageParentId;
        if (nodes[lineageParentId]?.kind === "user") {
          addDerivedEdge(
            normalizedNode.id,
            lineageParentId,
            "lineageParentId",
            "lineage",
            `derived_lineage:${normalizedNode.id}->${lineageParentId}:lineage`
          );
        } else {
          stats.danglingEdges += 1;
          warnings.push(`lineageParentId backfill ${normalizedNode.id} -> ${lineageParentId}: dangling parent`);
        }
      }
    }
  }

  return {
    view: {
      nodes,
      edges: [...edges].sort(compareEdges),
      warnings
    },
    stats
  };
}

export function normalizeGraphForRetrieval(graph: Graph): RetrievalGraphView {
  return normalizeGraphInternal(graph).view;
}

export function getNode(graph: Graph, nodeId: string): RetrievalNode | null {
  const raw = safeNodes(graph);
  const item = Object.prototype.hasOwnProperty.call(raw, nodeId) ? raw[nodeId] : undefined;
  if (item?.id === nodeId) return toRetrievalNode(nodeId, item, []);
  // Imports may use a storage key other than the saved node id.
  return normalizeRetrievalNodes(raw, [])[nodeId] || null;
}

function queryTerms(query: string, maxQueryChars: number) {
  const normalized = foldSearchText(query.slice(0, maxQueryChars));
  return searchTerms(normalized);
}

function matchKind(value: string, term: string, allowPrefix: boolean): MatchKind | null {
  if (value === term) return "exact";
  const index = termIndex(value, term, allowPrefix);
  return index < 0 ? null : index === 0 ? "prefix" : "substring";
}

function scoreNodes(nodes: RetrievalGraphView["nodes"], query: string, maxQueryChars: number): RetrievalNodeMatch[] {
  const terms = queryTerms(query, maxQueryChars);
  if (!terms.length) {
    return [];
  }

  const alternatives = terms.map(phraseParts);
  const required = terms.filter((term, index) => isNegativeAction(term) || alternatives[index].some(isNegativeAction));
  const matches = Object.values(nodes)
    .map((node) => {
      const viewpoint = [node.polarity ? `${polarityAxis(node.polarity).label} ${polarityLabel(node.polarity)} ${perspectiveLabel(node.polarity.frame)}` : "",
        node.fissionFrame ? perspectiveLabel(node.fissionFrame) : seedPerspectiveLabel(node.perspective), node.inquiry?.quote, node.inquiry?.question].filter(Boolean).join(" ");
      let bestScore = 0;
      let bestMatch: MatchKind | null = null;
      let bestFieldOrder = FIELD_ORDER.length;
      const matchedFields: MatchField[] = [];
      const covered = new Set<string>();
      let literal = false;

      for (const field of FIELD_ORDER) {
        const value =
          field === "branchType" ? node.branchType :
          field === "viewpoint" ? viewpoint :
          field === "growthOperator" ? node.growth?.operator :
          field === "growthArtworkId" ? node.growth?.artworkId :
          field === "growthEventId" ? node.growth?.eventId :
          node[field];
        if (typeof value !== "string" || !value.trim()) {
          continue;
        }

        let bestFieldMatch: MatchKind | null = null;
        const folded = foldSearchText(value);
        for (let index = 0; index < terms.length; index++) {
          const term = terms[index];
          const parts = alternatives[index];
          let current = matchKind(folded, term, terms.length === 1);
          if (current) literal = true;
          else if (parts.length && parts.every(part => termIndex(folded, part) >= 0)) current = "substring";
          if (!current) continue;
          covered.add(term);
          if (!bestFieldMatch || MATCH_ORDER[current] < MATCH_ORDER[bestFieldMatch]) {
            bestFieldMatch = current;
          }
        }

        if (!bestFieldMatch) {
          continue;
        }

        matchedFields.push(field);
        const score = MATCH_BASE[bestFieldMatch] + FIELD_BONUS[field];
        if (
          score > bestScore ||
          (score === bestScore && (!bestMatch || MATCH_ORDER[bestFieldMatch] < MATCH_ORDER[bestMatch])) ||
          (score === bestScore && FIELD_ORDER.indexOf(field) < bestFieldOrder)
        ) {
          bestScore = score;
          bestMatch = bestFieldMatch;
          bestFieldOrder = FIELD_ORDER.indexOf(field);
        }
      }

      if (!bestMatch || required.some(term => !covered.has(term))) {
        return null;
      }

      return {
        node,
        // Preserve single-term scoring. For a compound query prefer broad
        // coverage to a title that only repeats one word of a longer request.
        score: bestScore + (terms.length > 1 ? 100 * covered.size / terms.length : 0) - (literal ? 0 : 25),
        rank: 0,
        bestMatch,
        matchedFields
      };
    })
    .filter((match): match is Omit<RetrievalNodeMatch, "rank"> & { rank: number } => Boolean(match))
    .sort((left, right) => {
      if (right.score !== left.score) return right.score - left.score;
      if (MATCH_ORDER[left.bestMatch] !== MATCH_ORDER[right.bestMatch]) {
        return MATCH_ORDER[left.bestMatch] - MATCH_ORDER[right.bestMatch];
      }
      const leftFieldOrder = FIELD_ORDER.indexOf(left.matchedFields[0]);
      const rightFieldOrder = FIELD_ORDER.indexOf(right.matchedFields[0]);
      if (leftFieldOrder !== rightFieldOrder) return leftFieldOrder - rightFieldOrder;
      return left.node.id.localeCompare(right.node.id);
    });

  return matches.map((match, index) => ({
    ...match,
    rank: index + 1
  }));
}

export function findByLabelOrText(
  graph: Graph,
  query: string,
  options: {
    limit?: number;
    maxQueryChars?: number;
  } = {}
): RetrievalNodeMatch[] {
  const maxQueryChars = clampInteger(options.maxQueryChars ?? 500, 0, 500);
  const limit = Math.max(0, Math.floor(options.limit ?? 20));
  if (!limit || !maxQueryChars || !query.trim()) return [];
  // Keyword search has no need to validate, backfill and sort every edge.
  return scoreNodes(normalizeRetrievalNodes(safeNodes(graph), []), query, maxQueryChars).slice(0, limit);
}

function clampInteger(value: number, min: number, max: number) {
  if (!Number.isFinite(value)) {
    return max;
  }

  return Math.min(max, Math.max(min, Math.floor(value)));
}

function dedupeRelations(relations: RetrievalRelation[]) {
  const seen = new Set<RetrievalRelation>();
  const result: RetrievalRelation[] = [];
  for (const relation of relations) {
    if (!isRetrievalRelation(relation) || seen.has(relation)) {
      continue;
    }
    seen.add(relation);
    result.push(relation);
  }
  return result;
}

function clampOptions(options: QueryOptions, warnings: string[]): RetrievalClampedOptions {
  const requestedMaxDepth = options.maxDepth ?? 2;
  const maxDepth = clampInteger(requestedMaxDepth, 0, 2);
  const depth = clampInteger(options.depth ?? 2, 0, maxDepth);
  const maxNodes = clampInteger(options.maxNodes ?? 20, 0, 20);
  const maxEdges = clampInteger(options.maxEdges ?? 40, 0, 40);
  const seedLimit = clampInteger(options.seedLimit ?? 3, 0, 3);
  const maxQueryChars = clampInteger(options.maxQueryChars ?? 500, 0, 500);
  const relations = dedupeRelations(options.relations || DEFAULT_RELATIONS);
  const direction = options.direction === "in" || options.direction === "out" ? options.direction : "both";

  if (
    requestedMaxDepth !== maxDepth ||
    (options.depth ?? 2) !== depth ||
    (options.maxNodes ?? 20) !== maxNodes ||
    (options.maxEdges ?? 40) !== maxEdges ||
    (options.seedLimit ?? 3) !== seedLimit ||
    (options.maxQueryChars ?? 500) !== maxQueryChars
  ) {
    warnings.push("query options clamped to Phase 1A safety limits");
  }

  return {
    depth,
    maxDepth,
    maxNodes,
    maxEdges,
    seedLimit,
    maxQueryChars,
    relations: relations.length ? relations : [...DEFAULT_RELATIONS],
    direction
  };
}

function edgeTouchesExcluded(edge: RetrievalEdge, excludeNodeIds: Set<string>) {
  return excludeNodeIds.has(edge.from) || excludeNodeIds.has(edge.to);
}

function otherEndpoint(edge: RetrievalEdge, currentNodeId: string, direction: RetrievalClampedOptions["direction"]) {
  if ((direction === "out" || direction === "both") && edge.from === currentNodeId) {
    return edge.to;
  }
  if ((direction === "in" || direction === "both") && edge.to === currentNodeId) {
    return edge.from;
  }
  return null;
}

export function queryWorkspaceGraph(graph: Graph, query: string, options: QueryOptions = {}): RetrievalSubgraph {
  const normalized = normalizeGraphInternal(graph);
  const warnings = [...normalized.view.warnings];
  const clampedOptions = clampOptions(options, warnings);
  const relationSet = new Set(clampedOptions.relations);
  const excludeNodeIds = new Set(options.excludeNodeIds || []);
  const omitted = {
    matches: 0,
    nodes: 0,
    edges: 0,
    excludedNodes: 0,
    danglingEdges: normalized.stats.danglingEdges,
    duplicateEdges: normalized.stats.duplicateEdges
  };
  const excludedSeen = new Set<string>();
  const allMatches = scoreNodes(normalized.view.nodes, query, clampedOptions.maxQueryChars);

  function noteExcluded(nodeId: string) {
    if (!excludedSeen.has(nodeId)) {
      excludedSeen.add(nodeId);
      omitted.excludedNodes = excludedSeen.size;
    }
  }

  const includedMatches = allMatches.filter((match) => {
    if (excludeNodeIds.has(match.node.id)) {
      noteExcluded(match.node.id);
      return false;
    }
    return true;
  });
  const seedCount = Math.min(clampedOptions.seedLimit, clampedOptions.maxNodes);
  omitted.nodes = Math.max(0, Math.min(includedMatches.length, clampedOptions.seedLimit) - seedCount);
  const seedMatches = includedMatches.slice(0, seedCount).map((match, index) => ({
    ...match,
    rank: index + 1
  }));
  omitted.matches = Math.max(0, allMatches.length - seedMatches.length);

  const selectedNodes = new Map<string, RetrievalNode>();
  const selectedNodeMeta = new Map<string, SelectedNodeMeta>();
  const selectedEdges: SelectedEdgeMeta[] = [];
  const visited = new Set<string>();
  const queue: Array<{ nodeId: string; depth: number }> = [];
  const scoreByNodeId = new Map(allMatches.map((match) => [match.node.id, match.score]));

  for (const match of seedMatches) {
    selectedNodes.set(match.node.id, match.node);
    selectedNodeMeta.set(match.node.id, {
      seedRank: match.rank,
      isSeed: true,
      distance: 0,
      score: match.score
    });
    visited.add(match.node.id);
    queue.push({ nodeId: match.node.id, depth: 0 });
  }

  // Index only the requested directions, in existing confidence/relationship order.
  const adjacent = new Map<string, RetrievalEdge[]>();
  const append = (id: string, edge: RetrievalEdge) => {
    const list = adjacent.get(id);
    if (list) list.push(edge);
    else adjacent.set(id, [edge]);
  };
  if (queue.length && clampedOptions.depth) {
    for (const edge of normalized.view.edges) {
      if (!relationSet.has(edge.relation)) continue;
      if (clampedOptions.direction !== "in") append(edge.from, edge);
      if (clampedOptions.direction === "in" || (clampedOptions.direction === "both" && edge.from !== edge.to)) append(edge.to, edge);
    }
  }
  for (let cursor = 0; cursor < queue.length; cursor++) {
    const current = queue[cursor];
    if (current.depth >= clampedOptions.depth) {
      continue;
    }

    for (const edge of adjacent.get(current.nodeId) ?? []) {
      const nextNodeId = otherEndpoint(edge, current.nodeId, clampedOptions.direction);
      if (!nextNodeId) {
        continue;
      }

      if (edgeTouchesExcluded(edge, excludeNodeIds)) {
        noteExcluded(nextNodeId);
        omitted.edges += 1;
        continue;
      }

      const nextNode = normalized.view.nodes[nextNodeId];
      if (!nextNode) {
        omitted.danglingEdges += 1;
        omitted.edges += 1;
        continue;
      }

      if (visited.has(nextNodeId)) {
        continue;
      }

      if (selectedNodes.size >= clampedOptions.maxNodes) {
        omitted.nodes += 1;
        omitted.edges += 1;
        continue;
      }

      if (selectedEdges.length >= clampedOptions.maxEdges) {
        omitted.edges += 1;
        continue;
      }

      visited.add(nextNodeId);
      selectedNodes.set(nextNodeId, nextNode);
      const currentMeta = selectedNodeMeta.get(current.nodeId);
      selectedNodeMeta.set(nextNodeId, {
        seedRank: currentMeta?.seedRank ?? Number.POSITIVE_INFINITY,
        isSeed: false,
        distance: current.depth + 1,
        score: scoreByNodeId.get(nextNodeId) || 0
      });
      selectedEdges.push({
        edge,
        seedRank: currentMeta?.seedRank ?? Number.POSITIVE_INFINITY,
        distance: current.depth + 1
      });
      queue.push({ nodeId: nextNodeId, depth: current.depth + 1 });
    }
  }

  const nodes = [...selectedNodes.values()].sort((left, right) => {
    const leftMeta = selectedNodeMeta.get(left.id) || {
      seedRank: Number.POSITIVE_INFINITY,
      isSeed: false,
      distance: Number.POSITIVE_INFINITY,
      score: 0
    };
    const rightMeta = selectedNodeMeta.get(right.id) || {
      seedRank: Number.POSITIVE_INFINITY,
      isSeed: false,
      distance: Number.POSITIVE_INFINITY,
      score: 0
    };
    if (leftMeta.isSeed !== rightMeta.isSeed) return leftMeta.isSeed ? -1 : 1;
    if (leftMeta.isSeed && leftMeta.seedRank !== rightMeta.seedRank) return leftMeta.seedRank - rightMeta.seedRank;
    if (leftMeta.distance !== rightMeta.distance) return leftMeta.distance - rightMeta.distance;
    if (rightMeta.score !== leftMeta.score) return rightMeta.score - leftMeta.score;
    return left.id.localeCompare(right.id);
  });
  const edges = [...selectedEdges]
    .sort((left, right) => {
      if (left.seedRank !== right.seedRank) return left.seedRank - right.seedRank;
      if (left.distance !== right.distance) return left.distance - right.distance;
      return compareEdges(left.edge, right.edge);
    })
    .map((entry) => entry.edge);

  return {
    nodes,
    edges,
    seedNodeIds: seedMatches.map((match) => match.node.id),
    seedMatches,
    clampedOptions,
    omitted,
    warnings
  };
}
