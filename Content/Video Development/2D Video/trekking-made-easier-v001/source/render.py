"""Render this 12-shot NepTrails story with the reference 2D production assets."""
import argparse
from concurrent.futures import ProcessPoolExecutor
from functools import lru_cache
import hashlib
import json
from math import cos, hypot, pi, sin
from pathlib import Path
import subprocess
import sys

import av
from PIL import Image, ImageDraw

RUN = Path(__file__).resolve().parents[1]
ORIGINAL = Path('/Users/biplavshrestha_office/Documents/test video/shorts-studio/shorts-studio')
SHORTS = ORIGINAL / 'shorts'
for folder in (SHORTS / 'neptrails-offline-map/2d',
               SHORTS / 'neptrails-poon-hill/2d', SHORTS / 'neptrails-mascots',
               SHORTS / 'neptrails-annapurna'):
    sys.path.append(str(folder))
from offline_stage import dry_fork, tea_window, tea_overhead
from stage2d import art, cel_svg, filename, hand_tap, pine, terrain
from design_sheet import font_at
from screens import brand

W, H = 720, 1280
FPS, STEPS, SHOTS = 30, 150, 12
SIZE = (1080, 1920)
IVORY, PAPER, INK = '#fff9e9', '#f7efda', '#19362a'
GREEN, GOLD, MUTED = '#17483b', '#f8bd48', '#4d6255'
TRACK = ((.14, .83), (.21, .73), (.27, .65), (.39, .64), (.47, .55),
         (.47, .46), (.57, .40), (.66, .38), (.71, .30), (.77, .24), (.86, .16))
PINS = (
    ('Hotel', (.23, .56), 2, '#2b6350'),
    ('Campsite', (.60, .58), 4, '#376482'),
    ('Camp stay', (.54, .22), 7, '#986143'),
)
SCENES = (
    ('', 'Where are we trekking?', 'And where will we stay?'),
    ('01  /  FIND A TRAIL', 'Plan before you go', ''),
    ('01  /  FIND A TRAIL', 'Compare your trails', ''),
    ('02  /  READ THE MAP', 'Know your route', ''),
    ('03  /  OFFLINE MAP', 'Get your map ready', 'While you’re still connected'),
    ('03  /  OFFLINE MAP', 'No signal?', 'Reopen your saved trail map'),
    ('04  /  STAYS', 'See what’s nearby', ''),
    ('04  /  STAYS', 'Compare the locations', ''),
    ('04  /  STAYS', 'Choose a place to stop', ''),
    ('05  /  CHECK THE LISTING', 'Plan your stay', ''),
    ('05  /  CHECK THE LISTING', 'Check the options', ''),
    ('', '', ''),
)
ACTORS = {
    0: (('Nepte', 'curious'), ('Nepti', 'doubt')),
    1: (('Nepte', 'happy'), ('Nepti', 'curious')),
    8: (('Nepte', 'relief'), ('Nepti', 'happy')),
    11: (('Nepte', 'happy'), ('Nepti', 'happy')),
}
BOLD = 'Trebuchet MS Bold.ttf'
PLAIN = 'Trebuchet MS.ttf'
DISPLAY = 'Georgia Bold.ttf'
POSE_PHASES = (130, 134, 138, 142, 78, 82, 84)


def font(size, face=BOLD):
    return font_at(face, size)


def text(draw, xy, value, size, color=INK, align='mm', face=BOLD):
    draw.text(xy, value, fill=color, font=font(size, face), anchor=align)


def rect(draw, box, radius, fill, outline=None, width=1):
    draw.rounded_rectangle(box, radius, fill=fill, outline=outline, width=width)


def pill(draw, xy, value, fill=GREEN, ink=IVORY, size=21):
    x, y = xy
    half = (font(size).getlength(value) + 38) / 2
    rect(draw, (x-half, y-19, x+half, y+19), 18, fill)
    text(draw, (x, y), value, size, ink)


def ease(x):
    x = max(0.0, min(1.0, x))
    return x*x*(3-2*x)


def place(frame, image, x, y, width):
    scale = width / image.width
    if scale != 1:
        image = image.resize((round(width), round(image.height*scale)), Image.Resampling.LANCZOS)
    frame.paste(image, (round(x-image.width/2), round(y-image.height)), image)


def logo(frame, x, y, width, height):
    im = brand(width, height)
    frame.paste(im, (round(x-im.width/2), round(y-im.height/2)), im)


