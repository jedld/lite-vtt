const Database = require("better-sqlite3");
const bcrypt = require("bcrypt");
const path = require("path");
const crypto = require("crypto");

const DB_PATH = path.join(__dirname, "data", "users.db");

let db = null;

const initDatabase = () => {
  db = new Database(DB_PATH);

  // Create users table
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      is_admin INTEGER DEFAULT 0,
      preferences TEXT DEFAULT '{}',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  // Create index on username for faster lookups
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_username ON users(username)
  `);

  // Add preferences column if it doesn't exist (migration for existing databases)
  try {
    db.exec(`ALTER TABLE users ADD COLUMN preferences TEXT DEFAULT '{}'`);
  } catch (e) {
    // Column already exists, ignore
  }

  // Add password_set_by_user column if it doesn't exist (migration for existing databases)
  // 0 = password was set by admin (user needs to change it)
  // 1 = password was set by the user themselves
  try {
    db.exec(`ALTER TABLE users ADD COLUMN password_set_by_user INTEGER DEFAULT 0`);
  } catch (e) {
    // Column already exists, ignore
  }

  // Create invite_tokens table for one-time login links and sign-up invites
  // Note: user_id is nullable to support sign-up invites (no user yet)
  db.exec(`
    CREATE TABLE IF NOT EXISTS invite_tokens (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      token TEXT UNIQUE NOT NULL,
      user_id INTEGER,
      type TEXT NOT NULL DEFAULT 'login',
      expires_at DATETIME NOT NULL,
      used_at DATETIME,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    )
  `);

  // Create index on token for faster lookups
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_invite_token ON invite_tokens(token)
  `);

  // Add type column if it exists (migration for existing databases) - skipping as we have done this before or it exists
  // We'll skip detailed migration checks for now and rely on ALTER TABLE

  // Add cards column to assets table for pre-built decks
  try {
    db.exec(`ALTER TABLE assets ADD COLUMN cards TEXT DEFAULT '[]'`);
  } catch (e) {
    // Column already exists, ignore
  }

  // Add type column if it doesn't exist (migration for existing databases)
  try {
    db.exec(`ALTER TABLE invite_tokens ADD COLUMN type TEXT DEFAULT 'login'`);
  } catch (e) {
    // Column already exists, ignore
  }

  // For existing databases, update NULL types to 'login' for backward compatibility
  try {
    db.exec(`UPDATE invite_tokens SET type = 'login' WHERE type IS NULL`);
  } catch (e) {
    // Ignore if column doesn't exist yet
  }

  // Create rooms table
  db.exec(`
    CREATE TABLE IF NOT EXISTS rooms (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      label TEXT NOT NULL,
      description TEXT DEFAULT '',
      allowed_games TEXT DEFAULT '[]',
      created_by INTEGER,
      enable_tapping INTEGER DEFAULT 1,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
    )
  `);

  // Create index on rooms for faster lookups
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_rooms_label ON rooms(label)
  `);

  // Add scale_factor column if it doesn't exist (migration for existing databases)
  try {
    db.exec(`ALTER TABLE rooms ADD COLUMN scale_factor REAL DEFAULT 1.0`);
  } catch (e) {
    // Column already exists, ignore
  }

  // Add enable_tapping column if it doesn't exist (migration for existing databases)
  try {
    db.exec(`ALTER TABLE rooms ADD COLUMN enable_tapping INTEGER DEFAULT 1`);
  } catch (e) {
    // Column already exists, ignore
  }

  // Create games table
  db.exec(`
    CREATE TABLE IF NOT EXISTS games (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT UNIQUE NOT NULL,
      description TEXT,
      created_by INTEGER,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
    )
  `);

  // Create assets table
  db.exec(`
    CREATE TABLE IF NOT EXISTS assets (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      src TEXT NOT NULL,
      back_src TEXT,
      width INTEGER,
      height INTEGER,
      anchor_x REAL,
      anchor_y REAL,
      game TEXT,
      game_id INTEGER,
      tags TEXT DEFAULT '[]',
      dice_sides TEXT,
      empty_deck_src TEXT,
      card_offset_x REAL,
      card_offset_y REAL,
      src_medium TEXT,
      src_low TEXT,
      created_by INTEGER,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
      FOREIGN KEY (game_id) REFERENCES games(id) ON DELETE SET NULL
    )
  `);

  // Migrations for existing assets table
  const columns = [
    { name: 'dice_sides', type: 'TEXT' },
    { name: 'empty_deck_src', type: 'TEXT' },
    { name: 'card_offset_x', type: 'REAL' },
    { name: 'card_offset_y', type: 'REAL' },
    { name: 'src_medium', type: 'TEXT' },
    { name: 'src_low', type: 'TEXT' },
    { name: 'game_id', type: 'INTEGER' },
    { name: 'thumbnail_src', type: 'TEXT' },
    { name: 'back_src_medium', type: 'TEXT' },
    { name: 'back_src_low', type: 'TEXT' },
    { name: 'front_color', type: 'TEXT' },
    { name: 'back_color', type: 'TEXT' },
    { name: 'type', type: 'TEXT' },
    { name: 'empty_deck_color', type: 'TEXT' }
  ];

  columns.forEach(col => {
    try {
      db.exec(`ALTER TABLE assets ADD COLUMN ${col.name} ${col.type}`);
    } catch (e) {
      // Column likely already exists
    }
  });

  // Migrate existing game strings to games table
  const assetsWithGame = db.prepare("SELECT DISTINCT game FROM assets WHERE game IS NOT NULL AND game_id IS NULL").all();
  if (assetsWithGame.length > 0) {
    console.log(`Migrating ${assetsWithGame.length} game types to games table...`);
    const insertGame = db.prepare("INSERT OR IGNORE INTO games (name) VALUES (?)");
    const getGameId = db.prepare("SELECT id FROM games WHERE name = ?");
    const updateAssetGameId = db.prepare("UPDATE assets SET game_id = ? WHERE game = ?");

    const migrateGames = db.transaction((games) => {
      for (const { game } of games) {
        insertGame.run(game);
        const gameRecord = getGameId.get(game);
        if (gameRecord) {
          updateAssetGameId.run(gameRecord.id, game);
        }
      }
    });

    migrateGames(assetsWithGame);
    console.log("Game migration complete.");
  }

  // Create index on assets for faster lookups
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_assets_game ON assets(game)
  `);
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_assets_game_id ON assets(game_id)
  `);

  // Check if we need to migrate from manifest.json
  const assetCount = db.prepare("SELECT COUNT(*) as count FROM assets").get();
  if (assetCount.count === 0) {
    const manifestPath = path.resolve(__dirname, "..", "web", "public", "assets", "manifest.json");
    if (require("fs").existsSync(manifestPath)) {
      try {
        const manifest = require(manifestPath);
        if (Array.isArray(manifest) && manifest.length > 0) {
          console.log(`Migrating ${manifest.length} assets from manifest.json to database...`);

          // First, collect all unique games from manifest and insert them
          const uniqueGames = [...new Set(manifest.map(a => a.game).filter(Boolean))];
          const insertGame = db.prepare("INSERT OR IGNORE INTO games (name) VALUES (?)");
          const getGameId = db.prepare("SELECT id FROM games WHERE name = ?");

          db.transaction(() => {
            uniqueGames.forEach(game => insertGame.run(game));
          })();

          const insert = db.prepare(`
            INSERT INTO assets (
              id, name, src, back_src, width, height, anchor_x, anchor_y, game, game_id, tags,
              dice_sides, empty_deck_src, card_offset_x, card_offset_y, src_medium, src_low
            )
            VALUES (
              @id, @name, @src, @backSrc, @width, @height, @anchorX, @anchorY, @game, @gameId, @tags,
              @diceSides, @emptyDeckSrc, @cardOffsetX, @cardOffsetY, @srcMedium, @srcLow
            )
          `);

          const insertMany = db.transaction((assets) => {
            for (const asset of assets) {
              let gameId = null;
              if (asset.game) {
                const gameRecord = getGameId.get(asset.game);
                if (gameRecord) gameId = gameRecord.id;
              }

              insert.run({
                id: asset.id,
                name: asset.name,
                src: asset.src,
                backSrc: asset.backSrc || null,
                width: asset.width || 0,
                height: asset.height || 0,
                anchorX: asset.anchorX ?? 0.5,
                anchorY: asset.anchorY ?? 0.5,
                game: asset.game || null,
                gameId: gameId,
                tags: JSON.stringify(asset.tags || []),
                diceSides: asset.diceSides ? JSON.stringify(asset.diceSides) : null,
                emptyDeckSrc: asset.emptyDeckSrc || null,
                cardOffsetX: asset.cardOffset ? asset.cardOffset.x : null,
                cardOffsetY: asset.cardOffset ? asset.cardOffset.y : null,
                srcMedium: asset.srcMedium || null,
                srcLow: asset.srcLow || null,
              });
            }
          });

          insertMany(manifest);
          console.log("Migration complete.");
        }
      } catch (err) {
        console.error("Failed to migrate manifest.json:", err);
      }
    }
  }

  // Check if admin user exists, if not create one with random password
  const adminExists = db.prepare("SELECT id FROM users WHERE username = ? AND is_admin = 1").get("admin");

  if (!adminExists) {
    // Generate a random password
    const defaultPassword = crypto.randomBytes(16).toString("hex");
    const passwordHash = bcrypt.hashSync(defaultPassword, 10);

    db.prepare(`
      INSERT INTO users (username, password_hash, is_admin)
      VALUES (?, ?, 1)
    `).run("admin", passwordHash);

    console.log("=".repeat(60));
    console.log("ADMIN ACCOUNT CREATED");
    console.log("=".repeat(60));
    console.log("Username: admin");
    console.log(`Password: ${defaultPassword}`);
    console.log("=".repeat(60));
    console.log("⚠️  IMPORTANT: Change this password immediately after first login!");
    console.log("=".repeat(60));
  }

  return db;
};

const getDb = () => {
  if (!db) {
    return initDatabase();
  }
  return db;
};

const createUser = (username, password, isAdmin = false) => {
  const db = getDb();
  const passwordHash = bcrypt.hashSync(password, 10);

  try {
    const result = db.prepare(`
      INSERT INTO users (username, password_hash, is_admin)
      VALUES (?, ?, ?)
    `).run(username, passwordHash, isAdmin ? 1 : 0);

    return {
      id: result.lastInsertRowid,
      username,
      is_admin: isAdmin,
    };
  } catch (error) {
    if (error.code === "SQLITE_CONSTRAINT_UNIQUE") {
      throw new Error("Username already exists");
    }
    throw error;
  }
};

const getUserByUsername = (username) => {
  const db = getDb();
  return db.prepare("SELECT * FROM users WHERE username = ?").get(username);
};

const getUserById = (id) => {
  const db = getDb();
  const user = db.prepare("SELECT id, username, is_admin, password_set_by_user, created_at, updated_at FROM users WHERE id = ?").get(id);
  return user;
};

const verifyPassword = (password, hash) => {
  return bcrypt.compareSync(password, hash);
};

const updateUser = (id, updates) => {
  const db = getDb();
  const fields = [];
  const values = [];

  if (updates.password !== undefined) {
    fields.push("password_hash = ?");
    values.push(bcrypt.hashSync(updates.password, 10));
  }

  if (updates.is_admin !== undefined) {
    fields.push("is_admin = ?");
    values.push(updates.is_admin ? 1 : 0);
  }

  if (fields.length === 0) {
    return null;
  }

  fields.push("updated_at = CURRENT_TIMESTAMP");
  values.push(id);

  const stmt = db.prepare(`
    UPDATE users 
    SET ${fields.join(", ")}
    WHERE id = ?
  `);

  stmt.run(...values);
  return getUserById(id);
};

const deleteUser = (id) => {
  const db = getDb();
  // Prevent deleting the last admin
  const user = getUserById(id);
  if (user && user.is_admin) {
    const adminCount = db.prepare("SELECT COUNT(*) as count FROM users WHERE is_admin = 1").get();
    if (adminCount.count <= 1) {
      throw new Error("Cannot delete the last admin user");
    }
  }

  const result = db.prepare("DELETE FROM users WHERE id = ?").run(id);
  return result.changes > 0;
};

const listUsers = () => {
  const db = getDb();
  return db.prepare(`
    SELECT id, username, is_admin, created_at, updated_at 
    FROM users 
    ORDER BY created_at DESC
  `).all();
};

const changePassword = (userId, oldPassword, newPassword) => {
  const db = getDb();
  const user = db.prepare("SELECT * FROM users WHERE id = ?").get(userId);

  if (!user) {
    throw new Error("User not found");
  }

  if (!verifyPassword(oldPassword, user.password_hash)) {
    throw new Error("Current password is incorrect");
  }

  const newHash = bcrypt.hashSync(newPassword, 10);
  db.prepare(`
    UPDATE users 
    SET password_hash = ?, password_set_by_user = 1, updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(newHash, userId);

  return true;
};

