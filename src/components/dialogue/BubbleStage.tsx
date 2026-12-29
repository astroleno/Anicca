"use client";

import { mistPigment, mixSemanticSeedColors, seedColorPolarity, semanticSeedColor, type SeedSourceColors } from "./liquid/color";
import { polarityLabel } from "@/features/perspectives/polarity";
import type { ThinkingAxis } from "@/features/perspectives/model";

import { PointerEvent as ReactPointerEvent, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useDialogueUiStore } from "@/features/dialectic/store";
import { findSynthesisGestureCandidate } from "@/features/dialectic/gestures";
import { LIQUID_DWELL_MS } from "@/features/dialectic/liquidInteraction";
import { useStageTouchNavigation } from "./useStageTouchNavigation";
import { useCoarsePointer } from "./useCoarsePointer";
import { seedTitle } from "@/features/dialectic/seedTitle";
import { synthesisSourceRank } from "@/features/dialectic/meaning";
import { stageGestureHint } from "@/features/dialectic/platform";
import { placeSeeds, separateOrdinarySeeds } from "@/features/dialectic/seedPlacement";
import { DialogueStageNode, DialogueSynthesisAction } from "@/features/dialectic/viewModel";
import { StagePan, StagePoint } from "@/types/anicca";
import dynamic from "next/dynamic";
import { createPortal } from "react-dom";
import type { DialogueMetaballRendererState } from "./DialogueMetaballLayer";
import type { LiquidRendererMode, LiquidRendererStatus } from "./liquid/preference";
import styles from "./DialogueShell.module.css";
import { StageIcon } from "./StageIcon";
import { StageField } from "./StageField";
import { isJohari } from "./thinkingField";
import { readingInvitations, type ReadingOrbit } from "./readingOrbit";
import type { ThinkingSpace } from "@/features/perspectives/model";
import { stageSeedRole } from "@/features/dialectic/sceneProjection";
import { compactSourceCaptionWidth, layoutSeedLabels, MIN_STAGE_SEED_TARGET, ordinaryCaptionWidth, seedLabelLeader, seedTitleGeometry } from "./labelLayout";
import { isCompactStageWidth, MIN_SYNTHESIS_TARGET, synthesisStageGeometry } from "./synthesisStageGeometry";
import { advanceLiquidSpring } from "./liquid/motion";
import type { DialogueTheme } from "./useDialogueTheme";
import { DEFAULT_SEED_ORBIT, orbitSeedSpace, spatialStagePoint, dragSpatialStagePoint, SEED_VIEWS, wrapSeedYaw,
  readSpatialFrame, canCaptureSpatialPair, spatialPairInContact, SEED_CAMERA_DISTANCE, SEED_WORLD_CAMERA_DISTANCE,
  type SeedOrbit, type SeedViewDirection } from "./liquid/space";

const loadMetaballLayer = () => import("./DialogueMetaballLayer").then(module => module.DialogueMetaballLayer);
const DialogueMetaballLayer = dynamic(loadMetaballLayer, { ssr: false });

const openingSourceColors = [semanticSeedColor("thesis"), semanticSeedColor("antithesis")] as const;
const openingCenterColor = semanticSeedColor("synthesis").join(" ");
function sourceColorAttributes(colors: SeedSourceColors | undefined) {
  return colors?.map(rgb => rgb.join(" ")).join(",");
}
function sourceColorStyle(colors: SeedSourceColors | undefined):
  CSSProperties & Partial<Record<"--seed-source-left" | "--seed-source-right", string>> {
  if (!colors) return {};
  const cssColor = (rgb: SeedSourceColors[number]) => `rgb(${mistPigment(rgb).map(channel => `${channel * 100}%`).join(" ")})`;
  return { "--seed-source-left": cssColor(colors[0]), "--seed-source-right": cssColor(colors[1]) };
}

type MeasuredStageLabel = ReturnType<typeof seedTitleGeometry> & {
  width: number; height: number; anchorOffsetY: number; surfaceRadius: number; inMist: boolean;
};

type BubbleStageProps = {
  layoutKey: string;
  nodes: DialogueStageNode[];
  ordinaryNodes?: DialogueStageNode[];
  focusNodeId: string | null;
  onSelect: (nodeId: string) => void;
  onPrimaryAction?: (nodeId: string | null) => void;
  onSelectionPending?(pending: boolean): void;
  quiet?: boolean;
  onPolarity?: (nodeId: string, anchor?: { x: number; y: number }) => void;
  convergenceEventId?: string | null;
  eventNodeId?: string | null;
  arrivals?: { sourceId: string; firstId: string; secondId: string } | null;
  arrivalOrigins?: Record<string, string[]>;
  pendingPreview?: StagePendingPreview | null;
  synthesisAction?: DialogueSynthesisAction | null;
  onProposeSynthesis?: (action: DialogueSynthesisAction) => void;
  resolveSynthesisAction?: (left: string, right: string) => DialogueSynthesisAction | null;
  onSplit?: (nodeId: string) => void;
  onInteractionStart?: () => void;
  generationBusy?: boolean;
  generatingNodeId?: string | null;
  /** Characters in the composer while the stage is empty; the first seed swells as the thought forms. */
  emptyDraftLength?: number;
  emptyDraftTitle?: string;
  emptyAction?: {
    label: string;
    onTrigger: () => void;
  } | null;
  atmosphereVisible?: boolean;
  rendererMode?: LiquidRendererMode;
  rendererPreferenceReady?: boolean;
  onRendererStatus?(status: LiquidRendererStatus): void;
  theme?: DialogueTheme;
  cameraView?: { direction: SeedViewDirection | "reset"; revision: number } | null;
  attentionIds?: readonly string[] | null;
  readingOrbit?: ReadingOrbit | null;
  deferredEncounterId?: string;
  deferredSourceIds?: readonly string[];
  suspended?: boolean;
  /** Thinking directions laid out on the stage; their faint field aims the next thought. */
  thinkingSpace?: ThinkingSpace | null;
  synthesisActive?: boolean;
  onAimThinking?(patch: Record<string, number>): void;
};

type StagePendingPreview =
  | {
      kind: "branches";
      anchorNodeId: string | null;
      prompt: string;
      polarityAxis?: ThinkingAxis;
    }
  | {
      kind: "synthesis";
      thesisId: string;
      antithesisId: string;
      label: string;
    };

export function hasStageLiquid(nodes: DialogueStageNode[], pendingPreview?: StagePendingPreview | null) {
  return nodes.length > 0 || pendingPreview?.kind === "branches";
}

type ActiveStageGesture =
  | {
      kind: "node";
      pointerId: number;
      nodeId: string;
      startClientX: number;
      startClientY: number;
      startPosition: StagePoint;
      startScreenPosition?: StagePoint;
      startViewDepth?: number;
    }
  | {
      kind: "orbit";
      pointerId: number;
      startClientX: number;
      startClientY: number;
      startOrbit: SeedOrbit;
      pointerType: string;
    }
  | {
      kind: "pan";
      pointerId: number;
      startClientX: number;
      startClientY: number;
      startPan: StagePan;
    };

const POLARITY_HOLD_MS = 450;
const DEFAULT_STAGE_PAN: StagePan = { x: 0, y: 0 };
const NODE_MIN_X_PERCENT = 12;
const NODE_MAX_X_PERCENT = 88;
const NODE_MIN_Y_PERCENT = 12;
const NODE_MAX_Y_PERCENT = 84;
const GROWTH_NODE_MAX_Y_PERCENT = 90;
const READING_ORBIT_ATTENTION = { main: .35, satellite: .95, rest: .04 } as const;
/** How far each source travels toward the other while their 合 forms. */
const SYNTHESIS_LEAN = .4;
/** The closest (in stage percent) two leaning sources come, so each stays readable beside its 合. */
const SYNTHESIS_MIN_GAP = 20;

const ORDINARY_ATTENTION = { focus: 1, direct: .87, distant: .64 };

const RELATION_LABELS: Record<DialogueStageNode["relation"], string> = {
  focus: "当前焦点",
  ancestor: "上游节点",
  child: "下游节点",
  source: "合流来源"
};

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function clampNodePosition(position: StagePoint, maxY = NODE_MAX_Y_PERCENT) {
  return {
    x: clamp(position.x, NODE_MIN_X_PERCENT, NODE_MAX_X_PERCENT),
    y: clamp(position.y, NODE_MIN_Y_PERCENT, maxY),
    ...(typeof position.z === "number" && Number.isFinite(position.z) ? { z: clamp(position.z, -.95, .95) } : {})
  };
}

function buildStageNodeAriaLabel(node: DialogueStageNode, visibleLabel: string, ordinaryTier?: DialogueStageNode["ordinaryTier"]) {
  const parts = [visibleLabel];
  if (node.branchType) {
    parts.push(`${node.branchType}方`);
  }
  const pole = polarityLabel(node.polarity);
  if (pole) parts.push(`沿极性展开，${pole}视角`);
  if (node.instanceNumber !== undefined) parts.push(node.instanceNumber ? `同一概念的分身 ${node.instanceNumber}` : "原种子");
  if (node.sourceRole === "source") parts.push("当前合的来源");
  if (node.sourceRole === "shared") parts.push("共享概念");
  parts.push(ordinaryTier === "direct" ? "直接关联" : ordinaryTier === "distant" ? "远景" : RELATION_LABELS[node.relation]);
  return parts.filter(Boolean).join("，");
}

