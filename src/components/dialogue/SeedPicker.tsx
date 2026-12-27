"use client";

import { useMemo, useRef, useState } from "react";
import type { AniccaNode, Graph } from "@/types/anicca";
import { seedLabel } from "@/features/dialectic/seeds";
import { savedView, windowLabel, windowOf } from "@/features/perspectives/johari";
import { perspectiveLabel, seedPerspectiveLabel } from "@/features/perspectives/model";
import { polarityLabel } from "@/features/perspectives/polarity";
import { searchSeeds, seedSearchFields } from "@/features/retrieval/seedSearch";
import { sharedPassages } from "@/features/retrieval/sharedPassages";
import { PassageComparison, SearchExcerpt } from "./SearchExcerpt";
import styles from "./DialogueShell.module.css";

const PAGE_SIZE = 24;

function candidate(graph: Graph, node: AniccaNode) {
  const frame = savedView(node);
  const window = windowLabel(frame);
  const role = polarityLabel(node.meta?.polarity) || node.branchType || (node.meta?.annotation ? "批注" : "想法");
  const lens = window || (frame ? perspectiveLabel(frame) : seedPerspectiveLabel(node.meta?.perspective));
  return {
    id: node.id, role, region: windowOf(frame), parents: node.parents,
    title: [seedLabel(graph, node.id), window].filter(Boolean).join(" · "),
    fields: seedSearchFields(graph, node, role, lens)
  };
}

export function SeedPicker({ graph, node, companionId, busy, onPick }: {
  graph: Graph; node: AniccaNode; companionId?: string; busy: boolean; onPick(id: string): void;
}) {
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(PAGE_SIZE);
  const search = useRef<HTMLInputElement>(null);
  const current = candidate(graph, node);
  const options = useMemo(() => Object.values(graph.nodes)
    .filter(other => other.id !== node.id && other.text?.trim())
    .reverse().map(other => candidate(graph, other)), [graph, node.id]);
  const results = useMemo(() => searchSeeds(options, query, item => item.fields), [options, query]);
  const searching = Boolean(query.trim());
  const sections = useMemo(() => {
    if (searching) return [{ title: "", rows: results }];
    const companion = results.filter(hit => hit.item.id === companionId);
    const other = results.filter(hit => hit.item.id !== companionId);
    const cross = current.region ? other.filter(({ item }) => item.region && item.region !== current.region &&
      item.parents.some(id => node.parents.includes(id))) : [];
    const crossIds = new Set(cross.map(hit => hit.item.id));
    const remaining = other.filter(hit => !crossIds.has(hit.item.id));
    const byId = new Map(remaining.map(hit => [hit.item.id, hit]));
    const overlap = sharedPassages(node, remaining.map(hit => graph.nodes[hit.item.id]));
    const suggestions = overlap.map(({ id, terms }) => {
      const hit = byId.get(id)!;
      byId.delete(id);
      return { ...hit, terms };
    });
    return [
      { title: "本轮另一端", rows: companion },
      { title: "同一母题 · 其他视窗", rows: cross },
      { title: "两段都提到", rows: suggestions },
      { title: companion.length || cross.length || suggestions.length ? "其他想法" : "", rows: [...byId.values()] }
    ];
  }, [results, searching, companionId, current.region, graph, node]);

  const update = (value: string) => { setQuery(value); setLimit(PAGE_SIZE); };
  const clear = () => { update(""); search.current?.focus(); };
  let offset = 0;
  return <>
    <p className={styles.seedContextHint}>与「{current.title}」组合</p>
    {current.region ? <p className={styles.seedContextHint}>两边的假设分开看，合流后只沿用共同选择的角度。</p> : null}
    <input ref={search} className={styles.seedSearch} aria-label="搜索种子" placeholder="搜想法、原句或角度…" value={query}
      onChange={event => update(event.target.value)}
      onKeyDown={event => {
        if (event.key !== "Escape" || !query || event.nativeEvent.isComposing) return;
        event.stopPropagation(); event.preventDefault(); clear();
      }} />
    {searching && results.length ? <div className={styles.pickerCount}>
      <span role="status">找到 {results.length} 个想法</span>
      <button type="button" onClick={clear}>清空搜索</button>
    </div> : null}
    <div className={styles.seedPicker} role="group" aria-label="选择组合对象">
      {sections.map(({ title, rows }) => {
        const visible = rows.slice(0, Math.max(0, limit - offset));
        offset += rows.length;
        return visible.length ? <div className={styles.pickerSection} key={title}>
          {title ? <p className={styles.seedPickerHeading}>{title}</p> : null}
          {visible.map(hit => <button key={hit.item.id} type="button" disabled={busy} onClick={() => onPick(hit.item.id)}>
            <small>{hit.item.role}</small>
            <span>{hit.item.title}
              {!searching && hit.terms.length ? <span className={styles.sharedWords}>
                {hit.terms.map(word => "「" + word + "」").join(" ")}
              </span> : null}
              {!searching && hit.terms.length
                ? <PassageComparison current={node.text || ""} other={graph.nodes[hit.item.id].text || ""} term={hit.terms[0]} />
                : <SearchExcerpt hit={hit} />}
            </span>
          </button>)}
        </div> : null;
      })}
      {results.length > limit ? <button className={styles.pickerMore} type="button" onClick={() => setLimit(limit + PAGE_SIZE)}>
        查看更多 · 还剩 {results.length - limit} 个
      </button> : null}
      {!results.length ? options.length ? <div role="status"><p>没有找到匹配的种子，换个词试试。</p>
        <button type="button" onClick={clear}>清空搜索</button></div>
        : <p>还没有可组合的种子。可以先写一个想法，或裂变当前种子。</p> : null}
    </div>
  </>;
}
