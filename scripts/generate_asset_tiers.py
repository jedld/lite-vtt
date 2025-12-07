#!/usr/bin/env python3
import json
import os
from pathlib import Path
from PIL import Image

# Configuration
MANIFEST_PATH = Path("web/public/assets/manifest.json")
ASSETS_DIR = Path("web/public") # Because src usually starts with /assets/
TIERS = {
    "medium": 1024,
    "low": 300
}

def get_file_path(url_path):
    if url_path.startswith("/"):
        return ASSETS_DIR / url_path.lstrip("/")
    return ASSETS_DIR / "assets" / url_path

def get_url_path(file_path):
    # Convert local path back to URL path (relative to web/public)
    rel_path = file_path.relative_to(ASSETS_DIR)
    return f"/{rel_path}"

def generate_tier(image_path, tier_name, max_dim):
    try:
        if not image_path.exists():
            print(f"Warning: File not found {image_path}")
            return None
            
        stem = image_path.stem
        suffix = image_path.suffix
        
        # Check if it's already a tiered name to avoid recursion if run multiple times
        if stem.endswith(f"_{tier_name}"):
            return None

        new_filename = f"{stem}_{tier_name}{suffix}"
        new_path = image_path.with_name(new_filename)
        
        # If exists, skip (or overwrite? Let's overwrite to ensure up to date)
        # For speed, check if exists.
        if new_path.exists():
            # Check mtime? 
            if new_path.stat().st_mtime > image_path.stat().st_mtime:
                 return get_url_path(new_path)

        with Image.open(image_path) as img:
            w, h = img.size
            if max(w, h) <= max_dim:
                return None # Original is small enough

            scale = max_dim / max(w, h)
            new_w = int(w * scale)
            new_h = int(h * scale)
            
            resized = img.resize((new_w, new_h), Image.Resampling.LANCZOS)
            resized.save(new_path, optimize=True)
            print(f"Generated {tier_name} for {image_path.name}")
            return get_url_path(new_path)
            
    except Exception as e:
        print(f"Error processing {image_path}: {e}")
        return None

def main():
    if not MANIFEST_PATH.exists():
        print("Manifest not found!")
        return

    with open(MANIFEST_PATH, "r") as f:
        assets = json.load(f)

    modified = False
    count = 0
    
    for asset in assets:
        # Process src
        if "src" in asset:
            original_path = get_file_path(asset["src"])
            
            # Medium
            med_url = generate_tier(original_path, "medium", TIERS["medium"])
            if med_url:
                asset["srcMedium"] = med_url
                modified = True
            
            # Low
            low_url = generate_tier(original_path, "low", TIERS["low"])
            if low_url:
                asset["srcLow"] = low_url
                modified = True

        # Process backSrc
        if "backSrc" in asset:
            original_path = get_file_path(asset["backSrc"])
            
            # Medium
            med_url = generate_tier(original_path, "medium", TIERS["medium"])
            if med_url:
                asset["backSrcMedium"] = med_url
                modified = True
            
            # Low
            low_url = generate_tier(original_path, "low", TIERS["low"])
            if low_url:
                asset["backSrcLow"] = low_url
                modified = True
        
        count += 1
        if count % 10 == 0:
            print(f"Processed {count} assets...")

    if modified:
        with open(MANIFEST_PATH, "w") as f:
            json.dump(assets, f, indent=4)
        print("Manifest updated.")
    else:
        print("No changes needed.")

if __name__ == "__main__":
    main()

