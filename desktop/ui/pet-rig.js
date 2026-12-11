'use strict';
// 通用整图渲染器：布局完全由传入配置定义，不包含角色轮廓与采样锚点。
class AgnesRig {
  constructor(base, blink, config = {}) {
    this.base = base; this.blink = blink; this.config = config;
    this.canvas = document.createElement('canvas');
    this.canvas.width = base.width; this.canvas.height = base.height;
    this.ready = true;
  }
  render(pose) {
    const { width, height } = this.canvas;
    const ctx = this.canvas.getContext('2d');
    ctx.clearRect(0, 0, width, height);
    ctx.save(); ctx.translate(width / 2, height / 2);
    ctx.rotate(pose.drag || 0); ctx.scale(1 + (pose.breath || 0), 1 + (pose.breath || 0));
    ctx.drawImage(this.base, -width / 2, -height / 2, width, height);
    if (this.blink && pose.blink) {
      ctx.globalAlpha = Math.max(0, Math.min(1, pose.blink));
      ctx.drawImage(this.blink, -width / 2, -height / 2, width, height);
    }
    ctx.restore(); return this.canvas;
  }
}
window.AgnesRig = AgnesRig;
