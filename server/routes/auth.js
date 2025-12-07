const express = require("express");
const router = express.Router();
const { getUserByUsername, verifyPassword, getCurrentUser, changePassword, setInitialPassword, getUserPreferences, updateUserPreferences, validateInviteToken, useInviteToken, createUser } = require("../db");
const { getCurrentUser: getCurrentUserFromReq, requireAuth } = require("../auth");

// Login route
router.post("/login", (req, res) => {
  const { username, password } = req.body;
  
  if (!username || !password) {
    return res.status(400).json({ error: "Username and password are required" });
  }
  
  const user = getUserByUsername(username);
  
  if (!user || !verifyPassword(password, user.password_hash)) {
    return res.status(401).json({ error: "Invalid username or password" });
  }
  
  // Set session
  req.session.userId = user.id;
  req.session.username = user.username;
  
  res.json({
    user: {
      id: user.id,
      username: user.username,
      is_admin: user.is_admin === 1,
    },
  });
});

// Logout route
router.post("/logout", (req, res) => {
  req.session.destroy((err) => {
    if (err) {
      return res.status(500).json({ error: "Failed to logout" });
    }
    res.clearCookie("connect.sid");
    res.json({ ok: true });
  });
});

// Check current session
router.get("/me", (req, res) => {
  const user = getCurrentUserFromReq(req);
  if (user) {
    res.json({ user });
  } else {
    res.status(401).json({ error: "Not authenticated" });
  }
});

// Change own password (requires authentication, not admin)
router.post("/change-password", requireAuth, (req, res) => {
  try {
    const { oldPassword, newPassword } = req.body;
    
    if (!oldPassword || !newPassword) {
      return res.status(400).json({ error: "Old password and new password are required" });
    }
    
    if (newPassword.length < 6) {
      return res.status(400).json({ error: "New password must be at least 6 characters" });
    }
    
    changePassword(req.session.userId, oldPassword, newPassword);
    res.json({ ok: true });
  } catch (error) {
    if (error.message === "Current password is incorrect") {
      return res.status(401).json({ error: error.message });
    }
    console.error("Failed to change password", error);
    res.status(500).json({ error: "Failed to change password" });
  }
});

// Get user preferences
router.get("/preferences", requireAuth, (req, res) => {
  try {
    const preferences = getUserPreferences(req.session.userId);
    res.json(preferences || {});
  } catch (error) {
    console.error("Failed to get preferences", error);
    res.status(500).json({ error: "Failed to get preferences" });
  }
});

// Update user preferences (partial update)
router.patch("/preferences", requireAuth, (req, res) => {
  try {
    const updates = req.body;
    if (typeof updates !== "object" || updates === null) {
      return res.status(400).json({ error: "Invalid preferences format" });
    }
    const preferences = updateUserPreferences(req.session.userId, updates);
    res.json(preferences);
  } catch (error) {
    console.error("Failed to update preferences", error);
    res.status(500).json({ error: "Failed to update preferences" });
  }
});

// Login via invite token (public endpoint)
router.post("/invite/:token", (req, res) => {
  try {
    const { token } = req.params;
    
    // Validate the token
    const result = validateInviteToken(token);
    
    if (!result.valid) {
      return res.status(401).json({ error: result.error });
    }
    
    // Handle sign-up invites differently
    if (result.type === 'signup') {
      return res.json({
        type: 'signup',
        token: token,
      });
    }
    
    // Handle login invites
    // Mark token as used
    const used = useInviteToken(token);
    if (!used) {
      return res.status(401).json({ error: "Failed to use invite token" });
    }
    
    // Set session
    req.session.userId = result.user.id;
    req.session.username = result.user.username;
    
    // Check if user needs to set their password
    const needsPasswordSetup = !result.user.password_set_by_user;
    
    res.json({
      type: 'login',
      user: {
        id: result.user.id,
        username: result.user.username,
        is_admin: result.user.is_admin,
      },
      needsPasswordSetup,
    });
  } catch (error) {
    console.error("Failed to login via invite", error);
    res.status(500).json({ error: "Failed to login via invite" });
  }
});

// Sign up via invite token (public endpoint)
router.post("/signup/:token", (req, res) => {
  try {
    const { token } = req.params;
    const { username, password } = req.body;
    
    if (!username || !password) {
      return res.status(400).json({ error: "Username and password are required" });
    }
    
    if (username.length < 3) {
      return res.status(400).json({ error: "Username must be at least 3 characters" });
    }
    
    if (password.length < 6) {
      return res.status(400).json({ error: "Password must be at least 6 characters" });
    }
    
    // Validate the token
    const result = validateInviteToken(token);
    
    if (!result.valid) {
      return res.status(401).json({ error: result.error });
    }
    
    if (result.type !== 'signup') {
      return res.status(400).json({ error: "This invite is not for sign-up" });
    }
    
    // Check if username already exists
    const existingUser = getUserByUsername(username);
    if (existingUser) {
      return res.status(409).json({ error: "Username already exists" });
    }
    
    // Create the user
    const newUser = createUser(username, password, false);
    
    // Mark token as used
    useInviteToken(token);
    
    // Set session
    req.session.userId = newUser.id;
    req.session.username = newUser.username;
    
    res.json({
      user: {
        id: newUser.id,
        username: newUser.username,
        is_admin: newUser.is_admin,
      },
    });
  } catch (error) {
    if (error.message === "Username already exists") {
      return res.status(409).json({ error: error.message });
    }
    console.error("Failed to sign up via invite", error);
    res.status(500).json({ error: "Failed to sign up via invite" });
  }
});

// Set initial password (for users who logged in via invite and need to set password)
router.post("/set-initial-password", requireAuth, (req, res) => {
  try {
    const { newPassword } = req.body;
    
    if (!newPassword) {
      return res.status(400).json({ error: "New password is required" });
    }
    
    if (newPassword.length < 6) {
      return res.status(400).json({ error: "Password must be at least 6 characters" });
    }
    
    setInitialPassword(req.session.userId, newPassword);
    res.json({ ok: true });
  } catch (error) {
    console.error("Failed to set initial password", error);
    res.status(500).json({ error: "Failed to set initial password" });
  }
});

// Validate invite token without using it (for UI to check if token is valid)
router.get("/invite/:token", (req, res) => {
  try {
    const { token } = req.params;
    const result = validateInviteToken(token);
    
    if (!result.valid) {
      return res.status(401).json({ valid: false, error: result.error });
    }
    
    if (result.type === 'signup') {
      return res.json({
        valid: true,
        type: 'signup',
      });
    }
    
    res.json({
      valid: true,
      type: 'login',
      user: {
        username: result.user.username,
      },
    });
  } catch (error) {
    console.error("Failed to validate invite", error);
    res.status(500).json({ error: "Failed to validate invite" });
  }
});

module.exports = router;

