import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import test from 'node:test';
import { webcrypto } from 'node:crypto';
import { IDBFactory, IDBObjectStore } from 'fake-indexeddb';

// 会员与订阅模块：规则校验、CRUD、软删除恢复、统计口径、
// 原会员项目 JSON 导入预览（重复/跳过）、备份包含会员数据、多标签页合并。
process.env.TZ = 'Asia/Shanghai';
import { readAppSource } from './helpers/app-source.mjs';
const source = readAppSource();

function setup(now = '2026-09-02T04:00:00Z', storage = new Map(), seed = true) {
  class Clock extends Date {
    constructor(...args) { super(...(args.length ? args : [now])); }
    static now() { return new Clock().getTime(); }
  }
  const context = vm.createContext({
    Date: Clock,
    console: { warn() {} },
    document: { addEventListener() {} },
    localStorage: {
      getItem: key => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, String(value)),
      removeItem: key => storage.delete(key)
    },
    confirm: () => true,
    FileReader: class {
      readAsText(text) { this.onload({ target: { result: text } }); }
    }
  });
  vm.runInContext(source + `
    globalThis.db = DB;
    globalThis.rules = MembershipRules;
    globalThis.importer = MembershipImport;
    globalThis.helpers = { today: getTodayStr, upcoming: getUpcomingDates, valid: isValidDateStr };
    globalThis.messages = [];
    showToast = msg => messages.push(msg);
    renderProjects = renderTasks = closeDetail = closeSettings = () => {};
    updateStorageNotice = () => {};
    ThemeManager.setTheme = () => {};
  `, context);
  if (seed && !storage.has('flowtask_v2')) storage.set('flowtask_v2', JSON.stringify(context.db._exampleData()));
  context.db.load();
  return { db: context.db, ctx: context, storage };
}

// 复刻原会员项目备份文件的 schema（snake_case，含 deleted/used 标记与非零填充日期）。
function legacyExportFile() {
  return {
    version: '1.0',
    export_time: '2026-09-25 10:00:02',
    backup_type: 'auto_daily_10am',
    item_count: 6,
    category_count: 3,
    items: [
      { id: 1, name: 'JetBrains全家桶', category: '软件许可证', expire_date: '2026-11-17', remind_days: 30, note: '年度授权', created_at: '2026-07-20 00:00:00', updated_at: '2026-07-20 00:00:00', deleted: 0, used: 0, cost: 299.0, cost_cycle: 'yearly' },
      { id: 2, name: 'Netflix', category: '订阅服务', expire_date: '2026-7-5', remind_days: 7, note: '月度订阅', created_at: '2026-07-20 00:00:00', updated_at: '2026-07-20 00:00:00', deleted: 0, used: 1, cost: 15.0, cost_cycle: 'monthly' },
      { id: 3, name: '旧Claude Key', category: 'API Token', expire_date: '2026-09-03', remind_days: 7, note: '软删除条目', created_at: '2026-07-20 00:00:00', updated_at: '2026-07-20 00:00:00', deleted: 1, used: 0, cost: null, cost_cycle: null },
      { id: 4, name: '坏日期条目', category: '订阅服务', expire_date: '2026-02-30', remind_days: 7, note: '', created_at: '', updated_at: '', deleted: 0, used: 0, cost: null, cost_cycle: null },
      { id: 5, name: '', category: '订阅服务', expire_date: '2026-10-01', remind_days: 7, note: '', created_at: '', updated_at: '', deleted: 0, used: 0, cost: null, cost_cycle: null },
      { id: 6, name: '域名 yangjiaxi.com', category: '域名', expire_date: '2027-08-14', remind_days: 30, note: '万网', created_at: '2026-07-20 00:00:00', updated_at: '2026-07-20 00:00:00', deleted: 0, used: 0, cost: 50.0, cost_cycle: 'yearly' }
    ],
    categories: [
      { id: 1, name: '软件许可证', color: '#2196F3' },
      { id: 2, name: '订阅服务', color: '#9C27B0' },
      { id: 3, name: '域名', color: '#4CAF50' }
    ]
  };
}

