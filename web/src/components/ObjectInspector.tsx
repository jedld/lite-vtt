import { type ChangeEvent, useState, useEffect } from "react";
import { ArrowRightLeft, Hand, Layers, Lock, RefreshCw, Trash2, Unlock, Star, X, Save, Dices } from "lucide-react";
import type { Asset, GameObject, Layer, TextObject, RectObject, Bookmark } from "../types";

type Props = {
  object: GameObject | null;
  layers: Layer[];
  assets: Record<string, Asset>;
  bookmarks?: Bookmark[];
  onChange: (id: string, patch: Partial<GameObject>) => void;
  onDelete: (id: string) => void;
  onDeckDraw?: (deckId: string) => void;
  onDeckDrawToHand?: (deckId: string) => void;
  onDeckShuffle?: (deckId: string) => void;
  onDeckFlipStack?: (deckId: string) => void;
  onDiceRoll?: (diceIds: string[]) => void;
  onAddBookmark?: (objectId: string, label: string) => void;
  onDeleteBookmark?: (id: string) => void;
  onUpdateBookmarkHotkey?: (id: string, hotkey: string) => void;
  onReorderDeck?: (deckId: string, fromIndex: number, toIndex: number) => void;
  deckListHoverState?: { deckId: string; index: number } | null;
  onPreviewAsset?: (assetId: string, side?: "front" | "back") => void;
  onShowDeckList?: (deckId: string) => void;
  onMoveToHand?: (id: string) => void;
};

