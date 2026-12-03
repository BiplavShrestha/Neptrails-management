"""The widow's request represented by an original envelope and letter prop."""

from functools import lru_cache
from math import sin

from ink import box, mark, oval
from set_details import flat, glyph, group, inked, specks, ticks


@lru_cache(maxsize=1)
def wood():
    return "".join([
        box(0, 0, 720, 1280, "#47405b"),
        flat("M-12 943L720 428V1073L434 1280H-15Z", "#62516a"),
        flat("M0 1022L720 582V620L0 1116Z", "#8f6878"),
        flat("M0 1192L720 725V845L53 1280H0Z", "#73546a"),
        flat("M0 0H720V163L0 563Z", "#3f3d59"),
        flat("M0 1223L720 1074V1280H0Z", "#544965"),
        ticks(("M-22 314L720 41 M-23 519L737 150 M-25 779L743 329 M-20 1057L731 614",
               "M-11 1260L724 819 M168 1282L741 939 M430 1289L746 1092"),
              "#4b3a54", 2.6),
        ticks(("M-4 796L717 349 M59 1023L682 658 M49 1224L703 837 M432 1280L721 1099",),
              "#825e71", 1.6),
        specks(1982, 380, (0, 0, 720, 1280), ("#775c71", "#433b56", "#986d7a", "#98758b"), -.58),
        '<defs><filter id="letter-tungsten"><feGaussianBlur stdDeviation="30"/></filter></defs>',
        group(flat("M529 287Q380 511 0 1125L337 1197L720 586L645 284Z", "#d38e77"),
              attrs='opacity=".40" filter="url(#letter-tungsten)"'),
        flat("M550 322L0 1192L216 1198L691 556L627 328Z", "#b38180"),
        flat("M562 319L148 1061L220 1091L683 525L621 329Z", "#cc9485"),
        flat("M110 1280L689 913H722V1280Z", "#493d56"),
    ])


