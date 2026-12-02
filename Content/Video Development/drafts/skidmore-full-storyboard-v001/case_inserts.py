"""Original close inserts for the Skidmore hearing and charging decisions."""

from functools import lru_cache
from math import pi, sin

from ink import box, oval, mark
from set_details import flat, glyph, group, inked, specks, ticks

INK = "#301c2c"
PAPER = "#e9bf98"
LIGHT_PAPER = "#f5d8aa"
PAPER_SHADE = "#b98581"
BLUE_SHADE = "#514266"
DEEP = "#302740"


@lru_cache(maxsize=1)
def wall():
    return "".join((
        box(0, 0, 720, 1280, "#665178"),
        flat("M0 0H720V671L0 1022Z", "#806584"),
        flat("M0 133L720 0V135L0 624Z", "#937285"),
        flat("M0 589L720 167V455L0 954Z", "#a77e85"),
        flat("M0 699L720 265V315L0 810Z", "#c89a8f"),
        flat("M0 729L720 293V313L0 793Z", "#dbab94"),
        flat("M0 929L720 635V1280H0Z", "#5a456c"),
        flat("M47 0H86L64 1280H27Z", "#493852"),
        flat("M41 0H59L46 1280H32Z", "#69536c"),
        ticks(("M64 0L41 1280", "M0 597L720 176", "M0 936L719 710", "M646 0L700 1276"), "#68506e", 1.8),
        specks(311, 268, (0, 25, 720, 1280), ("#6d5471", "#956978", "#a77e86", "#c49791"), -.35),
    ))


@lru_cache(maxsize=1)
def calendar_pad():
    return "".join((
        flat("M167 334Q375 322 599 347L630 892Q628 943 575 962L191 992 162 655Z", "#5d405b"),
        inked("M168 309Q372 322 586 292L609 885Q585 928 461 951L182 943Z", "#987278", 2.4),
        flat("M172 788L609 841Q613 913 578 930L192 949Z", "#885c70"),
        inked("M149 308Q351 327 571 295L596 874Q569 933 459 928L166 919Z", "#a67373", 2),
        inked("M142 298Q352 311 563 283L581 859Q562 903 467 913Q303 915 153 907Z", PAPER, 2.8),
        flat("M143 300Q319 318 558 283L568 428 148 446Z", "#895769"),
        flat("M149 314Q348 325 561 291L564 354 147 388Z", "#b27879"),
        flat("M156 436L566 414L572 648 155 866Z", LIGHT_PAPER),
        flat("M156 633L571 512L574 571L155 754Z", "#ffe0ac"),
        flat("M156 811L576 625L582 854Q562 897 467 912L153 906Z", "#ca9b88"),
        flat("M151 887Q304 881 449 882Q559 879 579 850Q565 899 467 913Q309 915 154 906Z", "#c39082"),
        ticks(("M175 440L552 420", "M215 777L517 746", "M181 872Q270 875 378 864", "M161 903L463 905"),
              "#aa7a74", 1.6),
        glyph(231, 394, "JULY", 58, "#f0c69b", "Georgia", "700", 9),
        glyph(220, 663, "10", 222, "#593341", "Georgia", "700", -9),
        specks(917, 120, (163, 449, 552, 857), ("#c29883", "#d3a98c", "#e2b696", "#f1caa0"), -.12),
        oval(354, 315, 11.3, 13.4, "#5d414e", INK, 1.9),
        oval(350, 311, 3.9, 4.8, "#f3c59e"),
        mark("M331 317q10 6 19 4m12-15 4 1", "#d6978c", 1.46),
        ticks(("M164 321L190 326", "M478 315q19-4 34-4", "M539 287q5 1 11 0", "M569 828q2 12 0 24"), "#aa776f", 1.15),
    ))


def postponed_calendar(progress=.5):
    alignment = -.6 + 1.2 * progress
    opacity = .74 + .20 * min(1, progress * 2)
    stamp = "".join((
        inked("M172 738L560 724L569 803L171 813Z", "none", 4.6, "#985269"),
        inked("M183 747L551 734L557 796L181 806Z", "none", 1.62, "#a76374"),
        glyph(185, 790, "POSTPONED", 49, "#91475d", "Georgia", "700", 3.1),
    ))
    paper = calendar_pad() + group(stamp, "rotate(-14 366 767)", f'opacity="{opacity:.2f}"')
    return wall() + group(paper, f"translate(0 {2.5 * (1-progress):.2f}) rotate({alignment:.2f} 349 306)")


