'use strict';
const capabilities = require('./ui/model-capabilities.js');

const PRESETS = Object.freeze({
  agnes: { label: 'Agnes', baseUrl: 'https://apihub.agnes-ai.com/v1', model: 'agnes-2.5-flash',
    models: ['agnes-2.5-flash', 'agnes-3.0-flash'], reasoningAdapter: 'enable_thinking', reasoning: 'off',
    vision: true, requiresKey: true, maxTokens: 4096, timeoutSeconds: 300, docs: 'https://www.agnes-ai.com/zh-Hans/docs/overview' },
  deepseek: { label: 'DeepSeek', baseUrl: 'https://api.deepseek.com', model: 'deepseek-flash',
    models: ['deepseek-flash', 'deepseek-v4-pro'], reasoningAdapter: 'deepseek', reasoning: 'default',
    vision: true, requiresKey: true, maxTokens: 0, timeoutSeconds: 300, docs: 'https://api-docs.deepseek.com/zh-cn/' },
  compatible: { label: '自定义 OpenAI 兼容', baseUrl: '', model: '', models: [],
    reasoningAdapter: 'none', reasoning: 'default', vision: false, requiresKey: true,
    maxTokens: 0, timeoutSeconds: 300, docs: '' },
});
const REASONING = Object.freeze({
  none: { label: '跟随服务商默认', values: ['default'] },
  deepseek: { label: 'DeepSeek thinking', values: ['default', 'off', 'low', 'high', 'max'] },
  reasoning_effort: { label: '标准 reasoning_effort', values: ['default', 'off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'] },
  enable_thinking: { label: 'enable_thinking 开关', values: ['default', 'off', 'on'] },
  mapping: { label: '自定义 JSON 参数映射', values: ['default'] },
});
const REASONING_LABELS = Object.freeze({ default: '跟随模型默认', off: '关闭思考', on: '开启思考', minimal: '最低', low: '轻度', medium: '中等', high: '深入', xhigh: '更深入', max: '最高' });

