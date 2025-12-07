const express = require("express");
const router = express.Router();
const { requireAuth } = require("../auth");
const db = require("../db");

// Get all games
router.get("/", requireAuth, (req, res) => {
    try {
        const games = db.listGames();
        res.json(games);
    } catch (error) {
        console.error("Failed to list games", error);
        res.status(500).json({ error: "Failed to list games" });
    }
});

// Create a new game
router.post("/", requireAuth, (req, res) => {
    try {
        const { name, description } = req.body;

        if (!name) {
            return res.status(400).json({ error: "Game name is required" });
        }

        const newGame = db.createGame(name, description, req.session.userId);
        res.status(201).json(newGame);
    } catch (error) {
        console.error("Failed to create game", error);
        if (error.message === 'Game name already exists') {
            return res.status(409).json({ error: "Game name already exists" });
        }
        res.status(500).json({ error: "Failed to create game" });
    }
});

module.exports = router;
