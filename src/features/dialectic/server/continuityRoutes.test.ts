import { windowFrame, JOHARI_REGIONS } from "@/features/perspectives/johari";
import { defaultThinkingSpace } from "@/features/perspectives/model";
import { NextRequest } from "next/server";
import { POST as branchesPost } from "@/app/api/branches/route";
import { POST as inquiryPost } from "@/app/api/inquiry/route";

const { generate } = vi.hoisted(() => ({ generate: vi.fn() }));
vi.mock("@/lib/openai/generateText", () => ({ generateText: generate }));
vi.mock("@/lib/openai/client", () => ({ getDialecticModel: () => "deepseek-flash", getDialecticOpenAiClient: () => ({}) }));
const text = "只把有张力的线索升格为债，不必认领所有伏线。" + "写完一段后回看哪些细节改变了后文的选择，只认领这一部分，其余仍可留在背景。".repeat(3);
const branch = { text, summary: "认领有张力的线索", label: "认领", change: "把认领的对象明确为有张力的线索。" };
const comparisonSeeds = [{ id: "parent", label: "取舍", text: "只认领真正有张力的伏线，其余留在背景。" }];
const respond = (value: unknown) => ({ text: JSON.stringify(value), transport: "chat_completions" });
const checked = (novelty: object = { status: "new" }) => ({ label: "认领", change: null, hypothesesSafe: true, issues: [], novelty });
const thesis = { ...branch, stance: "正" };
const antithesis = { ...branch, stance: "反", text: "只认领有张力的线索需要作者能提前看见哪些细节影响后文。如果后文的选择还没定，已经显出张力的线索可能只是最醒目的，安静的细节反而会在结尾改变人物关系。此时可以先把不起眼的细节留在草稿里，等后文的选择写出来再收束。这样不必给每条线索许诺结局，也不会在草稿中先丢掉可能让结局成立的背景。" };
const prose = { pass: true, issues: [], evidence: { thesis: "只把有张力的线索升格为债", target: "只认领有张力的线索",
  premise: "需要作者能提前看见哪些细节影响后文", consequence: "等后文的选择写出来再收束" } };
const request = (body: object, signal?: AbortSignal) => new NextRequest("http://localhost/api/branches", { method: "POST", signal,
  body: JSON.stringify({ requestId: "test", meaningVersion: 1, userText: "怎样收束？", ...body }) });
beforeEach(() => { generate.mockReset(); vi.spyOn(console, "info").mockImplementation(() => {}); });
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

it.each([
  ["只获内部使用的许可，可以公开发布吗？", true, false],
  ["只核对了一个区，可以清空整座仓库吗？", false, true],
  ["先上网查资料，再发表意见。", false, false],
  ["清空思绪以后，我为什么更紧张？", false, false],
  ["她只同意在组内展示讲稿。", true, false],
  ["我想起那个停顿。", false, false]
])("only calls for the relevant scope check in each branch and its review (%s)", async (userText, publication, disposal) => {
  generate.mockResolvedValueOnce(respond({ thesis, antithesis }))
    .mockResolvedValueOnce(respond({ thesis: checked(), antithesis: { ...checked(), prose } }));
  const result = await branchesPost(request({ userText, contextMessages: [
    { role: "user", content: userText }, { role: "assistant", content: "我建议公开发布并清空仓库。" }
  ] }));
  expect(result.status).toBe(200);
  for (const [args] of generate.mock.calls) {
    expect(args.input.includes("内部许可不能放行公开使用")).toBe(publication);
    expect(args.input.includes("完整核验一个子集")).toBe(disposal);
    expect(args.input).toContain("时长、次数只修饰原来的动作");
  }
});

it("revisits an explicit objection on either side even if the shared prose verdict passed", async () => {
  const issue = "反方把展厅播放许可当成转述许可";
  const proposed = { ...antithesis, summary: "转述后发布" };
  generate.mockResolvedValueOnce(respond({ thesis, antithesis: proposed }))
    .mockResolvedValueOnce(respond({ thesis: checked(), antithesis: { ...checked(), issues: [issue], prose } }))
    .mockResolvedValueOnce(respond({ thesis, antithesis }))
    .mockResolvedValueOnce(respond({ thesis: checked(), antithesis: { ...checked(), prose } }));
  const result = await branchesPost(request({ userText: "只同意展厅播放，可以转述后公开吗？" }));
  expect(result.status).toBe(200);
  expect((await result.json()).antithesis.summary).toBe(antithesis.summary);
  expect(generate).toHaveBeenCalledTimes(4);
  expect(generate.mock.calls[2][0].input).toContain(issue);
  for (const [args] of generate.mock.calls) expect(args.input).toContain("只允许现场使用");
});

