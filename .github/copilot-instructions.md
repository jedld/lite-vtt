# Lite VTT – Copilot Instructions
## Big Picture
- Hybrid workspace: Python scanner (`scan_and_mask.py`), Vite/React frontend (`web/`), Express + socket.io backend (`server/`); scanner outputs feed the VTT asset library.
- Transparency pipeline: scanner writes `scan.png`, `scan-mask.png`, `scan-crop.png`, `scan-processed.png`, and metadata JSON under `artifacts/`; frontend assets live in `web/public/assets`, registered via `manifest.json`; shared token placements persist in room-scoped files under `server/data/rooms/`.
- Realtime sync = REST + websockets: the client sends patches to `/api/board-state?roomId=X`, and the server echoes updates to browsers in that room via Socket.IO room channels (`room:{roomId}`).
- **Game Rooms**: Users select a room after login; each room is an isolated game instance with its own board state. Admins can create/edit/delete rooms and configure which asset categories (games) are available per room.
## Environment & Commands
- Python tooling expects a local venv and the packages in `requirements.txt` (opencv-python, numpy, Pillow, pyinsane2); activate before running scanner code.
```bash
cd /home/jedld/workspace/lite-vtt
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
```
- Frontend dev uses Vite: `cd web && npm install && npm run dev` (port 5173, proxying `/api` + `/socket.io` to 4000 as configured in `vite.config.ts`).
- Backend dev uses Express: `cd server && npm install && npm start`; `npm run check` sets `RUN_ONCE=true` to verify that `data/board-state.json` is readable without binding a port.
- `./scripts/run-stack.sh` installs missing dependencies once, validates ports with `lsof`, spawns both dev servers, and cleans up via PID files; prefer it for "happy-path" local runs.
- Production preview: `cd web && npm run build`, then `cd ../server && npm start` to serve both the API and the static `web/dist` bundle.
## Scanner Pipeline
- `scan_and_mask.py` requires either `--input` (existing PNG) or `--device` (SANE/pyinsane2 identifier); bail out early if neither is provided.
- Edge extraction tunables: `--blur-kernel` is forced odd, `--canny LOW HIGH`, `--dilate-iter`, and `--min-area-ratio` (defaults 5, 50/150, 2, 0.01); expose sensible presets when adding UX hooks.
- `--pad-pixels` adds a reflective border before contouring so masks stay intact when the object touches the scanner frame; remember to unpad outputs when writing downstream tooling.
- `--crop-pixels` can remove a uniform or per-edge margin before padding/detection; accept either a single integer or four `top,right,bottom,left` values and validate they don't eat the entire frame.
- `--object-brightness` tells the contour selector whether to prefer darker or lighter regions so textured pieces touching the glass still pick the intended silhouette.
- `--auto-rotate-long-edge` aligns the detected object's longest side horizontally before cropping, rotating both the RGB scan and mask and capturing the applied degrees in metadata.
- `_save_outputs` always writes the raw scan, the full-size alpha mask, an RGB crop, an alpha-preserving auto-crop, and metadata with bbox + filenames; downstream tools should consume the JSON instead of guessing filenames.
- Scanner mode/resolution are set opportunistically if the hardware exposes those options; guard new code against missing device capabilities.
## Frontend Conventions
- `web/src/App.tsx` is the single state owner: assets, layers, objects, zoom/pan, panel visibility, current room, and socket lifecycle all live here—extend via hooks instead of new top-level singletons.
- `CanvasSurface.tsx` receives memoized `assetMap`/`assetImages` plus the authoritative `layers` order; any drag/rotate/zoom UX changes must honor `MIN_ZOOM`, `MAX_ZOOM`, and the `handlePanDelta` callback contract.
- Game objects must keep their `order` field in sync with array index (see `addObject`, `updateObject`, `nudgeObjectOrder`); always reassign sequential orders after mutations.
- Layer metadata is cloned via `createDefaultLayers`; maintain the `{ id, name, order, visible }` schema so serialization stays stable.
- Asset loading assumes every manifest entry defines `width`, `height`, and anchor values; missing data causes rendering offsets because CanvasSurface multiplies anchor deltas.
- Cards vs. tokens: Asset Library now spawns either kind; `GameObject.kind` distinguishes `token`, `card`, and `deck`. Dragging a card onto another card emits `onStackRequest` so `App.tsx` can either create a new deck (two cards) or append to an existing one. Decks persist their stack via `cards: CardSnapshot[]`, always preview the top card (their `assetId` / `side` mirrors the top snapshot), and disappear automatically when emptied.
- Keyboard affordances: Delete/Backspace removes the currently selected object, while `Ctrl+Z` / `Cmd+Z` (or the Undo button) reverts the most recent board change backed by an in-memory history stack.
- Hand cards: Right-click on a card in `PlayerHand` toggles `handMarked`; marked cards render in a separate row above unmarked cards for easy visual organization.
## Game Rooms
- **Room Selection Flow**: After login (and password setup if needed), users see `RoomSelector.tsx` to choose a room before entering the game board. The selector includes minimap previews via `RoomPreview.tsx`.
- **Room Search & Filtering**: Search rooms by name, description, or game category; filter by game type; sort by name/created/updated; toggle grid or list view.
- **Room State**: `currentRoom` in App.tsx holds the active `Room` object; leaving a room sets it to null and returns to RoomSelector.
- **Room-Scoped Board State**: Board states are stored as `room-{roomId}-state.json` under `server/data/rooms/`.
- **Socket.IO Rooms**: When a user joins a room, the client emits `room:join` with the room ID; broadcasts go only to clients in that room channel.
- **Asset Filtering**: `filteredAssets` memo filters assets based on `currentRoom.allowed_games`; assets without a `game` property always appear. The full `assets` array is still used for `assetMap` so existing objects render correctly.
- **Room API** (`/api/rooms`):
  - `GET /` – List all rooms (authenticated)
  - `GET /:id` – Get room by ID (authenticated)
  - `POST /` – Create room (admin only) with label, description, allowed_games
  - `PUT /:id` – Update room (admin only)
  - `DELETE /:id` – Delete room (admin only)
  - `POST /:id/clone` – Clone room (admin only) with new label; copies settings and board state