test('规则校验拒绝非法的到期日、周期与金额', () => {
  const { ctx } = setup();
  const valid = { id: 'm1', name: 'A', expireDate: '2026-10-01', remindDays: 7, cost: 10, costCycle: 'monthly', used: false, status: 'active', categoryId: null };
  ctx.rules.validate(valid);
  for (const bad of [
    { ...valid, expireDate: '2026-02-30' },
    { ...valid, expireDate: '2026/10/01' },
    { ...valid, remindDays: 7.5 },
    { ...valid, remindDays: -1 },
    { ...valid, remindDays: 400 },
    { ...valid, cost: -5 },
    { ...valid, cost: 'abc' },
    { ...valid, costCycle: 'weekly' },
    { ...valid, status: 'archived' },
    { ...valid, used: 1 }
  ]) assert.throws(() => ctx.rules.validate(bad));
  assert.doesNotThrow(() => ctx.rules.validate({ ...valid, cost: null, costCycle: null, remindDays: 0, status: undefined, used: undefined }));
});

test('统计口径：仅未删除且未使用的条目计入支出', () => {
  const { ctx, db } = setup();
  const base = { id: 'm', name: 'x', expireDate: '2027-01-01', remindDays: 7, categoryId: null, note: '', used: false, status: 'active' };
  const stats = ctx.rules.stats([
    { ...base, id: 'a', cost: 30, costCycle: 'monthly' },
    { ...base, id: 'b', cost: 120, costCycle: 'yearly' },
    { ...base, id: 'c', cost: 60, costCycle: 'one_time' },
    { ...base, id: 'd', cost: 999, costCycle: 'monthly', used: true },
    { ...base, id: 'e', cost: 500, costCycle: 'yearly', status: 'deleted' },
    { ...base, id: 'f', cost: 12 }
  ]);
  assert.equal(stats.validCount, 4);
  assert.equal(stats.usedCount, 1);
  assert.equal(stats.deletedCount, 1);
  assert.equal(stats.monthly, 40); // 30 + 120/12
  assert.equal(stats.annual, 40 * 12 + 60);
  assert.equal(db.getMembershipStats().validCount, 0);
});

test('提醒窗口边界：到期当天、过期与已使用', () => {
  const { ctx } = setup('2026-09-02T04:00:00Z');
  const today = ctx.helpers.today();
  const upcoming = ctx.helpers.upcoming(30);
  const mk = overrides => ({ id: 'm', name: 'x', expireDate: upcoming[2], remindDays: 7, used: false, status: 'active', ...overrides });
  assert.equal(ctx.rules.daysUntil(today, today), 0);
  assert.equal(ctx.rules.daysUntil('2026-08-30', today), -3);
  assert.equal(ctx.rules.inRemindWindow(mk({})), true);          // 剩3天 ≤ 7
  assert.equal(ctx.rules.inRemindWindow(mk({ remindDays: 1 })), false);
  assert.equal(ctx.rules.inRemindWindow(mk({ expireDate: '2026-08-30' })), true); // 过期仍在窗口
  assert.equal(ctx.rules.inRemindWindow(mk({ used: true })), false);
  assert.equal(ctx.rules.inRemindWindow(mk({ status: 'deleted' })), false);
});

test('新用户与旧快照：不注入历史条目，老数据补默认分类', () => {
  const fresh = new Map();
  const first = setup('2026-09-02T04:00:00Z', fresh, false);
  assert.equal(first.db.memberships.length, 0);
  assert.equal(first.db.membershipCategories.length, 6);
  assert.ok(first.db.membershipCategories.some(c => c.name === '订阅服务'));
  assert.ok(!first.db.membershipCategories.some(c => c.name === 'DDL/截止日期'));

  // 旧 v2 快照（无会员键）读取后任务保留、会员为空且拿到默认分类
  const { storage } = setup();
  const legacyRaw = JSON.parse(storage.get('flowtask_v2'));
  delete legacyRaw.memberships;
  delete legacyRaw.membershipCategories;
  const legacy = JSON.stringify(legacyRaw);
  const page2 = setup('2026-09-02T04:00:00Z', new Map([['flowtask_v2', legacy]]));
  assert.equal(page2.db.tasks.length, legacyRaw.tasks.length);
  assert.equal(page2.db.memberships.length, 0);
  assert.equal(page2.db.membershipCategories.length, 6);
});

