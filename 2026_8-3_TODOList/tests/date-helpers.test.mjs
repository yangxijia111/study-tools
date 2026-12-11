// 日期帮助函数回归测试（诊断"跨天不更新"bug）
//
// 原理：从 app.js 源码中按区块标记原样提取 DATE HELPERS 代码，
// 在"冻结时钟"的沙箱里运行，确保测试的永远是真实源码而不是副本。
//
// 运行方式（必须固定时区，模拟用户所在的东八区）：
//   TZ=Asia/Shanghai node tests/date-helpers.test.mjs
//
// bug 场景：北京时间 2026-09-02 早上 6 点（UTC 仍是 09-01 晚上），
// 昨天建的"今天"任务应显示为"1天前"，今日打卡状态应从零开始。

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

// 必须在任何 Date 使用之前设置时区（Windows 下 shell 环境变量可能传不进来，故在进程内设置）
process.env.TZ = 'Asia/Shanghai';

const APP_JS = fs.readFileSync(path.join(here, '..', 'app.js'), 'utf8');

// 校验时区设置确实生效：该 UTC 时刻在北京时区的本地日期必须是 09-02
{
  const probe = new Date('2026-09-01T22:12:00Z');
  if (!(probe.getFullYear() === 2026 && probe.getMonth() === 8 && probe.getDate() === 2)) {
    console.error(`时区设置未生效（TZ=${process.env.TZ}），测试结果不可信，终止。`);
    process.exit(2);
  }
}

// 从源码中截取 DATE HELPERS 区块（getTodayStr / getUpcomingDates / formatDate / isOverdue / isToday）
const START = '// DATE HELPERS';
const END = '// NATURAL LANGUAGE INPUT PARSER';
const startIdx = APP_JS.indexOf(START);
const endIdx = APP_JS.indexOf(END);
assert.ok(startIdx !== -1 && endIdx > startIdx, '未能在 app.js 中定位 DATE HELPERS 区块');
const helpersCode = APP_JS.slice(startIdx, endIdx);

// 冻结时钟：构造一个恒定返回固定时刻的 Date，避免测试结果随真实时间漂移
function makeFrozenDate(fixedTs) {
  class FrozenDate extends Date {
    constructor(...args) {
      if (args.length === 0) super(fixedTs);
      else super(...args);
    }
    static now() { return fixedTs; }
  }
  return FrozenDate;
}

function runHelpersAt(utcIso) {
  const ts = Date.parse(utcIso);
  const sandbox = vm.createContext({ Date: makeFrozenDate(ts), Math });
  vm.runInContext(helpersCode, sandbox);
  return sandbox;
}

let failed = 0;
function check(name, fn) {
  try {
    fn();
    console.log(`  ✓ ${name}`);
  } catch (err) {
    failed++;
    console.error(`  ✗ ${name}\n      ${err.message}`);
  }
}

// ── 场景一：北京时间 2026-09-02 06:12（UTC 2026-09-01T22:12Z）——用户截图时段 ──
console.log('\n场景一：北京时间 2026-09-02 06:12（早上 8 点前打开网页）');
{
  const ctx = runHelpersAt('2026-09-01T22:12:00Z');
  check('getTodayStr() 应为 2026-09-02（今天）', () => {
    assert.equal(ctx.getTodayStr(), '2026-09-02');
  });
  check('getUpcomingDates(1)[0] 应为 2026-09-03（明天）', () => {
    assert.equal(ctx.getUpcomingDates(1)[0], '2026-09-03');
  });
  check("昨天的任务(09-01)不应被标记为\"今天\"", () => {
    assert.equal(ctx.isToday('2026-09-01'), false);
    assert.equal(ctx.formatDate('2026-09-01'), '1天前');
  });
  check("真正今天的任务(09-02)应被标记为\"今天\"", () => {
    assert.equal(ctx.isToday('2026-09-02'), true);
    assert.equal(ctx.formatDate('2026-09-02'), '今天');
  });
}

// ── 场景二：北京时间 2026-09-02 00:30（刚过午夜，UTC 还是 09-01）──
console.log('\n场景二：北京时间 2026-09-02 00:30（午夜刚过 30 分钟）');
{
  const ctx = runHelpersAt('2026-09-01T16:30:00Z');
  check('getTodayStr() 应为 2026-09-02（新的一天已经开始）', () => {
    assert.equal(ctx.getTodayStr(), '2026-09-02');
  });
}

// ── 场景三：北京时间 2026-09-02 23:59（当天快结束，UTC 已是 09-02）──
console.log('\n场景三：北京时间 2026-09-02 23:59（深夜，UTC 日期已领先）');
{
  const ctx = runHelpersAt('2026-09-02T15:59:00Z');
  check('getTodayStr() 应仍为 2026-09-02（不能提前变成 09-03）', () => {
    assert.equal(ctx.getTodayStr(), '2026-09-02');
  });
  check('getUpcomingDates(1)[0] 应为 2026-09-03', () => {
    assert.equal(ctx.getUpcomingDates(1)[0], '2026-09-03');
  });
}

console.log(failed === 0 ? '\n全部通过 ✓' : `\n${failed} 项失败 ✗（复现了用户的症状）`);
process.exit(failed === 0 ? 0 : 1);
