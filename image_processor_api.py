#!/usr/bin/env python3
"""Image processing API server for Lite VTT - provides auto-masking, rotation, conversion and tier generation."""

from flask import Flask, request, jsonify, send_file
from flask_cors import CORS
import numpy as np
import cv2
from PIL import Image
import io
import base64
import os
from pathlib import Path
from datetime import datetime
import json
import scan_and_mask

app = Flask(__name__)
CORS(app)

# Configuration
ASSETS_DIR = Path("web/public/assets")
USER_DIR = ASSETS_DIR / "user"
TIERS = {
    "medium": 1024,
    "low": 300,
    "thumbnail": 128
}


def _build_rotation_matrix(width: int, height: int, angle_degrees: float):
    """Return (matrix, (new_w, new_h)) for rotating while keeping full canvas."""
    center = (width / 2, height / 2)
    rotation_matrix = cv2.getRotationMatrix2D(center, angle_degrees, 1.0)
    abs_cos = abs(rotation_matrix[0, 0])
    abs_sin = abs(rotation_matrix[0, 1])
    new_w = int(height * abs_sin + width * abs_cos)
    new_h = int(height * abs_cos + width * abs_sin)
    rotation_matrix[0, 2] += new_w / 2 - center[0]
    rotation_matrix[1, 2] += new_h / 2 - center[1]
    return rotation_matrix, (new_w, new_h)


def image_to_base64(img, format='PNG'):
    """Convert PIL Image or numpy array to base64 string."""
    if isinstance(img, np.ndarray):
        # Convert numpy array to PIL Image
        if len(img.shape) == 2:  # Grayscale
            pil_img = Image.fromarray(img)
        elif img.shape[2] == 4:  # RGBA
            pil_img = Image.fromarray(cv2.cvtColor(img, cv2.COLOR_BGRA2RGBA))
        else:  # RGB/BGR
            pil_img = Image.fromarray(cv2.cvtColor(img, cv2.COLOR_BGR2RGB))
    else:
        pil_img = img
    
    buffer = io.BytesIO()
    pil_img.save(buffer, format=format)
    buffer.seek(0)
    return base64.b64encode(buffer.read()).decode('utf-8')


def base64_to_image(b64_string):
    """Convert base64 string to numpy array (BGR)."""
    # Remove data URL prefix if present
    if ',' in b64_string:
        b64_string = b64_string.split(',')[1]
    
    img_data = base64.b64decode(b64_string)
    nparr = np.frombuffer(img_data, np.uint8)
    img = cv2.imdecode(nparr, cv2.IMREAD_UNCHANGED)
    
    # Handle RGBA images
    if img is not None and len(img.shape) == 3 and img.shape[2] == 4:
        # Keep as BGRA
        return img
    elif img is not None:
        return img
    return None


@app.route('/api/process/preview', methods=['POST'])
def preview_transform():
    """Preview manual rotation and crop adjustments without full processing."""
    try:
        data = request.json
        image_b64 = data.get('image')
        rotation = float(data.get('rotation', 0))
        crop_top = int(data.get('cropTop', 0))
        crop_right = int(data.get('cropRight', 0))
        crop_bottom = int(data.get('cropBottom', 0))
        crop_left = int(data.get('cropLeft', 0))

        if not image_b64:
            return jsonify({'error': 'No image provided'}), 400

        bgr = base64_to_image(image_b64)
        if bgr is None:
            return jsonify({'error': 'Failed to decode image'}), 400

        # Handle BGRA input - convert to BGR for processing
        if len(bgr.shape) == 3 and bgr.shape[2] == 4:
            bgr = cv2.cvtColor(bgr, cv2.COLOR_BGRA2BGR)

        # Apply rotation
        if rotation != 0:
            rotation_matrix, (new_w, new_h) = _build_rotation_matrix(
                bgr.shape[1], bgr.shape[0], rotation
            )
            bgr = cv2.warpAffine(
                bgr,
                rotation_matrix,
                (new_w, new_h),
                flags=cv2.INTER_LINEAR,
                borderMode=cv2.BORDER_REPLICATE,
            )

        # Apply crop
        crop_pixels = (crop_top, crop_right, crop_bottom, crop_left)
        try:
            bgr = scan_and_mask._crop_image(bgr, crop_pixels)
        except ValueError as e:
            return jsonify({'error': f'Crop error: {str(e)}'}), 400

        h, w = bgr.shape[:2]
        preview_b64 = image_to_base64(bgr, 'PNG')
        
        return jsonify({
            'preview': f'data:image/png;base64,{preview_b64}',
            'width': w,
            'height': h,
            'info': f'Rotation: {rotation}° | Size: {w}x{h} | Crop: T{crop_top} R{crop_right} B{crop_bottom} L{crop_left}'
        })

    except Exception as e:
        return jsonify({'error': str(e)}), 500


