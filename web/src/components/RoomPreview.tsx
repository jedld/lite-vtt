import { useEffect, useRef, useState } from "react";
import type { Asset, GameObject } from "../types";

type RoomPreviewProps = {
  roomId: number;
  size?: number;
};

const BOARD_WIDTH = 1100;
const BOARD_HEIGHT = 700;
const PADDING = 200;

type BoardState = {
  objects: GameObject[];
};

const RoomPreview: React.FC<RoomPreviewProps> = ({ roomId, size = 120 }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [objects, setObjects] = useState<GameObject[]>([]);
  const [assetMap, setAssetMap] = useState<Record<string, Asset>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  // Fetch room board state
  useEffect(() => {
    const fetchData = async () => {
      setLoading(true);
      setError(false);
      try {
        // Fetch board state for this room
        const stateRes = await fetch(`/api/board-state?roomId=${roomId}`, {
          credentials: "include",
        });
        if (stateRes.ok) {
          const data: BoardState = await stateRes.json();
          setObjects(data.objects || []);
        } else {
          setObjects([]);
        }

        // Fetch asset manifest for rendering
        const manifestRes = await fetch("/api/manifest", {
          credentials: "include",
        });
        if (manifestRes.ok) {
          const assets: Asset[] = await manifestRes.json();
          const map: Record<string, Asset> = {};
          assets.forEach((a) => (map[a.id] = a));
          setAssetMap(map);
        }
      } catch (err) {
        console.error("Failed to fetch room preview:", err);
        setError(true);
      } finally {
        setLoading(false);
      }
    };

    fetchData();
  }, [roomId]);

  // Calculate world bounds
  const worldBounds = (() => {
    let minX = 0;
    let maxX = BOARD_WIDTH;
    let minY = 0;
    let maxY = BOARD_HEIGHT;

    objects.forEach((obj) => {
      let w = 100;
      let h = 100;
      if (obj.kind === "text") {
        w = (obj as any).width || 100;
        h = (obj as any).height || 50;
      } else if ("assetId" in obj) {
        const asset = assetMap[(obj as any).assetId];
        if (asset) {
          w = asset.width * obj.scale;
          h = asset.height * obj.scale;
        }
      }

      minX = Math.min(minX, obj.x - w);
      maxX = Math.max(maxX, obj.x + w);
      minY = Math.min(minY, obj.y - h);
      maxY = Math.max(maxY, obj.y + h);
    });

    return {
      minX: minX - PADDING,
      maxX: maxX + PADDING,
      minY: minY - PADDING,
      maxY: maxY + PADDING,
      width: maxX - minX + PADDING * 2,
      height: maxY - minY + PADDING * 2,
    };
  })();

  // Render preview
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || loading) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    // Calculate scale to fit world into preview
    const scaleX = size / worldBounds.width;
    const scaleY = size / worldBounds.height;
    const scale = Math.min(scaleX, scaleY);

    // Center the content
    const renderWidth = worldBounds.width * scale;
    const renderHeight = worldBounds.height * scale;
    const offsetX = (size - renderWidth) / 2;
    const offsetY = (size - renderHeight) / 2;

    // Clear
    ctx.clearRect(0, 0, size, size);

    // Background
    ctx.fillStyle = "rgba(15, 23, 42, 0.8)";
    ctx.fillRect(0, 0, size, size);

    ctx.save();

    ctx.translate(offsetX, offsetY);
    ctx.scale(scale, scale);
    ctx.translate(-worldBounds.minX, -worldBounds.minY);

    // Draw Board Outline
    ctx.strokeStyle = "rgba(148, 163, 184, 0.3)";
    ctx.lineWidth = 2 / scale;
    ctx.strokeRect(0, 0, BOARD_WIDTH, BOARD_HEIGHT);

    // Draw grid hint
    ctx.strokeStyle = "rgba(148, 163, 184, 0.1)";
    ctx.lineWidth = 1 / scale;
    const gridSize = 100;
    for (let x = 0; x <= BOARD_WIDTH; x += gridSize) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, BOARD_HEIGHT);
      ctx.stroke();
    }
    for (let y = 0; y <= BOARD_HEIGHT; y += gridSize) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(BOARD_WIDTH, y);
      ctx.stroke();
    }

    // Draw Objects
    objects.forEach((obj) => {
      // Skip objects in hand
      if (obj.inHand) return;

      ctx.save();
      ctx.translate(obj.x, obj.y);
      ctx.rotate(obj.rotation);

      let w = 50;
      let h = 50;
      let ax = 0.5;
      let ay = 0.5;

      if (obj.kind === "text") {
        w = (obj as any).width || 100;
        h = (obj as any).height || 50;
      } else if ("assetId" in obj) {
        const asset = assetMap[(obj as any).assetId];
        if (asset) {
          w = asset.width * obj.scale;
          h = asset.height * obj.scale;
          ax = asset.anchorX;
          ay = asset.anchorY;
        }
      }

      ctx.beginPath();
      ctx.rect(-w * ax, -h * ay, w, h);

      // Color by type
      switch (obj.kind) {
        case "deck":
          ctx.fillStyle = "rgba(167, 139, 250, 0.8)"; // Purple for decks
          break;
        case "card":
          ctx.fillStyle = "rgba(251, 191, 36, 0.7)"; // Yellow for cards
          break;
        case "token":
          ctx.fillStyle = "rgba(74, 222, 128, 0.7)"; // Green for tokens
          break;
        case "text":
          ctx.fillStyle = "rgba(148, 163, 184, 0.6)"; // Gray for text
          break;
        case "dice":
          ctx.fillStyle = "rgba(248, 113, 113, 0.7)"; // Red for dice
          break;
        default:
          ctx.fillStyle = "rgba(255, 255, 255, 0.6)";
      }
      ctx.fill();
      ctx.restore();
    });

    ctx.restore();

    // Draw object count badge
    if (objects.length > 0) {
      const count = objects.filter(o => !o.inHand).length;
      if (count > 0) {
        ctx.fillStyle = "rgba(56, 189, 248, 0.9)";
        ctx.beginPath();
        ctx.arc(size - 12, 12, 10, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#0f172a";
        ctx.font = "bold 10px sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(count > 99 ? "99+" : String(count), size - 12, 12);
      }
    }
  }, [objects, assetMap, loading, size, worldBounds]);

  if (loading) {
    return (
      <div
        className="room-preview-loading"
        style={{ width: size, height: size }}
      >
        <div className="room-preview-spinner" />
      </div>
    );
  }

  if (error) {
    return (
      <div
        className="room-preview-error"
        style={{ width: size, height: size }}
      >
        <span>!</span>
      </div>
    );
  }

  return (
    <canvas
      ref={canvasRef}
      width={size}
      height={size}
      className="room-preview-canvas"
      title={`${objects.filter(o => !o.inHand).length} objects on board`}
    />
  );
};

export default RoomPreview;
