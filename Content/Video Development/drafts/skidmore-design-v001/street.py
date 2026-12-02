"""Original Main Street and pickup set for an illustrated Skidmore design sheet."""

from html import escape
from math import cos, hypot, pi, sin
from random import Random
import re

INK = "#170b08"
CREAM = "#f5e6c7"
LAVENDER = "#b8b4d8"
COBALT = "#45539a"
SALMON = "#df8671"
GOLD = "#c99a52"
DEEP_BLUE = "#313866"
ROSE = "#bc604e"
WARM_SHADOW = "#965147"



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


def label(x, y, value, size, color=INK, spacing=2.2):
    return (f'<text x="{x}" y="{y}" fill="{color}" text-anchor="middle" font-family="Georgia, serif" '
            f'font-weight="bold" letter-spacing="{spacing}" font-size="{size}">{escape(value)}</text>')


def facade_window(x, y, w, h, shadow=False):
    dark, frame = (DEEP_BLUE, LAVENDER) if shadow else ("#44435e", CREAM)
    f = [box(x - 3, y - 3, w + 6, h + 6, frame, INK, .9), box(x, y, w, h, dark),
         path(f'M{x+2} {y+2}h{w-5}l{-w+5} {max(8, h*.68):.1f}z', COBALT, None),
         path(f'M{x+3} {y+h-9}l{w-6} -16v5l{-w+6} 16z', "#6876b3", None),
         mark(f'M{x+w*.48:.1f} {y+1}v{h-1} M{x} {y+h*.48:.1f}h{w}', frame, 1.65),
         path(f'M{x-7} {y+h+2}h{w+14}l-3 4h{-w-8}z', frame, INK, 1.0)]
    return ''.join(f)


def masonry(x, y, w, h, rng, tint=WARM_SHADOW, density=22):
    lines = []
    for _ in range(density):
        bx = rng.randint(x + 4, x + w - 26)
        by = rng.randint(y + 4, y + h - 9)
        length = rng.randint(5, 23)
        lines.append(mark(f'M{bx} {by}l{length} {rng.choice((-1, 0, 1))}m-3 1v{rng.randint(2, 5)}', tint, rng.uniform(.55, 1.05)))
    return ''.join(lines)


def window_display(x, y, w, h):
    return ''.join([
        box(x, y, w, h, "#282c53", INK, 2),
        path(f'M{x+3} {y+3}h{w-6}v12l{-w+6} {h*.54:.1f}z', "#5868a8", None),
        path(f'M{x+4} {y+h*.65:.1f}l{w-8} {-h*.4:.1f}v5l{-w+8} {h*.4:.1f}z', "#8490c3", None),
        mark(f'M{x+w*.51:.1f} {y}v{h} M{x} {y+h*.25:.1f}h{w}', "#b9a3a0", 2.6),
        path(f'M{x-2} {y+h}h{w+4}l2 4h{-w-8}z', GOLD, INK, 1),
    ])


