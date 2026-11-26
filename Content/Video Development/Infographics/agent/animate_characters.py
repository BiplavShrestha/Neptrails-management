#!/usr/bin/env python3
"""Cross-platform local 2D articulated character renderer using Pillow and FFmpeg.

Free/open-source local rendering only. Preserves original reference pixels from
prepare_characters.py, animates Nepte and Nepti along a fictional mountain trail,
shapes Nepali Devanagari text via FFmpeg/HarfBuzz, and pipes raw RGB frames to
FFmpeg H.264/AAC.
"""
import argparse
import json
import math
import os
from pathlib import Path
import subprocess
import sys
import tempfile

from PIL import Image, ImageChops, ImageDraw


WIDTH = 1080
HEIGHT = 1920
FPS = 30
TOTAL_FRAMES = 450


def ease(value):
    x = min(1.0, max(0.0, value))
    return x * x * (3.0 - 2.0 * x)


def hex_rgba(code, alpha=1.0):
    return ((code >> 16) & 255, (code >> 8) & 255, code & 255, round(alpha * 255))


def lerp_rgb(c1, c2, t):
    return (
        round(c1[0] + (c2[0] - c1[0]) * t),
        round(c1[1] + (c2[1] - c1[1]) * t),
        round(c1[2] + (c2[2] - c1[2]) * t),
    )


def y_pil(y_cg):
    return HEIGHT - y_cg


def cubic_bezier(p0, p1, p2, p3, steps=48):
    points = []
    for i in range(steps + 1):
        t = i / steps
        mt = 1.0 - t
        x = (mt**3) * p0[0] + 3 * (mt**2) * t * p1[0] + 3 * mt * (t**2) * p2[0] + (t**3) * p3[0]
        y = (mt**3) * p0[1] + 3 * (mt**2) * t * p1[1] + 3 * mt * (t**2) * p2[1] + (t**3) * p3[1]
        points.append((x, y))
    return points


def quad_bezier(p0, p1, p2, steps=16):
    points = []
    for i in range(steps + 1):
        t = i / steps
        mt = 1.0 - t
        x = (mt**2) * p0[0] + 2 * mt * t * p1[0] + (t**2) * p2[0]
        y = (mt**2) * p0[1] + 2 * mt * t * p1[1] + (t**2) * p2[1]
        points.append((x, y))
    return points


# 3x3 homogeneous 2D affine matrix helpers
def mat_mul(a, b):
    return (
        (
            a[0][0] * b[0][0] + a[0][1] * b[1][0] + a[0][2] * b[2][0],
            a[0][0] * b[0][1] + a[0][1] * b[1][1] + a[0][2] * b[2][1],
            a[0][0] * b[0][2] + a[0][1] * b[1][2] + a[0][2] * b[2][2],
        ),
        (
            a[1][0] * b[0][0] + a[1][1] * b[1][0] + a[1][2] * b[2][0],
            a[1][0] * b[0][1] + a[1][1] * b[1][1] + a[1][2] * b[2][1],
            a[1][0] * b[0][2] + a[1][1] * b[1][2] + a[1][2] * b[2][2],
        ),
        (0.0, 0.0, 1.0),
    )


def mat_translate(tx, ty):
    return ((1.0, 0.0, tx), (0.0, 1.0, ty), (0.0, 0.0, 1.0))


def mat_scale(sx, sy):
    return ((sx, 0.0, 0.0), (0.0, sy, 0.0), (0.0, 0.0, 1.0))


def mat_rotate_ccw(radians):
    c = math.cos(radians)
    s = math.sin(radians)
    return ((c, -s, 0.0), (s, c, 0.0), (0.0, 0.0, 1.0))


def mat_apply(m, x, y):
    return (m[0][0] * x + m[0][1] * y + m[0][2], m[1][0] * x + m[1][1] * y + m[1][2])


def mat_inv(m):
    a, b, c = m[0]
    d, e, f = m[1]
    det = a * e - b * d
    if abs(det) < 1e-12:
        raise ValueError("Singular affine transform")
    inv_det = 1.0 / det
    ia = e * inv_det
    ib = -b * inv_det
    id_ = -d * inv_det
    ie = a * inv_det
    ic = -(ia * c + ib * f)
    if_ = -(id_ * c + ie * f)
    return ((ia, ib, ic), (id_, ie, if_), (0.0, 0.0, 1.0))


