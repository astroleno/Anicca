"use client";

import { useState } from "react";
import { fissionPair, fissionRounds, seedLabel } from "@/features/dialectic/seeds";
import { readingEvidence } from "@/features/dialectic/readingEvidence";
import { JOHARI_REGIONS, savedView, windowFrame, windowLabel, windowOf, windowQuestion, type JohariRegion } from "@/features/perspectives/johari";
import { perspectiveLabel, type ThinkingSpace } from "@/features/perspectives/model";
import type { Graph } from "@/types/anicca";
import dialogue from "./DialogueShell.module.css";
import styles from "./WindowStudy.module.css";

type Reader = { graph: Graph; nodeId: string; onPick(id: string): void };

export function ReadingComparison({ graph, nodeId, onPick, onFollow }: Reader & {
  onFollow?(id: string, quote: string, button: HTMLButtonElement): void;
}) {
  const reading = readingEvidence(graph, nodeId);
  if (!reading) return null;
  const { first, second, synthesis, evidence } = reading;
  const { uses, consequence, target } = evidence;
  const together = uses && uses[0] === uses[1] ? uses[0] : undefined;
  // When both sources meet in one sentence, display that exact passage once.
  // Missing or stale mappings must not imply that we verified a particular use.
  const sharedConclusion = together === consequence;
  const conclusion = sharedConclusion ? "两处原文合在这一句" : "合流后的判断";
  return <details className={styles.disclosure} data-seed-meaning data-reading-comparison>
    <summary>{synthesis ? "合流前后" : "正反的分歧"}</summary>
    <div className={styles.passages}>
      {[first, second].map((node, index) => {
        const name = [node.branchType || "想法", windowLabel(savedView(node)), seedLabel(graph, node.id)].filter(Boolean).join(" · ");
        const quote = index ? target || evidence.second : evidence.first;
        const linked = uses?.[index];
        return <div key={node.id} className={synthesis ? styles.source : undefined}>
          {node.id === nodeId ? <span>{name}</span> : <button type="button" data-evidence-source={node.id}
            onClick={event => onFollow ? onFollow(node.id, quote, event.currentTarget) : onPick(node.id)}>
              {synthesis && <span aria-hidden="true" className={dialogue.readingSatelliteDrop} data-branch={node.branchType} />}
              {name} ↗
            </button>}
          <blockquote>{!synthesis && <span className={styles.role}>{index ? target ? "回应" : "前提" : "判断"}</span>}{quote}</blockquote>
          {index && target && !target.includes(evidence.second) ?
            <blockquote><span className={styles.role}>前提</span>{evidence.second}</blockquote> : null}
          {linked && !together && linked === consequence ?
            <p className={styles.correspondence}><span>对应下方的合流判断</span></p> : null}
          {linked && !together && linked !== quote && linked !== consequence ?
            <p className={styles.correspondence}><span>对应合文</span>{linked}</p> : null}
        </div>;
      })}
      {together && together !== consequence ?
        <p className={styles.correspondence}><span>两段合在这一句</span>{together}</p> : null}
      {(synthesis || (!evidence.second.includes(consequence) && !target?.includes(consequence))) ? <div>
        <span className={synthesis ? styles.result : undefined}>{synthesis ? conclusion : "反 · 推论怎样改变"}</span><blockquote>{consequence}</blockquote>
      </div> : null}
    </div>
  </details>;
}

type StudyProps = Reader & { frame: ThinkingSpace; busy: boolean; onSplit(frame: ThinkingSpace): void };

export function WindowStudy(props: StudyProps) {
  const [open, setOpen] = useState(false);
  return <details className={styles.disclosure} data-seed-meaning onToggle={event => {
    const element = event.currentTarget;
    setOpen(element.open);
    if (element.open) requestAnimationFrame(() => {
      if (element.isConnected && element.open) element.scrollIntoView?.({ block: "start" });
    });
  }}>
    <summary>乔哈里视窗<span>换个角度推演</span></summary>
    {open ? <WindowChoices key={JSON.stringify(props.frame.focus)} {...props} /> : null}
  </details>;
}

function WindowChoices({ graph, nodeId, frame, busy, onPick, onSplit }: StudyProps) {
  const [region, setRegion] = useState<JohariRegion | undefined>(() => windowOf(frame));
  const [axisId, setAxisId] = useState("horizon");
  const [choices, setChoices] = useState<Record<string, number>>({});
  const base = windowFrame(frame, region || JOHARI_REGIONS[0]);
  const extras = base.axes.slice(2);
  const axis = extras.find(item => item.id === axisId) || extras[0];
  const selected = { ...base.focus };
  for (const item of extras) {
    if (choices[item.id] === 0) delete selected[item.id];
    else if (choices[item.id]) selected[item.id] = choices[item.id];
  }
  const request = { ...base, focus: selected };
  const extraLabel = perspectiveLabel({ ...request, axes: extras });
  const root = fissionPair(graph, nodeId)?.sourceId;
  const previous = fissionRounds(graph, nodeId).flatMap(pair => {
    const label = windowLabel(savedView(graph.nodes[pair.firstId]));
    return label ? [{ ...pair, label }] : [];
  }).reverse();
  return <div className={styles.choices}>
    <p>先选一种假设，看看同一个问题还能怎么理解。</p>
    <div className={styles.windows} role="group" aria-label="选择乔哈里区域">
      {JOHARI_REGIONS.map(item => <button type="button" key={item.label} aria-pressed={region === item}
        onClick={() => setRegion(item)}>
        <strong>{item.label}</strong><small>{item.self > 0 ? "我知道" : "我不知"} · {item.others > 0 ? "他人知道" : "他人不知"}</small>
      </button>)}
    </div>
    {region ? <p className={styles.question} aria-live="polite">{windowQuestion(request)}</p> : null}
    {axis ? <div className={styles.axes}>
      <select aria-label="交叉维度" value={axis.id} onChange={event => setAxisId(event.target.value)}>
        {extras.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
      </select>
      {([-1, 1] as const).map(pole => {
        const active = Math.sign(selected[axis.id]) === pole;
        return <button type="button" key={pole} aria-pressed={active}
          onClick={() => setChoices({ ...choices, [axis.id]: active ? 0 : pole })}>{pole === -1 ? axis.negative : axis.positive}</button>;
      })}
    </div> : null}
    <div className={styles.run}>
      <span>{[region?.label || "请选择区域", extraLabel].filter(Boolean).join(" · ")}</span>
      <button type="button" disabled={busy || !region} onClick={() => onSplit(request)}>从这里推演正反</button>
    </div>
    <p>仅用于这一次推演，正反都从所选角度出发。</p>
    {root ? <button type="button" className={styles.link} onClick={() => onPick(root)}>回到「{seedLabel(graph, root)}」换窗</button> : null}
    {previous.length ? <details className={styles.history}>
      <summary>这颗想法的视窗记录 · {previous.length}</summary>
      {previous.map(pair => <div key={pair.firstId}><span>{pair.label}</span>
        <button type="button" aria-label={`读正 · ${seedLabel(graph, pair.firstId)}`} onClick={() => onPick(pair.firstId)}>正</button>
        <button type="button" aria-label={`读反 · ${seedLabel(graph, pair.secondId)}`} onClick={() => onPick(pair.secondId)}>反</button>
      </div>)}
    </details> : null}
  </div>;
}