def chair(x, y, factor, slant, light):
    hue = "#b9807b" if light else "#6d526c"
    border = "#cf9c86" if light else "#8d6880"
    art = "".join((
        inked("M-14 25Q-9-2 35-7Q68-6 71 17L68 74L53 92L53 176L44 181L39 83L9 94L0 181L-11 182L-8 82Z", hue, 2.2),
        flat("M-10 23Q-3 1 32-4Q60-5 68 15L61 36Q37 22 0 45Z", border),
        flat("M-5 48Q31 30 60 37L58 63Q26 67-5 83Z", "#5a405f"),
        inked("M-10 82Q22 72 62 62L75 78L63 103Q18 113-12 105Z", "#7f5b72", 1.9),
        flat("M-6 83Q21 76 62 65L71 78Q30 91-9 95Z", border),
        ticks(("M-5 28Q4 11 26 10", "M45 10q9 4 12 13", "M-6 85l24-5", "M4 110l-8 55"), "#67445e", 1.42),
    ))
    return group(art, f"translate({x} {y}) scale({factor}) rotate({slant})")


def table_folder(x, y, scale, tilt, shade):
    paper = "".join((
        inked("M-33-26H6l10 8 55-5 12 72-109 17Z", shade, 1.38),
        flat("M-29-20L70-18 79 40-20 53Z", "#c7a196"),
        flat("M-31-14L72-20 76 31-26 52Z", "#eac399"),
        flat("M-26 26L70-12 76 30-25 50Z", "#d4a78c"),
        ticks(("M-21 11L60-4", "M-21 34L66 22", "M-20 40L40 28"), "#a17878", .9),
    ))
    return group(paper, f"translate({x} {y}) scale({scale}) rotate({tilt})")


@lru_cache(maxsize=1)
def jury_room():
    art = ['''
      <defs>
        <filter id="ci-jury-wall"><feGaussianBlur stdDeviation="2.8"/></filter>
        <clipPath id="ci-table-top"><path d="M68 630L488 397L697 489L333 945Z"/></clipPath>
      </defs>
    ''', box(0, 0, 720, 1280, "#5f4d72")]
    art += [
        '<g filter="url(#ci-jury-wall)">',
        flat("M-7 0H720V665L-10 930Z", "#836583"),
        flat("M0 0L720 0V59L0 565Z", "#96758b"),
        flat("M0 330L720 0V174L0 687Z", "#b0858c"),
        flat("M0 389L720 0V61L0 518Z", "#dca58e"),
        flat("M0 548L720 211V575L0 894Z", "#756080"),
        flat("M0 720L720 483V589L0 964Z", "#614c71"),
        flat("M0 669L720 436V460L0 712Z", "#a27786"),
        inked("M42 0L241-40V370L48 490Z", "#8c6b86"),
        inked("M61 0L220-30V357L66 440Z", "#d4a198"),
        flat("M66 0L219-21V190L65 291Z", "#ffd4a3"),
        ticks(("M121 0v402", "M60 187l156-97", "M60 315l164-102"), "#8c637b", 4.8),
        '</g>',
        flat("M0 1008L720 595V1111L340 1280H0Z", "#765575"),
        flat("M0 1170L720 772V1056L377 1280H0Z", "#987084"),
        flat("M83 1280L720 895V1100L423 1280Z", "#b18586"),
        ticks(("M-6 1067L720 666", "M-5 1113L719 735", "M-7 1203L720 806", "M207 1281L720 923", "M350 1288L720 1011"), "#67506f", 1.75),
        chair(372, 454, .72, -19, False),
        chair(433, 413, .62, -21, True),
        chair(528, 411, .71, 24, True),
        chair(593, 438, .76, 25, False),
        chair(648, 464, .79, 25, False),
        inked("M68 633L487 411L705 486L697 549L337 1005L63 718Z", "#594052", 2.45),
        inked("M60 636L485 396L699 489L332 951Z", "#b67c78", 3.05),
        flat("M69 634L489 407L687 486L331 932Z", "#c68c7d"),
        flat("M91 638L387 473L592 440L669 474L343 728Z", "#e1a88b"),
        flat("M91 637L533 422L580 442L163 716Z", "#f0bb91"),
        flat("M173 739L667 493L620 583L295 894Z", "#a7737d"),
        flat("M269 865L605 609L333 949Z", "#885d73"),
        '<g clip-path="url(#ci-table-top)">',
        ticks(("M-75 657L634 378", "M-30 706L674 426", "M13 753L729 467", "M55 811L734 531",
               "M108 875L738 601", "M181 932L749 674"), "#9b6475", 1.3),
        specks(328, 144, (68, 404, 694, 957), ("#d39d88", "#9e6d78", "#b17b7d", "#ad7880"), -.36),
        '</g>',
        flat("M68 661L329 961L327 995L66 715Z", "#7d5265"),
        flat("M331 952L699 491L697 548L339 1005Z", "#68455f"),
        ticks(("M67 641L330 946L698 490", "M335 963Q480 779 617 620", "M78 659L151 750"),
              "#da9d83", 2.2),
        table_folder(423, 553, .72, -16, "#ba8b81"),
        table_folder(531, 504, .49, 3, "#bc8d82"),
        table_folder(335, 624, .96, -17, "#b78582"),
        table_folder(264, 734, 1.02, -11, "#a9767b"),
        chair(203, 827, 1.72, -18, True),
        chair(567, 716, 1.38, 17, False),
        chair(478, 814, 1.69, 21, True),
        flat("M0 1063L89 1112L133 1280H0Z", "#51405d"),
        chair(398, 954, 2.36, 25, False),
    ]
    return ''.join(art)


