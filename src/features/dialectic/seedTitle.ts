/// <reference lib="es2022.intl" />

const graphemes = typeof Intl.Segmenter === "function" ? new Intl.Segmenter("zh") : null;
const words = graphemes && new Intl.Segmenter("zh", { granularity: "word" });

/** Keep the author's words, including the subject and any negation. The wider
 * focus label may fit a complete thought that a satellite has to abbreviate. */
export function seedTitle(label: string, limit = 7) {
  const text = label.trim().replace(/\s+/gu, " ");
  const clause = text.split(/[，。！？；：、,!?;…]/u, 1)[0].trim();
  const phrase = clause.length >= 2 ? clause : text;
  const chars = graphemes ? Array.from(graphemes.segment(phrase), part => part.segment) : Array.from(phrase);
  if (chars.length <= limit) return phrase;

  const prefix = chars.slice(0, limit - 1).join("");
  // Fall back to a grapheme boundary for very long words or older browsers.
  let cut = prefix;
  if (words) {
    for (const { index } of words.segment(phrase)) {
      if (index > prefix.length) break;
      if (index >= 3) cut = phrase.slice(0, index);
    }
  }
  const clean = cut.trimEnd().replace(/(?:是否应该|应不应该|该不该|能不能|要不要|可不可以|是不是|有没有|是否|这个|那个|还是|或者|就不?|[的与和把这那])$/u, "");
  return (clean.length >= 2 ? clean : prefix.trimEnd()) + "…";
}
