/* Motion approach adapted for Study Tools from YunYueSama/codex-deepseek-pet:
 * elapsed-time sampling, eager image decoding and 60 Hz drawing.
 * Original author: YunYueSama, https://github.com/YunYueSama/codex-deepseek-pet
 * Independent HD parts are drawn directly to each display-scaled canvas.
 * Full upstream license: vendor/codex-deepseek-pet.LICENSE.txt
 */
'use strict';
class AgnesPet {
  constructor(canvases) {
    this.canvases = canvases;
    this.action = 'idle';
    this.started = performance.now();
    this.dragging = false;
    this.frames = [];
    this.timeline = new window.AgnesAnimation.Timeline(this.started);
    this.reduced = matchMedia('(prefers-reduced-motion: reduce)');
    this.last = 0;
    this.nextFrameAt = 0;
    this.lastInteraction = this.started;
    this.nextIdleAt = this.started + 24000;
    this.dozeMark = 0;
    this.idleVariation = 0;
    this.hostVisible = true;
    this.animationFrame = null;
    this.draw = this.draw.bind(this);
    document.addEventListener('visibilitychange', () => this.updateVisibility());
    this.ready = this.load();
    this.updateVisibility();
  }
  async load() {
    const response = await fetch('./assets/agnes/manifest.json');
    if (!response.ok) throw new Error('角色素材加载失败。');
    this.manifest = await response.json();
    if (this.manifest.renderer === 'original-svg') {
      const source = new Image();
      source.src = new URL(this.manifest.image, new URL('./assets/agnes/', location.href)).href;
      await source.decode();
      this.reference = new window.AgnesReference(source);
      this.frames = [source];
      this.loaded = true;
      return;
    }
    if (['single-reference', 'transparent-video'].includes(this.manifest.renderer)) {
      const source = new Image();
      source.src = new URL(this.manifest.image, new URL('./assets/agnes/', location.href)).href;
      await source.decode();
      const image = await createImageBitmap(source);
      const selectionResponse = await fetch(new URL(this.manifest.selection, new URL('./assets/agnes/', location.href)));
      if (!selectionResponse.ok) throw new Error('角色正面视图信息加载失败。');
      this.reference = new window.AgnesReference(image, await selectionResponse.json());
      this.frames = [image];
      const base = new URL('./assets/agnes/', location.href);
      const actions = this.manifest.videoActions || {};
      // 全部视频源并行加载；任一失败回退待机，不阻塞启动。
      await Promise.all([
        actions.idle ? new window.AgnesVideo(actions.idle, base).load()
          .then(video => { this.video = video; })
          .catch(error => { this.videoError = error.message; }) : null,
        actions.drag ? new window.AgnesVideo(actions.drag, base).load()
          .then(video => { this.dragVideo = video; })
          .catch(error => { this.dragVideoError = error.message; }) : null,
        actions.game ? new window.AgnesVideo(actions.game, base).load()
          .then(video => { this.gameVideo = video; })
          .catch(error => { this.gameVideoError = error.message; }) : null,
        actions.doze ? new window.AgnesVideo(actions.doze, base).load()
          .then(video => { this.dozeVideo = video; })
          .catch(error => { this.dozeVideoError = error.message; }) : null,
        actions.icecream ? new window.AgnesVideo(actions.icecream, base).load()
          .then(video => { this.icecreamVideo = video; })
          .catch(error => { this.icecreamVideoError = error.message; }) : null,
        actions.stretch ? new window.AgnesVideo(actions.stretch, base).load()
          .then(video => { this.stretchVideo = video; })
          .catch(error => { this.stretchVideoError = error.message; }) : null,
        actions.shy ? new window.AgnesVideo(actions.shy, base).load()
          .then(video => { this.shyVideo = video; })
          .catch(error => { this.shyVideoError = error.message; }) : null,
      ]);
      this.loaded = true;
      return;
    }
    const rigUrl = new URL(this.manifest.rig, new URL('./assets/agnes/', location.href));
    const rigResponse = await fetch(rigUrl);
    if (!rigResponse.ok) throw new Error('角色动作素材加载失败。');
    this.rigConfig = await rigResponse.json();
    const entries = await Promise.all(Object.entries(this.rigConfig.parts).map(async ([name, part]) => {
      const image = new Image(); image.src = new URL(part.file, rigUrl).href;
      await image.decode(); return [name, await createImageBitmap(image)];
    }));
    this.images = Object.fromEntries(entries);
    this.frames = entries.map(([, image]) => image);
    this.puppet = new window.AgnesPuppet(this.images, this.rigConfig);
    this.loaded = true;
  }
  reset(action = 'idle', now = performance.now()) {
    this.timeline.reset(action, now);
    this.action = action;
    this.started = now;
    this.nextFrameAt = 0;
    this.dragging = false;
    this.lastInteraction = now;
    this.nextIdleAt = now + 24000;
  }
  set(action) {
    const now = performance.now();
    this.lastInteraction = now;
    this.nextIdleAt = now + 24000;
    if (this.timeline.set(action, now)) {
      this.action = this.timeline.action;
      this.started = this.timeline.started;
    }
  }
  interact(action) {
    const now = performance.now();
    const before = this.timeline.action;
    this.lastInteraction = now; this.nextIdleAt = now + 24000;
    const result = this.timeline.interact(action, now);
    // 进入任何单次动作都从头播放：切换或重复选择都清掉已进入标记，让绘制循环把视频拨回开头。
    if (result && (before === action || action in this.onceVideos())) this.onceEntered = false;
    return result;
  }
  drag(velocity) { this.dragging = true; this.lastInteraction = performance.now(); this.timeline.drag(velocity, this.lastInteraction); }
  release() { this.dragging = false; this.lastInteraction = performance.now(); this.nextIdleAt = this.lastInteraction + 24000; this.timeline.release(this.lastInteraction); }
  poseAt(now) { return this.timeline.sample(now, this.reduced.matches); }
  // 单次动作视频表：状态名 → 视频源；拖拽悬空是持续状态不在此列。
  onceVideos() {
    return { game: this.gameVideo, doze: this.dozeVideo, icecream: this.icecreamVideo,
      stretch: this.stretchVideo, shy: this.shyVideo };
  }
  // 当前应绘制的视频源：拖拽悬空优先（交互进行中），其次各单次动作状态；
  // 对应源缺失或加载失败回退待机，避免出现冻结帧。
  activeVideo() {
    if (this.dragging && this.dragVideo?.ready && !this.dragVideo.failed) return this.dragVideo;
    const video = this.onceVideos()[this.timeline.action];
    if (video?.ready && !video.failed) return video;
    return this.video;
  }
  setVisible(visible) {
    this.hostVisible = Boolean(visible);
    this.updateVisibility();
  }
  updateVisibility() {
    if (!this.hostVisible || document.hidden) {
      if (this.animationFrame !== null) cancelAnimationFrame(this.animationFrame);
      this.animationFrame = null;
      for (const video of [this.video, this.dragVideo, ...Object.values(this.onceVideos())]) {
        video?.setActive(false);
      }
      return;
    }
    if (this.animationFrame === null) {
      this.nextFrameAt = 0;
      this.animationFrame = requestAnimationFrame(this.draw);
    }
  }
  render(canvas, pose) {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const density = Math.min(4, Math.max(2, window.devicePixelRatio || 1));
    const width = Math.round(rect.width * density);
    const height = Math.round(rect.height * density);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    const side = Math.min(width, height) * .94;
    ctx.save();
    ctx.translate((width - side) / 2, height * .96 - side);
    ctx.scale(side / 1000, side / 1000);
    const source = this.activeVideo();
    if (source?.ready && !source.failed) source.draw(ctx, pose, this.reduced.matches);
    else (this.reference || this.puppet).draw(ctx, pose);
    ctx.restore();
  }
  draw(now) {
    this.animationFrame = null;
    if (!this.hostVisible || document.hidden) { this.updateVisibility(); return; }
    this.animationFrame = requestAnimationFrame(this.draw);
    const visible = this.loaded && this.hostVisible && !document.hidden && !this.reduced.matches &&
      this.canvases.some(canvas => canvas.getClientRects().length > 0);
    const selected = this.activeVideo();
    // 单次动作（玩游戏机/打瞌睡/吃冰淇淋/伸懒腰/害羞）：每次进入状态都从头播放；
    // 宿主隐藏后恢复不重置。素材加载完成前 activeVideo 可能返回 undefined，
    // 必须先确认源存在再比较，避免误判。
    const onceActive = Boolean(selected) && Object.values(this.onceVideos()).includes(selected);
    if (onceActive && !this.onceEntered) {
      this.onceEntered = true;
      if (selected.ready) selected.video.currentTime = 0;
    }
    if (!onceActive) this.onceEntered = false;
    if (this.video) this.video.setActive(visible && selected === this.video);
    if (this.dragVideo) this.dragVideo.setActive(visible && selected === this.dragVideo);
    for (const video of Object.values(this.onceVideos())) {
      if (video) video.setActive(visible && selected === video);
    }
    if (!this.loaded || document.hidden || now < this.nextFrameAt - 1) return;
    const interval = this.reduced.matches ? 250 : 1000 / 60;
    this.nextFrameAt += interval;
    if (this.nextFrameAt < now - interval) this.nextFrameAt = now + interval;
    this.last = now;
    const mainVisible = this.canvases[0].getClientRects().length > 0;
    if (!this.reduced.matches && mainVisible && this.timeline.action === 'idle' && this.timeline.resumeAction === 'idle') {
      if (now - this.lastInteraction > 90000) this.timeline.interact('sleep', now);
      else if (now - this.lastInteraction > 60000 && this.dozeMark !== this.lastInteraction) {
        // 闲置超过 1 分钟：执行一遍打瞌睡；同一轮闲置只播一次，新交互后重新计时。
        this.dozeMark = this.lastInteraction;
        this.timeline.interact('doze', now);
      } else if (now > this.nextIdleAt) {
        this.timeline.interact(this.idleVariation++ % 2 ? 'wave' : 'stretch', now);
        this.nextIdleAt = now + 28000;
      }
    }
    const pose = this.poseAt(now);
    this.action = this.timeline.action;
    this.started = this.timeline.started;
    for (const canvas of this.canvases) {
      if (!canvas.getClientRects().length) continue;
      this.render(canvas, pose);
    }
  }
}
window.AgnesPet = AgnesPet;
