import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
  type WheelEvent as ReactWheelEvent,
} from "react";
import type { Asset, GameObject, Layer, PointerState } from "../types";

type AssetImageMap = Record<string, { front: HTMLImageElement; back?: HTMLImageElement }>;

type Props = {
  assetMap: Record<string, Asset>;
  assetImages: AssetImageMap;
  objects: GameObject[];
  layers: Layer[];
  selectedId: string | null;
  zoom: number;
  minZoom: number;
  maxZoom: number;
  onSelect: (id: string | null) => void;
  onUpdateObject: (id: string, patch: Partial<GameObject>) => void;
  onZoomChange?: (value: number) => void;
};

const CANVAS_WIDTH = 1100;
const CANVAS_HEIGHT = 700;
const GRID_SIZE = 50;

const CanvasSurface = ({
  assetMap,
  assetImages,
  objects,
  layers,
  selectedId,
  zoom,
  minZoom,
  maxZoom,
  onSelect,
  onUpdateObject,
  onZoomChange,
}: Props) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pointerRef = useRef<PointerState | null>(null);
  const [isPointerCaptured, setPointerCaptured] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.width = CANVAS_WIDTH;
    canvas.height = CANVAS_HEIGHT;
  }, []);

  const layerOrder = useMemo(() => {
    const order = new Map<string, number>();
    layers.forEach((layer) => order.set(layer.id, layer.order));
    return order;
  }, [layers]);

  const visibleLayers = useMemo(() => new Set(layers.filter((l) => l.visible).map((l) => l.id)), [layers]);

  const renderQueue = useMemo(() => {
    return objects
      .filter((obj) => visibleLayers.has(obj.layerId) && assetImages[obj.assetId]?.front)
      .sort((a, b) => {
        const layerDelta = (layerOrder.get(a.layerId) ?? 0) - (layerOrder.get(b.layerId) ?? 0);
        if (layerDelta !== 0) return layerDelta;
        return a.order - b.order;
      });
  }, [objects, visibleLayers, assetImages, layerOrder]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    ctx.save();
    applyZoomTransform(ctx, zoom);
    drawGrid(ctx);
    renderQueue.forEach((obj: GameObject) => {
      const pair = assetImages[obj.assetId];
      if (!pair) return;
      const img = obj.side === "back" && pair.back ? pair.back : pair.front;
      if (!img) return;
      const asset = assetMap[obj.assetId];
      if (!asset) return;
      drawObject(ctx, obj, asset, img, selectedId === obj.id);
    });
    ctx.restore();
  }, [renderQueue, assetImages, assetMap, selectedId, zoom]);

  const getPointerPosition = (evt: PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const centerX = CANVAS_WIDTH / 2;
    const centerY = CANVAS_HEIGHT / 2;
    const canvasX = ((evt.clientX - rect.left) / rect.width) * canvas.width;
    const canvasY = ((evt.clientY - rect.top) / rect.height) * canvas.height;
    return {
      x: (canvasX - centerX) / zoom + centerX,
      y: (canvasY - centerY) / zoom + centerY,
    };
  };

  const handlePointerDown = (evt: PointerEvent<HTMLCanvasElement>) => {
    const pos = getPointerPosition(evt);
    const hit = hitTest(pos, renderQueue, assetMap, assetImages);
    if (hit) {
      onSelect(hit.object.id);
      if (hit.mode === "rotate") {
        pointerRef.current = {
          type: "rotate",
          objectId: hit.object.id,
          pivotX: hit.object.x,
          pivotY: hit.object.y,
          startAngle: Math.atan2(pos.y - hit.object.y, pos.x - hit.object.x) - hit.object.rotation,
        };
      } else {
        pointerRef.current = {
          type: "move",
          objectId: hit.object.id,
          offsetX: pos.x - hit.object.x,
          offsetY: pos.y - hit.object.y,
        };
      }
      setPointerCaptured(true);
      evt.currentTarget.setPointerCapture(evt.pointerId);
    } else {
      onSelect(null);
    }
  };

  const handlePointerMove = (evt: PointerEvent<HTMLCanvasElement>) => {
    const state = pointerRef.current;
    if (!state) return;
    const pos = getPointerPosition(evt);
    if (state.type === "move" && state.offsetX !== undefined && state.offsetY !== undefined) {
      onUpdateObject(state.objectId, {
        x: pos.x - state.offsetX,
        y: pos.y - state.offsetY,
      });
    }
    if (state.type === "rotate" && state.pivotX !== undefined && state.pivotY !== undefined && state.startAngle !== undefined) {
      const angle = Math.atan2(pos.y - state.pivotY, pos.x - state.pivotX) - state.startAngle;
      onUpdateObject(state.objectId, { rotation: angle });
    }
  };

  const handlePointerUp = (evt: PointerEvent<HTMLCanvasElement>) => {
    if (isPointerCaptured) {
      evt.currentTarget.releasePointerCapture(evt.pointerId);
      setPointerCaptured(false);
    }
    pointerRef.current = null;
  };

  const handlePointerLeave = (evt: PointerEvent<HTMLCanvasElement>) => {
    if (!pointerRef.current) return;
    if (isPointerCaptured) {
      evt.currentTarget.releasePointerCapture(evt.pointerId);
      setPointerCaptured(false);
    }
    pointerRef.current = null;
  };

  const handleWheel = (evt: ReactWheelEvent<HTMLCanvasElement>) => {
    if (!onZoomChange) return;
    evt.preventDefault();
    const delta = evt.deltaY > 0 ? -0.1 : 0.1;
    const next = clamp(zoom + delta, minZoom, maxZoom);
    onZoomChange(next);
  };

  return (
    <canvas
      ref={canvasRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerLeave={handlePointerLeave}
      onWheel={handleWheel}
    />
  );
};

