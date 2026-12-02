"""Original 720 × 1280 courthouse set for the full Skidmore short."""

from functools import lru_cache
from math import sin, pi
from random import Random

from ink import box, mark, oval, path

SEPIA = "#291928"
CREAM = "#f5e6c7"
COBALT = "#45539a"
LAVENDER = "#b8b4d8"
SALMON = "#df8671"
GOLD = "#c99a52"


def lit_window(x, y, scale, slant):
    """An arched sash window attached to the left wall's depth plane."""
    art = [f'<g transform="translate({x} {y}) scale({scale}) skewY({slant})">']
    outer = "M0 12Q15-20 43-26Q77-30 103 1Q120 19 122 44L122 272H0Z"
    inside = "M11 17Q29-13 56-12Q104-10 110 43L111 256H11Z"
    art.extend([
        path(outer, "#56476c", SEPIA, 2.9),
        path("M2 39V264L8 272H17V30Q23-10 54-21Q19-18 2 39Z", "#896282", None),
        path(inside, "#cab2c9", SEPIA, 1.8),
        path("M12 166L110 143V256H12Z", "#a28ab5", None),
        path("M12 107L110 98V143L12 178Z", "#ffc69e", None),
        path("M12 17Q30-14 56-12Q104-9 110 43V84L12 103Z", "#ffe3b2", None),
        path("M24 10Q62-18 98 22L108 68 25 85Z", "#f4bb99", None),
        path("M51-13L60-11V257H52Z M11 84L111 84V92H11Z M11 174L111 174V185H11Z", "#9a657c", SEPIA, 1.25),
        path("M52-7L56-10V257H52Z M12 85h40v3H12Z M61 85h49v3H61Z M12 176h39v5H12Z M61 176h49v5H61Z", "#ffe1b6", None),
        path("M-10 255L120 255L137 272L125 282H-9Z", "#c58486", SEPIA, 2.3),
        path("M-7 258H119L131 270H-7Z", "#edbc9d", None),
        path("M-5 270H132L125 280H-5Z", "#644f73", None),
        mark("M15 234l34-11m17-6 30-15m-76-78 23-10m23-10 32-10", "#d8a7a6", 2.15),
        mark("M2 49v42m1 22v37m118-29v29m-93 109h39m9 0h20", "#80566d", 2.1),
        '</g>',
    ])
    return ''.join(art)


def near_pew(x, y, scale):
    """Stack one pew into the perspective, drawn in warm oak and cool shadows."""
    art = [f'<g transform="translate({x} {y}) scale({scale})">']
    art.extend([
        path("M-281 107Q-100 33 112-12L181 3 173 151Q52 176-253 364L-283 296Z", "#574257", SEPIA, 2.9),
        path("M-293 148Q-80 42 103 4L129 45Q-66 96-277 222Z", "#aa6871", None),
        path("M-286 141Q-55 37 104 6L114 14Q-91 72-287 180Z", "#e1a07b", None),
        path("M-282 189Q-64 85 131 33L150 105Q-57 168-287 291Z", "#674956", None),
        path("M-293 214Q-47 109 139 64L144 83Q-59 140-285 258Z", "#865464", None),
        path("M-263 257Q-33 155 150 109L154 138Q-79 224-277 349Z", "#393149", None),
        path("M99 11q19-27 42-26 26 2 33 22 6 16-9 28l-6 37 7 82q-4 19-21 21l-22-18-13-101q-18-9-11-45Z", "#ac6870", SEPIA, 3.05),
        path("M106 11q13-24 31-21 21 1 33 17l-5 17Q151 7 135 10l-17 14 4 82 16 62-10-6-16-60-7-52z", "#d19083", None),
        path("M138 14q9 8 21 7l-12 43 9 89-11 17-17-13-7-47-4-71q6-16 21-25Z", "#714b62", None),
        path("M110 59q16-24 34-31l6 17-10 19 3 28-18 6-10-17Z", "#9a5b69", None),
        mark("M102 22q7-27 34-31m19 26q9 11 5 20m-33 33 1 27 9 28m13 16 2 13m-12-74 1 7", "#75485b", 1.8),
        mark("M-263 143Q-123 81-6 42M-152 136Q-70 96 37 67M-181 170l88-39m144-63 32-8", "#b97674", 2.4),
        mark("M-120 171l81-31m7-1 43-11m-26 29 59-19m-115 62 33-16 M-262 295l56-31m16-9 21-8", "#3e3047", 2.1),
        '</g>',
    ])
    return ''.join(art)


