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
PadInfo = Tuple[int, int, int, int]
CropInfo = Tuple[int, int, int, int]  # top, right, bottom, left


def _parse_crop_pixels(raw: Optional[str]) -> CropInfo:
    if raw is None:
        return (0, 0, 0, 0)
    parts = [chunk.strip() for chunk in raw.split(",") if chunk.strip()]
    if not parts:
        return (0, 0, 0, 0)

    try:
        values = [int(part) for part in parts]
    except ValueError as exc:  # pragma: no cover - CLI validation
        raise ValueError("--crop-pixels accepts integers only.") from exc

    if any(value < 0 for value in values):
        raise ValueError("--crop-pixels values must be zero or positive.")

    if len(values) == 1:
        value = values[0]
        return (value, value, value, value)

    if len(values) == 4:
        top, right, bottom, left = values
        return (top, right, bottom, left)

    raise ValueError(
        "--crop-pixels expects either one value or four comma-separated values (top,right,bottom,left)."
    )


def _pad_image(image: np.ndarray, pad: int) -> Tuple[np.ndarray, PadInfo]:
    if pad <= 0:
        return image, (0, 0, 0, 0)
    padded = cv2.copyMakeBorder(
        image,
        pad,
        pad,
        pad,
        pad,
        borderType=cv2.BORDER_REFLECT101,
    )
    return padded, (pad, pad, pad, pad)


def _crop_image(image: np.ndarray, crop: CropInfo) -> np.ndarray:
    top, right, bottom, left = crop
    if top == right == bottom == left == 0:
        return image

    height, width = image.shape[:2]
    y0 = top
    y1 = height - bottom
    x0 = left
    x1 = width - right

    if y0 >= y1 or x0 >= x1:
        raise ValueError("Crop values remove the entire image; reduce --crop-pixels.")

    return image[y0:y1, x0:x1]


def _unpad_mask(mask: np.ndarray, pad: PadInfo) -> np.ndarray:
    top, bottom, left, right = pad
    if top == bottom == left == right == 0:
        return mask
    height, width = mask.shape[:2]
    y0 = top
    y1 = max(y0, height - bottom)
    x0 = left
    x1 = max(x0, width - right)
    return mask[y0:y1, x0:x1]


def _unpad_bbox(
    bbox: Tuple[int, int, int, int],
    pad: PadInfo,
    original_width: int,
    original_height: int,
) -> Tuple[int, int, int, int]:
    top, _, left, _ = pad
    if top == left == 0:
        return bbox
    x, y, w, h = bbox
    x0 = max(x - left, 0)
    y0 = max(y - top, 0)
    x1 = min(x + w - left, original_width)
    y1 = min(y + h - top, original_height)
    width = max(x1 - x0, 0)
    height = max(y1 - y0, 0)
    return x0, y0, width, height


def _auto_rotate_long_edge(
    bgr: np.ndarray,
    mask: np.ndarray,
) -> Tuple[np.ndarray, np.ndarray, Tuple[int, int, int, int], float]:
    points = cv2.findNonZero(mask)
    if points is None or len(points) < 5:
        bbox = cv2.boundingRect(points) if points is not None else (0, 0, bgr.shape[1], bgr.shape[0])
        return bgr, mask, bbox, 0.0

    rect = cv2.minAreaRect(points)
    (width, height) = rect[1]
    angle = rect[2]
    if width < height:
        angle += 90.0
    rotation = -angle
    if abs(rotation) < 1e-3:
        bbox = cv2.boundingRect(points)
        return bgr, mask, bbox, 0.0

    height, width = bgr.shape[:2]
    center = (width / 2.0, height / 2.0)
    matrix = cv2.getRotationMatrix2D(center, rotation, 1.0)
    cos = abs(matrix[0, 0])
    sin = abs(matrix[0, 1])
    new_width = int(np.ceil((height * sin) + (width * cos)))
    new_height = int(np.ceil((height * cos) + (width * sin)))
    matrix[0, 2] += (new_width / 2.0) - center[0]
    matrix[1, 2] += (new_height / 2.0) - center[1]

    rotated_bgr = cv2.warpAffine(
        bgr,
        matrix,
        (new_width, new_height),
        flags=cv2.INTER_LINEAR,
        borderMode=cv2.BORDER_REPLICATE,
    )
    rotated_mask = cv2.warpAffine(
        mask,
        matrix,
        (new_width, new_height),
        flags=cv2.INTER_NEAREST,
        borderMode=cv2.BORDER_CONSTANT,
        borderValue=0,
    )
    rotated_points = cv2.findNonZero(rotated_mask)
    bbox = (
        cv2.boundingRect(rotated_points)
        if rotated_points is not None
        else (0, 0, rotated_mask.shape[1], rotated_mask.shape[0])
    )
    return rotated_bgr, rotated_mask, bbox, rotation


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
    object_brightness: str,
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

    candidates = []
    for contour in contours:
        candidate_mask = np.zeros(gray.shape, dtype=np.uint8)
        cv2.drawContours(candidate_mask, [contour], contourIdx=-1, color=255, thickness=cv2.FILLED)
        mean_intensity = cv2.mean(gray, mask=candidate_mask)[0]
        candidates.append((contour, candidate_mask, mean_intensity))

    if object_brightness == "lighter":
        chosen = max(candidates, key=lambda item: item[2])
    else:
        chosen = min(candidates, key=lambda item: item[2])

    contour, mask, _ = chosen
    bbox = cv2.boundingRect(contour)  # x, y, w, h
    return mask, bbox


