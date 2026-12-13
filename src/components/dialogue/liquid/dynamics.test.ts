import { annotatePerspective, johariThinkingSpace } from "@/features/perspectives/model";
import type { DialogueMetaballNode } from "../metaball/model";
import { seedColorPolarity } from "./color";
import { LiquidDepthMotion } from "./depth";
import { formingGroup, formingTargets, RIPPLE_SECONDS, stretchAxis, SurfaceDynamics } from "./dynamics";
import { LiquidFrame } from "./frame";
import { RESTING_LIQUID_BLEND } from "./fusion";

const a: DialogueMetaballNode = { id: "a", role: "thesis", radius: .1, center: [-.1, 0], depth: .05, color: [.9, .7, .6], emphasis: 1 };
const b: DialogueMetaballNode = { ...a, id: "b", role: "antithesis", center: [.1, 0], depth: -.05 };
const middle: DialogueMetaballNode = { ...a, id: "pending-synthesis", role: "synthesis", center: [0, 0], depth: 0,
  generating: true, emergeFrom: ["a", "b"] };
const result: DialogueMetaballNode = { ...middle, id: "c", generating: false, emergeFrom: ["pending-synthesis", "a", "b"] };
const other: DialogueMetaballNode = { ...a, id: "other", depth: 0 };
const waiting = [other, middle, b, a];

function recorder() {
  const frame = new LiquidFrame(), values: Record<string, number> = {};
  return (nodes: DialogueMetaballNode[], t: number, interaction?: Parameters<LiquidFrame["update"]>[2]) => {
    frame.update(nodes, t, interaction, (key, value) => { values[key] = value; });
    return { ...values };
  };
}

it("stretches along the line of contact without a flip at overlap", () => {
  const [x, y] = stretchAxis(a, b, .1);
  expect(x).toBeCloseTo(.1);
  expect(y).toBe(0);
  expect(stretchAxis(b, a, .1)[0]).toBeCloseTo(x);
  expect(stretchAxis(a, { ...b, center: [-.1, .2] }, .1)[0]).toBeCloseTo(-x);
  expect(stretchAxis(a, { ...b, center: [.1, .2] }, .1)[1]).toBeCloseTo(x);
  expect(stretchAxis(a, a, .1)).toEqual([0, 0]);
});

it("opens coincident drops into two connected lobes without moving stored anchors or unrelated drops", () => {
  const stacked: DialogueMetaballNode[] = [a, { ...b, center: a.center }, { ...middle, center: a.center }, other];
  const [left, right, centre, rest] = formingTargets(stacked, .48);
  expect(left.center[0]).toBeLessThan(centre.center[0]);
  expect(right.center[0]).toBeGreaterThan(centre.center[0]);
  expect(left.center[0] + left.radius).toBeGreaterThan(centre.center[0] - centre.radius);
  expect(left.center[0] - left.radius).toBeGreaterThan(-.24);
  expect(stacked[0].center).toEqual(stacked[1].center);
  expect(rest).toBe(other);
  expect(formingTargets([a, b], .48)[0]).toBe(a);
});

it("brings only the named volumes to a common depth, preserving screen anchors", () => {
  const { nodes } = new LiquidDepthMotion().step(waiting, 0, false);
  expect(nodes.map(node => node.center)).toEqual(waiting.map(node => node.center));
  expect(nodes.slice(1).every(node => node.depth === 0)).toBe(true);
  expect(nodes[0].depth).toBeGreaterThan(0);
  expect(formingGroup([middle, a, other])).toBeUndefined();
  expect(formingGroup([{ ...middle, emergeFrom: ["a", "a"] }, a, b])).toBeUndefined();
});

