#!/usr/bin/env python3
"""Optimize asset images in the tiles directory.

Features:
- Compresses PNG, JPG, WEBP images.
- Optionally resizes large images (maintaining aspect ratio).
- Optionally converts images to WebP for better compression.
- Can generate small thumbnail images for the UI.
- Can update manifest.json if file extensions change or thumbnails are added.
"""

import argparse
import json
import sys
import shutil
from pathlib import Path
from typing import Optional, List, Dict, Any, Tuple
from PIL import Image
import io

# Increase PIL limit for large scans
Image.MAX_IMAGE_PIXELS = None

# SUPPORTED_EXTS excludes .webp to avoid re-processing output artifacts
SUPPORTED_EXTS = {".png", ".jpg", ".jpeg"}

def get_size(path: Path) -> int:
    return path.stat().st_size

def load_manifest(manifest_path: Path) -> List[Dict[str, Any]]:
    with open(manifest_path, "r") as f:
        return json.load(f)

def save_manifest(manifest_path: Path, data: List[Dict[str, Any]]):
    with open(manifest_path, "w") as f:
        json.dump(data, f, indent=4)

def update_manifest_entry(manifest: List[Dict[str, Any]], old_path: str, new_path: str) -> bool:
    """Update src or backSrc in manifest if it matches old_path."""
    updated = False
    # Normalize paths for comparison (handling leading slashes)
    norm_old = old_path if old_path.startswith("/") else "/" + old_path
    
    for entry in manifest:
        # Check src
        if entry.get("src") == norm_old:
            entry["src"] = new_path if new_path.startswith("/") else "/" + new_path
            updated = True
        # Check backSrc
        if entry.get("backSrc") == norm_old:
            entry["backSrc"] = new_path if new_path.startswith("/") else "/" + new_path
            updated = True
    return updated

def update_manifest_thumbnail(manifest: List[Dict[str, Any]], src_path: str, thumbnail_path: str) -> bool:
    """Update thumbnailSrc in manifest for the entry matching src_path."""
    updated = False
    norm_src = src_path if src_path.startswith("/") else "/" + src_path
    
    for entry in manifest:
        if entry.get("src") == norm_src:
            entry["thumbnailSrc"] = thumbnail_path if thumbnail_path.startswith("/") else "/" + thumbnail_path
            updated = True
    return updated

def generate_thumbnail(
    img: Image.Image, 
    original_path: Path, 
    thumbnails_dir: Path,
    size: int = 256,
    dry_run: bool = False,
    verbose: bool = False
) -> Optional[Path]:
    """Generate a thumbnail for the given image."""
    try:
        thumb_name = f"{original_path.stem}_thumb.webp"
        thumb_path = thumbnails_dir / thumb_name
        
        # Calculate thumbnail size preserving aspect ratio
        img_copy = img.copy()
        img_copy.thumbnail((size, size), Image.Resampling.LANCZOS)
        
        if verbose or dry_run:
            print(f"  Generating thumbnail: {thumb_path.name} ({img_copy.width}x{img_copy.height})")
            
        if not dry_run:
            # Ensure thumbnails directory exists
            thumbnails_dir.mkdir(exist_ok=True)
            img_copy.save(thumb_path, format="WEBP", quality=80, optimize=True)
            
        return thumb_path
    except Exception as e:
        print(f"Error generating thumbnail for {original_path.name}: {e}", file=sys.stderr)
        return None

def optimize_image(
    path: Path, 
    max_dimension: Optional[int] = None, 
    target_format: Optional[str] = None,
    quality: int = 85, 
    dry_run: bool = False, 
    verbose: bool = False
) -> Optional[Path]:
    """
    Optimize a single image. 
    Returns the Path of the optimized file (which might be different if format changed),
    or None if no optimization was performed/saved.
    """
    try:
        original_size = get_size(path)
        original_ext = path.suffix.lower()
        
        # Determine output format and extension
        if target_format:
            out_format = target_format.upper()
            if out_format == "JPEG":
                out_ext = ".jpg"
            else:
                out_ext = f".{out_format.lower()}"
        else:
            # Keep original format
            if original_ext in [".jpg", ".jpeg"]:
                out_format = "JPEG"
                out_ext = original_ext
            elif original_ext == ".webp":
                out_format = "WEBP"
                out_ext = ".webp"
            elif original_ext == ".png":
                out_format = "PNG"
                out_ext = ".png"
            else:
                return None

        output_path = path.with_suffix(out_ext)
        
        with Image.open(path) as img:
            # Resize if needed
            if max_dimension:
                width, height = img.size
                if width > max_dimension or height > max_dimension:
                    ratio = min(max_dimension / width, max_dimension / height)
                    new_size = (int(width * ratio), int(height * ratio))
                    if verbose or dry_run:
                        print(f"  Resizing {path.name}: {width}x{height} -> {new_size[0]}x{new_size[1]}")
                    img = img.resize(new_size, Image.Resampling.LANCZOS)

            # Handle format conversion details
            if out_format == "JPEG":
                if img.mode == "RGBA":
                    if verbose:
                        print(f"  Warning: Converting RGBA to JPEG (loss of transparency) for {path.name}")
                    background = Image.new("RGB", img.size, (255, 255, 255))
                    background.paste(img, mask=img.split()[3])
                    img = background
                elif img.mode != "RGB":
                    img = img.convert("RGB")
            
            # Save to buffer
            buffer = io.BytesIO()
            save_kwargs = {"optimize": True}
            
            if out_format in ["JPEG", "WEBP"]:
                save_kwargs["quality"] = quality
            
            img.save(buffer, format=out_format, **save_kwargs)
            new_size = buffer.tell()
            
            is_smaller = new_size < original_size
            format_changed = output_path != path
            
            if is_smaller or (format_changed and new_size < original_size * 1.1): 
                should_save = is_smaller or (max_dimension is not None)
                
                if should_save:
                    percent = ((original_size - new_size) / original_size) * 100
                    if verbose or dry_run:
                        arrow = "->"
                        print(f"{path.name} {arrow} {output_path.name}: {original_size/1024:.1f}KB -> {new_size/1024:.1f}KB ({percent:.1f}% saved)")
                    
                    if not dry_run:
                        with open(output_path, "wb") as f:
                            f.write(buffer.getvalue())
                        if format_changed and output_path != path:
                            path.unlink()
                            
                    return output_path
                else:
                    if verbose:
                        print(f"{path.name}: New version not smaller ({original_size} -> {new_size}). Skipping.")
                    return None
            else:
                if verbose:
                    print(f"{path.name}: No savings.")
                return None

    except Exception as e:
        print(f"Error processing {path}: {e}", file=sys.stderr)
        return None

