"""Scene variants for the full Skidmore storyboard and final render."""

from functools import lru_cache
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parent
for dependency in ("skidmore-full-design-v001", "skidmore-storyboard-v001", "skidmore-design-v002"):
    sys.path.insert(0, str(ROOT.parent / dependency))

from case_file import case_file
from case_inserts import calendar_pad, jury_table, no_charges, postponed_calendar, wall
from courthouse import courthouse
from grocery import grocery
from letter_desk import letter_desk
from main_street import make_main_street, townsperson
from mcelroy_frame import interior, mcelroy_frame
from set_details import flat, glyph, group, inked, specks, ticks
from storyboard import cab, pickup, witness


def hide_layers(art, *layers):
    selectors = ",".join("#" + name for name in layers)
    return f"<style>{selectors}{{display:none}}</style>" + art


def street(progress=.5):
    return make_main_street(progress)


def street_empty(progress=.5):
    return hide_layers(make_main_street(progress), "ms-foreground", "ms-extras", "ms-truck")


def passenger(progress=.5):
    light = f'{53 * progress - 20:.2f}'
    seat = "".join([
        flat("M0 1280V822Q17 774 62 747Q143 714 228 763Q284 819 282 957L256 1280Z", "#544360"),
        flat("M0 865Q55 789 132 797Q207 803 241 869Q259 906 241 963L117 1280H0Z", "#786080"),
        flat("M0 900Q49 833 106 837Q156 833 197 879L152 900Q90 865 25 962Z", "#a98791"),
        ticks(("M0 1025Q82 918 166 922", "M141 1240Q187 1058 221 990"), "#573b57", 2.4),
        inked("M720 655L638 666L575 861L553 1280H720Z", "#49384e", 2.3),
        flat("M673 662Q679 830 636 919L618 1280H720V659Z", "#67465b"),
        flat("M690 668L710 674Q700 885 646 969L626 1280H613L631 967Q688 834 690 668Z", "#987183"),
        specks(4711, 90, (9, 888, 152, 1280), ("#5a455e", "#947087", "#a78392"), -.29),
    ])
    glass = group(flat("M356 229L409 238L639 641L553 654Z", "#edb098"),
                  f"translate({light} 0)", 'opacity=".36"')
    return interior() + glass + seat


def reporter_notes(progress=.5):
    notebook = "".join([
        inked("M66 762L407 630L573 908L229 1052Z", "#7a5768", 2.0),
        inked("M69 749L406 615L562 894L228 1039Z", "#cbc095", 2.05),
        flat("M79 752L406 620L476 745L159 900Z", "#e6c8a0"),
        flat("M159 900L476 745L559 891L229 1036Z", "#b28c86"),
        ticks(("M114 773L409 659", "M127 796L422 681", "M143 819L433 702",
               "M155 844L451 727", "M171 869L465 751", "M187 893L479 777",
               "M205 920L498 802", "M218 942L513 824", "M231 966L526 849"),
              "#937384", 1.3),
        ticks(("M161 803l48-22m13-6 50-20", "M198 852l63-27m16-6 25-10",
               "M228 897l77-34m5-2 33-16"), "#664858", 2.0),
        inked("M368 963L564 797L577 802L589 817L391 990L365 994Z", "#3c3255", 1.6),
        flat("M371 961L565 796L571 804L381 974Z", "#806f96"),
        flat("M365 994L375 976L390 988Z", "#d5ab8f"),
    ])
    foreground = "".join([
        inked("M-22 916L167 678L728 847L724 1280H-27Z", "#51405d", 2.2),
        flat("M-10 943L170 685L723 850L723 903L-10 1278Z", "#7e5c70"),
        flat("M-10 1073L298 728L424 765L91 1280H-10Z", "#ac7d81"),
        ticks(("M-8 1056L256 716", "M140 1284L532 789", "M440 1280L696 841"),
              "#5b4362", 1.5),
    ])
    return witness(progress) + foreground + group(
        notebook, f"translate({27 * (1 - progress):.2f} {54 - 21*progress:.2f})"
    )


