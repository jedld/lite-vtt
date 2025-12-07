import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent, type DragEvent } from "react";
import type { Asset, GameObject, Layer, PointerState, TextObject, RectObject, ViewUtils, DeckObject, DiceObject, Bookmark, UserSelection, TokenObject, CardObject } from "../types";

type TieredImage = {
  base: HTMLImageElement;
  low?: HTMLImageElement;
  medium?: HTMLImageElement;
  full?: HTMLImageElement;
};

type AssetImageMap = Record<string, { front: TieredImage; back?: TieredImage; empty?: HTMLImageElement; diceSides?: Record<number, TieredImage> }>;

type SelectionOptions = {
  extend?: boolean;
  toggle?: boolean;
};

type ObjectPatch = { id: string; patch: Partial<GameObject> };

type Props = {
  assetMap: Record<string, Asset>;
  assetImages: AssetImageMap;
  objects: GameObject[];
  layers: Layer[];
  bookmarks: Bookmark[];
  selectedIds: string[];
  otherUserSelections?: Map<string, UserSelection>;
  zoom: number;
  pan: { x: number; y: number };
  boardRotation: number; // Board rotation in radians
  minZoom: number;
  maxZoom: number;
  onSelect: (id: string | null, options?: SelectionOptions) => string[] | void;
  onBatchUpdate: (updates: ObjectPatch[], options?: { skipHistory?: boolean }) => void;
  onZoomChange?: (value: number) => void;
  onPanDelta?: (delta: { x: number; y: number }) => void;
  onBoardRotationChange?: (rotation: number) => void;
  onStackRequest?: (sourceId: string, targetId: string) => void;
  onDuplicate?: (id: string) => void;
  onAssetDrop?: (assetId: string, kind: "token" | "card", position: { x: number; y: number }) => void;
  onBookmarkDrop?: (bookmarkId: string, position: { x: number; y: number }) => void;
  onLayerNudge?: (id: string, direction: "up" | "down") => void;
  onPreviewAsset?: (assetId: string, side?: "front" | "back" | number) => void;
  onDeckDraw?: (deckId: string) => void;
  onDeckDrawToHand?: (deckId: string) => void;
  onDeckShuffle?: (deckId: string) => void;
  onDiceRoll?: (diceIds: string[]) => void;
  onLoadTier?: (assetId: string, side: "front" | "back", tier: "medium" | "full") => void;
  onDragOverDeckList?: (target: { deckId: string; index: number } | null) => void;
  onDropToDeckList?: (sourceId: string, targetDeckId: string, index: number) => void;
  onFocusObject?: (objectId: string) => void;
  onMoveToHand?: (objectId: string) => void;
  onManipulationChange?: (objectIds: string[], active: boolean) => void;
  onDoubleClickZoom?: (boardPosition: { x: number; y: number }, zoomIn: boolean) => void;
  drawingMode?: "none" | "rect";
  onRectDrawn?: (rect: { x: number; y: number; width: number; height: number; rotation: number }) => void;
  viewUtilsRef?: React.MutableRefObject<ViewUtils | null>;
  enableTapping?: boolean;
};

type VisualState = {
  x: number;
  y: number;
  rotation: number;
  scale: number;
  flipRotation: number; // 0 to PI
  width?: number;  // For resize preview (rect objects)
  height?: number; // For resize preview (rect objects)
};

export const BOARD_WIDTH = 1100;
export const BOARD_HEIGHT = 700;
const GRID_SIZE = 50;
const HANDLE_OFFSET = 40;
const HANDLE_RADIUS = 10;
const FLIP_HANDLE_DISTANCE = 34;
const FLIP_HANDLE_RADIUS = 9;
const LAYER_HANDLE_SIZE = 14;
const LAYER_HANDLE_SPACING = 4;
const LERP_FACTOR = 0.25;
const FLIP_LERP_FACTOR = 0.15;
const PREVIEW_BUTTON_SIZE = 20;
const PREVIEW_BUTTON_OFFSET = 6;
const FOCUS_BUTTON_SIZE = 20;
const FOCUS_BUTTON_OFFSET = 6;
const TAP_BUTTON_SIZE = 20;
const TAP_BUTTON_OFFSET = 6;
const ALIGN_HANDLE_SIZE = 24;
const ALIGN_HANDLE_OFFSET = 20;
const DRAG_THROTTLE_MS = 50; // Throttle drag updates to ~20fps for network efficiency

