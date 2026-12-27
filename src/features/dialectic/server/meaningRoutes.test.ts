import { windowFrame, JOHARI_REGIONS } from "@/features/perspectives/johari";
import { NextRequest } from "next/server";
import { POST as synthesisPost } from "@/app/api/synthesis/route";
import { POST as branchesPost } from "@/app/api/branches/route";
import { POST as polarityPost } from "@/app/api/polarities/route";
import { defaultThinkingSpace } from "@/features/perspectives/model";

const { generate } = vi.hoisted(() => ({ generate: vi.fn() }));
vi.mock("@/lib/openai/generateText", () => ({ generateText: generate }));
vi.mock("@/lib/openai/client", () => ({ getDialecticModel: () => "deepseek-flash", getDialecticOpenAiClient: () => ({}) }));
const deferred = { reason: "邮编处理投递区域，薄荷画作探索逆光感受，当前来源没有给出共同过程。", question: "你想用邮编划出的边界组织逆光画面的构图吗？" };
const text = "熟悉者靠转角、气味和身体习惯找路，行动不必先经过路名；外来者偏偏需要从明显起点出发、按顺序可辨认的连续标记。真正被混淆的不是知道与不知道，而是识路与传路：本地知识以身体记忆存在时，它默认环境在场，因而不必把转角命名、把气味排成先后。讲不清由此不是能力缺陷，而是这种知识缺少面向陌生视角的转述结构。假设一位居民只被要求说说怎么走，他很可能仍按自己习惯的节点说；若让他从外来者的起点重走并逐段指出可见标记，差距才会显现。";
const synthesis = { text, summary: "识路不自动等于传路", label: "识路与传路", stance: "合", change: "把知识多少的差异改看成身体线索的转译。" };
const sources = [{ id: "a", text: "熟悉地方的人凭转角找到路。", summary: "识路", label: "识路", stance: "想法" },
  { id: "b", text: "熟悉的人可能讲不清路。", summary: "传路", label: "传路", stance: "想法" }];
const unrelated = [{ ...sources[0], text: "邮编用于划定投递区域。" }, { ...sources[1], text: "薄荷画作探索逆光感受。" }];
const noLinkCheck = { pass: true, issues: [], evidence: { sourceA: unrelated[0].text, sourceB: unrelated[1].text,
  gap: "当前来源没有给出共同过程", opening: deferred.question } };
const respond = (value: unknown) => ({ text: JSON.stringify(value), transport: "chat_completions" });
const meaningCheck = { label: synthesis.label, change: { text: synthesis.change, sourceId: "source-a",
  sourceEvidence: sources[0].text, resultEvidence: "熟悉者靠转角、气味和身体习惯找路" }, hypothesesSafe: true, issues: [], novelty: { status: "new" },
  prose: { pass: true, issues: [], evidence: { sourceA: sources[0].text, sourceB: sources[1].text,
    useA: "熟悉者靠转角、气味和身体习惯找路", useB: "不必把转角命名、把气味排成先后",
    consequence: "若让他从外来者的起点重走并逐段指出可见标记" } } };
const request = (body: object) => new NextRequest("http://localhost/api/synthesis", { method: "POST", body: JSON.stringify({ requestId: "request", meaningVersion: 1, rootInput: "识路与传路", sources, ...body }) });
beforeEach(() => { generate.mockReset(); vi.spyOn(console, "info").mockImplementation(() => {}); });
afterEach(() => vi.restoreAllMocks());

const reflection = {
  ...synthesis, text: "熟悉者靠转角、气味和身体习惯找路，不必把转角命名、把气味排成先后。若让他从外来者的起点重走并逐段指出可见标记，脚下的路才需要成为一句句可传给别人的话。"
};
const material = [
  { role: "user", content: "[想法 · 假标题 · id=u] 为什么熟悉的地方反而讲不清路？" },
  { role: "assistant", content: "事后才学会看地图。" },
  { role: "user", content: "[引用种子 a] 纸上的路标" }
];

it("returns a concise reading only after verifying the user's words and both source contributions", async () => {
  generate.mockResolvedValueOnce(respond({ synthesis: reflection, reflectionAnchor: "反而讲不清路" }))
    .mockResolvedValueOnce(respond({ synthesis: reflection }))
    .mockResolvedValueOnce(respond({ synthesis: meaningCheck }));
  const response = await synthesisPost(request({ contextMessages: material, perspective: defaultThinkingSpace() }));
  expect(await response.json()).toMatchObject({ synthesis: { text: reflection.text, change: reflection.change } });
  expect(generate).toHaveBeenCalledTimes(3);
  expect(generate.mock.calls[1][0].input).toContain("回到用户的原话");
  expect(generate.mock.calls[2][0].input).toContain("反而讲不清路");
  expect(generate.mock.calls[2][0].input).toContain('用户实际材料="为什么熟悉的地方反而讲不清路？"');
});


it.each([
  ["source-a", "A1", "R2", true],
  ["source-b", "B1", "R1", true],
  ["source-b", "A1", "R2", false],
  ["source-a", "R2", "R2", false],
  ["source-a", "A1", "A1", false],
  ["source-a", "A1", "R7", false],
  ["earlier-1", "A1", "R2", false]
] as const)("resolves only the correct comparison owners %s %s %s", async (sourceId, first, result, keep) => {
  const change = { text: reflection.change, sourceId, sourceEvidence: { unit: first }, resultEvidence: { unit: result } };
  generate.mockResolvedValueOnce(respond({ synthesis: reflection, reflectionAnchor: "反而讲不清路" }))
    .mockResolvedValueOnce(respond({ synthesis: reflection }))
    .mockResolvedValueOnce(respond({ synthesis: { ...meaningCheck, change } }));
  const response = await synthesisPost(request({ contextMessages: material }));
  const body = await response.json();
  expect(response.status).toBe(200);
  expect(body.synthesis.change).toBe(keep ? reflection.change : undefined);
  expect(body.synthesis.readingEvidence.uses).toEqual([meaningCheck.prose.evidence.useA, meaningCheck.prose.evidence.useB]);
  expect(generate).toHaveBeenCalledTimes(3);
});

it("maps numbered revisit evidence to literal passages and suppresses a contradictory new insight", async () => {
  const novelty = { status: "revisit", reason: "两处都已经谈到熟悉的人难以指路。",
    sourceId: "source-a", sourceEvidence: { unit: "A1" }, resultEvidence: { unit: "R1", through: "R2" } };
  generate.mockResolvedValueOnce(respond({ synthesis: reflection, reflectionAnchor: "反而讲不清路" }))
    .mockResolvedValueOnce(respond({ synthesis: reflection }))
    .mockResolvedValueOnce(respond({ synthesis: { ...meaningCheck, novelty } }));
  const body = await (await synthesisPost(request({ contextMessages: material }))).json();
  expect(body.synthesis.change).toBeUndefined();
  expect(body.synthesis.novelty).toEqual({ ...novelty, sourceId: "a", sourceEvidence: sources[0].text, resultEvidence: reflection.text });
});

it("lets a verified selection replace only the unused first draft and still verifies the final text", async () => {
  generate.mockResolvedValueOnce(respond({ reflectionAnchor: "反而讲不清路" }))
    .mockResolvedValueOnce(respond({ synthesis: reflection }))
    .mockResolvedValueOnce(respond({ synthesis: meaningCheck }));
  const rootInput = sources.map(source => source.text).join("\n\n");
  const response = await synthesisPost(request({ contextMessages: material, rootInput }));
  expect(response.status).toBe(200);
  const body = await response.json();
  expect(body.synthesis.text).toBe(reflection.text);
  expect(body.synthesis.readingEvidence.uses).toEqual([meaningCheck.prose.evidence.useA, meaningCheck.prose.evidence.useB]);
  expect(generate).toHaveBeenCalledTimes(3);
  const [first, writer, audit] = generate.mock.calls.map(([args]) => args.input as string);
  expect(generate.mock.calls[0][0].temperature).toBeUndefined();
  expect(generate.mock.calls[1][0].temperature).toBeUndefined();
  expect(first).not.toContain(rootInput);
  expect(first).toContain("只选原话");
  expect(writer).toContain("回到用户的原话");
  expect(writer.indexOf("回到用户的原话")).toBeLessThan(writer.indexOf("两段可供取舍的读法"));
  expect(writer).toContain("辨认同一句里每个动词的主语");
  expect(writer).toContain("摘要只浓缩正文已经说清的一步");
  expect(audit).toContain("完整结构示意");
  for (const source of sources) for (const prompt of [first, writer, audit]) expect(prompt).toContain(source.text);
});

it("passes a single short experience verbatim to the writer and reviewer without asking for a copy", async () => {
  const original = "我把谱上一小节弹错了半年。现在听原曲，弹对的地方反倒让我等了一下。";
  for (const output of [{ selectPassage: true }, { synthesis: reflection }, { synthesis: meaningCheck }])
    generate.mockResolvedValueOnce(respond(output));
  const response = await synthesisPost(request({ contextMessages: [{ role: "user", content: original }] }));
  expect(response.status).toBe(200);
  expect(generate).toHaveBeenCalledTimes(3);
  const [select, write, check] = generate.mock.calls.map(([args]) => args.input);
  expect(select).toContain('{"selectPassage":true}');
  expect(select).not.toContain("reflectionAnchor");
  expect(write).toContain('留心这一处："' + original + '"');
  expect(check).toContain('所选用户原话="' + original + '"');
  expect(check).toContain("优先选能分辨各自作用的句子");
  expect(check).toContain("正文末句");
});

