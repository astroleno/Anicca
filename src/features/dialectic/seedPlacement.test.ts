import { arrangeSeedScene, placeSeeds, separateOrdinarySeeds } from "./seedPlacement";
import type { DialogueStageNode } from "./sceneProjection";

const seed = (id: string, x: number, y: number, origins: string[] = []): DialogueStageNode => ({
  id, label: id, kind: "assistant", relation: "child", seedX: x, seedY: y, originNodeIds: origins
});

it("preserves positions through growth, reordering, and reload", () => {
  const original = [seed("a", 50, 36), seed("b", 28, 61), seed("c", 72, 61)];
  const saved = placeSeeds(original);
  const growing = [seed("a", 22, 27), seed("b", 50, 27), seed("c", 78, 27), seed("d", 22, 72, ["a"])];
  const positions = placeSeeds(growing, saved);
  for (const node of original) expect(positions[node.id]).toEqual(saved[node.id]);
  expect(placeSeeds([...growing].reverse(), JSON.parse(JSON.stringify(positions)))).toEqual(positions);
});

it("places a synthesis near the midpoint of both sources without overlapping either", () => {
  const nodes = [seed("a", 28, 61), seed("b", 72, 61), seed("c", 50, 20, ["a", "b"])];
  const result = placeSeeds(nodes, { a: { x: 28, y: 61 }, b: { x: 72, y: 61 } });
  expect(Math.abs(result.c.x - 50)).toBeLessThan(10);
  expect(Math.abs(result.c.y - 61)).toBeLessThan(24);
  expect(result.c).not.toEqual(result.a);
  expect(result.c).not.toEqual(result.b);
});

it("leaves space between polarity-positioned seeds and ordinary seeds on the first layout", () => {
  for (const compact of [false, true]) {
    const polarized = { ...seed("polarized", 68, 37), compactSeedX: 68, compactSeedY: 37, spatialCoordinates: { x: .7, y: .5 } };
    const ordinary = { ...seed("ordinary", 68, 37), compactSeedX: 68, compactSeedY: 37 };
    const positions = placeSeeds([polarized, ordinary], {}, compact);
    expect(Math.hypot((positions.polarized.x - positions.ordinary.x) * (compact ? .65 : 1.4), positions.polarized.y - positions.ordinary.y)).toBeGreaterThanOrEqual(compact ? 22 : 29);
  }
});

it("keeps compact clusters separated and preserves saved layouts when the scene changes", () => {
  for (let count = 1; count <= 8; count++) {
    const nodes = Array.from({ length: count }, (_, i) => seed(`node-${i}`, 50, 50));
    const scene = arrangeSeedScene(nodes);
    const positions = placeSeeds(scene, {}, true);
    const points = Object.values(positions);
    // At the narrow supported viewport, settled seed hit areas must stay distinct.
    for (let i = 0; i < points.length; i++) {
      expect(points[i].x).toBeGreaterThanOrEqual(12);
      expect(points[i].x).toBeLessThanOrEqual(88);
      for (let j = i + 1; j < points.length; j++) {
        expect(Math.hypot((points[i].x - points[j].x) * 3.2, (points[i].y - points[j].y) * 4.5)).toBeGreaterThan(88);
      }
    }
    expect(placeSeeds(arrangeSeedScene([...nodes].reverse()), positions, true)).toEqual(positions);
  }
});

it("lets a synthesis grow just below the pair it came from", () => {
  const seed = (id: string, originNodeIds?: string[]) => ({ id, originNodeIds } as unknown as DialogueStageNode);
  const pair = arrangeSeedScene([seed("root"), seed("thesis", ["root"]), seed("antithesis", ["root"])]);
  for (const compact of [false, true]) {
    const saved = placeSeeds(pair, {}, compact);
    const placed = placeSeeds([...pair, seed("synthesis", ["thesis", "antithesis"])], saved, compact);
    const midX = (saved.thesis.x + saved.antithesis.x) / 2, midY = (saved.thesis.y + saved.antithesis.y) / 2;
    expect(placed.synthesis.y).toBeGreaterThan(midY);
    expect(Math.abs(placed.synthesis.x - midX)).toBeLessThan(10);
    expect(placed.thesis).toEqual(saved.thesis);
  }
});

