import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import { IDBFactory } from 'fake-indexeddb';
import { readAppSource } from './helpers/app-source.mjs';

// Minimal DOM fixture: exercise the real event handlers and rendering against
// an isolated IndexedDB. Layout and native browser behavior need a browser check.
async function page(storage = new Map(), indexedDB = new IDBFactory()) {
  const elements = new Map();
  function element(id) {
    if (!elements.has(id)) {
      let html = '';
      const listeners = new Map(), queries = new Map();
      elements.set(id, {
        id, value: '', textContent: '', checked: false, hidden: false,
        dataset: {}, style: { display: 'none' }, children: [], attributes: {}, className: '',
        focus() { context.document.activeElement = this; },
        classList: { add() {}, remove() {}, toggle() {} },
        get innerHTML() { return html; },
        set innerHTML(value) { html = value; this.children = []; queries.clear(); },
        setAttribute(key, value) { this.attributes[key] = value; },
        appendChild(child) { this.children.push(child); },
        addEventListener(type, callback) { listeners.set(type, callback); },
        async emit(type) { await listeners.get(type)?.({ target: this }); },
        querySelector(selector) {
          if (!queries.has(selector)) queries.set(selector, element(`${id} ${selector}`));
          return queries.get(selector);
        },
        querySelectorAll(selector) {
          if (selector === '[data-reminder-membership]') {
            if (!queries.has(selector)) queries.set(selector,
              [...html.matchAll(/data-reminder-membership="([^"]+)"/g)].map((match, i) => {
                const button = element(`${id} reminder-${i}`);
                button.dataset.reminderMembership = match[1];
                return button;
              }));
            return queries.get(selector);
          }
          if (selector !== '[data-import-more]') return [];
          if (!queries.has(selector)) queries.set(selector,
            [...html.matchAll(/data-import-more="([^"]+)"/g)].map((match, i) => {
              const button = element(`${id} more-${i}`);
              button.dataset.importMore = match[1];
              return button;
            }));
          return queries.get(selector);
        }
      });
    }
    return elements.get(id);
  }
  const messages = [], confirmations = [];
  const context = vm.createContext({
    console, Date, crypto: webcrypto, indexedDB,
    structuredClone, setTimeout, clearTimeout,
    document: {
      addEventListener() {}, getElementById: element,
      createElement: () => element(`generated-${elements.size}`),
      querySelectorAll: selector => selector === '.cmd-overlay'
        ? [...elements.values()].filter(el => /(?:overlay|modal)$/.test(el.id)) : []
    },
    localStorage: {
      getItem: key => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, String(value)),
      removeItem: key => storage.delete(key)
    },
    confirm: message => { confirmations.push(message); return true; },
    FileReader: class { readAsText(text) { this.onload({ target: { result: text } }); } },
    messages
  });
  const primary = fs.readFileSync(new URL('../src/storage/primary.js', import.meta.url), 'utf8');
  vm.runInContext(primary + '\n' + readAppSource() + `
    globalThis.api = { db: DB, importer: MembershipImport, store: PrimaryStore,
      render: renderMembershipsView, visible: getVisibleMemberships,
      importFile: handleMembershipImportFile, confirmImport: confirmMembershipImportApply,
      notify: notifyMembershipReminders, closePopup: closeMembershipReminderPopup,
      setToday: day => { getTodayStr = () => day; } };
    showToast = message => messages.push(message);
    updateStorageNotice = updateBadges = () => {};
    State.currentView = 'memberships';
    bindMembershipUI();
  `, context);
  await context.api.db.loadPrimary();
  return { ...context.api, context, element, messages, confirmations, storage };
}

test('daily popup uses individual reminder windows, sorts expiry dates and excludes used/deleted items', async () => {
  const p = await page();
  p.setToday('2026-10-02');
  for (const data of [
    { name: '明天到期', expireDate: '2026-10-03', remindDays: 1 },
    { name: '<已过期>', expireDate: '2026-10-01' },
    { name: '今天到期', expireDate: '2026-10-02', remindDays: 0 },
    { name: '提醒边界', expireDate: '2026-10-12', remindDays: 10 },
    { name: '尚未提醒', expireDate: '2026-10-13', remindDays: 10 },
    { name: '零天提前', expireDate: '2026-10-03', remindDays: 0 },
    { name: '已使用', expireDate: '2026-10-01', used: true },
    { name: '已删除', expireDate: '2026-10-01', status: 'deleted' }
  ]) await p.db.write('addMembership', data);
  const before = JSON.stringify(p.db._data);
  p.notify();
  assert.equal(p.element('membership-reminder-overlay').style.display, 'flex');
  assert.equal(p.element('membership-reminder-summary').textContent, '2026-10-02 · 4 项需要关注，其中 1 项已过期');
  const list = p.element('membership-reminder-list').innerHTML;
  assert.match(list, /&lt;已过期&gt;.*已过期 1 天/s);
  assert.match(list, /今天到期.*今天到期/s);
  assert.match(list, /明天到期.*剩余 1 天/s);
  assert.match(list, /提醒边界.*剩余 10 天/s);
  assert.doesNotMatch(list, /尚未提醒|零天提前|已使用|已删除|<已过期>/);
  assert.ok(list.indexOf('&lt;已过期&gt;') < list.indexOf('今天到期'));
  assert.ok(list.indexOf('今天到期') < list.indexOf('明天到期'));
  assert.equal(p.context.document.activeElement.id, 'btn-view-membership-reminders');
  assert.equal(JSON.stringify(p.db._data), before, 'displaying reminders must not mutate membership data');
});

