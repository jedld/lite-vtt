import React, { useEffect, useRef, useState } from "react";
import { RotateCw, Move } from "lucide-react";
import { Asset, GameObject, ViewUtils } from "../types";

type MinimapProps = {
  objects: GameObject[];
  assetMap: Record<string, Asset>;
  viewUtilsRef: React.MutableRefObject<ViewUtils | null>;
  onNavigate: (x: number, y: number) => void;
  pan: { x: number; y: number };
  zoom: number;
  boardRotation: number;
};

const MINIMAP_SIZE = 150;
const PADDING = 500; // Padding around objects to include in minimap view
const BOARD_WIDTH = 1100;
const BOARD_HEIGHT = 700;

type Corner = "top-right" | "bottom-right" | "bottom-left" | "top-left";

const Minimap: React.FC<MinimapProps> = ({
  objects,
  assetMap,
  viewUtilsRef,
  onNavigate,
  pan,
  zoom,
  boardRotation,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [rotateMinimap, setRotateMinimap] = useState(false); // false = bounding box rotates, true = minimap rotates
  const [corner, setCorner] = useState<Corner>("top-right");
  const [viewportBounds, setViewportBounds] = useState<{
    x: number;
    y: number;
    width: number;
    height: number;
    corners?: { x: number; y: number }[];
  } | null>(null);

  const getPositionStyle = (c: Corner): React.CSSProperties => {
    switch (c) {
      case "top-right":
        return { top: 80, right: 20 }; // Below screenshot button
      case "bottom-right":
        return { bottom: 140, right: 20 }; // Above zoom controls
      case "bottom-left":
        return { bottom: 20, left: 20 };
      case "top-left":
        return { top: 80, left: 20 }; // Below user header
    }
  };

  const cycleCorner = () => {
    const corners: Corner[] = ["top-right", "bottom-right", "bottom-left", "top-left"];
    const currentIndex = corners.indexOf(corner);
    setCorner(corners[(currentIndex + 1) % corners.length]);
  };


  // Update viewport bounds when pan/zoom/rotation changes
  useEffect(() => {
    if (viewUtilsRef.current) {
      setViewportBounds(viewUtilsRef.current.getViewportBounds());
    }
  }, [pan, zoom, boardRotation, viewUtilsRef]);

  // Calculate world bounds
  const worldBounds = React.useMemo(() => {
    let minX = 0;
    let maxX = BOARD_WIDTH;
    let minY = 0;
    let maxY = BOARD_HEIGHT;

    const centerX = BOARD_WIDTH / 2;
    const centerY = BOARD_HEIGHT / 2;
    const cos = Math.cos(boardRotation);
    const sin = Math.sin(boardRotation);

    const rotatePoint = (x: number, y: number) => {
      const dx = x - centerX;
      const dy = y - centerY;
      return {
        x: dx * cos - dy * sin + centerX,
        y: dx * sin + dy * cos + centerY
      };
    };

    if (rotateMinimap) {
      // Start with rotated board corners
      const corners = [
        { x: 0, y: 0 },
        { x: BOARD_WIDTH, y: 0 },
        { x: BOARD_WIDTH, y: BOARD_HEIGHT },
        { x: 0, y: BOARD_HEIGHT }
      ];
      const rotatedCorners = corners.map(p => rotatePoint(p.x, p.y));
      minX = Math.min(...rotatedCorners.map(p => p.x));
      maxX = Math.max(...rotatedCorners.map(p => p.x));
      minY = Math.min(...rotatedCorners.map(p => p.y));
      maxY = Math.max(...rotatedCorners.map(p => p.y));
    }

    objects.forEach((obj) => {
      let w = 100;
      let h = 100;
      if (obj.kind === "text") {
        w = obj.width;
        h = obj.height;
      } else if ("assetId" in obj) {
        const asset = assetMap[obj.assetId];
        if (asset) {
          w = asset.width * obj.scale;
          h = asset.height * obj.scale;
        }
      }

      const ox = obj.x;
      const oy = obj.y;

      if (rotateMinimap) {
        // Rotate object bbox corners
        const corners = [
          { x: ox - w, y: oy - h },
          { x: ox + w, y: oy - h },
          { x: ox + w, y: oy + h },
          { x: ox - w, y: oy + h }
        ];
        corners.forEach(p => {
          const rp = rotatePoint(p.x, p.y);
          minX = Math.min(minX, rp.x);
          maxX = Math.max(maxX, rp.x);
          minY = Math.min(minY, rp.y);
          maxY = Math.max(maxY, rp.y);
        });
      } else {
        // Simple bbox approximation (ignoring rotation for bounds expansion)
        minX = Math.min(minX, ox - w);
        maxX = Math.max(maxX, ox + w);
        minY = Math.min(minY, oy - h);
        maxY = Math.max(maxY, oy + h);
      }
    });

    return {
      minX: minX - PADDING,
      maxX: maxX + PADDING,
      minY: minY - PADDING,
      maxY: maxY + PADDING,
      width: maxX - minX + PADDING * 2,
      height: maxY - minY + PADDING * 2,
    };
  }, [objects, assetMap, rotateMinimap, boardRotation]);

  // Render Minimap
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    // Calculate scale to fit world into minimap
    const scaleX = MINIMAP_SIZE / worldBounds.width;
    const scaleY = MINIMAP_SIZE / worldBounds.height;
    const scale = Math.min(scaleX, scaleY);

    // Center the content in the minimap
    const renderWidth = worldBounds.width * scale;
    const renderHeight = worldBounds.height * scale;
    const offsetX = (MINIMAP_SIZE - renderWidth) / 2;
    const offsetY = (MINIMAP_SIZE - renderHeight) / 2;

    // Clear
    ctx.clearRect(0, 0, MINIMAP_SIZE, MINIMAP_SIZE);
    
    // Background
    ctx.fillStyle = "rgba(15, 23, 42, 0.6)";
    ctx.fillRect(0, 0, MINIMAP_SIZE, MINIMAP_SIZE);
    
    ctx.save();
    
    ctx.translate(offsetX, offsetY);
    ctx.scale(scale, scale);
    ctx.translate(-worldBounds.minX, -worldBounds.minY);
    
    // If minimap rotates mode, rotate the entire coordinate system around the board center
    // This makes the board appear rotated while the viewport stays axis-aligned
    if (rotateMinimap) {
      const centerX = BOARD_WIDTH / 2;
      const centerY = BOARD_HEIGHT / 2;
      // Rotate around the board center
      ctx.translate(centerX, centerY);
      ctx.rotate(boardRotation);
      ctx.translate(-centerX, -centerY);
    }

    // Draw Board Outline
    ctx.strokeStyle = "rgba(148, 163, 184, 0.2)";
    ctx.lineWidth = 2 / scale;
    ctx.strokeRect(0, 0, BOARD_WIDTH, BOARD_HEIGHT);

    // Draw Objects
    objects.forEach((obj) => {
      ctx.save();
      ctx.translate(obj.x, obj.y);
      ctx.rotate(obj.rotation);

      let w = 50;
      let h = 50;
      let ax = 0.5;
      let ay = 0.5;

      if (obj.kind === "text") {
        w = obj.width;
        h = obj.height;
      } else if ("assetId" in obj) {
        const asset = assetMap[obj.assetId];
        if (asset) {
          w = asset.width * obj.scale;
          h = asset.height * obj.scale;
          ax = asset.anchorX;
          ay = asset.anchorY;
        }
      }

      ctx.beginPath();
      if (obj.kind === "token") {
        // Circle for tokens usually? Or just rect
        // Use Rect for simplicity and performance
        ctx.rect(-w * ax, -h * ay, w, h);
      } else {
        ctx.rect(-w * ax, -h * ay, w, h);
      }

      ctx.fillStyle = obj.kind === "deck" ? "rgba(167, 139, 250, 0.8)" : "rgba(255, 255, 255, 0.6)";
      ctx.fill();
      ctx.restore();
    });

    // Draw Viewport Rectangle
    if (viewportBounds) {
      ctx.strokeStyle = "#38bdf8"; // Sky blue
      ctx.lineWidth = 2 / scale;
      
      if (rotateMinimap) {
        // In minimap rotates mode: the viewport rectangle should remain axis-aligned
        // (horizontal) since it represents the user's screen. We need to draw it
        // in the rotated coordinate system such that it appears axis-aligned.
        
        // The viewport corners are in world coordinates. To find the center of the
        // viewport in world coords, we average the corners.
        if (viewportBounds.corners && viewportBounds.corners.length === 4) {
          const [p1, p2, p3, p4] = viewportBounds.corners;
          
          // Calculate the center of the viewport in world coordinates
          const centerX = (p1.x + p2.x + p3.x + p4.x) / 4;
          const centerY = (p1.y + p2.y + p3.y + p4.y) / 4;
          
          // The viewport dimensions in world space (accounting for zoom)
          // We can get this from the distance between corners
          // p1=TL, p2=TR, p3=BR, p4=BL when rotation is 0
          // The actual width/height of the viewport in world units
          const viewportWidth = Math.hypot(p2.x - p1.x, p2.y - p1.y);
          const viewportHeight = Math.hypot(p4.x - p1.x, p4.y - p1.y);
          
          // We want to draw the viewport rectangle at its world position (centerX, centerY)
          // but unrotated (axis-aligned with the screen).
          // Since the context is currently rotated by boardRotation, we need to:
          // 1. Translate to the viewport center
          // 2. Rotate by -boardRotation to align axes with the screen
          // 3. Draw the rectangle
          
          ctx.save();
          ctx.translate(centerX, centerY);
          ctx.rotate(-boardRotation);
          ctx.strokeRect(
            -viewportWidth / 2,
            -viewportHeight / 2,
            viewportWidth,
            viewportHeight
          );
          
          // Draw direction arrow pointing to viewport's top
          const arrowSize = Math.min(viewportWidth, viewportHeight) * 0.15;
          const arrowY = -viewportHeight / 2 + arrowSize * 1.5;
          
          ctx.fillStyle = "#38bdf8";
          ctx.beginPath();
          ctx.moveTo(0, arrowY - arrowSize); // Arrow tip (pointing up)
          ctx.lineTo(-arrowSize * 0.6, arrowY + arrowSize * 0.3);
          ctx.lineTo(arrowSize * 0.6, arrowY + arrowSize * 0.3);
          ctx.closePath();
          ctx.fill();
          
          ctx.restore();
        } else {
          // Fallback to bounding box
          ctx.strokeRect(
            viewportBounds.x,
            viewportBounds.y,
            viewportBounds.width,
            viewportBounds.height
          );
        }
      } else {
        // In bounding box rotates mode: use rotated corners
        if (viewportBounds.corners && viewportBounds.corners.length === 4) {
          const [p1, p2, p3, p4] = viewportBounds.corners;
          ctx.beginPath();
          ctx.moveTo(p1.x, p1.y);
          ctx.lineTo(p2.x, p2.y);
          ctx.lineTo(p3.x, p3.y);
          ctx.lineTo(p4.x, p4.y);
          ctx.closePath();
          ctx.stroke();
          
          // Draw direction arrow pointing to viewport's top (between p1 and p2)
          // p1 = top-left, p2 = top-right in screen space
          const topCenterX = (p1.x + p2.x) / 2;
          const topCenterY = (p1.y + p2.y) / 2;
          const centerX = (p1.x + p2.x + p3.x + p4.x) / 4;
          const centerY = (p1.y + p2.y + p3.y + p4.y) / 4;
          
          // Direction from center to top edge center
          const dirX = topCenterX - centerX;
          const dirY = topCenterY - centerY;
          const dirLen = Math.hypot(dirX, dirY);
          
          if (dirLen > 0) {
            const normX = dirX / dirLen;
            const normY = dirY / dirLen;
            
            // Arrow size based on viewport size
            const viewportWidth = Math.hypot(p2.x - p1.x, p2.y - p1.y);
            const viewportHeight = Math.hypot(p4.x - p1.x, p4.y - p1.y);
            const arrowSize = Math.min(viewportWidth, viewportHeight) * 0.15;
            
            // Position arrow near the top edge, inside the viewport
            const arrowTipX = topCenterX - normX * arrowSize * 0.5;
            const arrowTipY = topCenterY - normY * arrowSize * 0.5;
            
            // Perpendicular direction for arrow wings
            const perpX = -normY;
            const perpY = normX;
            
            ctx.fillStyle = "#38bdf8";
            ctx.beginPath();
            ctx.moveTo(arrowTipX, arrowTipY); // Arrow tip
            ctx.lineTo(
              arrowTipX - normX * arrowSize * 1.3 + perpX * arrowSize * 0.6,
              arrowTipY - normY * arrowSize * 1.3 + perpY * arrowSize * 0.6
            );
            ctx.lineTo(
              arrowTipX - normX * arrowSize * 1.3 - perpX * arrowSize * 0.6,
              arrowTipY - normY * arrowSize * 1.3 - perpY * arrowSize * 0.6
            );
            ctx.closePath();
            ctx.fill();
          }
        } else {
          ctx.strokeRect(
            viewportBounds.x,
            viewportBounds.y,
            viewportBounds.width,
            viewportBounds.height
          );
        }
      }
    }

    ctx.restore();
  }, [objects, assetMap, viewportBounds, worldBounds, rotateMinimap, boardRotation, pan, zoom]);

  const handleClick = (e: React.MouseEvent) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const clientX = e.clientX - rect.left;
    const clientY = e.clientY - rect.top;

    // Inverse transform to get world coordinates
    const scaleX = MINIMAP_SIZE / worldBounds.width;
    const scaleY = MINIMAP_SIZE / worldBounds.height;
    const scale = Math.min(scaleX, scaleY);

    const renderWidth = worldBounds.width * scale;
    const renderHeight = worldBounds.height * scale;
    const offsetX = (MINIMAP_SIZE - renderWidth) / 2;
    const offsetY = (MINIMAP_SIZE - renderHeight) / 2;

    // Convert click to world coordinates (in rotated minimap space if applicable)
    let worldX = (clientX - offsetX) / scale + worldBounds.minX;
    let worldY = (clientY - offsetY) / scale + worldBounds.minY;

    // If minimap rotates, the click is in rotated space, so apply inverse rotation (CCW)
    // to get back to unrotated world coordinates
    if (rotateMinimap) {
      const boardCenterX = BOARD_WIDTH / 2;
      const boardCenterY = BOARD_HEIGHT / 2;
      
      // Apply inverse rotation (CCW)
      const dx = worldX - boardCenterX;
      const dy = worldY - boardCenterY;
      const cos = Math.cos(boardRotation);
      const sin = Math.sin(boardRotation);
      // CCW rotation: x' = x cos + y sin, y' = -x sin + y cos
      worldX = dx * cos + dy * sin + boardCenterX;
      worldY = -dx * sin + dy * cos + boardCenterY;
    }

    onNavigate(worldX, worldY);
  };

  return (
    <div className="minimap-container" style={{ position: 'absolute', zIndex: 100, ...getPositionStyle(corner) }}>
      <div style={{ position: 'relative' }}>
        <canvas
          ref={canvasRef}
          width={MINIMAP_SIZE}
          height={MINIMAP_SIZE}
          onClick={handleClick}
          style={{ 
              borderRadius: 8, 
              cursor: 'crosshair',
              border: '1px solid rgba(148, 163, 184, 0.2)',
              backgroundColor: '#0f172a',
              display: 'block'
          }}
        />
        <div style={{
          position: 'absolute',
          top: 4,
          left: 4,
          display: 'flex',
          gap: 4
        }}>
          <button
            onClick={(e) => {
              e.stopPropagation();
              setRotateMinimap(!rotateMinimap);
            }}
            title={rotateMinimap ? "Bounding box rotates mode" : "Minimap rotates mode"}
            style={{
              width: 24,
              height: 24,
              padding: 0,
              backgroundColor: rotateMinimap ? 'rgba(56, 189, 248, 0.2)' : 'rgba(148, 163, 184, 0.2)',
              border: '1px solid rgba(148, 163, 184, 0.3)',
              borderRadius: 4,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#e2e8f0'
            }}
          >
            <RotateCw size={14} />
          </button>
          <button
            onClick={(e) => {
              e.stopPropagation();
              cycleCorner();
            }}
            title="Move minimap"
            style={{
              width: 24,
              height: 24,
              padding: 0,
              backgroundColor: 'rgba(148, 163, 184, 0.2)',
              border: '1px solid rgba(148, 163, 184, 0.3)',
              borderRadius: 4,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#e2e8f0'
            }}
          >
            <Move size={14} />
          </button>
        </div>
      </div>
    </div>
  );
};

export default Minimap;