const CanvasSurface = ({
  assetMap,
  assetImages,
  objects,
  layers,
  bookmarks,
  selectedIds,
  otherUserSelections,
  zoom,
  pan,
  boardRotation,
  minZoom,
  maxZoom,
  onSelect,
  onBatchUpdate,
  onZoomChange,
  onPanDelta,
  onBoardRotationChange,
  onStackRequest,
  onDuplicate,
  onAssetDrop,
  onBookmarkDrop,
  onLayerNudge,
  onPreviewAsset,
  onDeckDraw,
  onDeckDrawToHand,
  onDeckShuffle,
  onDiceRoll,
  onLoadTier,
  onDragOverDeckList,
  onDropToDeckList,
  onFocusObject,
  onMoveToHand,
  onManipulationChange,
  onDoubleClickZoom,
  drawingMode = "none",
  onRectDrawn,
  viewUtilsRef,
  enableTapping = true,
}: Props) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pointerRef = useRef<PointerState | null>(null);
  const visualStateRef = useRef<Map<string, VisualState>>(new Map());
  // Accumulate pan deltas during drag for smooth rendering without state updates
  const pendingPanDeltaRef = useRef({ x: 0, y: 0 });
  const lastPanUpdateRef = useRef(0);
  // Track the last committed pan to avoid jitter when state updates
  const lastCommittedPanRef = useRef(pan);
  // Throttle drag updates for network efficiency
  const lastDragUpdateRef = useRef(0);
  const pendingDragUpdatesRef = useRef<{ id: string; patch: Partial<GameObject> }[] | null>(null);

  // Touch gesture state
  const touchStateRef = useRef<{
    type: "none" | "pan" | "pinch" | "longpress-pending" | "drag";
    startTouches: Array<{ id: number; x: number; y: number }>;
    lastTouches: Array<{ id: number; x: number; y: number }>;
    initialPinchDistance: number;
    initialZoom: number;
    longPressTimer: ReturnType<typeof setTimeout> | null;
    longPressTarget: { objectId: string; startX: number; startY: number; worldX: number; worldY: number } | null;
  }>({
    type: "none",
    startTouches: [],
    lastTouches: [],
    initialPinchDistance: 0,
    initialZoom: 1,
    longPressTimer: null,
    longPressTarget: null,
  });

  // Track currently manipulated object IDs for anti-rubber-banding
  const currentManipulationIdsRef = useRef<Set<string>>(new Set());
  const hoveredStackTargetIdRef = useRef<string | null>(null);

  // Helper to notify App when manipulation starts/ends
  const setManipulatingObjects = useCallback((ids: string[], active: boolean) => {
    if (active) {
      ids.forEach(id => currentManipulationIdsRef.current.add(id));
    } else {
      ids.forEach(id => currentManipulationIdsRef.current.delete(id));
    }
    onManipulationChange?.(ids, active);
  }, [onManipulationChange]);

  const LONG_PRESS_DURATION = 400; // ms
  const LONG_PRESS_MOVE_THRESHOLD = 10; // pixels

  const [isPointerCaptured, setPointerCaptured] = useState(false);
  const [isPanning, setIsPanning] = useState(false);
  const [isRotatingBoard, setIsRotatingBoard] = useState(false);
  const [hoverMode, setHoverMode] = useState<string | null>(null);
  const [boxSelectRect, setBoxSelectRect] = useState<{ startX: number; startY: number; currentX: number; currentY: number } | null>(null);
  const [drawRectState, setDrawRectState] = useState<{ startX: number; startY: number; currentX: number; currentY: number } | null>(null);
  const [pixelRatio, setPixelRatio] = useState(() =>
    typeof window !== "undefined" && window.devicePixelRatio ? window.devicePixelRatio : 1
  );
  const [displaySize, setDisplaySize] = useState(() => ({
    width: BOARD_WIDTH,
    height: BOARD_HEIGHT,
  }));

  const viewportMetrics = useMemo(() => {
    const width = Math.max(displaySize.width, 1);
    const height = Math.max(displaySize.height, 1);
    const scale = Math.min(width / BOARD_WIDTH, height / BOARD_HEIGHT);
    const offsetX = (width - BOARD_WIDTH * scale) / 2;
    const offsetY = (height - BOARD_HEIGHT * scale) / 2;
    return { width, height, scale, offsetX, offsetY };
  }, [displaySize]);

  useEffect(() => {
    const updateRatio = () => {
      const ratio = typeof window !== "undefined" && window.devicePixelRatio ? window.devicePixelRatio : 1;
      setPixelRatio(ratio);
    };
    updateRatio();
    window.addEventListener("resize", updateRatio);
    return () => {
      window.removeEventListener("resize", updateRatio);
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    const parent = canvas?.parentElement;
    if (!canvas || !parent) {
      return;
    }

    if (typeof ResizeObserver === "undefined") {
      const handleResize = () => {
        const rect = parent.getBoundingClientRect();
        setDisplaySize({ width: rect.width, height: rect.height });
      };
      handleResize();
      window.addEventListener("resize", handleResize);
      return () => window.removeEventListener("resize", handleResize);
    }

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      setDisplaySize({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    observer.observe(parent);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const width = Math.max(1, viewportMetrics.width);
    const height = Math.max(1, viewportMetrics.height);
    canvas.width = width * pixelRatio;
    canvas.height = height * pixelRatio;
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
  }, [pixelRatio, viewportMetrics.width, viewportMetrics.height]);

  const layerOrder = useMemo(() => {
    const order = new Map<string, number>();
    layers.forEach((layer) => order.set(layer.id, layer.order));
    return order;
  }, [layers]);

  const visibleLayers = useMemo(() => new Set(layers.filter((l) => l.visible).map((l) => l.id)), [layers]);

  const renderQueue = useMemo(() => {
    return objects
      .filter((obj) => {
        if (!visibleLayers.has(obj.layerId)) return false;
        if (obj.kind === "text") return true;
        if (obj.kind === "dice") return true;
        if (obj.kind === "rect") return true;
        // For non-text objects, ensure asset is loaded
        if ('assetId' in obj && typeof obj.assetId === 'string') {
          return assetImages[obj.assetId]?.front;
        }
        return false;
      })
      .sort((a, b) => {
        const layerDelta = (layerOrder.get(a.layerId) ?? 0) - (layerOrder.get(b.layerId) ?? 0);
        if (layerDelta !== 0) return layerDelta;
        return a.order - b.order;
      });
  }, [objects, visibleLayers, assetImages, layerOrder]);

  const objectMap = useMemo(() => {
    const map = new Map<string, GameObject>();
    objects.forEach((obj) => map.set(obj.id, obj));
    return map;
  }, [objects]);

  // Stable ref for render loop to access latest props/state
  const frameStateRef = useRef({
    renderQueue,
    assetImages,
    assetMap,
    selectedIds,
    otherUserSelections,
    bookmarks,
    zoom,
    pan,
    boardRotation,
    pixelRatio,
    viewportMetrics,
    objects,
    onLoadTier,
    onDragOverDeckList,
    onDropToDeckList,
    boxSelectRect: null as { startX: number; startY: number; currentX: number; currentY: number } | null,
    drawRectState: null as { startX: number; startY: number; currentX: number; currentY: number } | null,
  });

  useEffect(() => {
    frameStateRef.current = {
      renderQueue,
      assetImages,
      assetMap,
      selectedIds,
      otherUserSelections,
      bookmarks,
      zoom,
      pan,
      boardRotation,
      pixelRatio,
      viewportMetrics,
      objects,
      onLoadTier,
      onDragOverDeckList,
      onDropToDeckList,
      boxSelectRect,
      drawRectState,
    };
    // Update last committed pan when state changes
    lastCommittedPanRef.current = pan;
    // Reset pending delta when pan state updates (it's been committed)
    pendingPanDeltaRef.current = { x: 0, y: 0 };
  }, [renderQueue, assetImages, assetMap, selectedIds, otherUserSelections, bookmarks, zoom, pan, boardRotation, pixelRatio, viewportMetrics, objects, onLoadTier, onDragOverDeckList, onDropToDeckList, drawRectState]);

  useEffect(() => {
    let animationFrameId: number;
    const visualState = visualStateRef.current;

    const loop = () => {
      const {
        renderQueue: currentQueue,
        assetImages: currentImages,
        assetMap: currentAssets,
        selectedIds: currentSelectedIds,
        otherUserSelections: currentOtherUserSelections,
        bookmarks: currentBookmarks,
        zoom: currentZoom,
        pan: basePan,
        boardRotation: currentBoardRotation,
        pixelRatio: currentRatio,
        viewportMetrics: currentMetrics,
        onLoadTier: currentOnLoadTier,
        onDragOverDeckList: currentOnDragOverDeckList,
        onDropToDeckList: currentOnDropToDeckList,
        boxSelectRect: currentBoxSelectRect,
        drawRectState: currentDrawRectState,
      } = frameStateRef.current;

      // Add pending pan delta for smooth panning during drag
      // Use lastCommittedPan as base to avoid jitter from async state updates
      const pendingDelta = pendingPanDeltaRef.current;
      const currentPan = {
        x: lastCommittedPanRef.current.x + pendingDelta.x,
        y: lastCommittedPanRef.current.y + pendingDelta.y,
      };

      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      // Update Visual State
      const activeDragIds = new Set<string>();
      const ptr = pointerRef.current;
      if (ptr && (ptr.type === "move" || ptr.type === "rotate")) {
        ptr.members.forEach((m) => activeDragIds.add(m.objectId));
      }

      // Mark seen IDs to clean up stale visual states
      const seenIds = new Set<string>();

      // Ensure we only process known objects
      currentQueue.forEach(obj => {
        seenIds.add(obj.id);
        let vs = visualState.get(obj.id);

        // If we have a visual state but it's far from the real position (e.g. after a large snap or unmount/remount)
        // we should potentially reset it. For now, the key is ensuring initialized state is correct.
        if (!vs) {
          // Initialize
          vs = {
            x: obj.x,
            y: obj.y,
            rotation: obj.rotation + (obj?.tapped ? Math.PI / 2 : 0),
            scale: obj.scale,
            flipRotation: obj.side === "back" ? Math.PI : 0
          };
          visualState.set(obj.id, vs);
        }

        const isDragging = activeDragIds.has(obj.id);

        if (isDragging) {
          // When dragging, we MUST use the latest logical position from the object
          // because the pointer logic updates the object directly.
          // Visual state should snap to it immediately to avoid "lag" or drift.
          vs.x = obj.x;
          vs.y = obj.y;
          vs.rotation = obj.rotation + (obj?.tapped ? Math.PI / 2 : 0);
          vs.scale = obj.scale;
        } else {
          // Interpolate
          const t = LERP_FACTOR;

          vs.x += (obj.x - vs.x) * t;
          vs.y += (obj.y - vs.y) * t;

          const targetRot = obj.rotation + (obj?.tapped ? Math.PI / 2 : 0);
          const diffRot = targetRot - vs.rotation;
          vs.rotation += diffRot * t;

          vs.scale += (obj.scale - vs.scale) * t;

          // Snap near targets to avoid endless micro-updates
          if (Math.abs(obj.x - vs.x) < 0.1) vs.x = obj.x;
          if (Math.abs(obj.y - vs.y) < 0.1) vs.y = obj.y;
          if (Math.abs((obj.rotation + (obj?.tapped ? Math.PI / 2 : 0)) - vs.rotation) < 0.001) vs.rotation = obj.rotation + (obj?.tapped ? Math.PI / 2 : 0);
          if (Math.abs(obj.scale - vs.scale) < 0.001) vs.scale = obj.scale;
        }

        // Flip interpolation (always happens regardless of drag)
        const targetFlip = obj.side === "back" ? Math.PI : 0;
        vs.flipRotation += (targetFlip - vs.flipRotation) * FLIP_LERP_FACTOR;
        if (Math.abs(targetFlip - vs.flipRotation) < 0.01) vs.flipRotation = targetFlip;
      });

      // Cleanup removed objects
      for (const id of visualState.keys()) {
        if (!seenIds.has(id)) {
          visualState.delete(id);
        }
      }

      // Draw
      const { scale: vScale, offsetX, offsetY, width, height } = currentMetrics;

      // Clear entire canvas before drawing to prevent ghosting
      // Reset transform to identity for clearing
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      // Set transform for rendering
      ctx.setTransform(currentRatio, 0, 0, currentRatio, 0, 0);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = currentZoom >= 1 ? "high" : "medium";

      ctx.save();
      ctx.translate(offsetX, offsetY);
      ctx.scale(vScale, vScale);
      applyViewTransform(ctx, currentZoom, currentPan, currentBoardRotation);
      drawGrid(ctx);

      // Calculate Viewport World Bounds for Culling/Loading
      const viewportAABB = getViewportWorldBounds(currentZoom, currentPan, currentBoardRotation, width, height, currentMetrics.scale);

      const selectedLookup = new Set(currentSelectedIds);
      const selectedObjects: Array<{ obj: GameObject; vs: VisualState; asset: Asset; hasBackSide: boolean }> = [];

      // First pass: render all objects (without handles)
      currentQueue.forEach((obj) => {
        const rawVs = visualState.get(obj.id);
        if (!rawVs) return;

        let vs = rawVs;
        // Apply shuffle animation
        if (obj.kind === "deck" && (obj.shufflingUntil ?? 0) > Date.now()) {
          const time = Date.now();
          const shakeX = Math.sin(time * 0.05) * 3;
          const shakeY = Math.cos(time * 0.06) * 3;
          const shakeRot = Math.sin(time * 0.04) * 0.05;
          vs = {
            ...rawVs,
            x: rawVs.x + shakeX,
            y: rawVs.y + shakeY,
            rotation: rawVs.rotation + shakeRot,
          };
        }

        // Get Object AABB
        let objectAABB = { minX: vs.x, maxX: vs.x, minY: vs.y, maxY: vs.y };
        if (obj.kind === "text") {
          const w = (obj as TextObject).width * vs.scale;
          const h = (obj as TextObject).height * vs.scale;
          // Approximate AABB for text (ignoring rotation for culling speed, usually fine)
          // Or use getTransformedAABB logic
          objectAABB = getTransformedAABB({ x: -w / 2, y: -h / 2, width: w, height: h }, vs);
        } else if (obj.kind === "rect") {
          const w = (obj as RectObject).width * vs.scale;
          const h = (obj as RectObject).height * vs.scale;
          objectAABB = getTransformedAABB({ x: -w / 2, y: -h / 2, width: w, height: h }, vs);
        } else if ('assetId' in obj) {
          const asset = currentAssets[obj.assetId];
          if (asset) {
            const w = asset.width * vs.scale;
            const h = asset.height * vs.scale;
            const ax = asset.anchorX;
            const ay = asset.anchorY;
            objectAABB = getTransformedAABB({ x: -w * ax, y: -h * ay, width: w, height: h }, vs);
          }
        }

        // Culling Check (intersect viewport AABB)
        const isVisible =
          objectAABB.maxX >= viewportAABB.minX &&
          objectAABB.minX <= viewportAABB.maxX &&
          objectAABB.maxY >= viewportAABB.minY &&
          objectAABB.minY <= viewportAABB.maxY;

        const isSelected = selectedLookup.has(obj.id);

        // Always render if selected, otherwise respect visibility
        if (!isVisible && !isSelected) {
          return;
        }

        // Highlight deck if it is a valid drop target
        // ... (rest of deck logic)
        if (obj.kind === 'deck' && !isSelected && activeDragIds.size > 0) {
          // Check if any dragging object is a card or deck and intersects
          let isHovered = false;
          for (const dragId of activeDragIds) {
            const dragObj = objectMap.get(dragId);
            if (!dragObj || (dragObj.kind !== 'card' && dragObj.kind !== 'deck')) continue;

            const dragVs = visualState.get(dragId);
            if (!dragVs) continue;

            const dist = Math.hypot(dragVs.x - vs.x, dragVs.y - vs.y);
            if (dist < 100) {
              isHovered = true;
              break;
            }
          }

          if (isHovered && 'assetId' in obj) {
            const asset = currentAssets[obj.assetId];
            if (asset) {
              drawDeckHighlight(ctx, obj as DeckObject, vs, asset);
            }
          }
        }

        if (obj.kind === "text") {
          drawObjectText(ctx, obj as TextObject, vs, currentZoom);
          if (isSelected) {
            const fakeAsset: Asset = {
              id: "text",
              name: "Text",
              src: "",
              width: obj.width,
              height: obj.height,
              anchorX: 0.5,
              anchorY: 0.5,
            };
            selectedObjects.push({ obj, vs, asset: fakeAsset, hasBackSide: false });
          }
          return;
        }

        if (obj.kind === "rect") {
          drawObjectRect(ctx, obj as RectObject, vs, currentZoom);
          if (isSelected) {
            // Use visual state dimensions for smooth resize preview
            const rectObj = obj as RectObject;
            const fakeAsset: Asset = {
              id: "rect",
              name: "Rectangle",
              src: "",
              width: vs.width ?? rectObj.width,
              height: vs.height ?? rectObj.height,
              anchorX: 0.5,
              anchorY: 0.5,
            };
            selectedObjects.push({ obj, vs, asset: fakeAsset, hasBackSide: false });
          }
          return;
        }

        const imgObj = obj as (TokenObject | CardObject | DeckObject | DiceObject) & { assetId: string };
        const onRequire = isVisible ? (tier: "medium" | "full") => currentOnLoadTier?.(imgObj.assetId, "front", tier) : undefined;

        if (obj.kind === "dice") {
          const dice = obj as DiceObject;
          const asset = currentAssets[dice.assetId];
          if (asset) {
            const pair = currentImages[dice.assetId];
            let imageToDraw = resolveImage(pair?.front, asset, currentZoom, vs.scale, onRequire as any);

            let sideIndex = dice.currentSide;
            if (dice.isRolling) {
              const sides = asset.diceSides?.length || 6;
              sideIndex = Math.floor((Date.now() / 100) % sides);
            }

            if (pair?.diceSides?.[sideIndex]) {
              const sideTiered = pair.diceSides[sideIndex];
              const resolvedSide = resolveImage(sideTiered, asset, currentZoom, vs.scale, undefined);
              if (resolvedSide) {
                imageToDraw = resolvedSide;
              }
            }

            drawDice(ctx, dice, vs, asset, imageToDraw, sideIndex);
            if (isSelected) {
              selectedObjects.push({ obj, vs, asset, hasBackSide: false });
            }
          }
          return;
        }

        // Assuming 'assetId' exists since text and rect types return early above
        const pair = currentImages[imgObj.assetId];

        const normalizedFlip = Math.abs(vs.flipRotation % (2 * Math.PI));
        const showBack = normalizedFlip > Math.PI / 2 && normalizedFlip < 1.5 * Math.PI;

        const asset = currentAssets[imgObj.assetId];
        if (!asset) return;

        // Check if we have an image to draw
        const hasBackSide = Boolean(pair?.back) || Boolean(asset.backColor);
        const sideKey = showBack && (pair?.back || asset.backColor) ? "back" : "front";

        let tieredImg = null;
        if (pair) {
          if (sideKey === "back" && asset.backSrc) {
            tieredImg = pair.back;
          } else if (sideKey === "front" && asset.src) {
            tieredImg = pair.front;
          }
        }

        // Try to get the image
        let img: HTMLImageElement | null = null;
        if (tieredImg) {
          const onRequireSide = isVisible ? (tier: "medium" | "full") => currentOnLoadTier?.(imgObj.assetId, sideKey, tier) : undefined;
          img = resolveImage(tieredImg, asset, currentZoom, vs.scale, onRequireSide) || null;
        }

        // Determine what to draw: image or color
        if (img) {
          drawObjectImage(ctx, imgObj, vs, asset, img, currentZoom);
        } else {
          // No image, try to draw color
          let color = showBack ? (asset.backColor || asset.frontColor) : asset.frontColor;

          // Fallback to emptyDeckColor for decks if no front color
          if (!color && imgObj.kind === 'deck') {
            color = asset.emptyDeckColor;
          }

          if (color) {
            drawObjectColor(ctx, imgObj, vs, asset, color);
          } else {
            return; // Nothing to draw
          }
        }

        if (imgObj.kind === 'deck' && 'cards' in imgObj && imgObj.cards.length > 0) {
          if (asset.emptyDeckSrc || asset.type === 'deck' || asset.emptyDeckColor) {
            const topCard = imgObj.cards[imgObj.cards.length - 1];
            const topAsset = currentAssets[topCard.assetId];
            const topPair = currentImages[topCard.assetId];
            if (topAsset && topPair) {
              const topSide = topCard.side;

              let cardVs = vs;
              if (imgObj.cardOffset) {
                const { x: ox, y: oy } = imgObj.cardOffset;
                const cos = Math.cos(vs.rotation);
                const sin = Math.sin(vs.rotation);
                const rotX = ox * cos - oy * sin;
                const rotY = ox * sin + oy * cos;

                cardVs = {
                  ...vs,
                  x: vs.x + rotX,
                  y: vs.y + rotY
                };
              }

              const topTiered = topSide === "back" && topPair.back ? topPair.back : topPair.front;
              const topSideKey = topSide === "back" && topPair.back ? "back" : "front";

              const onRequireTop = isVisible ? (tier: "medium" | "full") => currentOnLoadTier?.(topCard.assetId, topSideKey, tier) : undefined;

              const topImg = resolveImage(topTiered, topAsset, currentZoom, cardVs.scale, onRequireTop);

              if (topImg) {
                drawObjectImage(ctx, imgObj, cardVs, topAsset, topImg, currentZoom);
              }
            }
          }
        }

        if (imgObj.label) {
          drawObjectLabel(ctx, imgObj, vs, asset, currentZoom);
        }

        // Draw hover target highlight
        if (hoveredStackTargetIdRef.current === obj.id) {
          const hoveredDims = "assetId" in obj ? currentAssets[obj.assetId] : null;
          if (hoveredDims) {
            ctx.save();
            ctx.translate(vs.x, vs.y);
            ctx.rotate(vs.rotation);
            ctx.scale(vs.scale, vs.scale);

            const minX = -hoveredDims.width * hoveredDims.anchorX;
            const maxX = hoveredDims.width * (1 - hoveredDims.anchorX);
            const minY = -hoveredDims.height * hoveredDims.anchorY;
            const maxY = hoveredDims.height * (1 - hoveredDims.anchorY);

            ctx.strokeStyle = "#ffffff";
            ctx.lineWidth = 4 / (vs.scale * currentZoom);
            ctx.globalAlpha = 0.8;
            ctx.strokeRect(minX, minY, maxX - minX, maxY - minY);

            // Add a glow effect
            ctx.shadowColor = "#ffffff";
            ctx.shadowBlur = 10;
            ctx.strokeRect(minX, minY, maxX - minX, maxY - minY);

            ctx.restore();
          }
        }

        if (isSelected) {
          selectedObjects.push({ obj, vs, asset, hasBackSide });
        }
      });

      // Second pass: render all handles on top
      selectedObjects.forEach(({ obj, vs, asset, hasBackSide }) => {
        drawObjectHandles(ctx, obj, vs, asset, currentZoom, vScale, hasBackSide, Boolean(onPreviewAsset), Boolean(onFocusObject), enableTapping);

        const bookmark = currentBookmarks.find((b) => b.objectId === obj.id);
        if (bookmark) {
          drawBookmarkIndicator(ctx, vs, asset, bookmark, currentZoom, vScale);
        }
      });

      if (selectedObjects.length > 1) {
        const bounds = getSelectionBounds(selectedObjects);
        drawSelectionGroupHandles(ctx, bounds, currentZoom, vScale);
      }

      // Draw other users' selections (without controls, just highlight boxes)
      if (currentOtherUserSelections && currentOtherUserSelections.size > 0) {
        currentOtherUserSelections.forEach((userSelection) => {
          const { selectedIds: otherSelectedIds, color, username } = userSelection;

          otherSelectedIds.forEach((objId, index) => {
            const obj = currentQueue.find(o => o.id === objId);
            if (!obj) return;

            const vs = visualState.get(objId);
            if (!vs) return;

            let dims: { width: number; height: number; anchorX: number; anchorY: number } | null = null;
            if (obj.kind === "text") {
              dims = { width: obj.width, height: obj.height, anchorX: 0.5, anchorY: 0.5 };
            } else if ("assetId" in obj) {
              dims = currentAssets[obj.assetId];
            }
            if (!dims) return;

            ctx.save();
            ctx.translate(vs.x, vs.y);
            ctx.rotate(vs.rotation);
            ctx.scale(vs.scale, vs.scale);

            const minX = -dims.width * dims.anchorX;
            const maxX = dims.width * (1 - dims.anchorX);
            const minY = -dims.height * dims.anchorY;
            const maxY = dims.height * (1 - dims.anchorY);

            // Draw selection box with user's color
            ctx.strokeStyle = color;
            ctx.lineWidth = 4 / (vs.scale * currentZoom);
            ctx.setLineDash([8 / (vs.scale * currentZoom), 4 / (vs.scale * currentZoom)]);
            ctx.strokeRect(minX - 4 / (vs.scale * currentZoom), minY - 4 / (vs.scale * currentZoom),
              maxX - minX + 8 / (vs.scale * currentZoom), maxY - minY + 8 / (vs.scale * currentZoom));
            ctx.setLineDash([]);

            // Draw username label on first selected object
            if (index === 0) {
              const labelFontSize = Math.max(12, 16 / (vs.scale * currentZoom));
              ctx.font = `bold ${labelFontSize}px sans-serif`;
              const labelWidth = ctx.measureText(username).width + 8 / (vs.scale * currentZoom);
              const labelHeight = labelFontSize + 4 / (vs.scale * currentZoom);
              const labelX = minX - 4 / (vs.scale * currentZoom);
              const labelY = minY - labelHeight - 6 / (vs.scale * currentZoom);

              // Background
              ctx.fillStyle = color;
              ctx.beginPath();
              ctx.roundRect(labelX, labelY, labelWidth, labelHeight, 3 / (vs.scale * currentZoom));
              ctx.fill();

              // Text
              ctx.fillStyle = "#000000";
              ctx.textBaseline = "middle";
              ctx.fillText(username, labelX + 4 / (vs.scale * currentZoom), labelY + labelHeight / 2);
            }

            ctx.restore();
          });
        });
      }

      ctx.restore();

      // Draw box selection rectangle in screen space (after restoring transform)
      if (currentBoxSelectRect) {
        const minX = Math.min(currentBoxSelectRect.startX, currentBoxSelectRect.currentX);
        const maxX = Math.max(currentBoxSelectRect.startX, currentBoxSelectRect.currentX);
        const minY = Math.min(currentBoxSelectRect.startY, currentBoxSelectRect.currentY);
        const maxY = Math.max(currentBoxSelectRect.startY, currentBoxSelectRect.currentY);

        ctx.save();
        ctx.setTransform(currentRatio, 0, 0, currentRatio, 0, 0);
        ctx.strokeStyle = "rgba(59, 130, 246, 0.8)";
        ctx.fillStyle = "rgba(59, 130, 246, 0.1)";
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 4]);
        ctx.beginPath();
        ctx.rect(minX, minY, maxX - minX, maxY - minY);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }

      // Draw rectangle preview while drawing (aligned to viewport, not board rotation)
      if (currentDrawRectState) {
        // Calculate center in board space
        const boardCenterX = (currentDrawRectState.startX + currentDrawRectState.currentX) / 2;
        const boardCenterY = (currentDrawRectState.startY + currentDrawRectState.currentY) / 2;

        // Calculate delta in board space
        const deltaX = currentDrawRectState.currentX - currentDrawRectState.startX;
        const deltaY = currentDrawRectState.currentY - currentDrawRectState.startY;

        // Rotate the delta by -boardRotation to get viewport-aligned dimensions
        const cos = Math.cos(-currentBoardRotation);
        const sin = Math.sin(-currentBoardRotation);
        const viewportDeltaX = deltaX * cos - deltaY * sin;
        const viewportDeltaY = deltaX * sin + deltaY * cos;

        const rectWidth = Math.abs(viewportDeltaX);
        const rectHeight = Math.abs(viewportDeltaY);

        // Transform center from board space to screen space
        const centerX = BOARD_WIDTH / 2;
        const centerY = BOARD_HEIGHT / 2;
        const boardCos = Math.cos(currentBoardRotation);
        const boardSin = Math.sin(currentBoardRotation);

        const zoomedX = (boardCenterX - centerX) * currentZoom;
        const zoomedY = (boardCenterY - centerY) * currentZoom;
        const rotatedX = zoomedX * boardCos - zoomedY * boardSin;
        const rotatedY = zoomedX * boardSin + zoomedY * boardCos;
        const screenCenterX = (rotatedX + centerX + currentPan.x) * currentMetrics.scale + currentMetrics.offsetX;
        const screenCenterY = (rotatedY + centerY + currentPan.y) * currentMetrics.scale + currentMetrics.offsetY;

        // Calculate screen-space dimensions
        const screenWidth = rectWidth * currentZoom * currentMetrics.scale;
        const screenHeight = rectHeight * currentZoom * currentMetrics.scale;

        ctx.save();
        ctx.setTransform(currentRatio, 0, 0, currentRatio, 0, 0);
        ctx.strokeStyle = "rgba(34, 197, 94, 0.9)"; // Green for drawing preview
        ctx.fillStyle = "rgba(34, 197, 94, 0.15)";
        ctx.lineWidth = 2;
        ctx.setLineDash([8, 4]);

        // Draw axis-aligned rectangle in screen space (centered on screenCenter)
        ctx.beginPath();
        ctx.rect(
          screenCenterX - screenWidth / 2,
          screenCenterY - screenHeight / 2,
          screenWidth,
          screenHeight
        );
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }

      animationFrameId = requestAnimationFrame(loop);
    };

    animationFrameId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(animationFrameId);
  }, []); // Empty deps = runs continuously

  const mapClientToBoard = useCallback((clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const localX = clientX - rect.left;
    const localY = clientY - rect.top;

    // Use scope variables instead of ref to ensure sync with render
    const { scale, offsetX, offsetY } = viewportMetrics;

    if (scale <= 0) return null;
    const boardX = (localX - offsetX) / scale;
    const boardY = (localY - offsetY) / scale;
    const centerX = BOARD_WIDTH / 2;
    const centerY = BOARD_HEIGHT / 2;

    // Apply inverse board rotation
    const relX = boardX - (centerX + pan.x);
    const relY = boardY - (centerY + pan.y);

    const cos = Math.cos(-boardRotation);
    const sin = Math.sin(-boardRotation);
    const rotatedX = relX * cos - relY * sin;
    const rotatedY = relX * sin + relY * cos;

    return {
      x: rotatedX / zoom + centerX,
      y: rotatedY / zoom + centerY,
    };
  }, [pan, zoom, boardRotation, viewportMetrics]);

  // Convert board/world coordinates to screen/canvas coordinates
  const mapBoardToScreen = useCallback((worldX: number, worldY: number) => {
    const { scale, offsetX, offsetY } = viewportMetrics;
    if (scale <= 0) return null;

    const centerX = BOARD_WIDTH / 2;
    const centerY = BOARD_HEIGHT / 2;

    // Apply zoom around center
    const zoomedX = (worldX - centerX) * zoom;
    const zoomedY = (worldY - centerY) * zoom;

    // Apply board rotation
    const cos = Math.cos(boardRotation);
    const sin = Math.sin(boardRotation);
    const rotatedX = zoomedX * cos - zoomedY * sin;
    const rotatedY = zoomedX * sin + zoomedY * cos;

    // Add pan and viewport offset
    const screenX = (rotatedX + centerX + pan.x) * scale + offsetX;
    const screenY = (rotatedY + centerY + pan.y) * scale + offsetY;

    return { x: screenX, y: screenY };
  }, [pan, zoom, boardRotation, viewportMetrics]);

  useEffect(() => {
    if (viewUtilsRef) {
      viewUtilsRef.current = {
        getCenter: () => {
          const canvas = canvasRef.current;
          if (!canvas) return null;
          const rect = canvas.getBoundingClientRect();
          return mapClientToBoard(rect.left + rect.width / 2, rect.top + rect.height / 2);
        },
        getViewportBounds: () => {
          const canvas = canvasRef.current;
          if (!canvas) return null;
          const rect = canvas.getBoundingClientRect();
          // Map corners
          const tl = mapClientToBoard(rect.left, rect.top);
          const br = mapClientToBoard(rect.right, rect.bottom);
          const tr = mapClientToBoard(rect.right, rect.top);
          const bl = mapClientToBoard(rect.left, rect.bottom);

          if (!tl || !br || !tr || !bl) return null;

          const xs = [tl.x, tr.x, br.x, bl.x];
          const ys = [tl.y, tr.y, br.y, bl.y];

          const minX = Math.min(...xs);
          const maxX = Math.max(...xs);
          const minY = Math.min(...ys);
          const maxY = Math.max(...ys);

          return {
            x: minX,
            y: minY,
            width: maxX - minX,
            height: maxY - minY,
            corners: [tl, tr, br, bl]
          };
        },
        screenToBoard: (x: number, y: number) => mapClientToBoard(x, y),
        boardToScreen: (x: number, y: number) => {
          const pos = mapBoardToScreen(x, y);
          if (!pos) return null;
          const canvas = canvasRef.current;
          if (!canvas) return null;
          const rect = canvas.getBoundingClientRect();
          return { x: rect.left + pos.x, y: rect.top + pos.y };
        },
        takeScreenshot: () => {
          const canvas = canvasRef.current;
          if (!canvas) return;
          const link = document.createElement('a');
          link.download = `lite-vtt-screenshot-${new Date().toISOString()}.png`;
          link.href = canvas.toDataURL();
          link.click();
        }
      };
    }
  }, [viewUtilsRef, mapClientToBoard, mapBoardToScreen]);

  const getPointerPosition = (evt: PointerEvent<HTMLCanvasElement>) => mapClientToBoard(evt.clientX, evt.clientY);

  const handlePointerDown = (evt: PointerEvent<HTMLCanvasElement>) => {
    const isPanButton = evt.button === 1 || (evt.button === 0 && evt.altKey);
    if (isPanButton && onPanDelta) {
      evt.preventDefault();
      pointerRef.current = {
        type: "pan",
        pointerId: evt.pointerId,
        lastClientX: evt.clientX,
        lastClientY: evt.clientY,
      };
      setPointerCaptured(true);
      setIsPanning(true);
      evt.currentTarget.setPointerCapture(evt.pointerId);
      return;
    }

    if (evt.button === 2 && onBoardRotationChange) {
      evt.preventDefault();
      pointerRef.current = {
        type: "rotate-board",
        pointerId: evt.pointerId,
        startClientX: evt.clientX,
        startClientY: evt.clientY,
        startRotation: boardRotation,
        startPan: { x: pan.x, y: pan.y },
      };
      setPointerCaptured(true);
      setIsRotatingBoard(true);
      evt.currentTarget.setPointerCapture(evt.pointerId);
      return;
    }

    if (evt.button !== 0) {
      return;
    }

    const pos = getPointerPosition(evt);
    if (!pos) {
      onSelect(null);
      return;
    }

    // In drawing mode, start drawing immediately (takes precedence over object selection)
    if (drawingMode === "rect") {
      pointerRef.current = {
        type: "draw-rect",
        startX: pos.x,
        startY: pos.y,
        currentX: pos.x,
        currentY: pos.y,
      };
      setDrawRectState({ startX: pos.x, startY: pos.y, currentX: pos.x, currentY: pos.y });
      setPointerCaptured(true);
      evt.currentTarget.setPointerCapture(evt.pointerId);
      return;
    }

    // Use scope variables for hit testing
    const hit = hitTest(
      pos,
      renderQueue,
      visualStateRef.current,
      assetMap,
      assetImages,
      zoom,
      selectedIds,
      viewportMetrics.scale,
      onPreviewAsset ? true : false,
      onFocusObject ? true : false,
      enableTapping
    );
    if (!hit) {
      // Start box selection when clicking on empty space
      onSelect(null);
      const canvas = canvasRef.current;
      const rect = canvas?.getBoundingClientRect();
      const clientX = rect ? evt.clientX - rect.left : evt.clientX;
      const clientY = rect ? evt.clientY - rect.top : evt.clientY;
      pointerRef.current = {
        type: "box-select",
        startX: clientX,
        startY: clientY,
        currentX: clientX,
        currentY: clientY,
      };
      setBoxSelectRect({ startX: clientX, startY: clientY, currentX: clientX, currentY: clientY });
      setPointerCaptured(true);
      evt.currentTarget.setPointerCapture(evt.pointerId);
      return;
    }

    if (hit.mode.startsWith("align-")) {
      const patches = alignObjects(
        hit.mode as any,
        selectedIds,
        objects,
        visualStateRef.current,
        assetMap
      );
      if (patches.length > 0) {
        onBatchUpdate(patches);
      }
      pointerRef.current = null;
      return;
    }

    if (!hit.object) {
      return;
    }

    // Check if the clicked object is already part of the current selection
    const isAlreadySelected = selectedIds.includes(hit.object.id);

    // If clicking on an already-selected object without modifier keys, keep the current selection
    // This allows dragging multiple selected objects together
    let activeIds: string[];
    if (isAlreadySelected && !evt.metaKey && !evt.ctrlKey && !evt.shiftKey) {
      // Keep current selection for multi-drag
      activeIds = selectedIds;
    } else {
      // Both Ctrl/Cmd+Click and Shift+Click toggle selection (add if not selected, remove if selected)
      const selectionResult = onSelect(
        hit.object.id,
        (evt.metaKey || evt.ctrlKey || evt.shiftKey)
          ? { toggle: true }
          : undefined
      );
      activeIds = Array.isArray(selectionResult)
        ? selectionResult
        : selectedIds.length
          ? selectedIds
          : [hit.object.id];
    }

    if (!activeIds.length) {
      pointerRef.current = null;
      return;
    }

    const isLocked = Boolean(hit.object.locked);

    if (hit.mode === "tap") {
      if (isLocked) {
        pointerRef.current = null;
        return;
      }

      const newTappedState = !hit.object.tapped;

      // If the clicked object is part of the current selection, apply to all valid selected objects
      // Otherwise, just apply to the clicked object
      const targetIds = selectedIds.includes(hit.object.id)
        ? selectedIds
        : [hit.object.id];

      const updates = targetIds
        .map((id) => objects.find((o) => o.id === id))
        .filter((obj): obj is GameObject => {
          if (!obj || obj.locked) return false;
          // Only tap valid objects (must match shouldShowTapButton logic)
          return (
            obj.kind !== "text" &&
            obj.kind !== "deck" &&
            "assetId" in obj
          );
        })
        .map((obj) => ({
          id: obj.id,
          patch: { tapped: newTappedState },
        }));

      if (updates.length > 0) {
        onBatchUpdate(updates);
      }

      pointerRef.current = null;
      return;
    }

    if (hit.mode === "flip") {
      if (isLocked) {
        pointerRef.current = null;
        return;
      }
      const target = objectMap.get(hit.object.id);
      if (target) {
        if (target.kind === "deck") {
          // For decks, we want to flip the TOP CARD, not the deck itself (unless it's empty?).
          // But "onBatchUpdate" with a patch updates the object in the array.
          // If we send { side: ... } for a deck, the backend/App.tsx needs to handle it.
          // Wait, CanvasSurface just dispatches patches.
          // If we patch the DECK with 'side', the visualizer sees deck.side change.
          // But we want the top card to flip.
          // The deck object has a 'side' property which usually reflects the top card side.
          // So updating target.side IS correct if the App logic propagates that to the top card?
          // Let's check App.tsx updateObject/applyObjects logic.
          // Currently updateObject just merges the patch.

          // So we should probably NOT just patch 'side' on the deck if we want special logic.
          // But `onBatchUpdate` is the only way to mutate objects from here.
          // We can intercept this in App.tsx or handle it here by knowing about cards?
          // CanvasSurface shouldn't know about deck internals too deeply, but it knows about cards property.

          // If we send a patch { side: 'back' }, App.tsx will update deck.side.
          // Does deck.side affect rendering?
          // In applyDeckCards (App.tsx), deck.side is set to top.side.
          // If we change deck.side, we should probably propagate it to the top card in App.tsx?

          // ACTUALLY, the user query says "flip operation is performed on a deck, it flips the top card".
          // If I just send patch { side: newSide }, and App.tsx interprets that for decks as "flip top card", that works.
          // OR I send a special patch or use a different callback?

          // Let's assume we just send the patch, and we need to ensure App.tsx handles it.
          // BUT wait, CanvasSurface calculates nextSide based on current target.side.
          // So if I click flip, I calculate "back" if currently "front".
          // If I send that to App.tsx, App.tsx sees "update deck 123 side to back".
          // It should then update the top card of that deck to 'back'.

          const nextSide = target.side === "back" ? "front" : "back";
          onBatchUpdate([{ id: target.id, patch: { side: nextSide } }]);
        } else {
          const nextSide = target.side === "back" ? "front" : "back";
          onBatchUpdate([{ id: target.id, patch: { side: nextSide } }]);
        }
      }
      pointerRef.current = null;
      return;
    }

    if (hit.mode === "duplicate") {
      if (onDuplicate) {
        onDuplicate(hit.object.id);
      }
      pointerRef.current = null;
      return;
    }

    if ((hit.mode === "layer-up" || hit.mode === "layer-down") && onLayerNudge) {
      onLayerNudge(hit.object.id, hit.mode === "layer-up" ? "up" : "down");
      pointerRef.current = null;
      return;
    }

    if (hit.mode === "preview") {
      pointerRef.current = null;
      if ("assetId" in hit.object) {
        if (hit.object.kind === "dice") {
          onPreviewAsset?.(hit.object.assetId, hit.object.currentSide);
        } else {
          // Check visual state for flip status
          const vs = visualStateRef.current.get(hit.object.id);
          let currentSide: "front" | "back" = hit.object.side;

          if (vs) {
            const normalizedFlip = Math.abs(vs.flipRotation % (2 * Math.PI));
            const isFlippedVisually = normalizedFlip > Math.PI / 2 && normalizedFlip < 1.5 * Math.PI;
            currentSide = isFlippedVisually ? "back" : "front";
          }

          onPreviewAsset?.(hit.object.assetId, currentSide);
        }
      }
      return;
    }

    if (hit.mode === "focus") {
      pointerRef.current = null;
      onFocusObject?.(hit.object.id);
      return;
    }

    if (hit.mode === "deck-draw") {
      console.log("Handling deck draw for:", hit.object.id);
      if (onDeckDraw) {
        onDeckDraw(hit.object.id);
      }
      pointerRef.current = null;
      return;
    }

    if (hit.mode === "deck-draw-to-hand") {
      console.log("Handling deck draw to hand for:", hit.object.id);
      if (onDeckDrawToHand) {
        onDeckDrawToHand(hit.object.id);
      }
      pointerRef.current = null;
      return;
    }

    if (hit.mode === "dice-roll") {
      if (onDiceRoll) {
        // Check if the clicked object is part of the current selection
        // If so, roll ALL selected dice
        if (selectedIds.includes(hit.object.id)) {
          const selectedDiceIds = selectedIds.filter(id => {
            const obj = objects.find(o => o.id === id);
            return obj?.kind === "dice";
          });

          if (selectedDiceIds.length > 0) {
            onDiceRoll(selectedDiceIds);
          } else {
            onDiceRoll([hit.object.id]);
          }
        } else {
          // Just roll this one
          onDiceRoll([hit.object.id]);
        }
      }
      pointerRef.current = null;
      return;
    }

    // Handle resize for rect objects - must be checked before isLocked and move logic
    if (hit.mode.startsWith("resize-") && hit.object?.kind === "rect") {
      const rectObj = hit.object as RectObject;
      const handle = hit.mode.replace("resize-", "") as "nw" | "ne" | "sw" | "se" | "n" | "s" | "e" | "w";
      pointerRef.current = {
        type: "resize-rect",
        objectId: rectObj.id,
        handle,
        startX: pos.x,
        startY: pos.y,
        startWidth: rectObj.width,
        startHeight: rectObj.height,
        startObjX: rectObj.x,
        startObjY: rectObj.y,
      };
      setManipulatingObjects([rectObj.id], true);
      setPointerCaptured(true);
      evt.currentTarget.setPointerCapture(evt.pointerId);
      return;
    }

    if (isLocked) {
      pointerRef.current = null;
      return;
    }

    // For move/rotate, filter locked members out of the active operation set
    // If all selected items are locked, no operation happens.
    const unlockedActiveIds = activeIds.filter(id => !objectMap.get(id)?.locked);

    if (!unlockedActiveIds.length) {
      pointerRef.current = null;
      return;
    }

    const gravityIds = findGravityConnectedObjects(unlockedActiveIds, objects, assetMap, layerOrder);
    const effectiveActiveIds = [...unlockedActiveIds, ...gravityIds];

    const moveMembers = createMoveMembers(effectiveActiveIds, objectMap, pos);
    if (!moveMembers.length) {
      pointerRef.current = null;
      return;
    }

    if (hit.mode === "rotate" || hit.mode === "rotate-group") {
      // Rotation handle is usually only shown for single selection or special group logic.
      // If the primary hit object is locked, we probably shouldn't show/allow rotation even if others are unlocked?
      // Or just rely on unlockedActiveIds. 
      // Note: hitTest returns "rotate" only if close to the handle of the specific HIT object.
      // If that object is locked, we shouldn't rotate it.
      if (isLocked && hit.mode !== "rotate-group") {
        pointerRef.current = null;
        return;
      }

      const rotateMembers = createRotateMembers(effectiveActiveIds, objectMap);
      if (!rotateMembers.length) {
        pointerRef.current = null;
        return;
      }

      // Calculate pivot based on explicitly selected items only
      const explicitRotateMembers = createRotateMembers(unlockedActiveIds, objectMap);
      // For group rotation, the pivot is the visual center of the selection bounds, not just the average position
      // But getSelectionPivot uses average position (centroid). For a bounding box rotation, users expect to rotate around the center of the box.
      // Let's use getSelectionPivot for now as it's consistent, unless we want bounding box center.

      let pivot = getSelectionPivot(explicitRotateMembers);

      if (hit.mode === "rotate-group") {
        // Use bounding box center for group rotation
        const selectedObjs = unlockedActiveIds.map(id => {
          const obj = objectMap.get(id);
          if (!obj) return null;
          const vs = visualStateRef.current.get(id);
          if (!vs) return null;
          let asset: Asset | undefined;
          if (obj.kind === 'text') {
            asset = { id: 'text', name: 'Text', src: '', width: obj.width, height: obj.height, anchorX: 0.5, anchorY: 0.5 };
          } else if ('assetId' in obj) {
            asset = assetMap[obj.assetId];
          }
          if (!asset) return null;
          return { obj, vs, asset };
        }).filter((x): x is { obj: GameObject; vs: VisualState; asset: Asset } => !!x);

        if (selectedObjs.length > 0) {
          const bounds = getSelectionBounds(selectedObjs);
          pivot = {
            x: (bounds.minX + bounds.maxX) / 2,
            y: (bounds.minY + bounds.maxY) / 2
          };
        }
      }

      pointerRef.current = {
        type: "rotate",
        members: rotateMembers,
        pivotX: pivot.x,
        pivotY: pivot.y,
        startAngle: Math.atan2(pos.y - pivot.y, pos.x - pivot.x),
      };
      // Notify manipulation started for rotation
      const manipulatedIds = rotateMembers.map(m => m.objectId);
      setManipulatingObjects(manipulatedIds, true);
    } else {
      pointerRef.current = {
        type: "move",
        members: moveMembers,
      };
      // Notify manipulation started for move
      const manipulatedIds = moveMembers.map(m => m.objectId);
      setManipulatingObjects(manipulatedIds, true);
    }
    setPointerCaptured(true);
    evt.currentTarget.setPointerCapture(evt.pointerId);
  };

  const handlePointerMove = (evt: PointerEvent<HTMLCanvasElement>) => {
    const state = pointerRef.current;

    // Track hover mode for cursor when not dragging
    if (!state && selectedIds.length === 1) {
      const pos = getPointerPosition(evt);
      if (pos) {
        const hit = hitTest(
          pos,
          renderQueue,
          visualStateRef.current,
          assetMap,
          assetImages,
          zoom,
          selectedIds,
          viewportMetrics.scale,
          Boolean(onPreviewAsset),
          Boolean(onFocusObject),
          enableTapping
        );
        if (hit && hit.mode.startsWith("resize-")) {
          setHoverMode(hit.mode);
        } else {
          setHoverMode(null);
        }
      }
    }

    if (!state) return;

    if (state.type === "draw-rect") {
      const pos = getPointerPosition(evt);
      if (pos) {
        pointerRef.current = {
          ...state,
          currentX: pos.x,
          currentY: pos.y,
        };
        setDrawRectState({
          startX: state.startX,
          startY: state.startY,
          currentX: pos.x,
          currentY: pos.y,
        });
      }
      return;
    }

    if (state.type === "box-select") {
      const canvas = canvasRef.current;
      const rect = canvas?.getBoundingClientRect();
      const clientX = rect ? evt.clientX - rect.left : evt.clientX;
      const clientY = rect ? evt.clientY - rect.top : evt.clientY;
      pointerRef.current = {
        ...state,
        currentX: clientX,
        currentY: clientY,
      };
      setBoxSelectRect({
        startX: state.startX,
        startY: state.startY,
        currentX: clientX,
        currentY: clientY,
      });
      return;
    }

    if (state.type === "pan" && onPanDelta) {
      evt.preventDefault();
      const scaleFactor = viewportMetrics.scale || 1;
      const deltaX = (evt.clientX - state.lastClientX) / scaleFactor;
      const deltaY = (evt.clientY - state.lastClientY) / scaleFactor;
      if (deltaX !== 0 || deltaY !== 0) {
        // Accumulate delta in ref for immediate visual feedback
        pendingPanDeltaRef.current = {
          x: pendingPanDeltaRef.current.x + deltaX,
          y: pendingPanDeltaRef.current.y + deltaY,
        };

        // Throttle state updates to reduce re-renders (every 16ms for ~60fps updates)
        const now = performance.now();
        if (now - lastPanUpdateRef.current > 16) {
          lastPanUpdateRef.current = now;
          const pending = pendingPanDeltaRef.current;
          // Don't reset pending delta here - it will be reset when state updates
          // This prevents jitter from the gap between state update and render
          onPanDelta(pending);
        }

        pointerRef.current = {
          ...state,
          lastClientX: evt.clientX,
          lastClientY: evt.clientY,
        };
      }
      return;
    }

    if (state.type === "rotate-board" && onBoardRotationChange && onPanDelta) {
      evt.preventDefault();
      const canvas = canvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      const centerX = rect.left + rect.width / 2;
      const centerY = rect.top + rect.height / 2;

      const startAngle = Math.atan2(state.startClientY - centerY, state.startClientX - centerX);
      const currentAngle = Math.atan2(evt.clientY - centerY, evt.clientX - centerX);
      const deltaAngle = currentAngle - startAngle;

      // Rotate the pan vector to keep the view center fixed in board space
      const cos = Math.cos(deltaAngle);
      const sin = Math.sin(deltaAngle);
      const newPanX = state.startPan.x * cos - state.startPan.y * sin;
      const newPanY = state.startPan.x * sin + state.startPan.y * cos;

      // Calculate the delta from current pan to new pan
      const panDeltaX = newPanX - pan.x;
      const panDeltaY = newPanY - pan.y;

      onBoardRotationChange(state.startRotation + deltaAngle);
      if (panDeltaX !== 0 || panDeltaY !== 0) {
        onPanDelta({ x: panDeltaX, y: panDeltaY });
      }
      return;
    }

    const pos = getPointerPosition(evt);
    if (state.type === "move") {
      // Check for drop zones in DOM
      if (onDragOverDeckList && state.members.length === 1) {
        const el = document.elementFromPoint(evt.clientX, evt.clientY);
        const dropZone = el?.closest('[data-deck-drop-zone="true"]');
        if (dropZone) {
          const deckId = dropZone.getAttribute('data-deck-id');
          const indexStr = dropZone.getAttribute('data-index');
          if (deckId && indexStr !== null) {
            onDragOverDeckList({ deckId, index: Number(indexStr) });
          } else {
            onDragOverDeckList(null);
          }
        } else {
          onDragOverDeckList(null);
        }
      }

      if (!pos) return;
      // Filter out locked members for safety
      const safeUpdates = state.members
        .filter((member) => !objects.find((o) => o.id === member.objectId)?.locked)
        .map((member) => ({
          id: member.objectId,
          patch: {
            x: pos.x - member.offsetX,
            y: pos.y - member.offsetY,
          },
        }));
      if (safeUpdates.length > 0) {
        // Update local visual state immediately for responsiveness
        safeUpdates.forEach(update => {
          const vs = visualStateRef.current.get(update.id);
          if (vs) {
            vs.x = update.patch.x as number;
            vs.y = update.patch.y as number;
          }
        });

        // Throttle the actual state updates for network efficiency
        const now = performance.now();
        pendingDragUpdatesRef.current = safeUpdates;
        if (now - lastDragUpdateRef.current >= DRAG_THROTTLE_MS) {
          lastDragUpdateRef.current = now;
          onBatchUpdate(safeUpdates, { skipHistory: true });
          pendingDragUpdatesRef.current = null;
        }
      }

      // Check for stack target (Drag-to-Deck indicator)
      if (state.members.length === 1 && onStackRequest) {
        const member = state.members[0];
        const movingObj = objects.find(o => o.id === member.objectId);

        if (movingObj) {
          // Construct proxy object with current drag position
          // member.offsetX is the offset from the pointer to the object center.
          // So object center = pointer pos - offset.
          const currentX = pos.x - member.offsetX;
          const currentY = pos.y - member.offsetY;
          const proxyObj = { ...movingObj, x: currentX, y: currentY };

          const target = findStackTarget(proxyObj, objects, assetMap);
          hoveredStackTargetIdRef.current = target ? target.id : null;
        } else {
          hoveredStackTargetIdRef.current = null;
        }
      } else {
        hoveredStackTargetIdRef.current = null;
      }
    }
    if (state.type === "rotate") {
      if (!pos) return;
      const angle = Math.atan2(pos.y - state.pivotY, pos.x - state.pivotX);
      const delta = angle - state.startAngle;
      const cos = Math.cos(delta);
      const sin = Math.sin(delta);
      const updates = state.members.map((member) => {
        const dx = member.startX - state.pivotX;
        const dy = member.startY - state.pivotY;
        return {
          id: member.objectId,
          patch: {
            x: state.pivotX + dx * cos - dy * sin,
            y: state.pivotY + dx * sin + dy * cos,
            rotation: member.startRotation + delta,
          },
        };
      });

      // Update local visual state immediately for responsiveness
      updates.forEach(update => {
        const vs = visualStateRef.current.get(update.id);
        if (vs) {
          vs.x = update.patch.x as number;
          vs.y = update.patch.y as number;
          vs.rotation = update.patch.rotation as number;
        }
      });

      // Throttle the actual state updates for network efficiency
      const now = performance.now();
      pendingDragUpdatesRef.current = updates;
      if (now - lastDragUpdateRef.current >= DRAG_THROTTLE_MS) {
        lastDragUpdateRef.current = now;
        onBatchUpdate(updates, { skipHistory: true });
        pendingDragUpdatesRef.current = null;
      }
    }

    // Handle resize mode for rect objects
    if (state.type === "resize-rect" && pos) {
      // Find the rect object
      const rectObj = objects.find(o => o.id === state.objectId) as RectObject | undefined;
      if (!rectObj) return;

      // Calculate delta in board space
      const boardDeltaX = pos.x - state.startX;
      const boardDeltaY = pos.y - state.startY;

      // Rotate delta into the rect's local coordinate system
      // The rect has a rotation, so we need to inverse-rotate the delta
      const rotation = rectObj.rotation;
      const cos = Math.cos(-rotation);
      const sin = Math.sin(-rotation);
      const localDeltaX = boardDeltaX * cos - boardDeltaY * sin;
      const localDeltaY = boardDeltaX * sin + boardDeltaY * cos;

      // Calculate new dimensions based on which corner is being dragged
      let newWidth = state.startWidth;
      let newHeight = state.startHeight;
      let localCenterDeltaX = 0;
      let localCenterDeltaY = 0;

      // For each corner, we resize in the appropriate direction
      // The object's x,y is its center, so we need to adjust position when resizing from corners
      switch (state.handle) {
        case "se":
          // Southeast corner - expand right and down
          newWidth = Math.max(20, state.startWidth + localDeltaX);
          newHeight = Math.max(20, state.startHeight + localDeltaY);
          localCenterDeltaX = localDeltaX / 2;
          localCenterDeltaY = localDeltaY / 2;
          break;
        case "sw":
          // Southwest corner - expand left and down
          newWidth = Math.max(20, state.startWidth - localDeltaX);
          newHeight = Math.max(20, state.startHeight + localDeltaY);
          localCenterDeltaX = localDeltaX / 2;
          localCenterDeltaY = localDeltaY / 2;
          break;
        case "ne":
          // Northeast corner - expand right and up
          newWidth = Math.max(20, state.startWidth + localDeltaX);
          newHeight = Math.max(20, state.startHeight - localDeltaY);
          localCenterDeltaX = localDeltaX / 2;
          localCenterDeltaY = localDeltaY / 2;
          break;
        case "nw":
          // Northwest corner - expand left and up
          newWidth = Math.max(20, state.startWidth - localDeltaX);
          newHeight = Math.max(20, state.startHeight - localDeltaY);
          localCenterDeltaX = localDeltaX / 2;
          localCenterDeltaY = localDeltaY / 2;
          break;
        case "n":
          // North edge - expand up only
          newHeight = Math.max(20, state.startHeight - localDeltaY);
          localCenterDeltaY = localDeltaY / 2;
          break;
        case "s":
          // South edge - expand down only
          newHeight = Math.max(20, state.startHeight + localDeltaY);
          localCenterDeltaY = localDeltaY / 2;
          break;
        case "e":
          // East edge - expand right only
          newWidth = Math.max(20, state.startWidth + localDeltaX);
          localCenterDeltaX = localDeltaX / 2;
          break;
        case "w":
          // West edge - expand left only
          newWidth = Math.max(20, state.startWidth - localDeltaX);
          localCenterDeltaX = localDeltaX / 2;
          break;
      }

      // Rotate the local center delta back to board space
      const boardCos = Math.cos(rotation);
      const boardSin = Math.sin(rotation);
      const boardCenterDeltaX = localCenterDeltaX * boardCos - localCenterDeltaY * boardSin;
      const boardCenterDeltaY = localCenterDeltaX * boardSin + localCenterDeltaY * boardCos;

      const newX = state.startObjX + boardCenterDeltaX;
      const newY = state.startObjY + boardCenterDeltaY;

      // Update visual state immediately for responsiveness (including width/height)
      const vs = visualStateRef.current.get(state.objectId);
      if (vs) {
        vs.x = newX;
        vs.y = newY;
        vs.width = newWidth;
        vs.height = newHeight;
      }

      // Throttle the actual state updates
      const now = performance.now();
      const update = {
        id: state.objectId,
        patch: { width: newWidth, height: newHeight, x: newX, y: newY },
      };
      pendingDragUpdatesRef.current = [update];
      if (now - lastDragUpdateRef.current >= DRAG_THROTTLE_MS) {
        lastDragUpdateRef.current = now;
        onBatchUpdate([update], { skipHistory: true });
        pendingDragUpdatesRef.current = null;
      }
    }
  };

  const handlePointerUp = (evt: PointerEvent<HTMLCanvasElement>) => {
    const activeState = pointerRef.current;
    if (isPointerCaptured) {
      evt.currentTarget.releasePointerCapture(evt.pointerId);
      setPointerCaptured(false);
    }

    // Handle box selection completion
    if (activeState?.type === "box-select") {
      setBoxSelectRect(null);

      // Calculate selection box bounds in screen space
      const minX = Math.min(activeState.startX, activeState.currentX);
      const maxX = Math.max(activeState.startX, activeState.currentX);
      const minY = Math.min(activeState.startY, activeState.currentY);
      const maxY = Math.max(activeState.startY, activeState.currentY);

      // Only select if the box has some size (not just a click)
      const boxWidth = maxX - minX;
      const boxHeight = maxY - minY;

      if (boxWidth > 5 || boxHeight > 5) {
        // Find all objects whose centers are inside the selection box (using screen coordinates)
        const selectedObjectIds: string[] = [];

        for (const obj of renderQueue) {
          // Get visual state for current position
          const vs = visualStateRef.current.get(obj.id);
          const objX = vs?.x ?? obj.x;
          const objY = vs?.y ?? obj.y;

          // Convert object world position to screen position
          const screenPos = mapBoardToScreen(objX, objY);
          if (!screenPos) continue;

          // Check if object center (in screen space) is inside the selection box (in screen space)
          if (screenPos.x >= minX && screenPos.x <= maxX && screenPos.y >= minY && screenPos.y <= maxY) {
            // Don't select locked objects
            if (!obj.locked) {
              selectedObjectIds.push(obj.id);
            }
          }
        }

        // Select all objects in the box
        // We need to chain the selections properly since each onSelect call
        // returns the new selection state
        if (selectedObjectIds.length > 0) {
          let currentSelection: string[] = [];
          selectedObjectIds.forEach((id, index) => {
            if (index === 0) {
              const result = onSelect(id);
              currentSelection = Array.isArray(result) ? result : [id];
            } else {
              const result = onSelect(id, { extend: true });
              if (Array.isArray(result)) {
                currentSelection = result;
              }
            }
          });
        }
      }

      pointerRef.current = null;
      return;
    }

    // Handle rectangle drawing completion
    if (activeState?.type === "draw-rect") {
      setDrawRectState(null);

      // Calculate rectangle center in board space
      const centerX = (activeState.startX + activeState.currentX) / 2;
      const centerY = (activeState.startY + activeState.currentY) / 2;

      // Calculate delta in board space
      const deltaX = activeState.currentX - activeState.startX;
      const deltaY = activeState.currentY - activeState.startY;

      // Rotate the delta by -boardRotation to get viewport-aligned dimensions
      // This way the rect will appear horizontal/vertical on screen
      const cos = Math.cos(-boardRotation);
      const sin = Math.sin(-boardRotation);
      const viewportDeltaX = deltaX * cos - deltaY * sin;
      const viewportDeltaY = deltaX * sin + deltaY * cos;

      const rectWidth = Math.abs(viewportDeltaX);
      const rectHeight = Math.abs(viewportDeltaY);

      // Only create if the rectangle has meaningful size (at least 10 pixels in board space)
      if (rectWidth > 10 && rectHeight > 10 && onRectDrawn) {
        onRectDrawn({
          x: centerX,
          y: centerY,
          width: rectWidth,
          height: rectHeight,
          rotation: -boardRotation, // Align to viewport
        });
      }

      pointerRef.current = null;
      return;
    }

    // Handle resize-rect completion
    if (activeState?.type === "resize-rect") {
      // Flush any pending throttled resize updates
      if (pendingDragUpdatesRef.current) {
        onBatchUpdate(pendingDragUpdatesRef.current, { skipHistory: false }); // Don't skip history - this is the final commit
        pendingDragUpdatesRef.current = null;
      }
      // Clear visual state width/height so it uses object's actual values
      const vs = visualStateRef.current.get(activeState.objectId);
      if (vs) {
        vs.width = undefined;
        vs.height = undefined;
      }
      // Clear manipulation tracking
      setManipulatingObjects([activeState.objectId], false);
      setManipulatingObjects([activeState.objectId], false);
      hoveredStackTargetIdRef.current = null;
      pointerRef.current = null;
      return;
    }

    if (pointerRef.current?.type === "pan") {
      // Flush any remaining pending pan delta
      const pending = pendingPanDeltaRef.current;
      if ((pending.x !== 0 || pending.y !== 0) && onPanDelta) {
        onPanDelta(pending);
        // Reset will happen when state updates via useEffect
      }
      setIsPanning(false);
    }
    if (pointerRef.current?.type === "rotate-board") {
      setIsRotatingBoard(false);
    }
    if (activeState?.type === "move" && activeState.members.length >= 1) {
      // Handle single object special cases (deck drop, stacking)
      if (activeState.members.length === 1) {
        const movingId = activeState.members[0].objectId;
        const movingObject = objects.find((obj) => obj.id === movingId);

        // Check if dropped on deck list
        if (onDropToDeckList) {
          const el = document.elementFromPoint(evt.clientX, evt.clientY);
          const dropZone = el?.closest('[data-deck-drop-zone="true"]');
          if (dropZone) {
            const deckId = dropZone.getAttribute('data-deck-id');
            const indexStr = dropZone.getAttribute('data-index');
            if (deckId && indexStr !== null) {
              onDropToDeckList(movingId, deckId, Number(indexStr));
              pointerRef.current = null;
              onDragOverDeckList?.(null);
              return;
            }
          }
        }

        if (onStackRequest && movingObject && (movingObject.kind === "card" || movingObject.kind === "token" || movingObject.kind === "deck")) {
          const target = findStackTarget(movingObject, objects, assetMap);
          if (target) {
            onStackRequest(movingObject.id, target.id);
          }
        }
      }

      // Check if dropped in hand zone - works for single or multiple objects
      if (onMoveToHand) {
        const screenHeight = window.innerHeight;

        // Check if mouse is in the hand zone area
        // Use a simple threshold for multi-select since calculating per-object is complex
        let shouldMoveToHand = false;

        // For multi-select, use a simpler check based on mouse position
        if (activeState.members.length > 1) {
          // For multiple objects, use bottom 100px as hand zone
          if (evt.clientY > screenHeight - 100) {
            shouldMoveToHand = true;
          }
        } else {
          // Single object - use the detailed card-size-based calculation
          const movingId = activeState.members[0].objectId;
          const movingObject = objects.find((obj) => obj.id === movingId);

          if (movingObject && (movingObject.kind === "card" || movingObject.kind === "token")) {
            const asset = assetMap[movingObject.assetId];

            if (asset) {
              const objectScale = movingObject.scale ?? 1;
              const cardHeight = asset.height * objectScale * zoom * viewportMetrics.scale;
              const anchorY = asset.anchorY ?? 0.5;
              const visiblePortion = 0.4; // 40% visible = 60% off-screen
              const distFromAnchorToBottom = (1 - anchorY) * cardHeight;
              const threshold = screenHeight - distFromAnchorToBottom * visiblePortion;

              if (evt.clientY > threshold) {
                shouldMoveToHand = true;
              }
            } else {
              if (evt.clientY > screenHeight - 50) {
                shouldMoveToHand = true;
              }
            }
          }
        }

        if (shouldMoveToHand) {
          // Move all eligible objects to hand
          activeState.members.forEach(member => {
            const obj = objects.find(o => o.id === member.objectId);
            if (obj && (obj.kind === "card" || obj.kind === "token")) {
              onMoveToHand(member.objectId);
            }
          });
        }
      }

    }
    onDragOverDeckList?.(null);

    // Flush any pending throttled drag updates
    if (pendingDragUpdatesRef.current && (activeState?.type === "move" || activeState?.type === "rotate")) {
      onBatchUpdate(pendingDragUpdatesRef.current, { skipHistory: true });
      pendingDragUpdatesRef.current = null;
    }

    // Clear manipulation tracking for move/rotate operations
    if (activeState?.type === "move" || activeState?.type === "rotate") {
      const manipulatedIds = activeState.members.map(m => m.objectId);
      setManipulatingObjects(manipulatedIds, false);
    }

    pointerRef.current = null;
  };

  const handlePointerLeave = (evt: PointerEvent<HTMLCanvasElement>) => {
    if (!pointerRef.current) return;
    if (isPointerCaptured) {
      evt.currentTarget.releasePointerCapture(evt.pointerId);
      setPointerCaptured(false);
    }
    if (pointerRef.current?.type === "pan") {
      // Flush any remaining pending pan delta
      const pending = pendingPanDeltaRef.current;
      if ((pending.x !== 0 || pending.y !== 0) && onPanDelta) {
        onPanDelta(pending);
        // Reset will happen when state updates via useEffect
      }
      setIsPanning(false);
    }
    if (pointerRef.current?.type === "rotate-board") {
      setIsRotatingBoard(false);
    }
    hoveredStackTargetIdRef.current = null;
    pointerRef.current = null;
  };

  // Touch gesture helpers
  const getTouchDistance = (t1: { x: number; y: number }, t2: { x: number; y: number }) => {
    return Math.hypot(t2.x - t1.x, t2.y - t1.y);
  };

  const getTouchCenter = (t1: { x: number; y: number }, t2: { x: number; y: number }) => {
    return { x: (t1.x + t2.x) / 2, y: (t1.y + t2.y) / 2 };
  };

  const clearLongPressTimer = () => {
    const ts = touchStateRef.current;
    if (ts.longPressTimer) {
      clearTimeout(ts.longPressTimer);
      ts.longPressTimer = null;
    }
  };

  const handleTouchStart = (evt: React.TouchEvent<HTMLCanvasElement>) => {
    const touches = Array.from(evt.touches).map(t => ({
      id: t.identifier,
      x: t.clientX,
      y: t.clientY,
    }));

    const ts = touchStateRef.current;
    clearLongPressTimer();

    if (touches.length === 2) {
      // Pinch gesture starting
      evt.preventDefault();
      const distance = getTouchDistance(touches[0], touches[1]);
      touchStateRef.current = {
        ...ts,
        type: "pinch",
        startTouches: touches,
        lastTouches: touches,
        initialPinchDistance: distance,
        initialZoom: zoom,
        longPressTarget: null,
      };
      setIsPanning(true);
    } else if (touches.length === 1) {
      // Single touch - could be pan or long press for drag
      const touch = touches[0];
      const pos = mapClientToBoard(touch.x, touch.y);

      // Check if touching an object for long press
      let targetObject: { objectId: string; startX: number; startY: number; worldX: number; worldY: number } | null = null;
      if (pos) {
        const hit = hitTest(
          pos,
          renderQueue,
          visualStateRef.current,
          assetMap,
          assetImages,
          zoom,
          selectedIds,
          viewportMetrics.scale,
          false,
          false,
          enableTapping
        );
        if (hit?.object && (hit.object.kind === "card" || hit.object.kind === "token" || hit.object.kind === "deck" || hit.object.kind === "dice")) {
          targetObject = { objectId: hit.object.id, startX: touch.x, startY: touch.y, worldX: pos.x, worldY: pos.y };
        }
      }

      // Start long press timer if touching an object
      const timer = targetObject ? setTimeout(() => {
        const currentTs = touchStateRef.current;
        if (currentTs.type === "longpress-pending" && currentTs.longPressTarget) {
          // Long press activated - switch to drag mode
          touchStateRef.current = {
            ...currentTs,
            type: "drag",
            longPressTimer: null,
          };

          // Select the object and start dragging
          const obj = objects.find(o => o.id === currentTs.longPressTarget!.objectId);
          if (obj && onSelect && currentTs.longPressTarget) {
            onSelect(obj.id, {});

            // Set up move state similar to pointer drag
            // offsetX/Y is the difference between touch position and object position
            pointerRef.current = {
              type: "move",
              members: [{
                objectId: obj.id,
                offsetX: currentTs.longPressTarget.worldX - obj.x,
                offsetY: currentTs.longPressTarget.worldY - obj.y,
              }],
            };
            // Notify manipulation started for touch drag
            setManipulatingObjects([obj.id], true);
          }
        }
      }, LONG_PRESS_DURATION) : null;

      touchStateRef.current = {
        ...ts,
        type: targetObject ? "longpress-pending" : "pan",
        startTouches: touches,
        lastTouches: touches,
        longPressTimer: timer,
        longPressTarget: targetObject,
      };

      if (!targetObject) {
        setIsPanning(true);
      }
    }
  };

  const handleTouchMove = (evt: React.TouchEvent<HTMLCanvasElement>) => {
    const touches = Array.from(evt.touches).map(t => ({
      id: t.identifier,
      x: t.clientX,
      y: t.clientY,
    }));

    const ts = touchStateRef.current;

    if (ts.type === "pinch" && touches.length === 2 && onZoomChange && onPanDelta) {
      evt.preventDefault();

      const currentDistance = getTouchDistance(touches[0], touches[1]);
      const scale = currentDistance / ts.initialPinchDistance;
      const nextZoom = clamp(ts.initialZoom * scale, minZoom, maxZoom);

      if (nextZoom !== zoom) {
        // Calculate pan adjustment for zoom-to-center
        const zoomRatio = nextZoom / zoom;
        const panDeltaX = pan.x * zoomRatio - pan.x;
        const panDeltaY = pan.y * zoomRatio - pan.y;

        onZoomChange(nextZoom);
        if (panDeltaX !== 0 || panDeltaY !== 0) {
          onPanDelta({ x: panDeltaX, y: panDeltaY });
        }
      }

      // Also handle panning during pinch
      if (ts.lastTouches.length === 2) {
        const lastCenter = getTouchCenter(ts.lastTouches[0], ts.lastTouches[1]);
        const currentCenter = getTouchCenter(touches[0], touches[1]);
        const scaleFactor = viewportMetrics.scale || 1;
        const deltaX = (currentCenter.x - lastCenter.x) / scaleFactor;
        const deltaY = (currentCenter.y - lastCenter.y) / scaleFactor;

        if (deltaX !== 0 || deltaY !== 0) {
          pendingPanDeltaRef.current = {
            x: pendingPanDeltaRef.current.x + deltaX,
            y: pendingPanDeltaRef.current.y + deltaY,
          };

          // Throttle state updates
          const now = performance.now();
          if (now - lastPanUpdateRef.current > 50) {
            lastPanUpdateRef.current = now;
            const pending = pendingPanDeltaRef.current;
            pendingPanDeltaRef.current = { x: 0, y: 0 };
            onPanDelta(pending);
          }
        }
      }

      touchStateRef.current = { ...ts, lastTouches: touches };
    } else if (ts.type === "pan" && touches.length === 1 && onPanDelta) {
      evt.preventDefault();

      const touch = touches[0];
      const lastTouch = ts.lastTouches[0];
      if (lastTouch) {
        const scaleFactor = viewportMetrics.scale || 1;
        const deltaX = (touch.x - lastTouch.x) / scaleFactor;
        const deltaY = (touch.y - lastTouch.y) / scaleFactor;

        if (deltaX !== 0 || deltaY !== 0) {
          pendingPanDeltaRef.current = {
            x: pendingPanDeltaRef.current.x + deltaX,
            y: pendingPanDeltaRef.current.y + deltaY,
          };

          // Throttle state updates
          const now = performance.now();
          if (now - lastPanUpdateRef.current > 50) {
            lastPanUpdateRef.current = now;
            const pending = pendingPanDeltaRef.current;
            pendingPanDeltaRef.current = { x: 0, y: 0 };
            onPanDelta(pending);
          }
        }
      }

      touchStateRef.current = { ...ts, lastTouches: touches };
    } else if (ts.type === "longpress-pending" && touches.length === 1) {
      // Check if moved too much - cancel long press and switch to pan
      const touch = touches[0];
      const startTouch = ts.startTouches[0];
      if (startTouch) {
        const distance = Math.hypot(touch.x - startTouch.x, touch.y - startTouch.y);
        if (distance > LONG_PRESS_MOVE_THRESHOLD) {
          clearLongPressTimer();
          touchStateRef.current = {
            ...ts,
            type: "pan",
            longPressTimer: null,
            longPressTarget: null,
            lastTouches: touches,
          };
          setIsPanning(true);
        }
      }
    } else if (ts.type === "drag" && touches.length === 1) {
      // Handle dragging an object
      evt.preventDefault();

      const touch = touches[0];
      const pos = mapClientToBoard(touch.x, touch.y);

      if (pos && pointerRef.current?.type === "move" && onBatchUpdate) {
        const state = pointerRef.current;

        // Calculate new position: current touch position minus the offset
        const updates = state.members.map((member) => ({
          id: member.objectId,
          patch: {
            x: pos.x - member.offsetX,
            y: pos.y - member.offsetY,
          },
        }));

        // Update local visual state immediately for responsiveness
        updates.forEach(update => {
          const vs = visualStateRef.current.get(update.id);
          if (vs) {
            vs.x = update.patch.x as number;
            vs.y = update.patch.y as number;
          }
        });

        // Throttle the actual state updates for network efficiency
        const now = performance.now();
        pendingDragUpdatesRef.current = updates;
        if (now - lastDragUpdateRef.current >= DRAG_THROTTLE_MS) {
          lastDragUpdateRef.current = now;
          onBatchUpdate(updates, { skipHistory: true });
          pendingDragUpdatesRef.current = null;
        }
      }

      touchStateRef.current = { ...ts, lastTouches: touches };
    }
  };

  const handleTouchEnd = (evt: React.TouchEvent<HTMLCanvasElement>) => {
    const ts = touchStateRef.current;
    clearLongPressTimer();

    const remainingTouches = Array.from(evt.touches).map(t => ({
      id: t.identifier,
      x: t.clientX,
      y: t.clientY,
    }));

    if (remainingTouches.length === 0) {
      // All touches released
      if (ts.type === "pan" || ts.type === "pinch") {
        // Flush pending pan
        const pending = pendingPanDeltaRef.current;
        if ((pending.x !== 0 || pending.y !== 0) && onPanDelta) {
          pendingPanDeltaRef.current = { x: 0, y: 0 };
          onPanDelta(pending);
        }
        setIsPanning(false);
      } else if (ts.type === "longpress-pending" && ts.longPressTarget) {
        // Short tap on object - select it
        const obj = objects.find(o => o.id === ts.longPressTarget!.objectId);
        if (obj && onSelect) {
          onSelect(obj.id, {});
        }
      } else if (ts.type === "drag") {
        // Flush any pending drag updates
        if (pendingDragUpdatesRef.current && onBatchUpdate) {
          onBatchUpdate(pendingDragUpdatesRef.current, { skipHistory: true });
          pendingDragUpdatesRef.current = null;
        }

        // End drag - clear manipulation tracking
        const activeState = pointerRef.current;
        if (activeState?.type === "move" || activeState?.type === "rotate") {
          const manipulatedIds = activeState.members.map(m => m.objectId);
          setManipulatingObjects(manipulatedIds, false);
        }
        pointerRef.current = null;
      }

      touchStateRef.current = {
        type: "none",
        startTouches: [],
        lastTouches: [],
        initialPinchDistance: 0,
        initialZoom: 1,
        longPressTimer: null,
        longPressTarget: null,
      };
    } else if (remainingTouches.length === 1 && ts.type === "pinch") {
      // Went from 2 fingers to 1 - switch to pan
      touchStateRef.current = {
        ...ts,
        type: "pan",
        startTouches: remainingTouches,
        lastTouches: remainingTouches,
      };
    }
  };

  const handleWheel = useCallback(
    (evt: WheelEvent) => {
      if (!onZoomChange || !onPanDelta) return;
      evt.preventDefault();

      // Multiplicative zoom for smoother feel
      const ZOOM_SENSITIVITY = 0.001;
      const zoomFactor = Math.exp(-evt.deltaY * ZOOM_SENSITIVITY);
      const nextZoom = clamp(zoom * zoomFactor, minZoom, maxZoom);

      if (nextZoom === zoom) return;

      // Simple and stable zoom-to-center formula:
      // When zooming, scale the pan by the zoom ratio to keep the viewport center fixed
      // This works because pan is in "board space before rotation", and scaling it
      // proportionally with zoom keeps the same world point at the center.
      const zoomRatio = nextZoom / zoom;

      // Calculate new pan to keep viewport center at the same world position
      const newPanX = pan.x * zoomRatio;
      const newPanY = pan.y * zoomRatio;

      // Calculate delta
      const panDeltaX = newPanX - pan.x;
      const panDeltaY = newPanY - pan.y;

      // Update zoom and pan together
      onZoomChange(nextZoom);

      if (panDeltaX !== 0 || panDeltaY !== 0) {
        onPanDelta({ x: panDeltaX, y: panDeltaY });
      }
    },
    [zoom, minZoom, maxZoom, onZoomChange, onPanDelta, pan]
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.addEventListener("wheel", handleWheel, { passive: false });
    return () => {
      canvas.removeEventListener("wheel", handleWheel);
    };
  }, [handleWheel]);

  const handleDragOver = (event: DragEvent<HTMLCanvasElement>) => {
    if (!onAssetDrop) {
      return;
    }
    event.preventDefault();
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = "copy";
    }
  };

  const handleDrop = (event: DragEvent<HTMLCanvasElement>) => {
    event.preventDefault();
    if (!event.dataTransfer) {
      return;
    }

    const position = mapClientToBoard(event.clientX, event.clientY);
    if (!position) {
      return;
    }

    // Handle Bookmark Drop
    const bookmarkRaw = event.dataTransfer.getData("application/x-lite-vtt-bookmark");
    if (bookmarkRaw && onBookmarkDrop) {
      try {
        const payload = JSON.parse(bookmarkRaw);
        if (payload.id) {
          onBookmarkDrop(payload.id, position);
          return;
        }
      } catch {
        // ignore
      }
    }

    if (!onAssetDrop) {
      return;
    }
    const raw =
      event.dataTransfer.getData("application/x-lite-vtt-asset") ||
      event.dataTransfer.getData("text/plain");
    if (!raw) {
      return;
    }
    let payload: { assetId?: string; kind?: "token" | "card" } | null = null;
    try {
      payload = JSON.parse(raw);
    } catch {
      return;
    }
    if (!payload?.assetId) {
      return;
    }
    const kind = payload.kind === "card" ? "card" : "token";
    onAssetDrop(payload.assetId, kind, position);
  };

  // Double-click to zoom in/out to point
  const handleDoubleClick = useCallback((evt: React.MouseEvent<HTMLCanvasElement>) => {
    if (!onDoubleClickZoom) return;

    const boardPos = mapClientToBoard(evt.clientX, evt.clientY);
    if (!boardPos) return;

    // Shift+double-click zooms out, regular double-click zooms in
    const zoomIn = !evt.shiftKey;
    onDoubleClickZoom(boardPos, zoomIn);
  }, [onDoubleClickZoom, mapClientToBoard]);

  return (
    <canvas
      ref={canvasRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerLeave={handlePointerLeave}
      onDoubleClick={handleDoubleClick}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchEnd}
      onContextMenu={(evt) => evt.preventDefault()}
      onDragOver={handleDragOver}
      onDrop={handleDrop}
      style={{
        cursor: isPanning ? "grabbing"
          : isRotatingBoard ? "grabbing"
            : drawingMode === "rect" ? "crosshair"
              : hoverMode === "resize-nw" || hoverMode === "resize-se" ? "nwse-resize"
                : hoverMode === "resize-ne" || hoverMode === "resize-sw" ? "nesw-resize"
                  : hoverMode === "resize-n" || hoverMode === "resize-s" ? "ns-resize"
                    : hoverMode === "resize-e" || hoverMode === "resize-w" ? "ew-resize"
                      : undefined,
        touchAction: "none", // Prevent default touch behaviors like scroll/zoom
      }}
    />
  );
};

