import type { AniccaNode } from "@/types/anicca";
import { defaultThinkingSpace, johariThinkingSpace, normalizeThinkingSpace, perspectiveLabel, readThinkingSpaceRequest, type ThinkingSpace } from "./model";
import { normalizePolarityOrigin } from "./polarity";

export const JOHARI_REGIONS = [
  { label: "盲区", self: -1, others: 1 },
  { label: "公开区", self: 1, others: 1 },
  { label: "未知区", self: -1, others: -1 },
  { label: "隐藏区", self: 1, others: -1 }
] as const;
export type JohariRegion = typeof JOHARI_REGIONS[number];

export const windowQuestions = {
  公开区: "即使双方都知道这件事，对它的理解也相同吗？",
  盲区: "假如对方看见了我没留意的地方，什么能让我修正理解？",
  隐藏区: "假如有些话只有我知道，它能改变对方听见的意思吗？",
  未知区: "假如双方都还说不清，什么新经历能让两种解释分出差别？"
};

const canonical = johariThinkingSpace().axes;
const isWindowAxis = (id: string) => canonical.some(axis => axis.id === id);
const sameAxis = (a: ThinkingSpace["axes"][number], b: ThinkingSpace["axes"][number]) =>
  a.id === b.id && a.negative === b.negative && a.positive === b.positive && a.evidence === b.evidence;

/** Edited axes and model-scored coordinates must not imply a Johari quadrant. */
export function windowOf(space?: ThinkingSpace) {
  if (!space || !canonical.every(axis => space.axes.some(candidate => sameAxis(candidate, axis)))) return;
  return JOHARI_REGIONS.find(region => region.self === Math.sign(space.focus["johari-self"]) &&
    region.others === Math.sign(space.focus["johari-others"]));
}

export function savedView(node?: AniccaNode) {
  return normalizePolarityOrigin(node?.meta?.polarity)?.frame ?? readThinkingSpaceRequest(node?.meta?.fissionFrame);
}

export function windowLabel(space?: ThinkingSpace) {
  const region = windowOf(space);
  if (!space || !region) return "";
  const other = perspectiveLabel({ ...space, axes: space.axes.filter(axis => !isWindowAxis(axis.id)) });
  return [region.label, other].filter(Boolean).join(" · ");
}

/** A local projection for one split. Keep the workspace and its axis definitions intact. */
export function windowFrame(base: ThinkingSpace, region: JohariRegion): ThinkingSpace {
  const extras = base.axes.filter(axis => !isWindowAxis(axis.id));
  const available = defaultThinkingSpace().axes.filter(axis => !extras.some(item => item.id === axis.id));
  const focus = { ...base.focus, "johari-self": region.self, "johari-others": region.others };
  return normalizeThinkingSpace({ axes: [...canonical, ...extras.filter(axis => base.focus[axis.id]),
    ...extras.filter(axis => !base.focus[axis.id]), ...available], focus });
}

/** Synthesis keeps the two views distinct. Only agreements can be carried on
 * as a common focus. Never let the workspace silently pick one side. */
export function synthesisFrame(left: ThinkingSpace | undefined, right: ThinkingSpace | undefined, current: ThinkingSpace) {
  const first = windowOf(left) ? left : windowOf(right) ? right : undefined;
  if (!first) return current;
  const second = first === left ? right : left;
  const focus = Object.fromEntries(first.axes.flatMap(axis => {
    const value = first.focus[axis.id];
    return value && second?.axes.some(item => sameAxis(item, axis)) && Math.sign(second.focus[axis.id]) === Math.sign(value)
      ? [[axis.id, value]] : [];
  }));
  return normalizeThinkingSpace({ ...first, focus });
}

/** Only explicit selections travel as source metadata, never inferred coordinates. */
export function sourceView(value: unknown): ThinkingSpace | undefined {
  const frame = readThinkingSpaceRequest(value);
  if (!frame || !Object.keys(frame.focus).length) return;
  return { ...frame, axes: frame.axes.filter(axis => frame.focus[axis.id]) };
}

// Each question tests a distinction specific to both the window and the pole.
// Only use built-in meanings while the actual poles still match their definitions.
const intersections: Record<string, Record<JohariRegion["label"], [string, string]>> = {
  horizon: {
    公开区: ["眼前都能确认的事实，足以让双方得出同一个判断吗？", "当时双方都知道的事，过后还会被记作同一件事吗？"],
    盲区: ["假如对方此刻看见了我没留意的细节，哪一步推断会改变？", "假如别人看出了一种反复，凭什么说它会延续到下一次？"],
    隐藏区: ["如果我此刻没有说出本意，对方能从这句话里听见多少？", "假如一件事一直没有说出口，它怎样影响了往后的选择？"],
    未知区: ["如果眼下谁都说不准，哪些不同的解释仍说得通？", "如果现在谁也说不准，往后出现什么差别，才足以分辨两种解释？"]
  },
  scale: {
    公开区: ["同一句话里，哪一个字双方都听见了，却可能理解得不同？", "即使每个细节都能对上，双方讲的就是同一个故事吗？"],
    盲区: ["假如对方多注意到一个细节，它能推翻我原来的理解吗？", "要是旁人看出一种规律，有什么例外能让它站不住脚？"],
    隐藏区: ["假如有个细节只有我知道，它会改变哪句话的意思？", "若把我没说的部分也算进去，整个故事的重心还在哪里？"],
    未知区: ["还有哪一处细节，双方都无法凭现有材料确定？", "若双方都只看见一部分，还有什么解释能把这些片段连起来？"]
  },
  concern: {
    公开区: ["双方都明白一件事，是否意味着我也认可它？", "大家都知道的事，凭什么算作共同的承诺？"],
    盲区: ["假如别人看见了我的疏忽，我该据此改动哪一部分自我理解？", "如果很多人有同样的看法，那是更多证据，还是同一种偏见？"],
    隐藏区: ["只有我知道的理由，能改变我对自己行为的判断吗？", "假如我的保留从未说出口，大家能把沉默当成同意吗？"],
    未知区: ["如果连我也说不清自己的理由，还能凭什么认领这个选择？", "当大家都拿不准，有谁的经验能让共同的判断改变？"]
  }
};

export function windowQuestion(frame: ThinkingSpace) {
  const region = windowOf(frame);
  if (!region) return "";
  const selected = frame.axes.filter(axis => !isWindowAxis(axis.id) && frame.focus[axis.id]);
  if (selected.length === 1) {
    const axis = selected[0];
    if (defaultThinkingSpace().axes.some(original => sameAxis(original, axis)))
      return intersections[axis.id][region.label][frame.focus[axis.id] > 0 ? 1 : 0];
  }
  const lens = perspectiveLabel({ ...frame, axes: selected });
  return (lens ? `从「${lens}」看，` : "") + windowQuestions[region.label];
}
