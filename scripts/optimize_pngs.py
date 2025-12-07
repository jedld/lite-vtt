#!/usr/bin/env python3
"""Optimize PNG file sizes in the assets directory.

This script scans for PNG files and re-saves them with optimization enabled.
It only overwrites the file if the optimized version is smaller.
Optionally, it can resize images that exceed a maximum dimension.
"""

import argparse
import os
import sys
from pathlib import Path
from PIL import Image
import io

def get_size(path: Path) -> int:
    return path.stat().st_size

def optimize_image(path: Path, max_dimension: int = None, dry_run: bool = False, verbose: bool = False) -> int:
    """Optimize a single image. Returns bytes saved."""
    try:
        original_size = get_size(path)
        
        with Image.open(path) as img:
            # Check if we need to resize
            original_dims = img.size
            if max_dimension:
                width, height = img.size
                if width > max_dimension or height > max_dimension:
                    # Calculate new dimensions preserving aspect ratio
                    ratio = min(max_dimension / width, max_dimension / height)
                    new_size = (int(width * ratio), int(height * ratio))
                    if verbose or dry_run:
                        print(f"Resizing {path.name} from {width}x{height} to {new_size[0]}x{new_size[1]}")
                    img = img.resize(new_size, Image.Resampling.LANCZOS)

            # We use a memory buffer to test the optimization first
            buffer = io.BytesIO()
            
            save_kwargs = {"format": "PNG", "optimize": True}
            
            img.save(buffer, **save_kwargs)
            new_size = buffer.tell()
            
            # If we resized, we almost certainly saved space, but we check anyway
            # If we didn't resize, we only save if strictly smaller
            
            saved = original_size - new_size
            
            if saved > 0:
                if verbose or dry_run:
                    percent = (saved / original_size) * 100
                    print(f"{path}: {original_size} -> {new_size} bytes ({percent:.1f}% saved)")
                
                if not dry_run:
                    with open(path, "wb") as f:
                        f.write(buffer.getvalue())
                return saved
            else:
                if verbose:
                    print(f"{path}: No savings (original: {original_size}, new: {new_size})")
                return 0

    except Exception as e:
        print(f"Error processing {path}: {e}", file=sys.stderr)
        return 0

def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--target",
        type=Path,
        default=Path("web/public/assets"),
        help="Directory to scan for PNGs.",
    )
    parser.add_argument(
        "--max-dimension",
        type=int,
        help="Downscale images so the longest side does not exceed this value (e.g. 1024).",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Show potential savings without modifying files.",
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
        
    print(f"Scanning {args.target} for PNGs...")
    if args.max_dimension:
        print(f"Auto-resizing images larger than {args.max_dimension}px")
    
    total_saved = 0
    count = 0
    optimized_count = 0
    
    for path in args.target.rglob("*.png"):
        count += 1
        saved = optimize_image(path, max_dimension=args.max_dimension, dry_run=args.dry_run, verbose=args.verbose)
        if saved > 0:
            total_saved += saved
            optimized_count += 1
            
    action = "Would save" if args.dry_run else "Saved"
    print(f"\nProcessed {count} files.")
    print(f"{action} a total of {total_saved / 1024:.2f} KB across {optimized_count} files.")
    
    return 0

if __name__ == "__main__":
    sys.exit(main())