function applyViewTransform(ctx: CanvasRenderingContext2D, zoom: number, pan: { x: number; y: number }, boardRotation: number) {
  const centerX = BOARD_WIDTH / 2;
  const centerY = BOARD_HEIGHT / 2;
  ctx.translate(centerX + pan.x, centerY + pan.y);
  ctx.rotate(boardRotation);
  ctx.scale(zoom, zoom);
  ctx.translate(-centerX, -centerY);
}

function drawGrid(ctx: CanvasRenderingContext2D) {
  ctx.save();
  ctx.strokeStyle = "rgba(148, 163, 184, 0.15)";
  ctx.lineWidth = 1;
  for (let x = 0; x <= BOARD_WIDTH; x += GRID_SIZE) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, BOARD_HEIGHT);
    ctx.stroke();
  }
  for (let y = 0; y <= BOARD_HEIGHT; y += GRID_SIZE) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(BOARD_WIDTH, y);
    ctx.stroke();
  }
  ctx.restore();
}

function drawObjectImage(
  ctx: CanvasRenderingContext2D,
  object: GameObject,
  visual: VisualState,
  asset: Asset,
  image: HTMLImageElement,
  zoom: number
) {
  ctx.save();

  if (
    !image ||
    !image.complete ||
    image.naturalWidth === 0 ||
    image.naturalHeight === 0
  ) {
    ctx.restore();
    return;
  }

  ctx.translate(visual.x, visual.y);
  ctx.rotate(visual.rotation);
  // Apply flip scaling
  const flipScale = Math.abs(Math.cos(visual.flipRotation));
  ctx.scale(visual.scale * flipScale, visual.scale);

  // Use object dimensions if set, otherwise fall back to asset dimensions
  const width = object.width ?? asset.width;
  const height = object.height ?? asset.height;

  ctx.drawImage(
    image,
    -width * asset.anchorX,
    -height * asset.anchorY,
    width,
    height
  );
  ctx.restore();
}