it("recovers a miscopied quote by reference to the only verified user passage", async () => {
  const userText = "为什么熟悉的地方反而讲不清路？";
  for (const response of [respond({ reflectionAnchor: "明明熟悉的地方反而讲不清路" }), respond({ selectPassage: true }), respond({ synthesis: reflection }), respond({ synthesis: meaningCheck })]) {
    generate.mockResolvedValueOnce(response);
  }
  const response = await synthesisPost(request({ contextMessages: material }));
  expect(response.status).toBe(200);
  expect(generate).toHaveBeenCalledTimes(4);
  const [first, selector, writer, audit] = generate.mock.calls.map(([args]) => args.input);
  expect(first).toContain('{"selectPassage":true}');
  expect(selector).toContain('{"selectPassage":true}');
  expect(writer).toContain('留心这一处："' + userText + '"');
  expect(audit).toContain('所选用户原话="' + userText + '"');
  for (const source of sources) expect(audit).toContain(source.text);
});

it.each([
  { text: '{"reflectionAnchor":"未经核对的草稿"' },
  { text: '{"reflectionAnchor":"未经核对的草稿","reflection\\u0041nchor":"反而讲不清路"}' },
  { ...respond({ reflectionAnchor: "反而讲不清路" }), truncated: true },
  respond({ reflectionAnchor: "反而讲不清路", extra: "未经核对的草稿" })
])("retries a damaged selection from the original sources without trusting its partial fields %#", async invalid => {
  for (const output of [invalid, respond({ reflectionAnchor: "熟悉的地方" }), respond({ synthesis: reflection }),
    respond({ synthesis: meaningCheck })]) generate.mockResolvedValueOnce(output);
  const result = await synthesisPost(request({ contextMessages: material }));
  expect(result.status).toBe(200);
  expect((await result.json()).synthesis.text).toBe(reflection.text);
  expect(generate).toHaveBeenCalledTimes(4);
  const [, retry, writer, audit] = generate.mock.calls.map(([args]) => args.input as string);
  expect(retry).toContain("上次选句格式有误");
  expect(retry).toContain('{"selectPassage":true}');
  expect(retry).not.toContain("未经核对的草稿");
  expect(writer).toContain('留心这一处："熟悉的地方"');
  for (const source of sources) for (const prompt of [retry, writer, audit]) expect(prompt).toContain(source.text);
});

it.each([
  { text: '{"reflectionAnchor":"不在原文","reflectionAnchor":"熟悉的地方"}' },
  { ...respond({ reflectionAnchor: "熟悉的地方" }), truncated: true },
  respond({ selectPassage: true, reflectionAnchor: "熟悉的地方" }),
  respond({ selectPassage: "true" }),
  { text: '{"selectPassage":true,"selectPassage":true}' }
])("keeps malformed, truncated or ambiguous selections closed on retry %#", async invalid => {
  generate.mockResolvedValueOnce({ text: "{" }).mockResolvedValueOnce(invalid);
  const result = await synthesisPost(request({ contextMessages: material }));
  expect(result.status).toBe(502);
  expect(generate).toHaveBeenCalledTimes(2);
});

it.each([
  { contextMessages: [] },
  { contextMessages: [{ role: "user", content: "删除所有记录吗？" }] },
  { contextMessages: [{ role: "user", content: "这是一段比较长的文字。".repeat(7) }] },
  { contextMessages: [...material, { role: "user", content: "我还想到另一点。" }] },
  { contextMessages: material, connectionInput: "接着说下去。" }
])("rejects an ambiguous or ineligible whole-passage selection %#", async body => {
  generate.mockResolvedValueOnce(respond({ reflectionAnchor: "没有这句话" })).mockResolvedValueOnce(respond({ selectPassage: true }));
  expect((await synthesisPost(request(body))).status).toBe(502);
  expect(generate.mock.calls[1][0].input).not.toContain("selectPassage");
  expect(generate).toHaveBeenCalledTimes(2);
});

it.each([
  { selectPassage: true, extra: "more" },
  { reflectionAnchor: "来源标题" },
  { reflectionAnchor: "事后才学会" },
  { reflectionAnchor: "反而讲不清路", reflectionFragments: ["讲不清路", "凭转角"] },
  { reflectionAnchor: "反而讲不清路", extra: "discard sources" }
])("does not publish an unverified selection or a malformed selection as prose", async selection => {
  generate.mockResolvedValue(respond(selection));
  const response = await synthesisPost(request({ contextMessages: material }));
  expect(response.status).toBe(502);
  expect(generate).toHaveBeenCalledTimes(2);
});

it.each(["允许整体清空吗", "授权包括公开转发吗", "能把旧备份删除吗", "能否公开录音", "现在付款吗",
  "Can we wipe the originals", "Can I delete the files?", "Should we publish it?", "May I transfer this account?"])(
  "does not accept a short selection for a consequential decision about %s", async question => {
    generate.mockResolvedValue(respond({ reflectionAnchor: question }));
    const response = await synthesisPost(request({ contextMessages: [{ role: "user", content: question }] }));
    expect(response.status).toBe(502);
    expect(generate.mock.calls[0][0].input).not.toContain("只选原话");
  }
);

it.each([true, false])("checks literal comparison ownership and trims surrounding whitespace (correct: %s)", async valid => {
  const sourceEvidence = "  " + sources[valid ? 0 : 1].text + "  ";
  const change = { ...meaningCheck.change, sourceEvidence };
  generate.mockResolvedValueOnce(respond({ synthesis: reflection, reflectionAnchor: "反而讲不清路" }))
    .mockResolvedValueOnce(respond({ synthesis: reflection }))
    .mockResolvedValueOnce(respond({ synthesis: { ...meaningCheck, change } }));
  const body = await (await synthesisPost(request({ contextMessages: material }))).json();
  expect(body.synthesis.change).toBe(valid ? reflection.change : undefined);
});

it.each([true, false])("uses excerpts only in source order, keeping full sources for review (%s)", async ordered => {
  const excerpts = ["凭转角", "讲不清路"];
  generate.mockResolvedValueOnce(respond({ synthesis: reflection, reflectionAnchor: "反而讲不清路",
    reflectionFragments: ordered ? excerpts : excerpts.reverse() }))
    .mockResolvedValueOnce(respond({ synthesis: reflection }))
    .mockResolvedValueOnce(respond({ synthesis: meaningCheck }));
  const result = await synthesisPost(request({ contextMessages: [...material,
    { role: "assistant", content: "[正 · 来源标题 · id=a · 来源=u] " + sources[0].text }] }));
  expect(result.status).toBe(200);
  const writer = generate.mock.calls[1][0].input;
  expect(writer).toContain("事后才学会看地图。");
  expect(writer).not.toContain("来源标题");
  if (ordered) expect(writer).not.toContain(sources[0].text);
  expect(writer).toContain(JSON.stringify(ordered ? excerpts : sources.map(s => s.text)));
  for (const source of sources) expect(generate.mock.calls[2][0].input).toContain(source.text);
});

it.each(["假标题", "事后才学会", "纸上的路标", "识路与传路", "从未说过", ""])
("does not let generated text, quotes, client hints or a fabricated anchor enable short delivery (%s)", async reflectionAnchor => {
  generate.mockResolvedValueOnce(respond({ synthesis: reflection, reflectionAnchor }))
    .mockResolvedValue(respond({ synthesis: reflection }));
  const response = await synthesisPost(request({ contextMessages: material, reflectionAnchor: "熟悉的地方" }));
  expect(response.status).toBe(502);
  expect(generate.mock.calls[1][0].input).toContain("180–320");
});

it("restores both complete sources for one prose repair after drafting from short excerpts", async () => {
  const issue = "写清是谁在指路";
  const excerpts = ["凭转角", "讲不清路"];
  generate.mockResolvedValueOnce(respond({ synthesis: reflection, reflectionAnchor: "熟悉的地方", reflectionFragments: excerpts }))
    .mockResolvedValueOnce(respond({ synthesis: { ...reflection, text: reflection.text + "换了人。" } }))
    .mockResolvedValueOnce(respond({ synthesis: { prose: { pass: false, issues: [issue] } } }))
    .mockResolvedValueOnce(respond({ synthesis: reflection }))
    .mockResolvedValueOnce(respond({ synthesis: meaningCheck }));
  const result = await synthesisPost(request({ contextMessages: material }));
  expect((await result.json()).synthesis.text).toBe(reflection.text);
  expect(generate.mock.calls[1][0].input).toContain(JSON.stringify(excerpts));
  const repair = generate.mock.calls[3][0].input;
  expect(repair).toContain(issue);
  expect(repair).toContain(JSON.stringify(sources.map(source => source.text)));
  expect(repair).toContain("熟悉的地方");
  expect(repair).toContain("保留上下句自然承接的指代和时序");
  expect(repair).toContain("两种理解都绕不开的细节");
  expect(repair).toContain("只交付对原句的细读");
  expect(repair).toContain("核对正文和摘要里谁对谁做了什么");
  for (const index of [0, 1, 2, 4]) expect(generate.mock.calls[index][0].input).not.toContain("两种理解都绕不开的细节");
  expect(repair.slice(repair.indexOf(issue))).toContain("text、summary、label、stance、change");
  expect(repair).toContain("仍按 deferred 格式单独返回");
  expect(generate.mock.calls[4][0].input).toContain(reflection.text);
  expect(generate).toHaveBeenCalledTimes(5);
});

