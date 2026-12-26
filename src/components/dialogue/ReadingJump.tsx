"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import type { ReadingPosition } from "@/lib/persist/readingState";
import { captureReadingPosition, restoreReadingPosition } from "./readingPosition";
import styles from "./DialogueShell.module.css";

/** A temporary bookmark for glancing back at the start of this one reading. */
export function ReadingJump({ panelRef, onIntent }: {
  panelRef: RefObject<HTMLElement>;
  onIntent?(): void;
}) {
  const track = useRef<HTMLSpanElement>(null);
  const bookmark = useRef<ReadingPosition | null>(null);
  const [action, setAction] = useState<"start" | "resume" | null>(null);

  useEffect(() => {
    const panel = panelRef.current;
    const line = track.current;
    if (!panel || !line) return;
    const update = () => {
      const height = panel.clientHeight;
      const distance = panel.scrollHeight - height;
      const top = Math.max(panel.scrollTop, 0);
      const long = height > 0 && distance > height / 2;
      line.hidden = !long;
      if (long) line.style.setProperty("--read", String(Math.min(1, top / distance)));
      if (!long || top > 12) bookmark.current = null;
      setAction(!long ? null : bookmark.current ? "resume" : top > height / 2 ? "start" : null);
    };
    update();
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(update) : null;
    observer?.observe(panel);
    for (const child of panel.children) observer?.observe(child);
    panel.addEventListener("scroll", update, { passive: true });
    panel.addEventListener("toggle", update, true);
    return () => {
      observer?.disconnect();
      panel.removeEventListener("scroll", update);
      panel.removeEventListener("toggle", update, true);
    };
  }, [panelRef]);

  const jump = () => {
    const panel = panelRef.current;
    if (!panel) return;
    onIntent?.();
    if (bookmark.current) {
      restoreReadingPosition(panel, bookmark.current);
      bookmark.current = null;
      setAction("start");
    } else {
      bookmark.current = captureReadingPosition(panel);
      panel.scrollTop = 0;
      setAction("resume");
    }
  };

  return <>
    <span aria-hidden="true" ref={track} className={styles.readingProgress} hidden />
    {action && <button type="button" className={styles.readingJump} onClick={jump}
      aria-label={action === "resume" ? "回到刚才的阅读位置" : "回到开头"}>
      <span aria-hidden="true">{action === "resume" ? "↓" : "↑"}</span>
      {action === "resume" ? "接着读" : "回到开头"}
    </button>}
  </>;
}
