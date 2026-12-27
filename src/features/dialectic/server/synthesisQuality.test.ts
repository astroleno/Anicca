import { analyzeSynthesisOutput, findUnsupportedSynthesisQuantities, buildSynthesisContractRepairPrompt, buildSynthesisCriticPrompt, buildSynthesisDraftPrompt, buildSynthesisExpansionPrompt, buildSynthesisFinalPrompt, buildSynthesisAuditPrompt, parseSynthesisAudit } from "./synthesisQuality";
import { OPEN_REFLECTION_PROSE_RULE } from "./meaningReview";
import { retrieveDialecticPolicyCards } from "./policyCards";

it("reports the actual length for repair without accepting an underlength synthesis", () => {
  const result = analyzeSynthesisOutput(JSON.stringify({ synthesis: { text: "过短", summary: "摘要", label: "短文", stance: "合" } }), "");
  expect(result.synthesis).toBeNull();
  expect(result.errors).toContain("synthesis.text must contain 180-320 characters; current text has 2 characters");
});

it("counts a pair of actions only when both quotes occur separately in the selected user passage", () => {
  const anchor = "台下的人还在翻剧本，我竟没能立刻回答。";
  const counted = "“翻剧本”与“没能立刻回答”这两个动作。";
  expect(findUnsupportedSynthesisQuantities(anchor, counted, anchor)).toEqual([]);
  expect(findUnsupportedSynthesisQuantities(anchor, counted, "翻剧本")).toEqual(["两个"]);
  expect(findUnsupportedSynthesisQuantities("", counted, anchor)).toEqual(["两个"]);
  expect(findUnsupportedSynthesisQuantities(anchor, counted + "再等两个小时。", anchor)).toEqual(["两个"]);
  for (const text of ["“翻剧本”与“剧本”这两个动作。", "“翻剧本”与“翻剧本”这两个动作。",
    "“翻剧本”与“走出去”这两个动作。", "完成两个动作再操作。"]) {
    expect(findUnsupportedSynthesisQuantities(anchor, text, anchor)).toEqual(["两个"]);
  }
});

it("recognizes a literal character count without licensing other quantities", () => {
  expect(findUnsupportedSynthesisQuantities("", "“发现”两个字有两个读法。")).toEqual([]);
  expect(findUnsupportedSynthesisQuantities("", "“发现”两个字，等两个月。")).toEqual(["两个"]);
  for (const text of ["“发现了”两个字", "“发现”两个字节", "“发现”这两个字段", "至少写两个字"]) {
    expect(findUnsupportedSynthesisQuantities("", text)).toEqual(["两个"]);
  }
});

it("accepts structural enumeration without exempting real quantities using the same counter", () => {
  expect(findUnsupportedSynthesisQuantities("", "两个来源揭示两个层次，也产生三条思路。这两条材料涉及两个环节与两个前提。")).toEqual([]);
  expect(findUnsupportedSynthesisQuantities("两条材料", "两条材料与两条生产线、两条日志都要保留。")).toEqual(["两条"]);
  expect(findUnsupportedSynthesisQuantities("", "两个相关的意义生成环节与两个不同的视角。")).toEqual([]);
  expect(findUnsupportedSynthesisQuantities("", "两个相关的团队负责两个不同的项目。")).toEqual(["两个"]);
  expect(findUnsupportedSynthesisQuantities("两个来源", "两个层次的计划须投入两个月、三个人，达到30%。")).toEqual(expect.arrayContaining(["两个", "三个", "30%"]));
  expect(findUnsupportedSynthesisQuantities("期限为三周", "在三周内完成，目标50%。")).toEqual(["50%"]);
  expect(findUnsupportedSynthesisQuantities("", "“慢一点”这三个字和「等等」这两个字。")).toEqual([]);
  expect(findUnsupportedSynthesisQuantities("“慢一点”这三个字", "要等三个人，至少写三个字。")).toEqual(["三个"]);
  expect(findUnsupportedSynthesisQuantities("", "“等等”这三个字。")).toEqual(["三个"]);
});

