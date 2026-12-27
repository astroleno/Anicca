import { BranchGraphStore } from "@/store/branchGraph";
import { evolutionMatches, projectEvolution } from "@/features/dialectic/evolution";
import { excerptParts, foldSearchText, hitExcerpt, hitExcerpts, passageExcerpt, searchSeeds, seedSearchFields } from "./seedSearch";
import cases from "../../../tests/fixtures/seed-search.json";

function fixture() {
  const graph = new BranchGraphStore().getGraph();
  cases.nodes.forEach(([id, label, text, summary, change, connectionInput], index) => {
    graph.nodes[id] = { id, kind: "user", text, createdAt: String(index).padStart(3, "0"), parents: [], children: [],
      meta: { label, summary, change, connectionInput } };
    graph.entryIds.push(id);
  });
  return graph;
}

describe("local seed search", () => {
  it("finds the intended result in the top three and rejects unrelated combinations in either ordering", () => {
    const graph = fixture(), model = projectEvolution(graph);
    const documents = Object.values(graph.nodes).reverse().map(node => ({ id: node.id, fields: seedSearchFields(graph, node) }));
    const overview = (q: string) => evolutionMatches(model, q).map(hit => hit.item.id);
    const picker = (q: string) => searchSeeds(documents, q, item => item.fields).map(hit => hit.item.id);
    for (const lookup of [overview, picker]) {
      for (const [query, expected] of cases.positive) expect(lookup(query).slice(0, 3), query).toContain(expected);
      for (const query of cases.negative) expect(lookup(query), query).toEqual([]);
      expect(lookup("旧门")[0]).toBe("home");
      expect(lookup("花园交接")).toEqual(["garden"]);
    }
  });

  it("only indexes a note's current quotation and never labels unchecked changes as hits", () => {
    const graph = fixture();
    const node = graph.nodes.note;
    node.meta = { ...node.meta, annotation: { sourceNodeId: "rain", quote: "我才发觉", intent: "note" },
      change: "这是尚未核查的说法。", novelty: { status: "unchecked" } };
    node.parents = ["rain"]; graph.nodes.rain.children.push(node.id);
    const find = (query: string) => searchSeeds([node], query, item => seedSearchFields(graph, item));
    expect(find("尚未核查")).toEqual([]);
    const note = find("才发觉 水壶");
    expect(note).toHaveLength(1);
    expect(hitExcerpt(find("才发觉")[0])?.name).toBe("批注原句");
    graph.nodes.rain.text = "内容改过了";
    expect(find("才发觉")).toEqual([]);
  });

  it("shows original glyphs even when compatibility folding changes length", () => {
    const graph = fixture(), node = graph.nodes.film;
    node.text = "🌧想起了ﬀ和ＷｅｂＧＬ。";
    const find = (query: string) => hitExcerpt(searchSeeds([node], query, item => seedSearchFields(graph, item))[0], 8);
    expect(find("ff")?.match).toBe("ﬀ");
    expect(find("WEBGL")).toEqual({ name: "正文", before: "🌧想起了ﬀ和", match: "ＷｅｂＧＬ", after: "。" });
    expect(foldSearchText("  ＷｅｂＧＬ ")).toBe("webgl");
    node.text = "ﬃ钥匙钥匙";
    expect(find("钥匙")?.before).toBe("ﬃ");
  });

  it("keeps exact searches working when segmentation is unavailable", () => {
    const graph = fixture(), model = projectEvolution(graph);
    vi.stubGlobal("Intl", { ...Intl, Segmenter: undefined });
    try {
      expect(evolutionMatches(model, "退出花园")[0].item.id).toBe("garden");
      expect(evolutionMatches(model, "花园交接")).toEqual([]);
    } finally { vi.unstubAllGlobals(); }
  });

  it("shows the other matching passage when the first term only explains the title", () => {
    const graph = fixture();
    const find = (query: string) => searchSeeds(Object.values(graph.nodes), query, item => seedSearchFields(graph, item));
    expect(hitExcerpts(find("【旧门】口袋")[0])).toEqual([
      expect.objectContaining({ name: "正文", match: "口袋" })
    ]);
    graph.nodes.home.text = "钥匙" + "。".repeat(1200) + "口袋";
    expect(hitExcerpts(find("钥匙 口袋")[0]).map(part => part.match)).toEqual(["钥匙", "口袋"]);
    graph.nodes.home.text = "  读到 Cafe\u0301 和 𝄞。";
    expect(hitExcerpts(find("café")[0])).toEqual([{ name: "正文", before: "  读到 ", match: "Cafe\u0301", after: " 和 𝄞。" }]);
  });

  it("does not detach a negation or match a lone fragment of a compound query", () => {
    const graph = fixture();
    graph.nodes.garden.text = "我不是第一次给花园留交接记录。";
    const find = (query: string) => searchSeeds(Object.values(graph.nodes), query, item => seedSearchFields(graph, item));
    expect(find("花园不交接")).toEqual([]);
    expect(find("WebGL测试取消")).toEqual([]);
    expect(find("花园 GPU")).toEqual([]);
  });

  it.each(["没有", "不能", "不会", "不再", "不应该", "从未"])("keeps %s attached to the action it qualifies", negative => {
    const graph = fixture(), node = graph.nodes.garden;
    const find = () => searchSeeds([node], "花园" + negative + "交接", item => seedSearchFields(graph, item));
    node.text = "花园已完成交接，" + negative + "遗漏。";
    expect(find()).toEqual([]);
    expect(searchSeeds([node], "花园 " + negative + " 交接", item => seedSearchFields(graph, item))).toEqual([]);
    node.text = "社区花园的记录" + negative + "交接给下一班。";
    expect(find()).toHaveLength(1);
  });

  it("finds a spaced original verbatim and keeps its spaces in the highlighted passage", () => {
    const graph = fixture(), node = graph.nodes.garden;
    const find = (query: string) => searchSeeds([node], query, item => seedSearchFields(graph, item));
    node.text = "花园 没有 交接";
    expect(find(node.text)).toHaveLength(1);
    expect(find("花园没有交接")).toHaveLength(1);
    node.text = "  ﬃ没有  到场，也不能　 交接钥匙。";
    expect(hitExcerpt(find("不能交接")[0])).toMatchObject({ before: "  ﬃ没有  到场，也", match: "不能　 交接", after: "钥匙。" });
    expect(hitExcerpt(find("钥匙")[0])?.before).toBe("  ﬃ没有  到场，也不能　 交接");
    for (const gap of ["\n", "\r\n", "\u200b"]) {
      node.text = "花园 没有" + gap + "交接";
      expect(find(node.text)).toHaveLength(1);
      expect(hitExcerpt(find("没有交接")[0])).toMatchObject({ before: "花园 ", match: "没有" + gap + "交接" });
    }
  });

  it("highlights multiple terms without losing the space in a negation or duplicating an overlap", () => {
    for (const [text, terms, expected] of [
      ["花园 没有\n交接给后来的人。", ["花园", "没有交接"], ["花园", "没有\n交接"]],
      ["这次的 ＷｅｂＧＬ 做了测试。", ["测试", "webgl"], ["ＷｅｂＧＬ", "测试"]],
      ["我们聊到花园交接。", ["花园", "花园交接"], ["花园交接"]],
      ["在 rain 里谈 AI 和雨。", ["雨", "ai"], ["AI", "雨"]]
    ] as [string, string[], string[]][]) {
      const field = { name: "正文" as const, text, folded: foldSearchText(text) };
      const part = hitExcerpt({ item: null, field, terms, scattered: false, score: 1 })!;
      const spans = excerptParts(part, terms);
      expect(spans.map(span => span.text).join("")).toBe(text);
      expect(spans.filter(span => span.marked).map(span => span.text)).toEqual(expected);
    }
  });

  it("does not turn a clipped part of a word into a second match", () => {
    const near = "。".repeat(22), far = "。".repeat(25);
    for (const text of [
      "花园" + near + "air" + far + "AI",
      "AI" + far + "上海ＳＡＩ" + near + "花园",
      "花园" + near + "ＡＩＲ" + far + "AI"
    ]) {
      const field = { name: "正文" as const, text, folded: foldSearchText(text) };
      const [hit] = searchSeeds([field], "花园 AI", item => [item]);
      const parts = hitExcerpts(hit);
      expect(parts.map(part => part.match)).toEqual(["花园", "AI"]);
      expect(parts.flatMap(part => excerptParts(part, hit.terms))
        .filter(part => part.marked).map(part => part.text)).toEqual(["花园", "AI"]);
    }
  });

  it("matches and highlights the same complete Latin word in context", () => {
    const graph = fixture(), node = graph.nodes.film;
    const find = (q: string) => searchSeeds([node], q, item => seedSearchFields(graph, item));
    node.text = "下雨 rain，继续测试。";
    expect(find("AI测试")).toEqual([]);
    expect(find("AI 测试")).toEqual([]);
    node.text += "稍后看 ＡＩ 和 WebGL。";
    expect(hitExcerpt(find("AI测试")[0])?.before).toContain("稍后看");
    expect(hitExcerpt(find("Web")[0])?.match).toBe("Web");
    const other = "train outdoors. after many years, rain and door";
    expect(passageExcerpt(other, "rain")?.before).toContain("years, ");
    expect(passageExcerpt(other, "door")?.after).toBe("");
  });
});
