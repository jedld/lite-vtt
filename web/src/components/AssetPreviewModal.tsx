import { useEffect, useState } from "react";
import type { Asset } from "../types";

type Props = {
  asset: Asset | null;
  isOpen: boolean;
  onClose: () => void;
  initialSide?: "front" | "back" | number;
  onBroadcast?: (assetId: string, side: "front" | "back" | number) => void;
};

const AssetPreviewModal = ({ asset, isOpen, onClose, initialSide, onBroadcast }: Props) => {
  const [side, setSide] = useState<"front" | "back" | number>(initialSide ?? "front");

  useEffect(() => {
    setSide(initialSide ?? "front");
  }, [asset?.id, isOpen, initialSide]);

  if (!isOpen || !asset) {
    return null;
  }

  const hasBack = Boolean(asset.backSrc);
  const isDice = Boolean(asset.diceSides && asset.diceSides.length > 0);
  
  let imageSrc = asset.src;
  let sideLabel = "Front";

  if (typeof side === 'number' && isDice && asset.diceSides) {
      const diceSide = asset.diceSides[side];
      if (diceSide && diceSide.src) {
          imageSrc = diceSide.src;
          sideLabel = diceSide.label || `Side ${side + 1}`;
      }
  } else if (side === "back" && hasBack) {
      imageSrc = asset.backSrc ?? asset.src;
      sideLabel = "Back";
  } else {
      sideLabel = "Front";
  }

  return (
    <div className="asset-preview-overlay" role="dialog" aria-modal="true">
      <div className="asset-preview-modal">
        <div className="asset-preview-header">
          <div>
            <strong>{asset.name}</strong>
            <p style={{ margin: 0, fontSize: "0.85rem", color: "#94a3b8" }}>
              {asset.width}×{asset.height}px · {sideLabel}
            </p>
          </div>
          <div className="controls-inline">
            {onBroadcast ? (
              <button
                className="secondary"
                onClick={() => onBroadcast(asset.id, side)}
                title="Show to everyone"
              >
                Broadcast
              </button>
            ) : null}
            {hasBack && !isDice ? (
              <button
                className="secondary"
                onClick={() => setSide((current) => (current === "front" ? "back" : "front"))}
              >
                View {side === "front" ? "Back" : "Front"}
              </button>
            ) : null}
            <button onClick={onClose}>Close</button>
          </div>
        </div>
        <div className="asset-preview-body">
          <img src={imageSrc} alt={`${asset.name} (${sideLabel})`} />
        </div>
      </div>
    </div>
  );
};

export default AssetPreviewModal;
