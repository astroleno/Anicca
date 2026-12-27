import { excerptParts, hitExcerpts, passageExcerpt, type SeedHit } from "@/features/retrieval/seedSearch";
import styles from "./SearchExcerpt.module.css";

export function SearchExcerpt({ hit }: { hit: SeedHit<unknown> }) {
  return <>{hitExcerpts(hit).map((part, index) =>
    <span key={index} className={styles.excerpt} data-search-excerpt>
      <span className={styles.origin}>{hit.scattered && !index ? "分词匹配 · " : ""}{part.name}</span>
      {excerptParts(part, hit.terms).map(({ text, marked }, i) => marked ? <mark key={i}>{text}</mark> : text)}
    </span>)}</>;
}

/** Explain an optional pairing with the same literal detail in both passages. */
export function PassageComparison({ current, other, term }: { current: string; other: string; term: string }) {
  const excerpts = [current, other].map(text => passageExcerpt(text, term));
  if (excerpts.some(part => !part)) return null;
  return <>{excerpts.map((part, index) => part && <span key={index} className={styles.excerpt} data-search-excerpt>
    <span className={styles.origin}>{index ? "另一段" : "当前"}</span>
    {part.before}<mark>{part.match}</mark>{part.after}
  </span>)}</>;
}