def progress(draw, index):
    draw.line((37, 54, W-37, 54), fill='#e6dcca', width=3)
    # Milestones correspond to the five feature steps, separate from time.
    point = {0: 0, 1: 1, 2: 1, 3: 2, 4: 3, 5: 3, 6: 4, 7: 4, 8: 4, 9: 5, 10: 5, 11: 5}[index]
    if point:
        draw.line((37, 54, 37 + (W-74)*(point/5), 54), fill=GOLD, width=4)
    for i in range(1, 6):
        x = 37 + (W-74)*i/5
        draw.ellipse((x-5, 49, x+5, 59), fill=GOLD if i <= point else '#f3ead6')


def heading(frame, index):
    draw = ImageDraw.Draw(frame)
    tag, title, sub = SCENES[index]
    if index == 0:
        rect(draw, (34, 76, 686, 330), 29, IVORY, '#e2d4af', 2)
        pill(draw, (360, 121), 'TREKKING MADE EASIER', GREEN, IVORY, 21)
        text(draw, (360, 200), title, 49, INK, face=DISPLAY)
        text(draw, (360, 264), sub, 46, GREEN, face=DISPLAY)
    else:
        rect(draw, (33, 88, 687, 284), 26, IVORY, '#e2d4af', 2)
        pill(draw, (360, 130), tag)
        text(draw, (360, 195), title, 47, INK, face=DISPLAY)
        if sub:
            text(draw, (360, 247), sub, 23, MUTED, face=PLAIN)
    progress(draw, index)


def lengths(points):
    return [hypot(b[0]-a[0], b[1]-a[1]) for a, b in zip(points, points[1:])]


def path_prefix(points, fraction):
    segments = lengths(points)
    remaining = fraction*sum(segments)
    out = [points[0]]
    for a, b, length in zip(points, points[1:], segments):
        if remaining >= length:
            out.append(b)
            remaining -= length
        else:
            k = max(0, remaining) / length
            out.append((a[0]+(b[0]-a[0])*k, a[1]+(b[1]-a[1])*k))
            break
    return out


def map_panel(draw, bounds, trace=1, stays=0, selected=None, labels=False, clock=0):
    x, y, w, h = bounds
    point = lambda xy: (x + xy[0]*w, y + xy[1]*h)
    rect(draw, (x, y, x+w, y+h), 17, '#e9ecd6', '#d4dabc', 2)
    for row in range(1, 13):
        pts = []
        for n in range(29):
            u = .038 + .924*n/28
            v = row/14 + .038*sin(n*.31+row*.51) + .015*cos(n*.81)
            pts.append(point((u, v)))
        draw.line(pts, fill='#c5d0b5', width=2, joint='curve')
    river = [(.03, .71), (.20, .76), (.38, .76), (.59, .71), (.82, .63), (.97, .65)]
    draw.line(list(map(point, river)), fill='#9abdb6', width=8, joint='curve')
    full = list(map(point, TRACK))
    draw.line(full, fill='#9da88b', width=9, joint='curve')
    traced = path_prefix(full, trace)
    if len(traced) > 1:
        draw.line(traced, fill='#4a613e', width=13, joint='curve')
        draw.line(traced, fill=GOLD, width=8, joint='curve')
    for tag, (px, py) in (('Start', full[0]), ('Finish', full[-1])):
        draw.ellipse((px-9, py-9, px+9, py+9), fill=GREEN, outline=IVORY, width=2)
        dx = 25 if tag == 'Start' else -32
        text(draw, (px + dx, py + 21 if tag == 'Start' else py - 24), tag, 18)
    for idx, (name, pin, attach, color) in enumerate(PINS[:stays]):
        px, py = point(pin)
        ax, ay = full[attach]
        draw.line((px, py, ax, ay), fill='#7d8a70', width=3)
        if selected == idx:
            radius = 18 + 4*sin(clock*2*pi*2)
            draw.ellipse((px-radius, py-radius, px+radius, py+radius),
                         outline='#bd722f', width=3)
        draw.ellipse((px-12, py-12, px+12, py+12), fill=color, outline=IVORY, width=2)
        draw.ellipse((px-3, py-3, px+3, py+3), fill=IVORY)
        if labels:
            width = font(18).getlength(name)
            rect(draw, (px-width/2-8, py-48, px+width/2+8, py-20), 9, IVORY)
            text(draw, (px, py-34), name, 18, color)


