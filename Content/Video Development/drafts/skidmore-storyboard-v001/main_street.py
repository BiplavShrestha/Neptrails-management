"""The original wide Main Street scene for the Skidmore storyboard."""

from math import cos, hypot, pi, sin
from random import Random
import re

INK = "#261622"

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


def illustrator(art):
    def outlined(d, fill, line=1.7):
        art.append(path(d, fill, INK, line))

    def flat(d, fill):
        art.append(path(d, fill, None))

    def ink(d, color=INK, line=1.32):
        art.append(mark(d, color, line))

    return outlined, flat, ink


def townsperson(x, y, scale, mirror, coat, cap, skin, kind=0, turn=0):
    """Small profiles and turned backs, with their own hard side light."""
    sway = (turn - .5) * (2 + kind)
    sx = -scale if mirror else scale
    art = [f'<g transform="translate({x} {y}) scale({sx} {scale})">']
    p, f, m = illustrator(art)

    if kind == 2:
        p("M-13-68Q-12-39-19-2l12 2 11-49L7-9l3 13 12-2Q21-30 22-64Z", "#554372")
        p("M-9-7l-11 2-6 7q6 3 20 1l2-4zM11-2q15-1 19 4v4H10Z", "#32253f", 1.2)
        p("M-6-117Q-31-113-30-91l-2 35 8 3 10-30-4 34q27 12 45-1l-2-28 11 19 8-4-10-38q-13-14-26-15Z", coat)
        f("M-12-109q-13 8-15 19l-4 33 7 5 11-36-4 38 14 2 6-62Z", "#95607f")
        f("M-29-56l-4 8 5 6 7-9zM35-62q3 10 8 8l4-3-5-7z", skin)
    elif kind == 1:
        p("M-16-58l-3 54 13 1L1-47l9 44 12-1-2-58Z", "#604771")
        p("M-7-6l-11 1-5 6 19 1 2-5zm16 2 10-1 9 4 1 4-17 1Z", "#382b4a", 1)
        p("M-3-118Q-24-113-25-102l-5 30-6 18 7 5 13-21 3-12-5 22q20 8 42 2l-4-31 9 16 7 14 6-3-8-27q-6-22-25-26Z", coat, 1.55)
        f("M-7-110q-13 2-17 17l-3 22-8 16 5 5 13-23 2-29 8 43 7 1-3-51z", "#be806d")
        f("M-34-57l-5 7 3 5 7-5zM37-64l-2 10 5 4 4-5-3-7Z", skin)
    else:
        p("M-10-60-13-6-6 0l10-48 7 44 9-1 2-53Z", "#59507f")
        p("M-13-6h8v7l-16 1-2-4zm23 1 9-1 9 4v6H11Z", "#3e2c4c", 1.1)
        p("M-6-119q-22 4-21 24l-6 32 7 3 12-29q-1 22-6 31 20 9 43-1l-1-26 9 23 8-4-9-32q-8-17-22-18Z", coat)
        f("M-11-113q-12 7-12 19l-7 31 5 3 11-29-3 32 12 2 6-57Z", "#98618a")
        f("M-32-65l-5 8 4 5 7-8zM31-65l4 9 7-3-3-7z", skin)
    m("M-9-79q13 4 23-1m-25 6 5 2m19-25 4 10m-25 70-1 9m19-10 3 8", "#ae7389", .95)
    art.append(f'<g transform="translate({sway:.2f} 0)">')
    if kind == 2:
        p("M-14-129q-6-12 2-23 21-10 30 9l1 14 8 9-11 2q-1 10-11 12-14 0-19-12Z", skin)
        f("M-16-142q13-14 28-8l5 13-11 2-8 8-1 14-10-8Z", "#865372")
        p("M-19-140q-3-14 14-20 15-3 23 9 5 8 0 18l-14 2-1-6-14 3z", cap, 1.4)
    elif kind == 1:
        p("M-15-128q-4-17 10-26 13-4 21 7l-1 12 10 6-2 4-8-1-3 13q-10 5-22-5z", skin, 1.25)
        f("M-14-143q13-12 25-7l5 9-10 2-5 18-2 5-8-2Z", "#a25e74")
        p("M-18-141q-1-20 17-21 23-1 23 16l13 3 1 4q-20 4-33 1z", cap, 1.4)
    else:
        p("M-15-130q-5-12 2-22 15-9 28 1l4 15 9 9-1 5-11-2-3 11q-6 6-19 2-6-4-9-14z", skin, 1.45)
        f("M-14-141q9-14 23-13l9 13-13 3-7 14 5 13q-13 0-17-15Z", "#a26675")
        p("M-18-140q0-13 14-20 18-2 25 12l-5 11-8-5-5 9-8 2-1 7-7-3Z", cap, 1.2)
    m("M10-134l6 1m-3 9 5 1m-20-6q-3-7 3-7m-4 9 3 2", "#553243", .93)
    art.append('</g></g>')
    return ''.join(art)


