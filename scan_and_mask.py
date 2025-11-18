#!/usr/bin/env python3
"""Acquire scans from HP devices and derive masks/crops from 2D objects."""
from __future__ import annotations

import argparse
import json
import sys
from datetime import datetime
from pathlib import Path
from typing import Optional, Sequence, Tuple

import cv2
import numpy as np
from PIL import Image

MaskResult = Tuple[np.ndarray, Tuple[int, int, int, int]]


def _load_image(path: Path) -> np.ndarray:
    image = Image.open(path)
    if image.mode != "RGB":
        image = image.convert("RGB")
    rgb = np.array(image)
    return cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR)


def _scan_image(device_hint: Optional[str], resolution: int, mode: str) -> np.ndarray:
    try:
        import pyinsane2
    except ImportError as exc:  # pragma: no cover - import guard
        raise SystemExit(
            "pyinsane2 is required for scanner access. Install dependencies first."
        ) from exc

    pyinsane2.init()
    try:
        devices = pyinsane2.get_devices()
        if not devices:
            raise SystemExit("No SANE-compatible scanners detected.")

        device = None
        if device_hint:
            lowered = device_hint.lower()
            for candidate in devices:
                haystack = " ".join(
                    filter(None, [candidate.name, candidate.vendor, candidate.model])
                ).lower()
                if lowered in haystack:
                    device = candidate
                    break
        if device is None:
            device = devices[0]

        if "resolution" in device.options:
            device.options["resolution"].value = resolution
        if "mode" in device.options and mode in device.options["mode"].constraints:
            device.options["mode"].value = mode

        scan_session = device.scan(multiple=False)
        while True:
            try:
                scan_session.scan.read()
            except EOFError:
                break
        pil_img = scan_session.images[0]
    finally:
        pyinsane2.exit()

    if pil_img.mode != "RGB":
        pil_img = pil_img.convert("RGB")
    bgr = cv2.cvtColor(np.array(pil_img), cv2.COLOR_RGB2BGR)
    return bgr


def _detect_mask(
    bgr: np.ndarray,
    blur_kernel: int,
    canny: Sequence[int],
    dilate_iter: int,
    min_area_ratio: float,
) -> MaskResult:
    if blur_kernel % 2 == 0:
        blur_kernel += 1
    gray = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY)
    blurred = cv2.GaussianBlur(gray, (blur_kernel, blur_kernel), 0)
    edges = cv2.Canny(blurred, canny[0], canny[1])

    kernel = np.ones((3, 3), np.uint8)
    edges = cv2.dilate(edges, kernel, iterations=dilate_iter)
    edges = cv2.morphologyEx(edges, cv2.MORPH_CLOSE, kernel, iterations=2)

    contours, _ = cv2.findContours(edges, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    if not contours:
        raise RuntimeError("No contours detected; adjust thresholds or ensure object contrast.")

    image_area = bgr.shape[0] * bgr.shape[1]
    min_area = image_area * min_area_ratio
    contours = [c for c in contours if cv2.contourArea(c) >= min_area]
    if not contours:
        raise RuntimeError("Detected contours are too small; lower --min-area-ratio.")

    contour = max(contours, key=cv2.contourArea)
    mask = np.zeros(gray.shape, dtype=np.uint8)
    cv2.drawContours(mask, [contour], contourIdx=-1, color=255, thickness=cv2.FILLED)
    bbox = cv2.boundingRect(contour)  # x, y, w, h
    return mask, bbox


def _save_outputs(
    bgr: np.ndarray,
    mask: np.ndarray,
    bbox: Tuple[int, int, int, int],
    scan_path: Path,
    mask_path: Path,
    crop_path: Path,
    metadata_path: Path,
) -> None:
    scan_path.parent.mkdir(parents=True, exist_ok=True)

    cv2.imwrite(str(scan_path), bgr)

    rgba = cv2.cvtColor(bgr, cv2.COLOR_BGR2BGRA)
    rgba[:, :, 3] = mask
    cv2.imwrite(str(mask_path), rgba)

    x, y, w, h = bbox
    crop = bgr[y : y + h, x : x + w]
    cv2.imwrite(str(crop_path), crop)

    metadata = {
        "scan": scan_path.name,
        "mask": mask_path.name,
        "crop": crop_path.name,
        "bbox": {"x": x, "y": y, "width": w, "height": h},
        "created_at": datetime.utcnow().isoformat() + "Z",
    }
    metadata_path.write_text(json.dumps(metadata, indent=2))


def parse_args(argv: Optional[Sequence[str]] = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--input",
        type=Path,
        help="Existing image file to process instead of triggering a scan.",
    )
    parser.add_argument(
        "--device",
        help="Substring of the HP scanner name/model to match when multiple devices are present.",
    )
    parser.add_argument("--resolution", type=int, default=300, help="Scanner DPI setting.")
    parser.add_argument(
        "--mode",
        choices=["Color", "Gray", "Lineart"],
        default="Color",
        help="Scanner color mode.",
    )
    parser.add_argument(
        "--output-dir",
        type=Path,
        default=Path("artifacts"),
        help="Directory for scan, mask, crop, and metadata files.",
    )
    parser.add_argument(
        "--blur-kernel",
        type=int,
        default=5,
        help="Odd kernel size for Gaussian blur prior to edge detection.",
    )
    parser.add_argument(
        "--canny",
        type=int,
        nargs=2,
        metavar=("LOW", "HIGH"),
        default=(50, 150),
        help="Canny edge detector thresholds.",
    )
    parser.add_argument(
        "--dilate-iter",
        type=int,
        default=2,
        help="Number of dilation passes to connect edges before contour extraction.",
    )
    parser.add_argument(
        "--min-area-ratio",
        type=float,
        default=0.01,
        help="Minimum contour area relative to the entire scan (0-1).",
    )
    parser.add_argument(
        "--basename",
        help="Manual base filename (default: timestamp). Extensions are added automatically.",
    )
    args = parser.parse_args(argv)
    if not args.input and not args.device:
        parser.error("Either --input or --device must be provided.")
    return args


def main(argv: Optional[Sequence[str]] = None) -> int:
    args = parse_args(argv)

    timestamp = args.basename or datetime.now().strftime("scan-%Y%m%d-%H%M%S")
    scan_path = args.output_dir / f"{timestamp}.png"
    mask_path = args.output_dir / f"{timestamp}-mask.png"
    crop_path = args.output_dir / f"{timestamp}-crop.png"
    metadata_path = args.output_dir / f"{timestamp}.json"

    if args.input:
        if not args.input.exists():
            raise SystemExit(f"Input file {args.input} not found.")
        bgr = _load_image(args.input)
    else:
        bgr = _scan_image(args.device, args.resolution, args.mode)

    mask, bbox = _detect_mask(
        bgr,
        blur_kernel=args.blur_kernel,
        canny=args.canny,
        dilate_iter=args.dilate_iter,
        min_area_ratio=args.min_area_ratio,
    )

    _save_outputs(bgr, mask, bbox, scan_path, mask_path, crop_path, metadata_path)
    print(f"Scan saved to {scan_path}")
    print(f"Mask saved to {mask_path}")
    print(f"Cropped object saved to {crop_path}")
    print(f"Bounding box: {bbox}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
