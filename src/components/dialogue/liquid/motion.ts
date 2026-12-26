import type { DialogueMetaballNode } from "../metaball/model";
import { liquidProximity } from "@/features/dialectic/liquidInteraction";
import { seedSpaceDepth } from "./space";

type Body = { node: DialogueMetaballNode; vx: number; vy: number; vz: number; vr: number; goalX: number; goalY: number; goalZ: number;
  /** A seed still separating from where it grew moves on a softer spring, so the bud's neck can be seen before it lets go. */
  budding?: boolean };

const SPRING = { stiffness: 140, damping: 13 } as const;
/** About 0.8s with a slight overshoot: a bud swells on its origin, stretches a neck, then pinches off. */
const BUDDING_SPRING = { stiffness: 52, damping: 10.5 } as const;

export function advanceLiquidSpring(current: number, goal: number, velocity: number, seconds: number,
  { stiffness, damping }: { stiffness: number; damping: number } = SPRING): [number, number] {
  for (let remaining = seconds; remaining > 0;) {
    const step = Math.min(1 / 60, remaining);
    velocity += ((goal - current) * stiffness - velocity * damping) * step;
    current += velocity * step;
    remaining -= step;
  }
  return [current, velocity];
}

/** A single spring state drives both the liquid and its accessible DOM label. */
export class LiquidMotion {
  private bodies = new Map<string, Body>();
  private previousTime: number | null = null;
  private partner: { id: string; strength: number } | null = null;
  private moving = false;
  private pressedId: string | null = null;
  private partnerId: string | null = null;
  private held: { id: string; goalX: number; goalY: number; goalZ: number; x: number; y: number; z: number; moved: boolean } | null = null;