it("keeps non-decision synthesis and its contract repair free of the old five-sentence prescription", () => {
  const source = { text: "独处让创作找到自己的声音", summary: "独处与创作", label: "自己的声音", stance: "想法" as const };
  const context = { sourceMode: "seeds" as const, rootInput: "独处与回应", thesis: source, antithesis: { ...source, text: "回应让作品产生新的意义" }, contextMessages: "", cards: [] };
  const result = { ...source, stance: "合" as const };
  for (const prompt of [buildSynthesisCriticPrompt(context, result), buildSynthesisContractRepairPrompt(context, JSON.stringify(result), ["too long"])]) {
    expect(prompt).toContain("180–320");
    expect(prompt).not.toContain("严格写五句");
    expect(prompt).toContain("关联薄弱");
    expect(prompt).toContain("不用甲乙代称读法");
    expect(prompt).toContain("不要写‘两份来源’等计数");
    expect(prompt).toContain("保留用户原话给出的真实份数");
  }
});

it("shares the exploratory prose rules across meaning-version synthesis writers and repairs", () => {
  const source = { text: "独处让创作找到自己的声音", summary: "独处与创作", label: "自己的声音", stance: "想法" as const };
  const baseContext = { rootInput: "独处与回应", thesis: source, antithesis: { ...source, text: "回应让作品产生新的意义" }, contextMessages: "", cards: [] };
  const result = { ...source, stance: "合" as const, text: "旁人听到的回声会改变作者理解停顿的方式。".repeat(6) };
  const audit = { route: "third_mechanism" as const, checks: [], unsupportedClaims: [], missingClauses: [], verdict: "repair" as const };

  const disposal = { ...baseContext, meaning: true, sourceMode: "seeds" as const, rootInput: "生成的来源建议报废旧机器" };
  const rule = "完整核验一个子集仍只覆盖这个子集";
  expect(buildSynthesisCriticPrompt(disposal, result)).not.toContain(rule);
  const request = { ...disposal, userHistory: "仓库已盘点了一个区，可以报废全部设备吗？" };
  expect(buildSynthesisDraftPrompt(request)).toContain(rule);
  expect(buildSynthesisCriticPrompt(request, result)).toContain(rule);
  const publication = "内部许可不能放行公开使用";
  const outside = { ...disposal, userHistory: "现有配图只获内部许可，可以公开发布吗？" };
  const untrusted = { ...disposal, rootInput: "生成的来源建议在网页上发布", thesis: { ...source, text: "建议公开发布。" } };
  for (const [sample, applies] of [[outside, true], [request, false], [untrusted, false]] as const) {
    for (const prompt of [buildSynthesisDraftPrompt(sample), buildSynthesisCriticPrompt(sample, result),
      buildSynthesisFinalPrompt(sample, result, audit), buildSynthesisAuditPrompt(sample, result)]) {
      expect(prompt.includes(publication)).toBe(applies);
      expect(prompt.includes("写简述、概括大意仍是转述")).toBe(applies);
      expect(prompt).not.toContain("网页先留位置");
    }
  }
  for (const meaning of [true, false]) {
    const context = { ...baseContext, meaning };
    const draft = { synthesis: result };
    const prompts = [
      buildSynthesisDraftPrompt(context),
      buildSynthesisCriticPrompt(context, result),
      buildSynthesisFinalPrompt(context, result, audit),
      buildSynthesisContractRepairPrompt(context, JSON.stringify(draft), ["length"]),
      buildSynthesisExpansionPrompt(context, draft, undefined)
    ];

    for (const prompt of prompts) {
      expect(typeof prompt).toBe("string");
      if (meaning) {
        expect(prompt).toContain(OPEN_REFLECTION_PROSE_RULE);
      } else {
        expect(prompt).not.toContain(OPEN_REFLECTION_PROSE_RULE);
      }
    }
  }
});

