import { readAppSource } from './helpers/app-source.mjs';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import assert from 'node:assert/strict';
import { IDBFactory, IDBObjectStore } from 'fake-indexeddb';

const source = readAppSource();
const primarySource = fs.readFileSync(new URL('../src/storage/primary.js', import.meta.url), 'utf8');
async function primaryPage() {
  const p = page();
  p.c.indexedDB = new IDBFactory();
  vm.runInContext(primarySource + '\nglobalThis.primaryStore = PrimaryStore;', p.c);
  await p.DB.loadPrimary();
  vm.runInContext(fs.readFileSync(new URL('../src/ui/execution.js', import.meta.url), 'utf8') + '\nObject.assign(api,{openExecutionPlan,generateExecutionPlan,applyExecutionPlan,closeExecutionPlan});', p.c);
  return { ...p, ...p.c.api };
}

test('transactional task submission retains input until commit and ignores duplicate submission', async () => {
  const p = await primaryPage();
  const commit = p.c.primaryStore.commit;
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  p.c.primaryStore.commit = async (...args) => { await gate; return commit(...args); };
  p.type('等待落盘');
  const saving = p.submitCreation();
  assert.equal(p.DB.tasks.length, 0);
  await new Promise(setImmediate);
  await p.submitCreation();
  assert.equal(p.element('quick-input').value, '等待落盘');
  assert.equal(p.DB.tasks.length, 0);
  release(); await saving;
  assert.equal(p.DB.tasks.length, 1);
  assert.equal(p.element('quick-input').value, '');
});

