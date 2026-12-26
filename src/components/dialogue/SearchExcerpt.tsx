import { hitExcerpt, type SeedHit } from "@/features/retrieval/seedSearch";
import styles from "./SearchExcerpt.module.css";

export function SearchExcerpt({ hit }: { hit: SeedHit<unknown> }) {
  if (hit.field?.name === "标题" && !hit.scattered) return null;
  const excerpt = hitExcerpt(hit);
  if (!excerpt) return null;
  return <span className={styles.excerpt} data-search-excerpt>
    <span className={styles.origin}>{hit.scattered ? "分词匹配 · " : ""}{excerpt.name}</span>
    {excerpt.before}<mark>{excerpt.match}</mark>{excerpt.after}
  </span>;
}
