# Lite VTT - Developer Guide

## Project Overview

**Lite VTT** is a complete virtual tabletop (VTT) system for board games, designed to work with scanned physical game pieces. The project consists of three main components:

1. **Image Processing Pipeline** (Python) - Scans physical objects and generates transparent masks
2. **Web-based Virtual Tabletop** (React/TypeScript) - Interactive canvas for placing and manipulating game tokens
3. **Backend Server** (Node.js) - Real-time synchronization of board state across multiple clients

## Architecture

### Component Structure

```
lite-vtt/
├── scan_and_mask.py          # Core image processing CLI tool
├── image_processor_api.py    # Flask API for in-app image processing (port 5000)
├── gradio_app.py             # Web UI for image processing (standalone)
├── artifacts/                # Output directory for processed images
├── web/                      # React frontend application
│   ├── src/
│   │   ├── App.tsx           # Main application component
│   │   ├── components/       # React components
│   │   │   └── AssetEditorModal.tsx  # Asset creation with image processing
│   │   └── types.ts          # TypeScript type definitions
│   └── public/assets/        # Game assets and manifest
└── server/                   # Node.js backend
    ├── index.js              # Express + Socket.io server
    └── data/                 # Persistent board state storage
```

## Key Components

### 1. Image Processing (`scan_and_mask.py`)

**Purpose**: Acquires scans from HP scanners (via SANE/pyinsane2) or processes existing images to extract objects with transparent backgrounds.

**Key Functions**:
- `_scan_image()` - Interfaces with SANE-compatible scanners
- `_detect_mask()` - Edge-based segmentation using Canny edge detection
- `_auto_rotate_long_edge()` - Automatically orients objects horizontally
- `_save_outputs()` - Generates multiple output formats

**Output Artifacts** (per scan):
- `{timestamp}.png` - Raw scan
- `{timestamp}-mask.png` - Transparent mask with alpha channel
- `{timestamp}-crop.png` - Rectangular crop of detected object
- `{timestamp}-processed.png` - Auto-cropped processed image with transparency
- `{timestamp}.json` - Metadata including bounding box and preprocessing steps

**Key Parameters**:
- `--blur-kernel`: Gaussian blur before edge detection (default: 5)
- `--canny LOW HIGH`: Edge detection thresholds (default: 50, 150)
- `--dilate-iter`: Morphological dilation passes (default: 2)
- `--min-area-ratio`: Minimum contour area filter (default: 0.01)
- `--object-brightness`: "darker" or "lighter" object detection hint
- `--auto-rotate-long-edge`: Auto-orient objects horizontally
- `--crop-pixels`: Manual edge cropping (single value or "top,right,bottom,left")
- `--pad-pixels`: Reflective padding to prevent edge clamping

### 2. Gradio Web Interface (`gradio_app.py`)

**Purpose**: Provides a user-friendly web UI for the image processing pipeline.

**Features**:
- Upload images or trigger scanner directly
- Real-time preview of manual transforms (rotation, cropping)
- Adjustable processing parameters with live preview
- Save processed images to `artifacts/` directory
- Runs on `http://127.0.0.1:7861`

**Workflow**:
1. Input: Upload image or scan from device
2. Pre-processing: Manual rotation and crop adjustments
3. Processing: Edge detection with configurable parameters
4. Post-processing: Auto-rotation and manual rotation
5. Output: Multiple views (processed, crop, full scan, mask)

### 2b. Image Processor API (`image_processor_api.py`)

**Purpose**: Flask-based REST API that exposes image processing functionality for the web application's Asset Editor modal.

**Technology Stack**:
- Flask + Flask-CORS
- OpenCV for image processing
- Pillow for image I/O
- Runs on port 5002

**Endpoints**:
- `POST /api/process/preview` - Preview rotation/crop transformations
- `POST /api/process/automask` - Full auto-masking with configurable parameters
- `POST /api/process/rotate` - Simple image rotation
- `POST /api/process/convert` - Format conversion (PNG/WebP)
- `POST /api/process/generate-tiers` - Create resolution tiers (medium: 1024px, low: 300px, thumbnail: 128px)
- `POST /api/process/save` - Save processed image to assets directory
- `GET /health` - Health check endpoint

**Request Format**: All endpoints accept JSON with base64-encoded images.

**Integration**: The Node.js server proxies `/api/process/*` requests to this service.

### 3. Web Frontend (`web/`)

**Technology Stack**:
- React + TypeScript
- Vite build system
- Canvas-based rendering