for (const [view, modal, save] of [
  ['deadlines', 'deadline-modal', 'confirmDeadlineModal'],
  ['reminders', 'reminder-modal', 'confirmReminderModal'],
  ['upcoming', 'quick-setup-overlay', 'confirmQuickSetup']
]) test(`${view}: aborted IndexedDB transaction keeps form and allows a single retry`, async () => {
  const p = await primaryPage();
  p.switchView(view); p.type('事务失败草稿'); await p.submitCreation({ settings: true });
  p.element('deadline-target-date').value = '2026-10-15';
  p.element('quick-setup-duedate').value = '2026-10-15';
  const before = JSON.stringify([p.DB.tasks, p.DB.deadlines, p.DB.reminders]);
  const put = IDBObjectStore.prototype.put;
  IDBObjectStore.prototype.put = function (...args) {
    const request = put.apply(this, args);
    if (this.name === 'state') this.transaction.abort();
    return request;
  };
  try { await assert.rejects(p[save](), { name: 'FlowTaskSaveError' }); }
  finally { IDBObjectStore.prototype.put = put; }
  assert.equal(JSON.stringify([p.DB.tasks, p.DB.deadlines, p.DB.reminders]), before);
  assert.equal(p.element(modal).style.display, 'flex');
  assert.equal(p.element('quick-input').value, '事务失败草稿');
  assert.equal(p.c.messages.some(m => /已创建/.test(m)), false);
  await p[save](); await p[save]();
  assert.equal(p.DB.tasks.length + p.DB.deadlines.length + p.DB.reminders.length, 1);
});
function page() {
  const elements = new Map();
  const storage = new Map();
  function element(id) {
    if (!elements.has(id)) {
      const classes = new Set();
      const attributes = {};
      elements.set(id, {
      id, value: '', textContent: '', innerHTML: '', type: id.startsWith('radio-') ? 'radio' : id.startsWith('reminder-day-') || id === 'reminder-active' ? 'checkbox' : 'text',
      checked: false, hidden: false, dataset: {}, style: { display: 'none' },
      classList: { toggle(name, enabled) { if (enabled) classes.add(name); else classes.delete(name); }, add(name) { classes.add(name); }, remove(name) { classes.delete(name); }, contains: name => classes.has(name) },
      children: [], get options() { return this.children; }, setAttribute(name, value) { attributes[name] = value; }, getAttribute: name => attributes[name], focus() {}, appendChild(child) { this.children.push(child); }, addEventListener() {},
      querySelector(selector) { return element(id + ' ' + selector); }, querySelectorAll() { return []; }
      });
    }
    return elements.get(id);
  }
  const fields = {
    'membership-modal': ['membership-name-input', 'membership-expire-input', 'membership-remind-input', 'membership-cost-input', 'membership-cycle-select', 'membership-note-input', 'membership-newcat-input', 'membership-category-select'],
    'deadline-modal': ['deadline-title-input', 'deadline-target-date', 'deadline-target-time', 'deadline-start-date', 'deadline-notes-input', 'deadline-category-select'],
    'reminder-modal': ['reminder-title-input', 'radio-permanent', 'radio-range', 'reminder-start-date', 'reminder-end-date', 'reminder-frequency', 'reminder-active', ...Array.from({length:7},(_,day)=>`reminder-day-${day}`)],
    'quick-setup-overlay': ['quick-setup-task-title', 'quick-setup-duedate', 'quick-setup-project']
  };
  Object.values(fields).flat().forEach(element);
  const priorities = [0, 1, 2, 3].map(prio => Object.assign(element(`qs-priority-${prio}`), { dataset: { prio: String(prio) } }));
  const quadrants = [[1, 1], [0, 1], [1, 0], [0, 0]].map(([urgent, important], i) => Object.assign(element(`qs-quadrant-${i+1}`), { dataset: { urgent: String(urgent), important: String(important) } }));
  quadrants.push(Object.assign(element('qs-unclassified'), { dataset: { urgent: '0', important: '0', assigned: 'false' } }));
  const c = vm.createContext({
    console, Date, setTimeout() {}, window: { innerWidth: 1280 },
    document: {
      getElementById: element, addEventListener() {}, createElement: () => element(`generated-${elements.size}`),
      querySelector: selector => selector === '.qs-prio-btn.active' ? priorities.find(btn => btn.classList.contains('active')) : selector === '.qs-matrix-btn.active' ? quadrants.find(btn => btn.classList.contains('active')) : selector.endsWith('.active') ? null : element(selector),
      querySelectorAll: selector => {
        if (selector === '.qs-prio-btn') return priorities;
        if (selector === '.qs-matrix-btn') return quadrants;
        if (selector === '#quick-setup-overlay button.active') return [...priorities, ...quadrants].filter(btn => btn.classList.contains('active'));
        if (selector.startsWith('#quick-setup-overlay button[data-prio]')) return [...priorities, ...quadrants];
        if (selector.includes(' input,')) {
          const modal = selector.match(/^#([^ ]+)/)[1];
          return (fields[modal] || []).map(element);
        }
        return [];
      }
    },
    localStorage: {
      getItem: key => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, String(value)),
      removeItem: key => storage.delete(key)
    }
  });
  vm.runInContext(source + `
    globalThis.api = { DB, State, Creation, NoteImages, actualOpenDetail: openDetail, saveDetail, closeDetail, submitCreation, confirmDeadlineModal, closeDeadlineModal,
      confirmReminderModal, closeReminderModal, confirmQuickSetup, closeQuickSetup,
      switchView, applyViewContext, updateSaveStatus, requestPersistence, DailyBackupManager, checkDailyReviewPrompt, checkDailyRemindersPopup, parseDeadlineInput,
      openDeadlineModal, confirmDeleteGoal, createTaskFromDeadline, openReminderModal, saveReminderRecord,
      closeDailyReviewModal, finishDailyReview, startMembershipCreation, openMembershipModal,
      closeMembershipModal, confirmMembershipModal, openMembershipRenewal };
    globalThis.messages = [];
    showToast = message => messages.push(message);
    renderTasks = () => renderCreationContext();
    renderProjects = updateBadges = renderDeadlinesView = renderRemindersView = renderMembershipsView = renderModalMilestones = () => {};
    openDetail = id => { globalThis.openedDetail = id; };
    Audio.playAdd = () => {};
  `, c);
  c.api.DB.load();
  c.api.switchView('inbox');
  return { ...c.api, c, element, storage, type(text) { element('quick-input').value = text; } };
}

const noteImage = id => ({ id, name: `${id}.png`, data: 'data:image/png;base64,aGVsbG8=' });

test('task image edits are drafts; failed save retains images and retry persists exactly once', async () => {
  const p = await primaryPage();
  const task = await p.DB.write('addTask', { title: '图片任务', notes: '原文字', noteImages: [noteImage('original')] });
  await p.actualOpenDetail(task.id);
  p.NoteImages.set('task', [noteImage('original'), noteImage('new-image')]);
  p.element('detail-notes').value = '文字和图片一起保存';
  assert.equal(p.DB.tasks[0].noteImages.length, 1);
  const commit = p.c.primaryStore.commit;
  p.c.primaryStore.commit = async () => { throw Error('quota'); };
  await assert.rejects(p.saveDetail(), { name: 'FlowTaskSaveError' });
  assert.equal(p.element('detail-overlay').style.display, 'flex');
  assert.equal(p.NoteImages.get('task').length, 2);
  assert.equal(p.DB.tasks[0].noteImages.length, 1);
  p.c.primaryStore.commit = commit;
  await p.saveDetail();
  assert.equal(p.DB.tasks[0].noteImages.length, 2);
  assert.equal(p.DB.tasks[0].notes, '文字和图片一起保存');
  assert.equal((await p.c.primaryStore.read()).data.tasks[0].noteImages.length, 2);
  await p.actualOpenDetail(task.id);
  p.NoteImages.set('task', []);
  p.closeDetail();
  await p.actualOpenDetail(task.id);
  assert.equal(p.NoteImages.get('task').length, 2, 'cancelled removal must not delete saved images');
});

