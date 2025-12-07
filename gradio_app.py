import gradio as gr
import numpy as np
import cv2
from PIL import Image
import scan_and_mask
from pathlib import Path
from datetime import datetime

# Gradio 4.44 + gradio_client 1.3 sometimes emit boolean JSON schema fragments
# when building the automatic API description (e.g. {"additionalProperties": true}).
# Older helper utilities expect a mapping and crash with "TypeError: argument of type
# 'bool' is not iterable". Patch the helper so boolean schema nodes simply resolve to Any.
try:
    from gradio_client import utils as gradio_client_utils  # type: ignore

    _orig_json_schema_to_python_type = gradio_client_utils._json_schema_to_python_type

    def _safe_json_schema_to_python_type(schema, defs):
        if isinstance(schema, bool):
            # JSON-Schema allows bare booleans; treat them as unconstrained
            return "Any"
        return _orig_json_schema_to_python_type(schema, defs)

    gradio_client_utils._json_schema_to_python_type = _safe_json_schema_to_python_type
except Exception:
    # If the internals change in a future release, fall back to the stock behavior.
    pass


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


def _manual_preview(
    input_image,
    manual_rotate_input,
    crop_top,
    crop_right,
    crop_bottom,
    crop_left,
):
    """Generate a quick-look preview of manual rotate + crop adjustments."""
    if input_image is None:
        return None, "Upload or scan an image to preview manual transforms."

    if isinstance(input_image, np.ndarray):
        bgr = cv2.cvtColor(input_image, cv2.COLOR_RGB2BGR)
    elif isinstance(input_image, Image.Image):
        bgr = cv2.cvtColor(np.array(input_image), cv2.COLOR_RGB2BGR)
    else:
        return None, "Unsupported input format for preview."

    if manual_rotate_input != 0:
        rotation_matrix, (new_w, new_h) = _build_rotation_matrix(bgr.shape[1], bgr.shape[0], manual_rotate_input)
        bgr = cv2.warpAffine(
            bgr,
            rotation_matrix,
            (new_w, new_h),
            flags=cv2.INTER_LINEAR,
            borderMode=cv2.BORDER_REPLICATE,
        )

    crop_pixels = (
        int(crop_top or 0),
        int(crop_right or 0),
        int(crop_bottom or 0),
        int(crop_left or 0),
    )
    try:
        bgr = scan_and_mask._crop_image(bgr, crop_pixels)
    except ValueError as exc:
        return None, f"Crop error: {exc}"

    preview_rgb = cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)
    h, w = preview_rgb.shape[:2]
    info = (
        f"Rotation {manual_rotate_input}°  •  Preview size: {w}x{h}"
        f"  •  Crop (px) T{crop_pixels[0]} R{crop_pixels[1]} B{crop_pixels[2]} L{crop_pixels[3]}"
    )
    return preview_rgb, info

