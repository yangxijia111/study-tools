'use strict';
const PET_SCALES = Object.freeze([.5, .75, 1, 1.25, 1.5, 1.75, 2]);
const normalizePetScale = value => PET_SCALES.includes(value) ? value : 1;

// Native view bounds, pointer target and canvas must use the same dimensions.
function petLayout({ width, height, top = 82, scale = 1, position, bubble = false }) {
  const actualScale = Math.max(.01, Math.min(normalizePetScale(scale), width / 184,
    Math.max(1, height - top - 92) / 238));
  const petWidth = Math.round(184 * actualScale), petHeight = Math.round(238 * actualScale);
  const anchor = {
    x: Math.round(Math.max(0, Math.min(width - petWidth, position?.x ?? width - petWidth - 16))),
    y: Math.round(Math.max(top, Math.min(height - petHeight, position?.y ?? height - petHeight - 12))),
  };
  const bounds = { ...anchor, width: petWidth, height: petHeight };
  const bottom = Math.round(8 * actualScale);
  let petLeft = 0, petBottom = bottom, placement = 'above';
  if (bubble) {
    bounds.width = Math.min(width, Math.max(280, petWidth));
    bounds.height = petHeight + 92;
    bounds.x = Math.round(Math.max(0, Math.min(width - bounds.width, anchor.x + (petWidth - bounds.width) / 2)));
    placement = anchor.y >= top + 92 ? 'above' : 'below';
    bounds.y = placement === 'above' ? anchor.y - 92 : anchor.y;
    // If neither side fits at the current position, move the complete group inside.
    bounds.y = Math.round(Math.max(top, Math.min(height - bounds.height, bounds.y)));
    anchor.y = bounds.y + (placement === 'above' ? 92 : 0);
    petLeft = anchor.x - bounds.x;
    petBottom = placement === 'above' ? bottom : bottom + 92;
  }
  const buttonHeight = Math.round(210 * actualScale);
  return { anchor, bounds, petLeft, petBottom, placement, petWidth,
    buttonHeight, canvasHeight: Math.round(200 * actualScale),
    bubbleTail: Math.max(14, Math.min(bounds.width - 36, petLeft + petWidth / 2 - 5)),
    bubbleBottom: petBottom + buttonHeight + 6,
    bubbleTop: bounds.height - petBottom + 8 };
}
module.exports = { PET_SCALES, normalizePetScale, petLayout };
