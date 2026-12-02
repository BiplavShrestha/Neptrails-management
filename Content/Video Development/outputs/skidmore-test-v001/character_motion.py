"""Shot motion layered onto the approved 720 × 1280 Skidmore drawings."""

from functools import lru_cache
from math import pi, sin
from random import Random

from storyboard import (
    cap, clothes, fill, foreground_neck, hand, interior, lowered_head, mark,
    original_cab_foreground, oval, push, room, second_bystander, shirt,
    transform, witness_head,
)


def ease(start, end, value):
    amount = max(0.0, min(1.0, (value - start) / (end - start)))
    return amount * amount * (3 - 2 * amount)


@lru_cache(maxsize=1)
def cab_layers():
    cast = transform(lowered_head(), "translate(-24 53) rotate(-14 376 711)")
    return interior(), shirt() + cast, original_cab_foreground()


CAB_MOTES = []
rng = Random(9007)
for index in range(21):
    CAB_MOTES.append((
        rng.uniform(39, 694), rng.uniform(217, 921), rng.uniform(-8, 24),
        rng.uniform(-21, 11), rng.uniform(.7, 2.4), rng.uniform(.6, 2.4),
        ("#e7b798", "#d8aca9", "#e7b6b1")[index % 3],
    ))


def passing_cab_light(progress):
    """Slide dim street reflections over the far glass, before foreground layers."""
    drift = 141 * ease(.05, .95, progress)
    intensity = .31 + .17 * sin(pi * progress)
    beam = "".join([
        fill("M-106 612L208 327L441 181L496 196L220 366L-58 645Z", "#d99e9a"),
        fill("M-72 626L219 344L453 185L473 194L238 359L-52 644Z", "#eab497"),
        fill("M276 546L473 358L601 275L641 284L483 386L332 560Z", "#bf8fa5"),
        mark("M-27 595Q139 427 235 357L460 201", "#f2bd99", 3.1),
    ])
    return '<g clip-path="url(#cm-cab-glass)">' + transform(
        beam, f"translate({drift:.2f} {5 - 16 * progress:.2f})",
        f'filter="url(#cm-cab-reflect)" opacity="{intensity:.3f}"',
    ) + '</g>'


def floating_motes(progress):
    flecks = []
    for index, (x, y, vx, vy, radius, phase, color) in enumerate(CAB_MOTES):
        px = x + progress * vx + 3.8 * sin(progress * pi + phase)
        py = y + progress * vy
        brightness = .18 + .34 * (.5 + .5 * sin(progress * 4.5 + phase))
        # Keep the closest particles away from the face in the center.
        if 191 < px < 565 and 289 < py < 718:
            continue
        flecks.append(
            f'<g opacity="{brightness:.3f}">'
            + oval(round(px, 2), round(py, 2), radius, radius * .72, color)
            + '</g>'
        )
        if index % 5 == 0:
            flecks.append(mark(f"M{px:.2f} {py:.2f}l2.6 -1.7", "#c3909b", .75))
    return ''.join(flecks)


def cab_motion(progress):
    interior_art, cast, rim = cab_layers()
    masks = '''<defs>
        <clipPath id="cm-cab-glass"><path d="M0 153Q366 156 715 294L715 756Q446 670 3 681Z"/></clipPath>
        <filter id="cm-cab-reflect" x="-10%" y="-10%" width="120%" height="120%">
            <feGaussianBlur stdDeviation="4.7"/>
        </filter>
    </defs>'''
    foreground = transform(
        fill("M422 843L469 821L698 659L693 701L505 875L465 896Z", "#d6938b")
        + fill("M475 865L666 695L687 682L677 718L488 888Z", "#e4ab91"),
        f"translate({-17 + 44 * progress:.2f} {15 - 25 * progress:.2f})",
        f'opacity="{.14 + .09 * sin(pi * progress):.3f}"',
    )
    art = masks + interior_art + passing_cab_light(progress) + cast
    art += foreground + floating_motes(progress) + rim
    return push(art, progress, .067, 6)


