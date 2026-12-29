import { MAX_DIALOGUE_METABALLS, type DialogueMetaballNode } from "../metaball/model";
import { LIQUID_SEED_SLOTS } from "./spcode";
import { liquidBlendTargets, RESTING_LIQUID_BLEND } from "./fusion";
import { formingGroup, stretchAxis, SurfaceDynamics } from "./dynamics";
import { mistPigment, mixRgb } from "./color";
import type { LiquidRenderInteraction } from "./renderer";

/** Shared CPU state keeps both renderers on the same projected scene and fusion pair. */
export class LiquidFrame {
  private readonly dynamics = new SurfaceDynamics();
  private previousNodes: DialogueMetaballNode[] | null = null;
  private previousOrder = "";
  private readonly blends = new Map<string, number>();
  private readonly pressures = new Map<string, number>();
  private readonly attentions = new Map<string, number>();
  private readonly attentionTargets = new Map<string, number>();
  private fusionPair: string[] = [];
  private readonly previousSlotBlends: number[] = [];
  private readonly previousSlotPressures: number[] = [];
  private readonly previousSlotAttentions: number[] = [];
  private readonly previousSlotGenerating: number[] = [];
  private readonly formingMists = new Map<string, number>();
  private previousTime: number | null = null;
  private previousDraggedId: string | null = null;
  private previousPartnerId: string | null = null;