test('CRUD：新增、更新、复制、软删除、恢复、彻底删除、已使用、续费', () => {
  const { db, storage } = setup();
  const added = db.addMembership({ name: 'JetBrains', expireDate: '2026-11-17', remindDays: 30, cost: 299, costCycle: 'yearly' });
  assert.ok(added.id);
  assert.equal(db.memberships.length, 1);
  assert.equal(JSON.parse(storage.get('flowtask_v2')).memberships.length, 1, '备份中应包含会员数据');

  db.updateMembership(added.id, { cost: 199 });
  assert.equal(db.memberships[0].cost, 199);

  const copy = db.copyMembership(added.id);
  assert.equal(copy.name, 'JetBrains (副本)');
  assert.notEqual(copy.id, added.id);
  assert.equal(db.memberships.length, 2);

  db.deleteMembership(copy.id);
  assert.equal(db.memberships.find(m => m.id === copy.id).status, 'deleted');
  assert.equal(db.getMembershipStats().validCount, 1);
  assert.throws(() => db.purgeMembership(added.id), /回收站/); // 进行中条目不能彻底删除

  db.restoreMembership(copy.id);
  assert.equal(db.memberships.find(m => m.id === copy.id).status, 'active');
  db.deleteMembership(copy.id);
  db.purgeMembership(copy.id);
  assert.equal(db.memberships.length, 1);

  db.toggleMembershipUsed(added.id);
  assert.equal(db.memberships[0].used, true);
  assert.equal(db.getMembershipStats().validCount, 0);
  db.toggleMembershipUsed(added.id);
  assert.equal(db.memberships[0].used, false);

  const renewed = db.renewMembership(added.id); // yearly → +12 个月
  assert.equal(renewed.expireDate, '2027-11-17');

  // 重载后仍在
  const re = setup('2026-09-02T04:00:00Z', storage);
  assert.equal(re.db.memberships[0].name, 'JetBrains');
  assert.equal(re.db.memberships[0].expireDate, '2027-11-17');
});

test('损坏的会员字段在读取时被修复而非锁死保存', () => {
  const { db, storage } = setup();
  db.addMembership({ name: 'A', expireDate: '2026-12-01' });
  const raw = JSON.parse(storage.get('flowtask_v2'));
  raw.memberships[0].cost = 'abc';
  raw.memberships[0].costCycle = 'weekly';
  raw.memberships[0].used = 1;
  raw.memberships[0].name = '';
  storage.set('flowtask_v2', JSON.stringify(raw));
  const page2 = setup('2026-09-02T04:00:00Z', storage);
  const m = page2.db.memberships[0];
  assert.equal(m.cost, null);
  assert.equal(m.costCycle, null);
  assert.equal(m.used, true);
  assert.equal(m.name, '未命名会员');
  page2.db.updateMembership(m.id, { note: 'still editable' }); // 不应抛错
  assert.equal(page2.db.memberships[0].note, 'still editable');
});

test('多标签页合并：会员按 id 合并，不互相覆盖', () => {
  const { db, storage } = setup();
  const pageB = setup('2026-09-02T04:00:00Z', storage);
  const memA = db.addMembership({ name: '来自A页', expireDate: '2026-10-01' });
  pageB.db.addTask({ title: '来自B页的任务' });
  const re = setup('2026-09-02T04:00:00Z', storage);
  assert.equal(re.db.memberships.some(m => m.id === memA.id), true, 'A 页新增会员丢失');
  assert.equal(re.db.tasks.some(t => t.title === '来自B页的任务'), true, 'B 页新增任务丢失');
});

test('validateData 拒绝非法会员行', () => {
  const { db } = setup();
  const data = JSON.parse(JSON.stringify(db._data));
  data.memberships = [{ id: 'bad1', name: '', expireDate: '2026-01-01', remindDays: 7 }];
  assert.throws(() => db.validateData(data), /名称/);
  data.memberships = [{ id: 'bad2', name: 'x', expireDate: '2026-01-01', remindDays: 7, costCycle: 'weekly' }];
  assert.throws(() => db.validateData(data), /周期/);
  data.memberships = [{ id: 'bad3', name: 'x', expireDate: '2026-13-01', remindDays: 7 }];
  assert.throws(() => db.validateData(data), /日期/);
});