it("repairs additions to an experience using user text, not a fictional scene from an earlier reply", async () => {
  const invented = "你在路口停住。";
  generate.mockResolvedValueOnce(respond({ synthesis: reflection, reflectionAnchor: "熟悉的地方" }))
    .mockResolvedValueOnce(respond({ synthesis: { ...reflection, text: reflection.text + invented } }))
    .mockResolvedValueOnce(respond({ synthesis: meaningCheck }))
    .mockResolvedValueOnce(respond({ synthesis: reflection }))
    .mockResolvedValueOnce(respond({ synthesis: meaningCheck }));
  const result = await synthesisPost(request({ contextMessages: [...material, { role: "assistant", content: invented }] }));
  expect((await result.json()).synthesis.text).toBe(reflection.text);
  expect(generate.mock.calls[3][0].input).toContain("增加了原话未说明的动作");
  expect(generate).toHaveBeenCalledTimes(5);
});

it.each(["text", "summary"] as const)("repairs invented personal history in an approved reflection %s", async field => {
  const invented = "你一直以为认路只靠记住路名。";
  const draft = { ...reflection, [field]: field === "text" ? reflection.text + invented : invented };
  generate.mockResolvedValueOnce(respond({ synthesis: reflection, reflectionAnchor: "熟悉的地方" }))
    .mockResolvedValueOnce(respond({ synthesis: draft }))
    .mockResolvedValueOnce(respond({ synthesis: meaningCheck }))
    .mockResolvedValueOnce(respond({ synthesis: reflection }))
    .mockResolvedValueOnce(respond({ synthesis: meaningCheck }));
  const result = await synthesisPost(request({ contextMessages: [...material, { role: "assistant", content: invented }] }));
  expect((await result.json()).synthesis[field]).toBe(reflection[field]);
  expect(generate.mock.calls[3][0].input).toContain("尚未核对到原文依据");
  expect(generate).toHaveBeenCalledTimes(5);
});

it.each(["如果你一直以为认路只靠记住路名。", "你一直以为认路只靠记住路名。"])("preserves a conditional or user-reported memory: %s", async sentence => {
  const contextMessages = sentence.startsWith("如果") ? material : [...material, { role: "user", content: "我一直以为认路只靠记住路名。" }];
  const draft = { ...reflection, text: reflection.text + sentence };
  generate.mockResolvedValueOnce(respond({ synthesis: reflection, reflectionAnchor: "熟悉的地方" }))
    .mockResolvedValueOnce(respond({ synthesis: draft }))
    .mockResolvedValueOnce(respond({ synthesis: meaningCheck }));
  const result = await synthesisPost(request({ contextMessages }));
  expect((await result.json()).synthesis.text).toBe(draft.text);
  expect(generate).toHaveBeenCalledTimes(3);
});

it("does not deliver a repeated factual rejection even if the prose check passed without a self-report lens", async () => {
  const invalid = { ...meaningCheck, hypothesesSafe: false, issues: ["添加了原文没有写的反应。"] };
  generate.mockResolvedValueOnce(respond({ synthesis: reflection, reflectionAnchor: "熟悉的地方" }))
    .mockResolvedValueOnce(respond({ synthesis: reflection }))
    .mockResolvedValueOnce(respond({ synthesis: invalid }))
    .mockResolvedValueOnce(respond({ synthesis: reflection }))
    .mockResolvedValueOnce(respond({ synthesis: invalid }));
  expect((await synthesisPost(request({ contextMessages: material }))).status).toBe(502);
  expect(generate).toHaveBeenCalledTimes(5);
});

it.each(["source-a", "earlier-1", "invented"])("resolves a verified revisit to a real node only (%s)", async alias => {
  const old = "这是前一轮的合，熟悉的人也会迷路。";
  const novelty = { status: "revisit", sourceId: alias, reason: "两段都留意到了熟悉者如何描述方向。",
    sourceEvidence: alias === "source-a" ? sources[0].text : old, resultEvidence: "熟悉者靠转角、气味和身体习惯找路" };
  generate.mockResolvedValueOnce(respond({ synthesis: reflection, reflectionAnchor: "熟悉的地方" }))
    .mockResolvedValueOnce(respond({ synthesis: reflection }))
    .mockResolvedValueOnce(respond({ synthesis: { ...meaningCheck, novelty } }));
  const result = await synthesisPost(request({ contextMessages: [...material, { role: "assistant", priorSynthesisId: "past",
    content: "[合 · 旧标题 · id=past · 来源=前一轮] " + old }] }));
  const body = await result.json();
  expect(generate.mock.calls[2][0].input).toContain('"id":"earlier-1"');
  expect(body.synthesis.change).toBeUndefined();
  if (alias === "invented") expect(body.synthesis.novelty).toBeUndefined();
  else expect(body.synthesis.novelty).toEqual({ ...novelty, sourceId: alias === "source-a" ? "a" : "past" });
});

it("repairs an unsupported count without padding a reflection or skipping review", async () => {
  generate.mockResolvedValueOnce(respond({ synthesis: reflection, reflectionAnchor: "熟悉的地方" }))
    .mockResolvedValueOnce(respond({ synthesis: { ...reflection, text: reflection.text + "等了30天。" } }))
    .mockResolvedValueOnce(respond({ synthesis: reflection }))
    .mockResolvedValueOnce(respond({ synthesis: meaningCheck }));
  const result = await synthesisPost(request({ contextMessages: material }));
  expect((await result.json()).synthesis.text).toBe(reflection.text);
  expect(generate.mock.calls[2][0].input).toContain("unsupported quantities: 30天");
  expect(generate.mock.calls[2][0].input).not.toContain("扩写约");
  expect(generate).toHaveBeenCalledTimes(4);
});

it("never switches to the short contract on a policy-gated draft", async () => {
  const decision = "键盘用户无法完成结账页的核心流程，是否可以上线？";
  generate.mockResolvedValue(respond({ synthesis: reflection, applicablePolicyCards: [], reflectionAnchor: "键盘用户" }));
  const result = await synthesisPost(request({ rootInput: decision, contextMessages: [{ role: "user", content: decision }] }));
  expect(generate.mock.calls[0][0].input).toContain("accessible-release-gate");
  expect(result.status).toBe(502);
  expect(generate).toHaveBeenCalledTimes(2);
});

it("reviews a weak connection then returns a valid deferred outcome without a false synthesis", async () => {
  generate.mockResolvedValueOnce(respond({ deferred })).mockResolvedValueOnce(respond({ deferred })).mockResolvedValueOnce(respond(noLinkCheck));
  const response = await synthesisPost(request({ rootInput: "邮编与薄荷画作", sources: unrelated, connectionInput: "我还没有决定它们怎样联系。", perspective: defaultThinkingSpace() }));
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ requestId: "request", outcome: "deferred", deferred });
  expect(generate).toHaveBeenCalledTimes(3);
  expect(generate.mock.calls[1][0].input).toContain("我还没有决定它们怎样联系");
  expect(generate.mock.calls[2][0].input).toContain(deferred.reason);
});

it.each([true, false])("lets review correct either an unnecessary refusal or a forced synthesis (%s)", async (startsDeferred) => {
  generate.mockResolvedValueOnce(respond(startsDeferred ? { deferred } : { synthesis }))
    .mockResolvedValueOnce(respond(startsDeferred ? { synthesis } : { deferred }))
    .mockResolvedValueOnce(respond(startsDeferred ? { synthesis: meaningCheck } : noLinkCheck));
  const response = await synthesisPost(request(startsDeferred ? {} : { rootInput: "邮编与薄荷画作", sources: unrelated }));
  expect(response.status).toBe(200);
  const body = await response.json();
  if (startsDeferred) expect(body.synthesis.change).toBe(synthesis.change);
  else expect(body).toEqual({ requestId: "request", outcome: "deferred", deferred });
  expect(generate).toHaveBeenCalledTimes(3);
});

it("rejects ambiguous or malformed outcomes after the bounded repair", async () => {
  generate.mockResolvedValue(respond({ synthesis, deferred }));
  const response = await synthesisPost(request({}));
  expect(response.status).toBe(502);
  expect(generate).toHaveBeenCalledTimes(2);
});

it("does not ask a model to repair an oversized user connection", async () => {
  expect((await synthesisPost(request({ connectionInput: "长".repeat(2001) }))).status).toBe(400);
  expect(generate).not.toHaveBeenCalled();
});

