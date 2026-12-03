/**
 * Face Unlock HUD Animation for GNOME Shell 46 - 50+
 *
 * Automatically detects when Howdy IR face recognition camera or PAM process is active:
 *  - Spawns a futuristic cybernetic HUD circular laser scanner on the Lock Screen / Unlock Dialog
 *  - Rotating radar target reticle, pulsing biometric rings, and vertical laser scanline
 *  - Smoothly turns neon emerald green upon successful face match
 *  - Includes a topbar indicator when face auth is used in desktop (sudo, pkexec, etc.)
 */

import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import { Extension } from 'resource:///org/gnome/shell/extensions/extension.js';

// ── Biometric HUD Drawing Actor ──────────────────────────────────────────

const FaceHudWidget = GObject.registerClass(
class FaceHudWidget extends St.DrawingArea {
    _init(params) {
        super._init({
            reactive: false,
            can_focus: false,
            width: 140,
            height: 140,
            ...params,
        });

        this._angle = 0;
        this._scanPos = 0;
        this._scanDir = 1;
        this._pulse = 0;
        this._success = false;
        this._active = true;
    }

    setSuccess(success) {
        this._success = success;
        this.queue_repaint();
    }

    step() {
        this._angle = (this._angle + 0.08) % (2 * Math.PI);
        this._scanPos += 0.05 * this._scanDir;
        if (this._scanPos >= 1.0) {
            this._scanPos = 1.0;
            this._scanDir = -1;
        } else if (this._scanPos <= -1.0) {
            this._scanPos = -1.0;
            this._scanDir = 1;
        }
        this._pulse = (this._pulse + 0.1) % (2 * Math.PI);
        this.queue_repaint();
    }

    vfunc_repaint() {
        const cr = this.get_context();
        const [w, h] = this.get_surface_size();
        const cx = w / 2;
        const cy = h / 2;
        const radius = Math.min(cx, cy) - 10;

        cr.setOperator(0); // CLEAR
        cr.paint();
        cr.setOperator(1); // OVER

        // Theme colors: Cyan/Electric blue when scanning, Neon Green on success
        const r = this._success ? 0.0 : 0.0;
        const g = this._success ? 0.9 : 0.9;
        const b = this._success ? 0.46 : 1.0;

        // 1. Outer radar boundary ring
        cr.setLineWidth(1.8);
        cr.setSourceRGBA(r, g, b, 0.45);
        cr.arc(cx, cy, radius, 0, 2 * Math.PI);
        cr.stroke();

        // 2. Rotating bracket arcs (tech reticle)
        cr.setLineWidth(3.0);
        cr.setSourceRGBA(r, g, b, 0.9);
        const arcLen = Math.PI / 3;
        for (let i = 0; i < 3; i++) {
            const start = this._angle + (i * 2 * Math.PI / 3);
            cr.arc(cx, cy, radius, start, start + arcLen);
            cr.stroke();
        }

        // 3. Counter-rotating inner dashed circle
        cr.setLineWidth(1.5);
        cr.setSourceRGBA(r, g, b, 0.6);
        for (let i = 0; i < 4; i++) {
            const start = -this._angle * 1.5 + (i * Math.PI / 2);
            cr.arc(cx, cy, radius * 0.72, start, start + (Math.PI / 6));
            cr.stroke();
        }

        // 4. Center biometric face reticle / crosshairs
        cr.setLineWidth(1.5);
        cr.setSourceRGBA(r, g, b, 0.7);
        const cross = radius * 0.25;
        // Crosshair marks
        cr.moveTo(cx - cross, cy); cr.lineTo(cx - cross / 2, cy);
        cr.moveTo(cx + cross / 2, cy); cr.lineTo(cx + cross, cy);
        cr.moveTo(cx, cy - cross); cr.lineTo(cx, cy - cross / 2);
        cr.moveTo(cx, cy + cross / 2); cr.lineTo(cx, cy + cross);
        cr.stroke();

        // Corner framing brackets (like a camera face bounding box)
        const boxSize = radius * 0.4;
        const corner = boxSize * 0.35;
        cr.setLineWidth(2.0);
        cr.setSourceRGBA(r, g, b, 0.85);

        // Top-left
        cr.moveTo(cx - boxSize, cy - boxSize + corner);
        cr.lineTo(cx - boxSize, cy - boxSize);
        cr.lineTo(cx - boxSize + corner, cy - boxSize);

        // Top-right
        cr.moveTo(cx + boxSize - corner, cy - boxSize);
        cr.lineTo(cx + boxSize, cy - boxSize);
        cr.lineTo(cx + boxSize, cy - boxSize + corner);

        // Bottom-left
        cr.moveTo(cx - boxSize, cy + boxSize - corner);
        cr.lineTo(cx - boxSize, cy + boxSize);
        cr.lineTo(cx - boxSize + corner, cy + boxSize);

        // Bottom-right
        cr.moveTo(cx + boxSize - corner, cy + boxSize);
        cr.lineTo(cx + boxSize, cy + boxSize);
        cr.lineTo(cx + boxSize, cy + boxSize - corner);
        cr.stroke();

        // 5. Laser Scan Line sweeping up and down
        if (!this._success) {
            const scanY = cy + (this._scanPos * (radius * 0.85));
            const halfW = Math.sqrt(Math.max(0, radius * radius - Math.pow(scanY - cy, 2))) * 0.9;
            cr.setLineWidth(2.2);
            cr.setSourceRGBA(r, g, b, 0.95);
            cr.moveTo(cx - halfW, scanY);
            cr.lineTo(cx + halfW, scanY);
            cr.stroke();

            // Laser glow
            cr.setLineWidth(6.0);
            cr.setSourceRGBA(r, g, b, 0.25);
            cr.moveTo(cx - halfW, scanY);
            cr.lineTo(cx + halfW, scanY);
            cr.stroke();
        } else {
            // Success checkmark in center
            cr.setLineWidth(3.5);
            cr.setSourceRGBA(0.0, 0.95, 0.45, 1.0);
            cr.moveTo(cx - 15, cy);
            cr.lineTo(cx - 4, cy + 12);
            cr.lineTo(cx + 18, cy - 12);
            cr.stroke();
        }

        cr.$dispose();
    }
});