// Set password for first-time setup (e.g., after invite login)
const setInitialPassword = (userId, newPassword) => {
  const db = getDb();
  const user = db.prepare("SELECT * FROM users WHERE id = ?").get(userId);

  if (!user) {
    throw new Error("User not found");
  }

  const newHash = bcrypt.hashSync(newPassword, 10);
  db.prepare(`
    UPDATE users 
    SET password_hash = ?, password_set_by_user = 1, updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(newHash, userId);

  return true;
};

const getUserPreferences = (userId) => {
  const db = getDb();
  const user = db.prepare("SELECT preferences FROM users WHERE id = ?").get(userId);
  if (!user) {
    return null;
  }
  try {
    return JSON.parse(user.preferences || "{}");
  } catch {
    return {};
  }
};

const setUserPreferences = (userId, preferences) => {
  const db = getDb();
  const preferencesJson = JSON.stringify(preferences);
  db.prepare(`
    UPDATE users 
    SET preferences = ?, updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(preferencesJson, userId);
  return preferences;
};

const updateUserPreferences = (userId, updates) => {
  const current = getUserPreferences(userId) || {};
  const merged = { ...current, ...updates };
  return setUserPreferences(userId, merged);
};

// Invite token functions
const createInviteToken = (userId, expiresInHours = 24) => {
  const db = getDb();
  const token = crypto.randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + expiresInHours * 60 * 60 * 1000).toISOString();

  db.prepare(`
    INSERT INTO invite_tokens (token, user_id, type, expires_at)
    VALUES (?, ?, 'login', ?)
  `).run(token, userId, expiresAt);

  return { token, expiresAt };
};

