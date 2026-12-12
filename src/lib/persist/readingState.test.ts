import { BranchGraphStore } from "@/store/branchGraph";
import { distantAttention, loadReadingState, readingDay, recordReadingDay, saveReadingState, READING_STATE_KEY_PREFIX } from "./readingState";

it("counts reading days, bounds attention below direct neighbours and fades gently with time", () => {
  const day = readingDay(new Date(2026, 4, 10));
  const first = recordReadingDay({}, "a", day);
  expect(recordReadingDay(first, "a", day)).toBe(first);
  const again = recordReadingDay(first, "a", day + 1);
  expect(distantAttention(again.a, day + 1)).toBeGreaterThan(distantAttention(first.a, day));
  expect(distantAttention(again.a, day + 15)).toBeLessThan(distantAttention(undefined, day));
  expect(distantAttention({ day, daysRead: 4 }, day)).toBeLessThan(.87);
  expect(distantAttention(first.a, day + 1000)).toBeGreaterThanOrEqual(.54);
});

it("only restores valid visits for this workspace and rejects future dates", () => {
  const store = new BranchGraphStore(), id = store.createUserNode("今天"), other = store.createUserNode("明天");
  const day = readingDay(new Date());
  const visits = { [id]: { day, daysRead: 2 }, [other]: { day: day + 1, daysRead: 2 }, missing: { day, daysRead: 1 } };
  saveReadingState("local", { activeId: null, positions: {}, visits });
  expect(loadReadingState("local", store.getGraph(), {}).visits).toEqual({ [id]: visits[id] });
});

beforeEach(() => localStorage.clear());

it("restores an instance and exact text anchor, isolates workspaces and retains closed read positions", () => {
  const store = new BranchGraphStore(), id = store.createUserNode("每个想法都能继续展开。"), instance = { id: "copy", conceptId: id, ordinal: 1, createdAt: "2026-10-28" };
  const state = { activeId: "copy", positions: { [id]: { scrollTop: 640, anchor: { offset: 4, top: 16 } } } };
  saveReadingState("a", state);
  expect(loadReadingState("a", store.getGraph(), { copy: instance })).toEqual(state);
  expect(loadReadingState("b", store.getGraph(), {}).activeId).toBeNull();
  saveReadingState("a", { ...state, activeId: null });
  expect(loadReadingState("a", store.getGraph(), { copy: instance })).toEqual({ ...state, activeId: null });
});

it("ignores invalid nodes and anchors in older or malformed storage", () => {
  const store = new BranchGraphStore(), id = store.createUserNode("短文");
  localStorage.setItem(READING_STATE_KEY_PREFIX + "a", JSON.stringify({ version: 1, activeId: "gone", positions: {
    gone: { scrollTop: 10 }, [id]: { scrollTop: 20, anchor: { offset: 999, top: 16 } }
  } }));
  expect(loadReadingState("a", store.getGraph(), {})).toEqual({ activeId: null, positions: { [id]: { scrollTop: 20 } } });
  localStorage.setItem(READING_STATE_KEY_PREFIX + "a", "broken");
  expect(loadReadingState("a", store.getGraph(), {})).toEqual({ activeId: null, positions: {} });
});
