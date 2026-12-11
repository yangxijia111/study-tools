(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.CuinModelCapabilities = api;
})(typeof globalThis === 'object' ? globalThis : this, function () {
  'use strict';
  const ADAPTERS = {
    none: ['default'], deepseek: ['default', 'off', 'low', 'high', 'max'],
    reasoning_effort: ['default', 'off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'],
    enable_thinking: ['default', 'off', 'on'],
    mapping: ['default'],
  };
  const LEVELS = new Set(Object.values(ADAPTERS).flat());
  const cleanLevels = (values) => Array.isArray(values) ? [...new Set(values.slice(0, 20).map(v => v === 'none' ? 'off' : v).filter(v => LEVELS.has(v) && v !== 'default'))] : [];
  const address = (value) => String(value || '').trim().replace(/\/+$/, '').replace(/\/chat\/completions$/, '');
  const limit = (value) => Number.isSafeInteger(value) && value > 0 && value <= 1000000000 ? value : undefined;
  function knownModel(model) {
    const id = String(model || '').toLowerCase().replace(/^(?:openai|deepseek)\//, '');
    if (/^deepseek-(?:flash|v4-pro)(?:-\d{4})?$/.test(id)) return { adapter: 'deepseek', values: ADAPTERS.deepseek, vision: id.startsWith('deepseek-flash') };
    if (/^agnes-(?:2\.5|3\.0)-flash$/.test(id)) return { adapter: 'enable_thinking', values: ADAPTERS.enable_thinking, vision: true };
    if (/^gpt-5(?:-\d{4}-\d{2}-\d{2})?$/.test(id)) return { adapter: 'reasoning_effort', values: ['default', 'minimal', 'low', 'medium', 'high'], vision: true };
    if (/^gpt-5\.1(?:-\d{4}-\d{2}-\d{2})?$/.test(id)) return { adapter: 'reasoning_effort', values: ['default', 'off', 'low', 'medium', 'high'], vision: true };
    if (/^gpt-5\.4(?:-\d{4}-\d{2}-\d{2})?$/.test(id)) return { adapter: 'reasoning_effort', values: ['default', 'off', 'low', 'medium', 'high', 'xhigh'], vision: true };
    return null;
  }
  // Keep only declarative capability fields. Never persist provider descriptions,
  // instructions, credentials or arbitrary extra response properties.
  function sanitizeMetadata(value) {
    if (!value || typeof value !== 'object' || typeof value.model !== 'string' || value.model.length > 200 || /[\s\x00-\x1f]/.test(value.model)) return undefined;
    const result = { baseUrl: address(value.baseUrl), model: value.model };
    if (!result.baseUrl || result.baseUrl.length > 2048) return undefined;
    if (Object.hasOwn(ADAPTERS, value.adapter)) result.adapter = value.adapter;
    if (Array.isArray(value.levels)) result.levels = cleanLevels(value.levels);
    if (typeof value.vision === 'boolean') result.vision = value.vision;
    if (limit(value.contextWindow)) result.contextWindow = value.contextWindow;
    if (limit(value.maxOutputTokens)) result.maxOutputTokens = value.maxOutputTokens;
    return result;
  }
  function fromModelRecord(record, baseUrl) {
    if (!record || typeof record.id !== 'string') return undefined;
    const known = knownModel(record.id);
    const rawLevels = record.effort?.supported_levels ?? record.supported_reasoning_efforts ?? record.capabilities?.reasoning?.efforts;
    const levels = Array.isArray(rawLevels) ? cleanLevels(rawLevels) : undefined;
    const modalities = record.input_modalities ?? record.architecture?.input_modalities;
    return sanitizeMetadata({ baseUrl, model: record.id,
      ...(levels ? { levels: known?.adapter === 'deepseek' ? ['off', ...levels] : levels,
        adapter: known?.adapter || 'reasoning_effort' } : {}),
      ...(Array.isArray(modalities) ? { vision: modalities.includes('image') } : {}),
      contextWindow: record.context_window ?? record.context_length,
      maxOutputTokens: record.max_output_tokens ?? record.top_provider?.max_completion_tokens });
  }
  function resolve(connection) {
    const known = knownModel(connection.model);
    const candidate = sanitizeMetadata(connection.modelMetadata);
    const metadata = candidate?.baseUrl === address(connection.baseUrl) && candidate.model === connection.model ? candidate : undefined;
    // Older configurations with an explicit custom adapter retain that override.
    const oldOverride = connection.reasoningAdapter && (known ? connection.reasoningAdapter !== known.adapter : connection.reasoningAdapter !== 'none');
    const mode = connection.capabilityMode || (oldOverride ? 'manual' : 'auto');
    let adapter, values, source;
    if (mode === 'manual') {
      adapter = Object.hasOwn(ADAPTERS, connection.reasoningAdapter) ? connection.reasoningAdapter : 'none';
      if (adapter === 'mapping') {
        values = ['default', ...new Set((connection.manualReasoningLevels || []).filter(v => typeof v === 'string' && /^[a-zA-Z][a-zA-Z0-9_-]{0,31}$/.test(v) && v !== 'default'))];
        source = 'manual';
        return { mode, adapter, values, source, vision: metadata?.vision ?? known?.vision, contextWindow: metadata?.contextWindow, maxOutputTokens: metadata?.maxOutputTokens };
      }
      const manual = cleanLevels(connection.manualReasoningLevels);
      values = ['default', ...(manual.length ? manual.filter(v => ADAPTERS[adapter].includes(v)) : ADAPTERS[adapter].slice(1))];
      source = 'manual';
    } else if (metadata && Object.hasOwn(metadata, 'levels')) {
      adapter = metadata.levels.length ? metadata.adapter || known?.adapter || 'reasoning_effort' : 'none';
      values = ['default', ...metadata.levels.filter(v => ADAPTERS[adapter].includes(v))];
      source = 'metadata';
    } else {
      adapter = known?.adapter || 'none';
      values = known?.values || ADAPTERS.none;
      source = known ? 'builtin' : 'unknown';
    }
    return { mode, adapter, values: [...values], source,
      vision: metadata?.vision ?? known?.vision,
      contextWindow: metadata?.contextWindow, maxOutputTokens: metadata?.maxOutputTokens };
  }
  return { ADAPTERS, cleanLevels, sanitizeMetadata, fromModelRecord, resolve };
});