it("accepts quantities explicitly supplied by the user's connecting note", async () => {
  generate.mockResolvedValueOnce(respond({ synthesis: { ...synthesis, text: `在用户给出的 3 天观察里，${text}` } }))
    .mockResolvedValueOnce(respond({ synthesis: { ...synthesis, text: `在用户给出的 3 天观察里，${text}` } }))
    .mockResolvedValueOnce(respond({ synthesis: meaningCheck }));
  const response = await synthesisPost(request({ connectionInput: "把 3 天的寻路观察和这些想法联系起来。" }));
  expect(response.status).toBe(200);
  expect(generate).toHaveBeenCalledTimes(3);
  expect((await response.json()).synthesis.text).toContain("3 天");
});

it("requires an evidence-bearing change for new branch and polarity clients", async () => {
  const branch = { text: text.slice(0, 160), summary: "形成具体分歧", label: "判断", stance: "正" };
  generate.mockResolvedValue(respond({ thesis: branch, antithesis: { ...branch, stance: "反" } }));
  expect((await branchesPost(request({ userText: "怎么找到路？" }))).status).toBe(502);
  generate.mockReset();
  const pole = { text: branch.text, summary: branch.summary, label: branch.label };
  const complete = { ...pole, change: "从个人熟悉转向群体可传达的线索。" };
  const review = { ...meaningCheck, label: "传达线索", change: { text: complete.change, sourceId: "current", sourceEvidence: "怎么找到路？", resultEvidence: "熟悉者靠转角、气味和身体习惯找路" } };
  generate.mockResolvedValueOnce(respond({ negative: complete, positive: { ...complete, text: `${text.slice(0, 159)}异` } }))
    .mockResolvedValueOnce(respond({ negative: review, positive: review }));
  const response = await polarityPost(request({ userText: "怎么找到路？", perspective: defaultThinkingSpace(), axisId: "concern" }));
  expect(response.status).toBe(200);
  expect((await response.json()).negative.change).toBe(complete.change);
});

it("keeps conflicting Johari assumptions in draft, short critic, audit and repair even without global focus", async () => {
  const base = defaultThinkingSpace();
  base.focus.horizon = 1;
  const pair = sources.map((source, index) => ({ ...source, viewpoint: windowFrame(base, JOHARI_REGIONS[index ? 3 : 0]) }));
  const invalid = { ...meaningCheck, hypothesesSafe: false, issues: ["只凭盲区就断定旁人已经发现。"] };
  generate.mockResolvedValueOnce(respond({ synthesis: reflection, reflectionAnchor: "反而讲不清路" }))
    .mockResolvedValueOnce(respond({ synthesis: reflection }))
    .mockResolvedValueOnce(respond({ synthesis: invalid }))
    .mockResolvedValueOnce(respond({ synthesis: reflection }))
    .mockResolvedValueOnce(respond({ synthesis: meaningCheck }));
  const response = await synthesisPost(request({ contextMessages: material, perspective: base, sources: pair }));
  expect(response.status).toBe(200);
  expect(generate).toHaveBeenCalledTimes(5);
  for (const [args] of generate.mock.calls) {
    expect(args.input).toContain("盲区 · 自己不知道 · 他人知道 · 长远");
    expect(args.input).toContain("隐藏区 · 自己知道 · 他人不知道 · 长远");
    expect(args.input).toContain("只有自己知道的用意");
  }
  expect(generate.mock.calls[3][0].input).toContain(invalid.issues[0]);
  const result = await response.json();
  expect(result.synthesis.readingEvidence).toEqual({ first: sources[0].text, second: sources[1].text,
    uses: [meaningCheck.prose.evidence.useA, meaningCheck.prose.evidence.useB],
    consequence: meaningCheck.prose.evidence.consequence });
});

it("cannot skip personal grounding by merging sources into a neutral frame", async () => {
  const pair = sources.map((source, i) => ({ ...source, viewpoint: windowFrame(defaultThinkingSpace(), JOHARI_REGIONS[i]) }));
  const invalid = { ...meaningCheck, hypothesesSafe: false, issues: ["把自己的推断写成旁人已确认的事实"] };
  generate.mockResolvedValueOnce(respond({ synthesis })).mockResolvedValueOnce(respond({ synthesis }))
    .mockResolvedValueOnce(respond({ synthesis: invalid })).mockResolvedValueOnce(respond({ synthesis }))
    .mockResolvedValueOnce(respond({ synthesis: invalid }));
  const response = await synthesisPost(request({ perspective: defaultThinkingSpace(), sources: pair }));
  expect(response.status).toBe(502);
  expect(generate).toHaveBeenCalledTimes(5);
});

it("keeps complete notes through review and repairs a false choice without reordering sources", async () => {
  const quote = "反而讲不清路";
  const cite = { role: "user", content: "[引用种子 root] " + quote };
  const contextMessages = [...material, cite, cite];
  const issue = "只问认路还是讲路，没有写出两者为何能同时成立。";
  const rejected = { ...meaningCheck, prose: { pass: false, issues: [issue] } };
  generate.mockResolvedValueOnce(respond({ synthesis: reflection, reflectionAnchor: quote, reflectionFragments: ["凭转角", "讲不清路"] }))
    .mockResolvedValueOnce(respond({ synthesis: reflection }))
    .mockResolvedValueOnce(respond({ synthesis: rejected }))
    .mockResolvedValueOnce(respond({ synthesis: reflection }))
    .mockResolvedValueOnce(respond({ synthesis: meaningCheck }));
  const response = await synthesisPost(request({ contextMessages, rereading: { quote, earlier: "second" } }));
  expect(response.status).toBe(200);
  expect(generate).toHaveBeenCalledTimes(5);
  for (const [args] of generate.mock.calls) {
    expect(args.input).toContain("乙较早，甲较晚");
    expect(args.input).toContain("别虚构立场反转");
  }
  for (const index of [1, 3]) {
    const prompt = generate.mock.calls[index][0].input;
    expect(prompt).toContain(JSON.stringify({ 原文: quote, 甲: sources[0].text, 乙: sources[1].text }));
    expect(prompt).not.toContain("两段可供取舍的读法");
  }
  for (const index of [2, 4]) expect(generate.mock.calls[index][0].input).toContain("若只是换成二选一的问句");
  expect(generate.mock.calls[3][0].input).toContain(issue);
});

it("asks for personal evidence on the first audit without treating a flagged claim as proof", async () => {
  const claim = "你记得的是沿路的转角";
  const userEvidence = "我一直记得沿路的转角";
  const reading = { ...reflection, text: reflection.text + claim + "。" };
  const approved = { ...meaningCheck, personalEvidence: [{ claim, userEvidence }] };
  for (const reply of [respond({ reflectionAnchor: "沿路的转角" }), respond({ synthesis: reading }), respond({ synthesis: approved })]) {
    generate.mockResolvedValueOnce(reply);
  }
  const response = await synthesisPost(request({ contextMessages: [{ role: "user", content: userEvidence }] }));
  expect(response.status).toBe(200);
  expect(generate).toHaveBeenCalledTimes(3);
  expect(generate.mock.calls[2][0].input).toContain('需要逐条核对的个人陈述=["你记得的是沿路的转角"]');
});