it("balances a new pair around its source without moving saved or spatial positions", () => {
  const nodes = [seed("root", 50, 30), seed("yes", 25, 70, ["root"]), seed("no", 75, 70, ["root"])];
  const scene = arrangeSeedScene(nodes);
  for (const compact of [true, false]) {
    const { root, yes, no } = placeSeeds(scene, {}, compact);
    expect(root.x).toBe(50);
    expect(yes.y).toBe(no.y);
    expect(yes.y - root.y).toBeGreaterThan(35);
    expect(yes.x + no.x).toBe(100);
    const custom = { ...yes, x: 19, y: 57 };
    expect(placeSeeds(scene, { yes: custom }, compact).yes).toEqual(custom);
  }
  const placed = arrangeSeedScene([nodes[0], { ...nodes[1], spatialCoordinates: { x: -.8, y: .8 } }, nodes[2]]);
  expect(placed[1].seedY).toBe(30);
  expect(placed[1].compactSeedY).toBe(30);
});

describe("compact stage after returning from a synthesis", () => {
  const viewport = { width: 390, height: 539, insets: { top: 108, bottom: 6 } };
  const scene: DialogueStageNode[] = [
    { ...seed("focus", 21, 27), label: "退出须有交接", ordinaryTier: "focus", branchType: "反" },
    { ...seed("origin", 48, 79), ordinaryTier: "direct" },
    { ...seed("result", 48, 79), label: "退出须有交接", ordinaryTier: "direct", branchType: "合" }
  ];
  const positions = { focus: { x: 21, y: 27 }, origin: { x: 48, y: 79 }, result: { x: 48, y: 79, z: .12 } };

  it.each([0, 3])("separates overlapping centres after reload without changing saved points (offset %i)", dx => {
    const saved = { ...positions, result: { ...positions.result, x: 48 + dx } };
    const original = structuredClone(saved);
    const display = separateOrdinarySeeds(scene, saved, viewport, true);
    expect(display.focus).toEqual(saved.focus);
    expect(display.origin).toEqual(saved.origin);
    expect(display.result.z).toEqual(.12);
    expect(Math.hypot((display.result.x - display.origin.x) * 3.9, (display.result.y - display.origin.y) * 5.39)).toBeGreaterThan(66);
    expect(separateOrdinarySeeds([...scene].reverse(), original, viewport, true)).toEqual(display);
    expect(separateOrdinarySeeds(scene.map(n => ({ ...n, label: n.id })), saved, viewport, true)).toEqual(display);
    expect(saved).toEqual(original);
  });

  it("keeps the selected node clear of the toolbar on a short screen", () => {
    const display = separateOrdinarySeeds(scene, positions, { ...viewport, width: 320, height: 263 }, true);
    for (const point of Object.values(display)) {
      expect(point.y * 2.63).toBeGreaterThanOrEqual(129.99);
      expect(point.y * 2.63).toBeLessThanOrEqual(235.01);
    }
  });

  it("reserves caption space when the result coincides with its focused source under the toolbar", () => {
    const nodes: DialogueStageNode[] = [...scene, { ...seed("root", 50, 42), ordinaryTier: "distant" },
      { ...seed("other", 25.5, 60), ordinaryTier: "distant" }];
    const saved = { ...positions, result: positions.focus, root: { x: 50, y: 42 }, other: { x: 25.5, y: 60 } };
    const display = separateOrdinarySeeds(nodes, saved, { ...viewport, width: 320, height: 263 }, true);
    expect(display.result.y * 2.63).toBeGreaterThan(108 + 33 + 44);
    expect(display.result.x).toBeGreaterThan(display.origin.x);
  });

  it("leaves a tappable neighbour in place when only the outer edges overlap", () => {
    const saved = { focus: { x: 72, y: 25 }, origin: { x: 73, y: 52 } };
    const short = { width: 320, height: 263, insets: { top: 0, bottom: 0 } };
    expect(separateOrdinarySeeds(scene.slice(0, 2), saved, short, true)).toBe(saved);
  });

  it.each([63, 60])("keeps desktop neighbours clickable on return at x=%i", x => {
    const wide = { width: 1440, height: 604, insets: { top: 108, bottom: 0 } };
    const saved = { ...positions, origin: { x: 64.85, y: 75 }, result: { x, y: 79, z: .12 } };
    const original = structuredClone(saved);
    const display = separateOrdinarySeeds(scene, saved, wide, false);
    expect(display.focus).toEqual(saved.focus);
    expect(display.origin).toEqual(saved.origin);
    expect(display.result.z).toBe(.12);
    expect(Math.hypot((display.result.x - display.origin.x) * 14.4, (display.result.y - display.origin.y) * 6.04)).toBeGreaterThan(118);
    expect(separateOrdinarySeeds([...scene].reverse(), saved, wide, false)).toEqual(display);
    expect(saved).toEqual(original);
    expect(separateOrdinarySeeds(scene.slice(0, 2), saved, wide, false)).toBe(saved);
  });

  it("preserves distinct positions even if a hidden seed shares one", () => {
    expect(separateOrdinarySeeds(scene.slice(0, 2), positions, viewport, true)).toBe(positions);
  });
});
