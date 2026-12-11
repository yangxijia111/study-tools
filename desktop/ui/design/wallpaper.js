import { imageChangeKey, installImageUpload, listImages } from './wallpaper-images.js';
// 保留既有背景 ID 与偏好接口，内置背景使用原创 SVG 和 CSS 动效。
const wallpapers = [
  { id: 'crimson-night', name: '轨道花园', file: 'crimson-night' },
  { id: 'crimson-voyage', name: '纸上山川', file: 'crimson-voyage' },
  { id: 'silver-mist', name: '清晨波纹', file: 'silver-mist' },
];
const defaultId = wallpapers[0].id;
const asset = item => `./assets/wallpapers/${item.file}.svg`;

export function installWallpaper() {
  const layer = document.getElementById('workspace-wallpaper');
  const video = document.getElementById('workspace-wallpaper-video');
  const toggle = document.getElementById('wallpaper-motion');
  const dim = document.getElementById('wallpaper-dim');
  const output = document.getElementById('wallpaper-dim-value');
  const status = document.getElementById('wallpaper-status');
  const choices = document.getElementById('wallpaper-choices');
  const name = document.getElementById('wallpaper-name');
  if (!layer || !video || !toggle || !dim || !output || !status) return;

  const key = 'studyTools.wallpaper.v1';
  const overlay = new URLSearchParams(location.search).has('settings-overlay');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let enabled = true;
  let darkness = 25;
  let selected = defaultId;
  let state = null;
  let customImages = [];
  const findWallpaper = id => wallpapers.find(item => item.id === id) || customImages.find(item => item.id === id);
  const validCustomId = id => typeof id === 'string' && /^custom-[0-9a-f-]{36}$/.test(id);
  try {
    const saved = JSON.parse(localStorage.getItem(key));
    if (findWallpaper(saved?.background) || validCustomId(saved?.background)) selected = saved.background;
    if (typeof saved?.motion === 'boolean') enabled = saved.motion;
    if (Number.isFinite(saved?.darkness)) darkness = Math.max(10, Math.min(75, saved.darkness));
  } catch { /* Use defaults when preferences cannot be read. */ }

  video.muted = true;
  video.defaultMuted = true;
  video.volume = 0;
  video.loop = true;
  video.disableRemotePlayback = true;
  function applyBackground() {
    const item = findWallpaper(selected) || wallpapers[0];
    // 切换背景时不装载影音资源，保留兼容的视频节点接口。
    video.pause();
    layer.dataset.mode = 'static';
    video.removeAttribute('src');
    const poster = item.image || asset(item);
    video.poster = poster;
    delete video.dataset.src;
    layer.style.backgroundImage = `url("${poster}")`;
    layer.style.setProperty('--wallpaper-image', `url("${poster}")`);
    document.documentElement.dataset.wallpaper = item.id;
    video.load();
  }
  applyBackground();

  // The settings overlay and main page share localStorage, but only the main
  // page loads/plays the selected video. Other choices only load poster images.
  if (choices) {
    for (const item of wallpapers) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'wallpaper-choice';
      button.dataset.wallpaperId = item.id;
      button.setAttribute('aria-label', `切换到${item.name}`);
      const image = document.createElement('img');
      image.src = asset(item);
      image.alt = '';
      image.loading = 'lazy';
      const label = document.createElement('span');
      label.textContent = item.name;
      button.append(image, label);
      if (item.id === defaultId) {
        const badge = document.createElement('small');
        badge.textContent = '默认';
        button.append(badge);
      }
      button.addEventListener('click', () => {
        if (selected === item.id) return;
        select(item.id);
      });
      choices.append(button);
    }
  }

  function select(id) {
    if (!findWallpaper(id)) return;
    selected = id; applyBackground(); save(); sync();
  }
  const imageUpload = installImageUpload({ refresh: refreshImages, select });
  async function refreshImages() {
    try {
      customImages = (await listImages()).sort((a, b) => a.created - b.created);
      choices?.querySelectorAll('.wallpaper-custom-card').forEach(node => node.remove());
      for (const item of customImages) {
        const card = document.createElement('div'); card.className = 'wallpaper-custom-card';
        const button = document.createElement('button'); button.type = 'button'; button.className = 'wallpaper-choice';
        button.dataset.wallpaperId = item.id; button.setAttribute('aria-label', `切换到${item.name}`);
        const image = document.createElement('img'); image.src = item.image; image.alt = ''; image.loading = 'lazy';
        const label = document.createElement('span'); label.textContent = item.name;
        const badge = document.createElement('small'); badge.textContent = '我的图片'; button.append(image, label, badge);
        button.addEventListener('click', () => select(item.id));
        const actions = document.createElement('div'); actions.className = 'wallpaper-custom-actions';
        const crop = document.createElement('button'); crop.type = 'button'; crop.textContent = '重新裁剪'; crop.setAttribute('aria-label', `重新裁剪${item.name}`);
        crop.addEventListener('click', () => void imageUpload.recrop(item));
        const remove = document.createElement('button'); remove.type = 'button'; remove.textContent = '删除'; remove.setAttribute('aria-label', `删除${item.name}`);
        remove.addEventListener('click', () => {
          if (remove.dataset.confirm !== 'true') { remove.dataset.confirm = 'true'; remove.textContent = '确认删除'; return; }
          void imageUpload.remove(item);
        });
        actions.append(crop, remove); card.append(button, actions); choices?.append(card);
      }
      if (validCustomId(selected) && !findWallpaper(selected)) { selected = defaultId; save(); }
      applyBackground(); sync();
    } catch (exception) { imageUpload.reportError(exception); }
  }
  void refreshImages();

  function save() {
    try { localStorage.setItem(key, JSON.stringify({ motion: enabled, darkness, background: selected })); }
    catch { /* Preferences remain usable for this session. */ }
  }

  function controls() {
    const item = findWallpaper(selected) || wallpapers[0];
    if (name) name.textContent = `${item.name}${selected === defaultId ? ' · 默认背景' : ''}`;
    choices?.querySelectorAll('[data-wallpaper-id]').forEach(button => {
      button.setAttribute('aria-pressed', String(button.dataset.wallpaperId === selected));
    });
    toggle.checked = enabled;
    toggle.disabled = reduced.matches || Boolean(item.image);
    dim.value = String(darkness);
    output.value = `${darkness}%`;
    document.documentElement.style.setProperty('--wallpaper-dim', String(darkness / 100));
    status.textContent = item.image ? '自定义图片 · 已保存在本机'
      : reduced.matches ? '跟随系统减少动态效果 · 当前使用静态背景'
      : enabled ? '原创几何动效 · 窗口失焦或打开设置时暂停' : '静态背景 · 动效已关闭';
  }

  function sync() {
    controls();
    // 只在总览可见时运行动效；开屏退出阶段先挂载静态背景。
    const visible = !overlay && state !== null && state.active === null && (!state.bootActive || Boolean(state.bootLeaving)) && !state.closing;
    layer.hidden = !visible;
    const animate = !findWallpaper(selected)?.image && visible && !state.bootActive && !state.settingsOpen && state.windowVisible !== false && state.windowFocused !== false &&
      !document.hidden && document.hasFocus() && enabled && !reduced.matches;
    layer.dataset.mode = animate ? 'animated' : 'static';
  }

  toggle.addEventListener('change', () => { enabled = toggle.checked; save(); controls(); sync(); });
  dim.addEventListener('input', () => { darkness = Number(dim.value); controls(); });
  dim.addEventListener('change', save);
  window.addEventListener('storage', event => {
    if (event.key === imageChangeKey) { void refreshImages(); return; }
    if (event.key !== key) return;
    try {
      const saved = JSON.parse(event.newValue);
      const nextId = findWallpaper(saved?.background)?.id ?? (validCustomId(saved?.background) ? saved.background : defaultId);
      if (nextId !== selected) { selected = nextId; applyBackground(); }
      if (typeof saved?.motion === 'boolean') enabled = saved.motion;
      if (Number.isFinite(saved?.darkness)) darkness = Math.max(10, Math.min(75, saved.darkness));
      controls(); sync();
      if (validCustomId(nextId) && !findWallpaper(nextId)) void refreshImages();
    } catch { /* Keep the last valid preferences. */ }
  });
  reduced.addEventListener('change', () => { controls(); sync(); });
  document.addEventListener('visibilitychange', sync);
  window.addEventListener('focus', sync);
  window.addEventListener('blur', sync);
  window.addEventListener('pagehide', () => { layer.dataset.mode = 'static'; video.pause(); });
  video.addEventListener('volumechange', () => {
    if (!video.muted) video.muted = true;
    if (video.volume !== 0) video.volume = 0;
  });
  controls();
  window.studyTools.onState(next => { state = next; sync(); });
  window.studyTools.getState().then(next => { state = next; sync(); }).catch(() => {});
}