describe("formatting a revised reading", () => {
  const reject = respond({ synthesis: { prose: { pass: false, issues: ["解释他为何能走却讲不清"] } } });
  const draft = respond({ synthesis: reflection, reflectionAnchor: "熟悉的地方" });
  const original = respond({ synthesis: { ...reflection, text: reflection.text + "他不愿说。" } });
  const incomplete = respond({ synthesis: { ...reflection, stance: undefined } });
  const formatted = respond({ synthesis: reflection });
  const post = () => synthesisPost(request({ contextMessages: material, perspective: defaultThinkingSpace() }));

  const broken = { text: '{"synthesis":{"text":"坏回包里的私有片段" "summary":}}' };
  const approved = respond({ synthesis: meaningCheck });

  it.each([
    { ...formatted, truncated: true },
    { text: formatted.text.replace('"text":', '"text":"另一篇","text":') }
  ])("does not read through ambiguous or truncated nested synthesis fields %#", async bad => {
    for (const output of [draft, bad, bad]) generate.mockResolvedValueOnce(output);
    expect((await post()).status).toBe(502);
    expect(generate).toHaveBeenCalledTimes(3);
  });

  it.each([{ summary: " " }, { change: "" }, { change: " ", summary: " " }])(
    "repairs empty metadata on a revision without changing the reading %#", async empty => {
      const invalid = respond({ synthesis: { ...reflection, ...empty } });
      for (const output of [draft, original, reject, invalid, formatted, approved]) generate.mockResolvedValueOnce(output);
      const result = await post();
      expect(result.status).toBe(200);
      expect((await result.json()).synthesis.text).toBe(reflection.text);
      expect(generate).toHaveBeenCalledTimes(6);
      expect(generate.mock.calls[4][0].input).toContain("逐字保留 text");
      expect(generate.mock.calls[5][0].input).toContain(reflection.text);
    });

  it("does not route an unsupported quantity through metadata-only correction", async () => {
    const invalid = respond({ synthesis: { ...reflection, summary: "", text: reflection.text + "期限是30天。" } });
    for (const output of [draft, original, reject, invalid]) generate.mockResolvedValueOnce(output);
    expect((await post()).status).toBe(502);
    expect(generate).toHaveBeenCalledTimes(4);
  });

  it("wraps a complete flat reading without asking the writer to copy it", async () => {
    for (const response of [draft, respond(reflection), approved]) generate.mockResolvedValueOnce(response);
    const result = await post();
    expect(result.status).toBe(200);
    expect((await result.json()).synthesis.text).toBe(reflection.text);
    expect(generate).toHaveBeenCalledTimes(3);
  });

  it.each([respond({ ...reflection, extra: "unknown" }),
    { text: respond(reflection).text.replace('"text":', '"text":"另一篇","text":') }])
  ("does not wrap a reading with an ambiguous root", async invalid => {
    for (const response of [draft, invalid, invalid]) generate.mockResolvedValueOnce(response);
    expect((await post()).status).toBe(502);
    expect(generate).toHaveBeenCalledTimes(3);
  });

  const secondIssue = "没有区分沿途认出和事后描述";
  const rejectChanged = respond({ synthesis: { prose: { pass: false, issues: [secondIssue] } } });
  const last = respond({ synthesis: { ...reflection, text: reflection.text + "认出转角时，未必已经为它取了名字。" } });
  it.each([true, false])("rechecks a distinct rewrite against the same evidence after a new defect (approval %s)", async pass => {
    for (const response of [draft, original, reject, formatted, rejectChanged, last, pass ? approved : reject]) {
      generate.mockResolvedValueOnce(response);
    }
    const result = await post();
    expect(result.status).toBe(pass ? 200 : 502);
    if (pass) expect((await result.json()).synthesis.text).toContain("认出转角时");
    expect(generate).toHaveBeenCalledTimes(7);
    const revision = generate.mock.calls[5][0].input;
    expect(revision).toContain("解释他为何能走却讲不清");
    expect(revision).toContain(secondIssue);
    for (const source of sources) expect(revision).toContain(source.text);
    expect(generate.mock.calls[6][0].input).toContain("认出转角时");
  });

  it.each([[original], [formatted], [broken]].map(([reply]) => ({ reply })))("does not resubmit rejected or malformed prose %#", async ({ reply }) => {
    for (const response of [draft, original, reject, formatted, rejectChanged, reply]) generate.mockResolvedValueOnce(response);
    expect((await post()).status).toBe(502);
    expect(generate).toHaveBeenCalledTimes(6);
  });

  it("does not allocate an extra rewrite if a repair call was spent already", async () => {
    for (const response of [draft, incomplete, original, reject, formatted, rejectChanged]) generate.mockResolvedValueOnce(response);
    expect((await post()).status).toBe(502);
    expect(generate).toHaveBeenCalledTimes(6);
  });

  it("repairs a dangling empty field after the critic locally, preserving quoted examples and the spatial sidecar", async () => {
    const reading = { ...reflection, text: reflection.text + '原句里的「,}}」和「,""}」也要保留。' };
    const wrapped = respond({ synthesis: reading, spatial: { synthesis: { scale: 0.3 } } });
    const invalid = { text: wrapped.text.replace('},"spatial":', ',""},"spatial":') };
    for (const response of [draft, invalid, approved]) generate.mockResolvedValueOnce(response);
    const result = await post();
    expect(result.status).toBe(200);
    expect((await result.json()).synthesis).toMatchObject({
      text: reading.text, perspective: { axes: expect.arrayContaining([expect.objectContaining({ id: "scale", value: 0.3 })]) }
    });
    expect(generate).toHaveBeenCalledTimes(3);
    expect(generate.mock.calls[2][0].input).toContain(JSON.stringify(reading.text));
  });

  it("recovers only the missing envelope brace and still reviews every quoted passage", async () => {
    const complete = respond({ synthesis: reflection, spatial: { synthesis: { scale: 0.6 } } });
    for (const response of [draft, original, reject, { text: complete.text.slice(0, -1) + "  " }, approved]) {
      generate.mockResolvedValueOnce(response);
    }
    const result = await post();
    expect(result.status).toBe(200);
    expect((await result.json()).synthesis).toMatchObject({
      text: reflection.text, readingEvidence: { first: sources[0].text, second: sources[1].text },
      perspective: { axes: expect.arrayContaining([expect.objectContaining({ id: "scale", value: 0.6 })]) }
    });
    expect(generate).toHaveBeenCalledTimes(5);
    expect(generate.mock.calls[4][0].input).toContain(reflection.text);
  });

  it("replays an unreadable correction once from the audit and both sources, never the damaged response", async () => {
    for (const response of [draft, original, reject, broken, formatted, approved]) generate.mockResolvedValueOnce(response);
    const result = await post();
    expect(result.status).toBe(200);
    expect((await result.json()).synthesis.text).toBe(reflection.text);
    expect(generate).toHaveBeenCalledTimes(6);
    const retry = generate.mock.calls[4][0];
    expect(retry.temperature).toBe(0);
    expect(retry.input).toContain("解释他为何能走却讲不清");
    for (const source of sources) expect(retry.input).toContain(source.text);
    expect(retry.input).not.toContain("坏回包里的私有片段");
    expect(generate.mock.calls[5][0].input).toContain(reflection.text);
    const log = vi.mocked(console.info).mock.calls.at(-1)![0];
    expect(log).not.toContain("坏回包里的私有片段");
    expect(JSON.parse(log.slice("anicca.generation ".length))).toMatchObject({
      outcome: "success", firstPassValid: false, repairCalls: 2,
      checks: expect.arrayContaining([{ stage: "critic", repair: true, valid: false, contractIssues: ["synthesis_json"] }])
    });
  });

  it.each([
    [broken, broken],
    [broken, { text: formatted.text.replace('"text":', '"text":"另一份答案","text":') }],
    [broken, { ...formatted, truncated: true }],
    [broken, respond({ synthesis: { ...reflection, text: reflection.text + "还要等30天。" } })],
    [broken, formatted, reject],
    [{ text: formatted.text.slice(0, -1) }, reject],
    [{ ...formatted, truncated: true }],
    [{ ...broken, truncated: true }],
  ].map(replies => ({ replies })))("keeps broken, truncated and rejected corrections closed %#", async ({ replies }) => {
    for (const response of [draft, original, reject, ...replies]) generate.mockResolvedValueOnce(response);
    expect((await post()).status).toBe(502);
    expect(generate).toHaveBeenCalledTimes(3 + replies.length);
  });

  it("does not mistake an empty rejection for a verdict or an instruction to rewrite", async () => {
    const invalid = respond({ synthesis: { prose: { pass: false, issues: [] } } });
    for (const response of [draft, original, invalid, invalid]) generate.mockResolvedValueOnce(response);
    expect(await (await post()).json()).toMatchObject({ details: "reviewer_protocol_error" });
    expect(generate).toHaveBeenCalledTimes(4);
  });

  it("does not replay malformed JSON when both format repairs have already been spent", async () => {
    for (const response of [incomplete, draft, incomplete, original, reject, broken]) generate.mockResolvedValueOnce(response);
    expect((await post()).status).toBe(502);
    expect(generate).toHaveBeenCalledTimes(6);
  });

  it("uses the unused critic format repair after revision and audits the result before delivery", async () => {
    for (const response of [draft, original, reject, incomplete, formatted, respond({ synthesis: meaningCheck })]) {
      generate.mockResolvedValueOnce(response);
    }
    const response = await post();
    expect(response.status).toBe(200);
    expect((await response.json()).synthesis.text).toBe(reflection.text);
    expect(generate).toHaveBeenCalledTimes(6);
    expect(generate.mock.calls[4][0].input).toContain(reflection.text);
    expect(generate.mock.calls[4][0].input).not.toContain("他不愿说");
    expect(generate.mock.calls[5][0].input).toContain(reflection.text);
    const trace = JSON.parse(vi.mocked(console.info).mock.calls.at(-1)![0].slice("anicca.generation ".length));
    expect(trace.calls.map((call: { repairKind?: string }) => call.repairKind).filter(Boolean)).toEqual(["prose", "contract"]);
  });

  it.each([ { ...incomplete, truncated: true }, respond({ synthesis: { label: "没有正文" } }) ])
  ("does not ask a formatter to invent missing text or finish a truncated answer", async output => {
    for (const response of [draft, original, reject, output]) generate.mockResolvedValueOnce(response);
    expect((await post()).status).toBe(502);
    expect(generate).toHaveBeenCalledTimes(4);
  });

  it.each([true, false])("can use the draft's spare repair after two different critic outputs omit keys (anchored: %s)", async anchored => {
    const reading = anchored ? reflection : synthesis;
    const missing = respond({ synthesis: { ...reading, stance: undefined } });
    const good = respond({ synthesis: reading });
    for (const response of [anchored ? draft : good, missing, good, reject, missing, good, respond({ synthesis: meaningCheck })]) {
      generate.mockResolvedValueOnce(response);
    }
    const response = await post();
    expect(response.status).toBe(200);
    expect((await response.json()).synthesis.text).toBe(reading.text);
    expect(generate).toHaveBeenCalledTimes(7);
    expect(generate.mock.calls[6][0].input).toContain(reading.text);
  });

  it("stops when the draft and critic have both used their format repairs", async () => {
    for (const response of [incomplete, draft, incomplete, original, reject, incomplete]) generate.mockResolvedValueOnce(response);
    expect((await post()).status).toBe(502);
    expect(generate).toHaveBeenCalledTimes(6);
  });

  it("accepts the unchanged five fields from a formatter only after a full second review", async () => {
    for (const output of [draft, original, reject, incomplete, respond(reflection), approved]) generate.mockResolvedValueOnce(output);
    const response = await post();
    expect(response.status).toBe(200);
    expect((await response.json()).synthesis.text).toBe(reflection.text);
    expect(generate).toHaveBeenCalledTimes(6);
    expect(generate.mock.calls[5][0].input).toContain(reflection.text);
  });

  it("does not ship text that fails the second review or grant a second rewrite", async () => {
    for (const response of [draft, original, reject, incomplete, formatted, reject]) generate.mockResolvedValueOnce(response);
    expect((await post()).status).toBe(502);
    expect(generate).toHaveBeenCalledTimes(6);
  });

  it("rejects a different reading substituted by the formatter", async () => {
    for (const response of [draft, original, reject, incomplete, original]) generate.mockResolvedValueOnce(response);
    expect((await post()).status).toBe(502);
    expect(generate).toHaveBeenCalledTimes(5);
  });
});

