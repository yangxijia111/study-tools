'use strict';
(() => {
  const api = window.studyTools;
  const $ = selector => document.querySelector(selector);
  const root = document.documentElement;
  const applyTheme = state => { root.dataset.suiteSkin = state.preferences.theme; };
  api.onState(applyTheme);
  api.getState().then(applyTheme).catch(() => {});
  if (new URLSearchParams(location.search).has('utility-overlay')) return;
  const dialog = $('#workbench-settings');
  const status = $('#settings-save-status');
  const isOverlay = new URLSearchParams(location.search).has('settings-overlay');
  if (!isOverlay) {
    const update = state => document.documentElement.style.setProperty('--workbench-ui-alpha', String((state.opacityPreview ?? state.preferences.uiOpacity) / 100));
    api.onState(update);
    api.getState().then(update).catch(() => {});
    $('#settings-toggle').addEventListener('click', () => api.showSettings(true).catch(error => {
      $('#toast').textContent = error.message; $('#toast').hidden = false;
    }));
    return;
  }
  document.documentElement.dataset.settingsOverlay = '';
  let current;
  let initialized = false;
  let busy = false;
  let previewing = false;
  let editingOpacity = null;
  let previewFrame = 0;
  let previewTail = Promise.resolve();
  const slider = $('#settings-transparency');

  function appearance(opacity) {
    document.documentElement.style.setProperty('--workbench-ui-alpha', String(opacity / 100));
    $('#settings-transparency').value = String(100 - opacity);
    $('#settings-transparency-value').value = `${100 - opacity}%`;
  }
  function render(state) {
    current = state;
    applyTheme(state);
    if (!initialized) {
      for (const item of state.modules) {
        const option = document.createElement('option');
        option.value = item.id; option.textContent = item.name;
        $('#settings-startup').append(option);
      }
      initialized = true;
    }
    if (editingOpacity === null) appearance(state.preferences.uiOpacity);
    $('#settings-theme').value = state.preferences.theme;
    $('#settings-zoom').value = String(state.preferences.zoom);
    $('#settings-text-size').value = String(state.preferences.textSize ?? 100);
    $('#settings-always-on-top').checked = state.preferences.alwaysOnTop;
    $('#settings-startup').value = state.preferences.startupPage;
    $('#settings-toggle').setAttribute('aria-expanded', String(state.settingsOpen));
    if (state.settingsOpen && !dialog.open) {
      dialog.showModal();
      document.body.classList.add('settings-open');
      $('#settings-close').focus();
      refreshBootSettings();
    } else if (!state.settingsOpen && dialog.open) {
      dialog.close();
      document.body.classList.remove('settings-open');
      document.documentElement.classList.remove('settings-preview');
    }
  }
  function failure(error) {
    status.textContent = `保存失败：${error.message}`;
    status.dataset.error = 'true';
  }
  async function save(patch) {
    if (busy) return;
    busy = true;
    status.textContent = '正在保存…'; delete status.dataset.error;
    document.querySelectorAll('.settings-own').forEach(node => { node.disabled = true; });
    try {
      const preferences = await api.saveSettings(patch);
      render({ ...current, preferences });
      status.textContent = '已保存 · 下次启动继续使用';
    } catch (error) { render(current); failure(error); }
    finally {
      busy = false;
      document.querySelectorAll('.settings-own').forEach(node => { node.disabled = false; });
    }
  }
  const close = async () => { await finishPreview(); return api.showSettings(false).catch(failure); };
  $('#settings-close').addEventListener('click', close);
  $('#settings-done').addEventListener('click', close);
  dialog.addEventListener('cancel', event => { event.preventDefault(); void close(); });
  dialog.addEventListener('click', event => {
    if (event.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) void close();
  });
  function beginPreview() {
    if (previewing || busy) return;
    previewing = true;
    editingOpacity = 100 - Number(slider.value);
    document.documentElement.classList.add('settings-preview');
    queuePreview();
  }
  function queuePreview() {
    if (previewFrame) return;
    previewFrame = requestAnimationFrame(() => {
      previewFrame = 0;
      if (!previewing) return;
      const value = editingOpacity;
      previewTail = previewTail.catch(() => {}).then(() => api.previewOpacity(value)).catch(failure);
    });
  }
  async function finishPreview() {
    if (!previewing) return;
    previewing = false;
    cancelAnimationFrame(previewFrame); previewFrame = 0;
    document.documentElement.classList.remove('settings-preview');
    const value = editingOpacity;
    await previewTail;
    await save({ uiOpacity: value });
    editingOpacity = null;
    if (current) render(current);
  }
  slider.addEventListener('pointerdown', event => {
    if (event.button !== 0) return;
    slider.setPointerCapture(event.pointerId);
    beginPreview();
  });
  slider.addEventListener('input', () => {
    const value = 100 - Number(slider.value);
    appearance(value);
    if (previewing) { editingOpacity = value; queuePreview(); }
  });
  slider.addEventListener('change', () => {
    if (!previewing && editingOpacity === null) void save({ uiOpacity: 100 - Number(slider.value) });
  });
  const rangeKeys = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'];
  slider.addEventListener('keydown', event => { if (rangeKeys.includes(event.key)) beginPreview(); });
  slider.addEventListener('keyup', event => { if (rangeKeys.includes(event.key)) void finishPreview(); });
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) slider.addEventListener(event, () => void finishPreview());
  window.addEventListener('blur', () => void finishPreview());
  $('#settings-theme').addEventListener('change', event => void save({ theme: event.target.value }));
  $('#settings-zoom').addEventListener('change', event => void save({ zoom: Number(event.target.value) }));
  $('#settings-text-size').addEventListener('change', event => void save({ textSize: Number(event.target.value) }));
  $('#settings-always-on-top').addEventListener('change', event => void save({ alwaysOnTop: event.target.checked }));
  $('#settings-startup').addEventListener('change', event => void save({ startupPage: event.target.value }));
  $('#settings-reset-appearance').addEventListener('click', () => void save({ theme: 'dark', uiOpacity: 80, zoom: 100, textSize: 100 }));
  $('#settings-data-folder').addEventListener('click', () => api.revealData().catch(failure));
  function refreshBootSettings() {
    api.bootSettings().then(settings => {
      $('#settings-boot-muted').checked = settings.muted;
      $('#boot-settings-enabled').checked = settings.enabled;
    }).catch(failure);
  }
  refreshBootSettings();
  $('#boot-settings-enabled').addEventListener('change', async event => {
    const node = event.target; node.disabled = true;
    try { await api.saveBootSettings({ enabled: node.checked }); }
    catch (error) { node.checked = !node.checked; failure(error); }
    finally { node.disabled = false; }
  });
  $('#boot-replay').addEventListener('click', () => api.replayBoot().catch(failure));
  $('#settings-boot-muted').addEventListener('change', async event => {
    const node = event.target;
    node.disabled = true;
    try { await api.saveBootSettings({ muted: node.checked }); delete status.dataset.error; status.textContent = '已保存 · 开屏声音设置'; }
    catch (error) { node.checked = !node.checked; failure(error); }
    finally { node.disabled = false; }
  });
  api.onState(render);
  api.getState().then(render).catch(failure);
})();
