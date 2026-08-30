# Auto Zoom Pro

An Adobe CEP (CEP 9 / CSXS.9) extension for **Adobe Premiere Pro 2020 (13.x) and newer** that provides **interactive zoom animation** with a modern, clean, dark interface inspired by Adobe Premiere Pro.

![CEP](https://img.shields.io/badge/CEP-9%20(CSXS.9)-blue) ![Premiere Pro](https://img.shields.io/badge/Premiere%20Pro-2020%20(13.x%2B)-purple)

---

## Features

### Main Interface
- **Modern, clean, dark interface** matching Adobe Premiere Pro theme
- **Extension name**: Auto Zoom Pro
- **Settings button**: Gear icon (&#9881;) in top-right corner

### Canvas Area
- **Large video preview canvas** with current frame as background
- **Four-section grid** overlay (vertical and horizontal center lines)
- **Zoom rectangle** with interactive controls:
  - Click + drag to create a rectangle
  - Drag inside the rectangle to move it
  - Resize from corner/edge handles
  - Rotate the rectangle via the circular handle above
  - Flip horizontally and vertically (via keyboard shortcuts)
  - Delete/reset the rectangle
- **Zoom percentage displayed** near the rectangle
- **Real-time updates** of Position and Zoom values while moving or resizing

### Main Controls
- **ReFrame**: Captures the current frame from the active Premiere Pro timeline position
  - Detects active sequence
  - Detects current playhead position
  - Exports the current frame using QE DOM
  - Stores the image temporarily
  - Displays the image inside the canvas
  - Fits the image correctly inside the canvas
- **UNDO**: Reverts to previous state
- **CLEAR**: Clears the rectangle
- **APPLY ZOOM**: Applies the zoom transform to Premiere Pro

### Animation Controls
- **Transition Duration**: Input in seconds (0.1s - 10s)
- **Default**: 0.8s
- **Examples**: 0.3s, 0.5s, 0.8s, 1.0s, 1.5s, 2.0s

### Preset Management
- **RECENTS tab**: Automatically stores recently used zoom presets (max 20)
- **FAVORITES tab**: Manually saved presets with star icon
- Each preset stores:
  - Rectangle Position (x, y)
  - Rectangle Width and Height
  - Rotation
  - Flip Horizontal
  - Flip Vertical
  - Zoom value
  - Transition Duration
  - Interpolation type
- **Preset Actions**:
  - Apply: Recreates the rectangle configuration on the current canvas
  - Favorite/Unfavorite: Toggle with star button
  - Delete: Remove preset
- **Persistent storage** using localStorage
- **Adapts to current frame dimensions** rather than blindly copying old coordinates

### Settings Panel
Accessible via the gear icon (&#9881;) in the top-right corner.

#### Zoom Settings
- **Maximum Zoom**: 100% - 1000% (default: 600%)
- **Minimum Zoom**: 100% - 999% (default: 100%)
- **Zoom Calculation**: Automatic from rectangle size

#### Grid Settings
- **Snap to Grid**: ON/OFF (default: ON)
- **Snap Step**: Customizable in pixels (default: 10px)
- **Show Grid**: ON/OFF

#### Canvas Settings
- **Show Zoom Value**: ON/OFF (default: ON)
- **Show Rectangle Handles**: ON/OFF (default: ON)

#### Animation Settings
- **Interpolation**: Dropdown with Bezier (default) and Linear
- **Transition Duration**: Same control as main interface

### Keyboard Shortcuts
- **Delete/Backspace**: Clear rectangle
- **Escape**: Cancel drawing
- **Arrow Keys**: Nudge rectangle (respects snap-to-grid)

---

## UI Structure

```
┌──────────────────────────────────────────────┐
│ Auto Zoom Pro                         ⚙      │
├──────────────────────────────────────────────┤
│                                              │
│                 VIDEO CANVAS                 │
│                                              │
│          ┌───────────────┐                   │
│          │               │                   │
│          │     200%      │                   │
│          │               │                   │
│          └───────────────┘                   │
│                                              │
│                                              │
├──────────────────────────────────────────────┤
│ ReFrame   UNDO   CLEAR        APPLY ZOOM     │
├──────────────────────────────────────────────┤
│ Transition Duration: [ 0.8 ] s               │
├──────────────────────────────────────────────┤
│                                              │
│              RECENTS | FAVORITES             │
│                                              │
│  ⭐ Top Left Zoom       200%                 │
│  ⭐ Center Zoom         150%                 │
│  ⭐ Close Up            300%                 │
│                                              │
└──────────────────────────────────────────────┘
```

---

## Project Structure

```
Auto Zoom Pro/
├── CSXS/manifest.xml          ← CSXS.9 (PPRO 13.x / 2020) manifest
├── .debug                     ← local debug port (8088)
├── index.html                 ← panel UI
├── css/style.css              ← dark theme matching Premiere Pro
├── js/main.js                 ← canvas drawing + rectangle manipulation + zoom derivation + presets
├── lib/CSInterface.js         ← official Adobe CEP v9.4.0
└── jsx/host.jsx               ← Premiere interaction (QE DOM + Transform effect + keyframes)
```

---

## Installation

### 1) Copy the extension to the extensions folder

Copy the entire `Auto Zoom Pro` folder (or rename from `MisAutoZoom`) to:

| OS | Path |
|----|------|
| **Windows** | `C:\Users\<USER>\AppData\Roaming\Adobe\CEP\extensions\Auto Zoom Pro` |
| **macOS** | `~/Library/Application Support/Adobe/CEP/extensions/Auto Zoom Pro` |

> Create the `CEP/extensions` folder if it does not exist.

### 2) Enable PlayerDebugMode

The extension is unsigned, so `PlayerDebugMode` must be enabled.

#### Windows (Registry)
```bat
reg add "HKEY_CURRENT_USER\Software\Adobe\CSXS.9" /v PlayerDebugMode /t REG_SZ /d 1 /f
```

#### macOS (Terminal)
```bash
defaults write com.adobe.CSXS.9 PlayerDebugMode 1
killall cfprefsd
```

### 3) Restart and open

- Restart **Adobe Premiere Pro 2020 or newer**.
- Open the panel from: **Window → Extensions → Auto Zoom Pro**.

---

## Usage

### Basic Workflow
1. Place a clip on the Timeline and move the playhead to the frame you want to zoom into.
2. Click **ReFrame** to capture the frame and show it on the canvas.
3. Adjust **Transition Duration** as needed (default: 0.8s).
4. Drag on the canvas to draw the zoom rectangle.
5. Move, rotate, or resize the rectangle to select the exact region for zooming.
6. Click **APPLY ZOOM** to add the Transform effect on the clip under the playhead.

### Keyframe Behavior
When you click **APPLY ZOOM**, the extension:

1. Creates **Keyframe 1** at the current playhead position:
   - Current Position (based on rectangle center)
   - Current Scale (reads the clip's existing scale)

2. Creates **Keyframe 2** after the transition duration:
   - Calculated Position (rectangle center)
   - Calculated Scale (from rectangle size)

The animation transitions from the current state to the target zoom over the specified duration.

### Presets
- **RECENTS**: Automatically saves each applied zoom configuration
- **FAVORITES**: Click the star icon to save a preset permanently
- **Apply**: Click any preset to recreate its configuration on the current frame
- **Delete**: Remove unwanted presets

### Settings
All settings are persisted between Premiere Pro sessions:
- **Zoom**: Set maximum and minimum zoom limits
- **Grid**: Toggle grid visibility and configure snap-to-grid behavior
- **Canvas**: Control visibility of zoom value and rectangle handles
- **Animation**: Set default interpolation and transition duration

---

## Keyframe Logic

```
Current Playhead
      │
      ▼
[Current Position + Scale]
      │
      │ 0.8s (or custom duration)
      ▼
[Target Position + Scale]
```

- First keyframe at the current playhead
- Second keyframe after the transition duration
- Uses Transform effect only
- Accurate Position conversion
- Accurate Scale/Zoom calculation
- Correct clip-local keyframe timing

---

## Technical Notes

### Transform Effect
- Uses **AE.ADBE Transform** effect (match name)
- Sets **Anchor Point** to the center of the zoom rectangle
- Creates **Scale keyframes** for zoom animation
- Creates **Position keyframes** when "Lock Zoom Center" is enabled

### Frame Capture (ReFrame)
- Uses **QE DOM** (`app.enableQE()`)
- Exports current frame as PNG to temp directory
- Displays frame as canvas background
- Frame represents the exact image at the current playhead position

### Compatibility
- **Premiere Pro**: 2020 (13.x) and newer
- **CEP**: 9 (CSXS.9)
- **All text**: English only (as required)

### Storage
- **Presets**: Stored in `localStorage` as structured JSON
- **Settings**: Stored in `localStorage`
- **No permanent frame storage**: Video frames are not stored in presets

---

## Development & Debugging

The `.debug` file sets the local port **8088**. Open the debug UI in a browser at:
```
http://localhost:8088
```

### Debug Functions
The extension exposes a global `AZP` object for debugging:
```javascript
window.AZP = {
    captureFrame: captureFrame,
    applyTransform: applyTransform,
    undo: undo,
    savePresets: savePresets,
    loadPresets: loadPresets,
    state: state
};
```

---

## Core Requirements Met

1. ✅ **Transform effect only**
2. ✅ **Accurate Position conversion**
3. ✅ **Accurate Scale/Zoom calculation**
4. ✅ **Correct clip-local keyframe timing**
5. ✅ **First keyframe at the current playhead**
6. ✅ **Second keyframe after Transition Duration**
7. ✅ **ReFrame from the exact current frame**
8. ✅ **Interactive movable/resizable/rotatable rectangle**
9. ✅ **Configurable maximum zoom**
10. ✅ **Grid and snapping**
11. ✅ **RECENTS**
12. ✅ **FAVORITES**
13. ✅ **Persistent preset storage**
14. ✅ **Modern Premiere-style UI**
15. ✅ **Premiere Pro 2020 compatibility**
16. ✅ **CEP 9 / CSXS.9 compatibility**
17. ✅ **Complete source files**
18. ✅ **English-only UI and source text**

---

## License

This project is open source for free use and development. The file `lib/CSInterface.js` is owned by Adobe and licensed under Adobe's terms (see the file header).