EYE_SHAPES = (
    "M257 430C258 410 280 402 298 409C316 416 317 433 309 443C293 458 271 454 257 430Z",
    "M333 419C335 396 358 383 378 387C402 392 413 413 406 430C393 451 350 452 338 435Q333 428 333 419Z",
)
PUPILS = (
    (270, 430, 6.7, 8.4, 268, 427, 1.35, 1.6),
    (351, 415, 8.1, 9.0, 349, 412, 1.40, 1.54),
)


@lru_cache(maxsize=1)
def witness_layers():
    return room(), clothes(), witness_head(), foreground_neck(), hand()


def adjusted_gaze(head, progress):
    # The eye moves first. Her head follows before she settles at the jamb.
    eye_left = ease(.36, .52, progress)
    eye_return = ease(.70, .91, progress)
    dx = 5.5 * (1 - eye_left) + 1.4 * eye_return - 2.4 * eye_left
    dy = 2.2 * ease(.15, .28, progress) - 2.4 * ease(.41, .62, progress)
    for x, y, rx, ry, hx, hy, hrx, hry in PUPILS:
        old = oval(x, y, rx, ry, "#281e32")
        new = oval(round(x + dx, 2), round(y + dy, 2), rx, ry, "#281e32")
        head = head.replace(old, new, 1)
        old_glint = oval(hx, hy, hrx, hry, "#f5e6c7")
        new_glint = oval(round(hx + dx, 2), round(hy + dy, 2), hrx, hry, "#f5e6c7")
        head = head.replace(old_glint, new_glint, 1)
    return head


def closing_lids(progress):
    blink = ease(.235, .32, progress) * (1 - ease(.344, .442, progress))
    if blink < .006:
        return ""
    left = f"Q274 {405 + 28 * blink:.2f} 291 {404 + 28 * blink:.2f}Q304 {406 + 27 * blink:.2f} 318 {425 + 8 * blink:.2f}"
    right = f"Q354 {385 + 34 * blink:.2f} 373 {383 + 37 * blink:.2f}Q395 {384 + 36 * blink:.2f} 413 {410 + 10 * blink:.2f}"
    eye_left = (fill(f"M251 426{left}V396H251Z", "#e89d86")
                + fill(f"M251 {452 - 26 * blink:.2f}Q282 {460 - 28 * blink:.2f} 319 {447 - 14 * blink:.2f}V459H251Z", "#e6a18c")
                + mark(f"M251 426{left}", "#5b3140", 2.2))
    eye_right = (fill(f"M327 413{right}V380H327Z", "#bd7479")
                 + fill(f"M327 {444 - 31 * blink:.2f}Q369 {456 - 36 * blink:.2f} 413 {440 - 20 * blink:.2f}V456H327Z", "#bd7980")
                 + mark(f"M327 413{right}", "#523140", 2.35))
    definitions = '<defs>' + ''.join(
        f'<clipPath id="cm-lid-{i}"><path d="{shape}"/></clipPath>'
        for i, shape in enumerate(EYE_SHAPES)
    ) + '</defs>'
    return definitions + ''.join(
        f'<g clip-path="url(#cm-lid-{i})">{lid}</g>'
        for i, lid in enumerate((eye_left, eye_right))
    )


def witness_motion(progress):
    room_art, clothes_art, head, neck_art, hand_art = witness_layers()
    lean = ease(.015, .66, progress) - .10 * ease(.69, .98, progress)
    shoulder = .28 + .72 * lean
    torso = transform(clothes_art, f"translate({-3.5 * shoulder:.2f} {shoulder:.2f})")
    face = transform(
        adjusted_gaze(head, progress) + closing_lids(progress) + neck_art,
        f"translate({-3.0 - 9.2 * lean:.2f} {-1.5 * lean:.2f}) rotate({.85 - 3.7 * lean:.2f} 405 743)",
    )

    settle = ease(.40, .61, progress) - .65 * ease(.70, .96, progress)
    stretch = 1 + .037 * settle
    grip = transform(
        hand_art,
        f"translate({518 + .7 * settle:.2f} {788 - 2.6 * settle:.2f}) "
        f"rotate({1.5 * lean - 2.2 * settle:.2f}) scale({stretch:.4f} 1) translate(-518 -788)",
    )
    art = room_art + second_bystander(ease(.24, .89, progress)) + torso + face + grip
    return push(transform(art, "translate(-28 -40) scale(1.09)"), progress, .03, -7)