  step(targets: DialogueMetaballNode[], time: number, reduced: boolean, pressedId: string | null = null,
    partnerId: string | null = null, maxAttraction = Infinity) {
    // A new target has not been moving during the idle interval before it.
    // Resume with one normal step instead of spending that gap in one kick.
    const changedContact = pressedId !== this.pressedId || partnerId !== this.partnerId;
    const dt = this.previousTime === null ? 1 / 60
      : Math.min(this.moving && !changedContact ? 2 : 1 / 60, Math.max(0, (time - this.previousTime) / 1000));
    this.previousTime = time;
    this.pressedId = pressedId; this.partnerId = partnerId;
    const ids = new Set(targets.map(node => node.id));
    const previous = [...this.bodies.values()];
    for (const id of this.bodies.keys()) if (!ids.has(id)) this.bodies.delete(id);
    const source = targets.find(node => node.id === pressedId);
    if (!source || reduced) this.held = null;
    else {
      const z = source.spaceDepth ?? seedSpaceDepth(source.id);
      if (this.held?.id !== source.id) {
        const body = this.bodies.get(source.id);
        this.held = { id: source.id, goalX: source.center[0], goalY: source.center[1], goalZ: z,
          x: body?.node.center[0] ?? source.center[0], y: body?.node.center[1] ?? source.center[1],
          z: body?.node.spaceDepth ?? z,
          moved: Boolean(body && (Math.abs(body.goalX - source.center[0]) + Math.abs(body.goalY - source.center[1]) + Math.abs(body.goalZ - z) > .00002)) };
      } else if (Math.abs(this.held.goalX - source.center[0]) + Math.abs(this.held.goalY - source.center[1]) + Math.abs(this.held.goalZ - z) > .00002) this.held.moved = true;
    }
    const held = !reduced && this.held && !this.held.moved ? this.held : null;
    const partner = source && targets.find(node => node.id === partnerId && node.id !== source.id);
    const distance = source && partner ? Math.hypot(source.center[0]-partner.center[0],source.center[1]-partner.center[1]) : 0;
    const strength = source && partner ? liquidProximity(distance, source.radius*.9, partner.radius).strength : 0;
    const activePartner = partner && strength > 0 ? { id: partner.id, strength } : null;
    if (!reduced && this.partner && this.partner.id !== activePartner?.id && this.partner.strength > .4) {
      const released = this.bodies.get(this.partner.id);
      if (released) released.vr -= released.node.radius*.65;
    }
    this.partner = activePartner;
    let moving = false;
    const nodes = targets.map(target => {
      let body = this.bodies.get(target.id);
      const newBody = !body;
      if (!body) {
        const origins = (target.emergeFrom || []).flatMap(id => {
          const source = previous.find(item => item.node.id === id);
          return source ? [source] : [];
        });
        const handoff = origins.find(origin => !ids.has(origin.node.id) && (origin.node.id.startsWith("pending-") || origin.node.id === "empty-root"));
        const nearest = previous.reduce<Body | null>((nearest, item) => {
          const distance = (node: DialogueMetaballNode) => Math.hypot(node.center[0] - target.center[0], node.center[1] - target.center[1]);
          return !nearest || distance(item.node) < distance(nearest.node) ? item : nearest;
        }, null);
        // The opening seed and its buds can enter before any renderer frame
        // has sampled a centre. Use that incoming centre for the buds.
        const opening = target.emergeFrom?.includes("empty-root") && !origins.length
          ? targets.find(node => node.id === "empty-root") : undefined;
        const sources = handoff ? [handoff.node] : origins.length ? origins.map(body => body.node)
          : opening ? [opening] : nearest ? [nearest.node] : [];
        const emerging = !reduced && sources.length > 0;
        body = { node: { ...target,
          center: emerging ? [sources.reduce((sum, source) => sum + source.center[0], 0) / sources.length,
            sources.reduce((sum, source) => sum + source.center[1], 0) / sources.length] : [...target.center],
          ...(emerging ? { spaceDepth: sources.reduce((sum, source) => sum + (source.spaceDepth ?? seedSpaceDepth(source.id)), 0) / sources.length } : {}),
          radius: emerging ? handoff?.node.radius ?? target.radius * .15 : target.radius },
          vx: handoff && !reduced ? handoff.vx : 0, vy: handoff && !reduced ? handoff.vy : 0,
          vz: handoff && !reduced ? handoff.vz : 0, vr: handoff && !reduced ? handoff.vr : 0,
          goalX: target.center[0], goalY: target.center[1], goalZ: target.spaceDepth ?? seedSpaceDepth(target.id),
          budding: emerging && (handoff ? handoff.budding ?? true : true) };
        this.bodies.set(target.id, body);
      }
      const changedTarget = body.goalX !== target.center[0] || body.goalY !== target.center[1]
        || body.goalZ !== (target.spaceDepth ?? seedSpaceDepth(target.id));
      const stepTime = newBody || changedTarget ? Math.min(dt, 1 / 60) : dt;
      const { stiffness, damping } = body.budding ? BUDDING_SPRING : SPRING;
      let bodyMoving = false;
      const spring = (current: number, goal: number, velocity: number): [number, number] => {
        if (reduced || (Math.abs(goal - current) < .0003 && Math.abs(velocity) < .002)) return [goal, 0];
        // Integrate missed visible time in bounded, stable steps. Dropped frames
        // must not stretch a one-second arrival into a minute of slow motion.
        // New targets and contacts still start with one gentle normal step.
        [current, velocity] = advanceLiquidSpring(current, goal, velocity, stepTime, { stiffness, damping });
        if (Math.abs(goal - current) < .0003 && Math.abs(velocity) < .002) return [goal, 0];
        moving = true; bodyMoving = true;
        return [current, velocity];
      };
      const attraction = !reduced && target.id === activePartner?.id
        ? Math.min(target.radius*.14,maxAttraction)*strength : 0;
      const dx = source && distance > 0 ? (source.center[0]-target.center[0])/distance*attraction : 0;
      const dy = source && distance > 0 ? (source.center[1]-target.center[1])/distance*attraction : 0;
      const [x, vx] = target.id === pressedId ? [held?.x ?? target.center[0], 0]
        : spring(body.node.center[0], target.center[0]+dx, body.vx);
      const [y, vy] = target.id === pressedId ? [held?.y ?? target.center[1], 0]
        : spring(body.node.center[1], target.center[1]+dy, body.vy);
      const [radius, vr] = spring(body.node.radius, target.radius * (target.id === pressedId ? .9 : target.id === activePartner?.id && !reduced ? 1+strength*.025 : 1), body.vr);
      const targetZ = target.spaceDepth ?? seedSpaceDepth(target.id);
      const [z, vz] = target.id === pressedId ? [held?.z ?? targetZ, 0]
        : spring(body.node.spaceDepth ?? targetZ, targetZ, body.vz);
      body.vx = vx; body.vy = vy; body.vz = vz; body.vr = vr;
      if (!bodyMoving) body.budding = false;
      body.goalX = target.center[0]; body.goalY = target.center[1]; body.goalZ = targetZ;
      body.node = { ...target, center: [x, y], radius: Math.max(.001, radius),
        ...(target.spaceDepth !== undefined || z !== targetZ ? { spaceDepth: z } : {}) };
      return body.node;
    });
    this.moving = moving;
    return { nodes, moving };
  }
}
