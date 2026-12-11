import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import assert from 'node:assert/strict';
import { IDBFactory } from 'fake-indexeddb';
import { readAppSource } from './helpers/app-source.mjs';

async function page() {
  const elements = new Map();
  function element(id) {
    if (!elements.has(id)) {
      const classes = new Set();
      elements.set(id, {
        hidden: false, textContent: '', style: { display: 'none' }, attributes: {},
        classList: {
          toggle(name, enabled) { if (enabled) classes.add(name); else classes.delete(name); },
          contains: name => classes.has(name)
        },
        setAttribute(name, value) { this.attributes[name] = value; }
      });
    }
    return elements.get(id);
  }
  const storage = new Map();
  const context = vm.createContext({
    console, Date, indexedDB: new IDBFactory(),
    document: { addEventListener() {}, getElementById: element, querySelectorAll: () => [] },
    localStorage: {
      getItem: key => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, String(value)),
      removeItem: key => storage.delete(key)
    }
  });
  const primary = fs.readFileSync(new URL('../src/storage/primary.js', import.meta.url), 'utf8');
  vm.runInContext(primary + '\n' + readAppSource() + `
    globalThis.api = {
      db: DB, render: updateBadges,
      dismiss: dismissHomePrompts, sync: syncPageData,
      setView: view => { State.currentView = view; renderNavigation(); },
      setToday: day => { getTodayStr = () => day; }
    };
    renderProjects = updateStorageNotice = notifyMembershipReminders = showToast = () => {};
    renderTasks = updateBadges;
    getTodayStr = () => '2026-11-17';
    loadedOnDay = getTodayStr();
  `, context);
  await context.api.db.loadPrimary();
  context.api.setView('today');
  return { ...context.api, element };
}

test('周期事项紧接今天，桌面和窄屏均可直接进入', () => {
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const primary = html.match(/<nav class="sidebar-nav"[\s\S]*?<\/nav>/)[0];
  assert.match(primary, /id="nav-today"[\s\S]*?id="nav-reminders"[\s\S]*?id="nav-upcoming"/);
  const more = html.match(/<details id="sidebar-more"[\s\S]*?<\/details>/)[0];
  assert.doesNotMatch(more, /data-view="reminders"/);
  const mobile = html.match(/<nav class="mobile-navigation"[\s\S]*?<\/nav>/)[0];
  assert.match(mobile, /data-view="reminders"/);
  assert.ok(html.indexOf('id="home-prompts"') < html.indexOf('id="today-overview"'));
});

test('未完成周期在各页面持续提醒，打卡后清除，次日恢复', async () => {
  const p = await page();
  const routine = await p.db.write('addReminder', { title: '每日复习', frequency: 'daily', startDate: '2026-11-17' });
  p.render();
  assert.equal(p.element('home-prompts').hidden, false);
  assert.match(p.element('home-prompt-text').textContent, /还有 1 项周期事项/);
  assert.equal(p.element('btn-home-routines').textContent, '立即打卡');
  assert.equal(p.element('btn-dismiss-home-prompts').hidden, true);
  assert.equal(p.element('nav-reminders').classList.contains('needs-attention'), true);
  assert.match(p.element('nav-mobile-reminders').attributes['aria-label'], /1 项待打卡/);
  assert.equal(p.element('badge-mobile-reminders').textContent, 1);
  p.dismiss();
  assert.equal(p.element('home-prompts').hidden, false);
  p.setView('upcoming');
  p.render();
  assert.equal(p.element('home-prompts').hidden, false);
  p.setView('reminders');
  assert.equal(p.element('sidebar-more').open, undefined);
  assert.equal(p.element('btn-mobile-more').classList.contains('active'), false);
  await p.db.write('setReminderRecord', routine.id, '2026-11-17', 'done');
  p.render();
  assert.equal(p.element('home-prompts').hidden, true);
  assert.equal(p.element('nav-reminders').classList.contains('needs-attention'), false);
  assert.equal(p.element('badge-mobile-reminders').hidden, true);
  p.setToday('2026-11-18');
  await p.sync();
  assert.equal(p.element('home-prompts').hidden, false);
  assert.equal(p.element('badge-reminders').textContent, 1);
});

test('跳过、暂停和未生效的事项不计入当天待打卡', async () => {
  const p = await page();
  const skipped = await p.db.write('addReminder', { title: '今日跳过', frequency: 'daily', startDate: '2026-11-17' });
  await p.db.write('setReminderRecord', skipped.id, '2026-11-17', 'skipped');
  await p.db.write('addReminder', { title: '已暂停', frequency: 'daily', startDate: '2026-11-17', isActive: false });
  await p.db.write('addReminder', { title: '明日开始', frequency: 'daily', startDate: '2026-11-18' });
  p.render();
  assert.equal(p.element('home-prompts').hidden, true);
  assert.equal(p.element('badge-mobile-reminders').hidden, true);
  p.setToday('2026-11-18');
  await p.sync();
  assert.equal(p.element('home-prompts').hidden, false);
  assert.equal(p.element('badge-mobile-reminders').textContent, 2);
});

test('已关闭的积压提醒次日恢复，编辑结束后刷新', async () => {
  const p = await page();
  await p.db.write('addTask', { title: '未整理', dueDate: '2026-11-16' });
  p.render();
  assert.equal(p.element('home-prompts').hidden, false);
  assert.equal(p.element('btn-dismiss-home-prompts').hidden, false);
  p.dismiss();
  assert.equal(p.element('home-prompts').hidden, true);
  p.setToday('2026-11-18');
  p.element('detail-overlay').style.display = 'flex';
  await p.sync();
  assert.equal(p.element('home-prompts').hidden, true);
  p.element('detail-overlay').style.display = 'none';
  await p.sync();
  assert.equal(p.element('home-prompts').hidden, false);
  assert.equal(p.element('btn-home-routines').textContent, '去整理');
});
