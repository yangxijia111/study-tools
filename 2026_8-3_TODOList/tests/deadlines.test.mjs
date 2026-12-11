// 倒计时 & DDL 功能回归测试
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
process.env.TZ = 'Asia/Shanghai';

import { readAppSource } from './helpers/app-source.mjs';
const APP_JS = readAppSource();

// 构造沙箱环境测试 app.js 中的核心算法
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

// 提取需要的函数和对象
vm.runInContext(`
  ${APP_JS}
  globalThis.DB = DB;
  globalThis.calculateDeadlineCountdown = calculateDeadlineCountdown;
  globalThis.calculateDeadlineTimeProgress = calculateDeadlineTimeProgress;
  globalThis.getMilestoneProgress = getMilestoneProgress;
  globalThis.getTodayStr = getTodayStr;
  globalThis.getUpcomingDates = getUpcomingDates;
`, sandbox);

console.log('\n--- 倒计时 & DDL 模块单元测试 ---');

// 1. 测试 calculateDeadlineCountdown
{
  const today = sandbox.getTodayStr();
  const futureDate = sandbox.getUpcomingDates(10)[9]; // 10天后
  const pastDate = '2026-08-20'; // 过去

  const cdFuture = sandbox.calculateDeadlineCountdown(futureDate, '23:59');
  assert.equal(cdFuture.isOverdue, false, '未来的日期不应逾期');
  assert.ok(cdFuture.days >= 9 && cdFuture.days <= 10, '剩余天数应约为 9~10 天');

  const cdPast = sandbox.calculateDeadlineCountdown(pastDate, '23:59');
  assert.equal(cdPast.isOverdue, true, '过去的日期应该标记为逾期');
  assert.equal(cdPast.badgeClass, 'overdue', '逾期样式应为 overdue');

  console.log('  ✓ calculateDeadlineCountdown 倒计时计算正常');
}

// 2. 测试 calculateDeadlineTimeProgress
{
  const startDate = '2026-09-01';
  const targetDate = '2026-09-11';
  const pct = sandbox.calculateDeadlineTimeProgress(startDate, targetDate, '23:59');
  assert.ok(pct >= 0 && pct <= 100, '时间消耗百分比应在 0 到 100 之间');
  console.log('  ✓ calculateDeadlineTimeProgress 备战进度计算正常');
}

// 3. 测试 getMilestoneProgress
{
  const milestones = [
    { id: '1', text: '报名', done: true },
    { id: '2', text: '初赛', done: true },
    { id: '3', text: '决赛', done: false }
  ];
  const prog = sandbox.getMilestoneProgress(milestones);
  assert.equal(prog.done, 2);
  assert.equal(prog.total, 3);
  assert.equal(prog.pct, 67);
  console.log('  ✓ getMilestoneProgress 里程碑阶段计算正常');
}

// 4. 测试 DB 的 deadline CRUD 与默认数据
{
  sandbox.DB.load();
  assert.ok(Array.isArray(sandbox.DB.deadlines), 'DB.deadlines 应为数组');
  assert.equal(sandbox.DB.deadlines.length, 0, '首次使用不能自动插入示例 DDL');

  // Add
  const newDdl = sandbox.DB.addDeadline({
    title: 'ACM 程序设计竞赛省赛',
    category: 'competition',
    targetDate: '2026-11-01',
    targetTime: '18:00',
    priority: 1
  });
  assert.ok(newDdl.id, '新建 DDL 必须有 ID');
  assert.equal(newDdl.title, 'ACM 程序设计竞赛省赛');

  // Toggle Complete
  const isDone = sandbox.DB.toggleDeadlineComplete(newDdl.id);
  assert.equal(isDone, true, '切换达成状态应返回 true');
  assert.equal(sandbox.DB.deadlines.find(d => d.id === newDdl.id).status, 'completed');

  // Toggle Milestone
  sandbox.DB.addDeadlineMilestone(newDdl.id, '阶段 1：组队');
  const mId = sandbox.DB.deadlines.find(d => d.id === newDdl.id).milestones[0].id;
  const mDone = sandbox.DB.toggleDeadlineMilestone(newDdl.id, mId);
  assert.equal(mDone, true, '里程碑打勾应变为 true');

  // Delete
  sandbox.DB.deleteDeadline(newDdl.id);
  assert.equal(sandbox.DB.deadlines.some(d => d.id === newDdl.id), false, '删除后不应存在');

  console.log('  ✓ DB deadline CRUD 与状态流转正常');
}

console.log('\n全部 DDL 模块测试通过 ✓\n');
