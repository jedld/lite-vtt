import { ChevronLeft, ChevronRight, Eye, Hand, X, LayoutGrid, List } from "lucide-react";
import { useState, useRef, useEffect } from "react";
import { createPortal } from "react-dom";
import type { Asset, DeckObject } from "../types";

type Props = {
  deck: DeckObject;
  assets: Record<string, Asset>;
  deckListHoverState?: { deckId: string; index: number } | null;
  onClose: () => void;
  onPreviewAsset?: (assetId: string, side?: "front" | "back") => void;
  onReorderCard?: (deckId: string, fromIndex: number, toIndex: number) => void;
  onDragOverInternal?: (target: { deckId: string; index: number } | null) => void;
  onCardDropOut?: (deckId: string, cardIndex: number, position: { x: number; y: number }) => void;
  onMoveCardToHand?: (deckId: string, cardIndex: number) => void;
};

const DeckListModal = ({
  deck,
  assets,
  deckListHoverState,
  onClose,
  onPreviewAsset,
  onReorderCard,
  onDragOverInternal,
  onCardDropOut,
  onMoveCardToHand,
}: Props) => {
  const [position, setPosition] = useState({ x: 100, y: 100 });
  const [isDragging, setIsDragging] = useState(false);
  const [dragOffset, setDragOffset] = useState({ x: 0, y: 0 });
  const [draggingCardIndex, setDraggingCardIndex] = useState<number | null>(null);
  const [internalHoverIndex, setInternalHoverIndex] = useState<number | null>(null);
  const [previewCardIndex, setPreviewCardIndex] = useState<number | null>(null);
  const [previewSide, setPreviewSide] = useState<"front" | "back">("front");
  const [viewMode, setViewMode] = useState<'list' | 'grid'>('list');
  const windowRef = useRef<HTMLDivElement>(null);
  const ghostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // Center the window on first open
    const width = 400; // Fixed width from style
    const estimatedHeight = 300; // Rough estimate
    setPosition({
      x: (window.innerWidth - width) / 2,
      y: (window.innerHeight - estimatedHeight) / 2,
    });
  }, []);

  const handleHeaderPointerDown = (e: React.PointerEvent) => {
    setIsDragging(true);
    const rect = windowRef.current?.getBoundingClientRect();
    if (rect) {
      setDragOffset({
        x: e.clientX - rect.left,
        y: e.clientY - rect.top,
      });
    }
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      if (isDragging && windowRef.current) {
        const rect = windowRef.current.getBoundingClientRect();
        const newX = e.clientX - dragOffset.x;
        const newY = e.clientY - dragOffset.y;

        // Keep window within viewport bounds
        const maxX = window.innerWidth - rect.width;
        const maxY = window.innerHeight - rect.height;

        setPosition({
          x: Math.max(0, Math.min(newX, maxX)),
          y: Math.max(0, Math.min(newY, maxY)),
        });
      }
    };

    const handlePointerUp = () => {
      if (isDragging) {
        setIsDragging(false);
      }
    };

    if (isDragging) {
      document.addEventListener("pointermove", handlePointerMove);
      document.addEventListener("pointerup", handlePointerUp);
      return () => {
        document.removeEventListener("pointermove", handlePointerMove);
        document.removeEventListener("pointerup", handlePointerUp);
      };
    }
  }, [isDragging, dragOffset]);

  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      if (draggingCardIndex === null) return;

      // Update ghost position
      if (ghostRef.current) {
        ghostRef.current.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`;
      }

      // Find which drop zone we're over
      const el = document.elementFromPoint(e.clientX, e.clientY);
      const dropZone = el?.closest('[data-deck-drop-zone="true"]');
      if (dropZone) {
        const deckId = dropZone.getAttribute('data-deck-id');
        const indexStr = dropZone.getAttribute('data-index');
        if (deckId === deck.id && indexStr !== null) {
          const targetIndex = Number(indexStr);
          // Don't highlight if dropping on itself or adjacent positions
          const isAdjacent = targetIndex === draggingCardIndex || targetIndex === draggingCardIndex + 1;
          if (!isAdjacent) {
            setInternalHoverIndex(targetIndex);
            onDragOverInternal?.({ deckId, index: targetIndex });
          } else {
            setInternalHoverIndex(null);
            onDragOverInternal?.(null);
          }
        }
      } else {
        setInternalHoverIndex(null);
        onDragOverInternal?.(null);
      }
    };

    const handlePointerUp = (e: PointerEvent) => {
      if (draggingCardIndex === null) return;

      const el = document.elementFromPoint(e.clientX, e.clientY);
      const dropZone = el?.closest('[data-deck-drop-zone="true"]');

      if (dropZone) {
        const deckId = dropZone.getAttribute('data-deck-id');
        const indexStr = dropZone.getAttribute('data-index');
        if (deckId === deck.id && indexStr !== null) {
          const targetIndex = Number(indexStr);

          if (targetIndex !== draggingCardIndex && onReorderCard) {
            onReorderCard(deck.id, draggingCardIndex, targetIndex);
          }
        }
      } else {
        // Check if dropped outside the modal window
        if (windowRef.current && !windowRef.current.contains(el) && onCardDropOut) {
          onCardDropOut(deck.id, draggingCardIndex, { x: e.clientX, y: e.clientY });
        }
      }

      setDraggingCardIndex(null);
      setInternalHoverIndex(null);
      onDragOverInternal?.(null);
    };

    if (draggingCardIndex !== null) {
      document.addEventListener("pointermove", handlePointerMove);
      document.addEventListener("pointerup", handlePointerUp);
      return () => {
        document.removeEventListener("pointermove", handlePointerMove);
        document.removeEventListener("pointerup", handlePointerUp);
      };
    }
  }, [draggingCardIndex, deck.id, onReorderCard, onDragOverInternal]);

  const handleCardDragStart = (e: React.PointerEvent, cardIndex: number) => {
    e.stopPropagation();
    setDraggingCardIndex(cardIndex);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  // Use internal hover state if available, otherwise use external
  const getHoverState = (index: number) => {
    if (internalHoverIndex !== null) {
      return internalHoverIndex === index;
    }
    return deckListHoverState?.index === index && deckListHoverState?.deckId === deck.id;
  };

  const draggedCard = draggingCardIndex !== null ? deck.cards[draggingCardIndex] : null;
  const draggedAsset = draggedCard ? assets[draggedCard.assetId] : null;

  return (
    <div
      ref={windowRef}
      className="deck-list-window"
      style={{
        position: "fixed",
        left: `${position.x}px`,
        top: `${position.y}px`,
        backgroundColor: "#1e293b",
        borderRadius: "8px",
        padding: "0",
        width: "400px",
        maxHeight: "600px",
        display: "flex",
        flexDirection: "column",
        boxShadow: "0 20px 25px -5px rgba(0, 0, 0, 0.5)",
        zIndex: 10000,
        border: "1px solid rgba(56, 189, 248, 0.3)",
      }}
    >
      <div
        className="deck-window-header"
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          padding: "12px 16px",
          borderBottom: "1px solid rgba(255, 255, 255, 0.1)",
          cursor: isDragging ? "grabbing" : "grab",
          backgroundColor: "rgba(0, 0, 0, 0.2)",
          borderRadius: "8px 8px 0 0",
          userSelect: "none",
        }}
        onPointerDown={handleHeaderPointerDown}
      >
        <h2 style={{ margin: 0, color: "#f8fafc", fontSize: "1rem", fontWeight: 600 }}>
          Deck: {deck.cards.length} Card{deck.cards.length !== 1 ? "s" : ""}
        </h2>
        <div className="view-toggle" style={{ display: "flex", gap: "4px", marginRight: "auto", marginLeft: "1rem" }} onPointerDown={(e) => e.stopPropagation()}>
          <button
            className={`icon-only secondary ${viewMode === 'list' ? 'active' : ''}`}
            onClick={() => setViewMode('list')}
            title="List View"
            style={{ padding: '4px', background: viewMode === 'list' ? 'rgba(56, 189, 248, 0.2)' : undefined, color: viewMode === 'list' ? '#38bdf8' : undefined }}
          >
            <List size={16} />
          </button>
          <button
            className={`icon-only secondary ${viewMode === 'grid' ? 'active' : ''}`}
            onClick={() => setViewMode('grid')}
            title="Grid View"
            style={{ padding: '4px', background: viewMode === 'grid' ? 'rgba(56, 189, 248, 0.2)' : undefined, color: viewMode === 'grid' ? '#38bdf8' : undefined }}
          >
            <LayoutGrid size={16} />
          </button>
        </div>
        <button
          className="icon-only secondary"
          onClick={onClose}
          title="Close"
          style={{ padding: "4px" }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <X size={18} />
        </button>
      </div>

      <div
        style={{
          padding: "16px",
          overflow: "hidden",
          display: "flex",
          flexDirection: "column",
        }}
      >
        <div className={`deck-card-list ${viewMode}`} style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0, paddingBottom: 0 }}>
          <div
            className={`card-grid ${viewMode === 'list' ? 'list-view' : 'grid-view'}`}
            style={viewMode === 'grid' ? { display: 'grid' } : { display: 'flex' }}
          >
            {deck.cards.length === 0 && (
              <div
                data-deck-drop-zone="true"
                data-deck-id={deck.id}
                data-index={0}
                style={{ padding: "20px", textAlign: "center", gridColumn: "1 / -1" }}
              >
                <p className="help-text" style={{ margin: 0, color: "#94a3b8" }}>
                  No cards in deck.
                </p>
              </div>
            )}

            {/* Top Drop Zone (for empty list or top insert) */}
            <div
              className="deck-drop-zone"
              data-deck-drop-zone="true"
              data-deck-id={deck.id}
              data-index={deck.cards.length}
              style={{
                height: "6px",
                background: getHoverState(deck.cards.length) ? "#38bdf8" : "transparent",
                borderRadius: "3px",
                transition: "all 0.1s",
                gridColumn: "1 / -1",
                display: deck.cards.length === 0 ? "block" : "none" // Only show as separate block if empty
              }}
            ></div>

            {[...deck.cards].reverse().map((card, i) => {
              const reversedIndex = deck.cards.length - 1 - i;
              const cardAsset = assets[card.assetId];
              const isDraggingThis = draggingCardIndex === reversedIndex;
              return (
                <div
                  key={card.id}
                  className="deck-card-item"
                  draggable={false}
                  style={{
                    // Inherit most styles from CSS class but override for drag state
                    opacity: isDraggingThis ? 0.5 : 1,
                    background: isDraggingThis ? "rgba(56, 189, 248, 0.2)" : undefined,
                    cursor: "grab",
                    userSelect: "none",
                    position: "relative", // Ensure relative for absolute children
                  }}
                  onPointerDown={(e) => handleCardDragStart(e, reversedIndex)}
                >
                  {/* Top Drop Zone for this item */}
                  <div
                    data-deck-drop-zone="true"
                    data-deck-id={deck.id}
                    data-index={reversedIndex + 1}
                    style={{
                      position: "absolute",
                      top: 0,
                      left: 0,
                      right: 0,
                      height: "50%",
                      zIndex: 10,
                    }}
                  />
                  {/* Bottom Drop Zone for this item */}
                  <div
                    data-deck-drop-zone="true"
                    data-deck-id={deck.id}
                    data-index={reversedIndex}
                    style={{
                      position: "absolute",
                      bottom: 0,
                      left: 0,
                      right: 0,
                      height: "50%",
                      zIndex: 10,
                    }}
                  />

                  {cardAsset && (
                    <img
                      src={cardAsset.thumbnailSrc || cardAsset.src}
                      alt=""
                    />
                  )}
                  <span>
                    {cardAsset?.name || "Unknown Card"}
                  </span>

                  {cardAsset && (
                    <button
                      className="icon-only secondary"
                      onClick={(e) => {
                        e.stopPropagation();
                        setPreviewCardIndex(reversedIndex);
                        setPreviewSide("front");
                      }}
                      onPointerDown={(e) => e.stopPropagation()}
                      title="Preview Card"
                      style={{
                        padding: "4px",
                        minWidth: "24px",
                        minHeight: "24px",
                        position: "relative",
                        zIndex: 20, // Higher than drop zones
                      }}
                    >
                      <Eye size={14} />
                    </button>
                  )}

                  {/* Visual Line Indicator for Drop */}
                  <div
                    className="deck-drop-indicator"
                    style={{
                      position: 'absolute',
                      bottom: '-4px', // Visual gap
                      left: 0,
                      right: 0,
                      height: "4px",
                      background: getHoverState(reversedIndex) ? "#38bdf8" : "transparent",
                      borderRadius: "2px",
                      transition: "all 0.1s",
                      zIndex: 100,
                      pointerEvents: 'none'
                    }}
                  ></div>
                  <div
                    className="deck-drop-indicator-top"
                    style={{
                      position: 'absolute',
                      top: '-4px',
                      left: 0,
                      right: 0,
                      height: "4px",
                      background: getHoverState(reversedIndex + 1) ? "#38bdf8" : "transparent",
                      borderRadius: "2px",
                      transition: "all 0.1s",
                      zIndex: 100,
                      pointerEvents: 'none'
                    }}
                  ></div>
                </div>
              );
            })}
          </div> {/* End card-grid */}
        </div>
      </div>

      {/* Internal Card Preview */}
      {previewCardIndex !== null && (() => {
        const card = deck.cards[previewCardIndex];
        const cardAsset = card ? assets[card.assetId] : null;
        if (!card || !cardAsset) return null;

        const hasBack = Boolean(cardAsset.backSrc);
        const imageSrc = previewSide === "back" && hasBack ? cardAsset.backSrc : cardAsset.src;
        const canGoPrev = previewCardIndex < deck.cards.length - 1;
        const canGoNext = previewCardIndex > 0;

        return (
          <div
            className="deck-card-preview-overlay"
            onClick={() => setPreviewCardIndex(null)}
          >
            <div
              className="deck-card-preview-modal"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="deck-card-preview-header">
                <div>
                  <strong>{cardAsset.name}</strong>
                  <p style={{ margin: 0, fontSize: "0.85rem", color: "#94a3b8" }}>
                    Card {deck.cards.length - previewCardIndex} of {deck.cards.length} · {previewSide === "front" ? "Front" : "Back"}
                  </p>
                </div>
                <button
                  className="icon-only secondary"
                  onClick={() => setPreviewCardIndex(null)}
                  title="Close"
                  style={{ padding: "4px" }}
                >
                  <X size={18} />
                </button>
              </div>
              <div className="deck-card-preview-body">
                <button
                  className="deck-card-nav-btn"
                  onClick={() => {
                    setPreviewCardIndex(previewCardIndex + 1);
                    setPreviewSide("front");
                  }}
                  disabled={!canGoPrev}
                  title="Previous Card"
                >
                  <ChevronLeft size={24} />
                </button>
                <img src={imageSrc} alt={cardAsset.name} />
                <button
                  className="deck-card-nav-btn"
                  onClick={() => {
                    setPreviewCardIndex(previewCardIndex - 1);
                    setPreviewSide("front");
                  }}
                  disabled={!canGoNext}
                  title="Next Card"
                >
                  <ChevronRight size={24} />
                </button>
              </div>
              <div className="deck-card-preview-actions">
                {hasBack && (
                  <button
                    className="secondary"
                    onClick={() => setPreviewSide(previewSide === "front" ? "back" : "front")}
                  >
                    View {previewSide === "front" ? "Back" : "Front"}
                  </button>
                )}
                {onMoveCardToHand && (
                  <button
                    className="secondary"
                    onClick={() => {
                      onMoveCardToHand(deck.id, previewCardIndex);
                      // Close preview or move to next card
                      if (deck.cards.length <= 1) {
                        setPreviewCardIndex(null);
                      } else if (previewCardIndex >= deck.cards.length - 1) {
                        setPreviewCardIndex(previewCardIndex - 1);
                      }
                      setPreviewSide("front");
                    }}
                    title="Move this card to your hand"
                  >
                    <Hand size={14} style={{ marginRight: "4px" }} />
                    Move to Hand
                  </button>
                )}
                <button onClick={() => setPreviewCardIndex(null)}>Close</button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Drag Ghost */}
      {draggingCardIndex !== null && draggedAsset && createPortal(
        <div
          ref={ghostRef}
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            pointerEvents: 'none',
            zIndex: 99999,
            padding: '4px',
            background: 'rgba(30, 41, 59, 0.9)',
            border: '1px solid #38bdf8',
            borderRadius: '4px',
            boxShadow: '0 4px 6px -1px rgba(0, 0, 0, 0.5)',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            marginTop: '-20px', // Center on cursor
            marginLeft: '10px',
          }}
        >
          <img
            src={draggedAsset.thumbnailSrc || draggedAsset.src}
            alt=""
            style={{ width: '32px', height: '32px', objectFit: 'contain' }}
          />
          <span style={{ color: '#f8fafc', fontSize: '0.85rem' }}>{draggedAsset.name}</span>
        </div>,
        document.body
      )}
    </div>
  );
};

export default DeckListModal;