test('导入预览：识别原项目格式、标记重复与跳过、归一化日期与分类', () => {
  const { ctx, db } = setup();
  db.addMembership({ name: 'JetBrains全家桶', expireDate: '2026-11-17', remindDays: 30, cost: 299, costCycle: 'yearly' });
  const preview = ctx.importer.buildPreview(legacyExportFile(), db.memberships, db.membershipCategories);
  // 6 条记录：1 条与现有重复，1 条坏日期跳过，1 条无名称跳过
  assert.equal(preview.entries.length, 4);
  assert.equal(preview.skipped.length, 2);
  const dup = preview.entries.find(en => en.item.name === 'JetBrains全家桶');
  assert.equal(dup.duplicate, true, '同名同日期应判为重复');
  const netflix = preview.entries.find(en => en.item.name === 'Netflix');
  assert.equal(netflix.item.expireDate, '2026-07-05', '非零填充日期应归一化');
  assert.equal(netflix.item.used, true);
  const claude = preview.entries.find(en => en.item.name === '旧Claude Key');
  assert.equal(claude.item.status, 'deleted');
  // 分类：软件许可证/订阅服务/域名 均在默认字典中；文件里的「API Token」与默认「API / Token」不同名，将新建
  assert.equal(preview.newCategories.map(c => c.name).join(','), 'API Token');

  assert.throws(() => ctx.importer.buildPreview({ foo: 1 }, [], []), /未找到/);
  assert.throws(() => ctx.importer.buildPreview({ items: 'x' }, [], []), /未找到|格式/);
});

test('应用导入：默认跳过重复，合并写入且不影响现有任务；重复应用被拒绝', async () => {
  const { db, ctx, storage } = setup();
  const taskBefore = db.tasks.length;
  const existing = db.addMembership({ name: 'JetBrains全家桶', expireDate: '2026-11-17', remindDays: 30, cost: 299, costCycle: 'yearly' });
  const preview = ctx.importer.buildPreview(legacyExportFile(), db.memberships, db.membershipCategories);
  const result = db.applyMembershipImport(preview, {});
  assert.equal(result.imported, 3, 'Netflix + 域名 + 旧Claude(进回收站)；重复的JetBrains 被跳过');
  assert.equal(result.duplicatesSkipped, 1);
  assert.equal(result.categoriesCreated, 1);
  assert.equal(db.memberships.length, 4); // existing + 3
  assert.equal(db.memberships.filter(m => m.status === 'deleted').length, 1, '软删除条目应进入回收站');
  assert.equal(db.tasks.length, taskBefore, '导入不得影响现有任务');
  const apiCat = db.membershipCategories.find(c => c.name === 'API Token');
  assert.ok(apiCat, '新分类应已创建');
  assert.equal(db.memberships.find(m => m.name === '旧Claude Key').categoryId, apiCat.id);
  assert.equal(db.memberships.find(m => m.name === '域名 yangjiaxi.com').categoryId, db.membershipCategories.find(c => c.name === '域名').id, '默认字典中的同名分类应被复用');
  assert.equal(db.memberships.find(m => m.name === 'JetBrains全家桶').id, existing.id, '重复项不得生成第二条');
  // 持久化 + 重载
  const re = setup('2026-09-02T04:00:00Z', storage);
  assert.equal(re.db.memberships.length, 4);
  // 同一预览不能应用两次
  assert.throws(() => re.db.applyMembershipImport(preview, {}), /应用过/);
});

test('应用导入：包含重复与排除回收站的选项生效', () => {
  const { db, ctx } = setup();
  db.addMembership({ name: 'JetBrains全家桶', expireDate: '2026-11-17', remindDays: 30 });
  const preview = ctx.importer.buildPreview(legacyExportFile(), db.memberships, db.membershipCategories);
  const result = db.applyMembershipImport(preview, { includeDuplicates: true, includeDeleted: false });
  assert.equal(result.imported, 3, '重复JetBrains + Netflix + 域名（排除回收站的Claude）');
  assert.equal(db.memberships.filter(m => m.status === 'deleted').length, 0);
  assert.equal(db.memberships.filter(m => m.name === 'JetBrains全家桶').length, 2, 'includeDuplicates 应写入第二条');
});

test('会员签到关联周期事项：创建一次且不可重复创建', () => {
  const { db } = setup();
  const mem = db.addMembership({ name: 'MIMO', expireDate: '2026-10-31', remindDays: 3 });
  const rem = db.linkMembershipCheckin(mem.id);
  assert.equal(rem.title, '会员签到：MIMO');
  assert.equal(rem.membershipId, mem.id);
  assert.equal(rem.endDate, '2026-10-31');
  assert.equal(db.reminders.length, db._exampleData().reminders.length + 1);
  assert.throws(() => db.linkMembershipCheckin(mem.id), /已有对应的周期事项/);
  const expired = db.addMembership({ name: '旧Key', expireDate: '2026-08-01' });
  assert.throws(() => db.linkMembershipCheckin(expired.id), /已过期/);
});

