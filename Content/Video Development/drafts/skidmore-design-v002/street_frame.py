"""An original full-frame pickup-window cel. The SVG viewBox is 0 0 720 1280."""

from math import cos, hypot, pi, sin
from random import Random
import re

INK = "#221318"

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


def street_frame():
    """Return the background and pickup illustration, without captions or finishing."""
    rng = Random(811)
    art = ['''
      <defs>
        <filter id="sf-far-soft" x="-7%" y="-10%" width="114%" height="120%">
          <feGaussianBlur stdDeviation="2.6"/>
        </filter>
        <filter id="sf-haze" x="-25%" y="-28%" width="150%" height="156%">
          <feGaussianBlur stdDeviation="17"/>
        </filter>
        <clipPath id="sf-glass">
          <path d="M214 717Q245 621 294 523L358 442Q386 429 425 436
            L704 485 744 766Q492 769 214 735Z"/>
        </clipPath>
        <clipPath id="sf-front-glass">
          <path d="M-22 766 45 671 160 547 282 470Q218 544 182 634L136 767 -26 817Z"/>
        </clipPath>
        <clipPath id="sf-door">
          <path d="M170 808Q420 853 743 825L767 1297H-12V933Z"/>
        </clipPath>
      </defs>
    ''']
    p = lambda d, color, w=1.8: art.append(path(d, color, INK, w))
    f = lambda d, color: art.append(path(d, color, None))
    m = lambda d, color=INK, w=1.3: art.append(mark(d, color, w))

    art.append('<g id="sf-background">')
    art.append(box(0, 0, 720, 1280, "#aaa2cc"))
    f("M0 0H720V430Q503 377 304 417Q139 438 0 601Z", "#cbc3e0")
    f("M0 20Q233 69 487 48Q628 37 720 55V0H0Z", "#d3c9e4")
    f("M268 248Q487 180 720 185V247Q490 243 438 274Z", "#e7cad1")
    f("M399 325Q486 294 639 295Q584 313 510 323Z", "#edceba")
    f("M584 100q70-12 136-4v9q-71 0-122 6z", "#e1cfdf")
    art.append('<g filter="url(#sf-haze)" opacity=".72">')
    art.append(oval(648, 294, 152, 127, "#f6c18d"))
    art.append(oval(641, 313, 73, 70, "#ffe0a7"))
    art.append('</g>')
    art.append('<g filter="url(#sf-far-soft)">')
    f("M0 253 95 264 196 332 371 375 519 372 680 313 720 340V735H0Z", "#8e86b1")
    f("M627 478 732 333 787 359 758 926 546 834Z", "#826797")
    p("M-34 143Q115 193 222 286L369 425 320 763-35 881Z", "#81577d", 1.45)
    f("M-22 182 209 295 352 430 319 763-39 854Z", "#b27185")
    f("M-20 240Q115 309 212 342L349 459 323 508 203 414-25 348Z", "#e4a27f")
    f("M-30 348Q116 408 235 469L330 528 303 668-10 732Z", "#6a5e95")
    p("M-30 155 55 174 228 266 354 410 360 425 333 420 214 297-20 206Z", "#3e345f", 1.8)
    f("M-15 177 212 291 343 416 332 417 208 301-15 200Z", "#f4c58a")
    f("M-4 445 49 451 59 630 0 639Z M94 478 142 497 143 609 98 622Z M181 509 218 522 216 593 182 603Z", "#403761")
    f("M2 452 46 465 46 501 0 497Z M98 483 141 500 141 520 98 512Z M184 512 213 524 213 537 184 533Z", "#b2a2cc")
    f("M294 458 409 438 453 466 443 619 326 642Z", "#744e77")
    f("M292 451 405 412 461 457 449 480 404 452 308 481Z", "#ce9382")
    f("M395 486 414 486 408 595 387 595Z", "#462f53")
    f("M646 422 720 412 747 688 595 687Z", "#a77894")
    f("M640 426 671 384 728 377 743 422 678 418 648 455Z", "#d8947b")
    m("M-9 98Q299 284 744 310 M-7 43Q309 241 739 278", "#6d567d", 2.7)
    m("M608 507Q615 365 621 231M619 251 649 250M619 246 590 242", "#654968", 5)
    art.append('</g>')
    for n in range(32):
        x, y = rng.randint(1, 340), rng.randint(275, 672)
        if (x + 150) * .70 < y < (x + 740) * .88:
            m(f"M{x} {y}q6 2 14 4", "#9a637e" if n % 3 else "#d0978f", rng.uniform(.65, 1.6))
    art.append('</g>')

    art.append('<g id="sf-pickup">')
    # The roof, pillar and cowl flare out beyond the frame and create the close crop.
    p("M-128 865Q6 668 170 519L304 414Q353 372 417 369L730 412 803 449 821 1330-112 1330Z", "#594479", 3.1)
    p("M-66 808Q62 658 145 573Q229 485 302 438Q355 398 399 397Q543 410 725 444L789 472 799 808 185 850-69 958Z", "#e39b67", 2.7)
    p("M-100 852Q35 686 179 558Q263 476 318 441Q363 408 427 411Q575 425 729 456L787 493 796 851Q461 867 184 838L-90 976Z", "#ffc078", 2.1)
    f("M-14 784Q79 665 180 575Q261 503 311 467Q358 428 409 428Q566 432 721 468L733 492Q523 458 406 445Q357 446 307 489Q196 565 141 628L3 797Z", "#ffe4ab")
    f("M-13 776Q128 642 233 552L311 475Q267 547 211 614Q137 709 88 824L-21 900Z", "#bd6971")
    p("M-22 766 45 671 160 547 282 470Q218 544 182 634L136 767 -26 817Z", "#30294e", 2.5)
    art.append('<g clip-path="url(#sf-front-glass)">')
    f("M-25 652 264 488 187 631 55 761-33 750Z", "#594b83")
    f("M-11 686Q104 606 227 521L191 582Q79 678-18 755Z", "#8d7dbe")
    f("M-18 734Q101 661 194 592L179 629Q28 744-10 775Z", "#473b73")
    f("M-27 805Q65 702 178 652L149 729Q85 752-23 849Z", "#25233e")
    art.append('</g>')
    p("M178 746Q235 594 282 516L346 433Q390 412 435 421L719 473 771 784Q469 811 186 765Z", "#38283c", 2.7)
    p("M194 736Q244 591 293 517L352 435Q386 421 425 426L716 479 760 772Q478 791 197 757Z", "#d37b68", 1.9)
    f("M190 743Q241 600 284 538L354 440Q389 427 426 430L723 482 722 496Q551 461 422 441Q386 438 360 455L299 537Q245 635 213 741Z", "#ffe0a2")
    p("M214 717Q245 621 294 523L358 442Q386 429 425 436L704 485 744 766Q492 769 214 735Z", "#382c5c", 2.8)
    art.append('<g clip-path="url(#sf-glass)">')
    f("M201 714Q396 521 473 421L778 464V784H199Z", "#574681")
    f("M197 664Q377 543 509 432L590 450Q422 628 265 735L212 732Z", "#8772b5")
    f("M377 453 453 421 550 439Q381 534 272 631Z", "#b399cc")
    f("M512 457 590 465 610 584 553 623 577 664 736 601 750 678 538 782 217 764Q446 622 512 457Z", "#675690")
    f("M241 689Q396 590 549 465L576 464Q429 642 291 735L216 739Z", "#d3a4c4")
    f("M226 710Q449 587 555 470L567 472Q424 635 243 732Z", "#f5c9a0")
    f("M489 744Q505 650 577 551L693 502 725 600Q665 606 630 638L580 762Z", "#493b70")
    f("M524 750Q540 665 636 579L649 592Q556 674 555 749Z", "#312745")
    f("M559 746Q611 632 743 636L752 715Q689 730 640 769Z", "#2d233e")
    f("M588 739Q655 680 747 684V730Q689 741 658 767Z", "#241d35")
    f("M208 748Q491 749 723 734L759 772 185 787Z", "#222137")
    m("M597 675q43-52 81-60m-65 69q43-39 69-44M281 708q133-76 188-121", "#a088b8", 1.8)
    m("M300 700q67-41 124-102m118-127q21 1 47 8m82 7 27 9", "#f3c9a7", 2.0)
    # Branching hairline fractures are graphic detail and predate this frame.
    m("M492 616l18-24 21-6 10-30 23-12 23-48m-46 61-28-8-21-15-31-44m49 100 29 13 13 33 44 27 21 37m-78-96 38-24 24 6 38-24 32 0m-161 25-17 27-27 11-16 22-51 26m63-42-27-14-39 6-42-13m99 7 9 28-5 27 13 16-7 44", "#b9a4cd", 2.25)
    m("M504 600l4-9 13-3 10-2m13-33 15-7m-21 59 15 11 7 23m18 24 17 6m-95-63-23 26m-27 19-14 13m30-44-39 5", "#ffdeb0", 1.42)
    m("M581 503l-13 24 11 10m-56 63-12 10 9 19m-15-19-8-13-15 3m30-11-8-20-12-2m44 60-13 12 3 19m43-33 25 1", "#70558e", 1.13)
    for _ in range(54):
        x, y = rng.randint(249, 720), rng.randint(450, 753)
        if x > 269 or y > 618:
            color = rng.choice(("#a88fbc", "#d3aac4", "#765e9b"))
            m(f"M{x} {y}l{rng.randint(1, 6)} -{rng.randint(1, 4)}", color, rng.uniform(.42, 1.0))
    art.append('</g>')
    m("M218 721q70 11 163 15m-64-235q24-35 50-53m15-7q16-4 48-1m173 30q29 3 64 14", "#ffe9b5", 2.0)
    f("M555 538l3 10 11 2-12 3-3 14-3-13-13-3 13-3z", "#f9dbaa")
    f("M578 505l2 6 6 1-6 2-2 8-2-8-6-1 6-2z", "#fff0c6")
    # Highlights and asymmetrical shadow planes on the door.
    p("M-79 900Q58 835 180 776Q416 807 746 787L792 816 775 1310H-96Z", "#b86e64", 3.3)
    p("M-73 923Q55 850 184 797Q461 837 744 804L780 839 780 1320H-82Z", "#c78959", 2.2)
    f("M-25 941Q50 894 189 817Q451 856 772 822L770 877Q468 910 192 860Q57 938-23 992Z", "#e8a46d")
    f("M177 832Q460 874 767 837L768 870Q476 912 154 863Z", "#ffca84")
    f("M-17 1021Q128 950 195 883Q510 930 742 901L784 953V1315H-54Z", "#a76864")
    f("M-19 1037Q95 974 203 908Q426 969 769 938L769 1016Q445 1061 196 989L-19 1097Z", "#d58867")
    f("M-11 1102Q108 1032 204 989Q403 1077 788 1023V1307H-23Z", "#7d536e")
    f("M-4 1212Q84 1129 169 1114Q249 1092 334 1125Q554 1205 775 1129V1324H-20Z", "#62518b")
    f("M-14 1246 182 1151Q241 1121 348 1168Q499 1233 750 1199V1333H-21Z", "#554881")
    f("M-23 1280Q82 1223 168 1198Q258 1171 324 1213Q511 1292 751 1245V1343H-30Z", "#4a3f72")
    m("M190 820Q171 933 171 1032q-4 117-12 258", "#392334", 4)
    m("M194 831Q183 946 181 1039Q179 1144 169 1267", "#d08d72", 2.8)
    m("M-30 990Q83 910 168 874 M208 889Q461 939 744 905", "#955569", 2.9)
    m("M-5 963Q40 935 81 915m149-20q246 45 487 14", "#efaa75", 2.2)
    art.append('<g clip-path="url(#sf-door)">')
    for _ in range(158):
        x, y = rng.randint(4, 718), rng.randint(800, 1280)
        length = rng.randint(1, 9)
        color = rng.choice(("#744963", "#92606e", "#d28b76") if y > 1000 else ("#d9946d", "#b56a61", "#e8a372"))
        m(f"M{x} {y}q{length*.4:.1f} -.9 {length} {rng.choice((-1, 0, 1))}", color, rng.uniform(.4, 1.2))
    art.append('</g>')
    # Tarnished chrome handle and the corner of the mirror.
    p("M585 880q46 1 95-2l13 6-2 20q-30 14-97 5l-14-11z", "#573c5f", 2.2)
    p("M587 878q50 1 99-5l7 6-5 14q-46 9-102 4l-5-8z", "#d6a38a", 1.9)
    f("M596 881q52 2 85-4l6 3-4 5q-41 8-88 4z", "#f8d8a8")
    m("M595 894q45 3 85-5m-72 8 19-1", "#593955", 1.7)
    p("M98 770l38-21 32 10 32 48-2 19-40 14-37-17-45-13z", "#463351", 3)
    p("M62 740q25-31 45-23 25 8 29 22l-4 32-19 12-41-12q-18-11-10-31z", "#a86d77", 2.3)
    f("M65 741q15-20 31-16 23 7 33 18l-4 15-61-1z", "#d8998e")
    f("M74 735q16-14 30-8l19 10-6 2z", "#fcd2a0")
    m("M69 764l45 12m19-14 19 2 24 35m-9 21 22-8", "#2e243e", 1.7)
    art.append('</g>')
    return ''.join(art)
