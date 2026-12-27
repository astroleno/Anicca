import { expect, it } from "vitest";
import { seedTitle } from "./seedTitle";

it("keeps the speaker and negation, and fits complete thoughts in the wider title", () => {
  expect(seedTitle("允许沉默")).toBe("允许沉默");
  expect(seedTitle("我在等一句回应，该告诉你吗？")).toBe("我在等一句回应");
  expect(seedTitle("不必回答，也能靠近")).toBe("不必回答");
  expect(seedTitle("要不要继续这个项目", 9)).toBe("要不要继续这个项目");
  expect(seedTitle("允许关系有距离")).toBe("允许关系有距离");
});

it("breaks long captions at words without splitting a family emoji or dangling a determiner", () => {
  expect(seedTitle("要不要继续这个项目")).toBe("要不要继续…");
  expect(seedTitle("不说出口就不算期待吗")).toBe("不说出口…");
  expect(seedTitle("一起走向那👩‍👧身边")).toBe("一起走向那👩‍👧…");
  expect(seedTitle("社区花园是否应该保留不预设用途的角落？", 9)).toBe("社区花园…");
  expect(seedTitle("社区花园该不该保留一块不预设用途的角落？", 9)).toBe("社区花园…");
  expect(seedTitle("她要不要回来", 9)).toBe("她要不要回来");
});