def phone_shell(frame, top=322, bottom=1081, left=107, right=613, stay=False):
    d = ImageDraw.Draw(frame)
    rect(d, (left-8, top+17, right+8, bottom+16), 42, '#716857')
    rect(d, (left, top, right, bottom), 42, '#283931', '#425448', 4)
    rect(d, (left+11, top+11, right-11, bottom-11), 34, IVORY)
    rect(d, (323, top+16, 397, top+22), 3, '#33473b')
    logo(frame, 275, top+66, 225, 53)
    pill(d, (520, top+68), 'EXPLORE', '#e9efde', GREEN, 15)
    for title, x, active in (('Trails', 246, not stay), ('Stays', 474, stay)):
        rect(d, (x-99, top+104, x+99, top+151), 15, GREEN if active else '#edf0e2')
        text(d, (x, top+128), title, 22, IVORY if active else GREEN)
    text(d, (360, bottom-34), 'Illustrated website screen', 17, MUTED, face=PLAIN)
    return d


def route_status(draw, y, title, body, *, color=GREEN):
    rect(draw, (145, y, 575, y+87), 16, '#ebefd8')
    text(draw, (166, y+27), title, 23, color, 'lm')
    text(draw, (166, y+60), body, 19, MUTED, 'lm', PLAIN)


def signal(draw, x, y, available):
    for k in range(4):
        fill = GREEN if available else '#9daaa0'
        draw.rectangle((x+8*k, y-5-4*k, x+8*k+4, y), fill=fill)
    if not available:
        draw.line((x-3, y+1, x+34, y-24), fill='#955435', width=3)


def saved_status(draw, title):
    width = font(22).getlength(title)
    x = 360 - width/2 - 14
    draw.line(((x-7, 977), (x-2, 982), (x+7, 973)), fill=GREEN, width=3, joint='curve')
    text(draw, (370, 977), title, 22)


def section_card(draw, x0, y0, width, number, title, body, active=True):
    rect(draw, (x0, y0, x0+width, y0+104), 15,
         '#eef0de' if active else PAPER, '#d7ddc9', 1)
    draw.ellipse((x0+16, y0+29, x0+62, y0+75), fill=GOLD if active else '#e2dec5')
    text(draw, (x0+39, y0+52), f'{number:02}', 18)
    text(draw, (x0+78, y0+34), title, 25, INK, 'lm')
    text(draw, (x0+78, y0+69), body, 19, MUTED, 'lm', PLAIN)


def scene_trails(frame, p):
    d = phone_shell(frame)
    text(d, (150, 509), 'Find a trail', 31, INK, 'lm', DISPLAY)
    for i, (title, detail) in enumerate((
        ('Distance', 'How far you’ll walk'),
        ('Difficulty', 'How demanding the trail is'),
        ('Elevation', 'How high the route goes'),
    )):
        section_card(d, 146, 552 + i*122, 428, i+1, title, detail, p > .13*i)
    route_status(d, 933, 'Before you leave', 'Choose a trail that suits your group.')


def scene_map(frame, index, p):
    d = phone_shell(frame, stay=index in (6, 7))
    text(d, (150, 508), 'Stays near the trail' if index in (6, 7) else 'Trail map', 29,
         INK, 'lm', DISPLAY)
    if index == 4:
        signal(d, 541, 511, True)
    if index == 5:
        signal(d, 541, 511, False)
    stays = 0
    if index == 6:
        stays = min(3, 1 + int(p*4))
    if index == 7:
        stays = 3
    selected = min(2, int(p*3)) if index == 7 else None
    map_panel(d, (144, 550, 432, 390 if index != 7 else 355),
              trace=ease(.15+1.1*p) if index == 3 else 1,
              stays=stays, selected=selected, labels=index in (6, 7), clock=p)
    if index == 3:
        text(d, (360, 979), 'Start to finish', 23)
    if index == 4:
        if p > .36:
            saved_status(d, 'Offline map ready')
        else:
            text(d, (360, 977), 'Preparing the offline map', 21)
    if index == 5:
        saved_status(d, 'Saved trail map')
    if index == 6:
        text(d, (360, 978), 'Compare the pins with your route', 21)
    if index == 7:
        name, _, _, color = PINS[selected]
        pill(d, (360, 969), name, color, IVORY, 22)