it("keeps the neck through release, hands it to the actual result and lets it recede", () => {
  const draw = recorder(), drag = { draggedId: "a", partnerId: "b" };
  draw([b, other, a], 1, drag);
  const held = draw([b, a, other], 1.25, drag);
  expect(held.s0a).toBeGreaterThan(0);
  expect(held.s2b).toBe(RESTING_LIQUID_BLEND);
  draw(waiting, 1.3);
  const forming = draw(waiting, 2);
  expect(forming.s2g).toBe(1);
  expect(forming.s2b).toBeGreaterThan(forming.s0b);
  expect(forming.s3b).toBe(RESTING_LIQUID_BLEND);
  expect(forming.s3a).toBe(0);
  const born = draw([a, b, result], 2.02);
  expect(born.s2b).toBeGreaterThan(RESTING_LIQUID_BLEND);
  expect(born.s2w).toBe(0);
  expect(Math.abs(born.s2f - forming.s2f)).toBeLessThan(.05);
  expect(draw([a, b, result], 2.02 + RIPPLE_SECONDS / 2).s2w).toBeCloseTo(.5);
  const settled = draw([a, b, result], 4);
  expect(settled.s2w).toBe(1);
  expect(settled.s2b).toBeCloseTo(RESTING_LIQUID_BLEND);
});

it("never replays the birth ripple on cancellation, mismatched origins or restored history", () => {
  const draw = recorder();
  draw(waiting, 1);
  draw([a, b], 1.1);
  expect(draw([a, b, result], 1.2).s2w).toBe(1);
  draw(waiting, 1.3);
  expect(draw([a, b, { ...result, emergeFrom: ["pending-synthesis", "a", "other"] }], 1.4).s2w).toBe(1);
  expect(recorder()([result], 2).s0w).toBe(1);
});

it("opposes the two currents, and stops movement for reduced motion, reading and deferred encounters", () => {
  const life = new SurfaceDynamics();
  life.begin([a, b], 1);
  const flow = (node: DialogueMetaballNode) => life.sample(node, 1, .04, [0, 0], 0, false).phase;
  const phaseA = flow(a), phaseB = flow(b);
  expect(flow(a)).toBeGreaterThan(phaseA);
  expect(flow(b)).toBeLessThan(phaseB);
  const draw = recorder();
  const still = draw(waiting, 0);
  expect(still.s2a).toBe(0);
  expect(draw([result], 0).s0w).toBe(1);
  for (const mode of [{ quiet: true }, { separated: true }]) {
    expect(draw([a, b], 3, mode)).toEqual(draw([a, b], 4, mode));
  }
});

it("distinguishes the four self-reported windows without assigning a window to neutral or inferred axes", () => {
  const space = johariThinkingSpace();
  const saved = (self: number, others: number) => annotatePerspective({ ...space,
    focus: { "johari-self": self, "johari-others": others } });
  const tones = [-1, 1].flatMap(x => [-1, 1].map(y => seedColorPolarity(saved(x, y))?.windowTone));
  expect(tones).toEqual([-1, -1/3, 1/3, 1]);
  expect(seedColorPolarity(saved(0, 1))?.windowTone).toBeUndefined();
  const fake = saved(1, 1);
  fake.axes[0].source = "model";
  expect(seedColorPolarity(fake)?.windowTone).toBeUndefined();
  fake.axes[0].source = "viewpoint";
  fake.axes[0].positive = "另一端";
  expect(seedColorPolarity(fake)?.windowTone).toBeUndefined();
});

it("lets the two branches breathe out and in without shifting their resting size in reduced motion", () => {
  const life = new SurfaceDynamics();
  life.begin([a, b], 1);
  const scale = (node: DialogueMetaballNode, t: number, still = false) => life.sample(node, t, .04, [0, 0], 0, still).scale;
  const times = [1, 2, 3, 4, 5, 6, 7];
  const first = times.map(t => scale(a, t)), second = times.map(t => scale(b, t));
  expect(Math.min(...first)).toBeGreaterThanOrEqual(1);
  expect(Math.max(...first)).toBeGreaterThan(1.02);
  expect(Math.max(...second)).toBeLessThanOrEqual(1);
  expect(Math.min(...second)).toBeLessThan(.98);
  expect(scale(a, 8, true)).toBe(1);
  expect(scale(b, 8, true)).toBe(1);
});
