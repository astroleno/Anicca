export const MAX_DIALOGUE_METABALLS = 8;

export type MetaballRole =
  | "user"
  | "thesis"
  | "antithesis"
  | "synthesis"
  | "growth"
  | "neutral"
  | "pending";

export type MetaballRelation = "focus" | "source" | "child" | "ancestor" | "decorative";

export type MetaballHostRect = {
  left: number;
  top: number;
  width: number;
  height: number;
};

export type MetaballSurfaceRect = {
  id: string;
  generating?: boolean;
  colorKey?: string;
  generation?: number;
  attention?: number;
  polarity?: import("../liquid/color").SeedColorPolarity;
  semanticColor?: [number, number, number];
  sourceColors?: import("../liquid/color").SeedSourceColors;
  spaceDepth?: number;
  emergeFrom?: readonly string[];
  role: MetaballRole;
  relation: MetaballRelation;
  left: number;
  top: number;
  width: number;
  height: number;
};

export type DialogueMetaballNode = {
  role?: MetaballRole;
  windowTone?: number;
  id: string;
  generating?: boolean;
  center: [number, number];
  radius: number;
  color: [number, number, number];
  sourceColors?: import("../liquid/color").SeedSourceColors;
  emphasis: number;
  attention?: number;
  depth?: number;
  spaceScale?: number;
  spaceDepth?: number;
  emergeFrom?: readonly string[];
};

export type PackedMetaballUniforms = {
  count: number;
  centers: number[];
  radii: number[];
  colors: number[];
  emphasis: number[];
};

const RELATION_PRIORITY: Record<MetaballRelation, number> = {
  focus: 0,
  source: 1,
  child: 2,
  ancestor: 3,
  decorative: 4
};

const RELATION_EMPHASIS: Record<MetaballRelation, number> = {
  focus: 1,
  source: 0.9,
  child: 0.94,
  ancestor: 0.76,
  decorative: 0.68
};

function getSurfaceColor(surface: MetaballSurfaceRect): [number, number, number] {
  return surface.semanticColor ?? semanticSeedColor(surface.role, surface.generation, surface.polarity);
}

function rankSurface(surface: MetaballSurfaceRect, index: number) {
  return {
    surface,
    index,
    relationPriority: RELATION_PRIORITY[surface.relation],
    pendingPenalty: surface.role === "pending" ? 1 : 0
  };
}

export function projectMetaballSurfaces(
  host: MetaballHostRect,
  surfaces: MetaballSurfaceRect[]
): DialogueMetaballNode[] {
  if (host.height <= 0) return [];

  const hostCenterX = host.left + host.width / 2;
  const hostCenterY = host.top + host.height / 2;

  return surfaces
    .filter((surface) => surface.width > 0 && surface.height > 0)
    .map(rankSurface)
    .sort(
      (a, b) =>
        a.relationPriority - b.relationPriority ||
        a.pendingPenalty - b.pendingPenalty ||
        a.index - b.index
    )
    .slice(0, MAX_DIALOGUE_METABALLS)
    .map(({ surface }) => {
      const surfaceCenterX = surface.left + surface.width / 2;
      const surfaceCenterY = surface.top + surface.height / 2;

      return {
        id: surface.id,
        role: surface.role,
        ...(surface.polarity?.windowTone ? { windowTone: surface.polarity.windowTone } : {}),
        center: [
          (surfaceCenterX - hostCenterX) / host.height,
          (hostCenterY - surfaceCenterY) / host.height
        ],
        radius: Math.max(surface.width, surface.height) / 2 / host.height,
        color: getSurfaceColor(surface),
        ...(surface.sourceColors ? { sourceColors: surface.sourceColors } : {}),
        ...(surface.generating ? { generating: true } : {}),
        ...(surface.spaceDepth !== undefined ? { spaceDepth: surface.spaceDepth } : {}),
        ...(surface.emergeFrom?.length ? { emergeFrom: surface.emergeFrom } : {}),
        emphasis: RELATION_EMPHASIS[surface.relation],
        ...(surface.attention !== undefined ? { attention: surface.attention } : {})
      };
    });
}

export function computeFusedPairs(nodes: DialogueMetaballNode[], smoothness: number): string[] {
  const pairs: string[] = [];

  for (let leftIndex = 0; leftIndex < nodes.length; leftIndex += 1) {
    for (let rightIndex = leftIndex + 1; rightIndex < nodes.length; rightIndex += 1) {
      const left = nodes[leftIndex];
      const right = nodes[rightIndex];
      const distance = Math.hypot(left.center[0] - right.center[0], left.center[1] - right.center[1]);

      if (distance <= left.radius + right.radius + smoothness * 2) {
        pairs.push([left.id, right.id].sort().join("::"));
      }
    }
  }

  return pairs;
}

export function packMetaballUniforms(nodes: DialogueMetaballNode[]): PackedMetaballUniforms {
  const centers = Array(MAX_DIALOGUE_METABALLS * 2).fill(0) as number[];
  const radii = Array(MAX_DIALOGUE_METABALLS).fill(0) as number[];
  const colors = Array(MAX_DIALOGUE_METABALLS * 3).fill(0) as number[];
  const emphasis = Array(MAX_DIALOGUE_METABALLS).fill(0) as number[];
  const count = Math.min(nodes.length, MAX_DIALOGUE_METABALLS);

  for (let index = 0; index < count; index += 1) {
    const node = nodes[index];
    centers[index * 2] = node.center[0];
    centers[index * 2 + 1] = node.center[1];
    radii[index] = node.radius;
    colors[index * 3] = node.color[0];
    colors[index * 3 + 1] = node.color[1];
    colors[index * 3 + 2] = node.color[2];
    emphasis[index] = node.emphasis;
  }

  return { count, centers, radii, colors, emphasis };
}
import { semanticSeedColor } from "../liquid/color";
