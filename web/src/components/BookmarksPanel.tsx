import { useState } from "react";
import { Bookmark as BookmarkIcon, Trash2, Pencil, Check, X } from "lucide-react";
import type { Bookmark, GameObject } from "../types";

type Props = {
  bookmarks: Bookmark[];
  objects: GameObject[];
  onActivate: (bookmark: Bookmark) => void;
  onDelete: (id: string) => void;
  onRename?: (id: string, name: string) => void;
};

const BookmarksPanel = ({ bookmarks, objects, onActivate, onDelete, onRename }: Props) => {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState("");

  const startEditing = (bookmark: Bookmark, e: React.MouseEvent) => {
    e.stopPropagation();
    setEditingId(bookmark.id);
    setEditingName(bookmark.name || bookmark.label || "Bookmark");
  };

  const saveEdit = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (editingId && editingName.trim()) {
      onRename?.(editingId, editingName.trim());
    }
    setEditingId(null);
  };

  const cancelEdit = (e: React.MouseEvent) => {
    e.stopPropagation();
    setEditingId(null);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") {
      if (editingId && editingName.trim()) {
        onRename?.(editingId, editingName.trim());
      }
      setEditingId(null);
    } else if (e.key === "Escape") {
      setEditingId(null);
    }
  };

  const handleDragStart = (e: React.DragEvent, bookmark: Bookmark) => {
    e.dataTransfer.setData(
      "application/x-lite-vtt-bookmark",
      JSON.stringify({ id: bookmark.id })
    );
    e.dataTransfer.effectAllowed = "copy";
  };

  if (bookmarks.length === 0) {
    return (
      <div className="empty-state">
        <p>No bookmarks yet.</p>
        <p className="help-text">Select an object and click "Add Bookmark" in the Inspector.</p>
      </div>
    );
  }

  return (
    <div className="bookmarks-list" style={{ display: "flex", flexDirection: "column", gap: "0.35rem", overflowY: "auto", flex: 1, paddingRight: "4px" }}>
      {bookmarks.map((bookmark) => (
        <div
          key={bookmark.id}
          className="object-row compact"
          onClick={() => editingId !== bookmark.id && onActivate(bookmark)}
          draggable={editingId !== bookmark.id}
          onDragStart={(e) => handleDragStart(e, bookmark)}
          style={{ cursor: editingId === bookmark.id ? "default" : "pointer" }}
        >
          <div className="object-icon">
            <BookmarkIcon size={14} color="#fbbf24" />
          </div>
          <div className="object-info">
            <div className="object-header">
              {editingId === bookmark.id ? (
                <input
                  type="text"
                  value={editingName}
                  onChange={(e) => setEditingName(e.target.value)}
                  onKeyDown={handleKeyDown}
                  onClick={(e) => e.stopPropagation()}
                  autoFocus
                  style={{ 
                    width: "100%", 
                    padding: "2px 4px", 
                    fontSize: "inherit",
                    background: "rgba(30, 41, 59, 0.8)",
                    border: "1px solid rgba(148, 163, 184, 0.3)",
                    borderRadius: "3px",
                    color: "inherit"
                  }}
                />
              ) : (
                <strong>{bookmark.name || bookmark.label}</strong>
              )}
            </div>
            <div className="object-meta">
                {(() => {
                  const obj = objects.find(o => o.id === bookmark.objectId);
                  if (obj && 'assetId' in obj) {
                    return <span className="meta-badge" style={{ marginRight: '4px' }}>{obj.assetId}</span>;
                  }
                  return null;
                })()}
                {bookmark.hotkey && <span className="meta-badge">Key: {bookmark.hotkey}</span>}
            </div>
          </div>
          <div className="object-actions">
            {editingId === bookmark.id ? (
              <>
                <button
                  className="icon-only"
                  onClick={saveEdit}
                  title="Save"
                >
                  <Check size={14} />
                </button>
                <button
                  className="icon-only secondary"
                  onClick={cancelEdit}
                  title="Cancel"
                >
                  <X size={14} />
                </button>
              </>
            ) : (
              <>
                {onRename && (
                  <button
                    className="icon-only secondary"
                    onClick={(e) => startEditing(bookmark, e)}
                    title="Rename Bookmark"
                  >
                    <Pencil size={14} />
                  </button>
                )}
                <button
                  className="icon-only danger"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDelete(bookmark.id);
                  }}
                  title="Delete Bookmark"
                >
                  <Trash2 size={14} />
                </button>
              </>
            )}
          </div>
        </div>
      ))}
    </div>
  );
};

export default BookmarksPanel;
