import { fireEvent, render, screen, within } from "@testing-library/react";
import { SeedInspector } from "./SeedInspector";
import { BranchGraphStore } from "@/store/branchGraph";
import { defaultThinkingSpace } from "@/features/perspectives/model";
import { polarityPerspective } from "@/features/perspectives/polarity";

it("shows a shared written origin once and lets the reader return to it", () => {
  const store = new BranchGraphStore();
  const phrase = "画完一扇窗，我开始注意画框外面的事。";
  const root = store.createUserNode(phrase);
  const pair = store.createAssistantPair(root, { thesis: { text: "画里有窗。" }, antithesis: { text: "窗外有画。" } });
  const id = store.createSynthesisAssistant([pair.thesisId, pair.antithesisId], { text: "两次取景。" });
  const pick = vi.fn();
  render(<SeedInspector graph={store.getGraph()} nodeId={id} combining={false} busy={false}
    onClose={vi.fn()} onWrite={vi.fn()} onCombine={vi.fn()} onPick={pick} onSplit={vi.fn()} />);
  fireEvent.click(screen.getByText("回看原句"));
  expect(screen.getAllByText(phrase)).toHaveLength(1);
  fireEvent.click(screen.getByRole("button", { name: /回到想法/ }));
  expect(pick).toHaveBeenCalledWith(root);
});

it("follows the reply to the original judgment and drops only stale optional evidence after an edit", () => {
  const store = new BranchGraphStore(), root = store.createUserNode("要不要保留这扇窗？");
  const first = "这扇窗让屋里更明亮。", target = "说这扇窗让屋里更亮，", second = "得有光能穿过它。", consequence = "封住后只剩下窗框。";
  const { thesisId, antithesisId } = store.createAssistantPair(root, { thesis: { text: first }, antithesis: {
    text: "再看一眼。" + target + second + consequence, readingEvidence: { first, target, second, consequence }
  } });
  store.setGraph(JSON.parse(JSON.stringify(store.getGraph())));
  const graph = store.getGraph(), follow = vi.fn();
  const view = () => <SeedInspector graph={graph} nodeId={thesisId} combining={false} busy={false}
    onClose={vi.fn()} onWrite={vi.fn()} onCombine={vi.fn()} onPick={vi.fn()} onSplit={vi.fn()} onFollowEvidence={follow} />;
  const { rerender } = render(view());
  const section = screen.getByText("正反的分歧").closest("details")!;
  fireEvent.click(within(section).getByText("正反的分歧"));
  expect([...section.querySelectorAll("blockquote")].map(block => block.textContent))
    .toEqual(["判断" + first, "回应" + target, "前提" + second, consequence]);
  fireEvent.click(within(section).getByRole("button", { name: /反/ }));
  expect(follow).toHaveBeenCalledWith(antithesisId, { sourceNodeId: antithesisId, quote: target, quoteStart: 5 }, expect.anything());
  graph.nodes[antithesisId].text = second + consequence;
  rerender(view());
  expect(section).not.toHaveTextContent(target);
  expect(section).toHaveTextContent(second);
  expect(graph.nodes[antithesisId].meta?.readingEvidence?.target).toBe(target);
});

it("shows grounded recurrence and offers its source instead of claiming another discovery", () => {
  const store = new BranchGraphStore(), root = store.createUserNode("只认领真正有张力的伏线。");
  const { thesisId } = store.createAssistantPair(root, { thesis: { text: "只把有张力的线索升格为债。", change: "新增了有张力的区分。",
    novelty: { status: "revisit", sourceId: root, reason: "两处都主张有选择地认领伏线。", sourceEvidence: "只认领真正有张力的伏线", resultEvidence: "只把有张力的线索升格为债" } } });
  const pick = vi.fn();
  render(<SeedInspector graph={store.getGraph()} nodeId={thesisId} combining={false} busy={false}
    onClose={vi.fn()} onWrite={vi.fn()} onCombine={vi.fn()} onPick={pick} onSplit={vi.fn()} onExpandPolarity={vi.fn()} />);
  expect(screen.getByLabelText("与此前想法的联系")).toHaveTextContent("与此前相近");
  expect(screen.queryByText("新增了有张力的区分。")).not.toBeInTheDocument();
  fireEvent.click(screen.getByText("与此前相近"));
  const comparison = screen.getByRole("group", { name: "对照两处原文" });
  expect(within(comparison).getByText("只认领真正有张力的伏线")).toBeVisible();
  expect(within(comparison).getByText("只把有张力的线索升格为债")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: /回看/ })); expect(pick).toHaveBeenCalledWith(root);
  fireEvent.click(screen.getByRole("button", { name: "换个角度展开" }));
  expect(screen.getByRole("group", { name: "沿哪条维度展开" })).toBeInTheDocument();
});