def find_font(latin=False):
    if sys.platform == "win32":
        win_fonts = Path(os.environ.get("WINDIR", r"C:\Windows")) / "Fonts"
        candidates = (
            [win_fonts / "segoeuib.ttf", win_fonts / "arialbd.ttf", win_fonts / "segoeui.ttf"]
            if latin
            else [win_fonts / "Nirmala.ttc", win_fonts / "mangal.ttf"]
        )
    elif sys.platform == "darwin":
        candidates = (
            [Path("/System/Library/Fonts/SFNS.ttf"), Path("/System/Library/Fonts/Helvetica.ttc")]
            if latin
            else [
                Path("/System/Library/Fonts/Supplemental/Devanagari Sangam MN.ttc"),
                Path("/System/Library/Fonts/Kohinoor.ttc"),
            ]
        )
    else:
        candidates = (
            [
                Path("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"),
                Path("/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf"),
            ]
            if latin
            else [
                Path("/usr/share/fonts/truetype/noto/NotoSansDevanagari-Regular.ttf"),
                Path("/usr/share/fonts/truetype/lohit-devanagari/Lohit-Devanagari.ttf"),
            ]
        )
    for path in candidates:
        if path.is_file():
            return path
    raise ValueError(f"Required local font missing (latin={latin}); checked {[str(p) for p in candidates]}")


def escape_ffmpeg_path(path):
    return str(path).replace("\\", "/").replace(":", "\\:").replace("'", "\\'")


def render_label_png(ffmpeg, text, size, ink=0x173D32, latin=False):
    """Render one shaped text label into a transparent RGBA image via FFmpeg/HarfBuzz."""
    font_path = find_font(latin=latin)
    strip_h = max(180, round(size * 2.8))
    baseline_y = round(strip_h * 0.68)
    hex_color = f"0x{ink:06X}"

    with tempfile.TemporaryDirectory(prefix="neptrails-label-") as tmp:
        tmp_dir = Path(tmp)
        text_file = tmp_dir / "label.txt"
        out_file = tmp_dir / "label.png"
        text_file.write_text(text, encoding="utf-8")

        vf = (
            f"drawtext=fontfile='{escape_ffmpeg_path(font_path)}':"
            f"textfile='label.txt':"
            f"fontsize={size}:"
            f"fontcolor={hex_color}:"
            f"x=(w-text_w)/2:"
            f"y={baseline_y}-ascent:"
            f"text_shaping=1"
        )
        cmd = [
            ffmpeg,
            "-hide_banner",
            "-loglevel",
            "error",
            "-y",
            "-f",
            "lavfi",
            "-i",
            f"color=c={hex_color}@0.0:s={WIDTH}x{strip_h},format=rgba",
            "-vf",
            vf,
            "-frames:v",
            "1",
            str(out_file),
        ]
        result = subprocess.run(cmd, cwd=tmp_dir, capture_output=True, text=True)
        if result.returncode != 0 or not out_file.is_file():
            raise ValueError(f"FFmpeg text rendering failed for {text!r}: {result.stderr.strip()}")
        with Image.open(out_file) as im:
            rgba = im.convert("RGBA")
        # Crop tightly horizontally while retaining exact baseline reference
        bbox = rgba.getbbox()
        if not bbox:
            return Image.new("RGBA", (1, 1), (0, 0, 0, 0)), 0, 0
        cropped = rgba.crop(bbox)
        return cropped, bbox[0], baseline_y - bbox[1]


def scale_alpha(image, alpha):
    if alpha >= 0.999:
        return image
    r, g, b, a = image.split()
    a = a.point(lambda v: round(v * alpha))
    return Image.merge("RGBA", (r, g, b, a))


