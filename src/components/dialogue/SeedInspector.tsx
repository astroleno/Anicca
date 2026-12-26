"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { Graph, SeedInstances } from "@/types/anicca";
import type { DialogueStageNode } from "@/features/dialectic/viewModel";
import { seedLabel } from "@/features/dialectic/seeds";
import { conceptInstances, sourceInstances, seedConceptId } from "@/features/dialectic/seedInstances";
import { defaultThinkingSpace, normalizeSeedPerspective, perspectiveLabel, seedPerspectiveLabel, type ThinkingSpace } from "@/features/perspectives/model";
import { normalizePolarityOrigin, polarityAxis, polarityLabel } from "@/features/perspectives/polarity";
import styles from "./DialogueShell.module.css";
import { deferredSyntheses, readUnderstandingChange } from "@/features/dialectic/meaning";
import { DeferredEncounter, OriginalThoughts, PassageNotes, UnderstandingChange } from "./SeedMeaning";
import { SeedPassage } from "./SeedPassage";
import { inquiryLabel, readAnnotation, readInquiryOrigin, resolveInquiryQuoteStart, type PassageTarget } from "@/features/dialectic/inquiry";
import { readNovelty } from "@/features/dialectic/novelty";
import type { ReadingPosition } from "@/lib/persist/readingState";
import { captureReadingPosition, restoreReadingPosition, revealPassageSelection } from "./readingPosition";
import { ReadingComparison, WindowStudy } from "./WindowStudy";
import { windowLabel } from "@/features/perspectives/johari";
import { SeedPicker } from "./SeedPicker";
import { ReadingJump } from "./ReadingJump";
import { SeedPrimaryActions } from "./SeedPrimaryActions";
import { resolveSeedExpansionFrame } from "@/features/perspectives/seedExpansionFrame";

export type InquiryReadingReturn = Pick<PassageTarget, "sourceNodeId" | "quote" | "quoteStart">;

export type ComparisonAnchor = { sourceId: string; top: number };