// Draw solid color rectangle for assets without images
function drawObjectColor(
  ctx: CanvasRenderingContext2D,
  object: GameObject,
  visual: VisualState,
  asset: Asset,
  color: string
) {
  ctx.save();
  ctx.translate(visual.x, visual.y);
  ctx.rotate(visual.rotation);
  // Apply flip scaling
  const flipScale = Math.abs(Math.cos(visual.flipRotation));
  ctx.scale(visual.scale * flipScale, visual.scale);

  // Use object dimensions if set, otherwise fall back to asset dimensions
  const width = object.width ?? asset.width;
  const height = object.height ?? asset.height;

  const x = -width * asset.anchorX;
  const y = -height * asset.anchorY;

  // Convert hex color (with optional alpha) to CSS color
  let fillColor = color;
  if (color.length === 9 && color.startsWith('#')) {
    // Convert #RRGGBBAA to rgba()
    const r = parseInt(color.slice(1, 3), 16);
    const g = parseInt(color.slice(3, 5), 16);
    const b = parseInt(color.slice(5, 7), 16);
    const a = parseInt(color.slice(7, 9), 16) / 255;
    fillColor = `rgba(${r}, ${g}, ${b}, ${a})`;
  }

  // Fill with color
  ctx.fillStyle = fillColor;
  ctx.fillRect(x, y, width, height);

  // Add subtle border for visibility (drawn inside to preserve dimensions)
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.3)';
  ctx.lineWidth = 2;
  ctx.strokeRect(x + 1, y + 1, width - 2, height - 2);

  ctx.restore();
}

