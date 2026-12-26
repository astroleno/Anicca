"use client";

import { useLayoutEffect, useRef, useState } from "react";
import type { DialogueStageNode } from "@/features/dialectic/viewModel";
import styles from "./DialogueShell.module.css";

/** Native swipe and keyboard focus work even when only two titles fit.
 * The end button is an alternative to swiping, not a second list. */
export function ReadingSatellites({ items, onPick }: {
  items: readonly DialogueStageNode[];
  onPick(id: string): void;
}) {
  const rail = useRef<HTMLDivElement>(null);
  const [direction, setDirection] = useState<"next" | "previous" | null>(null);

  useLayoutEffect(() => {
    const row = rail.current;
    if (!row) return;
    const measure = () => {
      const distance = row.scrollWidth - row.clientWidth;
      setDirection(distance <= 1 ? null : row.scrollLeft >= distance - 2 ? "previous" : "next");
    };
    measure();
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(measure) : null;
    observer?.observe(row);
    row.addEventListener("scroll", measure, { passive: true });
    return () => {
      observer?.disconnect();
      row.removeEventListener("scroll", measure);
    };
  }, [items.length]);

  const page = () => {
    const row = rail.current;
    if (row) row.scrollTo({
      left: direction === "previous" ? 0 : row.scrollWidth - row.clientWidth,
      behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth"
    });
  };

  return <div className={styles.readingSatellites} role="group" aria-label="相关种子">
    <div ref={rail} className={styles.satelliteRail}>
      {items.map(item => (
        <button type="button" key={item.id} data-reading-role="satellite"
          aria-label={`读「${item.label}」`} title={item.label} onClick={() => onPick(item.id)}>
          <span className={styles.readingSatelliteDrop} data-branch={item.branchType} aria-hidden="true" />
          <span className={styles.readingSatelliteLabel}>{item.label}</span>
        </button>
      ))}
    </div>
    {direction && <button type="button" className={styles.satellitePage} onClick={page}
      aria-label={direction === "previous" ? "上一组相关种子" : "下一组相关种子"}>
      <svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true" fill="none"
        stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <path d={direction === "previous" ? "M12 5l-5 5 5 5" : "M8 5l5 5-5 5"} />
      </svg>
    </button>}
  </div>;
}