**Key Components**:
- `App.tsx` - Main application orchestrator
- `CanvasSurface.tsx` - Interactive canvas with drag/drop and rotation
- `AssetLibrary.tsx` - Asset browser with search functionality
- `AssetEditorModal.tsx` - Asset creation/editing with integrated image processing
- `LayerPanel.tsx` - Layer management (Background, Tokens, Effects)
- `ObjectPanel.tsx` - Object list with stack ordering
- `ObjectInspector.tsx` - Property editor for selected objects

**Features**:
- Drag-to-place tokens on grid canvas
- Rotation via orange handle
- Zoom controls (30%-250% via slider, buttons, or mouse wheel)
- Undo/Redo (`Ctrl+Z` / `Cmd+Z`)
- Delete selected objects (`Delete` / `Backspace`)
- Two-sided tokens with flip functionality
- Card and deck system (drag cards onto cards to create decks)
- Real-time synchronization via WebSocket
- Per-browser zoom and UI preferences
- **In-app image processing** via Asset Editor modal (requires image_processor_api.py)

**Asset Manifest** (`web/public/assets/manifest.json`):
```json
{
  "id": "unique-id",
  "name": "Display Name",
  "src": "/assets/path.png",
  "backSrc": "/assets/path-back.png",  // Optional
  "tags": ["keyword1", "keyword2"],    // Optional
  "width": 512,
  "height": 512,
  "anchorX": 0.5,  // Pivot point (0-1)
  "anchorY": 0.5
}
```

### 4. Backend Server (`server/`)

**Technology Stack**:
- Express.js
- Socket.io for WebSocket communication
- File-based persistence (JSON)

**Endpoints**:
- `GET /api/board-state` - Retrieve current board state
- `POST /api/board-state` - Update board state (triggers WebSocket broadcast)
- `POST /api/process/:action` - Proxy to Python image processor (port 5000)
- `POST /api/assets/upload` - Upload images to `web/public/assets/user/`

**WebSocket Events**:
- `board:update` - Broadcasts updated board state to all connected clients
- New connections automatically receive current state snapshot

**Data Storage**:
- `server/data/board-state.json` - Persistent storage of token placements
- Format: `{ objects: [...] }` where each object contains position, rotation, scale, layer, etc.

## Workflows

### Workflow 1: Scanning and Processing Physical Objects

1. **Scan Physical Object**:
   ```bash
   python scan_and_mask.py --device "HP" --resolution 300 --mode Color
   ```
   Or use existing image:
   ```bash
   python scan_and_mask.py --input path/to/image.png
   ```

2. **Process with Gradio UI** (optional):
   ```bash
   python gradio_app.py
   ```
   - Upload or scan image
   - Adjust parameters
   - Preview results
   - Save to artifacts/

3. **Add to Web Application**:
   - Copy `*-mask.png` or `*-processed.png` to `web/public/assets/`
   - Add entry to `web/public/assets/manifest.json`
   - Restart dev server

### Workflow 2: Running the Virtual Tabletop

**Development Mode**:
```bash
# Option 1: Use convenience script (recommended)
./scripts/run-stack.sh

# Option 2: Manual startup (three terminals)

# Terminal 1: Python Image Processor (port 5000)
cd /home/jedld/workspace/lite-vtt
source .venv/bin/activate
python image_processor_api.py

# Terminal 2: Frontend (port 5001)
cd web && npm install && npm run dev

# Terminal 3: Backend (port 4000)
cd server && npm install && npm start
```

**Production Build**:
```bash
cd web && npm run build
cd ../server && npm start  # Serves static files + API
# Note: Image processor must still run separately for in-app processing
```

**Access**:
- Frontend: `http://localhost:5001` (dev) or `http://localhost:4000` (production)
- Backend API: `http://localhost:4000/api/*`
- Image Processor: `http://localhost:5000/api/process/*` (proxied through Node.js)

### Workflow 3: Adding New Assets

1. Generate transparent PNG using `scan_and_mask.py`
2. Copy image file to `web/public/assets/` (or subdirectory)
3. Edit `web/public/assets/manifest.json`:
   ```json
   {
     "id": "my-token",
     "name": "My Token",
     "src": "/assets/my-token.png",
     "backSrc": "/assets/my-token-back.png",  // Optional
     "tags": ["category"],
     "width": 512,
     "height": 512,
     "anchorX": 0.5,
     "anchorY": 0.5
   }
   ```
4. Restart dev server or rebuild

## Dependencies

### Python (`requirements.txt`)
- `opencv-python` - Image processing and computer vision
- `numpy` - Numerical operations
- `Pillow` - Image I/O
- `pyinsane2` - Scanner interface (SANE)
- `gradio` - Web UI framework (for gradio_app.py)
- `flask` - REST API framework (for image_processor_api.py)
- `flask-cors` - CORS support for Flask