@app.route('/api/process/automask', methods=['POST'])
def process_automask():
    """Apply auto-masking to extract object with transparent background."""
    try:
        data = request.json
        image_b64 = data.get('image')
        
        # Pre-processing options
        rotation = float(data.get('rotation', 0))
        crop_top = int(data.get('cropTop', 0))
        crop_right = int(data.get('cropRight', 0))
        crop_bottom = int(data.get('cropBottom', 0))
        crop_left = int(data.get('cropLeft', 0))
        
        # Masking options
        blur_kernel = int(data.get('blurKernel', 5))
        canny_low = int(data.get('cannyLow', 50))
        canny_high = int(data.get('cannyHigh', 150))
        dilate_iter = int(data.get('dilateIter', 2))
        min_area_ratio = float(data.get('minAreaRatio', 0.01))
        pad_pixels = int(data.get('padPixels', 0))
        object_brightness = data.get('objectBrightness', 'darker')
        
        # Post-processing options
        auto_rotate = data.get('autoRotate', False)
        post_rotation = float(data.get('postRotation', 0))

        if not image_b64:
            return jsonify({'error': 'No image provided'}), 400

        bgr = base64_to_image(image_b64)
        if bgr is None:
            return jsonify({'error': 'Failed to decode image'}), 400

        # Handle BGRA input
        if len(bgr.shape) == 3 and bgr.shape[2] == 4:
            bgr = cv2.cvtColor(bgr, cv2.COLOR_BGRA2BGR)

        # Pre-processing rotation
        if rotation != 0:
            rotation_matrix, (new_w, new_h) = _build_rotation_matrix(
                bgr.shape[1], bgr.shape[0], rotation
            )
            bgr = cv2.warpAffine(
                bgr,
                rotation_matrix,
                (new_w, new_h),
                flags=cv2.INTER_LINEAR,
                borderMode=cv2.BORDER_REPLICATE,
            )

        # Crop
        crop_pixels = (crop_top, crop_right, crop_bottom, crop_left)
        try:
            bgr = scan_and_mask._crop_image(bgr, crop_pixels)
        except ValueError as e:
            return jsonify({'error': f'Crop error: {str(e)}'}), 400

        # Pad
        working_bgr, pad_info = scan_and_mask._pad_image(bgr, pad_pixels)

        # Detect mask
        try:
            mask, bbox = scan_and_mask._detect_mask(
                working_bgr,
                blur_kernel=blur_kernel,
                canny=(canny_low, canny_high),
                dilate_iter=dilate_iter,
                min_area_ratio=min_area_ratio,
                object_brightness=object_brightness,
            )
        except RuntimeError as e:
            return jsonify({'error': f'Detection error: {str(e)}'}), 400

        # Unpad
        mask = scan_and_mask._unpad_mask(mask, pad_info)
        bbox = scan_and_mask._unpad_bbox(bbox, pad_info, bgr.shape[1], bgr.shape[0])

        # Auto-rotate long edge
        rotation_applied = 0.0
        if auto_rotate:
            bgr, mask, bbox, rotation_applied = scan_and_mask._auto_rotate_long_edge(bgr, mask)

        # Post-processing rotation
        if post_rotation != 0:
            rotation_matrix, (new_w, new_h) = _build_rotation_matrix(
                bgr.shape[1], bgr.shape[0], post_rotation
            )
            bgr = cv2.warpAffine(
                bgr,
                rotation_matrix,
                (new_w, new_h),
                flags=cv2.INTER_LINEAR,
                borderMode=cv2.BORDER_REPLICATE,
            )
            mask = cv2.warpAffine(
                mask,
                rotation_matrix,
                (new_w, new_h),
                flags=cv2.INTER_NEAREST,
                borderMode=cv2.BORDER_CONSTANT,
                borderValue=0,
            )
            points = cv2.findNonZero(mask)
            bbox = cv2.boundingRect(points) if points is not None else (0, 0, new_w, new_h)

        # Create outputs
        x, y, w, h = bbox
        
        # Full scan with mask
        rgba = cv2.cvtColor(bgr, cv2.COLOR_BGR2BGRA)
        rgba[:, :, 3] = mask
        
        # Cropped processed output
        processed_rgba = rgba[y:y+h, x:x+w].copy()
        
        # Create mask visualization (white on black)
        mask_vis = mask.copy()
        
        # Create crop (RGB without transparency)
        crop_rgb = bgr[y:y+h, x:x+w]

        return jsonify({
            'processed': f'data:image/png;base64,{image_to_base64(processed_rgba, "PNG")}',
            'mask': f'data:image/png;base64,{image_to_base64(mask_vis, "PNG")}',
            'crop': f'data:image/png;base64,{image_to_base64(crop_rgb, "PNG")}',
            'fullScan': f'data:image/png;base64,{image_to_base64(bgr, "PNG")}',
            'width': w,
            'height': h,
            'bbox': {'x': x, 'y': y, 'width': w, 'height': h},
            'autoRotation': rotation_applied
        })

    except Exception as e:
        import traceback
        traceback.print_exc()
        return jsonify({'error': str(e)}), 500