// Create sign-up invite token (no user_id, creates new user on use)
const createSignupInviteToken = (expiresInHours = 24) => {
  const db = getDb();
  const token = crypto.randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + expiresInHours * 60 * 60 * 1000).toISOString();

  db.prepare(`
    INSERT INTO invite_tokens (token, user_id, type, expires_at)
    VALUES (?, NULL, 'signup', ?)
  `).run(token, expiresAt);

  return { token, expiresAt };
};

const validateInviteToken = (token) => {
  const db = getDb();
  const invite = db.prepare(`
    SELECT it.*, u.id as user_id, u.username, u.is_admin, u.password_set_by_user
    FROM invite_tokens it
    LEFT JOIN users u ON it.user_id = u.id
    WHERE it.token = ? AND it.used_at IS NULL
  `).get(token);

  if (!invite) {
    return { valid: false, error: "Invalid or already used invite token" };
  }

  if (new Date(invite.expires_at) < new Date()) {
    return { valid: false, error: "Invite token has expired" };
  }

  // Sign-up invites don't have a user yet
  if (invite.type === 'signup') {
    return {
      valid: true,
      type: 'signup',
      user: null,
    };
  }

  // Login invites require a user
  if (!invite.user_id) {
    return { valid: false, error: "Invalid invite token" };
  }

  return {
    valid: true,
    type: 'login',
    user: {
      id: invite.user_id,
      username: invite.username,
      is_admin: invite.is_admin === 1,
      password_set_by_user: invite.password_set_by_user === 1,
    },
  };
};

