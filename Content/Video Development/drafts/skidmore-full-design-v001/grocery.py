"""A layered, late-summer grocery illustrated for the Skidmore flashback."""

from functools import lru_cache
from math import sin
from random import Random

from ink import box, mark, oval
from set_details import flat, glyph, group, inked, specks, ticks


def shell():
    return "".join([
        box(0, 0, 720, 1280, "#494567"),
        flat("M0 51L720 35V114L309 316L0 293Z", "#675274"),
        flat("M0 0H720V52L286 299L0 261Z", "#554665"),
        flat("M0 210L324 370L336 659L0 859Z", "#595278"),
        flat("M0 281L338 391L346 600L0 779Z", "#6d6b91"),
        flat("M720 138L500 318L497 673L720 951Z", "#584263"),
        flat("M720 125L492 303L481 662L720 833Z", "#775675"),
        flat("M337 356L496 312L492 690L340 654Z", "#8b6476"),
        flat("M344 376L484 344L481 641L344 605Z", "#a7828c"),
        flat("M0 823L336 637L488 672L720 912V1280H0Z", "#555170"),
        flat("M0 976L356 647L481 670L720 1199V1280H0Z", "#676489"),
        flat("M121 1280L369 654L466 676L614 1280Z", "#786d8b"),
        flat("M183 1280L382 656L465 676L535 1280Z", "#a28292"),
        flat("M329 1280L403 661L439 671L460 1280Z", "#d8a38a"),
        flat("M375 1280L411 671L427 669L411 1280Z", "#e4b09c"),
        ticks(("M0 76L327 335", "M69 0L359 342", "M558 0L479 312", "M720 105L503 315",
               "M0 815L335 639 M719 909L488 673", "M0 1118L347 650 M119 1280L378 650",
               "M278 1280L400 657 M480 1280L451 666 M668 1280L476 667",
               "M0 1063L720 1128", "M110 945L629 1008", "M217 851L569 915", "M284 777L507 812"),
              "#4a405f", 2.1),
        ticks(("M0 1132L720 1138", "M125 951L636 1015", "M217 858L551 915",
               "M50 231L253 312 M25 253L172 307 M576 242L671 176 M648 208L719 153"),
              "#8e7790", 1.23),
        inked("M350 666L355 414L466 384L470 683Z", "#584657", 2.4),
        inked("M365 652L369 425L453 403L458 670Z", "#7c596b", 1.35),
        flat("M375 593L378 433L446 418L448 560Z", "#df9e86"),
        flat("M382 583L382 519L447 447L448 529Z", "#f3c792"),
        flat("M378 537L447 477L447 481L378 546Z", "#ffe3ab"),
        flat("M378 546L449 526L450 557L375 593Z", "#a78494"),
        flat("M371 610L453 584L457 655L367 646Z", "#ad7d76"),
        mark("M416 422L416 590 M378 508L447 485 M354 603Q405 615 463 609", "#674052", 2.4),
        oval(445, 614, 3.7, 5.3, "#f0ba81", "#503949"),
        flat("M333 389L486 339L501 345L338 404Z", "#d2a78c"),
        ticks(("M0 194L308 346", "M0 197L115 250", "M499 335L716 175", "M480 336L539 293"),
              "#886981", 1.6),
        specks(2267, 210, (0, 920, 720, 1280), ("#635778", "#a57d8e", "#cf9f89"), -.17),
    ])


def label_stock(x, y, sx, sy, kind, light, label):
    palette = [
        ("#b67468", "#d5a281", "#e1b38c"),
        ("#656f94", "#9ea6b2", "#d4c7bc"),
        ("#a08d63", "#c9a36a", "#e9c98f"),
        ("#785471", "#9c7785", "#ceb1aa"),
    ]
    dark, mid, pale = palette[light]
    if kind == 0:
        body = "".join([
            inked("M0 2Q12 -3 24 2L24 31Q12 36 0 31Z", mid, 1.3),
            flat("M0 10Q12 14 24 10L24 25Q12 29 0 25Z", dark),
            flat("M5 13Q12 15 19 13V22Q12 24 5 22Z", pale),
            oval(12, 2, 11.2, 2.5, pale, "#70596b", .85),
            mark("M3 28q9 3 19 0", "#654458", .75),
        ])
    elif kind == 1:
        body = "".join([
            inked("M0 3L16 0L24 6L24 36L4 41L0 37Z", mid, 1.25),
            flat("M3 7L18 4L18 36L3 39Z", pale),
            flat("M18 4L24 6V36L18 36Z", dark),
            flat("M3 19L18 16V27L3 30Z", dark),
            mark("M4 12L15 10 M4 33L14 31", "#80556a", .88),
        ])
    else:
        body = "".join([
            inked("M5 3L17 1L18 11Q22 13 24 18L23 37Q16 41 4 38L0 34V18Q1 13 5 11Z", dark, 1.1),
            flat("M3 23Q12 26 22 21L21 33Q11 37 2 33Z", pale),
            flat("M6 5L17 3V10L6 12Z", mid),
            mark("M4 20Q7 18 7 13 M3 30Q6 33 9 33", mid, .9),
        ])
    if label:
        body += glyph(4, 22 if kind == 0 else 24, label, 5.8, "#55394d", "Arial", tracking=0)
    return group(body, f"translate({x:.1f} {y:.1f}) scale({sx:.3f} {sy:.3f})")