def process_image(
    input_image,
    scan_from_device,
    device_hint,
    resolution,
    mode,
    crop_top, crop_right, crop_bottom, crop_left,
    pad_pixels,
    blur_kernel,
    canny_low, canny_high,
    dilate_iter,
    min_area_ratio,
    object_brightness,
    auto_rotate,
    manual_rotate_input,
    manual_rotate_output,
    save_to_disk,
    basename
):
    # 1. Acquire Image
    bgr = None
    if input_image is not None:
        # input_image is numpy array from gr.Image
        if isinstance(input_image, np.ndarray):
            bgr = cv2.cvtColor(input_image, cv2.COLOR_RGB2BGR)
        elif isinstance(input_image, Image.Image):
            bgr = cv2.cvtColor(np.array(input_image), cv2.COLOR_RGB2BGR)
    
    if scan_from_device:
        try:
            # This might take time and block the UI
            bgr = scan_and_mask._scan_image(device_hint or None, int(resolution), mode)
        except Exception as e:
            raise gr.Error(f"Scanning failed: {str(e)}")

    if bgr is None:
        raise gr.Error("No input image provided and scanning not selected/failed.")

    # 2. Manual Pre-process Rotation
    if manual_rotate_input != 0:
        rotation_matrix, (new_w, new_h) = _build_rotation_matrix(bgr.shape[1], bgr.shape[0], manual_rotate_input)
        bgr = cv2.warpAffine(
            bgr,
            rotation_matrix,
            (new_w, new_h),
            flags=cv2.INTER_LINEAR,
            borderMode=cv2.BORDER_REPLICATE,
        )

    # 3. Crop (Manual Numerical)
    # Note: If user used the visual editor, input_image is already cropped/rotated.
    # This numeric crop applies ON TOP of that.
    crop_pixels = (int(crop_top), int(crop_right), int(crop_bottom), int(crop_left))
    try:
        bgr = scan_and_mask._crop_image(bgr, crop_pixels)
    except ValueError as e:
        raise gr.Error(f"Crop error: {str(e)}")

    # 4. Pad
    working_bgr, pad_info = scan_and_mask._pad_image(bgr, int(pad_pixels))

    # 5. Detect Mask
    try:
        mask, bbox = scan_and_mask._detect_mask(
            working_bgr,
            blur_kernel=int(blur_kernel),
            canny=(int(canny_low), int(canny_high)),
            dilate_iter=int(dilate_iter),
            min_area_ratio=float(min_area_ratio),
            object_brightness=object_brightness,
        )
    except RuntimeError as e:
        raise gr.Error(f"Detection error: {str(e)}")

    # 6. Unpad
    mask = scan_and_mask._unpad_mask(mask, pad_info)
    bbox = scan_and_mask._unpad_bbox(bbox, pad_info, bgr.shape[1], bgr.shape[0])

    # 7. Auto-Rotate Long Edge
    rotation_applied = 0.0
    if auto_rotate:
        bgr, mask, bbox, rotation_applied = scan_and_mask._auto_rotate_long_edge(bgr, mask)

    # 8. Manual Post-process Rotation
    if manual_rotate_output != 0:
        rotation_matrix, (new_w, new_h) = _build_rotation_matrix(bgr.shape[1], bgr.shape[0], manual_rotate_output)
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

    # Saving logic (Replicating CLI behavior)
    if save_to_disk:
        output_dir = Path("artifacts")
        timestamp = basename.strip() or datetime.now().strftime("scan-%Y%m%d-%H%M%S")
        scan_path = output_dir / f"{timestamp}.png"
        mask_path = output_dir / f"{timestamp}-mask.png"
        crop_path = output_dir / f"{timestamp}-crop.png"
        processed_path = output_dir / f"{timestamp}-processed.png"
        metadata_path = output_dir / f"{timestamp}.json"
        
        preprocess = {}
        if any(crop_pixels):
             preprocess["crop_pixels"] = dict(zip(["top", "right", "bottom", "left"], crop_pixels))
        if pad_pixels:
            preprocess["pad_pixels"] = pad_pixels
        if auto_rotate or manual_rotate_input or manual_rotate_output:
             preprocess["rotation"] = {
                 "auto": rotation_applied, 
                 "manual_input": manual_rotate_input,
                 "manual_output": manual_rotate_output
             }

        scan_and_mask._save_outputs(
            bgr, mask, bbox,
            scan_path, mask_path, crop_path, processed_path, metadata_path,
            metadata_extras={"preprocess": preprocess} if preprocess else None
        )

    # Prepare Outputs for UI
    scan_rgb = cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)
    mask_vis = mask
    x, y, w, h = bbox
    crop_rgb = scan_rgb[y : y + h, x : x + w]
    rgba = cv2.cvtColor(bgr, cv2.COLOR_BGR2BGRA)
    rgba[:, :, 3] = mask
    processed_rgba = rgba[y : y + h, x : x + w]
    processed_pil = Image.fromarray(cv2.cvtColor(processed_rgba, cv2.COLOR_BGRA2RGBA))

    return scan_rgb, mask_vis, crop_rgb, processed_pil