export function BubbleStage({
  layoutKey,
  nodes,
  ordinaryNodes = nodes,
  focusNodeId,
  onSelect,
  onPrimaryAction,
  onSelectionPending,
  quiet = false,
  onPolarity,
  convergenceEventId = null,
  eventNodeId = null,
  arrivals = null,
  arrivalOrigins,
  pendingPreview = null,
  synthesisAction = null,
  onProposeSynthesis,
  resolveSynthesisAction,
  onSplit,
  onInteractionStart,
  generationBusy = false,
  generatingNodeId = null,
  emptyAction = null,
  emptyDraftLength = 0,
  emptyDraftTitle,
  atmosphereVisible = false,
  rendererMode = "original",
  rendererPreferenceReady = true,
  onRendererStatus,
  theme = "light",
  cameraView = null,
  attentionIds = null,
  readingOrbit = null,
  deferredEncounterId,
  deferredSourceIds,
  suspended = false,
  thinkingSpace = null,
  synthesisActive = false,
  onAimThinking
}: BubbleStageProps) {
  const descriptionPrefix = useId();
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [controlsHost, setControlsHost] = useState<HTMLElement | null>(null);
  const synthesisLabelRef = useRef<HTMLDivElement | null>(null);
  const synthesisLabelPositionRef = useRef<StagePoint>({ x: 50, y: 42 });
  const synthesisLabelOffsetRef = useRef(100);
  const nodeRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [labelGeometry, setLabelGeometry] = useState({
    width: 0, height: 0, insets: { top: 0, bottom: 0 },
    labels: {} as Record<string, MeasuredStageLabel>
  });
  const activePointerTargetRef = useRef<HTMLElement | null>(null);
  const cancelSingleGestureRef = useRef<(() => void) | null>(null);
  const stageLayout = useDialogueUiStore((state) => state.stagePreview?.layoutKey === layoutKey
    ? state.stagePreview.view : state.stageLayouts[layoutKey] || null);
  const setStageNodePosition = useDialogueUiStore((state) => state.setStageNodePosition);
  const setSynthesisStageNodePosition = useDialogueUiStore((state) => state.setSynthesisStageNodePosition);
  const synthesisPositions = useDialogueUiStore(state => state.stageLayouts[layoutKey]?.synthesisPositions);
  const ensurePositions = useDialogueUiStore(state => state.ensureStageNodePositions);
  const [gesture, setGesture] = useState<ActiveStageGesture | null>(null);
  const isCoarsePointer = useCoarsePointer();
  const [isNarrowViewport, setIsNarrowViewport] = useState(false);
  const [metaballRendererState, setMetaballRendererState] =
    useState<DialogueMetaballRendererState>("loading");
  const activeRendererMode = rendererPreferenceReady && hasStageLiquid(nodes, pendingPreview) ? rendererMode : null;
  const [previousRendererMode, setPreviousRendererMode] = useState(activeRendererMode);
  if (previousRendererMode !== activeRendererMode) {
    // Keep the CSS surfaces visible until the new renderer has drawn its first frame.
    setPreviousRendererMode(activeRendererMode);
    setMetaballRendererState("loading");
  }
  const [synthesisCandidateId, setSynthesisCandidateId] = useState<string | null>(null);
  const [attractionPartnerId, setAttractionPartnerId] = useState<string | null>(null);
  const contactRef = useRef<string | null>(null);
  const physicalContactRef = useRef<string | null>(null);
  const [synthesisArmed, setSynthesisArmed] = useState(false);
  const armRef = useRef<{ key: string; timer: number; ready: boolean } | null>(null);
  const pendingRead = useRef<{ id: string; timer: number; pointerType: string } | null>(null);
  const pointerTypeRef = useRef("mouse");
  const secondTap = useRef<string | null>(null);
  const pressRef = useRef<{ element: HTMLButtonElement; timer: number } | null>(null);
  const writingFirstSeed = !nodes.length && emptyDraftLength > 0;
  useEffect(() => {
    // Warm the code during the first draft, without creating a GPU context or
    // touching the model. Keep the same CSS fallback on slow connections.
    if (writingFirstSeed && !suspended) void loadMetaballLayer().catch(() => {});
  }, [writingFirstSeed, suspended]);

  const shortcutsEnabled = !readingOrbit && !deferredEncounterId && !suspended && !generationBusy;
  const actions = { onProposeSynthesis, onInteractionStart, generationBusy, onSelect, onPrimaryAction,
    onSelectionPending, onPolarity: shortcutsEnabled ? onPolarity : undefined };
  const actionsRef = useRef(actions);
  actionsRef.current = actions;
  const cancelRead = useCallback(() => {
    if (!pendingRead.current) return;
    window.clearTimeout(pendingRead.current.timer);
    pendingRead.current = null;
    actionsRef.current.onSelectionPending?.(false);
  }, []);
  const cancelPress = useCallback(() => {
    const press = pressRef.current;
    if (!press) return;
    window.clearTimeout(press.timer);
    delete press.element.dataset.seedPress;
    pressRef.current = null;
  }, []);
  const resetArm = useCallback(() => {
    if (armRef.current) window.clearTimeout(armRef.current.timer);
    armRef.current = null;
    physicalContactRef.current = null;
    setSynthesisArmed(false);
  }, []);
  useEffect(() => {
    const cancelPending = () => {
      cancelRead();
      cancelPress();
      secondTap.current = null;
    };
    const outside = (event: PointerEvent) => {
      if (!(event.target as Element)?.closest?.('[data-metaball-surface]')) cancelPending();
    };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") cancelPending(); };
    window.addEventListener("pointerdown", outside);
    window.addEventListener("blur", cancelPending);
    window.addEventListener("keydown", escape);
    document.addEventListener("visibilitychange", cancelPending);
    return () => {
      cancelPending();
      if (armRef.current) window.clearTimeout(armRef.current.timer);
      window.removeEventListener("pointerdown", outside);
      window.removeEventListener("blur", cancelPending);
      window.removeEventListener("keydown", escape);
      document.removeEventListener("visibilitychange", cancelPending);
    };
  }, [cancelRead, cancelPress, layoutKey]);
  useEffect(() => {
    if (!shortcutsEnabled) {
      cancelRead();
      cancelPress();
      secondTap.current = null;
    }
  }, [shortcutsEnabled, cancelRead, cancelPress]);
  const orbitRef = useRef<SeedOrbit>(DEFAULT_SEED_ORBIT);
  const zoomRef = useRef(1);
  const panRef = useRef<StagePan>(DEFAULT_STAGE_PAN);
  const [viewRotated, setViewRotated] = useState(false);
  const orbitAnimationRef = useRef(0);
  const stopOrbitAnimation = useCallback(() => {
    if (orbitAnimationRef.current) { cancelAnimationFrame(orbitAnimationRef.current); setViewRotated(Math.abs(orbitRef.current.yaw) + Math.abs(orbitRef.current.pitch) + Math.abs(zoomRef.current - 1) + Math.abs(panRef.current.x) + Math.abs(panRef.current.y) > .001); }
    orbitAnimationRef.current = 0;
  }, []);
  useEffect(() => {
    const shell = trackRef.current?.closest<HTMLElement>('[data-testid="dialogue-shell"]');
    setControlsHost(shell?.querySelector<HTMLElement>('[data-stage-navigation-controls]') || shell || null);
  }, []);
  const didDragRef = useRef(false);
  const [carryingSeed, setCarryingSeed] = useState(false);
  const suppressClickUntilRef = useRef(0);
  const suppressDragClickRef = useRef(false);
  const canPanStage = nodes.length > 0;
  const hasThesis = nodes.some((node) => node.branchType === "正");
  const hasAntithesis = nodes.some((node) => node.branchType === "反");
  const hasGrowthPerspectives = nodes.some((node) => node.isGrowthPerspective);
  const growthChildCount = nodes.filter((node) => node.isGrowthPerspective && node.relation === "child").length;
  const growthCompactRows = Math.ceil(growthChildCount / 2);
  const growthStageMinHeight = growthCompactRows >= 3
    ? `${115 + Math.max(0, growthCompactRows - 3) * 55}vh`
    : "94vh";
  const hasSynthesisRecord = Boolean(convergenceEventId) || nodes.some((node) => node.branchType === "合");
  const relationshipHint = isCoarsePointer
    ? hasThesis && hasAntithesis
      ? hasSynthesisRecord
        ? "点选液滴查看正与反。合流记录已保留。"
        : "点选液滴查看正与反。"
      : hasSynthesisRecord
        ? "合流记录已保留。"
        : null
    : hasSynthesisRecord
      ? "合流记录已保留。"
      : hasThesis && hasAntithesis
        ? "拖动两颗想法靠近，稍停后松手合成；移开可取消。"
        : null;
  const emptyStageHint = "在下方输入一个想法，看它推演正反";
  const usesCompactGrowthLayout = isNarrowViewport;
  const stageLayoutMode = usesCompactGrowthLayout ? "compact" : "wide";
  const synthesisResult = nodes.find(node => node.sourceRole === "result");
  const synthesisResultId = synthesisResult?.id;
  const commonParentId = synthesisResult?.commonParentId;
  const sizingSynthesisStage = !readingOrbit && !deferredEncounterId && !generationBusy && Boolean(synthesisResultId);
  const compactStage = isCompactStageWidth(labelGeometry.width);
  const ordinaryStage = !readingOrbit && !deferredEncounterId && !synthesisActive && !synthesisResultId && !generationBusy;
  const compactOrdinary = ordinaryStage && compactStage;
  const synthesisLayoutMode = compactStage ? "compact" : "wide";
  const synthesisGeometry = useMemo(() => sizingSynthesisStage && synthesisResultId && labelGeometry.width && labelGeometry.height
    ? synthesisStageGeometry(labelGeometry, nodes.map(node => node.id), synthesisResultId,
      nodes.filter(node => node.sourceRole === "source").map(node => node.id), commonParentId) : {},
  [sizingSynthesisStage, synthesisResultId, commonParentId, labelGeometry, nodes]);
  const synthesisOverrides = synthesisResultId ? synthesisPositions?.[synthesisResultId]?.[synthesisLayoutMode] : undefined;
  const stageLayoutViewport = stageLayoutMode === "compact" ? stageLayout?.compact : stageLayout;
  const resolvedPan = sizingSynthesisStage ? DEFAULT_STAGE_PAN : stageLayoutViewport?.pan || DEFAULT_STAGE_PAN;
  const placements = useMemo(() => ({
    wide: placeSeeds(ordinaryNodes, stageLayout?.nodePositions),
    compact: placeSeeds(ordinaryNodes, stageLayout?.compact?.nodePositions, true)
  }), [ordinaryNodes, stageLayout]);
  useEffect(() => {
    // Record missing ordinary defaults without ever copying synthesis geometry into that layout.
    if (ordinaryNodes.length) ensurePositions(layoutKey, placements.wide, placements.compact);
  }, [layoutKey, ordinaryNodes.length, placements, ensurePositions]);

  useEffect(() => {
    if (suspended) stopOrbitAnimation();
  }, [suspended, stopOrbitAnimation]);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return;
    }

    const mediaQuery = window.matchMedia("(max-width: 980px)");
    const updateViewportMode = () => {
      setIsNarrowViewport(mediaQuery.matches);
    };

    updateViewportMode();

    if (typeof mediaQuery.addEventListener === "function") {
      mediaQuery.addEventListener("change", updateViewportMode);
      return () => mediaQuery.removeEventListener("change", updateViewportMode);
    }

    mediaQuery.addListener(updateViewportMode);
    return () => mediaQuery.removeListener(updateViewportMode);
  }, []);

  const displayPositions = useMemo(() => ordinaryStage
    ? separateOrdinarySeeds(nodes, placements[stageLayoutMode], labelGeometry, compactStage)
    : placements[stageLayoutMode], [ordinaryStage, compactStage, nodes, placements, stageLayoutMode, labelGeometry]);

  const getNodePosition = useCallback((node: DialogueStageNode): StagePoint => {
    const synthesis = synthesisGeometry[node.id];
    if (synthesis) return synthesisOverrides?.[node.id] || synthesis.center;
    const defaultPosition = usesCompactGrowthLayout && node.compactSeedX !== undefined && node.compactSeedY !== undefined
      ? { x: node.compactSeedX, y: node.compactSeedY }
      : { x: node.seedX, y: node.seedY };

    return clampNodePosition(
      { ...(displayPositions[node.id] || defaultPosition), z: displayPositions[node.id]?.z ?? node.seedZ },
      node.isGrowthPerspective ? GROWTH_NODE_MAX_Y_PERCENT : NODE_MAX_Y_PERCENT
    );
  }, [displayPositions, usesCompactGrowthLayout, synthesisGeometry, synthesisOverrides]);

  const invitations = useMemo(() => readingOrbit && onAimThinking ? readingInvitations(thinkingSpace, nodes, readingOrbit.layout) : [],
    [readingOrbit, onAimThinking, thinkingSpace, nodes]);

  const basePositionedNodes = useMemo(() => nodes.map((node) => {
    const orbitPlace = readingOrbit?.places[node.id];
    if (orbitPlace?.x !== undefined && orbitPlace.y !== undefined) return { node, position: { x: orbitPlace.x, y: orbitPlace.y, z: 0 } };
    return { node, position: getNodePosition(node) };
  }), [nodes, getNodePosition, readingOrbit]);

  // While a 合 forms, its two sources lean toward each other and bridge through it; they return when it arrives.
  const convergingIds = pendingPreview?.kind === "synthesis" ? [pendingPreview.thesisId, pendingPreview.antithesisId] : null;
  const positionedNodes = useMemo(() => {
    if (deferredSourceIds?.length === 2) {
      return deferredSourceIds.flatMap((id, index) => {
        const source = basePositionedNodes.find(({ node }) => node.id === id);
        return source ? [{ node: source.node, position: { x: index ? 66 : 34, y: 23, z: 0 } }] : [];
      });
    }
    const sources = convergingIds ? basePositionedNodes.filter(({ node }) => convergingIds.includes(node.id)) : [];
    if (sources.length !== 2) return basePositionedNodes;
    const center = { x: (sources[0].position.x + sources[1].position.x) / 2, y: (sources[0].position.y + sources[1].position.y) / 2 };
    const distance = Math.hypot(sources[0].position.x - sources[1].position.x, sources[0].position.y - sources[1].position.y);
    // Sources already close enough to touch their 合 stay where they are rather than piling onto it.
    const lean = distance > 0 ? Math.max(0, Math.min(SYNTHESIS_LEAN, (distance - SYNTHESIS_MIN_GAP) / distance)) : 0;
    if (!lean) return basePositionedNodes;
    return basePositionedNodes.map(item => convergingIds!.includes(item.node.id) ? { ...item, position: { ...item.position,
      x: item.position.x + (center.x - item.position.x) * lean, y: item.position.y + (center.y - item.position.y) * lean } } : item);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [basePositionedNodes, deferredSourceIds, convergingIds?.[0], convergingIds?.[1]]);

  useLayoutEffect(() => {
    const track = trackRef.current;
    if (!track || !deferredEncounterId) return;
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    if (reduced?.matches) return;
    let frame = 0, start = 0, last = 0, position = 0, velocity = 0;
    const reset = () => track.style.removeProperty("--encounter-approach");
    const animate = (time: number) => {
      if (reduced?.matches) { reset(); return; }
      if (!start) start = last = time;
      const elapsed = time - start;
      if (elapsed >= 760) { reset(); return; }
      const goal = elapsed < 355 ? 1 : 0;
      [position, velocity] = advanceLiquidSpring(position, goal, velocity, (time - last) / 1000);
      last = time;
      // Clamp the inward spring at the closest allowed gap and hold before retreat.
      if (position < 0 || position > 1) { position = Math.max(0, Math.min(1, position)); velocity = 0; }
      track.style.setProperty("--encounter-approach", String(position));
      frame = requestAnimationFrame(animate);
    };
    frame = requestAnimationFrame(animate);
    return () => { cancelAnimationFrame(frame); reset(); };
  }, [deferredEncounterId]);

  useLayoutEffect(() => {
    const track = trackRef.current;
    if (!readingOrbit || !track) return;
    // Only the satellites stay reachable; everything else behind the text rests.
    // StageField manages its own inert state as its hidden prop changes.
    const resting = Array.from(track.children).filter((child): child is HTMLElement =>
      child instanceof HTMLElement && !child.classList.contains(styles.stageField) &&
      child.dataset.readingRole !== "satellite" && child.dataset.readingRole !== "invitation");
    const previous = resting.map(element => element.inert);
    for (const element of resting) element.inert = true;
    return () => resting.forEach((element, index) => { element.inert = previous[index]; });
  }, [readingOrbit, positionedNodes, invitations]);

  const measureLabels = useCallback(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const labels: Record<string, MeasuredStageLabel> = {};
    for (const [id, button] of Object.entries(nodeRefs.current)) {
      const inner = button?.querySelector("[data-seed-caption]");
      if (inner instanceof HTMLElement && ((inner.offsetWidth && inner.offsetHeight) || button?.dataset.ordinaryTier)) {
        // Use the complete caption hit box for spacing, including its touch padding.
        const followsSource = button?.dataset.synthesisTier === "source" && Boolean(button.closest("[data-compact-synthesis]"));
        const followsSeed = Boolean(inner.offsetWidth && button?.dataset.ordinaryTier && button.closest("[data-compact-ordinary]"));
        labels[id] = { width: followsSource ? compactSourceCaptionWidth(inner) : followsSeed ? ordinaryCaptionWidth(inner) : inner.offsetWidth,
          ...(followsSource || followsSeed ? seedTitleGeometry(inner, followsSeed) : {}),
          inMist: inner.hasAttribute("data-mist-title"),
          height: inner.offsetHeight, anchorOffsetY: (button?.offsetHeight || 0)/2+10+inner.offsetHeight/2,
          surfaceRadius: Math.max(button?.offsetWidth || 0, button?.offsetHeight || 0) / 2 };
      }
    }
    const bounds = viewport.getBoundingClientRect(), insets = { top: 0, bottom: 0 };
    for (const chrome of viewport.closest('[data-testid="dialogue-shell"]')?.querySelectorAll<HTMLElement>("[data-stage-label-chrome]") || []) {
      const rect = chrome.getBoundingClientRect();
      if (!rect.width || !rect.height) continue;
      if (chrome.dataset.stageLabelChrome === "top") insets.top = Math.max(insets.top, rect.bottom - bounds.top);
      if (chrome.dataset.stageLabelChrome === "bottom") insets.bottom = Math.max(insets.bottom, bounds.bottom - rect.top);
    }
    const next = { width: viewport.clientWidth, height: viewport.clientHeight, labels, insets };
    setLabelGeometry(current => current.width === next.width && current.height === next.height &&
      current.insets.top === insets.top && current.insets.bottom === insets.bottom &&
      Object.keys(current.labels).length === Object.keys(labels).length &&
      Object.entries(labels).every(([id, size]) => current.labels[id]?.width === size.width && current.labels[id]?.height === size.height
        && current.labels[id]?.inMist === size.inMist && current.labels[id]?.wrapSourceTitle === size.wrapSourceTitle
        && current.labels[id]?.titleWidth === size.titleWidth && current.labels[id]?.titleOffsetX === size.titleOffsetX
        && current.labels[id]?.titleHeight === size.titleHeight && current.labels[id]?.titleOffsetY === size.titleOffsetY
        && current.labels[id]?.anchorOffsetY === size.anchorOffsetY && current.labels[id]?.surfaceRadius === size.surfaceRadius)
      ? current : next);
  }, []);

  useEffect(measureLabels, [measureLabels, nodes, quiet, readingOrbit, atmosphereVisible, stageLayoutMode, sizingSynthesisStage, compactStage, compactOrdinary, ordinaryStage]);
  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(measureLabels) : null;
    observer?.observe(viewport);
    const shell = viewport.closest('[data-testid="dialogue-shell"]');
    const watched = new Set<Element>();
    const refreshChrome = () => {
      const current = new Set(shell?.querySelectorAll("[data-stage-label-chrome]") || []);
      for (const element of watched) if (!current.has(element)) { observer?.unobserve(element); watched.delete(element); }
      for (const element of current) if (!watched.has(element)) { observer?.observe(element); watched.add(element); }
      measureLabels();
    };
    const mutation = new MutationObserver(records => {
      if (records.some(record => (record.target as Element).closest?.("[data-stage-label-chrome]") ||
        [...record.addedNodes, ...record.removedNodes].some(node => node instanceof Element &&
          (node.matches("[data-stage-label-chrome]") || node.querySelector("[data-stage-label-chrome]"))))) refreshChrome();
    });
    if (shell) mutation.observe(shell, { childList: true, subtree: true });
    refreshChrome();
    return () => { observer?.disconnect(); mutation.disconnect(); };
  }, [measureLabels]);

  const labelOffsets = useMemo(() => metaballRendererState === "ready" ? {} : layoutSeedLabels(positionedNodes.flatMap(({ node, position }) => {
    const size = labelGeometry.labels[node.id];
    return size?.width && size.height ? [{ id: node.id, ...size,
      followSource: compactStage && sizingSynthesisStage && node.sourceRole === "source",
      followSeed: compactOrdinary && Boolean(node.ordinaryTier),
      ordinaryTier: compactOrdinary ? node.ordinaryTier : undefined,
      x: position.x * labelGeometry.width / 100,
      y: position.y * labelGeometry.height / 100 + size.anchorOffsetY }] : [];
  }), labelGeometry.width, labelGeometry.height, positionedNodes.flatMap(({ node, position }) => {
    const size = labelGeometry.labels[node.id], radius = (synthesisGeometry[node.id]?.diameter || (size?.surfaceRadius || 0) * 2) / 2;
    return radius ? [{ id: node.id, x: position.x * labelGeometry.width / 100,
      y: position.y * labelGeometry.height / 100,
      radius: compactStage ? radius : Math.max(radius, sizingSynthesisStage ? MIN_SYNTHESIS_TARGET / 2 : 0),
      hitRadius: compactOrdinary ? MIN_STAGE_SEED_TARGET / 2 : compactStage && sizingSynthesisStage ? MIN_SYNTHESIS_TARGET / 2 : undefined }] : [];
  }), labelGeometry.insets), [positionedNodes, labelGeometry, metaballRendererState, compactStage, compactOrdinary, sizingSynthesisStage, synthesisGeometry]);

  const getGestureGeometry = useCallback((draggedId: string, viewport: { width: number; height: number }) => {
    const frame = trackRef.current && readSpatialFrame(trackRef.current);
    if (frame && frame.height) {
      const radii: Record<string, number> = {};
      const currentNodes = positionedNodes.map(item => {
        const projected = frame.rendered.find(node => node.id === item.node.id);
        if (!projected) return item;
        radii[item.node.id] = projected.radius * frame.height * (item.node.id === draggedId ? .9 : 1);
        return { ...item, position: { x: ((projected.center[0] - frame.pivot[0]) * frame.height / viewport.width + .5) * 100,
          y: (.5 - (projected.center[1] - frame.pivot[1]) * frame.height / viewport.height) * 100 } };
      });
      return { nodes: currentNodes, radii };
    }
    const track = trackRef.current?.getBoundingClientRect();
    const radii: Record<string, number> = {};
    const currentNodes = positionedNodes.map(item => {
      const rect = nodeRefs.current[item.node.id]?.getBoundingClientRect();
      radii[item.node.id] = (rect?.width && rect.height ? Math.max(rect.width,rect.height)/2
        : Math.min(viewport.width,viewport.height)*.1) * (item.node.id === draggedId ? .9 : 1);
      return rect?.width && rect.height && track?.width && track.height && item.node.id !== draggedId
        ? { ...item, position: { x: (rect.left+rect.width/2-track.left)/track.width*100,
          y: (rect.top+rect.height/2-track.top)/track.height*100 } } : item;
    });
    return { nodes: currentNodes, radii };
  }, [positionedNodes]);

  const setOrbitPreview = useCallback((orbit: SeedOrbit) => {
    orbitRef.current = orbit;
    const track = trackRef.current;
    if (!track) return;
    track.dataset.spaceYaw = String(orbit.yaw);
    track.dataset.spacePitch = String(orbit.pitch);
  }, []);

  const setPanPreview = useCallback((pan: StagePan) => {
    panRef.current = pan;
    const track = trackRef.current;
    if (!track) return;
    track.style.setProperty("--stage-touch-pan-x", `${pan.x}px`);
    track.style.setProperty("--stage-touch-pan-y", `${pan.y}px`);
    track.dataset.spacePanX = String(pan.x);
    track.dataset.spacePanY = String(pan.y);
  }, []);

  const resetView = useCallback(() => {
    stopOrbitAnimation();
    setOrbitPreview(DEFAULT_SEED_ORBIT);
    setPanPreview(DEFAULT_STAGE_PAN);
    zoomRef.current = 1;
    if (trackRef.current) trackRef.current.dataset.spaceZoom = "1";
    setViewRotated(false);
  }, [setOrbitPreview, setPanPreview, stopOrbitAnimation]);

  const touchNavigation = useStageTouchNavigation({
    hostRef: trackRef, layoutKey, disabled: suspended || !canPanStage || metaballRendererState === "fallback",
    getView: () => ({ orbit: { ...orbitRef.current }, zoom: zoomRef.current }),
    setView: ({ orbit, zoom }) => {
      setOrbitPreview(orbit);
      zoomRef.current = zoom;
      if (trackRef.current) trackRef.current.dataset.spaceZoom = String(zoom);
      setViewRotated(Math.abs(orbit.yaw) + Math.abs(orbit.pitch) + Math.abs(zoom - 1) + Math.abs(panRef.current.x) + Math.abs(panRef.current.y) > .001);
    },
    onStart: () => {
      cancelSingleGestureRef.current?.();
      setGesture(null);
      stopOrbitAnimation();
      suppressDragClickRef.current = true;
      cancelPress();
      cancelRead();
      actionsRef.current.onInteractionStart?.();
    },
    onEnd: () => { suppressClickUntilRef.current = performance.now() + 180; suppressDragClickRef.current = true; }
  });

  useEffect(() => {
    if (!cameraView || metaballRendererState === "fallback" || trackRef.current?.dataset.spacePaused === "true") return;
    if (cameraView.direction === "reset") { resetView(); return; }
    stopOrbitAnimation();
    const start = { ...orbitRef.current }, target = SEED_VIEWS[cameraView.direction];
    const delta = wrapSeedYaw(target.yaw - start.yaw);
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const began = performance.now();
    const step = (now: number) => {
      const t = reduced ? 1 : Math.min(1, (now - began) / 200), eased = 1 - (1 - t) ** 3;
      setOrbitPreview({ yaw: wrapSeedYaw(start.yaw + delta * eased), pitch: start.pitch + (target.pitch - start.pitch) * eased });
      if (t < 1) orbitAnimationRef.current = requestAnimationFrame(step);
      else { orbitAnimationRef.current = 0; setViewRotated(Math.abs(target.yaw) + Math.abs(target.pitch) + Math.abs(zoomRef.current - 1) + Math.abs(panRef.current.x) + Math.abs(panRef.current.y) > .001); }
    };
    orbitAnimationRef.current = requestAnimationFrame(step);
    return stopOrbitAnimation;
  }, [cameraView, metaballRendererState, resetView, setOrbitPreview, stopOrbitAnimation]);

  useEffect(() => {
    if (metaballRendererState === "fallback") resetView();
  }, [metaballRendererState, resetView]);

  const getScreenNodePosition = (node: DialogueStageNode): StagePoint => {
    const rect = nodeRefs.current[node.id]?.getBoundingClientRect();
    const track = trackRef.current?.getBoundingClientRect();
    return rect?.width && rect.height && track?.width && track.height
      ? { x: (rect.left+rect.width/2-track.left)/track.width*100,
        y: (rect.top+rect.height/2-track.top)/track.height*100 } : getNodePosition(node);
  };

  const setNodeDragPreview = useCallback((nodeId: string, offsetX: number, offsetY: number, depth?: number) => {
    const node = nodeRefs.current[nodeId];
    if (!node) {
      return;
    }

    node.style.setProperty("--stage-node-drag-x", `${offsetX}px`);
    node.style.setProperty("--stage-node-drag-y", `${offsetY}px`);
    if (depth !== undefined) node.dataset.spaceDepth = String(depth);
  }, []);

  const clearNodeDragPreview = useCallback((nodeId: string) => {
    setNodeDragPreview(nodeId, 0, 0);
  }, [setNodeDragPreview]);

  useEffect(() => {
    Object.keys(nodeRefs.current).forEach(clearNodeDragPreview);
    setGesture(null);
    resetView();
    setCarryingSeed(false);
    didDragRef.current = false;
    suppressClickUntilRef.current = 0;
    suppressDragClickRef.current = false;
    activePointerTargetRef.current = null;
    setSynthesisCandidateId(null);
    setAttractionPartnerId(null);
    contactRef.current = null;
    resetArm();
  }, [clearNodeDragPreview, layoutKey, resetArm, resetView]);

  useEffect(() => {
    if (!gesture) {
      return;
    }

    let finished = false;
    const gestureRect = viewportRef.current?.getBoundingClientRect();
    const initialFrame = trackRef.current && readSpatialFrame(trackRef.current);
    const renderHeight = initialFrame?.height || viewportRef.current?.parentElement?.getBoundingClientRect().height || gestureRect?.height || 1;
    const sceneScale = initialFrame?.scale || 1;
    const dragPosition = (clientX: number, clientY: number) => {
      if (gesture.kind !== "node" || !gestureRect?.width || !gestureRect.height) return null;
      const start = gesture.startScreenPosition || gesture.startPosition;
      const screen = { x: start.x + (clientX - gesture.startClientX) / gestureRect.width * 100,
        y: start.y + (clientY - gesture.startClientY) / gestureRect.height * 100 };
      const draggedNode = nodes.find(node => node.id === gesture.nodeId);
      const position = clampNodePosition(dragSpatialStagePoint(screen, gesture.startPosition, gesture.nodeId, orbitRef.current,
        gestureRect, renderHeight, gesture.startViewDepth, sceneScale), draggedNode?.isGrowthPerspective ? GROWTH_NODE_MAX_Y_PERCENT : NODE_MAX_Y_PERCENT);
      return { position, screen: spatialStagePoint(position, gesture.nodeId, orbitRef.current, gestureRect, renderHeight, false, sceneScale) };
    };
    const eligibleAt = (screen: StagePoint, counterpartId: string) => {
      if (gesture.kind !== "node" || !trackRef.current || !gestureRect) return true;
      const frame = readSpatialFrame(trackRef.current);
      if (!frame) return true;
      const source = frame.base.find(node => node.id === gesture.nodeId), partner = frame.base.find(node => node.id === counterpartId);
      if (!source || !partner) return false;
      return canCaptureSpatialPair({ ...source, center: [frame.pivot[0] + (screen.x / 100 - .5) * gestureRect.width / frame.height,
        frame.pivot[1] + (.5 - screen.y / 100) * gestureRect.height / frame.height],
        ...(gesture.startViewDepth !== undefined ? { depth: gesture.startViewDepth * SEED_CAMERA_DISTANCE / SEED_WORLD_CAMERA_DISTANCE * frame.scale } : {}) }, partner);
    };
    const contactNow = (counterpartId: string) => {
      if (gesture.kind !== "node" || !trackRef.current) return true;
      const frame = readSpatialFrame(trackRef.current);
      if (!frame) return true;
      const source = frame.rendered.find(node => node.id === gesture.nodeId), partner = frame.rendered.find(node => node.id === counterpartId);
      const touching = !!source && !!partner && spatialPairInContact(source, partner, physicalContactRef.current === counterpartId);
      physicalContactRef.current = touching ? counterpartId : null;
      return touching;
    };
    const handlePointerMove = (event: PointerEvent) => {
      if (finished || event.pointerId !== gesture.pointerId || trackRef.current?.dataset.spacePaused === "true") {
        return;
      }

      const viewport = viewportRef.current;
      if (!viewport) {
        return;
      }

      const rect = gestureRect;
      if (!rect?.width || !rect.height) {
        return;
      }

      if (gesture.kind === "node") {
        if (Math.abs(event.clientX - gesture.startClientX) > 4 || Math.abs(event.clientY - gesture.startClientY) > 4) {
          if (!didDragRef.current) {
            setCarryingSeed(true);
            actionsRef.current.onInteractionStart?.();
            cancelPress();
            cancelRead();
          }
          didDragRef.current = true;
        }
        const next = dragPosition(event.clientX, event.clientY);
        if (!next) return;
        const nextPosition = next.position;
        setNodeDragPreview(
          gesture.nodeId,
          (nextPosition.x - gesture.startPosition.x) / 100 * rect.width,
          (nextPosition.y - gesture.startPosition.y) / 100 * rect.height,
          nextPosition.z
        );
        const geometry = getGestureGeometry(gesture.nodeId,rect);
        const candidateInput = {
          draggedNodeId: gesture.nodeId,
          draggedPosition: next.screen,
          ...geometry,
          action: synthesisAction,
          resolveAction: resolveSynthesisAction,
          viewport: rect,
          retainedCounterpartId: contactRef.current,
          isEligible: (id: string) => eligibleAt(next.screen, id)
        };
        const candidate = actionsRef.current.generationBusy ? null : findSynthesisGestureCandidate(candidateInput);
        const approach = actionsRef.current.generationBusy ? null : findSynthesisGestureCandidate({ ...candidateInput, phase: "approach", retainedCounterpartId: candidate?.counterpartNodeId });
        setAttractionPartnerId(approach?.counterpartNodeId || null);
        contactRef.current = candidate?.counterpartNodeId || null;
        const counterpart = candidate && geometry.nodes.find(({ node }) => node.id === candidate.counterpartNodeId);
        if (counterpart) {
          const midpoint = {
            x: (next.screen.x + counterpart.position.x) / 2,
            y: (next.screen.y + counterpart.position.y) / 2
          };
          synthesisLabelPositionRef.current = midpoint;
          const size = Math.max(nodeRefs.current[gesture.nodeId]?.offsetHeight || 0,
            nodeRefs.current[counterpart.node.id]?.offsetHeight || 0);
          synthesisLabelOffsetRef.current = size/2+18;
          if (synthesisLabelRef.current) {
            synthesisLabelRef.current.style.left = `${midpoint.x}%`;
            synthesisLabelRef.current.style.top = `${midpoint.y}%`;
            synthesisLabelRef.current.style.setProperty("--pair-caption-offset", `${synthesisLabelOffsetRef.current}px`);
          }
        }
        setSynthesisCandidateId(candidate?.counterpartNodeId || null);
        if (!candidate || !didDragRef.current) resetArm();
        else if (armRef.current?.key !== candidate.action.key) {
          resetArm();
          const arm = { key: candidate.action.key, ready: false, timer: 0 };
          let contactAt: number | null = null;
          const check = () => {
            if (armRef.current !== arm || actionsRef.current.generationBusy) return;
            const now = Date.now();
            if (!contactNow(candidate.counterpartNodeId)) {
              contactAt = null;
              if (arm.ready) { arm.ready = false; setSynthesisArmed(false); }
            }
            else if (contactAt === null) contactAt = now;
            const remaining = contactAt === null ? LIQUID_DWELL_MS : LIQUID_DWELL_MS - (now - contactAt);
            if (remaining <= 0 && !arm.ready) { arm.ready = true; setSynthesisArmed(true); }
            // Keep checking after arming: pulling apart invalidates the dwell,
            // so reconnecting cannot submit using an old completed hold.
            arm.timer = window.setTimeout(check, remaining > 0 ? Math.min(32, remaining) : 32);
          };
          armRef.current = arm;
          check();
        }
        return;
      }

      const dx = event.clientX - gesture.startClientX, dy = event.clientY - gesture.startClientY;
      if (gesture.kind === "pan") {
        if (Math.abs(dx) > 4 || Math.abs(dy) > 4) didDragRef.current = true;
        if (didDragRef.current) {
          setPanPreview({ x: gesture.startPan.x + dx, y: gesture.startPan.y + dy });
          setViewRotated(true);
        }
        return;
      }
      // Vertical touch gestures remain native page scrolling.
      if (gesture.pointerType === "touch" && !didDragRef.current && (Math.abs(dx) < 10 || Math.abs(dx) < Math.abs(dy) * 1.15)) return;
      if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
        didDragRef.current = true;
      }
      if (didDragRef.current) setOrbitPreview(orbitSeedSpace(gesture.startOrbit, dx, dy));
    };

    const finishPointer = (event: PointerEvent, cancelled: boolean, handingOver = false) => {
      if (finished || event.pointerId !== gesture.pointerId) {
        return;
      }
      // Releasing capture can synchronously notify another gesture listener.
      finished = true;
      // A queued release must never submit a fusion underneath the overview.
      if (trackRef.current?.dataset.spacePaused === "true") cancelled = gesture.kind === "node";

      if (gesture.kind === "node") {
        const viewport = viewportRef.current;
        const rect = viewport?.getBoundingClientRect();
        const next = !cancelled ? dragPosition(event.clientX, event.clientY) : null;
        const nextPosition = next?.position || gesture.startPosition;

        if (!cancelled) {
          if (didDragRef.current) {
            if (sizingSynthesisStage && synthesisResultId) {
              setSynthesisStageNodePosition(layoutKey, synthesisResultId, gesture.nodeId, nextPosition, synthesisLayoutMode);
            } else setStageNodePosition(layoutKey, gesture.nodeId, nextPosition, stageLayoutMode);
          }
          const candidate = rect?.width && rect.height
            ? findSynthesisGestureCandidate({
                draggedNodeId: gesture.nodeId,
                draggedPosition: next?.screen || nextPosition,
                ...getGestureGeometry(gesture.nodeId,rect),
                action: synthesisAction,
                resolveAction: resolveSynthesisAction,
                viewport: rect,
                retainedCounterpartId: contactRef.current,
                isEligible: (id: string) => eligibleAt(next?.screen || nextPosition, id)
              })
            : null;
          if (didDragRef.current && candidate && armRef.current?.ready &&
            armRef.current.key === candidate.action.key && contactNow(candidate.counterpartNodeId) && !actionsRef.current.generationBusy) {
            actionsRef.current.onProposeSynthesis?.(candidate.action);
          }
        }
        if (cancelled) {
          const element = nodeRefs.current[gesture.nodeId];
          if (element) { if (gesture.startPosition.z !== undefined) element.dataset.spaceDepth = String(gesture.startPosition.z); else delete element.dataset.spaceDepth; }
        }
        clearNodeDragPreview(gesture.nodeId);
      } else if (gesture.kind === "pan") {
        if (cancelled) setPanPreview(gesture.startPan);
        setViewRotated(Math.abs(orbitRef.current.yaw) + Math.abs(orbitRef.current.pitch) + Math.abs(zoomRef.current - 1) + Math.abs(panRef.current.x) + Math.abs(panRef.current.y) > .001);
      } else {
        if (cancelled) setOrbitPreview(gesture.startOrbit);
        setViewRotated(Math.abs(orbitRef.current.yaw) + Math.abs(orbitRef.current.pitch) + Math.abs(zoomRef.current - 1) + Math.abs(panRef.current.x) + Math.abs(panRef.current.y) > .001);
      }

      setCarryingSeed(false);
      const held = pressRef.current?.element.dataset.seedPress === "ready";
      cancelPress();
      if (didDragRef.current || held || cancelled) {
        secondTap.current = null;
        suppressClickUntilRef.current = performance.now() + 180;
        suppressDragClickRef.current = true;
      }

      if (
        !handingOver &&
        activePointerTargetRef.current &&
        typeof activePointerTargetRef.current.releasePointerCapture === "function" &&
        activePointerTargetRef.current.hasPointerCapture?.(gesture.pointerId)
      ) {
        activePointerTargetRef.current.releasePointerCapture(gesture.pointerId);
      }

      activePointerTargetRef.current = null;
      didDragRef.current = false;
      setSynthesisCandidateId(null);
      setAttractionPartnerId(null);
      contactRef.current = null;
      resetArm();
      setGesture(null);
      if (held && !cancelled && gesture.kind === "node") actionsRef.current.onPolarity?.(gesture.nodeId, { x: gesture.startClientX, y: gesture.startClientY });
    };

    const handlePointerUp = (event: PointerEvent) => finishPointer(event, false);
    const handlePointerCancel = (event: PointerEvent) => finishPointer(event, true);
    const handleCaptureLoss = (event: PointerEvent) => finishPointer(event, gesture.kind === "node");
    const cancelGesture = () => finishPointer({ pointerId: gesture.pointerId } as PointerEvent, true);
    const handOverGesture = () => finishPointer({ pointerId: gesture.pointerId } as PointerEvent, gesture.kind === "node", gesture.kind === "pan");
    cancelSingleGestureRef.current = handOverGesture;
    const suspendGesture = () => finishPointer({ pointerId: gesture.pointerId } as PointerEvent, gesture.kind === "node");
    const hidden = () => { if (document.hidden) suspendGesture(); };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); cancelGesture(); }
    };

    if (suspended) {
      suspendGesture();
      return;
    }

    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp);
    window.addEventListener("pointercancel", handlePointerCancel);
    window.addEventListener("lostpointercapture", handleCaptureLoss);
    window.addEventListener("blur", suspendGesture);
    document.addEventListener("visibilitychange", hidden);
    window.addEventListener("keydown", handleKeyDown);

    return () => {
      if (cancelSingleGestureRef.current === handOverGesture) cancelSingleGestureRef.current = null;
      if (gesture.kind === "node") {
        clearNodeDragPreview(gesture.nodeId);
      }
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
      window.removeEventListener("pointercancel", handlePointerCancel);
      window.removeEventListener("lostpointercapture", handleCaptureLoss);
      window.removeEventListener("blur", suspendGesture);
      document.removeEventListener("visibilitychange", hidden);
      window.removeEventListener("keydown", handleKeyDown);
      resetArm();
    };
  }, [
    clearNodeDragPreview,
    gesture,
    layoutKey,
    nodes,
    setNodeDragPreview,
    setStageNodePosition,
    setSynthesisStageNodePosition,
    setOrbitPreview,
    setPanPreview,
    stageLayoutMode,
    sizingSynthesisStage,
    synthesisResultId,
    synthesisLayoutMode,
    synthesisAction,
    resolveSynthesisAction,
    getGestureGeometry,
    resetArm,
    cancelPress,
    cancelRead,
    positionedNodes,
    suspended
  ]);

  const handleStagePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (readingOrbit || deferredEncounterId || suspended || gesture || touchNavigation.blocksSinglePointer() || !canPanStage || metaballRendererState === "fallback" || event.button !== 0 || (event.target !== event.currentTarget && event.target !== trackRef.current)) {
      return;
    }
    event.preventDefault();
    stopOrbitAnimation();
    if (typeof event.currentTarget.setPointerCapture === "function") {
      event.currentTarget.setPointerCapture(event.pointerId);
    }
    activePointerTargetRef.current = event.currentTarget;
    didDragRef.current = false;
    setGesture(event.pointerType === "touch" ? {
      kind: "pan",
      pointerId: event.pointerId,
      startClientX: event.clientX,
      startClientY: event.clientY,
      startPan: { ...panRef.current }
    } : {
      kind: "orbit",
      pointerId: event.pointerId,
      startClientX: event.clientX,
      startClientY: event.clientY,
      startOrbit: orbitRef.current,
      pointerType: event.pointerType
    });
  };

  const handleNodePointerDown = (event: ReactPointerEvent<HTMLButtonElement>, node: DialogueStageNode) => {
    if (suspended || gesture || touchNavigation.blocksSinglePointer()) return;
    suppressDragClickRef.current = false;
    pointerTypeRef.current = event.pointerType;
    secondTap.current = event.pointerType === "touch" && pendingRead.current?.pointerType === "touch" &&
      pendingRead.current.id === node.id ? node.id : null;
    cancelRead();
    // Reading and the separated pair use point selection.
    if (readingOrbit || deferredEncounterId) return;
    if (event.button !== 0) {
      return;
    }
    stopOrbitAnimation();
    if (shortcutsEnabled && onPolarity) {
      const element = event.currentTarget;
      element.dataset.seedPress = "waiting";
      pressRef.current = { element, timer: window.setTimeout(() => {
        element.dataset.seedPress = "ready";
      }, POLARITY_HOLD_MS) };
    }
    const frame = trackRef.current && readSpatialFrame(trackRef.current);
    // Collision avoidance is a temporary visual offset. Using it as the drag
    // plane would permanently move a copy away from its concept's real depth.
    const actualDepth = frame?.base.find(item => item.id === node.id)?.depth;
    const startViewDepth = actualDepth === undefined ? undefined : actualDepth / (frame?.scale || 1) * SEED_WORLD_CAMERA_DISTANCE / SEED_CAMERA_DISTANCE;
    if (event.pointerType !== "touch") event.preventDefault();
    if (typeof event.currentTarget.setPointerCapture === "function") {
      event.currentTarget.setPointerCapture(event.pointerId);
    }
    activePointerTargetRef.current = event.currentTarget;
    didDragRef.current = false;
    setGesture({
      kind: "node",
      pointerId: event.pointerId,
      nodeId: node.id,
      startClientX: event.clientX,
      startClientY: event.clientY,
      startPosition: getNodePosition(node),
      startScreenPosition: getScreenNodePosition(node), startViewDepth
    });
  };

  const handleNodeClick = (node: DialogueStageNode, detail: number) => {
    if (suppressDragClickRef.current) {
      suppressDragClickRef.current = false;
      return;
    }
    if (detail && performance.now() < suppressClickUntilRef.current) {
      return;
    }

    cancelRead();
    const select = () => { actionsRef.current.onSelect(node.id); actionsRef.current.onPrimaryAction?.(node.id); };
    if (readingOrbit) {
      if (readingOrbit.places[node.id]?.role === "satellite") select();
      return;
    }
    if (!onSplit || !shortcutsEnabled || !detail) {
      select();
      return;
    }
    const pointerType = pointerTypeRef.current;
    // Some touch browsers report two single clicks, others send a trailing dblclick.
    if (pointerType === "touch" && secondTap.current === node.id) {
      secondTap.current = null;
      onSplit(node.id);
      return;
    }
    if (pointerType !== "touch" && detail > 1) return;
    onSelectionPending?.(true);
    pendingRead.current = { id: node.id, pointerType, timer: window.setTimeout(() => {
      pendingRead.current = null;
      actionsRef.current.onSelectionPending?.(false);
      select();
    }, pointerType === "touch" ? 235 : 260) };
  };

  const focusStageNode = positionedNodes.find(({ node }) => node.relation === "focus") || null;
  const synthesisLabelNodes = gesture?.kind === "node" && synthesisCandidateId
    ? [nodes.find(node => node.id === gesture.nodeId), nodes.find(node => node.id === synthesisCandidateId)]
      .filter((node): node is DialogueStageNode => Boolean(node))
    : [];
  const pendingAnchor = pendingPreview?.kind === "branches"
    ? positionedNodes.find(({ node }) => node.id === pendingPreview.anchorNodeId) || focusStageNode
    : null;
  const opening = nodes.length === 0;
  const pendingAnchorPosition = pendingAnchor?.position || { x: 50, y: opening ? 40 : 42 };
  const pendingSpread = opening ? { x: 15, y: 14 } : { x: 20, y: 28 };
  const pendingBranchNodes = pendingPreview?.kind === "branches"
    ? {
        thesis: clampNodePosition(pendingPreview.polarityAxis?.placement === "y" ? { x: 42, y: 72 }
          : pendingPreview.polarityAxis?.placement === "z" ? { x: 42, y: 54, z: -.46 }
            : { x: pendingAnchorPosition.x - pendingSpread.x, y: pendingAnchorPosition.y + pendingSpread.y }),
        antithesis: clampNodePosition(pendingPreview.polarityAxis?.placement === "y" ? { x: 58, y: 28 }
          : pendingPreview.polarityAxis?.placement === "z" ? { x: 58, y: 46, z: .46 }
            : { x: pendingAnchorPosition.x + pendingSpread.x, y: pendingAnchorPosition.y + pendingSpread.y }),
        axis: pendingPreview.polarityAxis,
        anchor: pendingAnchorPosition,
        prompt: pendingPreview.prompt.trim() || "新的想法"
      }
    : null;
  const pendingSynthesisSources = pendingPreview?.kind === "synthesis"
    ? {
        thesis: positionedNodes.find(({ node }) => node.id === pendingPreview.thesisId) || null,
        antithesis: positionedNodes.find(({ node }) => node.id === pendingPreview.antithesisId) || null,
        label: pendingPreview.label
      }
    : null;
  const pendingSynthesisMark = pendingSynthesisSources?.thesis && pendingSynthesisSources.antithesis
    ? {
        thesis: pendingSynthesisSources.thesis,
        antithesis: pendingSynthesisSources.antithesis,
        label: pendingSynthesisSources.label,
        center: {
          x: (pendingSynthesisSources.thesis.position.x + pendingSynthesisSources.antithesis.position.x) / 2,
          y: (pendingSynthesisSources.thesis.position.y + pendingSynthesisSources.antithesis.position.y) / 2
        }
      }
    : null;
  let pendingSourceColors: SeedSourceColors | undefined;
  if (pendingSynthesisMark) {
    const { thesis, antithesis } = pendingSynthesisMark;
    const color = ({ node }: typeof thesis) =>
      node.semanticColor ?? semanticSeedColor(stageSeedRole(node), node.generation, seedColorPolarity(node.perspective));
    // The graph reorders unlike stances on save. Follow that order for
    // pigment only, keeping the gesture, request and origin IDs untouched.
    pendingSourceColors = synthesisSourceRank(thesis.node.branchType) > synthesisSourceRank(antithesis.node.branchType)
      ? [color(antithesis), color(thesis)] : [color(thesis), color(antithesis)];
  }
  const pendingBranchOrigin = pendingAnchor?.node.id || (nodes.length === 0 ? "empty-root" : undefined);
  const spaceControls = nodes.length > 0 && metaballRendererState !== "fallback" ? (
    <div className={styles.spaceControls}>
      <span className={styles.screenReaderOnly}>{stageGestureHint(isCoarsePointer)}</span>
      <button type="button" onClick={resetView} disabled={!viewRotated} aria-label="复位三维视角" data-hint="复位视角">
        <StageIcon name="reset" />
      </button>
    </div>
  ) : null;
  return (
    <section
      className={styles.stagePanel}
      aria-labelledby="dialogue-stage-heading"
      data-testid="dialogue-stage"
      data-suspended={suspended ? "true" : undefined}
      aria-hidden={suspended || undefined}
      inert={suspended ? true : undefined}
      data-stage-density={nodes.length > 4 ? "dense" : "spacious"}
      data-layout={hasGrowthPerspectives ? "growth" : undefined}
      data-growth-compact-rows={hasGrowthPerspectives ? growthCompactRows : undefined}
      data-growth-density={growthChildCount >= 5 ? "dense" : undefined}
      style={{ "--growth-stage-min-height": growthStageMinHeight } as CSSProperties}
    >
      <div className={styles.stageHeader}>
        <p className={styles.eyebrow}>舞台</p>
        <h2 id="dialogue-stage-heading">当前结构</h2>
      </div>
      <div className={styles.stageCanvas}>
        {activeRendererMode ? (
          <DialogueMetaballLayer key={activeRendererMode} hostRef={trackRef} onStateChange={setMetaballRendererState}
            rendererMode={activeRendererMode} onRendererStatus={onRendererStatus} />
        ) : null}
        <div className={styles.stageGlow} />
        <div className={styles.stageGlowSecondary} />
        <div
          ref={viewportRef}
          className={[
            styles.stageViewport,
            gesture?.kind === "orbit" || gesture?.kind === "pan" || touchNavigation.navigating ? styles.stageViewportPanning : ""
          ].join(" ")}
          data-testid="dialogue-stage-viewport"
          onPointerDown={handleStagePointerDown}
          onPointerDownCapture={touchNavigation.onPointerDownCapture}
        >
          {relationshipHint ? (
            <p className={styles.stageRelationshipHint} data-testid="dialogue-stage-hint">
              {relationshipHint}
            </p>
          ) : null}
          <div
            ref={trackRef}
            data-space-paused={suspended ? "true" : undefined}
            data-compact-stage={compactStage ? "true" : undefined}
            data-compact-ordinary={compactOrdinary ? "true" : undefined}
            data-synthesis-stage={sizingSynthesisStage ? "true" : undefined}
            data-compact-synthesis={compactStage && sizingSynthesisStage ? "true" : undefined}
            data-atmosphere={atmosphereVisible ? "true" : "false"}
            data-theme={theme}
            data-space={metaballRendererState === "fallback" ? "flat" : "3d"}
            data-space-yaw="0"
            data-space-pitch="0"
            data-space-zoom="1"
            data-space-pan-x="0"
            data-space-pan-y="0"
            data-liquid-partner={attractionPartnerId || undefined}
            data-carrying={carryingSeed ? "true" : undefined}
            data-liquid-contact={synthesisCandidateId || undefined}
            data-liquid-armed={synthesisArmed ? "true" : undefined}
            data-label-inset-top={labelGeometry.insets.top}
            data-label-inset-bottom={labelGeometry.insets.bottom}
            className={[
              styles.stageTrack,
              canPanStage ? styles.stageTrackInteractive : "",
              gesture?.kind === "orbit" || gesture?.kind === "pan" ? styles.stageTrackPanning : ""
            ].join(" ")}
            style={
              {
                "--stage-pan-x": `${resolvedPan.x}px`,
                "--stage-pan-y": `${resolvedPan.y}px`,
                "--reading-main-max-diameter": readingOrbit && labelGeometry.height ? `${Math.round(labelGeometry.height * .7)}px` : undefined,
                "--liquid-dwell-duration": `${LIQUID_DWELL_MS}ms`
              } as CSSProperties
            }
            tabIndex={nodes.length ? readingOrbit ? -1 : 0 : undefined}
            aria-label={nodes.length ? "三维种子舞台：单指拖空白平移，拖动球体合成；双指或方向键转动视角，双指开合缩放，Home 复位" : undefined}
            onKeyDown={event => {
              if (event.key === "Enter" || event.key === " ") suppressDragClickRef.current = false;
              if (event.target !== event.currentTarget || !nodes.length || metaballRendererState === "fallback") return;
              if (gesture && /^(Home|ArrowLeft|ArrowRight|ArrowUp|ArrowDown)$/.test(event.key)) {
                event.preventDefault(); return;
              }
              if (event.key === "Home") { event.preventDefault(); resetView(); return; }
              const shifts: Record<string, [number, number]> = { ArrowLeft: [-24,0], ArrowRight: [24,0], ArrowUp: [0,-24], ArrowDown: [0,24] };
              const shift = shifts[event.key];
              if (!shift) return;
              event.preventDefault();
              stopOrbitAnimation();
              setOrbitPreview(orbitSeedSpace(orbitRef.current, ...shift));
              setViewRotated(true);
            }}
            data-testid="dialogue-stage-track"
            data-reading-orbit={readingOrbit ? "true" : undefined}
            data-deferred-encounter={deferredEncounterId ? "true" : undefined}
            data-metaball-renderer={metaballRendererState}
          >
            {thinkingSpace && onAimThinking && nodes.length ? <StageField space={thinkingSpace} nodes={nodes}
              carrying={carryingSeed && !quiet}
              hidden={viewRotated || Boolean(readingOrbit) || suspended || (metaballRendererState === "fallback" && !isJohari(thinkingSpace))}
              synthesisActive={synthesisActive || Boolean(synthesisResultId) || Boolean(deferredEncounterId)}
              onFocus={onAimThinking} /> : null}
            {pendingBranchNodes ? (
              <div
                className={styles.stagePendingLayer}
                data-testid="dialogue-stage-pending-branches"
                data-opening={!nodes.length ? "true" : undefined}
                aria-hidden="true"
              >
                {!nodes.length ? (
                  <div
                    className={[styles.stagePendingGhost, styles.stagePendingRoot].join(" ")}
                    style={{ left: `${pendingBranchNodes.anchor.x}%`, top: `${pendingBranchNodes.anchor.y}%` }}
                    data-testid="dialogue-stage-pending-root"
                    data-metaball-surface="empty-root"
                    data-seed-semantic-color={openingCenterColor}
                    data-seed-source-colors={sourceColorAttributes(openingSourceColors)}
                    data-liquid-pending="true"
                    data-metaball-role="user"
                    data-metaball-relation="focus"
                    data-liquid-color-key={pendingBranchNodes.prompt}
                    aria-hidden="true"
                  >
                    {quiet && !atmosphereVisible && <span className={styles.openingTitle}>{seedTitle(pendingBranchNodes.prompt, 9)}</span>}
                  </div>
                ) : null}
                <div
                  className={[styles.stagePendingGhost, styles.stagePendingThesis].join(" ")}
                  style={{ left: `${pendingBranchNodes.thesis.x}%`, top: `${pendingBranchNodes.thesis.y}%` }}
                  data-testid="dialogue-stage-pending-thesis"
                  data-metaball-surface="pending-thesis"
                  data-liquid-pending="true"
                  data-liquid-origins={pendingBranchOrigin ? JSON.stringify([pendingBranchOrigin]) : undefined}
                  data-metaball-role={pendingBranchNodes.axis ? "neutral" : "thesis"}
                  data-space-depth={pendingBranchNodes.thesis.z}
                  data-metaball-relation="child"
                  data-liquid-color-key={pendingBranchNodes.prompt}
                  aria-hidden="true"
                />
                <div
                  className={[styles.stagePendingGhost, styles.stagePendingAntithesis].join(" ")}
                  style={{ left: `${pendingBranchNodes.antithesis.x}%`, top: `${pendingBranchNodes.antithesis.y}%` }}
                  data-testid="dialogue-stage-pending-antithesis"
                  data-metaball-surface="pending-antithesis"
                  data-liquid-pending="true"
                  data-liquid-origins={pendingBranchOrigin ? JSON.stringify([pendingBranchOrigin]) : undefined}
                  data-metaball-role={pendingBranchNodes.axis ? "neutral" : "antithesis"}
                  data-space-depth={pendingBranchNodes.antithesis.z}
                  data-metaball-relation="child"
                  data-liquid-color-key={pendingBranchNodes.prompt}
                  aria-hidden="true"
                />
              </div>
            ) : null}
            {pendingSynthesisMark ? (
              <div
                className={styles.stagePendingLayer}
                data-testid="dialogue-stage-pending-synthesis"
                aria-hidden="true"
              >
                <div
                  className={[styles.stagePendingGhost, styles.stagePendingSynthesis].join(" ")}
                  style={{ left: `${pendingSynthesisMark.center.x}%`, top: `${pendingSynthesisMark.center.y}%`, ...sourceColorStyle(pendingSourceColors) }}
                  data-testid="dialogue-stage-pending-synthesis-node"
                  data-metaball-surface="pending-synthesis"
                  data-liquid-pending="true"
                  data-liquid-origins={JSON.stringify([pendingSynthesisMark.thesis.node.id, pendingSynthesisMark.antithesis.node.id])}
                  data-metaball-role="synthesis"
                  data-metaball-relation="decorative"
                  data-liquid-color-key={pendingSynthesisMark.label}
                  data-seed-source-colors={sourceColorAttributes(pendingSourceColors)}
                  data-seed-semantic-color={pendingSourceColors
                    ? mixSemanticSeedColors(...pendingSourceColors).join(" ") : undefined}
                  aria-hidden="true"
                />
              </div>
            ) : null}
            {synthesisCandidateId ? (
              <>
              <div ref={synthesisLabelRef} className={styles.synthesisPairLabel} aria-hidden="true" data-seed-caption
                data-testid="dialogue-synthesis-pair-label"
                style={{ left: `${synthesisLabelPositionRef.current.x}%`, top: `${synthesisLabelPositionRef.current.y}%`,
                  "--pair-caption-offset": `${synthesisLabelOffsetRef.current}px` } as CSSProperties}>
                {synthesisLabelNodes.map(node => <span key={node.id}>
                  {!quiet && <small>{polarityLabel(node.polarity) || node.branchType || "想法"}</small>}
                  <strong>{quiet ? seedTitle(node.label) : node.label}</strong>
                </span>)}
              </div>
              <p
                className={styles.screenReaderOnly}
                role="status"
                aria-live="polite"
                data-testid="dialogue-synthesis-bridge-preview"
                data-armed={synthesisArmed ? "true" : "false"}
              >
                {synthesisArmed ? "可以松手合成，移开取消" : "液滴正在靠近"}
              </p>
              </>
            ) : null}
            {!nodes.length && !pendingBranchNodes ? (
              <>
                <button type="button" className={styles.emptySeed}
                  aria-label="写下第一句，点此输入一个想法" data-testid="dialogue-empty-stage-hint"
                  data-forming={emptyDraftLength > 0 ? "true" : undefined}
                  onClick={() => onPrimaryAction?.(null)}>
                  <span className={styles.emptySeedCue} aria-hidden="true"><StageIcon name="write" />写下第一句</span>
                  {quiet && emptyDraftTitle && <span className={styles.openingTitle} aria-hidden="true">{emptyDraftTitle}</span>}
                  <span className={styles.screenReaderOnly}>{emptyStageHint}</span>
                </button>
                {emptyAction ? (
                  <button
                    type="button"
                    className={styles.emptyStageAction}
                    onClick={emptyAction.onTrigger}
                  >
                    {emptyAction.label}
                  </button>
                ) : null}
              </>
            ) : null}
            {opening && (
              <span className={styles.openingWash} data-testid="dialogue-opening-wash" aria-hidden="true"
                data-pending={pendingBranchNodes ? "true" : undefined}
                style={{ "--draft": Math.min(1, (pendingBranchNodes?.prompt.length ?? emptyDraftLength) / 48).toFixed(3) } as CSSProperties}>
                <span className={styles.emptySeedBody} />
              </span>
            )}
            {invitations.map(invitation => {
              const chosen = thinkingSpace?.focus["johari-self"] === invitation.self && thinkingSpace.focus["johari-others"] === invitation.others;
              return <button key={invitation.label} type="button" className={styles.readingInvitation}
                data-reading-role="invitation" data-preserve-seed-reading="true" aria-pressed={chosen}
                aria-label={`下一个想法从「${invitation.label}」展开`}
                style={{ left: `${invitation.x}%`, top: `${invitation.y}%` }}
                onClick={() => onAimThinking?.(chosen ? { "johari-self": 0, "johari-others": 0 }
                  : { "johari-self": invitation.self, "johari-others": invitation.others })}>
                {invitation.label}
              </button>;
            })}
            {positionedNodes.map(({ node, position }) => {
              const isDragging = gesture?.kind === "node" && gesture.nodeId === node.id;
              const polarity = seedColorPolarity(node.perspective);
              const pole = polarityLabel(node.polarity);
              const attended = node.id === focusNodeId || !attentionIds?.length || attentionIds.includes(node.id) || isDragging ||
                node.id === attractionPartnerId || node.id === synthesisCandidateId;
              // Aufhebung: once a 合 is in focus its sources stay, but step back a little.
              const sublated = node.relation === "source" && !isDragging && node.id !== attractionPartnerId && node.id !== synthesisCandidateId;
              const label = node.kind === "user" && node.preview && node.preview.length > node.label.length && node.preview.startsWith(node.label)
                ? `${node.label}…` : node.label;
              const origins = arrivalOrigins?.[node.id] || (node.id === arrivals?.firstId ? ["pending-thesis", arrivals.sourceId]
                : node.id === arrivals?.secondId ? ["pending-antithesis", arrivals.sourceId]
                  : node.id === eventNodeId ? ["pending-synthesis", ...nodes.filter(source => source.sourceRole === "source").map(source => source.id), ...(node.originNodeIds || [])]
                    : node.originNodeIds);
              const orbitRole = readingOrbit?.places[node.id]?.role;
              const ordinaryTier = ordinaryStage ? node.ordinaryTier : undefined;
              const wideTitle = (node.kind === "user" && node.sourceRole !== "source") || node.sourceRole === "result";
              const ordinaryAttention = ordinaryTier === "distant" && node.readingAttention !== undefined
                ? node.readingAttention : ordinaryTier ? ORDINARY_ATTENTION[ordinaryTier] : undefined;
              const encounterSide = deferredSourceIds ? (deferredSourceIds[0] === node.id ? -1 : 1) : undefined;
              const compactOrdinarySeed = compactOrdinary && Boolean(ordinaryTier);
              const seedRole = stageSeedRole(node);
              const baseColor = node.semanticColor ?? semanticSeedColor(seedRole, node.generation, polarity);
              const ordinaryMarker = pole || node.branchType || (seedRole === "synthesis" ? "合" : undefined);
              const synthesisSize = synthesisGeometry[node.id];
              const isCommonParent = Boolean(synthesisSize && node.id === commonParentId);
              const compactSynthesis = compactStage && synthesisSize;
              const mistTitle = quiet && !readingOrbit && !deferredEncounterId && !atmosphereVisible &&
                !node.instanceNumber && ordinaryTier !== "distant" && synthesisSize?.tier !== "distant";
              const title = quiet ? seedTitle(label, wideTitle || mistTitle ? 9 : 7) : label;
              // A short CJK name can use two balanced lines in the wash.
              // Keep prose, Latin names and emoji on their measured single line.
              const wrapMist = mistTitle && !wideTitle && /^\p{Script=Han}{7,9}…?$/u.test(title);
              const marker = node.sourceRole === "source" ? pole || node.branchType || "源" : "合";
              const size = labelGeometry.labels[node.id];
              const leader = !compactSynthesis && !compactOrdinarySeed && metaballRendererState !== "ready" && size ? seedLabelLeader({ id: node.id, ...size,
                x: position.x * labelGeometry.width / 100, y: position.y * labelGeometry.height / 100 + size.anchorOffsetY },
              labelOffsets[node.id] || { x: 0, y: 0 }, positionedNodes.flatMap(item => {
                const geometry = labelGeometry.labels[item.node.id];
                return geometry ? [{ id: item.node.id, x: item.position.x * labelGeometry.width / 100,
                  y: item.position.y * labelGeometry.height / 100, radius: geometry.surfaceRadius }] : [];
              })) : null;

              return (
                <button
                  key={node.id}
                  type="button"
                  ref={(element) => {
                    nodeRefs.current[node.id] = element;
                  }}
                  className={[
                    styles.stageNode,
                    node.branchType === "正" ? styles.stageNodeThesis : "",
                    node.branchType === "反" ? styles.stageNodeAntithesis : "",
                    node.branchType === "合" ? styles.stageNodeSynthesis : "",
                    node.displayRole === "synthesis-record" ? styles.stageNodeSynthesisRecord : "",
                    node.id === eventNodeId ? styles.stageNodeSynthesisEvent : "",
                    node.kind === "user" ? styles.stageNodeUser : "",
                    node.id === focusNodeId ? styles.stageNodeFocused : "",
                    node.relation === "ancestor" ? styles.stageNodeAncestor : "",
                    node.relation === "source" ? styles.stageNodeSource : "",
                    isDragging ? styles.stageNodeDragging : ""
                  ].join(" ")}
                  data-testid={`dialogue-stage-node-${node.id}`}
                  data-encounter-source={encounterSide}
                  data-carried={carryingSeed && (isDragging || node.id === attractionPartnerId || node.id === synthesisCandidateId) ? "true" : undefined}
                  data-arriving={arrivalOrigins?.[node.id] ? "true" : undefined}
                  data-event-state={node.id === eventNodeId ? "synthesis-reveal" : undefined}
                  data-display-role={node.displayRole}
                  data-metaball-surface={node.id}
                  data-liquid-origins={origins?.length ? JSON.stringify([...new Set(origins)]) : undefined}
                  data-seed-concept={node.conceptId || node.id}
                  data-seed-instance={node.instanceNumber}
                  data-source-role={node.sourceRole}
                  data-common-parent={isCommonParent ? "true" : undefined}
                  data-ordinary-tier={ordinaryTier}
                  data-synthesis-tier={synthesisSize?.tier}
                  data-seed-focus={attended ? "related" : "background"}
                  data-seed-attention={orbitRole ? READING_ORBIT_ATTENTION[orbitRole] : ordinaryAttention !== undefined && !isDragging && node.id !== attractionPartnerId ? ordinaryAttention : attended ? sublated ? .7 : 1 : .3}
                  data-reading-role={orbitRole}
                  data-preserve-seed-reading={orbitRole === "satellite" ? "true" : undefined}
                  data-sublated={sublated ? "true" : undefined}
                  data-expansion-kind={pole ? "polarity" : node.branchType === "正" || node.branchType === "反" ? "dialectic" : undefined}
                  data-metaball-role={seedRole}
                  data-metaball-relation={node.relation}
                  data-space-depth={position.z}
                  data-seed-generation={node.generation || 0}
                  data-seed-semantic-color={node.semanticColor?.join(" ")}
                  data-seed-source-colors={sourceColorAttributes(node.sourceColors)}
                  data-seed-window-tone={polarity?.windowTone}
                  data-seed-hue-shift={polarity?.hueShift}
                  data-seed-polarity-strength={polarity?.strength}
                  data-liquid-color-key={node.preview || node.label}
                  data-label-handoff={synthesisLabelNodes.some(source => source.id === node.id) ||
                    (pendingPreview?.kind === "synthesis" && (pendingPreview.thesisId === node.id || pendingPreview.antithesisId === node.id)) ? "true" : undefined}
                  data-liquid-pending={node.id === generatingNodeId || node.conceptId === generatingNodeId || (pendingPreview?.kind === "synthesis" &&
                    (node.id === pendingPreview.thesisId || node.id === pendingPreview.antithesisId)) ? "true" : undefined}
                  aria-label={orbitRole === "satellite" ? `读「${label}」` :
                    buildStageNodeAriaLabel(node, isCommonParent ? `共同起点，${node.label}` :
                      ordinaryTier ? node.label : compactSynthesis && synthesisSize.tier === "distant" ? node.preview || node.label : label, ordinaryTier)}
                  aria-describedby={`${descriptionPrefix}-${node.id}`}
                  style={
                    {
                      left: encounterSide ? undefined : `${position.x}%`,
                      top: encounterSide ? undefined : `${position.y}%`,
                      "--seed-semantic-color": baseColor.map(channel => `${channel * 100}%`).join(" "),
                      "--seed-mist-color": mistPigment(baseColor).map(channel => `${channel * 100}%`).join(" "),
                      ...sourceColorStyle(node.sourceColors),
                      "--stage-node-drag-x": "0px",
                      "--stage-node-drag-y": "0px",
                      "--stage-seed-target": ordinaryTier ? `${MIN_STAGE_SEED_TARGET}px` : undefined,
                      "--distant-opacity": ordinaryTier === "distant" && ordinaryAttention !== undefined ? ordinaryAttention + .14 : undefined,
                      "--synthesis-seed-diameter": synthesisSize ? `${synthesisSize.diameter}px` : undefined,
                      "--synthesis-hit-min": synthesisSize ? `${MIN_SYNTHESIS_TARGET}px` : undefined,
                      "--stage-label-offset-x": `${labelOffsets[node.id]?.x || 0}px`,
                      "--stage-label-offset-y": `${labelOffsets[node.id]?.y || 0}px`,
                      "--source-caption-width": labelOffsets[node.id]?.width === undefined ? undefined : `${labelOffsets[node.id].width}px`,
                      "--stage-owned-caption-visibility": labelOffsets[node.id]?.hidden ? "hidden" : undefined
                    } as CSSProperties
                  }
                  onClick={(event) => handleNodeClick(node, event.detail)}
                  onTransitionEnd={synthesisSize && metaballRendererState === "fallback" ? measureLabels : undefined}
                  onDoubleClick={() => {
                    if (!shortcutsEnabled || pointerTypeRef.current === "touch" || performance.now() < suppressClickUntilRef.current) return;
                    cancelRead();
                    onSplit?.(node.id);
                  }}
                  aria-keyshortcuts={shortcutsEnabled && onPolarity ? "Shift+F10" : undefined}
                  onKeyDown={event => {
                    if (event.key === "Enter" || event.key === " ") suppressDragClickRef.current = false;
                    if (shortcutsEnabled && onPolarity && event.shiftKey && event.key === "F10") {
                      event.preventDefault();
                      cancelRead();
                      onPolarity(node.id);
                    }
                  }}
                  onPointerDown={(event) => handleNodePointerDown(event, node)}
                  onContextMenu={(event) => event.preventDefault()}
                >
                  <span id={`${descriptionPrefix}-${node.id}`} hidden>{[node.preview, node.summary].filter(Boolean).join("；")}</span>
                  <span className={styles.seedHitArea} data-seed-hit-area aria-hidden="true" />
                  <span className={styles.seedSourceGlow} aria-hidden="true" />
                  {!quiet && isCommonParent && compactSynthesis ? (
                    <small className={styles.parentCaption} data-common-parent-marker aria-hidden="true">起点</small>
                  ) : null}
                  <span className={styles.seedLabelLeader} data-seed-leader aria-hidden="true" hidden={!leader}
                    style={leader ? { width: leader.length, transform: `translate(${leader.x}px, ${leader.y}px) rotate(${leader.angle}deg)` } : undefined} />
                  <span className={styles.stageNodeInner} data-seed-caption
                    data-short-title={quiet ? (wideTitle || (mistTitle && Array.from(title).length > 7) ? "wide" : "regular") : undefined}
                    data-mist-title={mistTitle ? "true" : undefined}
                    data-polarity-caption={!quiet && pole && !compactOrdinarySeed ? "true" : undefined}
                    data-wrap-source-title={wrapMist || (!quiet && compactSynthesis && node.sourceRole === "source" && Array.from(label).length <= 8) ? "true" : undefined}
                    data-source-caption={node.sourceRole === "source" && node.instanceNumber ? "true" : undefined}>
                    {!quiet && isCommonParent && !compactSynthesis ? <small data-common-parent-marker>起点</small> : null}
                    {!quiet && compactSynthesis && synthesisSize.tier !== "distant" ? <small data-synthesis-marker>{marker}</small> : null}
                    {!quiet && compactOrdinarySeed && ordinaryMarker ? <small data-ordinary-marker>{ordinaryMarker}</small> : null}
                    <strong>{title}</strong>
                    {!quiet && !isCommonParent && !compactSynthesis && !compactOrdinarySeed && (node.sourceRole === "source" && orbitRole === "satellite" ? <small>{pole || node.branchType || "源"}</small>
                      : node.sourceRole === "source" ? <small>来源{pole || node.branchType ? ` · ${pole || node.branchType}` : ""}</small>
                      : pole || node.branchType ? <small>{pole || node.branchType}</small> : null)}
                    {node.instanceNumber ? <em className={styles.seedInstanceMark}>分身 {node.instanceNumber}</em> : null}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
      {spaceControls && (controlsHost ? createPortal(spaceControls, controlsHost) : spaceControls)}
    </section>
  );
}