it("reveals a stored change and lets a deferred meeting continue without manufacturing a seed", () => {
  const store = new BranchGraphStore(), a = store.createUserNode("邮编"), b = store.createUserNode("薄荷");
  const change = "把区域分类与个别叶片的光感分别理解。";
  store.patchNodeMeta(a, { change });
  store.deferSynthesis({ id: "meeting", sourceNodeIds: [a, b], createdAt: new Date().toISOString(),
    reason: "一个描述投递区域，一个探索画面的光感，当前尚无具体联系。", question: "你想把区域结构带入画面吗？" });
  const onContinue = vi.fn();
  render(<SeedInspector graph={store.getGraph()} nodeId={a} combining={false} busy={false}
    onClose={vi.fn()} onWrite={vi.fn()} onCombine={vi.fn()} onPick={vi.fn()} onSplit={vi.fn()} onContinueDeferred={onContinue} />);
  expect(screen.getByLabelText("这一步的理解变化")).toHaveTextContent(change);
  fireEvent.click(screen.getByText("暂存的相遇 · 1"));
  fireEvent.click(screen.getByRole("button", { name: "补充联系" }));
  expect(onContinue).toHaveBeenCalledExactlyOnceWith("meeting");
  expect(Object.keys(store.getGraph().nodes)).toHaveLength(2);
});

it("opens the original source when an encounter's copy has since been removed", () => {
  const store = new BranchGraphStore(), a = store.createUserNode("邮编"), b = store.createUserNode("薄荷");
  store.deferSynthesis({ id: "meeting", sourceNodeIds: [a, b], sourceInstanceIds: ["removed-copy", b], createdAt: new Date().toISOString(),
    reason: "一个描述投递区域，一个探索画面的光感，当前尚无具体联系。", question: "你想把区域结构带入画面吗？" });
  const onPick = vi.fn();
  render(<SeedInspector graph={store.getGraph()} nodeId={a} activeDeferredId="meeting" combining={false} busy={false}
    onClose={vi.fn()} onWrite={vi.fn()} onCombine={vi.fn()} onPick={onPick} onSplit={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "邮编" }));
  expect(onPick).toHaveBeenCalledExactlyOnceWith(a);
});

it("opens polarity directly from a stage request and returns to peer primary operations", () => {
  const store = new BranchGraphStore(), id = store.createUserNode("共同维护花园");
  const onCombine = vi.fn();
  render(<SeedInspector graph={store.getGraph()} nodeId={id} combining={false} busy={false} polarityRequest={1}
    onClose={vi.fn()} onWrite={vi.fn()} onCombine={onCombine} onPick={vi.fn()} onSplit={vi.fn()} onExpandPolarity={vi.fn()} />);
  expect(screen.getByTestId("dialogue-panel")).toHaveAttribute("data-mode", "polarity");
  expect(screen.getByRole("heading", { name: "沿极性展开" })).toHaveFocus();
  fireEvent.keyDown(screen.getByRole("heading", { name: "沿极性展开" }), { key: "Escape" });
  const primary = screen.getByRole("group", { name: "种子基本操作" });
  expect(within(primary).getAllByRole("button").map(button => button.textContent)).toEqual(["推演正反", "组合", "沿极性展开"]);
  expect(screen.getByRole("button", { name: "沿极性展开" })).toHaveFocus();
  fireEvent.click(within(primary).getByRole("button", { name: "组合" }));
  expect(onCombine).toHaveBeenCalledOnce();
});

