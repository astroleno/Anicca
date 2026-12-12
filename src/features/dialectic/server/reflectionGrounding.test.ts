import { reflectionIssues } from "./reflectionGrounding";
import synthesis from "../../../../tests/fixtures/reflective-readings.json";

it("checks the whole archived text including assertions after a colon", () => {
  const flagged = synthesis.filter(item => item.id.startsWith("ph12-") &&
    reflectionIssues(item.text, item.question.join("\n")).length > 0);
  expect(flagged.map(item => item.id).sort()).toEqual(["ph12-04", "ph12-06"]);
});

it("detects unreported actions even after a qualified interpretation in a previous clause", () => {
  expect(reflectionIssues("也许惊奇没有消失，它让我在门口停住、回头。", "出了门，我才发现自己在找它。")[0]).toContain("在门口停住");
  expect(reflectionIssues("从孩子此刻站着的地方算起。", "今天带孩子回到楼梯拐角。")[0]).toContain("孩子此刻站着");
  expect(reflectionIssues("朋友突然握住你的手。", "朋友转过身去。")[0]).toContain("握住");
});

it("keeps reported action, grammatical changes, open questions and hypothetical language", () => {
  const material = "我抬了头。孩子站在窗前。";
  for (const line of ["你抬头时，孩子站着。", "你回头了吗？", "假如你转身，窗就落在了身后。", "你站在另一个角度看这句话。"]) {
    expect(reflectionIssues(line, material)).toEqual([]);
  }
});

it("checks attributed quotes without treating every quoted interpretation as a user statement", () => {
  const material = "我们一起等水烧开。";
  expect(reflectionIssues("你写「一起等水烧开」。这里的“一起”让人读到了“陪伴”。", material)).toEqual([]);
  expect(reflectionIssues("你写道：“一直默默守着水壶”。", material)[0]).toContain("默默守着");
});
