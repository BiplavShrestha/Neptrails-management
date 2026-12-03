"""Illustrated case folder and the closing pool of desk-lamp light."""

from html import escape
from random import Random

from ink import box, mark, path
from witness_frame import fill, lines, surface_marks

INK = "#322235"
PAPER = "#cfac83"
PALE = "#efd2a1"


def text(x, y, value, size, color, tracking=1.8):
    return (f'<text x="{x}" y="{y}" font-family="Courier New, monospace" font-weight="700" '
            f'font-size="{size}" fill="{color}" letter-spacing="{tracking}">{escape(value)}</text>')


def desk():
    rng = Random(19810710)
    streaks = []
    for idx in range(115):
        x, y = rng.randrange(-25, 720), rng.randrange(-20, 1300)
        length = rng.randrange(4, 31)
        color = rng.choice(("#48394f", "#887184", "#807795", "#352c49"))
        streaks.append(mark(f"M{x} {y}q{length/2:.1f} -4 {length} {-length//4}", color, .6 + (idx % 4) * .2))
    return "".join([
        '<defs><filter id="lamp-falloff"><feGaussianBlur stdDeviation="32"/></filter></defs>',
        box(0, 0, 720, 1280, "#49435e"),
        fill("M0 568L720 143V595L0 1109Z", "#7e6174"),
        fill("M0 699L720 324V480L0 932Z", "#ab817f"),
        fill("M0 781L720 365V421L0 884Z", "#c59482"),
        '<g opacity=".37" filter="url(#lamp-falloff)">',
        fill("M0 499L720 204V513L0 1070Z", "#df9e7c"),
        '</g>',
        lines(("M-100 531L720 155", "M-10 692L760 327", "M-5 985L748 626",
               "M-91 1200L720 829", "M158 1288L720 1030"), "#3b324c", 2.5),
        lines(("M-10 703L720 359", "M-7 1000L720 651", "M184 1290L720 1043"), "#897285", 1.3),
        *streaks,
    ])


def folder():
    outline = ("M128 425L280 411Q292 409 296 422L303 448L580 417"
               "Q612 416 617 443L654 936Q653 952 632 958L160 1012Q132 1013 131 989L87 468"
               "Q85 449 111 446L126 445Z")
    return "".join([
        fill("M142 456L625 429Q651 443 653 473L706 946Q707 975 679 998"
             "L213 1057Q166 1055 147 1045L106 495Z", "#4a354e"),
        fill("M156 448L614 418Q642 439 645 463L683 943Q685 966 654 977L177 1031Q157 1037 148 1024"
             "L108 473Z", "#6f4b5a"),
        path(outline, PAPER, INK, 2.5),
        fill("M90 475L619 459L630 670L116 942Z", PALE),
        fill("M107 595L609 420Q616 425 618 445L625 544L123 790Z", "#e5bb91"),
        fill("M116 928L633 677L652 936Q653 949 625 956L163 1008Q135 1008 132 982Z", "#bc937b"),
        fill("M133 981Q144 993 167 992L642 936L647 945L640 952L162 1012Q141 1010 135 1000Z", "#aa7c73"),
        fill("M161 490L590 447L629 915L187 966Z", "#a68275"),
        fill("M160 481L589 441L626 906L184 960Z", "#e9cfa8"),
        fill("M166 538L597 484L608 617L177 840Z", "#f2dab1"),
        fill("M184 839L608 617L626 906L187 959Z", "#d7b28f"),
        lines(("M128 425L282 412L299 444", "M159 483L589 442L625 901",
               "M157 987Q265 969 393 958Q542 938 630 931", "M183 951L624 897",
               "M90 468Q101 459 124 459", "M154 993L420 961"), "#9a7065", 1.75),
        '<g transform="rotate(-6 365 640)">',
        text(204, 564, "SKIDMORE, MISSOURI", 23, "#5a3d43"),
        text(204, 599, "JULY 10, 1981", 19, "#6d4c50"),
        mark("M203 626L579 626", "#946d66", 1.25),
        lines(("M203 650H491", "M204 674H558", "M203 700H459", "M203 723H510"),
              "#98766f", 1.1),
        '</g>',
        '<g transform="rotate(-11 399 821)" opacity=".94">',
        path("M202 782L580 784L580 855L201 855Z", "none", "#99555e", 3.1),
        text(219, 829, "CASE UNSOLVED", 37, "#8f4856", 2.7),
        '</g>',
        path("M553 892L625 905L588 937Z", "#efd3a6", "#9a7065", 1.29),
        surface_marks(148, 908, 13, 47, 81, 317, "#a97467", .8, .56),
        surface_marks(575, 494, 29, 15, 37, 618, "#a97467", .73, .51),
        surface_marks(518, 909, 57, 18, 93, 419, "#987068", .67, .40),
    ])


def case_file(progress):
    t = min(1, max(0, progress))
    slide = 28 * (1 - t) ** 2
    turn = 3.1 * (1 - t)
    return desk() + (f'<g transform="translate({slide:.2f} {slide * .75:.2f}) '
                     f'rotate({turn:.2f} 362 712)">{folder()}</g>')