test('new DDL image drafts survive cancellation and view changes, and save failure stays retryable', async () => {
  const p = await primaryPage();
  p.switchView('deadlines'); p.type('图片目标'); await p.submitCreation();
  p.element('deadline-target-date').value = '2099-11-20';
  p.NoteImages.set('deadline', [noteImage('ddl-draft')]);
  p.closeDeadlineModal();
  assert.equal(p.DB.deadlines.length, 0);
  p.switchView('today'); p.switchView('deadlines'); await p.submitCreation();
  assert.equal(p.NoteImages.get('deadline')[0].id, 'ddl-draft');
  const commit = p.c.primaryStore.commit;
  p.c.primaryStore.commit = async () => { throw Error('quota'); };
  await assert.rejects(p.confirmDeadlineModal(), { name: 'FlowTaskSaveError' });
  assert.equal(p.NoteImages.get('deadline').length, 1);
  p.c.primaryStore.commit = commit;
  await p.confirmDeadlineModal();
  const goal = p.DB.deadlines[0];
  assert.equal((await p.c.primaryStore.read()).data.deadlines[0].noteImages[0].id, 'ddl-draft');
  p.openDeadlineModal(goal.id);
  p.NoteImages.set('deadline', []);
  p.closeDeadlineModal();
  p.openDeadlineModal(goal.id);
  assert.equal(p.NoteImages.get('deadline').length, 1);
  p.NoteImages.set('deadline', []);
  await p.confirmDeadlineModal();
  assert.equal(p.DB.deadlines[0].noteImages.length, 0);
});

test('DDL input opens a prefilled DDL form and saves only one deadline', async () => {
  const p = page();
  const before = [p.DB.tasks.length, p.DB.deadlines.length];
  p.switchView('deadlines'); p.type('2026-10-15 提交作品'); await p.submitCreation();
  assert.equal(p.element('deadline-title-input').value, '提交作品');
  assert.equal(p.element('deadline-target-date').value, '2026-10-15');
  assert.equal(p.DB.deadlines.length, before[1]);
  await p.confirmDeadlineModal(); await p.confirmDeadlineModal();
  assert.deepEqual([p.DB.tasks.length, p.DB.deadlines.length], [before[0], before[1] + 1]);
  assert.equal(p.element('quick-input').value, '');
});

test('missing or invalid DDL date is never filled silently; cancel creates nothing', async () => {
  const p = page(); const count = p.DB.deadlines.length;
  p.switchView('deadlines'); p.type('2026-02-30 无效日期'); await p.submitCreation();
  assert.equal(p.element('deadline-target-date').value, '');
  assert.match(p.element('deadline-title-input').value, /2026-02-30/);
  await p.confirmDeadlineModal(); p.closeDeadlineModal();
  assert.equal(p.DB.deadlines.length, count);
  assert.equal(p.element('quick-input').value, '2026-02-30 无效日期');
});

test('daily routine uses its own collection and validates the date range', async () => {
  const p = page(); const before = [p.DB.tasks.length, p.DB.reminders.length];
  p.switchView('reminders'); p.type('明天也要背单词'); await p.submitCreation();
  assert.equal(p.element('reminder-title-input').value, '明天也要背单词');
  p.element('radio-range').checked = true;
  p.element('reminder-start-date').value = '2026-10-15';
  p.element('reminder-end-date').value = '2026-10-01';
  await p.confirmReminderModal();
  assert.equal(p.DB.reminders.length, before[1]);
  p.element('reminder-end-date').value = '2026-10-31';
  await p.confirmReminderModal(); await p.confirmReminderModal();
  assert.deepEqual([p.DB.tasks.length, p.DB.reminders.length], [before[0], before[1] + 1]);
});

test('cancelled DDL form and per-page drafts survive view changes', async () => {
  const p = page();
  p.switchView('deadlines'); p.type('目标草稿'); await p.submitCreation();
  p.element('deadline-title-input').value = '修改后的目标';
  p.element('deadline-notes-input').value = '不要丢失备注';
  p.closeDeadlineModal();
  p.switchView('today'); assert.equal(p.element('quick-input').value, '');
  p.type('今天的草稿');
  p.switchView('deadlines'); assert.equal(p.element('quick-input').value, '目标草稿');
  await p.submitCreation();
  assert.equal(p.element('deadline-title-input').value, '修改后的目标');
  assert.equal(p.element('deadline-notes-input').value, '不要丢失备注');
  p.closeDeadlineModal(); p.switchView('today');
  assert.equal(p.element('quick-input').value, '今天的草稿');
});

