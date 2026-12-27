"use client";

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import styles from "./DialogueShell.module.css";

/** Reading is a state of the stage, with no separate card surface. */
export function SeedReadingContent({ open = true, suspended = false, originNodeId, motion = "soft", onDismiss, children }: {
  open?: boolean; suspended?: boolean; originNodeId?: string; motion?: "instant" | "soft"; onDismiss(): void; children: ReactNode;
}) {
  const root = useRef<HTMLDivElement>(null);
  const [present, setPresent] = useState(open);
  const origin = useRef({ x: 0, y: 12 });

  useLayoutEffect(() => {
    if (open) setPresent(true);
  }, [open]);

  useLayoutEffect(() => {
    // React 18 drops a boolean inert attribute; apply the native attribute
    // before focus effects, including while a covering view suspends reading.
    root.current?.toggleAttribute("inert", !open || suspended);
  }, [open, present, suspended]);

  useLayoutEffect(() => {
    const element = root.current;
    if (!present || !element) return;
    const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (motion === "instant" || reducedMotion || typeof element.animate !== "function") {
      if (!open) setPresent(false);
      return;
    }

    if (open) {
      const seed = Array.from(document.querySelectorAll<HTMLElement>("[data-metaball-surface]"))
        .find(node => node.dataset.metaballSurface === originNodeId);
      if (seed) {
        const seedBox = seed.getBoundingClientRect();
        const readingBox = element.getBoundingClientRect();
        origin.current = {
          x: Math.max(-64, Math.min(64, (seedBox.x + seedBox.width / 2 - readingBox.x - readingBox.width / 2) * 0.2)),
          y: Math.max(-40, Math.min(40, (seedBox.y + seedBox.height / 2 - readingBox.y - readingBox.height / 2) * 0.2))
        };
      }
    }

    // Start with readable ink even if the first frame is held while the stage settles.
    const { x, y } = origin.current;
    const arriving = { opacity: 0.88, translate: `${Math.round(x * 0.18)}px ${Math.round(y * 0.18)}px` };
    const away = { opacity: 0, translate: `${x}px ${y}px` };
    const resting = { opacity: 1, translate: "0px 0px" };
    const animation = element.animate(open ? [arriving, resting] : [resting, away], {
      duration: open ? 160 : 120,
      easing: "cubic-bezier(0.22, 1, 0.36, 1)",
      fill: "both"
    });
    let cancelled = false;
    if (!open) animation.finished.then(() => {
      if (!cancelled) setPresent(false);
    }, () => {});
    return () => {
      cancelled = true;
      animation.cancel();
    };
  }, [open, present, originNodeId, motion]);

  useEffect(() => {
    if (!open || !present || suspended) return;
    const stage = document.querySelector<HTMLElement>('[data-testid="dialogue-stage-track"]');
    const previousInert = stage?.inert ?? false;
    // A stage orbiting the reading keeps its satellites reachable and rests everything else itself.
    if (stage && stage.dataset.readingOrbit !== "true") stage.inert = true;
    const dismiss = (event: PointerEvent) => {
      if (event.target instanceof Element && event.target.closest('[data-testid="dialogue-workspace-bar"], [data-preserve-seed-reading], dialog[open]')) return;
      if (event.target instanceof Node && !root.current?.contains(event.target)) onDismiss();
    };
    document.addEventListener("pointerdown", dismiss);
    return () => {
      if (stage) stage.inert = previousInert;
      document.removeEventListener("pointerdown", dismiss);
    };
  }, [onDismiss, open, present, suspended]);
  if (!present) return null;
  return <div ref={root} id="dialogue-reading-drawer" className={styles.seedReadingContent}
    style={suspended ? { visibility: "hidden" } : undefined}
    data-open={open ? "true" : "false"} aria-hidden={open && !suspended ? undefined : true}>
    {children}
  </div>;
}
