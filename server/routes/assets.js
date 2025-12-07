const express = require("express");
const router = express.Router();
const path = require("path");
const fs = require("fs");
const multer = require("multer");
const AdmZip = require("adm-zip");
const archiver = require("archiver");
const fsPromises = require("fs").promises;
const { requireAuth, requireAdmin } = require("../auth");
const db = require("../db");

// Configure multer for asset uploads
const PUBLIC_DIR = path.resolve(__dirname, "..", "..", "web", "public");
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
        cb(null, "asset-" + uniqueSuffix + ext);
    },
});
const upload = multer({
    storage: storage,
    limits: { fileSize: 10 * 1024 * 1024 } // 10MB limit
});

// Separate multer instance for package imports with higher limit
const uploadPackage = multer({
    storage: storage,
    limits: { fileSize: 500 * 1024 * 1024 } // 500MB limit for asset packages
});

// Upload an asset image
router.post("/upload", requireAdmin, upload.single("file"), (req, res) => {
    if (!req.file) {
        return res.status(400).json({ error: "No file uploaded" });
    }
    const url = "/assets/user/" + req.file.filename;
    res.json({ url });
});

// Import an asset package
router.post("/import", requireAdmin, uploadPackage.single("file"), async (req, res) => {
    if (!req.file) {
        return res.status(400).json({ error: "No file uploaded" });
    }

    const zipPath = req.file.path;
    const extractPath = path.join(path.dirname(zipPath), "extract-" + Date.now());

    try {
        // 1. Extract zip
        const zip = new AdmZip(zipPath);
        zip.extractAllTo(extractPath, true);

        // 2. Find and read manifest
        // Handle both flat structure (manifest.json in root) and nested (manifest.json in subdirectory)
        let manifestPath = path.join(extractPath, "manifest.json");
        let basePath = extractPath;

        // Check if manifest is in root
        try {
            await fsPromises.access(manifestPath);
        } catch (e) {
            // Not in root, check if there's a single subdirectory
            const entries = await fsPromises.readdir(extractPath, { withFileTypes: true });
            const dirs = entries.filter(entry => entry.isDirectory());

            if (dirs.length === 1) {
                // Try the subdirectory
                const subDir = path.join(extractPath, dirs[0].name);
                const subManifestPath = path.join(subDir, "manifest.json");
                try {
                    await fsPromises.access(subManifestPath);
                    manifestPath = subManifestPath;
                    basePath = subDir;
                } catch (e2) {
                    throw new Error("manifest.json not found in package root or subdirectory");
                }
            } else {
                throw new Error("manifest.json not found in package");
            }
        }

        const manifestContent = await fsPromises.readFile(manifestPath, "utf8");
        const assets = JSON.parse(manifestContent);

        if (!Array.isArray(assets)) {
            throw new Error("Manifest must be an array of assets");
        }

        // 3. Process assets
        const results = {
            created: 0,
            updated: 0,
            errors: 0
        };

        const tilesDir = path.join(PUBLIC_DIR, "assets", "tiles");
        if (!fs.existsSync(tilesDir)) {
            fs.mkdirSync(tilesDir, { recursive: true });
        }

        // Helper to copy a file if it exists
        const copyAssetFile = async (urlPath) => {
            if (!urlPath) return;

            // Normalize path to find it in the package
            // Remove leading slash and "assets/" prefix
            let relPath = urlPath;
            if (relPath.startsWith("/")) relPath = relPath.substring(1);
            if (relPath.startsWith("assets/")) relPath = relPath.substring("assets/".length);

            // Try to find the file in the package
            // Try to find the file in the package
            // Helper to check if file exists
            const fileExists = async (p) => {
                try {
                    await fsPromises.access(p);
                    return true;
                } catch {
                    return false;
                }
            };

            // Helper to try alternative extensions
            const findWithExtensions = async (basePathToSearch, originalName) => {
                const extensions = [".webp", ".png", ".jpg", ".jpeg"];
                const originalExt = path.extname(originalName);
                const nameWithoutExt = originalName.slice(0, -originalExt.length);

                // 1. Try exact match first
                let candidate = path.join(basePathToSearch, originalName);
                if (await fileExists(candidate)) return candidate;

                // 2. Try other extensions
                for (const ext of extensions) {
                    if (ext === originalExt) continue;
                    candidate = path.join(basePathToSearch, nameWithoutExt + ext);
                    if (await fileExists(candidate)) return candidate;
                }

                return null;
            };

            let sourceFile = null;
            let found = false;

            // 1. Try exact path structure (e.g. tiles/thumbnails/img.png)
            sourceFile = await findWithExtensions(basePath, relPath);

            if (sourceFile) {
                found = true;
            } else {
                // 2. Try flat in "tiles" folder (legacy/fallback)
                const fileName = path.basename(urlPath);
                sourceFile = await findWithExtensions(path.join(basePath, "tiles"), fileName);

                if (sourceFile) {
                    found = true;
                }
            }

            if (found) {
                // Target path - preserve structure relative to assets/
                const targetPath = path.join(PUBLIC_DIR, "assets", relPath);
                const targetDir = path.dirname(targetPath);

                if (!fs.existsSync(targetDir)) {
                    fs.mkdirSync(targetDir, { recursive: true });
                }

                await fsPromises.copyFile(sourceFile, targetPath);
            } else {
                // Only warn if it's the main src, otherwise silent fail (optional assets)
                // console.warn(`Asset file not found in package: ${urlPath}`);
            }
        };

        for (const asset of assets) {
            try {
                // Copy all image files defined in the asset
                const imageFields = [
                    "src", "srcLow", "srcMedium",
                    "backSrc", "backSrcLow", "backSrcMedium",
                    "thumbnailSrc", "emptyDeckSrc"
                ];

                for (const field of imageFields) {
                    if (asset[field]) {
                        await copyAssetFile(asset[field]);
                    }
                }

                if (asset.diceSides) {
                    for (const side of asset.diceSides) {
                        if (side.src) await copyAssetFile(side.src);
                    }
                }

                // Create/Update asset in DB
                const existing = db.getAssetById(asset.id);
                if (existing) {
                    db.updateAsset(asset.id, asset);
                    results.updated++;
                } else {
                    db.createAsset({
                        ...asset,
                        createdBy: req.session.userId
                    });
                    results.created++;
                }
            } catch (err) {
                console.error(`Failed to process asset ${asset.id}:`, err);
                results.errors++;
            }
        }

        res.json({ success: true, ...results });

    } catch (error) {
        console.error("Import failed:", error);
        res.status(500).json({ error: "Import failed: " + error.message });
    } finally {
        // Cleanup
        try {
            if (fs.existsSync(extractPath)) {
                fs.rmSync(extractPath, { recursive: true, force: true });
            }
            if (fs.existsSync(zipPath)) {
                fs.unlinkSync(zipPath);
            }
        } catch (cleanupError) {
            console.error("Cleanup failed:", cleanupError);
        }
    }
});

