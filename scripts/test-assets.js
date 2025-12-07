const { initDatabase, createAsset, listAssets, updateAsset, deleteAsset } = require("../server/db");
const path = require("path");
const fs = require("fs");

// Mock DB path for testing
const TEST_DB_PATH = path.join(__dirname, "test_assets.db");

// Override DB path in db module (hacky but works for this simple test)
// Note: This requires db.js to expose a way to set path or we just rely on it using the default path
// Since we can't easily change the path in the module without modifying it, 
// we'll just test the functions directly against the real DB but clean up after.
// OR better, we just use the functions and verify they work.

async function testAssetFlow() {
    console.log("Starting Asset API Test...");

    try {
        // 1. Create an asset
        const assetId = "test-asset-" + Date.now();
        const newAsset = {
            id: assetId,
            name: "Test Asset",
            src: "/assets/user/test.png",
            width: 100,
            height: 100,
            tags: ["test", "unit-test"]
        };

        console.log("Creating asset...");
        const created = createAsset(newAsset);
        console.log("Created:", created);

        if (created.id !== newAsset.id || created.name !== newAsset.name) {
            throw new Error("Created asset does not match input");
        }

        // 2. List assets
        console.log("Listing assets...");
        const assets = listAssets();
        const found = assets.find(a => a.id === assetId);
        if (!found) {
            throw new Error("Created asset not found in list");
        }
        console.log("Found asset in list");

        // 3. Update asset
        console.log("Updating asset...");
        const updated = updateAsset(assetId, { name: "Updated Test Asset" });
        console.log("Updated:", updated);

        if (updated.name !== "Updated Test Asset") {
            throw new Error("Asset update failed");
        }

        // 4. Delete asset
        console.log("Deleting asset...");
        const deleted = deleteAsset(assetId);
        if (!deleted) {
            throw new Error("Asset deletion failed");
        }
        console.log("Asset deleted");

        // Verify deletion
        const assetsAfter = listAssets();
        if (assetsAfter.find(a => a.id === assetId)) {
            throw new Error("Asset still exists after deletion");
        }

        // 5. Create Dice Asset
        console.log("Creating Dice asset...");
        const diceId = "test-dice-" + Date.now();
        const diceAsset = {
            id: diceId,
            name: "Test Dice",
            src: "/assets/dice/d6.png",
            width: 50,
            height: 50,
            tags: ["dice"],
            diceSides: [
                { label: "1", src: "/assets/dice/d6_1.png" },
                { label: "2", src: "/assets/dice/d6_2.png" }
            ]
        };

        const createdDice = createAsset(diceAsset);
        console.log("Created Dice:", createdDice);

        if (!createdDice.diceSides || createdDice.diceSides.length !== 2) {
            throw new Error("Dice sides not saved correctly");
        }

        // 6. Create Deck Asset
        console.log("Creating Deck asset...");
        const deckId = "test-deck-" + Date.now();
        const deckAsset = {
            id: deckId,
            name: "Test Deck",
            src: "/assets/deck/back.png",
            width: 100,
            height: 150,
            tags: ["deck"],
            emptyDeckSrc: "/assets/deck/empty.png",
            cardOffset: { x: 10, y: 10 }
        };

        const createdDeck = createAsset(deckAsset);
        console.log("Created Deck:", createdDeck);

        if (createdDeck.emptyDeckSrc !== deckAsset.emptyDeckSrc || createdDeck.cardOffset.x !== 10) {
            throw new Error("Deck properties not saved correctly");
        }

        console.log("✅ All tests passed!");
    } catch (error) {
        console.error("❌ Test failed:", error);
        process.exit(1);
    }
}

testAssetFlow();