test('整库 JSON 导入：文件缺会员键时保留现有会员，含会员键时替换', async () => {
  const { db, ctx, storage } = setup();
  const mem = db.addMembership({ name: '保留我', expireDate: '2026-12-01' });
  const fileWithout = JSON.stringify({ tasks: [], deletedTasks: [], projects: [], reminders: [], deadlines: [] });
  await ctx.importData(fileWithout);
  assert.equal(ctx.db.memberships.some(m => m.id === mem.id), true, '整库导入丢失了会员数据');
  assert.equal(ctx.db.membershipCategories.length, 6, '分类字典应保留');

  const fileWith = JSON.stringify({
    tasks: [], deletedTasks: [], projects: [], reminders: [], deadlines: [],
    membershipCategories: [{ id: 'c1', name: '导入分类', color: '#7c6af7', createdAt: '2026-09-01T00:00:00.000Z' }],
    memberships: [{ id: 'm9', name: '导入的会员', expireDate: '2027-01-01', remindDays: 7, note: '', cost: 10, costCycle: 'monthly', used: false, status: 'active', createdAt: '2026-09-01T00:00:00.000Z', updatedAt: '2026-09-01T00:00:00.000Z', order: 0, categoryId: 'c1' }]
  });
  await ctx.importData(fileWith);
  assert.equal(ctx.db.memberships.length, 1);
  assert.equal(ctx.db.memberships[0].name, '导入的会员');
  assert.equal(ctx.db.membershipCategories.map(c => c.name).includes('保留我') === false, true);
});

// ---- 主库（IndexedDB 事务库）路径：写入持久化、currentRaw 备份原文包含会员、双页合并 ----
const primarySource = ['../src/storage/primary.js', '../src/storage/checkpoints.js']
  .map(path => fs.readFileSync(new URL(path, import.meta.url), 'utf8')).join('\n') + '\n' + source;

async function primaryPage(factory = new IDBFactory(), storage = new Map()) {
  const context = vm.createContext({
    indexedDB: factory, crypto: webcrypto, structuredClone,
    console: { warn() {} },
    document: { addEventListener() {} },
    localStorage: {
      getItem: key => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, String(value)),
      removeItem: key => storage.delete(key)
    }
  });
  vm.runInContext(primarySource + `
    globalThis.api = { db: DB, store: PrimaryStore };
    showToast = () => {};
    renderTasks = renderProjects = () => {};
  `, context);
  await context.api.db.loadPrimary();
  return { ...context.api, ctx: context, factory, storage };
}

test('主库路径：会员写入持久化，备份原文包含最新会员数据', async () => {
  const p = await primaryPage();
  const mem = await p.db.write('addMembership', { name: '主库会员', expireDate: '2026-12-01', remindDays: 7, cost: 30, costCycle: 'monthly' });
  await p.db.write('toggleMembershipUsed', mem.id);
  await p.db.write('toggleMembershipUsed', mem.id);

  // 备份读取的是最新数据：currentRaw 即 DailyBackupManager.performBackup 的数据来源
  const raw = await p.db.currentRaw();
  const snapshot = JSON.parse(raw);
  assert.equal(snapshot.memberships.length, 1);
  assert.equal(snapshot.memberships[0].name, '主库会员');
  assert.equal(snapshot.memberships[0].used, false);
  assert.ok(Array.isArray(snapshot.membershipCategories) && snapshot.membershipCategories.length === 6);

  // 重新打开页面：数据仍在
  const q = await primaryPage(p.factory, p.storage);
  assert.equal(q.db.memberships[0].name, '主库会员');
  assert.equal(q.db.membershipCategories.length, 6);
});

test('主库路径：旧 v2 数据迁移后会员为空、默认分类就位，双页互不覆盖', async () => {
  const legacyRaw = JSON.stringify({ tasks: [{ id: 't1', title: '旧任务', status: 'active', subtasks: [] }], projects: [], reminders: [], deadlines: [], meta: { version: 2 } });
  const storage = new Map([['flowtask_v2', legacyRaw]]);
  const p = await primaryPage(new IDBFactory(), storage);
  assert.equal(p.db.memberships.length, 0);
  assert.equal(p.db.membershipCategories.length, 6);

  const mem = await p.db.write('addMembership', { name: 'A页会员', expireDate: '2026-12-01' });
  const q = await primaryPage(p.factory, storage);
  await q.db.write('addTask', { title: 'B页任务' });
  const r = await primaryPage(p.factory, storage);
  assert.equal(r.db.memberships.some(m => m.id === mem.id), true);
  assert.equal(r.db.tasks.some(t => t.title === 'B页任务'), true);
  assert.equal(r.db.membershipCategories.length, 6, '默认分类不应重复叠加');
});

