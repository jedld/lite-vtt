# Lite VTT Board Server

Small Express + socket.io service that stores the shared token placements so every browser session sees the same canvas positions.

## Setup
```bash
cd /home/jedld/workspace/lite-vtt/server
npm install
```

## Development mode
```bash
npm start
```
The service listens on `http://localhost:4000` by default.

- `GET /api/board-state` returns the current token list (`{ objects: [...] }`).
- `POST /api/board-state` replaces the token list with the payload's `objects` array.
- `POST /api/process/:action` proxies image processing requests to the Python Flask server (port 5000).
- `POST /api/assets/upload` uploads images to `web/public/assets/user/`.
- WebSocket namespace `socket.io`: clients listen for `board:update` to receive realtime token lists immediately after any POST; new connections receive the latest snapshot automatically.

### Image Processing Proxy
The server proxies `/api/process/*` requests to the Python image processor at `http://localhost:5000`. Supported actions:
- `automask` - Auto-mask extraction with configurable parameters
- `rotate` - Simple image rotation
- `convert` - WebP format conversion
- `generate-tiers` - Create multiple resolution versions
- `preview` - Preview transformations without saving

When you build the frontend (`web/dist`), this server can also serve the static files, so deploying only requires running `npm start` here.

To perform a quick health check without binding a port:
```bash
npm run check
```
This ensures the JSON file in `server/data/board-state.json` is readable/writable.
