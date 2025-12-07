const http = require("http");
const express = require("express");
const cors = require("cors");
const path = require("path");
const fs = require("fs");
const { Server } = require("socket.io");
const multer = require("multer");
const session = require("express-session");
const { initDatabase } = require("./db");
const { sessionConfig, requireAuth, requireAdmin } = require("./auth");
const authRoutes = require("./routes/auth");
const userRoutes = require("./routes/users");
const roomRoutes = require("./routes/rooms");

const PORT = process.env.PORT || 4000;
const DATA_DIR = path.resolve(__dirname, "data");
const ROOMS_DIR = path.join(DATA_DIR, "rooms");
const DATA_FILE = path.join(DATA_DIR, "board-state.json"); // Legacy fallback
const DIST_DIR = path.resolve(__dirname, "..", "web", "dist");
const MANIFEST_FILE = path.resolve(__dirname, "..", "web", "public", "assets", "manifest.json");
const ASSETS_DIR = path.resolve(__dirname, "..", "web", "public", "assets");
const PUBLIC_DIR = path.resolve(__dirname, "..", "web", "public");

const getDefaultState = () => ({
  objects: [],
});

const ensureDataDir = () => {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(ROOMS_DIR, { recursive: true });
  if (!fs.existsSync(DATA_FILE)) {
    fs.writeFileSync(DATA_FILE, JSON.stringify(getDefaultState(), null, 2));
  }
};

// Room-scoped board state functions
const getRoomDataFile = (roomId) => {
  return path.join(ROOMS_DIR, `room-${roomId}-state.json`);
};

const readBoardState = (roomId = null) => {
  ensureDataDir();
  const dataFile = roomId ? getRoomDataFile(roomId) : DATA_FILE;
  try {
    if (!fs.existsSync(dataFile)) {
      return getDefaultState();
    }
    const raw = fs.readFileSync(dataFile, "utf8");
    const parsed = JSON.parse(raw);
    return {
      objects: Array.isArray(parsed.objects) ? parsed.objects : [],
    };
  } catch (error) {
    console.error("Failed to read board state", error);
    return getDefaultState();
  }
};

const writeBoardState = (payload, roomId = null) => {
  ensureDataDir();
  const dataFile = roomId ? getRoomDataFile(roomId) : DATA_FILE;
  fs.writeFileSync(dataFile, JSON.stringify(payload, null, 2));
};

// Initialize database
initDatabase();

// Track active users per room: Map<roomId, Map<socketId, { username, handCount, viewport }>>
const roomUsers = new Map();

const getRoomUserList = (roomId) => {
  const users = roomUsers.get(roomId);
  if (!users) return [];
  // Return array of { username, handCount, viewport } with unique usernames
  const userMap = new Map();
  for (const userData of users.values()) {
    const existing = userMap.get(userData.username);
    if (existing) {
      // If same user has multiple connections, use latest viewport and max hand count
      existing.handCount = Math.max(existing.handCount, userData.handCount || 0);
      if (userData.viewport) {
        existing.viewport = userData.viewport;
      }
    } else {
      userMap.set(userData.username, {
        username: userData.username,
        handCount: userData.handCount || 0,
        viewport: userData.viewport || null
      });
    }
  }
  return Array.from(userMap.values());
};

const addUserToRoom = (roomId, socketId, username, handCount = 0) => {
  if (!roomUsers.has(roomId)) {
    roomUsers.set(roomId, new Map());
  }
  roomUsers.get(roomId).set(socketId, { username, handCount, viewport: null });
};

const updateUserHandCount = (roomId, socketId, handCount) => {
  const users = roomUsers.get(roomId);
  if (users && users.has(socketId)) {
    const userData = users.get(socketId);
    userData.handCount = handCount;
  }
};

const updateUserViewport = (roomId, socketId, viewport) => {
  const users = roomUsers.get(roomId);
  if (users && users.has(socketId)) {
    const userData = users.get(socketId);
    userData.viewport = viewport;
  }
};

const removeUserFromRoom = (roomId, socketId) => {
  const users = roomUsers.get(roomId);
  if (users) {
    users.delete(socketId);
    if (users.size === 0) {
      roomUsers.delete(roomId);
    }
  }
};

const app = express();

