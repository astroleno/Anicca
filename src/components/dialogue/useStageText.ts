"use client";

import { useEffect, useState } from "react";

const key = "anicca.dialogue.stageText.v1";

/** This is a display preference, separate from the workspace and its export. */
export function useStageText() {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    try { setShown(localStorage.getItem(key) === "on"); } catch { /* Keep the quiet default. */ }
  }, []);

  function toggle() {
    setShown(!shown);
    try { localStorage.setItem(key, shown ? "off" : "on"); } catch { /* Still usable in this tab. */ }
  }

  return { shown, toggle };
}
