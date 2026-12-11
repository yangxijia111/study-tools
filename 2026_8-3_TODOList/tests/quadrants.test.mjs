// 四象限矩阵与任务象限归属单元测试
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
process.env.TZ = 'Asia/Shanghai';

import { readAppSource } from './helpers/app-source.mjs';
const APP_JS = readAppSource();

const sandbox = {
  console,
  Date,
  Math,
  localStorage: {
    _data: {},
    getItem(k) { return this._data[k] || null; },
    setItem(k, v) { this._data[k] = String(v); },
    removeItem(k) { delete this._data[k]; }
  },
  document: {
    getElementById() { return null; },
    querySelectorAll() { return []; },
    addEventListener() {},
    documentElement: { setAttribute() {} }
  },
  window: {
    addEventListener() {},
    innerWidth: 1200,
    matchMedia() { return { matches: false }; }
  },
  Audio: { playComplete() {} },
  Confetti: { trigger() {}, init() {} },
  Tooltip: { init() {} },
  showToast() {}
};

vm.createContext(sandbox);

vm.runInContext(`
  ${APP_JS}
  globalThis.DB = DB;
  globalThis.getQuadrant = getQuadrant;
  globalThis.getQuadrantLabel = getQuadrantLabel;
`, sandbox);

console.log('\n--- 四象限矩阵与象限归属单元测试 ---');

// 1. 用户选择 Q3 (urgent=1, important=0) 且优先级为 P2 时，必须为 Q3，不得被自动推断为 Q1
{
  const taskQ3 = {
    title: '交团费',
    priority: 2, // P2
    urgent: 1,
    important: 0,
    status: 'active'
  };

  const q = sandbox.getQuadrant(taskQ3);
  assert.equal(q, 3, '交团费(P2, urgent=1, important=0) 必须判定为 Q3');
  assert.equal(sandbox.getQuadrantLabel(q), '🟡 Q3', '标签必须为 🟡 Q3');
  console.log('  ✓ Q3 + P2 判定测试通过：正确判定为 🟡 Q3，未被优先级覆盖为 Q1');
}

// 2. 用户选择 Q2 (urgent=0, important=1) 即使截止日期在今天，也必须保持 Q2
{
  const taskQ2 = {
    title: '规划长期目标',
    priority: 0,
    urgent: 0,
    important: 1,
    dueDate: sandbox.getTodayStr(),
    status: 'active'
  };

  const q = sandbox.getQuadrant(taskQ2);
  assert.equal(q, 2, 'urgent=0, important=1 必须为 Q2');
  console.log('  ✓ Q2 保持测试通过：正确判定为 🟢 Q2');
}

// 3. 用户选择 Q4 (urgent=0, important=0) 且优先级为 P1，必须保持 Q4
{
  const taskQ4 = {
    title: '归档旧相片',
    priority: 1, // P1
    urgent: 0,
    important: 0,
    status: 'active'
  };

  const q = sandbox.getQuadrant(taskQ4);
  assert.equal(q, 4, 'urgent=0, important=0 必须为 Q4');
  console.log('  ✓ Q4 + P1 保持测试通过：正确判定为 ⚪ Q4');
}

// 4. 用户选择 Q1 (urgent=1, important=1)
{
  const taskQ1 = {
    title: '紧急处理服务器宕机',
    priority: 1,
    urgent: 1,
    important: 1,
    status: 'active'
  };

  const q = sandbox.getQuadrant(taskQ1);
  assert.equal(q, 1, 'urgent=1, important=1 必须为 Q1');
  console.log('  ✓ Q1 判定测试通过：正确判定为 🔴 Q1');
}

// 5. DB.getMatrixGroups() 分组归属与任务添加测试
{
  sandbox.DB.load();
  // 清理现有任务以便精准验证分组
  sandbox.DB._data.tasks = [];

  const t1 = sandbox.DB.addTask({ title: '任务1', urgent: 1, important: 1, priority: 1 });
  const t2 = sandbox.DB.addTask({ title: '任务2', urgent: 0, important: 1, priority: 2 });
  const t3 = sandbox.DB.addTask({ title: '交团费', urgent: 1, important: 0, priority: 2 });
  const t4 = sandbox.DB.addTask({ title: '任务4', urgent: 0, important: 0, priority: 0 });

  const groups = sandbox.DB.getMatrixGroups();
  assert.equal(groups[1].length, 1);
  assert.equal(groups[1][0].id, t1.id);

  assert.equal(groups[2].length, 1);
  assert.equal(groups[2][0].id, t2.id);

  assert.equal(groups[3].length, 1);
  assert.equal(groups[3][0].id, t3.id, '交团费必须位于 Q3 分组内');

  assert.equal(groups[4].length, 1);
  assert.equal(groups[4][0].id, t4.id);

  console.log('  ✓ DB.getMatrixGroups() 四象限分组测试通过：Q1/Q2/Q3/Q4 精准对应');
}

console.log('\n全部四象限单元测试通过 ✓\n');
