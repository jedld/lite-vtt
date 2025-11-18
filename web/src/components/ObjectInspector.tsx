import { type ChangeEvent } from "react";
import type { Asset, GameObject, Layer } from "../types";

type Props = {
  object: GameObject | null;
  layers: Layer[];
  assets: Record<string, Asset>;
  onChange: (id: string, patch: Partial<GameObject>) => void;
  onDelete: (id: string) => void;
};

const ObjectInspector = ({ object, layers, assets, onChange, onDelete }: Props) => {
  if (!object) {
    return <p>Select an object to edit its properties.</p>;
  }

  const rotationDeg = Math.round((object.rotation * 180) / Math.PI);
  const asset = assets[object.assetId];

  return (
    <div className="object-list" style={{ gap: "0.75rem" }}>
      <label>
        Position (x / y)
        <div className="controls-inline">
          <input
            type="number"
            value={Math.round(object.x)}
            onChange={(e: ChangeEvent<HTMLInputElement>) =>
              onChange(object.id, { x: Number(e.target.value) })
            }
          />
          <input
            type="number"
            value={Math.round(object.y)}
            onChange={(e: ChangeEvent<HTMLInputElement>) =>
              onChange(object.id, { y: Number(e.target.value) })
            }
          />
        </div>
      </label>

      <label>
        Rotation (deg)
        <input
          type="number"
          value={rotationDeg}
          onChange={(e: ChangeEvent<HTMLInputElement>) =>
            onChange(object.id, { rotation: (Number(e.target.value) * Math.PI) / 180 })
          }
        />
      </label>

      <label>
        Scale
        <input
          type="number"
          min={0.2}
          max={3}
          step={0.1}
          value={object.scale.toFixed(2)}
          onChange={(e: ChangeEvent<HTMLInputElement>) =>
            onChange(object.id, { scale: Number(e.target.value) })
          }
        />
      </label>

      {asset?.backSrc ? (
        <label>
          Token side
          <div className="controls-inline">
            <span className="zoom-label" style={{ width: "auto" }}>
              {object.side === "front" ? "Front" : "Back"}
            </span>
            <button
              className="secondary"
              onClick={() =>
                onChange(object.id, { side: object.side === "front" ? "back" : "front" })
              }
            >
              Flip to {object.side === "front" ? "Back" : "Front"}
            </button>
          </div>
        </label>
      ) : null}

      <label>
        Layer
        <select
          value={object.layerId}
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

      <button className="secondary" onClick={() => onDelete(object.id)}>
        Remove from canvas
      </button>
    </div>
  );
};

export default ObjectInspector;
