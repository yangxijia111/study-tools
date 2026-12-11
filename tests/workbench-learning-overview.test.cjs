'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../desktop/main.cjs'), 'utf8');
const start = source.indexOf('async function learningOverview()');
const end = source.indexOf('\nfunction navigate(', start);
assert(start >= 0 && end > start, '必须运行完整的生产总览投影函数');

async function overview(today) {
  const context = vm.createContext({
    learningService: { state: async () => ({ overview: { english: { dueCount: 0 } }, feedback: null }) },
    active: null,
    app: { getVersion: () => '1.0.0' },
    views: new Map([['planner', { webContents: {
      isDestroyed: () => false,
      executeJavaScript: async () => ({ ready: true, todayCount: today.length, overdueCount: 0, today }),
    } }]]),
    state: { status: { planner: { phase: 'ready' } } },
  });
  vm.runInContext(source.slice(start, end) + '\nglobalThis.overview = learningOverview;', context);
  return JSON.parse(JSON.stringify(await context.overview()));
}

test('工作台今日任务保留数学快照深链，普通任务仍进入计划', async () => {
  const result = await overview([
    { id: 'snapshot_task', title: '复习马鞍面', moduleId: 'math', route: '/space?snapshot=space_demo' },
    { id: 'ordinary_task', title: '背单词', route: '/today' },
  ]);
  assert.deepEqual(result.overview.planner.today, [
    { id: 'snapshot_task', title: '复习马鞍面', moduleId: 'math', route: '/space?snapshot=space_demo' },
    { id: 'ordinary_task', title: '背单词', moduleId: 'planner', route: '/today' },
  ]);
});

test('工作台今日任务不接受投影伪造的模块、外链和额外快照参数', async () => {
  for (const invalid of [
    { moduleId: 'notes', route: '/?note=n_demo' },
    { moduleId: 'math', route: 'https://example.invalid/' },
    { moduleId: 'math', route: '/space?snapshot=space_demo&extra=1' },
    { moduleId: 'math', route: '/space?snapshot=../outside' },
  ]) {
    const result = await overview([{ id: 'bad_task', title: '来源无效的旧任务', ...invalid }]);
    assert.deepEqual(result.overview.planner.today[0], {
      id: 'bad_task', title: '来源无效的旧任务', moduleId: 'planner', route: '/today',
    });
  }
});
