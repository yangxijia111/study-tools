"""Matte and align the supplied idle clip; stream RGBA to VP9 without frame files."""
from pathlib import Path
import hashlib
import json
import os
import subprocess

import cv2
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "artifacts/pet-video-sources/待机呼吸.mp4"
OUTPUT = ROOT / "desktop/ui/assets/agnes/ice-blue-v1/videos/idle/idle-breath-v1.webm"
QA = ROOT / "artifacts/pet-idle-qa"
FFMPEG = Path(os.environ["USERPROFILE"]) / ".codely-cli/bin/ffmpeg.exe"
QA.mkdir(parents=True, exist_ok=True)
OUTPUT.parent.mkdir(parents=True, exist_ok=True)
if OUTPUT.exists():
    raise FileExistsError("保留现有输出，请使用新的版本名。")

capture = cv2.VideoCapture(str(SOURCE))
fps = float(capture.get(cv2.CAP_PROP_FPS))
width, height = int(capture.get(3)), int(capture.get(4))
geometry = []
backgrounds = []
while True:
    ok, bgr = capture.read()
    if not ok:
        break
    rgb = cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)
    r, g, b = [rgb[:, :, channel].astype(np.int16) for channel in range(3)]
    foreground = (g - np.maximum(r, b) < 25).astype(np.uint8)
    count, labels, stats, _ = cv2.connectedComponentsWithStats(foreground, 8)
    component = 1 + int(np.argmax(stats[1:, 4]))
    x, y, w, h, _ = map(int, stats[component])
    mask = labels == component
    floor = y + h - 1
    feet = np.where(mask[max(0, floor - 15):floor + 1])[1]
    geometry.append({"box": [x, y, w, h], "feetY": floor, "feetX": float(np.mean(feet))})
    backgrounds.append(np.median(rgb[:20, :200].reshape(-1, 3), axis=0))
capture.release()
if not geometry or fps != 24 or (width, height) != (1280, 720):
    raise ValueError("该脚本针对本次 1280×720、24fps 原片。")

key = np.median(np.asarray(backgrounds), axis=0).astype(int)
key_hex = "0x" + "".join(f"{value:02X}" for value in key)
filters = f"chromakey={key_hex}:0.08:0.03,despill=type=green,format=rgba"
scale = 560 / max(frame["box"][3] for frame in geometry)
feet_x = np.asarray([frame["feetX"] for frame in geometry])
feet_y = np.asarray([frame["feetY"] for frame in geometry])

def median5(values):
    padded = np.pad(values, (2, 2), mode="edge")
    return np.asarray([np.median(padded[i:i + 5]) for i in range(len(values))])

feet_x, feet_y = median5(feet_x), median5(feet_y)
flags = subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0
decoder = subprocess.Popen([str(FFMPEG), "-hide_banner", "-loglevel", "error", "-i", str(SOURCE),
    "-vf", filters, "-an", "-f", "rawvideo", "-pix_fmt", "rgba", "pipe:1"],
    stdout=subprocess.PIPE, stderr=subprocess.PIPE, creationflags=flags)
log = (QA / "encode.log").open("wb")
encoder = subprocess.Popen([str(FFMPEG), "-hide_banner", "-loglevel", "error", "-n", "-f", "rawvideo",
    "-pix_fmt", "rgba", "-s", "1280x720", "-r", "24", "-i", "pipe:0", "-an", "-c:v", "libvpx-vp9",
    "-pix_fmt", "yuva420p", "-b:v", "0", "-crf", "18", "-auto-alt-ref", "0", "-row-mt", "1",
    str(OUTPUT)], stdin=subprocess.PIPE, stderr=log, creationflags=flags)

def premultiplied(frame):
    result = frame.astype(np.float32) / 255
    result[:, :, :3] *= result[:, :, 3:4]
    return result

def straight(frame):
    alpha = np.clip(frame[:, :, 3:4], 0, 1)
    rgb = np.clip(frame[:, :, :3] / np.maximum(alpha, 1e-6), 0, 1)
    rgb[alpha[:, :, 0] < 1e-6] = 0
    return np.rint(np.concatenate([rgb, alpha], axis=2) * 255).astype(np.uint8)

head = []
overlap = 8
total = len(geometry)
first_output = last_output = None
union = [width, height, 0, 0]
output_count = 0
try:
    for index in range(total):
        data = decoder.stdout.read(width * height * 4)
        if len(data) != width * height * 4:
            raise RuntimeError("原片解码提前结束。")
        frame = np.frombuffer(data, np.uint8).reshape(height, width, 4)
        transform = np.array([[scale, 0, 640 - feet_x[index] * scale],
                              [0, scale, 660 - feet_y[index] * scale]], np.float32)
        pm = cv2.warpAffine(premultiplied(frame), transform, (width, height),
            flags=cv2.INTER_LANCZOS4, borderMode=cv2.BORDER_CONSTANT, borderValue=(0, 0, 0, 0))
        if index < overlap:
            head.append(pm)
            continue
        if index >= total - overlap:
            offset = index - total + overlap
            amount = (offset + 1) / overlap
            pm = pm * (1 - amount) + head[offset] * amount
        rgba = straight(pm)
        x, y, w, h = cv2.boundingRect((rgba[:, :, 3] > 16).astype(np.uint8))
        union = [min(union[0], x), min(union[1], y), max(union[2], x + w), max(union[3], y + h)]
        if first_output is None:
            first_output = rgba.copy()
        last_output = rgba.copy()
        encoder.stdin.write(rgba.tobytes())
        output_count += 1
finally:
    encoder.stdin.close()
    encoder.wait()
    decoder.stdout.close()
    decoder.wait()
    log.close()
if decoder.returncode or encoder.returncode:
    raise RuntimeError("视频转换失败，检查 encode.log。")

mask = (first_output[:, :, 3] > 16) | (last_output[:, :, 3] > 16)
seam = np.abs(premultiplied(first_output) - premultiplied(last_output)) * 255
crop = [max(0, union[0] - 4), max(0, union[1] - 4), min(width, union[2] + 4), min(height, union[3] + 4)]
crop = [crop[0], crop[1], crop[2] - crop[0], crop[3] - crop[1]]
report = {"source": str(SOURCE.relative_to(ROOT)), "sourceSha256": hashlib.sha256(SOURCE.read_bytes()).hexdigest(),
    "output": str(OUTPUT.relative_to(ROOT)), "outputSha256": hashlib.sha256(OUTPUT.read_bytes()).hexdigest(),
    "sourceFrames": total, "outputFrames": output_count, "fps": 24, "durationSeconds": output_count / 24,
    "size": [1280, 720], "crop": crop, "backgroundRgb": key.tolist(), "keyFilter": filters,
    "normalization": {"maximumCharacterHeight": 560, "feetY": 660, "centerX": 640, "scale": scale},
    "loopBlendFrames": overlap, "loopSeamMeanForegroundRgbaDifference": float(seam[mask].mean()),
    "audio": False}
(QA / "processing.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
print(json.dumps(report, ensure_ascii=False), flush=True)
