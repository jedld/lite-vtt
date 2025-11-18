export type Asset = {
  id: string;
  name: string;
  src: string;
  backSrc?: string;
  tags?: string[];
  width: number;
  height: number;
  anchorX: number;
  anchorY: number;
};

export type Layer = {
  id: string;
  name: string;
  order: number;
  visible: boolean;
};

export type GameObject = {
  id: string;
  assetId: string;
  x: number;
  y: number;
  rotation: number; // radians
  scale: number;
  layerId: string;
  order: number;
  side: "front" | "back";
};

export type PointerState = {
  type: "move" | "rotate";
  objectId: string;
  offsetX?: number;
  offsetY?: number;
  pivotX?: number;
  pivotY?: number;
  startAngle?: number;
};

export type AssetManifest = Asset[];

export type BoardState = {
  objects: GameObject[];
  layers: Layer[];
  selectedId: string | null;
  zoom: number;
};
