"""Adapted from YunYueSama/codex-deepseek-pet/scripts/analyze-motion-flow.py.
Compute bidirectional motion fields from complete generated frames, without drawing poses.
Upstream attribution and full license: desktop/ui/vendor/codex-deepseek-pet.LICENSE.txt.
"""
from pathlib import Path
import json
import hashlib
import cv2
import numpy as np

root = Path(__file__).resolve().parents[1]
assets = root / 'desktop/ui/assets/agnes'
manifest = json.loads((assets / 'manifest.json').read_text(encoding='utf-8'))
image = cv2.imdecode(np.frombuffer((assets / 'motion.webp').read_bytes(), dtype=np.uint8), cv2.IMREAD_UNCHANGED)
size, grid, columns = 256, 64, 8
cache, fields, entries = {}, [], {}

def frame(number):
    if number not in cache:
        x, y = number % 8 * size, number // 8 * size
        tile = image[y:y+size, x:x+size]
        alpha = tile[:, :, 3:4].astype(np.float32) / 255
        color = tile[:, :, :3] * alpha + np.array([248, 241, 237]) * (1-alpha)
        cache[number] = cv2.cvtColor(color.astype(np.uint8), cv2.COLOR_BGR2GRAY)
    return cache[number]

for clip in manifest['actions'].values():
    frames = clip['frames']
    for index, first in enumerate(frames):
        if clip.get('once') and index == len(frames)-1:
            continue
        second = frames[(index+1) % len(frames)]
        key = f'agnes:{first}:{second}'
        if key in entries:
            continue
        vectors = []
        for before, after in [(frame(first), frame(second)), (frame(second), frame(first))]:
            flow = cv2.calcOpticalFlowFarneback(before, after, None, .5, 4, 25, 7, 7, 1.5, 0)
            vectors.append(cv2.resize(flow, (grid, grid), interpolation=cv2.INTER_AREA))
        fields.append(np.clip(np.rint(np.concatenate(vectors, axis=2) * 4 + 128), 1, 255).astype(np.uint8))
        entries[key] = len(fields)-1

rows = (len(fields)+columns-1)//columns
atlas = np.full((rows*grid, columns*grid, 4), 128, dtype=np.uint8)
for index, field in enumerate(fields):
    y, x = index//columns*grid, index % columns*grid
    atlas[y:y+grid, x:x+grid] = field
encoded = cv2.imencode('.png', cv2.cvtColor(atlas, cv2.COLOR_RGBA2BGRA))[1]
(assets / 'motion-flow.png').write_bytes(encoded.tobytes())
data = {'size': size, 'grid': grid, 'columns': columns, 'rows': rows, 'entries': entries,
        'sourceHashes': {'agnes': hashlib.sha256((assets / 'motion.webp').read_bytes()).hexdigest()}}
(assets / 'motion-flow.js').write_text('globalThis.PetFlowData='+json.dumps(data, separators=(',', ':'))+';\n', encoding='utf-8')
print(f'Generated {len(fields)} bidirectional frame-pair motion fields')