  update(nodes: DialogueMetaballNode[], timeSeconds: number, interaction: LiquidRenderInteraction | undefined, set1f: (name: string, value: number) => void) {
    const count = Math.min(nodes.length, MAX_DIALOGUE_METABALLS, LIQUID_SEED_SLOTS);
    // The soft union is ordered: join the chosen pair first, then add every
    // unrelated surface with a hard union so a third seed cannot grow a neck.
    const forming = interaction?.separated ? undefined : formingGroup(nodes);
    const drag = interaction?.draggedId;
    const implicit = drag && interaction?.partnerId === undefined ? liquidBlendTargets(nodes, drag) : null;
    const partner = implicit ? nodes.find((node, i) => node.id !== drag && implicit[i] > RESTING_LIQUID_BLEND)?.id : interaction?.partnerId;
    if (interaction?.separated) this.fusionPair = [];
    else if (forming) this.fusionPair = [forming.a.id, forming.b.id, forming.middle.id];
    else if (drag && partner) this.fusionPair = [drag, partner];
    else if (this.fusionPair[2] === "pending-synthesis") {
      const born = nodes.find(node => this.fusionPair.every(id => node.emergeFrom?.includes(id)));
      if (born) {
        this.fusionPair[2] = born.id;
        this.blends.set(born.id, this.blends.get("pending-synthesis") ?? RESTING_LIQUID_BLEND);
      } else this.fusionPair = [];
    }
    else if (!this.fusionPair.some(id => (this.blends.get(id) || 0) > RESTING_LIQUID_BLEND + .0001)) this.fusionPair = [];
    const pair = this.fusionPair;
    const visibleNodes = [...nodes.slice(0, count)].sort((a, b) => {
      const rank = (id: string) => { const i = pair.indexOf(id); return i < 0 ? 3 : i; };
      return rank(a.id) - rank(b.id);
    });
    set1f("edgeSoftness", Math.max(.008, ...visibleNodes.map(node => node.radius*1.75*.18)));
    const targets = liquidBlendTargets(visibleNodes, interaction?.draggedId, interaction?.partnerId);
    const still = timeSeconds === 0 || Boolean(interaction?.separated || interaction?.quiet);
    this.dynamics.begin(visibleNodes, still ? 0 : timeSeconds, forming);
    const left = visibleNodes[0], right = visibleNodes[1];
    const selected = left && right && pair[0] === left.id && pair[1] === right.id && (!pair[2] || pair[2] === visibleNodes[2]?.id);
    const contrast = selected ? Math.abs((left.windowTone || 0) - (right.windowTone || 0)) / 2 : 0;
    if (forming && selected) {
      // The central field unites the two volumes. Never soften an unrelated slot.
      targets[0] = targets[1] = .26;
      targets[2] = .43 + contrast*.08;
    }
    // time=0 is the reduced-motion path: update geometry without interpolation.
    const draggedId = interaction?.draggedId || null, partnerId = interaction?.partnerId || null;
    const changedInteraction = draggedId !== this.previousDraggedId || partnerId !== this.previousPartnerId;
    const elapsed = Math.max(0,timeSeconds-(this.previousTime ?? timeSeconds));
    const dt = changedInteraction ? Math.min(1 / 60, elapsed) : elapsed;
    this.previousDraggedId = draggedId; this.previousPartnerId = partnerId;
    const immediate = this.previousTime === null || timeSeconds === 0 || interaction?.separated;
    const pressureAmount = immediate ? 1
      : 1 - Math.exp(-5 * dt);
    this.previousTime = timeSeconds;
    const ids = new Set(visibleNodes.map(node => node.id));
    for (const id of this.blends.keys()) if (!ids.has(id)) this.blends.delete(id);
    for (const id of this.pressures.keys()) if (!ids.has(id)) this.pressures.delete(id);
    for (const id of this.attentions.keys()) if (!ids.has(id)) this.attentions.delete(id);
    for (const id of this.attentionTargets.keys()) if (!ids.has(id)) this.attentionTargets.delete(id);
    for (let index = 0; index < LIQUID_SEED_SLOTS; index++) {
      const node = visibleNodes[index];
      const mistTarget = node?.generating ? 1 : 0;
      const inherited = node?.emergeFrom?.find(id => id === "empty-root" || id.startsWith("pending-"));
      const currentMist = node ? (this.formingMists.get(node.id) ?? (inherited ? this.formingMists.get(inherited) : undefined) ?? mistTarget) : 0;
      // A settled node inherits its pending seed's mist, then condenses as it
      // reaches its final position. Reduced motion can show the settled state at once.
      const generating = immediate || Math.abs(currentMist - mistTarget) < .005
        ? mistTarget : mistTarget + (currentMist - mistTarget) * Math.exp(-7 * dt);
      if (node) this.formingMists.set(node.id, generating);
      if (this.previousSlotGenerating[index] !== generating) set1f(`s${index}g`, generating);
      this.previousSlotGenerating[index] = generating;
      const attentionTarget = node?.attention ?? 1;
      const previousAttention = node ? this.attentions.get(node.id) ?? attentionTarget : 1;
      const attentionDt = node && this.attentionTargets.get(node.id) !== attentionTarget ? Math.min(1 / 60, dt) : dt;
      const attention = immediate || Math.abs(attentionTarget - previousAttention) < .001 ? attentionTarget
        : previousAttention + (attentionTarget - previousAttention) * (1 - Math.exp(-12 * attentionDt));
      if (node) { this.attentions.set(node.id, attention); this.attentionTargets.set(node.id, attentionTarget); }
      if (this.previousSlotAttentions[index] !== attention) set1f(`s${index}p`, attention);
      this.previousSlotAttentions[index] = attention;
      const target = targets[index] ?? RESTING_LIQUID_BLEND;
      const current = node ? (this.blends.get(node.id) ?? RESTING_LIQUID_BLEND) : RESTING_LIQUID_BLEND;
      const amount = immediate ? 1 : 1-Math.exp(-(target > current ? 16 : 10)*dt);
      const value = !selected || !pair.includes(node?.id || "") ? RESTING_LIQUID_BLEND
        : Math.abs(target - current) < 0.0001 ? target : current + (target - current) * amount;
      if (node) this.blends.set(node.id, value);
      if (this.previousSlotBlends[index] !== value) set1f(`s${index}b`, value);
      this.previousSlotBlends[index] = value;
      if (node) {
        const activity = Math.min(1, Math.max(0, (value - RESTING_LIQUID_BLEND)*2));
        const pull = forming ? .11 + contrast*.035 : interaction?.armed ? .055 : .12;
        const axis: [number, number] = selected && activity > 0 ? stretchAxis(left, right, pull*activity) : [0, 0];
        const life = this.dynamics.sample(node, timeSeconds, dt, axis, activity, still);
        set1f(`s${index}a`, life.x);
        set1f(`s${index}d`, life.y);
        set1f(`s${index}f`, life.phase);
        set1f(`s${index}w`, life.age);
        set1f(`s${index}r`, Math.max(.001, node.radius * 1.75 * (1 + (node.depth || 0) * .875) * life.scale));
      }
      const pressureTarget = node && node.id === interaction?.draggedId ? 1 : 0;
      const previousPressure = node ? (this.pressures.get(node.id) || 0) : 0;
      const pressure = Math.abs(pressureTarget-previousPressure) < .0001 ? pressureTarget
        : previousPressure+(pressureTarget-previousPressure)*pressureAmount;
      if (node) this.pressures.set(node.id, pressure);
      if (this.previousSlotPressures[index] !== pressure) set1f(`s${index}h`, pressure);
      this.previousSlotPressures[index] = pressure;
    }

    for (const id of this.formingMists.keys()) if (!ids.has(id)) this.formingMists.delete(id);
    const order = visibleNodes.map(node => node.id).join("\0");
    if (nodes !== this.previousNodes || order !== this.previousOrder) {
      this.previousNodes = nodes;
      this.previousOrder = order;
      for (let index = 0; index < LIQUID_SEED_SLOTS; index += 1) {
        const node = visibleNodes[index] || null;
        const prefix = `s${index}`;
        if (node) {
          const z = (node.depth || 0) * 1.75;
          const perspective = 1 + z / 2;
          set1f(`${prefix}x`, node.center[0] * 1.75 * perspective);
          set1f(`${prefix}y`, node.center[1] * 1.75 * perspective);
          set1f(`${prefix}z`, z);
          // Keep the original translucent palette, including both sides of a union.
          // Only role-bearing nodes need a small hint of the surrounding pigment.
          const tint = (rgb: typeof node.color) => node.role ? mixRgb(rgb, mistPigment(rgb), .12) : rgb;
          const center = tint(node.color);
          const left = node.sourceColors ? tint(node.sourceColors[0]) : center;
          const right = node.sourceColors ? tint(node.sourceColors[1]) : center;
          set1f(`${prefix}cr`, center[0]);
          set1f(`${prefix}cg`, center[1]);
          set1f(`${prefix}cb`, center[2]);
          set1f(`${prefix}lr`, left[0]);
          set1f(`${prefix}lg`, left[1]);
          set1f(`${prefix}lb`, left[2]);
          set1f(`${prefix}rr`, right[0]);
          set1f(`${prefix}rg`, right[1]);
          set1f(`${prefix}rb`, right[2]);
        } else {
          set1f(`${prefix}x`, 999);
          set1f(`${prefix}y`, 999);
          set1f(`${prefix}z`, 0);
          set1f(`${prefix}r`, 0.001);
        }
      }
    }
  }
}
