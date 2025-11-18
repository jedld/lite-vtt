import type { Asset, GameObject, Layer } from "../types";

type Props = {
  objects: GameObject[];
  layers: Record<string, Layer>;
  assets: Record<string, Asset>;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onDelete: (id: string) => void;
  onNudgeOrder: (id: string, delta: number) => void;
};

const ObjectPanel = ({
  objects,
  layers,
  assets,
  selectedId,
  onSelect,
  onDelete,
  onNudgeOrder,
}: Props) => {
  if (!objects.length) {
    return <p>No objects on canvas yet.</p>;
  }

  return (
    <div className="object-list">
      {objects.map((object: GameObject) => (
        <div
          className={`object-row ${selectedId === object.id ? "active" : ""}`}
          key={object.id}
        >
          <div style={{ flex: 1 }}>
            <strong>{assets[object.assetId]?.name ?? object.assetId}</strong>
            <p style={{ margin: 0, fontSize: "0.75rem", color: "#94a3b8" }}>
              Layer: {layers[object.layerId]?.name ?? object.layerId}
            </p>
            <p style={{ margin: 0, fontSize: "0.75rem", color: "#94a3b8" }}>
              Side: {object.side === "front" ? "Front" : "Back"}
            </p>
          </div>
          <div className="controls-inline">
            <button className="secondary" onClick={() => onSelect(object.id)}>
              Select
            </button>
            <button
              className="secondary"
              onClick={() => onNudgeOrder(object.id, -1)}
              title="Send backward"
            >
              ←
            </button>
            <button
              className="secondary"
              onClick={() => onNudgeOrder(object.id, 1)}
              title="Bring forward"
            >
              →
            </button>
            <button className="secondary" onClick={() => onDelete(object.id)}>
              Delete
            </button>
          </div>
        </div>
      ))}
    </div>
  );
};

export default ObjectPanel;