for (const [view, modal, save] of [
  ['deadlines', 'deadline-modal', 'confirmDeadlineModal'],
  ['reminders', 'reminder-modal', 'confirmReminderModal'],
  ['upcoming', 'quick-setup-overlay', 'confirmQuickSetup']
]) test(`${view}: failed persistence keeps form, draft and original collections`, async () => {
  const p = page();
  p.switchView(view); p.type('保存失败验收'); await p.submitCreation({ settings: true });
  p.element('deadline-target-date').value = '2026-10-15';
  p.element('quick-setup-duedate').value = '2026-10-15';
  const before = JSON.stringify([p.DB.tasks, p.DB.deadlines, p.DB.reminders]);
  p.c.localStorage.setItem = () => { throw new Error('QuotaExceeded'); };
  await assert.rejects(async () => p[save](), { name: 'FlowTaskSaveError' });
  assert.equal(JSON.stringify([p.DB.tasks, p.DB.deadlines, p.DB.reminders]), before);
  assert.equal(p.element('quick-input').value, '保存失败验收');
  assert.equal(p.element(modal).style.display, 'flex');
  assert.equal(p.c.messages.some(m => /已创建/.test(m)), false);
});

test('plain task saves directly; failed persistence keeps input and one retry creates once', async () => {
  const p = page(); const count = p.DB.tasks.length;
  p.type('普通条目'); const set = p.c.localStorage.setItem;
  p.c.localStorage.setItem = () => { throw new Error('QuotaExceeded'); };
  await assert.rejects(p.submitCreation(), { name: 'FlowTaskSaveError' });
  assert.equal(p.element('quick-input').value, '普通条目');
  assert.equal(p.element('quick-setup-overlay').style.display, 'none');
  assert.equal(p.DB.tasks.length, count);
  p.c.localStorage.setItem = set; await p.submitCreation(); await p.submitCreation();
  assert.equal(p.DB.tasks.length, count + 1);
  assert.equal(p.DB.tasks[0].quadrantAssigned, false);
});

for (const view of ['today', 'inbox', 'upcoming', 'project', 'someday', 'matrix']) test(`${view}: explicit settings open without writing, and confirmation saves the selected priority and importance`, async () => {
  const p = await primaryPage();
  const project = await p.DB.write('addProject', { name: '创建面板项目', color: '#7c6af7' });
  p.switchView(view);
  if (view === 'project') p.State.currentProjectId = project.id;
  const revision = p.DB._revision;
  p.type('回车后设置任务');
  await p.submitCreation({ settings: true }); await p.submitCreation({ settings: true });
  assert.equal(p.DB.tasks.length, 0);
  assert.equal(p.DB._revision, revision, 'opening the panel is read-only');
  assert.equal(p.element('quick-setup-overlay').style.display, 'flex');
  assert.equal(p.element('quick-setup-task-title').value, '回车后设置任务');
  for (const priority of [0, 1, 2, 3]) p.element(`qs-priority-${priority}`).classList.toggle('active', priority === 2);
  p.element('qs-unclassified').classList.remove('active');
  for (const quadrant of [1, 2, 3, 4]) p.element(`qs-quadrant-${quadrant}`).classList.toggle('active', quadrant === 2);
  p.closeQuickSetup();
  assert.equal(p.DB.tasks.length, 0, 'cancel creates nothing');
  assert.equal(p.element('quick-input').value, '回车后设置任务');
  await p.submitCreation();
  assert.equal(p.element('qs-priority-2').getAttribute('aria-pressed'), 'true');
  assert.equal(p.element('qs-quadrant-2').getAttribute('aria-pressed'), 'true');
  await p.confirmQuickSetup(); await p.confirmQuickSetup();
  assert.equal(p.DB.tasks.length, 1);
  assert.equal(p.DB.tasks[0].priority, 2);
  assert.equal(p.DB.tasks[0].important, 1);
  assert.equal(p.DB.tasks[0].urgent, 0);
  assert.equal(p.DB.tasks[0].frozen, view === 'someday');
  if (view === 'project') assert.equal(p.DB.tasks[0].projectId, project.id);
  if (view === 'today') assert.equal(p.DB.tasks[0].dueDate, vm.runInContext('getTodayStr()', p.c));
  assert.equal(p.element('quick-input').value, '');
  assert.equal(p.element('quick-setup-overlay').style.display, 'none');
});

test('upcoming prefills the selected plan date and requires a date when viewing all days', async () => {
  const p = page(); p.switchView('upcoming'); p.type('计划条目'); await p.submitCreation({ settings: true });
  assert.equal(p.element('quick-setup-duedate').value, vm.runInContext('getTodayStr()', p.c));
  const allDays = page(); allDays.switchView('upcoming'); allDays.State.planDate = null;
  allDays.type('全部日期中的计划条目'); await allDays.submitCreation();
  assert.equal(allDays.element('quick-setup-duedate').value, '');
  await allDays.confirmQuickSetup(); assert.equal(allDays.DB.tasks.length, 0);
  allDays.element('quick-setup-duedate').value = '2099-10-15'; await allDays.confirmQuickSetup();
  assert.equal(allDays.c.openedDetail, allDays.DB.tasks[0].id);
});