function baseUrl(value) {
  if (typeof value !== 'string' || value.length > 2048 || /[\x00-\x20\\]/.test(value)) throw new Error('请输入有效的 API 地址。');
  let url;
  try { url = new URL(value); } catch { throw new Error('API 地址需要包含 https://，本机服务可使用 http://。'); }
  if (url.username || url.password || url.search || url.hash) throw new Error('API 地址不能包含账号、密码、查询参数或片段，请单独填写密钥。');
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) throw new Error('远程 API 请使用 HTTPS；HTTP 仅用于 localhost、127.0.0.1 或 ::1。');
  url.pathname = url.pathname.replace(/\/chat\/completions\/?$/, '').replace(/\/+$/, '');
  return url.href.replace(/\/+$/, '');
}
function checkModel(value) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > 200 || /[\s\x00-\x1f]/.test(value.trim())) throw new Error('模型 ID 无效，请填写服务商提供的完整模型名称。');
  return value.trim();
}
function normalizeConnection(value) {
  if (!value || typeof value !== 'object' || !Object.hasOwn(PRESETS, value.type)) throw new Error('服务商类型无效。');
  if (typeof value.id !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/.test(value.id)) throw new Error('连接编号无效。');
  const preset = PRESETS[value.type];
  const label = typeof value.label === 'string' ? value.label.trim() : preset.label;
  if (!label || label.length > 60 || /[\x00-\x1f]/.test(label)) throw new Error('连接名称需要 1–60 个字符。');
  let adapter = value.reasoningAdapter ?? preset.reasoningAdapter;
  if (!Object.hasOwn(REASONING, adapter)) throw new Error('思考参数格式无效。');
  if (value.capabilityMode !== undefined && !['auto', 'manual'].includes(value.capabilityMode)) throw new Error('模型能力配置无效。');
  if (value.capabilityMode === 'manual' && value.manualReasoningLevels !== undefined &&
    (!Array.isArray(value.manualReasoningLevels) || value.manualReasoningLevels.length > 12 ||
      value.manualReasoningLevels.some(level => adapter === 'mapping' ? typeof level !== 'string' || !/^[a-zA-Z][a-zA-Z0-9_-]{0,31}$/.test(level) || level === 'default' : !capabilities.ADAPTERS[adapter].includes(level === 'none' ? 'off' : level)))) throw new Error('手动思考档位不符合所选参数格式。');
  const capability = capabilities.resolve({ ...value, model: value.model ?? preset.model, baseUrl: value.baseUrl ?? preset.baseUrl, reasoningAdapter: adapter });
  adapter = capability.adapter;
  const reasoning = value.reasoning ?? (capability.values.includes(preset.reasoning) ? preset.reasoning : 'default');
  if (!capability.values.includes(reasoning)) throw new Error('该模型不支持所选思考深度。');
  for (const key of ['vision', 'requiresKey']) if (value[key] !== undefined && typeof value[key] !== 'boolean') throw new Error('模型能力选项无效。');
  const maxTokens = value.maxTokens ?? preset.maxTokens;
  const timeoutSeconds = value.timeoutSeconds ?? preset.timeoutSeconds;
  if (!Number.isInteger(maxTokens) || maxTokens < 0 || maxTokens > 10000000) throw new Error('输出上限需要为 0–10000000 的整数，0 表示服务商默认。');
  if (capability.mode === 'auto' && capability.maxOutputTokens && maxTokens > capability.maxOutputTokens) throw new Error(`输出上限超过此模型支持的 ${capability.maxOutputTokens} Token。`);
  const contextWindow = value.contextWindow ?? 0;
  if (!Number.isSafeInteger(contextWindow) || contextWindow < 0 || contextWindow > 1000000000) throw new Error('上下文窗口需要为 0–1000000000 的整数。');
  const reasoningMap = adapter === 'mapping' ? normalizeReasoningMap(value.reasoningMap, capability.values) : undefined;
  if (!Number.isInteger(timeoutSeconds) || timeoutSeconds < 30 || timeoutSeconds > 1800) throw new Error('请求超时需要为 30–1800 秒的整数。');
  return { id: value.id, type: value.type, label, baseUrl: baseUrl(value.baseUrl ?? preset.baseUrl),
    model: checkModel(value.model ?? preset.model), reasoningAdapter: adapter, reasoning,
    capabilityMode: capability.mode,
    ...(capabilities.sanitizeMetadata(value.modelMetadata) ? { modelMetadata: capabilities.sanitizeMetadata(value.modelMetadata) } : {}),
    ...(capability.mode === 'manual' && Array.isArray(value.manualReasoningLevels) ? { manualReasoningLevels: adapter === 'mapping' ? capability.values.slice(1) : capabilities.cleanLevels(value.manualReasoningLevels) } : {}),
    ...(reasoningMap ? { reasoningMap } : {}), contextWindow,
    vision: value.vision ?? preset.vision, requiresKey: value.requiresKey ?? preset.requiresKey, includeUsage: value.includeUsage === true, maxTokens, timeoutSeconds };
}
function requestOptions(connection) {
  const body = {};
  const { reasoningAdapter: adapter, reasoning, maxTokens } = connection;
  if (maxTokens) body.max_tokens = maxTokens;
  if (reasoning !== 'default') {
    if (adapter === 'deepseek') {
      body.thinking = { type: reasoning === 'off' ? 'disabled' : 'enabled' };
      if (reasoning !== 'off') body.reasoning_effort = reasoning;
    } else if (adapter === 'reasoning_effort') body.reasoning_effort = reasoning === 'off' ? 'none' : reasoning;
    else if (adapter === 'enable_thinking') body.chat_template_kwargs = { enable_thinking: reasoning === 'on' };
    else if (adapter === 'mapping') Object.assign(body, connection.reasoningMap[reasoning]);
  }
  return body;
}
function normalizeReasoningMap(value, levels) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || JSON.stringify(value).length > 16000) throw new Error('请填写有效的推理参数映射 JSON。');
  const allowed = new Set(['thinking', 'reasoning_effort', 'chat_template_kwargs', 'enable_thinking', 'thinking_budget', 'budget_tokens', 'reasoning_budget', 'reasoning']);
  function validate(item, depth = 0) {
    if (depth > 8) throw new Error('推理参数映射层级过深。');
    if (item && typeof item === 'object') {
      if (Array.isArray(item)) throw new Error('推理参数映射不支持数组。');
      for (const [key, child] of Object.entries(item)) {
        if (['__proto__', 'prototype', 'constructor'].includes(key)) throw new Error('推理参数映射包含无效字段。');
        validate(child, depth + 1);
      }
    } else if (!['string', 'number', 'boolean'].includes(typeof item) && item !== null) throw new Error('推理参数映射值无效。');
  }
  const result = {};
  for (const level of levels.filter(v => v !== 'default')) {
    const item = value[level];
    if (!item || typeof item !== 'object' || Array.isArray(item) || Object.keys(item).some(key => !allowed.has(key))) throw new Error(`请为 ${level} 填写仅含思考参数的映射。`);
    validate(item); result[level] = JSON.parse(JSON.stringify(item));
  }
  return result;
}
function defaultConnections() {
  return ['agnes', 'deepseek'].map((type) => normalizeConnection({ ...PRESETS[type], id: type, type }));
}
module.exports = { PRESETS, REASONING, REASONING_LABELS, baseUrl, checkModel, normalizeConnection, requestOptions, defaultConnections };