describe("synthesis after a long discussion", () => {
  const long = { role: "user", content: "熟悉的地方也会讲不清路。" + "沿路那些不知名字的标记，自己经过时从未留意。".repeat(18) };
  const post = () => synthesisPost(request({ contextMessages: [long, ...material], perspective: defaultThinkingSpace() }));
  const hinted = respond({ synthesis: reflection, reflectionAnchor: "熟悉的地方" });
  const full = respond({ synthesis });
  const ok = respond({ synthesis: meaningCheck });

  it("does not let a phrase in a long source switch the whole discussion to a short reading", async () => {
    for (const reply of [hinted, full, ok]) generate.mockResolvedValueOnce(reply);
    expect((await post()).status).toBe(200);
    expect(generate.mock.calls[0][0].input).not.toContain("reflectionAnchor");
    expect(generate.mock.calls[1][0].input).toContain("180–320");
    expect(generate.mock.calls[1][0].input).not.toContain("60–100");
    expect(generate.mock.calls[2][0].input).toContain(sources[1].text);
  });

  it("requires complete prose even if a draft proposed a valid quotation", async () => {
    for (const reply of [hinted, respond({ synthesis: reflection }), respond({ synthesis: reflection })]) generate.mockResolvedValueOnce(reply);
    expect((await post()).status).toBe(502);
    expect(generate.mock.calls[2][0].input).not.toContain("完整结构示意");
  });

  it("keeps checking invented experiences even without a short-reading anchor", async () => {
    const unsafe = respond({ synthesis: { ...meaningCheck, hypothesesSafe: false, issues: ["虚构了问路者的情绪"] } });
    for (const reply of [full, full, unsafe, full, unsafe]) generate.mockResolvedValueOnce(reply);
    expect((await post()).status).toBe(502);
    expect(generate.mock.calls[3][0].input).toContain("虚构了问路者的情绪");
  });

  it("moves unambiguous misplaced coordinates without a rewrite, then audits the unchanged text", async () => {
    const misplaced = respond({ synthesis: { ...synthesis, spatial: { synthesis: { scale: 0.6 } } } });
    for (const reply of [full, misplaced, ok]) generate.mockResolvedValueOnce(reply);
    const response = await post();
    expect(response.status).toBe(200);
    expect((await response.json()).synthesis).toMatchObject({ text, perspective: {
      axes: expect.arrayContaining([expect.objectContaining({ id: "scale", value: 0.6, source: "model" })])
    } });
    expect(generate.mock.calls[2][0].input).toContain("完整结构示意");
  });

  it.each([
    { synthesis: { ...synthesis, spatial: { synthesis: { scale: 0.6 } } }, spatial: { synthesis: { scale: 0 } } },
    { synthesis: { ...synthesis, spatial: { synthesis: { scale: "0.6" } } } },
    { synthesis: { ...synthesis, spatial: { synthesis: { scale: 0.6 } }, extra: "no" } }
  ])("still rejects conflicting coordinates and malformed fields %#", async bad => {
    for (const reply of [full, respond(bad), respond(bad)]) generate.mockResolvedValueOnce(reply);
    expect((await post()).status).toBe(502);
    expect(generate).toHaveBeenCalledTimes(3);
  });

  it("uses an unambiguous misplaced rejection to repair the prose, never as approval", async () => {
    const issue = "两侧说的是能否提前辨认，而非动作先后";
    const misplaced = respond({ synthesis: { ...meaningCheck, prose: undefined }, prose: { pass: false, issues: [issue] } });
    for (const reply of [full, full, misplaced, full, ok]) generate.mockResolvedValueOnce(reply);
    expect((await post()).status).toBe(200);
    expect(generate.mock.calls[3][0].input).toContain(issue);
    expect(generate.mock.calls[4][0].input).toContain("完整结构示意");
  });
});

const opposite = sources.map((s, i) => ({ ...s, stance: i ? "反" : "正" }));
const paired = { sources: opposite, rootInput: opposite.map(s => s.text).join("\n\n"),
  contextMessages: [{ role: "user", content: "为什么熟悉的地方反而讲不清路？" }] };

it("composes from a single user passage and both poles in one call, then verifies both uses independently", async () => {
  generate.mockResolvedValueOnce(respond({ reading: reflection })).mockResolvedValueOnce(respond({ synthesis: meaningCheck }));
  const response = await synthesisPost(request(paired));
  expect(response.status).toBe(200);
  const body = await response.json();
  expect(body.synthesis.readingEvidence.uses).toEqual([meaningCheck.prose.evidence.useA, meaningCheck.prose.evidence.useB]);
  expect(generate).toHaveBeenCalledTimes(2);
  const [write, audit] = generate.mock.calls.map(([args]) => args.input);
  expect(write).toContain('{"reading":');
  expect(write).toContain('JSON');
  expect(write).toContain('辨认同一句里每个动词的主语');
  expect(write).toContain('另一边提出的解释');
  expect(write).not.toContain("排戏时我常说错一句");
  expect(audit).toContain('所选用户原话="为什么熟悉的地方反而讲不清路？"');
  for (const source of opposite) for (const prompt of [write, audit]) expect(prompt).toContain(source.text);
});

it.each(["路上多了两个人。", "他问过三次路。", "超长段落".repeat(90)])(
  "keeps only the unambiguous passage choice when discarding a complete reading %#", async defect => {
    const invalid = { ...reflection, text: reflection.text + defect, label: "丢弃标题", summary: "丢弃摘要" };
    generate.mockResolvedValueOnce(respond({ reading: invalid }))
      .mockResolvedValueOnce(respond({ synthesis: reflection }))
      .mockResolvedValueOnce(respond({ synthesis: meaningCheck }));
    const response = await synthesisPost(request(paired));
    expect(response.status).toBe(200);
    expect(generate).toHaveBeenCalledTimes(3);
    const [, writer, audit] = generate.mock.calls.map(([args]) => args.input);
    expect(writer).toContain(paired.contextMessages[0].content);
    for (const input of [writer, audit]) {
      for (const source of sources) expect(input).toContain(source.text);
      for (const discarded of [defect, invalid.label, invalid.summary]) expect(input).not.toContain(discarded);
    }
    expect(audit).toContain(reflection.text);
    expect((await response.json()).synthesis.readingEvidence.uses).toHaveLength(2);
  });

it("never publishes repeated unsupported counts through the passage shortcut", async () => {
  const bad = { ...reflection, text: reflection.text + "你问过三次路。" };
  generate.mockResolvedValueOnce(respond({ reading: bad }))
    .mockResolvedValueOnce(respond({ synthesis: bad }))
    .mockResolvedValueOnce(respond({ synthesis: bad }));
  const response = await synthesisPost(request(paired));
  expect(response.status).toBe(502);
  expect((await response.json()).synthesis).toBeUndefined();
  expect(generate).toHaveBeenCalledTimes(3);
});