test('today, project, someday and matrix keep distinct creation semantics', async () => {
  const p = page();
  p.switchView('today'); assert.equal(p.applyViewContext({}).dueDate, vm.runInContext('getTodayStr()', p.c));
  p.DB.addProject({ name: '测试项目', color: '#7c6af7' });
  p.State.currentView = 'project'; p.State.currentProjectId = p.DB.projects[0].id;
  assert.equal(p.applyViewContext({}).projectId, p.DB.projects[0].id);
  p.switchView('matrix'); assert.equal(p.applyViewContext({}).urgent, undefined);
  p.switchView('someday'); p.type('以后考虑的条目'); await p.submitCreation();
  assert.equal(p.DB.tasks.length, 1);
  const deferred = p.DB.tasks[0];
  assert.equal(deferred.frozen, true);
  assert.equal(p.DB.getTasksByView('inbox').some(t => t.id === deferred.id), false);
  p.DB.addTask({ title: '待整理' });
  assert.equal(p.DB.getTasksByView('someday').length, 1);
  p.switchView('completed'); assert.equal(p.element('.input-bar-wrapper').hidden, true);
});

test('startup no longer freezes records and explicit deferral preserves legacy dates', async () => {
  const p = page();
  const task = p.DB.addTask({ title: '真实旧日期', dueDate: '2020-01-01' });
  const raw = p.storage.get('flowtask_v2');
  p.checkDailyReviewPrompt(); p.checkDailyRemindersPopup(); p.DB.autoFreezeOverdueTasks();
  assert.equal(p.storage.get('flowtask_v2'), raw);
  p.DB.freezeTask(task.id);
  assert.equal(p.DB.tasks[0].dueDate, '2020-01-01');
  p.DB.addTask({ title: '另一项', dueDate: '2020-01-02' }); p.DB.freezeAllOverdue();
  assert.equal(p.DB.tasks[1].dueDate, '2020-01-02');
});

test('DDL parser preserves task syntax in titles and handles spaced Chinese dates', async () => {
  const p = page();
  const parsed = p.parseDeadlineInput('10 月 15 日 提交 #作品 !p1');
  assert.match(parsed.dueDate, /-10-15$/);
  assert.equal(parsed.title, '提交 #作品 !p1');
});

test('goal editor previews first, applies selected dates only on second save, and cancellation is read-only', async () => {
  const p = await primaryPage();
  const goal = await p.DB.write('addDeadline', {title:'目标预览',targetDate:'2026-11-30'});
  const task = await p.DB.write('addGoalTask',goal.id);
  p.openDeadlineModal(goal.id);
  p.element('deadline-target-date').value='2026-12-15';
  await p.confirmDeadlineModal();
  assert.equal(p.DB.deadlines[0].targetDate,'2026-11-30');
  assert.equal(p.element('deadline-impact').hidden,false);
  assert.match(p.element('deadline-impact').innerHTML,/任务日期默认保留/);
  p.closeDeadlineModal();
  assert.equal(p.DB.tasks[0].deadlineAt,'2026-11-30');
  p.openDeadlineModal(goal.id);
  p.element('deadline-target-date').value='2026-12-15';
  await p.confirmDeadlineModal();
  const query=p.c.document.querySelectorAll;
  p.c.document.querySelectorAll=selector=>selector.includes('data-adjust="deadline"') ? [{dataset:{taskId:task.id}}] : query(selector);
  await p.confirmDeadlineModal();
  assert.equal(p.DB.deadlines[0].targetDate,'2026-12-15');
  assert.equal(p.DB.tasks[0].deadlineAt,'2026-12-15');
  assert.equal(p.DB.tasks[0].dueDate,null);
  assert.equal(p.element('deadline-modal').style.display,'none');
});

test('goal editor preserves input and preview after transactional save failure', async () => {
  const p = await primaryPage();
  const goal = await p.DB.write('addDeadline', {title:'失败保留',targetDate:'2026-11-30'});
  await p.DB.write('addGoalTask',goal.id);
  p.openDeadlineModal(goal.id);
  p.element('deadline-target-date').value='2026-12-15';
  await p.confirmDeadlineModal();
  const commit=p.c.primaryStore.commit;
  p.c.primaryStore.commit=async()=>{throw new Error('磁盘失败');};
  try { await assert.rejects(p.confirmDeadlineModal(),{name:'FlowTaskSaveError'}); }
  finally { p.c.primaryStore.commit=commit; }
  assert.equal(p.element('deadline-modal').style.display,'flex');
  assert.equal(p.element('deadline-impact').hidden,false);
  assert.equal(p.element('deadline-target-date').value,'2026-12-15');
  assert.equal(p.DB.deadlines[0].targetDate,'2026-11-30');
  await p.confirmDeadlineModal();
  assert.equal(p.DB.deadlines[0].targetDate,'2026-12-15');
  assert.equal(p.DB.tasks[0].deadlineAt,'2026-11-30');
});

