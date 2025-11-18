import { useEffect, useMemo, useState } from "react";
import CanvasSurface from "./components/CanvasSurface";
import AssetLibrary from "./components/AssetLibrary";
import LayerPanel from "./components/LayerPanel";
import ObjectPanel from "./components/ObjectPanel";
import ObjectInspector from "./components/ObjectInspector";
import type { Asset, BoardState, GameObject, Layer } from "./types";

type PanelVisibility = {
  assets: boolean;
  layers: boolean;
  objects: boolean;
  inspector: boolean;
};

type AssetImageSet = {
  front: HTMLImageElement;
  back?: HTMLImageElement;
};

const DEFAULT_LAYERS: Layer[] = [
  { id: "background", name: "Background", order: 0, visible: true },
  { id: "tokens", name: "Tokens", order: 1, visible: true },
  { id: "effects", name: "Effects", order: 2, visible: true },
];

const centerCanvas = { x: 600, y: 400 };
const MIN_ZOOM = 0.5;
const MAX_ZOOM = 2.5;
const ZOOM_STEP = 0.1;
const BOARD_STATE_ENDPOINT = "/api/board-state";
const SAVE_DEBOUNCE_MS = 400;

const createDefaultLayers = () => DEFAULT_LAYERS.map((layer) => ({ ...layer }));
const sanitizeLayers = (incoming?: Layer[]) => {
  if (!Array.isArray(incoming) || !incoming.length) {
    return createDefaultLayers();
  }
  return incoming.map((layer) => ({ ...layer }));
};