@app.route('/api/process/rotate', methods=['POST'])
def rotate_image():
    """Simple rotation of an image."""
    try:
        data = request.json
        image_b64 = data.get('image')
        rotation = float(data.get('rotation', 0))

        if not image_b64:
            return jsonify({'error': 'No image provided'}), 400

        img = base64_to_image(image_b64)
        if img is None:
            return jsonify({'error': 'Failed to decode image'}), 400

        if rotation != 0:
            # Preserve alpha channel if present
            has_alpha = len(img.shape) == 3 and img.shape[2] == 4
            
            rotation_matrix, (new_w, new_h) = _build_rotation_matrix(
                img.shape[1], img.shape[0], rotation
            )
            
            if has_alpha:
                img = cv2.warpAffine(
                    img,
                    rotation_matrix,
                    (new_w, new_h),
                    flags=cv2.INTER_LINEAR,
                    borderMode=cv2.BORDER_CONSTANT,
                    borderValue=(0, 0, 0, 0),
                )
            else:
                img = cv2.warpAffine(
                    img,
                    rotation_matrix,
                    (new_w, new_h),
                    flags=cv2.INTER_LINEAR,
                    borderMode=cv2.BORDER_REPLICATE,
                )

        h, w = img.shape[:2]
        result_b64 = image_to_base64(img, 'PNG')
        
        return jsonify({
            'result': f'data:image/png;base64,{result_b64}',
            'width': w,
            'height': h
        })

    except Exception as e:
        return jsonify({'error': str(e)}), 500


@app.route('/api/process/convert', methods=['POST'])
def convert_to_webp():
    """Convert image to WebP format with optional quality settings."""
    try:
        data = request.json
        image_b64 = data.get('image')
        quality = int(data.get('quality', 85))
        lossless = data.get('lossless', False)

        if not image_b64:
            return jsonify({'error': 'No image provided'}), 400

        img = base64_to_image(image_b64)
        if img is None:
            return jsonify({'error': 'Failed to decode image'}), 400

        # Convert to PIL Image
        if len(img.shape) == 3 and img.shape[2] == 4:
            pil_img = Image.fromarray(cv2.cvtColor(img, cv2.COLOR_BGRA2RGBA))
        else:
            pil_img = Image.fromarray(cv2.cvtColor(img, cv2.COLOR_BGR2RGB))

        buffer = io.BytesIO()
        pil_img.save(buffer, format='WEBP', quality=quality, lossless=lossless)
        buffer.seek(0)
        result_b64 = base64.b64encode(buffer.read()).decode('utf-8')
        
        original_size = len(base64.b64decode(image_b64.split(',')[1] if ',' in image_b64 else image_b64))
        new_size = buffer.tell()
        
        return jsonify({
            'result': f'data:image/webp;base64,{result_b64}',
            'originalSize': original_size,
            'newSize': new_size,
            'savings': f'{((original_size - new_size) / original_size * 100):.1f}%' if original_size > 0 else '0%'
        })

    except Exception as e:
        return jsonify({'error': str(e)}), 500