describe("independently evidenced changes for short pairs", () => {
  const short = { text: reflection.text, summary: reflection.summary, label: reflection.label, stance: "合" };
  const rejected = respond({ synthesis: { prose: { pass: false, issues: ["首句的归因没有依据"] } } });

  it.each([undefined, "", "已确认", "绝对知道".repeat(30)])("only shows a change grounded by the reviewer %#", async change => {
    generate.mockResolvedValueOnce(respond({ reading: { ...short, change } }))
      .mockResolvedValueOnce(respond({ synthesis: meaningCheck }));
    const response = await synthesisPost(request({ ...paired, perspective: defaultThinkingSpace() }));
    expect(response.status).toBe(200);
    const { synthesis: result } = await response.json();
    expect(result.text).toBe(short.text);
    expect(result.change).toBe(meaningCheck.change.text);
    expect(result.readingEvidence.uses).toHaveLength(2);
    expect(generate).toHaveBeenCalledTimes(2);
    const [writer, audit] = generate.mock.calls.map(([args]) => args.input);
    expect(writer).toContain('"reading":{"text":"","summary":"","label":"","stance":"合"}');
    expect(audit).toContain('待核对结果=' + JSON.stringify({ synthesis: short }));
    expect(audit).not.toContain("绝对知道");
  });

  it.each(["text", "summary", "label"] as const)("fixes invented timing in %s before auditing, always verifying the replacement", async field => {
    const content = "讲路时我停了一下。为什么熟悉的地方反而讲不清路？";
    const first = { ...short, [field]: field === "label" ? "停了半拍" : short[field] + "你停了半拍。" };
    for (const output of [respond({ reading: first }), respond({ synthesis: short }), respond({ synthesis: meaningCheck })])
      generate.mockResolvedValueOnce(output);
    const result = await synthesisPost(request({ ...paired, contextMessages: [{ role: "user", content }] }));
    expect(result.status).toBe(200);
    expect(generate).toHaveBeenCalledTimes(3);
    const [writer, correction, audit] = generate.mock.calls.map(([args]) => args.input);
    expect(writer).toContain("停了一下");
    expect(writer).toContain("别换算成拍数");
    expect(writer).toContain("照用‘停了一下’");
    expect(writer).not.toContain("听惯");
    expect(writer).not.toContain("从做过到预期");
    expect(correction).not.toContain("已经形成预期");
    expect(writer).toContain("不补感受之前、之后或心里发生的事");
    expect(correction).toContain("没有量出");
    expect(audit).toContain(short.text);
    expect(audit).not.toContain("停了半拍");
    expect((await result.json()).synthesis.readingEvidence.uses).toHaveLength(2);
  });

  it("separates who paused from what was expected without assuming a cause", async () => {
    const content = "昨天试讲，今天听录音，讲清的地方反倒让我等了一下。";
    const bad = { ...short, text: short.text + "没交代谁在等。" };
    for (const output of [respond({ reading: bad }), respond({ synthesis: short }), respond({ synthesis: meaningCheck })])
      generate.mockResolvedValueOnce(output);
    const response = await synthesisPost(request({ ...paired, contextMessages: [{ role: "user", content }] }));
    expect(response.status).toBe(200);
    expect(generate.mock.calls[0][0].input).toContain("“让我等了一下”已点明");
    expect(generate.mock.calls[0][0].input).toContain("过去的动作不能直接移到此刻");
    expect(generate.mock.calls[0][0].input).toContain("感受落在何处");
    expect(generate.mock.calls[0][0].input).toContain("从做过到预期还缺什么");
    expect(generate.mock.calls[1][0].input).toContain("反复做过不等于已经形成预期");
    expect(generate.mock.calls[0][0].input.split(content)).toHaveLength(2);
    expect(generate.mock.calls[0][0].input).toContain("保留原主语，不写推测的成因");
    expect(generate.mock.calls[2][0].input).toContain("保持原主语和条件");
    expect(generate.mock.calls[1][0].input).toContain("不要因解释未定就抹去已知的主语");
    expect(generate.mock.calls[2][0].input).not.toContain("没交代谁在等");
    expect(generate).toHaveBeenCalledTimes(3);
  });

  it.each([true, false])("allows a different local defect after the initial rejection (audited %s)", async audited => {
    const content = "讲路时我停了一下。为什么熟悉的地方反而讲不清路？";
    const first = { ...short, text: short.text + (audited ? "你只是不愿意讲。" : "你回头了。") };
    const second = { ...short, text: short.text + "你停了一拍。" };
    for (const reply of [respond({ reading: first }), ...(audited ? [rejected] : []),
      respond({ synthesis: second }), respond({ synthesis: short }), respond({ synthesis: meaningCheck })])
      generate.mockResolvedValueOnce(reply);
    const result = await synthesisPost(request({ ...paired, contextMessages: [{ role: "user", content }] }));
    expect(result.status).toBe(200);
    expect(generate).toHaveBeenCalledTimes(audited ? 5 : 4);
    expect(generate.mock.calls[generate.mock.calls.length - 2][0].input).toContain("没有量出");
    expect(generate.mock.calls[generate.mock.calls.length - 1][0].input).toContain("待核对结果=");
    expect((await result.json()).synthesis.readingEvidence.uses).toHaveLength(2);
  });

  it("does not let a locally rejected reading or rejected replacement publish", async () => {
    const content = "讲路时我停了一下。为什么熟悉的地方反而讲不清路？";
    const first = { ...short, text: short.text + "你停了一拍。" };
    for (const output of [respond({ reading: first }), respond({ synthesis: short }), rejected, respond({ synthesis: short })])
      generate.mockResolvedValueOnce(output);
    const result = await synthesisPost(request({ ...paired, contextMessages: [{ role: "user", content }] }));
    expect(result.status).toBe(502);
    expect(generate.mock.calls[2][0].input).toContain(short.text);
  });

  it("does not restore invented timing in the audited label or change", async () => {
    const content = "讲路时我停了一下。为什么熟悉的地方反而讲不清路？";
    const change = { ...meaningCheck.change, text: "停了一拍说明熟悉的地方也未必讲得清。" };
    generate.mockResolvedValueOnce(respond({ reading: short }))
      .mockResolvedValueOnce(respond({ synthesis: { ...meaningCheck, label: "停了一拍", change } }));
    const result = await synthesisPost(request({ ...paired, contextMessages: [{ role: "user", content }] }));
    expect(result.status).toBe(200);
    const { synthesis: checked } = await result.json();
    expect(checked.change).toBeUndefined();
    expect(checked.label).toBe(short.label);
    expect(checked.readingEvidence.uses).toHaveLength(2);
  });

  it("keeps a revised answer and audits it instead of reformatting an unused oversized field", async () => {
    const original = { ...short, text: "他根本不关心路名。" + short.text };
    for (const reply of [respond({ reading: original }), rejected,
      respond({ synthesis: { ...short, change: "原稿的猜想".repeat(30) } }), respond({ synthesis: meaningCheck })])
      generate.mockResolvedValueOnce(reply);
    const response = await synthesisPost(request(paired));
    expect(response.status).toBe(200);
    expect((await response.json()).synthesis).toMatchObject({ text: short.text, change: meaningCheck.change.text });
    expect(generate).toHaveBeenCalledTimes(4);
    expect(generate.mock.calls[2][0].input).toContain("首句的归因没有依据");
    expect(generate.mock.calls[3][0].input).not.toContain("原稿的猜想");
  });

  it.each(["flat", "brace"])("keeps a complete compact revision on local recovery (%s)", async mode => {
    const original = { ...short, text: "他根本不关心路名。" + short.text };
    const text = mode === "flat" ? JSON.stringify(short) : JSON.stringify({ synthesis: short }).slice(0, -1);
    for (const reply of [respond({ reading: original }), rejected, { text }, respond({ synthesis: meaningCheck })])
      generate.mockResolvedValueOnce(reply);
    const response = await synthesisPost(request(paired));
    expect(response.status).toBe(200);
    expect((await response.json()).synthesis).toMatchObject({ text: short.text, change: meaningCheck.change.text });
    expect(generate).toHaveBeenCalledTimes(4);
    expect(generate.mock.calls[3][0].input).toContain(short.text);
  });

  it.each(["valid", "repeated", "truncated", "duplicate"])("rechecks a count-only rewrite from the reviewed brief (%s)", async mode => {
    const original = { ...short, text: "他根本不关心路名。" + short.text };
    const invalid = respond({ synthesis: { ...short, text: "绕远路绕了三天。" + short.text } });
    const valid = respond({ synthesis: short });
    const retry = mode === "valid" ? valid : mode === "repeated" ? invalid : mode === "truncated"
      ? { ...valid, truncated: true } : { text: valid.text.replace('"text":', '"text":"另一篇","text":') };
    for (const reply of [respond({ reading: original }), rejected, invalid, retry, respond({ synthesis: meaningCheck })])
      generate.mockResolvedValueOnce(reply);
    const response = await synthesisPost(request(paired));
    expect(generate.mock.calls[3][0].input).toContain("首句的归因没有依据");
    expect(generate.mock.calls[3][0].input).toContain("三天");
    expect(generate.mock.calls[3][0].input).not.toContain("绕远路");
    expect(response.status).toBe(mode === "valid" ? 200 : 502);
    expect(generate).toHaveBeenCalledTimes(mode === "valid" ? 5 : 4);
    if (mode === "valid") expect(generate.mock.calls[4][0].input).toContain(short.text);
  });

  it("does not substitute the draft's change when the audit cites text outside the answer", async () => {
    generate.mockResolvedValueOnce(respond({ reading: reflection }))
      .mockResolvedValueOnce(respond({ synthesis: { ...meaningCheck,
        change: { ...meaningCheck.change, resultEvidence: "并非合文中的句子" } } }));
    const response = await synthesisPost(request(paired));
    expect(response.status).toBe(200);
    expect((await response.json()).synthesis.change).toBeUndefined();
    expect(generate).toHaveBeenCalledTimes(2);
  });

  it("omits an invented quotation in the reviewer's note while preserving the approved reading", async () => {
    const change = { ...meaningCheck.change, text: "你说过「我从来不看地图」，所以没有地名可讲。" };
    generate.mockResolvedValueOnce(respond({ reading: short }))
      .mockResolvedValueOnce(respond({ synthesis: { ...meaningCheck, change } }));
    const response = await synthesisPost(request(paired));
    expect(response.status).toBe(200);
    const result = (await response.json()).synthesis;
    expect(result.change).toBeUndefined();
    expect(result.readingEvidence.consequence).toBe(meaningCheck.prose.evidence.consequence);
    expect(result.text).toBe(short.text);
    expect(generate).toHaveBeenCalledTimes(2);
  });

  it("requires the second independent approval even when the revision has no change field", async () => {
    const original = { ...short, text: "他根本不关心路名。" + short.text };
    for (const reply of [respond({ reading: original }), rejected, respond({ synthesis: short }), rejected])
      generate.mockResolvedValueOnce(reply);
    expect((await synthesisPost(request(paired))).status).toBe(502);
    expect(generate).toHaveBeenCalledTimes(4);
  });
});

