'use strict';
// 原创圆形学习机器人：SVG 提供基础形状，表情沿用现有动作时间轴。
class AgnesReference {
  constructor(image) { this.image = image; }
  draw(ctx, pose) {
    const p = pose;
    ctx.save();
    ctx.translate(500, 900 - p.lift * 2);
    ctx.rotate(p.tilt + p.drag * .7 + p.head * .35);
    ctx.scale(1 + p.breath, 1 + p.breath);
    ctx.translate(-500, -900);
    ctx.drawImage(this.image, 0, 0, 1000, 1000);
    // 仅重画屏幕内部，机身与配色均由原创 SVG 定义。
    ctx.fillStyle = '#173d31';
    ctx.fillRect(342, 414, 315, 145);
    ctx.fillStyle = '#b2f2be';
    const eyeHeight = Math.max(7, 76 * (1 - p.blink));
    for (const x of [387, 612]) {
      ctx.beginPath(); ctx.ellipse(x, 465, 27, eyeHeight / 2, 0, 0, Math.PI * 2); ctx.fill();
    }
    ctx.beginPath();
    if (p.mouth > .1) {
      ctx.ellipse(500, 537, 22, 5 + p.mouth * 20, 0, 0, Math.PI * 2); ctx.fill();
    } else {
      ctx.strokeStyle = '#b2f2be'; ctx.lineWidth = 14; ctx.lineCap = 'round';
      ctx.moveTo(466, 535); ctx.quadraticCurveTo(500, 563, 534, 535); ctx.stroke();
    }
    if (p.action === 'think') {
      ctx.fillStyle = '#ed9b39';
      for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.arc(730 + i * 45, 240 - i * 35, 12 - i * 2, 0, Math.PI * 2); ctx.fill(); }
    }
    if (p.action === 'wave' || p.action === 'stretch') {
      ctx.save(); ctx.translate(785, 500); ctx.rotate(-.8 + p.head * 5);
      ctx.fillStyle = '#65ad8f'; ctx.beginPath(); ctx.ellipse(10, -78, 46, 96, 0, 0, Math.PI * 2); ctx.fill(); ctx.restore();
    }
    if (p.action === 'game') {
      ctx.fillStyle = '#234b40'; ctx.fillRect(355, 675, 290, 98);
      ctx.fillStyle = '#ed9b39'; ctx.fillRect(392, 708, 55, 15); ctx.fillRect(412, 688, 15, 55);
      ctx.beginPath(); ctx.arc(590, 720, 17, 0, Math.PI * 2); ctx.fill();
    }
    if (p.action === 'icecream') {
      ctx.fillStyle = '#ed9b39'; ctx.beginPath(); ctx.moveTo(670, 740); ctx.lineTo(735, 740); ctx.lineTo(703, 835); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#fff4db'; ctx.beginPath(); ctx.arc(703, 722, 43, 0, Math.PI * 2); ctx.fill();
    }
    if (p.action === 'shy') {
      ctx.fillStyle = '#ed9b39';
      for (const x of [317, 683]) { ctx.beginPath(); ctx.ellipse(x, 545, 22, 10, 0, 0, Math.PI * 2); ctx.fill(); }
    }
    ctx.restore();
  }
}
window.AgnesReference = AgnesReference;
