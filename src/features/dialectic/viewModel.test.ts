import { BranchGraphStore } from "@/store/branchGraph";
import { deriveDialogueView, dialogueFocus } from "@/features/dialectic/viewModel";
import { projectGrowthSessionToGraph } from "@/features/growth/graphProjection";
import { runGrowthSession } from "@/features/growth/orchestrator";

describe("deriveDialogueView", () => {
  it("uses lineageParentId for synthesis breadcrumb and source projection", () => {
    const store = new BranchGraphStore();
    const rootUserId = store.createUserNode("要不要继续");
    const { thesisId, antithesisId } = store.createAssistantPair(rootUserId, {
      thesis: { text: "继续", summary: "继续推进", label: "继续" },
      antithesis: { text: "暂停", summary: "暂停重构", label: "暂停" }
    });
    const synthesisId = store.createSynthesisAssistant([thesisId, antithesisId], {
      text: "重开主线",
      summary: "主线重开",
      label: "重开"
    });

    const view = deriveDialogueView(store.getGraph(), synthesisId);

    expect(view.breadcrumb.map((item) => item.id)).toEqual([rootUserId, synthesisId]);
    expect(view.currentNode).toMatchObject({
      id: synthesisId,
      displayRole: "synthesis-record",
      branchType: "合"
    });
    expect(view.composerTarget).toMatchObject({
      nodeId: synthesisId,
      label: "重开",
      displayRole: "synthesis-record"
    });
    expect(view.composerTarget.branchType).toBeUndefined();
    expect(view.currentNode?.sourceNodes.map((node) => node.id)).toEqual([thesisId, antithesisId]);
    expect(view.sidebarItems.find((item) => item.id === synthesisId)?.parentId).toBe(rootUserId);
    expect(view.sidebarItems.find((item) => item.id === synthesisId)?.displayRole).toBe("synthesis-event");
  });

  it("derives composer target from non-root user parent assistant", () => {
    const store = new BranchGraphStore();
    const rootUserId = store.createUserNode("要不要继续");
    const { thesisId } = store.createAssistantPair(rootUserId, {
      thesis: { text: "继续", summary: "继续推进", label: "继续" },
      antithesis: { text: "暂停", summary: "暂停重构", label: "暂停" }
    });
    const childUserId = store.createChildUserNode(thesisId, "如果继续");

    const childView = deriveDialogueView(store.getGraph(), childUserId);
    const rootView = deriveDialogueView(store.getGraph(), rootUserId);

    expect(childView.composerTarget).toMatchObject({ nodeId: thesisId, kind: "assistant", branchType: "正" });
    expect(rootView.composerTarget).toMatchObject({ nodeId: null, kind: "root" });
  });

  it("derives stable short labels and full previews for user nodes from their text", () => {
    const store = new BranchGraphStore();
    const rootUserId = store.createUserNode("这个方向还值不值得继续投入？");
    const { thesisId } = store.createAssistantPair(rootUserId, {
      thesis: { text: "继续", summary: "继续推进", label: "继续" },
      antithesis: { text: "暂停", summary: "暂停重构", label: "暂停" }
    });
    const followupId = store.createChildUserNode(thesisId, "如果继续，最小可验证范围是什么？");

    const view = deriveDialogueView(store.getGraph(), followupId);

    expect(view.breadcrumb.map((item) => item.label)).toEqual([
      "这个方向还值不值得继续投…",
      "继续",
      "如果继续，最小可验证范围…"
    ]);
    expect(view.sidebarItems.find((item) => item.id === rootUserId)?.label).toBe("这个方向还值不值得继续投…");
    expect(view.sidebarItems.find((item) => item.id === followupId)?.label).toBe("如果继续，最小可验证范围…");
    expect(view.sidebarItems.find((item) => item.id === rootUserId)?.summary).toBe("这个方向还值不值得继续投入？");
    expect(view.stageNodes.find((node) => node.id === followupId)).toMatchObject({
      label: "如果继续，最小可验证范围…",
      preview: "如果继续，最小可验证范围是什么？"
    });
  });

  it("binds synthesis action to a fixed thesis/antithesis pair", () => {
    const store = new BranchGraphStore();
    const rootUserId = store.createUserNode("要不要继续");
    const { thesisId, antithesisId } = store.createAssistantPair(rootUserId, {
      thesis: { text: "继续", summary: "继续推进", label: "继续" },
      antithesis: { text: "暂停", summary: "暂停重构", label: "暂停" }
    });

    const view = deriveDialogueView(store.getGraph(), rootUserId);
    expect(view.availableSynthesisActions).toEqual([
      {
        key: `${rootUserId}:${thesisId}:${antithesisId}`,
        lineageParentId: rootUserId,
        thesisId,
        antithesisId,
        synthesisId: null,
        label: "继续 / 暂停",
        available: true
      }
    ]);
  });

  it("uses a non-overlapping preset for synthesis focus layouts", () => {
    const store = new BranchGraphStore();
    const rootUserId = store.createUserNode("要不要继续");
    const { thesisId, antithesisId } = store.createAssistantPair(rootUserId, {
      thesis: { text: "继续", summary: "继续推进", label: "继续" },
      antithesis: { text: "暂停", summary: "暂停重构", label: "暂停" }
    });
    const synthesisId = store.createSynthesisAssistant([thesisId, antithesisId], {
      text: "主线收束",
      summary: "主线收束",
      label: "收束"
    });

    const view = deriveDialogueView(store.getGraph(), synthesisId);
    const byId = Object.fromEntries(view.stageNodes.map((node) => [node.id, node]));

    expect(byId[rootUserId]).toMatchObject({ relation: "ancestor", seedX: 50, seedY: 18 });
    expect(byId[thesisId]).toMatchObject({
      relation: "source",
      seedX: 30,
      seedY: 34,
      preview: "继续",
      summary: "继续推进"
    });
    expect(byId[antithesisId]).toMatchObject({ relation: "source", seedX: 70, seedY: 34 });
    expect(byId[synthesisId]).toMatchObject({
      relation: "focus",
      displayRole: "synthesis-record",
      seedX: 50,
      seedY: 62,
      preview: "主线收束",
      summary: "主线收束"
    });
  });

  it.each([1, 2, 3, 4])("assigns non-overlapping multi-row Growth seeds for candidateLimit=%i", (candidateLimit) => {
    const store = new BranchGraphStore();
    const session = runGrowthSession({
      text: "也许要换个角度继续推进",
      requestId: `growth_stage_layout_${candidateLimit}`,
      candidateLimit
    });
    const projection = projectGrowthSessionToGraph(store, session);

    const view = deriveDialogueView(store.getGraph(), projection.userNodeId);
    const growthNodeIds = [...projection.responseNodeIds, projection.synthesisNodeId].filter(
      (nodeId): nodeId is string => Boolean(nodeId)
    );
    const growthNodes = view.stageNodes.filter((node) => growthNodeIds.includes(node.id));

    expect(growthNodes).toHaveLength(growthNodeIds.length);
    expect(new Set(growthNodes.map((node) => `${node.seedX}:${node.seedY}`)).size).toBe(growthNodeIds.length);
    expect(growthNodes).toEqual(expect.arrayContaining([
      expect.objectContaining({ compactSeedX: expect.any(Number), compactSeedY: expect.any(Number) })
    ]));
    expect(new Set(growthNodes.map((node) => `${node.compactSeedX}:${node.compactSeedY}`)).size)
      .toBe(growthNodeIds.length);

    if (candidateLimit === 4) {
      expect(new Set(growthNodes.map((node) => node.seedY)).size).toBeGreaterThan(1);
      expect(new Set(growthNodes.map((node) => node.compactSeedY)).size).toBeGreaterThan(1);
      expect(growthNodes.map((node) => node.compactSeedY)).toEqual([60, 60, 74, 74, 88]);
    }
  });

  it("does not render synthesis as a permanent third stage child when its parent user is focused", () => {
    const store = new BranchGraphStore();
    const rootUserId = store.createUserNode("要不要继续");
    const { thesisId, antithesisId } = store.createAssistantPair(rootUserId, {
      thesis: { text: "继续", summary: "继续推进", label: "继续" },
      antithesis: { text: "暂停", summary: "暂停重构", label: "暂停" }
    });
    const synthesisId = store.createSynthesisAssistant([thesisId, antithesisId], {
      text: "主线收束",
      summary: "主线收束",
      label: "收束"
    });

    const rootView = deriveDialogueView(store.getGraph(), rootUserId);
    const synthesisView = deriveDialogueView(store.getGraph(), synthesisId);

    expect(rootView.stageNodes.map((node) => node.id)).toEqual([rootUserId, thesisId, antithesisId]);
    expect(rootView.sidebarItems.some((item) => item.id === synthesisId)).toBe(true);
    expect(
      rootView.sidebarItems
        .filter((item) => item.parentId === rootUserId && item.displayRole === "node")
        .map((item) => item.id)
    ).toEqual([thesisId, antithesisId]);
    expect(rootView.sidebarItems.find((item) => item.id === synthesisId)).toMatchObject({
      parentId: rootUserId,
      displayRole: "synthesis-event"
    });
    expect(synthesisView.stageNodes.map((node) => node.id)).toContain(synthesisId);
  });

  it("keeps continuations created from synthesis records visible in the sidebar", () => {
    const store = new BranchGraphStore();
    const rootUserId = store.createUserNode("要不要继续");
    const { thesisId, antithesisId } = store.createAssistantPair(rootUserId, {
      thesis: { text: "继续", summary: "继续推进", label: "继续" },
      antithesis: { text: "暂停", summary: "暂停重构", label: "暂停" }
    });
    const synthesisId = store.createSynthesisAssistant([thesisId, antithesisId], {
      text: "主线收束",
      summary: "主线收束",
      label: "收束"
    });
    const followupId = store.createChildUserNode(synthesisId, "如果按这个节奏推进，第一周只做什么？");

    const rootView = deriveDialogueView(store.getGraph(), rootUserId);

    expect(rootView.sidebarItems.map((item) => item.id)).toContain(followupId);
    expect(rootView.sidebarItems.find((item) => item.id === followupId)).toMatchObject({
      parentId: synthesisId,
      displayRole: "node"
    });
  });
});