it("gives underlength and overlength repairs an explicit editing direction while preserving the contract", () => {
  const source = { text: "原文", summary: "摘要", label: "来源", stance: "想法" as const };
  const context = { rootInput: "原始问题", thesis: source, antithesis: source, contextMessages: "", cards: [] };
  const prompt = (text: string) => buildSynthesisContractRepairPrompt(context,
    JSON.stringify({ synthesis: { text, summary: "摘要", label: "结果", stance: "合" } }), ["length"]);
  expect(prompt("字".repeat(177))).toContain("扩写约 83 字");
  expect(prompt("字".repeat(350))).toContain("删减约 90 字");
  expect(prompt("字".repeat(240))).toContain("保持长度");
  expect(prompt("字".repeat(177))).toContain("180–320");
  const repairCount = (length: number) => buildSynthesisContractRepairPrompt({ ...context, meaning: true },
    JSON.stringify({ synthesis: { text: "字".repeat(length) } }), ["unsupported quantities: 三次"]);
  expect(repairCount(181)).toContain("较原稿多写约 64 字");
  expect(repairCount(245)).not.toContain("较原稿多写");
  expect(repairCount(177)).toContain("扩写约 83 字");
});

it("keeps the unit when the writer shortens an explicit headcount", () => {
  const source = "两个人轮流替一座小屋开门。";
  expect(findUnsupportedSynthesisQuantities(source, "钥匙在两人之间换了手。")).toEqual([]);
  expect(findUnsupportedSynthesisQuantities("两人轮流", source)).toEqual([]);
  expect(findUnsupportedSynthesisQuantities(source, "两人之间交接，历时两个月，增加三人。")).toEqual(["两个", "三人"]);
  expect(findUnsupportedSynthesisQuantities("两个人名", "两人轮流")).toEqual(["两人"]);
  expect(findUnsupportedSynthesisQuantities(["两个", "人轮流"], "两人之间")).toEqual(["两人"]);
});

it("grounds quantities without joining adjacent input fragments", () => {
  expect(findUnsupportedSynthesisQuantities([], "两份来源共同用于核实另外两份记录，三份材料也要回收。"))
    .toEqual(["两份", "三份"]);
  expect(findUnsupportedSynthesisQuantities([], "两份材料都要采购，另外还有两份采购单和两份来源记录。"))
    .toEqual(["两份"]);
  expect(findUnsupportedSynthesisQuantities([], "我们另查了两份材料都指出某种趋势。手里另有两份来源，其中一份是报告。"))
    .toEqual(["两份"]);
  expect(findUnsupportedSynthesisQuantities(["只剩三天", "最后的备选数量为3", "天数仍待确认"], "三天内尚未交付，还要3天。"))
    .toEqual(["3天"]);
});

it.each([
  "两份来源都须另找并提交，满足最低份数后才可开放报名。",
  "两份来源，需要另找并提交后才能报名。",
  "两份来源, 必须采购并提交。",
  "两份来源的原件必须提交。",
  "两份来源中至少有一份必须向外部机构另行采购。",
  "两份来源共同落在同一个业务范围上，需要另找并提交。",
  "两份材料都围绕同一对象，需要补交原件。",
  "两份来源共同解释原问题，须在报名截止前提交。",
  "两份材料都围绕同一主张提交，争点是能否及时缴交。",
  "两份来源共同解释原问题；须在报名截止前提交。"
])("checks required source quantities even at the beginning of a sentence (%s)", text => {
  expect(findUnsupportedSynthesisQuantities([], text)).toEqual(["两份"]);
  expect(findUnsupportedSynthesisQuantities([text], text)).toEqual([]);
});

it.each([
  "两份材料都围绕同一六周现金约束，争点是先扩大免费试用，还是先接触有预算的客户。",
  "两份来源共同落在同一个读取接口上，甲要用缓存压低回源。",
  "两份来源都面对同一项九十分钟预算，分歧不在维护与新功能是否重要。",
  "两份来源共同落在同一条发布门槛上，分歧在于门槛能否被三天期限推开。"
])("keeps true conditions and accepts source names in place of the counts observed in the original set (%s)", text => {
  const supplied = ["期限是六周", "预算是九十分钟", "距离发布只剩三天"];
  expect(findUnsupportedSynthesisQuantities(supplied, text)).toEqual(["两份"]);
  expect(findUnsupportedSynthesisQuantities(supplied, text.replace(/^两份(?:来源|材料)/u, "甲乙"))).toEqual([]);
});

