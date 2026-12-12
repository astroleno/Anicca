import { BranchGraphStore } from "@/store/branchGraph";
import { passageNoteGroups, rereadingOf } from "./inquiry";
import { buildSeedContext } from "./seeds";
import { readRereading } from "./server/reflectiveReading";

const quote = "我还想再等等。";
function notes() {
  const store = new BranchGraphStore();
  const id = store.createUserNode(quote + "过了很久。" + quote);
  const target = { intent: "note" as const, sourceNodeId: id, quote, quoteStart: 0 };
  const late = store.createChildUserNode(id, "原来我等的是自己拿定主意。", undefined, target);
  const early = store.createChildUserNode(id, "我以为自己在等一个回答。", undefined, target);
  const other = store.createChildUserNode(id, "另一个位置的批注。", undefined,
    { ...target, quoteStart: store.getGraph().nodes[id].text!.lastIndexOf(quote) });
  const graph = store.getGraph();
  graph.nodes[early].createdAt = "2025-11-10T09:00:00Z";
  graph.nodes[late].createdAt = "2026-04-16T19:00:00Z";
  return { graph, id, early, late, other };
}

it("compares one occurrence by actual time even when the user drags the newest note first", () => {
  const { graph, id, early, late, other } = notes();
  const groups = passageNoteGroups(graph, graph.nodes[id]);
  expect(groups.map(group => group.entries.map(item => item.id))).toEqual([[early, late], [other]]);
  expect(groups.map(group => group.occurrence)).toEqual([1, 2]);
  expect(groups[0].comparable).toBe(true);
  expect(rereadingOf(graph, early, late)).toEqual({ earlier: "first", quote });
  expect(rereadingOf(graph, late, early)).toEqual({ earlier: "second", quote });
  expect(rereadingOf(graph, early, other)).toBeUndefined();
  expect(graph.nodes[id].children).toEqual([late, early, other]);
});

it("keeps undated or ambiguous legacy notes readable without inventing a timeline", () => {
  const { graph, id, early, late } = notes();
  const source = graph.nodes[id];
  delete graph.nodes[early].meta!.annotation!.quoteStart;
  expect(passageNoteGroups(graph, source)).toHaveLength(3);
  expect(rereadingOf(graph, early, late)).toBeUndefined();
  source.text = quote;
  expect(rereadingOf(graph, early, late)?.earlier).toBe("first");
  graph.nodes[early].createdAt = graph.nodes[late].createdAt;
  expect(rereadingOf(graph, early, late)).toBeUndefined();
  graph.nodes[early].createdAt = "invalid";
  expect(passageNoteGroups(graph, source)[0].comparable).toBe(false);
  expect(rereadingOf(graph, early, late)).toBeUndefined();
  source.text = "我改过这句话。";
  expect(passageNoteGroups(graph, source)).toEqual([]);
});

it("requires the repeated source citation and keeps unrelated notes and timestamps out of the model request", () => {
  const { graph, early, late, other } = notes();
  const hint = rereadingOf(graph, early, late);
  const pair = [{ stance: "想法" }, { stance: "想法" }];
  const context = buildSeedContext(graph, [early, late]);
  expect(readRereading(hint, context, pair)).toEqual(hint);
  expect(readRereading({ ...hint, quote: "新编的引文" }, context, pair)).toBeUndefined();
  expect(readRereading(hint, buildSeedContext(graph, [early]), pair)).toBeUndefined();
  expect(readRereading(hint, context, [{ stance: "正" }, pair[1]])).toBeUndefined();
  const payload = JSON.stringify({ hint, context });
  expect(payload).not.toContain(graph.nodes[other].text);
  expect(payload).not.toContain(graph.nodes[early].createdAt);
});