// Export an asset package
router.get("/export/:game", requireAdmin, async (req, res) => {
    const gameName = req.params.game;
    try {
        const assets = db.getAssetsByGame(gameName);

        if (assets.length === 0) {
            return res.status(404).json({ error: "No assets found for this game" });
        }

        const archive = archiver('zip', {
            zlib: { level: 9 } // Sets the compression level.
        });

        // Set headers
        res.attachment(`${gameName}.zip`);

        // Pipe archive data to the response
        archive.pipe(res);

        // Add manifest.json
        archive.append(JSON.stringify(assets, null, 2), { name: 'manifest.json' });

        // Add asset files
        const addedFiles = new Set();

        const addFile = (urlPath) => {
            if (!urlPath) return;
            if (addedFiles.has(urlPath)) return;

            // urlPath is like "/assets/tiles/foo.png"
            // We want to store it in zip as "tiles/foo.png" (stripping leading /assets/ or /)

            let fsPath = path.join(PUBLIC_DIR, urlPath);
            // Handle if urlPath starts with /
            if (urlPath.startsWith('/')) {
                fsPath = path.join(PUBLIC_DIR, urlPath.substring(1)); // remove leading /
            }

            // Check if file exists
            if (fs.existsSync(fsPath)) {
                let zipPath = urlPath;
                if (zipPath.startsWith('/')) zipPath = zipPath.substring(1);
                if (zipPath.startsWith('assets/')) zipPath = zipPath.substring('assets/'.length);

                archive.file(fsPath, { name: zipPath });
                addedFiles.add(urlPath);
            }
        };

        for (const asset of assets) {
            const fileFields = [
                "src", "srcLow", "srcMedium",
                "backSrc", "backSrcLow", "backSrcMedium",
                "thumbnailSrc", "emptyDeckSrc"
            ];

            for (const field of fileFields) {
                addFile(asset[field]);
            }

            if (asset.diceSides) {
                for (const side of asset.diceSides) {
                    addFile(side.src);
                }
            }
        }

        await archive.finalize();

    } catch (error) {
        console.error("Export failed:", error);
        if (!res.headersSent) {
            res.status(500).json({ error: "Export failed: " + error.message });
        }
    }
});

