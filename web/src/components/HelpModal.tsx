import React from "react";
import {
  MousePointer2,
  Hand,
  Move,
  RotateCcw,
  Layers,
  Keyboard,
  X,
  Maximize,
  Search,
  Dices
} from "lucide-react";

type Props = {
  isOpen: boolean;
  onClose: () => void;
};

const HelpModal = ({ isOpen, onClose }: Props) => {
  if (!isOpen) return null;

  return (
    <div className="modal-overlay help-overlay-container" onClick={onClose}>
      <div className="modal-content help-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="header-title">
            <h2>Game Board Controls</h2>
            <p>Quick guide to navigation and interaction</p>
          </div>
          <button className="icon-only close-button" onClick={onClose}>
            <X size={24} />
          </button>
        </div>

        <div className="help-content-scroll">
          <div className="help-grid">

            {/* Navigation Section */}
            <section className="help-section">
              <div className="section-header">
                <Move className="section-icon" />
                <h3>Navigation</h3>
              </div>
              <ul className="key-value-list">
                <li>
                  <span className="key">Pan Board</span>
                  <span className="value">Middle Mouse Button / Alt + Left Drag</span>
                </li>
                <li>
                  <span className="key">Zoom</span>
                  <span className="value">Mouse Wheel</span>
                </li>
                <li>
                  <span className="key">Rotate Board</span>
                  <span className="value">Right Mouse Drag</span>
                </li>
                <li>
                  <span className="key">Focus Mode</span>
                  <span className="value">Toggle in Toolbar (F11)</span>
                </li>
              </ul>
            </section>

            {/* Selection & Manipulation */}
            <section className="help-section">
              <div className="section-header">
                <MousePointer2 className="section-icon" />
                <h3>Selection & Interaction</h3>
              </div>
              <ul className="key-value-list">
                <li>
                  <span className="key">Select</span>
                  <span className="value">Left Click</span>
                </li>
                <li>
                  <span className="key">Multi-Select</span>
                  <span className="value">Shift + Click / Ctrl + Click</span>
                </li>
                <li>
                  <span className="key">Box Select</span>
                  <span className="value">Click + Drag on Empty Space</span>
                </li>
                <li>
                  <span className="key">Move Object(s)</span>
                  <span className="value">Drag (works with multi-select)</span>
                </li>
                <li>
                  <span className="key">Rotate Object</span>
                  <span className="value">Drag Orange Handle</span>
                </li>
                <li>
                  <span className="key">Flip Card/Token</span>
                  <span className="value">Drag Blue Handle</span>
                </li>
                <li>
                  <span className="key">Lock/Unlock</span>
                  <span className="value">Inspector / Context Menu</span>
                </li>
                <li>
                  <span className="key">Focus Everyone</span>
                  <span className="value">Click Target Icon (Selected)</span>
                </li>
                <li>
                  <span className="key">Broadcast Preview</span>
                  <span className="value">Eye Icon -&gt; Broadcast</span>
                </li>
              </ul>
            </section>

            {/* Hand Management */}
            <section className="help-section">
              <div className="section-header">
                <Hand className="section-icon" />
                <h3>Hand Management</h3>
              </div>
              <ul className="key-value-list">
                <li>
                  <span className="key">Move to Hand</span>
                  <span className="value">Drag card(s) to bottom of screen</span>
                </li>
                <li>
                  <span className="key">Play from Hand</span>
                  <span className="value">Drag card from hand to board</span>
                </li>
                <li>
                  <span className="key">Add to Deck</span>
                  <span className="value">Drag from hand onto deck</span>
                </li>
                <li>
                  <span className="key">Reorder Hand</span>
                  <span className="value">Drag cards within hand area</span>
                </li>
                <li>
                  <span className="key">Preview Card</span>
                  <span className="value">Click card in hand</span>
                </li>
                <li>
                  <span className="key">Hover Zoom</span>
                  <span className="value">Hover over card in hand</span>
                </li>
                <li>
                  <span className="key">Flip while Dragging</span>
                  <span className="value">Right Click (while dragging)</span>
                </li>
              </ul>
            </section>

            {/* Decks & Dice */}
            <section className="help-section">
              <div className="section-header">
                <Layers className="section-icon" />
                <h3>Decks & Dice</h3>
              </div>
              <ul className="key-value-list">
                <li>
                  <span className="key">Draw Card</span>
                  <span className="value">Click "Draw" Handle</span>
                </li>
                <li>
                  <span className="key">Stack/Group</span>
                  <span className="value">Drag onto Highlighted Deck/Card</span>
                </li>
                <li>
                  <span className="key">Merge Decks</span>
                  <span className="value">Drag Deck onto Deck</span>
                </li>
                <li>
                  <span className="key">Shuffle</span>
                  <span className="value">Inspector / Deck Menu</span>
                </li>
                <li>
                  <span className="key">Roll Dice</span>
                  <span className="value">Click "Roll" Handle</span>
                </li>
                <li>
                  <span className="key">Roll All Selected</span>
                  <span className="value">Select Multiple Dice + Roll</span>
                </li>
              </ul>
            </section>

            {/* Shortcuts */}
            <section className="help-section">
              <div className="section-header">
                <Keyboard className="section-icon" />
                <h3>Keyboard Shortcuts</h3>
              </div>
              <ul className="key-value-list">
                <li>
                  <span className="key">Delete Object</span>
                  <span className="value">Backspace / Delete</span>
                </li>
                <li>
                  <span className="key">Undo</span>
                  <span className="value">Ctrl + Z / Cmd + Z</span>
                </li>
                <li>
                  <span className="key">Nudge Selection</span>
                  <span className="value">Arrow Keys</span>
                </li>
                <li>
                  <span className="key">Pan (Keyboard)</span>
                  <span className="value">Arrow Keys (No Selection)</span>
                </li>
                <li>
                  <span className="key">Focus Object</span>
                  <span className="value">F (Selected)</span>
                </li>
                <li>
                  <span className="key">Preview Asset</span>
                  <span className="value">Space (Selected)</span>
                </li>
                <li>
                  <span className="key">Bookmarks</span>
                  <span className="value">0 - 9</span>
                </li>
                <li>
                  <span className="key">Focus Mode</span>
                  <span className="value">F11</span>
                </li>
              </ul>
            </section>

          </div>
        </div>
        <div className="help-footer" style={{ marginTop: "1rem", paddingTop: "1rem", borderTop: "1px solid #334155", color: "#64748b", fontSize: "0.75rem", textAlign: "center" }}>
          <p>Lite VTT v{__APP_VERSION__} ({__APP_COMMIT_HASH__})</p>
          <p>Built: {new Date(__APP_BUILD_TIME__).toLocaleString()}</p>
        </div>
      </div>
    </div>
  );
};

export default HelpModal;

