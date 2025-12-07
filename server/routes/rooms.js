const express = require("express");
const fs = require("fs");
const path = require("path");
const { requireAuth, requireAdmin } = require("../auth");
const {
  createRoom,
  getRoomById,
  listRooms,
  updateRoom,
  deleteRoom,
  cloneRoom
} = require("../db");

const router = express.Router();

// Helper to get room data file path
const ROOMS_DIR = path.join(__dirname, "..", "data", "rooms");
const getRoomDataFile = (roomId) => path.join(ROOMS_DIR, `room-${roomId}-state.json`);

// Get all rooms (any authenticated user)
router.get("/", requireAuth, (req, res) => {
  try {
    const rooms = listRooms();
    res.json(rooms);
  } catch (error) {
    console.error("Failed to list rooms", error);
    res.status(500).json({ error: "Failed to list rooms" });
  }
});

// Get single room by ID (any authenticated user)
router.get("/:id", requireAuth, (req, res) => {
  try {
    const room = getRoomById(parseInt(req.params.id, 10));
    if (!room) {
      return res.status(404).json({ error: "Room not found" });
    }
    res.json(room);
  } catch (error) {
    console.error("Failed to get room", error);
    res.status(500).json({ error: "Failed to get room" });
  }
});

// Create room (admin only)
router.post("/", requireAdmin, (req, res) => {
  try {
    const { label, description, allowed_games, scaleFactor } = req.body;

    if (!label || typeof label !== "string" || !label.trim()) {
      return res.status(400).json({ error: "Room label is required" });
    }

    const room = createRoom(
      label.trim(),
      description || "",
      Array.isArray(allowed_games) ? allowed_games : [],
      req.session.userId,
      typeof scaleFactor === "number" ? scaleFactor : 1.0,
      req.body.enableTapping !== false // Default to true if not provided or undefined
    );

    res.status(201).json(room);
  } catch (error) {
    console.error("Failed to create room", error);
    res.status(500).json({ error: "Failed to create room" });
  }
});

// Update room (admin only)
router.put("/:id", requireAdmin, (req, res) => {
  try {
    const roomId = parseInt(req.params.id, 10);
    const existing = getRoomById(roomId);

    if (!existing) {
      return res.status(404).json({ error: "Room not found" });
    }

    const { label, description, allowed_games, scaleFactor } = req.body;
    const updates = {};

    if (label !== undefined) {
      if (typeof label !== "string" || !label.trim()) {
        return res.status(400).json({ error: "Room label cannot be empty" });
      }
      updates.label = label.trim();
    }

    if (description !== undefined) {
      updates.description = description;
    }

    if (allowed_games !== undefined) {
      if (!Array.isArray(allowed_games)) {
        return res.status(400).json({ error: "allowed_games must be an array" });
      }
      updates.allowed_games = allowed_games;
    }

    if (scaleFactor !== undefined) {
      if (typeof scaleFactor !== "number" || scaleFactor <= 0) {
        return res.status(400).json({ error: "scaleFactor must be a positive number" });
      }
      updates.scaleFactor = scaleFactor;
    }

    if (req.body.enableTapping !== undefined) {
      if (typeof req.body.enableTapping !== "boolean") {
        return res.status(400).json({ error: "enableTapping must be a boolean" });
      }
      updates.enableTapping = req.body.enableTapping;
    }

    const room = updateRoom(roomId, updates);
    res.json(room);
  } catch (error) {
    console.error("Failed to update room", error);
    res.status(500).json({ error: "Failed to update room" });
  }
});

// Delete room (admin only)
router.delete("/:id", requireAdmin, (req, res) => {
  try {
    const roomId = parseInt(req.params.id, 10);
    const existing = getRoomById(roomId);

    if (!existing) {
      return res.status(404).json({ error: "Room not found" });
    }

    deleteRoom(roomId);
    res.json({ ok: true });
  } catch (error) {
    console.error("Failed to delete room", error);
    res.status(500).json({ error: "Failed to delete room" });
  }
});

// Clone room (admin only)
router.post("/:id/clone", requireAdmin, (req, res) => {
  try {
    const sourceRoomId = parseInt(req.params.id, 10);
    const { label } = req.body;

    if (!label || typeof label !== "string" || !label.trim()) {
      return res.status(400).json({ error: "New room label is required" });
    }

    const sourceRoom = getRoomById(sourceRoomId);
    if (!sourceRoom) {
      return res.status(404).json({ error: "Source room not found" });
    }

    // Clone the room metadata
    const newRoom = cloneRoom(sourceRoomId, label.trim(), req.session.userId);
    if (!newRoom) {
      return res.status(500).json({ error: "Failed to clone room" });
    }

    // Copy the board state file if it exists
    const sourceDataFile = getRoomDataFile(sourceRoomId);
    const newDataFile = getRoomDataFile(newRoom.id);

    try {
      if (fs.existsSync(sourceDataFile)) {
        // Ensure rooms directory exists
        if (!fs.existsSync(ROOMS_DIR)) {
          fs.mkdirSync(ROOMS_DIR, { recursive: true });
        }
        fs.copyFileSync(sourceDataFile, newDataFile);
      }
    } catch (copyError) {
      console.error("Failed to copy board state, continuing without it:", copyError);
      // Room was created, just won't have the board state copied
    }

    res.status(201).json(newRoom);
  } catch (error) {
    console.error("Failed to clone room", error);
    res.status(500).json({ error: "Failed to clone room" });
  }
});

module.exports = router;
