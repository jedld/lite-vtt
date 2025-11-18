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
        <div className="layer-row" key={layer.id}>
          <div>
            <strong>{layer.name}</strong>
            <p style={{ margin: 0, fontSize: "0.75rem", color: "#94a3b8" }}>
              Order {layer.order}
            </p>
          </div>
          <div className="controls-inline">
            <button
              className="secondary"
              onClick={() => onToggle(layer.id)}
              title="Toggle visibility"
            >
              {layer.visible ? "Hide" : "Show"}
            </button>
            <button
              className="secondary"
              onClick={() => onMove(layer.id, -1)}
              disabled={index === 0}
            >
              ↑
            </button>
            <button
              className="secondary"
              onClick={() => onMove(layer.id, 1)}
              disabled={index === layers.length - 1}
            >
              ↓
            </button>
          </div>
        </div>
      ))}
    </div>
  );
};

export default LayerPanel;