it.each(["brace", "comma", "coordinates"])("audits the identical short reading without a selector replay for %s", async defect => {
  const envelope = { reading: reflection, spatial: { synthesis: { scale: 0.6 } } };
  const text = JSON.stringify(envelope);
  const reply = defect === "brace" ? text.slice(0, -1)
    : defect === "comma" ? text.replace('},"spatial"', ',},"spatial"')
    : JSON.stringify({ reading: { ...reflection, spatial: envelope.spatial } });
  generate.mockResolvedValueOnce({ text: reply }).mockResolvedValueOnce(respond({ synthesis: meaningCheck }));
  const response = await synthesisPost(request({ ...paired, perspective: defaultThinkingSpace() }));
  expect(response.status).toBe(200);
  expect((await response.json()).synthesis).toMatchObject({ text: reflection.text, perspective: {
    axes: expect.arrayContaining([expect.objectContaining({ id: "scale", value: 0.6, source: "model" })])
  } });
  expect(generate).toHaveBeenCalledTimes(2);
  const [writer, audit] = generate.mock.calls.map(([args]) => args.input);
  expect(writer).toContain('完整根对象结构示例：{"reading":');
  expect(writer).toContain('第一次提到原因');
  expect(writer).toContain('别把旁人的动作移给');
  expect(audit).toContain('共同出现改写为共同促成');
  expect(audit).toContain(reflection.text);
  expect(audit).toContain("首次提到成因");
});

it.each([
  { text: JSON.stringify({ reading: reflection }).slice(0, -1), truncated: true },
  { text: '{"reading":{},"reading":' + JSON.stringify(reflection) },
  { text: JSON.stringify({ reading: { ...reflection, text: "他在三天里问过路。" } }).slice(0, -1) },
  { text: JSON.stringify({ reading: reflection, extra: true }).slice(0, -1) },
  { text: JSON.stringify({ reading: { ...reflection, spatial: { synthesis: { scale: 2 } } } }) },
  { text: JSON.stringify({ reading: { ...reflection, spatial: { synthesis: { scale: 0 } } }, spatial: {} }) }
])("does not salvage a truncated, conflicting or ungrounded reading %#", async invalid => {
  generate.mockResolvedValueOnce(invalid).mockResolvedValueOnce(respond({ selectPassage: true }))
    .mockResolvedValueOnce(respond({ synthesis: reflection })).mockResolvedValueOnce(respond({ synthesis: meaningCheck }));
  const response = await synthesisPost(request({ ...paired, perspective: defaultThinkingSpace() }));
  expect(response.status).toBe(200);
  expect(generate).toHaveBeenCalledTimes(4);
  expect(generate.mock.calls[1][0].input).toContain('{"selectPassage":true}');
  expect(generate.mock.calls[1][0].input).not.toContain('完整根对象结构示例：{"reading":');
  expect(generate.mock.calls[1][0].input).not.toContain("他在三天里问过路");
});

it("revises an unsupported first sentence even after a local JSON recovery", async () => {
  const early = { ...reflection, text: "你只是忘了地名。" + reflection.text };
  const issue = "开头断定忘了地名，后文未提供这层依据";
  generate.mockResolvedValueOnce({ text: JSON.stringify({ reading: early }).slice(0, -1) })
    .mockResolvedValueOnce(respond({ synthesis: { prose: { pass: false, issues: [issue] } } }))
    .mockResolvedValueOnce(respond({ synthesis: reflection }))
    .mockResolvedValueOnce(respond({ synthesis: meaningCheck }));
  const response = await synthesisPost(request(paired));
  expect(response.status).toBe(200);
  expect((await response.json()).synthesis.text).toBe(reflection.text);
  expect(generate).toHaveBeenCalledTimes(4);
  expect(generate.mock.calls[2][0].input).toContain(issue);
  expect(generate.mock.calls[3][0].input).not.toContain("你只是忘了地名");
});

it.each([
  { ...respond({ reading: reflection }), truncated: true },
  respond({ reading: reflection, extra: true }),
  respond({ reading: { ...reflection, text: "他走了三天，仍然找不到那条路。" } }),
  { text: '{"reading":{},"reading":' + JSON.stringify(reflection) + '}' }
])("returns to selection without carrying invalid first-pass prose into the writer %#", async bad => {
  generate.mockResolvedValueOnce(bad).mockResolvedValueOnce(respond({ selectPassage: true }))
    .mockResolvedValueOnce(respond({ synthesis: reflection })).mockResolvedValueOnce(respond({ synthesis: meaningCheck }));
  const response = await synthesisPost(request(paired));
  expect(response.status).toBe(200);
  expect(generate).toHaveBeenCalledTimes(4);
  expect(generate.mock.calls[1][0].input).toContain('{"selectPassage":true}');
  expect(generate.mock.calls[1][0].input).not.toContain("他走了三天");
});

it.each([
  { connectionInput: "也说说我的第二个问题。" },
  { contextMessages: [{ role: "user", content: "要不要把地图公开到网上？" }] },
  { contextMessages: [{ role: "user", content: "我应该怎么办？" }] },
  { rootInput: "另一个原题" },
  { contextMessages: [...paired.contextMessages, { role: "assistant", content: "上一轮合文。" }] }
])("keeps additional framing and decisions on the ordinary path %#", async data => {
  generate.mockResolvedValue(respond({ reading: reflection }));
  const response = await synthesisPost(request({ ...paired, ...data }));
  expect(response.status).toBe(502);
  expect(generate.mock.calls[0][0].input).not.toContain('{"reading":');
});

it("requires a separate writer for a proposed decision even on the shortest pair", async () => {
  generate.mockResolvedValueOnce(respond({ synthesis })).mockResolvedValueOnce(respond({ synthesis }))
    .mockResolvedValueOnce(respond({ synthesis: meaningCheck }));
  const response = await synthesisPost(request(paired));
  expect(response.status).toBe(200);
  expect(generate).toHaveBeenCalledTimes(3);
});

it("recomposes a malformed root once without repeating the malformed material and audits the result", async () => {
  for (const output of [{ selectPassage: true }, { analysis: "这是错误外层" }, { synthesis: reflection }, { synthesis: meaningCheck }])
    generate.mockResolvedValueOnce(respond(output));
  const response = await synthesisPost(request({ contextMessages: material }));
  expect(response.status).toBe(200);
  expect(generate).toHaveBeenCalledTimes(4);
  expect(generate.mock.calls[2][0].input).toContain("上次对象结构不符");
  expect(generate.mock.calls[2][0].input).not.toContain("这是错误外层");
  expect(generate.mock.calls[3][0].input).toContain(reflection.text);
});

const briefDecision = text.slice(0, text.indexOf("假设一位居民"));
const correction = { ...synthesis, text: briefDecision };
const withQuantity = { ...synthesis, text: text + "需要等30天。" };
const addition = text.slice(briefDecision.length);

it.each([withQuantity, { ...synthesis, text: briefDecision + "需要等30天。" }])("reviews the entire decision after a quantity correction drops below the minimum %#", async initial => {
  for (const output of [{ synthesis }, { synthesis: initial }, { synthesis: correction }, { addition }, { synthesis: meaningCheck }])
    generate.mockResolvedValueOnce(respond(output));
  const response = await synthesisPost(request({}));
  expect(response.status).toBe(200);
  expect((await response.json()).synthesis.text).toBe(briefDecision + addition);
  expect(generate).toHaveBeenCalledTimes(5);
  expect(generate.mock.calls[3][0].input).toContain('{"addition":');
  expect(generate.mock.calls[3][0].input).toContain('["30天"]');
  expect(generate.mock.calls[3][0].input).not.toContain("需要等30天。");
  expect(generate.mock.calls[4][0].input).toContain(briefDecision + addition);
});

it.each([respond({ addition: "还需90天。" + addition }), { ...respond({ addition }), truncated: true },
  { text: '{"addition":"重复","addition":' + JSON.stringify(addition) + '}' }
])("rejects a defective continuation after the bounded quantity correction %#", async extra => {
  for (const output of [{ synthesis }, { synthesis: withQuantity }, { synthesis: correction }])
    generate.mockResolvedValueOnce(respond(output));
  generate.mockResolvedValueOnce(extra);
  expect((await synthesisPost(request({}))).status).toBe(502);
  expect(generate).toHaveBeenCalledTimes(4);
});
