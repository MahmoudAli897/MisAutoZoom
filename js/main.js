/* Auto Zoom Pro - main.js
 * Complete implementation of the Auto Zoom Pro extension for Premiere Pro
 * 
 * Features:
 * - Canvas with video frame preview
 * - Interactive rectangle (draw, move, resize, rotate, flip)
 * - Zoom percentage calculation
 * - Grid with snap-to-grid functionality
 * - Preset management (RECENTS and FAVORITES)
 * - Settings panel
 * - Integration with Premiere Pro via CSInterface
 */

(function () {
    "use strict";

    // ==================== INITIALIZATION ====================

    var cs = new CSInterface();
    var THEME_CHANGED = "com.adobe.csxs.events.ThemeColorChanged";
    var THEME_PPRO = "com.adobe.csxs.events.ApplicationThemeChanged";

    // DOM Elements
    var canvas = document.getElementById("canvas");
    var ctx = canvas.getContext("2d");
    var hint = document.getElementById("canvas-hint");
    var zoomLabel = document.getElementById("zoom-label");
    var btnReframe = document.getElementById("btn-reframe");
    var btnUndo = document.getElementById("btn-undo");
    var btnClear = document.getElementById("btn-clear");
    var btnApply = document.getElementById("btn-apply");
    var btnSettings = document.getElementById("btn-settings");
    var transitionDuration = document.getElementById("transition-duration");
    var tabRecents = document.getElementById("tab-recents");
    var tabFavorites = document.getElementById("tab-favorites");
    var presetsList = document.getElementById("presets-list");
    var settingsPanel = document.getElementById("settings-panel");
    var btnCloseSettings = document.getElementById("btn-close-settings");
    var btnSaveSettings = document.getElementById("btn-save-settings");
    var btnCancelSettings = document.getElementById("btn-cancel-settings");
    var statusEl = document.getElementById("status");
    var diagReport = document.getElementById("diag-report");

    // Settings Elements
    var maxZoomInput = document.getElementById("max-zoom");
    var minZoomInput = document.getElementById("min-zoom");
    var snapToGridInput = document.getElementById("snap-to-grid");
    var snapStepInput = document.getElementById("snap-step");
    var showGridInput = document.getElementById("show-grid");
    var showZoomValueInput = document.getElementById("show-zoom-value");
    var showRectangleHandlesInput = document.getElementById("show-rectangle-handles");
    var interpolationInput = document.getElementById("interpolation");
    var settingsDurationInput = document.getElementById("settings-duration");

    // ==================== STATE ====================

    var state = {
        bgImage: null,            // HTMLImageElement of captured frame
        rect: null,               // {x, y, w, h, rot, flipH, flipV}
        drawMode: false,          // Currently drawing a new rect
        dragMode: null,           // 'move' | 'resize' | 'rotate' | null
        dragHandle: null,         // 0..3 corner index or 'rot'
        dragStart: null,          // {mx, my, rect snapshot, oppositeWorld}
        showGrid: true,
        showZoomValue: true,
        showRectangleHandles: true,
        snapToGrid: true,
        snapStep: 10,
        maxZoom: 600,
        minZoom: 100,
        interpolation: 'bezier',
        transitionDuration: 0.8,
        themeColor: "#2b2b2b",
        presets: {
            recents: [],
            favorites: []
        },
        history: [],              // For undo functionality
        currentPreset: null
    };

    // Constants
    var HANDLE_SIZE = 8;
    var ROT_HANDLE_DIST = 22;
    var MAX_RECENTS = 20;

    // ==================== THEME ====================

    function applyTheme() {
        try {
            var info = cs.getHostEnvironment();
            if (info && info.appSkinInfo) {
                var c = info.appSkinInfo.panelBackgroundColor;
                if (c && c.color) {
                    var rgb = c.color;
                    var hex = "#" + toHex(rgb.red) + toHex(rgb.green) + toHex(rgb.blue);
                    document.documentElement.style.setProperty("--bg", hex);
                    state.themeColor = hex;
                }
            }
        } catch (e) { /* default dark theme */ }
    }

    function toHex(n) {
        var s = Math.max(0, Math.min(255, Math.round(n))).toString(16);
        return s.length === 1 ? "0" + s : s;
    }

    cs.addEventListener(THEME_CHANGED, applyTheme);
    cs.addEventListener(THEME_PPRO, applyTheme);
    applyTheme();

    // ==================== GEOMETRY HELPERS ====================

    function getMouse(e) {
        var r = canvas.getBoundingClientRect();
        var scaleX = canvas.width / r.width;
        var scaleY = canvas.height / r.height;
        return {
            mx: (e.clientX - r.left) * scaleX,
            my: (e.clientY - r.top) * scaleY
        };
    }

    function rectCenter(r) {
        return { cx: r.x + r.w / 2, cy: r.y + r.h / 2 };
    }

    function rotatePoint(px, py, cx, cy, ang) {
        var s = Math.sin(ang), c = Math.cos(ang);
        var dx = px - cx, dy = py - cy;
        return { x: cx + dx * c - dy * s, y: cy + dx * s + dy * c };
    }

    function localToWorld(localPt, r) {
        return rotatePoint(r.x + localPt.x, r.y + localPt.y, r.x + r.w / 2, r.y + r.h / 2, r.rot);
    }

    function worldToLocal(worldPt, r) {
        var ctr = rectCenter(r);
        var p = rotatePoint(worldPt.x, worldPt.y, ctr.cx, ctr.cy, -r.rot);
        return { x: p.x - r.x, y: p.y - r.y };
    }

    function corners(r) {
        return [
            localToWorld({ x: 0, y: 0 }, r),
            localToWorld({ x: r.w, y: 0 }, r),
            localToWorld({ x: r.w, y: r.h }, r),
            localToWorld({ x: 0, y: r.h }, r)
        ];
    }

    function pointInRect(worldPt, r) {
        var lp = worldToLocal(worldPt, r);
        return lp.x >= 0 && lp.x <= r.w && lp.y >= 0 && lp.y <= r.h;
    }

    function dist(a, b) {
        return Math.hypot(a.x - b.x, a.y - b.y);
    }

    function snapToGrid(value, step) {
        return Math.round(value / step) * step;
    }

    // ==================== ZOOM CALCULATION ====================

    function computeZoom() {
        if (!state.rect) return 100;
        
        var rect = state.rect;
        var rectArea = Math.abs(rect.w * rect.h);
        var canvasArea = canvas.width * canvas.height;
        
        if (rectArea <= 0) return 100;
        
        var ratio = rectArea / canvasArea;
        var maxZoom = state.maxZoom;
        var minZoom = state.minZoom;
        
        // Map ratio 1 -> 100%, ratio ->0 -> maxZoom
        var zoom = 100 + (maxZoom - 100) * (1 - Math.min(1, ratio));
        
        // Clamp to min/max
        zoom = Math.max(minZoom, Math.min(maxZoom, zoom));
        
        return Math.round(zoom);
    }

    function clamp(v, lo, hi) {
        return Math.max(lo, Math.min(hi, v));
    }

    // ==================== DRAWING ====================

    function draw() {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        
        // Background image or placeholder
        if (state.bgImage) {
            drawImageCover(state.bgImage, 0, 0, canvas.width, canvas.height);
        } else {
            ctx.fillStyle = "#151515";
            ctx.fillRect(0, 0, canvas.width, canvas.height);
        }
        
        // Grid
        if (state.showGrid) {
            drawGrid();
        }
        
        // Rectangle
        if (state.rect) {
            drawRect(state.rect);
        }
    }

    function drawImageCover(img, dx, dy, dw, dh) {
        var ir = img.width / img.height;
        var cr = dw / dh;
        var sw, sh, sx, sy;
        
        if (ir > cr) {
            sh = img.height;
            sw = sh * cr;
            sx = (img.width - sw) / 2;
            sy = 0;
        } else {
            sw = img.width;
            sh = sw / cr;
            sx = 0;
            sy = (img.height - sh) / 2;
        }
        ctx.drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh);
    }

    function drawGrid() {
        ctx.save();
        ctx.strokeStyle = "rgba(255,255,255,0.18)";
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 4]);
        
        // Four-section grid (center lines only)
        ctx.beginPath();
        ctx.moveTo(canvas.width / 2, 0);
        ctx.lineTo(canvas.width / 2, canvas.height);
        ctx.stroke();
        
        ctx.beginPath();
        ctx.moveTo(0, canvas.height / 2);
        ctx.lineTo(canvas.width, canvas.height / 2);
        ctx.stroke();
        
        ctx.restore();
    }

    function drawRect(r) {
        var ctr = rectCenter(r);
        ctx.save();
        ctx.translate(ctr.cx, ctr.cy);
        ctx.rotate(r.rot);
        
        // Apply flip transforms
        if (r.flipH) ctx.scale(-1, 1);
        if (r.flipV) ctx.scale(1, -1);
        
        ctx.translate(-r.w / 2, -r.h / 2);

        // Fill
        ctx.fillStyle = "rgba(43,140,255,0.18)";
        ctx.fillRect(0, 0, r.w, r.h);

        // Border
        ctx.strokeStyle = "#2b8cff";
        ctx.lineWidth = 1.5;
        ctx.strokeRect(0, 0, r.w, r.h);

        // Center crosshair
        if (state.showRectangleHandles) {
            ctx.setLineDash([3, 3]);
            ctx.strokeStyle = "rgba(255,255,255,0.5)";
            ctx.beginPath();
            ctx.moveTo(r.w / 2, 0);
            ctx.lineTo(r.w / 2, r.h);
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(0, r.h / 2);
            ctx.lineTo(r.w, r.h / 2);
            ctx.stroke();
            ctx.setLineDash([]);
        }

        // Handles (corners)
        if (state.showRectangleHandles) {
            ctx.fillStyle = "#fff";
            ctx.strokeStyle = "#2b8cff";
            var hs = HANDLE_SIZE / 2;
            drawHandle(0, 0, hs);
            drawHandle(r.w, 0, hs);
            drawHandle(r.w, r.h, hs);
            drawHandle(0, r.h, hs);

            // Rotate handle
            ctx.beginPath();
            ctx.moveTo(r.w / 2, 0);
            ctx.lineTo(r.w / 2, -ROT_HANDLE_DIST);
            ctx.stroke();
            ctx.beginPath();
            ctx.arc(r.w / 2, -ROT_HANDLE_DIST, 4, 0, Math.PI * 2);
            ctx.fillStyle = "#2b8cff";
            ctx.fill();
        }

        ctx.restore();
    }

    function drawHandle(x, y, hs) {
        ctx.fillRect(x - hs, y - hs, hs * 2, hs * 2);
        ctx.strokeRect(x - hs, y - hs, hs * 2, hs * 2);
    }

    function roundRect(c, x, y, w, h, rad) {
        c.beginPath();
        c.moveTo(x + rad, y);
        c.arcTo(x + w, y, x + w, y + h, rad);
        c.arcTo(x + w, y + h, x, y + h, rad);
        c.arcTo(x, y + h, x, y, rad);
        c.arcTo(x, y, x + w, y, rad);
        c.closePath();
    }

    // ==================== READOUT ====================

    function updateReadout() {
        var zoom = computeZoom();
        
        if (state.showZoomValue && state.rect) {
            zoomLabel.textContent = zoom + "%";
            zoomLabel.classList.add("visible");
        } else {
            zoomLabel.classList.remove("visible");
        }
        
        btnApply.disabled = !state.rect;
    }

    // ==================== HANDLE DETECTION ====================

    function handleAt(worldPt, r) {
        var cs2 = corners(r);
        for (var i = 0; i < 4; i++) {
            if (dist(worldPt, cs2[i]) <= HANDLE_SIZE + 2) return i;
        }
        
        // Rotate handle
        var ctr = rectCenter(r);
        var normal = localToWorld({ x: r.w / 2, y: -ROT_HANDLE_DIST }, r);
        if (dist(worldPt, normal) <= HANDLE_SIZE + 4) return "rot";
        
        return null;
    }

    // ==================== MOUSE INTERACTION ====================

    function onDown(e) {
        var p = getMouse(e);
        
        if (state.rect) {
            var h = handleAt(p, state.rect);
            
            if (h === "rot") {
                state.dragMode = "rotate";
                state.dragStart = { mx: p.mx, my: p.my, rect: cloneRect(state.rect) };
                return;
            } else if (typeof h === "number") {
                // Resize
                var cs2 = corners(state.rect);
                var opposite = cs2[(h + 2) % 4];
                state.dragMode = "resize";
                state.dragHandle = h;
                state.dragStart = { mx: p.mx, my: p.my, rect: cloneRect(state.rect), oppositeWorld: opposite };
                return;
            } else if (pointInRect(p, state.rect)) {
                state.dragMode = "move";
                state.dragStart = { mx: p.mx, my: p.my, rect: cloneRect(state.rect) };
                return;
            }
        }
        
        // Start drawing a new rect
        state.drawMode = true;
        state.rect = { x: p.mx, y: p.my, w: 0, h: 0, rot: 0, flipH: false, flipV: false };
        state.dragStart = { mx: p.mx, my: p.my };
        hint.classList.add("hidden");
        
        // Save to history for undo
        saveToHistory();
    }

    function onMove(e) {
        var p = getMouse(e);
        
        if (state.drawMode) {
            var s = state.dragStart;
            var x = Math.min(s.mx, p.mx);
            var y = Math.min(s.my, p.my);
            var w = Math.abs(p.mx - s.mx);
            var h = Math.abs(p.my - s.my);
            
            // Apply snap to grid if enabled
            if (state.snapToGrid) {
                x = snapToGrid(x, state.snapStep);
                y = snapToGrid(y, state.snapStep);
                w = snapToGrid(w, state.snapStep);
                h = snapToGrid(h, state.snapStep);
            }
            
            state.rect = { x: x, y: y, w: w, h: h, rot: 0, flipH: false, flipV: false };
            draw();
            updateReadout();
            return;
        }
        
        if (!state.dragMode) return;
        
        var d = state.dragStart;
        var dx = p.mx - d.mx;
        var dy = p.my - d.my;

        if (state.dragMode === "move") {
            var newX = d.rect.x + dx;
            var newY = d.rect.y + dy;
            
            if (state.snapToGrid) {
                newX = snapToGrid(newX, state.snapStep);
                newY = snapToGrid(newY, state.snapStep);
            }
            
            state.rect.x = newX;
            state.rect.y = newY;
        } else if (state.dragMode === "rotate") {
            var ctr = rectCenter(d.rect);
            var ang0 = Math.atan2(d.my - ctr.cy, d.mx - ctr.cx);
            var ang1 = Math.atan2(p.my - ctr.cy, p.mx - ctr.cx);
            state.rect.rot = d.rect.rot + (ang1 - ang0);
        } else if (state.dragMode === "resize") {
            var opp = d.oppositeWorld;
            var ang = d.rect.rot;
            var ux = { x: Math.cos(ang), y: Math.sin(ang) };
            var uy = { x: -Math.sin(ang), y: Math.cos(ang) };
            
            var vx = p.mx - opp.x;
            var vy = p.my - opp.y;
            
            var a = vx * ux.x + vy * ux.y;
            var b = vx * uy.x + vy * uy.y;
            
            var nw = Math.abs(a);
            var nh = Math.abs(b);
            
            var signA = a >= 0 ? 1 : -1;
            var signB = b >= 0 ? 1 : -1;
            
            var ox = opp.x - signA * nw * ux.x - signB * nh * uy.x;
            var oy = opp.y - signA * nw * ux.y - signB * nh * uy.y;
            
            // Apply minimum size
            nw = Math.max(10, nw);
            nh = Math.max(10, nh);
            
            // Apply snap to grid
            if (state.snapToGrid) {
                ox = snapToGrid(ox, state.snapStep);
                oy = snapToGrid(oy, state.snapStep);
                nw = snapToGrid(nw, state.snapStep);
                nh = snapToGrid(nh, state.snapStep);
            }
            
            state.rect = { x: ox, y: oy, w: nw, h: nh, rot: ang, flipH: d.rect.flipH, flipV: d.rect.flipV };
        }
        
        draw();
        updateReadout();
    }

    function onUp(e) {
        if (state.drawMode) {
            state.drawMode = false;
            if (state.rect && (state.rect.w < 8 || state.rect.h < 8)) {
                state.rect = null;
            }
        }
        
        state.dragMode = null;
        state.dragHandle = null;
        state.dragStart = null;
        
        draw();
        updateReadout();
        
        // Save to history after modification
        if (state.rect) {
            saveToHistory();
        }
    }

    function onWheel(e) {
        if (!state.rect) return;
        
        var p = getMouse(e);
        if (!pointInRect(p, state.rect)) return;
        
        e.preventDefault();
        
        var factor = e.deltaY < 0 ? 1.06 : 0.94;
        var r = state.rect;
        var ctr = rectCenter(r);
        
        var nw = clamp(r.w * factor, 10, canvas.width);
        var nh = clamp(r.h * factor, 10, canvas.height);
        
        // Keep center fixed
        r.x = ctr.cx - nw / 2 * Math.cos(r.rot) + nh / 2 * Math.sin(r.rot);
        r.y = ctr.cy - nw / 2 * Math.sin(r.rot) - nh / 2 * Math.cos(r.rot);
        r.w = nw;
        r.h = nh;
        
        // Apply snap to grid
        if (state.snapToGrid) {
            r.x = snapToGrid(r.x, state.snapStep);
            r.y = snapToGrid(r.y, state.snapStep);
            r.w = snapToGrid(r.w, state.snapStep);
            r.h = snapToGrid(r.h, state.snapStep);
        }
        
        draw();
        updateReadout();
        
        saveToHistory();
    }

    function cloneRect(r) {
        return {
            x: r.x, y: r.y, w: r.w, h: r.h, 
            rot: r.rot, flipH: r.flipH, flipV: r.flipV
        };
    }

    // ==================== KEYBOARD SHORTCUTS ====================

    function onKeyDown(e) {
        // Delete key to clear rectangle
        if (e.key === 'Delete' || e.key === 'Backspace') {
            if (state.rect) {
                state.rect = null;
                draw();
                updateReadout();
            }
        }
        
        // Escape to cancel drawing
        if (e.key === 'Escape') {
            if (state.drawMode) {
                state.drawMode = false;
                state.rect = null;
                draw();
                updateReadout();
            }
        }
        
        // Arrow keys for nudging rectangle
        if (state.rect && !state.drawMode && !state.dragMode) {
            var nudgeAmount = state.snapToGrid ? state.snapStep : 1;
            
            if (e.key === 'ArrowLeft') {
                state.rect.x -= nudgeAmount;
                draw();
                updateReadout();
                saveToHistory();
            } else if (e.key === 'ArrowRight') {
                state.rect.x += nudgeAmount;
                draw();
                updateReadout();
                saveToHistory();
            } else if (e.key === 'ArrowUp') {
                state.rect.y -= nudgeAmount;
                draw();
                updateReadout();
                saveToHistory();
            } else if (e.key === 'ArrowDown') {
                state.rect.y += nudgeAmount;
                draw();
                updateReadout();
                saveToHistory();
            }
        }
    }

    // ==================== HISTORY / UNDO ====================

    function saveToHistory() {
        if (!state.rect) return;
        
        // Clone the current state
        var currentState = {
            rect: cloneRect(state.rect),
            bgImage: state.bgImage ? state.bgImage.src : null
        };
        
        // Add to history (limit to 50 states)
        state.history.push(currentState);
        if (state.history.length > 50) {
            state.history.shift();
        }
    }

    function undo() {
        if (state.history.length === 0) return;
        
        // Remove current state
        state.history.pop();
        
        if (state.history.length === 0) {
            state.rect = null;
            state.bgImage = null;
        } else {
            var previousState = state.history[state.history.length - 1];
            state.rect = previousState.rect ? cloneRect(previousState.rect) : null;
            
            // Reload background image if it exists
            if (previousState.bgImage) {
                var img = new Image();
                img.onload = function() {
                    state.bgImage = img;
                    draw();
                };
                img.src = previousState.bgImage;
            } else {
                state.bgImage = null;
            }
        }
        
        draw();
        updateReadout();
    }

    // ==================== FLIP FUNCTIONS ====================

    function flipHorizontal() {
        if (!state.rect) return;
        
        state.rect.flipH = !state.rect.flipH;
        draw();
        updateReadout();
        saveToHistory();
    }

    function flipVertical() {
        if (!state.rect) return;
        
        state.rect.flipV = !state.rect.flipV;
        draw();
        updateReadout();
        saveToHistory();
    }

    // ==================== PRESET MANAGEMENT ====================

    function loadPresets() {
        try {
            var stored = localStorage.getItem('autoZoomProPresets');
            if (stored) {
                var data = JSON.parse(stored);
                state.presets = {
                    recents: data.recents || [],
                    favorites: data.favorites || []
                };
            }
        } catch (e) {
            console.error('Failed to load presets:', e);
        }
    }

    function savePresets() {
        try {
            localStorage.setItem('autoZoomProPresets', JSON.stringify(state.presets));
        } catch (e) {
            console.error('Failed to save presets:', e);
        }
    }

    function createPresetFromCurrent() {
        if (!state.rect) return null;
        
        var zoom = computeZoom();
        var ctr = rectCenter(state.rect);
        
        // Get position description
        var position = getPositionDescription(ctr.cx / canvas.width, ctr.cy / canvas.height);
        
        return {
            name: position + ' Zoom',
            zoom: zoom,
            x: state.rect.x,
            y: state.rect.y,
            w: state.rect.w,
            h: state.rect.h,
            rot: state.rect.rot,
            flipH: state.rect.flipH || false,
            flipV: state.rect.flipV || false,
            transitionDuration: state.transitionDuration,
            interpolation: state.interpolation,
            createdAt: new Date().toISOString()
        };
    }

    function getPositionDescription(nx, ny) {
        // Determine position based on normalized coordinates
        if (nx < 0.33 && ny < 0.33) return 'Top Left';
        if (nx >= 0.33 && nx <= 0.67 && ny < 0.33) return 'Top Center';
        if (nx > 0.67 && ny < 0.33) return 'Top Right';
        
        if (nx < 0.33 && ny >= 0.33 && ny <= 0.67) return 'Center Left';
        if (nx >= 0.33 && nx <= 0.67 && ny >= 0.33 && ny <= 0.67) return 'Center';
        if (nx > 0.67 && ny >= 0.33 && ny <= 0.67) return 'Center Right';
        
        if (nx < 0.33 && ny > 0.67) return 'Bottom Left';
        if (nx >= 0.33 && nx <= 0.67 && ny > 0.67) return 'Bottom Center';
        if (nx > 0.67 && ny > 0.67) return 'Bottom Right';
        
        return 'Custom';
    }

    function addToRecents() {
        var preset = createPresetFromCurrent();
        if (!preset) return;
        
        // Check if this is a duplicate (same zoom and position)
        var isDuplicate = state.presets.recents.some(function(p) {
            return p.zoom === preset.zoom && 
                   Math.abs(p.x - preset.x) < 1 && 
                   Math.abs(p.y - preset.y) < 1;
        });
        
        if (isDuplicate) return;
        
        // Add to beginning of recents
        state.presets.recents.unshift(preset);
        
        // Limit to MAX_RECENTS
        if (state.presets.recents.length > MAX_RECENTS) {
            state.presets.recents.pop();
        }
        
        savePresets();
        renderPresets();
    }

    function addToFavorites(preset) {
        // Check if already in favorites
        var exists = state.presets.favorites.some(function(f) {
            return f.name === preset.name && f.zoom === preset.zoom;
        });
        
        if (!exists) {
            state.presets.favorites.push(preset);
            savePresets();
            renderPresets();
        }
    }

    function removeFromFavorites(presetName) {
        state.presets.favorites = state.presets.favorites.filter(function(f) {
            return f.name !== presetName;
        });
        savePresets();
        renderPresets();
    }

    function applyPreset(preset) {
        if (!state.bgImage) {
            setStatus('Please capture a frame first', 'error');
            return;
        }
        
        // Scale preset coordinates to current canvas size
        var oldWidth = preset.canvasWidth || canvas.width;
        var oldHeight = preset.canvasHeight || canvas.height;
        
        var scaleX = canvas.width / oldWidth;
        var scaleY = canvas.height / oldHeight;
        
        state.rect = {
            x: preset.x * scaleX,
            y: preset.y * scaleY,
            w: preset.w * scaleX,
            h: preset.h * scaleY,
            rot: preset.rot || 0,
            flipH: preset.flipH || false,
            flipV: preset.flipV || false
        };
        
        // Apply settings from preset
        state.transitionDuration = preset.transitionDuration || state.transitionDuration;
        state.interpolation = preset.interpolation || state.interpolation;
        
        // Update UI
        transitionDuration.value = state.transitionDuration;
        interpolationInput.value = state.interpolation;
        
        draw();
        updateReadout();
        
        setStatus('Applied preset: ' + preset.name, 'ok');
    }

    function renderPresets() {
        var activeTab = document.querySelector('.tab-btn.active') ? document.querySelector('.tab-btn.active').dataset.tab : 'recents';
        var presets = activeTab === 'recents' ? state.presets.recents : state.presets.favorites;
        
        presetsList.innerHTML = '';
        
        if (presets.length === 0) {
            var emptyMsg = document.createElement('div');
            emptyMsg.className = 'preset-empty';
            emptyMsg.textContent = activeTab === 'recents' ? 'No recent presets. Apply a zoom to add presets here.' : 'No favorite presets. Star a preset to add it to favorites.';
            presetsList.appendChild(emptyMsg);
            return;
        }
        
        presets.forEach(function(preset, index) {
            var item = document.createElement('div');
            item.className = 'preset-item';
            item.dataset.index = index;
            
            // Favorite star
            var star = document.createElement('span');
            star.className = 'preset-icon' + (activeTab === 'favorites' ? ' favorite' : '');
            star.innerHTML = '&#9733;';
            
            // Preset info
            var info = document.createElement('div');
            info.className = 'preset-info';
            
            var name = document.createElement('div');
            name.className = 'preset-name';
            name.textContent = preset.name;
            
            var details = document.createElement('div');
            details.className = 'preset-details';
            details.textContent = preset.zoom + '% - ' + getPositionDescription(
                (preset.x + preset.w / 2) / (preset.canvasWidth || canvas.width),
                (preset.y + preset.h / 2) / (preset.canvasHeight || canvas.height)
            );
            
            info.appendChild(name);
            info.appendChild(details);
            
            // Actions
            var actions = document.createElement('div');
            actions.className = 'preset-actions';
            
            var btnApply = document.createElement('button');
            btnApply.className = 'preset-btn apply';
            btnApply.textContent = 'Apply';
            btnApply.addEventListener('click', function(e) {
                e.stopPropagation();
                applyPreset(preset);
            });
            
            var btnFavorite = document.createElement('button');
            btnFavorite.className = 'preset-btn';
            btnFavorite.innerHTML = activeTab === 'favorites' ? '&#10005;' : '&#9733;';
            btnFavorite.addEventListener('click', function(e) {
                e.stopPropagation();
                if (activeTab === 'favorites') {
                    removeFromFavorites(preset.name);
                } else {
                    addToFavorites(preset);
                }
            });
            
            var btnDelete = document.createElement('button');
            btnDelete.className = 'preset-btn delete';
            btnDelete.innerHTML = '&#10005;';
            btnDelete.addEventListener('click', function(e) {
                e.stopPropagation();
                if (activeTab === 'recents') {
                    state.presets.recents.splice(index, 1);
                } else {
                    state.presets.favorites.splice(index, 1);
                }
                savePresets();
                renderPresets();
            });
            
            actions.appendChild(btnApply);
            
            if (activeTab === 'recents') {
                actions.appendChild(btnFavorite);
            }
            
            actions.appendChild(btnDelete);
            
            // Click to apply
            item.addEventListener('click', function() {
                applyPreset(preset);
            });
            
            item.appendChild(star);
            item.appendChild(info);
            item.appendChild(actions);
            
            presetsList.appendChild(item);
        });
    }

    // ==================== SETTINGS ====================

    function loadSettings() {
        try {
            var stored = localStorage.getItem('autoZoomProSettings');
            if (stored) {
                var data = JSON.parse(stored);
                state.maxZoom = data.maxZoom || 600;
                state.minZoom = data.minZoom || 100;
                state.snapToGrid = data.snapToGrid !== false;
                state.snapStep = data.snapStep || 10;
                state.showGrid = data.showGrid !== false;
                state.showZoomValue = data.showZoomValue !== false;
                state.showRectangleHandles = data.showRectangleHandles !== false;
                state.interpolation = data.interpolation || 'bezier';
                state.transitionDuration = data.transitionDuration || 0.8;
            }
        } catch (e) {
            console.error('Failed to load settings:', e);
        }
    }

    function saveSettings() {
        var settings = {
            maxZoom: state.maxZoom,
            minZoom: state.minZoom,
            snapToGrid: state.snapToGrid,
            snapStep: state.snapStep,
            showGrid: state.showGrid,
            showZoomValue: state.showZoomValue,
            showRectangleHandles: state.showRectangleHandles,
            interpolation: state.interpolation,
            transitionDuration: state.transitionDuration
        };
        
        try {
            localStorage.setItem('autoZoomProSettings', JSON.stringify(settings));
        } catch (e) {
            console.error('Failed to save settings:', e);
        }
    }

    function applySettingsFromUI() {
        state.maxZoom = parseInt(maxZoomInput.value, 10) || 600;
        state.minZoom = parseInt(minZoomInput.value, 10) || 100;
        state.snapToGrid = snapToGridInput.checked;
        state.snapStep = parseInt(snapStepInput.value, 10) || 10;
        state.showGrid = showGridInput.checked;
        state.showZoomValue = showZoomValueInput.checked;
        state.showRectangleHandles = showRectangleHandlesInput.checked;
        state.interpolation = interpolationInput.value;
        state.transitionDuration = parseFloat(settingsDurationInput.value) || 0.8;
        
        // Update main transition duration input
        transitionDuration.value = state.transitionDuration;
        
        // Redraw with new settings
        draw();
        updateReadout();
    }

    function showSettings() {
        // Load current settings into UI
        maxZoomInput.value = state.maxZoom;
        minZoomInput.value = state.minZoom;
        snapToGridInput.checked = state.snapToGrid;
        snapStepInput.value = state.snapStep;
        showGridInput.checked = state.showGrid;
        showZoomValueInput.checked = state.showZoomValue;
        showRectangleHandlesInput.checked = state.showRectangleHandles;
        interpolationInput.value = state.interpolation;
        settingsDurationInput.value = state.transitionDuration;
        
        settingsPanel.hidden = false;
        settingsPanel.style.display = 'flex';
    }

    function hideSettings() {
        settingsPanel.hidden = true;
        settingsPanel.style.display = 'none';
    }

    // ==================== REFRAME ====================

    function ZT_toFileUrl(osPath) {
        if (!osPath) return osPath;
        var p = osPath.replace(/\\/g, "/");
        if (p.charAt(0) === "/") {
            return "file://" + p;
        }
        if (/^[A-Za-z]:/.test(p)) {
            return "file:///" + p;
        }
        return "file:///" + p;
    }

    function captureFrame() {
        setStatus('Capturing frame...', '');
        
        cs.evalScript("ZT_captureCurrentFrame()", function (result) {
            if (!result || result === "EvalScript error.") {
                setStatus("Failed to export the frame. Make sure a clip exists on the Timeline.", "error");
                return;
            }
            
            var path = result.replace(/^"|"$/g, "");
            if (path.indexOf("ERROR") === 0) {
                setStatus(path, "error");
                return;
            }
            
            var img = new Image();
            img.onload = function () {
                state.bgImage = img;
                hint.classList.add("hidden");
                draw();
                setStatus("Frame captured", "ok");
                
                // Clear rectangle and history
                state.rect = null;
                state.history = [];
            };
            img.onerror = function () {
                setStatus("Failed to load the frame image: " + path, "error");
            };
            img.src = ZT_toFileUrl(path);
        });
    }

    // ==================== APPLY TRANSFORM ====================

    function applyTransform() {
        if (!state.rect) {
            setStatus('Please draw a rectangle first', 'error');
            return;
        }
        
        var r = state.rect;
        var ctr = rectCenter(r);
        var zoom = computeZoom();
        
        // Normalized center of the zoom rectangle in the frame (0..1)
        var nx = ctr.cx / canvas.width;
        var ny = ctr.cy / canvas.height;
        var nw = r.w / canvas.width;
        var nh = r.h / canvas.height;
        var rotDeg = r.rot * 180 / Math.PI;
        
        // Store canvas dimensions in preset
        var preset = createPresetFromCurrent();
        if (preset) {
            preset.canvasWidth = canvas.width;
            preset.canvasHeight = canvas.height;
        }
        
        // Create payload object
        var payload = {
            nx: nx,
            ny: ny,
            nw: nw,
            nh: nh,
            zoom: zoom,
            rot: rotDeg,
            duration: state.transitionDuration,
            easing: state.interpolation === 'bezier' ? 'easeInOut' : 'linear',
            motionBlur: false,
            createKeyframes: true,
            lockCenter: true,
            maxZoom: state.maxZoom
        };
        
        setStatus("Applying transform...", "");
        
        // Pass payload as JSON string to ExtendScript
        // Use eval-safe string format
        var payloadStr = JSON.stringify(payload);
        // Escape quotes and special characters for ExtendScript
        payloadStr = payloadStr.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
        cs.evalScript("ZT_applyTransform('" + payloadStr + "')", function (res) {
            if (!res || res === "EvalScript error." || res.indexOf("ERROR") === 0) {
                setStatus("Apply failed: " + (res || ""), "error");
            } else {
                setStatus("Transform effect applied", "ok");
                
                // Add to recents after successful apply
                addToRecents();
            }
        });
    }

    // ==================== STATUS ====================

    function setStatus(msg, kind) {
        statusEl.textContent = msg;
        statusEl.className = "status" + (kind ? " " + kind : "");
    }

    // ==================== CANVAS RESIZE ====================

    function fitCanvas() {
        var wrap = document.getElementById("canvas-wrap");
        var w = wrap.clientWidth - 2;
        var h = Math.round(w * 9 / 16);
        if (h > 260) h = 260;
        if (h < 200) h = 200;
        
        canvas.width = w;
        canvas.height = h;
        
        // Adjust rectangle if it exists
        if (state.rect) {
            // Scale rectangle to new canvas size
            var oldW = state.rect.canvasWidth || w;
            var oldH = state.rect.canvasHeight || h;
            
            if (oldW !== w || oldH !== h) {
                var scaleX = w / oldW;
                var scaleY = h / oldH;
                
                state.rect.x *= scaleX;
                state.rect.y *= scaleY;
                state.rect.w *= scaleX;
                state.rect.h *= scaleY;
                
                state.rect.canvasWidth = w;
                state.rect.canvasHeight = h;
            }
        }
        
        draw();
    }

    // ==================== EVENT LISTENERS ====================

    // Canvas mouse events
    canvas.addEventListener("mousedown", onDown);
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    canvas.addEventListener("wheel", onWheel, { passive: false });
    
    // Keyboard events
    window.addEventListener('keydown', onKeyDown);
    
    // Window resize
    window.addEventListener("resize", fitCanvas);
    
    // Button events
    btnReframe.addEventListener("click", captureFrame);
    btnUndo.addEventListener("click", undo);
    btnClear.addEventListener("click", function() {
        state.rect = null;
        draw();
        updateReadout();
    });
    btnApply.addEventListener("click", applyTransform);
    btnSettings.addEventListener("click", showSettings);
    
    // Settings panel events
    btnCloseSettings.addEventListener("click", hideSettings);
    btnCancelSettings.addEventListener("click", hideSettings);
    btnSaveSettings.addEventListener("click", function() {
        applySettingsFromUI();
        saveSettings();
        hideSettings();
    });

    // Also hide settings when clicking outside the modal
    document.addEventListener('click', function(e) {
        if (settingsPanel && !settingsPanel.contains(e.target) && 
            !btnSettings.contains(e.target) && 
            e.target.id !== 'btn-settings') {
            hideSettings();
        }
    });
    
    // Tab events
    tabRecents.addEventListener('click', function() {
        tabRecents.classList.add('active');
        tabFavorites.classList.remove('active');
        renderPresets();
    });
    
    tabFavorites.addEventListener('click', function() {
        tabFavorites.classList.add('active');
        tabRecents.classList.remove('active');
        renderPresets();
    });
    
    // Transition duration input
    transitionDuration.addEventListener('input', function() {
        state.transitionDuration = parseFloat(transitionDuration.value) || 0.8;
    });
    
    // Settings inputs
    maxZoomInput.addEventListener('input', function() {
        state.maxZoom = parseInt(maxZoomInput.value, 10) || 600;
        draw();
        updateReadout();
    });
    
    minZoomInput.addEventListener('input', function() {
        state.minZoom = parseInt(minZoomInput.value, 10) || 100;
        draw();
        updateReadout();
    });
    
    snapToGridInput.addEventListener('change', function() {
        state.snapToGrid = snapToGridInput.checked;
    });
    
    snapStepInput.addEventListener('input', function() {
        state.snapStep = parseInt(snapStepInput.value, 10) || 10;
    });
    
    showGridInput.addEventListener('change', function() {
        state.showGrid = showGridInput.checked;
        draw();
    });
    
    showZoomValueInput.addEventListener('change', function() {
        state.showZoomValue = showZoomValueInput.checked;
        updateReadout();
    });
    
    showRectangleHandlesInput.addEventListener('change', function() {
        state.showRectangleHandles = showRectangleHandlesInput.checked;
        draw();
    });
    
    interpolationInput.addEventListener('change', function() {
        state.interpolation = interpolationInput.value;
    });
    
    // ==================== DIAGNOSTICS ====================

    var btnDiagnose = document.createElement('button');
    btnDiagnose.id = 'btn-diagnose';
    btnDiagnose.className = 'btn btn-secondary';
    btnDiagnose.textContent = 'Diagnose';
    btnDiagnose.title = 'Run a diagnostic and show the report';
    
    // Insert diagnose button after clear button
    var controlsSection = document.querySelector('.control-buttons');
    if (controlsSection) {
        controlsSection.insertBefore(btnDiagnose, btnApply);
    }
    
    btnDiagnose.addEventListener("click", function () {
        setStatus("Running diagnostics...", "");
        cs.evalScript("ZT_diagnose()", function (report) {
            diagReport.textContent = report || "(no report)";
            diagReport.hidden = false;
            setStatus("Diagnostics complete. See report below.", "ok");
        });
    });

    // ==================== INITIALIZATION ====================

    function init() {
        // Load settings and presets
        loadSettings();
        loadPresets();
        
        // Apply settings to UI
        maxZoomInput.value = state.maxZoom;
        minZoomInput.value = state.minZoom;
        snapToGridInput.checked = state.snapToGrid;
        snapStepInput.value = state.snapStep;
        showGridInput.checked = state.showGrid;
        showZoomValueInput.checked = state.showZoomValue;
        showRectangleHandlesInput.checked = state.showRectangleHandles;
        interpolationInput.value = state.interpolation;
        transitionDuration.value = state.transitionDuration;
        settingsDurationInput.value = state.transitionDuration;
        
        // Ensure settings panel is hidden on startup
        hideSettings();
        
        // Fit canvas
        fitCanvas();
        
        // Initial draw
        draw();
        updateReadout();
        
        // Render presets
        renderPresets();
        
        setStatus('Ready', 'ok');
    }
    
    // Start the application
    init();
    
    // Make functions globally accessible for debugging
    window.AZP = {
        captureFrame: captureFrame,
        applyTransform: applyTransform,
        undo: undo,
        savePresets: savePresets,
        loadPresets: loadPresets,
        state: state
    };
    
})();