test('popup does not repeat after dismissal or reload on the same day, and returns next day', async () => {
  const p = await page();
  p.setToday('2026-10-02');
  await p.db.write('addMembership', { name: '待续费', expireDate: '2026-10-03' });
  p.notify();
  await p.element('btn-dismiss-membership-reminder').emit('click');
  p.notify();
  assert.equal(p.element('membership-reminder-overlay').style.display, 'none');
  const q = await page(p.storage, p.context.indexedDB);
  q.setToday('2026-10-02');
  q.notify();
  assert.equal(q.element('membership-reminder-overlay').style.display, 'none');
  q.setToday('2026-10-03');
  q.notify();
  assert.equal(q.element('membership-reminder-overlay').style.display, 'flex');
  assert.match(q.element('membership-reminder-list').innerHTML, /今天到期/);
});

test('no reminders, background page and open dialogs do not consume the daily popup', async () => {
  const p = await page();
  p.setToday('2026-10-02');
  p.notify();
  assert.equal(p.storage.has('flowtask_membership_reminder_day'), false);
  await p.db.write('addMembership', { name: '待提醒', expireDate: '2026-10-02' });
  for (const id of ['membership-modal', 'daily-checkin-overlay', 'cmd-overlay']) {
    p.element(id).style.display = 'flex';
    p.notify();
    assert.equal(p.element('membership-reminder-overlay').style.display, 'none');
    assert.equal(p.storage.has('flowtask_membership_reminder_day'), false);
    p.element(id).style.display = 'none';
  }
  p.context.document.hidden = true;
  p.notify();
  assert.equal(p.storage.has('flowtask_membership_reminder_day'), false);
  p.context.document.hidden = false;
  p.notify();
  assert.equal(p.element('membership-reminder-overlay').style.display, 'flex');
});

test('reminder rows open the selected membership and refreshed/renewed items leave the popup', async () => {
  const p = await page();
  p.setToday('2026-10-02');
  const item = await p.db.write('addMembership', { name: '待处理', expireDate: '2026-10-02' });
  p.notify();
  await p.element('membership-reminder-list').querySelectorAll('[data-reminder-membership]')[0].emit('click');
  assert.equal(p.element('membership-reminder-overlay').style.display, 'none');
  assert.equal(p.element('membership-modal').style.display, 'flex');
  assert.equal(p.element('membership-name-input').value, '待处理');
  p.element('membership-modal').style.display = 'none';
  p.setToday('2026-10-03');
  p.notify();
  assert.equal(p.element('membership-reminder-overlay').style.display, 'flex');
  await p.db.write('updateMembership', item.id, { expireDate: '2027-01-01' });
  p.notify();
  assert.equal(p.element('membership-reminder-overlay').style.display, 'none');
});

test('disabled local storage still suppresses repeated popups in the current page', async () => {
  const p = await page();
  p.setToday('2026-10-02');
  await p.db.write('addMembership', { name: '待续费', expireDate: '2026-10-02' });
  p.context.localStorage.getItem = p.context.localStorage.setItem = () => { throw Error('storage disabled'); };
  p.notify();
  assert.equal(p.element('membership-reminder-overlay').style.display, 'flex');
  p.closePopup();
  p.notify();
  assert.equal(p.element('membership-reminder-overlay').style.display, 'none');
  p.setToday('2026-10-03');
  p.notify();
  assert.equal(p.element('membership-reminder-overlay').style.display, 'flex');
});