with gr.Blocks(title="Scan and Mask UI") as app:
    gr.Markdown("# Scan and Mask Tool")
    
    with gr.Row():
        with gr.Column():
            gr.Markdown("### Input & Pre-processing")
            
            with gr.Tab("Upload Image"):
                # Use standard Image component (no built-in editor in 4.x, manual sliders used instead)
                input_image = gr.Image(label="Input Image", type="numpy")
                scan_from_device = gr.Checkbox(
                    label="Use Scanner Trigger",
                    value=False,
                    visible=False,
                    interactive=False,
                )
            
            with gr.Tab("Scanner Settings"):
                scan_btn = gr.Button("Scan from Device")
                device_hint = gr.Textbox(label="Device Hint", placeholder="HP")
                resolution = gr.Number(label="Resolution (DPI)", value=300)
                mode = gr.Dropdown(label="Mode", choices=["Color", "Gray", "Lineart"], value="Color")
                scan_btn.click(fn=lambda: True, inputs=None, outputs=scan_from_device)

            gr.Markdown("#### Transforms")
            manual_rotate_input = gr.Slider(
                label="Rotate Input (Degrees)",
                minimum=-180,
                maximum=180,
                value=0,
                step=1,
                interactive=True,
            )
            
            with gr.Accordion("Manual Crop Pixels (Applied after visual edit)", open=False):
                with gr.Row():
                    crop_top = gr.Number(label="Top", value=0, precision=0)
                    crop_right = gr.Number(label="Right", value=0, precision=0)
                    crop_bottom = gr.Number(label="Bottom", value=0, precision=0)
                    crop_left = gr.Number(label="Left", value=0, precision=0)

            gr.Markdown("#### Manual Transform Preview")
            preview_image = gr.Image(
                label="Manual Transform Preview",
                type="numpy",
                interactive=False,
            )
            preview_details = gr.Markdown("Upload or scan an image to preview rotate/crop adjustments.")

            gr.Markdown("### Processing Settings")
            with gr.Accordion("Advanced Settings", open=True):
                with gr.Row():
                    blur_kernel = gr.Number(label="Blur Kernel", value=5, precision=0)
                    dilate_iter = gr.Number(label="Dilate Iterations", value=2, precision=0)
                with gr.Row():
                    canny_low = gr.Number(label="Canny Low", value=50, precision=0)
                    canny_high = gr.Number(label="Canny High", value=150, precision=0)
                with gr.Row():
                    min_area_ratio = gr.Slider(label="Min Area Ratio", minimum=0.0, maximum=1.0, value=0.01)
                    pad_pixels = gr.Number(label="Pad Pixels", value=0, precision=0)
                
                object_brightness = gr.Radio(label="Object Brightness", choices=["darker", "lighter"], value="darker")
                auto_rotate = gr.Checkbox(label="Auto-rotate Long Edge", value=False)

            gr.Markdown("#### Post-Processing")
            manual_rotate_output = gr.Slider(label="Rotate Result (Degrees)", minimum=-180, maximum=180, value=0, step=1)
            
            with gr.Group():
                save_to_disk = gr.Checkbox(label="Save to Disk (artifacts/)", value=False)
                basename = gr.Textbox(label="Basename (Optional)", placeholder="scan-timestamp")

            process_btn = gr.Button("Process", variant="primary")

        with gr.Column():
            gr.Markdown("### Results")
            with gr.Tabs():
                with gr.Tab("Processed"):
                    result_processed = gr.Image(label="Processed Object", type="pil")
                with gr.Tab("Crop"):
                    result_crop = gr.Image(label="Rectangular Crop", type="numpy")
                with gr.Tab("Full Scan"):
                    result_scan = gr.Image(label="Full Scan", type="numpy")
                with gr.Tab("Mask"):
                    result_mask = gr.Image(label="Mask", type="numpy")

    preview_inputs = [
        input_image,
        manual_rotate_input,
        crop_top,
        crop_right,
        crop_bottom,
        crop_left,
    ]
    preview_outputs = [preview_image, preview_details]

    input_image.change(_manual_preview, preview_inputs, preview_outputs)

    for component in (crop_top, crop_right, crop_bottom, crop_left):
        component.change(_manual_preview, preview_inputs, preview_outputs)

    slider_input_handler = getattr(manual_rotate_input, "input", None)
    if callable(slider_input_handler):
        slider_input_handler(_manual_preview, preview_inputs, preview_outputs)
    else:
        manual_rotate_input.change(_manual_preview, preview_inputs, preview_outputs)

    process_event = process_btn.click(
        process_image,
        inputs=[
            input_image, scan_from_device, device_hint, resolution, mode,
            crop_top, crop_right, crop_bottom, crop_left,
            pad_pixels, blur_kernel, canny_low, canny_high, dilate_iter,
            min_area_ratio, object_brightness, auto_rotate,
            manual_rotate_input, manual_rotate_output,
            save_to_disk, basename
        ],
        outputs=[result_scan, result_mask, result_crop, result_processed]
    )
    process_event.then(fn=lambda: False, inputs=None, outputs=scan_from_device)

if __name__ == "__main__":
    app.launch(server_name="127.0.0.1", server_port=7861)
