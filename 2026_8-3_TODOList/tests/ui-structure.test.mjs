import fs from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';

// Check the authored page, including initially hidden dialogs. Script-generated
// controls and browser layout are covered separately by interaction checks.
const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8')
  .replace(/<!--[\s\S]*?-->/g, '')
  .replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, '');

function attributes(source) {
  return Object.fromEntries([...source.matchAll(/([^\s=<>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)]
    .map(match => [match[1].toLowerCase(), match[2] ?? match[3] ?? match[4] ?? '']));
}

const elements = [...html.matchAll(/<([a-z][\w:-]*)\b((?:"[^"]*"|'[^']*'|[^'">])*)>/gi)]
  .map(match => ({ tag: match[1].toLowerCase(), attrs: attributes(match[2]) }));

test('static page IDs are unique so navigation and dialog bindings resolve predictably', () => {
  const counts = new Map();
  for (const { attrs } of elements) {
    if (attrs.id) counts.set(attrs.id, (counts.get(attrs.id) ?? 0) + 1);
  }
  const duplicates = [...counts].filter(([, count]) => count > 1).map(([id]) => id);
  assert.deepEqual(duplicates, [], `Duplicate IDs: ${duplicates.join(', ')}`);
});

test('explicit form labels point to an existing labelable control', () => {
  const byId = new Map(elements.filter(({ attrs }) => attrs.id).map(element => [element.attrs.id, element]));
  const labelableTags = new Set(['button', 'input', 'meter', 'output', 'progress', 'select', 'textarea']);
  const invalid = elements.filter(({ tag, attrs }) => tag === 'label' && 'for' in attrs)
    .filter(({ attrs }) => {
      const target = byId.get(attrs.for);
      return !target || !labelableTags.has(target.tag) || (target.tag === 'input' && target.attrs.type === 'hidden');
    })
    .map(({ attrs }) => attrs.for);
  assert.deepEqual(invalid, [], `Invalid label targets: ${invalid.join(', ')}`);
});

test('static icon and color buttons have a readable accessible name', () => {
  const unnamed = [];
  for (const match of html.matchAll(/<button\b((?:"[^"]*"|'[^']*'|[^'">])*)>([\s\S]*?)<\/button\s*>/gi)) {
    const attrs = attributes(match[1]);
    const visibleText = match[2]
      .replace(/<svg\b[^>]*>[\s\S]*?<\/svg\s*>/gi, '')
      .replace(/<[^>]*>/g, '')
      .replace(/&(?:#\d+|#x[\da-f]+|\w+);/gi, '');
    const name = attrs['aria-label'] || attrs.title || visibleText;
    if (!/[\p{L}\p{N}]/u.test(name)) unnamed.push(attrs.id || `${attrs.class || 'button'} ${attrs['data-color'] || ''}`.trim());
  }
  assert.deepEqual(unnamed, [], `Buttons without a readable name: ${unnamed.join(', ')}`);
});