for (const [status, expected] of [
  ['active', [1, 1, 0, 0]], ['used', [1, 0, 1, 0]],
  ['all', [2, 1, 1, 0]], ['deleted', [2, 1, 0, 1]]
]) test(`category counts and rendered cards agree for status ${status}`, async () => {
  const p = await page();
  const [a, b] = p.db.membershipCategories;
  for (const data of [
    { name: '进行中', categoryId: a.id }, { name: '已使用', categoryId: b.id, used: true },
    { name: '已删除', categoryId: a.id, status: 'deleted' },
    { name: '未分类已删除', status: 'deleted' }
  ]) await p.db.write('addMembership', { expireDate: '2099-01-01', ...data });
  p.element('membership-status-filter').value = status;
  await p.element('membership-status-filter').emit('change');
  const buttons = p.element('membership-cat-filters').children;
  const counts = [buttons[0], buttons[1], buttons[2], buttons.find(b => b.textContent.startsWith('未分类'))]
    .map(b => b ? Number(b.textContent.match(/\((\d+)\)/)[1]) : 0);
  assert.deepEqual(counts, expected);
  for (const button of buttons) {
    await button.emit('click');
    const count = Number(button.textContent.match(/\((\d+)\)/)[1]);
    assert.equal(p.visible().length, count);
    assert.equal(p.element('memberships-grid').children.length, count);
  }
});

test('deleting the selected category returns to all and keeps its memberships', async () => {
  const p = await page();
  const category = p.db.membershipCategories[0];
  const item = await p.db.write('addMembership', { name: '分类删除保留', categoryId: category.id, expireDate: '2099-01-01' });
  p.render();
  await p.element('membership-cat-filters').children[1].emit('click');
  await p.element('membership-category-list').children[0].querySelector('button').emit('click');
  assert.equal(p.db.memberships.find(m => m.id === item.id).categoryId, null);
  assert.equal(p.visible().length, 1);
  assert.equal(p.element('membership-cat-filters').children[0].attributes['aria-pressed'], 'true');
  assert.ok(p.element('membership-cat-filters').children.some(b => b.textContent === '未分类 (1)'));
});

test('switching away from an unavailable uncategorized filter selects all', async () => {
  const p = await page();
  await p.db.write('addMembership', { name: '回收站未分类', expireDate: '2099-01-01', status: 'deleted' });
  p.element('membership-status-filter').value = 'deleted';
  await p.element('membership-status-filter').emit('change');
  await p.element('membership-cat-filters').children.at(-1).emit('click');
  p.element('membership-status-filter').value = 'active';
  await p.element('membership-status-filter').emit('change');
  assert.equal(p.element('membership-cat-filters').children[0].attributes['aria-pressed'], 'true');
  assert.equal(p.element('membership-cat-filters').children[0].textContent, '全部 (0)');
});

const importItem = (name, extra = {}) => ({ name, expire_date: '2099-01-01', ...extra });
const previewGroup = (p, name) => p.element('membership-import-sections').innerHTML
  .match(new RegExp(`<details class="membership-import-group ${name}"[\\s\\S]*?</details>`))?.[0] || '';

for (const [includeDuplicates, includeDeleted, expected, recycle] of [
  [false, true, 3, 1], [false, false, 2, 0], [true, true, 6, 2], [true, false, 4, 0]
]) test(`import options duplicates=${includeDuplicates}, deleted=${includeDeleted} agree from preview to commit`, async () => {
  const p = await page();
  await p.db.write('addMembership', { name: '现有', expireDate: '2099-01-01' });
  p.importFile(JSON.stringify({ items: [
    importItem('现有'), importItem('新增'), importItem('新增'),
    importItem('回收站', { deleted: 1 }), importItem('现有', { deleted: 1 }),
    importItem('已使用', { used: 1 }), importItem('')
  ] }));
  assert.match(p.element('membership-import-summary').textContent, /待导入 3 条/);
  const before = vm.runInContext('JSON.stringify(membershipImportPreview)', p.context);
  for (const [id, checked] of [['dup', includeDuplicates], ['deleted', includeDeleted]]) {
    p.element(`membership-import-include-${id}`).checked = checked;
    await p.element(`membership-import-include-${id}`).emit('change');
  }
  assert.equal(p.element('membership-import-include-dup').checked, includeDuplicates);
  assert.equal(p.element('membership-import-include-deleted').checked, includeDeleted);
  assert.match(p.element('membership-import-summary').textContent,
    new RegExp(`共 7 条记录，待导入 ${expected} 条（其中 ${recycle} 条将进入回收站）`));
  assert.equal((previewGroup(p, 'valid').match(/<li>/g) || []).length, expected);
  assert.equal(p.element('btn-confirm-membership-import').textContent, `确认导入（${expected} 条）`);
  assert.equal(vm.runInContext('JSON.stringify(membershipImportPreview)', p.context), before);
  await p.element('btn-confirm-membership-import').emit('click');
  assert.match(p.confirmations.at(-1), new RegExp(`确认导入 ${expected} 条会员记录`));
  assert.equal(p.db.memberships.length, expected + 1);
  assert.equal(p.db.memberships.filter(m => m.status === 'deleted').length, recycle);
  assert.match(p.messages.at(-1), new RegExp(`已导入 ${expected} 条会员`));
  await p.db.loadPrimary();
  assert.equal(p.db.memberships.length, expected + 1, 'committed imports survive reloading the primary store');
});