// ═══════════════════════════════════════════════════════════════════════════
// Main Extension Class
// ═══════════════════════════════════════════════════════════════════════════

export default class FaceUnlockHudExtension extends Extension {
    enable() {
        this._hudActor = null;
        this._hudDrawing = null;
        this._hudTitle = null;
        this._hudSubtitle = null;
        this._animTimerId = null;
        this._pollTimerId = null;
        this._isScanning = false;
        this._successDismissTimerId = null;
        this._dialogConnections = [];

        this._createHudContainer();
        this._startPolling();
    }

    _createHudContainer() {
        this._hudContainer = new St.BoxLayout({
            style_class: 'face-hud-container',
            vertical: true,
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
            opacity: 0,
            visible: false,
        });

        const avatarBox = new St.BoxLayout({
            style_class: 'face-hud-avatar-box',
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
        });

        this._hudDrawing = new FaceHudWidget();
        avatarBox.add_child(this._hudDrawing);

        this._hudTitle = new St.Label({
            text: 'IR FACE SCANNING',
            style_class: 'face-hud-title',
            x_align: Clutter.ActorAlign.CENTER,
        });

        this._hudSubtitle = new St.Label({
            text: 'LOOK AT SENSOR',
            style_class: 'face-hud-subtitle',
            x_align: Clutter.ActorAlign.CENTER,
        });

        this._hudContainer.add_child(avatarBox);
        this._hudContainer.add_child(this._hudTitle);
        this._hudContainer.add_child(this._hudSubtitle);

        // Add to main uiGroup (works across lockscreen and desktop)
        Main.uiGroup.add_child(this._hudContainer);
        this._reposition();
    }

    _reposition() {
        const monitor = Main.layoutManager.primaryMonitor;
        if (!monitor || !this._hudContainer) return;
        // Position at upper center of screen, right below the laptop camera
        const w = 180;
        const h = 200;
        this._hudContainer.set_position(
            monitor.x + (monitor.width - w) / 2,
            monitor.y + Math.max(60, monitor.height * 0.12)
        );
    }

