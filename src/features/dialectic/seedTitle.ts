/// <reference lib="es2022.intl" />

const graphemes = typeof Intl.Segmenter === "function" ? new Intl.Segmenter("zh") : null;

/** Shorten only the display caption. Keep the original wording and mark unfinished phrases. */
export function seedTitle(label: string) {
  const text = label.trim().replace(/\s+/gu, " ");
  const clause = text.split(/[，。！？；：、,!?;…]/u, 1)[0].trim();
  const phrase = clause.length >= 2 ? clause : text;
  const chars = graphemes ? Array.from(graphemes.segment(phrase), part => part.segment) : Array.from(phrase);
  if (chars.length === 7 && /^我[在想能会要该可应]/u.test(phrase)) return chars.slice(1).join("");
  if (chars.length <= 6) return phrase;
  return chars.slice(0, 6).join("").trimEnd() + "…";
}