def scene_listing(frame, index, p):
    d = phone_shell(frame, stay=True)
    text(d, (151, 508), 'Example campsite listing', 27, INK, 'lm', DISPLAY)
    if index == 9:
        campsite_art(d)
        for n, (name, val) in enumerate((('Dates', 'Choose your dates'),
                                         ('Guests', 'Choose guest count'))):
            y = 744 + n*104
            rect(d, (149, y, 571, y+83), 14, '#ecf0df',
                 GREEN if p > n*.35 else '#d7dec9', 2)
            text(d, (167, y+23), name, 17, MUTED, 'lm')
            text(d, (167, y+57), val, 23, INK, 'lm')
            text(d, (545, y+43), '›', 29)
        text(d, (360, 975), 'Check dates and guest count', 21, MUTED, face=PLAIN)
    else:
        section_card(d, 147, 552, 426, 1, 'Booking options', 'Review the options shown.', p < .56)
        section_card(d, 147, 674, 426, 2, 'Listing contact', 'Send an inquiry if listed.', p >= .32)
        map_panel(d, (147, 800, 426, 184), stays=3, selected=1, clock=p)
        text(d, (360, 1008), 'Options depend on the listing', 19, MUTED, face=PLAIN)


def campsite_art(draw):
    draw.rectangle((149, 543, 571, 717), fill='#e8e6d0')
    draw.ellipse((431, 555, 478, 602), fill='#efd18e')
    draw.polygon([(149, 635), (245, 568), (316, 625), (422, 571), (571, 631), (571, 717),
                  (149, 717)], fill='#a5af8e')
    draw.polygon([(149, 680), (254, 628), (352, 657), (478, 622), (571, 657), (571, 717),
                  (149, 717)], fill='#81946b')
    draw.ellipse((220, 680, 507, 710), fill='#6c815b')
    draw.polygon([(248, 694), (319, 617), (393, 627), (463, 695)], fill='#e0a85a')
    draw.polygon([(319, 617), (381, 694), (248, 694)], fill='#efc275')
    draw.polygon([(320, 647), (359, 694), (281, 694)], fill='#71543b')
    draw.line((319, 617, 248, 694, 463, 695), fill='#725b41', width=2)


def put_sprite(frame, folder, index, actor, frame_i, activity, x, y, width):
    name, mood = ACTORS[index][actor]
    phase_idx = min(3, int((frame_i % STEPS)/45))
    phase = POSE_PHASES[4 + min(2, phase_idx)] if index == 11 else POSE_PHASES[phase_idx]
    speaker = 'NEPTE' if name == 'Nepte' else 'NEPTI'
    level = activity[frame_i] if MAPPING[index] == speaker else 0
    mouth = ('line' if mood == 'doubt' else 'grin', 'small', 'talk', 'open')[min(3, int(level))]
    blink = frame_i % 97 in (30+actor*5, 31+actor*5, 32+actor*5)
    key = name, phase, mood, mouth, blink
    pic = load_sprite(str(folder / filename(key)))
    place(frame, pic, x, y, width)


@lru_cache(maxsize=126)
def load_sprite(path):
    with Image.open(path) as im:
        return im.convert('RGBA')


@lru_cache(maxsize=1)
def finger():
    return hand_tap().resize((198, 99), Image.Resampling.LANCZOS)


def character_scene(frame, folder, index, local, activity, p):
    d = ImageDraw.Draw(frame)
    if index == 1:
        coords = ((196, 915, 327), (514, 930, 355))
    elif index == 8:
        coords = ((142, 1092, 240), (577, 1102, 237))
    else:
        coords = ((190, 1026, 340), (526, 1036, 347))
    for j, (x, y, width) in enumerate(coords):
        d.ellipse((x-width*.30, y-41, x+width*.29, y-20), fill='#777053')
        put_sprite(frame, folder, index, j, index*STEPS+local, activity,
                   x + sin(pi*p)*(9 if j else -6), y + 4*sin(p*pi*2+j), width)
    if index == 1:
        d = ImageDraw.Draw(frame)
        rect(d, (135, 973, 585, 1077), 21, IVORY, '#ded3af', 2)
        logo(frame, 334, 1025, 237, 57)
        d.rounded_rectangle((473, 996, 535, 1051), 14, fill='#e2ecda')
        d.line((490, 1023, 518, 1023), fill=GREEN, width=3)
        d.line(((510, 1015), (518, 1023), (510, 1031)), fill=GREEN, width=3, joint='curve')
    elif index == 8:
        d = ImageDraw.Draw(frame)
        rect(d, (80, 335, 640, 867), 24, IVORY, '#dbcba2', 2)
        map_panel(d, (101, 359, 518, 332), stays=3, selected=1, labels=True, clock=p)
        section_card(d, 101, 721, 518, 1, 'Campsite', 'Near the planned stop')
        if .46 < p < .77:
            arm = finger()
            frame.paste(arm, (420, round(782-14*sin(pi*(p-.46)/.31))), arm)


