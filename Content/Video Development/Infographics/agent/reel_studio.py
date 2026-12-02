#!/usr/bin/env python3
"""Reusable Studio Motion-Infographics Reels Engine for NepTrails.

Turns a declarative JSON storyboard + high-resolution Nepte/Nepti artwork +
real product UI screenshots + official transparent logos into a 1080x1920 30fps
social-media-ready MP4 Reel using free/open-source local tools (Pillow + FFmpeg
with HarfBuzz Devanagari shaping).

Voiceover-ready: pass --voice path.wav (Nepali or English) to mix voiceover
with automatic music ducking in Phase 2 without changing video code.
"""
import argparse
from datetime import datetime
import json
import math
import os
from pathlib import Path
import random
import re
import subprocess
import sys
import tempfile

from PIL import Image, ImageDraw, ImageFilter

from infographics_paths import (
    NEPAL_TIME,
    ROOT,
    digest,
    find_ffmpeg,
    local_path,
    save_json,
    verify_character_assets,
)
from reel_audio import synthesize_reel_audio


WIDTH = 1080
HEIGHT = 1920
FPS = 30

# NepTrails brand palette
FOREST_DARK = (14, 41, 33)
FOREST = (23, 61, 50)
FOREST_MID = (31, 84, 67)
GOLD = (244, 180, 26)
GOLD_SOFT = (255, 226, 138)
CREAM = (251, 249, 243)
WHITE = (255, 255, 255)


def clamp01(x):
    return 0.0 if x <= 0.0 else (1.0 if x >= 1.0 else x)


def ease_out_cubic(x):
    t = clamp01(x)
    return 1.0 - (1.0 - t) ** 3


def ease_in_out_cubic(x):
    t = clamp01(x)
    return 4.0 * t * t * t if t < 0.5 else 1.0 - ((-2.0 * t + 2.0) ** 3) / 2.0


def ease_out_back(x, overshoot=1.35):
    t = clamp01(x)
    c1 = overshoot
    c3 = c1 + 1.0
    return 1.0 + c3 * ((t - 1.0) ** 3) + c1 * ((t - 1.0) ** 2)


def ease_in_out_sine(x):
    t = clamp01(x)
    return -(math.cos(math.pi * t) - 1.0) / 2.0


def rgba(rgb, alpha=1.0):
    return (rgb[0], rgb[1], rgb[2], round(clamp01(alpha) * 255))


def parse_hex(code):
    if isinstance(code, (tuple, list)):
        return tuple(int(c) for c in code[:3])
    s = str(code).lstrip("#")
    return (int(s[0:2], 16), int(s[2:4], 16), int(s[4:6], 16))


def scale_alpha(img, alpha):
    if alpha >= 0.999:
        return img
    if alpha <= 0.001:
        return Image.new("RGBA", img.size, (0, 0, 0, 0))
    r, g, b, a = img.split()
    a = a.point(lambda v: round(v * alpha))
    return Image.merge("RGBA", (r, g, b, a))


def paste_clamped(canvas, sprite, x, y, alpha=1.0):
    if alpha <= 0.001:
        return
    if alpha < 0.999:
        sprite = scale_alpha(sprite, alpha)
    sw, sh = sprite.size
    ix, iy = round(x), round(y)
    sx0 = max(0, -ix)
    sy0 = max(0, -iy)
    dx0 = max(0, ix)
    dy0 = max(0, iy)
    cw = min(sw - sx0, canvas.width - dx0)
    ch = min(sh - sy0, canvas.height - dy0)
    if cw <= 0 or ch <= 0:
        return
    if sx0 == 0 and sy0 == 0 and cw == sw and ch == sh:
        canvas.alpha_composite(sprite, (dx0, dy0))
    else:
        canvas.alpha_composite(sprite.crop((sx0, sy0, sx0 + cw, sy0 + ch)), (dx0, dy0))


def find_font(script="ne", bold=True):
    if sys.platform == "win32":
        wf = Path(os.environ.get("WINDIR", r"C:\Windows")) / "Fonts"
        if script == "en":
            cands = [wf / "segoeuib.ttf", wf / "arialbd.ttf"] if bold else [wf / "segoeui.ttf", wf / "arial.ttf"]
        else:
            cands = [wf / "Nirmala.ttc", wf / "mangal.ttf"]
    elif sys.platform == "darwin":
        if script == "en":
            cands = [Path("/System/Library/Fonts/SFNS.ttf"), Path("/System/Library/Fonts/Helvetica.ttc")]
        else:
            cands = [Path("/System/Library/Fonts/Supplemental/Devanagari Sangam MN.ttc")]
    else:
        if script == "en":
            cands = [Path("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf")]
        else:
            cands = [Path("/usr/share/fonts/truetype/noto/NotoSansDevanagari-Bold.ttf"),
                     Path("/usr/share/fonts/truetype/noto/NotoSansDevanagari-Regular.ttf")]
    for p in cands:
        if p.is_file():
            return p
    raise ValueError(f"Missing local font for script={script}, bold={bold}")


def escape_ffmpeg_path(path):
    return str(path).replace("\\", "/").replace(":", "\\:").replace("'", "\\'")


class TextRenderer:
    """HarfBuzz-shaped text-to-RGBA cache via FFmpeg drawtext (supports Nepali + English)."""

    def __init__(self, ffmpeg):
        self.ffmpeg = ffmpeg
        self.cache = {}

    def render(self, text, size, color_rgb=WHITE, script="ne", bold=True, max_width=960, shadow=False):
        key = (text, size, color_rgb, script, bold, max_width, shadow)
        if key in self.cache:
            return self.cache[key]

        hex_col = f"0x{color_rgb[0]:02X}{color_rgb[1]:02X}{color_rgb[2]:02X}"
        strip_w = max(max_width + 80, WIDTH)
        strip_h = max(140, round(size * 2.8))
        baseline = round(strip_h * 0.68)

        # On Windows, fontconfig can select Nirmala UI Bold directly; fallback to fontfile
        use_font_name = (sys.platform == "win32" and script == "ne" and bold)
        font_opt = "font='Nirmala UI:style=Bold'" if use_font_name else f"fontfile='{escape_ffmpeg_path(find_font(script, bold))}'"

        with tempfile.TemporaryDirectory(prefix="neptrails-txt-") as tmp:
            td = Path(tmp)
            (td / "t.txt").write_text(text, encoding="utf-8")
            out_png = td / "out.png"
            shadow_part = ":shadowcolor=0x071712@0.55:shadowx=0:shadowy=4" if shadow else ""
            vf = (
                f"drawtext={font_opt}:textfile='t.txt':fontsize={size}:"
                f"fontcolor={hex_col}:x=(w-text_w)/2:y={baseline}-ascent:"
                f"text_shaping=1{shadow_part}"
            )
            cmd = [
                self.ffmpeg, "-hide_banner", "-loglevel", "error", "-y",
                "-f", "lavfi", "-i", f"color=c={hex_col}@0.0:s={strip_w}x{strip_h},format=rgba",
                "-vf", vf, "-frames:v", "1", str(out_png),
            ]
            res = subprocess.run(cmd, cwd=td, capture_output=True, text=True)
            if (res.returncode != 0 or not out_png.is_file()) and use_font_name:
                # Fallback to fontfile if fontconfig name failed
                font_opt = f"fontfile='{escape_ffmpeg_path(find_font(script, bold))}'"
                vf = (
                    f"drawtext={font_opt}:textfile='t.txt':fontsize={size}:"
                    f"fontcolor={hex_col}:x=(w-text_w)/2:y={baseline}-ascent:"
                    f"text_shaping=1{shadow_part}"
                )
                cmd[10] = vf
                res = subprocess.run(cmd, cwd=td, capture_output=True, text=True)
            if res.returncode != 0 or not out_png.is_file():
                raise ValueError(f"FFmpeg text draw failed for {text!r}: {res.stderr.strip()}")
            with Image.open(out_png) as im:
                img = im.convert("RGBA")

        # Gentle 1px bold reinforcement for Devanagari when fontconfig Regular was used
        bbox = img.getbbox()
        if not bbox:
            cropped = Image.new("RGBA", (1, 1), (0, 0, 0, 0))
        else:
            cropped = img.crop(bbox)
            if cropped.width > max_width:
                ratio = max_width / cropped.width
                cropped = cropped.resize(
                    (max(1, round(cropped.width * ratio)), max(1, round(cropped.height * ratio))),
                    Image.Resampling.LANCZOS,
                )
        self.cache[key] = cropped
        return cropped


def make_vertical_scrim(height, color_rgb, top_alpha, bottom_alpha):
    strip = Image.new("RGBA", (1, height))
    px = strip.load()
    for y in range(height):
        u = y / max(1, height - 1)
        # Smooth ease curve for natural cinematic falloff
        a = top_alpha + (bottom_alpha - top_alpha) * ease_in_out_sine(u)
        px[0, y] = rgba(color_rgb, a)
    return strip.resize((WIDTH, height), Image.Resampling.NEAREST)


def make_rounded_panel(w, h, radius, fill_rgba, border_rgba=None, border_width=2, shadow=True):
    """Pre-render a crisp 2x supersampled glassmorphic/brand panel with optional drop shadow."""
    pad = 24 if shadow else 4
    ss = 2
    cw, ch = w + pad * 2, h + pad * 2
    base = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))

    if shadow:
        sh = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))
        ds = ImageDraw.Draw(sh, "RGBA")
        ds.rounded_rectangle(
            [pad, pad + 8, pad + w, pad + h + 8],
            radius=radius,
            fill=(5, 16, 12, 115),
        )
        sh = sh.filter(ImageFilter.GaussianBlur(12))
        base.alpha_composite(sh)

    hi = Image.new("RGBA", (cw * ss, ch * ss), (0, 0, 0, 0))
    d = ImageDraw.Draw(hi, "RGBA")
    box = [pad * ss, pad * ss, (pad + w) * ss, (pad + h) * ss]
    d.rounded_rectangle(box, radius=radius * ss, fill=fill_rgba)
    if border_rgba and border_width > 0:
        d.rounded_rectangle(box, radius=radius * ss, outline=border_rgba, width=border_width * ss)
    smooth = hi.resize((cw, ch), Image.Resampling.LANCZOS)
    base.alpha_composite(smooth)
    return base, pad


def make_glow_mote(radius, color_rgb):
    d = radius * 2
    img = Image.new("RGBA", (d, d), (0, 0, 0, 0))
    px = img.load()
    for y in range(d):
        for x in range(d):
            dist = math.hypot(x - radius + 0.5, y - radius + 0.5) / radius
            if dist < 1.0:
                a = ((1.0 - dist) ** 2.2) * 0.85
                px[x, y] = rgba(color_rgb, a)
    return img


def make_radial_studio_bg(center_rgb, edge_rgb, contour_alpha=0.07):
    """Pre-render a lush dark emerald NepTrails studio background with subtle topo rings."""
    # Build at 1/4 res then smooth upscale for rich radial gradient
    qw, qh = WIDTH // 4, HEIGHT // 4
    bg = Image.new("RGB", (qw, qh))
    px = bg.load()
    cx, cy = qw * 0.5, qh * 0.42
    max_r = math.hypot(qw * 0.72, qh * 0.72)
    for y in range(qh):
        for x in range(qw):
            t = clamp01(math.hypot((x - cx) * 1.15, y - cy) / max_r)
            t = t * t * (3.0 - 2.0 * t)
            px[x, y] = (
                round(center_rgb[0] + (edge_rgb[0] - center_rgb[0]) * t),
                round(center_rgb[1] + (edge_rgb[1] - center_rgb[1]) * t),
                round(center_rgb[2] + (edge_rgb[2] - center_rgb[2]) * t),
            )
    full = bg.resize((WIDTH, HEIGHT), Image.Resampling.BICUBIC).convert("RGBA")

    # Subtle topographic contour ovals
    topo = Image.new("RGBA", (WIDTH, HEIGHT), (0, 0, 0, 0))
    dt = ImageDraw.Draw(topo, "RGBA")
    col = rgba(GOLD_SOFT, contour_alpha)
    for r in range(180, 1400, 145):
        dt.ellipse([540 - r, 820 - r * 0.78, 540 + r, 820 + r * 0.78], outline=col, width=2)
    full.alpha_composite(topo)
    return full


def cover_scale_image(path, target_w=WIDTH, target_h=HEIGHT, overscan=1.18):
    """Load an image and aspect-fill to target size * overscan for smooth Ken Burns."""
    with Image.open(path) as im:
        src = im.convert("RGB")
    sw, sh = src.size
    need_w = target_w * overscan
    need_h = target_h * overscan
    scale = max(need_w / sw, need_h / sh)
    nw = max(int(math.ceil(sw * scale)), int(math.ceil(need_w)))
    nh = max(int(math.ceil(sh * scale)), int(math.ceil(need_h)))
    return src.resize((nw, nh), Image.Resampling.LANCZOS)


def ken_burns_render(overscan_img, zoom, pan_x=0.0, pan_y=0.0):
    """Subpixel-smooth AFFINE camera transform (zoom >= 1.0, pan in normalized [-1, 1])."""
    iw, ih = overscan_img.size
    # View window size inside overscan image
    base_scale = min(iw / WIDTH, ih / HEIGHT)
    view_w = (WIDTH * base_scale) / zoom
    view_h = (HEIGHT * base_scale) / zoom
    max_shift_x = max(0.0, (iw - view_w) * 0.5)
    max_shift_y = max(0.0, (ih - view_h) * 0.5)
    cx = iw * 0.5 + pan_x * max_shift_x
    cy = ih * 0.5 + pan_y * max_shift_y
    x0 = cx - view_w * 0.5
    y0 = cy - view_h * 0.5
    sx = view_w / WIDTH
    sy = view_h / HEIGHT
    return overscan_img.transform(
        (WIDTH, HEIGHT),
        Image.Transform.AFFINE,
        (sx, 0.0, x0, 0.0, sy, y0),
        resample=Image.Resampling.BILINEAR,
    ).convert("RGBA")


