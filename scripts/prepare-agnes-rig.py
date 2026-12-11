"""Extract one stable Agnes body and a registered, local blink from existing art.

This script only slices, registers and feathers existing generated pixels.  It
does not redraw the character or use a generative image service.  Output paths
are deliberately restricted to this checkout's rig-v2 and rig-assets folders.
"""
from __future__ import annotations

import json
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFilter


ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / "desktop/ui/assets/agnes"
OUTPUT = ASSETS / "rig-v2"
REVIEW = ROOT / "artifacts/pet-motion-qa/rig-assets"
SIZE = 256
BASE_FRAME = 2
BLINK_FRAME = 6


def safe_directory(path: Path) -> Path:
    resolved = path.resolve()
    if not resolved.is_relative_to(ROOT.resolve()):
        raise ValueError(f"Output must stay in the current checkout: {path}")
    resolved.mkdir(parents=True, exist_ok=True)
    return resolved


def tile(atlas: Image.Image, number: int) -> Image.Image:
    x, y = number % 8 * SIZE, number // 8 * SIZE
    return atlas.crop((x, y, x + SIZE, y + SIZE))


def background_gray(image: Image.Image) -> np.ndarray:
    pixels = np.asarray(image, dtype=np.float32)
    opacity = pixels[:, :, 3:4] / 255.0
    rgb = pixels[:, :, :3] * opacity + np.array([238, 234, 244]) * (1 - opacity)
    return cv2.cvtColor(rgb.astype(np.uint8), cv2.COLOR_RGB2GRAY)


def eye_centers(base: Image.Image) -> list[list[float]]:
    rgb = np.asarray(base)[:, :, :3]
    hsv = cv2.cvtColor(rgb, cv2.COLOR_RGB2HSV)
    cyan = ((hsv[:, :, 0] > 80) & (hsv[:, :, 0] < 130)
            & (hsv[:, :, 1] > 100) & (hsv[:, :, 2] > 110))
    mask = np.zeros((SIZE, SIZE), np.uint8)
    mask[108:141, 80:164] = cyan[108:141, 80:164]
    count, _, stats, centers = cv2.connectedComponentsWithStats(mask)
    detected = [(int(stats[i, 4]), centers[i]) for i in range(1, count)
                if stats[i, 4] > 50]
    detected.sort(key=lambda pair: pair[0], reverse=True)
    points = sorted((pair[1] for pair in detected[:2]), key=lambda p: p[0])
    if len(points) != 2:
        raise ValueError("Could not identify both original cyan irises")
    return [[round(float(v), 3) for v in point] for point in points]


def make_blink(base: Image.Image, closed: Image.Image):
    # Fit the crown, ears, outer hair and fringe.  Eye/cheek/nose pixels are
    # excluded so closing the eyes cannot bias the head registration.
    feature_mask = np.zeros((SIZE, SIZE), np.uint8)
    feature_mask[30:160, 52:192] = 255
    feature_mask[104:149, 77:167] = 0
    warp = np.eye(2, 3, dtype=np.float32)
    criteria = (cv2.TERM_CRITERIA_EPS | cv2.TERM_CRITERIA_COUNT, 600, 1e-7)
    correlation, warp = cv2.findTransformECC(
        background_gray(base), background_gray(closed), warp,
        cv2.MOTION_AFFINE, criteria, feature_mask, 5,
    )
    linear = warp[:, :2]
    singular_values = np.linalg.svd(linear, compute_uv=False)
    if correlation < .85 or not np.all((singular_values > .94) & (singular_values < 1.06)):
        raise ValueError("Closed-eye source needs excessive registration")
    registered = Image.fromarray(cv2.warpAffine(
        np.asarray(closed), warp, (SIZE, SIZE),
        flags=cv2.INTER_CUBIC | cv2.WARP_INVERSE_MAP,
        borderMode=cv2.BORDER_CONSTANT, borderValue=(0, 0, 0, 0),
    ))

    # Only the skin and lashes immediately surrounding each eye are copied.
    # The wide lower portions cover the original open irises completely.
    regions = [
        [(83, 119), (91, 114), (109, 113), (119, 121),
         (119, 136), (109, 143), (89, 145), (80, 135)],
        [(125, 112), (133, 106), (152, 105), (164, 115),
         (164, 128), (156, 138), (138, 142), (125, 132)],
    ]
    matte = Image.new("L", (SIZE, SIZE))
    drawing = ImageDraw.Draw(matte)
    for polygon in regions:
        drawing.polygon(polygon, fill=255)
    matte = matte.filter(ImageFilter.GaussianBlur(1.15))
    rgba = np.array(registered)
    rgba[:, :, 3] = np.minimum(rgba[:, :, 3], np.asarray(matte))
    rgba[rgba[:, :, 3] == 0, :3] = 0
    blink = Image.fromarray(rgba)
    # The generated base has a near-opaque 253/254 alpha even inside the face.
    # Source-atop preserves that exact alpha; source-over would increase it.
    base_rgba = np.array(base)
    opacity = rgba[:, :, 3:4].astype(np.float32) / 255.0
    composite_rgba = base_rgba.copy()
    composite_rgba[:, :, :3] = np.rint(
        rgba[:, :, :3] * opacity + base_rgba[:, :, :3] * (1 - opacity)
    ).astype(np.uint8)
    composite = Image.fromarray(composite_rgba)
    return blink, composite, registered, feature_mask, warp, float(correlation), regions


