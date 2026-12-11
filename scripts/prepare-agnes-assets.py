"""Slice generated sprite art and align complete frames; does not draw new poses."""
from pathlib import Path
import argparse
import json
import statistics
from collections import deque
import numpy as np
from PIL import Image, ImageFilter, ImageChops

ROOT = Path(__file__).resolve().parents[1]

def clean_alpha(frame):
    # Keep the character's connected matte; remove disconnected blue generation speckles.
    alpha = frame.getchannel('A')
    mask = np.asarray(alpha) > 70
    visited = np.zeros(mask.shape, dtype=bool)
    height, width = mask.shape
    components = []
    for y, x in zip(*np.where(mask)):
        if visited[y, x]:
            continue
        queue = deque([(int(y), int(x))])
        visited[y, x] = True
        points = []
        while queue:
            py, px = queue.popleft()
            points.append((py, px))
            for ny, nx in ((py-1, px), (py+1, px), (py, px-1), (py, px+1)):
                if 0 <= ny < height and 0 <= nx < width and mask[ny, nx] and not visited[ny, nx]:
                    visited[ny, nx] = True
                    queue.append((ny, nx))
        components.append(points)
    largest = max(map(len, components))
    keep = np.zeros(mask.shape, dtype=np.uint8)
    for points in components:
        if len(points) >= largest * .08:
            for y, x in points:
                keep[y, x] = 255
    matte = Image.fromarray(keep).filter(ImageFilter.MaxFilter(3))
    frame.putalpha(ImageChops.multiply(alpha, matte))
    return frame

def split(source, columns, rows):
    image = Image.open(source).convert('RGBA')
    # The generation can add a transparent footer. Detect actual occupied row bands.
    alpha = image.getchannel('A')
    occupied = [sum(v > 100 for v in alpha.crop((0, y, image.width, y + 1)).getdata()) > 5
                for y in range(image.height)]
    bands = []
    start = None
    for y, on in enumerate(occupied + [False]):
        if on and start is None:
            start = y
        elif not on and start is not None:
            if y - start > image.height / rows * .35:
                bands.append((start, y))
            start = None
    if len(bands) != rows:
        bands = [(round(y * image.height / rows), round((y + 1) * image.height / rows)) for y in range(rows)]
    result = []
    for top, bottom in bands:
        for col in range(columns):
            frame = image.crop((round(col * image.width / columns), top,
                                round((col + 1) * image.width / columns), bottom))
            frame = clean_alpha(frame)
            bounds = frame.getchannel('A').point(lambda a: 255 if a > 100 else 0).getbbox()
            if not bounds:
                raise ValueError('Empty generated sprite frame')
            result.append(frame.crop(bounds))
    return result

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--base', required=True)
    parser.add_argument('--wave', required=True)
    args = parser.parse_args()
    base = split(args.base, 8, 7)
    wave = split(args.wave, 4, 4)
    frames = base[:16] + wave + base[24:40] + base[40:56]
    assert len(frames) == 64
    destination = ROOT / 'desktop/ui/assets/agnes'
    assert destination.resolve().is_relative_to(ROOT.resolve())
    destination.mkdir(parents=True, exist_ok=True)
    atlas = Image.new('RGBA', (2048, 2048))
    normalized = []
    for index, frame in enumerate(frames):
        ratio = min(232 / frame.height, 236 / frame.width)
        frame = frame.resize((round(frame.width * ratio), round(frame.height * ratio)), Image.Resampling.LANCZOS)
        cell = Image.new('RGBA', (256, 256))
        cell.alpha_composite(frame, ((256 - frame.width) // 2, 245 - frame.height))
        atlas.alpha_composite(cell, ((index % 8) * 256, (index // 8) * 256))
        normalized.append(cell)
    atlas.save(destination / 'motion.webp', lossless=True, method=6)
    normalized[0].save(destination / 'portrait.png')
    actions = {
        'idle': {'frames': list(range(16)), 'ms': 160},
        'wave': {'frames': list(range(16, 32)), 'ms': 80, 'once': True},
        'think': {'frames': list(range(32, 48)), 'ms': 140},
        'talk': {'frames': list(range(48, 64)), 'ms': 100},
    }
    manifest = {'version': 1, 'sheets': [{'file': 'motion.webp', 'columns': 8, 'rows': 8}],
                'actions': actions, 'frameCount': 64, 'renderFps': 60,
                'art': 'AI generated from user-provided Agnes reference',
                'motionReference': 'https://github.com/YunYueSama/codex-deepseek-pet'}
    (destination / 'manifest.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding='utf-8')
    review = ROOT / 'artifacts/assistant-art'
    review.mkdir(parents=True, exist_ok=True)
    atlas.resize((1024, 1024)).save(review / 'contact-sheet.png')
    normalized[0].save(review / 'idle-first-frame.png')
    print(json.dumps({'frames': len(frames), 'actions': len(actions),
                      'atlasBytes': (destination / 'motion.webp').stat().st_size,
                      'sourceMedianHeight': statistics.median(frame.height for frame in frames)}))

if __name__ == '__main__':
    main()