### Node.js Frontend (`web/package.json`)
- React ecosystem (via Vite)
- `lucide-react` - Icon library

### Node.js Backend (`server/package.json`)
- `express` - Web server
- `socket.io` - WebSocket communication
- `cors` - Cross-origin resource sharing

## File Structure Details

### Python Scripts

**`scan_and_mask.py`**:
- Main CLI entry point
- Handles argument parsing
- Orchestrates scanning → processing → saving pipeline
- All image processing functions are prefixed with `_` (internal)

**`gradio_app.py`**:
- Wraps `scan_and_mask.py` functionality in Gradio UI
- Provides interactive parameter adjustment
- Real-time preview of transformations

**`image_processor_api.py`**:
- Flask REST API for in-app image processing
- Exposes auto-masking, rotation, conversion, and tier generation
- Runs on port 5000, proxied by Node.js server
- Used by AssetEditorModal for browser-based asset creation

### Web Application

**`web/src/App.tsx`**:
- Manages global state (objects, layers, selection)
- Handles API communication and WebSocket events
- Coordinates component interactions

**`web/src/types.ts`**:
- TypeScript definitions for:
  - `GameObject` - Token/card representation
  - `Layer` - Layer configuration
  - `Asset` - Asset manifest entry

**`web/src/components/CanvasSurface.tsx`**:
- Canvas rendering engine
- Mouse interaction handlers (drag, rotate, select)
- Grid system
- Zoom and pan functionality

### Server

**`server/index.js`**:
- Express routes for board state CRUD
- Socket.io server for real-time updates
- Static file serving (production mode)
- File-based persistence

## Configuration

### Scanner Setup (Linux)
- Requires SANE-compatible scanner
- User must have access to `/dev/bus/usb/*` (often via `scanner` group)
- Test with: `scanimage -L`
- Install: `sudo apt-get install sane sane-utils`

### Environment Variables
- `PORT` - Backend server port (default: 4000)
- `RUN_ONCE` - Health check mode (set to "true" to validate data file)
- `IMAGE_PROCESSOR_URL` - URL of Python image processor (default: http://localhost:5000)
- `IMAGE_PROCESSOR_PORT` - Port for image processor when using run-stack.sh (default: 5000)
- `VITE_PORT` - Port for Vite dev server (default: 5001)

## Common Tasks for Agents

### Adding a New Feature to the Web App

1. Identify the component that needs modification
2. Update TypeScript types in `web/src/types.ts` if needed
3. Modify component logic
4. Update state management in `App.tsx` if global state is affected
5. Test with `npm run dev` in `web/` directory

### Debugging Image Processing

1. Use `gradio_app.py` for interactive debugging
2. Start with default parameters
3. Adjust `--canny` thresholds if edges aren't detected
4. Increase `--dilate-iter` if mask is fragmented
5. Adjust `--min-area-ratio` to filter noise
6. Check `artifacts/*.json` for metadata about processing steps

### Troubleshooting WebSocket Sync Issues

1. Verify both frontend and backend are running
2. Check browser console for connection errors
3. Verify `server/data/board-state.json` is writable
4. Check `server/index.js` CORS configuration
5. Ensure Vite proxy is configured correctly (see `vite.config.ts`)

### Modifying Board State Schema

1. Update `web/src/types.ts` with new object properties
2. Update `server/index.js` validation logic
3. Update `web/src/App.tsx` state management
4. Consider migration for existing `board-state.json` files

## Best Practices

1. **Image Processing**: Always test with `--input` flag first before using scanner
2. **Asset Management**: Keep asset IDs unique and descriptive
3. **State Management**: Board state is shared; UI preferences are local
4. **Performance**: Large numbers of objects may impact rendering; consider layer culling
5. **Backup**: Regularly backup `server/data/board-state.json` before major changes

## Testing

- **CLI Tool**: Test with `examples/sample_object.png`
- **Gradio UI**: Visual inspection of all output tabs
- **Web App**: Test multi-browser synchronization
- **Server**: Use `npm run check` in `server/` for health check

## Extension Points

1. **Custom Asset Types**: Extend `GameObject` type and add rendering logic
2. **Additional Processing**: Add new functions to `scan_and_mask.py` following `_function_name()` pattern
3. **New Canvas Tools**: Add tools to `CanvasSurface.tsx` (e.g., drawing, measurement)
4. **Backend Persistence**: Replace file-based storage with database
5. **Authentication**: Add user management for multi-user boards