def review_board(base: Image.Image, composite: Image.Image) -> Image.Image:
    board = Image.new("RGB", (1024, 600), "#e9e4f2")
    draw = ImageDraw.Draw(board)
    for index, (image, label) in enumerate([(base, "BASE / source frame 2"),
                                           (composite, "BLINK / registered frame 6 eye pixels only")]):
        enlarged = image.resize((512, 512), Image.Resampling.LANCZOS)
        board.paste(enlarged, (index * 512, 32), enlarged)
        draw.text((index * 512 + 20, 12), label, fill="#40384f")
    draw.text((20, 566), "Body, silhouette, feet, hair and face contour stay on the same original frame.",
              fill="#40384f")
    return board


def main():
    out, review = safe_directory(OUTPUT), safe_directory(REVIEW)
    atlas = Image.open(ASSETS / "motion.webp").convert("RGBA")
    if atlas.size != (2048, 2048):
        raise ValueError("Expected the original 8 x 8 atlas with 256 px cells")
    base, closed = tile(atlas, BASE_FRAME), tile(atlas, BLINK_FRAME)
    blink, composite, registered, feature_mask, warp, score, regions = make_blink(base, closed)
    base.save(out / "base.png")
    blink.save(out / "blink.png")
    review_board(base, composite).save(review / "base-blink-comparison.png")
    composite.save(review / "blink-composite.png")
    registered.save(review / "registered-closed-source.png")
    Image.fromarray(feature_mask).save(review / "registration-mask.png")

    base_pixels, composite_pixels = np.asarray(base), np.asarray(composite)
    changed = np.any(base_pixels != composite_pixels, axis=2)
    y, x = np.where(changed)
    changed_rect = [int(x.min()), int(y.min()), int(x.max() + 1), int(y.max() + 1)]
    if changed[:98].any() or changed[151:].any():
        raise ValueError("Blink changed pixels outside the eye neighborhood")
    if not np.array_equal(base_pixels[:, :, 3], composite_pixels[:, :, 3]):
        raise ValueError("Blink changed the original character silhouette")
    metadata = {
        "version": 2,
        "canvas": {"width": SIZE, "height": SIZE},
        "files": {"base": "base.png", "blink": "blink.png"},
        "source": {"atlas": "../motion.webp", "baseFrame": BASE_FRAME,
                   "blinkFrame": BLINK_FRAME, "indexing": "zero-based row-major 8x8"},
        "blink": {"rect": changed_rect, "eyeCenters": eye_centers(base),
                  "compositeOperation": "source-atop",
                  "regions": regions, "featherRadius": 1.15,
                  "recommendedDurationMs": 150,
                  "recommendedIntervalMs": [3800, 6500]},
        "registration": {
            "method": "OpenCV ECC affine, stable head features excluding eyes and cheeks",
            "eccCorrelation": round(score, 6),
            "matrix": [[round(float(v), 8) for v in row] for row in warp],
            "matrixDirection": "base coordinates to closed-source coordinates; WARP_INVERSE_MAP for resampling",
            "stableFeatureRect": [52, 30, 192, 160],
            "excludedRect": [77, 104, 167, 149],
        },
        "anchors": {
            "headPivot": [123, 154], "neck": [124, 155],
            "headBounds": [56, 31, 193, 156],
            "torsoPivot": [123, 191], "hips": [123, 207],
            "leftShoulder": [104, 163], "rightShoulder": [144, 158],
            "leftHand": [97, 181], "rightHand": [149, 177],
            "leftFoot": [105, 238], "rightFoot": [137, 237],
            "tailRoot": [167, 198], "tailTip": [204, 191],
            "tailBounds": [157, 168, 225, 230],
        },
        "anchorNotes": "Approximate visual landmarks on the fixed base; eye centers are measured cyan-iris centroids. Coordinates are in the full 256px canvas, not a cropped or scaled sprite.",
        "mouth": {"enabled": False, "reason": "A consistent closed-mouth patch was not required; keep the base smile stable."},
        "validation": {"changedRect": changed_rect, "changedPixels": int(changed.sum()),
                       "outsideEyesChanged": False, "silhouetteIdentical": True,
                       "bodyPixelsIdentical": bool(np.array_equal(base_pixels[151:], composite_pixels[151:]))},
    }
    (out / "rig.json").write_text(json.dumps(metadata, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    (review / "extraction-report.json").write_text(json.dumps(metadata, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({"output": str(out), "ecc": score, "changedRect": changed_rect,
                      "changedPixels": int(changed.sum()), "silhouetteIdentical": True}))


if __name__ == "__main__":
    main()