it("lets the passage be read before the ways to continue it", () => {
  const store = new BranchGraphStore(), id = store.createUserNode("共同维护花园");
  render(<SeedInspector graph={store.getGraph()} nodeId={id} combining={false} busy={false}
    onClose={vi.fn()} onWrite={vi.fn()} onCombine={vi.fn()} onPick={vi.fn()} onSplit={vi.fn()} onExpandPolarity={vi.fn()} />);
  const passage = screen.getByText("共同维护花园", { selector: "[data-seed-passage] *" });
  const actions = screen.getByRole("group", { name: "种子基本操作" });
  expect(passage.compareDocumentPosition(actions) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

it("distinguishes ordinary fission from axis expansion and leaves the global lens untouched", () => {
  const store = new BranchGraphStore(), id = store.createUserNode("让探索持续下去");
  const space = defaultThinkingSpace(); space.focus.horizon = 1;
  const onSplit = vi.fn(), onExpand = vi.fn();
  render(<SeedInspector graph={store.getGraph()} nodeId={id} space={space} combining={false} busy={false}
    onClose={vi.fn()} onWrite={vi.fn()} onCombine={vi.fn()} onPick={vi.fn()} onSplit={onSplit} onExpandPolarity={onExpand} />);
  expect(screen.getByRole("button", { name: "推演正反" })).toHaveAccessibleDescription("推进判断，检验前提");
  expect(screen.getByRole("button", { name: "沿极性展开" })).toHaveAccessibleDescription("换观察位置，看见两端");
  fireEvent.click(screen.getByRole("button", { name: "沿极性展开" }));
  expect(onExpand).not.toHaveBeenCalled(); expect(onSplit).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("radio", { name: /关切/ }));
  expect(screen.getByText("保留「长远」视角")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "沿「关切」展开" }));
  expect(onExpand).toHaveBeenCalledExactlyOnceWith("concern", space);
  expect(space.focus).toEqual({ horizon: 1 });
  fireEvent.click(screen.getByRole("button", { name: "返回种子阅读" }));
  fireEvent.click(screen.getByRole("button", { name: "推演正反" }));
  expect(onSplit).toHaveBeenCalledExactlyOnceWith(space);
});

it("continues from the endpoint's captured frame until the user explicitly selects the current one", () => {
  const store = new BranchGraphStore(), root = store.createUserNode("怎样一起创作？"), frame = defaultThinkingSpace();
  frame.focus.horizon = 1;
  const pair = store.createPolarityPair(root, { groupId: "group", axisId: "concern", frame,
    negative: { text: "从个体看", perspective: polarityPerspective(frame, "concern", -1) },
    positive: { text: "从群体看", perspective: polarityPerspective(frame, "concern", 1) } });
  const current = defaultThinkingSpace(); current.focus.concern = 1;
  const onSplit = vi.fn();
  render(<SeedInspector graph={store.getGraph()} nodeId={pair.negativeId} space={current} combining={false} busy={false}
    onClose={vi.fn()} onWrite={vi.fn()} onCombine={vi.fn()} onPick={vi.fn()} onSplit={onSplit} onExpandPolarity={vi.fn()} />);
  expect(screen.getByText("从「个体 · 长远」继续")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "推演正反" }));
  expect(onSplit.mock.calls[0][0].focus).toEqual({ concern: -1, horizon: 1 });
  fireEvent.click(screen.getByRole("button", { name: "改用当前角度" }));
  fireEvent.click(screen.getByRole("button", { name: "推演正反" }));
  expect(onSplit.mock.calls[1][0].focus).toEqual({ concern: 1 });
});