@lru_cache(maxsize=1)
def empty_courtroom():
    rng = Random(1936)
    art = ['''
      <defs>
        <filter id="ch-distance" x="-5%" y="-6%" width="110%" height="112%"><feGaussianBlur stdDeviation="1.1"/></filter>
        <clipPath id="ch-floor">
          <path d="M0 959L410 701L720 737V1280H0Z"/>
        </clipPath>
      </defs>
    ''']

    def p(d, color, width=1.7):
        art.append(path(d, color, SEPIA, width))

    def f(d, color):
        art.append(path(d, color, None))

    def m(d, color, width=1.32):
        art.append(mark(d, color, width))

    art.append('<g id="ch-architecture">')
    art.append(box(0, 0, 720, 1280, "#8c6983"))
    f("M0 0H720V335L423 459L0 186Z", "#594669")
    f("M0 0H720V69L423 433L0 110Z", "#695076")
    f("M0 75L423 407L720 132V252L432 455L0 153Z", "#785a7c")
    f("M0 123L416 440L720 225V276L422 466L0 185Z", "#b17880")
    f("M0 142L423 454L720 244V256L423 461L0 152Z", "#d39082")
    m("M-4 123L420 441 720 226 M15 6L422 392 705 -12", "#493858", 2.9)
    p("M0 186L424 466L431 731L-15 968Z", "#98768b", 2.1)
    f("M0 211L426 478L426 597L0 361Z", "#ac8794")
    f("M0 323L424 524L428 613L0 421Z", "#b58d96")
    f("M0 512L429 606L431 706L0 881Z", "#7b6385")
    f("M0 593L433 634L436 699L0 915Z", "#685578")
    p("M419 461L724 254V753L432 710Z", "#a4768a", 2.0)
    f("M425 474L720 277V404L429 551Z", "#b68a96")
    f("M427 545L720 396V461L428 592Z", "#b7848f")
    f("M429 597L720 469V652L429 674Z", "#8d6684")
    f("M429 666L720 623V747L429 712Z", "#6b516e")
    f("M565 376L578 370L575 726L562 725Z M654 317L665 307L667 744L654 744Z", "#805b7a")
    m("M566 382L563 719M657 328L654 734M428 631L719 534", "#735574", 1.9)
    art.append(lit_window(-36, 254, 1.56, 25))
    art.append(lit_window(180, 410, .79, 20))
    art.append(lit_window(296, 482, .53, 18))
    art.append(lit_window(368, 526, .34, 15))
    p("M0 806L430 686L434 730L-17 960Z", "#826273")
    f("M0 821L429 699L430 710L0 859Z", "#ac7f82")
    m("M-10 854Q258 751 429 705M18 876L9 891m171-88-2 12m99-55-3 11", "#634d6c", 1.7)
    art.append('</g>')

    art.append('<g id="ch-flooring">')
    f("M0 959L410 701L720 737V1280H0Z", "#765b76")
    f("M0 968L410 709L720 748 640 811 0 1108Z", "#ab7e86")
    f("M0 1176L407 724L718 743L604 825 147 1290H0Z", "#af7d86")
    f("M167 1280L448 757L688 741L627 903L330 1280Z", "#cc9386")
    f("M210 1280L445 783L597 769L527 938L310 1280Z", "#db9e8a")
    f("M389 1280L556 900L715 809V1280Z", "#624c6d")
    f("M432 1280L573 967L719 899V1280Z", "#594565")
    art.append('<g clip-path="url(#ch-floor)">')
    for bottom in range(-125, 1160, 111):
        high = 433 + (bottom - 420) * .19
        m(f"M{bottom} 1290Q{bottom*.77 + 123:.1f} 963 {high:.1f} 700", "#80576c", 1.45)
    for n in range(186):
        x, y = rng.randint(0, 720), rng.randint(731, 1278)
        m(f"M{x} {y}l{rng.randint(1,13)} {-rng.randint(0,3)}", rng.choice(("#936b7e", "#89617c", "#da9e91", "#9a6d7f")), rng.uniform(.55, 1.15))
    art.append('</g></g>')

    art.append('<g id="ch-gallery" filter="url(#ch-distance)">')
    p("M483 704L483 528Q495 504 523 503Q558 496 565 517L568 723Z", "#725673")
    p("M491 712L492 534Q500 516 523 511Q545 507 557 523L558 719Z", "#403851")
    f("M492 542Q498 522 521 516Q544 513 551 528L550 693L497 679Z", "#524761")
    f("M496 543Q511 517 535 521L533 690L498 691Z", "#68516d")
    f("M499 552L533 531 534 570 498 586Z", "#98728a")
    f("M500 559L531 541 532 559 500 574Z", "#d1978f")
    m("M535 533Q530 625 535 685m-34-95 27-1m-34 103 54 7", "#9c788c", 1.55)
    art.append(oval(546, 627, 2.7, 2.9, "#c38e76"))
    p("M477 701L569 715L584 728L489 717Z", "#9f7680")
    f("M487 714L581 728 578 738 491 723Z", "#65536e")
    p("M419 696L454 690 475 694 477 750 412 749Z", "#795776", 1.1)
    f("M413 704L459 693 475 695 475 703 412 718Z", "#a87683")
    art.append('</g>')

    art.append('<g id="ch-bench">')
    p("M569 722L679 679L744 701L748 831L700 859L579 812Z", "#664461", 2.3)
    p("M565 715L679 674L746 695L749 704L680 690L567 728Z", "#9c666f", 2.05)
    f("M567 715L678 675L744 695L741 700L682 682L567 722Z", "#c9917c")
    f("M577 728L624 714L628 817L581 803Z", "#936578")
    f("M639 709L676 695L680 839L639 828Z", "#79536b")
    f("M691 697L739 710L740 813L702 842L700 729Z", "#583c57")
    m("M583 738l34-12m-33 20 5 43 32 12m31-89 18-7m-20 17 20-7 5 102", "#bd7f80", 1.15)
    m("M581 801l86 31m-58-71 2 17m56-65 3 20m36 10 1 46", "#4e374d", 1.55)
    art.append('</g>')

    art.append('<g id="ch-pews">')
    art.append(near_pew(300, 694, .34))
    art.append(near_pew(243, 721, .51))
    art.append(near_pew(163, 760, .72))
    art.append(near_pew(90, 835, 1.02))
    art.append(near_pew(1, 950, 1.51))
    p("M684 787l26-15 10 10v498h-40q-20-19-13-48l4-233-7-188z", "#594257", 2.6)
    f("M686 787l28-13 6 10v15l-21 4-14 24 9 283-4 170h-22l1-237-6-219z", "#865660")
    p("M558 781l162 50v35l-178-70z", "#865665", 1.95)
    p("M558 777L720 825V840L548 789Z", "#bb7f78", 1.85)
    f("M558 778L720 829V835L553 786Z", "#d2927d")
    p("M557 794l18 9 6 229-18 18-12-17 6-92-6-123z", "#74536b", 1.52)
    f("M557 796l8 6v233l-6 7-5-10 3-92-6-124z", "#b77d82")
    p("M621 823l20 6 2 349-22 23-14-24 6-336z", "#614459", 1.7)
    f("M623 836l7 2-2 341-7 12-6-18 6-306z", "#a36c77")
    m("M588 795l39 12m14 5 40 11m-112 35-1 51m56-8-2 38m2 76-2 27m78-99 1 39", "#c98a86", 1.55)
    art.append('</g>')
    return ''.join(art)