def end_card(frame, folder, local, activity, p):
    d = ImageDraw.Draw(frame)
    rect(d, (35, 104, 685, 632), 34, IVORY, '#e5d3ab', 3)
    logo(frame, 360, 202, 384, 88)
    text(d, (360, 342), 'Your trek.', 64, INK, face=DISPLAY)
    text(d, (360, 425), 'Your stay.', 64, GREEN, face=DISPLAY)
    rect(d, (156, 510, 564, 589), 27, GREEN)
    text(d, (360, 549), 'NepTrails.com', 42, IVORY)
    character_scene(frame, folder, 11, local, activity, p)
    progress(ImageDraw.Draw(frame), 11)


def subtitle(frame, caption):
    draw = ImageDraw.Draw(frame)
    face = font(30)
    words = caption.split()
    options = [(caption,)] if face.getlength(caption) <= 585 else []
    if not options:
        splits = [(' '.join(words[:i]), ' '.join(words[i:])) for i in range(1, len(words))]
        options = [s for s in splits if max(map(face.getlength, s)) <= 585]
    if not options:
        raise ValueError(f'Caption does not fit: {caption}')
    lines = min(options, key=lambda s: abs(face.getlength(s[0])-face.getlength(s[-1])))
    width = max(map(face.getlength, lines)) + 52
    height = 65 if len(lines) == 1 else 96
    x, y = 360, 1133
    rect(draw, (x-width/2, y, x+width/2, y+height), 17, '#19362a')
    for n, line in enumerate(lines):
        text(draw, (x, y+height/2+(n-(len(lines)-1)/2)*35), line, 30, IVORY)


@lru_cache(maxsize=7)
def background(index):
    if index in (0, 5, 8):
        return trail_junction()
    if index == 1:
        return tea_window().convert('RGB')
    if index in (2, 4, 9, 10):
        return tea_overhead().convert('RGB')
    if index in (3, 6, 7):
        return terrain('trail', 'wide').convert('RGB')
    return terrain('sunrise', 'wide').convert('RGB')


@lru_cache(maxsize=1)
def trail_junction():
    frame = terrain('fork', 'wide').copy()
    dirt = dry_fork()
    frame.paste(dirt, (0, 0), dirt)
    layer = art(W, H)
    for x, y, scale in ((34, 861, 2.0), (113, 830, 1.22), (685, 847, 1.92)):
        pine(layer, x, y, scale, '#577153')
    layer.shape([(371, 702), (383, 697), (391, 920), (378, 923)], '#8d6b49', 2.3, True)
    layer.shape([(302, 718), (448, 701), (470, 722), (451, 741), (306, 755)], '#c9a777', 2, True)
    layer.shape([(367, 769), (335, 772), (320, 785), (343, 801), (416, 795), (415, 767)],
                '#a5835e', 2, True)
    layer.line(((434, 725), (450, 723), (442, 716)), 2.5, INK)
    layer.line(((450, 723), (444, 730)), 2.5, INK)
    layer.label(349, 739, 'TRAIL', 22, INK)
    graphic = layer.image.resize((W, H), Image.Resampling.LANCZOS)
    frame.paste(graphic, (0, 0), graphic)
    return frame.convert('RGB')


def world(index, local, cels, activity, captions):
    p = local/(STEPS-1)
    f = background(index).copy()
    if index in (0, 1, 8):
        character_scene(f, cels, index, local, activity, p)
        heading(f, index)
    elif index == 11:
        end_card(f, cels, local, activity, p)
    else:
        heading(f, index)
        if index == 2:
            scene_trails(f, p)
        elif index in (3, 4, 5, 6, 7):
            scene_map(f, index, p)
        else:
            scene_listing(f, index, p)
    start, end, line = captions[index]
    if start <= index*STEPS+local < end:
        subtitle(f, line)
    return f


def stage_cels(folder, deps):
    folder.mkdir(parents=True, exist_ok=True)
    files = []
    for pairs in ACTORS.values():
        for name, mood in pairs:
            for phase in POSE_PHASES:
                for mouth in ('line', 'grin', 'small', 'talk', 'open'):
                    for blink in (False, True):
                        target = folder / filename((name, phase, mood, mouth, blink))
                        if target.exists():
                            continue
                        path = target.with_suffix('.svg')
                        if not path.exists():
                            path.write_text(cel_svg(name, phase, mood, mouth, blink))
                            files.append(str(path))
    if files:
        subprocess.run(['node', str(Path(__file__).with_name('rasterize.cjs')), str(deps), *files],
                       check=True)
        for path in files:
            Path(path).unlink()


