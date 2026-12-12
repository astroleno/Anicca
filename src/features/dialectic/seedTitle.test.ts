import { expect, it } from "vitest";
import { seedTitle } from "./seedTitle";

it("keeps the seed's own words and uses a short opening clause when possible", () => {
  expect(seedTitle("允许沉默")).toBe("允许沉默");
  expect(seedTitle("我在等一句回应，该告诉你吗？")).toBe("在等一句回应");
  expect(seedTitle("不必回答，也能靠近")).toBe("不必回答");
  expect(seedTitle("不说出口就不算期待吗")).toBe("不说出口就不…");
  expect(seedTitle("一起走向那👩‍👧身边")).toBe("一起走向那👩‍👧…");
});