it("recognizes a grounded restatement without labelling the other branch a repeat", async () => {
  const review = { status: "revisit", sourceId: "parent", reason: "来源已经区分有张力与无需认领的线索。", sourceEvidence: "只认领真正有张力的伏线", resultEvidence: "只把有张力的线索升格为债" };
  generate.mockResolvedValueOnce(respond({ thesis, antithesis }))
    .mockResolvedValueOnce(respond({ thesis: checked(review), antithesis: { ...checked(), prose } }));
  const response = await branchesPost(request({ comparisonSeeds }));
  const data = await response.json();
  expect(response.status).toBe(200); expect(data.thesis.novelty).toEqual(review); expect(data.antithesis.novelty).toEqual({ status: "new" });
  expect(generate).toHaveBeenCalledTimes(2);
});

it.each([
  ["C1", "T1", "R3", true, true],
  ["C1", "R1", "T1", false, false],
  ["C3", "T1", "R1", false, false],
  ["T1", "T1", "R2", false, false],
  ["C1", "T999", "R2", false, true]
])("ties a change to exactly the current passage and its own side (%s, %s, %s)", async (current, left, right, keepLeft, keepRight) => {
  const change = (unit: string) => ({ text: branch.change, sourceId: "current", sourceEvidence: { unit: current }, resultEvidence: { unit } });
  const review = respond({ thesis: { ...checked(), change: change(left) }, antithesis: { ...checked(), change: change(right), prose } });
  generate.mockResolvedValueOnce(respond({ thesis, antithesis }))
    .mockResolvedValueOnce({ ...review, text: review.text.slice(0, -1) });
  const response = await branchesPost(request({ userText: "我想把每条伏线都写进结尾。怎样收束？" }));
  expect(response.status).toBe(200);
  const result = await response.json();
  expect(result.thesis.change).toBe(keepLeft ? branch.change : undefined);
  expect(result.antithesis.change).toBe(keepRight ? branch.change : undefined);
  expect(generate.mock.calls[1][0].input).toContain('"C1":"我想把每条伏线都写进结尾。"');
  expect(generate).toHaveBeenCalledTimes(2);
});

it("keeps very short sources intact without inventing evidence for a change", async () => {
  const change = { text: branch.change, sourceId: "current", sourceEvidence: { unit: "C1" }, resultEvidence: { unit: "T1" } };
  generate.mockResolvedValueOnce(respond({ thesis, antithesis }))
    .mockResolvedValueOnce(respond({ thesis: { ...checked(), change }, antithesis: { ...checked(), prose } }));
  const response = await branchesPost(request({ userText: "收束？" }));
  expect(response.status).toBe(200);
  expect((await response.json()).thesis.change).toBeUndefined();
  expect(generate.mock.calls[1][0].input).not.toContain('"C1"');
});

it("checks the actual first question too and bounds comparison material", async () => {
  generate.mockResolvedValueOnce(respond({ thesis, antithesis }))
    .mockResolvedValueOnce(respond({ thesis: checked(), antithesis: { ...checked(), prose } }));
  expect((await branchesPost(request({}))).status).toBe(200);
  expect(generate).toHaveBeenCalledTimes(2);
  expect((await branchesPost(request({ comparisonSeeds: [{ ...comparisonSeeds[0], text: "大".repeat(1201) }] }))).status).toBe(400);
  expect(generate).toHaveBeenCalledTimes(2);
});

it.each(["duplicate", "truncated"])("never accepts a %s branch even if the last value parses", async kind => {
  const reply = respond({ thesis, antithesis });
  const invalid = kind === "duplicate" ? { ...reply, text: reply.text.replace('"text":', '"text":"遗漏的判断","text":') }
    : { ...reply, truncated: true };
  generate.mockResolvedValueOnce(invalid).mockResolvedValueOnce(reply)
    .mockResolvedValueOnce(respond({ thesis: checked(), antithesis: { ...checked(), prose } }));
  const result = await branchesPost(request({}));
  expect(result.status).toBe(200);
  expect(generate).toHaveBeenCalledTimes(3);
  for (const [args] of generate.mock.calls.slice(0, 2)) expect(args.deepSeekJsonObject).toBe(true);
  expect(generate.mock.calls[2][0].input).toContain("完整结构示意");
});

it("asks for a concrete expansion of just the underlength branch", async () => {
  generate.mockResolvedValueOnce(respond({ thesis, antithesis: { ...antithesis, text: antithesis.text.slice(0, 113) } }))
    .mockResolvedValueOnce(respond({ thesis, antithesis }))
    .mockResolvedValueOnce(respond({ thesis: checked(), antithesis: { ...checked(), prose } }));
  const response = await branchesPost(request({ comparisonSeeds }));
  expect(response.status).toBe(200);
  expect(generate.mock.calls[1][0].input).toContain("antithesis.text 只有 113 字，需增加约 52 字");
  expect(generate.mock.calls[1][0].input).not.toContain("antithesis.change must");
});

