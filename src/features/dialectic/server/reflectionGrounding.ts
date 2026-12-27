/**
 * Only check concrete attributions in a reading of someone's experience.
 * The model still reviews interpretation, causality and the relation between
 * the two sources. A plausible scene in either source is not a user report.
 */
const directQuote = /(?:你|您|原文|原句)(?:在文中)?(?:写下|写道|写的|写|说过|说|提到|用了)(?:的是|了)?[：:，,\s]*[「“『"]([^」”』"\n]{2,100})[」”』"]/gu;
const actor = /(?:你们?|我们?|您|她们?|他们?|孩子|朋友|同伴|家人|同事|父亲|母亲|爸爸|妈妈)(?:此刻|当时|已经|正好|还在|正在|又|还|也|便|才|就|曾|先|开始|一直|突然|终于|慢慢地?){0,3}(?:在[^，。！？；、\n]{1,8}?)?(站着|坐着|躺着|蹲着|跪着|站在|坐在|躺在|蹲在|跪在|站起|坐下|蹲下|起身|停下|停住|停步|驻足|回头|转身|转过身|转过头|抬头|低头|仰头|点头|摇头|伸手|挥手|招手|推开|关上|走进|走出|跑向|跑到|抱住|拉住|握住|放开)/gu;
const notAnAssertion = /(?:假如|如果|假设|例如|若是|倘若|也许|可能|仿佛|好像|比方|想象|设想|不一定|没有|并非|不曾|未必|并未|未写|没写)/u;

// Only flag an explicit duration that moves between performing an action
// and perceiving it. Paraphrases, questions and deductions stay with the reviewer.
// “听了半年后才发现” reports a duration. “听了半年前的录音” and
// “听了半年后的录音” date the recording instead.
const timedAction = /(听|看|演奏|弹|唱|写|画|讲|说)(?:错|对)?了((半|[零一二三四五六七八九十百两\d]{1,5})个?(小时|分钟|年|月|周|天|秒))(?!前|后[的那这])/gu;
const perception = (verb: string) => verb === "听" || verb === "看";
const day = 86400;
const unitSeconds: Record<string, number> = { 秒: 1, 分钟: 60, 小时: 3600, 天: day, 周: 7 * day };

// Only rule out a paraphrase if the durations cannot overlap. Calendar
// months vary in length. Leave unfamiliar numerals to the semantic reviewer.
function durationRange(match: RegExpMatchArray) {
  const digits = match[3].replace(/两/gu, "二").replace(/[零一二三四五六七八九]/gu, n => String("零一二三四五六七八九".indexOf(n)));
  const count = digits === "半" ? .5 : Number(digits.replace(/^(\d?)十(\d?)$/u, (_, tens, ones) => (tens || "1") + (ones || "0")));
  if (!Number.isFinite(count)) return;
  const unit = match[4];
  if (unit === "年" || unit === "月") {
    const months = count * (unit === "年" ? 12 : 1);
    return [months * 28 * day, months * 31 * day];
  }
  const seconds = count * unitSeconds[unit];
  return [seconds, seconds];
}

export function durationIssues(text: string, userMaterial: string): string[] {
  const stated = [...userMaterial.matchAll(timedAction)].map(entry => ({
    action: entry[0], perceived: perception(entry[1]), span: durationRange(entry),
  }));
  if (!stated.length) return [];
  const issues = new Set<string>();
  for (const clause of text.split(/(?<=[。；！？!?\n])/u)) {
    if (/[?？]$/u.test(clause)) continue;
    for (const match of clause.matchAll(timedAction)) {
      const prefix = clause.slice(0, match.index);
      const after = clause.slice(match.index + match[0].length);
      if (notAnAssertion.test(prefix) || /若|假使|未说|并不|不是|不等于|不代表|不能|推不出|不足以|未曾|没(?:有)?说/u.test(prefix) ||
        /[“「『"][^”」』"]*$/u.test(prefix) || /^(?:的说法)?(?:没有依据|并无依据|是误读|不成立)/u.test(after)) continue;
      const span = durationRange(match);
      if (!span) continue;
      const perceived = perception(match[1]);
      // A supported reading only needs to be possible. To accuse a reading
      // of moving the time to another action, require equivalent durations.
      if (stated.some(({ perceived: kind, span: other }) =>
        kind === perceived && (!other || (other[0] <= span[1] && other[1] >= span[0])))) continue;
      const source = stated.find(({ perceived: kind, span: other }) =>
        kind !== perceived && other && other[0] === span[0] && other[1] === span[1]);
      if (!source) continue;
      issues.add("原话写的是“" + source.action + "”，不能据此写成“" + match[0] + "”。保留时长原来修饰的动作。");
    }
  }
  return [...issues];
}

export function reportedPause(passage: string) {
  return /(?:等|顿|迟疑|停|慢|愣|怔|迟|犹豫)(?:了|住了?)?(?:一下子?|一会儿?|片刻|一阵子?|一瞬间?)/u.exec(passage)?.[0];
}

// Keep the subject attached to the observation, even if the writer
// cannot tell what caused it. Do not resolve implicit or competing actors.
export function explicitPause(passage: string) {
  const matches = [...passage.matchAll(/(让我|使我|我)(等|停|顿|怔|愣|迟疑|犹豫)(?:了|住了?)?(?:一下子?|一会儿?|片刻|一阵子?|一瞬间?)/gu)];
  if (matches.length !== 1 || /["“「『][^"”」』]*$/u.test(passage.slice(0, matches[0].index))) return;
  const match = matches[0];
  return { quote: match[0], action: match[2] };
}

// A felt pause is not a measurement. Only flag explicit additions
// about the reported pause. Leave figurative language, comparisons and
// ambiguous causes to the independent reading review.
function precisionIssues(text: string, material: string): string[] {
  const vague = reportedPause(material);
  if (!vague) return [];
  const known = explicitPause(material);
  const issues = new Set<string>();
  if (known) {
    for (const denied of text.matchAll(/(?:没(?:有)?|未|不曾)(?:说|写|讲|说明|交代|提及)(?:清楚|清|明|出)?(?:了)?(?:到底|究竟)?(?:是)?谁(?:在)?(等|停|顿|怔|愣|迟疑|犹豫)(?!谁|的是|什么|着谁|候谁|你|我|他|她)/gu)) {
      if (denied[1] === known.action && !/不是|并非|不能说/u.test(text.slice(Math.max(0, denied.index! - 4), denied.index))) {
        issues.add("“" + known.quote + "”已写明动作属于叙述者。不要因解释未定就抹去已知的主语。");
      }
    }
  }
  const measured = /(?:等|顿|慢|停|愣|拖|迟|晚|早|延后|迟疑|停顿|等待|间隔|空白|晚到|延迟|相差)(?:了|有|出|整整|足足|长达|是|住){0,2}((?:半|[一二三四五六七八九十两\d]+)(?:个)?(?:节拍|拍|秒钟?|分钟|小节))(?!前|后[的那这]|摄|照|子)/gu;
  for (const line of text.split(/(?<=[。！？!?；\n])/u)) {
    if (/[?？]$/u.test(line)) continue;
    for (const hit of line.matchAll(measured)) {
      const before = line.slice(0, hit.index);
      const after = line.slice(hit.index! + hit[0].length);
      // A local negation ("没有停在…，它让…") does not negate
      // the next assertion. A conditional can still govern both clauses.
      const clause = before.slice(Math.max(before.lastIndexOf("，"), before.lastIndexOf(",")) + 1);
      if (material.includes(hit[1]) || notAnAssertion.test(clause) ||
        /(?:若|假如|如果|假设|假使|倘使|例如|譬如|比方|设想|想象|也许|可能|仿佛|好像)/u.test(before) ||
        /(?:并不|不是|不等于|不代表|不能|推不出|未说|未写|没说|无从|并非|并未)/u.test(clause) ||
        /^(?:[”」’』"])?(?:只是比喻|的说法)?(?:没有依据|并无依据|是误读|不成立)/u.test(after)) continue;
      issues.add("原话只写“" + vague + "”，没有量出“" + hit[1] + "”。保留感受，删去自行添加的时值。");
    }
  }
  return [...issues];
}

function containsMotion(material: string, action: string) {
  if (material.includes(action)) return true;
  // Aspect and posture complement are not new actions by themselves.
  const root = action.replace(/[着在]$/u, "");
  if (root.length === 1) return new RegExp(`${root}(?:了|过|在|着|到|起|下|好|得|定|直)`, "u").test(material);
  return material.replace(/[了过]/gu, "").includes(root);
}

export function reflectionIssues(text: string, userMaterial: string): string[] {
  const issues = new Set([...durationIssues(text, userMaterial), ...precisionIssues(text, userMaterial)]);
  for (const [, quote] of text.matchAll(directQuote)) {
    if (!userMaterial.includes(quote)) issues.add(`“${quote}”没有出现在用户原话中。直接引语逐字照录，转述不能冒充原话。`);
  }
  for (const sentence of text.split(/(?<=[。？！!?；\n])/u)) {
    if (/[?？][”」』"]?$/u.test(sentence)) continue;
    for (const match of sentence.matchAll(actor)) {
      const prefix = sentence.slice(0, match.index).split(/[，,：:]/u).pop() ?? "";
      const after = sentence.slice(match.index! + match[0].length);
      if (notAnAssertion.test(prefix) || containsMotion(userMaterial, match[1])) continue;
      if (match[1] === "站在" && /^(?:另一个|不同|同一|对方|自己|彼此|双方|他人|读者|作者|各自)?的?(?:立场|视角|角度|位置上看|一边)/u.test(after)) continue;
      issues.add(`“${match[0]}”给人物增加了原话未说明的动作或姿势。删去这个细节，保留原话已经写出的部分。`);
    }
  }
  return [...issues];
}