test('goal deletion confirmation states task retention and cancel changes nothing', async () => {
  const p=await primaryPage();
  const goal=await p.DB.write('addDeadline',{title:'不级联删除',targetDate:'2026-11-30'});
  await p.DB.write('addGoalTask',goal.id);
  let prompt=''; p.c.confirm=message=>{prompt=message;return false;};
  await p.confirmDeleteGoal(goal.id);
  assert.match(prompt,/保留 1 个关联任务/);
  assert.equal(p.DB.deadlines.length,1);
  p.c.confirm=()=>true;
  await p.confirmDeleteGoal(goal.id);
  assert.equal(p.DB.deadlines.length,0);
  assert.equal(p.DB.tasks.length,1);
  assert.equal(p.DB.tasks[0].goalId,null);
});

test('milestone create opens the new linked task for editing only after successful save', async () => {
  const p=await primaryPage();
  const goal=await p.DB.write('addDeadline',{title:'里程碑创建',targetDate:'2026-11-30',milestones:[{id:'m',text:'阶段',date:null,done:false}]});
  await p.createTaskFromDeadline(goal.id,'m');
  assert.equal(p.DB.tasks[0].milestoneId,'m');
  assert.equal(p.c.openedDetail,p.DB.tasks[0].id);
  assert.equal(p.DB.tasks[0].dueDate,null);
});

test('recurring creation retains selected weekday drafts and blocks an empty weekly rule', async () => {
  const p=await primaryPage();p.switchView('reminders');p.type('按星期安排');await p.submitCreation();
  p.element('reminder-frequency').value='weekly';
  await p.confirmReminderModal();assert.equal(p.DB.reminders.length,0);
  assert.equal(p.element('reminder-modal').style.display,'flex');
  p.element('reminder-day-1').checked=true;p.element('reminder-day-3').checked=true;
  p.closeReminderModal();p.switchView('today');p.switchView('reminders');await p.submitCreation();
  assert.equal(p.element('reminder-frequency').value,'weekly');assert.equal(p.element('reminder-day-3').checked,true);
  assert.equal(p.element('reminder-weekdays').hidden,false);
  await p.confirmReminderModal();assert.equal(p.DB.reminders[0].frequency,'weekly');
  assert.deepEqual(Array.from(p.DB.reminders[0].weekdays),[1,3]);
});

test('recurring edit and failed backfill keep rules, history and form values', async () => {
  const p=await primaryPage();const today=vm.runInContext('getTodayStr()',p.c);
  const rem=await p.DB.write('addReminder',{title:'记录',frequency:'daily'});
  await p.DB.write('setReminderRecord',rem.id,today,'done');
  p.openReminderModal(rem.id);p.element('reminder-active').checked=false;await p.confirmReminderModal();
  assert.equal(p.DB.reminders[0].isActive,false);assert.equal(p.DB.reminders[0].completedDates.length,1);
  p.openReminderModal(rem.id);p.element('reminder-record-date').value=today;p.element('reminder-record-status').value='skipped';
  await assert.rejects(p.saveReminderRecord());
  assert.equal(p.element('reminder-modal').style.display,'flex');assert.equal(p.element('reminder-record-status').value,'skipped');
  assert.equal(p.DB.reminders[0].completedDates.length,1);
});

test('planner generation/cancel is read-only; manual dates are revalidated and failed apply keeps draft', async () => {
  const p=await primaryPage();const future='2099-10-15';
  const goal=await p.DB.write('addDeadline',{title:'草案验证',targetDate:future});
  const task=await p.DB.write('addTask',{title:'已有步骤',goalId:goal.id,estimatedMinutes:30});
  p.openExecutionPlan(goal.id);p.element('execution-plan-start').value='2099-10-14';p.element('execution-plan-capacity').value='60';
  p.generateExecutionPlan();assert.equal(p.DB.tasks[0].dueDate,null);
  const row=p.element('execution-plan-rows').children.at(-1);
  row.querySelector('[data-field="date"]').oninput({target:{value:'2099-10-16'}});
  assert.equal(p.element('btn-apply-execution-plan').disabled,true);
  row.querySelector('[data-field="date"]').oninput({target:{value:'2099-10-14'}});
  assert.equal(p.element('btn-apply-execution-plan').disabled,false);
  const commit=p.c.primaryStore.commit;p.c.primaryStore.commit=async()=>{throw new Error('保存失败');};
  await p.applyExecutionPlan();p.c.primaryStore.commit=commit;
  assert.equal(p.element('execution-plan-overlay').style.display,'flex');assert.match(p.element('execution-plan-feedback').textContent,/保存失败/);
  assert.equal(p.DB.tasks[0].dueDate,null);
  await p.applyExecutionPlan();assert.equal(p.DB.tasks[0].dueDate,'2099-10-14');assert.equal(p.element('execution-plan-overlay').style.display,'none');
  p.openExecutionPlan(goal.id);p.closeExecutionPlan();assert.equal(p.DB.tasks.find(t=>t.id===task.id).dueDate,'2099-10-14');
});