export function SeedInspector({ graph, nodeId, onFollowEvidence, comparisonAnchor, readingBack, onCancelCombine, instanceId = nodeId, instances = {}, space = defaultThinkingSpace(), combining, busy, activeDeferredId, onContinueDeferred, onClose, onSplit, onExpandPolarity, onWrite, onCombine, onReadTogether, onPick, onCreateInstance, onRemoveInstance, onExpandSources, onInquiry, inquiryTarget, inquiryComposer, inquiryReturn, onReturnToInquirySource, companionId, getReadingPosition, onRememberPosition, onReadingIntent, onReadNewResponse, readingSatellites, polarityRequest = 0, polarityAnchor, useCurrentAngle: controlledAngle, onUseCurrentAngleChange }: {
  graph: Graph; nodeId: string; combining: boolean; busy: boolean;
  instanceId?: string; instances?: SeedInstances;
  space?: ThinkingSpace;
  activeDeferredId?: string | null;
  onContinueDeferred?(id: string): void;
  onClose(): void; onSplit(frame?: ThinkingSpace): void; onWrite(): void; onCombine(): void; onPick(id: string): void;
  onReadTogether?(first: string, last: string): void;
  onExpandPolarity?(axisId: string, frame: ThinkingSpace): void;
  onInquiry?(target: PassageTarget): void;
  inquiryTarget?: PassageTarget; inquiryComposer?: ReactNode; companionId?: string;
  onFollowEvidence?(instanceId: string, target: InquiryReadingReturn, anchor: ComparisonAnchor): void;
  comparisonAnchor?: ComparisonAnchor;
  readingBack?: { label: string; follow(): void };
  onCancelCombine?(): void;
  inquiryReturn?: InquiryReadingReturn; onReturnToInquirySource?(target: InquiryReadingReturn): void;
  getReadingPosition?(id: string): ReadingPosition | undefined; onRememberPosition?(id: string, position: ReadingPosition): void;
  onReadingIntent?(): void; onReadNewResponse?(): void;
  readingSatellites?: readonly DialogueStageNode[];
  polarityRequest?: number; polarityAnchor?: { x: number; y: number };
  useCurrentAngle?: boolean; onUseCurrentAngleChange?(current: boolean): void;
  onCreateInstance?(): void; onRemoveInstance?(): void; onExpandSources?(): void;
}) {
  const [picker, setPolarityOpen] = useState<boolean | { x: number; y: number }>(false);
  const polarityOpen = Boolean(picker);
  const nearSeed = typeof picker === "object";
  const [axisId, setAxisId] = useState("");
  const [localUseCurrentAngle, setLocalUseCurrentAngle] = useState(false);
  const useCurrentAngle = controlledAngle ?? localUseCurrentAngle;
  const setUseCurrentAngle = (current: boolean) => { setLocalUseCurrentAngle(current); onUseCurrentAngleChange?.(current); };
  const [selectionActive, setSelectionActive] = useState(false);
  const [selectionRequest, setSelectionRequest] = useState(0);
  const [choosingSentence, setChoosingSentence] = useState(false);
  const selecting = selectionActive || Boolean(inquiryTarget);
  const inspectorRef = useRef<HTMLElement | null>(null);
  const polarityButtonRef = useRef<HTMLButtonElement>(null);
  const lastPolarityRequest = useRef(0);
  const readingPositionRef = useRef<ReadingPosition>({ scrollTop: 0 });
  const wasChoosingRef = useRef(false);
  const wasInlineRef = useRef(Boolean(inquiryComposer));
  useLayoutEffect(() => {
    const panel = inspectorRef.current;
    if (!panel) return;
    const toggled = (event: Event) => {
      if (event.target instanceof HTMLElement && event.target.matches("[data-reading-summary]"))
        restoreReadingPosition(panel, readingPositionRef.current);
    };
    panel.addEventListener("toggle", toggled, true);
    return () => panel.removeEventListener("toggle", toggled, true);
  }, [nodeId]);
  useLayoutEffect(() => {
    if (polarityRequest && polarityRequest !== lastPolarityRequest.current) {
      if (inspectorRef.current) readingPositionRef.current = captureReadingPosition(inspectorRef.current);
      setPolarityOpen(polarityAnchor ?? true);
    }
    lastPolarityRequest.current = polarityRequest;
  }, [polarityRequest, polarityAnchor]);
  useLayoutEffect(() => {
    const frame = inspectorRef.current?.parentElement;
    const drawer = frame?.parentElement;
    if (typeof picker !== "object" || !frame || !drawer) return;
    // Measure the unanimated column. The drawer itself moves briefly as the seed opens.
    const place = () => {
      const half = frame.offsetHeight / 2;
      const room = Math.max(0, (drawer.offsetHeight - frame.offsetHeight) / 2);
      const above = picker.y - drawer.offsetTop;
      const side = above >= frame.offsetHeight + 12 ? -1 : 1;
      const y = above - drawer.offsetHeight / 2 + side * (half + 12);
      const edge = Math.max(0, (window.innerWidth - frame.offsetWidth) / 2 - 16);
      const x = picker.x - window.innerWidth / 2;
      frame.style.translate = Math.max(-edge, Math.min(edge, x)) + "px " + Math.max(-room, Math.min(room, y)) + "px";
    };
    place();
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(place) : null;
    observer?.observe(frame);
    observer?.observe(drawer);
    window.addEventListener("resize", place);
    return () => {
      frame.style.removeProperty("translate");
      observer?.disconnect();
      window.removeEventListener("resize", place);
    };
  }, [picker]);
  useLayoutEffect(() => {
    const panel = inspectorRef.current;
    if (!panel || combining) return;
    readingPositionRef.current = inquiryReturn && !comparisonAnchor ? { scrollTop: 0 } : getReadingPosition?.(nodeId) || { scrollTop: 0 };
    const marker = panel.querySelector<HTMLElement>("[data-inquiry-return-offset]");
    const comparison = panel.querySelector<HTMLDetailsElement>("[data-reading-comparison]");
    const source = comparisonAnchor && comparison && Array.from(comparison.querySelectorAll<HTMLButtonElement>("[data-evidence-source]"))
      .find(button => button.dataset.evidenceSource === comparisonAnchor.sourceId);
    if (comparison && source) comparison.open = true;
    let placedScrollTop = panel.scrollTop;
    const restore = () => {
      if (source?.isConnected && comparisonAnchor) {
        const top = source.getBoundingClientRect().top - panel.getBoundingClientRect().top;
        const limit = Math.max(0, panel.clientHeight - source.offsetHeight);
        panel.scrollTop += top - Math.min(limit, Math.max(0, comparisonAnchor.top));
        readingPositionRef.current = captureReadingPosition(panel);
      } else if (marker?.isConnected) {
        const top = marker.getBoundingClientRect().top - panel.getBoundingClientRect().top;
        panel.scrollTop += top - Math.min(80, panel.clientHeight / 4);
        readingPositionRef.current = captureReadingPosition(panel);
      } else {
        restoreReadingPosition(panel, readingPositionRef.current);
        const field = panel.querySelector<HTMLTextAreaElement>("[data-passage-selection] textarea");
        if (field) revealPassageSelection(field);
      }
      placedScrollTop = panel.scrollTop;
    };
    restore();
    if (inquiryReturn || comparisonAnchor) (source || marker || panel.querySelector<HTMLElement>("h2"))?.focus({ preventScroll: true });
    let disposed = false, interacted = false, frame = 0;
    const interact = () => { interacted = true; };
    const scrolled = () => { if (Math.abs(panel.scrollTop - placedScrollTop) > 1) interact(); };
    const afterLayout = () => {
      if (disposed || interacted || panel.dataset.mode !== "read") return;
      restore();
    };
    frame = requestAnimationFrame(afterLayout);
    // Font metrics may arrive after the first paint. Never move text after a
    // reader has started interacting with it.
    void document.fonts?.ready.then(() => { if (!disposed && !interacted) { cancelAnimationFrame(frame); frame = requestAnimationFrame(afterLayout); } });
    panel.addEventListener("pointerdown", interact, true); panel.addEventListener("wheel", interact, true); panel.addEventListener("keydown", interact, true);
    if (inquiryReturn || comparisonAnchor) panel.addEventListener("scroll", scrolled);
    return () => {
      disposed = true; cancelAnimationFrame(frame);
      panel.removeEventListener("pointerdown", interact, true); panel.removeEventListener("wheel", interact, true); panel.removeEventListener("keydown", interact, true);
      if (inquiryReturn || comparisonAnchor) panel.removeEventListener("scroll", scrolled);
      onRememberPosition?.(nodeId, readingPositionRef.current);
    };
  }, [nodeId, combining, getReadingPosition, inquiryReturn, comparisonAnchor, onRememberPosition]);
  useLayoutEffect(() => {
    const panel = inspectorRef.current;
    if (!panel) return;
    if (polarityOpen) {
      panel.scrollTop = 0;
      panel.querySelector<HTMLElement>("h2")?.focus({ preventScroll: true });
    } else if (wasChoosingRef.current) {
      restoreReadingPosition(panel, readingPositionRef.current);
      polarityButtonRef.current?.focus({ preventScroll: true });
    }
    wasChoosingRef.current = polarityOpen;
  }, [polarityOpen]);
  useLayoutEffect(() => {
    if (wasInlineRef.current && !inquiryComposer && inspectorRef.current) {
      // Removing the completed inline question must not move the line being read.
      restoreReadingPosition(inspectorRef.current, readingPositionRef.current);
    }
    wasInlineRef.current = Boolean(inquiryComposer);
  }, [inquiryComposer]);
  const node = graph.nodes[nodeId];
  if (!node) return null;
  const perspective = normalizeSeedPerspective(node.meta?.perspective);
  const rawInquiry = node.meta?.inquiry;
  const note = readAnnotation(node.meta?.annotation, graph);
  const inquiry = readInquiryOrigin(rawInquiry && { ...rawInquiry, quoteStart: undefined });
  const inquirySource = inquiry && graph.nodes[inquiry.sourceNodeId];
  const quotedOffset = inquirySource?.text && inquiry ? resolveInquiryQuoteStart(inquirySource.text, {
    quote: inquiry.quote, quoteStart: rawInquiry?.quoteStart
  }) : undefined;
  const origin = normalizePolarityOrigin(node.meta?.polarity);
  const originAxis = origin ? polarityAxis(origin) : null;
  const { capturedFrame, frame: expansionFrame, differs: frameDiffers } = resolveSeedExpansionFrame(node, space, useCurrentAngle);
  const chosenAxis = expansionFrame.axes.find(axis => axis.id === axisId) || expansionFrame.axes[0];
  const otherAngles = chosenAxis ? perspectiveLabel({ ...expansionFrame,
    focus: Object.fromEntries(Object.entries(expansionFrame.focus).filter(([id]) => id !== chosenAxis.id)) }) : "";
  const continuationLens = windowLabel(expansionFrame) || perspectiveLabel(expansionFrame);
  const lens = seedPerspectiveLabel(perspective);
  const axes = perspective?.axes.filter(axis => Math.abs(axis.value) > .1) || [];
  const copies = conceptInstances(instances, nodeId);
  const sources = sourceInstances(graph, instances, instanceId);
  const encounters = deferredSyntheses(graph, nodeId).filter(item => !item.resolvedNodeId).map(item => ({ ...item,
    sourceInstanceIds: item.sourceNodeIds.map((id, index) => {
      const saved = item.sourceInstanceIds?.[index];
      return saved && seedConceptId(graph, instances, saved) === id ? saved : id;
    }) as [string, string]
  }));
  const activeEncounter = encounters.find(item => item.id === activeDeferredId);
  const novelty = readNovelty(node.meta?.novelty);
  const continuationText = (novelty?.status !== "unchecked" && novelty?.status !== "revisit" ? readUnderstandingChange(node.meta?.change) : undefined)
    || node.meta?.summary || seedLabel(graph, nodeId);
  const expansionControls = <div className={styles.seedContinuation} aria-label="接着这个想法展开">
    {polarityOpen ? (!nearSeed && <p className={styles.seedExpansionAnchor}>围绕「{continuationText}」</p>) :
      <SeedPrimaryActions disabled={busy || !node.text?.trim()} onSplit={() => onSplit(expansionFrame)} onCombine={onCombine}
        polarityRef={polarityButtonRef} polarityOpen={polarityOpen}
        onPolarity={onExpandPolarity ? () => { if (inspectorRef.current) readingPositionRef.current = captureReadingPosition(inspectorRef.current); setPolarityOpen(true); } : undefined} />}
    {!polarityOpen ? <div className={styles.seedActions}>
      {node.text?.trim() ? <WindowStudy graph={graph} nodeId={nodeId} frame={expansionFrame}
        busy={busy} onPick={onPick} onSplit={onSplit} /> : null}
      {onCreateInstance ? <button type="button" aria-label="分身" title="分身" disabled={busy || !node.text?.trim()} onClick={onCreateInstance}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="12" r="6.5" /><circle cx="15" cy="12" r="6.5" /></svg>
      </button> : null}
      <button type="button" aria-label="继续写" title="继续写" disabled={busy} onClick={onWrite}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7M10 14l.6-3 8-8a1.7 1.7 0 0 1 2.4 2.4l-8 8Z" /></svg>
      </button>
      {instanceId !== nodeId && onRemoveInstance ? <button type="button" disabled={busy} onClick={onRemoveInstance}>收起这个分身</button> : null}
    </div> : null}
    {capturedFrame && (continuationLens || frameDiffers) ? <p className={styles.seedLensHint}>
      {continuationLens ? `从「${continuationLens}」继续` : useCurrentAngle ? "当前入口未限定极性" : "沿用原来的入口，未限定极性"}
      {frameDiffers ? <button type="button" disabled={busy} onClick={() => setUseCurrentAngle(!useCurrentAngle)}>
        {useCurrentAngle ? "用种子原来的角度" : "改用当前角度"}</button> : null}
    </p> : null}
    {!expansionFrame.axes.length ? <p className={styles.seedLensHint}>在「换个角度」中添加维度，就可以沿两端展开。</p> : null}
    {polarityOpen && chosenAxis && onExpandPolarity ? <fieldset id="seed-polarity-picker" className={styles.polarityPicker}>
      <legend className={nearSeed ? styles.screenReaderOnly : undefined}>沿哪条维度展开</legend>
      <div className={styles.polarityAxes}>{expansionFrame.axes.map(axis => <label key={axis.id}>
        <input type="radio" name="seed-polarity-axis" value={axis.id} checked={chosenAxis.id === axis.id}
          onChange={() => setAxisId(axis.id)} />
        <span>{axis.label}<small>{axis.negative} <span aria-hidden="true">↔</span> {axis.positive}</small></span>
      </label>)}</div>
      {!nearSeed && <p>从「{chosenAxis.negative}」和「{chosenAxis.positive}」分别看这个想法，两端都能继续推演正反。</p>}
      {(otherAngles || !nearSeed) && <p>{otherAngles ? `保留「${otherAngles}」视角` : "其余维度不限定观察入口。"}</p>}
      {chosenAxis.evidence === "self-report" ? <p>两端作为待确认的假设探索，不推断谁已经知道什么。</p> : null}
      <div className={styles.polarityPickerActions}>
        {nearSeed ? <button type="button" onClick={onClose}>取消</button>
          : <button type="button" onClick={() => setPolarityOpen(false)}>收起选择</button>}
        <button type="button" disabled={busy} onClick={() => onExpandPolarity(chosenAxis.id, expansionFrame)}>沿「{chosenAxis.label}」展开</button>
      </div>
    </fieldset> : null}
  </div>;
  return (
    <div className={styles.seedInspectorFrame} data-near-seed={nearSeed || undefined}
      onKeyDown={event => {
        if (event.defaultPrevented || event.nativeEvent.isComposing || event.key !== "Escape") return;
        if (!polarityOpen && !(combining && onCancelCombine)) return;
        event.preventDefault();
        event.stopPropagation();
        if (polarityOpen) setPolarityOpen(false);
        else onCancelCombine?.();
      }}>
      <div className={styles.seedReadingToolbar}>
        {onReadNewResponse ? <button type="button" className={styles.seedNewResponse} onClick={onReadNewResponse}
          aria-label="阅读新回应">新回应已保存 · 阅读</button>
          : combining && onCancelCombine ? <button type="button" className={styles.seedTrailBack} onClick={onCancelCombine}>← 回到阅读</button>
          : readingBack && !polarityOpen && !combining && !selecting ?
            <button type="button" className={styles.seedTrailBack} onClick={readingBack.follow}>← 回到「{readingBack.label}」</button>
          : <span>{polarityOpen ? (nearSeed ? seedLabel(graph, nodeId) : `从「${seedLabel(graph, nodeId)}」继续`) : combining ? "组合" : activeEncounter ? "暂不融合" : note ? "我的批注" : inquiry ? inquiryLabel(inquiry.intent) : origin ? "极性视角" : node.branchType || "想法"}</span>}
        {!polarityOpen && !combining && !activeEncounter && !selecting && !inquiryComposer &&
          <ReadingJump key={nodeId} panelRef={inspectorRef} onIntent={onReadingIntent} />}
        {!polarityOpen && !combining && !activeEncounter && onInquiry && node.text?.trim() ? <button type="button"
          className={styles.seedSentenceTrigger} aria-label={!choosingSentence && !inquiryTarget ? "选句追问或批注" : undefined} disabled={busy} aria-expanded={choosingSentence}
          onClick={() => { onReadingIntent?.(); setSelectionRequest(value => value + 1); }}>{choosingSentence ? "返回全文" : inquiryTarget?.intent === "note" ? "换一句批注" : inquiryTarget ? "换一句追问" : "选句"}</button> : null}
        <button type="button" data-reading-return className={styles.seedReadingBack} aria-label={polarityOpen ? "返回种子阅读" : "返回种子，收起阅读"}
          onClick={polarityOpen ? () => setPolarityOpen(false) : onClose}>{polarityOpen ? "返回阅读" : "返回"}</button>
      </div>
      {readingSatellites?.length && !polarityOpen && !combining && !activeEncounter && !choosingSentence && !inquiryComposer ? (
        <div className={styles.readingSatellites} role="group" aria-label="相关种子">
          {readingSatellites.map(satellite => (
            <button key={satellite.id} type="button" data-reading-role="satellite" aria-label={`读「${satellite.label}」`}
              onClick={() => onPick(satellite.id)}>
              <span className={styles.readingSatelliteDrop} data-branch={satellite.branchType} aria-hidden="true" />
              <span className={styles.readingSatelliteLabel}>{satellite.label}</span>
            </button>
          ))}
        </div>
      ) : null}
    <section ref={inspectorRef} className={styles.seedInspector} data-testid="dialogue-panel" aria-labelledby="conversation-panel-heading"
      data-mode={polarityOpen ? "polarity" : combining ? "combine" : "read"} data-selecting={selecting ? "true" : undefined}
      onClickCapture={event => {
        if (event.target instanceof Element && event.target.closest("[data-reading-summary] > summary") && inspectorRef.current)
          readingPositionRef.current = captureReadingPosition(inspectorRef.current);
      }}
      onWheel={event => { if (!(event.target instanceof Element) || !event.target.closest("input, textarea, select, [contenteditable='true']")) onReadingIntent?.(); }}
      onPointerDown={event => {
        if (event.target instanceof Element && !event.target.closest("button, a, input, textarea, select, label, summary, [contenteditable='true']")) onReadingIntent?.();
      }}
      onKeyDown={event => {
        if (["ArrowDown", "ArrowUp", "PageDown", "PageUp", "Home", "End", " "].includes(event.key) &&
          event.target instanceof Element && !event.target.closest("button, a, input, textarea, select, summary, [contenteditable='true']")) onReadingIntent?.();
      }}
      onScroll={event => { if (!polarityOpen && !combining) { readingPositionRef.current = captureReadingPosition(event.currentTarget); onRememberPosition?.(nodeId, readingPositionRef.current); } }}>
      <header className={styles.seedInspectorHeader}>
        <h2 id="conversation-panel-heading" tabIndex={-1}>{polarityOpen ? "沿极性展开" : combining ? "让想法相遇" : note ? `读「${seedLabel(graph, note.sourceNodeId)}」时` : seedLabel(graph, nodeId)}</h2>
      </header>
      {combining ? (
        <SeedPicker graph={graph} node={node} companionId={companionId} busy={busy} onPick={onPick} />
      ) : activeEncounter ? (
        <DeferredEncounter encounter={activeEncounter} graph={graph} busy={busy} onPick={onPick} onDismiss={onClose}
          onContinue={onContinueDeferred ? () => onContinueDeferred(activeEncounter.id) : undefined} />
      ) : (
        <>
          {originAxis ? <p className={styles.seedPolarityOrigin}>沿「{originAxis.label}」· {polarityLabel(origin)}
            {originAxis.evidence === "self-report" ? " · 待确认的假设视角" : ""}</p> : null}
          {note ? <div className={styles.seedInquiryOrigin} data-seed-meaning>
            <blockquote>{note.quote}</blockquote>
            <button type="button" onClick={() => onReturnToInquirySource ? onReturnToInquirySource({
              sourceNodeId: note.sourceNodeId, quote: note.quote, quoteStart: note.quoteStart
            }) : onPick(note.sourceNodeId)}>回到原句</button>
          </div> : null}
          {inquiry ? <details className={styles.seedInquiryOrigin} data-seed-meaning>
            <summary title={inquiry.quote}>原句 · {inquiry.quote}</summary>
            {inquirySource && onReturnToInquirySource ? <button type="button" onClick={() => onReturnToInquirySource({
              sourceNodeId: inquiry.sourceNodeId, quote: inquiry.quote, quoteStart: quotedOffset
            })}>{quotedOffset === undefined ? "回看来源" : "回到原句"}</button> : null}
            <blockquote>{inquiry.quote}</blockquote><p>{inquiry.question}</p>
          </details> : null}
          <UnderstandingChange compact node={node} graph={graph} onPick={onPick}
            onReframe={onExpandPolarity && !busy && !selecting ? () => { if (inspectorRef.current) readingPositionRef.current = captureReadingPosition(inspectorRef.current); setPolarityOpen(true); } : undefined} />
          {/* Choosing a polarity frames the passage, so the picker leads; otherwise the passage is read first. */}
          {!selecting && polarityOpen ? expansionControls : null}
          <SeedPassage key={node.id} nodeId={node.id} text={node.text || "这颗种子还没有正文。"} className={styles.seedBody}
            busy={busy} onInquiry={!polarityOpen && node.text?.trim() ? onInquiry : undefined}
            inquiryTarget={inquiryTarget} inquiryComposer={inquiryComposer} returnedQuote={inquiryReturn} onSelectionChange={setSelectionActive}
            showEntry={false} selectionRequest={selectionRequest} onChoosingChange={setChoosingSentence} />
          {!selecting && !polarityOpen ? <ReadingComparison graph={graph} nodeId={nodeId} onPick={onPick}
            onFollow={onFollowEvidence && ((id, quote, button) => {
              const panel = inspectorRef.current;
              if (!panel) return;
              const quoteStart = resolveInquiryQuoteStart(graph.nodes[id]?.text || "", { quote });
              const instance = sources.find(key => seedConceptId(graph, instances, key) === id);
              onFollowEvidence(instance || id, { sourceNodeId: id, quote, quoteStart },
                { sourceId: id, top: button.getBoundingClientRect().top - panel.getBoundingClientRect().top });
            })} /> : null}
          {sources.length && !selecting && !polarityOpen ? <OriginalThoughts graph={graph} resultId={nodeId} onPick={onPick} /> : null}
          {!selecting && !polarityOpen ? <PassageNotes node={node} graph={graph} onPick={onPick}
            busy={busy} onWrite={onInquiry} onReadTogether={onReadTogether} /> : null}
          {!selecting && !polarityOpen ? expansionControls : null}
          {node.meta?.connectionInput ? <details className={styles.seedPerspective} data-seed-meaning><summary>这次补充的联系</summary><p>{node.meta.connectionInput}</p></details> : null}
          {encounters.length ? <details className={styles.seedPerspective} data-seed-meaning><summary>暂存的相遇 · {encounters.length}</summary>
            {encounters.map(encounter => <DeferredEncounter key={encounter.id} encounter={encounter} graph={graph} busy={busy} onPick={onPick}
              onContinue={onContinueDeferred ? () => onContinueDeferred(encounter.id) : undefined} />)}
          </details> : null}
          {axes.length ? <details className={styles.seedPerspective}>
            <summary>{lens ? `当时从「${lens}」看` : "这个种子的角度"}</summary>
            <ul>{axes.map(axis => <li key={axis.id}>{axis.label}：{axis.value > 0 ? axis.positive : axis.negative}
              <span>{axis.source === "model" ? "内容偏向" : "所选角度"}</span></li>)}</ul>
          </details> : null}
          {sources.length ? (
            <div className={styles.seedSources} aria-label="合的来源">
              <span>来自</span>
              {sources.map((id) => <button key={id} type="button" onClick={() => onPick(id)}>{seedLabel(graph, seedConceptId(graph, instances, id) || id)}</button>)}
              {onExpandSources ? <button type="button" onClick={onExpandSources}>展开来源</button> : null}
            </div>
          ) : null}
          {copies.length ? <details className={styles.seedInstanceList}>
            <summary>同一概念 · 原种子与 {copies.length} 个分身</summary>
            <p>内容共享，各自的位置与融合记录独立。</p>
            <div aria-label="同一概念的种子">
              {[{ id: nodeId, ordinal: 0 }, ...copies].map((instance) => <button key={instance.id} type="button"
                aria-current={instance.id === instanceId ? "true" : undefined} onClick={() => onPick(instance.id)}>
                {instance.ordinal ? `分身 ${instance.ordinal}` : "原种子"}
              </button>)}
            </div>
          </details> : null}
        </>
      )}
    </section>
    </div>
  );
}