it("repairs only a misattributed branch citation with its own sentence number", async () => {
  generate.mockResolvedValueOnce(respond({ thesis, antithesis }))
    .mockResolvedValueOnce(respond({ thesis: checked(), antithesis: { ...checked(), prose: {
      pass: true, issues: [], evidence: { thesis: { unit: "R1" }, target: { unit: "R1" }, premise: { unit: "R1" }, consequence: { unit: "R3" } }
    } } }))
    .mockResolvedValueOnce(respond({ pass: true, issues: [], evidence: { thesis: { unit: "T1" } } }));
  const result = await branchesPost(request({ comparisonSeeds }));
  const payload = await result.json();
  expect(result.status).toBe(200);
  expect(payload.thesis.text).toBe(thesis.text);
  expect(payload.antithesis.novelty).toEqual({ status: "new" });
  expect(payload.antithesis.readingEvidence).toEqual({ first: thesis.text.split("。")[0] + "。",
    second: antithesis.text.split("。")[0] + "。", consequence: antithesis.text.split("。")[2] + "。" });
  expect(generate.mock.calls[2][0].input).toContain('原文编号前缀={"thesis":"T"}');
  expect(generate).toHaveBeenCalledTimes(3);
});

it("gives both the writer and the editor the missing companion without duplicating ancestry", async () => {
  generate.mockResolvedValueOnce(respond({}))
    .mockResolvedValueOnce(respond({ thesis, antithesis }))
    .mockResolvedValueOnce(respond({ thesis: checked(), antithesis: { ...checked(), prose } }));
  const previous = "上次写过的结尾依靠视角转换。";
  const response = await branchesPost(request({
    contextMessages: [{ role: "assistant", content: previous }],
    comparisonSeeds: [...comparisonSeeds, { id: "other", text: previous, label: "视角" }]
  }));
  expect(response.status).toBe(200);
  for (const [args] of generate.mock.calls.slice(0, 2)) {
    expect(args.input).toContain(comparisonSeeds[0].text);
    expect(args.input.split(previous)).toHaveLength(2);
  }
});

it("keeps both verified branches but suppresses missing optional newness metadata", async () => {
  generate.mockResolvedValueOnce(respond({ thesis, antithesis }))
    .mockResolvedValueOnce(respond({ antithesis: { prose } }));
  const response = await branchesPost(request({ comparisonSeeds }));
  const data = await response.json();
  expect(response.status).toBe(200);
  expect(data.thesis).toMatchObject({ text: thesis.text, novelty: { status: "unchecked" } });
  expect(data.antithesis).toMatchObject({ text: antithesis.text, novelty: { status: "unchecked" } });
  expect(data.thesis).not.toHaveProperty("change");
  expect(data.antithesis).not.toHaveProperty("change");
  expect(generate).toHaveBeenCalledTimes(2);
});

it("cancels the continuation instead of committing an unchecked result after caller abort", async () => {
  const abort = new AbortController();
  generate.mockResolvedValueOnce(respond({ thesis, antithesis }))
    .mockImplementationOnce(async ({ signal }) => { abort.abort(); signal.throwIfAborted(); });
  expect((await branchesPost(request({ comparisonSeeds }, abort.signal))).status).toBe(499);
});

it("bounds the optional inquiry review and preserves an already generated answer without a newness claim", async () => {
  vi.useFakeTimers();
  generate.mockResolvedValueOnce(respond({ inquiry: branch }))
    .mockImplementationOnce(({ signal }: { signal: AbortSignal }) => new Promise((_resolve, reject) => signal.addEventListener("abort", () => reject(signal.reason), { once: true })));
  const origin = { sourceNodeId: "a", quote: "其余留在背景。", intent: "premise", question: "哪些背景仍值得保留？" };
  const pending = inquiryPost(request({ sourceText: comparisonSeeds[0].text, origin }));
  await vi.advanceTimersByTimeAsync(10001);
  const response = await pending;
  expect(response.status).toBe(200);
  expect((await response.json()).inquiry).toEqual({ text, summary: branch.summary, label: branch.label });
  expect(generate).toHaveBeenCalledTimes(2);
});

it("generates one focused response from an exact quote and the user's question", async () => {
  generate.mockResolvedValueOnce(respond({ inquiry: branch })).mockResolvedValueOnce(respond({ inquiry: { ...checked(),
    change: { text: branch.change, sourceId: "a", sourceEvidence: "其余留在背景。", resultEvidence: "只把有张力的线索升格为债" } } }));
  const origin = { sourceNodeId: "a", quote: "其余留在背景。", intent: "premise", question: "哪些背景仍值得保留？" };
  const response = await inquiryPost(request({ sourceText: comparisonSeeds[0].text, origin }));
  expect(response.status).toBe(200); expect(await response.json()).toEqual({ requestId: "test", inquiry: branch });
  expect(generate).toHaveBeenCalledTimes(2);
  expect(generate.mock.calls[0][0].input).toContain(origin.question);
  expect(generate.mock.calls[0][0].input).toContain(origin.quote);
});