def jury_table(progress=.5):
    angle = .18 - .36 * progress
    shift = 1 + .009 * sin(progress * pi)
    art = jury_room()
    return group(art, f"translate(360 640) rotate({angle:.3f}) scale({1.008 * shift:.5f}) translate(-360 -640)")


@lru_cache(maxsize=1)
def files_wall():
    return "".join((
        box(0, 0, 720, 1280, "#634963"),
        flat("M0 0H720V630L0 909Z", "#795b76"),
        flat("M0 234L720 36V357L0 781Z", "#987183"),
        flat("M0 346L720 103V207L0 586Z", "#be8c87"),
        flat("M0 714L720 462V1280H0Z", "#573e5b"),
        flat("M0 968L720 714V1280H0Z", "#493651"),
        inked("M-10 142Q283 147 720 57L732 116Q282 222-20 198Z", "#9a757a"),
        flat("M0 143Q299 148 719 59V82Q270 184 0 164Z", "#cc9a87"),
        inked("M76 173L666 129L650 347L88 423Z", "#7b586b", 2.02),
        inked("M87 194L645 151L638 330L101 394Z", "#997384", 1.65),
        flat("M91 198L644 156L641 258L96 344Z", "#b38b8d"),
        inked("M236 265L433 245L431 270L234 297Z", "#6f526f", 1.73),
        flat("M252 269L420 252L418 262L248 287Z", "#d7a894"),
        inked("M-14 415L720 345V673L-15 762Z", "#71516a", 2.5),
        flat("M0 418L720 352V372L0 449Z", "#bd8b85"),
        specks(1981, 159, (0, 19, 720, 1280), ("#ad7e82", "#73516d", "#8f677d", "#966c7b"), -.27),
    ))


@lru_cache(maxsize=1)
def open_drawer():
    return "".join((
        flat("M0 659L720 649V1280H0Z", "#4d3754"),
        inked("M-26 616L593 475L746 576L732 1280H-18Z", "#6b4e6b", 3.5),
        flat("M-20 614L593 479L716 582L35 812Z", "#3c2a42"),
        flat("M20 633L596 494L660 549L42 724Z", "#4d344d"),
        inked("M0 668L594 512L654 554L63 775L-4 750Z", "#806174", 2.12),
        flat("M29 669L593 519L639 548L121 694Z", "#ab7b80"),
        # Open two-page folder, with pockets drawn as empty silhouettes.
        inked("M75 660L389 556L519 637 297 782Z", "#a87a7b", 2.4),
        flat("M91 650L391 562L504 634L275 759Z", "#c39887"),
        inked("M96 645L386 566L469 595L512 626L236 768Z", "#e8bf9c", 2.04),
        flat("M106 641L386 570L465 596L490 621L226 751Z", "#f4d5ac"),
        flat("M107 652L462 596L479 610L273 714L192 723Z", "#fbd9a9"),
        inked("M238 769Q281 705 422 657L511 629L578 700 320 834Z", "#b7877e", 2.15),
        flat("M242 761Q278 708 423 661L512 634L568 696 317 821Z", "#d2a88a"),
        flat("M300 749L521 648L558 690L319 808Z", "#e2b894"),
        ticks(("M142 649L378 585", "M161 663L419 590", "M170 693L467 610",
               "M282 761Q422 699 526 663", "M293 768Q432 707 533 674"), "#ad7a7a", .85),
        specks(501, 52, (146, 588, 427, 706), ("#deb38f", "#c29281", "#e5be94"), -.45),
        inked("M-17 731L184 822L719 589L713 747L187 1008L-20 916Z", "#885975", 3.2),
        flat("M-8 742L183 830L720 597V620L183 871L-8 785Z", "#b78183"),
        flat("M-11 810L186 897L719 663L715 744L186 1000L-11 914Z", "#714f6e"),
        flat("M-12 883L187 966L714 727L712 749L185 1004L-12 913Z", "#594560"),
        inked("M268 871L487 770L505 786L503 806L285 913L268 904Z", "#594155", 1.8),
        flat("M275 875L486 777L498 786L497 796L282 900Z", "#d6a28a"),
        ticks(("M277 876L490 778", "M287 899L494 797", "M-10 912L187 999", "M188 844L722 603"),
              "#ad7c81", 1.75),
        flat("M0 992L190 1073L604 876L719 908V1280H0Z", "#4d3c58"),
        flat("M0 1061L190 1146L690 958L720 992V1280H0Z", "#51435f"),
    ))


def no_charges(progress=.5):
    amount = 9.4 * (1 - progress) ** 2
    return files_wall() + group(open_drawer(), f"translate(0 {-amount:.2f})")
