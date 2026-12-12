import type { ThinkingSpace } from "@/features/perspectives/model";
import { defaultThinkingSpace } from "@/features/perspectives/model";

export type Sign = 1 | -1;

export { JOHARI_REGIONS } from "@/features/perspectives/johari";
const DEFAULT_AXIS_IDS = new Set(defaultThinkingSpace().axes.map(axis => axis.id));
/** A seed counts as leaning toward a pole the same way placement does. */
const LEANS = .4;

export function placed(space: ThinkingSpace, placement: "x" | "y") {
  return space.axes.find(axis => axis.placement === placement);
}

export function lean(value: number | undefined): Sign | 0 {
  return value === undefined || Math.abs(value) < LEANS ? 0 : value > 0 ? 1 : -1;
}

export function isJohari(space: ThinkingSpace) {
  return placed(space, "x")?.id === "johari-self" && placed(space, "y")?.id === "johari-others";
}

/** A space the reader chose (Johari or their own axes), as opposed to the built-in directions. */
export function isChosenSpace(space: ThinkingSpace) {
  return space.axes.some(axis => !DEFAULT_AXIS_IDS.has(axis.id)) || Object.keys(space.focus).length > 0;
}

