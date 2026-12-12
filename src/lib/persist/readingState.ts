import type { Graph, SeedInstances } from "@/types/anicca";
import { seedConceptId } from "@/features/dialectic/seedInstances";

export const READING_STATE_KEY_PREFIX = "anicca_reading_v1:";
export type ReadingPosition = { scrollTop: number; anchor?: { offset: number; top: number } };
export type ReadingVisits = Record<string, { day: number; daysRead: number }>;
export type WorkspaceReadingState = { activeId: string | null; positions: Record<string, ReadingPosition>; visits?: ReadingVisits };

// Calendar dates, not timestamps or individual sessions. Copies share a concept.
export function readingDay(now: Date) {
  return Math.floor(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86400000);
}

export function recordReadingDay(visits: ReadingVisits, id: string, day: number): ReadingVisits {
  const previous = visits[id];
  if (previous?.day === day) return visits;
  const recent = Object.entries(visits).filter(([key]) => key !== id).slice(-999);
  return { ...Object.fromEntries(recent), [id]: { day, daysRead: Math.min(4, (previous?.daysRead ?? 0) + 1) } };
}

/** Distant drops alone move slightly toward or away from the reader.
 * A recent reread never competes with a direct relation (0.87). */
export function distantAttention(visit: ReadingVisits[string] | undefined, today: number) {
  if (!visit) return .64;
  const elapsed = Math.max(0, today - visit.day);
  return .54 + (.12 + .03 * visit.daysRead) * 2 ** (-elapsed / 7);
}

export function loadReadingState(workspaceId: string, graph: Graph, instances: SeedInstances): WorkspaceReadingState {
  const empty = { activeId: null, positions: {} };
  try {
    const raw = JSON.parse(localStorage.getItem(READING_STATE_KEY_PREFIX + workspaceId) || "null");
    if (raw?.version !== 1 || !raw.positions || typeof raw.positions !== "object" || Array.isArray(raw.positions)) return empty;
    const positions: Record<string, ReadingPosition> = {};
    for (const [id, value] of Object.entries(raw.positions).slice(-1000)) {
      const position = value as Partial<ReadingPosition> | null;
      if (!Object.prototype.hasOwnProperty.call(graph.nodes, id) || !position || typeof position.scrollTop !== "number" || !Number.isFinite(position.scrollTop)) continue;
      const anchor = position.anchor;
      positions[id] = { scrollTop: Math.max(0, Math.min(10_000_000, position.scrollTop)),
        ...(anchor && Number.isInteger(anchor.offset) && anchor.offset >= 0 && anchor.offset < (graph.nodes[id].text?.length || 0)
          && Number.isFinite(anchor.top) && Math.abs(anchor.top) <= 10_000 ? { anchor } : {}) };
    }
    const today = readingDay(new Date());
    const visits: ReadingVisits = {};
    if (raw.visits && typeof raw.visits === "object" && !Array.isArray(raw.visits)) {
      for (const [id, value] of Object.entries(raw.visits).slice(-1000)) {
        const visit = value as ReadingVisits[string] | null;
        if (!Object.prototype.hasOwnProperty.call(graph.nodes, id) || !visit || !Number.isInteger(visit.day) || visit.day < 0 || visit.day > today ||
          !Number.isInteger(visit.daysRead) || visit.daysRead < 1 || visit.daysRead > 4) continue;
        visits[id] = { day: visit.day, daysRead: visit.daysRead };
      }
    }
    return { activeId: typeof raw.activeId === "string" && seedConceptId(graph, instances, raw.activeId) ? raw.activeId : null,
      positions, ...(Object.keys(visits).length ? { visits } : {}) };
  } catch { return empty; }
}

export function saveReadingState(workspaceId: string, state: WorkspaceReadingState): boolean {
  try {
    localStorage.setItem(READING_STATE_KEY_PREFIX + workspaceId, JSON.stringify({ version: 1, ...state }));
    return true;
  } catch { return false; }
}
