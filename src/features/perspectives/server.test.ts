import { defaultThinkingSpace } from "./model";
import { perspectiveEnvelope } from "./server";

const space = defaultThinkingSpace();
const synthesis = { text: "原文", stance: "合", label: "标题", summary: "摘要", change: "发现了新的联系" };
const spatial = { synthesis: { [space.axes[0].id]: .2 } };
const nested = { ...synthesis, spatial, suggestedAxes: [] };

it("restores the coordinate envelope without rewriting any synthesis field", () => {
  const result = perspectiveEnvelope(JSON.stringify({ synthesis: nested }), space);
  expect(JSON.parse(result.content)).toEqual({ synthesis });
  expect(result.spatial).toEqual(spatial);
  expect(result.suggestions).toEqual([]);
});

it.each([
  { synthesis: { ...nested, suggestedAxes: ["unexpected"] } },
  { synthesis: { ...nested, spatial: { synthesis: { missing: .2 } } } },
  { synthesis: { ...nested, spatial: { synthesis: { [space.axes[0].id]: 3 } } } },
  { synthesis: { ...nested, meta: true } },
  { synthesis: nested, spatial },
  { synthesis: nested, suggestedAxes: [] }
])("preserves ambiguous or invalid content for strict rejection %#", raw => {
  expect(JSON.parse(perspectiveEnvelope(JSON.stringify(raw), space).content)).not.toEqual({ synthesis });
});