const useInviteToken = (token) => {
  const db = getDb();
  const result = db.prepare(`
    UPDATE invite_tokens
    SET used_at = CURRENT_TIMESTAMP
    WHERE token = ? AND used_at IS NULL
  `).run(token);

  return result.changes > 0;
};

const listInviteTokensForUser = (userId) => {
  const db = getDb();
  return db.prepare(`
    SELECT id, token, expires_at, used_at, created_at
    FROM invite_tokens
    WHERE user_id = ?
    ORDER BY created_at DESC
  `).all(userId);
};

const deleteInviteToken = (tokenId) => {
  const db = getDb();
  const result = db.prepare("DELETE FROM invite_tokens WHERE id = ?").run(tokenId);
  return result.changes > 0;
};

const cleanupExpiredTokens = () => {
  const db = getDb();
  db.prepare("DELETE FROM invite_tokens WHERE expires_at < datetime('now')").run();
};

// Room functions
const createRoom = (label, description = "", allowedGames = [], createdBy = null, scaleFactor = 1.0, enableTapping = true) => {
  const db = getDb();
  const stmt = db.prepare(`
    INSERT INTO rooms (label, description, allowed_games, created_by, scale_factor, enable_tapping)
    VALUES (?, ?, ?, ?, ?, ?)
  `);

  const info = stmt.run(
    label,
    description,
    JSON.stringify(allowedGames),
    createdBy,
    scaleFactor,
    enableTapping ? 1 : 0
  );

  return getRoomById(info.lastInsertRowid);
};

