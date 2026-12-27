import { foldSearchText, hitExcerpt, hitExcerpts, type SeedHit } from "@/features/retrieval/seedSearch";
import styles from "./SearchExcerpt.module.css";

export function SearchExcerpt({ hit }: { hit: SeedHit<unknown> }) {
  return <>{hitExcerpts(hit).map(({ name, before, match, after }, index) =>
    <span key={index} className={styles.excerpt} data-search-excerpt>
      <span className={styles.origin}>{hit.scattered && !index ? "分词匹配 · " : ""}{name}</span>
      {before}<mark>{match}</mark>{after}
    </span>)}</>;
}

/** Explain an optional pairing with the same literal detail in both passages. */
export function PassageComparison({ current, other, term }: { current: string; other: string; term: string }) {
  const excerpts = [current, other].map(text => hitExcerpt({
    item: null, score: 0, field: { name: "正文", text, folded: foldSearchText(text) },
    terms: [foldSearchText(term)], scattered: false
  }, 14));
  if (excerpts.some(part => !part)) return null;
  return <>{excerpts.map((part, index) => part && <span key={index} className={styles.excerpt} data-search-excerpt>
    <span className={styles.origin}>{index ? "另一段" : "当前"}</span>
    {part.before}<mark>{part.match}</mark>{part.after}
  </span>)}</>;
}
