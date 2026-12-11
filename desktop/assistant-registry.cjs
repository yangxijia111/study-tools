'use strict';
const { randomUUID } = require('node:crypto');
const { PRESETS, baseUrl, normalizeConnection, defaultConnections } = require('./assistant-models.cjs');
const API_FORMATS = ['chat-completions', 'responses', 'anthropic-messages'];
const validId = value => typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/.test(value);
function normalizeProvider(value) {
  if (!value || !validId(value.id) || !Object.hasOwn(PRESETS, value.type)) throw new Error('供应商编号或类型无效。');
  const label = value.label?.trim();
  if (!label || label.length > 60 || /[\x00-\x1f]/.test(label)) throw new Error('供应商名称需要 1–60 个字符。');
  for (const field of ['enabled', 'requiresKey', 'includeUsage']) if (value[field] !== undefined && typeof value[field] !== 'boolean') throw new Error('供应商开关无效。');
  if (value.apiFormat !== undefined && !API_FORMATS.includes(value.apiFormat)) throw new Error('API 格式无效。');
  return { id: value.id, label, type: value.type, baseUrl: baseUrl(value.baseUrl), apiFormat: value.apiFormat || 'chat-completions', enabled: value.enabled !== false, requiresKey: value.requiresKey !== false, includeUsage: value.includeUsage === true };
}
function flatConnection(settings, item) {
  const provider = settings.providers.find(value => value.id === item?.providerId);
  if (!provider || !item) return null;
  return { ...item, type: provider.type, baseUrl: provider.baseUrl, apiFormat: provider.apiFormat || 'chat-completions', requiresKey: provider.requiresKey,
    providerLabel: provider.label, providerEnabled: provider.enabled !== false, enabled: item.enabled !== false, includeUsage: provider.includeUsage === true,
    encryptedKey: provider.encryptedKey || '', keyBaseUrl: provider.keyBaseUrl || '' };
}
function normalizeModel(value, provider) {
  if (value.enabled !== undefined && typeof value.enabled !== 'boolean') throw new Error('模型开关无效。');
  const normalized = normalizeConnection({ ...value, type: provider.type, baseUrl: provider.baseUrl, requiresKey: provider.requiresKey });
  return { ...normalized, providerId: provider.id, enabled: value.enabled !== false };
}
function migrateRegistry(settings) {
  if (Array.isArray(settings.providers)) {
    const providers = settings.providers.map(item => ({ ...normalizeProvider(item), encryptedKey: item.encryptedKey || '', keyBaseUrl: item.keyBaseUrl || '' }));
    if (providers.length > 32 || new Set(providers.map(item => item.id)).size !== providers.length) throw new Error('供应商列表无效，原文件已保留。');
    const connections = (settings.connections || []).map(item => {
      const provider = providers.find(value => value.id === item.providerId);
      if (!provider) throw new Error('模型引用的供应商不存在。');
      return normalizeModel(item, provider);
    });
    validateModels(connections);
    return { providers, connections };
  }
  let old = settings.connections;
  if (!Array.isArray(old)) {
    old = defaultConnections();
    old[0] = { ...old[0], model: settings.model || old[0].model, encryptedKey: settings.encryptedKey || '', keyBaseUrl: old[0].baseUrl };
  }
  if (!old.length) throw new Error('旧模型列表为空，原文件已保留。');
  const providers = [], connections = [], groups = new Map();
  for (const item of old) {
    const model = normalizeConnection(item);
    // Never merge two credentials merely because their endpoint is the same.
    const group = JSON.stringify([model.type, model.baseUrl, model.requiresKey, item.encryptedKey || '', item.keyBaseUrl || model.baseUrl]);
    let provider = groups.get(group);
    if (provider && connections.some(existing => existing.providerId === provider.id && existing.model === model.model)) provider = null;
    if (!provider) {
      provider = { ...normalizeProvider({ ...model, label: model.type === 'compatible' ? model.label : PRESETS[model.type].label }),
        encryptedKey: item.encryptedKey || '', keyBaseUrl: item.keyBaseUrl || model.baseUrl };
      providers.push(provider); if (!groups.has(group)) groups.set(group, provider);
    }
    // Duplicate API IDs with different legacy settings remain distinct entries.
    connections.push({ ...model, providerId: provider.id, enabled: true });
  }
  return { providers, connections };
}
function validateModels(models) {
  if (models.length > 256 || new Set(models.map(item => item.id)).size !== models.length) throw new Error('最多保存 256 个模型，编号不能重复。');
}
function emptyConnection() {
  return { ...normalizeConnection({ ...PRESETS.agnes, id: 'unselected', type: 'agnes' }), providerId: '', providerLabel: '', providerEnabled: false, enabled: false, configured: false };
}
function newModel(provider, value = {}) {
  return normalizeModel({ ...PRESETS[provider.type], maxTokens: 0, reasoning: 'default', ...value,
    id: value.id || randomUUID(), label: value.label || value.model?.slice(0, 60) || '新模型' }, provider);
}
module.exports = { normalizeProvider, normalizeModel, migrateRegistry, flatConnection, validateModels, emptyConnection, newModel };
