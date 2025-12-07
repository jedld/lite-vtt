export type Game = {
  id: number;
  name: string;
  description?: string;
};

export type Asset = {
  id: string;
  name: string;
  src?: string;  // Optional if frontColor is set
  srcLow?: string;
  srcMedium?: string;
  backSrc?: string;
  backSrcLow?: string;
  backSrcMedium?: string;
  thumbnailSrc?: string;
  frontColor?: string;  // CSS color for solid color front
  backColor?: string;   // CSS color for solid color back
  tags?: string[];
  width: number;
  height: number;
  anchorX: number;
  anchorY: number;
  diceSides?: Array<{ src?: string; label?: string }>;
  emptyDeckSrc?: string;
  emptyDeckColor?: string; // CSS color for empty deck
  cardOffset?: { x: number; y: number };
  game?: string; // Legacy: Display name
  gameId?: number; // New: relational ID
  type?: 'image' | 'dice' | 'deck';
  cards?: string[]; // List of asset IDs for pre-built decks
};

export type Layer = {
  id: string;
  name: string;
  order: number;
  visible: boolean;
};

export type GameObjectKind = "token" | "card" | "deck" | "text" | "dice" | "rect";

export type CardSnapshot = {
  id: string;
  kind: "card" | "token";
  assetId: string;
  rotation: number;
  scale: number;
  layerId: string;
  side: "front" | "back";
};

export type BaseObject = {
  id: string;
  kind: GameObjectKind;
  x: number;
  y: number;
  rotation: number; // radians
  scale: number;
  width?: number; // Override asset width
  height?: number; // Override asset height
  layerId: string;
  order: number;
  side: "front" | "back";
  groupId?: string | null;
  locked?: boolean;
  label?: string;
  labelPosition?: "above" | "below";
  labelFontSize?: number;
  labelFontFamily?: string;
  labelPadding?: number;
  labelColor?: string;
  labelBackgroundColor?: string;
  inHand?: string | null; // userId of the player holding this object
  handMarked?: boolean; // Whether card is marked (raised) in hand for organization
  tapped?: boolean; // Whether object is tapped (rotated 90 degrees)
  _v?: number; // Version number for conflict detection
};

export type WithAsset = {
  assetId: string;
};

export type TokenObject = BaseObject & WithAsset & { kind: "token" };
export type CardObject = BaseObject & WithAsset & { kind: "card" };
export type DeckObject = BaseObject & WithAsset & {
  kind: "deck";
  cards: CardSnapshot[];
  cardOffset?: { x: number; y: number };
  shufflingUntil?: number;
};

export type DiceObject = BaseObject & WithAsset & {
  kind: "dice";
  currentSide: number;
  isRolling?: boolean;
  rollingStart?: number;
  rollingDuration?: number;
};

export type TextObject = BaseObject & {
  kind: "text";
  text: string;
  width: number;
  height: number;
  fontSize: number;
  fontFamily: string;
  textColor: string;
  backgroundColor: string;
  borderColor: string;
  borderWidth: number;
  padding: number;
  textAlign: "left" | "center" | "right";
};

export type RectObject = BaseObject & {
  kind: "rect";
  width: number;
  height: number;
  fillColor: string;
  strokeColor: string;
  strokeWidth: number;
  strokeStyle: "solid" | "dashed" | "dotted";
  opacity: number;
  cornerRadius: number;
};

export type GameObject = TokenObject | CardObject | DeckObject | TextObject | DiceObject | RectObject;

export type Bookmark = {
  id: string;
  name: string;
  objectId: string;
  label: string;
  zoom: number;
  boardRotation: number;
  hotkey?: string;
};

export type PointerState =
  | {
    type: "move";
    members: Array<{
      objectId: string;
      offsetX: number;
      offsetY: number;
    }>;
  }
  | {
    type: "rotate";
    members: Array<{
      objectId: string;
      startX: number;
      startY: number;
      startRotation: number;
    }>;
    pivotX: number;
    pivotY: number;
    startAngle: number;
  }
  | {
    type: "pan";
    pointerId: number;
    lastClientX: number;
    lastClientY: number;
  }
  | {
    type: "rotate-board";
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startRotation: number;
    startPan: { x: number; y: number };
  }
  | {
    type: "box-select";
    startX: number;
    startY: number;
    currentX: number;
    currentY: number;
  }
  | {
    type: "draw-rect";
    startX: number;
    startY: number;
    currentX: number;
    currentY: number;
  }
  | {
    type: "resize-rect";
    objectId: string;
    handle: "nw" | "ne" | "sw" | "se" | "n" | "s" | "e" | "w";
    startX: number;
    startY: number;
    startWidth: number;
    startHeight: number;
    startObjX: number;
    startObjY: number;
  };

export type AssetManifest = Asset[];

export type BoardState = {
  objects: GameObject[];
};

export type BoardPatch = {
  upserts: Partial<GameObject>[];
  deletions: string[];
  opId?: string;
  baseVersions?: Record<string, number>; // Object ID -> base version when client started editing
};

export type ViewUtils = {
  getCenter: () => { x: number; y: number } | null;
  getViewportBounds: () => { x: number; y: number; width: number; height: number } | null;
  screenToBoard: (x: number, y: number) => { x: number; y: number } | null;
  boardToScreen: (x: number, y: number) => { x: number; y: number } | null;
  takeScreenshot: () => void;
};

export type UserSelection = {
  userId: string;
  username: string;
  selectedIds: string[];
  color: string;
};

export type Room = {
  id: number;
  label: string;
  description?: string;
  allowed_games: string[];
  scaleFactor: number;
  created_by?: number;
  created_at: string;
  updated_at: string;
  enableTapping: boolean;
};
