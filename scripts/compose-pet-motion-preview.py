"""Replay captured PNGs at their real timestamps; never redraw the character.

python scripts/compose-pet-motion-preview.py --label after-preview
python scripts/compose-pet-motion-preview.py --before before-preview --after after-preview
"""
import sys
sys.dont_write_bytecode = True

import argparse
import bisect
import json
from pathlib import Path
import re
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
ARTIFACTS = ROOT / "artifacts" / "pet-motion-qa"


def artifact(*parts):
    value = ARTIFACTS.joinpath(*parts)
    resolved = value.resolve()
    if not resolved.is_relative_to(ARTIFACTS.resolve()):
        raise ValueError("Preview path escapes motion artifacts")
    for parent in [value, *value.parents]:
        if parent == ROOT:
            break
        if parent.is_symlink():
            raise ValueError("Preview path contains a link")
    return value


def label(value):
    if not re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9_-]*", value):
        raise argparse.ArgumentTypeError("Use a simple artifact label")
    return value


def load(name):
    directory = artifact(name)
    metadata = json.loads((directory / "capture.json").read_text(encoding="utf-8"))
    return directory, metadata


def read_frame(directory, sequence, time_ms):
    times = [frame["timeMs"] for frame in sequence["frames"]]
    frame = sequence["frames"][max(0, bisect.bisect_right(times, time_ms) - 1)]
    filename = directory / frame["file"]
    if not filename.resolve().is_relative_to(directory.resolve()):
        raise ValueError("Captured frame path escapes its artifact folder")
    return Image.open(filename).convert("RGBA"), frame


def save_replay(output, sources, action, fps, scale):
    sequences = [next(item for item in meta["sequences"] if item["action"] == action) for _, meta, _ in sources]
    duration_ms = min(item["durationMs"] for item in sequences)
    # GIF time is measured in 10ms units. Use 25 or 50fps so playback speed is
    # exact, including samples around blink events; no optical interpolation.
    step = 1000 // fps
    if fps not in (10, 20, 25, 50):
        raise ValueError("Use --fps 10, 20, 25 or 50 for exact GIF timing")
    samples = list(range(0, duration_ms, step))
    width, height = round(368 * scale), round(400 * scale)
    compact = scale < .75
    gutter, margin, top, bottom = (12, 12, 40, 24) if compact else (18, 16, 48, 32)
    sheet_width = len(sources) * width + (len(sources) - 1) * gutter + margin * 2
    sheet_height = height + top + bottom
    frames = []
    durations = []
    for index, time_ms in enumerate(samples):
        sheet = Image.new("RGB", (sheet_width, sheet_height), "#edf1f8")
        draw = ImageDraw.Draw(sheet)
        for column, ((directory, metadata, title), sequence) in enumerate(zip(sources, sequences)):
            image, selected = read_frame(directory, sequence, time_ms)
            x = margin + column * (width + gutter)
            if scale != 1:
                image = image.resize((width, height), Image.Resampling.LANCZOS)
            sheet.paste(image, (x, top), image)
            draw.text((x + 8, 8 if compact else 10), title, fill="#17223b", font=ImageFont.load_default(size=12 if compact else 18))
            draw.text((x + 8, 26 if compact else 32), f"{action}  |  source step {metadata['stepMs']} ms", fill="#536078", font=ImageFont.load_default(size=9 if compact else 12))
            draw.text((x + 8, top + height + 6 if compact else top + height + 8), f"capture {selected['timeMs'] / 1000:.3f}s  |  {selected['action']}",
                      fill="#536078", font=ImageFont.load_default(size=10 if compact else 13))
        frames.append(sheet)
        next_time = samples[index + 1] if index + 1 < len(samples) else duration_ms
        durations.append(max(10, round((next_time - time_ms) / 10) * 10))
    # A shared palette prevents background and fine line colors flickering due
    # only to independent GIF quantization. The source PNGs remain untouched.
    palette_sheet = Image.new("RGB", (sheet_width, sheet_height * min(8, len(frames))))
    for index in range(min(8, len(frames))):
        palette_sheet.paste(frames[index * max(1, len(frames) // 8)], (0, index * sheet_height))
    palette = palette_sheet.quantize(colors=255)
    paletted = [frame.quantize(palette=palette, dither=Image.Dither.NONE) for frame in frames]
    paletted[0].save(output, save_all=True, append_images=paletted[1:], duration=durations,
                     loop=0, optimize=False, disposal=1)
    return {"file": output.name, "action": action, "fps": fps, "scale": scale, "durationMs": sum(durations),
            "frames": len(frames), "sources": [meta["label"] for _, meta, _ in sources],
            "method": "Actual captured PNGs, timestamp-based hold, shared GIF palette. Optional uniform resize; no generated or interpolated character frames."}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--label", type=label)
    parser.add_argument("--before", type=label)
    parser.add_argument("--after", type=label)
    parser.add_argument("--output", type=label, default="comparison")
    parser.add_argument("--fps", type=int, default=25)
    parser.add_argument("--scale", type=float, default=1)
    args = parser.parse_args()
    if not .5 <= args.scale <= 1:
        parser.error("Use --scale .5..1")
    if args.label:
        directory, metadata = load(args.label)
        output = directory
        sources = [(directory, metadata, args.label)]
        prefix = "preview"
    elif args.before and args.after:
        before_directory, before_meta = load(args.before)
        after_directory, after_meta = load(args.after)
        output = artifact(args.output)
        sources = [(before_directory, before_meta, "BEFORE / original frames"), (after_directory, after_meta, "AFTER / stable joints")]
        prefix = "comparison"
    else:
        parser.error("Use --label or both --before and --after")
    output.mkdir(parents=True, exist_ok=True)
    results = []
    for action in ["idle", "wave", "think", "talk", "release"]:
        result = save_replay(output / f"{prefix}-{action}.gif", sources, action, args.fps, args.scale)
        results.append(result)
        print(f"Saved {output.relative_to(ROOT) / result['file']} ({result['durationMs']}ms, {result['frames']} frames)")
    (output / "preview.json").write_text(json.dumps(results, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