const getRoomById = (id) => {
  const db = getDb();
  const room = db.prepare("SELECT * FROM rooms WHERE id = ?").get(id);

  if (!room) return null;

  return {
    ...room,
    allowed_games: JSON.parse(room.allowed_games || '[]'),
    scaleFactor: room.scale_factor || 1.0,
    enableTapping: room.enable_tapping !== 0 // Default to true if 1 or null/undefined (though schema default is 1)
  };
};

const listRooms = () => {
  const db = getDb();
  const rooms = db.prepare("SELECT * FROM rooms ORDER BY updated_at DESC").all();

  return rooms.map(room => ({
    ...room,
    ...room,
    allowed_games: JSON.parse(room.allowed_games || '[]'),
    scaleFactor: room.scale_factor || 1.0,
    enableTapping: room.enable_tapping !== 0
  }));
};

const updateRoom = (id, updates) => {
  const db = getDb();
  const fields = [];
  const values = [];

  if (updates.label !== undefined) {
    fields.push("label = ?");
    values.push(updates.label);
  }

  if (updates.description !== undefined) {
    fields.push("description = ?");
    values.push(updates.description);
  }

  if (updates.allowed_games !== undefined) {
    fields.push("allowed_games = ?");
    values.push(JSON.stringify(updates.allowed_games));
  }

  if (updates.scaleFactor !== undefined) {
    fields.push("scale_factor = ?");
    values.push(updates.scaleFactor);
  }

  if (updates.enableTapping !== undefined) {
    fields.push("enable_tapping = ?");
    values.push(updates.enableTapping ? 1 : 0);
  }

  if (fields.length === 0) return getRoomById(id);

  fields.push("updated_at = CURRENT_TIMESTAMP");
  values.push(id); // This 'id' is for the WHERE clause

  const stmt = db.prepare(`
    UPDATE rooms 
    SET ${fields.join(", ")}
    WHERE id = ?
  `);

  stmt.run(...values);
  return getRoomById(id);
};