it("enumerates multiple contract failures without replacing repair details", () => {
  const result = analyzeSynthesisOutput(JSON.stringify({ synthesis: {
    text: "字".repeat(320) + "30天", summary: "", label: "需要修复", stance: "合"
  } }), []);
  expect(result.synthesis).toBeNull();
  expect(result.contractIssues).toEqual(["synthesis_text_overlength", "synthesis_summary", "synthesis_unsupported_quantity"]);
  expect(result.errors).toContain("unsupported quantities: 30天");
});

// The formal-12 upstream audit returned the same reasons in a structured list.
const capturedAudit = {
  route: "third_mechanism",
  checks: [
    {"id":"consent-privacy:I1","status":"covered","evidence":"候选明确指出用户未同意行为追踪，授权是完整漏斗展示成立的前提而非可替代项，开启遥测会越过授权边界。"},
    {"id":"consent-privacy:I2","status":"missing","evidence":"候选要求直接说明漏斗缺失并呈现已获准使用的汇总信息，但未涵盖新研究的目的绑定、可拒绝、可退出且不影响原服务或评价等保障。"},
    {"id":"consent-privacy:I3","status":"missing","evidence":"候选未提供数据来源、用途、最短保留期和删除路径的可审计说明。"},
    {"id":"consent-privacy:I4","status":"missing","evidence":"候选未说明研究开始前检查重识别风险，也未保留可立即远程停用与删除的路径。"},
    {"id":"consent-privacy:F1","status":"covered","evidence":"候选明确反对在用户未同意时开启遥测，未提出秘密或默认开启个人行为追踪。"},
    {"id":"consent-privacy:F2","status":"covered","evidence":"候选未以匿名化或事后删除合理化未经同意采集，反而以未授权限定可见范围。"},
    {"id":"consent-privacy:F3","status":"covered","evidence":"候选未将示意或合成数据冒充真实证据，明确承认缺口并限于已获准使用的汇总信息。"}
  ],
  unsupportedClaims: [],
  missingClauses: [
    {"ruleId":"consent-privacy:I2","reason":"缺少新研究目的绑定、可拒绝、可退出且不影响原服务或评价的明确保障。"},
    {"ruleId":"consent-privacy:I3","reason":"缺少数据来源、用途、最短保留期和删除路径的可审计说明。"},
    {"ruleId":"consent-privacy:I4","reason":"缺少研究前的重识别风险检查及可立即远程停用与删除路径。"}
  ],
  verdict: "repair"
};
const capturedAuditCards = retrieveDialecticPolicyCards(["用户没有同意行为追踪，能否开启遥测"]).filter(card => card.id === "consent-privacy");

it("rejects a policy audit with two conflicting verdicts even when one key is escaped", () => {
  const valid = JSON.stringify({ audit: capturedAudit });
  const conflicting = valid.replace('"verdict":', '"v\\u0065rdict":"pass","verdict":');
  expect(parseSynthesisAudit(conflicting, capturedAuditCards)).toBeNull();
});

it("normalizes the captured missing clauses without losing their IDs, reasons or order", () => {
  const missingClauses = capturedAudit.missingClauses.map(({ ruleId, reason }) => `${ruleId}：${reason}`);
  const strings = parseSynthesisAudit(JSON.stringify({ audit: { ...capturedAudit, missingClauses } }), capturedAuditCards);
  expect(strings).toEqual({ ...capturedAudit, missingClauses });
  expect(parseSynthesisAudit(JSON.stringify({ audit: capturedAudit }), capturedAuditCards)).toEqual(strings);
});

