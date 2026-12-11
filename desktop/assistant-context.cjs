'use strict';
// This is an explicit rough estimate, not a tokenizer or billing meter.
function estimateMessages(messages) {
  return messages.reduce((sum, item) => sum + 8 + (Array.isArray(item.content) ? item.content.reduce((n, part) => n + (part.type === 'image_url' ? 1024 : Math.ceil(Buffer.byteLength(part.text || '', 'utf8') / 3)), 0) : Math.ceil(Buffer.byteLength(item.content || '', 'utf8') / 3)), 0);
}
function prepareContext({ system, history, user, contextWindow = 0 }) {
  const selected = history.slice(-16);
  let removed = history.length - selected.length;
  const messages = () => [{ role: 'system', content: system }, ...selected, ...(user ? [user] : [])];
  while (contextWindow && estimateMessages(messages()) > contextWindow && selected.length) {
    const count = selected[0]?.role === 'user' && selected[1]?.role === 'assistant' ? 2 : 1;
    selected.splice(0, count); removed += count;
  }
  const usedTokens = estimateMessages(messages());
  return { messages: [...selected, ...(user ? [user] : [])], usedTokens, contextWindow,
    percent: contextWindow ? Math.min(100, usedTokens / contextWindow * 100) : null,
    overLimit: Boolean(contextWindow && usedTokens > contextWindow), removedMessages: removed,
    historyMessages: selected.length, estimated: true };
}
function cleanUsage(value) {
  if (!value || typeof value !== 'object') return undefined;
  const input = value.prompt_tokens ?? value.input_tokens;
  const output = value.completion_tokens ?? value.output_tokens;
  if (![input, output].every(v => Number.isSafeInteger(v) && v >= 0 && v <= 1000000000)) return undefined;
  return { inputTokens: input, outputTokens: output, totalTokens: input + output };
}
module.exports = { estimateMessages, prepareContext, cleanUsage };