const deleteRoom = (id) => {
  const db = getDb();
  db.prepare("DELETE FROM rooms WHERE id = ?").run(id);
};

const cloneRoom = (sourceId, newLabel, userId) => {
  const sourceRoom = getRoomById(sourceId);
  if (!sourceRoom) return null;

  return createRoom(
    newLabel,
    sourceRoom.description,
    sourceRoom.allowed_games,
    userId,
    sourceRoom.scaleFactor,
    sourceRoom.enableTapping
  );
};

// Game functions
const listGames = () => {
  const db = getDb();
  return db.prepare("SELECT * FROM games ORDER BY name ASC").all();
};

const createGame = (name, description = null, createdBy = null) => {
  const db = getDb();
  try {
    const result = db.prepare(`
      INSERT INTO games (name, description, created_by)
      VALUES (?, ?, ?)
    `).run(name, description, createdBy);

    return {
      id: result.lastInsertRowid,
      name,
      description,
      created_by: createdBy
    };
  } catch (error) {
    if (error.code === 'SQLITE_CONSTRAINT_UNIQUE') {
      throw new Error('Game name already exists');
    }
    throw error;
  }
};

const getGameById = (id) => {
  const db = getDb();
  return db.prepare("SELECT * FROM games WHERE id = ?").get(id);
};

// Asset functions
const createAsset = (asset) => {
  const db = getDb();
  const tagsJson = JSON.stringify(asset.tags || []);
  const diceSidesJson = asset.diceSides ? JSON.stringify(asset.diceSides) : null;

  db.prepare(`
    INSERT INTO assets (
      id, name, src, back_src, width, height, anchor_x, anchor_y, game, game_id, tags,
      dice_sides, empty_deck_src, card_offset_x, card_offset_y, src_medium, src_low,
      thumbnail_src, back_src_medium, back_src_low, front_color, back_color, type, empty_deck_color, created_by, cards
    )
    VALUES (
      @id, @name, @src, @backSrc, @width, @height, @anchorX, @anchorY, @game, @gameId, @tags,
      @diceSides, @emptyDeckSrc, @cardOffsetX, @cardOffsetY, @srcMedium, @srcLow,
      @thumbnailSrc, @backSrcMedium, @backSrcLow, @frontColor, @backColor, @type, @emptyDeckColor, @createdBy, @cards
    )
  `).run({
    id: asset.id,
    name: asset.name,
    src: asset.src || '',  // Use empty string for color-only assets (NOT NULL in DB)
    backSrc: asset.backSrc || null,
    width: asset.width || 0,
    height: asset.height || 0,
    anchorX: asset.anchorX ?? 0.5,
    anchorY: asset.anchorY ?? 0.5,
    game: asset.game || null,
    gameId: asset.gameId || null,
    tags: tagsJson,
    diceSides: diceSidesJson,
    emptyDeckSrc: asset.emptyDeckSrc || null,
    cardOffsetX: asset.cardOffset ? asset.cardOffset.x : null,
    cardOffsetY: asset.cardOffset ? asset.cardOffset.y : null,
    srcMedium: asset.srcMedium || null,
    srcLow: asset.srcLow || null,
    thumbnailSrc: asset.thumbnailSrc || null,
    backSrcMedium: asset.backSrcMedium || null,
    backSrcLow: asset.backSrcLow || null,
    frontColor: asset.frontColor || null,
    backColor: asset.backColor || null,
    type: asset.type || 'image',
    type: asset.type || 'image',
    emptyDeckColor: asset.emptyDeckColor || null,
    createdBy: asset.createdBy || null,
    cards: asset.cards ? JSON.stringify(asset.cards) : null,
  });

  return getAssetById(asset.id);
};

