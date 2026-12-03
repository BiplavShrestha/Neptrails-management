"""Make a contact sheet from the encoded video while each caption is on screen."""
import argparse
import json
from pathlib import Path

import av
from PIL import Image, ImageDraw, ImageFont


def make_sheet(export, captions, output):
    samples = {((start + end - 1) // 2): shot
               for shot, (start, end, _) in enumerate(captions)}
    sheet = Image.new('RGB', (6 * 216, 2 * 406), '#19362a')
    draw = ImageDraw.Draw(sheet)
    sample_font = ImageFont.load_default()
    with av.open(str(export)) as movie:
        video = movie.streams.video[0]
        audio = movie.streams.audio[0]
        if (video.codec_context.name, audio.codec_context.name) != ('h264', 'aac'):
            raise ValueError('Expected H.264 video and AAC audio.')
        if (audio.rate, audio.channels) != (48000, 2):
            raise ValueError('Expected 48 kHz stereo.')
        for i, frame in enumerate(movie.decode(video=0)):
            if i not in samples:
                continue
            shot = samples.pop(i)
            x, y = (shot % 6) * 216, (shot // 6) * 406
            still = frame.to_image().resize((216, 384), Image.Resampling.LANCZOS)
            sheet.paste(still, (x, y))
            draw.text((x + 7, y + 389), f'{frame.time:.2f}s', font=sample_font, fill='#fff9e9')
    if samples:
        raise ValueError(f'Could not decode caption sample frames {sorted(samples)}')
    sheet.save(output, quality=94)
    print(f'Checked H.264/AAC with 48 kHz stereo and sampled {len(captions)} captioned frames.')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('export', type=Path)
    parser.add_argument('captions', type=Path)
    parser.add_argument('output', type=Path)
    args = parser.parse_args()
    make_sheet(args.export, json.loads(args.captions.read_text()), args.output)
