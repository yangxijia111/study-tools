// User images stay in the workbench's Chromium profile, never in the source assets.
const databaseName = 'studyTools.wallpaper.images.v1';
export const imageChangeKey = 'studyTools.wallpaper.images.changed';
let database;
function openDatabase() {
  if (!database) database = new Promise((resolve, reject) => {
    const request = indexedDB.open(databaseName, 1);
    request.onupgradeneeded = () => request.result.createObjectStore('images', { keyPath: 'id' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('图片数据库被占用'));
  });
  return database;
}
async function transaction(mode, operation) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('images', mode);
    const request = operation(tx.objectStore('images'));
    tx.oncomplete = () => resolve(request.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('图片保存已取消'));
  });
}
export const listImages = () => transaction('readonly', store => store.getAll());
function notify() { localStorage.setItem(imageChangeKey, crypto.randomUUID()); }

export function installImageUpload({ refresh, select }) {
  const upload = document.getElementById('wallpaper-upload');
  const input = document.getElementById('wallpaper-file');
  const status = document.getElementById('wallpaper-upload-status');
  const dialog = document.getElementById('wallpaper-crop');
  const canvas = document.getElementById('wallpaper-crop-preview');
  const zoom = document.getElementById('wallpaper-crop-zoom');
  const zoomValue = document.getElementById('wallpaper-crop-zoom-value');
  const error = document.getElementById('wallpaper-crop-error');
  const saveButton = document.getElementById('wallpaper-crop-save');
  let editing, drag;

  function message(text, isError = false) { status.textContent = text; status.classList.toggle('error', isError); }
  function region() {
    const image = editing.image;
    const width = Math.min(image.naturalWidth, image.naturalHeight * 16 / 9) / Number(zoom.value);
    const height = width * 9 / 16;
    editing.x = Math.max(width / 2, Math.min(image.naturalWidth - width / 2, editing.x));
    editing.y = Math.max(height / 2, Math.min(image.naturalHeight - height / 2, editing.y));
    return [editing.x - width / 2, editing.y - height / 2, width, height];
  }
  function paint() {
    if (!editing) return;
    const [x, y, width, height] = region();
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#111827'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(editing.image, x, y, width, height, 0, 0, canvas.width, canvas.height);
    zoomValue.value = `${Math.round(Number(zoom.value) * 100)}%`;
  }
  async function storeImage() {
    const [x, y, width, height] = region();
    const output = document.createElement('canvas');
    // Do not upscale smaller originals. JPEG uses a solid base for transparent images.
    output.width = Math.max(1, Math.round(Math.min(1920, width)));
    output.height = Math.max(1, Math.round(output.width * 9 / 16));
    const ctx = output.getContext('2d');
    ctx.fillStyle = '#111827'; ctx.fillRect(0, 0, output.width, output.height);
    ctx.drawImage(editing.image, x, y, width, height, 0, 0, output.width, output.height);
    const item = { id: editing.id || `custom-${crypto.randomUUID()}`, name: editing.name,
      source: editing.source, image: output.toDataURL('image/jpeg', .9), created: editing.created || Date.now(),
      crop: { x: editing.x / editing.image.naturalWidth, y: editing.y / editing.image.naturalHeight, zoom: Number(zoom.value) } };
    await transaction('readwrite', store => store.put(item));
    notify(); await refresh(); select(item.id);
    message(`已保存并使用「${item.name}」`);
  }
  function closeCrop() {
    if (dialog.open) dialog.close();
    if (editing?.url) URL.revokeObjectURL(editing.url);
    editing = null; input.value = ''; error.textContent = '';
  }
  async function edit(source, name, existing = null, forceCrop = false) {
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(source.type)) throw new Error('请选择 JPG、PNG 或 WebP 图片');
    if (source.size > 20 * 1024 * 1024) throw new Error('图片不能超过 20 MB');
    const url = URL.createObjectURL(source);
    const image = new Image(); image.src = url;
    try { await image.decode(); } catch { URL.revokeObjectURL(url); throw new Error('图片无法读取，请选择有效的图片文件'); }
    if (!image.naturalWidth || !image.naturalHeight || image.naturalWidth * image.naturalHeight > 40000000) {
      URL.revokeObjectURL(url); throw new Error('图片尺寸过大，请选择不超过 4000 万像素的图片');
    }
    editing = { source, name, image, url, id: existing?.id, created: existing?.created,
      x: image.naturalWidth * (existing?.crop?.x ?? .5), y: image.naturalHeight * (existing?.crop?.y ?? .5) };
    zoom.value = String(existing?.crop?.zoom ?? 1); error.textContent = '';
    if (forceCrop || Math.abs(image.naturalWidth / image.naturalHeight - 16 / 9) > .002) {
      paint(); dialog.showModal(); canvas.focus();
    } else {
      try { await storeImage(); } finally { closeCrop(); }
    }
  }
  upload.addEventListener('click', () => input.click());
  input.addEventListener('change', async () => {
    const file = input.files[0]; if (!file) return;
    message('');
    try { await edit(file, file.name.replace(/\.[^.]+$/, '').slice(0, 60) || '自定义图片'); }
    catch (exception) { message(`上传失败：${exception.message}`, true); input.value = ''; }
  });
  zoom.addEventListener('input', paint);
  canvas.addEventListener('pointerdown', event => {
    if (event.button !== 0 || !editing) return;
    drag = { x: event.clientX, y: event.clientY }; canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener('pointermove', event => {
    if (!drag || !editing) return;
    const bounds = canvas.getBoundingClientRect(), [, , width, height] = region();
    editing.x -= (event.clientX - drag.x) * width / bounds.width;
    editing.y -= (event.clientY - drag.y) * height / bounds.height;
    drag = { x: event.clientX, y: event.clientY }; paint();
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) canvas.addEventListener(type, () => { drag = null; });
  canvas.addEventListener('keydown', event => {
    if (!editing || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
    event.preventDefault(); const [, , width, height] = region(), step = event.shiftKey ? .05 : .01;
    if (event.key === 'ArrowLeft') editing.x -= width * step;
    if (event.key === 'ArrowRight') editing.x += width * step;
    if (event.key === 'ArrowUp') editing.y -= height * step;
    if (event.key === 'ArrowDown') editing.y += height * step;
    paint();
  });
  saveButton.addEventListener('click', async () => {
    saveButton.disabled = true; error.textContent = '';
    try { await storeImage(); closeCrop(); }
    catch (exception) { error.textContent = `保存失败：${exception.message}`; }
    finally { saveButton.disabled = false; }
  });
  for (const id of ['wallpaper-crop-close', 'wallpaper-crop-cancel']) document.getElementById(id).addEventListener('click', closeCrop);
  dialog.addEventListener('cancel', event => { event.preventDefault(); closeCrop(); });
  window.studyTools.onState(state => { if (!state.settingsOpen && dialog.open) closeCrop(); });
  return {
    async recrop(item) { try { message(''); await edit(item.source, item.name, item, true); } catch (exception) { message(`无法裁剪：${exception.message}`, true); } },
    async remove(item) {
      try { await transaction('readwrite', store => store.delete(item.id)); notify(); await refresh(); message(`已删除「${item.name}」`); }
      catch (exception) { message(`删除失败：${exception.message}`, true); }
    },
    reportError(exception) { message(`读取自定义背景失败：${exception.message}`, true); },
  };
}
