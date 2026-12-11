/* Provider/model navigation and composer controls adapted for Study Tools.
 * Design reference: zai-org/ZCode, commit 3c5b227649371507ddc4eb46ac5133afe6db1cab.
 * Apache-2.0; upstream notices: vendor/ZCode.LICENSE.txt, vendor/ZCode.NOTICE.md.
 * This DOM implementation uses the workbench's existing trusted IPC boundary. */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const element = (tag, className, text) => { const item = document.createElement(tag); if (className) item.className = className; if (text !== undefined) item.textContent = text; return item; };
  const button = (text, className, click) => { const item = element('button', className, text); item.type = 'button'; item.addEventListener('click', click); return item; };
  const compact = value => value >= 1000000 ? `${+(value / 1000000).toFixed(2)}M` : value >= 1000 ? `${+(value / 1000).toFixed(1)}K` : String(value);
  const metaKey = (base, model) => base.trim().replace(/\/+$/, '').replace(/\/chat\/completions$/, '') + '\n' + model;
  class CuinModelUI {
    constructor(options) {
      Object.assign(this, options);
      this.cfg = null; this.providerId = ''; this.providerDrafts = new Map(); this.discovery = new Map(); this.selectedModels = new Set(); this.levels = [];
      this.reasoningPending = false; this.contextSequence = 0;
      for (const item of document.querySelectorAll('[data-close]')) item.addEventListener('click', () => $(item.dataset.close).close());
      $('close-settings').addEventListener('click', () => $('settings-dialog').close());
      for (const item of document.querySelectorAll('.settings-nav-item')) item.addEventListener('click', () => this.showPane(item.dataset.settingsPane));
      $('general-form').addEventListener('submit', async event => {
        event.preventDefault();
        const name = $('general-name').value.trim();
        if (!name) return this.status('general-status', '请填写助手称呼。', true);
        try { this.accept(await this.api.saveSettings({ assistantName: name })); this.status('general-status', '称呼已保存，界面即刻生效。'); }
        catch (err) { this.status('general-status', err.message, true); }
      });
      $('settings-dialog').addEventListener('close', () => {
        this.providerDrafts.clear(); $('provider-key').value = ''; $('provider-key').type = 'password';
        if (this.originalWidth) void this.api.resizePanel({ width: this.originalWidth, persist: false }).catch(() => {});
        this.originalWidth = null;
      });
      $('add-provider-dialog').addEventListener('close', () => { $('new-provider-key').value = ''; });
      $('add-provider').addEventListener('click', () => this.addProviderDialog());
      $('new-provider-type').addEventListener('change', () => {
        const preset = this.cfg.presets[$('new-provider-type').value];
        $('new-provider-name').value = $('new-provider-type').value === 'compatible' ? '' : preset.label;
        $('new-provider-url').value = preset.baseUrl; $('new-provider-key').value = '';
      });
      $('add-provider-form').addEventListener('submit', event => { event.preventDefault(); void this.createProvider(); });
      $('provider-form').addEventListener('submit', event => { event.preventDefault(); void this.saveProvider(); });
      $('reveal-provider-key').addEventListener('click', () => { $('provider-key').type = $('provider-key').type === 'password' ? 'text' : 'password'; });
      $('provider-enabled').addEventListener('click', () => void this.saveProvider(!this.currentProvider().enabled));
      $('provider-base-url').addEventListener('input', () => this.keyStatus());
      $('delete-provider').addEventListener('click', () => this.confirmRemove('provider', this.providerId, this.currentProvider().label));
      $('confirm-remove-config').addEventListener('click', () => void this.remove());
      $('test-provider').addEventListener('click', () => void this.discover(false));
      $('add-models').addEventListener('click', () => this.addModelsDialog());
      $('discover-models').addEventListener('click', () => void this.discover(true));
      $('model-search').addEventListener('input', () => this.renderDiscovery());
      $('select-all-models').addEventListener('change', () => {
        for (const id of this.filteredDiscovery()) $('select-all-models').checked ? this.selectedModels.add(id) : this.selectedModels.delete(id);
        this.renderDiscovery();
      });
      $('add-models-form').addEventListener('submit', event => { event.preventDefault(); void this.addModels(); });
      $('save-pet-options').addEventListener('click', async () => {
        try { await this.savePetPreferences(); $('manager-status').textContent = '桌宠偏好已保存。'; }
        catch (err) { $('manager-status').textContent = err.message; }
      });
      $('model-smart').addEventListener('change', () => this.updateEditor(true));
      $('edit-model-id').addEventListener('input', () => this.updateEditor(true));
      $('edit-reasoning-adapter').addEventListener('change', () => {
        const adapter = $('edit-reasoning-adapter').value;
        this.levels = this.cfg.reasoningAdapters[adapter].values.filter(level => level !== 'default');
        this.updateEditor(false);
      });
      $('add-reasoning-level').addEventListener('click', () => {
        const value = $('new-reasoning-level').value.trim();
        if (!/^[a-zA-Z][a-zA-Z0-9_-]{0,31}$/.test(value) || value === 'default' || this.levels.includes(value) || this.levels.length >= 12) return this.editorError('档位需为不重复的英文名称，最多 12 个。');
        this.levels.push(value); $('new-reasoning-level').value = ''; this.renderLevelChips();
      });
      $('reset-model-form').addEventListener('click', () => this.fillEditor(this.editingModel));
      $('model-editor-form').addEventListener('submit', event => { event.preventDefault(); void this.saveModel(); });
      $('model-picker-trigger').addEventListener('click', () => this.togglePicker());
      $('picker-provider-header').addEventListener('click', () => this.renderPicker(true));
      $('manage-models').addEventListener('click', () => { this.closePopovers(); void this.openSettings(); });
      $('thought-level').addEventListener('input', () => this.paintThought(Number($('thought-level').value)));
      $('thought-level').addEventListener('change', () => void this.saveReasoning(Number($('thought-level').value)));
      $('context-trigger').addEventListener('click', () => {
        const open = $('context-popover').hidden; this.closePopovers(); $('context-popover').hidden = !open; $('context-trigger').setAttribute('aria-expanded', String(open)); this.scheduleContext();
      });
      $('question').addEventListener('input', () => this.scheduleContext());
      document.addEventListener('pointerdown', event => {
        if (!event.target.closest('#model-picker, #model-picker-trigger, #context-popover, #context-trigger')) this.closePopovers();
      });
      document.addEventListener('keydown', event => {
        if (event.key === 'Escape' && this.hasPopover()) { this.closePopovers(); event.preventDefault(); event.stopImmediatePropagation(); }
        if (event.ctrlKey && !event.altKey && event.key.toLowerCase() === 't' && !document.querySelector('dialog[open]') && !$('chat').hidden) {
          event.preventDefault(); if (this.reasoningPending || !this.cfg) return;
          const levels = this.cfg.connection.capabilities.values;
          void this.saveReasoning((levels.indexOf(this.cfg.connection.reasoning) + 1) % levels.length);
        }
      });
    }
    async savePetPreferences() {
      const result = await this.api.saveSettings({ petVisible: $('pet-visible').checked, petBubblesEnabled: $('pet-bubbles-enabled').checked,
        petSelfTalk: { enabled: $('pet-self-talk-enabled').checked, mode: $('pet-talk-mode').value, length: $('pet-talk-length').value, screenshot: $('pet-talk-screenshot').checked, minSeconds: Number($('pet-talk-min').value), maxSeconds: Number($('pet-talk-max').value),
          durationSeconds: Number($('pet-talk-duration').value), texts: $('pet-talk-texts').value.split(/\r?\n/).map(text => text.trim()).filter(Boolean) } });
      this.accept(result);
      return result;
    }
    accept(cfg) { this.cfg = cfg; this.onSettings(cfg); }
    showPane(name) {
      this.activePane = name;
      for (const pane of document.querySelectorAll('.settings-pane')) pane.hidden = pane.dataset.settingsPane !== name;
      for (const item of document.querySelectorAll('.settings-nav-item')) item.setAttribute('aria-current', String(item.dataset.settingsPane === name));
    }
    status(id, text, error = false) { $(id).textContent = text; $(id).classList.toggle('error', error); }
    currentProvider() { return this.cfg.providers.find(item => item.id === this.providerId); }
    async openSettings() {
      if (this.getState().busy) return;
      this.closePopovers(); this.accept(await this.api.getSettings()); this.providerDrafts.clear();
      this.providerId = this.cfg.connection.providerId || this.cfg.providers[0]?.id || '';
      if (!$('settings-dialog').open) { this.originalWidth = innerWidth; await this.api.resizePanel({ width: 960, persist: false }); }
      $('pet-visible').checked = this.cfg.petVisible; $('pet-bubbles-enabled').checked = this.cfg.petBubblesEnabled;
      const talk = this.cfg.petSelfTalk;
      $('pet-talk-mode').value = talk.mode; $('pet-talk-screenshot').checked = talk.screenshot;
      $('pet-talk-length').value = talk.length;
      $('pet-self-talk-enabled').checked = talk.enabled;
      $('pet-talk-min').value = talk.minSeconds; $('pet-talk-max').value = talk.maxSeconds;
      $('pet-talk-duration').value = talk.durationSeconds;
      $('pet-talk-texts').value = talk.texts.join('\n');
      $('general-name').value = this.cfg.assistantName;
      this.showPane(this.activePane || 'models');
      this.renderManager(); $('settings-dialog').showModal();
    }
    renderSelection(cfg) {
      this.cfg = cfg;
      const current = cfg.connection;
      $('model-label').textContent = current.providerId ? current.model : '未选择模型';
      $('provider-label').textContent = current.providerLabel || '添加供应商';
      $('model-label').title = current.providerLabel + ' · ' + current.model;
      $('composer-model-name').textContent = current.providerEnabled && current.enabled ? current.label || current.model : '选择模型';
      $('model-picker-trigger').title = current.providerId ? `${current.providerLabel} / ${current.model}` : '添加供应商和模型';
      this.renderPicker(false); this.setBusy(); this.scheduleContext();
    }
    setBusy() {
      const state = this.getState();
      $('thought-level').disabled = !this.cfg || this.reasoningPending || this.cfg.connection.capabilities.values.length < 2 || !this.cfg.connection.enabled || !this.cfg.connection.providerEnabled;
      $('manage-models').disabled = state.busy || state.preparing;
      for (const item of document.querySelectorAll('#picker-model-list button, #picker-provider-list button')) item.disabled = state.busy || state.preparing;
      $('model-picker-trigger').disabled = state.preparing;
    }
    providerForm() {
      const current = this.currentProvider();
      return { ...current, label: $('provider-name').value.trim(), baseUrl: $('provider-base-url').value.trim(),
        apiFormat: $('provider-api-format').value, requiresKey: $('provider-key-required').checked,
        includeUsage: $('provider-include-usage').checked, apiKey: $('provider-key').value.trim() };
    }
    keyStatus() {
      const provider = this.currentProvider();
      const same = metaKey($('provider-base-url').value, '') === metaKey(provider.baseUrl, '');
      $('provider-key-status').textContent = provider.configured && same ? '已配置 · 留空保留' : '为当前地址填写密钥';
    }
    renderManager() {
      $('registry-summary').textContent = `${this.cfg.providers.length} 个供应商 · ${this.cfg.connections.length} 个模型`;
      const nav = $('provider-navigation'); nav.replaceChildren(element('h3', null, '供应商'));
      for (const provider of this.cfg.providers) {
        const item = button('', 'provider-navigation-item', () => {
          if (this.currentProvider()) this.providerDrafts.set(this.providerId, this.providerForm());
          this.providerId = provider.id; this.renderManager();
        });
        item.dataset.providerId = provider.id; item.classList.toggle('selected', provider.id === this.providerId);
        const dot = element('i', `provider-status-dot ${provider.enabled ? provider.configured ? 'ready' : 'unconfigured' : ''}`);
        item.append(element('span', 'provider-symbol', '◇'), element('span', 'provider-nav-name', provider.label), dot); nav.append(item);
      }
      const current = this.currentProvider();
      $('provider-empty').hidden = Boolean(current); $('provider-form').hidden = !current;
      if (!current) return;
      const value = this.providerDrafts.get(current.id) || current;
      $('provider-title-name').textContent = '◇  ' + current.label;
      $('provider-enabled').setAttribute('aria-checked', String(current.enabled));
      $('provider-enabled').title = current.enabled ? '禁用供应商' : '启用供应商';
      $('provider-name').value = value.label; $('provider-base-url').value = value.baseUrl;
      $('provider-api-format').value = value.apiFormat; $('provider-key-required').checked = value.requiresKey;
      $('provider-include-usage').checked = value.includeUsage; $('provider-key').value = value.apiKey || ''; $('provider-key').type = 'password';
      this.keyStatus(); this.renderModels(); this.status('provider-status', '');
    }
    async saveProvider(enabled) {
      const value = this.providerForm(); if (typeof enabled === 'boolean') value.enabled = enabled;
      try {
        const cfg = await this.api.saveProvider(value); this.providerDrafts.delete(value.id); this.accept(cfg); this.renderManager(); this.status('provider-status', '供应商配置已保存。');
      } catch (err) { this.status('provider-status', err.message, true); }
    }
    addProviderDialog() {
      $('add-provider-form').reset(); $('add-provider-error').hidden = true; $('add-provider-dialog').showModal();
    }
    async createProvider() {
      const provider = { id: crypto.randomUUID(), type: $('new-provider-type').value,
        label: $('new-provider-name').value.trim(), baseUrl: $('new-provider-url').value.trim(),
        apiKey: $('new-provider-key').value.trim(), requiresKey: $('new-provider-key-required').checked, includeUsage: true, enabled: true };
      try { const cfg = await this.api.saveProvider(provider); this.providerId = provider.id; this.accept(cfg); $('add-provider-dialog').close(); this.renderManager(); }
      catch (err) { $('add-provider-error').textContent = err.message; $('add-provider-error').hidden = false; }
    }
    renderModels() {
      const container = $('provider-models'); container.replaceChildren();
      const models = this.currentProvider().models;
      if (!models.length) container.append(element('p', 'empty-models', '还没有模型，点击“添加模型”选择一个或多个。'));
      for (const model of models) {
        const row = element('div', 'provider-model-row'); row.dataset.modelId = model.id;
        const name = element('div', 'provider-model-name', model.label || model.model); name.title = model.model;
        const limit = model.contextWindow || model.capabilities.contextWindow;
        if (limit) name.append(element('span', 'model-badge', compact(limit)));
        if (model.vision) name.append(element('span', 'model-badge', '视觉'));
        const state = element('i', 'model-test-state'); state.title = '未测试';
        const test = button('', 'subtle-button test-model', () => this.testModelRow(model, test, state));
        test.title = '测试模型'; test.setAttribute('aria-label', '测试 ' + model.model);
        test.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M9.5 2.5 6 6m0 0L4.7 4.7a2.1 2.1 0 0 0-3 3L3 9 1.8 10.2a1.9 1.9 0 0 0 2.7 2.7L5.6 11.8l1.3 1.3a2.1 2.1 0 0 0 3-3L8.6 9l3.5-3.5m-2.6-3 2.6 2.6m0 0 1.3-1.3a1.9 1.9 0 0 0-2.6-2.7L9.5 2.5Z" fill="none" class="stroke"/></svg>';
        const edit = button('✎', 'subtle-button edit-model', () => this.openEditor(model)); edit.title = '编辑模型配置'; edit.setAttribute('aria-label', '编辑 ' + model.model);
        const remove = button('⌫', 'subtle-button delete-model', () => this.confirmRemove('model', model.id, model.model)); remove.title = '删除模型';
        const toggle = button('', 'switch model-enabled', async () => {
          try { this.accept(await this.api.saveModel({ ...model, enabled: !model.enabled })); this.renderModels(); this.renderManager(); }
          catch (err) { this.status('provider-status', err.message, true); }
        }); toggle.setAttribute('role', 'switch'); toggle.setAttribute('aria-checked', String(model.enabled)); toggle.setAttribute('aria-label', '启用 ' + model.model);
        row.append(state, name, test, edit, remove, toggle); container.append(row);
      }
    }
    async testModelRow(model, testButton, state) {
      if (testButton.disabled) return;
      testButton.disabled = true; state.className = 'model-test-state loading'; state.title = '正在测试连接…';
      try {
        await this.api.testModel({ id: model.id });
        state.className = 'model-test-state ok'; state.title = '连接正常';
      } catch (err) {
        state.className = 'model-test-state fail'; state.title = err.message;
      } finally { testButton.disabled = false; }
    }
    providerSaved() {
      const form = this.providerForm(), saved = this.currentProvider();
      return ['label', 'baseUrl', 'requiresKey', 'includeUsage'].every(key => form[key] === saved[key]) && !form.apiKey;
    }
    addModelsDialog() {
      if (!this.providerSaved()) return this.status('provider-status', '请先保存供应商配置，再添加模型。', true);
      this.selectedModels.clear(); $('model-search').value = ''; $('manual-model-id').value = '';
      $('add-models-provider').textContent = this.currentProvider().label + ' · 可勾选一个或多个模型，也可手动添加。';
      this.status('add-models-status', ''); this.renderDiscovery(); $('add-models-dialog').showModal();
    }
    filteredDiscovery() {
      const saved = new Set(this.currentProvider().models.map(model => model.model));
      const search = $('model-search').value.trim().toLowerCase();
      return (this.discovery.get(this.providerId)?.models || []).filter(model => !saved.has(model) && model.toLowerCase().includes(search));
    }
    renderDiscovery() {
      const container = $('discovered-models'); container.replaceChildren(); const ids = this.filteredDiscovery();
      for (const id of ids) {
        const label = element('label', 'discovered-model'); const input = element('input'); input.type = 'checkbox'; input.value = id; input.checked = this.selectedModels.has(id);
        input.addEventListener('change', () => { input.checked ? this.selectedModels.add(id) : this.selectedModels.delete(id); this.renderDiscovery(); });
        label.append(input, element('span', null, id)); container.append(label);
      }
      if (!ids.length) container.append(element('p', 'field-note', '可点击“获取模型”读取列表，或直接填写模型 ID。'));
      $('select-all-models').checked = ids.length > 0 && ids.every(id => this.selectedModels.has(id));
      $('selected-model-count').textContent = `已选 ${this.selectedModels.size} 个`;
    }
    async discover(inDialog) {
      const output = inDialog ? 'add-models-status' : 'provider-status';
      const provider = inDialog ? this.currentProvider() : this.providerForm();
      this.status(output, '正在读取模型列表与能力…');
      const id = this.providerId; $('discover-models').disabled = true; $('test-provider').disabled = true;
      try {
        const result = await this.api.probeConnection(provider);
        this.discovery.set(id, { ...result, baseUrl: provider.baseUrl });
        if (this.providerId === id) {
          this.status(output, `连接成功，获取 ${result.models.length} 个模型。`);
          if (inDialog) this.renderDiscovery();
        }
      } catch (err) { this.status(output, err.message + ' 仍可手动输入模型 ID。', true); }
      finally { $('discover-models').disabled = false; $('test-provider').disabled = false; }
    }
    async addModels() {
      const ids = [...this.selectedModels]; const manual = $('manual-model-id').value.trim(); if (manual && !ids.includes(manual)) ids.push(manual);
      if (!ids.length) return this.status('add-models-status', '请选择模型或填写模型 ID。', true);
      const provider = this.currentProvider(), metadata = this.discovery.get(provider.id)?.metadata || [];
      const models = ids.map(model => {
        const info = metadata.find(item => item.model === model && metaKey(item.baseUrl, model) === metaKey(provider.baseUrl, model));
        const capability = window.CuinModelCapabilities.resolve({ model, baseUrl: provider.baseUrl, type: provider.type, capabilityMode: 'auto', modelMetadata: info });
        return { model, modelMetadata: info, capabilityMode: 'auto', vision: capability.vision === true };
      });
      try { this.accept(await this.api.addModels({ providerId: provider.id, models })); $('add-models-dialog').close(); this.renderManager(); }
      catch (err) { this.status('add-models-status', err.message, true); }
    }
    confirmRemove(kind, id, label) {
      this.removal = { kind, id, confirmed: true };
      const count = kind === 'provider' ? this.currentProvider().models.length : 0;
      $('remove-config-description').textContent = `删除“${label}”${count ? `及其 ${count} 个模型` : ''}？聊天历史仍会保留。`;
      $('remove-config-dialog').showModal();
    }
    async remove() {
      try { this.accept(await this.api.removeConfiguration(this.removal)); if (!this.currentProvider()) this.providerId = this.cfg.providers[0]?.id || ''; $('remove-config-dialog').close(); this.renderManager(); }
      catch (err) { $('remove-config-description').textContent = err.message; }
    }
    openEditor(model) {
      this.editingModel = model; this.fillEditor(model); $('model-editor-dialog').showModal();
    }
    fillEditor(model) {
      $('edit-model-id').value = model.model; $('edit-model-label').value = model.label; $('edit-context-window').value = model.contextWindow || '';
      $('edit-max-output').value = model.maxTokens || ''; $('edit-timeout').value = model.timeoutSeconds; $('edit-vision').checked = model.vision;
      $('model-smart').checked = model.capabilityMode !== 'manual';
      $('edit-reasoning-adapter').replaceChildren(); for (const [id, spec] of Object.entries(this.cfg.reasoningAdapters)) $('edit-reasoning-adapter').add(new Option(spec.label, id));
      $('edit-reasoning-adapter').value = model.reasoningAdapter;
      this.levels = (model.manualReasoningLevels || model.capabilities.values.filter(level => level !== 'default')).slice();
      $('edit-reasoning-map').value = model.reasoningMap ? JSON.stringify(model.reasoningMap, null, 2) : '';
      this.editorError(''); this.updateEditor(false);
    }
    editorError(text) { $('model-editor-error').textContent = text; $('model-editor-error').hidden = !text; }
    editorValue() {
      const current = this.editingModel;
      return { ...current, model: $('edit-model-id').value.trim(), label: $('edit-model-label').value.trim(),
        contextWindow: Number($('edit-context-window').value || 0), maxTokens: Number($('edit-max-output').value || 0),
        timeoutSeconds: Number($('edit-timeout').value || 300), vision: $('edit-vision').checked,
        capabilityMode: $('model-smart').checked ? 'auto' : 'manual', reasoningAdapter: $('edit-reasoning-adapter').value,
        manualReasoningLevels: this.levels.slice(), reasoningMap: undefined };
    }
    updateEditor(resetLevels) {
      const smart = $('model-smart').checked;
      const value = this.editorValue();
      const capability = window.CuinModelCapabilities.resolve(value);
      if (smart) { $('edit-reasoning-adapter').value = capability.adapter; this.levels = capability.values.filter(level => level !== 'default'); }
      else if (resetLevels && !this.levels.length) this.levels = this.cfg.reasoningAdapters[value.reasoningAdapter].values.filter(level => level !== 'default');
      $('edit-reasoning-adapter').disabled = smart; $('add-level-control').hidden = smart;
      $('edit-reasoning-map').readOnly = smart || value.reasoningAdapter !== 'mapping';
      $('edit-reasoning-map').placeholder = value.reasoningAdapter === 'mapping' ? '{"low":{"reasoning_effort":"low"},"high":{"reasoning_effort":"high"}}' : '使用所选参数格式的内置映射';
      $('edit-context-window').placeholder = capability.contextWindow ? String(capability.contextWindow) : '未知，填写模型文档给出的上下文容量';
      const source = { metadata: '已按当前接口的模型能力识别。', builtin: '已按已知模型规则识别。', unknown: '未识别的模型保留默认；可关闭智能配置设置档位。', manual: '使用本模型独立保存的手动配置。' };
      $('model-capability-source').textContent = source[capability.source]; this.renderLevelChips();
    }
    renderLevelChips() {
      const container = $('reasoning-level-chips'); container.replaceChildren(); const smart = $('model-smart').checked;
      for (const [index, level] of this.levels.entries()) {
        const chip = element('span', 'reasoning-level-chip'); chip.append(element('span', null, level));
        if (!smart) chip.append(button('×', 'remove-level', () => { this.levels.splice(index, 1); this.renderLevelChips(); })); container.append(chip);
      }
      if (!this.levels.length) container.append(element('span', 'field-note', '跟随模型默认，不额外传入推理参数。'));
    }
    async saveModel() {
      try {
        const value = this.editorValue();
        if (value.capabilityMode === 'manual' && value.reasoningAdapter === 'mapping') value.reasoningMap = JSON.parse($('edit-reasoning-map').value || '{}');
        const capability = window.CuinModelCapabilities.resolve(value);
        if (!capability.values.includes(value.reasoning)) value.reasoning = 'default';
        this.accept(await this.api.saveModel(value)); $('model-editor-dialog').close(); this.renderModels();
      } catch (err) { this.editorError(err instanceof SyntaxError ? '推理参数映射必须是有效的 JSON。' : err.message); }
    }
    hasPopover() { return !$('model-picker').hidden || !$('context-popover').hidden; }
    closePopovers() { $('model-picker').hidden = true; $('context-popover').hidden = true; $('model-picker-trigger').setAttribute('aria-expanded', 'false'); $('context-trigger').setAttribute('aria-expanded', 'false'); }
    togglePicker() { const open = $('model-picker').hidden; this.closePopovers(); if (open) { this.renderPicker(false); $('model-picker').hidden = false; $('model-picker-trigger').setAttribute('aria-expanded', 'true'); } }
    renderPicker(providers) {
      if (!this.cfg) return;
      const cfg = this.cfg, current = cfg.connection;
      let provider = cfg.providers.find(item => item.id === this.pickerProviderId && item.enabled) || cfg.providers.find(item => item.id === current.providerId && item.enabled) || cfg.providers.find(item => item.enabled);
      this.pickerProviderId = provider?.id;
      $('picker-provider-name').textContent = provider?.label || '选择供应商';
      $('picker-provider-list').hidden = !providers; $('picker-model-list').hidden = providers;
      const providerList = $('picker-provider-list'); providerList.replaceChildren();
      for (const item of cfg.providers.filter(value => value.enabled)) {
        providerList.append(button(`${item.label}  ›`, 'picker-provider-option', () => { this.pickerProviderId = item.id; this.renderPicker(false); }));
      }
      const list = $('picker-model-list'); list.replaceChildren(element('p', 'picker-section-label', '模型'));
      for (const model of provider?.models.filter(item => item.enabled) || []) {
        const option = button('', 'picker-model-option', async () => {
          if (this.getState().busy) return;
          try { this.accept(await this.api.saveSettings({ activeConnectionId: model.id })); this.renderPicker(false); this.scheduleContext(); }
          catch (err) { this.notify(err.message, true); }
        });
        option.dataset.modelId = model.id; option.append(element('span', null, model.label || model.model));
        if (model.vision) option.append(element('small', 'model-badge', '视觉'));
        if (model.id === cfg.activeConnectionId) option.append(element('b', 'selected-check', '✓')); list.append(option);
      }
      if (!provider?.models.some(item => item.enabled)) list.append(element('p', 'field-note', '暂无启用的模型，请在设置中添加或启用。'));
      const levels = current.capabilities.values; $('thought-level').max = levels.length - 1;
      this.paintThought(Math.max(0, levels.indexOf(current.reasoning))); this.setBusy();
    }
    paintThought(index) {
      if (!this.cfg) return; const levels = this.cfg.connection.capabilities.values;
      const bounded = Math.max(0, Math.min(levels.length - 1, index)); const ratio = levels.length > 1 ? bounded / (levels.length - 1) : 0;
      $('thought-level').value = bounded; $('thought-level-label').textContent = this.cfg.reasoningLabels[levels[bounded]] || levels[bounded];
      $('thought-level').setAttribute('aria-valuetext', $('thought-level-label').textContent);
      const track = document.querySelector('.thought-track'); track.style.setProperty('--thought-ratio', ratio); track.dataset.max = String(ratio === 1 && levels.length > 1);
      const stops = document.querySelector('.thought-stops'); stops.replaceChildren();
      for (let at = 0; at < levels.length; at++) { const dot = element('i'); dot.style.left = `${levels.length > 1 ? at / (levels.length - 1) * 100 : 0}%`; dot.classList.toggle('filled', at <= bounded); stops.append(dot); }
    }
    async saveReasoning(index) {
      if (!this.cfg || this.reasoningPending) return;
      const value = this.cfg.connection.capabilities.values[index]; if (!value || value === this.cfg.connection.reasoning) return;
      this.reasoningPending = true; this.onPending(true); this.setBusy();
      try { this.accept(await this.api.saveSettings({ reasoning: value })); $('thought-status').textContent = this.getState().busy ? '已保存，下次发送生效' : '已保存'; }
      catch (err) { $('thought-status').textContent = err.message; this.paintThought(this.cfg.connection.capabilities.values.indexOf(this.cfg.connection.reasoning)); }
      finally { this.reasoningPending = false; this.onPending(false); this.setBusy(); }
    }
    scheduleContext() {
      clearTimeout(this.contextTimer); const sequence = ++this.contextSequence;
      this.contextTimer = setTimeout(async () => {
        if (!this.cfg) return;
        try {
          const context = await this.api.getContext(this.getDraft()); if (sequence !== this.contextSequence) return;
          const ratio = context.percent === null ? 0 : context.percent / 100;
          const trigger = $('context-trigger'); trigger.style.setProperty('--context-ratio', ratio); trigger.dataset.unknown = String(context.percent === null);
          trigger.dataset.tone = ratio >= .95 ? 'danger' : ratio >= .8 ? 'warning' : 'normal';
          const summary = context.contextWindow ? `约 ${compact(context.usedTokens)} / ${compact(context.contextWindow)} Token · ${Math.round(context.percent)}%` : `约 ${compact(context.usedTokens)} Token · 未设置上下文容量`;
          trigger.title = '本次输入估算：' + summary; trigger.setAttribute('aria-label', '上下文用量，' + summary);
          $('context-summary').textContent = summary; document.querySelector('.context-capacity i').style.width = `${Math.min(100, context.percent || 0)}%`;
          const details = $('context-details'); details.replaceChildren();
          const rows = [['估算输入', context.usedTokens.toLocaleString() + ' Token'], ['本次历史', context.historyMessages + ' 条'], ['较旧消息裁剪', context.removedMessages + ' 条']];
          if (context.lastUsage) rows.push(['上次 API 输入', context.lastUsage.inputTokens.toLocaleString() + ' Token'], ['上次 API 输出', context.lastUsage.outputTokens.toLocaleString() + ' Token']);
          if (context.overLimit) rows.push(['当前状态', '当前问题已超过窗口，请缩短内容或调整配置']);
          for (const [name, value] of rows) details.append(element('dt', null, name), element('dd', null, value));
        } catch (err) { $('context-summary').textContent = err.message; }
      }, 180);
    }
  }
  window.CuinModelUI = CuinModelUI;
})();
