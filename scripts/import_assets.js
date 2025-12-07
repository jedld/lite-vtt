const { createAsset, getAssetById, updateAsset, initDatabase } = require("../server/db");
const fs = require("fs");
const path = require("path");

// Initialize DB connection
initDatabase();

const importAssets = async (filePath) => {
    console.log(`Importing assets from ${filePath}...`);

    try {
        const content = fs.readFileSync(filePath, "utf8");
        const assets = JSON.parse(content);

        if (!Array.isArray(assets)) {
            throw new Error("JSON file must contain an array of assets");
        }

        let createdCount = 0;
        let updatedCount = 0;
        let skippedCount = 0;

        for (const asset of assets) {
            if (!asset.id || !asset.name || !asset.src) {
                console.warn(`Skipping invalid asset: ${JSON.stringify(asset)}`);
                skippedCount++;
                continue;
            }

            const existing = getAssetById(asset.id);

            if (existing) {
                console.log(`Updating existing asset: ${asset.id}`);
                updateAsset(asset.id, asset);
                updatedCount++;
            } else {
                console.log(`Creating new asset: ${asset.id}`);
                createAsset(asset);
                createdCount++;
            }
        }

        console.log("Import complete!");
        console.log(`Created: ${createdCount}`);
        console.log(`Updated: ${updatedCount}`);
        console.log(`Skipped: ${skippedCount}`);

    } catch (error) {
        console.error("Import failed:", error);
        process.exit(1);
    }
};

const args = process.argv.slice(2);
if (args.length !== 1) {
    console.log("Usage: node scripts/import_assets.js <path-to-json-file>");
    process.exit(1);
}

const filePath = path.resolve(process.cwd(), args[0]);
if (!fs.existsSync(filePath)) {
    console.error(`File not found: ${filePath}`);
    process.exit(1);
}

importAssets(filePath);