class PhoneMockup:
    """Floating 3D-shaded smartphone mockup wrapping an exact UI screenshot."""

    def __init__(self, screenshot_path, phone_w=810):
        with Image.open(screenshot_path) as im:
            ui = im.convert("RGBA")
        bezel = 22
        top_bar = 44
        bot_bar = 28
        screen_w = phone_w - bezel * 2
        ui_h = round(screen_w * ui.height / ui.width)
        screen_h = ui_h + top_bar + bot_bar
        phone_h = screen_h + bezel * 2

        self.phone_w = phone_w
        self.phone_h = phone_h
        self.pad = 48
        self.ui_box = (self.pad + bezel, self.pad + bezel + top_bar, screen_w, ui_h)

        # Build crisp phone shell with cast drop shadow
        cw = phone_w + self.pad * 2
        ch = phone_h + self.pad * 2
        canvas = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))

        # Deep floating shadow
        sh = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))
        ds = ImageDraw.Draw(sh, "RGBA")
        ds.rounded_rectangle(
            [self.pad + 4, self.pad + 22, self.pad + phone_w + 4, self.pad + phone_h + 22],
            radius=58,
            fill=(4, 14, 10, 150),
        )
        sh = sh.filter(ImageFilter.GaussianBlur(24))
        canvas.alpha_composite(sh)

        # Phone outer titanium body (2x supersampled)
        ss = 2
        shell = Image.new("RGBA", (cw * ss, ch * ss), (0, 0, 0, 0))
        d = ImageDraw.Draw(shell, "RGBA")
        d.rounded_rectangle(
            [self.pad * ss, self.pad * ss, (self.pad + phone_w) * ss, (self.pad + phone_h) * ss],
            radius=56 * ss,
            fill=(26, 36, 33, 255),
            outline=(118, 148, 134, 210),
            width=4 * ss,
        )
        # Inner white screen backdrop
        sx0 = (self.pad + bezel) * ss
        sy0 = (self.pad + bezel) * ss
        sx1 = (self.pad + bezel + screen_w) * ss
        sy1 = (self.pad + bezel + screen_h) * ss
        d.rounded_rectangle([sx0, sy0, sx1, sy1], radius=38 * ss, fill=(249, 251, 250, 255))
        canvas.alpha_composite(shell.resize((cw, ch), Image.Resampling.LANCZOS))

        # Paste exact upscaled UI screenshot clipped cleanly to rounded screen mask
        ui_scaled = ui.resize((screen_w, ui_h), Image.Resampling.LANCZOS)
        screen_layer = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))
        screen_layer.paste(ui_scaled, (self.pad + bezel, self.pad + bezel + top_bar))

        # Rounded screen clip mask
        mask_hi = Image.new("L", (cw * ss, ch * ss), 0)
        dm = ImageDraw.Draw(mask_hi)
        dm.rounded_rectangle([sx0, sy0, sx1, sy1], radius=38 * ss, fill=255)
        self.screen_mask = mask_hi.resize((cw, ch), Image.Resampling.LANCZOS)

        # Clip screenshot to screen rounded corners
        clipped = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))
        clipped.paste(screen_layer, (0, 0), self.screen_mask)
        canvas.alpha_composite(clipped)

        # Draw sleek dynamic-island pill and bottom home bar
        chrome = Image.new("RGBA", (cw * ss, ch * ss), (0, 0, 0, 0))
        dc = ImageDraw.Draw(chrome, "RGBA")
        icx = (cw * ss) // 2
        iy = (self.pad + bezel + 12) * ss
        dc.rounded_rectangle([icx - 76 * ss, iy, icx + 76 * ss, iy + 20 * ss], radius=10 * ss, fill=(22, 30, 28, 255))
        hy = (self.pad + bezel + screen_h - 14) * ss
        dc.rounded_rectangle([icx - 105 * ss, hy, icx + 105 * ss, hy + 6 * ss], radius=3 * ss, fill=(180, 192, 188, 220))
        canvas.alpha_composite(chrome.resize((cw, ch), Image.Resampling.LANCZOS))

        self.base_image = canvas
        self.cw = cw
        self.ch = ch

    def render_with_spotlight(self, rect_norm=None, pulse=0.0, alpha=1.0):
        """Return phone image optionally spotlighting a normalized [x0,y0,x1,y1] region of the UI."""
        out = self.base_image.copy()
        if rect_norm and alpha > 0.01:
            ux, uy, uw, uh = self.ui_box
            rx0 = ux + rect_norm[0] * uw
            ry0 = uy + rect_norm[1] * uh
            rx1 = ux + rect_norm[2] * uw
            ry1 = uy + rect_norm[3] * uh

            # Dim everything on the screen OUTSIDE the spotlight box
            dim = Image.new("RGBA", (self.cw, self.ch), rgba((8, 24, 19), 0.34 * alpha))
            cutout = self.screen_mask.copy()
            dc = ImageDraw.Draw(cutout)
            dc.rounded_rectangle([rx0 - 6, ry0 - 6, rx1 + 6, ry1 + 6], radius=20, fill=0)
            dim_masked = Image.new("RGBA", (self.cw, self.ch), (0, 0, 0, 0))
            dim_masked.paste(dim, (0, 0), cutout)
            out.alpha_composite(dim_masked)

            # Pulsing golden glow border around active UI area
            glow = Image.new("RGBA", (self.cw, self.ch), (0, 0, 0, 0))
            dg = ImageDraw.Draw(glow, "RGBA")
            pad_g = 6 + 3.0 * pulse
            dg.rounded_rectangle(
                [rx0 - pad_g, ry0 - pad_g, rx1 + pad_g, ry1 + pad_g],
                radius=22,
                outline=rgba(GOLD, (0.55 + 0.35 * pulse) * alpha),
                width=12,
            )
            glow = glow.filter(ImageFilter.GaussianBlur(8))
            out.alpha_composite(glow)

            ring = Image.new("RGBA", (self.cw, self.ch), (0, 0, 0, 0))
            dr = ImageDraw.Draw(ring, "RGBA")
            dr.rounded_rectangle(
                [rx0 - 5, ry0 - 5, rx1 + 5, ry1 + 5],
                radius=20,
                outline=rgba(GOLD, alpha),
                width=5,
            )
            out.alpha_composite(ring)
        return out


class RouteMapCard:
    """Floating framed 3D map viewer with smooth pan/zoom camera tour and pulsing golden spotlights."""

    def __init__(self, map_path, view_w=928, view_h=580):
        with Image.open(map_path) as im:
            self.map_src = im.convert("RGB")
        self.view_w = view_w
        self.view_h = view_h
        self.bezel = 16
        self.pad = 42
        self.card_w = view_w + self.bezel * 2
        self.card_h = view_h + self.bezel * 2
        self.cw = self.card_w + self.pad * 2
        self.ch = self.card_h + self.pad * 2
        self.vx0 = self.pad + self.bezel
        self.vy0 = self.pad + self.bezel

        # Pre-render outer titanium-emerald shell, shadow, rounded inner viewport mask, and subtle top specular trim
        canvas = Image.new("RGBA", (self.cw, self.ch), (0, 0, 0, 0))
        sh = Image.new("RGBA", (self.cw, self.ch), (0, 0, 0, 0))
        ds = ImageDraw.Draw(sh, "RGBA")
        ds.rounded_rectangle(
            [self.pad + 4, self.pad + 18, self.pad + self.card_w + 4, self.pad + self.card_h + 18],
            radius=36,
            fill=(4, 14, 10, 165),
        )
        sh = sh.filter(ImageFilter.GaussianBlur(20))
        canvas.alpha_composite(sh)

        ss = 2
        shell = Image.new("RGBA", (self.cw * ss, self.ch * ss), (0, 0, 0, 0))
        d = ImageDraw.Draw(shell, "RGBA")
        d.rounded_rectangle(
            [self.pad * ss, self.pad * ss, (self.pad + self.card_w) * ss, (self.pad + self.card_h) * ss],
            radius=34 * ss,
            fill=(16, 46, 36, 255),
            outline=rgba(GOLD, 0.88),
            width=4 * ss,
        )
        canvas.alpha_composite(shell.resize((self.cw, self.ch), Image.Resampling.LANCZOS))
        self.shell_base = canvas

        mask_hi = Image.new("L", (self.view_w * ss, self.view_h * ss), 0)
        dm = ImageDraw.Draw(mask_hi)
        dm.rounded_rectangle([0, 0, self.view_w * ss - 1, self.view_h * ss - 1], radius=22 * ss, fill=255)
        self.view_mask = mask_hi.resize((self.view_w, self.view_h), Image.Resampling.LANCZOS)

    def render(self, cam_cx=0.5, cam_cy=0.5, zoom=1.0, rect_norm=None, pulse=0.0, spot_alpha=0.0, disclaimer_img=None):
        """Render the map card at normalized camera center (cam_cx, cam_cy) and zoom (>=1.0)."""
        iw, ih = self.map_src.size
        # Base cover/contain fit: cover height or width so the viewport is always filled cleanly
        base_scale = min(iw / self.view_w, ih / self.view_h)
        # Allow full-map fit when zoom == 1.0 by scaling against width when map is wider than viewport
        fit_w_scale = iw / self.view_w
        fit_h_scale = ih / self.view_h
        # Use contain-by-width at zoom=1.0 only if aspect matches, else fill nicely with slight zoom
        cover_scale = min(fit_w_scale, fit_h_scale)
        src_view_w = (self.view_w * cover_scale) / max(1.0, zoom)
        src_view_h = (self.view_h * cover_scale) / max(1.0, zoom)

        # Clamp camera window cleanly inside source map edges (never show black bars!)
        half_w = src_view_w * 0.5
        half_h = src_view_h * 0.5
        cx_px = max(half_w, min(iw - half_w, cam_cx * iw))
        cy_px = max(half_h, min(ih - half_h, cam_cy * ih))
        x0 = cx_px - half_w
        y0 = cy_px - half_h
        sx = src_view_w / self.view_w
        sy = src_view_h / self.view_h

        view = self.map_src.transform(
            (self.view_w, self.view_h),
            Image.Transform.AFFINE,
            (sx, 0.0, x0, 0.0, sy, y0),
            resample=Image.Resampling.BILINEAR,
        ).convert("RGBA")

        # Optional pulsing golden spotlight on active waypoint region
        if rect_norm and spot_alpha > 0.01:
            rx0 = (rect_norm[0] * iw - x0) / sx
            ry0 = (rect_norm[1] * ih - y0) / sy
            rx1 = (rect_norm[2] * iw - x0) / sx
            ry1 = (rect_norm[3] * ih - y0) / sy

            # Softly dim outside spotlight box
            dim = Image.new("RGBA", (self.view_w, self.view_h), rgba((8, 24, 19), 0.36 * spot_alpha))
            cut = Image.new("L", (self.view_w, self.view_h), 255)
            dc = ImageDraw.Draw(cut)
            dc.rounded_rectangle([rx0 - 8, ry0 - 8, rx1 + 8, ry1 + 8], radius=22, fill=0)
            dim_masked = Image.new("RGBA", (self.view_w, self.view_h), (0, 0, 0, 0))
            dim_masked.paste(dim, (0, 0), cut)
            view.alpha_composite(dim_masked)

            # Pulsing warm golden glow + crisp ring
            glow = Image.new("RGBA", (self.view_w, self.view_h), (0, 0, 0, 0))
            dg = ImageDraw.Draw(glow, "RGBA")
            pad_g = 7 + 3.5 * pulse
            dg.rounded_rectangle(
                [rx0 - pad_g, ry0 - pad_g, rx1 + pad_g, ry1 + pad_g],
                radius=24,
                outline=rgba(GOLD, (0.58 + 0.36 * pulse) * spot_alpha),
                width=12,
            )
            glow = glow.filter(ImageFilter.GaussianBlur(8))
            view.alpha_composite(glow)

            ring = Image.new("RGBA", (self.view_w, self.view_h), (0, 0, 0, 0))
            dr = ImageDraw.Draw(ring, "RGBA")
            dr.rounded_rectangle(
                [rx0 - 6, ry0 - 6, rx1 + 6, ry1 + 6],
                radius=22,
                outline=rgba(GOLD, spot_alpha),
                width=5,
            )
            view.alpha_composite(ring)

        # Subtle disclaimer pill at bottom-right inside map viewport
        if disclaimer_img is not None:
            view.alpha_composite(
                disclaimer_img,
                (self.view_w - disclaimer_img.width - 14, self.view_h - disclaimer_img.height - 12),
            )

        out = self.shell_base.copy()
        clipped = Image.new("RGBA", (self.view_w, self.view_h), (0, 0, 0, 0))
        clipped.paste(view, (0, 0), self.view_mask)
        out.alpha_composite(clipped, (self.vx0, self.vy0))
        return out