- **Room DB Schema** (`server/db.js`): `rooms` table with id, label, description, allowed_games (JSON array), created_by, created_at, updated_at.
- **Room Preview** (`RoomPreview.tsx`): Canvas-based minimap showing board objects; calculates bounds with padding to fit content in preview size.
## Backend & Persistence
- `server/index.js` stores canonical board state per room under `server/data/rooms/room-{roomId}-state.json`; it sanitizes every POST to ensure `objects` is an array before writing.
- Whenever `web/dist` exists the server enables `express.static(DIST_DIR)` and falls back to `index.html`, so build scripts must leave dist in place for production.
- Socket.IO uses room channels (`room:{roomId}`) for per-room broadcasts; clients join/leave rooms via `room:join`/`room:leave` events.
- The server enforces a 1 MB JSON body limit; trim payloads or bump the limit before introducing huge board states.
## Asset Workflow
- Add new tokens by dropping files in `web/public/assets/` and expanding `manifest.json` entries (`id`, `name`, `src`, optional `backSrc`, `tags`, `anchor*`, `width/height`, optional `game`); restart dev server so Vite reloads the manifest.
- **Asset Categories**: Set the `game` property on assets to group them by game/set; these appear in accordion groups in the Asset Library and can be filtered per room.
- Two-sided tokens flip via the `side` property and optional `backSrc`; ensure new tooling toggles `gameObject.side` instead of swapping asset IDs.
- Keep room state files atomic—stop the server before manual tweaks to avoid race conditions with concurrent POSTs.
