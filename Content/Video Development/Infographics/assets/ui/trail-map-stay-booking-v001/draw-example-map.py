"""Draw the fictional route and accommodation symbols for the NepTrails Reel."""
from pathlib import Path

import numpy as np
from contourpy import contour_generator
from PIL import Image, ImageDraw, ImageFont
from scipy.interpolate import CubicSpline


W, H = 1440, 1272
DARK = (20, 57, 46)
LIGHT = (255, 252, 234)
ROUTE = (191, 112, 27)
FONT = "/System/Library/Fonts/Supplemental/Arial Bold.ttf"
xx, yy = np.meshgrid(np.arange(W) / W, np.arange(H) / H)
relief = (
    0.68 * np.exp(-(((xx - 0.18) / 0.23) ** 2 + ((yy - 0.19) / 0.32) ** 2))
    + 0.59 * np.exp(-(((xx - 0.87) / 0.25) ** 2 + ((yy - 0.34) / 0.23) ** 2))
    + 0.79 * np.exp(-(((xx - 0.67) / 0.34) ** 2 + ((yy - 0.89) / 0.25) ** 2))
    + 0.09 * np.sin(21 * xx + 6 * yy) * np.sin(17 * yy - 3 * xx)
)
gy, gx = np.gradient(relief)
shade = np.clip(0.28 + relief * 0.47 - 74 * gx + 93 * gy, 0, 1)[..., None]
base = np.asarray((250, 245, 215)) * (1 - shade) + np.asarray((156, 188, 139)) * shade
base = np.clip(base + 0.55 * np.random.default_rng(18).standard_normal((H, W, 1)), 0, 255)
im = Image.fromarray(base.astype(np.uint8))
d = ImageDraw.Draw(im, "RGBA")
contours = contour_generator(z=relief)
for i, level in enumerate(np.arange(-0.025, 0.99, 0.026)):
    for path in contours.lines(level):
        d.line([tuple(p) for p in path], fill=(72, 115, 80, 67 if i % 5 == 0 else 27), width=3 if i % 5 == 0 else 2)


def curve(points):
    pts = np.asarray(points)
    xs, ys = pts.T
    ix = np.arange(len(pts))
    steps = np.linspace(0, ix[-1], (len(pts) - 1) * 22 + 1)
    return list(zip(CubicSpline(ix, xs)(steps), CubicSpline(ix, ys)(steps)))


river = curve([(-35, 764), (188, 662), (310, 728), (474, 662), (616, 588), (802, 626), (992, 520), (1205, 550), (1460, 473)])
d.line(river, fill=(242, 251, 219, 180), width=35, joint="curve")
d.line(river, fill=(95, 177, 182, 153), width=27, joint="curve")
d.line(river, fill=(227, 247, 232, 120), width=3, joint="curve")

route = curve([(200, 995), (347, 880), (366, 788), (528, 757), (636, 628), (669, 526), (761, 492), (792, 372), (917, 322), (1043, 202)])
d.line(route, fill=(255, 252, 224), width=23, joint="curve")
d.line(route, fill=(63, 74, 44, 230), width=17, joint="curve")
d.line(route, fill=ROUTE, width=11, joint="curve")


def font(size):
    return ImageFont.truetype(FONT, size)


def label(x, y, text, color):
    size = 38
    face = font(size)
    width = int(d.textlength(text, font=face)) + 84
    d.rounded_rectangle((x + 4, y + 5, x + width + 4, y + 70), 21, fill=(31, 56, 39, 55))
    d.rounded_rectangle((x, y, x + width, y + 65), 20, fill=LIGHT, outline=color, width=2)
    d.ellipse((x + 15, y + 15, x + 50, y + 50), fill=color)
    d.ellipse((x + 25, y + 25, x + 40, y + 40), fill=LIGHT)
    d.text((x + 62, y + 9), text, font=face, fill=DARK)
    return width


def connector(points):
    d.line(points, fill=(255, 251, 225, 235), width=13, joint="curve")
    d.line(points, fill=(70, 109, 82, 210), width=5, joint="curve")


for point, label_xy, word, color in [
    ((366, 804), (169, 699), "HOTEL", (28, 109, 78)),
    ((665, 546), (820, 531), "CAMPSITE", (31, 115, 123)),
    ((792, 372), (425, 293), "CAMP STAY", (144, 76, 44)),
]:
    x, y = point
    lx, ly = label_xy
    connector([(x, y), (lx + 32, ly + 32)])
    d.ellipse((x - 16, y - 16, x + 16, y + 16), fill=LIGHT, outline=DARK, width=4)
    label(lx, ly, word, color)

for x, y in [(200, 995), (1043, 202)]:
    d.ellipse((x - 22, y - 22, x + 22, y + 22), fill=LIGHT, outline=DARK, width=5)
    d.ellipse((x - 9, y - 9, x + 9, y + 9), fill=ROUTE)
d.rounded_rectangle((117, 1035, 400, 1105), radius=20, fill=DARK)
d.text((143, 1047), "TRAIL START", font=font(35), fill=LIGHT)
d.rounded_rectangle((938, 107, 1260, 174), radius=20, fill=DARK)
d.text((964, 117), "TRAIL FINISH", font=font(35), fill=LIGHT)
d.rounded_rectangle((476, 1102, 956, 1176), radius=21, fill=DARK)
d.line((510, 1138, 576, 1138), width=9, fill=(244, 172, 68))
d.text((600, 1118), "EXAMPLE ROUTE", font=font(37), fill=LIGHT)
im.save(Path(__file__).with_name("example-trail-stays-map.png"), optimize=True)