const listAssets = () => {
  const db = getDb();
  const assets = db.prepare(`
    SELECT a.*, g.name as game_name 
    FROM assets a
    LEFT JOIN games g ON a.game_id = g.id
    ORDER BY a.name ASC
  `).all();

  return assets.map(asset => ({
    id: asset.id,
    name: asset.name,
    src: asset.src,
    backSrc: asset.back_src,
    width: asset.width,
    height: asset.height,
    anchorX: asset.anchor_x,
    anchorY: asset.anchor_y,
    game: asset.game_name || asset.game,
    gameId: asset.game_id,
    tags: JSON.parse(asset.tags || '[]'),
    diceSides: asset.dice_sides ? JSON.parse(asset.dice_sides) : undefined,
    emptyDeckSrc: asset.empty_deck_src,
    cardOffset: (asset.card_offset_x !== null && asset.card_offset_y !== null) ? { x: asset.card_offset_x, y: asset.card_offset_y } : undefined,
    srcMedium: asset.src_medium,
    srcLow: asset.src_low,
    thumbnailSrc: asset.thumbnail_src,
    backSrcMedium: asset.back_src_medium,
    backSrcLow: asset.back_src_low,
    frontColor: asset.front_color,
    backColor: asset.back_color,
    type: asset.type || 'image',
    emptyDeckColor: asset.empty_deck_color,
    createdBy: asset.created_by,
    createdAt: asset.created_at,
    updatedAt: asset.updated_at,
    createdAt: asset.created_at,
    updatedAt: asset.updated_at,
    cards: asset.cards ? JSON.parse(asset.cards) : undefined,
  }));
};

const getAssetById = (id) => {
  const db = getDb();
  const asset = db.prepare(`
    SELECT a.*, g.name as game_name 
    FROM assets a
    LEFT JOIN games g ON a.game_id = g.id
    WHERE a.id = ?
  `).get(id);

  if (!asset) return null;

  return {
    id: asset.id,
    name: asset.name,
    src: asset.src,
    backSrc: asset.back_src,
    width: asset.width,
    height: asset.height,
    anchorX: asset.anchor_x,
    anchorY: asset.anchor_y,
    game: asset.game_name || asset.game,
    gameId: asset.game_id,
    tags: JSON.parse(asset.tags || '[]'),
    diceSides: asset.dice_sides ? JSON.parse(asset.dice_sides) : undefined,
    emptyDeckSrc: asset.empty_deck_src,
    cardOffset: (asset.card_offset_x !== null && asset.card_offset_y !== null) ? { x: asset.card_offset_x, y: asset.card_offset_y } : undefined,
    srcMedium: asset.src_medium,
    srcLow: asset.src_low,
    thumbnailSrc: asset.thumbnail_src,
    backSrcMedium: asset.back_src_medium,
    backSrcLow: asset.back_src_low,
    frontColor: asset.front_color,
    backColor: asset.back_color,
    type: asset.type || 'image',
    emptyDeckColor: asset.empty_deck_color,
    createdBy: asset.created_by,
    createdAt: asset.created_at,
    updatedAt: asset.updated_at,
    createdAt: asset.created_at,
    updatedAt: asset.updated_at,
    cards: asset.cards ? JSON.parse(asset.cards) : undefined,
  };
};

