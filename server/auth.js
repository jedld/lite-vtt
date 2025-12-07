const session = require("express-session");
const { getUserByUsername, verifyPassword, getUserById } = require("./db");

// Session configuration
const isProduction = process.env.NODE_ENV === "production";

const sessionCookieSecure =
  process.env.SESSION_COOKIE_SECURE !== undefined
    ? process.env.SESSION_COOKIE_SECURE === "true"
    : isProduction;

const sessionCookieSameSite =
  process.env.SESSION_COOKIE_SAMESITE ||
  (sessionCookieSecure ? "none" : "lax");

const sessionConfig = {
  secret:
    process.env.SESSION_SECRET ||
    require("crypto").randomBytes(32).toString("hex"),
  resave: false,
  saveUninitialized: false,
  cookie: {
    secure: sessionCookieSecure,
    httpOnly: true,
    maxAge: 24 * 60 * 60 * 1000, // 24 hours
    sameSite: sessionCookieSameSite,
  },
};

// Middleware to check if user is authenticated
const requireAuth = (req, res, next) => {
  if (req.session && req.session.userId) {
    return next();
  }
  res.status(401).json({ error: "Authentication required" });
};

// Middleware to check if user is admin
const requireAdmin = (req, res, next) => {
  if (req.session && req.session.userId) {
    const user = getUserById(req.session.userId);
    if (user && user.is_admin) {
      return next();
    }
  }
  res.status(403).json({ error: "Admin access required" });
};

// Get current user info
const getCurrentUser = (req) => {
  if (req.session && req.session.userId) {
    const user = getUserById(req.session.userId);
    if (user) {
      return {
        id: user.id,
        username: user.username,
        is_admin: user.is_admin === 1,
      };
    }
  }
  return null;
};

module.exports = {
  sessionConfig,
  requireAuth,
  requireAdmin,
  getCurrentUser,
};