it("keeps identical unconstrained observation frames quiet", () => {
  const store = new BranchGraphStore(), id = store.createUserNode("继续保留协商的余地。"), frame = defaultThinkingSpace();
  store.patchNodeMeta(id, { fissionFrame: frame });
  render(<SeedInspector graph={store.getGraph()} nodeId={id} space={frame} combining={false} busy={false}
    onClose={vi.fn()} onWrite={vi.fn()} onCombine={vi.fn()} onPick={vi.fn()} onSplit={vi.fn()} onExpandPolarity={vi.fn()} />);
  expect(screen.queryByRole("button", { name: "改用当前角度" })).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "沿极性展开" })).toBeEnabled();
});

it.each(["heading", "return", "radio"])("closes the inline axis choice from %s with Escape without dismissing the reading parent", target => {
  const store = new BranchGraphStore(), root = store.createUserNode("问题"), escape = vi.fn();
  window.addEventListener("keydown", escape);
  const view = render(<SeedInspector graph={store.getGraph()} nodeId={root} combining={false} busy={false}
    onClose={vi.fn()} onWrite={vi.fn()} onCombine={vi.fn()} onPick={vi.fn()} onSplit={vi.fn()} onExpandPolarity={vi.fn()} />);
  try {
    fireEvent.click(screen.getByRole("button", { name: "沿极性展开" }));
    const control = target === "heading" ? screen.getByRole("heading", { name: "沿极性展开" })
      : target === "return" ? screen.getByRole("button", { name: "返回种子阅读" })
      : screen.getByRole("radio", { name: /尺度/ });
    control.focus();
    fireEvent.keyDown(control, { key: "Escape" });
    expect(screen.queryByRole("group", { name: "沿哪条维度展开" })).not.toBeInTheDocument();
    expect(screen.getByTestId("dialogue-panel")).toHaveAttribute("data-mode", "read");
    expect(screen.getByRole("button", { name: "沿极性展开" })).toHaveFocus();
    expect(escape).not.toHaveBeenCalled();
  } finally { view.unmount(); window.removeEventListener("keydown", escape); }
});

it("offers this round's other endpoint before unrelated history without combining automatically", () => {
  const store = new BranchGraphStore(), root = store.createUserNode("一起创作的条件是什么？");
  const pair = store.createAssistantPair(root, { thesis: { text: "留出自由" }, antithesis: { text: "认领承诺" } });
  store.createUserNode("另一段暂时无关的想法");
  const pick = vi.fn();
  render(<SeedInspector graph={store.getGraph()} nodeId={pair.thesisId} companionId={pair.antithesisId} combining busy={false}
    onClose={vi.fn()} onWrite={vi.fn()} onCombine={vi.fn()} onPick={pick} onSplit={vi.fn()} />);
  const choices = within(screen.getByRole("group", { name: "选择组合对象" }));
  expect(choices.getAllByRole("button")[0]).toHaveTextContent("认领承诺");
  expect(choices.getByText("本轮另一端")).toBeInTheDocument();
  expect(pick).not.toHaveBeenCalled();
  fireEvent.click(choices.getAllByRole("button")[0]);
  expect(pick).toHaveBeenCalledExactlyOnceWith(pair.antithesisId);
});

it("restores a reading position and keeps it when returning from axis selection", () => {
  const store = new BranchGraphStore(), root = store.createUserNode("可以保留不同的写作节奏。");
  const remember = vi.fn();
  const view = render(<SeedInspector graph={store.getGraph()} nodeId={root} combining={false} busy={false}
    getReadingPosition={() => ({ scrollTop: 120 })} onRememberPosition={remember}
    onClose={vi.fn()} onWrite={vi.fn()} onCombine={vi.fn()} onPick={vi.fn()} onSplit={vi.fn()} onExpandPolarity={vi.fn()} />);
  const panel = screen.getByTestId("dialogue-panel");
  expect(panel.scrollTop).toBe(120);
  panel.scrollTop = 92; fireEvent.scroll(panel);
  fireEvent.click(screen.getByRole("button", { name: "沿极性展开" }));
  expect(panel.scrollTop).toBe(0);
  fireEvent.click(screen.getByRole("button", { name: "返回种子阅读" }));
  expect(panel.scrollTop).toBe(92);
  expect(screen.getByRole("button", { name: "沿极性展开" })).toHaveFocus();
  view.unmount();
  expect(remember).toHaveBeenLastCalledWith(root, { scrollTop: 92 });
});