function drawObjectText(
  ctx: CanvasRenderingContext2D,
  object: TextObject,
  visual: VisualState,
  zoom: number
) {
  ctx.save();
  ctx.translate(visual.x, visual.y);
  ctx.rotate(visual.rotation);
  ctx.scale(visual.scale, visual.scale);

  const width = object.width;
  const height = object.height;
  const anchorX = 0.5;
  const anchorY = 0.5;
  const x = -width * anchorX;
  const y = -height * anchorY;

  // Draw background
  if (object.backgroundColor && object.backgroundColor !== 'transparent') {
    ctx.fillStyle = object.backgroundColor;
    ctx.fillRect(x, y, width, height);
  }

  // Draw border
  if (object.borderColor && object.borderWidth > 0) {
    ctx.strokeStyle = object.borderColor;
    ctx.lineWidth = object.borderWidth;
    ctx.strokeRect(x, y, width, height);
  }

  // Draw text
  ctx.fillStyle = object.textColor || "#ffffff";
  ctx.font = `${object.fontSize}px ${object.fontFamily || "sans-serif"}`;
  ctx.textBaseline = "top";
  ctx.textAlign = object.textAlign || "left";

  const lines = object.text.split("\n");
  const lineHeight = object.fontSize * 1.2;
  const padding = object.padding || 10;

  let textX = x + padding;
  if (object.textAlign === "center") {
    textX = x + width / 2;
  } else if (object.textAlign === "right") {
    textX = x + width - padding;
  }

  lines.forEach((line, i) => {
    // Basic clipping could be done with ctx.clip() if needed, but let's keep it simple for now
    ctx.fillText(line, textX, y + padding + i * lineHeight);
  });

  ctx.restore();
}

function drawObjectRect(
  ctx: CanvasRenderingContext2D,
  object: RectObject,
  visual: VisualState,
  zoom: number
) {
  ctx.save();
  ctx.translate(visual.x, visual.y);
  ctx.rotate(visual.rotation);
  ctx.scale(visual.scale, visual.scale);
  ctx.globalAlpha = object.opacity;

  // Use visual state dimensions if available (for smooth resize preview)
  const width = visual.width ?? object.width;
  const height = visual.height ?? object.height;
  const anchorX = 0.5;
  const anchorY = 0.5;
  const x = -width * anchorX;
  const y = -height * anchorY;
  const radius = object.cornerRadius || 0;

  // Helper to draw rounded rect
  const drawRoundedRect = (x: number, y: number, w: number, h: number, r: number) => {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  };

  // Draw fill
  if (object.fillColor && object.fillColor !== "transparent") {
    ctx.fillStyle = object.fillColor;
    if (radius > 0) {
      drawRoundedRect(x, y, width, height, radius);
      ctx.fill();
    } else {
      ctx.fillRect(x, y, width, height);
    }
  }

  // Draw stroke
  if (object.strokeColor && object.strokeWidth > 0) {
    ctx.strokeStyle = object.strokeColor;
    ctx.lineWidth = object.strokeWidth;

    // Set line dash style
    if (object.strokeStyle === "dashed") {
      ctx.setLineDash([object.strokeWidth * 4, object.strokeWidth * 2]);
    } else if (object.strokeStyle === "dotted") {
      ctx.setLineDash([object.strokeWidth, object.strokeWidth * 2]);
    } else {
      ctx.setLineDash([]);
    }

    if (radius > 0) {
      drawRoundedRect(x, y, width, height, radius);
      ctx.stroke();
    } else {
      ctx.strokeRect(x, y, width, height);
    }

    ctx.setLineDash([]);
  }

  ctx.restore();
}

