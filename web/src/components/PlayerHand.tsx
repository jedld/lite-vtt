import React, { useRef, useMemo } from "react";
import { Asset, GameObject } from "../types";

type Props = {
  objects: GameObject[];
  assetMap: Record<string, Asset>;
  onDragStart: (objectId: string, clientX: number, clientY: number) => void;
  onToggleMark?: (objectId: string) => void;
};

const PlayerHand: React.FC<Props> = ({ objects, assetMap, onDragStart, onToggleMark }) => {
  const containerRef = useRef<HTMLDivElement>(null);

  const handleMouseDown = (e: React.MouseEvent, obj: GameObject) => {
    // Only start drag on left-click
    if (e.button !== 0) return;
    e.preventDefault();
    onDragStart(obj.id, e.clientX, e.clientY);
  };

  const handleContextMenu = (e: React.MouseEvent, obj: GameObject) => {
    e.preventDefault();
    onToggleMark?.(obj.id);
  };

  // Separate marked and unmarked cards
  const { markedCards, unmarkedCards } = useMemo(() => {
    const marked: GameObject[] = [];
    const unmarked: GameObject[] = [];
    for (const obj of objects) {
      if (obj.handMarked) {
        marked.push(obj);
      } else {
        unmarked.push(obj);
      }
    }
    return { markedCards: marked, unmarkedCards: unmarked };
  }, [objects]);

  if (objects.length === 0) return null;

  const renderCard = (obj: GameObject, isMarked: boolean) => {
    if (!("assetId" in obj)) return null;
    const asset = assetMap[obj.assetId];
    if (!asset) return null;

    return (
      <div
        key={obj.id}
        data-id={obj.id}
        className={`hand-card ${isMarked ? "hand-card-marked" : ""}`}
        onMouseDown={(e) => handleMouseDown(e, obj)}
        onContextMenu={(e) => handleContextMenu(e, obj)}
        title={`${asset.name}${isMarked ? " (marked)" : ""}\nRight-click to ${isMarked ? "unmark" : "mark"}`}
      >
        <img 
          src={obj.side === "back" && asset.backSrc ? asset.backSrc : asset.src} 
          alt={asset.name}
          draggable={false}
        />
      </div>
    );
  };

  return (
    <div className="player-hand-container">
      {markedCards.length > 0 && (
        <div className="player-hand-cards player-hand-marked-row" ref={containerRef}>
          {markedCards.map((obj) => renderCard(obj, true))}
        </div>
      )}
      <div className="player-hand-cards">
        {unmarkedCards.map((obj) => renderCard(obj, false))}
      </div>
    </div>
  );
};

export default PlayerHand;
