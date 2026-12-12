import type { AniccaNode, Graph } from "@/types/anicca";
import { readUnderstandingChange, type DeferredSynthesis } from "@/features/dialectic/meaning";
import { seedLabel, writtenOrigins } from "@/features/dialectic/seeds";
import { readNovelty } from "@/features/dialectic/novelty";
import { passageNoteGroups, type AnnotationTarget } from "@/features/dialectic/inquiry";
import styles from "./SeedMeaning.module.css";

export function PassageNotes({ node, graph, onPick, busy, onWrite, onReadTogether }: {
  node: AniccaNode; graph: Graph; onPick(id: string): void; busy: boolean;
  onWrite?(target: AnnotationTarget): void; onReadTogether?(first: string, last: string): void;
}) {
  const groups = passageNoteGroups(graph, node);
  if (!groups.length) return null;
  const count = groups.reduce((total, group) => total + group.entries.length, 0);
  return <details className={styles.originals} data-seed-meaning>
    <summary>我的批注 · {count}</summary>
    {groups.map(({ note, entries, first, last, comparable, occurrence }) => <section key={first.id} className={styles.noteGroup}>
      <blockquote>{occurrence ? <span className={styles.occurrence}>第 {occurrence} 处</span> : null}{note.quote}</blockquote>
      {entries.map(entry => <button key={entry.id} className={styles.annotation} type="button" onClick={() => onPick(entry.id)}>
        {Number.isFinite(entry.at) ? <time dateTime={new Date(entry.at).toISOString()}>
          {new Date(entry.at).toLocaleString("zh-CN", { dateStyle: "medium", timeStyle: "short", hour12: false })}
        </time> : null}
        <strong>{entry.text}</strong>
      </button>)}
      <div className={styles.sources}>
        {onWrite && note.quoteStart !== undefined ? <button type="button" disabled={busy} onClick={() => onWrite(note)}>再写一条批注</button> : null}
        {comparable && onReadTogether ? <button type="button" disabled={busy} onClick={() => onReadTogether(first.id, last.id)}>
          {entries.length === 2 ? "合读这两次批注" : "合读最早和最近的批注"}
        </button> : null}
      </div>
      {comparable && onReadTogether ? <small>合读会将这两条批注、原句和相关上文发给模型。</small> : null}
    </section>)}
  </details>;
}

export function OriginalThoughts({ graph, resultId, onPick }: { graph: Graph; resultId: string; onPick(id: string): void }) {
  const ids = writtenOrigins(graph, resultId);
  if (!ids.length) return null;
  return <details className={styles.originals} data-seed-meaning>
    <summary>回看原句{ids.length > 1 ? ` · ${ids.length}` : ""}</summary>
    {ids.map(id => {
      const node = graph.nodes[id];
      return <blockquote key={id}>
        <p>{node.text}</p>
        <button type="button" onClick={() => onPick(id)} aria-label={`回到想法「${seedLabel(graph, id)}」`}>
          {Number.isFinite(Date.parse(node.createdAt)) ? <time dateTime={node.createdAt}>{new Date(node.createdAt).toLocaleDateString("zh-CN")}</time> : null}
          回到这颗想法<span aria-hidden="true"> ↗</span>
        </button>
      </blockquote>;
    })}
  </details>;
}

export function UnderstandingChange({ node, graph, onPick, onReframe, compact = false }: { node: AniccaNode | undefined; graph?: Graph; onPick?(id: string): void; onReframe?(): void; compact?: boolean }) {
  const change = readUnderstandingChange(node?.meta?.change);
  const novelty = readNovelty(node?.meta?.novelty);
  if (novelty?.status === "unchecked") return null;
  if (novelty?.status === "revisit") {
    const { sourceId, sourceEvidence, resultEvidence } = novelty;
    const earlier = sourceId && graph?.nodes[sourceId];
    if (!graph || !earlier || !sourceEvidence || !resultEvidence ||
        !earlier.text?.includes(sourceEvidence) || !node?.text?.includes(resultEvidence)) return null;
    const title = seedLabel(graph, earlier.id);
    const comparison = <>
      <div className={styles.comparison} aria-label="对照两处原文" role="group">
        <div><span>此前 · {title}</span><blockquote>{sourceEvidence}</blockquote></div>
        <div><span>这次</span><blockquote>{resultEvidence}</blockquote></div>
      </div>
      <div className={styles.actions}>
        {onPick ? <button type="button" onClick={() => onPick(earlier.id)}>回看「{title}」</button> : null}
        {onReframe ? <button type="button" onClick={onReframe}>换个角度展开</button> : null}
      </div>
    </>;
    return compact ? <details className={`${styles.change} ${styles.compact}`} aria-label="与此前想法的联系" data-seed-meaning data-reading-summary>
      <summary><span>与此前相近</span><span className={styles.preview}>{novelty.reason}</span></summary>
      {comparison}
    </details> : <aside className={styles.change} aria-label="与此前想法的联系" data-seed-meaning>
      <span>与此前相近</span><p>{novelty.reason}</p>{comparison}
    </aside>;
  }
  if (!change) return null;
  const label = node?.meta?.inquiry ? "这次追问澄清" : node?.meta?.polarity ? "这个角度看见" : node?.branchType === "正" ? "向前一步"
    : node?.branchType === "反" ? "重新看前提" : "新的联系";
  if (compact) return <details className={`${styles.change} ${styles.compact}`} aria-label="这一步的理解变化" data-seed-meaning data-reading-summary>
    <summary><span>{label}</span><span className={styles.preview}>{change}</span></summary>
  </details>;
  return <aside className={styles.change} aria-label="这一步的理解变化" data-seed-meaning>
    <span>{label}</span><p>{change}</p>
  </aside>;
}

export function DeferredEncounter({ encounter, graph, busy, onPick, onContinue, onDismiss }: {
  encounter: DeferredSynthesis; graph: Graph; busy: boolean;
  onPick(id: string): void; onContinue?(): void; onDismiss?(): void;
}) {
  return <section className={styles.encounter} aria-label="暂不融合" data-testid="deferred-encounter" data-seed-meaning>
    <h3>让两个想法先各自生长</h3>
    <div className={styles.sources}>{encounter.sourceNodeIds.map((id, index) =>
      <button type="button" key={id} onClick={() => onPick(encounter.sourceInstanceIds?.[index] || id)}>{seedLabel(graph, id)}</button>)}</div>
    <p>{encounter.reason}</p>
    <p className={styles.question}>{encounter.question}</p>
    {encounter.connectionInput ? <details><summary>这次补充的联系</summary><p>{encounter.connectionInput}</p></details> : null}
    <div className={styles.actions}>
      {onContinue ? <button type="button" disabled={busy} onClick={onContinue}>补充联系</button> : null}
      {onDismiss ? <button type="button" onClick={onDismiss}>分别继续</button> : null}
    </div>
  </section>;
}