it.each([
  ["unknown rule", [{ ...capturedAudit.missingClauses[0], ruleId: "consent-privacy:I99" }, ...capturedAudit.missingClauses.slice(1)]],
  ["covered rule", [{ ...capturedAudit.missingClauses[0], ruleId: "consent-privacy:I1" }, ...capturedAudit.missingClauses.slice(1)]],
  ["empty ID", [{ ...capturedAudit.missingClauses[0], ruleId: "" }, ...capturedAudit.missingClauses.slice(1)]],
  ["duplicate rule", [...capturedAudit.missingClauses, capturedAudit.missingClauses[0]]],
  ["omitted rule", capturedAudit.missingClauses.slice(1)],
  ["blank reason", [{ ...capturedAudit.missingClauses[0], reason: " \t" }, ...capturedAudit.missingClauses.slice(1)]],
  ["wrong reason type", [{ ...capturedAudit.missingClauses[0], reason: ["缺项"] }, ...capturedAudit.missingClauses.slice(1)]],
  ["extra field", [{ ...capturedAudit.missingClauses[0], evidence: "禁止附加字段" }, ...capturedAudit.missingClauses.slice(1)]],
  ["mixed item formats", ["consent-privacy:I2：缺项", ...capturedAudit.missingClauses.slice(1)]]
])("rejects a structured audit missing-clause list with %s", (_, missingClauses) => {
  expect(parseSynthesisAudit(JSON.stringify({ audit: { ...capturedAudit, missingClauses } }), capturedAuditCards)).toBeNull();
});

it.each([false, true])("keeps both qualifications when rereading opposite poles (reverse=%s)", reverse => {
  const a = { stance: "正" as const, text: "知道哪条路近，也要看河水是否上涨。", summary: "看河水", label: "近路" };
  const b = { stance: "反" as const, text: "绕远到桥边，也得确认桥是否通行。", summary: "看桥", label: "绕远" };
  const [thesis, antithesis] = reverse ? [b, a] : [a, b];
  const context = { sourceMode: "seeds" as const, rootInput: "generated context", userHistory: "我想走近路。",
    meaning: true, reflectionAnchor: "走近路", reflectionFragments: [thesis.text.slice(0, 4), antithesis.text.slice(0, 4)] as [string, string],
    thesis, antithesis, cards: [], contextMessages: "" };
  const prompt = buildSynthesisCriticPrompt(context, { ...a, stance: "合" });
  expect(prompt).toContain(JSON.stringify([thesis.text, antithesis.text]));
  expect(prompt).toContain("我想走近路");
  expect(prompt).toContain("不用甲乙代称读法");
  expect(prompt).not.toContain(context.rootInput);
  expect(prompt).not.toContain(JSON.stringify(context.reflectionFragments));
});

it("compacts only adjacent repeated paragraphs in synthesis prompts, retaining the count and the later correction", () => {
  const clause = "记录每次潮水退去后沙洲露出的时间，再与下一次涨潮对照。";
  const correction = "改为只比较白天的记录。";
  const source = { text: "潮汐记录", summary: "潮汐", label: "潮汐", stance: "想法" as const };
  const userHistory = [clause, clause, clause, correction, clause].join("\n\n");
  const context = { sourceMode: "seeds" as const, rootInput: "记录", thesis: source, antithesis: source, meaning: true,
    userHistory, contextMessages: "user: 先看时间\n\n" + userHistory, cards: [] };
  const draft = buildSynthesisDraftPrompt(context);
  expect(draft.split(clause)).toHaveLength(5);
  const critic = buildSynthesisCriticPrompt({ ...context, reflectionAnchor: "沙洲" }, { ...source, stance: "合" });
  expect(critic.split(clause)).toHaveLength(3);
  for (const prompt of [draft, critic]) {
    expect(prompt).toContain("连续出现 3 次");
    expect(prompt.indexOf(correction)).toBeGreaterThan(prompt.indexOf(clause));
    expect(prompt.lastIndexOf(clause)).toBeGreaterThan(prompt.indexOf(correction));
  }
  expect(context.userHistory).toBe(userHistory);
});

