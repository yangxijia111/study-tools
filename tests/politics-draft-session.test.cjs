'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const noop = () => {};
class Element {
  constructor(tag, cls, text) {
    this.tag = tag; this.className = cls; this.textContent = text;
    this.children = []; this.events = new Map(); this.value = ''; this.style = {};
  }
  append(...nodes) {
    for (const node of nodes) {
      if (node.parent) node.parent.children = node.parent.children.filter((item) => item !== node);
      node.parent = this; this.children.push(node);
    }
  }
  replaceChildren(...nodes) { this.children = []; this.append(...nodes); }
  addEventListener(name, fn) { this.events.set(name, fn); }
  fire(name) { return this.events.get(name)?.(); }
  all(tag) { return this.children.flatMap((node) => [...(node.tag === tag ? [node] : []), ...node.all(tag)]); }
}

function fixture() {
  const question = { id: 'question-1', prompt: '材料题', guided: {
    stepEvidence: '证据', stepTheory: '理论', stepLink: '联系', stepCompose: '答案',
  }, reference: [], commonIssues: [] };
  const group = { id: 'group-1', chapterId: 'chapter-1', title: '材料组', material: { kind: 'original', text: '材料' }, questions: [question] };
  const store = { materialWork: [{ groupId: group.id, questionId: question.id,
    steps: { evidence: 'old evidence', theory: 'old theory', link: 'old link', answer: 'old answer' },
    savedAt: '2026-11-19T00:00:00.000Z' }] };
  const localDrafts = new Map(); const saves = []; const pending = new Map();
  const source = fs.readFileSync(path.resolve(__dirname, '../2026_10_25_Politics/app.js'), 'utf8');
  const start = source.indexOf('  // ============ 材料训练 ============');
  const end = source.indexOf('  // ============ 学习记录 ============', start);
  assert(start >= 0 && end > start, 'could not find the production material-training functions');
  const context = vm.createContext({ MATERIALS: [group], route: { params: { id: group.id } },
    chapterById: new Map([['chapter-1', { title: '测试章节' }]]), store,
    el: (tag, cls, text) => new Element(tag, cls, text), sourceLabel: () => '', CONTENT_VERSION: 'v1',
    loadLocalDraft: (kind, key) => localDrafts.get(`${kind}:${key}`) ?? '',
    saveLocalDraft: (kind, key, value) => localDrafts.set(`${kind}:${key}`, value),
    debounce: (key, fn) => pending.set(key, fn), refreshStore: async () => {},
    bridge: { saveMaterial: async (value) => { saves.push(value); return { ...value, savedAt: '2026-11-19T00:00:01.000Z' }; } },
    toast: noop,
  });
  vm.runInContext(source.slice(start, end) + '\nglobalThis.buildMaterial = buildMaterial;', context);
  return { context, store, saves, pending, buildMaterial: context.buildMaterial };
}

function fields(root) { return root.all('textarea'); }
function root() { return new Element('root'); }

test('Politics restores the complete unsaved material answer after same-question rebuild', async () => {
  const f = fixture();
  const first = root();
  await f.buildMaterial(first);
  const firstFields = fields(first);
  firstFields[0].value = 'new evidence'; firstFields[0].fire('input');
  firstFields[3].value = 'new answer'; firstFields[3].fire('input');

  // Simulate leaving and returning inside the debounce window: storage still has only old values.
  const returned = root();
  await f.buildMaterial(returned);
  assert.deepEqual(fields(returned).map((box) => box.value), [
    'new evidence', 'old theory', 'old link', 'new answer',
  ]);

  await f.pending.get('material-question-1')();
  assert.equal(JSON.stringify(f.saves.at(-1).steps), JSON.stringify({
    evidence: 'new evidence', theory: 'old theory', link: 'old link', answer: 'new answer',
  }));
});

test('Politics does not let an obsolete in-memory answer overwrite newer persisted material data', async () => {
  const f = fixture();
  const first = root();
  await f.buildMaterial(first);
  fields(first)[0].value = 'unsaved evidence'; fields(first)[0].fire('input');

  f.store.materialWork[0] = { ...f.store.materialWork[0],
    steps: { evidence: 'imported evidence', theory: 'imported theory', link: 'imported link', answer: 'imported answer' },
    savedAt: '2026-11-19T00:00:02.000Z' };
  await f.pending.get('material-question-1')();
  assert.equal(f.saves.length, 0, 'an old draft must not be persisted over a newer saved record');

  const returned = root();
  await f.buildMaterial(returned);
  assert.deepEqual(fields(returned).map((box) => box.value), [
    'imported evidence', 'imported theory', 'imported link', 'imported answer',
  ]);
});