def gold_pickup():
    """The ochre cab, seen from further back with the front facing the curb."""
    art = ['<g id="ms-truck" transform="translate(47 631)">']
    p, f, m = illustrator(art)
    art.append(oval(198, 198, 155, 24, "#58446d"))
    p("M24 155q-5 35 12 52 21 17 45 0 15-12 13-37zM247 148q-13 30 2 51 12 17 40 9 18-5 18-36l-11-26Z", "#39273f", 2.5)
    art.append(oval(63, 185, 17, 22, "#725771", INK, 1.3))
    art.append(oval(273, 184, 19, 22, "#8a718d", INK, 1.2))
    art.append(oval(273, 184, 9, 10, "#493854", INK, 1.2))
    p("M6 132l9-27q18-15 42-20l57-9 35-47q8-14 31-15l75 6 50 58 58 3 22 13-10 50-19 13-48 8q-8-22-31-22-22-1-31 32l-152 10q-11-24-33-22-16 0-31 20H22L3 168Z", "#ba765a", 2.9)
    p("M114 78l37-50q18-17 43-11l56 8q24 15 51 55l-44-2-26-37-66-7-17 16-14 28z", "#f3b771", 2)
    p("M139 76l24-33 12-8 52 6-3 37Z", "#594576", 1.5)
    p("M237 44l16 3 36 34-53-2Z", "#493763", 1.55)
    f("M145 73q15-5 68-29l-4 16-37 17zM240 47l10 2 29 27-10-2Z", "#a082ae")
    f("M142 76l59-24 11 1-38 25zM251 58l22 15 8 4-14-3Z", "#d7a3b5")
    p("M14 110q19-12 53-20l69-12 25 5 129-3 80 0 19 12-72 14-148-6-39 3-87 22z", "#e1a363", 1.8)
    f("M18 112l51-17 67-12 37 3 152-1 47 0-43 8-147 0-42-2-91 29z", "#ffd28a")
    p("M12 124l34 5 86-23 36-6 150 7 70-12-4 15-63 17-161-9-115 33-37-6z", "#c58664", 1.6)
    f("M14 147l33 5 118-34 156 9 63-16-5 15-57 13-157-8-119 36-35-9z", "#ef9f68")
    f("M7 164l42 2 13-7q20-9 37 19l146-7q19-45 51-26l14 18 44-9 26-12-1-14-60 16-152-6-69 16-48 16z", "#7d526e")
    p("M1 142l34 7 2 12-33-2z", "#413145", 1.5)
    p("M5 145l19 4-2 8-18-4z", "#fce3ab", 1.05)
    p("M5 158l30 9-7 11-24-7z", "#9b7e92", 1.2)
    p("M237 78q2 30-1 61l-16 19-54 4-9-6q-4-31 4-58l6-17z", "none", 1.55)
    m("M200 116l23 1m-18 4 13 1m93 8 47-8m-26 11 27-6m-203 25 20 3 30-2", "#774764", 1.15)
    f("M299 87l2 6 7 1-7 2-2 6-2-6-7-2 7-1z", "#ffe5b4")
    art.append('</g>')
    return ''.join(art)