test('large import previews show the true total and expand past 100 without changing options', async () => {
  const p = await page();
  const file = JSON.stringify({ items: Array.from({ length: 205 }, (_, i) => importItem(`<会员${i + 1}>`)) });
  p.importFile(file);
  assert.match(previewGroup(p, 'valid'), /将导入的条目（205）/);
  assert.match(previewGroup(p, 'valid'), /已显示 100 \/ 205 条/);
  assert.equal((previewGroup(p, 'valid').match(/<li>/g) || []).length, 100);
  p.element('membership-import-include-deleted').checked = false;
  await p.element('membership-import-include-deleted').emit('change');
  for (const count of [200, 205]) {
    await p.element('membership-import-sections').querySelectorAll('[data-import-more]')[0].emit('click');
    assert.match(previewGroup(p, 'valid'), new RegExp(`已显示 ${count} / 205 条`));
    assert.equal((previewGroup(p, 'valid').match(/<li>/g) || []).length, count);
    assert.equal(p.element('membership-import-include-deleted').checked, false);
  }
  assert.match(previewGroup(p, 'valid'), /&lt;会员205&gt;/);
  assert.doesNotMatch(previewGroup(p, 'valid'), /data-import-more|<会员/);
  assert.equal(p.element('btn-confirm-membership-import').textContent, '确认导入（205 条）');
  p.importFile(file);
  assert.match(previewGroup(p, 'valid'), /已显示 100 \/ 205 条/);
  assert.equal(p.element('membership-import-include-deleted').checked, true, 'new files reset defaults');
  await p.confirmImport();
  assert.equal(p.db.memberships.length, 205, 'pagination must not limit import size');
});

test('failed import retains the selected options and preview for one successful retry', async () => {
  const p = await page();
  p.importFile(JSON.stringify({ items: [importItem('重复'), importItem('重复'), importItem('回收站', { deleted: 1 })] }));
  p.element('membership-import-include-dup').checked = true;
  await p.element('membership-import-include-dup').emit('change');
  p.element('membership-import-include-deleted').checked = false;
  await p.element('membership-import-include-deleted').emit('change');
  const before = p.element('membership-import-sections').innerHTML;
  const commit = p.store.commit;
  p.store.commit = async () => { throw Error('模拟保存失败'); };
  await p.confirmImport();
  p.store.commit = commit;
  assert.equal(p.db.memberships.length, 0);
  assert.equal(p.element('membership-import-overlay').style.display, 'flex');
  assert.equal(p.element('membership-import-sections').innerHTML, before);
  assert.equal(p.element('membership-import-include-dup').checked, true);
  assert.equal(p.element('membership-import-include-deleted').checked, false);
  await p.confirmImport();
  await p.confirmImport();
  assert.equal(p.db.memberships.length, 2);
  assert.equal(p.element('membership-import-overlay').style.display, 'none');
});

test('statistics include expired unused items and keep the same estimate across list filters', async () => {
  const p = await page();
  const expired = await p.db.write('addMembership', { name: '已过期年付', expireDate: '2000-01-01', cost: 120, costCycle: 'yearly' });
  for (const data of [
    { name: '月付', cost: 30, costCycle: 'monthly' },
    { name: '一次性', cost: 60, costCycle: 'one_time' },
    { name: '未填金额', costCycle: 'yearly' }, { name: '未填周期', cost: 12 },
    { name: '已使用', cost: 999, costCycle: 'monthly', used: true },
    { name: '回收站', cost: 999, costCycle: 'monthly', status: 'deleted' }
  ]) await p.db.write('addMembership', { expireDate: '2099-01-01', ...data });
  for (const status of ['active', 'used', 'deleted']) {
    p.element('membership-status-filter').value = status;
    await p.element('membership-status-filter').emit('change');
    assert.equal(p.element('mem-stat-valid').textContent, 5);
    assert.equal(p.element('view-count').textContent, '5 个未使用会员（含过期）');
    assert.equal(p.element('mem-stat-expiring').textContent, 1);
    assert.equal(p.element('mem-stat-monthly').textContent, '¥40');
    assert.equal(p.element('mem-stat-annual').textContent, '¥540');
    assert.match(p.element('memberships-summary-text').textContent, /1 个会员已过期/);
  }
  await p.db.write('updateMembership', expired.id, { used: true });
  p.render();
  assert.equal(p.element('memberships-summary-text').textContent, '共 4 个未使用会员，月支出估算 ¥30');
  assert.equal(p.element('mem-stat-annual').textContent, '¥420');
  assert.equal(p.element('view-count').textContent, '4 个未使用会员（含过期）');
});
