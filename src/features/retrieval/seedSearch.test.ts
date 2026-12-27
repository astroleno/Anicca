import { BranchGraphStore } from "@/store/branchGraph";
import { evolutionMatches, projectEvolution } from "@/features/dialectic/evolution";
import { foldSearchText, hitExcerpt, hitExcerpts, searchSeeds, seedSearchFields } from "./seedSearch";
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
});
