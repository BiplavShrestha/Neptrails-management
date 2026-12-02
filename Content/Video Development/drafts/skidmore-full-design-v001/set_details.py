"""Drawing helpers for the original full-story sets."""

from html import escape
from random import Random

from ink import box, mark, oval, path

INK = "#291c2d"


def flat(d, color):
    return path(d, color, None)


def inked(d, color, width=1.6, edge=INK):
    return path(d, color, edge, width)


def ticks(segments, color, width=1.25):
    return "".join(mark(d, color, width) for d in segments)


def glyph(x, y, words, size, color, family="Courier New", weight="700", tracking=1):
    return (f'<text x="{x}" y="{y}" fill="{color}" font-family="{family}" font-weight="{weight}" '
            f'font-size="{size}" letter-spacing="{tracking}">{escape(words)}</text>')


def group(body, transform="", attrs=""):
    return f'<g transform="{transform}" {attrs}>{body}</g>'


def specks(seed, count, bounds, colors, slope=0):
    rng = Random(seed)
    left, top, right, bottom = bounds
    marks = []
    for _ in range(count):
        x, y = rng.uniform(left, right), rng.uniform(top, bottom)
        length = rng.uniform(1.1, 6.4)
        d = f"M{x:.2f} {y:.2f}q{length*.4:.2f} {slope*length*.2:.2f} {length:.2f} {slope*length:.2f}"
        if length < 2:
            marks.append(oval(round(x, 2), round(y, 2), .8, .64, rng.choice(colors), None))
        else:
            marks.append(mark(d, rng.choice(colors), rng.uniform(.47, 1.5)))
    return "".join(marks)