test('closing review does not record completion; failed completion keeps it open for retry', async () => {
  const p = await primaryPage();
  p.element('daily-review-overlay').style.display = 'flex';
  await p.closeDailyReviewModal();
  assert.equal(p.DB.settings.lastReviewDate, null);
  p.element('daily-review-overlay').style.display = 'flex';
  const commit = p.c.primaryStore.commit;
  p.c.primaryStore.commit = async () => { throw new Error('复盘保存失败'); };
  try { await assert.rejects(p.finishDailyReview(), { name: 'FlowTaskSaveError' }); }
  finally { p.c.primaryStore.commit = commit; }
  assert.equal(p.element('daily-review-overlay').style.display, 'flex');
  assert.equal(p.DB.settings.lastReviewDate, null);
  await p.finishDailyReview();
  assert.equal(p.element('daily-review-overlay').style.display, 'none');
  assert.match(p.DB.settings.lastReviewDate, /^\d{4}-\d{2}-\d{2}$/);
});

test('会员统一入口取消后恢复草稿，保存失败可重试，成功清空草稿', async () => {
  const p=await primaryPage();p.switchView('memberships');
  assert.match(p.element('quick-input').placeholder,/会员/);
  await p.startMembershipCreation();
  p.element('membership-name-input').value='取消保留';
  p.element('membership-expire-input').value='2099-02-28';
  p.element('membership-note-input').value='我的备注';
  p.element('membership-newcat-input').value='草稿分类';
  p.closeMembershipModal();
  p.switchView('today');p.switchView('memberships');await p.submitCreation();
  assert.equal(p.element('membership-note-input').value,'我的备注');
  assert.equal(p.element('membership-expire-input').value,'2099-02-28');
  const commit=p.c.primaryStore.commit;p.c.primaryStore.commit=async()=>{throw Error('disk full');};
  await p.confirmMembershipModal();p.c.primaryStore.commit=commit;
  assert.equal(p.DB.memberships.length,0);
  assert.equal(p.element('membership-modal').style.display,'flex');
  assert.equal(p.element('membership-note-input').value,'我的备注');
  await p.confirmMembershipModal();await p.confirmMembershipModal();
  assert.equal(p.DB.memberships.length,1);
  assert.equal(p.Creation.forms.memberships,undefined);
  assert.equal(p.element('membership-modal').style.display,'none');
});

test('会员续费预览取消无写入，勾选后才同步签到日期', async () => {
  const p=await primaryPage();
  const m=await p.DB.write('addMembership',{name:'月末续费',expireDate:'2099-01-31',costCycle:'monthly'});
  await p.DB.write('linkMembershipCheckin',m.id);
  p.openMembershipRenewal(m.id);
  assert.equal(p.element('membership-expire-input').value,'2099-02-28');
  assert.equal(p.element('membership-sync-checkin').checked,false);
  p.closeMembershipModal();assert.equal(p.DB.memberships[0].expireDate,'2099-01-31');
  p.openMembershipRenewal(m.id);p.element('membership-sync-checkin').checked=true;
  await p.confirmMembershipModal();
  assert.equal(p.DB.memberships[0].expireDate,'2099-02-28');
  assert.equal(p.DB.reminders[0].endDate,'2099-02-28');
  p.openMembershipRenewal(m.id);assert.equal(p.element('membership-expire-input').value,'2099-03-31');
});

for (const view of ['today', 'inbox', 'upcoming', 'project', 'someday', 'matrix']) test(`${view}: one Enter saves an unclassified task with its view context`, async () => {
  const p = await primaryPage();
  const project = await p.DB.write('addProject', { name: '一次保存项目', color: '#7c6af7' });
  p.switchView(view); if (view === 'project') p.State.currentProjectId = project.id;
  p.type('一次回车创建'); await p.submitCreation(); await p.submitCreation();
  assert.equal(p.DB.tasks.length, 1);
  const task = p.DB.tasks[0];
  assert.equal(task.quadrantAssigned, false);
  assert.equal(p.DB.getQuadrant(task), 0);
  assert.equal(p.element('quick-input').value, '');
  assert.equal(p.element('quick-setup-overlay').style.display, 'none');
  assert.equal(task.frozen, view === 'someday');
  if (view === 'project') assert.equal(task.projectId, project.id);
  if (view === 'today' || view === 'upcoming') assert.equal(task.dueDate, vm.runInContext('getTodayStr()', p.c));
  assert.equal((await p.c.primaryStore.read()).data.tasks[0].id, task.id);
});