test('续费按月末截断并保留续费日，闰年与手动改期也正确', () => {
  const { db } = setup();
  const m = db.addMembership({ name: '月末', expireDate: '2027-01-31', costCycle: 'monthly' });
  assert.equal(db.renewMembership(m.id).expireDate, '2027-02-28');
  assert.equal(db.renewMembership(m.id).expireDate, '2027-03-31');
  db.updateMembership(m.id, { expireDate: '2027-04-15' });
  assert.equal(db.renewMembership(m.id).expireDate, '2027-05-15');
  const leap = db.addMembership({ name: '闰日', expireDate: '2028-02-29', costCycle: 'yearly' });
  assert.equal(db.renewMembership(leap.id).expireDate, '2029-02-28');
  assert.equal(db.renewMembership(leap.id, 36).expireDate, '2032-02-29');
});

test('月份分布在月末仍覆盖十二个连续且唯一的月份', () => {
  const { ctx, db } = setup('2027-01-31T04:00:00Z');
  db.addMembership({ name: '二月到期', expireDate: '2027-02-15' });
  const els = new Map();
  ctx.document.getElementById = id => { if (!els.has(id)) els.set(id, {}); return els.get(id); };
  vm.runInContext('renderMembershipCharts()', ctx);
  const html = els.get('membership-timeline-chart').innerHTML;
  const months = [...html.matchAll(/title="(\d{4}-\d{2})：到期 (\d+) 个"/g)];
  assert.equal(months.length, 12);
  assert.equal(new Set(months.map(m => m[1])).size, 12);
  assert.equal(months.find(m => m[1] === '2027-02')[2], '1');
});

test('FlowTask会员导入保留分类映射，坏金额修复保留原文', () => {
  const { db, ctx } = setup();
  const preview = ctx.importer.buildPreview({
    memberships: [{ id: 'old', name: '分类测试', categoryId: 'c1', expireDate: '2027-01-01', remindDays: 7 }],
    membershipCategories: [{ id: 'c1', name: '自建分类', color: '#123456' }]
  }, db.memberships, db.membershipCategories);
  db.applyMembershipImport(preview);
  assert.equal(db.membershipCategoryLabel(db.memberships[0]).name, '自建分类');
  const raw = JSON.parse(JSON.stringify(db._data));
  delete raw.recoveryRecords;
  raw.memberships[0].cost = 'bad-cost'; raw.memberships[0].costCycle = 'weekly';
  const recovered = db.readSnapshot(JSON.stringify(raw));
  assert.equal(recovered.memberships[0].cost, null);
  assert.ok(recovered.recoveryRecords.some(r => r.kind === 'memberships' && r.original.cost === 'bad-cost' && r.original.costCycle === 'weekly'));
});

test('会员导入事务中止后预览不变，可重试且成功后不能再次应用', async () => {
  const p = await primaryPage();
  const draft = vm.runInContext(`MembershipImport.buildPreview({items:[{name:'事务导入',expire_date:'2027-01-01',category:'测试'}]},DB.memberships,DB.membershipCategories)`, p.ctx);
  const before = JSON.stringify(draft);
  const put = IDBObjectStore.prototype.put;
  IDBObjectStore.prototype.put = function (...args) {
    const request = put.apply(this,args); if (this.name === 'state') this.transaction.abort(); return request;
  };
  try { await assert.rejects(p.db.write('applyMembershipImport', draft)); }
  finally { IDBObjectStore.prototype.put = put; }
  assert.equal(p.db.memberships.length, 0);
  assert.equal(JSON.stringify(draft), before);
  await p.db.write('applyMembershipImport', draft);
  assert.equal(p.db.memberships.length, 1);
  await assert.rejects(p.db.write('applyMembershipImport', draft, { includeDuplicates: true }), /应用过/);
});