def draw_preview(run, cels, activity, captions):
    dest = run / 'outputs' / 'storyboard-preview.jpg'
    sheet = Image.new('RGB', (6*216, 2*406), '#19362a')
    d = ImageDraw.Draw(sheet)
    for i in range(SHOTS):
        frame = world(i, 70, cels, activity, captions)
        y, x = (i//6)*406, (i%6)*216
        sheet.paste(frame.resize((216, 384), Image.Resampling.LANCZOS), (x, y))
        d.text((x+7, y+390), f'{i*5:02}-{(i+1)*5:02}s', fill=IVORY)
    sheet.save(dest, quality=94)
    print(dest, flush=True)


def encode_shot(index, work, activity, captions):
    final = work / f'shot-{index:02d}.mp4'
    if final.exists():
        return final
    tmp = final.with_suffix('.tmp.mp4')
    with av.open(str(tmp), 'w', options={'video_track_timescale': '30000'}) as output:
        track = output.add_stream('libx264', rate=FPS,
                                  options={'crf': '18', 'preset': 'veryfast', 'threads': '2'})
        track.width, track.height, track.pix_fmt = *SIZE, 'yuv420p'
        track.codec_context.gop_size = STEPS
        for local in range(STEPS):
            f = world(index, local, work/'cels', activity, captions)
            f = f.resize(SIZE, Image.Resampling.BICUBIC)
            for packet in track.encode(av.VideoFrame.from_image(f)):
                output.mux(packet)
        for packet in track.encode():
            output.mux(packet)
    tmp.replace(final)
    return final


MAPPING = tuple(item['speaker'] for item in json.loads((RUN/'narration-plan.json').read_text())['cues'])


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--work', type=Path, required=True)
    p.add_argument('--deps', type=Path, required=True)
    p.add_argument('--preview', action='store_true')
    p.add_argument('--workers', type=int, default=4)
    args = p.parse_args()
    args.work = args.work.resolve()
    out = RUN/'outputs'
    out.mkdir(exist_ok=True)
    audio = RUN/'audio'
    if args.preview and not (audio/'captions.json').exists():
        plan = json.loads((RUN/'narration-plan.json').read_text())['cues']
        captions = [(round(r['start']*FPS), round(r['end']*FPS), r['caption']) for r in plan]
        activity = [0]*(STEPS*SHOTS)
    else:
        captions = json.loads((audio/'captions.json').read_text())
        activity = json.loads((audio/'activity.json').read_text())
    if len(captions) != SHOTS or len(activity) != STEPS*SHOTS:
        raise ValueError('Caption or activity timing does not match the 60-second storyboard.')
    args.work.mkdir(parents=True, exist_ok=True)
    cels = args.work/'cels'
    stage_cels(cels, args.deps)
    draw_preview(RUN, cels, activity, captions)
    if args.preview:
        return
    target = out/'NepTrails - Trekking Made Easier - 60s 2D.mp4'
    if target.exists():
        raise ValueError(f'Use a new version rather than overwriting {target}.')
    with ProcessPoolExecutor(max_workers=args.workers) as pool:
        futures = [pool.submit(encode_shot, i, args.work, activity, captions) for i in range(SHOTS)]
        paths = []
        for i, future in enumerate(futures, 1):
            paths.append(future.result())
            print(f'Encoded shot {i:02d}/{SHOTS}', flush=True)
    sequence = args.work/'sequence.ffconcat'
    sequence.write_text('ffconcat version 1.0\n' + ''.join(
        f"file '{path.name}'\nduration 5.000000\n" for path in paths))
    ffmpeg = ORIGINAL/'node_modules/@remotion/compositor-darwin-arm64/ffmpeg'
    staged = out/'render.partial.mp4'
    subprocess.run([str(ffmpeg), '-hide_banner', '-loglevel', 'error', '-y',
                    '-f', 'concat', '-safe', '0', '-i', str(sequence),
                    '-i', str(audio/'mix.wav'), '-map', '0:v:0', '-map', '1:a:0',
                    '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k',
                    '-movflags', '+faststart', str(staged)], check=True, cwd=ffmpeg.parent)
    staged.replace(target)
    print(f'{target} · SHA-256 {hashlib.sha256(target.read_bytes()).hexdigest()}', flush=True)


if __name__ == '__main__':
    main()