const updateAsset = (id, updates) => {
  const db = getDb();
  const fields = [];
  const values = [];

  const mapping = {
    name: 'name',
    src: 'src',
    backSrc: 'back_src',
    width: 'width',
    height: 'height',
    anchorX: 'anchor_x',
    anchorY: 'anchor_y',
    game: 'game',
    gameId: 'game_id',
    emptyDeckSrc: 'empty_deck_src',
    srcMedium: 'src_medium',
    srcLow: 'src_low',
    thumbnailSrc: 'thumbnail_src',
    backSrcMedium: 'back_src_medium',
    backSrcLow: 'back_src_low',
    frontColor: 'front_color',
    backColor: 'back_color',
    type: 'type',
    emptyDeckColor: 'empty_deck_color',
  };

  Object.entries(updates).forEach(([key, value]) => {
    if (mapping[key]) {
      fields.push(`${mapping[key]} = ?`);
      values.push(value);
    } else if (key === 'tags') {
      fields.push('tags = ?');
      values.push(JSON.stringify(value));
    } else if (key === 'diceSides') {
      fields.push('dice_sides = ?');
      values.push(value ? JSON.stringify(value) : null);
    } else if (key === 'cardOffset') {
      if (value) {
        fields.push('card_offset_x = ?');
        values.push(value.x);
        fields.push('card_offset_y = ?');
        values.push(value.y);
      } else {
        fields.push('card_offset_x = ?');
        values.push(null);
        fields.push('card_offset_y = ?');
        values.push(null);
      }
    } else if (key === 'cards') {
      fields.push('cards = ?');
      values.push(value ? JSON.stringify(value) : null);
    }
  });

  if (fields.length === 0) return null;

  fields.push("updated_at = CURRENT_TIMESTAMP");
  values.push(id);

  const stmt = db.prepare(`
    UPDATE assets 
    SET ${fields.join(", ")}
    WHERE id = ?
  `);

  stmt.run(...values);
  return getAssetById(id);
};

const deleteAsset = (id) => {
  const db = getDb();
  const result = db.prepare("DELETE FROM assets WHERE id = ?").run(id);
  return result.changes > 0;
};

const deleteGame = (name) => {
  const db = getDb();
  const result = db.prepare("DELETE FROM games WHERE name = ?").run(name);
  return result.changes > 0;
};

const getAssetsByGame = (gameName) => {
  const db = getDb();
  const assets = db.prepare(`
    SELECT a.*, g.name as game_name 
    FROM assets a
    LEFT JOIN games g ON a.game_id = g.id
    WHERE g.name = ? OR (a.game_id IS NULL AND a.game = ?)
    ORDER BY a.name ASC
  `).all(gameName, gameName);

  return assets.map(asset => ({
    id: asset.id,
    name: asset.name,
    src: asset.src,
    backSrc: asset.back_src,
    width: asset.width,
    height: asset.height,
    anchorX: asset.anchor_x,
    anchorY: asset.anchor_y,
    game: asset.game_name || asset.game,
    gameId: asset.game_id,
    tags: JSON.parse(asset.tags || '[]'),
    diceSides: asset.dice_sides ? JSON.parse(asset.dice_sides) : undefined,
    emptyDeckSrc: asset.empty_deck_src,
    cardOffset: (asset.card_offset_x !== null && asset.card_offset_y !== null) ? { x: asset.card_offset_x, y: asset.card_offset_y } : undefined,
    srcMedium: asset.src_medium,
    srcLow: asset.src_low,
    thumbnailSrc: asset.thumbnail_src,
    backSrcMedium: asset.back_src_medium,
    backSrcLow: asset.back_src_low,
    frontColor: asset.front_color,
    backColor: asset.back_color,
    type: asset.type || 'image',
    emptyDeckColor: asset.empty_deck_color,
    createdBy: asset.created_by,
    createdAt: asset.created_at,
    updatedAt: asset.updated_at,
    cards: asset.cards ? JSON.parse(asset.cards) : undefined,
  }));
};

module.exports = {
  initDatabase,
  getDb,
  createUser,
  getUserByUsername,
  getUserById,
  verifyPassword,
  updateUser,
  deleteUser,
  listUsers,
  changePassword,
  setInitialPassword,
  getUserPreferences,
  setUserPreferences,
  updateUserPreferences,
  createInviteToken,
  createSignupInviteToken,
  validateInviteToken,
  useInviteToken,
  listInviteTokensForUser,
  deleteInviteToken,
  cleanupExpiredTokens,
  createRoom,
  getRoomById,
  listRooms,
  updateRoom,
  deleteRoom,
  cloneRoom,
  createAsset,
  listAssets,
  getAssetById,
  updateAsset,
  deleteAsset,
  getAssetsByGame,
  listGames,
  createGame,
  getGameById,
  deleteGame
};