describe("history projection under load", () => {
  it("does not rescan the workspace per root or project unrelated nodes just to check focus", () => {
    const store = new BranchGraphStore();
    for (let i = 0; i < 40; i++) {
      const root = store.createUserNode("question" + i);
      const { thesisId, antithesisId } = store.createAssistantPair(root, { thesis: {}, antithesis: {} });
      store.createSynthesisAssistant([thesisId, antithesisId]);
    }
    const graph = store.getGraph();
    let scans = 0;
    graph.nodes = new Proxy(graph.nodes, {
      ownKeys(target) { scans++; return Reflect.ownKeys(target); }
    });
    const snapshot = dialogueFocus(graph, graph.entryIds[0]);
    expect(scans).toBe(0);
    const view = deriveDialogueView(graph, graph.entryIds[0]);
    expect(view.focusSnapshotId).toBe(snapshot.focusSnapshotId);
    expect(view.sidebarItems).toHaveLength(160);
    expect(scans).toBeLessThanOrEqual(2);
  });

  it("retains unlisted imported trees, logical parents and events under different storage keys", () => {
    const store = new BranchGraphStore();
    const visible = store.createUserNode("在读");
    for (const title of ["早期问题", "另一个问题"]) {
      const root = store.createUserNode(title);
      const { thesisId, antithesisId } = store.createAssistantPair(root);
      const result = store.createSynthesisAssistant([thesisId, antithesisId]);
      const graph = store.getGraph();
      graph.nodes[root].id = title;
      graph.nodes[result].id = title + "合";
      if (title === "早期问题") graph.nodes[result].meta!.lineageParentId = title;
    }
    const graph = store.getGraph();
    graph.entryIds = [visible];
    const view = deriveDialogueView(graph, visible);
    expect(view.sidebarItems).toHaveLength(9);
    for (const title of ["早期问题", "另一个问题"]) {
      const children = view.sidebarItems.filter(row => row.parentId === title);
      expect(children).toHaveLength(3);
      expect(children[2]).toMatchObject({ id: title + "合", depth: 1, displayRole: "synthesis-event" });
      expect(view.availableSynthesisActions).toContainEqual(expect.objectContaining({
        lineageParentId: title, synthesisId: title + "合", available: false
      }));
    }
  });

  it("visits a deep imported history once and tolerates dangling entries and cycles", () => {
    const graph = new BranchGraphStore().getGraph();
    const n = 6000;
    for (let index = 0; index < n; index++) {
      const id = "step" + index;
      graph.nodes[id] = {
        id, kind: "assistant", branchType: "正", text: id, createdAt: "2026-12-01",
        parents: index ? ["step" + (index - 1)] : [],
        children: index + 1 < n ? ["step" + (index + 1)] : ["step0"]
      };
    }
    graph.entryIds = ["missing", "step0"];
    const lastId = "step" + (n - 1);
    const view = deriveDialogueView(graph, lastId);
    expect(view.sidebarItems).toHaveLength(n);
    expect(view.breadcrumb).toHaveLength(n);
    expect(view.sidebarItems[n - 1]).toMatchObject({ id: lastId, depth: n - 1, isFocused: true });
    expect(dialogueFocus(graph, lastId).focusSnapshotId).toBe(view.focusSnapshotId);
  });

  it("keeps insertion order for actions and chronological order for repeated syntheses on a mutable graph", () => {
    const store = new BranchGraphStore();
    const root = store.createUserNode("如何接手？");
    const { thesisId, antithesisId } = store.createAssistantPair(root, {
      thesis: { text: "继续", label: "继续" }, antithesis: { text: "退出", label: "退出" }
    });
    const graph = store.getGraph();
    expect(deriveDialogueView(graph, root).availableSynthesisActions[0].available).toBe(true);
    const first = store.createSynthesisAssistant([thesisId, antithesisId], { text: "先交接" });
    const earlier = store.createSynthesisAssistant([antithesisId, thesisId], { text: "写好记录" });
    graph.nodes[earlier].createdAt = "2001-01-01";
    const continuation = store.createChildUserNode(earlier, "补充");
    const view = deriveDialogueView(graph, continuation);
    expect(view.availableSynthesisActions[0]).toMatchObject({ synthesisId: first, available: false });
    expect(view.sidebarItems.map(item => item.id)).toEqual([root, thesisId, antithesisId, earlier, continuation, first]);
    expect(view.sidebarItems[3]).toMatchObject({ displayRole: "synthesis-event", sourceLabels: ["继续", "退出"] });
    expect(dialogueFocus(graph, null).focusSnapshotId).toBe(deriveDialogueView(graph, null).focusSnapshotId);
  });
});
