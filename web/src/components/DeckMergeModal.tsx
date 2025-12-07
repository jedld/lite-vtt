import React from "react";

type Props = {
  isOpen: boolean;
  onClose: () => void;
  onMerge: (position: "top" | "bottom") => void;
};

const DeckMergeModal = ({ isOpen, onClose, onMerge }: Props) => {
  if (!isOpen) return null;

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-content" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Merge Decks</h3>
          <button className="icon-only" onClick={onClose}>
            ✕
          </button>
        </div>
        <div className="modal-body">
          <p>Where would you like to place the dragged deck?</p>
          <div className="dialog-actions">
            <button onClick={() => onMerge("top")}>Top</button>
            <button onClick={() => onMerge("bottom")}>Bottom</button>
            <button className="secondary" onClick={onClose}>
              Cancel
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default DeckMergeModal;

