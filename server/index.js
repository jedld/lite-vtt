const express = require("express");
const cors = require("cors");
const path = require("path");
const fs = require("fs");

const PORT = process.env.PORT || 4000;
const DATA_DIR = path.resolve(__dirname, "data");
const DATA_FILE = path.join(DATA_DIR, "board-state.json");
const DIST_DIR = path.resolve(__dirname, "..", "web", "dist");

const ensureDataDir = () => {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(DATA_FILE)) {
    const defaultPayload = {
      objects: [],
      layers: [
        { id: "background", name: "Background", order: 0, visible: true },
        { id: "tokens", name: "Tokens", order: 1, visible: true },
        { id: "effects", name: "Effects", order: 2, visible: true }
      ],
      selectedId: null,
      zoom: 1
    };
    fs.writeFileSync(DATA_FILE, JSON.stringify(defaultPayload, null, 2));
  }
};

const readBoardState = () => {
  ensureDataDir();
  try {
    const raw = fs.readFileSync(DATA_FILE, "utf8");
    return JSON.parse(raw);
  } catch (error) {
    console.error("Failed to read board state", error);
    return {
      objects: [],
      layers: [
        { id: "background", name: "Background", order: 0, visible: true },
        { id: "tokens", name: "Tokens", order: 1, visible: true },
        { id: "effects", name: "Effects", order: 2, visible: true }
      ],
      selectedId: null,
      zoom: 1
    };
  }
};

const writeBoardState = (payload) => {
  ensureDataDir();
  fs.writeFileSync(DATA_FILE, JSON.stringify(payload, null, 2));
};

const app = express();
app.use(cors());
app.use(express.json({ limit: "1mb" }));

app.get("/api/board-state", (_req, res) => {
  const state = readBoardState();
  res.json(state);
});

app.post("/api/board-state", (req, res) => {
  try {
    const state = req.body;
    if (!state || typeof state !== "object") {
      return res.status(400).json({ error: "Invalid payload" });
    }
    const merged = {
      objects: Array.isArray(state.objects) ? state.objects : [],
      layers: Array.isArray(state.layers) ? state.layers : [],
      selectedId: typeof state.selectedId === "string" || state.selectedId === null ? state.selectedId : null,
      zoom: typeof state.zoom === "number" ? state.zoom : 1
    };
    writeBoardState(merged);
    res.json({ ok: true });
  } catch (error) {
    console.error("Failed to persist board state", error);
    res.status(500).json({ error: "Failed to persist board state" });
  }
});

if (fs.existsSync(DIST_DIR)) {
  app.use(express.static(DIST_DIR));
  app.get("*", (_req, res) => {
    res.sendFile(path.join(DIST_DIR, "index.html"));
  });
}

if (process.env.RUN_ONCE === "true") {
  readBoardState();
  console.log("Board state file is accessible.");
  process.exit(0);
}

app.listen(PORT, () => {
  console.log(`Lite VTT server listening on http://localhost:${PORT}`);
});
