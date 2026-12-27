import { reflectionIssues } from "./reflectionGrounding";
import synthesis from "../../../../tests/fixtures/reflective-readings.json";

it("keeps the duration of a reported action attached to that action", () => {
  const input = "学琴时我把一小节弹错了半年。现在听原曲时，等了一下。";
  expect(reflectionIssues("反复听了半年，便习惯了。", input)[0]).toContain("弹错了半年");
  expect(reflectionIssues("看了三个月才认出来。", "他画了三个月。")[0]).toContain("画了三个月");
  for (const text of ["弹了半年，终于听出差别。", "你听了半年吗？", "弹错了半年不等于听了半年。", "如果听了半年，会怎样？"])
    expect(reflectionIssues(text, input)).toEqual([]);
  expect(reflectionIssues("听了半年。", input + "我也听了半年。")).toEqual([]);
  expect(reflectionIssues("你听了半年。", input + "我还听了六个月。")).toEqual([]);
  expect(reflectionIssues("你听了半年。", input + "我只听了两分钟。")[0]).toContain("弹错了半年");
  expect(reflectionIssues("你听了半年。", "我弹了半年，也听了180天。")).toEqual([]);
  expect(reflectionIssues("听了半个小时。", "我唱了半个小时，也听了三十分钟。")).toEqual([]);
  expect(reflectionIssues("听了半个小时。", "我唱了半个小时，只听了十分钟。")[0]).toContain("唱了半个小时");
  expect(reflectionIssues("是这样吗？你听了半年。", input)[0]).toContain("弹错了半年");
  for (const line of ["你弹了半年，不是听了半年。", "不能从演奏时长推出听了半年。", "“听了半年”是误读。", "听了半年的说法没有依据。"])
    expect(reflectionIssues(line, input), line).toEqual([]);
});

it("recognizes equivalent elapsed times without confusing the date of a recording for listening time", () => {
  const source = "我弹了半年，只听了两分钟。";
  expect(reflectionIssues("你听了六个月。", source)[0]).toContain("弹了半年");
  expect(reflectionIssues("你听了三十分钟。", "我唱了半个小时。")[0]).toContain("唱了半个小时");
  for (const clause of ["才发现", "却发现", "我才意识到", "，接着又弹了一遍"])
    expect(reflectionIssues("你听了半年。", "我弹了半年，听了半年后" + clause + "。")).toEqual([]);
  expect(reflectionIssues("你听了半年后，终于发现。", source)[0]).toContain("弹了半年");
  for (const date of ["半年前", "半年后"]) {
    const report = "我听了" + date + "的录音。";
    expect(reflectionIssues(report, source)).toEqual([]);
    expect(reflectionIssues("你听了半年。", source + report)[0]).toContain("弹了半年");
  }
});

it("checks the whole archived text including assertions after a colon", () => {
  const flagged = synthesis.filter(item => item.id.startsWith("ph12-") &&
    reflectionIssues(item.text, item.question.join("\n")).length > 0);
  expect(flagged.map(item => item.id).sort()).toEqual(["ph12-02", "ph12-04", "ph12-06"]);
  // “那声音没有立刻跟上，你便觉得对的地方慢了一拍” adds a beat after a negated clause.
  const piano = flagged.find(item => item.id === "ph12-02")!;
  expect(reflectionIssues(piano.text, piano.question.join("\n"))).toEqual([expect.stringContaining("没有量出“一拍”")]);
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

describe("felt pauses versus measured timing", () => {
  const input = "那段我弹错了半年。现在听原曲，弹对的地方反倒让我等了一下。";
  it.each(["你等了一拍。", "在这里停了半拍。", "你迟疑了两秒。", "他晚了一个节拍。"])(
    "flags a new measurement in %s", text => {
      expect(reflectionIssues(text, input)[0]).toContain("等了一下");
    });
  it.each(["你等了一下。", "这段等待不能说成等了一拍。", "如果真的慢了一拍，会怎样？",
    "若你停了一拍，那一拍也只能是假设。", "停了一拍吗？", "你说的停顿不等于晚了一拍。",
    "那一拍原本是强拍。", "晚一拍的说法没有依据。", "等了一秒前的信号。"])(
    "leaves unsupported inference checks to the audit when appropriate in %s", text => {
      expect(reflectionIssues(text, input)).toEqual([]);
    });
  it("does not carry a local negation over into a measured conclusion", () => {
    expect(reflectionIssues("那半年的“错”没有停在谱面上，它让正确处在被听见时慢了一拍。", input)[0]).toContain("一拍");
    expect(reflectionIssues("原话没说你走神了,你却停了两秒。", input)[0]).toContain("两秒");
    expect(reflectionIssues("如果是旧习惯，你就会停了两秒才往下走。", input)).toEqual([]);
    expect(reflectionIssues("感觉有停顿，不代表它慢了一拍。", input)).toEqual([]);
    expect(reflectionIssues("也许当时没有察觉，你已经停了半拍。", input)).toEqual([]);
  });

  it("keeps a stated duration even with a second unmeasured pause", () => {
    expect(reflectionIssues("你等了一拍。", input + "计时发现自己确实等了一拍。")).toEqual([]);
    expect(reflectionIssues("你停了半拍。", "我在这里停了半拍。")).toEqual([]);
  });
});

it("distinguishes a named observer from an unknown object or cause", () => {
  const source = "现在听原曲，弹对的地方反倒让我等了一下。";
  for (const sentence of ["没说是谁在等、等什么。", "原话没有交代谁在等。", "没写明谁等了一下。"])
    expect(reflectionIssues(sentence, source)[0]).toContain("让我等了一下");
  for (const sentence of ["没说等什么。", "没说谁在等谁。", "没有说是谁在停。", "并非没说是谁在等。"])
    expect(reflectionIssues(sentence, source)).toEqual([]);
  expect(reflectionIssues("没说是谁在等。", "她说“我等了一下”，不知念的是谁的台词。")).toEqual([]);
  expect(reflectionIssues("没说是谁在等。", "等了一下，车开了。")).toEqual([]);
});

describe("the trigger of a wait is not necessarily its object", () => {
  const input = "学琴时我把谱上一小节弹错了半年。现在听原曲，弹对的地方反倒让我等了一下。这个「错」在我听见的音乐里占什么位置？";
  it.each([
    "“让我等了一下”已经说明：被等住的是听见原曲的你，等的是原谱在该处到来时的那一下迟延。",
    "你等了一下，等的不是被弹错的那小节。",
    "等的是原谱",
    "等待的就是那段旋律。",
  ])("rejects a newly assigned or excluded object in %s", text => {
    expect(reflectionIssues(text, input)[0]).toContain("没有指定等待对象");
  });
  it.each([
    "等的是你，不是某个音。", "让你等的是弹对的地方。", "等的是哪一段", "你等的是错音吗？",
    "你等的是什么，原话没说。", "若你等的是旧旋律，仍需解释指法为何影响听觉。",
    "不能说你等的是错音。", "说你等的是错音没有依据。", "你等的是旧音还是原曲，尚不清楚。",
  ])("leaves open readings and known actors intact in %s", text => {
    expect(reflectionIssues(text, input)).toEqual([]);
  });
  it("does not discard an object supplied elsewhere by the author", () => {
    const text = "你等的是最后一声铃。";
    for (const source of ["他让我等了一下。我在等最后一声铃。", "铃声让我等了一下，直到最后一声铃。", "我等了一下最后一声铃。"])
      expect(reflectionIssues(text, source)).toEqual([]);
  });
});