function applyZoomTransform(ctx: CanvasRenderingContext2D, zoom: number) {
  const centerX = CANVAS_WIDTH / 2;
  const centerY = CANVAS_HEIGHT / 2;
  ctx.translate(centerX, centerY);
  ctx.scale(zoom, zoom);
  ctx.translate(-centerX, -centerY);
}

function drawGrid(ctx: CanvasRenderingContext2D) {
  ctx.save();
  ctx.strokeStyle = "rgba(148, 163, 184, 0.15)";
  ctx.lineWidth = 1;
  for (let x = 0; x <= CANVAS_WIDTH; x += GRID_SIZE) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, CANVAS_HEIGHT);
    ctx.stroke();
  }
  for (let y = 0; y <= CANVAS_HEIGHT; y += GRID_SIZE) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(CANVAS_WIDTH, y);
    ctx.stroke();
  }
  ctx.restore();
}

function drawObject(
  ctx: CanvasRenderingContext2D,
  object: GameObject,
  asset: Asset,
  image: HTMLImageElement,
  isSelected: boolean
) {
  ctx.save();
  ctx.translate(object.x, object.y);
  ctx.rotate(object.rotation);
  ctx.scale(object.scale, object.scale);
  ctx.drawImage(
    image,
    -asset.width * asset.anchorX,
    -asset.height * asset.anchorY,
    asset.width,
    asset.height
  );

  if (isSelected) {
    ctx.strokeStyle = "#38bdf8";
    ctx.lineWidth = 2 / object.scale;
    ctx.strokeRect(
      -asset.width * asset.anchorX,
      -asset.height * asset.anchorY,
      asset.width,
      asset.height
    );
    const handleY = -asset.height * asset.anchorY - 40;
    ctx.beginPath();
    ctx.moveTo(0, -asset.height * asset.anchorY);
    ctx.lineTo(0, handleY);
    ctx.stroke();
    ctx.beginPath();
    ctx.fillStyle = "#f97316";
    ctx.arc(0, handleY, 10, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function hitTest(
  point: { x: number; y: number },
  queue: GameObject[],
  assetMap: Record<string, Asset>,
  assetImages: AssetImageMap
): { object: GameObject; mode: "move" | "rotate" } | null {
  for (let i = queue.length - 1; i >= 0; i -= 1) {
    const object = queue[i];
    const asset = assetMap[object.assetId];
    if (!asset || !assetImages[asset.id]?.front) continue;
    const local = worldToLocal(point, object);
    const bounds = {
      minX: -asset.width * asset.anchorX,
      maxX: asset.width * (1 - asset.anchorX),
      minY: -asset.height * asset.anchorY,
      maxY: asset.height * (1 - asset.anchorY),
    };
    if (
      local.x >= bounds.minX &&
      local.x <= bounds.maxX &&
      local.y >= bounds.minY &&
      local.y <= bounds.maxY
    ) {
      return { object, mode: "move" };
    }
    const handle = { x: 0, y: bounds.minY - 40 };
    const dist = Math.hypot(local.x - handle.x, local.y - handle.y);
    if (dist <= 14) {
      return { object, mode: "rotate" };
    }
  }
  return null;
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function worldToLocal(point: { x: number; y: number }, object: GameObject) {
  const dx = point.x - object.x;
  const dy = point.y - object.y;
  const cos = Math.cos(-object.rotation);
  const sin = Math.sin(-object.rotation);
  return {
    x: (dx * cos - dy * sin) / object.scale,
    y: (dx * sin + dy * cos) / object.scale,
  };
}

export default CanvasSurface;
