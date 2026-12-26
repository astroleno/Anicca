import { BranchGraphStore } from "@/store/branchGraph";
import { commitSynthesisResult } from "@/features/dialectic/controller";
import { readEvidence, readingEvidence } from "@/features/dialectic/readingEvidence";
import { reflectiveReading } from "@/features/dialectic/server/reflectiveReading";
import { defaultThinkingSpace, johariThinkingSpace } from "./model";
import { JOHARI_REGIONS, savedView, sourceView, synthesisFrame, windowFrame, windowLabel, windowOf, windowQuestion } from "./johari";
import { resolveSeedExpansionFrame } from "./seedExpansionFrame";

const [blind, open, unknown, hidden] = JOHARI_REGIONS;

it("asks a different question for each of the 24 built-in intersections and leaves the workspace alone", () => {
  const initial = defaultThinkingSpace();
  const distinct = new Set<string>();
  for (const region of JOHARI_REGIONS) for (const axis of initial.axes) for (const pole of [-1, 1]) {
    const frame = windowFrame({ ...initial, focus: { [axis.id]: pole } }, region);
    expect(windowOf(frame)).toBe(region);
    expect(windowLabel(frame)).toContain(pole > 0 ? axis.positive : axis.negative);
    expect(reflectiveReading("branches", frame)).toContain(windowQuestion(frame));
    distinct.add(windowQuestion(frame));
  }
  expect(distinct.size).toBe(24);
  expect(initial).toEqual(defaultThinkingSpace());
});

it("keeps selected custom dimensions and never applies a built-in question to an edited axis", () => {
  const base = defaultThinkingSpace();
  base.axes[2] = { ...base.axes[2], positive: "可传达", negative: "不可传达" };
  base.focus.horizon = 1;
  const angle = windowFrame(base, hidden);
  expect(windowQuestion(angle)).toContain("可传达");
  expect(windowLabel(angle)).toBe("隐藏区 · 可传达");
  expect(sourceView(angle)?.axes).toHaveLength(3);
  angle.axes[0].positive = "另一个定义";
  expect(windowOf(angle)).toBeUndefined();
  expect(sourceView({ focus: { "johari-self": 1 } })).toBeUndefined();
});

it("preserves the source assumptions separately, carrying only compatible focus across windows", () => {
  const base = defaultThinkingSpace();
  base.focus.horizon = 1;
  const a = windowFrame(base, blind), b = windowFrame(base, hidden);
  const global = windowFrame(defaultThinkingSpace(), unknown);
  expect(synthesisFrame(a, b, global).focus).toEqual({ horizon: 1 });
  expect(synthesisFrame(a, a, global).focus).toEqual(a.focus);
  expect(synthesisFrame(b, windowFrame(base, open), global).focus).toEqual({ "johari-self": 1, horizon: 1 });
  expect(synthesisFrame(undefined, undefined, global)).toBe(global);
  expect(synthesisFrame(a, undefined, global).focus).toEqual({});
  b.axes.find(axis => axis.id === "horizon")!.positive = "很近";
  expect(synthesisFrame(a, b, global).focus).toEqual({});
  expect(global).toEqual(windowFrame(defaultThinkingSpace(), unknown));
});

it("presents all six possible window contrasts consistently regardless of the order of the sources", () => {
  const base = johariThinkingSpace();
  const frames = JOHARI_REGIONS.map(region => windowFrame(base, region));
  const contrasts = new Set<string>();
  for (const [i, left] of frames.entries()) for (const right of frames.slice(i + 1)) {
    const question = (a: typeof left, b: typeof left) => reflectiveReading("synthesis", undefined, [a, b])
      .split("\n").find(line => line.startsWith("若符合材料，检验这个分歧"));
    const forward = question(left, right);
    expect(forward).toBeTruthy();
    expect(forward).toBe(question(right, left));
    contrasts.add(forward!);
  }
  expect(contrasts.size).toBe(6);
});

it("keeps literal passages with their owners even when the graph stores 正 before 反, across reload and edits", () => {
  const store = new BranchGraphStore(), root = store.createUserNode("谁选的生活？");
  const base = defaultThinkingSpace();
  base.focus.horizon = 1;
  const a = windowFrame(base, blind), b = windowFrame(base, hidden);
  const l = store.createAssistantPair(root, { frame: a, thesis: { text: "对方渐渐不再问我。" } });
  const r = store.createAssistantPair(root, { frame: b, antithesis: { text: "我的本意还未说出口。" } });
  const consequence = "让出答案和让出下一次被问的机会，是两件事。";
  const id = commitSynthesisResult(store, {
    thesisId: r.antithesisId, antithesisId: l.thesisId, frame: synthesisFrame(b, a, defaultThinkingSpace()),
    response: { requestId: "q", synthesis: { text: "沉默未必能让人看见本意。提问却可能就此停下。" + consequence, summary: "下一次", label: "下一次", stance: "合",
      readingEvidence: { first: "我的本意还未说出口。", second: "对方渐渐不再问我。", consequence,
        uses: ["沉默未必能让人看见本意。", "提问却可能就此停下。"] } } }
  });
  store.setGraph(JSON.parse(JSON.stringify(store.getGraph())));
  const graph = store.getGraph();
  const baseEvidence = { first: "对方渐渐不再问我。", second: "我的本意还未说出口。", consequence };
  expect(readingEvidence(graph, id)?.evidence).toEqual({ ...baseEvidence, uses: ["提问却可能就此停下。", "沉默未必能让人看见本意。"] });
  graph.nodes[id].text = "提问却可能就此停下。" + consequence;
  expect(readingEvidence(graph, id)?.evidence).toEqual(baseEvidence);
  expect(graph.nodes[id].meta?.readingEvidence?.uses).toHaveLength(2);
  expect(savedView(graph.nodes[id])?.focus).toEqual({ horizon: 1 });
  expect(resolveSeedExpansionFrame(graph.nodes[id], a).frame.focus).toEqual({ horizon: 1 });
  graph.nodes[r.antithesisId].text = "我后来改了主意。";
  expect(readingEvidence(graph, id)).toBeUndefined();
});

it("keeps old comparisons intact when optional correspondence is incomplete or malformed", () => {
  const base = { first: "黄昏的树", second: "清晨的树", consequence: "谁照见了影子" };
  for (const uses of [undefined, null, "树", [], ["树"], ["树", " "], [null, "树"], ["树", "影", "叶"], ["树", "🐦".repeat(221)]])
    expect(readEvidence({ ...base, uses })).toEqual(base);
  const uses = ["树", "🐦".repeat(220)];
  expect(readEvidence({ ...base, uses })).toEqual({ ...base, uses });
});