def typing_keys():
    keys = []
    for row in range(4):
        for column in range(10 - row // 2):
            x = 48 + column * 21 + row * 7
            y = 285 + row * 19
            keys.append(inked(f"M{x} {y}l15 0 3 12-16 1Z", "#756477" if column % 3 else "#918192", 1))
            keys.append(mark(f"M{x+4} {y+4}q4 -1 7 0", "#c5a7a1", .83))
    return "".join(keys)


@lru_cache(maxsize=1)
def typewriter():
    shape = "".join([
        inked("M13 225Q6 236 13 254L40 367Q47 386 73 386L259 382Q280 379 289 342L293 238"
              "Q292 219 269 210L32 208Z", "#65566a", 2.1),
        flat("M25 250L278 238L279 283L33 299Z", "#8d7786"),
        flat("M40 351L284 347Q278 378 258 380L71 386Q46 388 40 369Z", "#4d405a"),
        inked("M34 284L277 273L273 351L45 366Z", "#453b54", 1.7),
        inked("M17 216L41 195L264 196L279 204L278 224L25 235Z", "#4a4057", 1.7),
        inked("M27 203L9 163L11 141L274 144L285 153L284 176L276 204Z", "#54465b", 1.7),
        flat("M18 148L274 152L282 158L280 165L19 160Z", "#967885"),
        flat("M41 166L260 171L256 196L46 195Z", "#302b43"),
        inked("M35 138L47 61L261 67L259 147Z", "#aa8c88", 1.3),
        flat("M46 66L252 71L252 135L39 133Z", "#d2ab96"),
        ticks(("M53 85l174 4 M53 95l133 3 M53 106l150 3 M53 116l120 3",),
              "#967c86", .9),
        ticks(("M25 253L269 241", "M55 372L259 361"), "#a37c87", 1.3),
        typing_keys(),
        inked("M78 351L204 343L205 355L81 363Z", "#847082", 1.25),
        glyph(167, 263, "PORTABLE", 10, "#cdb2a2", "Arial"),
    ])
    return group(shape, "translate(-83 108) rotate(-15 172 235) scale(1.10)")


@lru_cache(maxsize=1)
def paper():
    layers = "".join([
        flat("M141 618L511 489L640 1010L268 1138Z", "#493748"),
        inked("M159 602L519 484L634 1001L263 1124Z", "#b38278", 1.7),
        flat("M170 612L529 500L633 994L265 1120Z", "#bd9984"),
        inked("M193 573L540 541L617 969L260 1026Z", "#c1a287", 1.9),
        inked("M201 565L550 529L621 956L267 1005Z", "#dfc09c", 2.05),
        flat("M203 622L556 567L579 707L236 858Z", "#f3d6ab"),
        flat("M241 862L580 701L621 954L266 1004Z", "#c4a088"),
        flat("M293 944L617 934L620 955L270 1005L263 976Z", "#b08b7f"),
        ticks(("M215 571L550 535 M233 626L563 578 M275 998L616 954 M270 1008L610 967",),
              "#a88178", 1.3),
        group("".join([
            glyph(248, 650, "NOVEMBER 1982", 17, "#71515a", "Courier New"),
            ticks(("M251 685H539", "M251 713H549", "M251 739H470",
                   "M251 781H545", "M251 807H549", "M251 834H513", "M251 861H483"),
                  "#9a7776", 1.1),
        ]), "rotate(-7 441 800)"),
        group(specks(65, 100, (263, 901, 590, 953), ("#987270", "#cc9d87", "#d5b197"), -.23),
              attrs='opacity=".53"'),
        inked("M300 942L626 855L687 1018L362 1116Z", "#d4af89", 2.15),
        flat("M304 944L626 857L635 882L317 972Z", "#e7c396"),
        flat("M327 1021L646 912L686 1017L362 1114Z", "#b68b78"),
        ticks(("M300 942L471 1020L626 855", "M361 1114L433 1007 M684 1017L537 982"),
              "#9b7370", 1.74),
        group(flat("M397 994H610V1060H397Z", "#e1c39e")
              + glyph(410, 1020, "MISSOURI", 15, "#684851")
              + glyph(410, 1040, "ATTORNEY GENERAL", 15, "#684851"),
              "rotate(-15 510 1027)"),
    ])
    return layers


@lru_cache(maxsize=1)
def fixture():
    return "".join([
        inked("M706 124L653 151L598 307L606 322L663 304L719 202Z", "#67505f", 2.0),
        flat("M700 149L662 169L618 292L642 292L717 172Z", "#a57771"),
        inked("M542 314Q561 275 590 269Q645 257 702 329L683 370Q599 394 510 351Z", "#a76e64", 2.15),
        flat("M550 311Q579 277 615 277Q656 283 687 325Q621 313 550 335Z", "#d7916f"),
        flat("M526 345Q601 327 688 346L685 361Q606 391 525 360Z", "#704856"),
        oval(603, 356, 78, 15, "#e7b083", "#53394d", 1.5),
        oval(603, 354, 59, 10, "#fae0a8", None),
        mark("M551 350Q596 344 654 351", "#fff0c4", 2.4),
        flat("M599 331l3 13 12 2-12 4-3 13-3-13-13-4 13-2Z", "#f9dcb1"),
    ])


def letter_desk(progress=.5):
    t = max(0, min(1, progress))
    page = group(paper(), f"translate({-6 * (1 - t):.2f} {16 * (1 - t):.2f}) rotate({1.27 * (1 - t):.2f} 426 842)")
    glimmer = group(flat("M519 556L570 553L343 1070L306 1052Z", "#ffe5b3"),
                    f"translate({10 + 16*t:.2f} 0)", f'opacity="{.085 + .035*sin(t*3.2):.3f}"')
    return "".join([wood(), typewriter(), page, glimmer, fixture()])
