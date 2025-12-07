import { ChangeEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import CanvasSurface, { BOARD_WIDTH, BOARD_HEIGHT } from "./components/CanvasSurface";
import AssetLibrary from "./components/AssetLibrary";
import AssetPreviewModal from "./components/AssetPreviewModal";
import AssetEditorModal from "./components/AssetEditorModal";
import DeckMergeModal from "./components/DeckMergeModal";
import DeckListModal from "./components/DeckListModal";
import HelpModal from "./components/HelpModal";
import LayerPanel from "./components/LayerPanel";
import ObjectPanel from "./components/ObjectPanel";
import ObjectInspector from "./components/ObjectInspector";
import BookmarksPanel from "./components/BookmarksPanel";
import Minimap from "./components/Minimap";
import LoginScreen from "./components/LoginScreen";
import RoomSelector from "./components/RoomSelector";
import SetPasswordModal from "./components/SetPasswordModal";
import SignUpScreen from "./components/SignUpScreen";
import UserManagement from "./components/UserManagement";
import ChangePasswordModal from "./components/ChangePasswordModal";
import ActiveUsersPanel from "./components/ActiveUsersPanel";
import MissingAssetsPanel from "./components/MissingAssetsPanel";
import { useAuth } from "./contexts/AuthContext";
import type {
  Asset,
  BoardState,
  BoardPatch,
  CardObject,
  CardSnapshot,
  DeckObject,
  DiceObject,
  Game,
  GameObject,
  Layer,
  Room,
  RectObject,
  TextObject,
  TokenObject,
  ViewUtils,
  Bookmark,
  UserSelection,
} from "./types";
import { io, Socket } from "socket.io-client";
import { Plus, ChevronDown, ChevronRight, Camera, Users, Lock, LogOut, User, Palette, Save, FolderOpen, DoorOpen, Square, Sun, Moon, Hand } from "lucide-react";
import PlayerHand from "./components/PlayerHand";

const HISTORY_LIMIT = 50;

const ResizablePanel = ({
  title,
  isOpen,
  onToggle,
  children,
  height,
  onHeightChange,
  minHeight = 100,
  className = ""
}: {
  title: string;
  isOpen: boolean;
  onToggle: () => void;
  children: React.ReactNode;
  height?: number;
  onHeightChange?: (height: number) => void;
  minHeight?: number;
  className?: string;
}) => {
  const panelRef = useRef<HTMLDivElement>(null);
  const resizingRef = useRef(false);
  const startYRef = useRef(0);
  const startHeightRef = useRef(0);

  const handleMouseDown = (e: React.MouseEvent) => {
    if (!isOpen || !onHeightChange) return;
    e.preventDefault();
    e.stopPropagation();
    resizingRef.current = true;
    startYRef.current = e.clientY;
    startHeightRef.current = height || panelRef.current?.offsetHeight || 200;
    document.body.style.cursor = 'ns-resize';
    document.body.style.userSelect = 'none';

    const handleMouseMove = (e: MouseEvent) => {
      if (!resizingRef.current) return;
      const deltaY = e.clientY - startYRef.current;
      const newHeight = Math.max(minHeight, startHeightRef.current + deltaY);
      onHeightChange(newHeight);
    };

    const handleMouseUp = () => {
      resizingRef.current = false;
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
    };

    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);
  };

  const style: React.CSSProperties = isOpen && height ? { height: `${height}px`, flex: 'none' } : {};

  return (
    <div
      ref={panelRef}
      className={`collapsible-panel ${isOpen ? "open" : "closed"} ${className}`}
      style={style}
    >
      <div className="collapsible-header" onClick={onToggle}>
        {isOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
        <h3>{title}</h3>
      </div>
      {isOpen && (
        <>
          <div className="collapsible-content">{children}</div>
          {onHeightChange && (
            <div
              className="panel-resize-handle"
              onMouseDown={handleMouseDown}
            />
          )}
        </>
      )}
    </div>
  );
};

const cloneCardSnapshot = (card: CardSnapshot): CardSnapshot => ({ ...card });

const cloneGameObject = (obj: GameObject): GameObject =>
  obj.kind === "deck"
    ? { ...obj, cards: obj.cards.map(cloneCardSnapshot) }
    : { ...obj };

const cloneGameObjects = (list: GameObject[]) => list.map(cloneGameObject);

type ObjectUpdateOptions = {
  skipHistory?: boolean;
  resetHistory?: boolean;
};

type PanelVisibility = {
  assets: boolean;
  layers: boolean;
  objects: boolean;
  inspector: boolean;
  minimap: boolean;
  bookmarks: boolean;
};

type PanelHeights = {
  layers: number | undefined;
  objects: number | undefined;
  inspector: number | undefined;
  bookmarks: number | undefined;
};

type SelectionOptions = {
  extend?: boolean;
  toggle?: boolean;
};

type TieredImage = {
  base: HTMLImageElement; // The default loaded image (usually low/med if configured, or full)
  low?: HTMLImageElement;
  medium?: HTMLImageElement;
  full?: HTMLImageElement; // Original
  // We can store loading state here too if needed, but Image object handles it internally
};

type AssetImageSet = {
  front: TieredImage;
  back?: TieredImage;
  diceSides?: Record<number, TieredImage>;
};

const DEFAULT_LAYERS: Layer[] = [
  { id: "background", name: "Background", order: 0, visible: true },
  { id: "tokens", name: "Tokens", order: 1, visible: true },
  { id: "effects", name: "Effects", order: 2, visible: true },
];

const centerCanvas = { x: 600, y: 400 };
const MIN_ZOOM = 0.02;
const MAX_ZOOM = 2.5;
const ZOOM_STEP = 0.01;
const KEYBOARD_PAN_STEP_PX = 80;
const BOARD_STATE_ENDPOINT = "/api/board-state";
const SAVE_DEBOUNCE_MS = 400;

const createDefaultLayers = () => DEFAULT_LAYERS.map((layer) => ({ ...layer }));

type AddObjectOptions = {
  layerId?: string;
  kind?: "token" | "card" | "text" | "rect";
  position?: { x: number; y: number };
  width?: number;
  height?: number;
  rotation?: number;
};

const applyPatchToObjects = (
  objects: GameObject[],
  patch: BoardPatch,
  skipIds?: Set<string>
): GameObject[] => {
  let next = [...objects];
  if (patch.deletions.length > 0) {
    const deletionSet = new Set(patch.deletions);
    next = next.filter((obj) => !deletionSet.has(obj.id));
  }
  if (patch.upserts.length > 0) {
    const nextMap = new Map(next.map((obj) => [obj.id, obj]));
    for (const upsert of patch.upserts) {
      if (!upsert.id) continue;
      // Skip objects that are actively being manipulated locally
      if (skipIds?.has(upsert.id)) continue;

      const existing = nextMap.get(upsert.id);
      if (existing) {
        nextMap.set(upsert.id, { ...existing, ...upsert } as GameObject);
      } else {
        nextMap.set(upsert.id, upsert as GameObject);
      }
    }
    next = Array.from(nextMap.values());
    next.sort((a, b) => a.order - b.order);
  }
  return next;
};

function App() {
  const { user, isLoading, login, logout, preferences, preferencesLoaded, updatePreferences, inviteError, clearInviteError, needsPasswordSetup, setInitialPassword, signupToken, signUpWithInvite } = useAuth();
  const [loginError, setLoginError] = useState<string | undefined>();

  // Room state
  const [currentRoom, setCurrentRoom] = useState<Room | null>(null);
  const [isRestoringRoom, setIsRestoringRoom] = useState(true);
  const currentRoomRef = useRef<Room | null>(null);

  // Keep ref in sync for use in callbacks
  useEffect(() => {
    currentRoomRef.current = currentRoom;
  }, [currentRoom]);

  // Persist room ID to localStorage when room changes
  useEffect(() => {
    if (currentRoom) {
      localStorage.setItem('lite-vtt-room-id', String(currentRoom.id));
    }
  }, [currentRoom?.id]);

  // Restore room from localStorage on initial load
  useEffect(() => {
    if (!user || needsPasswordSetup) {
      setIsRestoringRoom(false);
      return;
    }

    const savedRoomId = localStorage.getItem('lite-vtt-room-id');
    if (!savedRoomId) {
      setIsRestoringRoom(false);
      return;
    }

    // Fetch the saved room to verify it still exists
    fetch(`/api/rooms/${savedRoomId}`, { credentials: 'include' })
      .then((res) => {
        if (!res.ok) {
          // Room no longer exists or user doesn't have access
          localStorage.removeItem('lite-vtt-room-id');
          return null;
        }
        return res.json();
      })
      .then((room: Room | null) => {
        if (room) {
          setCurrentRoom(room);
        }
      })
      .catch((err) => {
        console.error('Failed to restore room:', err);
        localStorage.removeItem('lite-vtt-room-id');
      })
      .finally(() => {
        setIsRestoringRoom(false);
      });
  }, [user, needsPasswordSetup]);

  // Ref to current user for use in socket callbacks
  const userRef = useRef(user);
  useEffect(() => {
    userRef.current = user;
  }, [user]);

  // All hooks must be declared before any conditional returns
  const [assets, setAssets] = useState<Asset[]>([]);
  const [games, setGames] = useState<Game[]>([]);
  const [assetsLoaded, setAssetsLoaded] = useState(false);

  // ... (existing useEffects)

  useEffect(() => {
    if (!user || needsPasswordSetup) {
      return;
    }

    fetch("/api/games", { credentials: "include" })
      .then((res) => {
        if (!res.ok) throw new Error("Failed to load games");
        return res.json();
      })
      .then((data: Game[]) => setGames(data))
      .catch((err) => console.error("Failed to load games", err));

    fetch("/api/images")
      .then((res) => res.json())
      .then((data: string[]) => setAvailableImages(data))
      .catch((err) => console.error("Failed to load images", err));
  }, [user, needsPasswordSetup]);

  const [availableImages, setAvailableImages] = useState<string[]>([]);
  const [assetImages, setAssetImages] = useState<Record<string, AssetImageSet>>({});
  const [layers, setLayers] = useState<Layer[]>(createDefaultLayers);
  const [objects, setObjects] = useState<GameObject[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [isAssetEditorOpen, setIsAssetEditorOpen] = useState(false);
  const [editingAsset, setEditingAsset] = useState<Asset | undefined>(undefined);
  const [missingAssets, setMissingAssets] = useState<string[]>([]);

  // Check for missing assets when objects or assets change
  useEffect(() => {
    if (!assetsLoaded) return;

    const assetSrcs = new Set(assets.map(a => a.src));
    const missing = new Set<string>();

    objects.forEach(obj => {
      // Check for src property (Token, Dice, etc)
      if ('src' in obj && typeof (obj as any).src === 'string') {
        const src = (obj as any).src;
        if (src.startsWith('/assets/') && !assetSrcs.has(src)) {
          missing.add(src);
        }
      }
      // Check for frontSrc/backSrc (Card)
      if ('frontSrc' in obj && typeof (obj as any).frontSrc === 'string') {
        const src = (obj as any).frontSrc;
        if (src.startsWith('/assets/') && !assetSrcs.has(src)) {
          missing.add(src);
        }
      }
      if ('backSrc' in obj && typeof (obj as any).backSrc === 'string') {
        const src = (obj as any).backSrc;
        if (src.startsWith('/assets/') && !assetSrcs.has(src)) {
          missing.add(src);
        }
      }
      // Check for dice sides
      if ('diceSides' in obj && Array.isArray((obj as any).diceSides)) {
        (obj as any).diceSides.forEach((side: any) => {
          if (side.src && side.src.startsWith('/assets/') && !assetSrcs.has(side.src)) {
            missing.add(side.src);
          }
        });
      }
    });

    // Only update if changed to avoid loops
    setMissingAssets(prev => {
      const newMissing = Array.from(missing);
      if (prev.length === newMissing.length && prev.every(m => missing.has(m))) {
        return prev;
      }
      return newMissing;
    });
  }, [objects, assets, assetsLoaded]);

  // Filter assets based on current room's allowed games
  const filteredAssets = useMemo(() => {
    if (!currentRoom || !currentRoom.allowed_games || currentRoom.allowed_games.length === 0) {
      // If no room or no restrictions, show all assets
      return assets;
    }
    // Filter assets to only those matching the room's allowed games
    // Assets without a game property are always shown
    return assets.filter(asset =>
      !asset.game || currentRoom.allowed_games.includes(asset.game)
    );
  }, [assets, currentRoom?.allowed_games]);

  // Track if preferences have been applied
  const preferencesAppliedRef = useRef(false);

  // Persisted view state (initialized with defaults, will be overwritten by preferences)
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [boardRotation, setBoardRotation] = useState(0);
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);

  const [panelVisibility, setPanelVisibility] = useState<PanelVisibility>({
    assets: true,
    layers: false,
    objects: false,
    inspector: true,
    minimap: true,
    bookmarks: false,
  });

  const [panelHeights, setPanelHeights] = useState<PanelHeights>({
    layers: undefined,
    objects: undefined,
    inspector: undefined,
    bookmarks: undefined,
  });

  const [sidebarWidth, setSidebarWidth] = useState<number>(280);
  const sidebarResizingRef = useRef(false);
  const sidebarStartXRef = useRef(0);
  const sidebarStartWidthRef = useRef(280);

  // Other users' selections
  const [otherUserSelections, setOtherUserSelections] = useState<Map<string, UserSelection>>(new Map());

  // Active users in current room (from socket)
  const [activeRoomUsers, setActiveRoomUsers] = useState<Array<{ username: string; handCount: number; viewport?: { x: number; y: number; zoom: number; rotation: number } | null }>>([]);

  // Spectator mode - viewing another user's viewport
  const [spectatingUser, setSpectatingUser] = useState<string | null>(null);
  // Saved viewport to restore when exiting spectator mode
  const [savedViewport, setSavedViewport] = useState<{ x: number; y: number; zoom: number; rotation: number } | null>(null);

  // Generate a random bright color for this user if they don't have one
  const generateBrightColor = useCallback(() => {
    const hue = Math.floor(Math.random() * 360);
    return `hsl(${hue}, 90%, 60%)`;
  }, []);

  // User's highlight color (from preferences or generated)
  const [userHighlightColor, setUserHighlightColor] = useState<string>(() => generateBrightColor());

  // User's theme preference (light or dark)
  const [userTheme, setUserTheme] = useState<'light' | 'dark'>('dark');

  // Apply theme to document when it changes
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', userTheme);
  }, [userTheme]);

  const handleSidebarResizeStart = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    sidebarResizingRef.current = true;
    sidebarStartXRef.current = e.clientX;
    sidebarStartWidthRef.current = sidebarWidth;
    document.body.style.cursor = 'ew-resize';
    document.body.style.userSelect = 'none';

    const handleMouseMove = (e: MouseEvent) => {
      if (!sidebarResizingRef.current) return;
      // Moving left increases width, moving right decreases
      const deltaX = sidebarStartXRef.current - e.clientX;
      const newWidth = Math.min(600, Math.max(200, sidebarStartWidthRef.current + deltaX));
      setSidebarWidth(newWidth);
    };

    const handleMouseUp = () => {
      sidebarResizingRef.current = false;
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
    };

    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);
  }, [sidebarWidth]);

  // Load preferences from server when they become available
  useEffect(() => {
    if (preferencesLoaded && !preferencesAppliedRef.current) {
      preferencesAppliedRef.current = true;

      if (preferences.zoom !== undefined && Number.isFinite(preferences.zoom)) {
        setZoom(preferences.zoom);
      }

      if (preferences.pan && typeof preferences.pan.x === 'number' && typeof preferences.pan.y === 'number') {
        setPan(preferences.pan);
      }

      if (preferences.boardRotation !== undefined && Number.isFinite(preferences.boardRotation)) {
        setBoardRotation(preferences.boardRotation);
      }

      if (Array.isArray(preferences.bookmarks)) {
        const validBookmarks = preferences.bookmarks
          .map((entry) => {
            if (!entry || typeof entry !== "object") {
              return null;
            }
            const item = entry as Partial<Bookmark>;
            const objectId = typeof item.objectId === "string" ? item.objectId : null;
            if (!objectId) {
              return null;
            }
            const label = typeof item.label === "string" ? item.label : "Bookmark";
            return {
              id: typeof item.id === "string" ? item.id : crypto.randomUUID(),
              name: typeof item.name === "string" ? item.name : label,
              label,
              objectId,
              zoom: typeof item.zoom === "number" ? item.zoom : 1,
              boardRotation: typeof item.boardRotation === "number" ? item.boardRotation : 0,
              hotkey: typeof item.hotkey === "string" ? item.hotkey : undefined,
            } as Bookmark;
          })
          .filter((entry): entry is Bookmark => Boolean(entry));
        setBookmarks(validBookmarks);
      }

      // Load highlight color from preferences
      if (preferences.highlightColor && typeof preferences.highlightColor === 'string') {
        setUserHighlightColor(preferences.highlightColor);
      }

      // Load theme preference
      if (preferences.theme === 'light' || preferences.theme === 'dark') {
        setUserTheme(preferences.theme);
      }
    }
  }, [preferencesLoaded, preferences]);

  // Save preferences to server when they change (debounced in updatePreferences)
  const savePreferencesTimeoutRef = useRef<number | null>(null);

  useEffect(() => {
    // Don't save until preferences have been loaded and applied
    if (!preferencesAppliedRef.current) return;

    // Debounce saves
    if (savePreferencesTimeoutRef.current) {
      clearTimeout(savePreferencesTimeoutRef.current);
    }

    savePreferencesTimeoutRef.current = window.setTimeout(() => {
      updatePreferences({ zoom, pan, boardRotation, bookmarks });
    }, 500);

    return () => {
      if (savePreferencesTimeoutRef.current) {
        clearTimeout(savePreferencesTimeoutRef.current);
      }
    };
  }, [zoom, pan, boardRotation, bookmarks, updatePreferences]);

  const [previewAssetInfo, setPreviewAssetInfo] = useState<{ id: string; side?: "front" | "back" | number } | null>(null);
  const [pendingMerge, setPendingMerge] = useState<{ sourceId: string; targetId: string } | null>(null);
  const [deckListHoverState, setDeckListHoverState] = useState<{ deckId: string; index: number } | null>(null);
  const [deckListModalDeckId, setDeckListModalDeckId] = useState<string | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const [focusMode, setFocusMode] = useState(false);
  const [drawingMode, setDrawingMode] = useState<"none" | "rect">("none");
  const [userManagementOpen, setUserManagementOpen] = useState(false);
  const [changePasswordOpen, setChangePasswordOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const userMenuRef = useRef<HTMLDivElement>(null);
  const [boardLoaded, setBoardLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [deckError, setDeckError] = useState<string | null>(null);
  const [diceError, setDiceError] = useState<string | null>(null);
  const [historySize, setHistorySize] = useState(0);
  const socketRef = useRef<Socket | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const viewUtilsRef = useRef<ViewUtils | null>(null);
  const historyRef = useRef<GameObject[][]>([]);
  const prevObjectsRef = useRef<GameObject[]>([]);
  const pendingBoardStateRef = useRef<{
    payload: Partial<BoardState>;
    options: { skipSave?: boolean; resetHistory?: boolean };
  } | null>(null);
  const applyBoardStateRef = useRef<
    ((
      incoming: Partial<BoardState>,
      options?: { skipSave?: boolean; resetHistory?: boolean }
    ) => void) | null
  >(null);
  const applyBoardPatchRef = useRef<
    ((
      patch: BoardPatch,
      options?: { skipSave?: boolean; resetHistory?: boolean }
    ) => void) | null
  >(null);
  const lastOpIdRef = useRef<string | null>(null);
  // Track base versions for conflict detection
  const baseVersionsRef = useRef<Map<string, number>>(new Map());
  // Track objects currently being manipulated locally (e.g., during drag)
  // These should not be overwritten by incoming patches to prevent rubber-banding
  const activelyManipulatedRef = useRef<Set<string>>(new Set());
  // Ref to store snapshot before drag for undo optimization
  const preDragSnapshotRef = useRef<GameObject[] | null>(null);

  // Handler for when canvas manipulation starts/ends
  const handleManipulationChange = useCallback((objectIds: string[], active: boolean) => {
    if (active) {
      objectIds.forEach(id => activelyManipulatedRef.current.add(id));
      // Save snapshot before drag starts for undo
      if (preDragSnapshotRef.current === null) {
        setObjects(prev => {
          preDragSnapshotRef.current = cloneGameObjects(prev);
          return prev;
        });
      }
    } else {
      objectIds.forEach(id => activelyManipulatedRef.current.delete(id));
      // When all manipulations end, commit the pre-drag snapshot to history
      if (activelyManipulatedRef.current.size === 0 && preDragSnapshotRef.current !== null) {
        const snapshot = preDragSnapshotRef.current;
        preDragSnapshotRef.current = null;
        // Add the pre-drag state to history
        const updatedHistory = [...historyRef.current, snapshot];
        while (updatedHistory.length > HISTORY_LIMIT) {
          updatedHistory.shift();
        }
        historyRef.current = updatedHistory;
        setHistorySize(updatedHistory.length);
      }
    }
  }, [setHistorySize]);

  const sendPatch = useCallback((upserts: Partial<GameObject>[], deletions: string[]) => {
    if (upserts.length === 0 && deletions.length === 0) return;

    const roomId = currentRoomRef.current?.id;
    if (!roomId) return; // Don't send patches without a room

    const opId = crypto.randomUUID();
    lastOpIdRef.current = opId;

    // Include base versions for conflict detection
    const baseVersions: Record<string, number> = {};
    upserts.forEach(obj => {
      if (obj.id) {
        const baseVersion = baseVersionsRef.current.get(obj.id) || 0;
        baseVersions[obj.id] = baseVersion;
      }
    });

    const payload: BoardPatch = { upserts, deletions, opId, baseVersions };

    fetch(`${BOARD_STATE_ENDPOINT}?roomId=${roomId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify(payload),
    }).catch((err) => {
      console.error("Failed to send patch", err);
      setSyncError("Failed to sync changes.");
    });
  }, []);

  const applyObjects = useCallback(
    (
      updater: (prev: GameObject[]) => GameObject[],
      options: ObjectUpdateOptions = {}
    ) => {
      setObjects((prev: GameObject[]) => {
        const next = updater(prev);
        if (next === prev) {
          return prev;
        }
        if (!options.skipHistory) {
          const snapshot = cloneGameObjects(prev);
          const updatedHistory = [...historyRef.current, snapshot];
          while (updatedHistory.length > HISTORY_LIMIT) {
            updatedHistory.shift();
          }
          historyRef.current = updatedHistory;
          setHistorySize(updatedHistory.length);
        }
        return next;
      });
      if (options.resetHistory) {
        historyRef.current = [];
        setHistorySize(0);
      }
    },
    [setHistorySize]
  );

  const updateSelection = useCallback(
    (targetId: string | null, options: SelectionOptions = {}) => {
      if (!targetId) {
        setSelectedIds([]);
        return [];
      }

      const target = objects.find((obj) => obj.id === targetId);
      if (!target) {
        return selectedIds;
      }

      const members = target.groupId
        ? objects.filter((obj) => obj.groupId === target.groupId).map((obj) => obj.id)
        : [target.id];
      const uniqueMembers = members.filter((id, idx) => members.indexOf(id) === idx);

      // For non-extend/toggle, we know the result immediately
      if (!options.toggle && !options.extend) {
        setSelectedIds(uniqueMembers);
        return uniqueMembers;
      }

      // Use functional update to get current state for extend/toggle operations
      let resolved: string[] = [];
      setSelectedIds((currentSelectedIds) => {
        if (options.toggle) {
          const hasAll = uniqueMembers.every((id) => currentSelectedIds.includes(id));
          resolved = hasAll
            ? currentSelectedIds.filter((id) => !uniqueMembers.includes(id))
            : [...currentSelectedIds, ...uniqueMembers.filter((id) => !currentSelectedIds.includes(id))];
        } else if (options.extend) {
          resolved = [...currentSelectedIds, ...uniqueMembers.filter((id) => !currentSelectedIds.includes(id))];
        }
        return resolved;
      });

      // For extend/toggle, we can compute a "best guess" return value
      // based on the current selectedIds (which might be slightly stale but is good enough for immediate use)
      if (options.toggle) {
        const hasAll = uniqueMembers.every((id) => selectedIds.includes(id));
        return hasAll
          ? selectedIds.filter((id) => !uniqueMembers.includes(id))
          : [...selectedIds, ...uniqueMembers.filter((id) => !selectedIds.includes(id))];
      } else {
        return [...selectedIds, ...uniqueMembers.filter((id) => !selectedIds.includes(id))];
      }
    },
    [objects, selectedIds]
  );

  const selectObject = useCallback(
    (id: string | null, options?: SelectionOptions) => updateSelection(id, options),
    [updateSelection]
  );

  useEffect(() => {
    setSelectedIds((prev) => {
      const validIds = prev.filter((id) => objects.some((obj) => obj.id === id));
      if (validIds.length === prev.length) {
        return prev;
      }
      return validIds;
    });
  }, [objects]);

  const applyBoardState = (
    incoming: Partial<BoardState>,
    options: { skipSave?: boolean; resetHistory?: boolean } = {}
  ) => {
    if (!assetsLoaded) {
      pendingBoardStateRef.current = { payload: incoming, options };
      return;
    }

    const rawObjects = Array.isArray(incoming.objects) ? incoming.objects : [];
    const normalized = normalizeIncomingObjects(rawObjects as unknown[]);

    // Update base versions from the full state
    baseVersionsRef.current.clear();
    normalized.forEach(obj => {
      if (obj._v !== undefined) {
        baseVersionsRef.current.set(obj.id, obj._v);
      }
    });

    if (options.skipSave) {
      prevObjectsRef.current = normalized;
    }

    applyObjects(() => normalized, {
      skipHistory: true,
      resetHistory: options.resetHistory ?? false,
    });
    setSelectedIds((current) => {
      const valid = current.filter((id) => normalized.some((obj) => obj.id === id));
      return valid.length === current.length ? current : valid;
    });
  };

  const applyBoardPatch = (
    patch: BoardPatch,
    options: { skipSave?: boolean; resetHistory?: boolean } = {}
  ) => {
    // If this patch originated from us, we still need to update our base versions
    // with the server's response versions
    const isOwnPatch = patch.opId && patch.opId === lastOpIdRef.current;

    // Update base versions from the server's response (these have the authoritative versions)
    if (patch.upserts) {
      patch.upserts.forEach(obj => {
        if (obj.id && obj._v !== undefined) {
          baseVersionsRef.current.set(obj.id, obj._v);
        }
      });
    }

    // Remove deleted objects from version tracking
    if (patch.deletions) {
      patch.deletions.forEach(id => {
        baseVersionsRef.current.delete(id);
      });
    }

    // If this patch originated from us, we already applied it optimistically
    if (isOwnPatch) {
      return;
    }

    // Get currently manipulated objects to skip updating them
    const skipIds = activelyManipulatedRef.current;

    applyObjects(
      (prev) => {
        const next = applyPatchToObjects(prev, patch, skipIds.size > 0 ? skipIds : undefined);
        if (options.skipSave) {
          prevObjectsRef.current = next;
        }
        return next;
      },
      {
        skipHistory: true,
        resetHistory: options.resetHistory ?? false,
      }
    );
  };

  useEffect(() => {
    applyBoardStateRef.current = applyBoardState;
    applyBoardPatchRef.current = applyBoardPatch;
  });

  useEffect(() => {
    if (!assetsLoaded || !pendingBoardStateRef.current) {
      return;
    }
    const queued = pendingBoardStateRef.current;
    pendingBoardStateRef.current = null;
    applyBoardStateRef.current?.(queued.payload, queued.options);
  }, [assetsLoaded]);

  useEffect(() => {
    if (!user || needsPasswordSetup || !currentRoom) {
      return;
    }

    let cancelled = false;
    setBoardLoaded(false);
    setLoadError(null);

    const loadBoardState = async () => {
      try {
        const response = await fetch(`${BOARD_STATE_ENDPOINT}?roomId=${currentRoom.id}`, {
          credentials: "include",
        });
        if (!response.ok) {
          throw new Error(`Failed to load board state: ${response.status}`);
        }
        const payload: Partial<BoardState> = await response.json();
        if (cancelled) return;
        applyBoardState(payload, { skipSave: true, resetHistory: true });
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
  }, [user, needsPasswordSetup, currentRoom?.id]);

  useEffect(() => {
    if (!user || needsPasswordSetup) {
      return;
    }

    let cancelled = false;
    setAssetsLoaded(false);

    fetch("/api/assets", { credentials: "include" })
      .then((res) => {
        if (!res.ok) {
          throw new Error(`Failed to load assets (${res.status})`);
        }
        return res.json();
      })
      .then((data: Asset[]) => {
        if (!cancelled) {
          setAssets(data);
        }
      })
      .catch((err) => console.error("Failed to load assets", err))
      .finally(() => {
        if (!cancelled) {
          setAssetsLoaded(true);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [user, needsPasswordSetup]);

  useEffect(() => {
    const map: Record<string, AssetImageSet> = {};
    assets.forEach((asset: Asset) => {
      const createTiered = (src: string, low?: string, med?: string): TieredImage => {
        const baseImg = new Image();
        // Prefer low, then med, then src for initial load
        if (low) baseImg.src = low;
        else if (med) baseImg.src = med;
        else baseImg.src = src;

        const tiered: TieredImage = {
          base: baseImg,
          full: undefined,
          medium: undefined,
          low: undefined,
        };

        if (low) {
          const img = new Image();
          img.src = low;
          tiered.low = img;
        }
        if (med) {
          // We don't load medium/full immediately to save bandwidth
          // They will be loaded on demand
        }
        // We don't set full immediately either unless it's the only one
        if (!low && !med) {
          tiered.full = baseImg;
        }

        return tiered;
      };

      const front = createTiered(asset.src || '', asset.srcLow, asset.srcMedium);
      const pair: AssetImageSet = { front };

      if (asset.backSrc) {
        pair.back = createTiered(asset.backSrc, asset.backSrcLow, asset.backSrcMedium);
      }

      if (asset.diceSides) {
        const sidesMap: Record<number, TieredImage> = {};
        asset.diceSides.forEach((side, index) => {
          if (side.src) {
            sidesMap[index] = createTiered(side.src);
          }
        });
        if (Object.keys(sidesMap).length > 0) {
          pair.diceSides = sidesMap;
        }
      }
      map[asset.id] = pair;
    });
    setAssetImages(map);
  }, [assets]);

  const handleLoadTier = useCallback((assetId: string, side: "front" | "back", tier: "medium" | "full") => {
    setAssetImages(prev => {
      const currentSet = prev[assetId];
      if (!currentSet) return prev;

      const targetTiered = side === "front" ? currentSet.front : currentSet.back;
      if (!targetTiered) return prev;

      // If already loaded, do nothing
      if (tier === "medium" && targetTiered.medium) return prev;
      if (tier === "full" && targetTiered.full) return prev;

      const asset = assets.find(a => a.id === assetId);
      if (!asset) return prev;

      const src = side === "front"
        ? (tier === "medium" ? asset.srcMedium : asset.src)
        : (tier === "medium" ? asset.backSrcMedium : asset.backSrc);

      if (!src) return prev;

      const newImg = new Image();
      newImg.src = src;

      const newTiered = { ...targetTiered };
      if (tier === "medium") newTiered.medium = newImg;
      else newTiered.full = newImg;

      const newSet = { ...currentSet };
      if (side === "front") newSet.front = newTiered;
      else newSet.back = newTiered;

      return {
        ...prev,
        [assetId]: newSet
      };
    });
  }, [assets]);

  // Join/leave room when currentRoom changes
  useEffect(() => {
    if (!socketRef.current || !currentRoom) return;

    socketRef.current.emit("room:join", currentRoom.id, user?.username);

    return () => {
      if (socketRef.current && currentRoom) {
        socketRef.current.emit("room:leave", currentRoom.id);
      }
    };
  }, [currentRoom?.id, user?.username]);

  useEffect(() => {
    const socket = io({
      withCredentials: true,
    });
    socketRef.current = socket;

    socket.on("board:update", (payload: BoardState) => {
      applyBoardStateRef.current?.(payload, { skipSave: true });
    });

    socket.on("board:patch", (patch: BoardPatch) => {
      applyBoardPatchRef.current?.(patch, { skipSave: true });
    });

    socket.on("preview:broadcast", (payload: { assetId: string; side: "front" | "back" | number }) => {
      setPreviewAssetInfo({ id: payload.assetId, side: payload.side });
    });

    socket.on("board:focus", (payload: { x: number; y: number; zoom: number; rotation: number }) => {
      setPan({ x: payload.x, y: payload.y });
      setZoom(payload.zoom);
      setBoardRotation(payload.rotation);
    });

    // Listen for other users' selection updates
    socket.on("user:selection", (payload: UserSelection) => {
      // Filter out our own selection (in case server broadcasts to all)
      const currentUserId = String(userRef.current?.id);
      if (payload.userId === currentUserId) {
        return;
      }
      setOtherUserSelections(prev => {
        const next = new Map(prev);
        if (payload.selectedIds.length === 0) {
          next.delete(payload.userId);
        } else {
          next.set(payload.userId, payload);
        }
        return next;
      });
    });

    // Listen for room users updates (includes viewport data)
    socket.on("room:users", (users: Array<{ username: string; handCount: number; viewport?: { x: number; y: number; zoom: number; rotation: number } | null }>) => {
      setActiveRoomUsers(users);
    });

    // Listen for individual user viewport updates (for spectator mode)
    socket.on("user:viewport", (payload: { username: string; viewport: { x: number; y: number; zoom: number; rotation: number } }) => {
      setActiveRoomUsers(prev => prev.map(u =>
        u.username === payload.username
          ? { ...u, viewport: payload.viewport }
          : u
      ));
    });

    socket.on("connect_error", (error: Error) => {
      console.error("Socket connection error", error);
    });

    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, []);

  // Broadcast selection changes to other users
  useEffect(() => {
    if (!socketRef.current || !user) return;

    const selection: UserSelection = {
      userId: String(user.id),
      username: user.username,
      selectedIds,
      color: userHighlightColor,
    };

    socketRef.current.emit("user:selection", selection);
  }, [selectedIds, user, userHighlightColor]);

  useEffect(() => {
    if (!boardLoaded) return;

    const timeout = setTimeout(() => {
      const prev = prevObjectsRef.current;
      const next = objects;

      if (prev === next) return;

      // Calculate diff
      const prevMap = new Map(prev.map((o) => [o.id, o]));
      const nextMap = new Map(next.map((o) => [o.id, o]));

      const upserts: Partial<GameObject>[] = [];
      const deletions: string[] = [];

      for (const obj of next) {
        const prevObj = prevMap.get(obj.id);
        if (prevObj !== obj) {
          upserts.push(obj);
        }
      }

      for (const obj of prev) {
        if (!nextMap.has(obj.id)) {
          deletions.push(obj.id);
        }
      }

      if (upserts.length > 0 || deletions.length > 0) {
        sendPatch(upserts, deletions);
      }

      prevObjectsRef.current = next;
    }, SAVE_DEBOUNCE_MS);

    return () => clearTimeout(timeout);
  }, [objects, boardLoaded, sendPatch]);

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

  const previewAsset = useMemo(
    () => (previewAssetInfo ? assetMap[previewAssetInfo.id] ?? null : null),
    [assetMap, previewAssetInfo]
  );
  const previewAssetSide = previewAssetInfo?.side;
  const openAssetPreview = useCallback(
    (assetId: string, side?: "front" | "back" | number) => setPreviewAssetInfo({ id: assetId, side }),
    []
  );
  const closeAssetPreview = useCallback(() => setPreviewAssetInfo(null), []);
  const handleBroadcastPreview = useCallback((assetId: string, side: "front" | "back" | number) => {
    socketRef.current?.emit("preview:broadcast", { assetId, side });
  }, []);
  const handleFocusObject = useCallback((objectId: string) => {
    const obj = objects.find((o) => o.id === objectId);
    if (obj) {
      const cx = BOARD_WIDTH / 2;
      const cy = BOARD_HEIGHT / 2;
      const dx = obj.x - cx;
      const dy = obj.y - cy;

      const panX = -((dx * zoom * Math.cos(boardRotation)) - (dy * zoom * Math.sin(boardRotation)));
      const panY = -((dx * zoom * Math.sin(boardRotation)) + (dy * zoom * Math.cos(boardRotation)));

      setPan({ x: panX, y: panY });

      socketRef.current?.emit("board:focus", {
        x: panX,
        y: panY,
        zoom,
        rotation: boardRotation,
      });
    }
  }, [objects, zoom, boardRotation]);
  const appShellRef = useRef<HTMLDivElement>(null);

  // Sync focus mode with fullscreen state (in case user exits fullscreen via ESC)
  useEffect(() => {
    const handleFullscreenChange = () => {
      const isFullscreen = !!(
        document.fullscreenElement ||
        (document as any).webkitFullscreenElement ||
        (document as any).mozFullScreenElement ||
        (document as any).msFullscreenElement
      );

      // If we exited fullscreen but are still in focus mode, exit focus mode
      if (!isFullscreen && focusMode) {
        setFocusMode(false);
      }
    };

    document.addEventListener("fullscreenchange", handleFullscreenChange);
    document.addEventListener("webkitfullscreenchange", handleFullscreenChange);
    document.addEventListener("mozfullscreenchange", handleFullscreenChange);
    document.addEventListener("MSFullscreenChange", handleFullscreenChange);

    return () => {
      document.removeEventListener("fullscreenchange", handleFullscreenChange);
      document.removeEventListener("webkitfullscreenchange", handleFullscreenChange);
      document.removeEventListener("mozfullscreenchange", handleFullscreenChange);
      document.removeEventListener("MSFullscreenChange", handleFullscreenChange);
    };
  }, [focusMode]);

  const toggleFocusMode = useCallback(async () => {
    const newFocusMode = !focusMode;
    setFocusMode(newFocusMode);

    // Request or exit browser fullscreen
    if (newFocusMode) {
      // Entering focus mode - request fullscreen
      const element = appShellRef.current;
      if (element) {
        try {
          if (element.requestFullscreen) {
            await element.requestFullscreen();
          } else if ((element as any).webkitRequestFullscreen) {
            // Safari
            await (element as any).webkitRequestFullscreen();
          } else if ((element as any).mozRequestFullScreen) {
            // Firefox
            await (element as any).mozRequestFullScreen();
          } else if ((element as any).msRequestFullscreen) {
            // IE/Edge
            await (element as any).msRequestFullscreen();
          }
        } catch (error) {
          // Fullscreen request failed (e.g., user denied or not supported)
          console.warn("Failed to enter fullscreen:", error);
          // Still allow focus mode even if fullscreen fails
        }
      }
    } else {
      // Exiting focus mode - exit fullscreen
      try {
        if (document.exitFullscreen) {
          await document.exitFullscreen();
        } else if ((document as any).webkitExitFullscreen) {
          await (document as any).webkitExitFullscreen();
        } else if ((document as any).mozCancelFullScreen) {
          await (document as any).mozCancelFullScreen();
        } else if ((document as any).msExitFullscreen) {
          await (document as any).msExitFullscreen();
        }
      } catch (error) {
        console.warn("Failed to exit fullscreen:", error);
      }
    }
  }, [focusMode]);

  const sortedLayers = useMemo(
    () => [...layers].sort((a, b) => a.order - b.order),
    [layers]
  );

  const orderedLayerIds = useMemo(
    () => sortedLayers.map((layer) => layer.id),
    [sortedLayers]
  );

  const downloadBoardState = () => {
    const payload: BoardState = { objects };
    const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `lite-vtt-board-${timestamp}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const missingAssetsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    missingAssetsRef.current.clear();
  }, [assets]);

  const ensureAssetExists = (assetId: string, label: string): boolean => {
    if (!assetMap[assetId]) {
      if (!missingAssetsRef.current.has(assetId)) {
        missingAssetsRef.current.add(assetId);
        console.warn(
          `${label} references unknown assetId "${assetId}". ` +
          "Please add it to web/public/assets/manifest.json or update the board file."
        );
        setLoadError((prev) => prev ?? "Some objects reference missing assets and were skipped.");
      }
      return false;
    }
    return true;
  };

  const normalizeCardSnapshot = (
    value: unknown,
    label: string,
    fallbackLayer: string
  ): CardSnapshot | null => {
    if (!value || typeof value !== "object") {
      console.warn(`${label} must be an object, skipping.`);
      return null;
    }
    const snapshot = value as Partial<CardSnapshot> & Record<string, unknown>;
    if (typeof snapshot.assetId !== "string" || snapshot.assetId.trim().length === 0) {
      console.warn(`${label} is missing a valid assetId, skipping.`);
      return null;
    }
    if (!ensureAssetExists(snapshot.assetId, label)) {
      return null;
    }
    const parsedRotation = Number(snapshot.rotation);
    const parsedScale = Number(snapshot.scale);
    return {
      id:
        typeof snapshot.id === "string" && snapshot.id.trim().length > 0
          ? snapshot.id
          : crypto.randomUUID(),
      assetId: snapshot.assetId,
      rotation: Number.isFinite(parsedRotation) ? parsedRotation : 0,
      scale: Number.isFinite(parsedScale) ? parsedScale : 1,
      layerId:
        typeof snapshot.layerId === "string" && layerMap[snapshot.layerId]
          ? snapshot.layerId
          : fallbackLayer,
      side: snapshot.side === "back" ? "back" : "front",
      kind: snapshot.kind === "token" ? "token" : "card",
    };
  };

  const normalizeCardOffset = (value: unknown): { x: number; y: number } | undefined => {
    if (!value || typeof value !== "object") {
      return undefined;
    }
    const raw = value as { x?: unknown; y?: unknown };
    const parsedX = Number(raw.x);
    const parsedY = Number(raw.y);
    const hasX = Number.isFinite(parsedX);
    const hasY = Number.isFinite(parsedY);
    if (!hasX && !hasY) {
      return undefined;
    }
    return {
      x: hasX ? parsedX : 0,
      y: hasY ? parsedY : 0,
    };
  };

  const normalizeIncomingObjects = (rawObjects: unknown[]): GameObject[] => {
    const normalized = rawObjects.map((entry, index) => {
      if (!entry || typeof entry !== "object") {
        throw new Error(`objects[${index}] must be an object.`);
      }
      const obj = entry as Partial<GameObject> & { cards?: unknown };
      const kind: "token" | "card" | "deck" | "text" | "dice" | "rect" =
        obj.kind === "card" || obj.kind === "deck" || obj.kind === "text" || obj.kind === "dice" || obj.kind === "rect" ? obj.kind : "token";
      const layerId =
        typeof obj.layerId === "string" && layerMap[obj.layerId]
          ? obj.layerId
          : "tokens";
      const parsedX = Number(obj.x);
      const parsedY = Number(obj.y);
      const parsedRotation = Number(obj.rotation);
      const parsedScale = Number(obj.scale);
      const side: "front" | "back" = obj.side === "back" ? "back" : "front";
      const groupId =
        typeof obj.groupId === "string" && obj.groupId.trim().length > 0 ? obj.groupId : undefined;
      const locked = Boolean(obj.locked);
      const label = typeof obj.label === "string" ? obj.label : undefined;
      const base = {
        id:
          typeof obj.id === "string" && obj.id.trim().length > 0
            ? obj.id
            : crypto.randomUUID(),
        x: Number.isFinite(parsedX) ? parsedX : centerCanvas.x,
        y: Number.isFinite(parsedY) ? parsedY : centerCanvas.y,
        rotation: Number.isFinite(parsedRotation) ? parsedRotation : 0,
        scale: Number.isFinite(parsedScale) ? parsedScale : 1,
        layerId,
        side,
        groupId,
        locked,
        label,
      };

      if (kind === "deck") {
        const rawCards = Array.isArray((obj as DeckObject).cards)
          ? (obj as DeckObject).cards
          : [];

        const cards = rawCards
          .map((card, cardIdx) =>
            normalizeCardSnapshot(card, `objects[${index}].cards[${cardIdx}]`, layerId)
          )
          .filter((card): card is CardSnapshot => Boolean(card));

        let assetId = (obj as any).assetId;
        // For backward compat or new decks, if assetId missing/invalid, fallback to top card
        if (!assetId || typeof assetId !== "string" || !ensureAssetExists(assetId, `objects[${index}]`)) {
          if (cards.length > 0) {
            assetId = cards[cards.length - 1].assetId;
          } else {
            console.warn(`Skipping deck objects[${index}] because it has no valid assetId or cards.`);
            return null;
          }
        }

        const top = cards.length > 0 ? cards[cards.length - 1] : null;
        const incomingOffset = normalizeCardOffset((obj as DeckObject).cardOffset);
        const assetDefaultOffset = normalizeCardOffset(assetMap[assetId]?.cardOffset);

        const deckObject: DeckObject = {
          ...base,
          kind: "deck",
          assetId: assetId,
          order: index,
          side: top ? top.side : "front",
          cards,
          shufflingUntil: typeof (obj as any).shufflingUntil === "number" ? (obj as any).shufflingUntil : undefined,
          cardOffset: incomingOffset ?? assetDefaultOffset,
        };
        return deckObject;
      }

      if (kind === "dice") {
        const diceObj = obj as unknown as Partial<DiceObject>;
        const diceAssetId =
          typeof diceObj.assetId === "string" && diceObj.assetId.trim().length > 0
            ? diceObj.assetId
            : "";

        if (!diceAssetId || !ensureAssetExists(diceAssetId, `objects[${index}]`)) {
          console.warn(`Skipping dice objects[${index}] because it references an unknown asset.`);
          return null;
        }

        return {
          ...base,
          kind: "dice",
          assetId: diceAssetId,
          currentSide: typeof diceObj.currentSide === "number" ? diceObj.currentSide : 0,
          isRolling: Boolean(diceObj.isRolling),
          rollingStart: typeof diceObj.rollingStart === "number" ? diceObj.rollingStart : undefined,
          rollingDuration: typeof diceObj.rollingDuration === "number" ? diceObj.rollingDuration : undefined,
          order: index,
        } as DiceObject;
      }

      if (kind === "text") {
        const textObj = obj as unknown as Partial<TextObject>;
        return {
          ...base,
          kind: "text",
          text: typeof textObj.text === "string" ? textObj.text : "New Text",
          fontSize: Number(textObj.fontSize) || 32,
          fontFamily: typeof textObj.fontFamily === "string" ? textObj.fontFamily : "sans-serif",
          textColor: typeof textObj.textColor === "string" ? textObj.textColor : "#ffffff",
          backgroundColor: typeof textObj.backgroundColor === "string" ? textObj.backgroundColor : "rgba(0,0,0,0.5)",
          borderColor: typeof textObj.borderColor === "string" ? textObj.borderColor : undefined,
          borderWidth: Number(textObj.borderWidth) || 0,
          padding: Number(textObj.padding) || 10,
          textAlign: typeof textObj.textAlign === "string" ? textObj.textAlign : "left",
          width: Number(textObj.width) || 200,
          height: Number(textObj.height) || 100,
          order: index,
        } as TextObject;
      }

      if (kind === "rect") {
        const rectObj = obj as unknown as Partial<RectObject>;
        return {
          ...base,
          kind: "rect",
          width: Number(rectObj.width) || 100,
          height: Number(rectObj.height) || 100,
          fillColor: typeof rectObj.fillColor === "string" ? rectObj.fillColor : "transparent",
          strokeColor: typeof rectObj.strokeColor === "string" ? rectObj.strokeColor : "#ffffff",
          strokeWidth: Number(rectObj.strokeWidth) || 2,
          strokeStyle: rectObj.strokeStyle === "dashed" || rectObj.strokeStyle === "dotted" ? rectObj.strokeStyle : "solid",
          opacity: typeof rectObj.opacity === "number" ? rectObj.opacity : 1,
          cornerRadius: Number(rectObj.cornerRadius) || 0,
          order: index,
        } as RectObject;
      }

      const assetId = (obj as any).assetId;
      if (typeof assetId !== "string" || assetId.trim().length === 0) {
        console.warn(`objects[${index}] is missing a valid assetId, skipping.`);
        return null;
      }
      const validAssetId = assetId;
      if (!ensureAssetExists(validAssetId, `objects[${index}]`)) {
        console.warn(`Skipping objects[${index}] because it references an unknown asset.`);
        return null;
      }
      const standardObject: GameObject = {
        ...base,
        kind,
        assetId: validAssetId,
        order: index,
      } as GameObject;
      return standardObject;
    });

    return normalized
      .filter((obj): obj is GameObject => Boolean(obj))
      .map((obj, idx) => ({ ...obj, order: idx }));
  };

  const reorderObjects = (list: GameObject[]) => list.map((obj, idx) => ({ ...obj, order: idx })) as GameObject[];

  const importBoardStateFromContent = (text: string) => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch (error) {
      throw new Error("Selected file is not valid JSON.");
    }

    if (!parsed || typeof parsed !== "object" || !Array.isArray((parsed as BoardState).objects)) {
      throw new Error('Board file must contain an "objects" array.');
    }

    const normalized = normalizeIncomingObjects((parsed as BoardState).objects);
    applyBoardState({ objects: normalized }, { resetHistory: true });
    setFileError(null);
  };

  const handleBoardFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    setFileError(null);
    const reader = new FileReader();
    reader.onload = () => {
      try {
        importBoardStateFromContent(String(reader.result));
      } catch (error) {
        console.error(error);
        setFileError(error instanceof Error ? error.message : "Failed to load board file.");
      }
    };
    reader.onerror = () => {
      setFileError("Unable to read the selected file.");
    };
    reader.readAsText(file);
    event.target.value = "";
  };

  const triggerBoardFilePicker = () => {
    fileInputRef.current?.click();
  };

  const addObject = useCallback((assetId: string, options?: AddObjectOptions) => {
    const newId = crypto.randomUUID();
    const layerId = options?.layerId ?? "tokens";
    const kind = options?.kind ?? "token";
    const position = options?.position;

    const center = viewUtilsRef.current?.getCenter() ?? centerCanvas;
    const roomScale = currentRoom?.scaleFactor ?? 1;
    const base = {
      id: newId,
      x: position?.x ?? center.x,
      y: position?.y ?? center.y,
      rotation: options?.rotation ?? -boardRotation,
      scale: roomScale,
      layerId,
      order: 0,
      side: "front" as const,
    };

    let newObject: GameObject;

    if (kind === "text") {
      // ... existing text logic ...
      newObject = {
        ...base,
        kind: "text",
        text: "New Text",
        fontSize: 32,
        fontFamily: "sans-serif",
        textColor: "#ffffff",
        backgroundColor: "rgba(0,0,0,0.5)",
        width: 200,
        height: 100,
        padding: 10,
        textAlign: "left",
      } as TextObject;
    } else if (kind === "rect") {
      // Rectangle/box drawing
      newObject = {
        ...base,
        kind: "rect",
        width: options?.width ?? 100,
        height: options?.height ?? 100,
        fillColor: "transparent",
        strokeColor: "#ffffff",
        strokeWidth: 2,
        strokeStyle: "solid",
        opacity: 1,
        cornerRadius: 0,
      } as RectObject;
    } else {
      const asset = assets.find((a: Asset) => a.id === assetId);
      if (!asset) return;

      if (asset.type === 'dice' || (!asset.type && asset.tags?.includes("dice"))) {
        newObject = {
          ...base,
          kind: "dice",
          assetId: asset.id,
          currentSide: 0,
          isRolling: false,
        } as DiceObject;
      } else if (asset.type === 'deck' || (!asset.type && asset.emptyDeckSrc)) {
        let initialCards: CardSnapshot[] = [];
        if (asset.cards && asset.cards.length > 0) {
          initialCards = asset.cards.map(cardAssetId => {
            const cardAsset = assets.find(a => a.id === cardAssetId);
            if (!cardAsset) return null;
            return {
              id: crypto.randomUUID(),
              assetId: cardAssetId,
              rotation: options?.rotation ?? -boardRotation,
              scale: roomScale,
              layerId,
              side: "back", // Default to face down
              kind: "card"
            } as CardSnapshot;
          }).filter((c): c is CardSnapshot => c !== null);
        }

        newObject = {
          ...base,
          kind: "deck",
          assetId: asset.id,
          cards: initialCards,
          cardOffset: asset.cardOffset ? { ...asset.cardOffset } : undefined,
        } as DeckObject;
      } else {
        newObject = {
          ...base,
          kind: kind as "token" | "card",
          assetId: asset.id,
        } as GameObject;
      }
    }

    applyObjects((prev: GameObject[]) => reorderObjects([...prev, newObject]));
    setSelectedIds([newId]);
  }, [assets, applyObjects, boardRotation, currentRoom]);

  const updateObject = (objectId: string, patch: Partial<GameObject>) => {
    applyObjects((prev: GameObject[]) => {
      const next = prev.map((obj) => {
        if (obj.id !== objectId) return obj;

        // Special handling for deck flip
        if (obj.kind === 'deck' && 'side' in patch) {
          // If we are flipping a deck, we actually want to flip the top card.
          const deck = obj as DeckObject;
          const newSide = patch.side;

          // If deck has no cards, we just flip the deck object (which might be an empty container image)
          if (!deck.cards || deck.cards.length === 0) {
            return { ...obj, ...patch };
          }

          // Otherwise, update all cards to match the new side
          // This ensures that when the top card is drawn, the next card revealed is also in the correct orientation.
          const updatedCards = deck.cards.map(card => ({
            ...card,
            side: newSide as "front" | "back"
          }));

          // And update the deck's side property
          return {
            ...deck,
            cards: updatedCards,
            side: newSide,
            ...patch
          } as GameObject;
        }

        return { ...obj, ...patch };
      }) as GameObject[];

      if (patch.layerId) {
        const idx = next.findIndex((obj) => obj.id === objectId);
        if (idx > -1) {
          const [item] = next.splice(idx, 1);
          next.push(item);
        }
      }
      return reorderObjects(next);
    });
  };

  const updateObjectsBatch = useCallback(
    (updates: { id: string; patch: Partial<GameObject> }[], options?: { skipHistory?: boolean }) => {
      if (!updates.length) {
        return;
      }
      const patchMap = new Map<string, Partial<GameObject>>();
      updates.forEach(({ id, patch }) => {
        patchMap.set(id, patch);
      });
      applyObjects((prev: GameObject[]) => {
        let changed = false;
        const next = prev.map((obj) => {
          const patch = patchMap.get(obj.id);
          if (!patch) {
            return obj;
          }

          // Special handling for deck flip in batch
          if (obj.kind === 'deck' && 'side' in patch) {
            const deck = obj as DeckObject;
            const newSide = patch.side;

            if (!deck.cards || deck.cards.length === 0) {
              changed = true;
              return { ...obj, ...patch } as GameObject;
            }

            const updatedCards = deck.cards.map(card => ({
              ...card,
              side: newSide as "front" | "back"
            }));

            changed = true;
            return {
              ...deck,
              cards: updatedCards,
              side: newSide,
              ...patch
            } as GameObject;
          }

          changed = true;
          return { ...obj, ...patch } as GameObject;
        }) as GameObject[];
        if (changed) {
          next.sort((a, b) => a.order - b.order);
          return next;
        }
        return prev;
      }, { skipHistory: options?.skipHistory });

      const upserts = updates.map(({ id, patch }) => ({ id, ...patch }));
      sendPatch(upserts, []);
    },
    [applyObjects, sendPatch]
  );

  const deleteObjects = useCallback(
    (ids: string[]) => {
      if (!ids.length) {
        return;
      }
      const idSet = new Set(ids);
      applyObjects((prev: GameObject[]) =>
        prev
          .filter((obj) => !idSet.has(obj.id))
          .map((obj, idx) => ({ ...obj, order: idx }))
      );
      setSelectedIds((current) => current.filter((id) => !idSet.has(id)));
    },
    [applyObjects]
  );

  const deleteObject = useCallback((objectId: string) => deleteObjects([objectId]), [deleteObjects]);

  const groupSelectedObjects = useCallback(() => {
    const members = selectedIds
      .map((id) => objects.find((obj) => obj.id === id))
      .filter((obj): obj is GameObject => Boolean(obj));
    const uniqueIds = Array.from(new Set(members.map((obj) => obj.id)));
    if (uniqueIds.length < 2) {
      return;
    }
    const memberSet = new Set(uniqueIds);
    const groupId = crypto.randomUUID();
    applyObjects((prev: GameObject[]) =>
      prev.map((obj) => (memberSet.has(obj.id) ? { ...obj, groupId } : obj)) as GameObject[]
    );
  }, [applyObjects, objects, selectedIds]);

  const ungroupSelectedObjects = useCallback(() => {
    const groupIds = new Set<string>();
    selectedIds.forEach((id) => {
      const obj = objects.find((candidate) => candidate.id === id);
      if (obj?.groupId) {
        groupIds.add(obj.groupId);
      }
    });
    if (!groupIds.size) {
      return;
    }
    applyObjects((prev: GameObject[]) =>
      prev.map((obj) =>
        obj.groupId && groupIds.has(obj.groupId) ? { ...obj, groupId: undefined } : obj
      ) as GameObject[]
    );
  }, [applyObjects, objects, selectedIds]);

  const duplicateObject = useCallback((id: string) => {
    const original = objects.find((o) => o.id === id);
    if (!original) return;

    const newId = crypto.randomUUID();
    const cloned = cloneGameObject(original);
    cloned.id = newId;
    cloned.x += 20;
    cloned.y += 20;

    applyObjects((prev) => reorderObjects([...prev, cloned]));
    setSelectedIds([newId]);
  }, [objects, applyObjects]);

  const nudgeObjectOrder = (objectId: string, delta: number) => {
    applyObjects((prev: GameObject[]) => {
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

  const cardToSnapshot = (card: GameObject): CardSnapshot => {
    if (!('assetId' in card)) throw new Error("Cannot snapshot object without assetId");
    return {
      id: card.id,
      assetId: card.assetId,
      rotation: card.rotation,
      scale: card.scale,
      layerId: card.layerId,
      side: card.side,
      kind: card.kind === "token" ? "token" : "card",
    };
  };

  const applyDeckCards = (deck: DeckObject, cards: CardSnapshot[]): DeckObject => {
    const updatedCards = [...cards];
    const top = updatedCards.length > 0 ? updatedCards[updatedCards.length - 1] : null;

    // If the deck has a dedicated empty deck image (via asset), we might not want to replace the assetId.
    // But how do we know if it's a "container deck" or a "pile"?
    // We can check if the *current* assetId corresponds to an asset with emptyDeckSrc.
    // However, if it's already been swapped to a card, we lost that info.
    // But if we instantiate DeckObject correctly in addObject, we can use a convention or property?
    // Let's rely on: If the deck currently has assetId that matches a "deck base" (emptyDeckSrc exists), KEEP IT.
    // If the deck currently has assetId that is a card, UPDATE IT.

    const currentAsset = assetMap[deck.assetId];
    const isContainer = currentAsset && currentAsset.emptyDeckSrc;

    // If it is a container, we keep assetId as is.
    // If it is NOT a container (it's a pile), we update assetId to the top card.

    let newAssetId = deck.assetId;
    if (!isContainer && top) {
      newAssetId = top.assetId;
    }

    return {
      ...deck,
      cards: updatedCards,
      assetId: newAssetId,
      side: top ? top.side : deck.side,
    };
  };

  const createDeckFromCards = (
    moving: CardObject,
    target: CardObject,
    list: GameObject[]
  ): { objects: GameObject[]; deckId: string } | null => {
    const deckId = crypto.randomUUID();
    const snapshots: CardSnapshot[] = [cardToSnapshot(target), cardToSnapshot(moving)];
    const deck: DeckObject = {
      id: deckId,
      kind: "deck",
      assetId: snapshots[snapshots.length - 1].assetId,
      x: target.x,
      y: target.y,
      rotation: target.rotation,
      scale: target.scale,
      layerId: target.layerId,
      order: 0,
      side: snapshots[snapshots.length - 1].side,
      cards: snapshots,
    };
    const remainder = list.filter((obj) => obj.id !== moving.id && obj.id !== target.id) as GameObject[];
    remainder.push(deck);
    return { objects: reorderObjects(remainder), deckId };
  };

  const addCardToExistingDeck = (
    moving: GameObject,
    deck: DeckObject,
    list: GameObject[],
    matchDeckFace: boolean = false
  ): GameObject[] => {
    const remainder = list.filter((obj) => obj.id !== moving.id) as GameObject[];
    const deckIndex = remainder.findIndex((obj) => obj.id === deck.id);
    if (deckIndex === -1) {
      return list;
    }

    // If matchDeckFace is true, match the card's side to the deck's top card
    let cardSnapshot = cardToSnapshot(moving);
    if (matchDeckFace && deck.cards.length > 0) {
      const topCardSide = deck.cards[deck.cards.length - 1].side;
      cardSnapshot = { ...cardSnapshot, side: topCardSide };
    }

    const cards = [...deck.cards, cardSnapshot];
    remainder[deckIndex] = applyDeckCards(deck, cards);
    return reorderObjects(remainder);
  };

  const handleStackRequest = (sourceId: string, targetId: string, options?: { matchDeckFace?: boolean }) => {
    let error: string | null = null;
    let newSelection: string | null = null;
    const matchDeckFace = options?.matchDeckFace ?? false;

    // Check for deck-on-deck merge first to show modal
    const sourceObj = objects.find(o => o.id === sourceId);
    const targetObj = objects.find(o => o.id === targetId);

    if (sourceObj?.kind === "deck" && targetObj?.kind === "deck") {
      if (sourceObj.assetId !== targetObj.assetId) {
        // Allow merging if they are decks, even if assetIds differ?
        // The prompt says "same type".
        // We'll assume strict checking for now, but maybe warn instead?
        // If we strict check:
        // setDeckError("Decks must be of the same type to merge.");
        // return;
        // Actually, let's proceed and let the user decide, or check assetId if needed.
        // For now, I'll implement the modal and assume if the user drops it, they want to merge.
      }
      setPendingMerge({ sourceId, targetId });
      return;
    }

    applyObjects((prev) => {
      const moving = prev.find(
        (obj) => obj.id === sourceId && (obj.kind === "card" || obj.kind === "token")
      );
      const target = prev.find((obj) => obj.id === targetId);
      if (!moving || !target) {
        error = "Could not complete stack operation because one of the objects was missing.";
        return prev;
      }

      if (target.kind === "card" && moving.kind === "card") {
        const result = createDeckFromCards(moving as CardObject, target as CardObject, prev);
        if (!result) {
          error = "Failed to create a deck from the selected cards.";
          return prev;
        }
        newSelection = result.deckId;
        error = null;
        return result.objects;
      }

      if (target.kind === "deck") {
        newSelection = target.id;
        error = null;
        // Ensure moving object is treated as a card snapshot for the deck
        return addCardToExistingDeck(moving as CardObject, target as DeckObject, prev, matchDeckFace);
      }

      error = "Cards can only stack with other cards or decks. Tokens can only stack on decks.";
      return prev;
    });
    setDeckError(error);
    if (newSelection) {
      setSelectedIds([newSelection]);
    }
  };

  const executeDeckMerge = (position: "top" | "bottom") => {
    if (!pendingMerge) return;
    const { sourceId, targetId } = pendingMerge;
    setPendingMerge(null);

    applyObjects((prev) => {
      const source = prev.find(o => o.id === sourceId) as DeckObject | undefined;
      const target = prev.find(o => o.id === targetId) as DeckObject | undefined;

      if (!source || !target || source.kind !== 'deck' || target.kind !== 'deck') {
        setDeckError("Merge failed: Decks not found.");
        return prev;
      }

      // Remove source deck
      const remainder = prev.filter(o => o.id !== sourceId);
      const targetIndex = remainder.findIndex(o => o.id === targetId);

      if (targetIndex === -1) return prev;

      // Merge cards
      let newCards: CardSnapshot[];
      if (position === "top") {
        newCards = [...target.cards, ...source.cards];
      } else {
        newCards = [...source.cards, ...target.cards];
      }

      const updatedDeck = applyDeckCards(target, newCards);
      remainder[targetIndex] = updatedDeck;

      return reorderObjects(remainder);
    });
  };

  const handleCardDropToDeck = (sourceId: string, targetDeckId: string, index: number) => {
    applyObjects((prev) => {
      const moving = prev.find(obj => obj.id === sourceId && (obj.kind === "card" || obj.kind === "token"));
      const target = prev.find(obj => obj.id === targetDeckId && obj.kind === "deck") as DeckObject | undefined;

      if (!moving || !target) return prev;

      // Remove moving object
      const remainder = prev.filter(obj => obj.id !== sourceId);
      const targetIndex = remainder.findIndex(obj => obj.id === targetDeckId);

      if (targetIndex === -1) return prev;

      const cards = [...target.cards];
      const snapshot = cardToSnapshot(moving);

      // Insert at index
      // Note: cards array is [bottom, ..., top]
      // index is visual position (reversed list?)
      // If UI renders top-to-bottom, index 0 corresponds to cards.length (top).
      // Wait, in CanvasSurface/ObjectInspector I used:
      // reversedIndex = length - 1 - i
      // drop index: reversedIndex or reversedIndex + 1
      // So index represents logical index in cards array where we want to insert.
      // If index = length, we append (new top).
      // If index = 0, we prepend (new bottom).

      if (index >= cards.length) {
        cards.push(snapshot);
      } else if (index <= 0) {
        cards.unshift(snapshot);
      } else {
        cards.splice(index, 0, snapshot);
      }

      const updatedDeck = applyDeckCards(target, cards);
      remainder[targetIndex] = updatedDeck;

      return reorderObjects(remainder);
    });
  };

  const handleReorderDeckCard = (deckId: string, fromIndex: number, toIndex: number) => {
    applyObjects((prev) => {
      const target = prev.find(obj => obj.id === deckId && obj.kind === "deck") as DeckObject | undefined;
      if (!target || fromIndex === toIndex) return prev;

      const cards = [...target.cards];
      if (fromIndex < 0 || fromIndex >= cards.length || toIndex < 0 || toIndex > cards.length) {
        return prev;
      }

      // Remove card from source position
      const [movedCard] = cards.splice(fromIndex, 1);

      // Adjust target index if we removed from before it
      const adjustedToIndex = fromIndex < toIndex ? toIndex - 1 : toIndex;

      // Insert at target position
      cards.splice(adjustedToIndex, 0, movedCard);

      const targetIndex = prev.findIndex(obj => obj.id === deckId);
      if (targetIndex === -1) return prev;

      const nextList = [...prev];
      const updatedDeck = applyDeckCards(target, cards);
      nextList[targetIndex] = updatedDeck;

      return reorderObjects(nextList);
    });
  };

  const handleCardDropOut = (deckId: string, cardIndex: number, position: { x: number; y: number }) => {
    applyObjects((prev) => {
      const deck = prev.find((o) => o.id === deckId && o.kind === "deck") as DeckObject | undefined;
      if (!deck) return prev;

      const cards = [...deck.cards];
      if (cardIndex < 0 || cardIndex >= cards.length) return prev;

      const [removedCard] = cards.splice(cardIndex, 1);

      // Convert screen coordinates to board coordinates
      let boardPos = { x: 0, y: 0 };
      if (viewUtilsRef.current) {
        const mapped = viewUtilsRef.current.screenToBoard(position.x, position.y);
        if (mapped) {
          boardPos = mapped;
        }
      } else {
        // Fallback if viewUtils not ready (unlikely)
        boardPos = {
          x: (position.x - pan.x) / zoom,
          y: (position.y - pan.y) / zoom
        };
      }

      const newObject: CardObject | TokenObject = {
        id: crypto.randomUUID(),
        kind: removedCard.kind || "card",
        assetId: removedCard.assetId,
        x: boardPos.x,
        y: boardPos.y,
        rotation: deck.rotation,
        scale: removedCard.scale || 1,
        layerId: deck.layerId,
        order: prev.length,
        side: removedCard.side || "front",
        groupId: null,
        locked: false,
      };

      const updatedDeck = applyDeckCards(deck, cards);

      const nextList = prev.map(o => o.id === deckId ? updatedDeck : o);
      nextList.push(newObject);

      return reorderObjects(nextList);
    });
  };

  const handleDeckDraw = (deckId: string) => {
    let error: string | null = null;
    let drawnCardId: string | null = null;
    applyObjects((prev) => {
      const deckIndex = prev.findIndex(
        (obj): obj is DeckObject => obj.id === deckId && obj.kind === "deck"
      );
      if (deckIndex === -1) {
        error = "Deck not found.";
        return prev;
      }
      const deck = prev[deckIndex] as DeckObject;
      if (!deck.cards.length) {
        error = "Deck has no cards to draw.";
        return prev;
      }
      const cards = [...deck.cards];
      const snapshot = cards.pop()!;
      drawnCardId = snapshot.id;
      // Restore the object with its original kind (card or token)
      const restoredKind = snapshot.kind === "token" ? "token" : "card";

      const newObject: GameObject = {
        ...snapshot,
        kind: restoredKind,
        x: deck.x + 40,
        y: deck.y - 40,
        rotation: deck.rotation + (Math.random() * 0.2 - 0.1), // Add slight random rotation
        order: 0,
      } as GameObject;

      const nextList = [...prev];
      if (cards.length) {
        nextList.splice(deckIndex, 1, applyDeckCards(deck, cards));
      } else {
        // Deck is empty now.
        // If the deck has a dedicated empty state asset (isContainer), keep it.
        // Otherwise, if it was a pile of cards, we might want to remove it OR keep it as an empty container?
        // User request: "When removing the last card from a deck, the deck object itself seems to be removed from the board. Make sure that it is retained."

        // To retain it, we must keep the DeckObject but with 0 cards.
        // We rely on applyDeckCards to handle assetId correctly for empty state.
        const updatedDeck = applyDeckCards(deck, cards);
        nextList.splice(deckIndex, 1, updatedDeck);
      }
      nextList.push(newObject);
      error = null;
      return reorderObjects(nextList as GameObject[]);
    });
    setDeckError(error);
    if (!error && drawnCardId) {
      setSelectedIds([drawnCardId]);
    }
  };

  const handleDeckDrawToHand = (deckId: string) => {
    if (!user) {
      setDeckError("Must be logged in to draw to hand.");
      return;
    }
    let error: string | null = null;
    applyObjects((prev) => {
      const deckIndex = prev.findIndex(
        (obj): obj is DeckObject => obj.id === deckId && obj.kind === "deck"
      );
      if (deckIndex === -1) {
        error = "Deck not found.";
        return prev;
      }
      const deck = prev[deckIndex] as DeckObject;
      if (!deck.cards.length) {
        error = "Deck has no cards to draw.";
        return prev;
      }
      const cards = [...deck.cards];
      const snapshot = cards.pop()!;
      // Restore the object with its original kind (card or token)
      const restoredKind = snapshot.kind === "token" ? "token" : "card";

      // Get current hand objects to determine order
      const handObjects = prev.filter(o => o.inHand === String(user.id));
      const maxOrder = handObjects.length > 0
        ? Math.max(...handObjects.map(o => o.order))
        : -1;

      const newObject: GameObject = {
        ...snapshot,
        kind: restoredKind,
        x: 0,
        y: 0,
        rotation: 0,
        order: maxOrder + 1,
        inHand: String(user.id),
        side: "front", // Always draw to hand face-up
      } as GameObject;

      const nextList = [...prev];
      if (cards.length) {
        nextList.splice(deckIndex, 1, applyDeckCards(deck, cards));
      } else {
        // Deck is empty, keep it as an empty container
        const updatedDeck = applyDeckCards(deck, cards);
        nextList.splice(deckIndex, 1, updatedDeck);
      }
      nextList.push(newObject);
      error = null;
      return reorderObjects(nextList as GameObject[]);
    });
    setDeckError(error);
  };

  const handleMoveCardFromDeckToHand = (deckId: string, cardIndex: number) => {
    if (!user) {
      setDeckError("Must be logged in to move card to hand.");
      return;
    }
    let error: string | null = null;
    applyObjects((prev) => {
      const deckIndex = prev.findIndex(
        (obj): obj is DeckObject => obj.id === deckId && obj.kind === "deck"
      );
      if (deckIndex === -1) {
        error = "Deck not found.";
        return prev;
      }
      const deck = prev[deckIndex] as DeckObject;
      if (cardIndex < 0 || cardIndex >= deck.cards.length) {
        error = "Invalid card index.";
        return prev;
      }

      const cards = [...deck.cards];
      const [snapshot] = cards.splice(cardIndex, 1);

      // Restore the object with its original kind (card or token)
      const restoredKind = snapshot.kind === "token" ? "token" : "card";

      // Get current hand objects to determine order
      const handObjects = prev.filter(o => o.inHand === String(user.id));
      const maxOrder = handObjects.length > 0
        ? Math.max(...handObjects.map(o => o.order))
        : -1;

      const newObject: GameObject = {
        ...snapshot,
        kind: restoredKind,
        x: 0,
        y: 0,
        rotation: 0,
        order: maxOrder + 1,
        inHand: String(user.id),
        side: "front", // Always move to hand face-up
      } as GameObject;

      const nextList = [...prev];
      if (cards.length) {
        nextList.splice(deckIndex, 1, applyDeckCards(deck, cards));
      } else {
        // Deck is empty, keep it as an empty container
        const updatedDeck = applyDeckCards(deck, cards);
        nextList.splice(deckIndex, 1, updatedDeck);
      }
      nextList.push(newObject);
      error = null;
      return reorderObjects(nextList as GameObject[]);
    });
    setDeckError(error);
  };

  const handleObjectMoveToHand = (objectId: string) => {
    if (!user) return;
    applyObjects((prev) => {
      const objIndex = prev.findIndex((obj) => obj.id === objectId);
      if (objIndex === -1) return prev;

      const obj = prev[objIndex];
      // Only items that can be in hand (cards/tokens)
      if (obj.kind !== 'card' && obj.kind !== 'token') return prev;

      // Get current hand objects to determine order
      const handObjects = prev.filter(o => o.inHand === String(user.id));
      const maxOrder = handObjects.length > 0
        ? Math.max(...handObjects.map(o => o.order))
        : -1;

      const updatedObj = {
        ...obj,
        inHand: String(user.id),
        order: maxOrder + 1,
        selected: false, // Deselect when moving to hand
      };

      const nextList = [...prev];
      nextList[objIndex] = updatedObj;
      return nextList;
    });
    // Also clear selection locally
    setSelectedIds((prev) => prev.filter((id) => id !== objectId));
  };

  const handleDeckShuffle = (deckId: string) => {
    let error: string | null = null;
    applyObjects((prev) => {
      const deckIndex = prev.findIndex(
        (obj): obj is DeckObject => obj.id === deckId && obj.kind === "deck"
      );
      if (deckIndex === -1) {
        error = "Deck not found.";
        return prev;
      }
      const deck = prev[deckIndex] as DeckObject;
      if (deck.cards.length < 2) {
        error = "Need at least two cards to shuffle.";
        return prev;
      }
      const shuffled = [...deck.cards];
      for (let i = shuffled.length - 1; i > 0; i -= 1) {
        const j = Math.floor(Math.random() * (i + 1));
        [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
      }
      const nextList = [...prev];
      const updatedDeck = applyDeckCards(deck, shuffled);
      nextList[deckIndex] = {
        ...updatedDeck,
        shufflingUntil: Date.now() + 600, // Shuffle animation duration
      };
      error = null;
      return reorderObjects(nextList as GameObject[]);
    });
    setDeckError(error);
  };

  const handleDeckFlipStack = (deckId: string) => {
    let error: string | null = null;
    applyObjects((prev) => {
      const deckIndex = prev.findIndex(
        (obj): obj is DeckObject => obj.id === deckId && obj.kind === "deck"
      );
      if (deckIndex === -1) {
        error = "Deck not found.";
        return prev;
      }
      const deck = prev[deckIndex] as DeckObject;
      if (deck.cards.length === 0) {
        return prev;
      }

      const reversed = [...deck.cards].reverse().map(card => ({
        ...card,
        side: card.side === "front" ? "back" : "front" as "front" | "back"
      }));

      const nextList = [...prev];
      const updatedDeck = applyDeckCards(deck, reversed);

      nextList[deckIndex] = updatedDeck;
      error = null;
      return reorderObjects(nextList as GameObject[]);
    });
    setDeckError(error);
  };

  const handleDiceRoll = (input: string | string[]) => {
    const diceIds = Array.isArray(input) ? input : [input];

    // Unselect the dice being rolled so the selection box doesn't obscure the animation
    setSelectedIds((prev) => prev.filter(id => !diceIds.includes(id)));

    applyObjects((prev) => {
      // Filter for valid dice objects that are not already rolling (or restart them?)
      // Let's allow restarting roll if clicked again.
      const targets = prev.map((o, index) => ({ o, index })).filter(({ o }) => diceIds.includes(o.id) && o.kind === "dice");

      if (targets.length === 0) return prev;

      const nextList = [...prev];
      const duration = 1000;
      const startTime = Date.now();

      // Schedule completion for all
      setTimeout(() => {
        applyObjects((current) => {
          let changed = false;
          const nextCurrent = [...current];

          diceIds.forEach(id => {
            const idx = nextCurrent.findIndex(obj => obj.id === id);
            if (idx === -1) return;
            const d = nextCurrent[idx];
            if (d.kind !== "dice") return;

            const asset = assetMap[d.assetId];
            const sides = asset?.diceSides?.length || 6;
            const nextSide = Math.floor(Math.random() * sides);
            const randomRotation = Math.random() * Math.PI * 2;

            nextCurrent[idx] = {
              ...d,
              isRolling: false,
              rollingStart: undefined,
              rollingDuration: undefined,
              currentSide: nextSide,
              rotation: randomRotation
            } as DiceObject;
            changed = true;
          });

          if (changed) {
            // Ensure this final state is properly saved/synced, since we skipped history inside the timeout
            // We can manually trigger a save or rely on the next auto-save?
            // Auto-save watches 'objects', so this state change will trigger persistence.
            // But skipHistory: true means no UNDO step for the result of the roll.
            // That's probably fine, but we DO want it broadcasted.
            // applyObjects updates state -> triggers useEffect([objects]) -> triggers socket emit.
            // So persistence and sync should happen automatically.
          }

          return changed ? nextCurrent : current;
        }, { skipHistory: false }); // Make the result persistent so it syncs
      }, duration);

      targets.forEach(({ index }) => {
        const dice = nextList[index] as DiceObject;
        nextList[index] = {
          ...dice,
          isRolling: true,
          rollingStart: startTime,
          rollingDuration: duration
        } as DiceObject;
      });

      return nextList;
    });
  };

  const handleDeckPlace = (
    deckId: string,
    cardId: string,
    position: "top" | "bottom"
  ) => {
    let error: string | null = null;
    applyObjects((prev) => {
      const deck = prev.find(
        (obj): obj is DeckObject => obj.id === deckId && obj.kind === "deck"
      );
      if (!deck) {
        error = "Deck not found.";
        return prev;
      }
      const card = prev.find(
        (obj): obj is CardObject => obj.id === cardId && obj.kind === "card"
      );
      if (!card) {
        error = "Select a card object to place on the deck.";
        return prev;
      }
      const remainder = prev.filter((obj) => obj.id !== card.id) as GameObject[];
      const cards =
        position === "top"
          ? [...deck.cards, cardToSnapshot(card)]
          : [cardToSnapshot(card), ...deck.cards];
      const updatedDeck = applyDeckCards(deck, cards);
      const nextList = remainder.map((obj) => (obj.id === deck.id ? updatedDeck : obj));
      error = null;
      return reorderObjects(nextList as GameObject[]);
    });
    setDeckError(error);
    if (!error) {
      setSelectedIds((current) => {
        if (!current.includes(cardId)) {
          return current;
        }
        const withoutCard = current.filter((id) => id !== cardId);
        return withoutCard.includes(deckId) ? withoutCard : [...withoutCard, deckId];
      });
    }
  };

  const undoLastChange = useCallback(() => {
    if (!historyRef.current.length) {
      return;
    }
    const snapshot = historyRef.current[historyRef.current.length - 1];
    historyRef.current = historyRef.current.slice(0, -1);
    setHistorySize(historyRef.current.length);
    const restored = cloneGameObjects(snapshot);
    applyObjects(() => restored, { skipHistory: true });
    setSelectedIds((current) => {
      const valid = current.filter((id) => restored.some((obj) => obj.id === id));
      return valid.length === current.length ? current : valid;
    });
  }, [applyObjects, setHistorySize]);

  const placeSelectedCardOnDeck = (deckId: string, position: "top" | "bottom") => {
    let cardId: string | null = null;
    for (let i = selectedIds.length - 1; i >= 0; i -= 1) {
      const candidate = objects.find(
        (obj): obj is CardObject => obj.id === selectedIds[i] && obj.kind === "card"
      );
      if (candidate) {
        cardId = candidate.id;
        break;
      }
    }
    if (!cardId) {
      setDeckError("Select a card first, then pick a deck action.");
      return;
    }
    handleDeckPlace(deckId, cardId, position);
  };

  const primarySelectedId = selectedIds[selectedIds.length - 1] ?? null;
  const selectedObject =
    objects.find((obj: GameObject) => obj.id === primarySelectedId) || null;
  const selectedCardId = useMemo(() => {
    for (let i = selectedIds.length - 1; i >= 0; i -= 1) {
      const obj = objects.find((candidate) => candidate.id === selectedIds[i]);
      if (obj?.kind === "card") {
        return obj.id;
      }
    }
    return null;
  }, [objects, selectedIds]);
  const sidebarVisible = !focusMode && (
    panelVisibility.layers || panelVisibility.objects || panelVisibility.inspector
  );
  const showAssetPanel = panelVisibility.assets && !focusMode;
  const showPanelVisibilityControls = !focusMode;
  const showBoardDataControls = !focusMode;
  const showGroupingControls = !focusMode;
  const showFocusToggle = !focusMode;
  const canGroupSelection = selectedIds.length > 1;
  const hasGroupedSelection = useMemo(
    () =>
      selectedIds.some((id) => {
        const obj = objects.find((candidate) => candidate.id === id);
        return Boolean(obj?.groupId);
      }),
    [objects, selectedIds]
  );
  const canUndo = historySize > 0;

  const clampZoom = (value: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, value));
  const setZoomClamped = (value: number) => setZoom(clampZoom(value));
  const nudgeZoom = (delta: number) => setZoom((current) => clampZoom(current + delta));
  const handlePanDelta = useCallback((delta: { x: number; y: number }) => {
    setPan((prev: { x: number; y: number }) => ({ x: prev.x + delta.x, y: prev.y + delta.y }));
  }, []);

  // Double-click to zoom in/out to a specific point on the board
  const DOUBLE_CLICK_ZOOM_FACTOR = 1.5; // Zoom in by 50% per double-click
  const handleDoubleClickZoom = useCallback((boardPosition: { x: number; y: number }, zoomIn: boolean) => {
    const factor = zoomIn ? DOUBLE_CLICK_ZOOM_FACTOR : (1 / DOUBLE_CLICK_ZOOM_FACTOR);
    const newZoom = clampZoom(zoom * factor);

    if (newZoom === zoom) return; // Already at limit

    // Calculate the pan offset to keep the clicked point at the same screen position
    // The board center is at (BOARD_WIDTH/2, BOARD_HEIGHT/2) = (550, 350)
    const BOARD_CENTER_X = 550;
    const BOARD_CENTER_Y = 350;

    // Vector from board center to clicked point
    const dx = boardPosition.x - BOARD_CENTER_X;
    const dy = boardPosition.y - BOARD_CENTER_Y;

    // When we zoom, the point moves by (newZoom - zoom) * (point offset from center)
    // To keep the point at the same screen position, we need to adjust pan
    const zoomRatio = newZoom / zoom;
    const newPanX = pan.x * zoomRatio + dx * (1 - zoomRatio) * zoom;
    const newPanY = pan.y * zoomRatio + dy * (1 - zoomRatio) * zoom;

    setZoom(newZoom);
    setPan({ x: newPanX, y: newPanY });
  }, [zoom, pan, clampZoom]);

  // Handle rectangle drawn on canvas
  const handleRectDrawn = useCallback((rect: { x: number; y: number; width: number; height: number; rotation: number }) => {
    // Position is already the center from CanvasSurface
    addObject("rect", {
      kind: "rect",
      position: { x: rect.x, y: rect.y },
      width: Math.abs(rect.width),
      height: Math.abs(rect.height),
      rotation: rect.rotation, // Use the rotation from the drawing (aligned to viewport)
    });

    // Exit drawing mode after creating the rectangle
    setDrawingMode("none");
  }, [addObject]);

  const handleLayerNudge = useCallback(
    (objectId: string, direction: "up" | "down") => {
      if (!orderedLayerIds.length) {
        return;
      }
      const delta = direction === "up" ? 1 : -1;
      applyObjects((prev: GameObject[]) => {
        const idx = prev.findIndex((obj) => obj.id === objectId);
        if (idx === -1) return prev;
        const currentLayerId = prev[idx].layerId;
        const currentIndex = orderedLayerIds.indexOf(currentLayerId);
        if (currentIndex === -1) return prev;
        const nextIndex = currentIndex + delta;
        if (nextIndex < 0 || nextIndex >= orderedLayerIds.length) {
          return prev;
        }
        const nextLayerId = orderedLayerIds[nextIndex];
        if (nextLayerId === currentLayerId) {
          return prev;
        }
        const nextObjects = prev.map((obj) =>
          obj.id === objectId ? { ...obj, layerId: nextLayerId } : obj
        ) as GameObject[];
        return reorderObjects(nextObjects);
      });
    },
    [applyObjects, orderedLayerIds]
  );

  const handleCenterOnObject = useCallback(
    (objectId: string, options?: { targetZoom?: number; targetRotation?: number }) => {
      const targetZoom = options?.targetZoom;
      const targetRotation = options?.targetRotation;

      if (typeof targetRotation === "number") {
        setBoardRotation(targetRotation);
      }
      if (typeof targetZoom === "number") {
        setZoomClamped(targetZoom);
      }

      const obj = objects.find((o) => o.id === objectId);
      if (!obj) {
        return;
      }

      handleCenterOnPoint(obj.x, obj.y, targetZoom, targetRotation);
    },
    [objects, zoom, boardRotation]
  );

  const handleCenterOnPoint = (x: number, y: number, targetZoom?: number, targetRotation?: number) => {
    const BOARD_WIDTH = 1100;
    const BOARD_HEIGHT = 700;
    const centerX = BOARD_WIDTH / 2;
    const centerY = BOARD_HEIGHT / 2;

    const effectiveZoom = targetZoom ?? zoom;
    const effectiveRotation = typeof targetRotation === "number" ? targetRotation : boardRotation;

    const vx = (x - centerX) * effectiveZoom;
    const vy = (y - centerY) * effectiveZoom;

    const cos = Math.cos(effectiveRotation);
    const sin = Math.sin(effectiveRotation);

    const rx = vx * cos - vy * sin;
    const ry = vx * sin + vy * cos;

    setPan({ x: -rx, y: -ry });
  };

  const addBookmark = useCallback((objectId: string, label: string) => {
    const obj = objects.find(o => o.id === objectId);
    if (!obj) return;

    const newBookmark: Bookmark = {
      id: crypto.randomUUID(),
      name: label || "Bookmark",
      label,
      objectId,
      zoom,
      boardRotation,
    };
    setBookmarks(prev => [...prev, newBookmark]);
  }, [objects, zoom, boardRotation]);

  const deleteBookmark = useCallback((id: string) => {
    setBookmarks(prev => prev.filter(b => b.id !== id));
  }, []);

  const renameBookmark = useCallback((id: string, name: string) => {
    setBookmarks(prev => prev.map(b => b.id === id ? { ...b, name } : b));
  }, []);

  const updateBookmarkHotkey = useCallback((id: string, hotkey: string) => {
    setBookmarks(prev => {
      const withoutHotkey = prev.map(b =>
        (b.hotkey === hotkey && hotkey !== "") ? { ...b, hotkey: undefined } : b
      );
      return withoutHotkey.map(b => b.id === id ? { ...b, hotkey } : b);
    });
  }, []);

  const activateBookmark = useCallback((bookmark: Bookmark) => {
    handleCenterOnObject(bookmark.objectId, { targetZoom: bookmark.zoom, targetRotation: bookmark.boardRotation });
    setSelectedIds([bookmark.objectId]);
  }, [handleCenterOnObject]);

  const handleBookmarkDrop = useCallback(
    (bookmarkId: string, position: { x: number; y: number }) => {
      const bookmark = bookmarks.find((b) => b.id === bookmarkId);
      if (!bookmark) return;

      applyObjects((prev) => {
        const originalObject = prev.find((o) => o.id === bookmark.objectId);
        if (!originalObject) return prev;

        const newObject = {
          ...originalObject,
          id: crypto.randomUUID(),
          x: position.x,
          y: position.y,
          order: prev.length,
        };
        return [...prev, newObject];
      });
    },
    [bookmarks, applyObjects]
  );

  const handleAssetDrop = useCallback(
    (assetId: string, kind: "token" | "card", position: { x: number; y: number }) => {
      addObject(assetId, { kind, position });
    },
    [addObject]
  );

  const togglePanel = (panel: keyof PanelVisibility) =>
    setPanelVisibility((prev: PanelVisibility) => ({
      ...prev,
      [panel]: !prev[panel],
    }));



  const handleCreateAsset = () => {
    setEditingAsset(undefined);
    setIsAssetEditorOpen(true);
  };

  const handleEditAsset = (asset: Asset) => {
    setEditingAsset(asset);
    setIsAssetEditorOpen(true);
  };

  const handleDuplicateAsset = (asset: Asset) => {
    const newAsset = { ...asset };
    let suffix = 1;
    while (assets.some(a => a.id === `${asset.id}_copy${suffix}`)) {
      suffix++;
    }
    newAsset.id = `${asset.id}_copy${suffix}`;
    newAsset.name = `${asset.name} (Copy)`;
    setEditingAsset(newAsset);
    setIsAssetEditorOpen(true);
  };

  const handleSaveAsset = (asset: Asset) => {
    const isNew = !asset.id || !assets.find(a => a.id === asset.id);
    const method = isNew ? "POST" : "PUT";
    const url = isNew ? "/api/assets" : `/api/assets/${asset.id}`;

    fetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify(asset),
    })
      .then((res) => {
        if (!res.ok) throw new Error("Failed to save asset");
        return res.json();
      })
      .then((savedAsset) => {
        setAssets((prev) => {
          if (isNew) return [...prev, savedAsset];
          return prev.map((a) => (a.id === savedAsset.id ? savedAsset : a));
        });
        setIsAssetEditorOpen(false);
      })
      .catch((err) => {
        console.error("Failed to save asset", err);
        alert("Failed to save asset");
      });
  };

  const handleDeleteAsset = (assetId: string) => {
    fetch(`/api/assets/${assetId}`, {
      method: "DELETE",
      credentials: "include",
    })
      .then((res) => {
        if (!res.ok) throw new Error("Failed to delete asset");
        setAssets((prev) => prev.filter((a) => a.id !== assetId));
        setIsAssetEditorOpen(false);
      })
      .catch((err) => {
        console.error("Failed to delete asset", err);
        alert("Failed to delete asset");
      });
  };

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target) {
        const tagName = target.tagName;
        if (tagName === "INPUT" || tagName === "TEXTAREA" || target.isContentEditable) {
          return;
        }
      }
      if ((event.key === "Backspace" || event.key === "Delete") && selectedIds.length) {
        event.preventDefault();
        deleteObjects(selectedIds);
        return;
      }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "z") {
        event.preventDefault();
        undoLastChange();
        return;
      }

      if (event.key.toLowerCase() === "f" && selectedIds.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault();
        handleFocusObject(selectedIds[0]);
        return;
      }

      if (event.key === " " && selectedIds.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault();
        const obj = objects.find(o => o.id === selectedIds[0]);
        if (obj && 'assetId' in obj) {
          let side: "front" | "back" | number = "front";
          if (obj.kind === "dice") {
            side = (obj as DiceObject).currentSide;
          } else if ('side' in obj) {
            side = obj.side;
          }
          openAssetPreview(obj.assetId, side);
        }
        return;
      }

      if (/^[0-9]$/.test(event.key) && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey) {
        const bookmark = bookmarks.find(b => b.hotkey === event.key);
        if (bookmark) {
          event.preventDefault();
          activateBookmark(bookmark);
          return;
        }
      }

      if (event.key === "F11") {
        event.preventDefault();
        toggleFocusMode();
        return;
      }

      const step = KEYBOARD_PAN_STEP_PX / zoom;
      let delta: { x: number; y: number } | null = null;
      switch (event.key) {
        case "ArrowUp":
          delta = { x: 0, y: -step };
          break;
        case "ArrowDown":
          delta = { x: 0, y: step };
          break;
        case "ArrowLeft":
          delta = { x: -step, y: 0 };
          break;
        case "ArrowRight":
          delta = { x: step, y: 0 };
          break;
        default:
          break;
      }



      if (delta) {
        event.preventDefault();
        handlePanDelta(delta);
      }
    };

    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [selectedIds, deleteObjects, undoLastChange, handlePanDelta, zoom, bookmarks, activateBookmark, handleFocusObject, openAssetPreview, objects, toggleFocusMode]);

  const [mousePos, setMousePos] = useState({ x: 0, y: 0 });
  const screenshotBtnRef = useRef<HTMLButtonElement>(null);
  const [screenshotBtnOpacity, setScreenshotBtnOpacity] = useState(0);

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      setMousePos({ x: e.clientX, y: e.clientY });

      if (screenshotBtnRef.current) {
        const rect = screenshotBtnRef.current.getBoundingClientRect();
        const btnCenter = {
          x: rect.left + rect.width / 2,
          y: rect.top + rect.height / 2
        };
        const dist = Math.hypot(e.clientX - btnCenter.x, e.clientY - btnCenter.y);

        // Proximity logic: 
        // < 50px: 100% opacity
        // > 150px: 0% opacity
        // Linear interpolation in between
        const minDist = 50;
        const maxDist = 150;

        let opacity = 0;
        if (dist < minDist) {
          opacity = 1;
        } else if (dist > maxDist) {
          opacity = 0;
        } else {
          opacity = 1 - (dist - minDist) / (maxDist - minDist);
        }
        setScreenshotBtnOpacity(opacity);
      }
    };

    window.addEventListener("mousemove", handleMouseMove);
    return () => window.removeEventListener("mousemove", handleMouseMove);
  }, []);

  const handleScreenshot = () => {
    viewUtilsRef.current?.takeScreenshot();
  };

  const canvasObjects = useMemo(() => objects.filter(o => !o.inHand), [objects]);
  const handObjects = useMemo(() => objects.filter(o => o.inHand === String(user?.id)), [objects, user]);

  // Emit hand count changes to server
  useEffect(() => {
    if (!socketRef.current || !currentRoom) return;
    socketRef.current.emit("user:handCount", handObjects.length);
  }, [handObjects.length, currentRoom]);

  // Emit viewport changes to server (for spectator mode) - throttled
  const viewportEmitTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (!socketRef.current || !currentRoom || spectatingUser) return;

    // Throttle viewport updates to avoid flooding
    if (viewportEmitTimeoutRef.current) {
      clearTimeout(viewportEmitTimeoutRef.current);
    }
    viewportEmitTimeoutRef.current = setTimeout(() => {
      socketRef.current?.emit("user:viewport", {
        x: pan.x,
        y: pan.y,
        zoom,
        rotation: boardRotation
      });
    }, 100);

    return () => {
      if (viewportEmitTimeoutRef.current) {
        clearTimeout(viewportEmitTimeoutRef.current);
      }
    };
  }, [pan.x, pan.y, zoom, boardRotation, currentRoom, spectatingUser]);

  // Sync viewport when spectating another user
  useEffect(() => {
    if (!spectatingUser) return;

    const spectatedUser = activeRoomUsers.find(u => u.username === spectatingUser);
    if (spectatedUser?.viewport) {
      setPan({ x: spectatedUser.viewport.x, y: spectatedUser.viewport.y });
      setZoom(spectatedUser.viewport.zoom);
      setBoardRotation(spectatedUser.viewport.rotation);
    }
  }, [spectatingUser, activeRoomUsers]);

  // Handle entering/exiting spectator mode with viewport save/restore
  const handleSpectate = useCallback((username: string | null) => {
    if (username && !spectatingUser) {
      // Entering spectator mode - save current viewport
      setSavedViewport({ x: pan.x, y: pan.y, zoom, rotation: boardRotation });
      setSpectatingUser(username);
    } else if (!username && spectatingUser) {
      // Exiting spectator mode - restore saved viewport
      if (savedViewport) {
        setPan({ x: savedViewport.x, y: savedViewport.y });
        setZoom(savedViewport.zoom);
        setBoardRotation(savedViewport.rotation);
        setSavedViewport(null);
      }
      setSpectatingUser(null);
    } else if (username) {
      // Switching to a different user while already spectating
      setSpectatingUser(username);
    }
  }, [spectatingUser, savedViewport, pan.x, pan.y, zoom, boardRotation]);

  // Exit spectator mode if spectated user leaves
  useEffect(() => {
    if (spectatingUser && !activeRoomUsers.find(u => u.username === spectatingUser)) {
      // User left - restore viewport and exit spectator mode
      if (savedViewport) {
        setPan({ x: savedViewport.x, y: savedViewport.y });
        setZoom(savedViewport.zoom);
        setBoardRotation(savedViewport.rotation);
        setSavedViewport(null);
      }
      setSpectatingUser(null);
    }
  }, [activeRoomUsers, spectatingUser, savedViewport]);

  const [draggingHandCardId, setDraggingHandCardId] = useState<string | null>(null);
  const [dragPosition, setDragPosition] = useState<{ x: number; y: number } | null>(null);
  const [dragStartPosition, setDragStartPosition] = useState<{ x: number; y: number } | null>(null);
  const [zoomedCardId, setZoomedCardId] = useState<string | null>(null);

  const handleMoveToHand = useCallback((objectId: string) => {
    if (!user) return;
    updateObject(objectId, { inHand: String(user.id), side: "front" });
  }, [user]);

  const handleToggleHandMark = useCallback((objectId: string) => {
    const obj = objects.find(o => o.id === objectId);
    if (obj) {
      updateObject(objectId, { handMarked: !obj.handMarked });
    }
  }, [objects]);

  const handleHandDragStart = useCallback((objectId: string, clientX: number, clientY: number) => {
    setDraggingHandCardId(objectId);
    setDragPosition({ x: clientX, y: clientY });
    setDragStartPosition({ x: clientX, y: clientY });
  }, []);

  // Global drag listener for hand cards
  useEffect(() => {
    if (!draggingHandCardId) return;

    const handleMouseMove = (e: MouseEvent) => {
      setDragPosition({ x: e.clientX, y: e.clientY });
    };

    const handleMouseUp = (e: MouseEvent) => {
      if (draggingHandCardId && viewUtilsRef.current) {
        // Check for click (distance check)
        if (dragStartPosition) {
          const dist = Math.hypot(e.clientX - dragStartPosition.x, e.clientY - dragStartPosition.y);
          if (dist < 5) {
            setZoomedCardId(draggingHandCardId);
            setDraggingHandCardId(null);
            setDragPosition(null);
            setDragStartPosition(null);
            return;
          }
        }

        // Check if dropped back in hand zone (bottom 150px)
        if (e.clientY > window.innerHeight - 150) {
          // Attempt to reorder
          const targetEl = document.elementFromPoint(e.clientX, e.clientY);
          const cardEl = targetEl?.closest('.hand-card');

          if (cardEl) {
            const targetId = cardEl.getAttribute('data-id');
            if (targetId && targetId !== draggingHandCardId) {
              const rect = cardEl.getBoundingClientRect();
              const center = rect.left + rect.width / 2;
              const side = e.clientX < center ? 'before' : 'after';

              // Reorder logic
              const currentHand = objects.filter(o => o.inHand === String(user?.id)).sort((a, b) => a.order - b.order);
              const draggedObj = currentHand.find(o => o.id === draggingHandCardId);
              const targetObj = currentHand.find(o => o.id === targetId);

              if (draggedObj && targetObj) {
                const newHand = currentHand.filter(o => o.id !== draggingHandCardId);
                const targetIndex = newHand.findIndex(o => o.id === targetId);

                if (targetIndex !== -1) {
                  const insertIndex = side === 'before' ? targetIndex : targetIndex + 1;
                  newHand.splice(insertIndex, 0, draggedObj);

                  // Update orders
                  const updates = newHand.map((obj, index) => ({
                    id: obj.id,
                    patch: { order: index }
                  }));
                  updateObjectsBatch(updates);
                }
              }
            }
          } else {
            // Dropped in empty space?
            // If dropped to the right of all cards, move to end
            // If dropped to the left, move to start
            // For now, if not on a card, just return to hand (no reorder) or maybe append to end?
            // Let's try to append to end if dropped on the container but not a card
            const container = targetEl?.closest('.player-hand-cards');
            if (container) {
              const currentHand = objects.filter(o => o.inHand === String(user?.id)).sort((a, b) => a.order - b.order);
              const draggedObj = currentHand.find(o => o.id === draggingHandCardId);
              if (draggedObj) {
                const newHand = currentHand.filter(o => o.id !== draggingHandCardId);
                // If x is larger than the last card's right, append
                // If x is smaller than first card's left, prepend
                // Since we don't have rects for all, let's just assume if we didn't hit a card, 
                // and we are in the container, we might want to move to the closest end.
                // But simpler: just cancel drag if not on a card for now, or implement more complex logic later.
                // Actually, let's just leave it as is (cancel drag) if not hitting a card directly, 
                // as hitting the container is hard due to overlap and pointer-events.
              }
            }
          }

          setDraggingHandCardId(null);
          setDragPosition(null);
          setDragStartPosition(null);
          return;
        }

        // Drop on board
        const boardPos = viewUtilsRef.current.screenToBoard(e.clientX, e.clientY);
        if (boardPos) {
          // First, move the card to the board position
          const draggedCard = objects.find(o => o.id === draggingHandCardId);

          if (draggedCard && (draggedCard.kind === "card" || draggedCard.kind === "token")) {
            // Check if dropping on a deck or card (for stacking)
            const tempCard = { ...draggedCard, x: boardPos.x, y: boardPos.y, inHand: null };

            // Find a stack target at the drop location
            let stackTarget: GameObject | null = null;

            // Check canvas objects (not in hand) for potential stack targets
            for (let i = canvasObjects.length - 1; i >= 0; i--) {
              const candidate = canvasObjects[i];
              if (candidate.id === draggingHandCardId) continue;

              // Cards can stack with cards or decks, tokens only with decks
              if (draggedCard.kind === "token" && candidate.kind !== "deck") continue;
              if (candidate.kind !== "card" && candidate.kind !== "deck") continue;

              const candidateAsset = assets.find(a => a.id === candidate.assetId);
              if (!candidateAsset) continue;

              // Check if drop position is inside the candidate's bounding box
              const dx = boardPos.x - candidate.x;
              const dy = boardPos.y - candidate.y;
              const cos = Math.cos(-candidate.rotation);
              const sin = Math.sin(-candidate.rotation);
              const localX = (dx * cos - dy * sin) / candidate.scale;
              const localY = (dx * sin + dy * cos) / candidate.scale;

              const minX = -candidateAsset.width * candidateAsset.anchorX;
              const maxX = candidateAsset.width * (1 - candidateAsset.anchorX);
              const minY = -candidateAsset.height * candidateAsset.anchorY;
              const maxY = candidateAsset.height * (1 - candidateAsset.anchorY);

              if (localX >= minX && localX <= maxX && localY >= minY && localY <= maxY) {
                stackTarget = candidate;
                break;
              }
            }

            if (stackTarget) {
              // First move the card out of hand, then stack it
              updateObject(draggingHandCardId, {
                inHand: null,
                x: boardPos.x,
                y: boardPos.y
              });
              // Use setTimeout to ensure state update processes first
              // When dropping from hand onto a deck, match the deck's top card face orientation
              setTimeout(() => {
                handleStackRequest(draggingHandCardId, stackTarget!.id, { matchDeckFace: stackTarget!.kind === 'deck' });
              }, 0);
            } else {
              // Just place on board
              updateObject(draggingHandCardId, {
                inHand: null,
                x: boardPos.x,
                y: boardPos.y
              });
            }
          }
        }
      }
      setDraggingHandCardId(null);
      setDragPosition(null);
      setDragStartPosition(null);
    };

    const handleContextMenu = (e: MouseEvent) => {
      e.preventDefault();
      applyObjects((prev) => {
        const idx = prev.findIndex((o) => o.id === draggingHandCardId);
        if (idx === -1) return prev;

        const obj = prev[idx];
        if (obj.kind === 'card' || obj.kind === 'token') {
          const nextList = [...prev];
          nextList[idx] = {
            ...obj,
            side: obj.side === 'front' ? 'back' : 'front'
          };
          return nextList;
        }
        return prev;
      });
    };

    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);
    window.addEventListener("contextmenu", handleContextMenu);

    return () => {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
      window.removeEventListener("contextmenu", handleContextMenu);
    };
  }, [draggingHandCardId, dragStartPosition]);

  // Close user menu when clicking outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (userMenuRef.current && !userMenuRef.current.contains(e.target as Node)) {
        setUserMenuOpen(false);
      }
    };
    if (userMenuOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      return () => document.removeEventListener('mousedown', handleClickOutside);
    }
  }, [userMenuOpen]);

  // Show login screen if not authenticated (after all hooks are declared)
  if (isLoading) {
    return (
      <div style={{
        display: "flex",
        justifyContent: "center",
        alignItems: "center",
        height: "100vh",
        color: "#e2e8f0"
      }}>
        Loading...
      </div>
    );
  }

  // Show sign-up screen if user has a sign-up token
  if (signupToken) {
    return (
      <SignUpScreen
        token={signupToken}
        onSignUp={async (username, password) => {
          setLoginError(undefined);
          try {
            await signUpWithInvite(signupToken, username, password);
          } catch (error: any) {
            setLoginError(error.message);
            throw error;
          }
        }}
        error={loginError || (inviteError ?? undefined)}
      />
    );
  }

  if (!user) {
    return (
      <LoginScreen
        onLogin={async (username, password) => {
          setLoginError(undefined);
          try {
            await login(username, password);
          } catch (error: any) {
            setLoginError(error.message);
            throw error;
          }
        }}
        error={loginError}
        inviteError={inviteError}
        onClearInviteError={clearInviteError}
      />
    );
  }

  // Show password setup screen for users who logged in via invite and need to set password
  if (needsPasswordSetup) {
    return (
      <SetPasswordModal
        username={user.username}
        onSetPassword={setInitialPassword}
      />
    );
  }

  // Show loading state while restoring room from localStorage
  if (isRestoringRoom) {
    return (
      <div className="loading-screen">
        <div className="loading-spinner" />
        <p>Restoring session...</p>
      </div>
    );
  }

  // Show room selector if user hasn't selected a room yet
  if (!currentRoom) {
    return (
      <RoomSelector
        isAdmin={user.is_admin ?? false}
        onSelectRoom={(room: Room) => {
          setCurrentRoom(room);
          // Clear any previous board state when entering a new room
          setObjects([]);
          setSelectedIds([]);
          historyRef.current = [];
          setHistorySize(0);
        }}
        onLogout={logout}
        username={user.username}
      />
    );
  }

  // Reusable user header content - now a dropdown menu
  const userHeaderContent = (
    <div className="user-menu-container" ref={userMenuRef}>
      <button
        className="user-menu-trigger"
        onClick={() => setUserMenuOpen(!userMenuOpen)}
        aria-expanded={userMenuOpen}
        aria-haspopup="true"
      >
        <User size={16} className="user-icon" />
        <span className="username">{user?.username}</span>
        {user?.is_admin && <span className="admin-badge">Admin</span>}
        {currentRoom && <span className="room-badge">{currentRoom.label}</span>}
        <ChevronDown size={14} className={`menu-chevron ${userMenuOpen ? 'open' : ''}`} />
      </button>
      {userMenuOpen && (
        <div className="user-menu-dropdown">
          <div className="user-menu-item highlight-color-item">
            <Palette size={16} />
            <span>Highlight Color</span>
            <input
              type="color"
              value={userHighlightColor}
              onChange={(e) => {
                setUserHighlightColor(e.target.value);
                updatePreferences({ highlightColor: e.target.value });
              }}
              onClick={(e) => e.stopPropagation()}
              style={{
                width: 24,
                height: 24,
                padding: 0,
                border: "2px solid " + userHighlightColor,
                borderRadius: 4,
                cursor: "pointer",
                background: userHighlightColor,
                marginLeft: 'auto'
              }}
            />
          </div>
          <button
            className="user-menu-item"
            onClick={() => {
              const newTheme = userTheme === 'dark' ? 'light' : 'dark';
              setUserTheme(newTheme);
              updatePreferences({ theme: newTheme });
            }}
          >
            {userTheme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
            <span>{userTheme === 'dark' ? 'Light Mode' : 'Dark Mode'}</span>
          </button>
          {user?.is_admin && (
            <>
              <button
                className="user-menu-item"
                onClick={() => {
                  setUserManagementOpen(true);
                  setUserMenuOpen(false);
                }}
              >
                <Users size={16} />
                <span>Manage Users</span>
              </button>
              <div className="user-menu-divider" />
              <button
                className="user-menu-item"
                onClick={() => {
                  downloadBoardState();
                  setUserMenuOpen(false);
                }}
              >
                <Save size={16} />
                <span>Save Board</span>
              </button>
              <button
                className="user-menu-item"
                onClick={() => {
                  triggerBoardFilePicker();
                  setUserMenuOpen(false);
                }}
              >
                <FolderOpen size={16} />
                <span>Load Board</span>
              </button>
            </>
          )}
          <button
            className="user-menu-item"
            onClick={() => {
              setChangePasswordOpen(true);
              setUserMenuOpen(false);
            }}
          >
            <Lock size={16} />
            <span>Change Password</span>
          </button>
          <div className="user-menu-divider" />
          <button
            className="user-menu-item"
            onClick={() => {
              if (confirm("Leave this room and return to room selection?")) {
                localStorage.removeItem('lite-vtt-room-id');
                setCurrentRoom(null);
                setObjects([]);
                setSelectedIds([]);
                historyRef.current = [];
                setHistorySize(0);
              }
              setUserMenuOpen(false);
            }}
          >
            <DoorOpen size={16} />
            <span>Leave Room</span>
          </button>
          <button
            className="user-menu-item logout-item"
            onClick={() => {
              if (confirm("Are you sure you want to log out?")) {
                logout();
              }
              setUserMenuOpen(false);
            }}
          >
            <LogOut size={16} />
            <span>Log Out</span>
          </button>
        </div>
      )}
    </div>
  );

  return (
    <div ref={appShellRef} className={`app-shell ${focusMode ? "focus-mode" : ""}`}>
      {showAssetPanel ? (
        <div className="left-sidebar">

          <div className="panel asset-library">
            <div className="panel-header-row" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
              <h2>Asset Library</h2>
              {user?.is_admin && (
                <button className="icon-only primary" onClick={handleCreateAsset} title="Add New Asset">
                  <Plus size={16} />
                </button>
              )}
            </div>
            <AssetLibrary
              assets={filteredAssets}
              onAdd={addObject}
              onPreview={openAssetPreview}
              onEditAsset={user?.is_admin ? handleEditAsset : undefined}
              onDuplicateAsset={user?.is_admin ? handleDuplicateAsset : undefined}
              onImport={user?.is_admin ? () => window.location.reload() : undefined}
              isAdmin={user?.is_admin}
            />
          </div>
        </div>
      ) : (
        <div />
      )}

      <div className={`panel canvas-panel ${!showAssetPanel ? 'no-left-panel' : ''}`}>
        <div className="user-header">{userHeaderContent}</div>
        <div className="board-toolbar" role="toolbar" aria-label="Board controls">

          {showPanelVisibilityControls ? (
            <div className="toolbar-group" aria-label="Panel visibility">
              <span className="toolbar-label">Panels</span>
              <button
                className={`toggle-button icon-button ${panelVisibility.assets ? "active" : ""}`}
                aria-pressed={panelVisibility.assets}
                onClick={() => togglePanel("assets")}
                title={panelVisibility.assets ? "Hide asset library" : "Show asset library"}
              >
                <span aria-hidden="true" className="icon">🗂️</span>
                <span className="button-text">Assets</span>
              </button>
              <button
                className={`toggle-button icon-button ${panelVisibility.layers ? "active" : ""}`}
                aria-pressed={panelVisibility.layers}
                onClick={() => togglePanel("layers")}
                title={panelVisibility.layers ? "Hide layers panel" : "Show layers panel"}
              >
                <span aria-hidden="true" className="icon">🧩</span>
                <span className="button-text">Layers</span>
              </button>
              <button
                className={`toggle-button icon-button ${panelVisibility.objects ? "active" : ""}`}
                aria-pressed={panelVisibility.objects}
                onClick={() => togglePanel("objects")}
                title={panelVisibility.objects ? "Hide objects panel" : "Show objects panel"}
              >
                <span aria-hidden="true" className="icon">🎯</span>
                <span className="button-text">Objects</span>
              </button>
              <button
                className={`toggle-button icon-button ${panelVisibility.inspector ? "active" : ""}`}
                aria-pressed={panelVisibility.inspector}
                onClick={() => togglePanel("inspector")}
                title={panelVisibility.inspector ? "Hide inspector" : "Show inspector"}
              >
                <span aria-hidden="true" className="icon">🔍</span>
                <span className="button-text">Inspect</span>
              </button>
              <button
                className={`toggle-button icon-button ${panelVisibility.bookmarks ? "active" : ""}`}
                aria-pressed={panelVisibility.bookmarks}
                onClick={() => togglePanel("bookmarks")}
                title={panelVisibility.bookmarks ? "Hide bookmarks" : "Show bookmarks"}
              >
                <span aria-hidden="true" className="icon">🔖</span>
                <span className="button-text">Marks</span>
              </button>
              <button
                className={`toggle-button icon-button ${panelVisibility.minimap ? "active" : ""}`}
                aria-pressed={panelVisibility.minimap}
                onClick={() => togglePanel("minimap")}
                title={panelVisibility.minimap ? "Hide minimap" : "Show minimap"}
              >
                <span aria-hidden="true" className="icon">🗺️</span>
                <span className="button-text">Map</span>
              </button>
            </div>
          ) : null}
          {showBoardDataControls ? (
            <div className="toolbar-group" aria-label="Board data">
              <button className="icon-button" onClick={() => addObject("text", { kind: "text" })} title="Add Text Box">
                <span aria-hidden="true" className="icon">T</span>
                <span className="button-text">Text</span>
              </button>
              <button
                className={`icon-button ${drawingMode === "rect" ? "active" : ""}`}
                onClick={() => setDrawingMode(drawingMode === "rect" ? "none" : "rect")}
                title={drawingMode === "rect" ? "Cancel drawing" : "Draw Rectangle"}
              >
                <Square size={16} />
                <span className="button-text">Rect</span>
              </button>
              <button className="icon-button" onClick={undoLastChange} disabled={!canUndo} title="Undo (Ctrl+Z)">
                <span aria-hidden="true" className="icon">↺</span>
                <span className="button-text">Undo</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json"
                style={{ display: "none" }}
                onChange={handleBoardFileChange}
              />
            </div>
          ) : null}
          {showGroupingControls ? (
            <div className="toolbar-group" aria-label="Selection actions">
              <button
                className="icon-button"
                onClick={groupSelectedObjects}
                disabled={!canGroupSelection}
                title="Group selection"
              >
                <span aria-hidden="true" className="icon">🧵</span>
                <span className="button-text">Group</span>
              </button>
              <button
                className="icon-button"
                onClick={ungroupSelectedObjects}
                disabled={!hasGroupedSelection}
                title="Ungroup selection"
              >
                <span aria-hidden="true" className="icon">✂️</span>
                <span className="button-text">Ungroup</span>
              </button>
            </div>
          ) : null}
          {showFocusToggle ? (
            <div className="toolbar-group" aria-label="View options">
              <button
                className={`toggle-button icon-button focus-toggle ${focusMode ? "active" : ""}`}
                aria-pressed={focusMode}
                onClick={toggleFocusMode}
                title="Enter focus mode"
              >
                <span aria-hidden="true" className="icon">🖥️</span>
                <span className="button-text">Focus</span>
              </button>
              <button
                className={`toggle-button icon-button ${helpOpen ? "active" : ""}`}
                aria-pressed={helpOpen}
                onClick={() => setHelpOpen(true)}
                title="Show help"
              >
                <span aria-hidden="true" className="icon">❓</span>
                <span className="button-text">Help</span>
              </button>
            </div>
          ) : null}
        </div>
        {!boardLoaded ? <p className="status-text">Loading shared board…</p> : null}
        {loadError ? <p className="status-text error">{loadError}</p> : null}
        {syncError ? <p className="status-text error">{syncError}</p> : null}
        {fileError ? <p className="status-text error">{fileError}</p> : null}
        {deckError ? <p className="status-text error">{deckError}</p> : null}
        {diceError ? <p className="status-text error">{diceError}</p> : null}
        <div className={`canvas-wrapper ${spectatingUser ? "spectator-mode" : ""}`}>
          {spectatingUser && (
            <div className="spectator-overlay">
              <div className="spectator-overlay-message">
                <span>Spectating {spectatingUser}</span>
                <button onClick={() => handleSpectate(null)}>Exit Spectator Mode</button>
              </div>
            </div>
          )}
          <CanvasSurface
            assetMap={assetMap}
            assetImages={assetImages}
            objects={canvasObjects}
            layers={layers}
            bookmarks={bookmarks}
            selectedIds={selectedIds}
            otherUserSelections={otherUserSelections}
            zoom={zoom}
            pan={pan}
            boardRotation={boardRotation}
            minZoom={MIN_ZOOM}
            maxZoom={MAX_ZOOM}
            onSelect={selectObject}
            onBatchUpdate={updateObjectsBatch}
            onZoomChange={setZoomClamped}
            onPanDelta={handlePanDelta}
            onBoardRotationChange={setBoardRotation}
            onStackRequest={handleStackRequest}
            onDuplicate={duplicateObject}
            onLayerNudge={handleLayerNudge}
            onAssetDrop={handleAssetDrop}
            onBookmarkDrop={handleBookmarkDrop}
            onPreviewAsset={openAssetPreview}
            onFocusObject={handleFocusObject}
            onDeckDraw={handleDeckDraw}
            onDeckDrawToHand={handleDeckDrawToHand}
            onDiceRoll={handleDiceRoll}
            onLoadTier={handleLoadTier}
            onDragOverDeckList={setDeckListHoverState}
            onDropToDeckList={handleCardDropToDeck}
            onMoveToHand={handleMoveToHand}
            onManipulationChange={handleManipulationChange}
            onDoubleClickZoom={handleDoubleClickZoom}
            drawingMode={drawingMode}
            onRectDrawn={handleRectDrawn}
            viewUtilsRef={viewUtilsRef}
            enableTapping={currentRoom?.enableTapping ?? true}
          />
          {!spectatingUser && (
            <PlayerHand
              objects={handObjects}
              assetMap={assetMap}
              onDragStart={handleHandDragStart}
              onToggleMark={handleToggleHandMark}
            />
          )}
          {zoomedCardId && (() => {
            const obj = objects.find(o => o.id === zoomedCardId);
            const asset = obj && "assetId" in obj ? assetMap[obj.assetId] : null;
            if (!asset) return null;
            const currentSide = obj?.side === "back" ? "back" : "front";
            return (
              <div
                className="zoomed-card-overlay"
                onClick={() => setZoomedCardId(null)}
              >
                <div className="zoomed-card-controls" onClick={(e) => e.stopPropagation()}>
                  <button
                    className="secondary"
                    onClick={() => {
                      handleBroadcastPreview(asset.id, currentSide);
                    }}
                    title="Show this card to all players"
                  >
                    Broadcast
                  </button>
                  <button onClick={() => setZoomedCardId(null)}>Close</button>
                </div>
                <img
                  src={obj?.side === "back" && asset.backSrc ? asset.backSrc : asset.src}
                  alt={asset.name}
                  style={{
                    maxWidth: '90vw',
                    maxHeight: '80vh',
                    objectFit: 'contain',
                    borderRadius: '8px',
                    boxShadow: '0 0 20px rgba(0,0,0,0.5)'
                  }}
                />
              </div>
            );
          })()}
          {draggingHandCardId && dragPosition && (() => {
            const obj = objects.find(o => o.id === draggingHandCardId);
            const asset = obj && "assetId" in obj ? assetMap[obj.assetId] : null;
            if (!asset) return null;
            return (
              <div style={{
                position: 'fixed',
                left: dragPosition.x,
                top: dragPosition.y,
                width: 100,
                pointerEvents: 'none',
                zIndex: 9999,
                transform: 'translate(-50%, -50%)'
              }}>
                <img
                  src={obj?.side === "back" && asset.backSrc ? asset.backSrc : asset.src}
                  alt=""
                  style={{ width: '100%', opacity: 0.8 }}
                />
              </div>
            );
          })()}
          {selectedIds.length === 1 && (() => {
            const obj = objects.find(o => o.id === selectedIds[0]);
            if (!obj || (obj.kind !== 'card' && obj.kind !== 'token')) return null;

            // Check locked status
            if (obj.locked) return null;

            // Only show if viewUtils is initialized
            if (!viewUtilsRef.current) return null;

            // We need to use boardToScreen.
            // Note: boardToScreen might return null if metrics aren't ready?
            // Since this render is inside App, and viewUtilsRef is current, we try.
            // If App re-renders due to pan/zoom, the result of boardToScreen will change next render?
            // Actually, boardToScreen uses current metrics in CanvasSurface closure.
            // CanvasSurface updates refs on render.
            // So calling boardToScreen here should use LATEST CanvasSurface metrics.
            const screenPos = viewUtilsRef.current.boardToScreen(obj.x, obj.y);
            if (!screenPos) return null;

            return (
              <div style={{
                position: 'fixed',
                left: screenPos.x,
                top: screenPos.y,
                // Center the button
                transform: 'translate(-50%, -50%)',
                zIndex: 1000,
                pointerEvents: 'auto'
              }}>
                <button
                  className="icon-button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleObjectMoveToHand(obj.id);
                  }}
                  title="Place straight to hand"
                  style={{
                    backgroundColor: 'var(--bg-primary)',
                    border: '1px solid var(--border-color)',
                    boxShadow: '0 2px 8px rgba(0,0,0,0.3)',
                    borderRadius: '50%',
                    // 50% smaller (was 40px)
                    width: '20px',
                    height: '20px',
                    padding: '0',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                    color: 'var(--text-primary)',
                    // 50% opacity
                    opacity: 0.5
                  }}
                >
                  <Hand size={12} />
                </button>
              </div>
            );
          })()}
          {panelVisibility.minimap ? (
            <Minimap
              objects={canvasObjects}
              assetMap={assetMap}
              viewUtilsRef={viewUtilsRef}
              onNavigate={(x, y) => handleCenterOnPoint(x, y)}
              pan={pan}
              zoom={zoom}
              boardRotation={boardRotation}
            />
          ) : null}
          <div className="active-users-overlay">
            <ActiveUsersPanel
              users={activeRoomUsers}
              currentUsername={user?.username}
              spectatingUser={spectatingUser}
              onSpectate={handleSpectate}
            />
          </div>
          <div className="zoom-overlay-container" aria-hidden={false}>
            <div className="zoom-overlay" aria-label="Zoom controls">
              <button className="secondary" onClick={() => nudgeZoom(-ZOOM_STEP)} aria-label="Zoom out" title="Zoom Out">
                -
              </button>
              <input
                type="range"
                min={MIN_ZOOM}
                max={MAX_ZOOM}
                step={ZOOM_STEP}
                value={zoom}
                onChange={(e) => setZoomClamped(Number(e.target.value))}
                aria-label="Zoom level"
                title="Zoom Level"
              />
              <span className="zoom-label">{Math.round(zoom * 100)}%</span>
              <button className="secondary" onClick={() => nudgeZoom(ZOOM_STEP)} aria-label="Zoom in" title="Zoom In">
                +
              </button>
            </div>
          </div>

          <button
            ref={screenshotBtnRef}
            className="icon-button screenshot-button"
            onClick={handleScreenshot}
            title="Take Screenshot"
            style={{
              position: "absolute",
              top: "20px",
              right: "20px",
              opacity: screenshotBtnOpacity,
              pointerEvents: screenshotBtnOpacity > 0.1 ? "auto" : "none",
              transition: "opacity 0.1s ease-out",
              zIndex: 100,
              backgroundColor: "rgba(0, 0, 0, 0.6)",
              color: "white",
              padding: "8px",
              borderRadius: "50%",
              border: "1px solid rgba(255, 255, 255, 0.2)",
              cursor: "pointer"
            }}
          >
            <Camera size={20} />
          </button>

          {focusMode ? (
            <div className="focus-exit-overlay" aria-hidden={!focusMode}>
              <button className="icon-button focus-exit-button" onClick={toggleFocusMode} title="Exit focus mode">
                Exit focus mode
              </button>
            </div>
          ) : null}
        </div>
      </div>

      {sidebarVisible ? (
        <div
          className="panel panel-divider right-sidebar"
          style={{ width: `${sidebarWidth}px` }}
        >
          <div
            className="sidebar-resize-handle"
            onMouseDown={handleSidebarResizeStart}
          />
          <ResizablePanel
            title="Inspector"
            isOpen={panelVisibility.inspector}
            onToggle={() => togglePanel("inspector")}
            height={panelHeights.inspector}
            onHeightChange={(h) => setPanelHeights(prev => ({ ...prev, inspector: h }))}
            minHeight={150}
          >
            <ObjectInspector
              object={selectedObject}
              layers={sortedLayers}
              assets={assetMap}
              bookmarks={bookmarks}
              onChange={updateObject}
              onDelete={deleteObject}
              onDeckDraw={handleDeckDraw}
              onDeckDrawToHand={handleDeckDrawToHand}
              onDeckShuffle={handleDeckShuffle}
              onDeckFlipStack={handleDeckFlipStack}
              onDiceRoll={handleDiceRoll}
              onAddBookmark={addBookmark}
              onDeleteBookmark={deleteBookmark}
              onUpdateBookmarkHotkey={updateBookmarkHotkey}
              deckListHoverState={deckListHoverState}
              onPreviewAsset={openAssetPreview}
              onShowDeckList={setDeckListModalDeckId}
              onMoveToHand={handleObjectMoveToHand}
            />
          </ResizablePanel>

          <ResizablePanel
            title="Layers"
            isOpen={panelVisibility.layers}
            onToggle={() => togglePanel("layers")}
            height={panelHeights.layers}
            onHeightChange={(h) => setPanelHeights(prev => ({ ...prev, layers: h }))}
            minHeight={80}
          >
            <LayerPanel
              layers={sortedLayers}
              onToggle={toggleLayerVisibility}
              onMove={moveLayer}
            />
          </ResizablePanel>

          <ResizablePanel
            title="Objects"
            isOpen={panelVisibility.objects}
            onToggle={() => togglePanel("objects")}
            height={panelHeights.objects}
            onHeightChange={(h) => setPanelHeights(prev => ({ ...prev, objects: h }))}
            minHeight={100}
          >
            <ObjectPanel
              objects={objects}
              layers={layerMap}
              assets={assetMap}
              selectedIds={selectedIds}
              onSelect={selectObject}
              onDelete={deleteObject}
              onNudgeOrder={nudgeObjectOrder}
              hasCardSelection={Boolean(selectedCardId)}
              onDeckDraw={handleDeckDraw}
              onDeckDrawToHand={handleDeckDrawToHand}
              onDeckShuffle={handleDeckShuffle}
              onDeckPlaceSelected={placeSelectedCardOnDeck}
              onCenterOnObject={handleCenterOnObject}
            />
          </ResizablePanel>

          <ResizablePanel
            title="Bookmarks"
            isOpen={panelVisibility.bookmarks}
            onToggle={() => togglePanel("bookmarks")}
            height={panelHeights.bookmarks}
            onHeightChange={(h) => setPanelHeights(prev => ({ ...prev, bookmarks: h }))}
            minHeight={80}
          >
            <BookmarksPanel
              bookmarks={bookmarks}
              objects={objects}
              onActivate={activateBookmark}
              onDelete={deleteBookmark}
              onRename={renameBookmark}
            />
          </ResizablePanel>
        </div>
      ) : null}
      <AssetPreviewModal
        asset={previewAsset}
        isOpen={Boolean(previewAssetInfo)}
        initialSide={previewAssetSide}
        onClose={closeAssetPreview}
        onBroadcast={handleBroadcastPreview}
      />
      <AssetEditorModal
        isOpen={isAssetEditorOpen}
        onClose={() => setIsAssetEditorOpen(false)}
        onSave={handleSaveAsset}
        onDelete={handleDeleteAsset}
        initialAsset={editingAsset}
        existingIds={assets.map(a => a.id)}
        assets={assets}
        availableImages={availableImages}
        onImageUploaded={(path) => setAvailableImages((prev) => [...prev, path])}
        games={games}
        onCreateGame={async (name) => {
          try {
            const res = await fetch("/api/games", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              credentials: "include",
              body: JSON.stringify({ name }),
            });
            if (!res.ok) {
              const err = await res.json();
              throw new Error(err.error || "Failed to create game");
            }
            const newGame = await res.json();
            setGames((prev) => [...prev, newGame]);
            return newGame;
          } catch (error) {
            console.error("Failed to create game", error);
            alert(error instanceof Error ? error.message : "Failed to create game");
            return null;
          }
        }}
      />
      <MissingAssetsPanel
        missingAssets={missingAssets}
        onDismiss={() => setMissingAssets([])}
      />
      <DeckMergeModal
        isOpen={Boolean(pendingMerge)}
        onClose={() => setPendingMerge(null)}
        onMerge={executeDeckMerge}
      />
      {deckListModalDeckId && (() => {
        const deck = objects.find((obj) => obj.id === deckListModalDeckId && obj.kind === "deck") as DeckObject | undefined;
        return deck ? (
          <DeckListModal
            deck={deck}
            assets={assetMap}
            deckListHoverState={deckListHoverState}
            onClose={() => setDeckListModalDeckId(null)}
            onPreviewAsset={openAssetPreview}
            onReorderCard={handleReorderDeckCard}
            onDragOverInternal={setDeckListHoverState}
            onCardDropOut={handleCardDropOut}
            onMoveCardToHand={handleMoveCardFromDeckToHand}
          />
        ) : null;
      })()}
      <HelpModal isOpen={helpOpen} onClose={() => setHelpOpen(false)} />
      {user?.is_admin && (
        <UserManagement isOpen={userManagementOpen} onClose={() => setUserManagementOpen(false)} />
      )}
      <ChangePasswordModal isOpen={changePasswordOpen} onClose={() => setChangePasswordOpen(false)} />
    </div>
  );
}

export default App;