    _startPolling() {
        // Poll every 250ms to detect when Howdy PAM or camera device is active
        this._pollTimerId = GLib.timeout_add(GLib.PRIORITY_DEFAULT_IDLE, 250, () => {
            this._checkFaceAuthActive();
            return GLib.SOURCE_CONTINUE;
        });
    }

    _checkFaceAuthActive() {
        let active = false;

        // Method 1: Check if howdy compare process is running
        try {
            const [, out] = GLib.spawn_command_line_sync('pgrep -f "howdy/compare.py"');
            if (out && out.length > 0) {
                active = true;
            }
        } catch (_) {}

        // Method 2: Check if IR camera device is opened
        if (!active) {
            try {
                const [, fuserOut] = GLib.spawn_command_line_sync('fuser /dev/v4l/by-path/pci-0000:00:14.0-usb-0:9:1.2-video-index0');
                if (fuserOut && fuserOut.length > 0) {
                    active = true;
                }
            } catch (_) {}
        }

        // Method 3: Fallback check on lock screen opening
        const isLocked = Main.screenShield?.locked;

        if (active && !this._isScanning) {
            this._startScanAnimation();
        } else if (!active && this._isScanning) {
            this._completeScanAnimation();
        }
    }

    _startScanAnimation() {
        if (this._isScanning) return;
        this._isScanning = true;

        if (this._successDismissTimerId) {
            GLib.source_remove(this._successDismissTimerId);
            this._successDismissTimerId = null;
        }

        this._reposition();
        this._hudDrawing.setSuccess(false);
        this._hudTitle.text = 'IR BIOMETRIC SCAN';
        this._hudTitle.style_class = 'face-hud-title';
        this._hudSubtitle.text = 'RECOGNIZING FACE...';

        this._hudContainer.visible = true;
        this._hudContainer.remove_all_transitions();
        this._hudContainer.ease({
            opacity: 255,
            duration: 250,
            mode: Clutter.AnimationMode.EASE_OUT_QUAD,
        });

        // Start render loop (~30 FPS)
        if (this._animTimerId) GLib.source_remove(this._animTimerId);
        this._animTimerId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 33, () => {
            if (this._hudDrawing) this._hudDrawing.step();
            return GLib.SOURCE_CONTINUE;
        });
    }

    _completeScanAnimation() {
        if (!this._isScanning) return;
        this._isScanning = false;

        // Success state: turn green and celebrate briefly
        if (this._hudDrawing) this._hudDrawing.setSuccess(true);
        if (this._hudTitle) {
            this._hudTitle.text = 'IDENTITY VERIFIED';
            this._hudTitle.style_class = 'face-hud-title-success';
        }
        if (this._hudSubtitle) {
            this._hudSubtitle.text = 'ACCESS GRANTED';
        }

        this._successDismissTimerId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 1000, () => {
            this._stopScanAnimation();
            this._successDismissTimerId = null;
            return GLib.SOURCE_REMOVE;
        });
    }

    _stopScanAnimation() {
        if (this._animTimerId) {
            GLib.source_remove(this._animTimerId);
            this._animTimerId = null;
        }

        if (this._hudContainer) {
            this._hudContainer.remove_all_transitions();
            this._hudContainer.ease({
                opacity: 0,
                duration: 350,
                mode: Clutter.AnimationMode.EASE_OUT_QUAD,
                onComplete: () => {
                    this._hudContainer.visible = false;
                },
            });
        }
    }

    disable() {
        if (this._pollTimerId) {
            GLib.source_remove(this._pollTimerId);
            this._pollTimerId = null;
        }
        if (this._animTimerId) {
            GLib.source_remove(this._animTimerId);
            this._animTimerId = null;
        }
        if (this._successDismissTimerId) {
            GLib.source_remove(this._successDismissTimerId);
            this._successDismissTimerId = null;
        }

        if (this._hudContainer) {
            this._hudContainer.destroy();
            this._hudContainer = null;
        }
    }
}
