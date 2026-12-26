"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { inquiryQuoteStart, inquirySentenceRanges, resolveInquiryQuoteStart, type PassageTarget } from "@/features/dialectic/inquiry";
import { revealPassageSelection } from "./readingPosition";
import styles from "./SeedPassage.module.css";

function sourceOffset(passage: HTMLElement, container: Node, offset: number): number | undefined {
  const element = container.nodeType === Node.ELEMENT_NODE ? container as Element : container.parentElement;
  const source = element?.closest<HTMLElement>("[data-passage-start]");
  if (!source || !passage.contains(source)) return;
  const prefix = document.createRange();
  prefix.selectNodeContents(source);
  prefix.setEnd(container, offset);
  return Number(source.dataset.passageStart) + prefix.toString().length;
}

export function SeedPassage({ nodeId, text, className, busy, onInquiry, inquiryTarget, inquiryComposer, returnedQuote, onSelectionChange, selectionRequest = 0, showEntry = true, onChoosingChange }: {
  nodeId: string; text: string; className: string; busy: boolean; onInquiry?(target: PassageTarget): void;
  inquiryTarget?: PassageTarget; inquiryComposer?: ReactNode; onSelectionChange?(active: boolean): void;
  selectionRequest?: number; showEntry?: boolean; onChoosingChange?(choosing: boolean): void;
  returnedQuote?: { quote: string; quoteStart?: number };
}) {
  const passage = useRef<HTMLDivElement>(null);
  const action = useRef<HTMLButtonElement>(null);
  const gesture = useRef({ pointers: new Set<number>(), keyboard: false, cancelled: false });
  const [choosing, setChoosing] = useState(false);
  const [selectedQuote, setSelectedQuote] = useState<{ quote: string; quoteStart: number } | null>(null);
  const activeSelection = inquiryTarget || selectedQuote;
  const activeQuote = activeSelection?.quote || "";
  const quoteOffset = activeSelection ? inquiryQuoteStart(text, activeSelection) : -1;
  const returnedOffset = returnedQuote?.quoteStart === undefined ? undefined : resolveInquiryQuoteStart(text, returnedQuote);
  const nativeSelectionEnabled = Boolean(onInquiry) && !inquiryTarget;
  const lastSelectionRequest = useRef(0);
  useEffect(() => {
    if (selectionRequest !== lastSelectionRequest.current) {
      lastSelectionRequest.current = selectionRequest;
      setChoosing(value => !value); setSelectedQuote(null);
    }
  }, [selectionRequest]);
  useEffect(() => { onChoosingChange?.(choosing); }, [choosing, onChoosingChange]);
  useEffect(() => { onSelectionChange?.(choosing || quoteOffset >= 0); }, [choosing, quoteOffset, onSelectionChange]);
  useEffect(() => {
    if (!nativeSelectionEnabled) return;
    const interaction = gesture.current;
    let frame = 0;
    const selected = () => {
      // A live native range owns its text nodes until the gesture is complete.
      // Splitting the paragraph earlier moves both the range and its targets.
      if (interaction.pointers.size || interaction.keyboard || interaction.cancelled) return;
      const selection = window.getSelection();
      if (!selection || selection.isCollapsed || !selection.rangeCount || !passage.current) return;
      const range = selection.getRangeAt(0);
      if (!passage.current.contains(range.startContainer) || !passage.current.contains(range.endContainer)) return;
      const start = sourceOffset(passage.current, range.startContainer, range.startOffset);
      const end = sourceOffset(passage.current, range.endContainer, range.endOffset);
      if (start === undefined || end === undefined || end <= start) return;
      const original = text.slice(start, end), value = original.trim();
      if (value.length >= 2 && value.length <= 600 && selection.toString().trim() === value) {
        setSelectedQuote({ quote: value, quoteStart: start + original.length - original.trimStart().length });
        setChoosing(false);
      }
    };
    const cancelFrame = () => { window.cancelAnimationFrame(frame); frame = 0; };
    const finish = () => { cancelFrame(); frame = window.requestAnimationFrame(selected); };
    const pointerDown = (event: PointerEvent) => {
      if (!(event.target instanceof Element) || !passage.current?.contains(event.target) ||
        event.target.closest("button, input, textarea, select")) return;
      cancelFrame();
      interaction.cancelled = false;
      interaction.pointers.add(event.pointerId);
    };
    const pointerUp = (event: PointerEvent) => {
      if (interaction.pointers.delete(event.pointerId) && !interaction.pointers.size) finish();
    };
    const pointerCancel = (event: PointerEvent) => {
      if (interaction.pointers.delete(event.pointerId)) { interaction.cancelled = true; cancelFrame(); }
    };
    const blur = () => { interaction.pointers.clear(); interaction.keyboard = false; interaction.cancelled = true; cancelFrame(); };
    const keyDown = (event: KeyboardEvent) => {
      if (event.key === "Shift" || event.shiftKey) { interaction.keyboard = true; interaction.cancelled = false; cancelFrame(); }
    };
    const keyUp = (event: KeyboardEvent) => {
      if (interaction.keyboard && (event.key === "Shift" || !event.shiftKey)) { interaction.keyboard = false; finish(); }
    };
    document.addEventListener("selectionchange", selected);
    document.addEventListener("pointerdown", pointerDown, true);
    document.addEventListener("pointerup", pointerUp, true);
    document.addEventListener("pointercancel", pointerCancel, true);
    document.addEventListener("keydown", keyDown, true);
    document.addEventListener("keyup", keyUp, true);
    window.addEventListener("blur", blur);
    return () => {
      cancelFrame();
      document.removeEventListener("selectionchange", selected);
      document.removeEventListener("pointerdown", pointerDown, true);
      document.removeEventListener("pointerup", pointerUp, true);
      document.removeEventListener("pointercancel", pointerCancel, true);
      document.removeEventListener("keydown", keyDown, true);
      document.removeEventListener("keyup", keyUp, true);
      window.removeEventListener("blur", blur);
    };
  }, [text, nativeSelectionEnabled]);
  const chooseSentence = (sentence: { quote: string; quoteStart: number }) => {
    setSelectedQuote(sentence); setChoosing(false);
    if (inquiryTarget) onInquiry?.({ ...inquiryTarget, ...sentence });
    else requestAnimationFrame(() => {
      if (!action.current) return;
      action.current.focus({ preventScroll: true });
      revealPassageSelection(action.current);
    });
  };
  const passageText = (start: number, end = text.length) => {
    const quoteStart = returnedOffset;
    if (quoteStart === undefined || !returnedQuote) return text.slice(start, end);
    const first = Math.max(start, quoteStart);
    const last = Math.min(end, quoteStart + returnedQuote.quote.length);
    if (first >= last) return text.slice(start, end);
    return <>{text.slice(start, first)}<mark className={styles.returnedQuote}
      {...(first === quoteStart ? { tabIndex: -1, "data-inquiry-return-offset": quoteStart } : {})}>
      {text.slice(first, last)}
    </mark>{text.slice(last, end)}</>;
  };
  return <>
    {onInquiry && showEntry ? <div className={styles.entry} data-seed-meaning><button type="button" disabled={busy} aria-expanded={choosing}
      onClick={() => { setChoosing(value => !value); setSelectedQuote(null); }}>{choosing ? "返回全文" : inquiryTarget ? "换一句追问" : "选句追问或批注"}</button></div> : null}
    <div ref={passage} className={className} data-seed-passage
      onKeyDown={event => {
        if (event.key !== "Escape" || event.nativeEvent.isComposing || inquiryTarget || (!choosing && !selectedQuote)) return;
        event.preventDefault(); event.stopPropagation(); setChoosing(false); setSelectedQuote(null);
        window.getSelection()?.removeAllRanges();
      }}>
      {choosing ? <div className={styles.sentences} aria-label="选择要追问或批注的原句">
        {inquirySentenceRanges(text).map(sentence => <button type="button" key={sentence.quoteStart} disabled={busy || sentence.quote.length < 2 || sentence.quote.length > 600}
          onClick={() => chooseSentence(sentence)}>{sentence.quote}</button>)}
      </div> : quoteOffset >= 0 && onInquiry ? <>
        {quoteOffset > 0 ? <p data-passage-start={0}>{passageText(0, quoteOffset)}</p> : null}
        <div className={styles.selection} data-passage-selection aria-label="围绕选句继续" data-seed-meaning
          onKeyDown={event => { if (event.key === "Escape" && !inquiryTarget) { event.stopPropagation(); setSelectedQuote(null); } }}>
          <blockquote data-passage-start={quoteOffset} aria-label={inquiryTarget?.intent === "note" ? "批注的原句" : inquiryTarget ? "本次追问的原句" : undefined}>{passageText(quoteOffset, quoteOffset + activeQuote.length)}</blockquote>
          {inquiryTarget && inquiryComposer ? inquiryComposer : <div>
            <button ref={action} type="button" disabled={busy} onClick={() => onInquiry({ sourceNodeId: nodeId, quote: activeQuote, quoteStart: quoteOffset, intent: "premise" })}>追问前提</button>
            <button type="button" disabled={busy} onClick={() => onInquiry({ sourceNodeId: nodeId, quote: activeQuote, quoteStart: quoteOffset, intent: "counterexample" })}>找反例</button>
            <button type="button" disabled={busy} onClick={() => {
              setSelectedQuote(null);
              onInquiry({ sourceNodeId: nodeId, quote: activeQuote, quoteStart: quoteOffset, intent: "note" });
            }}>写批注</button>
            <button type="button" aria-label="取消选句" onClick={() => { setSelectedQuote(null); window.getSelection()?.removeAllRanges(); }}>收起</button>
          </div>}
        </div>
        {quoteOffset + activeQuote.length < text.length ? <p data-passage-start={quoteOffset + activeQuote.length}>{passageText(quoteOffset + activeQuote.length)}</p> : null}
      </> : <p data-passage-start={0}>{passageText(0)}</p>}
    </div>
  </>;
}