it("distinguishes an unmatched query and clears it without choosing a partner", () => {
  const store = new BranchGraphStore(), root = store.createUserNode("共同维护花园"), other = store.createUserNode("为开放用途留出空间"), pick = vi.fn();
  render(<SeedInspector graph={store.getGraph()} nodeId={root} combining busy={false}
    onClose={vi.fn()} onWrite={vi.fn()} onCombine={vi.fn()} onPick={pick} onSplit={vi.fn()} />);
  fireEvent.change(screen.getByRole("textbox", { name: "搜索种子" }), { target: { value: "不匹配词" } });
  expect(screen.getByRole("status")).toHaveTextContent("没有找到匹配的种子");
  expect(screen.queryByText(/还没有可组合/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "清空搜索" }));
  expect(screen.getByRole("textbox", { name: "搜索种子" })).toHaveValue("");
  expect(within(screen.getByRole("group", { name: "选择组合对象" })).getAllByRole("button")).toHaveLength(1);
  expect(store.getGraph().nodes[other]).toBeDefined(); expect(pick).not.toHaveBeenCalled();
});

it("changes the question with the window and combines multiple angles in a single explicit request", async () => {
  const store = new BranchGraphStore(), id = store.createUserNode("让出一次选择，意味着什么？");
  const split = vi.fn(), space = defaultThinkingSpace();
  render(<SeedInspector graph={store.getGraph()} nodeId={id} space={space} combining={false} busy={false}
    onClose={vi.fn()} onWrite={vi.fn()} onCombine={vi.fn()} onPick={vi.fn()} onSplit={split} />);
  fireEvent.click(screen.getByText("乔哈里视窗"));
  const region = await screen.findByRole("group", { name: "选择乔哈里区域" });
  const submit = screen.getByRole("button", { name: "从这里推演正反" });
  expect(submit).toBeDisabled();
  fireEvent.click(within(region).getByRole("button", { name: /盲区/ }));
  fireEvent.click(screen.getByRole("button", { name: "长远" }));
  expect(screen.getByText(/假如别人看出了一种反复/)).toBeVisible();
  fireEvent.click(within(region).getByRole("button", { name: /隐藏区/ }));
  expect(screen.getByText(/一直没有说出口/)).toBeVisible();
  fireEvent.change(screen.getByRole("combobox", { name: "交叉维度" }), { target: { value: "concern" } });
  fireEvent.click(screen.getByRole("button", { name: "个体" }));
  expect(split).not.toHaveBeenCalled();
  fireEvent.click(submit);
  expect(split).toHaveBeenCalledTimes(1);
  expect(split.mock.calls[0][0].focus).toEqual({ "johari-self": 1, "johari-others": -1, horizon: 1, concern: -1 });
  expect(space).toEqual(defaultThinkingSpace());
});

it("offers another local annotation or a deliberate synthesis of the earliest and latest reading", () => {
  const store = new BranchGraphStore();
  const quote = "我能等。", root = store.createUserNode(quote);
  const target = { sourceNodeId: root, quote, quoteStart: 0, intent: "note" as const };
  const ids = ["我有时间。", "等到什么时候？", "现在我愿意把时间留给他。"].map(text =>
    store.createChildUserNode(root, text, undefined, target));
  const graph = store.getGraph();
  ids.forEach((id, index) => { graph.nodes[id].createdAt = new Date(Date.UTC(2026, index, 10)).toISOString(); });
  const onReadTogether = vi.fn(), onInquiry = vi.fn();
  const reader = (busy: boolean) => <SeedInspector graph={graph} nodeId={root} combining={false} busy={busy}
    onReadTogether={onReadTogether} onInquiry={onInquiry} onClose={vi.fn()} onWrite={vi.fn()} onCombine={vi.fn()}
    onPick={vi.fn()} onSplit={vi.fn()} />;
  const { rerender } = render(reader(false));
  fireEvent.click(screen.getByText("我的批注 · 3"));
  expect(screen.getByText("我有时间。")).toBeVisible();
  expect(onReadTogether).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "再写一条批注" }));
  expect(onInquiry).toHaveBeenCalledWith(target);
  const action = () => screen.getByRole("button", { name: "合读最早和最近的批注" });
  fireEvent.click(action());
  expect(onReadTogether).toHaveBeenCalledWith(ids[0], ids[2]);
  rerender(reader(true));
  expect(action()).toBeDisabled();
});