// Enable trust proxy so secure cookies work behind reverse proxies/load balancers
if (process.env.TRUST_PROXY) {
  app.set("trust proxy", Number(process.env.TRUST_PROXY));
} else {
  app.set("trust proxy", 1);
}

// CORS configuration - allow credentials for sessions
app.use(cors({
  origin: process.env.CORS_ORIGIN || true,
  credentials: true,
}));

app.use(express.json({ limit: "10mb" }));

// Serve static assets from web/public/assets
app.use("/assets", express.static(ASSETS_DIR));

// Session middleware
app.use(session(sessionConfig));

// Auth routes (login, logout, me)
app.use("/api/auth", authRoutes);

// User management routes (admin only)
app.use("/api/users", userRoutes);

// Room management routes
app.use("/api/rooms", roomRoutes);

// Asset management routes
app.use("/api/assets", require("./routes/assets"));

// Game management routes
app.use("/api/games", require("./routes/games"));

// Get active users in rooms
app.get("/api/room-users", requireAuth, (req, res) => {
  const { roomId } = req.query;
  if (roomId) {
    // Return users for specific room
    res.json({ users: getRoomUserList(Number(roomId)) });
  } else {
    // Return users for all rooms
    const result = {};
    for (const [rid, users] of roomUsers.entries()) {
      result[rid] = Array.from(new Set(users.values()));
    }
    res.json(result);
  }
});

const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    const uploadDir = path.join(PUBLIC_DIR, "assets", "user");
    if (!fs.existsSync(uploadDir)) {
      fs.mkdirSync(uploadDir, { recursive: true });
    }
    cb(null, uploadDir);
  },
  filename: function (req, file, cb) {
    const uniqueSuffix = Date.now() + "-" + Math.round(Math.random() * 1e9);
    const ext = path.extname(file.originalname);
    cb(null, "upload-" + uniqueSuffix + ext);
  },
});
const upload = multer({ storage: storage });

app.post("/api/upload", requireAuth, upload.single("file"), (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: "No file uploaded" });
  }
  const relativePath = "/assets/user/" + req.file.filename;
  res.json({ path: relativePath });
});

// Image processing API proxy (to Python Flask server)
const IMAGE_PROCESSOR_URL = process.env.IMAGE_PROCESSOR_URL || "http://localhost:5002";