class Puppet:
    def __init__(self, rig):
        self.rig = rig
        self.width = rig["width"]
        self.height = rig["height"]
        self.anchor = rig["anchor"]
        self.nominal_height = rig["nominal_height"]
        with Image.open(rig["body"]) as im:
            self.body = im.convert("RGBA")
        self.parts_by_name = {}
        self.images_by_name = {}
        for part in rig["parts"]:
            self.parts_by_name[part["name"]] = part
            with Image.open(part["path"]) as im:
                self.images_by_name[part["name"]] = im.convert("RGBA")
        # Source pixel (u, v) -> local CoreGraphics anchor-relative coords (x_cg, y_cg)
        ax, ay = self.anchor
        self.m_src_to_cg = (
            (1.0, 0.0, -ax),
            (0.0, -1.0, ay),
            (0.0, 0.0, 1.0),
        )
        self.m_cg_to_pil = (
            (1.0, 0.0, 0.0),
            (0.0, -1.0, float(HEIGHT)),
            (0.0, 0.0, 1.0),
        )

    def _composite_warped(self, canvas, image, m_src_to_pil):
        corners = [
            mat_apply(m_src_to_pil, 0.0, 0.0),
            mat_apply(m_src_to_pil, float(self.width), 0.0),
            mat_apply(m_src_to_pil, 0.0, float(self.height)),
            mat_apply(m_src_to_pil, float(self.width), float(self.height)),
        ]
        x0 = max(0, math.floor(min(c[0] for c in corners)) - 2)
        y0 = max(0, math.floor(min(c[1] for c in corners)) - 2)
        x1 = min(WIDTH, math.ceil(max(c[0] for c in corners)) + 2)
        y1 = min(HEIGHT, math.ceil(max(c[1] for c in corners)) + 2)
        if x1 <= x0 or y1 <= y0:
            return
        m_local = mat_mul(mat_translate(-float(x0), -float(y0)), m_src_to_pil)
        inv = mat_inv(m_local)
        coeffs = (inv[0][0], inv[0][1], inv[0][2], inv[1][0], inv[1][1], inv[1][2])
        warped = image.transform(
            (x1 - x0, y1 - y0),
            Image.Transform.AFFINE,
            coeffs,
            resample=Image.Resampling.BILINEAR,
        )
        canvas.alpha_composite(warped, (x0, y0))

    def draw(self, canvas, x, foot_y, height, time, phase, walking):
        gait = time * 2.0 * math.pi / 1.15 + phase
        scale = height / self.nominal_height
        bounce = walking * (4.0 + 7.0 * (1.0 - math.cos(gait * 2.0)) / 2.0)

        m_body = mat_mul(
            mat_translate(x, foot_y + bounce),
            mat_mul(mat_scale(scale, scale), mat_rotate_ccw(walking * 0.012 * math.sin(gait))),
        )
        m_body_pil = mat_mul(self.m_cg_to_pil, m_body)

        ax, ay = self.anchor
        wave_window = ease((time - 5.2) / 0.6) * (1.0 - ease((time - 9.0) / 0.7))

        for name in ("right_leg", "left_leg", "arm"):
            part = self.parts_by_name.get(name)
            im = self.images_by_name.get(name)
            if part is None or im is None:
                continue
            is_leg = "leg" in name
            side = 1.0 if name == "left_leg" else -1.0
            if is_leg:
                swing = side * math.sin(gait) * 0.205 * walking
            else:
                amp = 0.22 if self.rig["name"] == "nepti" else 0.085
                swing = 0.035 * math.sin(gait) * walking + wave_window * amp * math.sin((time - 5.2) * 7.5)

            px = part["pivot"][0] - ax
            py = ay - part["pivot"][1]
            theta = swing - part["rest_degrees"] * math.pi / 180.0
            lift = max(0.0, side * math.sin(gait)) * 8.0 * walking if is_leg else 0.0

            m_limb = mat_translate(0.0, lift)
            m_limb = mat_mul(m_limb, mat_translate(px, py))
            m_limb = mat_mul(m_limb, mat_rotate_ccw(theta))
            m_limb = mat_mul(m_limb, mat_scale(1.0, part["length_scale"]))
            m_limb = mat_mul(m_limb, mat_translate(-px, -py))

            m_full = mat_mul(m_body_pil, mat_mul(m_limb, self.m_src_to_cg))
            self._composite_warped(canvas, im, m_full)

        m_body_full = mat_mul(m_body_pil, self.m_src_to_cg)
        self._composite_warped(canvas, self.body, m_body_full)


