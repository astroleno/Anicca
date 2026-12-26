import type { AniccaNode } from "@/types/anicca";
import { sharedPassages } from "./sharedPassages";

function seed(id: string, text: string, parents: string[] = []): AniccaNode {
  return { id, text, parents, children: [], kind: "user", createdAt: "2026-12-25" };
}

it("only suggests independent ideas with verifiable language in both passages", () => {
  const root = seed("now", "退出花园轮值，要把浇水记录留给谁？", ["ancestor"]);
  const cross = seed("cross", "第一次进花园，看到手写的浇水记录。");
  const other = seed("other", "听到门外的脚步。");
  other.meta = { label: "浇水", summary: "退出花园轮值" };
  const found = sharedPassages(root, [root, seed("ancestor", cross.text!), seed("child", cross.text!, ["now"]),
    seed("one", "花园靠近窗户。"), other, cross, seed("copy", root.text!)]);
  expect(found.map(match => match.id)).toEqual(["cross"]);
  expect(found[0].terms.length).toBeGreaterThanOrEqual(2);
  expect(found[0].terms.every(term => root.text!.includes(term) && cross.text!.includes(term))).toBe(true);
});

it("does not turn common boilerplate into a relationship", () => {
  expect(sharedPassages(seed("root", "我们应该如何理解这个问题？"), [seed("echo", "这个问题可以这样理解。")])).toEqual([]);
  expect(sharedPassages(seed("root", "花园浇水"), Array.from({ length: 30 }, (_, i) =>
    seed(String(i), "花园浇水的次数" + i)))).toEqual([]);
});

it("caps optional suggestions and preserves stable order for equal evidence", () => {
  const root = seed("root", "花园浇水，钥匙交接，厨房烧水，台阶雨伞。");
  const pool = ["花园里浇水", "交接门口的钥匙", "烧水用厨房", "把雨伞放在台阶"].map((text, i) => seed(String(i), text));
  const matches = sharedPassages(root, pool);
  expect(matches).toHaveLength(3);
  expect(sharedPassages(root, pool)).toEqual(matches);
});