function App() {
  const [assets, setAssets] = useState<Asset[]>([]);
  const [assetImages, setAssetImages] = useState<Record<string, AssetImageSet>>({});
  const [layers, setLayers] = useState<Layer[]>(createDefaultLayers);
  const [objects, setObjects] = useState<GameObject[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [panelVisibility, setPanelVisibility] = useState<PanelVisibility>({
    assets: true,
    layers: true,
    objects: true,
    inspector: true,
  });
  const [boardLoaded, setBoardLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const loadBoardState = async () => {
      try {
        const response = await fetch(BOARD_STATE_ENDPOINT);
        if (!response.ok) {
          throw new Error(`Failed to load board state: ${response.status}`);
        }
        const payload: Partial<BoardState> = await response.json();
        if (cancelled) return;
        if (Array.isArray(payload.objects)) {
          setObjects(payload.objects);
        }
        if (typeof payload.selectedId === "string" || payload.selectedId === null) {
          setSelectedId(payload.selectedId);
        }
        if (typeof payload.zoom === "number") {
          setZoom(payload.zoom);
        }
        setLayers(sanitizeLayers(payload.layers));
      } catch (error) {
        console.error(error);
        if (!cancelled) {
          setLoadError("Failed to load shared board state. Using defaults until the server is reachable.");
        }
      } finally {
        if (!cancelled) {
          setBoardLoaded(true);
        }
      }
    };

    loadBoardState();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    fetch("/assets/manifest.json")
      .then((res) => res.json())
      .then((data: Asset[]) => {
        setAssets(data);
      })
      .catch((err) => console.error("Failed to load asset manifest", err));
  }, []);

  useEffect(() => {
    const map: Record<string, AssetImageSet> = {};
    assets.forEach((asset: Asset) => {
      const front = new Image();
      front.src = asset.src;
      const pair: AssetImageSet = { front };
      if (asset.backSrc) {
        const back = new Image();
        back.src = asset.backSrc;
        pair.back = back;
      }
      map[asset.id] = pair;
    });
    setAssetImages(map);
  }, [assets]);

  useEffect(() => {
    if (!boardLoaded) return;

    let cancelled = false;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => {
      const payload: BoardState = {
        objects,
        layers,
        selectedId,
        zoom,
      };

      fetch(BOARD_STATE_ENDPOINT, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      })
        .then((res) => {
          if (!res.ok) {
            throw new Error(`Failed to sync board: ${res.status}`);
          }
          if (!cancelled) {
            setSyncError(null);
          }
        })
        .catch((error) => {
          if (controller.signal.aborted) {
            return;
          }
          console.error(error);
          if (!cancelled) {
            setSyncError("Unable to reach the board server. Changes will sync when the connection returns.");
          }
        });
    }, SAVE_DEBOUNCE_MS);

    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [objects, layers, selectedId, zoom, boardLoaded]);

  const layerMap = useMemo(
    () =>
      layers.reduce<Record<string, Layer>>((acc, layer: Layer) => {
        acc[layer.id] = layer;
        return acc;
      }, {}),
    [layers]
  );

  const assetMap = useMemo(
    () =>
      assets.reduce<Record<string, Asset>>((acc: Record<string, Asset>, asset: Asset) => {
        acc[asset.id] = asset;
        return acc;
      }, {}),
    [assets]
  );

  const sortedLayers = useMemo(
    () => [...layers].sort((a, b) => a.order - b.order),
    [layers]
  );

  const addObject = (assetId: string, targetLayer?: string) => {
    const asset = assets.find((a: Asset) => a.id === assetId);
    if (!asset) return;
    const newId = crypto.randomUUID();
    setObjects((prev: GameObject[]) => {
      const next: GameObject[] = [
        ...prev,
        {
          id: newId,
          assetId: asset.id,
          x: centerCanvas.x,
          y: centerCanvas.y,
          rotation: 0,
          scale: 1,
          layerId: targetLayer ?? "tokens",
          order: prev.length,
          side: "front",
        },
      ];
      return next.map((obj, idx) => ({ ...obj, order: idx }));
    });
    setSelectedId(newId);
  };

  const updateObject = (objectId: string, patch: Partial<GameObject>) => {
    setObjects((prev: GameObject[]) => {
      const next = prev.map((obj) => (obj.id === objectId ? { ...obj, ...patch } : obj));
      if (patch.layerId) {
        const idx = next.findIndex((obj) => obj.id === objectId);
        if (idx > -1) {
          const [item] = next.splice(idx, 1);
          next.push(item);
        }
      }
      return next.map((obj, idx) => ({ ...obj, order: idx }));
    });
  };

  const deleteObject = (objectId: string) => {
    setObjects((prev: GameObject[]) =>
      prev
        .filter((obj) => obj.id !== objectId)
        .map((obj, idx) => ({ ...obj, order: idx }))
    );
    setSelectedId((current: string | null) => (current === objectId ? null : current));
  };

  const nudgeObjectOrder = (objectId: string, delta: number) => {
    setObjects((prev: GameObject[]) => {
      const arr = [...prev];
      const idx = arr.findIndex((o) => o.id === objectId);
      if (idx === -1) return prev;
      const layerId = arr[idx].layerId;
      let target = idx + delta;
      while (target >= 0 && target < arr.length && arr[target].layerId !== layerId) {
        target += delta;
      }
      if (target < 0 || target >= arr.length) return prev;
      const temp = arr[idx];
      arr[idx] = arr[target];
      arr[target] = temp;
      return arr.map((obj, order) => ({ ...obj, order }));
    });
  };

  const toggleLayerVisibility = (layerId: string) => {
    setLayers((prev: Layer[]) =>
      prev.map((layer) =>
        layer.id === layerId ? { ...layer, visible: !layer.visible } : layer
      )
    );
  };

  const moveLayer = (layerId: string, delta: number) => {
    setLayers((prev: Layer[]) => {
      const ordered = [...prev].sort((a, b) => a.order - b.order);
      const idx = ordered.findIndex((l) => l.id === layerId);
      const target = idx + delta;
      if (idx === -1 || target < 0 || target >= ordered.length) return prev;
      const temp = ordered[idx];
      ordered[idx] = ordered[target];
      ordered[target] = temp;
      return ordered.map((layer, order) => ({ ...layer, order }));
    });
  };

  const selectedObject = objects.find((obj: GameObject) => obj.id === selectedId) || null;
  const sidebarVisible = panelVisibility.layers || panelVisibility.objects || panelVisibility.inspector;

  const clampZoom = (value: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, value));
  const setZoomClamped = (value: number) => setZoom(clampZoom(Number(value.toFixed(2))));
  const nudgeZoom = (delta: number) => setZoom((current) => clampZoom(Number((current + delta).toFixed(2))));
  const togglePanel = (panel: keyof PanelVisibility) =>
    setPanelVisibility((prev) => ({
      ...prev,
      [panel]: !prev[panel],
    }));

  return (
    <div className="app-shell">
      {panelVisibility.assets ? (
        <div className="panel asset-library">
          <h2>Asset Library</h2>
          <AssetLibrary assets={assets} onAdd={addObject} />
        </div>
      ) : null}

      <div className="panel canvas-panel">
        <h2>Game Canvas</h2>
        <div className="visibility-controls">
          <span>Panels:</span>
          <button
            className={`toggle-button ${panelVisibility.assets ? "active" : ""}`}
            aria-pressed={panelVisibility.assets}
            onClick={() => togglePanel("assets")}
          >
            {panelVisibility.assets ? "Hide Assets" : "Show Assets"}
          </button>
          <button
            className={`toggle-button ${panelVisibility.layers ? "active" : ""}`}
            aria-pressed={panelVisibility.layers}
            onClick={() => togglePanel("layers")}
          >
            {panelVisibility.layers ? "Hide Layers" : "Show Layers"}
          </button>
          <button
            className={`toggle-button ${panelVisibility.objects ? "active" : ""}`}
            aria-pressed={panelVisibility.objects}
            onClick={() => togglePanel("objects")}
          >
            {panelVisibility.objects ? "Hide Objects" : "Show Objects"}
          </button>
          <button
            className={`toggle-button ${panelVisibility.inspector ? "active" : ""}`}
            aria-pressed={panelVisibility.inspector}
            onClick={() => togglePanel("inspector")}
          >
            {panelVisibility.inspector ? "Hide Inspector" : "Show Inspector"}
          </button>
        </div>
        {!boardLoaded ? <p className="status-text">Loading shared board…</p> : null}
        {loadError ? <p className="status-text error">{loadError}</p> : null}
        {syncError ? <p className="status-text error">{syncError}</p> : null}
        <div className="zoom-controls">
          <button className="secondary" onClick={() => nudgeZoom(-ZOOM_STEP)}>
            -
          </button>
          <input
            type="range"
            min={MIN_ZOOM}
            max={MAX_ZOOM}
            step={0.1}
            value={zoom}
            onChange={(e) => setZoomClamped(Number(e.target.value))}
          />
          <span className="zoom-label">{Math.round(zoom * 100)}%</span>
          <button className="secondary" onClick={() => nudgeZoom(ZOOM_STEP)}>
            +
          </button>
        </div>
        <div className="canvas-wrapper">
          <CanvasSurface
            assetMap={assetMap}
            assetImages={assetImages}
            objects={objects}
            layers={layers}
            selectedId={selectedId}
            zoom={zoom}
            minZoom={MIN_ZOOM}
            maxZoom={MAX_ZOOM}
            onSelect={setSelectedId}
            onUpdateObject={updateObject}
            onZoomChange={setZoomClamped}
          />
        </div>
      </div>

      {sidebarVisible ? (
        <div className="panel panel-divider">
          {panelVisibility.layers ? (
            <div className="layer-panel">
              <h3>Layers</h3>
              <LayerPanel
                layers={sortedLayers}
                onToggle={toggleLayerVisibility}
                onMove={moveLayer}
              />
            </div>
          ) : null}
          {panelVisibility.objects ? (
            <div className="object-panel">
              <h3>Objects</h3>
              <ObjectPanel
                objects={objects}
                layers={layerMap}
                assets={assetMap}
                selectedId={selectedId}
                onSelect={setSelectedId}
                onDelete={deleteObject}
                onNudgeOrder={nudgeObjectOrder}
              />
            </div>
          ) : null}
          {panelVisibility.inspector ? (
            <div className="object-panel">
              <h3>Inspector</h3>
              <ObjectInspector
                object={selectedObject}
                layers={sortedLayers}
                assets={assetMap}
                onChange={updateObject}
                onDelete={deleteObject}
              />
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

export default App;