test('同时导入相同文件的旧页面拒绝提交，避免默认去重失效', async () => {
  const p = await primaryPage(); const q = await primaryPage(p.factory, p.storage);
  const draft = vm.runInContext(`MembershipImport.buildPreview({items:[{name:'并发导入',expire_date:'2027-01-01'}]},[],[])`, p.ctx);
  await p.db.write('applyMembershipImport', draft);
  const otherDraft = vm.runInContext(`MembershipImport.buildPreview({items:[{name:'并发导入',expire_date:'2027-01-01'}]},[],[])`, q.ctx);
  await assert.rejects(q.db.write('applyMembershipImport', otherDraft), /变化/);
  assert.equal((await primaryPage(p.factory,p.storage)).db.memberships.length, 1);
});

test('两页同时转签到仅一条成功；已使用或已删除会员不能创建签到', async () => {
  const p = await primaryPage();
  const m = await p.db.write('addMembership', {name:'唯一签到',expireDate:'2099-01-01'});
  const q = await primaryPage(p.factory,p.storage);
  await p.db.write('linkMembershipCheckin',m.id);
  await assert.rejects(q.db.write('linkMembershipCheckin',m.id), /变化/);
  assert.equal((await primaryPage(p.factory,p.storage)).db.reminders.filter(r=>r.membershipId===m.id).length,1);
  const used = await p.db.write('addMembership',{name:'已使用',expireDate:'2099-01-01',used:true});
  await assert.rejects(p.db.write('linkMembershipCheckin',used.id), /进行中/);
});

test('会员改期默认保留签到；显式同步在同一事务内保留频率、暂停与历史', async () => {
  const p = await primaryPage();
  const m = await p.db.write('addMembership',{name:'同步日期',expireDate:'2099-01-01'});
  const rem = await p.db.write('linkMembershipCheckin',m.id);
  const today = vm.runInContext('getTodayStr()',p.ctx);
  await p.db.write('setReminderRecord',rem.id,today,'done');
  await p.db.write('updateReminder',rem.id,{isActive:false,frequency:'weekdays'});
  await p.db.write('updateMembership',m.id,{expireDate:'2099-02-01'});
  assert.equal(p.db.reminders[0].endDate,'2099-01-01');
  const commit=p.store.commit;p.store.commit=async()=>{throw Error('abort sync');};
  try { await assert.rejects(p.db.write('updateMembership',m.id,{expireDate:'2099-03-01'},{syncCheckin:true})); }
  finally {p.store.commit=commit;}
  assert.equal(p.db.memberships[0].expireDate,'2099-02-01');
  assert.equal(p.db.reminders[0].endDate,'2099-01-01');
  await p.db.write('updateMembership',m.id,{expireDate:'2099-03-01'},{syncCheckin:true});
  assert.equal(p.db.reminders[0].endDate,'2099-03-01');
  assert.equal(p.db.reminders[0].isActive,false);
  assert.equal(p.db.reminders[0].frequency,'weekdays');
  assert.equal(p.db.reminders[0].records[today].status,'done');
  await assert.rejects(p.db.write('updateMembership',m.id,{expireDate:'2000-01-01'},{syncCheckin:true}),/开始日期/);
});

test('编辑会员新建分类保留所选颜色', () => {
  const { db } = setup();
  const m=db.addMembership({name:'颜色',expireDate:'2027-01-01'});
  db.updateMembership(m.id,{categoryName:'新的分类',categoryColor:'#ec4899'});
  assert.equal(db.membershipCategoryLabel(db.memberships[0]).color,'#ec4899');
});

test('会员模块导出再导入保留分类、历史时间和月末续费日', () => {
  const { db, ctx }=setup();
  const m=db.addMembership({name:'往返',expireDate:'2027-01-31',costCycle:'monthly',categoryName:'往返分类'});
  db.renewMembership(m.id);
  const original=JSON.parse(JSON.stringify(db.memberships[0]));
  vm.runInContext('downloadSnapshot = raw => { globalThis.exported = JSON.parse(raw); }; exportMembershipsJSON();',ctx);
  const next=setup('2026-10-20T04:00:00Z',new Map(),false);
  const preview=next.ctx.importer.buildPreview(ctx.exported,[],[]);
  next.db.applyMembershipImport(preview);
  const restored=next.db.memberships[0];
  assert.equal(restored.createdAt,original.createdAt);
  assert.equal(restored.updatedAt,original.updatedAt);
  assert.equal(restored.renewalDay,31);
  assert.equal(next.db.membershipCategoryLabel(restored).name,'往返分类');
  assert.equal(next.db.renewMembership(restored.id).expireDate,'2027-03-31');
});