class StudioReelRenderer:
    """Declarative multi-scene Reels compositor."""

    def __init__(self, storyboard, ffmpeg):
        self.sb = storyboard
        self.ffmpeg = ffmpeg
        self.txt = TextRenderer(ffmpeg)
        self.scenes = storyboard["scenes"]
        self.duration = sum(s["duration"] for s in self.scenes)
        self.total_frames = int(round(self.duration * FPS))

        # Shared visual primitives
        self.top_scrim = make_vertical_scrim(780, FOREST_DARK, 0.84, 0.0)
        self.bot_scrim = make_vertical_scrim(560, FOREST_DARK, 0.0, 0.86)
        self.studio_bg = make_radial_studio_bg((26, 74, 58), (11, 30, 24), contour_alpha=0.08)
        self.mote_sprites = [make_glow_mote(r, GOLD_SOFT) for r in (10, 16, 24)]
        rng = random.Random(90125)
        self.motes = [
            {
                "x": rng.uniform(60, WIDTH - 60),
                "y": rng.uniform(140, HEIGHT - 140),
                "vx": rng.uniform(-8, 8),
                "vy": rng.uniform(-22, -9),
                "phase": rng.uniform(0, 6.28),
                "sprite": self.mote_sprites[i % len(self.mote_sprites)],
                "alpha": rng.uniform(0.22, 0.55),
            }
            for i in range(18)
        ]

        # Load official brand assets
        brand_cfg = storyboard.get("brand", {})
        self.logo_light = self._load_logo(brand_cfg.get("logo_horizontal", "assets/brand/neptrails_logo.png"), max_w=270)
        self.logo_white = self._load_logo(brand_cfg.get("logo_white", "assets/brand/neptrails_logo_white_text.png"), max_w=460)
        self.logo_icon = self._load_logo(brand_cfg.get("icon", "assets/brand/neptrails-icon.png"), max_w=92)
        self.brand_pill, self.brand_pill_pad = make_rounded_panel(
            self.logo_light.width + 52, self.logo_light.height + 28,
            radius=999, fill_rgba=rgba(CREAM, 0.94), border_rgba=rgba(GOLD, 0.55), border_width=2,
        )

        # Optional Nepte peeking cameo (from existing verified pixel cutout)
        self.nepte_cameo = None
        cameo_path = brand_cfg.get("nepte_cutout")
        if cameo_path:
            p = local_path(ROOT, cameo_path)
            if p.is_file():
                with Image.open(p) as im:
                    c = im.convert("RGBA")
                    ratio = 315.0 / c.width
                    self.nepte_cameo = c.resize((315, round(c.height * ratio)), Image.Resampling.LANCZOS)

        self.nepti_cameo = None
        nepti_path = brand_cfg.get("nepti_cutout")
        if nepti_path:
            p = local_path(ROOT, nepti_path)
            if p.is_file():
                with Image.open(p) as im:
                    c = im.convert("RGBA")
                    ratio = 285.0 / c.width
                    self.nepti_cameo = c.resize((285, round(c.height * ratio)), Image.Resampling.LANCZOS)

        # Pre-load per-scene assets and pre-rendered UI cards
        self.scene_assets = []
        for sc in self.scenes:
            data = {"type": sc["type"], "cfg": sc}
            if sc["type"] == "ken_burns":
                data["bg"] = cover_scale_image(local_path(ROOT, sc["image"]), overscan=1.20)
                if sc.get("cards"):
                    data["card_sprites"] = [self._build_benefit_card(c) for c in sc["cards"]]
            elif sc["type"] == "product_showcase":
                if sc.get("backdrop_image"):
                    bg_img = cover_scale_image(local_path(ROOT, sc["backdrop_image"]), overscan=1.05)
                    bg_img = bg_img.resize((WIDTH, HEIGHT), Image.Resampling.LANCZOS).filter(ImageFilter.GaussianBlur(26))
                    tint = Image.new("RGBA", (WIDTH, HEIGHT), rgba((12, 37, 29), 0.78))
                    bg_rgba = bg_img.convert("RGBA")
                    bg_rgba.alpha_composite(tint)
                    bg_rgba.alpha_composite(scale_alpha(self.studio_bg, 0.35))
                    data["bg_static"] = bg_rgba
                else:
                    data["bg_static"] = self.studio_bg.copy()
                data["phone"] = PhoneMockup(local_path(ROOT, sc["ui_image"]), phone_w=sc.get("phone_width", 780))
                data["callout_sprites"] = [self._build_callout_card(b) for b in sc.get("spotlights", [])]
            elif sc["type"] == "route_map_showcase":
                if sc.get("backdrop_image"):
                    bg_img = cover_scale_image(local_path(ROOT, sc["backdrop_image"]), overscan=1.05)
                    bg_img = bg_img.resize((WIDTH, HEIGHT), Image.Resampling.LANCZOS).filter(ImageFilter.GaussianBlur(26))
                    tint = Image.new("RGBA", (WIDTH, HEIGHT), rgba((12, 37, 29), 0.80))
                    bg_rgba = bg_img.convert("RGBA")
                    bg_rgba.alpha_composite(tint)
                    bg_rgba.alpha_composite(scale_alpha(self.studio_bg, 0.35))
                    data["bg_static"] = bg_rgba
                else:
                    data["bg_static"] = self.studio_bg.copy()
                data["map_card"] = RouteMapCard(
                    local_path(ROOT, sc["map_image"]),
                    view_w=sc.get("map_view_width", 940),
                    view_h=sc.get("map_view_height", 616),
                )
                data["callout_sprites"] = [self._build_callout_card(b) for b in sc.get("spotlights", [])]
                if sc.get("map_disclaimer"):
                    data["disclaimer_badge"] = self._build_disclaimer_badge(sc["map_disclaimer"])
                if sc.get("elevation_profile"):
                    data["elev_base"], data["elev_pad"], data["elev_pts"] = self._build_elevation_base(sc["elevation_profile"])
                if sc.get("nepte_note_ne"):
                    data["nepte_note"] = self._build_nepte_note_card(sc["nepte_note_ne"], sc.get("nepte_note_en"))
            elif sc["type"] == "feature_grid":
                data["bg_static"] = self._build_frosted_backdrop(sc.get("backdrop_image"), tint_alpha=0.82)
                data["tile_pairs"] = [self._build_grid_tile(tile) for tile in sc.get("tiles", [])]
                data["callout_sprites"] = [self._build_callout_card(b) for b in sc.get("spotlights", [])]
                if sc.get("nepte_note_ne"):
                    data["nepte_note"] = self._build_nepte_note_card(sc["nepte_note_ne"], sc.get("nepte_note_en"))
            elif sc["type"] == "journey_flow":
                data["bg_static"] = self._build_frosted_backdrop(sc.get("backdrop_image"), tint_alpha=0.82)
                data["step_pairs"] = [self._build_journey_step(st) for st in sc.get("steps", [])]
                if sc.get("nepte_note_ne"):
                    data["nepte_note"] = self._build_nepte_note_card(sc["nepte_note_ne"], sc.get("nepte_note_en"))
            elif sc["type"] == "comparison_card":
                data["bg_static"] = self._build_frosted_backdrop(sc.get("backdrop_image"), tint_alpha=0.84)
                data["before_card"] = self._build_stat_box(sc["before"], highlight=False)
                data["after_card"] = self._build_stat_box(sc["after"], highlight=True)
                data["arrow_badge"] = self._build_arrow_badge()
                if sc.get("bars"):
                    data["bars_panel_base"], data["bars_panel_pad"] = self._build_bars_panel_base(sc.get("bars_title", "तुलना · COMPARISON"), sc.get("bars_subtitle"))
                if sc.get("nepte_note_ne"):
                    data["nepte_note"] = self._build_nepte_note_card(sc["nepte_note_ne"], sc.get("nepte_note_en"))
                if sc.get("disclaimer"):
                    data["disclaimer_badge"] = self._build_disclaimer_badge(sc["disclaimer"])
            elif sc["type"] == "end_card":
                data["bg_static"] = self.studio_bg.copy()
                data["cta_pill"] = self._build_cta_pill(sc.get("cta_url", "neptrails.com"))
            self.scene_assets.append(data)

        # Compute scene start/end intervals
        self.intervals = []
        cursor = 0.0
        for idx, sc in enumerate(self.scenes):
            dur = float(sc["duration"])
            self.intervals.append((idx, cursor, cursor + dur, float(sc.get("transition_in", 0.45))))
            cursor += dur

    def _load_logo(self, rel_path, max_w):
        p = local_path(ROOT, rel_path)
        with Image.open(p) as im:
            rgba_im = im.convert("RGBA")
        bbox = rgba_im.getbbox()
        if bbox:
            rgba_im = rgba_im.crop(bbox)
        ratio = max_w / rgba_im.width
        return rgba_im.resize((max_w, max(1, round(rgba_im.height * ratio))), Image.Resampling.LANCZOS)

    def _build_kicker_pill(self, text_ne, text_en=None):
        label = f"{text_ne}  ·  {text_en}" if text_en else text_ne
        t_img = self.txt.render(label, 28, color_rgb=FOREST_DARK, script="ne", bold=True, max_width=860)
        pw = t_img.width + 64
        ph = max(62, t_img.height + 26)
        panel, pad = make_rounded_panel(pw, ph, radius=999, fill_rgba=rgba(GOLD, 0.96), border_rgba=rgba(WHITE, 0.45), border_width=2)
        panel.alpha_composite(t_img, (pad + (pw - t_img.width) // 2, pad + (ph - t_img.height) // 2))
        return panel, pad

    def _build_benefit_card(self, card_cfg):
        cw, ch = 920, 148
        panel, pad = make_rounded_panel(
            cw, ch, radius=28,
            fill_rgba=rgba((14, 42, 34), 0.88),
            border_rgba=rgba(GOLD, 0.65),
            border_width=2,
        )
        # Golden circular step badge on the left
        ss = 2
        badge_r = 42
        circ = Image.new("RGBA", (badge_r * 2 * ss, badge_r * 2 * ss), (0, 0, 0, 0))
        dc = ImageDraw.Draw(circ, "RGBA")
        dc.ellipse([0, 0, badge_r * 2 * ss - 1, badge_r * 2 * ss - 1], fill=rgba(GOLD, 1.0))
        circ = circ.resize((badge_r * 2, badge_r * 2), Image.Resampling.LANCZOS)
        bx = pad + 34
        by = pad + (ch - badge_r * 2) // 2
        panel.alpha_composite(circ, (bx, by))

        num_img = self.txt.render(card_cfg["badge"], 34, color_rgb=FOREST_DARK, script="ne", bold=True, max_width=76)
        panel.alpha_composite(num_img, (bx + (badge_r * 2 - num_img.width) // 2, by + (badge_r * 2 - num_img.height) // 2))

        title_img = self.txt.render(card_cfg["title_ne"], 38, color_rgb=WHITE, script="ne", bold=True, max_width=730)
        sub_img = self.txt.render(card_cfg["subtitle_en"], 26, color_rgb=GOLD_SOFT, script="en", bold=False, max_width=730)
        tx = bx + badge_r * 2 + 28
        total_th = title_img.height + 10 + sub_img.height
        ty = pad + (ch - total_th) // 2
        panel.alpha_composite(title_img, (tx, ty))
        panel.alpha_composite(sub_img, (tx, ty + title_img.height + 10))
        return panel, pad

    def _build_callout_card(self, beat):
        cw, ch = 900, 152
        panel, pad = make_rounded_panel(
            cw, ch, radius=28,
            fill_rgba=rgba(CREAM, 0.96),
            border_rgba=rgba(GOLD, 0.95),
            border_width=3,
        )
        # Left emerald accent strip
        ss = 2
        bar = Image.new("RGBA", (14 * ss, 92 * ss), (0, 0, 0, 0))
        db = ImageDraw.Draw(bar, "RGBA")
        db.rounded_rectangle([0, 0, 14 * ss - 1, 92 * ss - 1], radius=7 * ss, fill=rgba(FOREST, 1.0))
        bar = bar.resize((14, 92), Image.Resampling.LANCZOS)
        panel.alpha_composite(bar, (pad + 30, pad + (ch - 92) // 2))

        tx = pad + 64
        max_tw = 795
        badge_text = beat.get("stop_badge")
        if badge_text:
            bt = self.txt.render(badge_text, 20, color_rgb=FOREST_DARK, script="en", bold=True, max_width=240)
            bw = bt.width + 26
            bh = max(32, bt.height + 10)
            bp = Image.new("RGBA", (bw * ss, bh * ss), (0, 0, 0, 0))
            dbp = ImageDraw.Draw(bp, "RGBA")
            dbp.rounded_rectangle([0, 0, bw * ss - 1, bh * ss - 1], radius=999, fill=rgba(GOLD, 1.0))
            bp = bp.resize((bw, bh), Image.Resampling.LANCZOS)
            bp.alpha_composite(bt, ((bw - bt.width) // 2, (bh - bt.height) // 2))
            ne_img = self.txt.render(beat["label_ne"], 36, color_rgb=FOREST_DARK, script="ne", bold=True, max_width=max_tw)
            en_img = self.txt.render(beat["label_en"], 25, color_rgb=FOREST_MID, script="en", bold=True, max_width=max_tw)
            total_h = bh + 8 + ne_img.height + 8 + en_img.height
            ty = pad + (ch - total_h) // 2
            panel.alpha_composite(bp, (tx, ty))
            panel.alpha_composite(ne_img, (tx, ty + bh + 8))
            panel.alpha_composite(en_img, (tx, ty + bh + 8 + ne_img.height + 8))
        else:
            ne_img = self.txt.render(beat["label_ne"], 38, color_rgb=FOREST_DARK, script="ne", bold=True, max_width=max_tw)
            en_img = self.txt.render(beat["label_en"], 27, color_rgb=FOREST_MID, script="en", bold=True, max_width=max_tw)
            total_h = ne_img.height + 10 + en_img.height
            ty = pad + (ch - total_h) // 2
            panel.alpha_composite(ne_img, (tx, ty))
            panel.alpha_composite(en_img, (tx, ty + ne_img.height + 10))
        return panel, pad

    def _build_disclaimer_badge(self, text):
        t_img = self.txt.render(text, 21, color_rgb=CREAM, script="en", bold=False, max_width=520)
        bw = t_img.width + 32
        bh = t_img.height + 14
        ss = 2
        pill = Image.new("RGBA", (bw * ss, bh * ss), (0, 0, 0, 0))
        dp = ImageDraw.Draw(pill, "RGBA")
        dp.rounded_rectangle(
            [0, 0, bw * ss - 1, bh * ss - 1],
            radius=999,
            fill=rgba(FOREST_DARK, 0.78),
            outline=rgba(GOLD, 0.45),
            width=2,
        )
        pill = pill.resize((bw, bh), Image.Resampling.LANCZOS)
        pill.alpha_composite(t_img, ((bw - t_img.width) // 2, (bh - t_img.height) // 2))
        return pill

    def _build_frosted_backdrop(self, backdrop_image, tint_alpha=0.82):
        if backdrop_image:
            bg_img = cover_scale_image(local_path(ROOT, backdrop_image), overscan=1.05)
            bg_img = bg_img.resize((WIDTH, HEIGHT), Image.Resampling.LANCZOS).filter(ImageFilter.GaussianBlur(28))
            tint = Image.new("RGBA", (WIDTH, HEIGHT), rgba((12, 37, 29), tint_alpha))
            bg_rgba = bg_img.convert("RGBA")
            bg_rgba.alpha_composite(tint)
            bg_rgba.alpha_composite(scale_alpha(self.studio_bg, 0.38))
            return bg_rgba
        return self.studio_bg.copy()

    def _draw_vector_icon(self, icon_name, size=56, fg_rgb=FOREST_DARK):
        """Draw crisp 2x supersampled geometric icons for infographic badges."""
        ss = 2
        s = size * ss
        im = Image.new("RGBA", (s, s), (0, 0, 0, 0))
        d = ImageDraw.Draw(im, "RGBA")
        col = rgba(fg_rgb, 1.0)
        w = max(4, round(s * 0.085))

        if icon_name == "map":
            # Folded 3-panel trail map
            pts1 = [(s * 0.14, s * 0.24), (s * 0.38, s * 0.16), (s * 0.38, s * 0.76), (s * 0.14, s * 0.84)]
            pts2 = [(s * 0.38, s * 0.16), (s * 0.62, s * 0.24), (s * 0.62, s * 0.84), (s * 0.38, s * 0.76)]
            pts3 = [(s * 0.62, s * 0.24), (s * 0.86, s * 0.16), (s * 0.86, s * 0.76), (s * 0.62, s * 0.84)]
            for pts in (pts1, pts2, pts3):
                d.polygon(pts, outline=col, width=w)
            d.ellipse([s * 0.44, s * 0.36, s * 0.56, s * 0.48], fill=col)
        elif icon_name == "lodge":
            # Mountain lodge / roof + door
            d.polygon([(s * 0.12, s * 0.50), (s * 0.50, s * 0.16), (s * 0.88, s * 0.50)], outline=col, width=w)
            d.rectangle([s * 0.22, s * 0.50, s * 0.78, s * 0.84], outline=col, width=w)
            d.rectangle([s * 0.42, s * 0.62, s * 0.58, s * 0.84], fill=col)
        elif icon_name == "camp":
            # A-frame camping tent
            d.polygon([(s * 0.14, s * 0.82), (s * 0.50, s * 0.18), (s * 0.86, s * 0.82)], outline=col, width=w)
            d.polygon([(s * 0.38, s * 0.82), (s * 0.50, s * 0.52), (s * 0.62, s * 0.82)], fill=col)
            d.line([(s * 0.10, s * 0.82), (s * 0.90, s * 0.82)], fill=col, width=w)
        elif icon_name == "compass":
            # Compass / exploration icon
            d.ellipse([s * 0.14, s * 0.14, s * 0.86, s * 0.86], outline=col, width=w)
            d.polygon([(s * 0.50, s * 0.26), (s * 0.60, s * 0.50), (s * 0.50, s * 0.74), (s * 0.40, s * 0.50)], fill=col)
        elif icon_name == "rest":
            # Warm tea mug / chautara break
            d.rounded_rectangle([s * 0.20, s * 0.38, s * 0.68, s * 0.82], radius=round(s * 0.10), outline=col, width=w)
            d.arc([s * 0.62, s * 0.46, s * 0.84, s * 0.72], start=270, end=90, fill=col, width=w)
            d.line([(s * 0.34, s * 0.18), (s * 0.34, s * 0.30)], fill=col, width=w)
            d.line([(s * 0.52, s * 0.14), (s * 0.52, s * 0.28)], fill=col, width=w)
        elif icon_name == "mountain":
            # Twin mountain peaks
            d.polygon([(s * 0.10, s * 0.80), (s * 0.40, s * 0.24), (s * 0.68, s * 0.80)], outline=col, width=w)
            d.polygon([(s * 0.44, s * 0.80), (s * 0.68, s * 0.38), (s * 0.90, s * 0.80)], outline=col, width=w)
        elif icon_name == "calendar":
            d.rounded_rectangle([s * 0.16, s * 0.22, s * 0.84, s * 0.84], radius=round(s * 0.08), outline=col, width=w)
            d.line([(s * 0.16, s * 0.42), (s * 0.84, s * 0.42)], fill=col, width=w)
            d.line([(s * 0.34, s * 0.12), (s * 0.34, s * 0.30)], fill=col, width=w)
            d.line([(s * 0.66, s * 0.12), (s * 0.66, s * 0.30)], fill=col, width=w)
        else:
            # Checkmark / star fallback
            d.line([(s * 0.22, s * 0.52), (s * 0.42, s * 0.72), (s * 0.78, s * 0.28)], fill=col, width=w, joint="curve")

        return im.resize((size, size), Image.Resampling.LANCZOS)

    def _build_grid_tile(self, tile_cfg):
        """Return (normal_panel, active_panel, pad) for a 2x2 infographic grid card."""
        tw, th = 446, 304
        out = []
        for active in (False, True):
            fill = rgba((19, 58, 46), 0.96) if active else rgba((14, 41, 33), 0.88)
            border = rgba(GOLD, 0.98) if active else rgba(GOLD, 0.42)
            bw = 4 if active else 2
            panel, pad = make_rounded_panel(tw, th, radius=30, fill_rgba=fill, border_rgba=border, border_width=bw)

            # Top row: golden badge circle with icon + step number pill
            ss = 2
            br = 38
            circ = Image.new("RGBA", (br * 2 * ss, br * 2 * ss), (0, 0, 0, 0))
            dc = ImageDraw.Draw(circ, "RGBA")
            dc.ellipse([0, 0, br * 2 * ss - 1, br * 2 * ss - 1], fill=rgba(GOLD, 1.0 if active else 0.88))
            circ = circ.resize((br * 2, br * 2), Image.Resampling.LANCZOS)
            bx, by = pad + 28, pad + 26
            panel.alpha_composite(circ, (bx, by))

            if tile_cfg.get("icon"):
                ico = self._draw_vector_icon(tile_cfg["icon"], size=46, fg_rgb=FOREST_DARK)
                panel.alpha_composite(ico, (bx + (br * 2 - ico.width) // 2, by + (br * 2 - ico.height) // 2))
            else:
                btxt = self.txt.render(tile_cfg.get("badge", "०१"), 30, color_rgb=FOREST_DARK, script="ne", bold=True, max_width=64)
                panel.alpha_composite(btxt, (bx + (br * 2 - btxt.width) // 2, by + (br * 2 - btxt.height) // 2))

            # Top-right Nepali index badge
            if tile_cfg.get("badge"):
                idx_txt = self.txt.render(tile_cfg["badge"], 26, color_rgb=GOLD if active else GOLD_SOFT, script="ne", bold=True, max_width=90)
                panel.alpha_composite(idx_txt, (pad + tw - 28 - idx_txt.width, pad + 42))

            # Title lines (Nepali) + English subtitle
            ty = pad + 122
            title_lines = tile_cfg.get("title_lines_ne") or [tile_cfg["title_ne"]]
            for line in title_lines:
                t_im = self.txt.render(line, 33, color_rgb=WHITE, script="ne", bold=True, max_width=tw - 56)
                panel.alpha_composite(t_im, (pad + 28, ty))
                ty += t_im.height + 8

            if tile_cfg.get("subtitle_en"):
                s_im = self.txt.render(tile_cfg["subtitle_en"], 22, color_rgb=GOLD_SOFT, script="en", bold=active, max_width=tw - 56)
                panel.alpha_composite(s_im, (pad + 28, min(pad + th - 48, ty + 6)))

            out.append(panel)
        return out[0], out[1], pad

    def _build_journey_step(self, step_cfg):
        """Return (normal_panel, active_panel, pad) for a vertical timeline infographic step."""
        cw, ch = 796, 184
        out = []
        for active in (False, True):
            fill = rgba((22, 66, 52), 0.96) if active else rgba((14, 41, 33), 0.86)
            border = rgba(GOLD, 0.98) if active else rgba(GOLD, 0.38)
            bw = 4 if active else 2
            panel, pad = make_rounded_panel(cw, ch, radius=28, fill_rgba=fill, border_rgba=border, border_width=bw)

            tx = pad + 32
            ty = pad + 24
            if step_cfg.get("kicker"):
                kt = self.txt.render(step_cfg["kicker"], 20, color_rgb=FOREST_DARK if active else GOLD_SOFT, script="en", bold=True, max_width=420)
                if active:
                    kw, kh = kt.width + 26, max(32, kt.height + 10)
                    ss = 2
                    kp = Image.new("RGBA", (kw * ss, kh * ss), (0, 0, 0, 0))
                    dkp = ImageDraw.Draw(kp, "RGBA")
                    dkp.rounded_rectangle([0, 0, kw * ss - 1, kh * ss - 1], radius=999, fill=rgba(GOLD, 1.0))
                    kp = kp.resize((kw, kh), Image.Resampling.LANCZOS)
                    kp.alpha_composite(kt, ((kw - kt.width) // 2, (kh - kt.height) // 2))
                    panel.alpha_composite(kp, (tx, ty))
                    ty += kh + 10
                else:
                    panel.alpha_composite(kt, (tx, ty + 4))
                    ty += kt.height + 14

            ne_im = self.txt.render(step_cfg["title_ne"], 38, color_rgb=WHITE, script="ne", bold=True, max_width=cw - 64)
            en_im = self.txt.render(step_cfg["subtitle_en"], 25, color_rgb=GOLD_SOFT, script="en", bold=active, max_width=cw - 64)
            panel.alpha_composite(ne_im, (tx, ty))
            panel.alpha_composite(en_im, (tx, ty + ne_im.height + 10))
            out.append(panel)
        return out[0], out[1], pad

    def _build_stat_box(self, box_cfg, highlight=False):
        """Build Before / After large stat comparison card."""
        cw, ch = 428, 372
        fill = rgba((22, 66, 52), 0.96) if highlight else rgba((22, 34, 31), 0.90)
        border = rgba(GOLD, 0.98) if highlight else rgba((180, 196, 190), 0.45)
        panel, pad = make_rounded_panel(cw, ch, radius=32, fill_rgba=fill, border_rgba=border, border_width=4 if highlight else 2)

        # Top badge pill
        b_col = FOREST_DARK if highlight else CREAM
        b_bg = rgba(GOLD, 1.0) if highlight else rgba((68, 86, 80), 0.95)
        bt = self.txt.render(box_cfg["badge"], 24, color_rgb=b_col, script="ne", bold=True, max_width=cw - 60)
        bw, bh = bt.width + 38, max(44, bt.height + 16)
        ss = 2
        bp = Image.new("RGBA", (bw * ss, bh * ss), (0, 0, 0, 0))
        dbp = ImageDraw.Draw(bp, "RGBA")
        dbp.rounded_rectangle([0, 0, bw * ss - 1, bh * ss - 1], radius=999, fill=b_bg)
        bp = bp.resize((bw, bh), Image.Resampling.LANCZOS)
        bp.alpha_composite(bt, ((bw - bt.width) // 2, (bh - bt.height) // 2))
        panel.alpha_composite(bp, (pad + (cw - bw) // 2, pad + 30))

        # Big headline figure
        val_col = GOLD if highlight else (216, 224, 220)
        val_im = self.txt.render(box_cfg["value"], 78, color_rgb=val_col, script="en", bold=True, max_width=cw - 48, shadow=highlight)
        panel.alpha_composite(val_im, (pad + (cw - val_im.width) // 2, pad + 114))

        # Unit / sub-value line
        if box_cfg.get("unit_ne"):
            u_im = self.txt.render(box_cfg["unit_ne"], 32, color_rgb=WHITE if highlight else (200, 212, 206), script="ne", bold=True, max_width=cw - 48)
            panel.alpha_composite(u_im, (pad + (cw - u_im.width) // 2, pad + 226))
        if box_cfg.get("sub_en"):
            s_im = self.txt.render(box_cfg["sub_en"], 23, color_rgb=GOLD_SOFT if highlight else (175, 190, 184), script="en", bold=highlight, max_width=cw - 48)
            panel.alpha_composite(s_im, (pad + (cw - s_im.width) // 2, pad + 286))
        return panel, pad

    def _build_arrow_badge(self):
        sz = 84
        ss = 2
        im = Image.new("RGBA", (sz * ss, sz * ss), (0, 0, 0, 0))
        d = ImageDraw.Draw(im, "RGBA")
        d.ellipse([4, 4, sz * ss - 5, sz * ss - 5], fill=rgba(GOLD, 1.0), outline=rgba(WHITE, 0.92), width=6)
        # Right arrow inside
        cy = sz * ss // 2
        d.line([(sz * ss * 0.28, cy), (sz * ss * 0.68, cy)], fill=rgba(FOREST_DARK, 1.0), width=12)
        d.polygon([(sz * ss * 0.56, cy - 22), (sz * ss * 0.76, cy), (sz * ss * 0.56, cy + 22)], fill=rgba(FOREST_DARK, 1.0))
        return im.resize((sz, sz), Image.Resampling.LANCZOS)

    def _build_bars_panel_base(self, title_text, subtitle_text=None):
        cw, ch = 940, 444
        panel, pad = make_rounded_panel(
            cw, ch, radius=30,
            fill_rgba=rgba((14, 42, 34), 0.92),
            border_rgba=rgba(GOLD, 0.65),
            border_width=2,
        )
        t_im = self.txt.render(title_text, 30, color_rgb=WHITE, script="ne", bold=True, max_width=cw - 64)
        panel.alpha_composite(t_im, (pad + 34, pad + 24))
        if subtitle_text:
            s_im = self.txt.render(subtitle_text, 22, color_rgb=GOLD_SOFT, script="en", bold=False, max_width=cw - 64)
            panel.alpha_composite(s_im, (pad + 34, pad + 24 + t_im.height + 8))
        return panel, pad

    def _build_nepte_note_card(self, text_ne, text_en=None):
        cw, ch = 730, 128
        panel, pad = make_rounded_panel(
            cw, ch, radius=24,
            fill_rgba=rgba((14, 42, 34), 0.90),
            border_rgba=rgba(GOLD, 0.72),
            border_width=2,
        )
        ne_img = self.txt.render(text_ne, 33, color_rgb=WHITE, script="ne", bold=True, max_width=cw - 56)
        if text_en:
            en_img = self.txt.render(text_en, 24, color_rgb=GOLD_SOFT, script="en", bold=True, max_width=cw - 56)
            total_h = ne_img.height + 10 + en_img.height
            ty = pad + (ch - total_h) // 2
            panel.alpha_composite(ne_img, (pad + 28, ty))
            panel.alpha_composite(en_img, (pad + 28, ty + ne_img.height + 10))
        else:
            panel.alpha_composite(ne_img, (pad + 28, pad + (ch - ne_img.height) // 2))
        return panel, pad

    def _build_elevation_base(self, elev_cfg):
        cw, ch = 960, 224
        panel, pad = make_rounded_panel(
            cw, ch, radius=26,
            fill_rgba=rgba((14, 42, 34), 0.90),
            border_rgba=rgba(GOLD, 0.65),
            border_width=2,
        )
        # Header label inside card
        hdr = self.txt.render(elev_cfg.get("title", "उचाइ विवरण · ELEVATION PROFILE"), 24, color_rgb=GOLD_SOFT, script="ne", bold=True, max_width=560)
        panel.alpha_composite(hdr, (pad + 28, pad + 18))

        pts_cfg = elev_cfg["points"]
        vals = [float(p["m"]) for p in pts_cfg]
        vmin = min(vals) - 25.0
        vmax = max(vals) + 28.0
        gx0, gx1 = pad + 56, pad + cw - 56
        gy0, gy1 = pad + 68, pad + ch - 52

        # Subtle dashed/thin gridlines and reference elevation markers
        d = ImageDraw.Draw(panel, "RGBA")
        for ref_m in (1315, 1455, 1611):
            if vmin <= ref_m <= vmax:
                ry = gy1 - (ref_m - vmin) / max(1.0, vmax - vmin) * (gy1 - gy0)
                d.line([(gx0, ry), (gx1, ry)], fill=rgba(WHITE, 0.14), width=1)

        coords = []
        n = len(pts_cfg)
        for i, p in enumerate(pts_cfg):
            x = gx0 + (gx1 - gx0) * (i / max(1, n - 1))
            y = gy1 - (float(p["m"]) - vmin) / max(1.0, vmax - vmin) * (gy1 - gy0)
            coords.append((x, y, p))

        # Full subtle baseline trail path (unvisited state)
        if len(coords) >= 2:
            d.line([(c[0], c[1]) for c in coords], fill=rgba(WHITE, 0.28), width=4, joint="curve")
        for x, y, p in coords:
            d.ellipse([x - 5, y - 5, x + 5, y + 5], fill=rgba(CREAM, 0.55))
            if p.get("short"):
                lbl = self.txt.render(p["short"], 18, color_rgb=CREAM, script="en", bold=False, max_width=110)
                lx = max(pad + 14, min(pad + cw - lbl.width - 14, round(x - lbl.width / 2)))
                panel.alpha_composite(lbl, (lx, pad + ch - 36))
        return panel, pad, coords

    def _render_elevation_overlay(self, base_panel, pad, coords, progress_idx, pulse=0.0):
        out = base_panel.copy()
        n = len(coords)
        if n < 2:
            return out
        prog = max(0.0, min(float(n - 1), progress_idx))
        whole = int(math.floor(prog))
        frac = prog - whole

        active_pts = [(coords[i][0], coords[i][1]) for i in range(whole + 1)]
        if whole + 1 < n and frac > 0.001:
            x0, y0, _ = coords[whole]
            x1, y1, _ = coords[whole + 1]
            active_pts.append((x0 + (x1 - x0) * frac, y0 + (y1 - y0) * frac))

        # Soft golden fill under visited curve
        if len(active_pts) >= 2:
            gy_bottom = base_panel.height - pad - 52
            fill_layer = Image.new("RGBA", out.size, (0, 0, 0, 0))
            df = ImageDraw.Draw(fill_layer, "RGBA")
            poly = list(active_pts) + [(active_pts[-1][0], gy_bottom), (active_pts[0][0], gy_bottom)]
            df.polygon(poly, fill=rgba(GOLD, 0.20))
            out.alpha_composite(fill_layer)

            # Bright golden line
            dl = ImageDraw.Draw(out, "RGBA")
            dl.line(active_pts, fill=rgba(GOLD, 0.98), width=6, joint="curve")

        # Visited nodes in gold + pulsing active head marker + elevation readout pill
        dl = ImageDraw.Draw(out, "RGBA")
        for i in range(whole + 1):
            x, y, _ = coords[i]
            dl.ellipse([x - 6, y - 6, x + 6, y + 6], fill=rgba(GOLD, 1.0), outline=rgba(FOREST_DARK, 1.0), width=2)

        hx, hy = active_pts[-1]
        gr = 14 + 5 * pulse
        glow = Image.new("RGBA", out.size, (0, 0, 0, 0))
        dg = ImageDraw.Draw(glow, "RGBA")
        dg.ellipse([hx - gr, hy - gr, hx + gr, hy + gr], fill=rgba(GOLD, 0.45 + 0.3 * pulse))
        glow = glow.filter(ImageFilter.GaussianBlur(5))
        out.alpha_composite(glow)
        dl.ellipse([hx - 9, hy - 9, hx + 9, hy + 9], fill=rgba(WHITE, 1.0), outline=rgba(GOLD, 1.0), width=4)

        # Dynamic right-side elevation readout pill for nearest active stop
        cur_p = coords[min(n - 1, round(prog))][2]
        readout_txt = f"{cur_p['label']} · {int(cur_p['m']):,} m"
        r_img = self.txt.render(readout_txt, 22, color_rgb=FOREST_DARK, script="en", bold=True, max_width=360)
        rw, rh = r_img.width + 28, max(36, r_img.height + 12)
        rx = out.width - pad - 24 - rw
        ry = pad + 14
        dl.rounded_rectangle([rx, ry, rx + rw, ry + rh], radius=999, fill=rgba(GOLD, 0.96))
        out.alpha_composite(r_img, (rx + (rw - r_img.width) // 2, ry + (rh - r_img.height) // 2))
        return out

    def _build_cta_pill(self, url_text):
        t_img = self.txt.render(url_text, 48, color_rgb=FOREST_DARK, script="en", bold=True, max_width=760)
        pw = max(460, t_img.width + 110)
        ph = max(108, t_img.height + 44)
        panel, pad = make_rounded_panel(pw, ph, radius=999, fill_rgba=rgba(GOLD, 1.0), border_rgba=rgba(WHITE, 0.65), border_width=3)
        panel.alpha_composite(t_img, (pad + (pw - t_img.width) // 2, pad + (ph - t_img.height) // 2))
        return panel, pad

    def _draw_motes(self, canvas, t_global, intensity=1.0):
        for m in self.motes:
            x = (m["x"] + m["vx"] * t_global + 18.0 * math.sin(t_global * 0.9 + m["phase"])) % WIDTH
            y = (m["y"] + m["vy"] * t_global) % HEIGHT
            twinkle = 0.55 + 0.45 * math.sin(t_global * 2.4 + m["phase"])
            a = m["alpha"] * twinkle * intensity
            s = m["sprite"]
            paste_clamped(canvas, s, x - s.width / 2, y - s.height / 2, alpha=a)

    def _draw_top_brand_pill(self, canvas, alpha=1.0):
        if alpha <= 0.001:
            return
        pw = self.brand_pill.width - self.brand_pill_pad * 2
        ph = self.brand_pill.height - self.brand_pill_pad * 2
        x = (WIDTH - pw) // 2
        y = 104
        paste_clamped(canvas, self.brand_pill, x - self.brand_pill_pad, y - self.brand_pill_pad, alpha=alpha)
        paste_clamped(
            canvas,
            self.logo_light,
            x + (pw - self.logo_light.width) // 2,
            y + (ph - self.logo_light.height) // 2,
            alpha=alpha,
        )

    def _render_scene(self, idx, local_t, global_t):
        data = self.scene_assets[idx]
        cfg = data["cfg"]
        dur = float(cfg["duration"])
        u = clamp01(local_t / max(0.001, dur))

        if cfg["type"] == "ken_burns":
            cam = cfg.get("camera", {})
            z0 = float(cam.get("zoom_start", 1.00))
            z1 = float(cam.get("zoom_end", 1.08))
            px0 = float(cam.get("pan_x_start", 0.0))
            px1 = float(cam.get("pan_x_end", 0.0))
            py0 = float(cam.get("pan_y_start", 0.0))
            py1 = float(cam.get("pan_y_end", 0.0))
            eu = ease_in_out_sine(u)
            zoom = z0 + (z1 - z0) * eu
            px = px0 + (px1 - px0) * eu
            py = py0 + (py1 - py0) * eu + 0.04 * math.sin(local_t * 1.1)
            frame = ken_burns_render(data["bg"], zoom, px, py)

            if cfg.get("top_scrim", True):
                frame.alpha_composite(self.top_scrim, (0, 0))
            if cfg.get("bottom_scrim", True):
                frame.alpha_composite(self.bot_scrim, (0, HEIGHT - self.bot_scrim.height))

            self._draw_motes(frame, global_t, intensity=0.85)
            self._draw_top_brand_pill(frame, alpha=ease_out_cubic(local_t / 0.35))

            # Optional kicker badge
            if cfg.get("kicker_ne"):
                if "kicker_sprite" not in data:
                    data["kicker_sprite"] = self._build_kicker_pill(cfg["kicker_ne"], cfg.get("kicker_en"))
                kp, kpad = data["kicker_sprite"]
                kt = ease_out_back((local_t - 0.15) / 0.50, overshoot=1.2)
                ka = ease_out_cubic((local_t - 0.15) / 0.30)
                kx = (WIDTH - (kp.width - kpad * 2)) // 2 - kpad
                ky = cfg.get("kicker_y", 232) - kpad + (1.0 - kt) * 32.0
                paste_clamped(frame, kp, kx, ky, alpha=ka)

            # Kinetic Nepali headline lines + English subtitle
            hy = cfg.get("headline_y", 330)
            for li, line in enumerate(cfg.get("headline_lines_ne", [])):
                delay = 0.25 + li * 0.14
                lt = ease_out_cubic((local_t - delay) / 0.45)
                t_img = self.txt.render(line, cfg.get("headline_size", 68), color_rgb=WHITE, script="ne", bold=True, max_width=940, shadow=True)
                paste_clamped(frame, t_img, (WIDTH - t_img.width) // 2, hy + (1.0 - lt) * 30.0, alpha=lt)
                hy += t_img.height + 16

            if cfg.get("subtitle_en"):
                delay = 0.45
                st = ease_out_cubic((local_t - delay) / 0.45)
                s_img = self.txt.render(cfg["subtitle_en"], 33, color_rgb=GOLD_SOFT, script="en", bold=True, max_width=920, shadow=True)
                paste_clamped(frame, s_img, (WIDTH - s_img.width) // 2, hy + 10 + (1.0 - st) * 20.0, alpha=st)

            # Staggered infographic benefit cards (e.g., Scene 2)
            if data.get("card_sprites"):
                cy = cfg.get("cards_start_y", 525)
                for ci, (card_cfg, (cp, cpad)) in enumerate(zip(cfg["cards"], data["card_sprites"])):
                    delay = float(card_cfg.get("appear_at", 0.5 + ci * 0.75))
                    ct = ease_out_back((local_t - delay) / 0.55, overshoot=1.15)
                    ca = ease_out_cubic((local_t - delay) / 0.28)
                    slide_dir = -1.0 if ci % 2 == 0 else 1.0
                    cx = (WIDTH - (cp.width - cpad * 2)) // 2 - cpad + slide_dir * (1.0 - ct) * 140.0
                    paste_clamped(frame, cp, cx, cy - cpad, alpha=ca)
                    cy += (cp.height - cpad * 2) + 22

            # Optional bottom caption banner
            if cfg.get("bottom_caption_ne"):
                by = cfg.get("bottom_caption_y", 1565)
                bt = ease_out_cubic((local_t - 0.35) / 0.45)
                bn = self.txt.render(cfg["bottom_caption_ne"], 46, color_rgb=WHITE, script="ne", bold=True, max_width=940, shadow=True)
                paste_clamped(frame, bn, (WIDTH - bn.width) // 2, by + (1.0 - bt) * 24.0, alpha=bt)
                if cfg.get("bottom_caption_en"):
                    be = self.txt.render(cfg["bottom_caption_en"], 29, color_rgb=GOLD_SOFT, script="en", bold=True, max_width=920, shadow=True)
                    paste_clamped(frame, be, (WIDTH - be.width) // 2, by + bn.height + 16 + (1.0 - bt) * 24.0, alpha=bt)
            return frame

        if cfg["type"] == "product_showcase":
            frame = data["bg_static"].copy()
            self._draw_motes(frame, global_t, intensity=0.75)
            self._draw_top_brand_pill(frame, alpha=1.0)

            # Section header above phone
            ht = ease_out_cubic(local_t / 0.40)
            h_ne = self.txt.render(cfg["headline_ne"], 54, color_rgb=WHITE, script="ne", bold=True, max_width=940, shadow=True)
            h_en = self.txt.render(cfg["subtitle_en"], 30, color_rgb=GOLD_SOFT, script="en", bold=True, max_width=920, shadow=True)
            paste_clamped(frame, h_ne, (WIDTH - h_ne.width) // 2, 220 + (1.0 - ht) * 24.0, alpha=ht)
            paste_clamped(frame, h_en, (WIDTH - h_en.width) // 2, 220 + h_ne.height + 12 + (1.0 - ht) * 24.0, alpha=ht)

            # Find active spotlight beat
            active_beat = None
            active_idx = None
            beat_alpha = 0.0
            for bi, beat in enumerate(cfg.get("spotlights", [])):
                s0, s1 = float(beat["start"]), float(beat["end"])
                if s0 <= local_t <= s1:
                    active_beat = beat
                    active_idx = bi
                    fade_in = ease_out_cubic((local_t - s0) / 0.30)
                    fade_out = ease_out_cubic((s1 - local_t) / 0.25)
                    beat_alpha = min(fade_in, fade_out)
                    break

            phone = data["phone"]
            pulse = 0.5 + 0.5 * math.sin(local_t * 6.0)
            phone_img = phone.render_with_spotlight(
                rect_norm=active_beat["rect"] if active_beat else None,
                pulse=pulse,
                alpha=beat_alpha,
            )

            # Phone spring entrance + gentle float
            enter = ease_out_back(local_t / 0.65, overshoot=1.08)
            float_y = 5.0 * math.sin(local_t * 1.8)
            px = (WIDTH - phone.cw) // 2
            py = 345 + (1.0 - enter) * 180.0 + float_y
            paste_clamped(frame, phone_img, px, py, alpha=ease_out_cubic(local_t / 0.30))

            # Peeking Nepte mascot pointing toward the Dashboard on the bottom-left (kept clear of callout card)
            if self.nepte_cameo is not None:
                if "nepte_small" not in data:
                    ratio = 255.0 / self.nepte_cameo.width
                    data["nepte_small"] = self.nepte_cameo.resize((255, round(self.nepte_cameo.height * ratio)), Image.Resampling.LANCZOS)
                nt = ease_out_back((local_t - 0.35) / 0.55, overshoot=1.18)
                bob = 5.0 * math.sin(local_t * 2.6)
                nx = -12 + (1.0 - nt) * (-160.0)
                ny = 1210 + bob
                paste_clamped(frame, data["nepte_small"], nx, ny, alpha=ease_out_cubic((local_t - 0.35) / 0.25))

            # Active infographic callout card cleanly below phone and Nepte
            if active_idx is not None:
                cp, cpad = data["callout_sprites"][active_idx]
                s0 = float(active_beat["start"])
                ct = ease_out_back((local_t - s0) / 0.40, overshoot=1.18)
                cx = (WIDTH - (cp.width - cpad * 2)) // 2 - cpad
                cy = 1520 - cpad + (1.0 - ct) * 42.0
                paste_clamped(frame, cp, cx, cy, alpha=beat_alpha)

            return frame

        if cfg["type"] == "route_map_showcase":
            frame = data["bg_static"].copy()
            self._draw_motes(frame, global_t, intensity=0.72)
            self._draw_top_brand_pill(frame, alpha=1.0)

            # Section header above map frame
            ht = ease_out_cubic(local_t / 0.40)
            h_ne = self.txt.render(cfg["headline_ne"], 54, color_rgb=WHITE, script="ne", bold=True, max_width=940, shadow=True)
            h_en = self.txt.render(cfg["subtitle_en"], 30, color_rgb=GOLD_SOFT, script="en", bold=True, max_width=920, shadow=True)
            paste_clamped(frame, h_ne, (WIDTH - h_ne.width) // 2, 206 + (1.0 - ht) * 24.0, alpha=ht)
            paste_clamped(frame, h_en, (WIDTH - h_en.width) // 2, 206 + h_ne.height + 10 + (1.0 - ht) * 24.0, alpha=ht)

            # Smooth camera keyframes across spotlight beats (starts wide, glides smoothly stop-to-stop)
            beats = cfg.get("spotlights", [])
            cam_cx, cam_cy, cam_zoom = 0.55, 0.50, 1.05
            active_beat = None
            active_idx = None
            beat_alpha = 0.0
            elev_progress = 0.0

            if beats:
                # Build camera waypoints: initial overview -> each beat's center/zoom
                prev_cx, prev_cy, prev_z, prev_e = 0.54, 0.50, 1.04, 0.0
                for bi, beat in enumerate(beats):
                    s0, s1 = float(beat["start"]), float(beat["end"])
                    r = beat["rect"]
                    tcx = float(beat.get("cam_cx", (r[0] + r[2]) * 0.5))
                    tcy = float(beat.get("cam_cy", (r[1] + r[3]) * 0.5))
                    tz = float(beat.get("zoom", 1.50))
                    te = float(beat.get("elevation_index", bi + 1))

                    glide_start = max(0.0, s0 - 0.35)
                    glide_end = s0 + 0.35
                    if local_t < glide_start:
                        cam_cx, cam_cy, cam_zoom, elev_progress = prev_cx, prev_cy, prev_z, prev_e
                        break
                    if local_t <= glide_end:
                        gu = ease_in_out_cubic((local_t - glide_start) / max(0.001, glide_end - glide_start))
                        cam_cx = prev_cx + (tcx - prev_cx) * gu
                        cam_cy = prev_cy + (tcy - prev_cy) * gu
                        cam_zoom = prev_z + (tz - prev_z) * gu
                        elev_progress = prev_e + (te - prev_e) * gu
                        if local_t >= s0:
                            active_beat, active_idx = beat, bi
                            beat_alpha = ease_out_cubic((local_t - s0) / 0.28)
                        break
                    if local_t <= s1:
                        # Gentle living drift while holding on spotlight
                        hold_u = clamp01((local_t - glide_end) / max(0.001, s1 - glide_end))
                        cam_cx, cam_cy = tcx, tcy
                        cam_zoom = tz + 0.04 * hold_u
                        elev_progress = te
                        active_beat, active_idx = beat, bi
                        fade_in = ease_out_cubic((local_t - s0) / 0.28)
                        fade_out = ease_out_cubic((s1 - local_t) / 0.22)
                        beat_alpha = min(fade_in, fade_out)
                        break
                    prev_cx, prev_cy, prev_z, prev_e = tcx, tcy, tz + 0.04, te
                    cam_cx, cam_cy, cam_zoom, elev_progress = prev_cx, prev_cy, prev_z, prev_e

            pulse = 0.5 + 0.5 * math.sin(local_t * 6.0)
            map_card = data["map_card"]
            map_img = map_card.render(
                cam_cx=cam_cx,
                cam_cy=cam_cy,
                zoom=cam_zoom,
                rect_norm=active_beat["rect"] if active_beat else None,
                pulse=pulse,
                spot_alpha=beat_alpha,
                disclaimer_img=None,
            )
            enter = ease_out_back(local_t / 0.60, overshoot=1.06)
            mx = (WIDTH - map_card.cw) // 2
            my = 336 - map_card.pad + (1.0 - enter) * 120.0
            paste_clamped(frame, map_img, mx, my, alpha=ease_out_cubic(local_t / 0.30))

            # Animated Elevation Profile Card right beneath map viewer
            if "elev_base" in data:
                elev_img = self._render_elevation_overlay(
                    data["elev_base"], data["elev_pad"], data["elev_pts"], elev_progress, pulse=pulse
                )
                et = ease_out_cubic((local_t - 0.18) / 0.45)
                ex = (WIDTH - (elev_img.width - data["elev_pad"] * 2)) // 2 - data["elev_pad"]
                ey = 1010 - data["elev_pad"] + (1.0 - et) * 46.0
                paste_clamped(frame, elev_img, ex, ey, alpha=et)

            # Peeking Nepte mascot + quick-stats note card pointing right
            if self.nepte_cameo is not None:
                if "nepte_map_cameo" not in data:
                    ratio = 218.0 / self.nepte_cameo.width
                    data["nepte_map_cameo"] = self.nepte_cameo.resize((218, round(self.nepte_cameo.height * ratio)), Image.Resampling.LANCZOS)
                nt = ease_out_back((local_t - 0.32) / 0.55, overshoot=1.16)
                bob = 4.0 * math.sin(local_t * 2.5)
                nx = 32 + (1.0 - nt) * (-170.0)
                ny = 1252 + bob
                paste_clamped(frame, data["nepte_map_cameo"], nx, ny, alpha=ease_out_cubic((local_t - 0.32) / 0.25))

            if "nepte_note" in data:
                np_img, np_pad = data["nepte_note"]
                nnt = ease_out_cubic((local_t - 0.42) / 0.45)
                paste_clamped(frame, np_img, 276 - np_pad + (1.0 - nnt) * 60.0, 1300 - np_pad, alpha=nnt)

            # Active bilingual route-stop callout card cleanly below Nepte cameo
            if active_idx is not None:
                cp, cpad = data["callout_sprites"][active_idx]
                s0 = float(active_beat["start"])
                ct = ease_out_back((local_t - s0) / 0.38, overshoot=1.16)
                cx = (WIDTH - (cp.width - cpad * 2)) // 2 - cpad
                cy = 1492 - cpad + (1.0 - ct) * 38.0
                paste_clamped(frame, cp, cx, cy, alpha=beat_alpha)

            # Clean map disclaimer pill centered neatly below callout card (never covers map labels)
            if "disclaimer_badge" in data:
                db = data["disclaimer_badge"]
                paste_clamped(frame, db, (WIDTH - db.width) // 2, 1672, alpha=ease_out_cubic((local_t - 0.30) / 0.35))

            return frame

        if cfg["type"] == "feature_grid":
            frame = data["bg_static"].copy()
            self._draw_motes(frame, global_t, intensity=0.78)
            self._draw_top_brand_pill(frame, alpha=1.0)

            ht = ease_out_cubic(local_t / 0.40)
            h_ne = self.txt.render(cfg["headline_ne"], 54, color_rgb=WHITE, script="ne", bold=True, max_width=940, shadow=True)
            h_en = self.txt.render(cfg["subtitle_en"], 30, color_rgb=GOLD_SOFT, script="en", bold=True, max_width=920, shadow=True)
            paste_clamped(frame, h_ne, (WIDTH - h_ne.width) // 2, 212 + (1.0 - ht) * 24.0, alpha=ht)
            paste_clamped(frame, h_en, (WIDTH - h_en.width) // 2, 212 + h_ne.height + 12 + (1.0 - ht) * 24.0, alpha=ht)

            # Determine active spotlight tile
            beats = cfg.get("spotlights", [])
            active_beat = None
            active_idx = None
            beat_alpha = 0.0
            for bi, beat in enumerate(beats):
                s0, s1 = float(beat["start"]), float(beat["end"])
                if s0 <= local_t <= s1:
                    active_beat = beat
                    active_idx = bi
                    fade_in = ease_out_cubic((local_t - s0) / 0.26)
                    fade_out = ease_out_cubic((s1 - local_t) / 0.22)
                    beat_alpha = min(fade_in, fade_out)
                    break

            active_tile = int(active_beat.get("tile_index", active_idx)) if active_beat is not None else -1
            pulse = 0.5 + 0.5 * math.sin(local_t * 6.0)

            # Draw 2x2 grid centered nicely at y=390
            tile_w, tile_h = 446, 304
            gap_x, gap_y = 28, 28
            grid_x0 = (WIDTH - (tile_w * 2 + gap_x)) // 2
            grid_y0 = 392
            for ti, (norm_p, act_p, tpad) in enumerate(data["tile_pairs"][:4]):
                col = ti % 2
                row = ti // 2
                t_delay = 0.16 + ti * 0.14
                tt = ease_out_back((local_t - t_delay) / 0.48, overshoot=1.14)
                ta = ease_out_cubic((local_t - t_delay) / 0.28)
                tx = grid_x0 + col * (tile_w + gap_x)
                ty = grid_y0 + row * (tile_h + gap_y) + (1.0 - tt) * 44.0

                is_active = (ti == active_tile and beat_alpha > 0.05)
                if is_active:
                    # Subtle scale pop + golden aura behind active tile
                    scale = 1.0 + 0.025 * beat_alpha * (0.7 + 0.3 * pulse)
                    sw = round(act_p.width * scale)
                    sh = round(act_p.height * scale)
                    spr = act_p.resize((sw, sh), Image.Resampling.LANCZOS)
                    paste_clamped(frame, spr, tx - tpad - (sw - act_p.width) // 2, ty - tpad - (sh - act_p.height) // 2, alpha=ta)
                else:
                    dim_a = ta * (0.76 if active_tile >= 0 else 1.0)
                    paste_clamped(frame, norm_p, tx - tpad, ty - tpad, alpha=dim_a)

            # Peeking Nepte mascot + quick note cleanly beneath grid (y=1100)
            if self.nepte_cameo is not None:
                if "nepte_grid_cameo" not in data:
                    ratio = 225.0 / self.nepte_cameo.width
                    data["nepte_grid_cameo"] = self.nepte_cameo.resize((225, round(self.nepte_cameo.height * ratio)), Image.Resampling.LANCZOS)
                nt = ease_out_back((local_t - 0.35) / 0.55, overshoot=1.16)
                bob = 4.5 * math.sin(local_t * 2.5)
                paste_clamped(frame, data["nepte_grid_cameo"], 34 + (1.0 - nt) * (-170.0), 1142 + bob, alpha=ease_out_cubic((local_t - 0.35) / 0.25))

            if "nepte_note" in data:
                np_img, np_pad = data["nepte_note"]
                nnt = ease_out_cubic((local_t - 0.45) / 0.45)
                paste_clamped(frame, np_img, 282 - np_pad + (1.0 - nnt) * 60.0, 1200 - np_pad, alpha=nnt)

            # Active bilingual callout card at bottom (y=1470)
            if active_idx is not None and active_idx < len(data["callout_sprites"]):
                cp, cpad = data["callout_sprites"][active_idx]
                s0 = float(active_beat["start"])
                ct = ease_out_back((local_t - s0) / 0.36, overshoot=1.16)
                cx = (WIDTH - (cp.width - cpad * 2)) // 2 - cpad
                cy = 1478 - cpad + (1.0 - ct) * 38.0
                paste_clamped(frame, cp, cx, cy, alpha=beat_alpha)

            return frame

        if cfg["type"] == "journey_flow":
            frame = data["bg_static"].copy()
            self._draw_motes(frame, global_t, intensity=0.76)
            self._draw_top_brand_pill(frame, alpha=1.0)

            ht = ease_out_cubic(local_t / 0.40)
            h_ne = self.txt.render(cfg["headline_ne"], 54, color_rgb=WHITE, script="ne", bold=True, max_width=940, shadow=True)
            h_en = self.txt.render(cfg["subtitle_en"], 30, color_rgb=GOLD_SOFT, script="en", bold=True, max_width=920, shadow=True)
            paste_clamped(frame, h_ne, (WIDTH - h_ne.width) // 2, 212 + (1.0 - ht) * 24.0, alpha=ht)
            paste_clamped(frame, h_en, (WIDTH - h_en.width) // 2, 212 + h_ne.height + 12 + (1.0 - ht) * 24.0, alpha=ht)

            steps_cfg = cfg.get("steps", [])
            n_steps = len(steps_cfg)
            active_step = -1
            max_reached = -1
            for si, st in enumerate(steps_cfg):
                s0 = float(st["start"])
                s1 = float(st["end"])
                if local_t >= s0:
                    max_reached = si
                if s0 <= local_t <= s1:
                    active_step = si

            # Vertical progress rail on the left
            rail_x = 114
            step_h = 184
            gap_y = 32
            y0 = 396
            centers_y = [y0 + i * (step_h + gap_y) + step_h // 2 for i in range(n_steps)]
            pulse = 0.5 + 0.5 * math.sin(local_t * 6.0)

            rail_layer = Image.new("RGBA", (WIDTH, HEIGHT), (0, 0, 0, 0))
            dr = ImageDraw.Draw(rail_layer, "RGBA")
            if n_steps >= 2:
                dr.line([(rail_x, centers_y[0]), (rail_x, centers_y[-1])], fill=rgba(WHITE, 0.22), width=8)
                # Animated gold progress fill along rail
                prog_idx = 0.0
                for si, st in enumerate(steps_cfg):
                    s0 = float(st["start"])
                    if local_t >= s0:
                        if si == 0:
                            prog_idx = 0.0
                        else:
                            prev_s0 = float(steps_cfg[si - 1]["start"])
                            u_seg = ease_out_cubic((local_t - s0) / 0.45)
                            prog_idx = (si - 1) + u_seg
                whole = int(math.floor(prog_idx))
                frac = prog_idx - whole
                fill_y = centers_y[min(n_steps - 1, whole)]
                if whole + 1 < n_steps:
                    fill_y = centers_y[whole] + (centers_y[whole + 1] - centers_y[whole]) * frac
                if fill_y > centers_y[0]:
                    dr.line([(rail_x, centers_y[0]), (rail_x, fill_y)], fill=rgba(GOLD, 0.96), width=8)

            # Nodes on rail
            for si, cy in enumerate(centers_y):
                visited = si <= max_reached
                is_cur = si == active_step
                r = 34 if is_cur else 28
                if is_cur:
                    gr = 44 + 7 * pulse
                    dr.ellipse([rail_x - gr, cy - gr, rail_x + gr, cy + gr], fill=rgba(GOLD, 0.30 + 0.20 * pulse))
                dr.ellipse(
                    [rail_x - r, cy - r, rail_x + r, cy + r],
                    fill=rgba(GOLD, 1.0) if visited else rgba((20, 56, 44), 0.95),
                    outline=rgba(WHITE if is_cur else GOLD, 0.92 if visited else 0.45),
                    width=4 if is_cur else 3,
                )
            frame.alpha_composite(rail_layer)

            # Badge numerals inside rail nodes + Step cards on right
            for si, (st, (norm_p, act_p, spad)) in enumerate(zip(steps_cfg, data["step_pairs"])):
                cy = centers_y[si]
                visited = si <= max_reached
                badge_im = self.txt.render(
                    st.get("badge", f"०{si + 1}"), 26,
                    color_rgb=FOREST_DARK if visited else CREAM, script="ne", bold=True, max_width=52,
                )
                paste_clamped(frame, badge_im, rail_x - badge_im.width // 2, cy - badge_im.height // 2, alpha=1.0)

                s_appear = float(st.get("appear_at", max(0.0, float(st["start"]) - 0.15)))
                ct = ease_out_back((local_t - s_appear) / 0.48, overshoot=1.12)
                ca = ease_out_cubic((local_t - s_appear) / 0.26)
                cx = 196 + (1.0 - ct) * 90.0
                card_y = y0 + si * (step_h + gap_y)
                is_cur = (si == active_step)
                spr = act_p if is_cur else norm_p
                alpha_card = ca * (1.0 if (is_cur or active_step < 0 or visited) else 0.70)
                paste_clamped(frame, spr, cx - spad, card_y - spad, alpha=alpha_card)

            # Bottom Nepte cameo + note card cleanly below timeline (y=1395)
            if self.nepte_cameo is not None:
                if "nepte_flow_cameo" not in data:
                    ratio = 230.0 / self.nepte_cameo.width
                    data["nepte_flow_cameo"] = self.nepte_cameo.resize((230, round(self.nepte_cameo.height * ratio)), Image.Resampling.LANCZOS)
                nt = ease_out_back((local_t - 0.40) / 0.55, overshoot=1.15)
                bob = 4.5 * math.sin(local_t * 2.4)
                paste_clamped(frame, data["nepte_flow_cameo"], 36 + (1.0 - nt) * (-170.0), 1370 + bob, alpha=ease_out_cubic((local_t - 0.40) / 0.25))

            if "nepte_note" in data:
                np_img, np_pad = data["nepte_note"]
                nnt = ease_out_cubic((local_t - 0.50) / 0.45)
                paste_clamped(frame, np_img, 286 - np_pad + (1.0 - nnt) * 60.0, 1435 - np_pad, alpha=nnt)

            return frame

        if cfg["type"] == "comparison_card":
            frame = data["bg_static"].copy()
            self._draw_motes(frame, global_t, intensity=0.78)
            self._draw_top_brand_pill(frame, alpha=1.0)

            ht = ease_out_cubic(local_t / 0.40)
            h_ne = self.txt.render(cfg["headline_ne"], 54, color_rgb=WHITE, script="ne", bold=True, max_width=940, shadow=True)
            h_en = self.txt.render(cfg["subtitle_en"], 30, color_rgb=GOLD_SOFT, script="en", bold=True, max_width=920, shadow=True)
            paste_clamped(frame, h_ne, (WIDTH - h_ne.width) // 2, 212 + (1.0 - ht) * 24.0, alpha=ht)
            paste_clamped(frame, h_en, (WIDTH - h_en.width) // 2, 212 + h_ne.height + 12 + (1.0 - ht) * 24.0, alpha=ht)

            # Before & After side-by-side stat cards (y=396)
            bp, bpad = data["before_card"]
            ap, apad = data["after_card"]
            t_before = ease_out_back((local_t - 0.25) / 0.50, overshoot=1.12)
            t_after = ease_out_back((local_t - 0.85) / 0.55, overshoot=1.18)
            pulse = 0.5 + 0.5 * math.sin(local_t * 5.2)

            bx = 78 - bpad - (1.0 - t_before) * 110.0
            by = 396 - bpad
            paste_clamped(frame, bp, bx, by, alpha=ease_out_cubic((local_t - 0.25) / 0.28))

            # Animated subtle strike-through over old value once new card enters
            strike_u = ease_out_cubic((local_t - 1.10) / 0.40)
            if strike_u > 0.01:
                st_layer = Image.new("RGBA", (WIDTH, HEIGHT), (0, 0, 0, 0))
                ds = ImageDraw.Draw(st_layer, "RGBA")
                sx0, sy0 = 152, 578
                sx1, sy1 = 432, 526
                ds.line(
                    [(sx0, sy0), (sx0 + (sx1 - sx0) * strike_u, sy0 + (sy1 - sy0) * strike_u)],
                    fill=rgba((235, 92, 82), 0.90), width=10,
                )
                frame.alpha_composite(st_layer)

            # After card with subtle scale pulse
            ax = 574 - apad + (1.0 - t_after) * 110.0
            ay = 396 - apad
            a_alpha = ease_out_cubic((local_t - 0.85) / 0.28)
            if local_t > 1.4:
                sc = 1.0 + 0.016 * pulse
                sw, sh = round(ap.width * sc), round(ap.height * sc)
                spr = ap.resize((sw, sh), Image.Resampling.LANCZOS)
                paste_clamped(frame, spr, ax - (sw - ap.width) // 2, ay - (sh - ap.height) // 2, alpha=a_alpha)
            else:
                paste_clamped(frame, ap, ax, ay, alpha=a_alpha)

            # Center golden arrow badge
            arr_t = ease_out_back((local_t - 0.72) / 0.45, overshoot=1.3)
            arr = data["arrow_badge"]
            paste_clamped(
                frame, arr,
                (WIDTH - arr.width) // 2,
                540 + (1.0 - arr_t) * 28.0,
                alpha=ease_out_cubic((local_t - 0.72) / 0.22),
            )

            # Animated comparison bars panel (y=830)
            if "bars_panel_base" in data:
                base_p, pad_b = data["bars_panel_base"], data["bars_panel_pad"]
                b_panel = base_p.copy()
                db = ImageDraw.Draw(b_panel, "RGBA")
                bars = cfg.get("bars", [])
                bar_x0 = pad_b + 34
                bar_max_w = 872
                row_y0 = pad_b + 126
                row_step = 102
                for bi, bar in enumerate(bars[:3]):
                    b_start = float(bar.get("appear_at", 1.8 + bi * 0.9))
                    bu = ease_out_cubic((local_t - b_start) / 0.65)
                    ry = row_y0 + bi * row_step
                    lbl = self.txt.render(bar["label"], 26, color_rgb=CREAM, script="ne", bold=True, max_width=460)
                    val_txt = self.txt.render(bar["value_label"], 25, color_rgb=GOLD, script="en", bold=True, max_width=400)
                    b_panel.alpha_composite(lbl, (bar_x0, ry))
                    b_panel.alpha_composite(val_txt, (bar_x0 + bar_max_w - val_txt.width, ry + 2))

                    track_y = ry + 42
                    track_h = 30
                    # Baseline old-rate full bar
                    db.rounded_rectangle([bar_x0, track_y, bar_x0 + bar_max_w, track_y + track_h], radius=15, fill=rgba(WHITE, 0.14))
                    # Growing new flexible fee bar
                    frac = clamp01(float(bar.get("ratio", 0.5))) * bu
                    fw = max(28, round(bar_max_w * frac))
                    if bu > 0.01:
                        db.rounded_rectangle([bar_x0, track_y, bar_x0 + fw, track_y + track_h], radius=15, fill=rgba(GOLD, 0.96))

                pt = ease_out_cubic((local_t - 1.35) / 0.45)
                px = (WIDTH - (b_panel.width - pad_b * 2)) // 2 - pad_b
                py = 836 - pad_b + (1.0 - pt) * 44.0
                paste_clamped(frame, b_panel, px, py, alpha=pt)

            # Peeking Nepte cameo + note card at y=1360
            if self.nepte_cameo is not None:
                if "nepte_cmp_cameo" not in data:
                    ratio = 225.0 / self.nepte_cameo.width
                    data["nepte_cmp_cameo"] = self.nepte_cameo.resize((225, round(self.nepte_cameo.height * ratio)), Image.Resampling.LANCZOS)
                nt = ease_out_back((local_t - 0.50) / 0.55, overshoot=1.15)
                bob = 4.5 * math.sin(local_t * 2.5)
                paste_clamped(frame, data["nepte_cmp_cameo"], 34 + (1.0 - nt) * (-170.0), 1350 + bob, alpha=ease_out_cubic((local_t - 0.50) / 0.25))

            if "nepte_note" in data:
                np_img, np_pad = data["nepte_note"]
                nnt = ease_out_cubic((local_t - 0.60) / 0.45)
                paste_clamped(frame, np_img, 282 - np_pad + (1.0 - nnt) * 60.0, 1412 - np_pad, alpha=nnt)

            if "disclaimer_badge" in data:
                disc = data["disclaimer_badge"]
                paste_clamped(frame, disc, (WIDTH - disc.width) // 2, 1656, alpha=ease_out_cubic((local_t - 0.50) / 0.35))

            return frame

        if cfg["type"] == "end_card":
            frame = data["bg_static"].copy()
            self._draw_motes(frame, global_t, intensity=1.0)

            # Official crisp NepTrails white-text logo scaling in
            lt = ease_out_back(local_t / 0.60, overshoot=1.22)
            la = ease_out_cubic(local_t / 0.35)
            lw = max(1, round(self.logo_white.width * (0.78 + 0.22 * lt)))
            lh = max(1, round(self.logo_white.height * (0.78 + 0.22 * lt)))
            logo_scaled = self.logo_white.resize((lw, lh), Image.Resampling.LANCZOS)
            paste_clamped(frame, logo_scaled, (WIDTH - lw) // 2, 315 + (self.logo_white.height - lh) // 2, alpha=la)

            # Headline + tagline
            ht = ease_out_cubic((local_t - 0.25) / 0.45)
            h_ne = self.txt.render(cfg["headline_ne"], 56, color_rgb=WHITE, script="ne", bold=True, max_width=920, shadow=True)
            h_en = self.txt.render(cfg["subtitle_en"], 32, color_rgb=GOLD_SOFT, script="en", bold=True, max_width=900, shadow=True)
            paste_clamped(frame, h_ne, (WIDTH - h_ne.width) // 2, 835 + (1.0 - ht) * 26.0, alpha=ht)
            paste_clamped(frame, h_en, (WIDTH - h_en.width) // 2, 835 + h_ne.height + 18 + (1.0 - ht) * 26.0, alpha=ht)

            # Pulsing golden CTA pill
            cta_img, cta_pad = data["cta_pill"]
            ct = ease_out_back((local_t - 0.45) / 0.50, overshoot=1.2)
            pulse = 1.0 + 0.025 * math.sin(max(0.0, local_t - 0.9) * 5.0)
            cw = max(1, round(cta_img.width * pulse))
            ch = max(1, round(cta_img.height * pulse))
            cta_s = cta_img.resize((cw, ch), Image.Resampling.LANCZOS) if abs(pulse - 1.0) > 0.002 else cta_img
            paste_clamped(
                frame, cta_s,
                (WIDTH - cw) // 2,
                1055 - cta_pad + (1.0 - ct) * 35.0,
                alpha=ease_out_cubic((local_t - 0.45) / 0.30),
            )

            # Small sub-note
            if cfg.get("footer_ne"):
                ft = ease_out_cubic((local_t - 0.65) / 0.40)
                f_img = self.txt.render(cfg["footer_ne"], 32, color_rgb=CREAM, script="ne", bold=False, max_width=860)
                paste_clamped(frame, f_img, (WIDTH - f_img.width) // 2, 1215, alpha=ft * 0.92)

            # Mascots waving at bottom
            mt = ease_out_back((local_t - 0.35) / 0.55, overshoot=1.15)
            bob = 5.0 * math.sin(local_t * 2.5)
            if self.nepti_cameo is not None:
                paste_clamped(frame, self.nepti_cameo, 560, 1340 + (1.0 - mt) * 140.0 + bob, alpha=ease_out_cubic((local_t - 0.35) / 0.3))
            if self.nepte_cameo is not None:
                paste_clamped(frame, self.nepte_cameo, 215, 1390 + (1.0 - mt) * 140.0 - bob * 0.7, alpha=ease_out_cubic((local_t - 0.35) / 0.3))
            return frame

        raise ValueError("Unsupported scene type: " + str(cfg["type"]))

    def render_frame(self, global_t):
        # Determine active scene and optional transition overlap with previous scene
        active_idx = len(self.intervals) - 1
        for idx, start, end, _ in self.intervals:
            if start <= global_t < end:
                active_idx = idx
                break
        _, start, end, trans_dur = self.intervals[active_idx]
        local_t = global_t - start
        frame = self._render_scene(active_idx, local_t, global_t)

        # Blend smoothly from previous scene during transition_in window
        if active_idx > 0 and trans_dur > 0.001 and local_t < trans_dur:
            prev_idx, prev_start, _, _ = self.intervals[active_idx - 1]
            prev_frame = self._render_scene(prev_idx, global_t - prev_start, global_t)
            u = ease_in_out_cubic(local_t / trans_dur)
            trans_kind = self.scenes[active_idx].get("transition_kind", "crossfade")
            if trans_kind == "slide_up":
                composed = Image.blend(prev_frame.convert("RGB"), Image.new("RGB", (WIDTH, HEIGHT), FOREST_DARK), 0.35 * u).convert("RGBA")
                y_off = round((1.0 - u) * 260.0)
                paste_clamped(composed, frame, 0, y_off, alpha=clamp01(u * 1.25))
                frame = composed
            else:
                frame = Image.blend(prev_frame, frame, u)

        # Crisp top Reels progress bar
        prog = clamp01(global_t / max(0.001, self.duration))
        bar = Image.new("RGBA", (WIDTH, 10), rgba(WHITE, 0.18))
        db = ImageDraw.Draw(bar, "RGBA")
        if prog > 0.001:
            db.rectangle([0, 0, round(WIDTH * prog), 10], fill=rgba(GOLD, 0.96))
        frame.alpha_composite(bar, (0, 0))

        # Subtle intro & outro fade
        rgb = frame.convert("RGB")
        fade = min(ease_out_cubic(global_t / 0.25), ease_out_cubic((self.duration - global_t) / 0.40))
        if fade < 0.999:
            rgb = Image.blend(Image.new("RGB", (WIDTH, HEIGHT), FOREST_DARK), rgb, fade)
        return rgb


def collect_sfx_events(storyboard):
    events = []
    cursor = 0.0
    for idx, sc in enumerate(storyboard["scenes"]):
        if idx > 0:
            events.append({"time": max(0.0, cursor - 0.10), "kind": "whoosh"})
        if sc["type"] == "ken_burns":
            for card in sc.get("cards", []):
                events.append({"time": cursor + float(card.get("appear_at", 0.5)), "kind": "pop"})
        elif sc["type"] in ("product_showcase", "route_map_showcase", "feature_grid"):
            for beat in sc.get("spotlights", []):
                events.append({"time": cursor + float(beat["start"]), "kind": "pop"})
        elif sc["type"] == "journey_flow":
            for st in sc.get("steps", []):
                events.append({"time": cursor + float(st["start"]), "kind": "pop"})
        elif sc["type"] == "comparison_card":
            events.append({"time": cursor + 0.85, "kind": "pop"})
            for bar in sc.get("bars", []):
                events.append({"time": cursor + float(bar.get("appear_at", 2.0)), "kind": "pop"})
        elif sc["type"] == "end_card":
            events.append({"time": cursor + 0.15, "kind": "chime"})
        cursor += float(sc["duration"])
    return events


def inspect_reel(ffmpeg, final_mp4, out_dir, expected_duration, expected_frames, preview_times=None):
    probe = subprocess.run([ffmpeg, "-hide_banner", "-i", str(final_mp4)], capture_output=True, text=True)
    (out_dir / "media-info.txt").write_text(probe.stderr, encoding="utf-8")
    m = re.search(r"Duration: (\d+):(\d+):([\d.]+)", probe.stderr)
    if not m:
        raise ValueError("Could not read MP4 duration.")
    dur = int(m[1]) * 3600 + int(m[2]) * 60 + float(m[3])
    vline = next(line for line in probe.stderr.splitlines() if "Video:" in line)
    sz = re.search(r"\b(\d{3,5})x(\d{3,5})\b", vline)
    fps = re.search(r"([\d.]+) fps", vline)
    meta = {
        "duration_seconds": dur,
        "width": int(sz[1]),
        "height": int(sz[2]),
        "fps": float(fps[1]),
        "video_codec": re.search(r"Video: (\w+)", vline)[1],
        "audio_tracks": probe.stderr.count("Audio:"),
        "video_tracks": probe.stderr.count("Video:"),
    }
    if abs(dur - expected_duration) > 0.05 or meta["width"] != WIDTH or meta["height"] != HEIGHT or not meta["audio_tracks"]:
        raise ValueError(f"Output verification mismatch: {meta}")

    print("Verifying all decoded frames and audio...", flush=True)
    dec = subprocess.run([ffmpeg, "-v", "error", "-i", str(final_mp4), "-map", "0:v:0", "-f", "framemd5", "-"], check=True, capture_output=True, text=True)
    frames = [ln for ln in dec.stdout.splitlines() if ln.strip() and not ln.startswith("#")]
    if len(frames) != expected_frames:
        raise ValueError(f"Expected {expected_frames} frames, decoded {len(frames)}")
    meta["frames_decoded"] = len(frames)
    (out_dir / "decoded-frame-checksums.txt").write_text(dec.stdout, encoding="utf-8")
    subprocess.run([ffmpeg, "-v", "error", "-i", str(final_mp4), "-map", "0:a:0", "-f", "null", "-"], check=True, capture_output=True)

    # Extract 6 decoded stills across all 5 scenes + contact sheet
    sample_times = list(preview_times) if preview_times else [1.8, 6.2, 9.6, 11.4, 15.8, 19.0]
    sample_times = [min(expected_duration - 0.3, float(t)) for t in sample_times[:6]]
    for i, sec in enumerate(sample_times, 1):
        subprocess.run(
            [ffmpeg, "-v", "error", "-y", "-ss", f"{sec:.2f}", "-i", str(final_mp4), "-frames:v", "1", str(out_dir / f"preview-{i}.png")],
            check=True, capture_output=True,
        )

    # Build 3x2 review contact sheet
    tile_w, tile_h = 420, 747
    sheet = Image.new("RGB", (tile_w * 3 + 40, tile_h * 2 + 90), (236, 240, 236))
    draw = ImageDraw.Draw(sheet)
    for i, sec in enumerate(sample_times, 1):
        with Image.open(out_dir / f"preview-{i}.png") as im:
            thumb = im.resize((tile_w, tile_h), Image.Resampling.LANCZOS)
        col = (i - 1) % 3
        row = (i - 1) // 3
        x = 10 + col * (tile_w + 10)
        y = 10 + row * (tile_h + 40)
        sheet.paste(thumb, (x, y))
        draw.text((x + 12, y + tile_h + 8), f"Scene preview {i} ({sec:.1f}s)", fill=(23, 61, 50))
    sheet.save(out_dir / "reel-review-contact-sheet.png")
    save_json(out_dir / "video-info.json", meta)
    return meta


def run(storyboard_rel, output_rel, voice_path=None, previews_only=False):
    sb_path = local_path(ROOT, storyboard_rel)
    storyboard = json.loads(sb_path.read_text(encoding="utf-8"))
    out_dir = local_path(ROOT, output_rel)
    if not out_dir.is_relative_to(local_path(ROOT, "outputs")):
        raise ValueError("Exports must stay within outputs/.")
    mp4_name = storyboard.get("output_filename", "neptrails-reel.mp4")
    final_mp4 = out_dir / mp4_name
    if final_mp4.exists() and not previews_only:
        raise ValueError("Video already exists; choose a new --output-dir to preserve prior versions.")

    source_manifest = verify_character_assets()
    ffmpeg = find_ffmpeg()
    out_dir.mkdir(parents=True, exist_ok=True)
    renderer = StudioReelRenderer(storyboard, ffmpeg)

    if previews_only:
        draft_times = storyboard.get("draft_preview_times") or storyboard.get("preview_times") or [1.8, 6.4, 9.6, 11.4, 13.2, 15.8, 19.0]
        for i, sec in enumerate(draft_times, 1):
            t = min(renderer.duration - 0.2, float(sec))
            renderer.render_frame(t).save(out_dir / f"draft-preview-{i}.png")
        print(f"Saved {len(draft_times)} storyboard preview frames in " + str(out_dir), flush=True)
        return

    resolved_voice = None
    if voice_path:
        candidate_voice = Path(voice_path)
        if candidate_voice.is_file():
            resolved_voice = candidate_voice.resolve()
        else:
            resolved_voice = local_path(ROOT, voice_path)
            if not resolved_voice.is_file():
                raise ValueError(f"Voiceover WAV file not found: {voice_path}")

    print("Synthesizing soundtrack and synchronized UI SFX...", flush=True)
    music_wav = out_dir / "soundtrack.wav"
    sfx = collect_sfx_events(storyboard)
    audio_info = synthesize_reel_audio(
        music_wav,
        duration=renderer.duration,
        sfx_events=sfx,
        voice_wav=resolved_voice,
        bpm=float(storyboard.get("tempo_bpm", 104.0)),
    )
    if resolved_voice and resolved_voice.is_relative_to(ROOT.resolve()):
        audio_info["voice_track"] = resolved_voice.relative_to(ROOT.resolve()).as_posix()

    print(f"Rendering {renderer.total_frames} frames ({renderer.duration:.1f}s @ {FPS}fps) and encoding MP4...", flush=True)
    log_path = out_dir / "encode.log"
    cmd = [
        ffmpeg, "-hide_banner", "-loglevel", "error", "-y",
        "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{WIDTH}x{HEIGHT}", "-framerate", str(FPS),
        "-i", "pipe:0", "-i", str(music_wav),
        "-map", "0:v:0", "-map", "1:a:0",
        "-c:v", "libx264", "-preset", "fast", "-crf", "18", "-threads", "4",
        "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k",
        "-t", f"{renderer.duration:.3f}", "-movflags", "+faststart",
        str(final_mp4),
    ]
    with log_path.open("wb") as log_file:
        proc = subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=log_file)
        try:
            for f in range(renderer.total_frames):
                img = renderer.render_frame(f / FPS)
                proc.stdin.write(img.tobytes())
                if f % 120 == 0:
                    print(f"Rendered {f}/{renderer.total_frames} frames", flush=True)
            proc.stdin.close()
            rc = proc.wait()
        except Exception:
            try:
                proc.stdin.close()
            except OSError:
                pass
            proc.terminate()
            proc.wait()
            raise
    if rc != 0:
        raise ValueError("FFmpeg encoding failed; inspect encode.log")

    meta = inspect_reel(
        ffmpeg, final_mp4, out_dir, renderer.duration, renderer.total_frames,
        preview_times=storyboard.get("preview_times"),
    )
    verify_character_assets()
    manifest = {
        "timestamp_nst": datetime.now(NEPAL_TIME).isoformat(timespec="seconds"),
        "status": "Rendered for user review",
        "publication_authorized": False,
        "campaign_id": storyboard.get("campaign_id"),
        "title": storyboard.get("title"),
        "method": "Declarative multi-scene Studio Motion-Infographics Reel (reference-anchored 3D scene keyframes + real Dashboard UI phone showcase + FFmpeg HarfBuzz Nepali/English typography + procedural audio/SFX + FFmpeg H.264/AAC)",
        "storyboard_path": storyboard_rel,
        "storyboard_sha256": digest(sb_path),
        "renderer_path": "agent/reel_studio.py",
        "renderer_sha256": digest(Path(__file__)),
        "source_character_assets": source_manifest["assets"],
        "video": {**meta, "path": final_mp4.relative_to(ROOT).as_posix(), "bytes": final_mp4.stat().st_size, "sha256": digest(final_mp4)},
        "audio": {**audio_info, "path": music_wav.relative_to(ROOT).as_posix(), "sha256": digest(music_wav)},
        "voiceover_ready": True,
        "visual_review": "pending inspection of decoded contact sheet",
    }
    save_json(out_dir / "render-manifest.json", manifest)
    print("Saved " + str(final_mp4), flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("storyboard", help="Storyboard JSON path relative to Infographics")
    parser.add_argument("--output-dir", required=True, help="New version directory under outputs/")
    parser.add_argument("--voice", default=None, help="Optional 16-bit WAV voiceover track (Nepali or English)")
    parser.add_argument("--previews", action="store_true", help="Render 7 draft preview stills without encoding MP4")
    args = parser.parse_args()
    try:
        run(args.storyboard, args.output_dir, args.voice, args.previews)
    except (OSError, ValueError, KeyError, subprocess.CalledProcessError) as err:
        print(str(err), file=sys.stderr)
        sys.exit(2)
