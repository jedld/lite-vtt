# Lite VTT Board Server

Small Express service that stores the shared board state so every browser session sees the same canvas.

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

- `GET /api/board-state` returns the current board snapshot.
- `POST /api/board-state` replaces the snapshot (objects, layers, selected token, zoom).

When you build the frontend (`web/dist`), this server can also serve the static files, so deploying only requires running `npm start` here.

To perform a quick health check without binding a port:
```bash
npm run check
```
This ensures the JSON file in `server/data/board-state.json` is readable/writable.