@lru_cache(maxsize=1)
def shelves():
    art = [
        inked("M449 464L720 267V1047L446 693Z", "#694e6d", 2.0),
        flat("M459 481L720 313V971L455 689Z", "#4e3e60"),
        flat("M607 348L720 273V628L583 623Z", "#815f7d"),
        ticks(("M447 466L446 693 M541 407L530 760 M640 329L625 892", "M710 281L686 1002"),
              "#3e334f", 3.1),
    ]
    rng = Random(81980)
    for row in range(5):
        far = 489 + row * 48
        near = 458 + row * 140
        d = f"M445 {far}L729 {near}L729 {near+17}L445 {far+7}Z"
        art.append(flat(d, "#8f6a78"))
        d = f"M445 {far+6}L730 {near+12}L730 {near+21}L445 {far+10}Z"
        art.append(inked(d, "#573b54", 1.55))
        for stock in range(13):
            fraction = 1 - ((13 - stock) / 13) ** 1.3
            x = 453 + fraction * 273
            y = far + fraction * (near - far)
            sx = .39 + fraction * .75
            sy = .46 + fraction * 1.01
            kind = (row + stock // 4) % 3
            color = (row * 2 + stock // 4) % 4
            jitter = rng.uniform(-1, 1.4) * sy
            art.append(label_stock(x, y - (31 if kind == 0 else 38) * sy + jitter, sx, sy, kind, color,
                                   ("TEA" if kind == 1 else "PEAS") if stock in (8, 11) else ""))
        art.append(mark(f"M463 {far+8}Q537 {far+(.4*(near-far))+10:.1f} 729 {near+17}", "#b98481", 1.4))
    art.extend([
        flat("M690 283L720 257V1061L685 1025Z", "#65475e"),
        ticks(("M691 321Q684 483 690 617L687 1013", "M700 346l-3 41 M693 476l4 42 M695 787l-4 52"),
              "#b17777", 1.65),
    ])
    return "".join(art)


@lru_cache(maxsize=1)
def counter():
    return "".join([
        inked("M-45 696L243 625L331 687L171 1280H-30Z", "#624a61", 2.4),
        inked("M-35 704L242 635L328 692L-16 864Z", "#b98078", 2.1),
        flat("M0 727L240 642L264 658L41 754Z", "#d19b80"),
        flat("M35 832L327 699L306 860L171 1280H-15V897Z", "#66536e"),
        flat("M10 961L287 803L264 902L166 1280H47Z", "#775475"),
        flat("M130 909L307 807L283 883L196 1051Z", "#a17381"),
        flat("M0 903L319 709L317 725L0 922Z", "#c29283"),
        ticks(("M0 873L325 703", "M36 907L-3 1138 M118 866L80 1240 M201 815L160 1238",
               "M273 766L214 1112 M2 1004Q124 962 264 897"), "#4a3b56", 2.08),
        inked("M79 644L169 602L240 648L242 691L116 748L66 708Z", "#6c626d", 2.5),
        flat("M85 641L168 610L226 650L124 692Z", "#b0a29c"),
        flat("M114 695L231 656L236 681L121 729Z", "#57516a"),
        flat("M69 654L82 648L116 692L114 731L71 701Z", "#a1747b"),
        inked("M126 635L153 621L185 625L188 643L151 656L128 650Z", "#aca49b", 1.65),
        flat("M136 629L153 625L176 628L174 639L150 647L135 642Z", "#3a4159"),
        ticks(("M146 636l7-2 M160 632l7-2", "M118 713L219 677 M129 726L158 713"),
              "#e3bd97", 1.7),
        mark("M158 703L180 693", "#a99192", 2.8),
        flat("M166 614L180 611L199 633L174 640Z", "#f4d7ae"),
        mark("M174 618l8 8 M175 621l8 8", "#a57a75", .9),
        specks(19, 116, (0, 920, 167, 1280), ("#8d6f84", "#b28281", "#46334d"), -.28),
    ])


def grocery(progress=.5):
    t = max(0, min(1, progress))
    dust = Random(810)
    motes = []
    for i in range(34):
        x = 279 + dust.uniform(0, 226) + sin(i * 2.2 + t * 1.2) * 5
        y = dust.uniform(455, 1156) - 15 * t
        motes.append(oval(round(x, 2), round(y, 2), dust.uniform(.65, 2), .95, "#f6c99a", None))
    return "".join([
        shell(), shelves(), counter(),
        group("".join(motes), attrs='opacity=".55"'),
        group(flat("M358 650L463 673L561 1280H232Z", "#d9a091"), attrs='opacity=".085"'),
    ])
