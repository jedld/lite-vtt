#!/usr/bin/env node
/**
 * Re-imports assets from manifest.json into the database,
 * updating fields like thumbnailSrc, backSrcMedium, backSrcLow
 * that may have been missing before.
 * 
 * Usage: node scripts/reimport-manifest.js
 */

const path = require('path');
const fs = require('fs');

// Initialize database
const dbPath = path.resolve(__dirname, '..', 'server');
const db = require(path.join(dbPath, 'db'));
db.initDatabase();

const MANIFEST_PATH = path.resolve(__dirname, '..', 'web', 'public', 'assets', 'manifest.json');

async function main() {
  console.log('Reading manifest from:', MANIFEST_PATH);
  
  const manifestData = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
  console.log(`Found ${manifestData.length} assets in manifest`);

  let updated = 0;
  let created = 0;
  let skipped = 0;

  for (const asset of manifestData) {
    const existing = db.getAssetById(asset.id);
    
    if (existing) {
      // Update existing asset with any new fields
      const updates = {};
      
      // Only update if the manifest has data and DB doesn't
      if (asset.thumbnailSrc && !existing.thumbnailSrc) {
        updates.thumbnailSrc = asset.thumbnailSrc;
      }
      if (asset.srcMedium && !existing.srcMedium) {
        updates.srcMedium = asset.srcMedium;
      }
      if (asset.srcLow && !existing.srcLow) {
        updates.srcLow = asset.srcLow;
      }
      if (asset.backSrcMedium && !existing.backSrcMedium) {
        updates.backSrcMedium = asset.backSrcMedium;
      }
      if (asset.backSrcLow && !existing.backSrcLow) {
        updates.backSrcLow = asset.backSrcLow;
      }
      
      if (Object.keys(updates).length > 0) {
        db.updateAsset(asset.id, updates);
        console.log(`  Updated: ${asset.id} - ${Object.keys(updates).join(', ')}`);
        updated++;
      } else {
        skipped++;
      }
    } else {
      // Create new asset
      try {
        db.createAsset({
          id: asset.id,
          name: asset.name,
          src: asset.src,
          backSrc: asset.backSrc,
          width: asset.width,
          height: asset.height,
          anchorX: asset.anchorX ?? 0.5,
          anchorY: asset.anchorY ?? 0.5,
          game: asset.game,
          tags: asset.tags,
          diceSides: asset.diceSides,
          emptyDeckSrc: asset.emptyDeckSrc,
          cardOffset: asset.cardOffset,
          srcMedium: asset.srcMedium,
          srcLow: asset.srcLow,
          thumbnailSrc: asset.thumbnailSrc,
          backSrcMedium: asset.backSrcMedium,
          backSrcLow: asset.backSrcLow,
        });
        console.log(`  Created: ${asset.id}`);
        created++;
      } catch (err) {
        console.error(`  Error creating ${asset.id}:`, err.message);
      }
    }
  }

  console.log('\n--- Summary ---');
  console.log(`Created: ${created}`);
  console.log(`Updated: ${updated}`);
  console.log(`Skipped (no changes): ${skipped}`);
}

main().catch(err => {
  console.error('Error:', err);
  process.exit(1);
});