def pending_calendar(progress=.5):
    return wall() + group(calendar_pad(), f"translate(0 {4 * (1 - progress):.2f}) rotate({-.65+progress*.65:.2f} 385 661)")


def court_attendance(progress=.5):
    extras = [
        townsperson(170, 1163, 1.35, True, "#5c4567", "#3a354e", "#956d81", 1, progress * .2),
        townsperson(635, 1184, 1.48, False, "#4a466c", "#59425e", "#aa7b83", 0, .13 * progress),
    ]
    return courthouse(progress) + group("".join(extras), attrs='opacity=".84"')


@lru_cache(maxsize=8)
def paper_card(title):
    panel = "".join([
        flat("M146 580L516 473L630 938L256 1080Z", "#473749"),
        inked("M129 551L510 466L615 921L234 1057Z", "#c29c84", 1.7),
        flat("M133 554L507 470L551 663L188 833Z", "#edcfa5"),
        flat("M188 833L550 662L611 920L234 1055Z", "#cea689"),
        ticks(("M160 570L499 494", "M236 1044L602 915"), "#a17b77", 1.5),
        group("".join([
            glyph(199, 680, "CASE RECORD", 23, "#73525d"),
            ticks(("M198 716H511", "M197 746H413", "M200 769H501", "M198 804H465"),
                  "#997581", 1.3),
            inked("M194 846H525V913H193Z", "none", 2, "#95525f"),
            glyph(211, 890, title, 27, "#824655", tracking=1.7),
        ]), "rotate(-12 371 764)"),
        group(specks(4857, 126, (231, 846, 563, 970), ("#aa8480", "#ddaa91", "#9e7275"), -.2),
              attrs='opacity=".39"'),
    ])
    return panel


def marked_paper(title, progress):
    return wall() + group(paper_card(title),
                          f"translate({-18 * (1-progress):.2f} {14*(1-progress):.2f}) "
                          f"rotate({1.7*(1-progress):.2f} 373 774)")


def conviction(progress=.5):
    return marked_paper("CONVICTED", progress)


def bond(progress=.5):
    return marked_paper("OUT ON BOND", progress)


def inquiry(progress=.5):
    return marked_paper("FEDERAL INQUIRY", progress)


def names_sealed(progress=.5):
    art = inquiry(progress)
    paper = "".join([
        flat("M207 680L500 622L504 633L211 694Z", "#473448"),
        flat("M278 757L491 714L495 725L281 768Z", "#4d3548"),
        flat("M252 788L455 748L458 758L257 800Z", "#614354"),
    ])
    return art + group(paper, f"translate({-18*(1-progress):.2f} {14*(1-progress):.2f})")


SCENES = {
    "pickup": pickup, "street": street, "street_empty": street_empty, "passenger": passenger,
    "drawer": no_charges, "calendar": pending_calendar, "mcelroy": lambda t: mcelroy_frame(),
    "reporter": reporter_notes, "witness": witness, "grocery": grocery, "register": grocery,
    "conviction": conviction, "bond": bond, "court": courthouse, "hearing": court_attendance,
    "postponed": postponed_calendar, "cab": cab, "jury": jury_table, "inquiry": inquiry,
    "redacted": names_sealed, "letter": letter_desk, "archive": case_file,
}


def with_lens(art, scale, center_x, center_y, progress, direction):
    zoom = scale * (1.018 + .061 * progress)
    x = min(720 - 360 / zoom, max(360 / zoom, center_x + direction * (progress - .5) * 18))
    y = min(1280 - 640 / zoom, max(640 / zoom, center_y + (progress - .5) * 15))
    return group(art, f"translate(360 640) scale({zoom:.5f}) translate({-x:.2f} {-y:.2f})")


def build_scene(key, lens, progress, direction):
    return with_lens(SCENES[key](progress), *lens, progress, direction)