const ObjectInspector = ({
  object,
  layers,
  assets,
  bookmarks = [],
  onChange,
  onDelete,
  onDeckDraw,
  onDeckDrawToHand,
  onDeckShuffle,
  onDeckFlipStack,
  onDiceRoll,
  onAddBookmark,
  onDeleteBookmark,
  onUpdateBookmarkHotkey,
  deckListHoverState,
  onPreviewAsset,
  onShowDeckList,
  onMoveToHand
}: Props) => {
  const [labelSettings, setLabelSettings] = useState({
    label: "",
    labelPosition: "below" as "above" | "below",
    labelFontSize: 60,
    labelFontFamily: "sans-serif",
    labelPadding: 4,
    labelColor: "#ffffff",
    labelBackgroundColor: "#000000"
  });

  useEffect(() => {
    if (object) {
      setLabelSettings({
        label: object.label || "",
        labelPosition: object.labelPosition || "below",
        labelFontSize: object.labelFontSize || 60,
        labelFontFamily: object.labelFontFamily || "sans-serif",
        labelPadding: object.labelPadding ?? 4,
        labelColor: object.labelColor || "#ffffff",
        labelBackgroundColor: object.labelBackgroundColor || "#000000"
      });
    }
  }, [object?.id]);

  const handleSaveLabelSettings = () => {
    if (!object) return;
    // If label is empty, clear all label-related fields
    if (!labelSettings.label.trim()) {
      onChange(object.id, {
        label: undefined,
        labelPosition: undefined,
        labelFontSize: undefined,
        labelFontFamily: undefined,
        labelPadding: undefined,
        labelColor: undefined,
        labelBackgroundColor: undefined
      });
    } else {
      onChange(object.id, {
        label: labelSettings.label,
        labelPosition: labelSettings.labelPosition,
        labelFontSize: labelSettings.labelFontSize,
        labelFontFamily: labelSettings.labelFontFamily,
        labelPadding: labelSettings.labelPadding,
        labelColor: labelSettings.labelColor,
        labelBackgroundColor: labelSettings.labelBackgroundColor
      });
    }
  };

  if (!object) {
    return <p className="empty-state">Select an object to edit its properties.</p>;
  }

  const rotationDeg = Math.round((object.rotation * 180) / Math.PI);
  // Asset is only relevant for image objects
  const asset = 'assetId' in object ? assets[object.assetId] : undefined;

  return (
    <div className="inspector-grid">
      <div className="inspector-section">
        <div className="inspector-row spread">
          <span className="label-text" style={{ fontWeight: 600 }}>
            {object.locked ? "Object Locked" : "Unlocked"}
          </span>
          <button
            className={`icon-text-button ${object.locked ? "" : "secondary"}`}
            onClick={() => onChange(object.id, { locked: !object.locked })}
            title={object.locked ? "Unlock Object" : "Lock Object"}
          >
            {object.locked ? <Lock size={14} /> : <Unlock size={14} />}
            {object.locked ? "Unlock" : "Lock"}
          </button>
        </div>
        <div className="inspector-row" style={{ marginTop: "8px" }}>
          <label className="full-width-label">
            <span>Label</span>
            <input
              type="text"
              value={labelSettings.label}
              disabled={object.locked}
              onChange={(e) => setLabelSettings(prev => ({ ...prev, label: e.target.value }))}
              placeholder="Nameplate text..."
            />
          </label>
        </div>
        {labelSettings.label && (
          <div className="inspector-section">
            <div className="inspector-row">
              <label className="compact-label">
                <span>Pos</span>
                <select
                  value={labelSettings.labelPosition}
                  disabled={object.locked}
                  onChange={(e) => setLabelSettings(prev => ({ ...prev, labelPosition: e.target.value as any }))}
                >
                  <option value="above">Above</option>
                  <option value="below">Below</option>
                </select>
              </label>
              <label className="compact-label">
                <span>Size</span>
                <input
                  type="number"
                  className="compact-input"
                  min={8}
                  max={200}
                  value={labelSettings.labelFontSize}
                  disabled={object.locked}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    setLabelSettings(prev => ({ ...prev, labelFontSize: isNaN(val) ? 60 : val }));
                  }}
                />
              </label>
            </div>
            <div className="inspector-row">
              <label className="compact-label">
                <span>Font</span>
                <select
                  value={labelSettings.labelFontFamily}
                  disabled={object.locked}
                  onChange={(e) => setLabelSettings(prev => ({ ...prev, labelFontFamily: e.target.value }))}
                  style={{ minWidth: '80px' }}
                >
                  <option value="sans-serif">Sans-serif</option>
                  <option value="serif">Serif</option>
                  <option value="monospace">Monospace</option>
                  <option value="cursive">Cursive</option>
                  <option value="fantasy">Fantasy</option>
                  <option value="Arial, sans-serif">Arial</option>
                  <option value="Georgia, serif">Georgia</option>
                  <option value="'Times New Roman', serif">Times New Roman</option>
                  <option value="'Courier New', monospace">Courier New</option>
                  <option value="Impact, fantasy">Impact</option>
                </select>
              </label>
              <label className="compact-label">
                <span>Pad</span>
                <input
                  type="number"
                  className="compact-input"
                  min={0}
                  max={50}
                  value={labelSettings.labelPadding}
                  disabled={object.locked}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    setLabelSettings(prev => ({ ...prev, labelPadding: isNaN(val) ? 4 : val }));
                  }}
                />
              </label>
            </div>
            <div className="inspector-row">
              <label className="compact-label">
                <span>Text</span>
                <input
                  type="color"
                  value={labelSettings.labelColor}
                  disabled={object.locked}
                  onChange={(e) => setLabelSettings(prev => ({ ...prev, labelColor: e.target.value }))}
                  style={{ padding: 0, border: "none", height: 24, width: 24 }}
                />
              </label>
              <label className="compact-label">
                <span>Bg</span>
                <input
                  type="color"
                  value={labelSettings.labelBackgroundColor}
                  disabled={object.locked}
                  onChange={(e) => setLabelSettings(prev => ({ ...prev, labelBackgroundColor: e.target.value }))}
                  style={{ padding: 0, border: "none", height: 24, width: 24 }}
                />
              </label>
            </div>
            <div className="inspector-row" style={{ justifyContent: "flex-end", marginTop: "8px" }}>
              <button
                className="icon-text-button secondary"
                onClick={handleSaveLabelSettings}
                disabled={object.locked}
                title="Save Label Settings"
                type="button"
              >
                <Save size={14} /> Save Settings
              </button>
            </div>
          </div>
        )}
        {/* Show save button when label is cleared but object still has one, to allow clearing */}
        {!labelSettings.label && object.label && (
          <div className="inspector-row" style={{ justifyContent: "flex-end", marginTop: "8px" }}>
            <button
              className="icon-text-button secondary"
              onClick={handleSaveLabelSettings}
              disabled={object.locked}
              title="Clear Label"
              type="button"
            >
              <Save size={14} /> Clear Label
            </button>
          </div>
        )}
        {'assetId' in object && (
          <div className="inspector-row" style={{ marginTop: "8px" }}>
            <label className="full-width-label">
              <span>Asset ID</span>
              <div style={{
                fontSize: "0.7rem",
                fontFamily: "monospace",
                background: "rgba(0,0,0,0.2)",
                padding: "4px",
                borderRadius: "4px",
                wordBreak: "break-all",
                color: "#94a3b8"
              }}>
                {(object as any).assetId}
              </div>
            </label>
          </div>
        )}
      </div>

      <div className="inspector-section">
        <div className="inspector-row spread">
          <span className="label-text" style={{ fontWeight: 600 }}>Bookmarks</span>
          <button
            className="icon-text-button secondary"
            onClick={() => onAddBookmark?.(object.id, object.label || "Bookmark")}
            title="Create a bookmark for this object's current position"
          >
            <Star size={14} /> New
          </button>
        </div>

        {bookmarks.length > 0 && (
          <div className="inspector-row" style={{ flexDirection: "column", gap: "4px", marginTop: "8px" }}>
            {bookmarks.map(b => (
              <div key={b.id} className="inspector-row spread" style={{ width: "100%", background: "rgba(0,0,0,0.2)", padding: "4px", borderRadius: "4px", border: b.objectId === object.id ? "1px solid rgba(56, 189, 248, 0.3)" : "1px solid transparent" }}>
                <div style={{ display: "flex", flexDirection: "column", flex: 1, overflow: "hidden" }}>
                  <span style={{ fontSize: "0.75rem", fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: "#cbd5f5" }}>{b.label}</span>
                  {b.objectId !== object.id && <span style={{ fontSize: "0.65rem", color: "#64748b" }}>Different object</span>}
                </div>
                <div style={{ display: "flex", gap: "4px", alignItems: "center" }}>
                  <input
                    type="text"
                    maxLength={1}
                    placeholder="#"
                    value={b.hotkey || ""}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === "" || /^[0-9]$/.test(val)) {
                        onUpdateBookmarkHotkey?.(b.id, val);
                      }
                    }}
                    style={{ width: "24px", height: "24px", textAlign: "center", padding: 0, fontSize: "0.75rem" }}
                    title="Hotkey (0-9)"
                  />
                  <button
                    className="icon-only danger"
                    onClick={() => onDeleteBookmark?.(b.id)}
                    title="Delete Bookmark"
                  >
                    <X size={12} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {object.kind === "text" && (
        <div className="inspector-section">
          <label className="full-width-label">
            <span>Text Content</span>
            <textarea
              value={object.text}
              disabled={object.locked}
              onChange={(e) => onChange(object.id, { text: e.target.value })}
              rows={3}
              style={{ width: "100%", resize: "vertical" }}
            />
          </label>

          <div className="inspector-row">
            <label className="compact-label">
              <span>Size</span>
              <input
                type="number"
                className="compact-input"
                min={8}
                max={200}
                value={object.fontSize}
                disabled={object.locked}
                onChange={(e) => onChange(object.id, { fontSize: Number(e.target.value) })}
              />
            </label>
            <label className="compact-label">
              <span>Pad</span>
              <input
                type="number"
                className="compact-input"
                min={0}
                max={100}
                value={object.padding || 10}
                disabled={object.locked}
                onChange={(e) => onChange(object.id, { padding: Number(e.target.value) })}
              />
            </label>
          </div>

          <div className="inspector-row">
            <label className="full-width-label">
              <span>Font</span>
              <select
                value={object.fontFamily || "sans-serif"}
                disabled={object.locked}
                onChange={(e) => onChange(object.id, { fontFamily: e.target.value })}
              >
                <option value="sans-serif">Sans Serif</option>
                <option value="serif">Serif</option>
                <option value="monospace">Monospace</option>
                <option value="Arial, sans-serif">Arial</option>
                <option value="Georgia, serif">Georgia</option>
                <option value="Times New Roman, serif">Times New Roman</option>
                <option value="Courier New, monospace">Courier New</option>
                <option value="Verdana, sans-serif">Verdana</option>
                <option value="Trebuchet MS, sans-serif">Trebuchet MS</option>
                <option value="Impact, sans-serif">Impact</option>
                <option value="Comic Sans MS, cursive">Comic Sans</option>
              </select>
            </label>
          </div>

          <div className="inspector-row">
            <label className="compact-label">
              <span>W</span>
              <input
                type="number"
                className="compact-input"
                min={50}
                value={object.width}
                disabled={object.locked}
                onChange={(e) => onChange(object.id, { width: Number(e.target.value) })}
              />
            </label>
            <label className="compact-label">
              <span>H</span>
              <input
                type="number"
                className="compact-input"
                min={20}
                value={object.height}
                disabled={object.locked}
                onChange={(e) => onChange(object.id, { height: Number(e.target.value) })}
              />
            </label>
          </div>

          <div className="inspector-row">
            <label className="full-width-label">
              <span>Align</span>
              <select
                value={object.textAlign || "left"}
                disabled={object.locked}
                onChange={(e) => onChange(object.id, { textAlign: e.target.value as any })}
              >
                <option value="left">Left</option>
                <option value="center">Center</option>
                <option value="right">Right</option>
              </select>
            </label>
          </div>

          <div className="inspector-row">
            <label className="compact-label">
              <span>Color</span>
              <input
                type="color"
                value={object.textColor}
                disabled={object.locked}
                onChange={(e) => onChange(object.id, { textColor: e.target.value })}
                style={{ padding: 0, border: "none", height: 24, width: 24 }}
              />
            </label>
            <label className="compact-label">
              <span>Bg</span>
              <input
                type="color"
                value={object.backgroundColor === "transparent" ? "#ffffff" : object.backgroundColor} // Fallback for color picker
                disabled={object.locked}
                onChange={(e) => onChange(object.id, { backgroundColor: e.target.value })}
                style={{ padding: 0, border: "none", height: 24, width: 24 }}
              />
            </label>
            <button
              className="icon-only secondary"
              title="Clear Background"
              onClick={() => onChange(object.id, { backgroundColor: "transparent" })}
              disabled={object.locked}
            >
              x
            </button>
          </div>

          <div className="inspector-row">
            <label className="compact-label">
              <span>Bdr</span>
              <input
                type="color"
                value={object.borderColor || "#000000"}
                disabled={object.locked}
                onChange={(e) => onChange(object.id, { borderColor: e.target.value })}
                style={{ padding: 0, border: "none", height: 24, width: 24 }}
              />
            </label>
            <label className="compact-label">
              <span>Px</span>
              <input
                type="number"
                min={0}
                max={20}
                value={object.borderWidth || 0}
                disabled={object.locked}
                onChange={(e) => onChange(object.id, { borderWidth: Number(e.target.value) })}
                className="compact-input"
              />
            </label>
          </div>
        </div>
      )}

      {object.kind === "rect" && (
        <div className="inspector-section">
          <h4>Rectangle Properties</h4>

          <div className="inspector-row">
            <label className="compact-label">
              <span>W</span>
              <input
                type="number"
                className="compact-input"
                min={10}
                value={Math.round(object.width)}
                disabled={object.locked}
                onChange={(e) => onChange(object.id, { width: Number(e.target.value) })}
              />
            </label>
            <label className="compact-label">
              <span>H</span>
              <input
                type="number"
                className="compact-input"
                min={10}
                value={Math.round(object.height)}
                disabled={object.locked}
                onChange={(e) => onChange(object.id, { height: Number(e.target.value) })}
              />
            </label>
          </div>

          <div className="inspector-row">
            <label className="compact-label">
              <span>Fill</span>
              <input
                type="color"
                value={object.fillColor === "transparent" ? "#ffffff" : object.fillColor}
                disabled={object.locked}
                onChange={(e) => onChange(object.id, { fillColor: e.target.value })}
                style={{ padding: 0, border: "none", height: 24, width: 24 }}
              />
            </label>
            <button
              className="icon-only secondary"
              title="No Fill"
              onClick={() => onChange(object.id, { fillColor: "transparent" })}
              disabled={object.locked}
            >
              x
            </button>
          </div>

          <div className="inspector-row">
            <label className="compact-label">
              <span>Stroke</span>
              <input
                type="color"
                value={object.strokeColor}
                disabled={object.locked}
                onChange={(e) => onChange(object.id, { strokeColor: e.target.value })}
                style={{ padding: 0, border: "none", height: 24, width: 24 }}
              />
            </label>
            <label className="compact-label">
              <span>Px</span>
              <input
                type="number"
                className="compact-input"
                min={0}
                max={20}
                value={object.strokeWidth}
                disabled={object.locked}
                onChange={(e) => onChange(object.id, { strokeWidth: Number(e.target.value) })}
              />
            </label>
          </div>

          <div className="inspector-row">
            <label className="full-width-label">
              <span>Style</span>
              <select
                value={object.strokeStyle}
                disabled={object.locked}
                onChange={(e) => onChange(object.id, { strokeStyle: e.target.value as "solid" | "dashed" | "dotted" })}
              >
                <option value="solid">Solid</option>
                <option value="dashed">Dashed</option>
                <option value="dotted">Dotted</option>
              </select>
            </label>
          </div>

          <div className="inspector-row">
            <label className="compact-label">
              <span>Opacity</span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.1}
                value={object.opacity}
                disabled={object.locked}
                onChange={(e) => onChange(object.id, { opacity: Number(e.target.value) })}
                style={{ flex: 1 }}
              />
              <span style={{ width: 30, textAlign: "right" }}>{Math.round(object.opacity * 100)}%</span>
            </label>
          </div>

          <div className="inspector-row">
            <label className="compact-label">
              <span>Corners</span>
              <input
                type="number"
                className="compact-input"
                min={0}
                max={100}
                value={object.cornerRadius}
                disabled={object.locked}
                onChange={(e) => onChange(object.id, { cornerRadius: Number(e.target.value) })}
              />
            </label>
          </div>
        </div>
      )}

      <div className="inspector-section">
        <div className="inspector-row">
          <label className="compact-label">
            <span>X</span>
            <input
              type="number"
              className="compact-input"
              value={Math.round(object.x)}
              disabled={object.locked}
              onChange={(e: ChangeEvent<HTMLInputElement>) =>
                onChange(object.id, { x: Number(e.target.value) })
              }
            />
          </label>
          <label className="compact-label">
            <span>Y</span>
            <input
              type="number"
              className="compact-input"
              value={Math.round(object.y)}
              disabled={object.locked}
              onChange={(e: ChangeEvent<HTMLInputElement>) =>
                onChange(object.id, { y: Number(e.target.value) })
              }
            />
          </label>
        </div>

        <div className="inspector-row">
          <label className="compact-label">
            <span>Rot</span>
            <input
              type="number"
              className="compact-input"
              value={rotationDeg}
              disabled={object.locked}
              onChange={(e: ChangeEvent<HTMLInputElement>) =>
                onChange(object.id, { rotation: (Number(e.target.value) * Math.PI) / 180 })
              }
            />
          </label>
          <label className="compact-label">
            <span>Scl</span>
            <input
              type="number"
              className="compact-input"
              min={0.2}
              max={3}
              step={0.1}
              value={object.scale.toFixed(2)}
              disabled={object.locked}
              onChange={(e: ChangeEvent<HTMLInputElement>) =>
                onChange(object.id, { scale: Number(e.target.value) })
              }
            />
          </label>
        </div>

        {'assetId' in object && asset && (
          <div className="inspector-row">
            <label className="compact-label">
              <span>W</span>
              <input
                type="number"
                className="compact-input"
                min={10}
                value={object.width ?? asset.width}
                disabled={object.locked}
                onChange={(e: ChangeEvent<HTMLInputElement>) =>
                  onChange(object.id, { width: Number(e.target.value) })
                }
              />
            </label>
            <label className="compact-label">
              <span>H</span>
              <input
                type="number"
                className="compact-input"
                min={10}
                value={object.height ?? asset.height}
                disabled={object.locked}
                onChange={(e: ChangeEvent<HTMLInputElement>) =>
                  onChange(object.id, { height: Number(e.target.value) })
                }
              />
            </label>
            <button
              className="icon-only secondary"
              title="Reset to Asset Dimensions"
              onClick={() => onChange(object.id, { width: undefined, height: undefined })}
              disabled={object.locked || (object.width === undefined && object.height === undefined)}
            >
              x
            </button>
          </div>
        )}
      </div>

      <div className="inspector-section">
        <label className="full-width-label">
          <span>Layer</span>
          <select
            value={object.layerId}
            disabled={object.locked}
            onChange={(e: ChangeEvent<HTMLSelectElement>) =>
              onChange(object.id, { layerId: e.target.value })
            }
          >
            {layers.map((layer) => (
              <option key={layer.id} value={layer.id}>
                {layer.name}
              </option>
            ))}
          </select>
        </label>
      </div>

      {asset?.backSrc && (
        <div className="inspector-section">
          <div className="inspector-row spread">
            <span className="label-text">Side: <strong>{object.side === "front" ? "Front" : "Back"}</strong></span>
            <button
              className="secondary icon-text-button"
              disabled={object.locked}
              onClick={() =>
                onChange(object.id, { side: object.side === "front" ? "back" : "front" })
              }
              title="Flip this card/token to show the other side"
            >
              <RefreshCw size={14} />
              Flip
            </button>
          </div>
        </div>
      )}

      {object.kind === "dice" && (
        <div className="inspector-section">
          <div className="inspector-row spread">
            <span className="label-text">Side: <strong>{(object.currentSide || 0) + 1}</strong></span>
            <button
              className="secondary icon-text-button"
              onClick={() => onDiceRoll?.([object.id])}
              disabled={object.isRolling}
              title="Roll this die to get a random result"
            >
              <Dices size={14} /> {object.isRolling ? "Rolling..." : "Roll"}
            </button>
          </div>
        </div>
      )}

      {(object.kind === 'card' || object.kind === 'token') && onMoveToHand && (
        <div className="inspector-section">
          <h3>Actions</h3>
          <button className="primary full-width" onClick={() => onMoveToHand(object.id)}>
            <Hand size={16} />
            Place Straight to Hand
          </button>
        </div>
      )}

      {object.kind === "deck" && (
        <div className="inspector-section deck-controls">
          <div className="inspector-row spread">
            <span className="label-text">Cards: <strong>{object.cards.length}</strong></span>
          </div>
          <div className="inspector-row">
            <label className="compact-label">
              <span>Off X</span>
              <input
                type="number"
                className="compact-input"
                value={object.cardOffset?.x || 0}
                disabled={object.locked}
                onChange={(e) => onChange(object.id, {
                  cardOffset: { x: Number(e.target.value), y: object.cardOffset?.y || 0 }
                })}
                onBlur={(e) => onChange(object.id, {
                  cardOffset: { x: Number(e.target.value), y: object.cardOffset?.y || 0 }
                })}
              />
            </label>
            <label className="compact-label">
              <span>Off Y</span>
              <input
                type="number"
                className="compact-input"
                value={object.cardOffset?.y || 0}
                disabled={object.locked}
                onChange={(e) => onChange(object.id, {
                  cardOffset: { x: object.cardOffset?.x || 0, y: Number(e.target.value) }
                })}
                onBlur={(e) => onChange(object.id, {
                  cardOffset: { x: object.cardOffset?.x || 0, y: Number(e.target.value) }
                })}
              />
            </label>
          </div>
          <div className="inspector-row">
            <button className="secondary icon-text-button" onClick={() => onDeckDraw?.(object.id)} title="Draw the top card from the deck">
              <ArrowRightLeft size={14} /> Draw
            </button>
            <button className="secondary icon-text-button" onClick={() => onDeckDrawToHand?.(object.id)} title="Draw card directly to your hand">
              <Hand size={14} /> To Hand
            </button>
          </div>
          <div className="inspector-row">
            <button className="secondary icon-text-button" onClick={() => onDeckShuffle?.(object.id)} title="Randomize the order of cards in the deck">
              <Layers size={14} /> Shuffle
            </button>
            <button className="secondary icon-text-button" onClick={() => onDeckFlipStack?.(object.id)} title="Flip entire deck over">
              <RefreshCw size={14} /> Flip Stack
            </button>
          </div>

          <div className="inspector-row" style={{ marginTop: "8px" }}>
            <button
              className="secondary icon-text-button full-width"
              onClick={() => onShowDeckList?.(object.id)}
              title="View all cards in the deck"
            >
              <Layers size={14} /> Show Card List
            </button>
          </div>

          <p className="help-text">
            Select card + deck in Objects panel to stack.
          </p>
        </div>
      )}

      <div className="inspector-section no-border">
        <button className="danger icon-text-button full-width" onClick={() => onDelete(object.id)} title="Permanently remove this object from the board">
          <Trash2 size={14} /> Remove Object
        </button>
      </div>
    </div>
  );
};

export default ObjectInspector;
