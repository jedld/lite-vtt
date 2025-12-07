import { ArrowDown, ArrowUp, Eye, EyeOff } from "lucide-react";
import type { Layer } from "../types";

type Props = {
  layers: Layer[];
  onToggle: (layerId: string) => void;
  onMove: (layerId: string, delta: number) => void;
};

const LayerPanel = ({ layers, onToggle, onMove }: Props) => {
  return (
    <div className="layer-list">
      {layers.map((layer: Layer, index: number) => (
        <div className="layer-row compact" key={layer.id}>
          <div className="layer-info">
            <strong>{layer.name}</strong>
            <span className="meta-badge">Ord {layer.order}</span>
          </div>
          
          <div className="layer-actions">
            <button
              className={`icon-only ${layer.visible ? "secondary" : ""}`}
              onClick={() => onToggle(layer.id)}
              title={layer.visible ? "Hide Layer" : "Show Layer"}
            >
              {layer.visible ? <Eye size={14} /> : <EyeOff size={14} />}
            </button>
            
            <div className="action-group">
              <button
                className="icon-only secondary"
                onClick={() => onMove(layer.id, -1)}
                disabled={index === 0}
                title="Move Up"
              >
                <ArrowUp size={14} />
              </button>
              <button
                className="icon-only secondary"
                onClick={() => onMove(layer.id, 1)}
                disabled={index === layers.length - 1}
                title="Move Down"
              >
                <ArrowDown size={14} />
              </button>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
};

export default LayerPanel;
