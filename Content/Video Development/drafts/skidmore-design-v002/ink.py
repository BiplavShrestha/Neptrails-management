"""Variable-width filled pen ribbons shared by the cel artwork."""

from math import cos, hypot, pi, sin
import re

INK = "#170b08"

PATH_TOKEN = re.compile(r"[A-Za-z]|[-+]?(?:\d*\.\d+|\d+)")
OPERANDS = {"M": 2, "L": 2, "H": 1, "V": 1, "Q": 4, "C": 6}


def coordinates(d):
    """Flatten the small SVG command set used to draw the street."""
    tokens = PATH_TOKEN.findall(d)
    paths, points = [], []
    current = (0, 0)
    index = 0
    command = "M"
    while index < len(tokens):
        if tokens[index].isalpha():
            command = tokens[index]
            index += 1
        op = command.upper()
        if op == "Z":
            paths.append((points, True))
            current, points = points[0], []
            continue

        count = OPERANDS[op]
        v = [float(token) for token in tokens[index:index + count]]
        index += count
        x, y = current
        dx, dy = current if command.islower() else (0, 0)
        if op == "M":
            if points:
                paths.append((points, False))
            current = (v[0] + dx, v[1] + dy)
            points = [current]
            command = "l" if command.islower() else "L"
            continue
        if op == "H":
            knots = [(v[0] + dx, y)]
        elif op == "V":
            knots = [(x, v[0] + dy)]
        else:
            knots = [(vx + dx, vy + dy) for vx, vy in zip(v[::2], v[1::2])]
        control = [current, *knots]
        span = sum(hypot(x1 - x0, y1 - y0) for (x0, y0), (x1, y1) in zip(control, control[1:]))
        pieces = max(1 if len(knots) == 1 else 5, int(span / 10))
        for n in range(1, pieces + 1):
            progress = n / pieces
            row = control
            while len(row) > 1:
                row = [
                    (left[0] + (right[0] - left[0]) * progress, left[1] + (right[1] - left[1]) * progress)
                    for left, right in zip(row, row[1:])
                ]
            points.append(row[0])
        current = knots[-1]
    if points:
        paths.append((points, False))
    return paths


def ink_ribbon(points, closed, color, width):
    """Draw a filled pen trace with subtle pressure and registration changes."""
    if closed and points[-1] == points[0]:
        points = points[:-1]
    if len(points) < 2:
        return ""
    if closed:
        x0, y0 = points[-1]
        x1, y1 = points[0]
        inserts = int(hypot(x1 - x0, y1 - y0) / 10)
        points += [(x0 + (x1-x0)*n/(inserts+1), y0 + (y1-y0)*n/(inserts+1)) for n in range(1, inserts + 1)]

    left, right = [], []
    phase = (points[0][0] + points[0][1]) * .22
    for n, (x, y) in enumerate(points):
        px, py = points[n-1] if n or closed else points[n]
        qx, qy = points[(n+1) % len(points)] if closed else points[min(n+1, len(points)-1)]
        dx, dy = qx-px, qy-py
        length = hypot(dx, dy) or 1
        taper = 1 if closed or n not in (0, len(points)-1) else (.34 if len(points) > 2 else .73)
        broad = width * .5 * taper * (1 + .13*sin(.67*n+phase) + .08*sin(1.31*n))
        wobble = width * .11 * sin(.87*n+phase)
        left.append((x - dy/length*(broad+wobble), y + dx/length*(broad+wobble)))
        right.append((x + dy/length*(broad-wobble), y - dx/length*(broad-wobble)))
    trace = " ".join(f"{x:.2f},{y:.2f}" for x, y in [*left, *reversed(right)])
    return f'<polygon fill="{color}" points="{trace}"/>'


def mark(d, color=INK, width=1.32):
    return ''.join(ink_ribbon(points, closed, color, width) for points, closed in coordinates(d))


def path(d, color, edge=INK, width=1.5):
    fill = '' if color == 'none' else f'<path d="{d}" fill="{color}"/>'
    return fill if edge is None else fill + mark(d, edge, width)


def box(x, y, w, h, color, edge=None, width=1.4):
    return path(f'M{x} {y}h{w}v{h}h{-w}z', color, edge, width)


def oval(x, y, rx, ry, color, edge=None, width=1.25):
    fill = f'<ellipse cx="{x}" cy="{y}" rx="{rx}" ry="{ry}" fill="{color}"/>'
    if edge is None:
        return fill
    pts = [(x + cos(2 * pi * n / 40) * rx, y + sin(2 * pi * n / 40) * ry) for n in range(40)]
    return fill + ink_ribbon(pts, True, edge, width)