app.post("/api/process/:action", requireAuth, async (req, res) => {
  try {
    const action = req.params.action;
    const validActions = ['preview', 'automask', 'rotate', 'convert', 'generate-tiers', 'save'];

    if (!validActions.includes(action)) {
      return res.status(400).json({ error: 'Invalid action' });
    }

    const fetch = (await import('node-fetch')).default;
    const response = await fetch(`${IMAGE_PROCESSOR_URL}/api/process/${action}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(req.body),
    });

    const data = await response.json();
    res.status(response.status).json(data);
  } catch (error) {
    console.error('Image processing error:', error);
    res.status(503).json({
      error: 'Image processing service unavailable. Make sure the Python image processor is running.',
      details: error.message
    });
  }
});

const httpServer = http.createServer(app);
const io = new Server(httpServer, {
  cors: {
    origin: "*",
  },
});

const broadcastBoardState = (payload, roomId = null) => {
  if (roomId) {
    io.to(`room:${roomId}`).emit("board:update", payload);
  } else {
    io.emit("board:update", payload);
  }
};

app.get("/api/board-state", requireAuth, (req, res) => {
  const roomId = req.query.roomId ? parseInt(req.query.roomId, 10) : null;
  const state = readBoardState(roomId);
  res.json(state);
});

app.post("/api/board-state", requireAuth, (req, res) => {
  try {
    const roomId = req.query.roomId ? parseInt(req.query.roomId, 10) : null;
    const state = req.body;
    if (!state || typeof state !== "object") {
      return res.status(400).json({ error: "Invalid payload" });
    }
    const merged = {
      objects: Array.isArray(state.objects) ? state.objects : [],
    };
    writeBoardState(merged, roomId);
    broadcastBoardState(merged, roomId);
    res.json({ ok: true });
  } catch (error) {
    console.error("Failed to persist board state", error);
    res.status(500).json({ error: "Failed to persist board state" });
  }
});

app.patch("/api/board-state", requireAuth, (req, res) => {
  try {
    const roomId = req.query.roomId ? parseInt(req.query.roomId, 10) : null;
    const { upserts = [], deletions = [], opId, baseVersions = {} } = req.body;
    if (!Array.isArray(upserts) || !Array.isArray(deletions)) {
      return res.status(400).json({ error: "Invalid patch payload" });
    }

    const currentState = readBoardState(roomId);
    let objects = currentState.objects;
    const objectMap = new Map(objects.map((obj) => [obj.id, obj]));

    // Track which objects were actually modified (for broadcasting)
    const actualUpserts = [];
    const conflicts = [];

    // Apply deletions first
    if (deletions.length > 0) {
      const deletionSet = new Set(deletions);
      objects = objects.filter((obj) => !deletionSet.has(obj.id));
      // Update map after deletions
      deletions.forEach(id => objectMap.delete(id));
    }

    // Apply upserts with conflict detection and merging
    if (upserts.length > 0) {
      upserts.forEach((patch) => {
        if (!patch.id) return;

        const existing = objectMap.get(patch.id);
        const baseVersion = baseVersions[patch.id] || 0;
        const currentVersion = existing?._v || 0;

        if (!existing) {
          // New object - just add it with version 1
          const newObj = { ...patch, _v: 1 };
          objectMap.set(patch.id, newObj);
          actualUpserts.push(newObj);
        } else if (baseVersion >= currentVersion) {
          // No conflict - client had the latest version
          // Increment version and apply all changes
          const merged = { ...existing, ...patch, _v: currentVersion + 1 };
          objectMap.set(patch.id, merged);
          actualUpserts.push(merged);
        } else {
          // Conflict detected - client was working with stale data
          // Use field-level merge: only apply fields that differ from base
          // For position/rotation (x, y, rotation), we'll use the latest value (last-write-wins)
          // This reduces rubber-banding for the common case of multiple users moving different objects

          const merged = { ...existing };
          let hasChanges = false;

          // Apply each field from the patch
          Object.keys(patch).forEach(key => {
            if (key === 'id' || key === '_v') return;

            // For spatial properties, always accept the incoming value if it changed
            // This implements "last write wins" for positions which feels more natural
            if (['x', 'y', 'rotation', 'scale'].includes(key)) {
              if (patch[key] !== undefined && patch[key] !== existing[key]) {
                merged[key] = patch[key];
                hasChanges = true;
              }
            } else {
              // For other properties, also accept incoming changes
              if (patch[key] !== undefined) {
                merged[key] = patch[key];
                hasChanges = true;
              }
            }
          });

          if (hasChanges) {
            merged._v = currentVersion + 1;
            objectMap.set(patch.id, merged);
            actualUpserts.push(merged);
            conflicts.push({ id: patch.id, baseVersion, currentVersion });
          }
        }
      });

      objects = Array.from(objectMap.values());
    }

    const newState = { objects };
    writeBoardState(newState, roomId);

    // Broadcast the actual changes (with updated versions)
    if (actualUpserts.length > 0 || deletions.length > 0) {
      const roomChannel = roomId ? `room:${roomId}` : null;
      if (roomChannel) {
        io.to(roomChannel).emit("board:patch", {
          upserts: actualUpserts,
          deletions,
          opId,
          conflicts: conflicts.length > 0 ? conflicts : undefined
        });
      } else {
        io.emit("board:patch", {
          upserts: actualUpserts,
          deletions,
          opId,
          conflicts: conflicts.length > 0 ? conflicts : undefined
        });
      }
    }

    res.json({ ok: true, conflicts: conflicts.length > 0 ? conflicts : undefined });
  } catch (error) {
    console.error("Failed to patch board state", error);
    res.status(500).json({ error: "Failed to patch board state" });
  }
});

// Manifest routes removed in favor of /api/assets
// app.get("/api/manifest", ...);
// app.post("/api/manifest", ...);

const getImages = (dir, fileList = []) => {
  if (!fs.existsSync(dir)) return fileList;
  const files = fs.readdirSync(dir);
  files.forEach((file) => {
    const filePath = path.join(dir, file);
    const stat = fs.statSync(filePath);
    if (stat.isDirectory()) {
      getImages(filePath, fileList);
    } else {
      if (/\.(png|jpg|jpeg|webp|svg)$/i.test(file)) {
        const relativePath = path.relative(PUBLIC_DIR, filePath);
        fileList.push("/" + relativePath);
      }
    }
  });
  return fileList;
};

app.get("/api/images", requireAuth, (_req, res) => {
  try {
    const images = getImages(ASSETS_DIR, []);
    res.json(images);
  } catch (error) {
    console.error("Failed to list images", error);
    res.status(500).json({ error: "Failed to list images" });
  }
});

// Socket.IO authentication middleware
io.use((socket, next) => {
  // For now, we'll allow socket connections if they have a valid session
  // In production, you might want to verify the session cookie
  next();
});

io.on("connection", (socket) => {
  let currentRoomId = null;
  let currentUsername = null;

  // Join a room
  socket.on("room:join", (roomId, username) => {
    // Leave previous room if any
    if (currentRoomId !== null) {
      removeUserFromRoom(currentRoomId, socket.id);
      socket.leave(`room:${currentRoomId}`);
      // Notify others in the old room
      io.to(`room:${currentRoomId}`).emit("room:users", getRoomUserList(currentRoomId));
    }

    currentRoomId = roomId;
    currentUsername = username || "Anonymous";

    if (roomId !== null) {
      socket.join(`room:${roomId}`);
      addUserToRoom(roomId, socket.id, currentUsername);
      // Notify everyone in the room about updated user list
      io.to(`room:${roomId}`).emit("room:users", getRoomUserList(roomId));
    }

    // Send current board state for the room
    socket.emit("board:update", readBoardState(roomId));
  });

  // Leave current room
  socket.on("room:leave", () => {
    if (currentRoomId !== null) {
      removeUserFromRoom(currentRoomId, socket.id);
      socket.leave(`room:${currentRoomId}`);
      // Notify others in the room
      io.to(`room:${currentRoomId}`).emit("room:users", getRoomUserList(currentRoomId));
      currentRoomId = null;
      currentUsername = null;
    }
  });

  // Handle disconnect
  socket.on("disconnect", () => {
    if (currentRoomId !== null) {
      removeUserFromRoom(currentRoomId, socket.id);
      // Notify others in the room
      io.to(`room:${currentRoomId}`).emit("room:users", getRoomUserList(currentRoomId));
    }
  });

  // Update hand card count
  socket.on("user:handCount", (handCount) => {
    if (currentRoomId !== null) {
      updateUserHandCount(currentRoomId, socket.id, handCount);
      // Broadcast updated user list to room
      io.to(`room:${currentRoomId}`).emit("room:users", getRoomUserList(currentRoomId));
    }
  });

  // Update user viewport (for spectator mode)
  socket.on("user:viewport", (viewport) => {
    if (currentRoomId !== null) {
      updateUserViewport(currentRoomId, socket.id, viewport);
      // Broadcast viewport update with username for spectators
      socket.to(`room:${currentRoomId}`).emit("user:viewport", {
        username: currentUsername,
        viewport
      });
    }
  });

  socket.on("preview:broadcast", (payload) => {
    // Broadcast to same room only
    if (currentRoomId !== null) {
      socket.to(`room:${currentRoomId}`).emit("preview:broadcast", payload);
    } else {
      socket.broadcast.emit("preview:broadcast", payload);
    }
  });

  socket.on("board:focus", (payload) => {
    if (currentRoomId !== null) {
      socket.to(`room:${currentRoomId}`).emit("board:focus", payload);
    } else {
      socket.broadcast.emit("board:focus", payload);
    }
  });

  // Broadcast user selection to other users in the same room
  socket.on("user:selection", (payload) => {
    if (currentRoomId !== null) {
      socket.to(`room:${currentRoomId}`).emit("user:selection", payload);
    } else {
      socket.broadcast.emit("user:selection", payload);
    }
  });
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

httpServer.listen(PORT, () => {
  console.log(`Lite VTT server listening on http://localhost:${PORT}`);
});

// Graceful shutdown handlers
const gracefulShutdown = (signal) => {
  console.log(`\n${signal} received, shutting down gracefully...`);

  httpServer.close(() => {
    console.log("HTTP server closed.");
    io.close(() => {
      console.log("Socket.IO server closed.");
      process.exit(0);
    });
  });

  // Force shutdown after 10 seconds
  setTimeout(() => {
    console.error("Forced shutdown after timeout");
    process.exit(1);
  }, 10000);
};

process.on("SIGINT", () => gracefulShutdown("SIGINT"));
process.on("SIGTERM", () => gracefulShutdown("SIGTERM"));
