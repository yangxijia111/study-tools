'use strict';

// Inline image data travels with the existing transactional snapshot and JSON
// backups. Editor drafts never mutate the saved record before Save succeeds.
const NoteImages = (() => {
  const MAX_COUNT = 10;
  const MAX_BYTES = 2 * 1024 * 1024;
  const MAX_TOTAL_BYTES = 10 * 1024 * 1024;
  const INPUT_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/bmp']);
  const editors = new Map();
  const configs = { task: 'task-note-images', deadline: 'deadline-note-images' };

  function dataBytes(data) {
    if (typeof data !== 'string') throw new Error('备注图片数据无效');
    const match = /^data:image\/(png|jpeg|webp|gif);base64,([A-Za-z0-9+/]+={0,2})$/.exec(data);
    if (!match || match[2].length % 4) throw new Error('备注图片格式无效');
    return match[2].length / 4 * 3 - (match[2].endsWith('==') ? 2 : match[2].endsWith('=') ? 1 : 0);
  }

  function validate(images) {
    if (!Array.isArray(images) || images.length > MAX_COUNT) throw new Error('每条备注最多添加 10 张图片');
    const ids = new Set();
    let total = 0;
    for (const img of images) {
      if (!img || typeof img !== 'object' || typeof img.id !== 'string' || !/^[\w-]+$/.test(img.id) || ids.has(img.id) || typeof img.name !== 'string' || img.name.length > 200) throw new Error('备注图片信息无效');
      ids.add(img.id);
      const bytes = dataBytes(img.data);
      if (bytes > MAX_BYTES) throw new Error('单张备注图片处理后不能超过 2 MB');
      total += bytes;
    }
    if (total > MAX_TOTAL_BYTES) throw new Error('每条备注的图片合计不能超过 10 MB');
    return images;
  }

  function state(key) {
    if (!editors.has(key)) editors.set(key, { images: [], pending: 0, token: 0, queue: Promise.resolve(), message: '' });
    return editors.get(key);
  }
  function root(key) { return document.getElementById(configs[key]); }
  function get(key) { return state(key).images.map(img => ({ ...img })); }
  function set(key, images = []) {
    validate(images);
    const s = state(key);
    s.token++;
    s.images = images.map(img => ({ ...img }));
    s.pending = 0;
    s.queue = Promise.resolve();
    s.message = '';
    render(key);
  }
  function ready(key) {
    if (!state(key).pending) return true;
    showToast('图片正在处理中，请稍候再保存', 'info');
    return false;
  }

  function preview(img) {
    const dialog = document.getElementById('note-image-preview');
    const image = document.getElementById('note-image-preview-img');
    image.src = img.data;
    image.alt = img.name;
    document.getElementById('note-image-preview-name').textContent = img.name;
    dialog.showModal();
  }
  function render(key) {
    const el = root(key);
    const gallery = el?.querySelector('[data-note-image-gallery]');
    if (!gallery) return;
    const s = state(key);
    gallery.innerHTML = s.images.map((img, i) => `
      <figure class="note-image-item">
        <button type="button" class="note-image-thumb" data-preview-image="${i}" aria-label="放大查看：${escapeHtml(img.name)}"><img src="${escapeHtml(img.data)}" alt="${escapeHtml(img.name)}" /></button>
        <figcaption title="${escapeHtml(img.name)}">${escapeHtml(img.name)}</figcaption>
        <button type="button" class="note-image-remove" data-remove-image="${i}" aria-label="移除图片：${escapeHtml(img.name)}">×</button>
      </figure>`).join('');
    gallery.querySelectorAll('[data-preview-image]').forEach(btn => btn.addEventListener('click', () => preview(s.images[Number(btn.dataset.previewImage)])));
    gallery.querySelectorAll('[data-remove-image]').forEach(btn => btn.addEventListener('click', () => {
      s.images.splice(Number(btn.dataset.removeImage), 1);
      s.message = '';
      render(key);
      el.querySelector('[data-add-note-image]').focus();
    }));
    el.querySelector('[data-note-image-status]').textContent = s.pending ? '正在处理图片…' : s.message || (s.images.length ? `${s.images.length} / 10 张 · 点击图片放大，保存后生效` : '图片随备注保存到本机，大图会自动缩小。');
  }

  function readFile(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = reader.onabort = () => reject(new Error('读取图片失败，请重试'));
      reader.readAsDataURL(file);
    });
  }
  async function prepare(file) {
    if (!INPUT_TYPES.has(file.type)) throw new Error('请选择 PNG、JPG、WebP、GIF 或 BMP 图片');
    if (!file.size || file.size > 20 * 1024 * 1024) throw new Error('原始图片需小于 20 MB');
    const data = await readFile(file);
    const image = await new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('图片无法打开，请更换图片'));
      img.src = data;
    });
    if (!image.naturalWidth || !image.naturalHeight || image.naturalWidth * image.naturalHeight > 80 * 1024 * 1024) throw new Error('图片尺寸过大，请先缩小图片');
    let result = data;
    // Keep small images sharp and retain GIF animation. Large static images are
    // re-encoded locally; no network upload or file-system path is needed.
    if (file.type !== 'image/gif' && (file.type === 'image/bmp' || file.size > 512 * 1024 || Math.max(image.naturalWidth, image.naturalHeight) > 2000)) {
      const scale = Math.min(1, 2000 / Math.max(image.naturalWidth, image.naturalHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      const context = canvas.getContext('2d');
      if (!context) throw new Error('浏览器无法处理图片，请重试');
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      result = canvas.toDataURL('image/webp', 0.85);
    }
    if (dataBytes(result) > MAX_BYTES) throw new Error('图片处理后仍超过 2 MB，请缩小后再添加');
    return { id: `img-${crypto.randomUUID()}`, name: (file.name || '粘贴的图片').slice(0, 200), data: result };
  }

  function add(key, files) {
    if (DB._inFlight) {
      showToast('正在保存，请稍候再添加图片', 'info');
      return Promise.resolve();
    }
    const s = state(key), token = s.token;
    const batch = Array.from(files);
    if (!batch.length) return Promise.resolve();
    s.pending++;
    render(key);
    const work = async () => {
      const errors = [];
      for (const file of batch) {
        if (s.token !== token) return;
        try {
          if (s.images.length >= MAX_COUNT) throw new Error('每条备注最多添加 10 张图片');
          const img = await prepare(file);
          if (s.token !== token) return;
          validate([...s.images, img]);
          s.images.push(img);
        } catch (error) { errors.push(error.message); }
      }
      if (s.token === token) {
        s.message = [...new Set(errors)].join('；');
        if (s.message) showToast(s.message, 'warning');
      }
    };
    const result = s.queue.then(work).finally(() => {
      if (s.token === token) { s.pending--; render(key); }
    });
    s.queue = result.catch(() => {});
    return result;
  }

  function init() {
    for (const key of Object.keys(configs)) {
      const el = root(key);
      const input = el.querySelector('[data-note-image-input]');
      el.querySelector('[data-add-note-image]').addEventListener('click', () => input.click());
      input.addEventListener('change', () => { add(key, input.files); input.value = ''; });
      el.addEventListener('paste', event => {
        const files = Array.from(event.clipboardData?.items || []).filter(item => item.kind === 'file' && item.type.startsWith('image/')).map(item => item.getAsFile()).filter(Boolean);
        if (!files.length) return; // Ordinary text and links retain native paste.
        event.preventDefault();
        const text = event.clipboardData.getData('text/plain');
        if (text && event.target.tagName === 'TEXTAREA') {
          const field = event.target;
          field.setRangeText(text, field.selectionStart, field.selectionEnd, 'end');
          field.dispatchEvent(new Event('input', { bubbles: true }));
        }
        add(key, files);
      });
      let depth = 0;
      const isFileDrag = event => Array.from(event.dataTransfer?.types || []).includes('Files');
      el.addEventListener('dragenter', event => { if (isFileDrag(event)) { event.preventDefault(); depth++; el.classList.add('is-dragging'); } });
      el.addEventListener('dragover', event => { if (isFileDrag(event)) { event.preventDefault(); event.dataTransfer.dropEffect = 'copy'; } });
      el.addEventListener('dragleave', event => { if (isFileDrag(event) && --depth <= 0) { depth = 0; el.classList.remove('is-dragging'); } });
      el.addEventListener('drop', event => {
        if (!isFileDrag(event)) return;
        event.preventDefault();
        depth = 0;
        el.classList.remove('is-dragging');
        add(key, event.dataTransfer.files);
      });
      render(key);
    }
    // Prevent a missed file drop from navigating away from unsaved work.
    for (const type of ['dragover', 'drop']) document.addEventListener(type, event => {
      if (Array.from(event.dataTransfer?.types || []).includes('Files')) event.preventDefault();
    });
    const dialog = document.getElementById('note-image-preview');
    document.getElementById('btn-close-note-image-preview').addEventListener('click', () => dialog.close());
    dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
    dialog.addEventListener('close', () => document.getElementById('note-image-preview-img').removeAttribute('src'));
    // Native dialog owns Escape and Tab while the existing editor stays open.
    dialog.addEventListener('keydown', event => event.stopPropagation());
  }
  return { get, set, ready, validate, add, init, preview };
})();
