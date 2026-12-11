'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { isInside } = require('./paths.cjs');
const { redact, complete, listModels, systemPrompt } = require('./assistant-provider.cjs');
const { PRESETS, REASONING, REASONING_LABELS, normalizeConnection } = require('./assistant-models.cjs');
const { createAssistantStore } = require('./assistant-store.cjs');
const { resolve: modelCapabilities } = require('./ui/model-capabilities.js');
const registry = require('./assistant-registry.cjs');
const { prepareContext, cleanUsage } = require('./assistant-context.cjs');
const { normalizeSelfTalk } = require('./pet-self-talk.cjs');
const petModelTalk = require('./pet-model-talk.cjs');
const { PET_SCALES, normalizePetScale } = require('./pet-size.cjs');

function createAssistant({ dataDir, safeStorage, nativeImage, emit, capture, fetchImpl }) {
  const directory = path.join(dataDir, 'assistant');
  if (!isInside(dataDir, directory) || (fs.existsSync(directory) && fs.lstatSync(directory).isSymbolicLink())) {
    throw new Error('助手数据目录不安全。');
  }
  fs.mkdirSync(directory, { recursive: true });
  const settingsFile = path.join(directory, 'settings.json');
  const historyFile = path.join(directory, 'history.json');
  for (const file of [settingsFile, historyFile]) {
    if (fs.existsSync(file) && fs.lstatSync(file).isSymbolicLink()) throw new Error('助手配置不能使用链接。');
  }
  let settings = { petVisible: true, assistantName: 'cuin', memoryEnabled: true, panelWidth: 420 };
  let storageError = '';
  try { if (fs.existsSync(settingsFile)) settings = { ...settings, ...JSON.parse(fs.readFileSync(settingsFile, 'utf8')) }; }
  catch { storageError = '助手设置读取失败，请重新保存设置。'; }
  const store = createAssistantStore(directory);
  if (typeof settings.assistantName !== 'string' || !settings.assistantName.trim() || settings.assistantName.length > 24 || settings.assistantName === 'Agnes') settings.assistantName = 'cuin';
  if (!Number.isInteger(settings.panelWidth) || settings.panelWidth < 360 || settings.panelWidth > 960) settings.panelWidth = 420;
  settings.petScale = normalizePetScale(settings.petScale);
  Object.assign(settings, registry.migrateRegistry(settings));
  if (!settings.connections.some(item => item.id === settings.activeConnectionId)) settings.activeConnectionId = settings.connections[0]?.id || '';
  settings.schemaVersion = 3;
  delete settings.model;
  delete settings.encryptedKey;
  const attachments = new Map();
  let pending;
  let petPending, lastPetAttempt = -Infinity, petRecent = [], closed = false;
  function cancelPetTalk() { petPending?.controller.abort('suppressed'); }
  function atomic(file, value, raw = false) {
    const temporary = `${file}.next`;
    for (const target of [file, temporary]) {
      if (fs.existsSync(target) && fs.lstatSync(target).isSymbolicLink()) throw new Error('助手数据不能写入链接。');
    }
    fs.writeFileSync(temporary, raw ? value : JSON.stringify(value, null, 2), { mode: 0o600 });
    fs.renameSync(temporary, file);
  }
  const activeConnection = () => registry.flatConnection(settings, settings.connections.find(item => item.id === settings.activeConnectionId)) || registry.emptyConnection();
  const readKey = (connection = activeConnection()) => {
    if (!connection.encryptedKey || connection.keyBaseUrl !== connection.baseUrl) return '';
    try { return safeStorage.decryptString(Buffer.from(connection.encryptedKey, 'base64')); }
    catch { throw new Error('此 API Key 无法在当前 Windows 账户解密，请重新输入。'); }
  };
  function getSettings() {
    const connection = activeConnection();
    let configured = !connection.requiresKey;
    let error = storageError;
    try { configured = Boolean(readKey()) || !connection.requiresKey; } catch (err) { error = err.message; }
    const publicConnection = (item) => {
      const flat = registry.flatConnection(settings, item) || registry.emptyConnection();
      return { ...normalizeConnection(flat), providerId: flat.providerId, providerLabel: flat.providerLabel,
        enabled: flat.enabled, providerEnabled: flat.providerEnabled, capabilities: modelCapabilities(flat),
        configured: !flat.requiresKey || Boolean(flat.encryptedKey && flat.keyBaseUrl === flat.baseUrl) };
    };
    const selected = publicConnection(settings.connections.find(item => item.id === settings.activeConnectionId));
    if (!connection.enabled || !connection.providerEnabled) { configured = false; error ||= '请选择已启用的供应商和模型。'; }
    const providers = settings.providers.map(item => ({ ...registry.normalizeProvider(item), configured: !item.requiresKey || Boolean(item.encryptedKey && item.keyBaseUrl === item.baseUrl), models: settings.connections.filter(model => model.providerId === item.id).map(publicConnection) }));
    return { model: connection.model, configured, petVisible: settings.petVisible !== false, petBubblesEnabled: settings.petBubblesEnabled !== false,
      petSelfTalk: normalizeSelfTalk(settings.petSelfTalk), petScale: settings.petScale,
      activeConnectionId: settings.activeConnectionId, connection: selected, connections: settings.connections.map(publicConnection), providers,
      presets: PRESETS, reasoningAdapters: REASONING, reasoningLabels: REASONING_LABELS,
      assistantName: settings.assistantName || 'cuin', memoryEnabled: settings.memoryEnabled !== false,
      panelWidth: settings.panelWidth,
      models: PRESETS[connection.type].models, error, busy: Boolean(pending) };
  }
  function validateKey(value) {
    if (typeof value !== 'string' || value.trim().length > 4096 || /[^\x21-\x7e]/.test(value.trim())) throw new Error('API Key 格式无效，请填写当前服务商提供的密钥。');
    return value.trim();
  }
  function prepareProvider(value, previousProviders = settings.providers) {
    const normalized = registry.normalizeProvider(value);
    const previous = previousProviders.find((item) => item.id === normalized.id);
    let encryptedKey = previous?.baseUrl === normalized.baseUrl ? previous.encryptedKey || '' : '';
    let keyBaseUrl = previous?.baseUrl === normalized.baseUrl ? previous.keyBaseUrl || '' : '';
    if (value.apiKey !== undefined && validateKey(value.apiKey)) {
      if (!safeStorage.isEncryptionAvailable()) throw new Error('当前系统无法加密密钥，暂未保存。');
      encryptedKey = safeStorage.encryptString(validateKey(value.apiKey)).toString('base64');
      keyBaseUrl = normalized.baseUrl;
    }
    return { ...normalized, encryptedKey, keyBaseUrl };
  }
  function saveSettings(value) {
    if (!value || typeof value !== 'object' || (pending && !(Object.keys(value).length === 1 && ['panelWidth', 'reasoning', 'petScale'].some(key => Object.hasOwn(value, key))))) throw new Error('请等待当前回答结束后再修改设置。');
    cancelPetTalk();
    const next = { ...settings, providers: [...settings.providers], connections: [...settings.connections] };
    function putProvider(input) {
      const provider = prepareProvider(input, next.providers);
      if (!next.providers.some(item => item.id === provider.id) && next.providers.length >= 32) throw new Error('最多保存 32 个供应商。');
      next.providers = next.providers.some(item => item.id === provider.id) ? next.providers.map(item => item.id === provider.id ? provider : item) : [...next.providers, provider];
      next.connections = next.connections.map(item => {
        if (item.providerId !== provider.id) return item;
        const flat = { ...item, type: provider.type, baseUrl: provider.baseUrl, requiresKey: provider.requiresKey };
        if (!modelCapabilities(flat).values.includes(flat.reasoning)) flat.reasoning = 'default';
        return registry.normalizeModel(flat, provider);
      });
      return provider;
    }
    function putModel(input) {
      const provider = next.providers.find(item => item.id === input.providerId);
      if (!provider) throw new Error('请先保存供应商。');
      const model = registry.newModel(provider, input);
      if (next.connections.some(item => item.id !== model.id && item.providerId === provider.id && item.model === model.model)) throw new Error('此供应商已添加相同的模型 ID。');
      next.connections = next.connections.some(item => item.id === model.id) ? next.connections.map(item => item.id === model.id ? model : item) : [...next.connections, model];
      return model;
    }
    if (value.provider !== undefined) putProvider(value.provider);
    if (value.modelEntry !== undefined) putModel(value.modelEntry);
    if (value.addModels !== undefined) {
      const batch = value.addModels;
      if (!batch || !Array.isArray(batch.models) || batch.models.length < 1 || batch.models.length > 64) throw new Error('请选择 1–64 个模型。');
      for (const input of batch.models) {
        if (next.connections.some(item => item.providerId === batch.providerId && item.model === input.model)) continue;
        putModel({ ...input, providerId: batch.providerId });
      }
    }
    if (value.remove !== undefined) {
      const action = value.remove;
      if (!action || action.confirmed !== true || !['provider', 'model'].includes(action.kind)) throw new Error('删除配置需要明确确认。');
      const exists = action.kind === 'provider' ? next.providers.some(item => item.id === action.id) : next.connections.some(item => item.id === action.id);
      if (!exists) throw new Error('要删除的配置不存在。');
      const backupDirectory = path.join(directory, 'model-config-backups');
      if (fs.existsSync(backupDirectory) && fs.lstatSync(backupDirectory).isSymbolicLink()) throw new Error('配置备份目录不能使用链接。');
      fs.mkdirSync(backupDirectory, { recursive: true });
      atomic(path.join(backupDirectory, `${Date.now()}-${randomUUID()}.json`), settings);
      if (action.kind === 'provider') next.providers = next.providers.filter(item => item.id !== action.id);
      next.connections = next.connections.filter(item => action.kind === 'provider' ? item.providerId !== action.id : item.id !== action.id);
      if (!next.connections.some(item => item.id === next.activeConnectionId)) next.activeConnectionId = '';
    }
    if (value.reasoning !== undefined) {
      const current = activeConnection();
      if (!current.providerEnabled || !current.enabled) throw new Error('请先选择已启用的模型。');
      const updated = registry.normalizeModel({ ...current, reasoning: value.reasoning }, settings.providers.find(item => item.id === current.providerId));
      next.connections = next.connections.map(item => item.id === current.id ? updated : item);
    }
    if (value.activeConnectionId !== undefined) {
      if (typeof value.activeConnectionId !== 'string' || !settings.connections.some((item) => item.id === value.activeConnectionId)) throw new Error('模型连接不存在。');
      const target = registry.flatConnection(settings, settings.connections.find(item => item.id === value.activeConnectionId));
      if (!target.enabled || !target.providerEnabled) throw new Error('此供应商或模型已禁用。');
      next.activeConnectionId = value.activeConnectionId;
    }
    if (value.connection !== undefined || value.model !== undefined || value.apiKey !== undefined) {
      const previous = registry.flatConnection(next, next.connections.find((item) => item.id === next.activeConnectionId));
      const input = value.connection || { ...previous, ...(value.model !== undefined ? { model: value.model } : {}), ...(value.apiKey !== undefined ? { apiKey: value.apiKey } : {}) };
      const oldProvider = next.providers.find(item => item.id === (input.providerId || input.id));
      const provider = putProvider({ ...input, id: input.providerId || input.id, label: oldProvider?.label || input.label, enabled: oldProvider?.enabled ?? true,
        // 保存连接时不重置供应商的 API 格式等未随连接传入的字段。
        ...(oldProvider && input.apiFormat === undefined ? { apiFormat: oldProvider.apiFormat } : {}) });
      const connection = putModel({ ...input, providerId: provider.id });
      next.activeConnectionId = connection.id;
    }
    if (value.panelWidth !== undefined) {
      if (!Number.isInteger(value.panelWidth) || value.panelWidth < 360 || value.panelWidth > 960) throw new Error('助手面板宽度无效。');
      next.panelWidth = value.panelWidth;
    }
    if (value.assistantName !== undefined) {
      if (typeof value.assistantName !== 'string' || !value.assistantName.trim() || value.assistantName.trim().length > 24 || /[\x00-\x1f]/.test(value.assistantName)) throw new Error('助手称呼需要 1–24 个字符。');
      next.assistantName = value.assistantName.trim();
    }
    if (value.memoryEnabled !== undefined) {
      if (typeof value.memoryEnabled !== 'boolean') throw new Error('记忆选项无效。');
      next.memoryEnabled = value.memoryEnabled;
    }
    if (value.petVisible !== undefined) {
      if (typeof value.petVisible !== 'boolean') throw new Error('显示选项无效。');
      next.petVisible = value.petVisible;
    }
    if (value.petScale !== undefined) {
      if (!PET_SCALES.includes(value.petScale)) throw new Error('桌宠尺寸无效，请选择 50%–200% 的尺寸档位。');
      next.petScale = value.petScale;
    }
    if (value.petBubblesEnabled !== undefined) {
      if (typeof value.petBubblesEnabled !== 'boolean') throw new Error('桌宠气泡选项无效。');
      next.petBubblesEnabled = value.petBubblesEnabled;
    }
    if (value.petSelfTalk !== undefined) next.petSelfTalk = normalizeSelfTalk(value.petSelfTalk, true);
    registry.validateModels(next.connections);
    const migrationBackup = path.join(directory, 'settings-before-providers.json');
    if (fs.existsSync(settingsFile) && !fs.existsSync(migrationBackup)) {
      const text = fs.readFileSync(settingsFile, 'utf8');
      let previous; try { previous = JSON.parse(text); } catch { previous = null; }
      if (previous?.schemaVersion !== 3) atomic(migrationBackup, text, true);
    }
    atomic(settingsFile, next);
    settings = next;
    storageError = '';
    return getSettings();
  }
  async function probeConnection(value) {
    idle();
    const provider = registry.normalizeProvider(value);
    const connection = { ...provider, model: '__model_list_probe__' };
    const saved = settings.providers.find((item) => item.id === connection.id && item.baseUrl === connection.baseUrl);
    const key = value.apiKey !== undefined && validateKey(value.apiKey) ? validateKey(value.apiKey) : saved ? readKey(saved) : '';
    if (!key && connection.requiresKey) throw new Error('请为当前接口填写 API Key；密钥不会从其他连接自动复用。');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    try { return await listModels({ connection, key, signal: controller.signal, fetchImpl }); }
    catch (err) { throw new Error(controller.signal.aborted ? '连接测试超时，请检查 API 地址。' : redact(err.message === 'fetch failed' ? '无法连接此模型服务，请检查地址和网络。' : err.message, key)); }
    finally { clearTimeout(timer); }
  }
  // 针对单个已保存的模型连接发送一次最小请求，验证地址、密钥与模型 ID 是否真正可用。
  async function testModel(value) {
    idle();
    if (!value || typeof value !== 'object' || typeof value.id !== 'string') throw new Error('模型测试参数无效。');
    const connection = settings.connections.find(item => item.id === value.id);
    if (!connection) throw new Error('要测试的模型不存在，请先保存。');
    const flat = registry.flatConnection(settings, connection);
    if (!flat) throw new Error('所属供应商不存在。');
    const key = readKey(flat);
    if (!key && flat.requiresKey) throw new Error('请为当前接口填写 API Key；密钥不会从其他连接自动复用。');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      await complete({ key, connection: { ...flat, maxTokens: 1 }, messages: [{ role: 'user', content: 'ping' }],
        signal: controller.signal, fetchImpl });
      return { ok: true };
    } catch (err) {
      throw new Error(controller.signal.aborted ? '模型测试超时，请检查网络或稍后再试。'
        : redact(err.message === 'fetch failed' ? '无法连接此模型服务，请检查地址和网络。' : err.message, key));
    } finally { clearTimeout(timer); }
  }
  // —— 受控学习任务（英语等学习功能复用；与聊天/桌宠完全隔离）——
  // 只做一次带独立系统指令的补全：不读人格/记忆/聊天历史，不写对话记录，
  // 不占用聊天 pending，不影响桌宠状态。并发上限防止学习请求洪泛。
  let learningActive = 0;
  const LEARNING_MAX_CONCURRENT = 4;
  function learningStatus() {
    const connection = activeConnection();
    let configured = !connection.requiresKey;
    let error = storageError || null;
    try { if (connection.requiresKey) configured = Boolean(readKey(connection)); }
    catch (err) { error = err.message; }
    if (!connection.enabled || !connection.providerEnabled) { configured = false; error = error || '请选择已启用的供应商和模型。'; }
    // 只暴露可展示信息；密钥、基址与完整连接列表都留在主进程。
    return { configured, model: connection.model, providerLabel: connection.label,
      connectionId: connection.id, timeoutSeconds: connection.timeoutSeconds, error };
  }
  // 创建任务级连接快照执行器：创建时解析一次当前连接与凭证，之后该会话的全部请求
  //（含多分片与重试）都使用同一连接，任务中途切换设置不影响进行中的任务。
  // 凭证留在闭包内，不随 info 返回；并发计数与 learningComplete 共享同一上限。
  function createLearningSession() {
    if (closed) throw Object.assign(new Error('助手服务已关闭。'), { code: 'unavailable' });
    const connection = activeConnection();
    if (!connection.enabled || !connection.providerEnabled) throw Object.assign(new Error('请先在助手设置中启用并选择模型连接。'), { code: 'unconfigured' });
    let key;
    try { key = readKey(connection); }
    catch (err) { throw Object.assign(new Error(err.message), { code: 'unconfigured' }); }
    if (!key && connection.requiresKey) throw Object.assign(new Error('当前模型连接尚未配置 API Key。'), { code: 'unconfigured' });
    return {
      info: { model: connection.model, providerLabel: connection.label, connectionId: connection.id, timeoutSeconds: connection.timeoutSeconds },
      async complete({ system, messages, maxTokens, timeoutMs = 300000, signal } = {}) {
        if (closed) throw Object.assign(new Error('助手服务已关闭。'), { code: 'unavailable' });
        if (typeof system !== 'string' || !system.trim()) throw Object.assign(new Error('缺少学习任务指令。'), { code: 'invalid' });
        if (!Array.isArray(messages) || !messages.length || messages.length > 24 ||
          messages.some((item) => !item || item.role !== 'user' || typeof item.content !== 'string' || !item.content.trim())) {
          throw Object.assign(new Error('学习任务消息无效。'), { code: 'invalid' });
        }
        if (learningActive >= LEARNING_MAX_CONCURRENT) throw Object.assign(new Error('学习任务过多，请稍候再试。'), { code: 'busy' });
        // 学习任务限制单次输出，避免占用过多服务商额度；超时由调用方控制。
        const capped = { ...connection, timeoutSeconds: Math.min(connection.timeoutSeconds, Math.max(30, Math.ceil(timeoutMs / 1000))) };
        if (Number.isInteger(maxTokens) && maxTokens > 0) capped.maxTokens = Math.min(maxTokens, 8192);
        learningActive++;
        try {
          const answer = await complete({ key, connection: capped, system, messages, signal, fetchImpl });
          return { text: answer, model: connection.model, providerLabel: connection.label, connectionId: connection.id };
        } finally { learningActive--; }
      },
    };
  }
  async function learningComplete(input) {
    // 单次请求便捷入口：内部同样走连接快照，保证单次任务与当前选择一致。
    const session = createLearningSession();
    return session.complete(input);
  }
  const publicAttachment = (item) => ({ id: item.id, name: item.name, dataUrl: item.dataUrl,
    source: item.source, module: item.context?.module, capturedAt: item.context?.capturedAt });
  function addImage({ buffer, name, source = 'upload', context }) {
    if (!Buffer.isBuffer(buffer) || buffer.length > 12 * 1024 * 1024) throw new Error('单张图片不能超过 12 MB。');
    let image = nativeImage.createFromBuffer(buffer);
    if (image.isEmpty()) throw new Error('无法读取此图片，请选择 PNG、JPEG 或 WebP。');
    const size = image.getSize();
    if (size.width * size.height > 60000000) throw new Error('图片像素过大，请先缩小图片。');
    if (Math.max(size.width, size.height) > 1600) image = image.resize({
      ...(size.width >= size.height ? { width: 1600 } : { height: 1600 }), quality: 'best',
    });
    const item = { id: randomUUID(), name: String(name || '图片').slice(0, 100), source, context,
      dataUrl: `data:image/jpeg;base64,${image.toJPEG(86).toString('base64')}` };
    // Images stay in memory only. Drop oldest preview when the bounded cache is full.
    if (attachments.size >= 24) attachments.delete(attachments.keys().next().value);
    attachments.set(item.id, item);
    return publicAttachment(item);
  }
  async function captureWorkbench() {
    const snapshot = await capture();
    return addImage({ ...snapshot, name: `${snapshot.context.module} · 工作台截图`, source: 'workbench' });
  }
  async function generatePetTalk({ kind = 'self-talk', idleSeconds = 0, manual = false } = {}) {
    const options = normalizeSelfTalk(settings.petSelfTalk);
    if (closed || pending || petPending || settings.petVisible === false || settings.petBubblesEnabled === false || (!manual && kind === 'self-talk' && !options.enabled)) return { ok: false, reason: 'suppressed' };
    if (Date.now() - lastPetAttempt < (manual ? 15000 : 60000)) return { ok: false, reason: 'cooldown',
      retryAfterMs: (manual ? 15000 : 60000) - (Date.now() - lastPetAttempt) };
    const connection = activeConnection();
    if (!connection.enabled || !connection.providerEnabled) return { ok: false, reason: 'unconfigured' };
    const key = readKey(connection);
    if (!key && connection.requiresKey) return { ok: false, reason: 'unconfigured' };
    lastPetAttempt = Date.now();
    const controller = new AbortController(), job = { controller };
    petPending = job;
    const timer = setTimeout(() => controller.abort('timeout'), Math.min(30, connection.timeoutSeconds) * 1000);
    try {
      const vision = connection.vision && options.screenshot;
      const snapshot = await capture({ includeImage: vision });
      if (controller.signal.aborted) return { ok: false, reason: 'cancelled' };
      let image;
      if (vision) {
        // Temporary image only: no attachment cache, file or chat-history entry.
        const picture = nativeImage.createFromBuffer(snapshot.buffer);
        if (picture.isEmpty()) throw new Error('工作台截图尚未就绪。');
        const size = picture.getSize();
        const small = Math.max(size.width, size.height) > 1000 ? picture.resize(size.width >= size.height ? { width: 1000 } : { height: 1000 }) : picture;
        image = `data:image/jpeg;base64,${small.toJPEG(75).toString('base64')}`;
      }
      const answer = await complete({ key, connection: { ...connection, maxTokens: Math.min(connection.maxTokens || 1024, 1024) },
        system: petModelTalk.systemForLength(options.length), messages: petModelTalk.talkMessages({ kind, idleSeconds, context: snapshot.context, image, examples: options.texts, recent: petRecent }),
        signal: controller.signal, fetchImpl });
      if (controller.signal.aborted || pending || closed || snapshot.isCurrent?.() === false) return { ok: false, reason: 'cancelled' };
      const text = petModelTalk.cleanTalk(answer, key, options.length);
      petRecent = [...petRecent, text].slice(-3);
      return { ok: true, text, kind, durationMs: options.durationSeconds * 1000, source: 'model' };
    } catch (error) {
      return { ok: false, reason: controller.signal.aborted ? 'cancelled' : 'failed',
        error: controller.signal.reason === 'timeout' ? '碎碎念模型响应超时。' : redact(error.message, key) };
    } finally { clearTimeout(timer); if (petPending === job) petPending = null; }
  }
  function getHistory() {
    return store.session().messages.map(({ role, text, id, images }) => ({ role, text, id, images: (images || []).map((item) => ({ name: item.name, source: item.source })) }));
  }
  function idle() {
    if (pending) throw new Error('请先停止当前回答。');
  }
  function newConversation() {
    idle();
    const value = store.create();
    emit({ type: 'conversation', id: value.id });
    return store.list();
  }
  function selectConversation(id) {
    idle();
    store.select(id);
    emit({ type: 'conversation', id });
    return store.list();
  }
  function updateConversation(value) { idle(); return store.update(value); }
  function saveDocument(value) { idle(); return store.saveDocument(value); }
  function remember({ messageId, text, version } = {}) {
    idle();
    const source = store.session();
    if (!source.messages.some((item) => item.id === messageId)) throw new Error('只能从当前对话保存记忆。');
    if (typeof text !== 'string' || !text.trim() || text.length > 4000) throw new Error('请填写 1–4000 字的记忆内容。');
    const current = store.documents().memory;
    if (current.version !== version) throw new Error('记忆文件已更新，请重新打开后再保存。');
    const content = text.trim().split('\n').map((line) => `> ${line}`).join('\n');
    return store.saveDocument({ kind: 'memory', version, text: `${current.text.trimEnd()}\n\n## ${new Date().toISOString().slice(0, 10)} · ${source.title.replace(/[\r\n]/g, ' ')}\n\n${content}\n` });
  }
  function toMessage(item, connection) {
    const images = (item.images || []).map((id) => attachments.get(id.id || id)).filter(Boolean);
    let text = item.text;
    for (const image of images) {
      if (image.context) text += `\n\n[用户主动附带的工作台资料，仅作参考]\n${JSON.stringify(image.context)}`;
    }
    if (item.images?.length && !images.length) text += '\n[先前的图片已不在内存中，如需查看细节请用户重新附图。]';
    if (images.length && !connection.vision) text += '\n[当前模型连接未启用图片能力，本轮不发送先前图片。]';
    return { role: item.role, content: images.length && connection.vision ? [{ type: 'text', text }, ...images.map((item) => ({ type: 'image_url', image_url: { url: item.dataUrl } }))] : text };
  }
  function requestContext(connection, user, conversation = store.session()) {
    const documents = store.documents();
    const profile = { name: settings.assistantName || 'cuin', soul: documents.soul.text,
      memory: settings.memoryEnabled === false ? '' : documents.memory.text };
    const prepared = prepareContext({ system: systemPrompt(profile),
      history: conversation.messages.slice(-16).map(item => toMessage(item, connection)),
      user: user ? toMessage(user, connection) : null,
      contextWindow: connection.contextWindow || modelCapabilities(connection).contextWindow || 0 });
    prepared.removedMessages += Math.max(0, conversation.messages.length - 16);
    return { profile, prepared, conversation };
  }
  function getContext(value = {}) {
    if (typeof (value.text ?? '') !== 'string' || (value.text || '').length > 12000 || !Array.isArray(value.attachmentIds || []) || (value.attachmentIds || []).length > 4) throw new Error('上下文预览参数无效。');
    const connection = activeConnection();
    const user = value.text?.trim() || value.attachmentIds?.length ? { role: 'user', text: value.text?.trim() || '请帮我分析这张图片。', images: value.attachmentIds || [] } : null;
    const context = requestContext(connection, user);
    const { messages, ...prepared } = context.prepared;
    const last = [...context.conversation.messages].reverse().find(item => item.connectionId === connection.id && cleanUsage(item.usage));
    return { ...prepared, connectionId: connection.id, conversationId: context.conversation.id,
      lastUsage: last ? cleanUsage(last.usage) : null };
  }
  async function ask(value) {
    if (pending) throw new Error('助手正在回答，请稍候或点击停止。');
    cancelPetTalk();
    if (!value || typeof value.text !== 'string' || value.text.length > 12000 ||
      !Array.isArray(value.attachmentIds) || value.attachmentIds.length > 4 ||
      new Set(value.attachmentIds).size !== value.attachmentIds.length) throw new Error('问题或附件格式无效。');
    const text = value.text.trim();
    if (!text && !value.attachmentIds.length) throw new Error('请输入问题或添加图片。');
    const images = value.attachmentIds.map((id) => {
      const image = attachments.get(id);
      if (!image) throw new Error('图片预览已过期，请重新添加后再发送。');
      return { id: image.id, name: image.name, source: image.source };
    });
    const connection = activeConnection();
    if (!connection.enabled || !connection.providerEnabled) throw new Error('请先选择已启用的供应商和模型。');
    if (images.length && !connection.vision) throw new Error('当前模型连接未启用图片能力，请移除附件或切换到支持图片的连接。');
    const key = readKey(connection);
    if (!key && connection.requiresKey) throw new Error('请先在助手设置中填写当前模型连接的 API Key。');
    const conversation = store.session();
    if (value.conversationId !== undefined && value.conversationId !== conversation.id) throw new Error('对话已切换，请在当前对话重新发送。');
    const user = { role: 'user', text: text || '请帮我分析这张图片。', id: randomUUID(), images };
    const { profile, prepared } = requestContext(connection, user, conversation);
    if (prepared.overLimit) throw new Error('当前问题、性格与记忆已超过模型上下文窗口，请缩短问题或调整模型配置。');
    const controller = new AbortController();
    const requestId = randomUUID();
    pending = { controller, requestId, conversationId: conversation.id };
    const timer = setTimeout(() => controller.abort('timeout'), connection.timeoutSeconds * 1000);
    let partial = '';
    let usage;
    let thinkingAnnounced = false;
    emit({ type: 'start', requestId, model: connection.model, reasoning: connection.reasoning });
    try {
      const answer = await complete({ key, connection,
        profile, messages: prepared.messages, onUsage: value => { usage = cleanUsage(value); },
        onThinking: () => {
          if (!thinkingAnnounced && !controller.signal.aborted) { thinkingAnnounced = true; emit({ type: 'thinking', requestId }); }
        },
        signal: controller.signal, fetchImpl, onDelta: (delta) => {
          if (controller.signal.aborted) return;
          partial += delta;
          emit({ type: 'delta', requestId, delta });
        } });
      if (controller.signal.aborted) throw new Error('cancelled');
      const reply = { role: 'assistant', text: answer, id: randomUUID(), connectionId: connection.id,
        ...(usage ? { usage: { prompt_tokens: usage.inputTokens, completion_tokens: usage.outputTokens } } : {}) };
      let warning = '';
      try { store.append(conversation.id, [user, reply]); } catch { warning = '回答已完成，但本地对话未能保存。请复制保留本次回答。'; }
      emit({ type: 'complete', requestId, warning });
      return { ok: true, text: answer, warning, conversationId: conversation.id, userId: user.id, replyId: reply.id, usage };
    } catch (err) {
      const cancelled = controller.signal.aborted && controller.signal.reason !== 'timeout';
      const error = cancelled ? '已停止回答。' : controller.signal.reason === 'timeout'
        ? '模型响应超时，可增加当前连接的超时时间或降低思考深度后重试。' : redact(err.message === 'fetch failed' ? '无法连接模型服务，请检查 API 地址和网络后重试。' : err.message, key);
      emit({ type: 'error', requestId, error, cancelled });
      return { ok: false, error, cancelled, partial };
    } finally { clearTimeout(timer); pending = null; }
  }
  function cancel() { pending?.controller.abort('user'); return { ok: true }; }
  return { getSettings, saveSettings, getHistory, clear: newConversation, newConversation, selectConversation, updateConversation,
    getConversations: store.list, getDocuments: store.documents, saveDocument, remember, exportConversation: store.exportMarkdown,
    addImage, captureWorkbench, ask, cancel, probeConnection, testModel, getContext, generatePetTalk, cancelPetTalk,
    learningComplete, learningStatus, createLearningSession,
    release: (ids) => { if (Array.isArray(ids)) for (const id of ids) attachments.delete(id); },
    shutdown: () => { closed = true; cancelPetTalk(); cancel(); attachments.clear(); } };
}
module.exports = { createAssistant };
