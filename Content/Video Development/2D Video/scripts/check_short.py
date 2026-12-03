"""Check a NepTrails export and optionally sample or compare a map-only edit."""
import argparse
import hashlib
from pathlib import Path

import av
from PIL import Image, ImageDraw


def packet_signatures(path, kind):
    with av.open(str(path)) as movie:
        stream = getattr(movie.streams, kind)[0]
        return {
            packet.pts * stream.time_base: hashlib.sha256(bytes(packet)).digest()
            for packet in movie.demux(stream)
            if packet.pts is not None
        }


def check_master(master, export, changed, fps):
    approved = packet_signatures(master, "video")
    produced = packet_signatures(export, "video")
    start, end = changed
    if approved.keys() != produced.keys():
        raise ValueError("Video timestamps differ from the master.")
    if any(digest != produced[stamp] for stamp, digest in approved.items()
           if not start <= stamp * fps < end):
        raise ValueError("Encoded video differs outside the requested frame range.")
    if packet_signatures(master, "audio") != packet_signatures(export, "audio"):
        raise ValueError("Encoded audio differs from the master.")


def check_export(args):
    frames_expected = round(args.seconds * args.fps)
    samples = {}
    if args.sheet:
        start, end = args.sample or (0, frames_expected)
        if not 0 <= start < end <= frames_expected:
            raise ValueError("Sampling bounds must lie within the video.")
        count = min(12, end - start)
        numbers = [start + i * (end - start) // count for i in range(count)]
        samples = dict.fromkeys(numbers)

    with av.open(str(args.video)) as movie:
        if not movie.streams.video or not movie.streams.audio:
            raise ValueError("Expected both a video and an audio track.")
        video = movie.streams.video[0]
        audio = movie.streams.audio[0]
        if (video.width, video.height, video.average_rate) != (*args.size, args.fps):
            raise ValueError("Video dimensions or frame rate differ from the requested export.")
        if abs(float(video.duration * video.time_base) - args.seconds) > 1 / args.fps / 2:
            raise ValueError("Video duration differs from the requested export.")
        if abs(float(audio.duration * audio.time_base) - args.seconds) > 0.05:
            raise ValueError("Audio duration differs from the requested export.")
        decoded = 0
        for i, frame in enumerate(movie.decode(video=0)):
            if frame.time is None or abs(frame.time - i / args.fps) > 1 / args.fps / 2:
                raise ValueError(f"Unexpected timestamp at frame {i}.")
            if i in samples:
                image = frame.to_image()
                image.thumbnail((216, 384), Image.Resampling.LANCZOS)
                samples[i] = image
            decoded += 1
        if decoded != frames_expected:
            raise ValueError(f"Decoded {decoded} video frames, expected {frames_expected}.")

    with av.open(str(args.video)) as movie:
        if not any(frame.samples for frame in movie.decode(audio=0)):
            raise ValueError("No audio samples decoded.")

    if args.compare:
        check_master(args.compare, args.video, args.changed, args.fps)
    if args.sheet:
        columns = min(6, len(samples))
        rows = (len(samples) + columns - 1) // columns
        sheet = Image.new("RGB", (216 * columns, 406 * rows), "#192a24")
        draw = ImageDraw.Draw(sheet)
        for i, (frame, image) in enumerate(samples.items()):
            x, y = i % columns * 216, i // columns * 406
            sheet.paste(image, (x + (216 - image.width) // 2, y))
            draw.text((x + 8, y + 387), f"{frame / args.fps:.2f}s", fill="#ffffff")
        sheet.save(args.sheet)
    print(f"Verified {args.size[0]} × {args.size[1]}, {args.fps} fps, "
          f"{decoded} decoded frames, {args.seconds:g} seconds, and decodable audio.")
    if args.compare:
        print("The encoded audio and video packets outside the edit match the approved master.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("video", type=Path)
    parser.add_argument("--seconds", type=float, required=True)
    parser.add_argument("--fps", type=int, default=30)
    parser.add_argument("--size", type=int, nargs=2, default=(1080, 1920))
    parser.add_argument("--sheet", type=Path)
    parser.add_argument("--sample", type=int, nargs=2, metavar=("FIRST", "END"))
    parser.add_argument("--compare", type=Path)
    parser.add_argument("--changed", type=int, nargs=2, metavar=("FIRST", "END"))
    args = parser.parse_args()
    if args.seconds <= 0 or args.fps <= 0 or min(args.size) <= 0:
        parser.error("Duration, frame rate, and dimensions must be positive.")
    if bool(args.compare) != bool(args.changed):
        parser.error("--compare and --changed must be supplied together.")
    if args.changed and not 0 <= args.changed[0] < args.changed[1] <= round(args.seconds * args.fps):
        parser.error("Change bounds must lie within the video.")
    if args.sample and not args.sheet:
        parser.error("--sample requires --sheet.")
    try:
        check_export(args)
    except (OSError, ValueError) as exc:
        parser.exit(1, f"Export check failed: {exc}\n")


if __name__ == "__main__":
    main()