class Scene:
    def __init__(self, rigs, ffmpeg):
        self.puppets = [Puppet(rig) for rig in rigs]
        self.sky_layer = self._build_sky_layer()
        self.clouds = {
            1.55: self._build_cloud(1.55),
            1.1: self._build_cloud(1.1),
            1.0: self._build_cloud(1.0),
        }
        self.mountains_layer, self.mountains_x0, self.mountains_y0 = self._build_mountains()
        self.pine_cache = {}
        for scale in (0.6, 0.73, 0.86):
            self.pine_cache[(scale, False)] = self._build_pine(scale, dark=False)
        for scale in (1.25, 1.5):
            self.pine_cache[(scale, True)] = self._build_pine(scale, dark=True)
        self.hill_layer, self.hill_y0 = self._build_hill_and_trail()
        self.fade_bg = Image.new("RGB", (WIDTH, HEIGHT), (0xE4, 0xEB, 0xD5))

        # Pre-render all shaped labels via FFmpeg/HarfBuzz once
        self.labels = {
            "brand": render_label_png(ffmpeg, "neptrails", 46, ink=0x173D32, latin=True),
            "intro1": render_label_png(ffmpeg, "साथ लागौँ,", 68, ink=0x173D32, latin=False),
            "intro2": render_label_png(ffmpeg, "यात्रा गरौँ।", 68, ink=0x173D32, latin=False),
            "wave": render_label_png(ffmpeg, "नेप्टे र नेप्टीसँग", 62, ink=0x173D32, latin=False),
            "end1": render_label_png(ffmpeg, "हरेक पाइलामा", 64, ink=0x173D32, latin=False),
            "end2": render_label_png(ffmpeg, "नयाँ कथा।", 64, ink=0x173D32, latin=False),
            "tagline": render_label_png(ffmpeg, "स्थानीय बाटो, आत्मीय साथ।", 40, ink=0x203D2D, latin=False),
        }
        self.shadows = {
            285: self._build_shadow(285),
            250: self._build_shadow(250),
        }

    def _build_shadow(self, wide):
        ss = 2
        pad = 12
        w = wide + pad * 2
        h = 44 + pad * 2
        layer = Image.new("RGBA", (w * ss, h * ss), (0, 0, 0, 0))
        d = ImageDraw.Draw(layer, "RGBA")
        cx, cy = w / 2.0, h / 2.0
        # Outer shadow ellipse (wide x 40)
        d.ellipse(
            [(cx - wide / 2.0) * ss, (cy - 20.0) * ss, (cx + wide / 2.0) * ss, (cy + 20.0) * ss],
            fill=hex_rgba(0x3B4A33, 0.17),
        )
        # Inner shadow ellipse (wide*0.70 x 25) composited separately for smooth buildup
        inner = Image.new("RGBA", (w * ss, h * ss), (0, 0, 0, 0))
        di = ImageDraw.Draw(inner, "RGBA")
        di.ellipse(
            [(cx - wide * 0.35) * ss, (cy - 12.5) * ss, (cx + wide * 0.35) * ss, (cy + 12.5) * ss],
            fill=hex_rgba(0x3B4A33, 0.15),
        )
        layer.alpha_composite(inner)
        return layer.resize((w, h), Image.Resampling.LANCZOS), w // 2, h // 2

    def _build_sky_layer(self):
        c0 = (0x8C, 0xCA, 0xD7)
        c1 = (0xD9, 0xEA, 0xD9)
        c2 = (0xFF, 0xF0, 0xCC)
        grad_end = HEIGHT - 750  # 1170
        mid = grad_end * 0.65
        strip = Image.new("RGB", (1, HEIGHT))
        px = strip.load()
        for y in range(HEIGHT):
            if y <= mid:
                col = lerp_rgb(c0, c1, y / mid)
            elif y <= grad_end:
                col = lerp_rgb(c1, c2, (y - mid) / (grad_end - mid))
            else:
                col = c2
            px[0, y] = col
        sky = strip.resize((WIDTH, HEIGHT), Image.Resampling.NEAREST).convert("RGBA")

        # Draw sun & outer glow at 2x supersampling onto a local patch
        patch = Image.new("RGBA", (440, 440), (0, 0, 0, 0))
        d = ImageDraw.Draw(patch, "RGBA")
        # Outer glow: CG (789, 1532, 168, 168) -> PIL (789, 220, 957, 388)
        ox, oy = 770, 200
        d.ellipse([(789 - ox) * 2, (220 - oy) * 2, (957 - ox) * 2, (388 - oy) * 2], fill=hex_rgba(0xFFF4CA, 0.16))
        # Sun disc: CG (811, 1554, 124, 124) -> PIL (811, 242, 935, 366)
        d.ellipse([(811 - ox) * 2, (242 - oy) * 2, (935 - ox) * 2, (366 - oy) * 2], fill=hex_rgba(0xFFF4CA, 0.85))
        sun_smooth = patch.resize((220, 220), Image.Resampling.LANCZOS)
        sky.alpha_composite(sun_smooth, (ox, oy))
        return sky

    def _build_cloud(self, scale):
        ss = 2
        local_w, local_h = 200, 80
        out_w = max(1, round(local_w * scale))
        out_h = max(1, round(local_h * scale))
        canvas = Image.new("RGBA", (out_w * ss, out_h * ss), (0, 0, 0, 0))
        d = ImageDraw.Draw(canvas, "RGBA")
        k = scale * ss
        for px, py, pw, ph in ((0.0, 0.0, 190.0, 40.0), (35.0, 10.0, 85.0, 50.0), (95.0, 5.0, 80.0, 65.0)):
            x0 = px * k
            y0 = (local_h - (py + ph)) * k
            x1 = (px + pw) * k
            y1 = (local_h - py) * k
            d.ellipse([x0, y0, x1, y1], fill=hex_rgba(0xFFF8E4, 0.55))
        return canvas.resize((out_w, out_h), Image.Resampling.LANCZOS), local_h * scale

    def _build_mountains(self):
        # Covers CG x in [-110, 1200], CG y in [640, 1520]
        x_min, x_max = -110, 1200
        y_min, y_max = 640, 1520
        w = x_max - x_min
        h = y_max - y_min
        ss = 2
        layer = Image.new("RGBA", (w * ss, h * ss), (0, 0, 0, 0))
        d = ImageDraw.Draw(layer, "RGBA")

        def poly(points, color_hex):
            pts = [((px - x_min) * ss, (y_max - py) * ss) for px, py in points]
            d.polygon(pts, fill=hex_rgba(color_hex))

        poly([(-80, 1050), (72, 1290), (178, 1175), (330, 1460), (454, 1265), (584, 1370), (720, 1220), (877, 1495), (1050, 1250), (1170, 1370), (1190, 950)], 0x93B4B4)
        poly([(188, 1185), (330, 1460), (453, 1265), (392, 1304), (348, 1350), (326, 1316), (301, 1374), (273, 1305)], 0xF1F1E3)
        poly([(739, 1250), (877, 1495), (1050, 1250), (950, 1310), (905, 1390), (877, 1365), (853, 1400), (815, 1320)], 0xF5F0DD)
        poly([(330, 1460), (326, 1316), (348, 1350), (392, 1304), (453, 1265)], 0xCEDBD5)
        poly([(877, 1495), (877, 1365), (905, 1390), (950, 1310), (1050, 1250)], 0xCBDAD5)
        poly([(-80, 930), (90, 1180), (238, 1080), (395, 1255), (558, 1055), (733, 1188), (900, 1045), (1100, 1240), (1190, 820)], 0x6D9589)
        poly([(-100, 820), (110, 1020), (295, 969), (450, 1110), (624, 948), (815, 1040), (1100, 930), (1190, 650)], 0x527F68)
        return layer.resize((w, h), Image.Resampling.LANCZOS), x_min, HEIGHT - y_max

    def _build_pine(self, scale, dark):
        # Local CG bounds: x in [-64, 64], y in [-14, 218]
        x_min, x_max = -64.0, 64.0
        y_min, y_max = -14.0, 218.0
        out_w = max(1, round((x_max - x_min) * scale))
        out_h = max(1, round((y_max - y_min) * scale))
        ss = 2
        canvas = Image.new("RGBA", (out_w * ss, out_h * ss), (0, 0, 0, 0))
        d = ImageDraw.Draw(canvas, "RGBA")
        k = scale * ss

        def to_xy(lx, ly):
            return ((lx - x_min) * k, (y_max - ly) * k)

        trunk_col = hex_rgba(0x536044 if dark else 0x7C8B65)
        t0 = to_xy(-5, 140)
        t1 = to_xy(5, -10)
        d.rectangle([t0[0], t0[1], t1[0], t1[1]], fill=trunk_col)

        c_left = hex_rgba(0x214D3D if dark else 0x70927A)
        c_right = hex_rgba(0x315F45 if dark else 0x86A082)
        for j in range(4):
            yy = j * 39.0
            half = 60.0 - j * 11.0
            d.polygon([to_xy(-half, yy), to_xy(0, yy + 94), to_xy(half, yy)], fill=c_left)
            d.polygon([to_xy(0, yy), to_xy(0, yy + 94), to_xy(half, yy)], fill=c_right)

        sprite = canvas.resize((out_w, out_h), Image.Resampling.LANCZOS)
        anchor_x = -x_min * scale
        anchor_y = y_max * scale
        return sprite, anchor_x, anchor_y

    def _build_hill_and_trail(self):
        # Covers CG y in [0, 1020] -> PIL y in [900, 1920]
        y_max = 1020
        h = y_max
        ss = 2

        # Vertical gradient for the hill: CG y=950 (#789456) -> CG y=0 (#446949)
        c_top = (0x78, 0x94, 0x56)
        c_bot = (0x44, 0x69, 0x49)
        strip = Image.new("RGB", (1, h * ss))
        px = strip.load()
        for row in range(h * ss):
            y_cg = y_max - row / ss
            if y_cg >= 950:
                col = c_top
            elif y_cg <= 0:
                col = c_bot
            else:
                col = lerp_rgb(c_top, c_bot, (950.0 - y_cg) / 950.0)
            px[0, row] = col
        land_rgba = strip.resize((WIDTH * ss, h * ss), Image.Resampling.NEAREST).convert("RGBA")

        hill_pts = cubic_bezier((0, 810), (330, 1015), (730, 870), (1080, 850), steps=64)
        hill_pts.extend([(1080, 0), (0, 0)])
        hill_mask = Image.new("L", (WIDTH * ss, h * ss), 0)
        dm = ImageDraw.Draw(hill_mask)
        dm.polygon([(x * ss, (y_max - y) * ss) for x, y in hill_pts], fill=255)
        land_rgba.putalpha(hill_mask)

        # Winding dirt trail on top
        trail_pts = []
        trail_pts.extend(cubic_bezier((775, 900), (640, 850), (520, 823), (485, 700), steps=36))
        trail_pts.extend(cubic_bezier((485, 700), (270, 560), (260, 220), (-110, 0), steps=48)[1:])
        trail_pts.append((1135, 0))
        trail_pts.extend(cubic_bezier((1135, 0), (1040, 400), (565, 550), (650, 700), steps=48)[1:])
        trail_pts.extend(cubic_bezier((650, 700), (650, 790), (715, 850), (805, 900), steps=36)[1:])
        dt = ImageDraw.Draw(land_rgba, "RGBA")
        dt.polygon([(x * ss, (y_max - y) * ss) for x, y in trail_pts], fill=hex_rgba(0xD2B78A))

        return land_rgba.resize((WIDTH, h), Image.Resampling.LANCZOS), HEIGHT - y_max

    def _paste_clamped(self, canvas, sprite, x, y):
        sw, sh = sprite.size
        sx0 = max(0, -x)
        sy0 = max(0, -y)
        dx0 = max(0, x)
        dy0 = max(0, y)
        cw = min(sw - sx0, WIDTH - dx0)
        ch = min(sh - sy0, HEIGHT - dy0)
        if cw <= 0 or ch <= 0:
            return
        if sx0 == 0 and sy0 == 0 and cw == sw and ch == sh:
            canvas.alpha_composite(sprite, (dx0, dy0))
        else:
            canvas.alpha_composite(sprite.crop((sx0, sy0, sx0 + cw, sy0 + ch)), (dx0, dy0))

    def _draw_label(self, canvas, key, y_cg, alpha=1.0):
        if alpha <= 0.001:
            return
        img, x0, baseline_offset = self.labels[key]
        layer = scale_alpha(img, alpha)
        dy = round(y_pil(y_cg) - baseline_offset)
        self._paste_clamped(canvas, layer, x0, dy)

    def render_frame(self, t):
        canvas = self.sky_layer.copy()

        # Drifting clouds
        for x_cg, y_cg, scale in (
            (100.0 + t * 2.3, 1500.0, 1.55),
            (600.0 + t * 1.4, 1430.0, 1.1),
            (-70.0 + t * 2.7, 1320.0, 1.0),
        ):
            sprite, top_offset = self.clouds[scale]
            self._paste_clamped(canvas, sprite, round(x_cg), round(y_pil(y_cg) - top_offset))

        # Distant snow-capped mountains (slow parallax)
        self._paste_clamped(canvas, self.mountains_layer, round(self.mountains_x0 - t * 1.4), self.mountains_y0)

        # Midground pine line
        rem = math.fmod(t * 7.0, 94.0)
        for i in range(-2, 18):
            px = i * 94.0 - rem
            py = 835.0 + math.sin(i * 1.7) * 35.0
            scale = round(0.6 + ((i + 20) % 3) * 0.13, 2)
            sprite, ax, ay = self.pine_cache[(scale, False)]
            self._paste_clamped(canvas, sprite, round(px - ax), round(y_pil(py) - ay))

        # Hill and winding trail
        canvas.alpha_composite(self.hill_layer, (0, self.hill_y0))

        # Moving ground pebbles on trail (drawn onto a transparent overlay for proper alpha blending)
        pebble_top_y = HEIGHT - 500
        pebble_overlay = Image.new("RGBA", (WIDTH, 500), (0, 0, 0, 0))
        draw_pebbles = ImageDraw.Draw(pebble_overlay, "RGBA")
        pebble_col = hex_rgba(0x9A8C6E, 0.38)
        for i in range(29):
            xx = (i * 179.0 + 140.0 - t * 36.0) % 1000.0
            yy = ((i * 137) % 590) + 40.0
            if 145.0 < xx < 955.0 and yy < 470.0:
                pw = 14.0 + (i % 4) * 5.0
                ph = 4.0 + (i % 3) * 2.0
                py0 = y_pil(yy + ph) - pebble_top_y
                py1 = y_pil(yy) - pebble_top_y
                draw_pebbles.ellipse([xx, py0, xx + pw, py1], fill=pebble_col)
        canvas.alpha_composite(pebble_overlay, (0, pebble_top_y))

        # Foreground pine trees flanking the trail
        for i in range(4):
            sprite_l, ax_l, ay_l = self.pine_cache[(1.25, True)]
            self._paste_clamped(canvas, sprite_l, round(i * 200.0 - 125.0 - t * 12.0 - ax_l), round(y_pil(715.0 + (i % 2) * 50.0) - ay_l))
            sprite_r, ax_r, ay_r = self.pine_cache[(1.5, True)]
            self._paste_clamped(canvas, sprite_r, round(1050.0 + i * 200.0 - t * 12.0 - ax_r), round(y_pil(745.0 + (i % 2) * 35.0) - ay_r))

        # Character gait, pause, wave, and soft alpha-composited ground shadows
        pause = ease((t - 5.0) / 0.6) * (1.0 - ease((t - 9.2) / 0.8))
        walking = (1.0 - pause) * (1.0 - ease((t - 12.8) / 0.8))
        approach = ease(t / 5.0)
        resume = ease((t - 9.6) / 3.8)
        x1 = 385.0 + approach * 20.0 + resume * 25.0
        x2 = 792.0 + resume * 8.0
        y1 = 345.0 - approach * 24.0 - resume * 10.0
        y2 = 470.0 - approach * 20.0 - resume * 10.0
        size1 = 650.0 + approach * 30.0 + resume * 15.0
        size2 = 690.0 + approach * 20.0 + resume * 10.0

        for sx, sy, wide in ((x1, y1, 285), (x2, y2, 250)):
            shadow_img, sh_cx, sh_cy = self.shadows[wide]
            # Ellipse center in CG is (sx, sy + 3); convert to PIL
            self._paste_clamped(canvas, shadow_img, round(sx - sh_cx), round(y_pil(sy + 3.0) - sh_cy))

        # Draw Nepti (behind) then Nepte (foreground)
        self.puppets[1].draw(canvas, x=x2, foot_y=y2, height=size2, time=t, phase=1.0, walking=walking)
        self.puppets[0].draw(canvas, x=x1, foot_y=y1, height=size1, time=t, phase=0.0, walking=walking)

        # Foreground swaying grass stems and wildflowers (2x supersampled strip)
        fg_h = 220
        fg_top_y = HEIGHT - fg_h
        ss = 2
        fg_layer = Image.new("RGBA", (WIDTH * ss, fg_h * ss), (0, 0, 0, 0))
        draw_fg = ImageDraw.Draw(fg_layer, "RGBA")
        stem_col = hex_rgba(0x284E38)
        for i in range(14):
            left = i < 7
            fx = (i * 28.0 - 25.0) if left else (930.0 + (i - 7) * 27.0)
            fy = float((i * 31) % 130)
            sway = 8.0 * math.sin(t * 1.8 + i)
            pts = quad_bezier(
                (fx * ss, (y_pil(fy) - fg_top_y) * ss),
                ((fx + 10.0) * ss, (y_pil(fy + 30.0) - fg_top_y) * ss),
                ((fx + sway) * ss, (y_pil(fy + 60.0) - fg_top_y) * ss),
                steps=14,
            )
            draw_fg.line(pts, fill=stem_col, width=4 * ss)
            fcol = hex_rgba(0xEDB44D if i % 2 == 0 else 0xD6747C)
            tip_x, tip_y = fx + sway, y_pil(fy + 58.0) - fg_top_y
            draw_fg.ellipse(
                [(tip_x - 10.0) * ss, (tip_y - 10.0) * ss, (tip_x + 10.0) * ss, (tip_y + 10.0) * ss],
                fill=fcol,
            )
        canvas.alpha_composite(fg_layer.resize((WIDTH, fg_h), Image.Resampling.LANCZOS), (0, fg_top_y))

        # Brand & Nepali captions
        self._draw_label(canvas, "brand", y_cg=1772, alpha=0.90)
        intro = 1.0 - ease((t - 4.0) / 0.65)
        if intro > 0.001:
            self._draw_label(canvas, "intro1", y_cg=1665, alpha=intro)
            self._draw_label(canvas, "intro2", y_cg=1565, alpha=intro)
        wave_text = ease((t - 5.4) / 0.5) * (1.0 - ease((t - 9.2) / 0.5))
        if wave_text > 0.001:
            self._draw_label(canvas, "wave", y_cg=1635, alpha=wave_text)
        end_text = ease((t - 11.5) / 0.8)
        if end_text > 0.001:
            self._draw_label(canvas, "end1", y_cg=1665, alpha=end_text)
            self._draw_label(canvas, "end2", y_cg=1565, alpha=end_text)
        self._draw_label(canvas, "tagline", y_cg=174, alpha=0.92)

        rgb = canvas.convert("RGB")
        fade = min(ease(t / 0.3), ease((15.0 - t) / 0.45))
        if fade < 0.999:
            rgb = Image.blend(self.fade_bg, rgb, fade)
        return rgb


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("rigs_json")
    parser.add_argument("music_wav")
    parser.add_argument("output_dir")
    parser.add_argument("ffmpeg")
    parser.add_argument("--previews", action="store_true")
    args = parser.parse_args()

    rig_data = json.loads(Path(args.rigs_json).read_text(encoding="utf-8"))
    rigs = rig_data["rigs"]
    if [r["name"] for r in rigs] != ["nepte", "nepti"]:
        raise ValueError("Expected Nepte and Nepti in order")

    scene = Scene(rigs, args.ffmpeg)
    out = Path(args.output_dir)
    out.mkdir(parents=True, exist_ok=True)

    if args.previews:
        for idx, t in enumerate((1.0, 1.30, 1.6, 6.2, 6.45, 13.8), 1):
            scene.render_frame(t).save(out / f"pose-{idx}.png")
        print("Saved six pose previews", flush=True)
        return

    final = out / "neptrails-character-travel-15s.mp4"
    if final.exists():
        raise ValueError("Output exists; choose a fresh version")

    log_path = out / "encode.log"
    cmd = [
        args.ffmpeg,
        "-hide_banner",
        "-loglevel",
        "error",
        "-y",
        "-f",
        "rawvideo",
        "-pix_fmt",
        "rgb24",
        "-s",
        f"{WIDTH}x{HEIGHT}",
        "-framerate",
        str(FPS),
        "-i",
        "pipe:0",
        "-i",
        args.music_wav,
        "-map",
        "0:v:0",
        "-map",
        "1:a:0",
        "-c:v",
        "libx264",
        "-preset",
        "fast",
        "-crf",
        "19",
        "-threads",
        "4",
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "aac",
        "-b:a",
        "192k",
        "-t",
        "15",
        "-movflags",
        "+faststart",
        str(final),
    ]
    with log_path.open("wb") as log_file:
        proc = subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=log_file)
        try:
            for frame in range(TOTAL_FRAMES):
                img = scene.render_frame(frame / FPS)
                proc.stdin.write(img.tobytes())
                if frame % 90 == 0:
                    print(f"Animated {frame}/{TOTAL_FRAMES} frames", flush=True)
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
        raise ValueError("FFmpeg failed; inspect encode.log")
    print("Exported " + str(final), flush=True)


if __name__ == "__main__":
    main()
