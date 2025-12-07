const express = require("express");
const router = express.Router();
const { requireAdmin } = require("../auth");
const {
  createUser,
  listUsers,
  getUserById,
  updateUser,
  deleteUser,
  createInviteToken,
  createSignupInviteToken,
  listInviteTokensForUser,
  deleteInviteToken,
} = require("../db");

// All routes require admin access
router.use(requireAdmin);

// List all users
router.get("/", (req, res) => {
  try {
    const users = listUsers();
    res.json({ users });
  } catch (error) {
    console.error("Failed to list users", error);
    res.status(500).json({ error: "Failed to list users" });
  }
});

// Get user by ID
router.get("/:id", (req, res) => {
  try {
    const user = getUserById(parseInt(req.params.id));
    if (!user) {
      return res.status(404).json({ error: "User not found" });
    }
    res.json({ user });
  } catch (error) {
    console.error("Failed to get user", error);
    res.status(500).json({ error: "Failed to get user" });
  }
});

// Create new user
router.post("/", (req, res) => {
  try {
    const { username, password, is_admin } = req.body;
    
    if (!username || !password) {
      return res.status(400).json({ error: "Username and password are required" });
    }
    
    if (username.length < 3) {
      return res.status(400).json({ error: "Username must be at least 3 characters" });
    }
    
    if (password.length < 6) {
      return res.status(400).json({ error: "Password must be at least 6 characters" });
    }
    
    const user = createUser(username, password, is_admin === true);
    res.status(201).json({ user });
  } catch (error) {
    if (error.message === "Username already exists") {
      return res.status(409).json({ error: error.message });
    }
    console.error("Failed to create user", error);
    res.status(500).json({ error: "Failed to create user" });
  }
});

// Update user
router.patch("/:id", (req, res) => {
  try {
    const id = parseInt(req.params.id);
    const updates = {};
    
    if (req.body.password !== undefined) {
      if (req.body.password.length < 6) {
        return res.status(400).json({ error: "Password must be at least 6 characters" });
      }
      updates.password = req.body.password;
    }
    
    if (req.body.is_admin !== undefined) {
      // Prevent removing admin from last admin user
      if (req.body.is_admin === false) {
        const user = getUserById(id);
        if (user && user.is_admin) {
          const users = listUsers();
          const adminCount = users.filter(u => u.is_admin === 1).length;
          if (adminCount <= 1) {
            return res.status(400).json({ error: "Cannot remove admin from the last admin user" });
          }
        }
      }
      updates.is_admin = req.body.is_admin;
    }
    
    if (Object.keys(updates).length === 0) {
      return res.status(400).json({ error: "No valid updates provided" });
    }
    
    const user = updateUser(id, updates);
    if (!user) {
      return res.status(404).json({ error: "User not found" });
    }
    
    res.json({ user });
  } catch (error) {
    console.error("Failed to update user", error);
    res.status(500).json({ error: "Failed to update user" });
  }
});

// Delete user
router.delete("/:id", (req, res) => {
  try {
    const id = parseInt(req.params.id);
    
    // Prevent deleting yourself
    if (id === req.session.userId) {
      return res.status(400).json({ error: "Cannot delete your own account" });
    }
    
    const deleted = deleteUser(id);
    if (!deleted) {
      return res.status(404).json({ error: "User not found" });
    }
    
    res.json({ ok: true });
  } catch (error) {
    if (error.message === "Cannot delete the last admin user") {
      return res.status(400).json({ error: error.message });
    }
    console.error("Failed to delete user", error);
    res.status(500).json({ error: "Failed to delete user" });
  }
});

// Generate invite link for a user
router.post("/:id/invite", (req, res) => {
  try {
    const userId = parseInt(req.params.id);
    const { expiresInHours = 24 } = req.body;
    
    // Verify user exists
    const user = getUserById(userId);
    if (!user) {
      return res.status(404).json({ error: "User not found" });
    }
    
    // Create invite token
    const { token, expiresAt } = createInviteToken(userId, expiresInHours);
    
    // Build the invite URL
    // Use BASE_URL env var if set, otherwise detect from request headers
    let baseUrl = process.env.BASE_URL;
    if (!baseUrl) {
      const protocol = req.headers["x-forwarded-proto"] || req.protocol;
      const host = req.headers["x-forwarded-host"] || req.get("host");
      baseUrl = `${protocol}://${host}`;
    }
    // Remove trailing slash if present
    baseUrl = baseUrl.replace(/\/$/, "");
    const inviteUrl = `${baseUrl}/invite/${token}`;
    
    res.json({
      token,
      inviteUrl,
      expiresAt,
      user: {
        id: user.id,
        username: user.username,
      },
    });
  } catch (error) {
    console.error("Failed to create invite token", error);
    res.status(500).json({ error: "Failed to create invite token" });
  }
});

// Generate sign-up invite link (creates new user account)
router.post("/signup-invite", (req, res) => {
  try {
    const { expiresInHours = 24 } = req.body;
    
    // Create sign-up invite token
    const { token, expiresAt } = createSignupInviteToken(expiresInHours);
    
    // Build the invite URL
    // Use BASE_URL env var if set, otherwise detect from request headers
    let baseUrl = process.env.BASE_URL;
    if (!baseUrl) {
      const protocol = req.headers["x-forwarded-proto"] || req.protocol;
      const host = req.headers["x-forwarded-host"] || req.get("host");
      baseUrl = `${protocol}://${host}`;
    }
    // Remove trailing slash if present
    baseUrl = baseUrl.replace(/\/$/, "");
    const inviteUrl = `${baseUrl}/signup/${token}`;
    
    res.json({
      token,
      inviteUrl,
      expiresAt,
      type: "signup",
    });
  } catch (error) {
    console.error("Failed to create sign-up invite token", error);
    res.status(500).json({ error: "Failed to create sign-up invite token" });
  }
});

// List invite tokens for a user
router.get("/:id/invites", (req, res) => {
  try {
    const userId = parseInt(req.params.id);
    const tokens = listInviteTokensForUser(userId);
    res.json({ tokens });
  } catch (error) {
    console.error("Failed to list invite tokens", error);
    res.status(500).json({ error: "Failed to list invite tokens" });
  }
});

// Delete an invite token
router.delete("/invites/:tokenId", (req, res) => {
  try {
    const tokenId = parseInt(req.params.tokenId);
    const deleted = deleteInviteToken(tokenId);
    if (!deleted) {
      return res.status(404).json({ error: "Invite token not found" });
    }
    res.json({ ok: true });
  } catch (error) {
    console.error("Failed to delete invite token", error);
    res.status(500).json({ error: "Failed to delete invite token" });
  }
});

module.exports = router;

