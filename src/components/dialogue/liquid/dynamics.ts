import type { DialogueMetaballNode } from "../metaball/model";
import { hashString } from "./color";
import { advanceLiquidSpring } from "./motion";

/** Only the preview and the two sources it actually names can share this surface. */
export function formingGroup(nodes: DialogueMetaballNode[]) {
  const middle = nodes.find(node => node.id === "pending-synthesis" && node.generating);
  const ids = middle?.emergeFrom;
  if (!middle || ids?.length !== 2 || ids[0] === ids[1] || ids.includes(middle.id)) return;
  const a = nodes.find(node => node.id === ids[0]), b = nodes.find(node => node.id === ids[1]);
  if (a && b) return { a, b, middle };
}

/** After release the saved drag anchors can coincide, or be far apart when
 * combined from the menu. Frame two lobes around the same forming centre.
 * Only the spring destinations change, never the stored anchors or hit test. */
export function formingTargets(nodes: DialogueMetaballNode[], aspect: number): DialogueMetaballNode[] {
  const group = formingGroup(nodes);
  if (!group) return nodes;
  const { a, b, middle } = group;
  const dx = b.center[0] - a.center[0], dy = b.center[1] - a.center[1];
  const distance = Math.hypot(dx, dy);
  const radius = Math.min(middle.radius, (a.radius + b.radius) * .34);
  // At near-total overlap a few pixels of pointer noise have no reliable bearing.
  const aligned = distance > (a.radius + b.radius) * .25;
  const ux = aligned ? dx / distance : 1, uy = aligned ? dy / distance : 0;
  const reach = (r: number) => r * .92 + radius * .54;
  const largest = Math.max(a.radius, b.radius);
  const margin = largest * 1.22 + reach(largest) * Math.abs(ux);
  const limit = Math.max(0, aspect / 2 - margin);
  const x = Math.max(-limit, Math.min(limit, middle.center[0]));
  const y = middle.center[1];
  return nodes.map(node => {
    if (node === middle) return { ...node, center: [x, y], radius };
    if (node !== a && node !== b) return node;
    const shift = (node === a ? -1 : 1) * reach(node.radius);
    return { ...node, center: [x + ux * shift, y + uy * shift], spaceDepth: middle.spaceDepth };
  });
}

/** Encode the long axis as a symmetric strain matrix, not a rotation angle.
 * Swapping the endpoints or crossing the centre never flips the surface. */
export function stretchAxis(a: DialogueMetaballNode, b: DialogueMetaballNode, strength: number): [number, number] {
  const x = b.center[0] - a.center[0], y = b.center[1] - a.center[1];
  const scale = Math.min(.15, strength) / Math.max(x*x + y*y, (a.radius+b.radius)**2*.19, .000001);
  return [(x*x - y*y)*scale, 2*x*y*scale];
}

const tension = { stiffness: 235, damping: 21 };
export const RIPPLE_SECONDS = 1.22;
type Drop = { x: number; y: number; vx: number; vy: number; phase: number; start?: number; offset: number };

/** Integrate in scene time. Ids, unlike render slots, survive camera movement and contact sorting. */
export class SurfaceDynamics {
  private drops = new Map<string, Drop>();
  private pending: string[] = [];

  begin(nodes: DialogueMetaballNode[], time: number, forming?: ReturnType<typeof formingGroup>) {
    const precursor = this.drops.get("pending-synthesis");
    for (const id of this.drops.keys()) if (!nodes.some(node => node.id === id)) this.drops.delete(id);
    for (const node of nodes) {
      if (this.drops.has(node.id)) continue;
      const offset = hashString(node.id) / 0xffffffff * 2 * Math.PI;
      const birth = time > 0 && this.pending.length === 2 && node.emergeFrom?.includes("pending-synthesis") &&
        this.pending.every(id => node.emergeFrom?.includes(id));
      this.drops.set(node.id, birth && precursor ? { ...precursor, start: time }
        : { x: 0, y: 0, vx: 0, vy: 0, phase: offset, offset });
    }
    this.pending = forming && time > 0 ? [forming.a.id, forming.b.id] : [];
  }

  sample(node: DialogueMetaballNode, time: number, dt: number, axis: [number, number], contact: number, still: boolean) {
    const drop = this.drops.get(node.id)!;
    const role = node.role;
    const speed = role === "antithesis" ? -.43 : role === "thesis" ? .43 : role === "synthesis" ? .25 : .19;
    if (still) {
      drop.x = drop.y = drop.vx = drop.vy = 0;
      drop.phase = drop.offset;
      drop.start = undefined;
    } else {
      const step = Math.min(dt, .35);
      [drop.x, drop.vx] = advanceLiquidSpring(drop.x, axis[0], drop.vx, step, tension);
      [drop.y, drop.vy] = advanceLiquidSpring(drop.y, axis[1], drop.vy, step, tension);
      // No phase reset when two opposing currents meet or a request is cancelled.
      drop.phase = (drop.phase + speed * (1 + .28*(node.windowTone || 0)) * (1 + 1.8*contact + (node.generating ? 3.5 : 0))*step) % (Math.PI*2);
    }
    if (Math.abs(drop.x)+Math.abs(drop.y)+Math.abs(drop.vx)+Math.abs(drop.vy) < .0001) drop.x = drop.y = drop.vx = drop.vy = 0;
    const age = drop.start === undefined ? 1 : Math.min(1, Math.max(0, (time-drop.start)/RIPPLE_SECONDS));
    const beat = Math.cos(time * (1.02 + .14*(node.windowTone || 0)) + drop.offset);
    const breath = node.generating ? .034*Math.sin(time*2.7 + drop.offset)
      : role === "thesis" ? .014*(1+beat)
      : role === "antithesis" ? -.014*(1+beat)
      : (role === "synthesis" ? .007 : .011)*beat;
    const recoil = .065*Math.sin(age*3*Math.PI)*Math.pow(1-age, 2);
    return { x: drop.x, y: drop.y, phase: drop.phase, age, scale: still ? 1 : 1 + breath*(1-contact*.8) + recoil };
  }
}
