import type { StagePoint } from "@/types/anicca";
import type { DialogueStageNode } from "./sceneProjection";

// The opening pair shares a baseline. Larger clusters stagger to leave reading lanes.
// These are starting points only: saved positions always win, including after resize.
function initialPosition(index: number, count: number, compact: boolean): StagePoint {
  const points = count <= 3
    ? count === 1 ? [[50, 42]] : count === 2 ? [[32, 43], [69, 55]]
      : compact ? [[50, 31], [27, 71], [73, 71]] : [[50, 31], [35, 69], [65, 69]]
    : compact
      ? count <= 6 ? [[28, 17], [72, 25], [26, 45], [73, 52], [30, 73], [72, 81]]
        : [[28, 14], [72, 19], [26, 36], [73, 41], [29, 58], [71, 63], [27, 79], [73, 84]]
      : count <= 4 ? [[30, 28], [68, 37], [35, 68], [75, 73]]
        : count <= 6 ? [[25, 26], [51, 35], [77, 23], [26, 66], [52, 75], [76, 63]]
          : [[23, 22], [50, 28], [77, 20], [28, 50], [57, 54], [80, 49], [35, 80], [68, 81]];
  const point = points[index];
  return { x: point[0], y: point[1] };
}

export function arrangeSeedScene(nodes: DialogueStageNode[]): DialogueStageNode[] {
  if (nodes.length > 8) return nodes;
  return nodes.map((node, index) => {
    const wide = initialPosition(index, nodes.length, false);
    const compact = initialPosition(index, nodes.length, true);
    const scores = node.spatialCoordinates;
    return { ...node, seedX: scores?.x !== undefined ? 50 + scores.x * 27 : wide.x,
      seedY: scores?.y !== undefined ? 50 - scores.y * 25 : wide.y,
      compactSeedX: scores?.x !== undefined ? 50 + scores.x * 25 : compact.x,
      compactSeedY: scores?.y !== undefined ? 50 - scores.y * 25 : compact.y };
  });
}

const grid: StagePoint[] = [];
for (let row = 0; row < 7; row++) {
  for (let column = 0; column < 9; column++) grid.push({
    x: 18 + column * 7.5 + (row % 2 ? 3 : 0),
    y: 16 + row * 10.5 + (column % 2 ? 2 : 0)
  });
}

/** Nodes laid out in different neighbourhoods can own the same saved point.
 * Resolve collisions for this view only, before projecting surfaces and labels. */
export function separateOrdinarySeeds(nodes: DialogueStageNode[], saved: Record<string, StagePoint>,
  { width, height, insets }: { width: number; height: number; insets: { top: number; bottom: number } },
  compact: boolean) {
  if (!width || !height) return saved;
  // Wide buttons grow with the viewport. Reserve their largest possible
  // radius without measuring animated DOM bounds or feeding them back into layout.
  const radius = compact ? { focus: 46, direct: 33, distant: 22 } : { focus: 84, direct: 59, distant: 38 };
  // Keep a 44px tap target clear of the source strip and composer.
  const top = Math.max(12, (insets.top + 22) / height * 100);
  const bottom = Math.min(84, (height - insets.bottom - 22) / height * 100);
  const visible = (point: StagePoint) => top < bottom && (point.y < top || point.y > bottom)
    ? { ...point, y: Math.max(top, Math.min(bottom, point.y)) } : point;
  const ordered = nodes.flatMap(({ id, ordinaryTier }) => saved[id] && ordinaryTier
    ? [{ id, point: compact ? visible(saved[id]) : saved[id], r: radius[ordinaryTier] }] : [])
    .sort((a, b) => b.r - a.r || a.id.localeCompare(b.id));
  const fixed: typeof ordered = [];
  const move: typeof ordered = [];
  const distance = (a: StagePoint, b: StagePoint) => Math.hypot((a.x - b.x) * width / 100, (a.y - b.y) * height / 100);
  // Reserve the focus, then its neighbours, then the other visible seeds.
  // Don't dislodge an unrelated node to make room for a returning one.
  for (const item of ordered) {
    // A slight overlap of outer edges is fine if both centres still have a 44px target.
    const overlaps = fixed.some(other => distance(item.point, other.point) < Math.max(item.r, other.r) + 22);
    if (overlaps) move.push(item);
    else fixed.push(item);
  }
  if (!move.length && fixed.every(item => item.point === saved[item.id])) return saved;
  const display = { ...saved };
  for (const item of fixed) display[item.id] = item.point;
  for (const item of move) {
    const clearance = (candidate: StagePoint) =>
      Math.min(...fixed.map(other => distance(candidate, other.point) - item.r - other.r));
    const choices = grid.map(visible).map(point => ({ point, gap: clearance(point), travel: distance(item.point, point) }));
    // Leave a caption lane where possible. On a tight stage maximise clearance.
    const free = choices.filter(choice => choice.gap >= 24);
    // A captioned seed against the toolbar has no room above it if a distant seed fills the row below.
    const cost = (choice: typeof choices[number]) => choice.travel + (item.r === radius.direct
      ? Math.max(0, insets.top + item.r + 44 - choice.point.y * height / 100) : 0);
    const best = free.length ? free.sort((a, b) => cost(a) - cost(b))[0]
      : choices.sort((a, b) => b.gap - a.gap || a.travel - b.travel)[0];
    const point = { ...item.point, ...best.point };
    display[item.id] = point;
    fixed.push({ ...item, point });
  }
  return display;
}