// Get all assets
router.get("/", requireAuth, (req, res) => {
    try {
        const assets = db.listAssets();
        res.json(assets);
    } catch (error) {
        console.error("Failed to list assets", error);
        res.status(500).json({ error: "Failed to list assets" });
    }
});

// Create a new asset
router.post("/", requireAdmin, (req, res) => {
    try {
        const asset = req.body;

        // Basic validation
        if (!asset.id || !asset.name) {
            return res.status(400).json({ error: "Missing required fields: id, name" });
        }
        // Require either src or frontColor
        if (!asset.src && !asset.frontColor) {
            return res.status(400).json({ error: "Either src (image URL) or frontColor is required" });
        }

        // Check if asset ID already exists
        const existing = db.getAssetById(asset.id);
        if (existing) {
            return res.status(409).json({ error: "Asset ID already exists" });
        }

        const newAsset = db.createAsset({
            ...asset,
            gameId: asset.gameId, // Pass gameId from request
            createdBy: req.session.userId
        });

        res.status(201).json(newAsset);
    } catch (error) {
        console.error("Failed to create asset", error);
        res.status(500).json({ error: "Failed to create asset" });
    }
});

// Update an asset
router.put("/:id", requireAdmin, (req, res) => {
    try {
        const { id } = req.params;
        const updates = req.body;

        const existing = db.getAssetById(id);
        if (!existing) {
            return res.status(404).json({ error: "Asset not found" });
        }

        // Optional: Check ownership or admin status
        // if (!req.session.isAdmin && existing.createdBy !== req.session.userId) {
        //   return res.status(403).json({ error: "Not authorized to update this asset" });
        // }

        const updatedAsset = db.updateAsset(id, updates);
        res.json(updatedAsset);
    } catch (error) {
        console.error("Failed to update asset", error);
        res.status(500).json({ error: "Failed to update asset" });
    }
});

// Delete an asset
router.delete("/:id", requireAdmin, (req, res) => {
    try {
        const { id } = req.params;

        const existing = db.getAssetById(id);
        if (!existing) {
            return res.status(404).json({ error: "Asset not found" });
        }

        // Optional: Check ownership or admin status
        // if (!req.session.isAdmin && existing.createdBy !== req.session.userId) {
        //   return res.status(403).json({ error: "Not authorized to delete this asset" });
        // }

        db.deleteAsset(id);
        res.json({ success: true });
    } catch (error) {
        console.error("Failed to delete asset", error);
        res.status(500).json({ error: "Failed to delete asset" });
    }
});

module.exports = router;

// Delete a game category and all its assets
router.delete("/category/:game", requireAdmin, async (req, res) => {
    const gameName = req.params.game;

    try {
        // 1. Get all assets for this game
        const assets = db.getAssetsByGame(gameName);

        if (assets.length === 0) {
            // Even if no assets, we might want to delete the game entry if it exists
            const deleted = db.deleteGame(gameName);
            if (!deleted) {
                return res.status(404).json({ error: "Category not found" });
            }
            return res.json({ success: true, deletedAssets: 0 });
        }

        // 2. Delete files for each asset
        let deletedCount = 0;
        for (const asset of assets) {
            const fileFields = [
                "src", "srcLow", "srcMedium",
                "backSrc", "backSrcLow", "backSrcMedium",
                "thumbnailSrc", "emptyDeckSrc"
            ];

            for (const field of fileFields) {
                if (asset[field]) {
                    // Normalize path
                    let relPath = asset[field];
                    if (relPath.startsWith("/")) relPath = relPath.substring(1);

                    const filePath = path.join(PUBLIC_DIR, relPath);
                    try {
                        if (fs.existsSync(filePath)) {
                            await fsPromises.unlink(filePath);
                        }
                    } catch (err) {
                        console.error(`Failed to delete file ${filePath}:`, err);
                    }
                }
            }

            if (asset.diceSides) {
                for (const side of asset.diceSides) {
                    if (side.src) {
                        let relPath = side.src;
                        if (relPath.startsWith("/")) relPath = relPath.substring(1);
                        const filePath = path.join(PUBLIC_DIR, relPath);
                        try {
                            if (fs.existsSync(filePath)) {
                                await fsPromises.unlink(filePath);
                            }
                        } catch (err) {
                            console.error(`Failed to delete file ${filePath}:`, err);
                        }
                    }
                }
            }

            // 3. Delete asset from DB
            db.deleteAsset(asset.id);
            deletedCount++;
        }

        // 4. Delete the game entry
        db.deleteGame(gameName);

        res.json({ success: true, deletedAssets: deletedCount });

    } catch (error) {
        console.error("Failed to delete category", error);
        res.status(500).json({ error: "Failed to delete category: " + error.message });
    }
});