def _save_outputs(
    bgr: np.ndarray,
    mask: np.ndarray,
    bbox: Tuple[int, int, int, int],
    scan_path: Path,
    mask_path: Path,
    crop_path: Path,
    processed_path: Path,
    metadata_path: Path,
    metadata_extras: Optional[dict] = None,
) -> None:
    scan_path.parent.mkdir(parents=True, exist_ok=True)

    cv2.imwrite(str(scan_path), bgr)

    rgba = cv2.cvtColor(bgr, cv2.COLOR_BGR2BGRA)
    rgba[:, :, 3] = mask
    cv2.imwrite(str(mask_path), rgba)

    x, y, w, h = bbox
    crop = bgr[y : y + h, x : x + w]
    cv2.imwrite(str(crop_path), crop)

    processed_rgba = rgba[y : y + h, x : x + w].copy()
    cv2.imwrite(str(processed_path), processed_rgba)

    metadata = {
        "scan": scan_path.name,
        "mask": mask_path.name,
        "crop": crop_path.name,
        "processed": processed_path.name,
        "bbox": {"x": x, "y": y, "width": w, "height": h},
        "created_at": datetime.utcnow().isoformat() + "Z",
    }
    if metadata_extras:
        metadata.update(metadata_extras)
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
        "--object-brightness",
        choices=["darker", "lighter"],
        default="darker",
        help="Hint whether the object should be treated as darker or lighter than the background when multiple contours are detected.",
    )
    parser.add_argument(
        "--auto-rotate-long-edge",
        action="store_true",
        help="Rotate the scan so the detected object's long edge runs horizontally before cropping.",
    )
    parser.add_argument(
        "--basename",
        help="Manual base filename (default: timestamp). Extensions are added automatically.",
    )
    parser.add_argument(
        "--crop-pixels",
        help=(
            "Crop pixels from each edge before processing. "
            "Provide a single integer for all edges or four comma-separated integers "
            "in the order top,right,bottom,left."
        ),
    )
    parser.add_argument(
        "--pad-pixels",
        type=int,
        default=0,
        help="Add a reflective border around the scan before edge detection to keep contours away from the paper edges.",
    )
    args = parser.parse_args(argv)
    if args.pad_pixels < 0:
        parser.error("--pad-pixels must be zero or a positive integer.")
    try:
        args.crop_pixels = _parse_crop_pixels(args.crop_pixels)
    except ValueError as exc:
        parser.error(str(exc))
    if not args.input and not args.device:
        parser.error("Either --input or --device must be provided.")
    return args


def main(argv: Optional[Sequence[str]] = None) -> int:
    args = parse_args(argv)

    timestamp = args.basename or datetime.now().strftime("scan-%Y%m%d-%H%M%S")
    scan_path = args.output_dir / f"{timestamp}.png"
    mask_path = args.output_dir / f"{timestamp}-mask.png"
    crop_path = args.output_dir / f"{timestamp}-crop.png"
    processed_path = args.output_dir / f"{timestamp}-processed.png"
    metadata_path = args.output_dir / f"{timestamp}.json"

    if args.input:
        if not args.input.exists():
            raise SystemExit(f"Input file {args.input} not found.")
        bgr = _load_image(args.input)
    else:
        bgr = _scan_image(args.device, args.resolution, args.mode)

    try:
        bgr = _crop_image(bgr, args.crop_pixels)
    except ValueError as exc:
        raise SystemExit(str(exc))

    working_bgr, pad_info = _pad_image(bgr, args.pad_pixels)

    mask, bbox = _detect_mask(
        working_bgr,
        blur_kernel=args.blur_kernel,
        canny=args.canny,
        dilate_iter=args.dilate_iter,
        min_area_ratio=args.min_area_ratio,
        object_brightness=args.object_brightness,
    )

    mask = _unpad_mask(mask, pad_info)
    bbox = _unpad_bbox(bbox, pad_info, bgr.shape[1], bgr.shape[0])

    rotation_applied = 0.0
    if args.auto_rotate_long_edge:
        bgr, mask, bbox, rotation_applied = _auto_rotate_long_edge(bgr, mask)

    preprocess: dict[str, object] = {}
    if any(args.crop_pixels):
        top, right, bottom, left = args.crop_pixels
        preprocess["crop_pixels"] = {
            "top": top,
            "right": right,
            "bottom": bottom,
            "left": left,
        }
    if args.pad_pixels:
        preprocess["pad_pixels"] = args.pad_pixels
    if args.auto_rotate_long_edge:
        preprocess["auto_rotate_long_edge"] = {"degrees": rotation_applied}

    metadata_extras = {"preprocess": preprocess} if preprocess else None

    _save_outputs(
        bgr,
        mask,
        bbox,
        scan_path,
        mask_path,
        crop_path,
        processed_path,
        metadata_path,
        metadata_extras=metadata_extras,
    )
    print(f"Scan saved to {scan_path}")
    print(f"Mask saved to {mask_path}")
    print(f"Cropped object saved to {crop_path}")
    print(f"Processed (alpha-cropped) image saved to {processed_path}")
    print(f"Bounding box: {bbox}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
