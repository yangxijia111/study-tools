'use strict';
// One muted, transparent video supplies all idle canvases. Missing action clips
// retain this same idle source, so interactions do not switch character art.
class AgnesVideo {
  constructor(spec, base) {
    this.spec = spec;
    this.video = document.createElement('video');
    this.video.muted = true;
    this.video.loop = true;
    this.video.playsInline = true;
    this.video.preload = 'auto';
    this.video.disablePictureInPicture = true;
    this.url = new URL(spec.file, base).href;
    this.active = false;
    this.ready = false;
    this.presentedFrames = 0;
    this.video.addEventListener('error', () => { this.failed = this.video.error?.message || '角色视频加载失败'; });
  }
  async load() {
    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => { cleanup(); reject(new Error('角色视频加载超时')); }, 20000);
      const cleanup = () => {
        clearTimeout(timeout);
        this.video.removeEventListener('loadeddata', loaded);
        this.video.removeEventListener('error', failed);
      };
      const loaded = () => { cleanup(); resolve(); };
      const failed = () => { cleanup(); reject(new Error('角色视频无法解码')); };
      this.video.addEventListener('loadeddata', loaded);
      this.video.addEventListener('error', failed);
      this.video.src = this.url;
      this.video.load();
    });
    this.poster = await createImageBitmap(this.video);
    this.ready = true;
    if (this.video.requestVideoFrameCallback) {
      const observe = (_now, metadata) => {
        this.presentedFrames += 1;
        this.mediaTime = metadata.mediaTime;
        this.video.requestVideoFrameCallback(observe);
      };
      this.video.requestVideoFrameCallback(observe);
    }
    return this;
  }
  setActive(active) {
    active = Boolean(active && this.ready && !this.failed);
    if (this.active === active) return;
    this.active = active;
    if (active) void this.video.play().catch(error => {
      if (this.active && error.name !== 'AbortError') this.failed = error.message;
    });
    else this.video.pause();
  }
  draw(ctx, pose, reduced) {
    const [x, y, width, height] = this.spec.crop;
    const scale = 900 / height;
    // Breathing is already in the user's video; only the drag/lift feedback
    // changes the whole clip's transform, without deforming its body parts.
    ctx.save();
    ctx.translate(500, 950 - pose.lift * .4);
    ctx.rotate(Math.max(-.04, Math.min(.04, pose.drag * .5)));
    ctx.translate(-500, -950);
    ctx.drawImage(reduced ? this.poster : this.video, x, y, width, height,
      (1000 - width * scale) / 2, 50, width * scale, 900);
    ctx.restore();
  }
}
window.AgnesVideo = AgnesVideo;