@app.route('/api/process/generate-tiers', methods=['POST'])
def generate_tiers():
    """Generate multiple resolution tiers and thumbnail for an image."""
    try:
        data = request.json
        image_b64 = data.get('image')
        
        if not image_b64:
            return jsonify({'error': 'No image provided'}), 400

        img = base64_to_image(image_b64)
        if img is None:
            return jsonify({'error': 'Failed to decode image'}), 400

        # Convert to PIL for resizing
        if len(img.shape) == 3 and img.shape[2] == 4:
            pil_img = Image.fromarray(cv2.cvtColor(img, cv2.COLOR_BGRA2RGBA))
            mode = 'RGBA'
        else:
            pil_img = Image.fromarray(cv2.cvtColor(img, cv2.COLOR_BGR2RGB))
            mode = 'RGB'

        original_w, original_h = pil_img.size
        results = {
            'original': {
                'width': original_w,
                'height': original_h
            }
        }

        for tier_name, max_dim in TIERS.items():
            if max(original_w, original_h) <= max_dim:
                # Original is small enough, use it as-is
                results[tier_name] = {
                    'image': f'data:image/png;base64,{image_to_base64(pil_img, "PNG")}',
                    'width': original_w,
                    'height': original_h,
                    'skipped': True
                }
            else:
                scale = max_dim / max(original_w, original_h)
                new_w = int(original_w * scale)
                new_h = int(original_h * scale)
                
                resized = pil_img.resize((new_w, new_h), Image.Resampling.LANCZOS)
                
                buffer = io.BytesIO()
                resized.save(buffer, format='PNG', optimize=True)
                buffer.seek(0)
                tier_b64 = base64.b64encode(buffer.read()).decode('utf-8')
                
                results[tier_name] = {
                    'image': f'data:image/png;base64,{tier_b64}',
                    'width': new_w,
                    'height': new_h,
                    'skipped': False
                }

        return jsonify(results)

    except Exception as e:
        return jsonify({'error': str(e)}), 500


@app.route('/api/process/save', methods=['POST'])
def save_processed_image():
    """Save a processed image to the assets directory."""
    try:
        data = request.json
        image_b64 = data.get('image')
        filename = data.get('filename')
        generate_tiers_flag = data.get('generateTiers', True)
        convert_webp = data.get('convertWebp', False)
        webp_quality = int(data.get('webpQuality', 85))
        
        if not image_b64:
            return jsonify({'error': 'No image provided'}), 400
        if not filename:
            return jsonify({'error': 'No filename provided'}), 400

        # Sanitize filename
        safe_filename = "".join(c for c in filename if c.isalnum() or c in '.-_')
        if not safe_filename:
            safe_filename = f"asset-{datetime.now().strftime('%Y%m%d-%H%M%S')}"

        # Ensure user directory exists
        USER_DIR.mkdir(parents=True, exist_ok=True)

        # Decode image
        if ',' in image_b64:
            image_b64 = image_b64.split(',')[1]
        img_data = base64.b64decode(image_b64)
        pil_img = Image.open(io.BytesIO(img_data))
        
        saved_files = {}
        
        # Determine base extension
        if convert_webp:
            ext = '.webp'
            save_format = 'WEBP'
            save_kwargs = {'quality': webp_quality}
        else:
            ext = '.png'
            save_format = 'PNG'
            save_kwargs = {'optimize': True}

        # Save main image
        main_path = USER_DIR / f"{safe_filename}{ext}"
        pil_img.save(main_path, format=save_format, **save_kwargs)
        saved_files['src'] = f"/assets/user/{safe_filename}{ext}"

        original_w, original_h = pil_img.size
        saved_files['width'] = original_w
        saved_files['height'] = original_h

        # Generate tiers if requested
        if generate_tiers_flag:
            for tier_name, max_dim in TIERS.items():
                if max(original_w, original_h) > max_dim:
                    scale = max_dim / max(original_w, original_h)
                    new_w = int(original_w * scale)
                    new_h = int(original_h * scale)
                    
                    resized = pil_img.resize((new_w, new_h), Image.Resampling.LANCZOS)
                    tier_path = USER_DIR / f"{safe_filename}_{tier_name}{ext}"
                    resized.save(tier_path, format=save_format, **save_kwargs)
                    
                    tier_key = f"src{tier_name.capitalize()}"
                    if tier_name == 'thumbnail':
                        tier_key = 'thumbnailSrc'
                    saved_files[tier_key] = f"/assets/user/{safe_filename}_{tier_name}{ext}"

        return jsonify({
            'success': True,
            'files': saved_files
        })

    except Exception as e:
        import traceback
        traceback.print_exc()
        return jsonify({'error': str(e)}), 500


@app.route('/health', methods=['GET'])
def health_check():
    """Health check endpoint."""
    return jsonify({'status': 'ok', 'service': 'image-processor'})


if __name__ == '__main__':
    app.run(host='0.0.0.0', port=5002, debug=True)