function drawObjectLabel(
  ctx: CanvasRenderingContext2D,
  object: GameObject,
  visual: VisualState,
  asset: Asset,
  zoom: number
) {
  ctx.save();
  ctx.translate(visual.x, visual.y);
  ctx.rotate(visual.rotation);

  const realScale = visual.scale;
  const h = asset.height * realScale;
  const ay = asset.anchorY;

  const isBelow = object.labelPosition !== "above";
  const fontSize = object.labelFontSize || 60;
  const fontFamily = object.labelFontFamily || "sans-serif";
  const padding = object.labelPadding ?? 4;
  const margin = 10;

  const text = object.label || "";
  ctx.font = `bold ${fontSize}px ${fontFamily}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  const metrics = ctx.measureText(text);
  const textWidth = metrics.width;
  const textHeight = fontSize;

  let labelY = 0;
  if (isBelow) {
    labelY = h * (1 - ay) + margin + textHeight / 2;
  } else {
    labelY = -h * ay - margin - textHeight / 2;
  }

  // Draw background pill
  const bgColor = object.labelBackgroundColor || "rgba(0, 0, 0, 0.7)";
  ctx.fillStyle = bgColor;

  const pillWidth = textWidth + padding * 4;
  const pillHeight = textHeight + padding * 2;

  ctx.beginPath();
  ctx.roundRect(
    -pillWidth / 2,
    labelY - pillHeight / 2,
    pillWidth,
    pillHeight,
    pillHeight / 2
  );
  ctx.fill();

  // Draw text
  ctx.fillStyle = object.labelColor || "#ffffff";
  ctx.fillText(text, 0, labelY);

  ctx.restore();
} function drawObjectHandles(
  ctx: CanvasRenderingContext2D,
  object: GameObject,
  visual: VisualState,
  asset: Asset,
  zoom: number,
  viewportScale: number,
  hasBackSide: boolean,
  showPreviewButton: boolean,
  showFocusButton: boolean,
  enableTapping: boolean = true
) {
  ctx.save();
  ctx.translate(visual.x, visual.y);
  ctx.rotate(visual.rotation);
  // Apply flip scaling
  const flipScale = Math.abs(Math.cos(visual.flipRotation));
  ctx.scale(visual.scale * flipScale, visual.scale);

  const safeZoom = Math.max(zoom, 0.0001);
  const safeVScale = Math.max(viewportScale, 0.0001);
  // Calculate total scale factor to maintain constant screen size for handles
  // totalScale = object_scale * zoom * viewport_scale
  const totalScale = visual.scale * safeZoom * safeVScale;
  const bounds = {
    minX: -asset.width * asset.anchorX,
    maxX: asset.width * (1 - asset.anchorX),
    minY: -asset.height * asset.anchorY,
    maxY: asset.height * (1 - asset.anchorY),
  };

  ctx.strokeStyle = "#38bdf8";
  ctx.lineWidth = 2 / totalScale;

  // Draw selection border
  ctx.strokeRect(
    -asset.width * asset.anchorX,
    -asset.height * asset.anchorY,
    asset.width,
    asset.height
  );

  // Draw resize handles for rect objects
  if (object.kind === "rect" && !object.locked) {
    const resizeHandleSize = 8 / totalScale;
    const resizeHandleRadius = resizeHandleSize / 2;

    // Corner positions
    const corners = [
      { x: bounds.minX, y: bounds.minY },
      { x: bounds.maxX, y: bounds.minY },
      { x: bounds.minX, y: bounds.maxY },
      { x: bounds.maxX, y: bounds.maxY },
    ];

    // Edge midpoint positions
    const edges = [
      { x: (bounds.minX + bounds.maxX) / 2, y: bounds.minY },
      { x: (bounds.minX + bounds.maxX) / 2, y: bounds.maxY },
      { x: bounds.maxX, y: (bounds.minY + bounds.maxY) / 2 },
      { x: bounds.minX, y: (bounds.minY + bounds.maxY) / 2 },
    ];

    // Draw corner handles (squares)
    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = "#38bdf8";
    ctx.lineWidth = 1.5 / totalScale;
    corners.forEach(corner => {
      ctx.beginPath();
      ctx.rect(corner.x - resizeHandleRadius, corner.y - resizeHandleRadius, resizeHandleSize, resizeHandleSize);
      ctx.fill();
      ctx.stroke();
    });

    // Draw edge handles (smaller squares)
    const edgeHandleSize = 6 / totalScale;
    const edgeHandleRadius = edgeHandleSize / 2;
    edges.forEach(edge => {
      ctx.beginPath();
      ctx.rect(edge.x - edgeHandleRadius, edge.y - edgeHandleRadius, edgeHandleSize, edgeHandleSize);
      ctx.fill();
      ctx.stroke();
    });
  }

  const shouldShowPreviewButton =
    showPreviewButton && object.kind !== "text" && "assetId" in object;

  const renderPreviewButton = () => {
    if (!shouldShowPreviewButton) {
      return;
    }
    const boundsRect = getPreviewButtonBounds(bounds, totalScale);
    const radius = boundsRect.width / 2;
    const centerX = boundsRect.x + radius;
    const centerY = boundsRect.y + radius;

    // Draw button background
    ctx.beginPath();
    ctx.fillStyle = "rgba(15, 23, 42, 0.9)";
    ctx.strokeStyle = "#38bdf8";
    ctx.lineWidth = 1.5 / totalScale;
    ctx.arc(centerX, centerY, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Draw Eye Icon
    const iconSize = boundsRect.width * 0.6;
    const iconScale = iconSize / 24;

    ctx.save();
    ctx.translate(centerX, centerY);
    ctx.scale(iconScale, iconScale);
    ctx.translate(-12, -12);

    ctx.beginPath();
    ctx.strokeStyle = "#f8fafc";
    ctx.lineWidth = 2;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    // Eye shape
    ctx.moveTo(2, 12);
    ctx.bezierCurveTo(5, 5, 19, 5, 22, 12);
    ctx.bezierCurveTo(19, 19, 5, 19, 2, 12);
    ctx.stroke();

    // Pupil
    ctx.beginPath();
    ctx.arc(12, 12, 3, 0, Math.PI * 2);
    ctx.stroke();

    ctx.restore();
  };

  const shouldShowFocusButton =
    showFocusButton && object.kind !== "text" && "assetId" in object;

  const renderFocusButton = () => {
    if (!shouldShowFocusButton) {
      return;
    }
    const boundsRect = getFocusButtonBounds(bounds, totalScale);
    const radius = boundsRect.width / 2;
    const centerX = boundsRect.x + radius;
    const centerY = boundsRect.y + radius;

    // Draw button background
    ctx.beginPath();
    ctx.fillStyle = "rgba(15, 23, 42, 0.9)";
    ctx.strokeStyle = "#38bdf8";
    ctx.lineWidth = 1.5 / totalScale;
    ctx.arc(centerX, centerY, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Draw Focus Icon (Target/Crosshair)
    const iconSize = boundsRect.width * 0.6;
    const iconScale = iconSize / 24;

    ctx.save();
    ctx.translate(centerX, centerY);
    ctx.scale(iconScale, iconScale);
    ctx.translate(-12, -12);

    ctx.beginPath();
    ctx.strokeStyle = "#f8fafc";
    ctx.lineWidth = 2;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    // Target shape
    ctx.beginPath();
    ctx.arc(12, 12, 8, 0, Math.PI * 2);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(12, 2);
    ctx.lineTo(12, 6);
    ctx.moveTo(12, 18);
    ctx.lineTo(12, 22);
    ctx.moveTo(2, 12);
    ctx.lineTo(6, 12);
    ctx.moveTo(18, 12);
    ctx.lineTo(22, 12);
    ctx.stroke();

    // Center dot
    ctx.beginPath();
    ctx.fillStyle = "#f8fafc";
    ctx.arc(12, 12, 2, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  };

  const shouldShowTapButton =
    enableTapping && object.kind !== "text" && object.kind !== "deck" && "assetId" in object;

  const renderTapButton = () => {
    if (!shouldShowTapButton) return;
    const boundsRect = getTapButtonBounds(bounds, totalScale);
    const radius = boundsRect.width / 2;
    const centerX = boundsRect.x + radius;
    const centerY = boundsRect.y + radius;

    // Background
    ctx.beginPath();
    ctx.fillStyle = object.tapped ? "rgba(245, 158, 11, 0.9)" : "rgba(15, 23, 42, 0.9)"; // Amber if tapped
    ctx.strokeStyle = "#38bdf8";
    ctx.lineWidth = 1.5 / totalScale;
    ctx.arc(centerX, centerY, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Icon: Rotate Right
    const iconSize = boundsRect.width * 0.6;
    const iconScale = iconSize / 24;
    // Flip icon based on tapped state:
    // Untapped: Flipped (CCW/Left) - scaleX = -1
    // Tapped: Flipped Again (CW/Right) - scaleX = 1
    const flipIcon = object.tapped ? 1 : -1;

    ctx.save();
    ctx.translate(centerX, centerY);
    ctx.scale(iconScale * flipIcon, iconScale);
    ctx.strokeStyle = "#f8fafc";
    ctx.lineWidth = 2.5;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    // Centered at 0,0

    // Draw arrow path
    ctx.beginPath();
    ctx.arc(0, 0, 8, -Math.PI / 2, Math.PI, false); // 3/4 circle starting top
    ctx.stroke();

    // Arrow head
    ctx.beginPath();
    ctx.moveTo(0, -8); // Top
    ctx.lineTo(4, -4);
    ctx.moveTo(0, -8);
    ctx.lineTo(4, -12);
    ctx.stroke();

    ctx.restore();
  };

  if (object.locked) {
    // Draw lock icon if selected and locked
    const lockRadius = 8 / totalScale;
    const lockX = asset.width * (1 - asset.anchorX) - lockRadius * 1.5;
    const lockY = -asset.height * asset.anchorY + lockRadius * 1.5;

    ctx.fillStyle = "#fbbf24"; // Amber
    ctx.beginPath();
    ctx.arc(lockX, lockY, lockRadius, 0, Math.PI * 2);
    ctx.fill();

    // Simple lock symbol
    ctx.strokeStyle = "#0f172a";
    ctx.lineWidth = 2 / totalScale;
    ctx.beginPath();
    ctx.moveTo(lockX, lockY - lockRadius * 0.2);
    ctx.lineTo(lockX, lockY + lockRadius * 0.4);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(lockX, lockY - lockRadius * 0.2, lockRadius * 0.4, Math.PI, 0);
    ctx.stroke();

    renderPreviewButton();
    renderFocusButton();
    renderTapButton();
    ctx.restore();
    return; // Skip drawing handles if locked
  }

  const handleOffset = HANDLE_OFFSET / totalScale;
  const handleRadius = HANDLE_RADIUS / totalScale;
  const flipDistance = FLIP_HANDLE_DISTANCE / totalScale;
  const flipRadius = FLIP_HANDLE_RADIUS / totalScale;
  const handleY = -asset.height * asset.anchorY - handleOffset;

  // Draw rotation handle
  ctx.strokeStyle = "#38bdf8";
  ctx.lineWidth = 2 / totalScale;
  ctx.beginPath();
  ctx.moveTo(0, -asset.height * asset.anchorY);
  ctx.lineTo(0, handleY);
  ctx.stroke();
  ctx.beginPath();
  ctx.fillStyle = "#f97316";
  ctx.arc(0, handleY, handleRadius, 0, Math.PI * 2);
  ctx.fill();

  // Draw flip handle if applicable
  if (hasBackSide) {
    const flipX = flipDistance;
    ctx.beginPath();
    ctx.moveTo(0, handleY);
    ctx.lineTo(flipX, handleY);
    ctx.strokeStyle = "#94a3b8";
    ctx.lineWidth = 1.5 / totalScale;
    ctx.stroke();
    ctx.beginPath();
    ctx.fillStyle = "#0ea5e9";
    ctx.arc(flipX, handleY, flipRadius, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(15, 23, 42, 0.8)";
    ctx.stroke();
  }

  // Draw duplicate handle
  const duplicateRadius = 9 / totalScale;
  const dupX = asset.width * (1 - asset.anchorX);
  const dupY = asset.height * (1 - asset.anchorY) + duplicateRadius * 1.5;

  ctx.beginPath();
  ctx.moveTo(dupX, asset.height * (1 - asset.anchorY));
  ctx.lineTo(dupX, dupY);
  ctx.strokeStyle = "#38bdf8";
  ctx.lineWidth = 2 / totalScale;
  ctx.stroke();

  ctx.beginPath();
  ctx.fillStyle = "#22c55e"; // Green
  ctx.arc(dupX, dupY, duplicateRadius, 0, Math.PI * 2);
  ctx.fill();

  // Draw plus symbol
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 2 / totalScale;
  const plusSize = duplicateRadius * 0.5;
  ctx.beginPath();
  ctx.moveTo(dupX - plusSize, dupY);
  ctx.lineTo(dupX + plusSize, dupY);
  ctx.moveTo(dupX, dupY - plusSize);
  ctx.lineTo(dupX, dupY + plusSize);
  ctx.stroke();

  // Draw layer up/down handles (bottom-left)
  const layerSize = LAYER_HANDLE_SIZE / totalScale;
  const layerRadius = layerSize / 2;
  const layerGap = LAYER_HANDLE_SPACING / totalScale;
  const minX = -asset.width * asset.anchorX;
  const maxY = asset.height * (1 - asset.anchorY);
  const layerBaseX = minX - layerRadius - layerGap;
  const layerUpCenter = {
    x: layerBaseX,
    y: maxY - layerRadius - layerGap,
  };
  const layerDownCenter = {
    x: layerBaseX,
    y: layerUpCenter.y + layerSize + layerGap,
  };

  const drawLayerButton = (center: { x: number; y: number }, direction: "up" | "down") => {
    ctx.beginPath();
    ctx.fillStyle = "#0f172a";
    ctx.strokeStyle = "#38bdf8";
    ctx.lineWidth = 1.5 / totalScale;
    ctx.arc(center.x, center.y, layerRadius, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.strokeStyle = "#f8fafc";
    ctx.lineWidth = 2 / totalScale;
    const arrowHeight = layerRadius * 0.8;
    if (direction === "up") {
      ctx.moveTo(center.x, center.y - arrowHeight * 0.6);
      ctx.lineTo(center.x, center.y + arrowHeight * 0.3);
      ctx.moveTo(center.x - arrowHeight * 0.4, center.y - arrowHeight * 0.1);
      ctx.lineTo(center.x, center.y - arrowHeight * 0.6);
      ctx.lineTo(center.x + arrowHeight * 0.4, center.y - arrowHeight * 0.1);
    } else {
      ctx.moveTo(center.x, center.y - arrowHeight * 0.3);
      ctx.lineTo(center.x, center.y + arrowHeight * 0.6);
      ctx.moveTo(center.x - arrowHeight * 0.4, center.y + arrowHeight * 0.1);
      ctx.lineTo(center.x, center.y + arrowHeight * 0.6);
      ctx.lineTo(center.x + arrowHeight * 0.4, center.y + arrowHeight * 0.1);
    }
    ctx.stroke();
  };

  drawLayerButton(layerUpCenter, "up");
  drawLayerButton(layerDownCenter, "down");

  // Draw Deck Controls (Count and Draw Button)
  if (object.kind === "deck") {
    // Draw Card Count
    const cardCount = object.cards.length;
    const countText = `${cardCount} Card${cardCount !== 1 ? "s" : ""}`;

    const countY = asset.height * (1 - asset.anchorY) + 24 / totalScale;
    const countX = asset.width * (0.5 - asset.anchorX);

    ctx.font = `bold ${12 / totalScale}px sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const metrics = ctx.measureText(countText);
    const paddingX = 8 / totalScale;
    const paddingY = 4 / totalScale;
    const textHeight = 12 / totalScale;

    ctx.beginPath();
    ctx.fillStyle = "rgba(15, 23, 42, 0.9)";
    ctx.strokeStyle = "rgba(255, 255, 255, 0.1)";
    ctx.lineWidth = 1 / totalScale;
    ctx.roundRect(
      countX - metrics.width / 2 - paddingX,
      countY - textHeight / 2 - paddingY,
      metrics.width + paddingX * 2,
      textHeight + paddingY * 2,
      4 / totalScale
    );
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#ffffff";
    ctx.fillText(countText, countX, countY);

    // Draw Draw Card Button if cards exist
    if (object.cards.length > 0) {
      const drawButtonRadius = 12 / totalScale;
      const drawButtonX = asset.width * (1 - asset.anchorX) + drawButtonRadius + layerGap;
      const drawButtonY = -drawButtonRadius - 2 / totalScale; // Above center

      ctx.beginPath();
      ctx.fillStyle = "#8b5cf6"; // Violet
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 1.5 / totalScale;
      ctx.arc(drawButtonX, drawButtonY, drawButtonRadius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Draw card icon inside
      const cardW = drawButtonRadius * 0.8;
      const cardH = drawButtonRadius * 1.1;
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.roundRect(drawButtonX - cardW / 2, drawButtonY - cardH / 2, cardW, cardH, 2 / totalScale);
      ctx.fill();

      // Draw arrow/plus
      ctx.beginPath();
      ctx.strokeStyle = "#8b5cf6";
      ctx.lineWidth = 2 / totalScale;
      ctx.moveTo(drawButtonX - cardW * 0.2, drawButtonY);
      ctx.lineTo(drawButtonX + cardW * 0.2, drawButtonY);
      ctx.lineTo(drawButtonX, drawButtonY - cardH * 0.2);
      ctx.moveTo(drawButtonX + cardW * 0.2, drawButtonY);
      ctx.lineTo(drawButtonX, drawButtonY + cardH * 0.2);
      ctx.stroke();

      // Draw "Draw to Hand" Button (below the draw button)
      const handButtonY = drawButtonRadius + 2 / totalScale; // Below center

      ctx.beginPath();
      ctx.fillStyle = "#10b981"; // Emerald/green
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 1.5 / totalScale;
      ctx.arc(drawButtonX, handButtonY, drawButtonRadius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Draw hand icon inside (simplified open hand)
      ctx.fillStyle = "#ffffff";
      const handSize = drawButtonRadius * 0.75;
      // Palm
      ctx.beginPath();
      ctx.arc(drawButtonX, handButtonY + handSize * 0.15, handSize * 0.5, 0, Math.PI, true);
      ctx.fill();
      // Fingers (3 lines going up)
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 2 / totalScale;
      ctx.lineCap = "round";
      ctx.beginPath();
      // Left finger
      ctx.moveTo(drawButtonX - handSize * 0.3, handButtonY + handSize * 0.1);
      ctx.lineTo(drawButtonX - handSize * 0.3, handButtonY - handSize * 0.4);
      // Middle finger
      ctx.moveTo(drawButtonX, handButtonY);
      ctx.lineTo(drawButtonX, handButtonY - handSize * 0.55);
      // Right finger
      ctx.moveTo(drawButtonX + handSize * 0.3, handButtonY + handSize * 0.1);
      ctx.lineTo(drawButtonX + handSize * 0.3, handButtonY - handSize * 0.4);
      ctx.stroke();
    }
  }

  if (object.kind === "dice") {
    const rollButtonRadius = 12 / totalScale;
    const rollButtonX = asset.width * (1 - asset.anchorX) + rollButtonRadius + layerGap;
    const rollButtonY = 0;

    ctx.beginPath();
    ctx.fillStyle = "#f59e0b"; // Amber
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 1.5 / totalScale;
    ctx.arc(rollButtonX, rollButtonY, rollButtonRadius, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Draw dice icon
    const iconSize = rollButtonRadius * 1.0;
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.roundRect(rollButtonX - iconSize / 2, rollButtonY - iconSize / 2, iconSize, iconSize, 2 / totalScale);
    ctx.fill();

    ctx.fillStyle = "#f59e0b";
    const dotSize = iconSize * 0.2;
    ctx.beginPath();
    ctx.arc(rollButtonX, rollButtonY, dotSize / 2, 0, Math.PI * 2);
    ctx.fill();
  }



  renderPreviewButton();
  renderFocusButton();
  renderTapButton();
  ctx.restore();
}

function getPreviewButtonBounds(
  bounds: { minX: number; maxX: number; minY: number; maxY: number },
  totalScale: number
) {
  const size = PREVIEW_BUTTON_SIZE / totalScale;
  const offset = PREVIEW_BUTTON_OFFSET / totalScale;
  return {
    x: bounds.maxX - size,
    y: bounds.minY - size - offset,
    width: size,
    height: size,
  };
}

function getFocusButtonBounds(
  bounds: { minX: number; maxX: number; minY: number; maxY: number },
  totalScale: number
) {
  const size = FOCUS_BUTTON_SIZE / totalScale;
  const offset = FOCUS_BUTTON_OFFSET / totalScale;
  const gap = 4 / totalScale;
  // Position to the left of preview button
  // Preview button is at maxX - size
  // So focus button is at maxX - size - gap - size
  return {
    x: bounds.maxX - size * 2 - gap,
    y: bounds.minY - size - offset,
    width: size,
    height: size,
  };
}

function getTapButtonBounds(
  bounds: { minX: number; maxX: number; minY: number; maxY: number },
  totalScale: number
) {
  const size = TAP_BUTTON_SIZE / totalScale;
  const offset = TAP_BUTTON_OFFSET / totalScale;
  const gap = 4 / totalScale;
  // Position to the left of focus button
  // Focus button is at maxX - size*2 - gap
  // Tap button at maxX - size*3 - gap*2
  return {
    x: bounds.maxX - size * 3 - gap * 2,
    y: bounds.minY - size - offset,
    width: size,
    height: size,
  };
}

function hitTest(
  point: { x: number; y: number },
  queue: GameObject[],
  visualState: Map<string, VisualState>,
  assetMap: Record<string, Asset>,
  assetImages: AssetImageMap,
  zoom: number,
  selectedIds: string[],
  viewportScale: number = 1,
  enablePreviewButton = false,
  enableFocusButton = false,
  enableTapping = true
): {
  object: GameObject | null;
  mode: "move" | "rotate" | "rotate-group" | "flip" | "duplicate" | "layer-up" | "layer-down" | "preview" | "focus" | "tap" | "deck-draw" | "deck-draw-to-hand" | "dice-roll" | "align-left" | "align-right" | "align-top" | "align-bottom" | "resize-nw" | "resize-ne" | "resize-sw" | "resize-se" | "resize-n" | "resize-s" | "resize-e" | "resize-w";
} | null {
  const selectedSet = new Set(selectedIds);
  const safeZoom = Math.max(zoom, 0.0001);
  const safeVScale = Math.max(viewportScale, 0.0001);

  // Check alignment handles if multiple objects selected
  if (selectedIds.length > 1) {
    const selectedObjs = selectedIds.map(id => {
      const obj = queue.find(o => o.id === id);
      if (!obj) return null;
      const vs = visualState.get(id);
      if (!vs) return null;
      let asset: Asset | undefined;
      if (obj.kind === 'text') {
        asset = { id: 'text', name: 'Text', src: '', width: obj.width, height: obj.height, anchorX: 0.5, anchorY: 0.5 };
      } else if (obj.kind === 'rect') {
        asset = { id: 'rect', name: 'Rectangle', src: '', width: (obj as RectObject).width, height: (obj as RectObject).height, anchorX: 0.5, anchorY: 0.5 };
      } else if ('assetId' in obj) {
        asset = assetMap[obj.assetId];
      }
      if (!asset) return null;
      return { obj, vs, asset };
    }).filter((x): x is { obj: GameObject; vs: VisualState; asset: Asset } => !!x);

    if (selectedObjs.length > 1) {
      const bounds = getSelectionBounds(selectedObjs);
      const totalScale = safeZoom * safeVScale;
      const handleSize = ALIGN_HANDLE_SIZE / totalScale;
      const handleOffset = ALIGN_HANDLE_OFFSET / totalScale;
      const handleRadius = handleSize / 2;

      const centerX = (bounds.minX + bounds.maxX) / 2;
      const centerY = (bounds.minY + bounds.maxY) / 2;

      const checkHandle = (x: number, y: number, mode: "align-left" | "align-right" | "align-top" | "align-bottom") => {
        if (Math.abs(point.x - x) <= handleRadius && Math.abs(point.y - y) <= handleRadius) {
          return { object: null, mode };
        }
        return null;
      };

      let res;
      if ((res = checkHandle(centerX, bounds.minY - handleOffset, "align-top"))) return res;
      if ((res = checkHandle(centerX, bounds.maxY + handleOffset, "align-bottom"))) return res;
      if ((res = checkHandle(bounds.minX - handleOffset, centerY, "align-left"))) return res;
      if ((res = checkHandle(bounds.maxX + handleOffset, centerY, "align-right"))) return res;

      // Group Rotate Handle
      const rotateHandleOffset = (ALIGN_HANDLE_OFFSET + 30) / totalScale;
      const rotateHandleRadius = 10 / totalScale; // Slightly larger hit area
      const rotateX = centerX;
      const rotateY = bounds.minY - rotateHandleOffset;

      if (Math.hypot(point.x - rotateX, point.y - rotateY) <= rotateHandleRadius) {
        // Return a special mode for group rotation
        // We can reuse "rotate" mode but need to signal it's a group rotation
        // Actually, let's return a specific object to pivot around, or just use the first one and override pivot?
        // Best is to return a special mode "rotate-group"
        return { object: selectedObjs[0].obj, mode: "rotate-group" };
      }
    }
  }

  // First pass: Check handles for selected objects (handles have priority)
  // Iterate in reverse order (top to bottom) so topmost handles are checked first
  for (let i = queue.length - 1; i >= 0; i -= 1) {
    const object = queue[i];
    if (!selectedSet.has(object.id)) continue; // Only check handles for selected objects
    const isLocked = Boolean(object.locked);

    const vs = visualState.get(object.id);
    const currentX = vs?.x ?? object.x;
    const currentY = vs?.y ?? object.y;
    const currentRot = vs?.rotation ?? object.rotation;
    const currentScale = vs?.scale ?? object.scale;

    const hasBackSide =
      object.kind !== "text" && "assetId" in object && Boolean(assetImages[object.assetId]?.back);

    // Handle text/rect objects for hit testing
    let dims: { width: number; height: number; anchorX: number; anchorY: number } | null = null;

    if (object.kind === "text") {
      dims = { width: object.width, height: object.height, anchorX: 0.5, anchorY: 0.5 };
    } else if (object.kind === "rect") {
      dims = { width: (object as RectObject).width, height: (object as RectObject).height, anchorX: 0.5, anchorY: 0.5 };
    } else if ('assetId' in object) {
      dims = assetMap[object.assetId];
    }

    if (!dims) continue;

    const local = worldToLocal(point, currentX, currentY, currentRot, currentScale);

    const bounds = {
      minX: -dims.width * dims.anchorX,
      maxX: dims.width * (1 - dims.anchorX),
      minY: -dims.height * dims.anchorY,
      maxY: dims.height * (1 - dims.anchorY),
    };

    // Calculate constant screen-size scaling
    const totalScale = currentScale * safeZoom * safeVScale;

    if (enablePreviewButton && object.kind !== "text" && "assetId" in object) {
      const previewBounds = getPreviewButtonBounds(bounds, totalScale);
      if (
        local.x >= previewBounds.x &&
        local.x <= previewBounds.x + previewBounds.width &&
        local.y >= previewBounds.y &&
        local.y <= previewBounds.y + previewBounds.height
      ) {
        return { object, mode: "preview" };
      }
    }

    if (enableFocusButton && object.kind !== "text" && "assetId" in object) {
      const focusBounds = getFocusButtonBounds(bounds, totalScale);
      if (
        local.x >= focusBounds.x &&
        local.x <= focusBounds.x + focusBounds.width &&
        local.y >= focusBounds.y &&
        local.y <= focusBounds.y + focusBounds.height
      ) {
        return { object, mode: "focus" };
      }
    }

    if (enableTapping && object.kind !== "text" && object.kind !== "deck" && "assetId" in object) {
      const tapBounds = getTapButtonBounds(bounds, totalScale);
      if (
        local.x >= tapBounds.x &&
        local.x <= tapBounds.x + tapBounds.width &&
        local.y >= tapBounds.y &&
        local.y <= tapBounds.y + tapBounds.height
      ) {
        return { object, mode: "tap" };
      }
    }

    if (isLocked) continue;

    // Check rotate handle
    const handleOffset = HANDLE_OFFSET / totalScale;
    const handleRadius = HANDLE_RADIUS / totalScale;
    const handle = { x: 0, y: bounds.minY - handleOffset };
    const dist = Math.hypot(local.x - handle.x, local.y - handle.y);
    if (dist <= handleRadius) {
      return { object, mode: "rotate" };
    }

    // Check flip handle
    if (hasBackSide) {
      const flipDistance = FLIP_HANDLE_DISTANCE / totalScale;
      const flipRadius = FLIP_HANDLE_RADIUS / totalScale;
      const flipCenter = { x: flipDistance, y: bounds.minY - handleOffset };
      const flipDist = Math.hypot(local.x - flipCenter.x, local.y - flipCenter.y);
      if (flipDist <= flipRadius) {
        return { object, mode: "flip" };
      }
    }

    // Check duplicate handle
    const duplicateRadius = 9 / totalScale;
    const dupX = bounds.maxX;
    const dupY = bounds.maxY + duplicateRadius * 1.5;
    const dupDist = Math.hypot(local.x - dupX, local.y - dupY);
    if (dupDist <= duplicateRadius) {
      return { object, mode: "duplicate" };
    }

    // Layer handles
    const layerSize = LAYER_HANDLE_SIZE / totalScale;
    const layerRadius = layerSize / 2;
    const layerGap = LAYER_HANDLE_SPACING / totalScale;
    const layerBaseX = bounds.minX - layerRadius - layerGap;
    const layerUpCenter = {
      x: layerBaseX,
      y: bounds.maxY - layerRadius - layerGap,
    };
    const layerDownCenter = {
      x: layerBaseX,
      y: layerUpCenter.y + layerSize + layerGap,
    };
    const layerUpDist = Math.hypot(local.x - layerUpCenter.x, local.y - layerUpCenter.y);
    if (layerUpDist <= layerRadius) {
      return { object, mode: "layer-up" };
    }
    const layerDownDist = Math.hypot(local.x - layerDownCenter.x, local.y - layerDownCenter.y);
    if (layerDownDist <= layerRadius) {
      return { object, mode: "layer-down" };
    }

    // Check draw card button
    if (object.kind === "deck" && object.cards.length > 0) {
      const drawButtonRadius = 12 / totalScale;
      const drawButtonX = bounds.maxX + drawButtonRadius + layerGap;
      const drawButtonY = -drawButtonRadius - 2 / totalScale; // Above center

      const drawDist = Math.hypot(local.x - drawButtonX, local.y - drawButtonY);
      // Increase hit radius slightly to make it easier to click
      if (drawDist <= drawButtonRadius * 1.2) {
        return { object, mode: "deck-draw" };
      }

      // Check draw to hand button (below the draw button)
      const drawToHandButtonY = drawButtonRadius + 2 / totalScale; // Below center
      const drawToHandDist = Math.hypot(local.x - drawButtonX, local.y - drawToHandButtonY);
      if (drawToHandDist <= drawButtonRadius * 1.2) {
        return { object, mode: "deck-draw-to-hand" };
      }
    }

    if (object.kind === "dice") {
      const rollButtonRadius = 12 / totalScale;
      const rollButtonX = bounds.maxX + rollButtonRadius + layerGap;
      const rollButtonY = 0;
      const rollDist = Math.hypot(local.x - rollButtonX, local.y - rollButtonY);
      if (rollDist <= rollButtonRadius * 1.2) {
        return { object, mode: "dice-roll" };
      }
    }

    // Check resize handles for rect objects
    if (object.kind === "rect") {
      const resizeHandleSize = 8 / totalScale;
      const resizeHandleRadius = resizeHandleSize / 2;

      // Corner handles
      const corners: Array<{ x: number; y: number; mode: "resize-nw" | "resize-ne" | "resize-sw" | "resize-se" }> = [
        { x: bounds.minX, y: bounds.minY, mode: "resize-nw" },
        { x: bounds.maxX, y: bounds.minY, mode: "resize-ne" },
        { x: bounds.minX, y: bounds.maxY, mode: "resize-sw" },
        { x: bounds.maxX, y: bounds.maxY, mode: "resize-se" },
      ];

      for (const corner of corners) {
        const dist = Math.hypot(local.x - corner.x, local.y - corner.y);
        if (dist <= resizeHandleRadius * 1.5) {
          return { object, mode: corner.mode };
        }
      }

      // Edge handles
      const edges: Array<{ x: number; y: number; mode: "resize-n" | "resize-s" | "resize-e" | "resize-w" }> = [
        { x: (bounds.minX + bounds.maxX) / 2, y: bounds.minY, mode: "resize-n" },
        { x: (bounds.minX + bounds.maxX) / 2, y: bounds.maxY, mode: "resize-s" },
        { x: bounds.maxX, y: (bounds.minY + bounds.maxY) / 2, mode: "resize-e" },
        { x: bounds.minX, y: (bounds.minY + bounds.maxY) / 2, mode: "resize-w" },
      ];

      for (const edge of edges) {
        const dist = Math.hypot(local.x - edge.x, local.y - edge.y);
        if (dist <= resizeHandleRadius * 1.5) {
          return { object, mode: edge.mode };
        }
      }
    }
  }

  // Second pass: Check object bodies (move) and handle highlighting for deck drop
  // Iterate in reverse order (top to bottom)
  for (let i = queue.length - 1; i >= 0; i -= 1) {
    const object = queue[i];
    const vs = visualState.get(object.id);
    const currentX = vs?.x ?? object.x;
    const currentY = vs?.y ?? object.y;
    const currentRot = vs?.rotation ?? object.rotation;
    const currentScale = vs?.scale ?? object.scale;

    // Handle text/rect objects for hit testing
    let dims: { width: number; height: number; anchorX: number; anchorY: number } | null = null;

    if (object.kind === "text") {
      dims = { width: object.width, height: object.height, anchorX: 0.5, anchorY: 0.5 };
    } else if (object.kind === "rect") {
      dims = { width: (object as RectObject).width, height: (object as RectObject).height, anchorX: 0.5, anchorY: 0.5 };
    } else if ('assetId' in object) {
      dims = assetMap[object.assetId];
      // Ensure image is loaded for hit testing? Or assume logic in renderQueue handles it?
      // If it's in the queue, we can hit test it.
      const pair = assetImages[object.assetId];
      if (!pair?.front) continue;
    }

    if (!dims) continue;

    const local = worldToLocal(point, currentX, currentY, currentRot, currentScale);

    const bounds = {
      minX: -dims.width * dims.anchorX,
      maxX: dims.width * (1 - dims.anchorX),
      minY: -dims.height * dims.anchorY,
      maxY: dims.height * (1 - dims.anchorY),
    };

    if (
      local.x >= bounds.minX &&
      local.x <= bounds.maxX &&
      local.y >= bounds.minY &&
      local.y <= bounds.maxY
    ) {
      return { object, mode: "move" };
    }
  }

  return null;
}

function drawDeckHighlight(
  ctx: CanvasRenderingContext2D,
  deck: DeckObject,
  visual: VisualState,
  asset: Asset
) {
  ctx.save();
  ctx.translate(visual.x, visual.y);
  ctx.rotate(visual.rotation);
  // Apply flip scaling
  const flipScale = Math.abs(Math.cos(visual.flipRotation));
  ctx.scale(visual.scale * flipScale, visual.scale);

  ctx.strokeStyle = "#4ade80"; // Green highlight
  ctx.lineWidth = 4;
  ctx.globalAlpha = 0.6;

  ctx.strokeRect(
    -asset.width * asset.anchorX,
    -asset.height * asset.anchorY,
    asset.width,
    asset.height
  );

  ctx.restore();
}

function createMoveMembers(
  ids: string[],
  objectMap: Map<string, GameObject>,
  pointer: { x: number; y: number }
) {
  return ids
    .map((id) => {
      const obj = objectMap.get(id);
      if (!obj) return null;
      return {
        objectId: id,
        offsetX: pointer.x - obj.x,
        offsetY: pointer.y - obj.y,
      };
    })
    .filter(
      (entry): entry is { objectId: string; offsetX: number; offsetY: number } => Boolean(entry)
    );
}

function createRotateMembers(ids: string[], objectMap: Map<string, GameObject>) {
  return ids
    .map((id) => {
      const obj = objectMap.get(id);
      if (!obj) return null;
      return {
        objectId: id,
        startX: obj.x,
        startY: obj.y,
        startRotation: obj.rotation,
      };
    })
    .filter(
      (
        entry
      ): entry is {
        objectId: string;
        startX: number;
        startY: number;
        startRotation: number;
      } => Boolean(entry)
    );
}

function getSelectionPivot(
  members: Array<{ objectId: string; startX: number; startY: number }>
) {
  if (!members.length) {
    return { x: 0, y: 0 };
  }
  const sum = members.reduce(
    (acc, member) => {
      acc.x += member.startX;
      acc.y += member.startY;
      return acc;
    },
    { x: 0, y: 0 }
  );
  return { x: sum.x / members.length, y: sum.y / members.length };
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function worldToLocal(point: { x: number; y: number }, x: number, y: number, rotation: number, scale: number) {
  const dx = point.x - x;
  const dy = point.y - y;
  const cos = Math.cos(-rotation);
  const sin = Math.sin(-rotation);
  return {
    x: (dx * cos - dy * sin) / scale,
    y: (dx * sin + dy * cos) / scale,
  };
}

function findStackTarget(
  movingObject: GameObject,
  objects: GameObject[],
  assetMap: Record<string, Asset>
): GameObject | null {
  if (movingObject.kind !== "card" && movingObject.kind !== "token" && movingObject.kind !== "deck") {
    return null;
  }

  for (let i = objects.length - 1; i >= 0; i -= 1) {
    const candidate = objects[i];
    if (candidate.id === movingObject.id) continue;

    // If moving object is a token, it can only be stacked onto a deck
    if (movingObject.kind === "token" && candidate.kind !== "deck") continue;

    // If moving object is a deck, it can only be stacked onto another deck
    if (movingObject.kind === "deck" && candidate.kind !== "deck") continue;

    if (candidate.kind !== "card" && candidate.kind !== "deck") continue;
    const candidateAsset = assetMap[candidate.assetId];
    if (!candidateAsset) continue;

    // Check if the center of the moving object is inside the candidate's bounding box.
    // This is a stricter check than radius overlap to prevent accidental stacking.
    const local = worldToLocal(
      { x: movingObject.x, y: movingObject.y },
      candidate.x,
      candidate.y,
      candidate.rotation,
      candidate.scale
    );

    const minX = -candidateAsset.width * candidateAsset.anchorX;
    const maxX = candidateAsset.width * (1 - candidateAsset.anchorX);
    const minY = -candidateAsset.height * candidateAsset.anchorY;
    const maxY = candidateAsset.height * (1 - candidateAsset.anchorY);

    if (local.x >= minX && local.x <= maxX && local.y >= minY && local.y <= maxY) {
      return candidate;
    }
  }
  return null;
}

function getBoundingRadius(asset: Asset, object: GameObject) {
  const width = asset.width * object.scale;
  const height = asset.height * object.scale;
  return Math.sqrt(width * width + height * height) / 2;
}

function findGravityConnectedObjects(
  movingIds: string[],
  allObjects: GameObject[],
  assetMap: Record<string, Asset>,
  layerOrder: Map<string, number>
): string[] {
  const movingSet = new Set(movingIds);
  const gravityIds = new Set<string>();

  const objectMap = new Map(allObjects.map((o) => [o.id, o]));

  for (const movingId of movingIds) {
    const movingObj = objectMap.get(movingId);
    if (!movingObj) continue;

    let width = 0;
    let height = 0;
    let anchorX = 0.5;
    let anchorY = 0.5;

    if (movingObj.kind === "text") {
      width = movingObj.width;
      height = movingObj.height;
    } else if ("assetId" in movingObj) {
      const asset = assetMap[movingObj.assetId];
      if (!asset) continue;
      width = asset.width;
      height = asset.height;
      anchorX = asset.anchorX;
      anchorY = asset.anchorY;
    } else {
      continue;
    }

    const bounds = {
      minX: -width * anchorX,
      maxX: width * (1 - anchorX),
      minY: -height * anchorY,
      maxY: height * (1 - anchorY),
    };

    const movingLayerIndex = layerOrder.get(movingObj.layerId) ?? 0;

    for (const candidate of allObjects) {
      if (movingSet.has(candidate.id) || gravityIds.has(candidate.id)) continue;
      if (candidate.locked) continue;

      // Check Z-order: Candidate must be above Moving Object
      const candidateLayerIndex = layerOrder.get(candidate.layerId) ?? 0;
      if (candidateLayerIndex < movingLayerIndex) continue;
      if (
        candidateLayerIndex === movingLayerIndex &&
        candidate.order <= movingObj.order
      )
        continue;

      // Check Geometry: Candidate center in Moving Object bounds
      const local = worldToLocal(
        { x: candidate.x, y: candidate.y },
        movingObj.x,
        movingObj.y,
        movingObj.rotation,
        movingObj.scale
      );

      if (
        local.x >= bounds.minX &&
        local.x <= bounds.maxX &&
        local.y >= bounds.minY &&
        local.y <= bounds.maxY
      ) {
        gravityIds.add(candidate.id);
      }
    }
  }

  return Array.from(gravityIds);
}

function getSelectionBounds(
  selected: Array<{ obj: GameObject; vs: VisualState; asset: Asset }>
) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  selected.forEach(({ vs, asset }) => {
    const corners = [
      { x: -asset.width * asset.anchorX, y: -asset.height * asset.anchorY },
      { x: asset.width * (1 - asset.anchorX), y: -asset.height * asset.anchorY },
      { x: -asset.width * asset.anchorX, y: asset.height * (1 - asset.anchorY) },
      { x: asset.width * (1 - asset.anchorX), y: asset.height * (1 - asset.anchorY) },
    ];

    const cos = Math.cos(vs.rotation);
    const sin = Math.sin(vs.rotation);
    const flipScale = Math.abs(Math.cos(vs.flipRotation));

    corners.forEach((p) => {
      // Apply scale and rotation (local to world)
      // vs.x, vs.y are the center in world space
      const sx = p.x * flipScale * vs.scale;
      const sy = p.y * vs.scale;

      const wx = (sx * cos - sy * sin) + vs.x;
      const wy = (sx * sin + sy * cos) + vs.y;

      minX = Math.min(minX, wx);
      maxX = Math.max(maxX, wx);
      minY = Math.min(minY, wy);
      maxY = Math.max(maxY, wy);
    });
  });

  return { minX, maxX, minY, maxY };
}

function alignObjects(
  mode: "align-left" | "align-right" | "align-top" | "align-bottom",
  selectedIds: string[],
  allObjects: GameObject[],
  visualState: Map<string, VisualState>,
  assetMap: Record<string, Asset>
): ObjectPatch[] {
  const selectedObjs = selectedIds.map(id => {
    const obj = allObjects.find(o => o.id === id);
    if (!obj) return null;
    const vs = visualState.get(id);
    if (!vs) return null;
    let asset: Asset | undefined;
    if (obj.kind === 'text') {
      asset = { id: 'text', name: 'Text', src: '', width: obj.width, height: obj.height, anchorX: 0.5, anchorY: 0.5 };
    } else if ('assetId' in obj) {
      asset = assetMap[obj.assetId];
    }
    if (!asset) return null;
    return { obj, vs, asset };
  }).filter((x): x is { obj: GameObject; vs: VisualState; asset: Asset } => !!x);

  if (selectedObjs.length < 2) return [];

  const groupBounds = getSelectionBounds(selectedObjs);
  let targetValue = 0;
  switch (mode) {
    case "align-left": targetValue = groupBounds.minX; break;
    case "align-right": targetValue = groupBounds.maxX; break;
    case "align-top": targetValue = groupBounds.minY; break;
    case "align-bottom": targetValue = groupBounds.maxY; break;
  }

  const patches: ObjectPatch[] = [];

  selectedObjs.forEach(({ obj, asset }) => {
    if (obj.locked) return;

    // Snap rotation to nearest 90 degrees (PI/2) to ensure the edge is "horizontal/vertical"
    const currentRot = obj.rotation;
    const snappedRot = Math.round(currentRot / (Math.PI / 2)) * (Math.PI / 2);

    // Calculate bounds with the new rotation and logical properties
    // We use a "fake" visual state that represents the object at rest with the new rotation
    const fakeVs: VisualState = {
      x: obj.x,
      y: obj.y,
      rotation: snappedRot,
      scale: obj.scale,
      flipRotation: obj.side === "back" ? Math.PI : 0
    };

    const b = getSelectionBounds([{ obj, vs: fakeVs, asset }]);

    let delta = 0;
    switch (mode) {
      case "align-left": delta = targetValue - b.minX; break;
      case "align-right": delta = targetValue - b.maxX; break;
      case "align-top": delta = targetValue - b.minY; break;
      case "align-bottom": delta = targetValue - b.maxY; break;
    }

    // Apply patch if there is a significant change in position or rotation
    const rotDiff = Math.abs(snappedRot - currentRot);
    if (Math.abs(delta) > 0.01 || rotDiff > 0.001) {
      patches.push({
        id: obj.id,
        patch: {
          x: obj.x + (mode === "align-left" || mode === "align-right" ? delta : 0),
          y: obj.y + (mode === "align-top" || mode === "align-bottom" ? delta : 0),
          rotation: snappedRot
        }
      });
    }
  });

  return patches;
}

function drawSelectionGroupHandles(
  ctx: CanvasRenderingContext2D,
  bounds: { minX: number; maxX: number; minY: number; maxY: number },
  zoom: number,
  viewportScale: number
) {
  const safeZoom = Math.max(zoom, 0.0001);
  const safeVScale = Math.max(viewportScale, 0.0001);
  const totalScale = safeZoom * safeVScale;
  const handleSize = ALIGN_HANDLE_SIZE / totalScale;
  const handleOffset = ALIGN_HANDLE_OFFSET / totalScale;

  const centerX = (bounds.minX + bounds.maxX) / 2;
  const centerY = (bounds.minY + bounds.maxY) / 2;

  const drawHandle = (x: number, y: number, type: "vertical" | "horizontal") => {
    ctx.save();
    ctx.translate(x, y);

    // Draw background
    ctx.fillStyle = "#0f172a";
    ctx.strokeStyle = "#38bdf8";
    ctx.lineWidth = 1.5 / totalScale;

    ctx.beginPath();
    ctx.rect(-handleSize / 2, -handleSize / 2, handleSize, handleSize);
    ctx.fill();
    ctx.stroke();

    // Draw icon
    ctx.beginPath();
    ctx.strokeStyle = "white";
    ctx.lineWidth = 2 / totalScale;

    // Draw a line indicating the edge
    if (type === "vertical") {
      // Vertical bar
      ctx.moveTo(0, -handleSize / 3);
      ctx.lineTo(0, handleSize / 3);
    } else {
      // Horizontal bar
      ctx.moveTo(-handleSize / 3, 0);
      ctx.lineTo(handleSize / 3, 0);
    }
    ctx.stroke();

    ctx.restore();
  };

  // Top
  drawHandle(centerX, bounds.minY - handleOffset, "horizontal");
  // Bottom
  drawHandle(centerX, bounds.maxY + handleOffset, "horizontal");
  // Left
  drawHandle(bounds.minX - handleOffset, centerY, "vertical");
  // Right
  drawHandle(bounds.maxX + handleOffset, centerY, "vertical");

  // Draw Group Rotate Handle
  const rotateHandleOffset = (ALIGN_HANDLE_OFFSET + 30) / totalScale;
  const rotateHandleRadius = 6 / totalScale;
  const rotateX = centerX;
  const rotateY = bounds.minY - rotateHandleOffset;

  ctx.beginPath();
  ctx.moveTo(centerX, bounds.minY);
  ctx.lineTo(centerX, rotateY);
  ctx.strokeStyle = "#38bdf8";
  ctx.lineWidth = 1.5 / totalScale;
  ctx.stroke();

  ctx.beginPath();
  ctx.fillStyle = "#f97316";
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 1.5 / totalScale;
  ctx.arc(rotateX, rotateY, rotateHandleRadius, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Draw bounding box dashed
  ctx.save();
  ctx.strokeStyle = "rgba(56, 189, 248, 0.5)";
  ctx.lineWidth = 1 / totalScale;
  ctx.setLineDash([5 / totalScale, 5 / totalScale]);
  ctx.strokeRect(bounds.minX, bounds.minY, bounds.maxX - bounds.minX, bounds.maxY - bounds.minY);
  ctx.restore();
}

function getViewportWorldBounds(
  zoom: number,
  pan: { x: number; y: number },
  boardRotation: number,
  canvasWidth: number,
  canvasHeight: number,
  viewportScale: number
): { minX: number; maxX: number; minY: number; maxY: number } {
  const centerX = BOARD_WIDTH / 2;
  const centerY = BOARD_HEIGHT / 2;

  const screenCorners = [
    { x: 0, y: 0 },
    { x: canvasWidth, y: 0 },
    { x: canvasWidth, y: canvasHeight },
    { x: 0, y: canvasHeight }
  ];

  // Recalculate fitting offset to match mapClientToBoard logic
  const vW = Math.max(canvasWidth, 1);
  const vH = Math.max(canvasHeight, 1);
  const vScale = Math.min(vW / BOARD_WIDTH, vH / BOARD_HEIGHT);
  const offsetX = (vW - BOARD_WIDTH * vScale) / 2;
  const offsetY = (vH - BOARD_HEIGHT * vScale) / 2;

  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;

  for (const p of screenCorners) {
    const boardX = (p.x - offsetX) / vScale;
    const boardY = (p.y - offsetY) / vScale;

    const relX = boardX - (centerX + pan.x);
    const relY = boardY - (centerY + pan.y);

    const cos = Math.cos(-boardRotation);
    const sin = Math.sin(-boardRotation);
    const rotX = relX * cos - relY * sin;
    const rotY = relX * sin + relY * cos;

    const scaledX = rotX / zoom;
    const scaledY = rotY / zoom;

    const worldX = scaledX + centerX;
    const worldY = scaledY + centerY;

    minX = Math.min(minX, worldX);
    maxX = Math.max(maxX, worldX);
    minY = Math.min(minY, worldY);
    maxY = Math.max(maxY, worldY);
  }

  // Add generous padding for smooth loading/panning (approx half screen width)
  const padding = (canvasWidth / 2) / (vScale * Math.max(zoom, 0.1));

  return {
    minX: minX - padding,
    maxX: maxX + padding,
    minY: minY - padding,
    maxY: maxY + padding
  };
}

function getTransformedAABB(
  rect: { x: number, y: number, width: number, height: number },
  vs: VisualState
): { minX: number, maxX: number, minY: number, maxY: number } {
  const corners = [
    { x: rect.x, y: rect.y },
    { x: rect.x + rect.width, y: rect.y },
    { x: rect.x + rect.width, y: rect.y + rect.height },
    { x: rect.x, y: rect.y + rect.height }
  ];

  const cos = Math.cos(vs.rotation);
  const sin = Math.sin(vs.rotation);
  const flipScale = Math.abs(Math.cos(vs.flipRotation));

  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;

  for (const p of corners) {
    // Apply flip scaling to X (assuming rect dimensions already include object scale)
    const x = p.x * flipScale;
    const y = p.y;

    const rx = x * cos - y * sin;
    const ry = x * sin + y * cos;

    const wx = rx + vs.x;
    const wy = ry + vs.y;

    minX = Math.min(minX, wx);
    maxX = Math.max(maxX, wx);
    minY = Math.min(minY, wy);
    maxY = Math.max(maxY, wy);
  }

  return { minX, maxX, minY, maxY };
}

function resolveImage(
  tiered: TieredImage | undefined,
  asset: Asset,
  zoom: number,
  scale: number,
  onRequire?: (tier: "medium" | "full") => void
): HTMLImageElement | undefined {
  if (!tiered) return undefined;

  // Calculate projected size in pixels
  const maxDim = Math.max(asset.width, asset.height) * scale * zoom;

  if (maxDim > 1024) {
    if (tiered.full && tiered.full.complete && tiered.full.naturalWidth > 0) return tiered.full;
    if (onRequire && !tiered.full) onRequire("full");

    // Fallback logic
    if (tiered.medium && tiered.medium.complete && tiered.medium.naturalWidth > 0) return tiered.medium;
    return tiered.base;
  }

  if (maxDim > 300) {
    if (tiered.medium && tiered.medium.complete && tiered.medium.naturalWidth > 0) return tiered.medium;
    if (onRequire && !tiered.medium) onRequire("medium");

    if (tiered.full && tiered.full.complete && tiered.full.naturalWidth > 0) return tiered.full;
    return tiered.base;
  }

  if (tiered.low && tiered.low.complete && tiered.low.naturalWidth > 0) return tiered.low;
  return tiered.base;
}

function drawDice(
  ctx: CanvasRenderingContext2D,
  dice: DiceObject,
  visual: VisualState,
  asset: Asset,
  image: HTMLImageElement | undefined,
  forcedSideIndex?: number
) {
  ctx.save();
  ctx.translate(visual.x, visual.y);

  if (dice.isRolling) {
    const time = Date.now();
    const shakeAmount = 5 * visual.scale;
    const jitterX = (Math.sin(time * 0.5) * shakeAmount);
    const jitterY = (Math.cos(time * 0.4) * shakeAmount);
    ctx.translate(jitterX, jitterY);

    const spinSpeed = 0.02; // rad/ms
    const spin = (time % (Math.PI * 2 / spinSpeed)) * spinSpeed;
    ctx.rotate(visual.rotation + spin);
  } else {
    ctx.rotate(visual.rotation);
  }

  ctx.scale(visual.scale, visual.scale);

  const w = asset.width;
  const h = asset.height;
  const x = -w * asset.anchorX;
  const y = -h * asset.anchorY;

  let sideIndex = forcedSideIndex !== undefined ? forcedSideIndex : dice.currentSide;
  // Only calculate if not provided AND rolling
  if (forcedSideIndex === undefined && dice.isRolling) {
    const sides = asset.diceSides?.length || 6;
    sideIndex = Math.floor((Date.now() / 100) % sides);
  }

  const sides = asset.diceSides || [];
  if (sides.length > 0) {
    sideIndex = sideIndex % sides.length;
    const side = sides[sideIndex];

    // Draw image if available (could be main src or side src passed in 'image')
    const hasImage = image && image.complete && image.naturalWidth > 0;
    if (hasImage) {
      ctx.drawImage(image!, x, y, w, h);
    } else {
      // Fallback box
      ctx.fillStyle = "#ffffff";
      if (side.src) { // Intended to have image but missing
        ctx.fillRect(x, y, w, h);
        ctx.strokeStyle = "#000000";
        ctx.lineWidth = 2;
        ctx.strokeRect(x, y, w, h);
      } else {
        const r = w * 0.1;
        ctx.beginPath();
        ctx.roundRect(x, y, w, h, r);
        ctx.fill();
        ctx.strokeStyle = "#000000";
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    }

    if (side.label && !hasImage) {
      ctx.fillStyle = "#000000";
      const fontSize = Math.min(w, h) * 0.5;
      ctx.font = `bold ${fontSize}px sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(side.label, 0, 0);
    }
  } else {
    // Fallback if no sides defined
    if (image && image.complete && image.naturalWidth > 0) {
      ctx.drawImage(image, x, y, w, h);
    } else {
      ctx.fillStyle = "#cccccc";
      ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = "#000000";
      ctx.lineWidth = 2;
      ctx.strokeRect(x, y, w, h);

      ctx.fillStyle = "#000000";
      ctx.font = `bold ${Math.min(w, h) * 0.5}px sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText((sideIndex + 1).toString(), 0, 0);
    }
  }

  ctx.restore();
}

function drawBookmarkIndicator(
  ctx: CanvasRenderingContext2D,
  visual: VisualState,
  asset: Asset,
  bookmark: Bookmark,
  zoom: number,
  viewportScale: number
) {
  ctx.save();
  ctx.translate(visual.x, visual.y);
  ctx.rotate(visual.rotation);
  const flipScale = Math.abs(Math.cos(visual.flipRotation));
  ctx.scale(visual.scale * flipScale, visual.scale);

  const safeZoom = Math.max(zoom, 0.0001);
  const safeVScale = Math.max(viewportScale, 0.0001);
  const totalScale = visual.scale * safeZoom * safeVScale;

  // Position at top-left corner
  const x = -asset.width * asset.anchorX;
  const y = -asset.height * asset.anchorY;

  // Adapt size to object, but keep a minimum readability
  // Base size 24px on screen
  let screenPixelSize = 24;

  // If object is small on screen, scale down bookmark slightly, but not too much
  const objScreenW = asset.width * totalScale;
  const objScreenH = asset.height * totalScale;
  const minObjDim = Math.min(objScreenW, objScreenH);

  if (minObjDim < 48) {
    screenPixelSize = Math.max(12, minObjDim * 0.5);
  }

  const size = screenPixelSize / totalScale;

  // Render slightly outside/overlapping the top-left corner
  ctx.translate(x - size * 0.25, y - size * 0.25);

  // Draw background with transparency
  ctx.globalAlpha = 0.8;
  ctx.fillStyle = "#fbbf24"; // Amber-400
  ctx.beginPath();
  // Bookmark shape
  ctx.moveTo(0, 0);
  ctx.lineTo(size, 0);
  ctx.lineTo(size, size * 1.5);
  ctx.lineTo(size / 2, size);
  ctx.lineTo(0, size * 1.5);
  ctx.closePath();
  ctx.fill();

  // Stroke
  ctx.globalAlpha = 0.9;
  ctx.strokeStyle = "#fff";
  ctx.lineWidth = 2 / totalScale;
  ctx.stroke();

  // Draw hotkey if exists
  if (bookmark.hotkey) {
    ctx.globalAlpha = 1.0;
    ctx.fillStyle = "#000";
    ctx.font = `bold ${Math.max(10, screenPixelSize * 0.6) / totalScale}px sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.fillText(bookmark.hotkey, size / 2, 2 / totalScale);
  }

  ctx.restore();
}

export default CanvasSurface;