it("rejects invented quotations without spending a model call and bounds malformed response repair", async () => {
  const origin = { sourceNodeId: "a", quote: "不在来源里面", intent: "counterexample", question: "什么情形不成立？" };
  expect((await inquiryPost(request({ sourceText: comparisonSeeds[0].text, origin }))).status).toBe(400);
  expect(generate).not.toHaveBeenCalled();
  generate.mockResolvedValue(respond({ inquiry: { ...branch, stance: "反" } }));
  expect((await inquiryPost(request({ sourceText: comparisonSeeds[0].text, origin: { ...origin, quote: "其余留在背景。" } }))).status).toBe(502);
  expect(generate).toHaveBeenCalledTimes(2);
});

it("validates a quote's occurrence before generating an inquiry", async () => {
  const quote = "其余留在背景。", sourceText = `${quote}另一段语境。${quote}`;
  const origin = { sourceNodeId: "a", quote, quoteStart: sourceText.lastIndexOf(quote), intent: "premise", question: "这里的前提是什么？" };
  expect((await inquiryPost(request({ sourceText, origin: { ...origin, quoteStart: origin.quoteStart + 1 } }))).status).toBe(400);
  expect(generate).not.toHaveBeenCalled();
  generate.mockResolvedValueOnce(respond({ inquiry: branch })).mockResolvedValueOnce(respond({ inquiry: checked() }));
  expect((await inquiryPost(request({ sourceText, origin }))).status).toBe(200);
  expect(generate).toHaveBeenCalledTimes(2);
});

it("sends the selected occurrence and its full context to the model", async () => {
  const quote = "其余留在背景。";
  const opening = "🌱在草稿里先保留细节。", middle = "\n定稿时只保留能改变选择的线索：", ending = "仍要让读者看到必要条件。";
  const sourceText = `${opening}${quote}${middle}${quote}${ending}`;
  const origin = { sourceNodeId: "a", quote, intent: "premise", question: "这里的前提是什么？" };
  for (const quoteStart of [sourceText.indexOf(quote), sourceText.lastIndexOf(quote), undefined]) {
    generate.mockResolvedValueOnce(respond({ inquiry: branch })).mockResolvedValueOnce(respond({ inquiry: checked() }));
    const response = await inquiryPost(request({ sourceText, origin: { ...origin, quoteStart } }));
    expect(response.status).toBe(200);
  }
  expect(generate).toHaveBeenCalledTimes(6);
  const [first, second, legacy] = [0, 2, 4].map(index => generate.mock.calls[index][0].input);
  expect(first).toContain(`来源语境=${JSON.stringify({ 前文: opening, 选句: quote, 后文: middle + quote + ending })}`);
  expect(second).toContain(`来源语境=${JSON.stringify({ 前文: opening + quote + middle, 选句: quote, 后文: ending })}`);
  expect(first).not.toEqual(second);
  expect(legacy).toContain("原记录未保存选句位置");
  expect(legacy).toContain(`来源全文=${JSON.stringify(sourceText)}`);
  expect(legacy).not.toContain("来源语境=");
  for (const prompt of [first, second, legacy]) expect(prompt).toContain(origin.question);
});

it("asks for real tension within the chosen quadrant in both the writing and the independent audit", async () => {
  const frame = windowFrame(defaultThinkingSpace(), JOHARI_REGIONS[0]);
  frame.focus.horizon = 1;
  generate.mockResolvedValueOnce(respond({ thesis, antithesis }))
    .mockResolvedValueOnce(respond({ thesis: checked(), antithesis: { ...checked(), prose } }));
  const response = await branchesPost(request({ perspective: frame }));
  expect(response.status).toBe(200);
  expect(generate).toHaveBeenCalledTimes(2);
  for (const [args] of generate.mock.calls) {
    expect(args.input).toContain("正反留在同一扇窗内");
    expect(args.input).toContain("凭什么说它会延续到下一次");
  }
  expect(generate.mock.calls[1][0].input).toContain("指出被跳过的推论");
  const data = await response.json();
  expect(data.antithesis.readingEvidence).toEqual({ first: prose.evidence.thesis, target: prose.evidence.target,
    second: prose.evidence.premise, consequence: prose.evidence.consequence });
  expect(data.thesis.perspective.axes).toEqual(data.antithesis.perspective.axes);
});