/** Preserve saved positions. Only new arrivals compete for space near their sources. */
export function placeSeeds(nodes: DialogueStageNode[], saved: Record<string, StagePoint> = {}, compact = false) {
  const result = { ...saved };
  const initial = Object.keys(saved).length === 0;
  const hasSpatialSeeds = nodes.some(node => node.spatialCoordinates);
  const occupied = nodes.flatMap(node => saved[node.id] ? [saved[node.id]] : []);
  const distance = (a: StagePoint, b: StagePoint) => Math.hypot((a.x - b.x) * (compact ? .65 : 1.4), a.y - b.y);
  for (const node of nodes) {
    if (result[node.id]) continue;
    const fallback = { x: compact ? node.compactSeedX ?? node.seedX : node.seedX,
      y: compact ? node.compactSeedY ?? node.seedY : node.seedY, ...(node.seedZ !== undefined ? { z: node.seedZ } : {}) };
    const origins = (node.originNodeIds || []).flatMap(id => result[id] ? [result[id]] : []);
    const midpoint = origins.length ? {
      x: origins.reduce((sum, point) => sum + point.x, 0) / origins.length,
      y: origins.reduce((sum, point) => sum + point.y, 0) / origins.length
    } : null;
    // A synthesis grows out of its sources: aim just below their midpoint so 正 · 反 → 合 reads downward.
    const converges = origins.length >= 2 && !node.spatialCoordinates;
    const center = midpoint && !node.spatialCoordinates
      ? converges ? { x: midpoint.x, y: Math.min(84, midpoint.y + (compact ? 14 : 16)) } : midpoint
      : fallback;
    const reach = (point: StagePoint) => distance(point, center) + (converges && midpoint && point.y < midpoint.y ? 40 : 0);
    let position = fallback;
    const minimumClearance = compact ? 22 : 29;
    if (!initial || node.spatialCoordinates || (hasSpatialSeeds && occupied.some(other => distance(fallback, other) < minimumClearance))) {
      let candidates: StagePoint[] = converges ? [center, fallback] : [fallback];
      candidates.push(...grid);
      const scores = node.spatialCoordinates;
      if (scores) {
        const matching = candidates.filter(point => (Math.abs(scores.x || 0) < .4 || ((point.x - 50) * (scores.x || 0) >= 0))
          && (Math.abs(scores.y || 0) < .4 || ((50 - point.y) * (scores.y || 0) >= 0)));
        if (matching.length) candidates = matching;
      }
      const clearance = (point: StagePoint) => Math.min(100, ...occupied.map(other => distance(point, other)));
      // A synthesis may sit a little closer: nearness to both sources is part of its meaning.
      const free = candidates.filter(point => clearance(point) >= minimumClearance * (converges ? .85 : 1));
      // Prefer a nearby open position; in a dense scene use the least crowded one.
      position = (free.length ? free.sort((a, b) => reach(a) - reach(b))
        : candidates.sort((a, b) => clearance(b) - clearance(a)))[0];
    }
    result[node.id] = { ...position, ...(node.seedZ !== undefined ? { z: node.seedZ } : {}) };
    occupied.push(position);
  }
  return result;
}
