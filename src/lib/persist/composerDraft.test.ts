import { BranchGraphStore } from "@/store/branchGraph";
import { COMPOSER_DRAFT_KEY_PREFIX, loadComposerDraft, saveComposerDraft } from "./composerDraft";
import { readAnnotation, readInquiryOrigin } from "@/features/dialectic/inquiry";

beforeEach(() => localStorage.clear());

it("never converts a local annotation to a model request, even if the passage has since changed", () => {
  const store = new BranchGraphStore(), quote = "那晚我们谁都没说话。";
  const sourceNodeId = store.createUserNode(quote + quote);
  const target = { sourceNodeId, intent: "note" as const, quote, quoteStart: quote.length };
  const draft = { text: "重点是我们一起等着。", targetId: sourceNodeId, inquiry: target };
  saveComposerDraft("notes", draft);
  expect(loadComposerDraft("notes", store.getGraph())).toEqual(draft);
  expect(readInquiryOrigin({ ...target, question: draft.text }, store.getGraph())).toBeUndefined();
  store.getGraph().nodes[sourceNodeId].text = quote;
  const restored = loadComposerDraft("notes", store.getGraph());
  expect(restored).toEqual(draft);
  expect(readAnnotation(restored?.inquiry, store.getGraph())).toBeUndefined();
  expect(loadComposerDraft("notes", new BranchGraphStore().getGraph())).toEqual({ ...draft, targetId: null });
});

it("keeps each workspace's exact text, source and inquiry separate", () => {
  const store = new BranchGraphStore(), id = store.createUserNode("收束来自已写片段。自由仍能保留。");
  const first = { text: "  还没写完\n", targetId: id, inquiry: { sourceNodeId: id, quote: "自由仍能保留。", intent: "premise" as const } };
  expect(saveComposerDraft("a", first)).toBe(true);
  saveComposerDraft("b", { text: "另一条思路", targetId: null });
  expect(loadComposerDraft("a", store.getGraph())).toEqual(first);
  expect(loadComposerDraft("b", store.getGraph())?.text).toBe("另一条思路");
  saveComposerDraft("a", { text: "", targetId: id });
  expect(loadComposerDraft("a", store.getGraph())).toBeNull();
  expect(loadComposerDraft("b", store.getGraph())?.text).toBe("另一条思路");
});

it("retains the writing but drops a stale quote or missing target", () => {
  const store = new BranchGraphStore();
  saveComposerDraft("a", { text: "原句已不在，问题仍然保留", targetId: "missing",
    inquiry: { sourceNodeId: "missing", quote: "消失的原句", intent: "counterexample" } });
  expect(loadComposerDraft("a", store.getGraph())).toEqual({ text: "原句已不在，问题仍然保留", targetId: null });
});

it("restores the second occurrence and retains writing when its stored position becomes stale", () => {
  const store = new BranchGraphStore(), quote = "相同的句子。", text = `开头。${quote}不同语境。${quote}`;
  const id = store.createUserNode(text);
  const draft = { text: "第二处在什么条件下成立？", targetId: id,
    inquiry: { sourceNodeId: id, quote, quoteStart: text.lastIndexOf(quote), intent: "premise" as const } };
  saveComposerDraft("position", draft);
  expect(loadComposerDraft("position", store.getGraph())).toEqual(draft);
  store.getGraph().nodes[id].text = `开头。${quote}`;
  expect(loadComposerDraft("position", store.getGraph())).toEqual({ text: draft.text, targetId: id });
});

it("rejects malformed records and reports actual storage failure without throwing", () => {
  localStorage.setItem(COMPOSER_DRAFT_KEY_PREFIX + "a", "not JSON");
  expect(loadComposerDraft("a", new BranchGraphStore().getGraph())).toBeNull();
  const spy = vi.spyOn(localStorage, "setItem").mockImplementation(() => { throw new DOMException("full", "QuotaExceededError"); });
  try { expect(saveComposerDraft("a", { text: "仍在输入框里", targetId: null })).toBe(false); }
  finally { spy.mockRestore(); }
});