DUST = tuple(
    (r.uniform(60, 664), r.uniform(396, 984), r.uniform(.6, 2.1), r.uniform(0, 3.7))
    for r in (Random(306),)
    for _ in range(45)
)


def courthouse(progress=.5):
    """Return raw courthouse cel art with floating dust and gently drifting light."""
    bias = -8 + progress * 16
    reflection = ''.join([
        path("M-2 615L182 505L673 861L423 948Z", "#edbaa2", None),
        path("M-10 630L186 517L632 850L524 881Z", "#ffe4b8", None),
        path("M171 579L188 565L623 892L576 915Z", "#f9cdac", None),
        path("M155 674L189 653L445 889L393 922Z", "#e6a49b", None),
    ])
    glow = f'<g opacity=".135" transform="translate({bias:.1f} 0)">{reflection}</g>'
    particles = []
    for i, (x, y, r, phase) in enumerate(DUST):
        px = x + (5 + i % 4) * progress + 4 * sin(phase + progress * pi)
        py = y - (9 + i % 8) * progress
        intensity = .22 + .24 * (.5 + .5 * sin(phase + progress * 4.1))
        particles.append(f'<g opacity="{intensity:.3f}">'
                         + oval(round(px, 2), round(py, 2), round(r, 2), round(r*.66, 2), "#ffe2b5") + '</g>')
    return empty_courtroom() + glow + ''.join(particles)
