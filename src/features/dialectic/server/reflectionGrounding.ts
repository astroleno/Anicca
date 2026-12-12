/**
 * Only check concrete attributions in a reading of someone's experience.
 * The model still reviews interpretation, causality and the relation between
 * the two sources. A plausible scene in either source is not a user report.
 */
const directQuote = /(?:你|您|原文|原句)(?:在文中)?(?:写下|写道|写的|写|说过|说|提到|用了)(?:的是|了)?[：:，,\s]*[「“『"]([^」”』"\n]{2,100})[」”』"]/gu;
const actor = /(?:你们?|我们?|您|她们?|他们?|孩子|朋友|同伴|家人|同事|父亲|母亲|爸爸|妈妈)(?:此刻|当时|已经|正好|还在|正在|又|还|也|便|才|就|曾|先|开始|一直|突然|终于|慢慢地?){0,3}(?:在[^，。！？；、\n]{1,8}?)?(站着|坐着|躺着|蹲着|跪着|站在|坐在|躺在|蹲在|跪在|站起|坐下|蹲下|起身|停下|停住|停步|驻足|回头|转身|转过身|转过头|抬头|低头|仰头|点头|摇头|伸手|挥手|招手|推开|关上|走进|走出|跑向|跑到|抱住|拉住|握住|放开)/gu;
const notAnAssertion = /(?:假如|如果|假设|例如|若是|倘若|也许|可能|仿佛|好像|比方|想象|设想|不一定|没有|并非|不曾|未必|并未|未写|没写)/u;

function containsMotion(material: string, action: string) {
  if (material.includes(action)) return true;
  // Aspect and posture complement are not new actions by themselves.
  const root = action.replace(/[着在]$/u, "");
  if (root.length === 1) return new RegExp(`${root}(?:了|过|在|着|到|起|下|好|得|定|直)`, "u").test(material);
  return material.replace(/[了过]/gu, "").includes(root);
}

export function reflectionIssues(text: string, userMaterial: string): string[] {
  const issues = new Set<string>();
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