def draw_street():
    rng = Random(19810710)
    elements = ['<g id="sky">', box(0,0,1512,490,"#cec5df"), oval(1264,83,74,71,CREAM),
                path("M0 174C105 152 178 159 251 156C363 155 405 143 480 149L525 175H0Z", "#d9cfe3", None),
                path("M646 92Q759 75 906 94Q766 91 690 104Z M1044 126q153-20 303-6-80 0-168 15z", "#e0d6e9", None),
                mark("M1033 105q69-10 116-5m190 29 62-3m21-1 23 1", "#a39abe", .82), '</g>',
                '<g id="far">']
    elements += [
        path("M0 272V166q30 4 54-11q33 6 49-15q29 8 68 5q12-27 46-20q28 12 48 25q27-20 61-13q16-30 58-19q41 22 79 31q38-17 67 5q52-23 86 8q22-11 51 8L702 272Z", "#a5a3c6", None),
        path("M398 253l20-39 56-12 52-54 91 11 62 49 58-14 62 63v59H397Z", "#8f91bb", None),
        path("M1022 267v-77q31-24 58-16q12-18 51-12q27-35 62-19q26-10 60 10q19-4 40 11q38-8 64 14q44-8 68 26q48-4 87 28v35z", "#8f97be", None),
        path("M1057 236q28-46 61-54q42-3 72 10q38-31 71-10q29 3 46 22q32-15 61 2q38-18 85 17q25-5 59 12v76h-455z", "#747eaa", None),
        mark("M20 60Q695 178 1102 65 M0 41Q538 147 962 50 M1082 98q226 24 430-31", "#4e3945", 1.1),
        '</g><g id="roadway">',
        path("M0 291H1512V490H0Z", "#82799d", None),
        path("M0 360L559 329L847 313L1512 317V358L674 353L0 470Z", "#b0a2b8", None),
        path("M0 391L572 333L879 327L1512 339L1512 360L870 347L567 357L0 439Z", "#d0adab", None),
        path("M0 383Q342 356 533 341Q953 323 1512 338L1512 330Q952 317 515 331L0 375Z", LAVENDER, None),
        mark("M0 383q307-25 561-45m415-9 555 9 M453 451q70-18 157-32m139-21 73-12 M985 483q113-22 168-30", DEEP_BLUE, 1.45),
        path("M0 471L419 414L482 412L60 490H0Z M712 392l160-13 43 3-145 17z M1031 371l98-3 51 4-109 5z", "#d6b392", None),
        path("M1167 468L1512 435V490H1028Z", "#665d88", None),
    ]
    for _ in range(110):
        x, y = rng.randint(1, 1510), rng.randint(356, 491)
        if x < 435 and y > 416:
            continue
        ink = rng.choice(("#6e6282", "#b6a0a9", "#746981", "#d1b1ad"))
        width = rng.choice((.5, .63, .83))
        elements.append(mark(f'M{x} {y}l{rng.randint(2, 13)} -{rng.choice((0, 0, 1, 2))}', ink, width))
    elements.extend(['</g><g id="storefronts">',
        # Stepped frontage, left building in deep foreground.
        path("M-20 126l254-8 13 17v212l-267 24z", "#8d5571"),
        path("M-20 116l255-10 56 36v24l-56-13-255 12z", ROSE),
        path("M-20 129l254-8 11 15-258 14z", SALMON, INK, 1.5),
        path("M234 124l57 34-1 164-42 25-6-194z", DEEP_BLUE),
        path("M0 163l236-12 5 35L0 205Z", "#bf756f", None),
        path("M0 180l232-16 4 10L0 191Z", GOLD),
        path("M0 216l236-21 5 148L0 369Z", "#9b665e", None),
        path("M0 221l237-31 5 32-242 42z", COBALT, None),
        masonry(0, 182, 230, 165, rng, "#68464f", 45),
        facade_window(35, 203, 38, 45), facade_window(104, 197, 37, 44), facade_window(173, 192, 38, 42),
        path("M0 263L244 237L274 249L251 261L0 296Z", SALMON),
        path("M0 273L245 246L253 262L0 297Z", CREAM, None),
        path("M0 288L253 254l2 8L0 299z", "#6f4d6a"),
        path("M0 295L241 262l4 81L0 368z", "#5c5980"),
        window_display(18, 294, 75, 52), window_display(115, 281, 63, 57), window_display(191, 272, 40, 61),
        path("M0 347L244 329l1 15L0 369Z", DEEP_BLUE, None),
        mark("M12 344l81-8m18-2 70-6m16-2 38-2", "#aca0b1", 2.2),
        # General store, positioned three-quarter to the viewer.
        path("M251 151l98-63 415 16 13 213-485 18-41 11z", SALMON),
        path("M251 153l98-64 3 239-58 7-44 11z", "#744a63"),
        path("M347 93l33 12-4 224-27-1z", ROSE, None),
        path("M344 89l424 12 42 17-48 13-419-16z", ROSE),
        path("M345 88l420 12-1 9-420-11z", "#eb967b", INK, 1.6),
        path("M352 110l412 6 1 10-413-7z", GOLD),
        path("M343 118l426 10 4 17-423-6z", "#9a5160", None),
        path("M380 139l390 9 3 107-394 33z", "#e08b75", None),
        path("M380 211l389-92 4 29-391 123z", "#bb6e6d", None),
        masonry(370, 135, 393, 181, rng, "#9b534f", 62),
        masonry(256, 156, 84, 151, rng, "#9d6475", 21),
        facade_window(407, 146, 44, 52), facade_window(500, 148, 45, 51), facade_window(598, 151, 46, 51),
        facade_window(690, 155, 45, 48, True), facade_window(274, 185, 29, 50, True),
        path("M369 213q197-2 400-10l3 31q-203 10-403 10z", DEEP_BLUE, INK, 1.5),
        path("M378 219q193 1 384-8v16q-180 9-386 11z", GOLD, INK, .9),
        label(567, 230, "MAIN STREET GOODS", 17.5, INK, 2.9),
        path("M350 241L774 236l21 13-437 18-32-3z", CREAM),
        path("M356 254l426-13 12 9-436 17z", "#d4a166", None),
        path("M350 264L795 248l-19 14-425 13z", ROSE),
        path("M363 269L775 260l2 57-414 14z", "#79586c"),
        window_display(387, 270, 108, 53), window_display(515, 268, 93, 51), window_display(704, 265, 54, 48),
        path("M623 263l59-1v55l-59 2z", GOLD),
        path("M629 269l47-1v46l-47 2z", "#3d466e"),
        path("M633 271h39v31h-39z", "#8b91b8", INK, 1),
        mark("M654 271v32m-20-16 37-2", DEEP_BLUE, 1.28),
        oval(671, 306, 2.6, 2.1, GOLD),
        path("M345 325l427-15 11 12-434 17z", "#665a7d", INK, 1.05),
        # Clapboard corner shop and receding roof line.
        path("M768 156l96-65 198 28 13 191-298 9z", "#aaa0c1"),
        path("M770 155l100-65-4 221-89 8z", "#626b9a"),
        path("M860 89l205 26 23 13-224-21-95 57-12-7z", DEEP_BLUE),
        path("M865 95l213 23 5 10-220-22-96 57-5-5z", CREAM),
        path("M866 112l195 19 4 83-197 6z", "#c7b4c8", None),
    ])
    for y in range(128, 308, 10):
        elements.append(mark(f'M870 {y}q95 2 194 {y + max(0, 16 - (y - 128) * .13):.1f}', "#71698e", .9))
    for y in range(169, 312, 11):
        elements.append(mark(f'M779 {y}l86 -{max(9, 49 - (y-169)*.27):.1f}', DEEP_BLUE, .95))
    elements.extend([
        facade_window(890, 145, 43, 61, True), facade_window(969, 151, 42, 57, True),
        path("M870 215l194-1 12 17-224 5z", GOLD),
        path("M872 218l190 1 15 13-221 5z", "#d9ab64", None),
        path("M853 236l224-4-11 10-208 6z", DEEP_BLUE),
        path("M867 245l194-4 6 67-204 5z", COBALT),
        window_display(883, 246, 57, 51), window_display(949, 244, 43, 49), window_display(1005, 242, 47, 51),
        path("M866 303l202-4 9 11-211 5z", LAVENDER, INK, 1),
        path("M1071 173l67-9 96 32v106l-155 5z", "#7c739b"),
        path("M1070 173l65-49 107 69-109-12-63 9z", "#5b5f91"),
        path("M1072 173l59-46 105 65-5 6-102-59-53 40z", LAVENDER, INK, 1),
        facade_window(1102, 191, 32, 38, True), facade_window(1156, 202, 33, 32, True),
        masonry(1100, 224, 115, 66, rng, "#5c5979", 11),
        path("M1080 245l152-9 9 12-155 10z", DEEP_BLUE),
        window_display(1099, 253, 52, 43), window_display(1163, 249, 49, 40),
        path("M1240 231l57-49 85 36v88l-140 2z", "#8d8bb2"),
        path("M1236 230l59-53 94 38-3 7-90-35-53 50z", LAVENDER, INK, 1),
        facade_window(1287, 215, 30, 38, True), window_display(1330, 237, 31, 50),
        path("M1404 256l43-24 88 16v64l-133-8z", "#747da3"),
        mark("M1403 254l44-25 88 17", DEEP_BLUE, 2),
        facade_window(1453, 251, 31, 33, True),
        # Sidewalk and roadside details.
        path("M0 365l285-35 252-8 358-15 338-5 279 5v11l-301-4-334 8-351 15L0 385z", "#b9a5b6", INK, .9),
        mark("M5 381l277-34 252-14m23-1 318-13 330-7m34 0 273 4 M292 330l-10 17m111-21-9 14m113-17-10 13m347-25-6 10", "#6b5673", 1.15),
        path("M781 284l15-24 4 2-9 23 11 22-12 1z", GOLD, INK, 1),
        path("M790 262l17 1-9 18-16 1z", CREAM, INK, 1),
        mark("M790 270l12-2m-13 6 9-2", ROSE, 1),
        path("M293 294l21-5 3 28-22 5z", GOLD, INK, 1.1),
        path("M295 295l18-5 1 5-16 4z", CREAM, INK, .8),
        mark("M302 303l2 14m5-17 3 14", WARM_SHADOW, .95),
        # Wooden utility pole and crossing wires.
        path("M1431 309l7-267 7-3 7 272z", "#724752", INK, 1.6),
        path("M1436 308l6-262 3-1 3 264z", "#aa6d64", None),
        mark("M1421 62l47 4m-44-11 40 3m-13-3v7m-20-9v7 M0 20Q637 135 1452 61 M1140 73q131 3 305-29", "#402c40", 1.28),
        oval(1431, 57, 2.7, 3.8, CREAM, INK, .8), oval(1451, 57, 2.6, 3.9, CREAM, INK, .8),
        '</g><g id="pickup">',
        oval(1198, 451, 269, 24, "#4d4268"),
        path("M960 438q185-28 430-14l76 16-18 13-268 8-190-8z", "#493754", None),
        # Wheels are behind the fenders.
        path("M971 422q2-25 20-34 28-13 45 13l12 32q2 21-14 29-33 11-49-6-11-11-14-34z", "#2b2027", INK, 3),
        path("M1294 421q5-35 33-40 25-5 41 17 9 11 9 34-3 26-24 30-31 7-51-10-9-8-8-31z", "#2b2027", INK, 3),
        oval(1012, 429, 21, 25, "#9a86a2", INK, 1.65), oval(1337, 427, 23, 27, "#a897aa", INK, 1.65),
        oval(1012, 429, 12, 14, DEEP_BLUE, INK, 1.1), oval(1337, 427, 13, 15, DEEP_BLUE, INK, 1.1),
        oval(1013, 429, 4, 5, CREAM), oval(1338, 427, 4, 5, CREAM),
        # Cab and bed, left-facing three-quarter side.
        path("M934 390L935 365Q951 351 991 344L1044 338l40-53 34-8 103 7 29 14 41 49 130-4 22 12 6 65-17 12-61 4q0-44-32-51-35-5-45 51l-245 9q-4-42-34-48-35-5-46 48l-29-3-19-15z", GOLD, INK, 2.6),
        path("M1050 340l37-53 31-9 103 7 28 15 33 45-64 1-24-46-78-7-30 7-25 42z", CREAM, INK, 1.8),
        path("M1082 338l20-35 16-6 63 6-14 41z", DEEP_BLUE, INK, 1.75),
        path("M1193 304l39 6 37 37-87-2z", DEEP_BLUE, INK, 1.75),
        path("M1088 332l18-26 25-5 26 3-65 31z M1197 307l32 6 28 28-9-1z", "#7981b8", None),
        path("M1119 339l43-27 13-6-6 16-32 17z M1200 313l31 20 13 9-13-1z", "#9ba6cf", None),
        mark("M1089 340l69 5m42 1 62 2m-96-12-16-12m3 13-13-4", "#c6a483", 1.15),
        path("M942 366l46-18 77-10 18 5-40 20-72 18z", "#dfac6d", INK, 1.25),
        path("M943 367l34 6 104-29 198 4 146-4 18 10-151 10-215-8-101 33-37-5z", SALMON, INK, 1.25),
        path("M941 386l35 6 101-32 213 8 155-9 3 18-158 13-209-12-101 32-39-5z", "#e6bc7b", None),
        path("M942 402l30 6 25-8q29-12 49 16l5 27 242-8q12-54 43-52 33 0 36 53l62-4 14-12-2-29-72 5-92 11-223 8-13-19-74 23-36-5z", "#69547a", None),
        path("M939 388l33 5 38-11-4 11-32 12-36-5z", "#392943", INK, 1.1),
        path("M942 390l19 3-1 9-18-3z M968 394l20-5-3 9-18 4z", CREAM, INK, 1),
        path("M934 409l41 11 6 10-9 11-36-7-12-10z", "#b1a5b4", INK, 1.45),
        path("M936 424l37 9-2 5-36-7z", "#69637b", None),
        path("M1425 355l18-1 2 27-15 1z", ROSE, INK, 1.3),
        path("M1428 357l11-1 1 4-11 2z", CREAM, None),
        path("M1278 347l13 0 0 58m-110-60-4 15 2 65q3 7 10 7l72-2 12-18 7-52", "none", INK, 1.55),
        path("M1101 358l16 1-2 5-18 1z", DEEP_BLUE, INK, 1),
        path("M1102 357l2-10 5-2 1 12z", "#a393a8", INK, .9),
        path("M1250 368l15-1 4 3-3 3-17 1-3-3z", CREAM, INK, .9),
        mark("M970 379q32-8 54-16m53 10 83 4m29 31 78-3m36-14q49-7 114-10m-4 35 20-2", "#8b5755", 1.15),
        mark("M986 432q2 18 13 24m329-8q8 6 17 2m-26-24 5-9m-311 26 5-4m326-25 7 7 M1135 402l-7 2m-4-1-4 1m284-12 10-2m-16 3-5 1", "#b69bad", 1.05),
        # A single specular glint off the intact side glass.
        path("M1222 311l2 7 8 2-8 1-2 7-1-7-7-1 7-2z", CREAM, None),
        '</g>',
    ])
    return ''.join(elements)