it("opens the compact picker once per hold and returns to the full reader without expanding", () => {
  const store = new BranchGraphStore(), id = store.createUserNode("等待回应");
  const onExpand = vi.fn();
  render(<SeedInspector graph={store.getGraph()} nodeId={id} combining={false} busy={false}
    onClose={vi.fn()} onWrite={vi.fn()} onCombine={vi.fn()} onPick={vi.fn()} onSplit={vi.fn()}
    onExpandPolarity={onExpand} polarityRequest={1} polarityAnchor={{ x: 300, y: 500 }} />);
  const frame = screen.getByTestId("dialogue-panel").parentElement;
  expect(frame).toHaveAttribute("data-near-seed", "true");
  fireEvent.click(screen.getByRole("button", { name: "返回种子阅读" }));
  fireEvent.click(screen.getByRole("button", { name: "沿极性展开" }));
  expect(frame).not.toHaveAttribute("data-near-seed");
  expect(frame?.style.translate).toBe("");
  expect(onExpand).not.toHaveBeenCalled();
});

it("shows another batch without selecting a seed", () => {
  const store = new BranchGraphStore();
  const root = store.createUserNode("花园轮值怎么交接？");
  for (let index = 0; index < 60; index++) store.createUserNode("暂时无关的另一颗种子" + index);
  const onPick = vi.fn();
  render(<SeedInspector graph={store.getGraph()} nodeId={root} combining busy={false}
    onPick={onPick} onClose={vi.fn()} onWrite={vi.fn()} onCombine={vi.fn()} onSplit={vi.fn()} />);
  const options = within(screen.getByRole("group", { name: "选择组合对象" }));
  expect(options.getAllByRole("button")).toHaveLength(25);
  fireEvent.click(options.getByRole("button", { name: /查看更多/ }));
  expect(options.getAllByRole("button")).toHaveLength(49);
  expect(onPick).not.toHaveBeenCalled();
});

it("searches beyond the initial batch, shows why a match appeared and preserves the active source", () => {
  const store = new BranchGraphStore();
  // Match the current title but avoid two shared words in the bodies.
  // Otherwise the old seed is already visible in the suggested pairings.
  const root = store.createUserNode("离开以后，还要留下什么？");
  const earlier = store.createUserNode("退出花园的轮值以前，留一份交接记录。");
  for (let index = 0; index < 60; index++) store.createUserNode("暂时无关的另一颗种子" + index);
  const onPick = vi.fn();
  const props = { graph: store.getGraph(), nodeId: root, combining: true, busy: false,
    onPick, onClose: vi.fn(), onWrite: vi.fn(), onCombine: vi.fn(), onSplit: vi.fn() };
  props.graph.nodes[root].meta = { label: "花园交接" };
  const view = render(<SeedInspector {...props} />);
  const options = within(screen.getByRole("group", { name: "选择组合对象" }));
  expect(options.queryByText(/退出花园/)).toBeNull();
  const input = screen.getByRole("textbox", { name: "搜索种子" });
  fireEvent.change(input, { target: { value: "花园交接" } });
  expect(options.getAllByRole("button")).toHaveLength(1);
  expect(options.getByText(/分词匹配/)).toBeInTheDocument();
  expect([...view.container.querySelectorAll("mark")].map(mark => mark.textContent)).toEqual(["花园", "交接"]);
  expect(onPick).not.toHaveBeenCalled();
  fireEvent.click(options.getByRole("button"));
  expect(onPick).toHaveBeenCalledExactlyOnceWith(earlier);
  store.createUserNode("花园交接");
  view.rerender(<SeedInspector {...props} graph={{ ...props.graph }} />);
  expect(options.getAllByRole("button")).toHaveLength(2);
  fireEvent.keyDown(input, { key: "Escape" });
  expect(input).toHaveValue("");
  expect(input).toHaveFocus();
  expect(props.onClose).not.toHaveBeenCalled();
});