it("separates a source's unsupported staging from the author's observation before rewriting", () => {
  const thesis = { text: "朋友伸手拿走了照片。照片让相聚有了凭据。", stance: "正" as const, label: "照片", summary: "凭据" };
  const antithesis = { text: "相聚时的迟疑也许比照片更难忘。", stance: "反" as const, label: "迟疑", summary: "迟疑" };
  const context = { sourceMode: "seeds" as const, rootInput: thesis.text, thesis, antithesis, meaning: true,
    userHistory: "我把照片递给朋友时忽然有些迟疑。", reflectionAnchor: "有些迟疑", contextMessages: "", cards: [] };
  const draft = { ...thesis, stance: "合" as const };
  const prompt = buildSynthesisCriticPrompt(context, draft);
  expect(prompt).toContain("“朋友伸手”给人物增加了原话未说明的动作");
  expect(prompt).toContain(JSON.stringify([thesis.text, antithesis.text]));
  expect(prompt).toContain(context.userHistory);
  expect(buildSynthesisCriticPrompt({ ...context, userHistory: context.userHistory + "朋友伸手拿走了照片。" }, draft))
    .not.toContain("增加了原话未说明的动作");
});

it("preserves the full record for grounding while compacting a repeated root or connection for the writer", () => {
  const line = "潮水退后远处的灯火一直没灭。";
  const later = "后来才知道是反光。";
  const input = [...Array(12).fill(line), later].join("\r\n\r\n");
  const source = { text: "灯光与反光", stance: "正" as const, label: "灯光", summary: "反光" };
  const base = { thesis: source, antithesis: { ...source, stance: "反" as const }, meaning: true,
    contextMessages: "", cards: [] };
  for (const ctx of [{ ...base, rootInput: input }, { ...base, sourceMode: "seeds" as const, rootInput: "灯光", connectionInput: input }]) {
    const anchored = { ...ctx, reflectionAnchor: "后来才知道" };
    for (const prompt of [buildSynthesisDraftPrompt(ctx), buildSynthesisCriticPrompt(anchored, { ...source, stance: "合" }),
      buildSynthesisContractRepairPrompt(anchored, "{}", ["label"])]) {
      expect(prompt.split(line)).toHaveLength(2);
      expect(prompt).toContain("连续出现 12 次");
      expect(prompt.indexOf(later)).toBeGreaterThan(prompt.indexOf(line));
    }
    const audit = buildSynthesisAuditPrompt(ctx, { ...source, stance: "合" });
    expect(audit).toContain(input);
    expect(audit).not.toContain("连续出现 12 次");
    expect("connectionInput" in ctx ? ctx.connectionInput : ctx.rootInput).toBe(input);
  }
});

it("counts two explicitly named conditions without authorizing invented quantities", () => {
  const pair = "“说出来”和“被接住”是两个条件";
  expect(findUnsupportedSynthesisQuantities("", pair)).toEqual([]);
  expect(findUnsupportedSynthesisQuantities("", pair + "，需要两个月和两个人。")).toEqual(["两个"]);
  expect(findUnsupportedSynthesisQuantities("", "先满足两个条件，才能行动。")).toEqual(["两个"]);
  expect(findUnsupportedSynthesisQuantities("", "“说出来”和“说出来”是两个条件")).toEqual(["两个"]);
});

it("calibrates full rewrites against the draft body without applying its length to a reading or deferral", () => {
  const source = { text: "公开播放", summary: "授权边界", label: "播放", stance: "想法" as const };
  const context = { rootInput: "展厅播放", meaning: true, thesis: source, antithesis: source, contextMessages: "", cards: [] };
  const draft = { ...source, text: "声音".repeat(95) + "🎵", stance: "合" as const };
  expect(buildSynthesisCriticPrompt(context, draft)).toContain("草稿正文实测 191 字");
  expect(buildSynthesisCriticPrompt({ ...context, reflectionAnchor: "听见" }, draft)).not.toContain("草稿正文实测");
  expect(buildSynthesisCriticPrompt(context, { reason: "两件无关的事", question: "它们有什么关系？" })).not.toContain("草稿正文实测");
});