test('quick save preserves date, project, priority and tags parsing', async () => {
  const p = await primaryPage();
  const project = await p.DB.write('addProject', { name: '专项项目', color: '#7c6af7' });
  p.type('2099-10-15 交作业 !p2 #专项项目 #练习'); await p.submitCreation();
  const task = p.DB.tasks[0];
  assert.equal(task.title, '交作业'); assert.equal(task.dueDate, '2099-10-15');
  assert.equal(task.projectId, project.id); assert.equal(task.priority, 2);
  assert.deepEqual(Array.from(task.tags), ['练习']);
});

test('one Enter preserves quantity ranges in titles and uses the current view date', async () => {
  const p = await primaryPage();
  p.switchView('today');
  const today = vm.runInContext('getTodayStr()', p.c);
  for (const title of ['算法3-5道', '练习 3-5 道']) {
    p.type(title);
    await p.submitCreation();
    const task = p.DB.tasks.at(-1);
    assert.equal(task.title, title);
    assert.equal(task.dueDate, today);
    assert.equal(p.element('quick-setup-overlay').style.display, 'none');
    assert.equal(p.element('quick-input').value, '');
  }
  assert.equal(p.DB.tasks.length, 2);
  assert.equal(p.c.messages.some(message => message.includes('日期未能确认')), false);
});

test('explicit unimportant and nonurgent classification is distinct from unclassified', async () => {
  const p = await primaryPage(); p.type('明确分类'); await p.submitCreation({ settings: true });
  p.element('qs-unclassified').classList.remove('active');
  p.element('qs-quadrant-4').classList.add('active');
  await p.confirmQuickSetup();
  assert.equal(p.DB.tasks[0].quadrantAssigned, true); assert.equal(p.DB.getQuadrant(p.DB.tasks[0]), 4);
});

test('主库提交与备份失败独立显示，成功重试保留并更新最近成功时间', async () => {
  const p = await primaryPage();
  p.DailyBackupManager._lastSuccess = { time: new Date('2026-11-19T10:00:00Z') };
  p.DailyBackupManager._writeToServer = async () => null;
  p.type('主库成功备份失败'); await p.submitCreation();
  const revision = p.DB._revision;
  const failed = await p.DailyBackupManager.performBackup({ quiet: true, latest: true });
  assert.equal(failed.ok, false); assert.equal(p.DB._saveError, '');
  assert.equal(p.element('primary-save-status').textContent, '主库已保存');
  assert.match(p.element('backup-save-status').textContent, /2026/);
  assert.match(p.element('backup-save-status').textContent, /未连接|失败/);
  assert.equal(p.element('btn-retry-backup').hidden, false);
  p.DailyBackupManager._writeToServer = async () => ({ ok: true, path: 'backup/latest.json', filename: 'latest.json' });
  assert.equal((await p.DailyBackupManager.performBackup({ quiet: true, latest: true })).ok, true);
  assert.equal(p.element('btn-retry-backup').hidden, true);
  assert.equal(p.DB._revision, revision);
  assert(p.storage.get('flowtask_last_daily_backup_time'));
});

test('自动latest备份复用可重试状态，持久许可不覆盖主库失败或备份错误', async () => {
  const p = await primaryPage();
  let callback; p.c.setTimeout = fn => { callback = fn; return 1; };
  p.DailyBackupManager._writeToServer = async () => null;
  p.DailyBackupManager.scheduleBackup(); await callback();
  assert.equal(p.element('btn-retry-backup').hidden, false);
  const commit = p.c.primaryStore.commit;
  p.c.primaryStore.commit = async () => { throw new Error('模拟磁盘错误'); };
  p.type('写入失败'); await assert.rejects(p.submitCreation(), { name: 'FlowTaskSaveError' });
  p.c.navigator = { storage: { persist: async () => true } };
  await p.requestPersistence();
  assert.match(p.element('primary-save-status').textContent, /失败/);
  assert.match(p.element('backup-save-status').textContent, /失败/);
  assert.match(p.element('storage-label').textContent, /许可：已授予/);
  p.c.primaryStore.commit = commit; await p.submitCreation();
  assert.equal(p.DB.tasks.length, 1); assert.equal(p.element('primary-save-status').textContent, '主库已保存');
});