it("offers grounded overlap without hiding recent ideas, duplicating a candidate or sending an automatic request", () => {
  const store = new BranchGraphStore();
  store.createUserNode("第一次进花园，看到手写的浇水记录。");
  store.createUserNode("刚才在门外听到了脚步声。");
  const root = store.createUserNode("退出花园轮值，要把浇水记录留给谁？");
  const onPick = vi.fn();
  render(<SeedInspector graph={store.getGraph()} nodeId={root} combining busy={false}
    onPick={onPick} onClose={vi.fn()} onWrite={vi.fn()} onCombine={vi.fn()} onSplit={vi.fn()} />);
  const options = within(screen.getByRole("group", { name: "选择组合对象" }));
  expect(options.getByText("两段都提到")).toBeInTheDocument();
  const buttons = options.getAllByRole("button");
  expect(buttons).toHaveLength(2);
  expect(buttons[0]).toHaveTextContent("「花园」");
  expect(buttons[0]).toHaveTextContent("「浇水」");
  expect(buttons[0]).toHaveTextContent("当前退出花园轮值");
  expect(buttons[0]).toHaveTextContent("另一段第一次进花园");
  const marks = buttons[0].querySelectorAll("mark");
  expect(marks).toHaveLength(2);
  expect(marks[0].textContent).toEqual(marks[1].textContent);
  expect(buttons[1]).toHaveTextContent("脚步声");
  expect(onPick).not.toHaveBeenCalled();
});

it("lets a reader glance back and resume, without taking a bookmark to another seed", () => {
  const store = new BranchGraphStore();
  const root = store.createUserNode("第一颗种子。".repeat(50));
  const other = store.createUserNode("另一颗种子。".repeat(50));
  const onReadingIntent = vi.fn();
  const read = (id: string) => <SeedInspector graph={store.getGraph()} nodeId={id} combining={false} busy={false}
    onReadingIntent={onReadingIntent} onClose={vi.fn()} onWrite={vi.fn()} onCombine={vi.fn()} onPick={vi.fn()} onSplit={vi.fn()} />;
  const { rerender } = render(read(root));
  const panel = screen.getByTestId("dialogue-panel");
  Object.defineProperties(panel, { clientHeight: { value: 300 }, scrollHeight: { value: 1500 } });
  expect(screen.queryByRole("button", { name: "回到开头" })).toBeNull();
  panel.scrollTop = 627;
  fireEvent.scroll(panel);
  fireEvent.click(screen.getByRole("button", { name: "回到开头" }));
  expect(panel.scrollTop).toBe(0);
  fireEvent.click(screen.getByRole("button", { name: "回到刚才的阅读位置" }));
  expect(panel.scrollTop).toBe(627);
  expect(onReadingIntent).toHaveBeenCalledTimes(2);
  fireEvent.click(screen.getByRole("button", { name: "回到开头" }));
  panel.scrollTop = 80;
  fireEvent.scroll(panel);
  expect(screen.queryByRole("button", { name: "回到刚才的阅读位置" })).toBeNull();
  panel.scrollTop = 380;
  fireEvent.scroll(panel);
  fireEvent.click(screen.getByRole("button", { name: "回到开头" }));
  rerender(read(other));
  expect(screen.queryByRole("button", { name: "回到刚才的阅读位置" })).toBeNull();
});