def make_main_street(progress: float = .5):
    """Return a 720 × 1280 SVG fragment, including a small acting hold."""
    rng = Random(19810710)
    art = ['''
      <defs>
        <filter id="ms-town-soft" x="-9%" y="-12%" width="118%" height="124%"><feGaussianBlur stdDeviation="1.8"/></filter>
        <filter id="ms-sun-soft" x="-25%" y="-25%" width="150%" height="150%"><feGaussianBlur stdDeviation="18"/></filter>
      </defs>
    ''']
    p, f, m = illustrator(art)

    art.append('<g id="ms-sky">')
    art.append(box(0, 0, 720, 1280, "#b3a5cf"))
    f("M0 0H720V597Q470 496 0 561Z", "#c6b5da")
    f("M0 31q261 31 720 1v106Q385 114 0 155Z", "#cfc2e2")
    f("M179 311q214-46 541-73v43q-247 12-366 71z", "#e0c2d3")
    f("M96 202q227-24 320-18-45 13-151 26z", "#d9bfd5")
    art.append('<g filter="url(#ms-sun-soft)">')
    art.append(oval(509, 393, 150, 141, "#f3b59a"))
    art.append(oval(515, 415, 78, 70, "#ffdea8"))
    art.append('</g>')
    f("M282 503q81-98 146-76 53-39 82-17 21-17 58 7l49-62 118 107v287H244Z", "#9484b3")
    f("M323 518q56-31 121-52 45-18 91-11t194 43v206H309Z", "#82679e")
    m("M0 134Q337 359 720 468M0 187Q287 400 720 481M0 146Q360 276 720 421", "#6b547a", 1.8)
    art.append('</g>')

    art.append('<g id="ms-road">')
    f("M0 735Q217 732 458 648L720 721V1280H0Z", "#716190")
    f("M0 907l407-219 102-21 165 45Q395 798 64 1085L0 1086Z", "#a382a5")
    f("M466 704Q348 730 189 801L0 892v73q241-154 466-261z", "#d59c9b")
    f("M480 715Q336 767 250 833Q114 953 0 1005v74Q221 829 480 715Z", "#dcb19d")
    f("M0 1004q243-143 358-205Q267 888 177 986 91 1057 0 1152Z", "#a8809f")
    f("M533 741q39 16 187 20v232q-103-95-330-88 82-63 143-164z", "#8f70a0")
    f("M0 1280v-132q189-175 336-220 204-62 384 57v295Z", "#645586")
    f("M0 1280v-61q191-150 393-192 164-24 327 48v205Z", "#594c7e")
    m("M-7 1135q150-142 365-231m91-199q-95 28-130 53m251-10q92 8 153 34", "#534368", 1.32)
    for _ in range(229):
        x, y = rng.randint(0, 720), rng.randint(706, 1279)
        if y < 975 or abs(x-360) > 125:
            length = rng.randint(2, 14)
            m(f"M{x} {y}l{length} {-rng.randint(0, 2)}", rng.choice(("#715c88", "#9075a0", "#9e7d9f", "#b78ca1")), rng.uniform(.48, 1.25))
    art.append('</g>')

    art.append('<g id="ms-town">')
    art.append('<g filter="url(#ms-town-soft)">')
    f("M425 576l43-39 24 19 53-35 50 26 41-31 91 36v159l-281-33z", "#87628b")
    f("M446 598l34-29 41 12 37-30 41 19 55-24 80 28-8 39-277 11Z", "#b47e92")
    f("M479 607h28v29h-28z M517 599h31v40h-31z M557 599h39v48h-39z M662 596h47v63h-47z", "#56436f")
    f("M479 606h28v7h-28z M517 600h31v8h-31z M557 600h39v13h-39z M662 596h47v13h-47z", "#c99a91")
    m("M570 660q13-123 9-249m-23 27 54 4m-29 6q77 33 146 42", "#61516f", 2.55)
    art.append('</g>')
    p("M-28 344l151-56 158 123 136 136 2 143L-31 860Z", "#8b596f", 2.6)
    p("M-28 336l150-56 166 124 144 142-11 15-152-133-148-121-151 61z", "#624264", 2.1)
    f("M-11 348l131-52 158 122 144 132-1 6-144-125-156-126-132 47z", "#edb685")
    f("M-39 355l160-46 8 479-166 70Z", "#b16c75")
    f("M-4 380l126-56 154 114 138 130 1 92Q209 636-42 729Z", "#d9927c")
    f("M-40 542l174-66 277 118 4 74-285 126-170 63Z", "#86548a")
    f("M-26 582l148-71 297 110v58L122 816l-146 48Z", "#75538b")
    f("M121 317l13 480 20-10-17-461z", "#d39a82")
    f("M166 361l8 414 9-4-6-402z", "#ab7383")
    for n in range(135):
        x = rng.randint(0, 375)
        lower = int(334 + x*.63)
        y = rng.randint(lower, int(820 - x*.37))
        k = rng.randint(3, 16)
        m(f"M{x} {y}l{k} {rng.randint(-2,2)}m-2 1v2", rng.choice(("#92617d", "#825480", "#b17179", "#e1a180")), rng.uniform(.5, 1.04))
    for n in range(5):
        x = 24 + n*69
        top = 404 + int(n**1.38*15)
        depth = 107 - n*15
        w = 47 - n*7
        p(f"M{x} {top}l{w} {w//3}v{depth}l{-w} {-w//3}z", "#604370")
        f(f"M{x+3} {top+5}l{w-7} {w//3}v{depth*.45:.2f}l{-w+7} {-w//3}z", "#8b75a3")
        m(f"M{x+4} {top+6}l{w-8} {w//3}v{depth-10}m{-w+10} {-depth*.59:.2f}l{w-13} {w//3}", "#e2a98f", 1.35)
    p("M-17 573l116-43 311 99 11 18-323-73-122 82z", "#e0a879", 2.1)
    p("M-21 647l119-71 315 74 0 14-316-60-120 84z", "#5f436d", 2)
    f("M-22 646l121-71 315 74 2 6-316-69-120 70z", "#f5c18a")
    for n in range(6):
        x = 112 + n*45
        top = 613 + int(n*7.2)
        height = 166 - n*24
        w = 33 - n*3
        p(f"M{x} {top}l{w} 8v{height}l{-w} {17-3*n}z", "#433358", 1.55)
        f(f"M{x+3} {top+3}l{w-6} 8v{height*.45:.2f}l{-w+6} 8z", "#a182a4")
        m(f"M{x+4} {top+5}l{w-7} 9v{height-9}m{-w+8} {-height*.68:.2f}l{w-12} 3", "#c18f97", 1.3)
    f("M-19 679l85-56v157l-81 58z", "#473451")
    f("M-14 685l76-49v58l-75 45z", "#664776")
    m("M-4 721l65-43m-9-31v133", "#aa7b90", 1.65)
    p("M-17 825q232-63 451-143l16 15Q201 782-12 868Z", "#9b7893", 1.4)
    f("M0 834q252-78 433-148l6 4Q188 785 0 847Z", "#c49a9e")
    m("M0 856q213-65 400-149m-211 54-7 18m95-46-5 14m63-33-3 9", "#6e5377", 1.55)

    p("M563 629l94-93 80 2v206l-182-29Z", "#815c86", 1.75)
    p("M548 627l109-109 75 8 5 20-69-3-108 94z", "#633e62", 1.6)
    f("M556 625l102-97 74 8 2 7-73-7-97 93z", "#cf8f83")
    f("M559 667l104-73 76 2v54l-72-5-110 51z", "#a9768e")
    p("M570 672l58-33 9 53-67 3zM646 627l46-23 15 90-63-7z", "#4d385c", 1.4)
    f("M574 673l51-31 4 22-56 17zM651 630l40-21 4 25-45 7z", "#9479a1")
    f("M546 708l180 26v26l-187-45z", "#987895")
    m("M555 712q37 11 169 40", "#d09b9b", 1.65)
    p("M662 735l-8-464 13-8 16 477z", "#624367", 1.9)
    f("M662 734l-7-462 8-3 7 460z", "#b57881")
    m("M627 310l81 10m-68-15 46 6m-17-29q-60-5-101-17", "#795577", 2.1)
    flex = sin(progress * 2.3) * 7
    p(f"M663 361q-36 {-10+flex:.2f} -69 3l5 19q31-12 67-4z", "#ae6f82", 1.25)
    f(f"M663 362q-37 {-8+flex:.2f} -67 3l2 5q30-10 66-4z", "#dda995")
    art.append('</g>')

    art.append('<g id="ms-extras">')
    for x, y, scale in [(470, 729, .43), (510, 733, .49), (546, 744, .56), (592, 762, .65), (610, 772, .56), (509, 776, .53), (468, 794, .63)]:
        art.append(oval(x + scale*9, y + 3, scale*30, scale*8, "#685278"))
    art.extend([
        townsperson(470, 729, .43, True, "#795579", "#5a436d", "#d18e8b", 1, progress),
        townsperson(510, 733, .49, True, "#a87781", "#624366", "#cd8b84", 0, progress),
        townsperson(546, 744, .56, True, "#716086", "#583e62", "#d89486", 2, progress),
        townsperson(592, 762, .65, True, "#685281", "#4f405f", "#c67e81", 0, progress),
        townsperson(610, 772, .56, True, "#ab737a", "#634464", "#d28b86", 1, progress),
        townsperson(509, 776, .53, False, "#a07884", "#584063", "#c68489", 2, progress),
        townsperson(468, 794, .63, True, "#6d4b75", "#70496c", "#cd8b81", 1, progress),
        townsperson(114, 762, .64, False, "#9a5e7b", "#633e60", "#da9b88", 0, progress),
        townsperson(175, 741, .43, False, "#70507d", "#4d3c60", "#c98885", 2, progress),
        townsperson(222, 706, .37, False, "#835682", "#573e62", "#c88483", 1, progress),
        '</g>',
        gold_pickup(),
    ])
    art.append('<g id="ms-foreground">')
    # Cropped, turned spectator for scale and an uneasy screen edge.
    p("M-40 878q57-22 102 8l32 75-16 159 35 160H-40Z", "#433455", 2.7)
    f("M-27 920q29-33 73-28l19 66-10 92 19 228H-28Z", "#574367")
    p("M-18 848q14-42 46-54 30-5 46 20l4 24-16 21-2 26-39 12-28-25Z", "#885576", 2.25)
    p("M-19 836q4-35 34-47 35-20 58 11l10 25-11 4-13-11-21 16-7 20-11-2-1 26-26-10Z", "#42304e", 2.3)
    f("M-10 822q31-36 64-27l15 17-9 8q-31-22-69 7z", "#774c75")
    f("M44 876q5-16 5-33l9-12 12 5-12 35-11 16Z", "#ad6e79")
    m("M69 872q-4 20-18 29m-35 3 24 8 21 24m-13 17q17 80 10 132", "#a26983", 1.65)
    m("M12 829l11-12m6 6 7-4m-23 26 9-9m49 100 4 13m-24-25 4 9m23 45 1 17", "#8d6381", 1.1)
    art.append('</g>')
    return ''.join(art)
