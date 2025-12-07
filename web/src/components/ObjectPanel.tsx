import { ArrowDown, ArrowUp, Hand, Layers, LayoutList, Lock, Search, Trash2 } from "lucide-react";
import React from "react";
import type { Asset, GameObject, Layer } from "../types";

type Props = {
  objects: GameObject[];
  layers: Record<string, Layer>;
  assets: Record<string, Asset>;
  selectedIds: string[];
  onSelect: (id: string | null) => void;
  onDelete: (id: string) => void;
  onNudgeOrder: (id: string, delta: number) => void;
  hasCardSelection: boolean;
  onDeckDraw: (deckId: string) => void;
  onDeckDrawToHand: (deckId: string) => void;
  onDeckShuffle: (deckId: string) => void;
  onDeckPlaceSelected: (deckId: string, position: "top" | "bottom") => void;
  onCenterOnObject: (id: string) => void;
};

const ObjectPanel = ({
  objects,
  layers,
  assets,
  selectedIds,
  onSelect,
  onDelete,
  onNudgeOrder,
  hasCardSelection,
  onDeckDraw,
  onDeckDrawToHand,
  onDeckShuffle,
  onDeckPlaceSelected,
  onCenterOnObject,
}: Props) => {
  const [searchQuery, setSearchQuery] = React.useState("");

  const filteredObjects = React.useMemo(() => {
    if (!searchQuery.trim()) return objects;
    const query = searchQuery.toLowerCase();
    return objects.filter((obj) => {
      if (obj.label && obj.label.toLowerCase().includes(query)) {
        return true;
      }
      if (obj.kind === "text") {
        return obj.text.toLowerCase().includes(query);
      }
      if ('assetId' in obj) {
        const asset = assets[obj.assetId];
        if (asset) {
          if (asset.name.toLowerCase().includes(query)) return true;
          if (asset.tags?.some(tag => tag.toLowerCase().includes(query))) return true;
        }
        return obj.assetId.toLowerCase().includes(query);
      }
      return false;
    });
  }, [objects, searchQuery, assets]);

  if (!objects.length) {
    return <p className="empty-state">No objects on canvas yet.</p>;
  }

  return (
    <div className="object-list">
      <div className="search-bar" style={{ marginBottom: "10px", padding: "0 4px", flexShrink: 0 }}>
        <div className="search-input-wrapper" style={{ position: "relative", display: "flex", alignItems: "center" }}>
          <Search size={14} style={{ position: "absolute", left: "8px", color: "#94a3b8" }} />
          <input
            type="text"
            placeholder="Search objects..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            style={{
              width: "100%",
              padding: "6px 8px 6px 28px",
              borderRadius: "4px",
              border: "1px solid #334155",
              background: "#1e293b",
              color: "#f8fafc",
              fontSize: "12px",
            }}
          />
        </div>
      </div>
      <div className="object-list-scroll" style={{ overflowY: "auto", flex: 1, minHeight: 0, display: "flex", flexDirection: "column", gap: "0.35rem", paddingRight: "4px" }}>
      {filteredObjects.length === 0 ? (
        <p className="empty-state">No matching objects.</p>
      ) : (
        filteredObjects.map((object: GameObject) => {
        const isSelected = selectedIds.includes(object.id);
        const asset = 'assetId' in object ? assets[object.assetId] : undefined;
        const layerName = layers[object.layerId]?.name ?? object.layerId;
        
        let displayName = "Unknown Object";
        if (object.kind === "text") {
            displayName = object.text ? `Text: ${object.text.substring(0, 12)}${object.text.length > 12 ? "..." : ""}` : "Text Box";
        } else if (object.label) {
            displayName = object.label;
        } else if (asset) {
            displayName = asset.name;
        } else if ('assetId' in object) {
            displayName = object.assetId;
        }
        
        return (
          <div
            key={object.id}
            className={`object-row compact ${isSelected ? "active" : ""}`}
            onClick={() => onSelect(object.id)}
          >
            <div className="object-icon">
                {object.kind === "deck" ? <Layers size={14} /> : 
                 object.kind === "text" ? <span style={{fontSize: '10px', fontWeight: 'bold'}}>T</span> :
                 object.locked ? <Lock size={14} className="lock-icon" /> :
                 <LayoutList size={14} />}
            </div>
            <div className="object-info">
              <div className="object-header">
                <strong>{displayName}</strong>
              </div>
              <div className="object-meta">
                <span className="meta-badge">{layerName}</span>
                {object.groupId && <span className="meta-badge group">Group</span>}
                {object.kind === "deck" && (
                    <span className="meta-badge">{(object as any).cards?.length || 0} cards</span>
                )}
              </div>
              {object.kind === "deck" && isSelected && (
                  <div className="deck-controls-overlay">
                      <button 
                        className="deck-action"
                        onClick={(e) => { e.stopPropagation(); onDeckDraw(object.id); }}
                        title="Draw Card"
                      >
                        Draw
                      </button>
                      <button 
                        className="deck-action"
                        onClick={(e) => { e.stopPropagation(); onDeckDrawToHand(object.id); }}
                        title="Draw to Hand"
                      >
                        <Hand size={12} /> Hand
                      </button>
                      <button 
                        className="deck-action"
                        onClick={(e) => { e.stopPropagation(); onDeckShuffle(object.id); }}
                        title="Shuffle"
                      >
                        Shuffle
                      </button>
                      {hasCardSelection && (
                          <div className="deck-drop-actions">
                              <button onClick={(e) => { e.stopPropagation(); onDeckPlaceSelected(object.id, "top"); }} title="Place selected card(s) on top of deck">Top</button>
                              <button onClick={(e) => { e.stopPropagation(); onDeckPlaceSelected(object.id, "bottom"); }} title="Place selected card(s) on bottom of deck">Bot</button>
                          </div>
                      )}
                  </div>
              )}
            </div>
            <div className="object-actions">
                <div className="action-group">
                    <button
                        className="icon-only secondary"
                        onClick={(e) => { e.stopPropagation(); onNudgeOrder(object.id, 1); }}
                        title="Move Up"
                    >
                        <ArrowUp size={12} />
                    </button>
                    <button
                        className="icon-only secondary"
                        onClick={(e) => { e.stopPropagation(); onNudgeOrder(object.id, -1); }}
                        title="Move Down"
                    >
                        <ArrowDown size={12} />
                    </button>
                </div>
                <button
                    className="icon-only danger"
                    onClick={(e) => { e.stopPropagation(); onDelete(object.id); }}
                    title="Delete"
                >
                    <Trash2 size={14} />
                </button>
                <button
                    className="icon-only secondary"
                    onClick={(e) => { e.stopPropagation(); onCenterOnObject(object.id); }}
                    title="Center on Object"
                >
                    <Search size={14} />
                </button>
            </div>
          </div>
        );
      })
      )}
      </div>
    </div>
  );
};

export default ObjectPanel;
