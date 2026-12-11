'use strict';
// All joints transform rigid, high-resolution cutouts. Faces are never mesh-warped.
class AgnesPuppet {
  constructor(images, config) { this.images = images; this.config = config; }
  layer(ctx, name, box, pivot, angle = 0, mirror = false) {
    const image = this.images[name], source = this.config.parts[name].crop;
    ctx.save();
    ctx.translate(pivot[0], pivot[1]); ctx.rotate(angle);
    if (mirror) ctx.scale(-1, 1);
    ctx.drawImage(image, source[0], source[1], source[2], source[3],
      box[0] - pivot[0], box[1] - pivot[1], box[2], box[3]);
    ctx.restore();
  }
  head(ctx, p, foreground = false) {
    const h = this.config.layout.head;
    ctx.save(); ctx.translate(h.pivot[0], h.pivot[1] + p.headY);
    ctx.rotate(p.head - p.drag * .25);
    ctx.translate(-h.pivot[0], -h.pivot[1]);
    if (foreground) {
      ctx.beginPath(); ctx.rect(h.box[0], h.box[1], h.box[2], h.box[3] * .665); ctx.clip();
    }
    this.layer(ctx, 'head', h.box, h.pivot);
    // Restrict expression changes to calibrated eye/mouth regions. The head's
    // silhouette, hair, accessories and face outline always use the same image.
    for (const [name, opacity, regions] of [['closed', p.blink, this.config.eyes], ['talk', p.mouth, [this.config.mouth]]]) {
      if (!this.images[name] || opacity <= .001) continue;
      for (const region of regions) {
        ctx.save(); ctx.globalAlpha = Math.min(1, opacity);
        const [x, y, w, height] = region;
        ctx.beginPath(); ctx.ellipse(h.box[0] + (x + w / 2) * h.box[2], h.box[1] + (y + height / 2) * h.box[3],
          w * h.box[2] / 2, height * h.box[3] / 2, 0, 0, Math.PI * 2); ctx.clip();
        const part = this.config.parts[name];
        ctx.drawImage(this.images[name], ...part.crop, ...h.box);
        ctx.restore();
      }
    }
    ctx.restore();
  }
  draw(ctx, p) {
    const l = this.config.layout;
    ctx.save();
    ctx.translate(500, 950 - p.lift);
    ctx.rotate(p.tilt + p.drag); ctx.scale(1 + p.breath, 1 + p.breath);
    ctx.translate(-500, -950);
    this.layer(ctx, 'tail', l.tail.box, l.tail.pivot, p.tail);
    this.head(ctx, p);
    this.layer(ctx, 'leg', l.leftLeg.box, l.leftLeg.pivot, p.leftLeg);
    this.layer(ctx, 'leg', l.rightLeg.box, l.rightLeg.pivot, p.rightLeg, true);
    this.layer(ctx, 'body', l.body.box, l.body.pivot);
    this.head(ctx, p, true);
    // Small hands stay in a fixed resting pose in every action.
    this.layer(ctx, 'arm', l.leftArm.box, l.leftArm.pivot, .28);
    this.layer(ctx, 'arm', l.rightArm.box, l.rightArm.pivot, -.28, true);
    ctx.restore();
  }
}
window.AgnesPuppet = AgnesPuppet;