def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--target",
        type=Path,
        default=Path("web/public/assets/tiles"),
        help="Directory to scan for images.",
    )
    parser.add_argument(
        "--manifest",
        type=Path,
        default=Path("web/public/assets/manifest.json"),
        help="Path to manifest.json to update if file extensions change.",
    )
    parser.add_argument(
        "--max-dimension",
        type=int,
        help="Downscale images so longest side does not exceed this (e.g. 2048). Aspect ratio preserved.",
    )
    parser.add_argument(
        "--convert-to-webp",
        action="store_true",
        help="Convert images to WebP format (lossy). Updates manifest.",
    )
    parser.add_argument(
        "--generate-thumbnails",
        action="store_true",
        help="Generate thumbnails for all assets and update manifest.",
    )
    parser.add_argument(
        "--thumbnail-size",
        type=int,
        default=256,
        help="Size for generated thumbnails (default: 256px).",
    )
    parser.add_argument(
        "--quality",
        type=int,
        default=85,
        help="Quality for JPEG/WEBP (0-100). Default 85.",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Show potential changes without applying them.",
    )
    parser.add_argument(
        "--verbose",
        action="store_true",
        help="Show details for every file processed.",
    )
    
    args = parser.parse_args()
    
    if not args.target.exists():
        print(f"Error: Target directory '{args.target}' not found.", file=sys.stderr)
        return 1
        
    print(f"Scanning {args.target}...")
    
    manifest_data = None
    if (args.convert_to_webp or args.generate_thumbnails) and args.manifest.exists():
        try:
            manifest_data = load_manifest(args.manifest)
        except Exception as e:
            print(f"Warning: Could not load manifest: {e}")
    
    files = [p for p in args.target.iterdir() if p.suffix.lower() in SUPPORTED_EXTS]
    processed_count = 0
    optimized_count = 0
    thumbnail_count = 0
    manifest_updates = 0
    
    target_format = "WEBP" if args.convert_to_webp else None
    thumbnails_dir = args.target / "thumbnails"
    
    for path in files:
        # Skip thumbnails directory and existing thumbnails if scanning recursively (though we used iterdir non-recursive)
        if path.parent.name == "thumbnails" or "_thumb" in path.name:
            continue

        # 1. Optimize / Convert
        # Skip already converted WebP if we are running in convert mode to avoid re-processing
        if target_format == "WEBP" and path.suffix.lower() == ".webp":
            result_path = path # Already optimized
        else:
            result_path = optimize_image(
                path, 
                max_dimension=args.max_dimension,
                target_format=target_format,
                quality=args.quality,
                dry_run=args.dry_run,
                verbose=args.verbose
            )
            if result_path:
                optimized_count += 1
            else:
                result_path = path # Fallback to original if no change
        
        processed_count += 1
        
        # 2. Generate Thumbnail
        if args.generate_thumbnails:
            with Image.open(result_path) as img:
                thumb_path = generate_thumbnail(
                    img, 
                    result_path, 
                    thumbnails_dir, 
                    size=args.thumbnail_size,
                    dry_run=args.dry_run,
                    verbose=args.verbose
                )
                if thumb_path:
                    thumbnail_count += 1
                    if manifest_data:
                         # Assuming structure: web/public/assets/tiles/thumbnails/file_thumb.webp -> /assets/tiles/thumbnails/file_thumb.webp
                         rel_src = f"/assets/tiles/{result_path.name}"
                         rel_thumb = f"/assets/tiles/thumbnails/{thumb_path.name}"
                         if update_manifest_thumbnail(manifest_data, rel_src, rel_thumb):
                             manifest_updates += 1

        # 3. Update Manifest for main file extension change
        if manifest_data and result_path != path:
            rel_old = f"/assets/tiles/{path.name}"
            rel_new = f"/assets/tiles/{result_path.name}"
            try:
                if update_manifest_entry(manifest_data, rel_old, rel_new):
                    manifest_updates += 1
            except Exception as e:
                print(f"Error updating manifest for {path.name}: {e}")

    if (optimized_count > 0 or thumbnail_count > 0 or manifest_updates > 0):
        if not args.dry_run and manifest_data and manifest_updates > 0:
            print(f"Updating manifest with {manifest_updates} changes...")
            save_manifest(args.manifest, manifest_data)
        elif args.dry_run and manifest_updates > 0:
            print(f"Would update manifest with {manifest_updates} changes.")

    print(f"\nDone. Processed {processed_count} files.")
    print(f"Optimized: {optimized_count}")
    print(f"Thumbnails generated: {thumbnail_count}")
    
    return 0

if __name__ == "__main__":
    sys.exit(main())
