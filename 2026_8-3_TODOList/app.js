/**
 * FlowTask v2.0 — 本地优先待办清单
 * 基于：GTD + 艾森豪威尔矩阵 + TMT时域动机理论 + 执行意图 + 渐进式显露
 */

'use strict';

// Date-only values are local calendar dates, never UTC instants. dueDate remains
// a compatibility projection for existing views.
const TaskDates = {
  pending(task) { return !task.dateResolution && !!task.dueDate || task.dateResolution === 'pending'; },
  validate(task) {
    for (const key of ['plannedDate', 'deadlineAt']) {
      if (task[key] != null && !isValidDateStr(task[key])) throw new Error(`${key} 日期无效`);
    }
    if (!this.pending(task) && Object.hasOwn(task, 'plannedDate') && (task.dueDate || null) !== task.plannedDate) {
      throw new Error('检测到旧页面改写日期，请关闭旧页面并通过备份核对日期冲突');
    }
  },
  resolve(task, choice) {
    if (!['planned', 'deadline', 'both'].includes(choice)) throw new Error('请选择旧日期的含义');
    if (!this.pending(task)) throw new Error('日期已经确认，请重新预览');
    const date = task.legacyDueDate || task.dueDate;
    if (!isValidDateStr(date)) throw new Error('旧日期无效，请先检查备份');
    const hasEditedPlan = !!task.dateSource?.planEditedAt || task.plannedDate != null;
    const hasEditedDeadline = !!task.dateSource?.deadlineEditedAt || task.deadlineAt != null;
    const plannedDate = hasEditedPlan ? task.plannedDate : choice === 'deadline' ? null : date;
    const deadlineAt = hasEditedDeadline ? task.deadlineAt : choice === 'planned' ? null : date;
    return { ...task, legacyDueDate: date, dateResolution: choice,
      dateSource: { ...task.dateSource, confirmedAt: new Date().toISOString() },
      plannedDate, deadlineAt, dueDate: plannedDate };
  },
  changePlan(task, date) {
    if (date !== null && !isValidDateStr(date)) throw new Error('计划日期无效');
    if (!this.pending(task)) return { dueDate: date, plannedDate: date };
    return { dueDate: date, plannedDate: date,
      legacyDueDate: task.legacyDueDate || task.dueDate,
      dateSource: { ...task.dateSource, planEditedAt: new Date().toISOString() } };
  }
};

// ============================================================
// EXECUTION RULES (date-only; no automatic writes)
// ============================================================
const RoutineSchedule = {
  validate(rem) {
    if (!['daily', 'weekdays', 'weekly'].includes(rem.frequency || 'daily')) throw new Error('周期频率无效');
    if (rem.frequency === 'weekly' && (!Array.isArray(rem.weekdays) || !rem.weekdays.length || rem.weekdays.some(day => !Number.isInteger(day) || day < 0 || day > 6))) throw new Error('请至少选择一个有效星期');
    for (const key of ['startDate', 'endDate']) if (rem[key] && !isValidDateStr(rem[key])) throw new Error('周期日期无效');
    if (rem.startDate && rem.endDate && rem.startDate > rem.endDate) throw new Error('开始日期不能晚于结束日期');
    if (rem.records != null) {
      if (typeof rem.records !== 'object' || Array.isArray(rem.records)) throw new Error('周期记录格式无效');
      for (const [date, record] of Object.entries(rem.records)) if (!isValidDateStr(date) || !record || !['done', 'skipped', 'pending'].includes(record.status)) throw new Error('周期记录格式无效');
      if (Array.isArray(rem.completedDates)) {
        const completed = Object.keys(rem.records).filter(date => rem.records[date].status === 'done').sort();
        if (JSON.stringify(completed) !== JSON.stringify([...new Set(rem.completedDates)].sort())) throw new Error('周期记录不一致，请核对旧页面写入或导入文件');
      }
    }
  },
  matches(rem, date) {
    if (!isValidDateStr(date) || (rem.startDate && date < rem.startDate) || (rem.type === 'range' && rem.endDate && date > rem.endDate)) return false;
    const day = new Date(`${date}T12:00:00`).getDay();
    return rem.frequency === 'weekdays' ? day >= 1 && day <= 5 : rem.frequency === 'weekly' ? (rem.weekdays || []).includes(day) : true;
  },
  status(rem, date) { return rem.records?.[date]?.status || ((rem.completedDates || []).includes(date) ? 'done' : 'pending'); },
  label(rem) { return rem.frequency === 'weekdays' ? '工作日（周一至周五）' : rem.frequency === 'weekly' ? '每周' + (rem.weekdays || []).map(day => '日一二三四五六'[day]).join('、') : '每日'; }
};

const ExecutionPlan = {
  days(start, end) {
    if (!isValidDateStr(start) || !isValidDateStr(end) || end < start) throw new Error('请选择有效的起止日期，截止日不能早于开始日');
    const days = [], date = new Date(`${start}T12:00:00`);
    while (toLocalDateStr(date) <= end) {
      days.push(toLocalDateStr(date));
      if (days.length > 366) throw new Error('一次倒排最多覆盖 366 天，请缩小范围');
      date.setDate(date.getDate() + 1);
    }
    return days;
  },
  prepare(goal, steps, tasks, start, capacity) {
    const time = goal.targetTime || '23:59';
    if (new Date(`${goal.targetDate}T${time.length === 5 ? time + ':00' : time}`) <= new Date()) throw new Error('目标截止时间已过，请先调整目标期限');
    if (!Number.isInteger(capacity) || capacity < 1 || capacity > 1440) throw new Error('每日可用时间应为 1–1440 分钟');
    const days = this.days(start, goal.targetDate), selected = new Set();
    if (!steps.length) throw new Error('请添加剩余步骤');
    const rows = steps.map(step => {
      const task = step.taskId ? tasks.find(t => t.id === step.taskId) : null;
      if (step.taskId && (!task || task.goalId !== goal.id || task.status !== 'active' || task.frozen)) throw new Error('存在已变化或暂缓的任务，请重新打开草案');
      if (step.taskId && selected.has(step.taskId)) throw new Error('同一任务不能重复排入');
      selected.add(step.taskId);
      if (!String(step.title || '').trim() || !Number.isInteger(step.minutes) || step.minutes < 1 || step.minutes > 1440) throw new Error('请为每个剩余步骤填写名称与 1–1440 分钟预估；大任务请先拆小');
      const milestone = goal.milestones.find(m => m.id === task?.milestoneId);
      const limit = [goal.targetDate, task?.deadlineAt, milestone?.date].filter(Boolean).sort()[0];
      return { ...step, title: step.title.trim(), locked: !!task?.planLocked, originalDate: task?.dueDate || null, limit };
    });
    const loads = Object.fromEntries(days.map(date => [date, 0]));
    for (const task of tasks) {
      if (task.status !== 'active' || task.frozen || selected.has(task.id) || !days.includes(task.dueDate)) continue;
      if (!(task.estimatedMinutes > 0)) throw new Error(`「${task.title}」已占用排期区间但未估时，请先在详情补齐`);
      loads[task.dueDate] += task.estimatedMinutes;
    }
    return { rows, days, loads, capacity };
  },
  build(goal, steps, tasks, start, capacity) {
    const plan = this.prepare(goal, steps, tasks, start, capacity);
    for (const row of plan.rows.filter(row => row.locked)) {
      row.date = row.originalDate;
      if (row.date in plan.loads) plan.loads[row.date] += row.minutes;
    }
    let next = goal.targetDate;
    for (const row of [...plan.rows].reverse()) {
      if (row.locked) { if (row.date) next = row.date < next ? row.date : next; continue; }
      row.date = [...plan.days].reverse().find(date => date <= row.limit && date <= next && plan.loads[date] + row.minutes <= capacity) || null;
      if (row.date) { plan.loads[row.date] += row.minutes; next = row.date; }
    }
    return plan;
  },
  validate(goal, steps, tasks, start, capacity) {
    const plan = this.prepare(goal, steps, tasks, start, capacity);
    let previous = null;
    for (const row of plan.rows) {
      if (row.locked && (row.date || null) !== row.originalDate) throw new Error('已锁定安排不能移动，请先在详情解锁');
      if (!row.date) continue;
      if (!plan.days.includes(row.date) || row.date > row.limit) throw new Error(`「${row.title}」日期超出排期范围或真实期限，请调整草案`);
      if (previous && row.date < previous) throw new Error('步骤日期需按列表顺序排列，可修改日期或调整步骤');
      previous = row.date;
      plan.loads[row.date] += row.minutes;
    }
    if (Object.values(plan.loads).some(minutes => minutes > capacity)) throw new Error('草案有日期超出每日可用时间，请移出、拆小或调整工时');
    return plan;
  }
};

// ============================================================
// DATABASE LAYER
// ============================================================
const TaskSource = {
  validate(source) {
    if (!source || typeof source !== 'object' || Array.isArray(source) ||
        Object.keys(source).some(key => !['moduleId', 'route', 'label'].includes(key)) || source.moduleId !== 'math' ||
        typeof source.route !== 'string' || !/^\/space\?snapshot=[A-Za-z0-9_-]{1,80}$/.test(source.route) ||
        typeof source.label !== 'string' || !source.label.trim() || source.label.length > 160 || /[\x00-\x1f\x7f]/.test(source.label)) {
      throw new Error('任务来源参数无效。');
    }
    return { moduleId: 'math', route: source.route, label: source.label.trim() };
  }
};

const DB = {
  _data: null,
  _loadFailed: false,
  _primaryMissing: false,
  _recovery: null,
  _isNew: false,
  _baseline: null,
  _lastRaw: null,
  _saveError: '',
  _pendingFailed: null,
  _primary: false,
  _revision: 0,
  _writeQueue: Promise.resolve(),
  _inFlight: 0,
  _legacyChanged: false,

  adopt(record) {
    const raw = JSON.stringify(record.data);
    this.rememberSnapshot(this.readSnapshot(raw), raw);
    this._revision = record.revision;
    this._legacy = record.legacy;
    this._loadFailed = false;
    try { this._legacyChanged = localStorage.getItem('flowtask_v2') !== (record.legacy?.v2Raw ?? null); } catch { this._legacyChanged = true; }
  },

  async loadPrimary() {
    this._primary = true;
    let prepared = false, committed = false;
    try { this._lastRaw = localStorage.getItem('flowtask_v2') ?? localStorage.getItem('flowtask_v1'); } catch {}
    try {
      let record = await PrimaryStore.read();
      if (!record) {
        if (localStorage.getItem('flowtask_primary_v3')) {
          const missing = new Error('已升级的主库不存在（浏览器可能因磁盘空间不足清理了站点数据），未自动导入旧库以免复活已删除任务');
          missing.code = 'PRIMARY_MISSING';
          throw missing;
        }
        const v2Raw = localStorage.getItem('flowtask_v2');
        const v1Raw = v2Raw === null ? localStorage.getItem('flowtask_v1') : null;
        const raw = v2Raw ?? v1Raw;
        this._lastRaw = raw;
        const data = raw === null ? this._defaultData() : this.readSnapshot(raw);
        localStorage.setItem('flowtask_primary_v3', 'prepared');
        prepared = true;
        record = await PrimaryStore.initialize(data, { raw, key: v2Raw !== null ? 'flowtask_v2' : v1Raw !== null ? 'flowtask_v1' : null, v2Raw });
        committed = true;
      }
      this.adopt(record);
    } catch (error) {
      if (prepared && !committed) { try { localStorage.removeItem('flowtask_primary_v3'); } catch {} }
      this._loadFailed = true;
      this._primaryMissing = error.code === 'PRIMARY_MISSING';
      this._data = this._defaultData();
      this._baseline = JSON.parse(JSON.stringify(this._data));
      this._saveError = this._primaryMissing
        ? this._missingPrimaryMessage() + '正在查找本机自动备份…'
        : `本机事务库未打开：${error.message}。原数据未清除，请导出备份后重试。`;
    }
  },

  _missingPrimaryMessage() {
    return '本机事务库未打开：已升级的主库不存在（浏览器可能因磁盘空间不足清理了站点数据），未自动导入旧库以免复活已删除任务。';
  },

  // The browser can evict IndexedDB on its own. When the upgrade flag proves
  // this origin had a primary database, offer the newest server-side snapshot
  // instead of leaving the page empty and blocking every write.
  async findRecoverySnapshot() {
    if (!this._loadFailed || !this._primaryMissing || typeof fetch === 'undefined') return null;
    try {
      const base = DailyBackupManager.backupBase();
      const signal = typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(4000) : undefined;
      const [locationResponse, listResponse] = await Promise.all([
        fetch(base + '/api/backup/location', { signal }),
        fetch(base + '/api/backups', { signal })
      ]);
      if (!locationResponse.ok) throw new Error('备份服务不可用');
      const locationInfo = await locationResponse.json();
      if (!locationInfo.ok) throw new Error('备份目录不可读');
      const directory = String(locationInfo.relativeDirectory || 'backup').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
      let savedAt = null;
      if (listResponse.ok) {
        const list = await listResponse.json();
        savedAt = (list.backups || []).find(file => file.filename === 'latest.json')?.mtime || null;
      }
      const response = await fetch(`${base}/${directory.split('/').map(encodeURIComponent).join('/')}/latest.json`, { signal });
      if (!response.ok) throw new Error('还没有可恢复的自动备份');
      const data = this.readSnapshot(await response.text());
      if (!data.tasks.length) throw new Error('最新备份中没有任务');
      this._recovery = { data, savedAt };
      const when = savedAt ? new Date(savedAt).toLocaleString('zh-CN', { hour12: false, timeZone: 'Asia/Shanghai' }) : '最近一次';
      this._saveError = this._missingPrimaryMessage() + `已找到 ${when} 的自动备份（${data.tasks.length} 个任务），可点击“恢复此备份”。`;
      if (typeof document !== 'undefined' && typeof document.getElementById === 'function') updateStorageNotice();
      return this._recovery;
    } catch (error) {
      this._saveError = this._missingPrimaryMessage() + `未找到可用的自动备份（${error.message}）。可用“导入 JSON”选择备份目录中的 latest.json。`;
      if (typeof document !== 'undefined' && typeof document.getElementById === 'function') updateStorageNotice();
      return null;
    }
  },

  async currentRaw() {
    if (!this._primary) return localStorage.getItem('flowtask_v2');
    const record = await PrimaryStore.read();
    if (!record) throw new Error('主库已被清除，请先导出本页数据');
    return JSON.stringify(record.data);
  },

  async write(command, ...args) {
    if (!this._primary) {
      if (typeof command !== 'function') return this[command](...args);
      const result = command(this); this.save(); return result;
    }
    this._inFlight++;
    if (typeof document.getElementById === 'function') updateStorageNotice();
    const execute = async () => {
      if (this._loadFailed) throw new Error('主库未正常打开，未写入数据');
      const draft = Object.create(this);
      draft._data = JSON.parse(JSON.stringify(this._data));
      draft._strictWrite = false;
      draft.save = () => true;
      try {
        const result = typeof command === 'function' ? command(draft) : draft[command](...args);
        if (result?.then) throw new Error('事务草稿操作必须同步完成');
        const record = await PrimaryStore.commit(this._baseline, draft._data,
          (base, local, remote) => this.mergeSnapshots(base, local, remote),
          data => { data.tasks.forEach(task => { TaskDates.validate(task); if (task.noteImages !== undefined) NoteImages.validate(task.noteImages); }); (data.deadlines || []).forEach(goal => { if (goal.noteImages !== undefined) NoteImages.validate(goal.noteImages); }); (data.reminders || []).forEach(rem => RoutineSchedule.validate(rem)); (data.memberships || []).forEach(m => MembershipRules.validate(m)); },
          draft._strictWrite ? this._revision : null);
        this.adopt(record);
        try { localStorage.setItem('flowtask_v3_signal', `${record.revision}:${record.committedAt}`); } catch {}
        try { if (typeof DailyBackupManager !== 'undefined') DailyBackupManager.scheduleBackup(); } catch {}
        return result;
      } catch (error) {
        this._pendingFailed = draft._data;
        this._saveError = `未保存：${error.message}`;
        showToast(this._saveError, 'warning');
        if (typeof document.getElementById === 'function') updateStorageNotice();
        const failure = new Error(this._saveError); failure.name = 'FlowTaskSaveError'; throw failure;
      }
    };
    const result = this._writeQueue.then(execute);
    this._writeQueue = result.catch(() => {});
    try { return await result; } finally { this._inFlight--; if (typeof document.getElementById === 'function') updateStorageNotice(); }
  },

  async replace(data, expectedRaw) {
    if (!this._primary) return this.replaceSnapshot(data, expectedRaw);
    if (this._loadFailed && this._revision === 0) {
      this.validateData(data);
      const v2Raw = localStorage.getItem('flowtask_v2');
      const record = await PrimaryStore.initialize(data, { raw: this._lastRaw, key: 'manual-recovery', v2Raw }, true);
      this.adopt(record);
      try { localStorage.setItem('flowtask_primary_v3', 'prepared'); } catch {}
      return;
    }
    return this.write(draft => {
      if (draft._lastRaw !== expectedRaw) throw new Error('数据已变化，请重新预览');
      draft.validateData(data);
      draft._data = JSON.parse(JSON.stringify(data));
      draft._strictWrite = true;
    });
  },

  async refresh() {
    if (!this._primary) return this.syncFromStorage();
    if (this._loadFailed || this._saveError || this._inFlight) return false;
    const record = await PrimaryStore.read();
    if (!record) throw new Error('主库已被清除，请导出当前页面备份');
    this._legacyChanged = localStorage.getItem('flowtask_v2') !== (record.legacy?.v2Raw ?? null);
    if (record.revision === this._revision) return false;
    this.adopt(record); return true;
  },

  // Local snapshots predate the import schema. Repair fields independently,
  // retain unrenderable records, and never replace storage merely by opening it.
  readSnapshot(raw) {
    const data = JSON.parse(raw);
    if (!data || typeof data !== 'object' || !Array.isArray(data.tasks)) throw new Error('任务数据无法读取');
    if (data.meta?.version > 3 || data.version > 3) throw new Error('数据来自更新版本，请升级应用后读取');
    data.tasks.filter(task => task && typeof task === 'object').forEach(task => TaskDates.validate(task));
    const recovery = Array.isArray(data.recoveryRecords) ? data.recoveryRecords.slice() : [];
    const normalizeRows = (rows, kind) => {
      if (rows == null) return [];
      if (!Array.isArray(rows)) { recovery.push({ kind, original: rows }); return []; }
      const ids = new Set();
      return rows.flatMap((original, index) => {
        if (!original || typeof original !== 'object' || Array.isArray(original)) {
          recovery.push({ kind, original }); return [];
        }
        const row = { ...original };
        // A deterministic legacy timestamp keeps repeated reads comparable.
        if (['tasks', 'projects', 'reminders', 'deadlines', 'memberships', 'membershipCategories'].includes(kind) && !row.createdAt) row.createdAt = data.meta?.createdAt || '1970-01-01T00:00:00.000Z';
        for (const key of ['id', 'title', 'name', 'text', 'notes', 'trigger', 'projectId', 'categoryId']) {
          if (row[key] != null) row[key] = String(row[key]);
        }
        if (!row.id || ids.has(row.id)) row.id = `${kind}-${index}-recovered`;
        while (ids.has(row.id)) row.id += '-copy';
        ids.add(row.id);
        for (const key of ['priority', 'urgent', 'important', 'estimatedMinutes', 'deferCount', 'order']) {
          if (row[key] != null) row[key] = Number.isFinite(Number(row[key])) ? Math.max(0, Number(row[key])) : 0;
        }
        for (const key of ['done', 'isActive', 'isQuick', 'frozen', 'used']) {
          if (row[key] != null) row[key] = row[key] === true || row[key] === 1 || row[key] === 'true' || row[key] === '1';
        }
        for (const key of ['dueDate', 'lastDueDate', 'freezeDate', 'startDate', 'endDate', 'targetDate', 'date', 'expireDate']) {
          if (row[key] != null && !isValidDateStr(row[key])) row[key] = null;
        }
        if (row.targetTime != null && !/^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(row.targetTime)) row.targetTime = '23:59';
        if (row.color != null && !/^#[0-9a-f]{6}$/i.test(row.color)) {
          row.color = /^#[0-9a-f]{3}$/i.test(row.color) ? '#' + row.color.slice(1).split('').map(c => c + c).join('') : '#7c6af7';
        }
        for (const key of ['subtasks', 'milestones']) {
          if (row[key] != null) row[key] = normalizeRows(row[key], `${kind}-${row.id}-${key}`);
        }
        if (row.tags != null) row.tags = Array.isArray(row.tags) ? row.tags.map(String) : [];
        if (row.completedDates != null) row.completedDates = Array.isArray(row.completedDates) ? [...new Set(row.completedDates.filter(isValidDateStr))] : [];
        if (['tasks', 'deadlines'].includes(kind)) {
          if (row.status == null && (row.completed === true || row.done === true || row.completedAt)) row.status = 'completed';
          if (!['active', 'completed'].includes(row.status)) row.status = 'active';
        }
        if (JSON.stringify(row) !== JSON.stringify(original)) recovery.push({ kind, original });
        return [row];
      });
    };
    data.tasks = normalizeRows(data.tasks, 'tasks').map(t => this._migrateTask(t, data.meta?.version || 1));
    data.deletedTasks = normalizeRows(data.deletedTasks, 'deletedTasks').flatMap(row => {
      const tasks = normalizeRows([row.task], 'tasks');
      return tasks.length ? [{ ...row, task: this._migrateTask(tasks[0]) }] : [];
    });
    data.projects = normalizeRows(data.projects, 'projects').map(p => ({ ...p, name: p.name || '未命名项目', color: p.color || '#7c6af7' }));
    data.reminders = normalizeRows(data.reminders, 'reminders').map(r => this._migrateReminder(r));
    data.deadlines = normalizeRows(data.deadlines, 'deadlines').map(d => this._migrateDeadline(d));
    // 会员模块：缺失键视为空集（老数据），分类缺失时仅补通用分类字典，绝不注入历史条目。
    if (data.memberships === undefined) data.memberships = [];
    data.memberships = normalizeRows(data.memberships, 'memberships').map(m => {
      const migrated = this._migrateMembership(m);
      if (['cost', 'costCycle', 'remindDays', 'status', 'renewalDay'].some(key => Object.hasOwn(m, key) && m[key] !== migrated[key])) recovery.push({ kind: 'memberships', original: m });
      return migrated;
    });
    if (data.membershipCategories === undefined) data.membershipCategories = MembershipRules.defaultCategories().map((c, i) => ({ id: `memcat-default-${i}`, name: c.name, color: c.color, createdAt: data.meta?.createdAt || '1970-01-01T00:00:00.000Z' }));
    data.membershipCategories = normalizeRows(data.membershipCategories, 'membershipCategories').map(c => this._migrateMembershipCategory(c));
    const membershipCatIds = new Set(data.membershipCategories.map(c => c.id));
    data.memberships.forEach(m => { if (m.categoryId && !membershipCatIds.has(m.categoryId)) m.categoryId = null; });
    data.settings = { ...this._defaultData().settings, ...(data.settings && typeof data.settings === 'object' && !Array.isArray(data.settings) ? data.settings : {}) };
    if (recovery.length) data.recoveryRecords = recovery;
    return data;
  },

  rememberSnapshot(data, raw) {
    this._data = data;
    this._baseline = JSON.parse(JSON.stringify(data));
    this._lastRaw = raw;
    this._saveError = '';
    this._pendingFailed = null;
  },

  // Three-way merge: an unchanged field in this page cannot undo another
  // page's completion or delete its new tasks. Conflicting edits are rejected.
  mergeSnapshots(base, local, remote, key = '') {
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    if (same(local, base)) return remote;
    if (same(remote, base) || same(local, remote)) return local;
    if (Array.isArray(base) && Array.isArray(local) && Array.isArray(remote)) {
      if (key === 'completedDates') {
        return [...new Set([...remote.filter(d => !base.includes(d) || local.includes(d)), ...local.filter(d => !base.includes(d))])];
      }
      if (['tasks', 'deletedTasks', 'projects', 'reminders', 'deadlines', 'memberships', 'membershipCategories', 'subtasks', 'milestones', 'noteImages'].includes(key)) {
        const b = new Map(base.map(r => [r.id, r]));
        const l = new Map(local.map(r => [r.id, r]));
        const r = new Map(remote.map(row => [row.id, row]));
        return [...new Set([...r.keys(), ...l.keys()])].flatMap(id => {
          const merged = this.mergeSnapshots(b.get(id), l.get(id), r.get(id), id);
          return merged === undefined ? [] : [merged];
        });
      }
    }
    const object = v => v && typeof v === 'object' && !Array.isArray(v);
    if (object(base) && object(local) && object(remote)) {
      const result = {};
      for (const field of new Set([...Object.keys(base), ...Object.keys(local), ...Object.keys(remote)])) {
        if (['__proto__', 'constructor', 'prototype'].includes(field)) continue;
        const value = this.mergeSnapshots(base[field], local[field], remote[field], field);
        if (value !== undefined) result[field] = value;
      }
      return result;
    }
    throw new Error('另一页面也修改了同一内容，本次未覆盖；请核对最新内容后重试');
  },

  failSave(message) {
    this._pendingFailed = JSON.parse(JSON.stringify(this._data));
    if (this._baseline) this._data = JSON.parse(JSON.stringify(this._baseline));
    this._saveError = message;
    showToast(message, 'warning');
    if (typeof document.getElementById === 'function') updateStorageNotice();
    const error = new Error(message);
    error.name = 'FlowTaskSaveError';
    throw error; // Stop the caller before it closes the form or reports success.
  },

  backupSnapshot(raw) {
    if (raw === null) return;
    // Keep the first pre-upgrade snapshot and the previous successful snapshot.
    if (!localStorage.getItem('flowtask_recovery_original')) localStorage.setItem('flowtask_recovery_original', raw);
    localStorage.setItem('flowtask_recovery_previous', raw);
  },

  replaceSnapshot(data, expectedRaw) {
    this.validateData(data);
    if (localStorage.getItem('flowtask_v2') !== expectedRaw || this._lastRaw !== expectedRaw) throw new Error('其他页面已更新数据，请重新预览');
    const raw = JSON.stringify(data);
    this.backupSnapshot(expectedRaw);
    if (localStorage.getItem('flowtask_v2') !== expectedRaw) throw new Error('另一页面正在保存，请重试');
    localStorage.setItem('flowtask_v2', raw);
    this.rememberSnapshot(data, raw);
    this._loadFailed = false;
  },

  // Validate the complete snapshot before migration or replacement.
  validateData(data) {
    const object = value => value && typeof value === 'object' && !Array.isArray(value);
    if (!object(data) || !Array.isArray(data.tasks)) throw new Error('任务数据格式错误');
    if (data.meta?.version > 3 || data.version > 3) throw new Error('数据来自更新版本，请升级应用后读取');
    const validateRows = (rows, kind) => {
      if (!Array.isArray(rows)) throw new Error(`${kind} 必须为数组`);
      const ids = new Set();
      for (const row of rows) {
        if (!object(row)) throw new Error(`${kind} 包含无效记录`);
        for (const [key, value] of Object.entries(row)) {
          if (value == null) continue;
          if (['id', 'title', 'name', 'text', 'notes', 'trigger', 'projectId', 'goalId', 'milestoneId', 'formerGoalId', 'formerMilestoneId', 'status', 'type', 'category', 'createdAt', 'completedAt', 'targetTime', 'categoryId', 'costCycle', 'usedAt', 'deletedAt', 'updatedAt'].includes(key) && typeof value !== 'string') throw new Error(`${key} 必须为文本`);
          if (key === 'id' && (!/^[\w-]+$/.test(value) || ids.has(value))) throw new Error('ID 无效或重复');
          if (key === 'id') ids.add(value);
          if (['priority', 'urgent', 'important', 'estimatedMinutes', 'deferCount', 'order', 'cost', 'remindDays'].includes(key) && (typeof value !== 'number' || !Number.isFinite(value) || value < 0)) throw new Error(`${key} 数值无效`);
          if (['done', 'isActive', 'isQuick', 'frozen', 'planLocked', 'used', 'quadrantAssigned'].includes(key) && typeof value !== 'boolean') throw new Error(`${key} 必须为布尔值`);
          if (['dueDate', 'plannedDate', 'deadlineAt', 'legacyDueDate', 'lastDueDate', 'freezeDate', 'startDate', 'endDate', 'targetDate', 'date', 'expireDate'].includes(key) && !isValidDateStr(value)) throw new Error(`${key} 日期无效`);
          if (key === 'dateResolution' && !['pending', 'planned', 'deadline', 'both', 'none'].includes(value)) throw new Error('日期确认状态无效');
          if (key === 'targetTime' && !/^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(value)) throw new Error('截止时间无效');
          if (key === 'color' && (typeof value !== 'string' || !/^#[0-9a-f]{6}$/i.test(value))) throw new Error('颜色格式无效');
          if (key === 'costCycle' && !MembershipRules.COST_CYCLES.includes(value)) throw new Error('计费周期无效');
          if (key === 'status' && kind === 'memberships' && !['active', 'deleted'].includes(value)) throw new Error('会员状态无效');
          if (['subtasks', 'milestones'].includes(key)) validateRows(value, key);
          if (key === 'task' && kind === 'deletedTasks') validateRows([value], 'tasks');
          if (key === 'tags' && (!Array.isArray(value) || value.some(v => typeof v !== 'string'))) throw new Error('标签格式无效');
          if (key === 'source') TaskSource.validate(value);
          if (key === 'noteImages') NoteImages.validate(value);
          if (key === 'completedDates' && (!Array.isArray(value) || value.some(v => !isValidDateStr(v)))) throw new Error('打卡日期无效');
        }
      }
    };
    for (const key of ['tasks', 'deletedTasks', 'projects', 'reminders', 'deadlines', 'memberships', 'membershipCategories']) {
      if (data[key] !== undefined) validateRows(data[key], key);
    }
    if (data.deletedTasks?.some(row => !object(row.task) || !row.task.id)) throw new Error('回收记录格式错误');
    if (data.recoveryRecords !== undefined && !Array.isArray(data.recoveryRecords)) throw new Error('恢复记录格式错误');
    data.tasks.forEach(task => TaskDates.validate(task));
    (data.reminders || []).forEach(rem => RoutineSchedule.validate(rem));
    (data.memberships || []).forEach(m => MembershipRules.validate(m));
    if (data.settings !== undefined && !object(data.settings)) throw new Error('设置格式错误');
    return data;
  },

  _defaultData() {
    return {
      tasks: [], deletedTasks: [], projects: [], reminders: [], deadlines: [],
      memberships: [], membershipCategories: MembershipRules.defaultCategories().map((c, i) => ({ id: `memcat-default-${i}`, name: c.name, color: c.color, createdAt: '1970-01-01T00:00:00.000Z' })),
      settings: { showCompletedInline: false, dailyWorkloadLimit: 360, autoFreezeDays: 3, lastReviewDate: null, theme: 'dark' },
      meta: { version: 2, createdAt: new Date().toISOString() }
    };
  },

  // Explicit fixtures for legacy-data regression tests; never seeded on startup.
  _exampleData() {
    return {
      tasks: [],
      projects: [
        { id: 'proj-work', name: '工作', color: '#7c6af7', createdAt: new Date().toISOString() },
        { id: 'proj-study', name: '学习', color: '#06b6d4', createdAt: new Date().toISOString() },
        { id: 'proj-personal', name: '个人', color: '#22c55e', createdAt: new Date().toISOString() }
      ],
      reminders: [
        { id: 'rem-1', title: '掘金社区 / 平台每日签到', type: 'permanent', startDate: null, endDate: null, completedDates: [], isActive: true, createdAt: new Date().toISOString() },
        { id: 'rem-2', title: '背单词 / 英语学习 15 分钟', type: 'permanent', startDate: null, endDate: null, completedDates: [], isActive: true, createdAt: new Date().toISOString() },
        { id: 'rem-3', title: '早晨规划今日核心目标', type: 'permanent', startDate: null, endDate: null, completedDates: [], isActive: true, createdAt: new Date().toISOString() }
      ],
      deadlines: [
        {
          id: 'ddl-1',
          title: '2026 蓝桥杯全国软件大赛（软件类初赛）',
          category: 'competition',
          targetDate: getUpcomingDates(24)[23] || '2026-10-15',
          targetTime: '23:59',
          startDate: getTodayStr(),
          priority: 1,
          color: '#7c6af7',
          status: 'active',
          completedAt: null,
          notes: '官网: https://dasai.lanqiao.cn/\n个人赛软件类 C/C++ 组，重点复习动态规划、图论最短路、二分查找与树状数组。',
          milestones: [
            { id: 'm1', text: '完成校内选拔赛报名与缴费', date: getTodayStr(), done: true },
            { id: 'm2', text: '刷历年真题 80 道与算法模版梳理', date: getUpcomingDates(12)[11] || '2026-09-20', done: false },
            { id: 'm3', text: '全真模拟机考实操与环境演练', date: getUpcomingDates(20)[19] || '2026-10-05', done: false }
          ],
          createdAt: new Date().toISOString(),
          order: 0
        },
        {
          id: 'ddl-2',
          title: '全国大学生数学建模竞赛论文提交',
          category: 'competition',
          targetDate: getUpcomingDates(5)[4] || '2026-09-15',
          targetTime: '20:00',
          startDate: getTodayStr(),
          priority: 1,
          color: '#ef4444',
          status: 'active',
          completedAt: null,
          notes: '三人团队协作，负责 Python 数据清洗与规划建模，论文必须严格按国赛格式排版。',
          milestones: [
            { id: 'm4', text: '团队选题开会与赛题背景调研', date: getTodayStr(), done: true },
            { id: 'm5', text: '模型建立与 Python 代码仿真出图', date: getUpcomingDates(3)[2] || '2026-09-10', done: false },
            { id: 'm6', text: '论文撰写查重与系统终稿上传', date: getUpcomingDates(5)[4] || '2026-09-15', done: false }
          ],
          createdAt: new Date().toISOString(),
          order: 1
        },
        {
          id: 'ddl-3',
          title: '操作系统与分布式系统课程大作业设计报告',
          category: 'homework',
          targetDate: getUpcomingDates(14)[13] || '2026-09-28',
          targetTime: '23:59',
          startDate: getTodayStr(),
          priority: 2,
          color: '#06b6d4',
          status: 'active',
          completedAt: null,
          notes: '实现用户态多线程调度器及压力测试，提交 GitHub 源码与完整 10 页 PDF 实验报告。',
          milestones: [
            { id: 'm7', text: '核心调度算法编写与单元测试', date: getUpcomingDates(7)[6] || '2026-09-18', done: true },
            { id: 'm8', text: '压测数据对比与图表生成', date: getUpcomingDates(11)[10] || '2026-09-24', done: false }
          ],
          createdAt: new Date().toISOString(),
          order: 2
        }
      ],
      settings: { showCompletedInline: false, dailyWorkloadLimit: 360, autoFreezeDays: 3, lastReviewDate: null, theme: 'dark' },
      meta: { version: 2, createdAt: new Date().toISOString() }
    };
  },

  load() {
    this._loadFailed = false;
    this._isNew = false;
    try {
      const raw = localStorage.getItem('flowtask_v2');
      this._lastRaw = raw;
      // migrate from v1
      if (!raw) {
        const v1 = localStorage.getItem('flowtask_v1');
        if (v1) {
          this.rememberSnapshot(this.readSnapshot(v1), raw);
          return;
        }
      }
      this._isNew = !raw;
      this.rememberSnapshot(raw ? this.readSnapshot(raw) : this._defaultData(), raw);
      if (raw) return;
      this.save();
    } catch (e) {
      console.warn('DB load error; preserving stored data:', e);
      this._loadFailed = true;
      this._isNew = false;
      this._data = this._defaultData();
      this._data.tasks = [];
      this._data.reminders = [];
      this._data.deadlines = [];
      this._baseline = JSON.parse(JSON.stringify(this._data));
      showToast('本地数据读取失败，已保护原数据；请检查备份后重新导入', 'warning');
    }
  },

  _migrateTask(t, sourceVersion = 2) {
    return {
      ...t,
      dateResolution: t.dateResolution || (t.dueDate ? 'pending' : 'none'),
      dateSource: t.dateSource || { version: sourceVersion },
      legacyDueDate: t.legacyDueDate ?? (t.dateResolution ? null : t.dueDate || null),
      plannedDate: t.plannedDate ?? null,
      deadlineAt: t.deadlineAt ?? null,
      id: t.id || this.generateId(),
      title: t.title || '',
      notes: t.notes || '',
      noteImages: t.noteImages || [],
      status: t.status || 'active',
      priority: t.priority || 0,
      urgent: t.urgent !== undefined ? t.urgent : 0,    // 0=no, 1=yes
      important: t.important !== undefined ? t.important : 0, // 0=no, 1=yes
      projectId: t.projectId || null,
      goalId: t.goalId || null,
      milestoneId: t.milestoneId || null,
      dueDate: t.dueDate || null,
      trigger: t.trigger || '',          // If-Then 执行意图
      estimatedMinutes: t.estimatedMinutes || 0, // 预估工时
      deferCount: t.deferCount || 0,     // 连续延期次数
      lastDueDate: t.lastDueDate || null, // 上次截止日期（用于检测延期）
      isQuick: t.isQuick || false,       // GTD 2分钟规则
      frozen: t.frozen || false,
      planLocked: !!t.planLocked,
      freezeDate: t.freezeDate || null,  // 冷冻日期
      subtasks: Array.isArray(t.subtasks) ? t.subtasks : [],
      tags: Array.isArray(t.tags) ? t.tags : [],
      createdAt: t.createdAt || new Date().toISOString(),
      completedAt: t.completedAt || null,
      order: t.order !== undefined ? t.order : 9999
    };
  },

  _migrateReminder(r) {
    RoutineSchedule.validate(r);
    const records = { ...r.records };
    for (const date of r.completedDates || []) if (!records[date]) records[date] = { status: 'done', source: 'legacy', recordedAt: null };
    return {
      ...r,
      id: r.id || this.generateId(),
      title: r.title || '',
      type: r.type || 'permanent', // 'permanent' | 'range'
      startDate: r.startDate || null,
      endDate: r.endDate || null,
      frequency: r.frequency || 'daily', weekdays: r.weekdays || [], records,
      completedDates: Object.keys(records).filter(date => records[date].status === 'done').sort(),
      isActive: r.isActive !== undefined ? r.isActive : true,
      createdAt: r.createdAt || new Date().toISOString()
    };
  },

  _migrateDeadline(d) {
    return {
      ...d,
      id: d.id || this.generateId(),
      title: d.title || '',
      category: d.category || 'competition', // competition | exam | project | homework | goal | custom
      targetDate: d.targetDate || getTodayStr(),
      targetTime: d.targetTime || '23:59',
      startDate: d.startDate || null,
      priority: d.priority !== undefined ? d.priority : 1,
      color: d.color || '#7c6af7',
      status: d.status || 'active', // 'active' | 'completed'
      completedAt: d.completedAt || null,
      notes: d.notes || '',
      noteImages: d.noteImages || [],
      milestones: Array.isArray(d.milestones) ? d.milestones.map(m => ({
        ...m,
        id: m.id || this.generateId(),
        text: m.text || '',
        date: m.date || null,
        done: !!m.done
      })) : [],
      createdAt: d.createdAt || new Date().toISOString(),
      order: d.order !== undefined ? d.order : 0
    };
  },

  _migrateMembership(m) {
    const row = {
      ...m,
      id: m.id || this.generateId(),
      name: m.name || '未命名会员',
      categoryId: m.categoryId || null,
      expireDate: m.expireDate || getTodayStr(),
      renewalDay: Number.isInteger(m.renewalDay) && m.renewalDay >= 1 && m.renewalDay <= 31 ? m.renewalDay : null,
      remindDays: Number.isFinite(Number(m.remindDays)) ? Math.min(365, Math.max(0, Math.round(Number(m.remindDays)))) : 7,
      note: m.note || '',
      cost: typeof m.cost === 'number' && Number.isFinite(m.cost) && m.cost >= 0 ? m.cost : null,
      costCycle: MembershipRules.COST_CYCLES.includes(m.costCycle) ? m.costCycle : null,
      used: !!m.used,
      status: m.status === 'deleted' ? 'deleted' : 'active',
      usedAt: m.usedAt || null,
      deletedAt: m.deletedAt || null,
      createdAt: m.createdAt || new Date().toISOString(),
      updatedAt: m.updatedAt || m.createdAt || new Date().toISOString(),
      order: m.order !== undefined ? m.order : 0
    };
    delete row.categoryName;
    return row;
  },

  _migrateMembershipCategory(c) {
    return {
      ...c,
      id: c.id || this.generateId(),
      name: c.name || '未分类',
      color: /^#[0-9a-f]{6}$/i.test(c.color || '') ? c.color : '#60a5fa',
      createdAt: c.createdAt || new Date().toISOString()
    };
  },

  save() {
    if (this._primary) return this.failSave('检测到未经事务入口的写入，已撤回本次修改');
    if (this._loadFailed) {
      return this.failSave('本地数据读取失败，本次未保存；请先导出原始数据或恢复备份');
    }
    try {
      const currentRaw = localStorage.getItem('flowtask_v2');
      let next = this._data;
      if (currentRaw !== this._lastRaw) {
        if (currentRaw === null) throw new Error('其他页面清除了存储，本次未覆盖；请先导出备份');
        const remote = this.readSnapshot(currentRaw);
        next = this.mergeSnapshots(this._baseline, this._data, remote);
      }
      next.tasks.forEach(task => TaskDates.validate(task));
      (next.reminders || []).forEach(rem => RoutineSchedule.validate(rem));
      (next.memberships || []).forEach(m => MembershipRules.validate(m));
      this.backupSnapshot(currentRaw);
      if (localStorage.getItem('flowtask_v2') !== currentRaw) throw new Error('另一页面正在保存，本次未覆盖，请重试');
      const raw = JSON.stringify(next);
      localStorage.setItem('flowtask_v2', raw);
      this.rememberSnapshot(next, raw);
      if (typeof DailyBackupManager !== 'undefined' && DailyBackupManager.scheduleBackup) {
        DailyBackupManager.scheduleBackup();
      }
      return true;
    } catch (e) {
      return this.failSave(e.message.includes('页面') ? e.message : '保存失败，本次操作未生效；请检查存储空间并导出备份');
    }
  },

  syncFromStorage() {
    if (this._loadFailed || this._saveError) return false;
    const raw = localStorage.getItem('flowtask_v2');
    if (raw === this._lastRaw) return false;
    if (raw === null) { this._saveError = '存储已被其他页面清除，请先导出当前数据'; return false; }
    const remote = this.readSnapshot(raw);
    const merged = this.mergeSnapshots(this._baseline, this._data, remote);
    this._data = merged;
    this._baseline = JSON.parse(JSON.stringify(remote));
    this._lastRaw = raw;
    return true;
  },

  get tasks() { return this._data.tasks; },
  get projects() { return this._data.projects; },
  get reminders() { return this._data.reminders; },
  get deadlines() { return this._data.deadlines || []; },
  get memberships() { return this._data.memberships || []; },
  get membershipCategories() { return this._data.membershipCategories || []; },
  get settings() { return this._data.settings; },

  generateId() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  },

  addTask(task) {
    if (task.quadrantAssigned !== undefined && typeof task.quadrantAssigned !== 'boolean') throw new Error('象限分类状态无效');
    if (task.source !== undefined) task = { ...task, source: TaskSource.validate(task.source) };
    if (task.goalId || task.milestoneId) this.validateGoalLink(task.goalId, task.milestoneId);
    const t = this._migrateTask({
      ...task,
      quadrantAssigned: task.quadrantAssigned ?? (task.urgent !== undefined || task.important !== undefined),
      plannedDate: task.plannedDate ?? task.dueDate ?? null,
      dueDate: task.plannedDate ?? task.dueDate ?? null,
      deadlineAt: task.deadlineAt || null,
      dateResolution: 'none',
      id: this.generateId(),
      createdAt: new Date().toISOString(),
      order: this._data.tasks.length,
      status: 'active'
    });
    this._data.tasks.push(t);
    this.save();
    return t;
  },

  updateTask(id, updates) {
    const idx = this._data.tasks.findIndex(t => t.id === id);
    if (idx === -1) return null;
    // Check defer: if dueDate is being pushed forward
    const existing = this._data.tasks[idx];
    updates = { ...updates };
    if (updates.quadrantAssigned !== undefined && typeof updates.quadrantAssigned !== 'boolean') throw new Error('象限分类状态无效');
    if (updates.source !== undefined) updates.source = TaskSource.validate(updates.source);
    if (existing.planLocked && updates.planLocked !== false &&
      (Object.hasOwn(updates, 'dueDate') && updates.dueDate !== existing.dueDate || Object.hasOwn(updates, 'plannedDate') && updates.plannedDate !== existing.plannedDate || Object.hasOwn(updates, 'frozen') && updates.frozen !== existing.frozen)) throw new Error('计划已锁定，请先在任务详情解锁');
    if (Object.hasOwn(updates, 'goalId') || Object.hasOwn(updates, 'milestoneId')) {
      const goalId = Object.hasOwn(updates, 'goalId') ? updates.goalId : existing.goalId;
      const milestoneId = Object.hasOwn(updates, 'milestoneId') ? updates.milestoneId : existing.milestoneId;
      if (goalId !== existing.goalId || milestoneId !== existing.milestoneId) this.validateGoalLink(goalId, milestoneId);
    }
    if (Object.hasOwn(updates, 'plannedDate')) updates.dueDate = updates.plannedDate;
    if (Object.hasOwn(updates, 'dueDate') && updates.dueDate !== existing.dueDate) {
      try { Object.assign(updates, TaskDates.changePlan(existing, updates.dueDate)); }
      catch (error) { showToast(error.message, 'warning'); throw error; }
    }
    if (Object.hasOwn(updates, 'deadlineAt') && updates.deadlineAt !== null && !isValidDateStr(updates.deadlineAt)) throw new Error('真实截止日期无效');
    if (TaskDates.pending(existing) && Object.hasOwn(updates, 'deadlineAt') && updates.deadlineAt !== existing.deadlineAt) {
      updates.dateSource = { ...existing.dateSource, ...updates.dateSource, deadlineEditedAt: new Date().toISOString() };
    }
    if (updates.dueDate && existing.dueDate && updates.dueDate > existing.dueDate) {
      updates.deferCount = (existing.deferCount || 0) + 1;
      updates.lastDueDate = existing.dueDate;
    }
    this._data.tasks[idx] = { ...existing, ...updates };
    this.save();
    return this._data.tasks[idx];
  },

  previewDateResolution(ids, choice) {
    const selected = new Set(ids);
    if (!selected.size) throw new Error('请至少选择一个任务');
    const tasks = this.tasks.map(task => selected.has(task.id) ? TaskDates.resolve(task, choice) : { ...task });
    if (tasks.filter(task => selected.has(task.id)).length !== selected.size) throw new Error('任务已变化，请重新预览');
    const today = getTodayStr();
    const dates = getPlanDates();
    const count = rows => ({ today: rows.filter(t => t.status === 'active' && !t.frozen && t.dueDate === today).length,
      plan: rows.filter(t => t.status === 'active' && !t.frozen && dates.includes(t.dueDate)).length,
      overdue: rows.filter(t => t.status === 'active' && !t.frozen && t.dueDate && t.dueDate < today).length });
    return { tasks, before: count(this.tasks), after: count(tasks), count: selected.size };
  },

  confirmDateResolution(ids, choice, expectedRaw) {
    if ((!this._primary && localStorage.getItem('flowtask_v2') !== expectedRaw) || this._lastRaw !== expectedRaw) throw new Error('数据已变化，请关闭设置后重新预览');
    this._strictWrite = true;
    const preview = this.previewDateResolution(ids, choice);
    this._data.tasks = preview.tasks;
    this.save();
    return preview.count;
  },

  deleteTask(id) {
    const task = this._data.tasks.find(t => t.id === id);
    if (!task) return;
    this._data.deletedTasks ||= [];
    this._data.deletedTasks.push({ id: this.generateId(), task: JSON.parse(JSON.stringify(task)), deletedAt: new Date().toISOString() });
    this._data.tasks = this._data.tasks.filter(t => t.id !== id);
    this.save();
  },

  restoreTask(deletionId) {
    const record = (this._data.deletedTasks || []).find(row => row.id === deletionId);
    if (!record) throw new Error('回收记录已变化，请重新打开设置');
    if (this.tasks.some(task => task.id === record.task.id)) throw new Error('相同任务已存在，请先核对，未覆盖现有任务');
    const task = this._migrateTask(record.task);
    if (task.goalId) {
      const goal = this.deadlines.find(d => d.id === task.goalId);
      if (!goal) { task.formerGoalId = task.goalId; task.goalId = null; }
      if (task.milestoneId && !goal?.milestones.some(m => m.id === task.milestoneId)) {
        task.formerMilestoneId = task.milestoneId; task.milestoneId = null;
      }
      this._strictWrite = true;
    }
    this._data.tasks.push(task);
    this._data.deletedTasks = this._data.deletedTasks.filter(row => row.id !== deletionId);
    this.save();
  },

  completeTask(id) {
    return this.updateTask(id, { status: 'completed', completedAt: new Date().toISOString() });
  },

  uncompleteTask(id) {
    return this.updateTask(id, { status: 'active', completedAt: null });
  },

  addSubtask(taskId, text) {
    const task = this._data.tasks.find(t => t.id === taskId);
    if (!task) return;
    task.subtasks.push({ id: this.generateId(), text, done: false });
    this.save();
  },

  toggleSubtask(taskId, subtaskId) {
    const task = this._data.tasks.find(t => t.id === taskId);
    if (!task) return;
    const sub = task.subtasks.find(s => s.id === subtaskId);
    if (sub) { sub.done = !sub.done; this.save(); }
  },

  deleteSubtask(taskId, subtaskId) {
    const task = this._data.tasks.find(t => t.id === taskId);
    if (!task) return;
    task.subtasks = task.subtasks.filter(s => s.id !== subtaskId);
    this.save();
  },

  addProject(project) {
    const p = { id: this.generateId(), name: project.name, color: project.color || '#7c6af7', createdAt: new Date().toISOString() };
    this._data.projects.push(p);
    this.save();
    return p;
  },

  deleteProject(id) {
    this._data.projects = this._data.projects.filter(p => p.id !== id);
    this._data.tasks.forEach(t => { if (t.projectId === id) t.projectId = null; });
    this.save();
  },

  applyExecutionPlan(goalId, rows, start, capacity, expectedRaw, allowUnscheduled = false) {
    this.requireGoalPreview(expectedRaw);
    const goal = this.deadlines.find(d => d.id === goalId);
    if (!goal || goal.status !== 'active') throw new Error('目标已变化，请重新打开草案');
    if (start < getTodayStr()) throw new Error('开始日期不能早于今天，请重新生成');
    const plan = ExecutionPlan.validate(goal, rows, this.tasks, start, capacity);
    if (!allowUnscheduled && plan.rows.some(row => !row.date)) throw new Error('仍有未排入步骤，请调整日期或确认保留为待安排任务');
    for (const row of plan.rows) {
      if (row.taskId) this.updateTask(row.taskId, { title: row.title, estimatedMinutes: row.minutes, dueDate: row.date || null });
      else this.addTask({ title: row.title, estimatedMinutes: row.minutes, dueDate: row.date || null, deadlineAt: goal.targetDate, goalId });
    }
    return plan.rows.length;
  },

  reviewTask(id, reason, action, options = {}) {
    const task = this.tasks.find(t => t.id === id);
    if (!task || task.status !== 'active') throw new Error('任务已变化，请重新打开复盘');
    if (!['overload', 'large', 'blocked', 'other'].includes(reason)) throw new Error('请选择本次调整原因');
    if (!['reschedule', 'unschedule', 'lower', 'split'].includes(action)) throw new Error('请选择调整方式');
    let updates = {};
    if (action === 'reschedule') {
      if (!isValidDateStr(options.date) || options.date < getTodayStr()) throw new Error('请选择今天或未来的计划日期');
      updates = { dueDate: options.date, frozen: false };
    }
    if (action === 'unschedule') updates = { dueDate: null, frozen: false };
    if (action === 'lower') updates = { priority: 3, urgent: 0 };
    const steps = action === 'split' ? (options.steps || '').split('\n').map(text => text.trim()).filter(Boolean) : [];
    if (action === 'split' && new Set(steps).size < 2) throw new Error('请至少填写两个具体步骤，每行一个');
    this._strictWrite = true;
    this.updateTask(id, updates);
    if (steps.length) for (const text of new Set(steps)) if (!task.subtasks.some(s => s.text === text)) this.addSubtask(id, text);
    const current = this.tasks.find(t => t.id === id);
    current.reviewHistory = [...(current.reviewHistory || []), { id: this.generateId(), reason, action, date: options.date || null, recordedAt: new Date().toISOString() }];
    this.save();
  },

  addReminder(data) {
    const r = this._migrateReminder({
      ...data,
      id: this.generateId(),
      createdAt: new Date().toISOString(),
      isActive: data.isActive !== false
    });
    this._data.reminders.push(r);
    this.save();
    return r;
  },

  updateReminder(id, updates) {
    const idx = this._data.reminders.findIndex(r => r.id === id);
    if (idx === -1) return null;
    const next = { ...this._data.reminders[idx], ...updates };
    RoutineSchedule.validate(next);
    this._strictWrite = true;
    this._data.reminders[idx] = next;
    this.save();
    return this._data.reminders[idx];
  },

  deleteReminder(id) {
    this._data.reminders = this._data.reminders.filter(r => r.id !== id);
    this.save();
  },

  toggleReminderCheckin(id, dateStr = getTodayStr()) {
    const rem = this._data.reminders.find(r => r.id === id);
    if (!rem) return false;
    const nowDone = RoutineSchedule.status(rem, dateStr) !== 'done';
    this.setReminderRecord(id, dateStr, nowDone ? 'done' : 'pending');
    return nowDone;
  },

  setReminderRecord(id, date, status) {
    const rem = this.reminders.find(r => r.id === id);
    if (!rem || !isValidDateStr(date) || date > getTodayStr() || !['done', 'skipped', 'pending'].includes(status)) throw new Error('请选择有效的今天或过去日期和记录状态');
    const earliest = rem.startDate || (rem.createdAt ? toLocalDateStr(new Date(rem.createdAt)) : date);
    const clearing = status === 'pending' && RoutineSchedule.status(rem, date) !== 'pending';
    if (!clearing && (!rem.isActive || !RoutineSchedule.matches(rem, date) || date < earliest)) throw new Error('该日期不在生效规则内，或事项已暂停；请先核对规则');
    this._strictWrite = true;
    rem.records ||= {};
    rem.records[date] = { status, source: date === getTodayStr() ? 'manual' : 'backfill', recordedAt: new Date().toISOString() };
    rem.completedDates = Object.keys(rem.records).filter(day => rem.records[day].status === 'done').sort();
    this.save();
    return status;
  },

  isReminderActiveOn(rem, dateStr = getTodayStr()) {
    return !!rem.isActive && RoutineSchedule.matches(rem, dateStr);
  },

  getTodayReminders() {
    const today = getTodayStr();
    return this._data.reminders
      .filter(r => this.isReminderActiveOn(r, today))
      .map(r => ({
        ...r,
        doneToday: RoutineSchedule.status(r, today) === 'done',
        skippedToday: RoutineSchedule.status(r, today) === 'skipped',
        streak: calculateStreak(r)
      }));
  },

  getUnfinishedTodayReminders() {
    return this.getTodayReminders().filter(r => !r.doneToday && !r.skippedToday);
  },

  // --- 赛事 & DDL 操作方法 ---
  addDeadline(data) {
    const d = this._migrateDeadline({
      ...data,
      id: this.generateId(),
      createdAt: new Date().toISOString(),
      order: (this._data.deadlines || []).length,
      status: 'active'
    });
    if (!Array.isArray(this._data.deadlines)) this._data.deadlines = [];
    this._data.deadlines.push(d);
    this.save();
    return d;
  },

  validateGoalLink(goalId, milestoneId) {
    if (milestoneId && !goalId) throw new Error('请先选择所属目标');
    const goal = goalId ? this.deadlines.find(d => d.id === goalId) : null;
    if (goalId && !goal) throw new Error('关联目标已不存在，请重新选择');
    if (milestoneId && !goal.milestones.some(m => m.id === milestoneId)) throw new Error('里程碑已不存在，请重新选择');
    this._strictWrite = true;
  },

  goalProgress(goalId, milestoneId = null) {
    const tasks = this.tasks.filter(t => t.goalId === goalId && (!milestoneId || t.milestoneId === milestoneId));
    const done = tasks.filter(t => t.status === 'completed').length;
    return { tasks, done, total: tasks.length, percent: tasks.length ? Math.round(done / tasks.length * 100) : null };
  },

  addGoalTask(goalId, milestoneId = null) {
    this.validateGoalLink(goalId, milestoneId);
    const goal = this.deadlines.find(d => d.id === goalId);
    const milestone = goal.milestones.find(m => m.id === milestoneId);
    return this.addTask({ title: `推进：${milestone?.text || goal.title}`, goalId, milestoneId,
      deadlineAt: milestone?.date || goal.targetDate, priority: goal.priority, important: 1,
      notes: '' });
  },

  previewGoalChange(id, updates) {
    const goal = this.deadlines.find(d => d.id === id);
    if (!goal) throw new Error('目标已不存在，请重新打开');
    const milestones = updates.milestones || goal.milestones;
    const removedIds = goal.milestones.filter(m => !milestones.some(next => next.id === m.id)).map(m => m.id);
    const tasks = this.goalProgress(id).tasks;
    return { tasks, removedIds, detachedCount: tasks.filter(t => removedIds.includes(t.milestoneId)).length,
      lateMilestones: milestones.filter(m => m.date && m.date > updates.targetDate),
      dateChanged: goal.targetDate !== updates.targetDate || goal.targetTime !== updates.targetTime };
  },

  requireGoalPreview(expectedRaw) {
    if (expectedRaw !== undefined && (expectedRaw !== this._lastRaw || (!this._primary && localStorage.getItem('flowtask_v2') !== expectedRaw))) {
      throw new Error('数据已变化，请重新打开目标并预览');
    }
    this._strictWrite = true;
  },

  updateDeadline(id, updates, options = {}) {
    if (!Array.isArray(this._data.deadlines)) return null;
    const idx = this._data.deadlines.findIndex(d => d.id === id);
    if (idx === -1) return null;
    this.requireGoalPreview(options.expectedRaw);
    const next = { ...this._data.deadlines[idx], ...updates };
    const preview = this.previewGoalChange(id, next);
    if (preview.dateChanged && preview.tasks.length && !options.confirmImpact) throw new Error('请先预览目标期限变更对关联任务的影响');
    const deadlineIds = new Set(options.deadlineTaskIds || []);
    const planIds = new Set(options.planTaskIds || []);
    if (preview.detachedCount && !options.detachMilestones) throw new Error('删除里程碑前请确认保留关联任务并解除阶段关联');
    for (const taskId of new Set([...deadlineIds, ...planIds])) {
      const task = preview.tasks.find(t => t.id === taskId);
      if (!task || task.status !== 'active') throw new Error('所选任务不可调整，请重新预览');
      if (planIds.has(taskId) && task.planLocked) throw new Error('已锁定计划不能批量调整，请先在详情解锁');
      if (!isValidDateStr(next.targetDate)) throw new Error('目标截止日期无效');
    }
    for (const task of preview.tasks) {
      if (deadlineIds.has(task.id)) {
        task.deadlineAt = next.targetDate;
        if (TaskDates.pending(task)) task.dateSource = { ...task.dateSource, deadlineEditedAt: new Date().toISOString() };
      }
      if (planIds.has(task.id)) {
        if (task.dueDate && next.targetDate > task.dueDate) { task.lastDueDate = task.dueDate; task.deferCount = (task.deferCount || 0) + 1; }
        Object.assign(task, TaskDates.changePlan(task, next.targetDate));
      }
      if (preview.removedIds.includes(task.milestoneId)) {
        task.formerMilestoneId = task.milestoneId; task.milestoneId = null;
      }
    }
    this._data.deadlines[idx] = { ...this._data.deadlines[idx], ...updates };
    this.save();
    return this._data.deadlines[idx];
  },

  deleteDeadline(id, options = {}) {
    if (!Array.isArray(this._data.deadlines)) return;
    this.requireGoalPreview(options.expectedRaw);
    const linked = this.goalProgress(id).tasks;
    if (linked.length && options.keepTasks !== true) throw new Error('请确认保留关联任务后删除目标');
    linked.forEach(task => {
      task.formerGoalId = task.goalId; task.formerMilestoneId = task.milestoneId;
      task.goalId = null; task.milestoneId = null;
    });
    this._data.deadlines = this._data.deadlines.filter(d => d.id !== id);
    this.save();
  },

  toggleDeadlineComplete(id) {
    const d = this._data.deadlines?.find(item => item.id === id);
    if (!d) return null;
    const isCompleted = d.status === 'completed';
    const nowDone = !isCompleted;
    d.status = nowDone ? 'completed' : 'active';
    d.completedAt = nowDone ? new Date().toISOString() : null;
    this.save();
    return nowDone;
  },

  toggleDeadlineMilestone(deadlineId, milestoneId) {
    const d = this._data.deadlines?.find(item => item.id === deadlineId);
    if (!d || !Array.isArray(d.milestones)) return false;
    const m = d.milestones.find(item => item.id === milestoneId);
    if (!m) return false;
    m.done = !m.done;
    this.save();
    return m.done;
  },

  addDeadlineMilestone(deadlineId, text, date = null) {
    const d = this._data.deadlines?.find(item => item.id === deadlineId);
    if (!d) return null;
    if (!Array.isArray(d.milestones)) d.milestones = [];
    const m = { id: this.generateId(), text, date, done: false };
    d.milestones.push(m);
    this.save();
    return m;
  },

  deleteDeadlineMilestone(deadlineId, milestoneId, options = {}) {
    const d = this._data.deadlines?.find(item => item.id === deadlineId);
    if (!d || !Array.isArray(d.milestones)) return;
    return this.updateDeadline(deadlineId, { milestones: d.milestones.filter(m => m.id !== milestoneId) }, options);
  },

  getUrgentDeadlinesCount() {
    const today = getTodayStr();
    const urgentDates = getUpcomingDates(7); // 7天内
    return (this._data.deadlines || []).filter(d =>
      d.status === 'active' && d.targetDate && (d.targetDate <= today || urgentDates.includes(d.targetDate))
    ).length;
  },

  // --- 会员与订阅操作方法 ---
  _membershipCategoryByName(name) {
    if (!name) return null;
    return (this._data.membershipCategories || []).find(c => c.name.trim() === name.trim()) || null;
  },

  ensureMembershipCategory(name, color) {
    if (!name || !name.trim()) throw new Error('分类名称不能为空');
    const existing = this._membershipCategoryByName(name);
    if (existing) return existing;
    const cat = this._migrateMembershipCategory({ id: this.generateId(), name: name.trim(), color: color || '#60a5fa', createdAt: new Date().toISOString() });
    this._data.membershipCategories.push(cat);
    return cat;
  },

  deleteMembershipCategory(id) {
    if (!Array.isArray(this._data.membershipCategories)) return;
    if (this._data.membershipCategories.length <= 1) throw new Error('至少保留一个分类');
    this._data.membershipCategories = this._data.membershipCategories.filter(c => c.id !== id);
    (this._data.memberships || []).forEach(m => { if (m.categoryId === id) m.categoryId = null; });
    this.save();
  },

  addMembership(data, options = {}) {
    if (!Array.isArray(this._data.memberships)) this._data.memberships = [];
    const categoryName = data.categoryName || null;
    const payload = { ...data };
    delete payload.categoryName;
    if (categoryName) {
      const cat = this.ensureMembershipCategory(categoryName, data.categoryColor);
      payload.categoryId = cat.id;
    }
    const m = this._migrateMembership({
      ...payload,
      id: this.generateId(),
      createdAt: options.preserveHistory && data.createdAt ? data.createdAt : new Date().toISOString(),
      updatedAt: options.preserveHistory && data.updatedAt ? data.updatedAt : new Date().toISOString(),
      order: this._data.memberships.length,
      status: payload.status || 'active'
    });
    MembershipRules.validate(m);
    this._data.memberships.push(m);
    this.save();
    return m;
  },

  updateMembership(id, updates, options = {}) {
    if (!Array.isArray(this._data.memberships)) return null;
    const idx = this._data.memberships.findIndex(m => m.id === id);
    if (idx === -1) return null;
    const payload = { ...updates };
    if (updates.expireDate && updates.expireDate !== this._data.memberships[idx].expireDate && !Object.hasOwn(updates, 'renewalDay')) payload.renewalDay = null;
    delete payload.categoryName;
    if (Object.prototype.hasOwnProperty.call(updates, 'categoryName')) {
      const cat = updates.categoryName ? this.ensureMembershipCategory(updates.categoryName, updates.categoryColor) : null;
      payload.categoryId = cat ? cat.id : null;
    }
    const next = this._migrateMembership({ ...this._data.memberships[idx], ...payload, updatedAt: new Date().toISOString() });
    MembershipRules.validate(next);
    this.requireGoalPreview(options.expectedRaw);
    const checkins = options.syncCheckin ? this.reminders.filter(r => r.membershipId === id && r.type === 'range') : [];
    checkins.forEach(reminder => RoutineSchedule.validate({ ...reminder, endDate: next.expireDate }));
    checkins.forEach(reminder => { reminder.endDate = next.expireDate; });
    this._data.memberships[idx] = next;
    this.save();
    return next;
  },

  copyMembership(id) {
    const source = (this._data.memberships || []).find(m => m.id === id);
    if (!source) throw new Error('会员条目已不存在，请刷新后重试');
    return this.addMembership({ ...source, name: `${source.name} (副本)`, status: 'active', used: false, usedAt: null, deletedAt: null });
  },

  deleteMembership(id) {
    const m = (this._data.memberships || []).find(item => item.id === id);
    if (!m) return;
    m.status = 'deleted';
    m.deletedAt = new Date().toISOString();
    m.updatedAt = new Date().toISOString();
    this._strictWrite = true;
    MembershipRules.validate(m);
    this.save();
  },

  restoreMembership(id) {
    const m = (this._data.memberships || []).find(item => item.id === id);
    if (!m || m.status !== 'deleted') throw new Error('回收站条目已变化，请重新打开');
    m.status = 'active';
    m.deletedAt = null;
    m.updatedAt = new Date().toISOString();
    this._strictWrite = true;
    MembershipRules.validate(m);
    this.save();
    return m;
  },

  purgeMembership(id) {
    if (!Array.isArray(this._data.memberships)) return;
    const m = this._data.memberships.find(item => item.id === id);
    if (!m || m.status !== 'deleted') throw new Error('仅回收站中的条目可彻底删除');
    this._data.memberships = this._data.memberships.filter(item => item.id !== id);
    this.save();
  },

  toggleMembershipUsed(id) {
    const m = (this._data.memberships || []).find(item => item.id === id);
    if (!m || m.status !== 'active') throw new Error('会员条目已变化，请刷新后重试');
    m.used = !m.used;
    m.usedAt = m.used ? new Date().toISOString() : null;
    m.updatedAt = new Date().toISOString();
    this._strictWrite = true;
    MembershipRules.validate(m);
    this.save();
    return m.used;
  },

  // 按计费周期顺延；短月取月末，后续周期恢复原续费日。
  renewMembership(id, months = null) {
    const m = (this._data.memberships || []).find(item => item.id === id);
    if (!m) throw new Error('会员条目已不存在');
    const step = months ?? (m.costCycle === 'yearly' ? 12 : m.costCycle === 'monthly' ? 1 : 0);
    if (!step) throw new Error('请先设置按月或按年计费，或在编辑中指定新的到期日');
    const renewalDay = m.renewalDay || Number(m.expireDate.slice(8));
    return this.updateMembership(id, { expireDate: MembershipRules.addMonths(m.expireDate, step, renewalDay), renewalDay, used: false, usedAt: null, status: 'active' });
  },

  getMembershipStats() {
    return MembershipRules.stats(this.memberships);
  },

  getMembershipRemindWindowItems() {
    const today = getTodayStr();
    return this.memberships
      .filter(m => MembershipRules.inRemindWindow(m, today))
      .sort((a, b) => MembershipRules.daysUntil(a.expireDate, today) - MembershipRules.daysUntil(b.expireDate, today));
  },

  membershipCategoryLabel(m) {
    const cat = (this._data.membershipCategories || []).find(c => c.id === m.categoryId);
    return cat ? { name: cat.name, color: cat.color } : { name: '未分类', color: '#60a5fa' };
  },

  membershipCheckinReminder(id) {
    return (this._data.reminders || []).find(r => r.membershipId === id) || null;
  },

  // 把"每日签到领取"类会员接入现有周期事项；同一会员只建一条，避免重复记录。
  linkMembershipCheckin(id) {
    const m = (this._data.memberships || []).find(item => item.id === id);
    if (!m || m.status !== 'active' || m.used) throw new Error('仅进行中的会员可创建签到');
    const existing = this.membershipCheckinReminder(id);
    if (existing) throw new Error('该会员已有对应的周期事项，请在周期事项页管理');
    if (m.expireDate < getTodayStr()) throw new Error('会员已过期，无法创建签到周期；请先续费后再关联');
    this._strictWrite = true;
    const reminder = this.addReminder({
      title: `会员签到：${m.name}`,
      type: 'range',
      startDate: getTodayStr(),
      endDate: m.expireDate,
      frequency: 'daily',
      membershipId: id
    });
    return reminder;
  },

  // 应用导入预览结果（事务内一次写入）。返回写入计数。
  applyMembershipImport(preview, options = {}) {
    if (!preview?.id || !Array.isArray(preview.entries)) throw new Error('导入预览无效，请重新选择文件');
    const importIds = this._data.meta?.membershipImportIds || [];
    if (importIds.includes(preview.id)) throw new Error('该预览已应用过，请重新选择文件');
    this.requireGoalPreview(preview.expectedRaw);
    const categoriesToCreate = preview.newCategories || [];
    const catByName = new Map((this._data.membershipCategories || []).map(c => [c.name.trim(), c]));
    const { pending, duplicatesSkipped, deletedSkipped } = MembershipImport.selectEntries(preview, this.memberships, options);
    for (const cat of categoriesToCreate) {
      const created = this.ensureMembershipCategory(cat.name, cat.color);
      catByName.set(created.name.trim(), created);
    }
    for (const item of pending) {
      const cat = item.categoryName ? catByName.get(item.categoryName.trim()) : null;
      this.addMembership({ ...item, categoryId: cat ? cat.id : null }, { preserveHistory: true });
    }
    this._data.meta = { ...this._data.meta, membershipImportIds: [...importIds, preview.id].slice(-100) };
    this.save();
    return { imported: pending.length, duplicatesSkipped: duplicatesSkipped.length, deletedSkipped: deletedSkipped.length, categoriesCreated: categoriesToCreate.length };
  },

  getOverdueTasks() {
    const today = getTodayStr();
    return this._data.tasks.filter(t => t.status === 'active' && t.dueDate && t.dueDate < today && !t.frozen);
  },

  getFrozenTasks() {
    return this._data.tasks.filter(t => t.status === 'active' && t.frozen);
  },

  /**
   * 自动降温/冷冻长期逾期未完成任务
   */
  autoFreezeOverdueTasks() {
    // Legacy API retained for compatibility; freezing now requires a user action.
    return 0;
  },

  postponeTask(id, targetDate = getTodayStr()) {
    return this.updateTask(id, { dueDate: targetDate, frozen: false, freezeDate: null });
  },

  freezeTask(id) {
    const task = this._data.tasks.find(t => t.id === id);
    if (!task) return null;
    return this.updateTask(id, {
      frozen: true,
      freezeDate: getTodayStr(),
      lastDueDate: task.dueDate || task.lastDueDate
    });
  },

  unfreezeTask(id, targetDate = getTodayStr()) {
    return this.updateTask(id, {
      frozen: false,
      freezeDate: null,
      dueDate: targetDate
    });
  },

  convertTaskToReminder(id) {
    const task = this._data.tasks.find(t => t.id === id);
    if (!task) return null;
    const reminder = this.addReminder({
      title: task.title,
      type: 'permanent',
      startDate: null,
      endDate: null
    });
    this.deleteTask(id);
    return reminder;
  },

  postponeAllOverdueToToday() {
    const overdue = this.getOverdueTasks().filter(t => !t.planLocked);
    const today = getTodayStr();
    // Validate the whole batch before mutating any record.
    let changes;
    try { changes = overdue.map(t => TaskDates.changePlan(t, today)); }
    catch (error) { showToast(error.message, 'warning'); throw error; }
    overdue.forEach((t, index) => {
      t.lastDueDate = t.dueDate;
      Object.assign(t, changes[index]);
      t.frozen = false;
      t.freezeDate = null;
      t.deferCount = (t.deferCount || 0) + 1;
    });
    this.save();
    return overdue.length;
  },

  freezeAllOverdue() {
    const overdue = this.getOverdueTasks().filter(t => !t.planLocked);
    const today = getTodayStr();
    overdue.forEach(t => {
      t.frozen = true;
      t.freezeDate = today;
      t.lastDueDate = t.dueDate;
    });
    this.save();
    return overdue.length;
  },

  /**
   * 获取各视图任务
   */
  getTasksByView(view, projectId = null) {
    const today = getTodayStr();
    const tasks = this._data.tasks;

    if (view === 'project' && projectId) {
      return tasks.filter(t => t.projectId === projectId);
    }
    switch (view) {
      case 'inbox':    return tasks.filter(t => !t.projectId && !t.dueDate && !t.frozen);
      case 'today':    return tasks.filter(t => t.dueDate === today && !t.frozen);
      case 'upcoming': {
        const week = getUpcomingDates(7);
        return tasks.filter(t => t.dueDate && week.includes(t.dueDate) && t.dueDate !== today && !t.frozen);
      }
      case 'someday':  return tasks.filter(t => t.frozen);
      case 'completed':return tasks.filter(t => t.status === 'completed');
      case 'matrix':   return tasks.filter(t => t.status === 'active' && !t.frozen);
      default:         return tasks;
    }
  },

  /**
   * 获取任务的艾森豪威尔象限
   * Q1: urgent=1 & important=1 (紧急 & 重要)
   * Q2: urgent=0 & important=1 (重要 · 不紧急)
   * Q3: urgent=1 & important=0 (紧急 · 不重要)
   * Q4: urgent=0 & important=0 (不紧急 · 不重要)
   */
  getQuadrant(task) {
    if (task.quadrantAssigned === false) return 0;
    const u = task.urgent ? 1 : 0;
    const imp = task.important ? 1 : 0;
    if (u && imp) return 1;
    if (!u && imp) return 2;
    if (u && !imp) return 3;
    return 4;
  },

  /**
   * 艾森豪威尔矩阵分组
   */
  getMatrixGroups() {
    const active = this._data.tasks.filter(t => t.status === 'active' && !t.frozen);
    const q = { 0: [], 1: [], 2: [], 3: [], 4: [] };
    active.forEach(t => {
      const quad = this.getQuadrant(t);
      q[quad].push(t);
    });
    return q;
  },

  searchTasks(query) {
    if (!query) return [];
    const q = query.toLowerCase();
    return this._data.tasks.filter(t =>
      t.title.toLowerCase().includes(q) || (t.notes && t.notes.toLowerCase().includes(q))
    ).slice(0, 20);
  },

  reorderTasks(ids) {
    const tasksById = new Map(this._data.tasks.map(t => [t.id, t]));
    ids.forEach((id, idx) => {
      const t = tasksById.get(id);
      if (t) t.order = idx;
    });
    this.save();
  },

  /**
   * 今日预估工时汇总（分钟）
   */
  getTodayWorkloadMinutes() {
    const today = getTodayStr();
    return this._data.tasks
      .filter(t => t.status === 'active' && t.dueDate === today && t.estimatedMinutes > 0)
      .reduce((sum, t) => sum + t.estimatedMinutes, 0);
  }
};

// 仅投影本页已提交主库，不触发载入、备份或任何写入。
function getPlannerSummary() {
  if (!DB._primary || DB._loadFailed || DB._inFlight || !DB._revision || !DB._baseline) return { ready: false };
  const today = getTodayStr();
  const active = DB._baseline.tasks.filter(task => task.status === 'active' && !task.frozen);
  const tasks = active.filter(task => task.dueDate === today);
  return { ready: true, todayCount: tasks.length,
    overdueCount: active.filter(task => isValidDateStr(task.dueDate) && task.dueDate < today).length,
    today: tasks.filter(task => typeof task.id === 'string' && /^[\w-]{1,100}$/.test(task.id) && typeof task.title === 'string')
      .slice(0, 5).map(task => {
        let source = null;
        if (task.source !== undefined) {
          try { source = TaskSource.validate(task.source); } catch { /* 忽略损坏的历史来源，仍可打开今日任务。 */ }
        }
        return { id: task.id, title: task.title.slice(0, 200), route: source ? source.route : '/today',
          ...(source ? { moduleId: source.moduleId } : {}),
          ...(Number.isFinite(task.estimatedMinutes) && task.estimatedMinutes >= 0 ? { estimatedMinutes: Math.min(task.estimatedMinutes, 1440) } : {}) };
      }) };
}
if (typeof window !== 'undefined') window.studyPlannerSummary = getPlannerSummary;

// ============================================================
// DATE HELPERS
// ============================================================
// 按本地时区格式化为 YYYY-MM-DD。
// 注意不能用 toISOString()：它按 UTC 取日期，东八区早上 8 点前"今天"会被算成昨天，
// 导致昨天制定的任务仍显示为"今天"、每日必办沿用昨天的打卡状态。
function toLocalDateStr(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function getTodayStr() {
  return toLocalDateStr(new Date());
}

function isValidDateStr(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T00:00:00');
  return Number.isFinite(date.getTime()) && toLocalDateStr(date) === value;
}

function getUpcomingDates(days) {
  const result = [];
  const today = new Date();
  for (let i = 1; i <= days; i++) {
    const d = new Date(today);
    d.setDate(today.getDate() + i);
    result.push(toLocalDateStr(d));
  }
  return result;
}

function formatDate(dateStr) {
  if (!dateStr) return '';
  const today = getTodayStr();
  const tomorrow = getUpcomingDates(1)[0];
  if (dateStr === today) return '今天';
  if (dateStr === tomorrow) return '明天';
  const d = new Date(dateStr + 'T00:00:00');
  const diff = (Date.parse(dateStr + 'T00:00:00Z') - Date.parse(today + 'T00:00:00Z')) / 86400000;
  if (diff < 0) return `${Math.abs(diff)}天前`;
  const months = ['1月','2月','3月','4月','5月','6月','7月','8月','9月','10月','11月','12月'];
  return `${months[d.getMonth()]}${d.getDate()}日`;
}

function isOverdue(dateStr) { return !!dateStr && dateStr < getTodayStr(); }
function isToday(dateStr)   { return dateStr === getTodayStr(); }

// ============================================================
// DAILY BACKUP MANAGER (每日自动备份至 backup 文件夹)
// ============================================================
const DailyBackupManager = {
  _timer: null,
  _10AmTimer: null,
  _heartbeat: null,
  _activeBackup: null,
  _lastSuccess: null,
  _directory: '',
  _keepDays: 0,
  _locationError: '',
  _writeError: '',
  _latestRevision: 0,
  _pendingLatest: false,
  _backupMarkers: new Map(),

  readMarker(key) {
    if (this._backupMarkers.has(key)) return this._backupMarkers.get(key);
    try { return localStorage.getItem(key); }
    catch { return null; }
  },

  writeMarker(key, value) {
    try {
      localStorage.setItem(key, value);
      this._backupMarkers.delete(key);
    } catch { this._backupMarkers.set(key, value); }
  },

  isWorkbench() {
    return typeof location !== 'undefined' && location.protocol === 'study:' && location.hostname === 'planner';
  },

  backupEndpoints() {
    if (this.isWorkbench()) return ['/api/backup'];
    // An HTTP page writes only to its own project service, never another port.
    if (typeof location !== 'undefined' && /^https?:/.test(location.origin || '')) return ['/api/backup'];
    return ['http://127.0.0.1:8766/api/backup'];
  },

  backupBase() {
    return this.backupEndpoints()[0].replace(/\/api\/backup$/, '');
  },

  locationDescription() {
    const fallback = this.isWorkbench() ? '工作台数据目录下的 planner/backup 文件夹' : '项目根目录下的 backup 文件夹';
    const retention = this._keepDays > 0
      ? `最近 ${this._keepDays} 天的自动归档保留在备份目录。今天的归档全部保留，窗口内其余日期各保留最新一份。` +
        (this.isWorkbench() ? '其余归档可在 archive 子目录中找到。' : '更早的归档会自动清理。')
      : '';
    return '备份位置：' + (this._directory || fallback) + '。自动备份与“立即备份”均保存到这里。' + retention + '恢复文件时，在“导入 JSON”中选择备份文件。';
  },

  unavailableMessage() {
    return this.isWorkbench()
      ? '磁盘备份失败，暂时无法连接工作台备份服务。稍后会自动重试，也可以点击“立即备份”。'
      : '磁盘备份失败，暂时无法连接备份服务。请运行项目中的 start.bat 启动服务，当前页面会自动重试。';
  },

  async refreshLocation() {
    if (typeof fetch === 'undefined') return;
    try {
      const endpoint = this.backupEndpoints()[0];
      const response = await fetch(endpoint + '/location', { signal: typeof AbortSignal !== 'undefined' ? AbortSignal.timeout(3000) : undefined });
      if (!response.ok) throw Error('服务不可用');
      const info = await response.json();
      if (!info.ok || !info.directory) throw Error('未能读取备份目录');
      this._directory = info.directory;
      this._keepDays = Number(info.backupKeepDays) || 0;
      this._locationError = '';
    } catch {
      this._locationError = this.unavailableMessage();
    }
    this.updateUI();
  },

  getTodayStr() {
    if (typeof getTodayStr === 'function') {
      try { return getTodayStr(); } catch {}
    }
    return new Date().toISOString().slice(0, 10);
  },

  async init() {
    this.updateUI();
    await this.refreshLocation();
    this.schedule10AmTimer();
    this.start10AmHeartbeat();
    await this.runAutomaticBackups();
  },

  requestNotificationPermission() {
    // Kept for optional manual invocation; not called automatically on page load
    if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
      try { Notification.requestPermission(); } catch {}
    }
  },

  _notify(title, body) {
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      try {
        new Notification(title, {
          body,
          icon: 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><text y="20" font-size="20">💾</text></svg>'
        });
      } catch {}
    }
  },

  schedule10AmTimer() {
    if (typeof setTimeout === 'undefined') return;
    if (this._10AmTimer) clearTimeout(this._10AmTimer);
    const now = new Date();
    const next10Am = new Date(now);
    next10Am.setHours(10, 0, 0, 0);
    if (now >= next10Am) {
      next10Am.setDate(next10Am.getDate() + 1);
    }
    const delay = Math.max(1000, next10Am.getTime() - now.getTime());
    this._10AmTimer = setTimeout(() => {
      this.runAutomaticBackups();
      this.schedule10AmTimer();
    }, delay);
  },

  async check10AmCatchup() {
    const now = new Date();
    const today = this.getTodayStr();
    const last10AmDate = this.readMarker('flowtask_10am_backup_date');
    // 若当天 10:00 之后才开机或打开网页，且今日尚未执行 10:00 定时备份，自动补做
    if (now.getHours() >= 10 && last10AmDate !== today) {
      const result = await this.performBackup({ quiet: true, reason: '10am_catchup', type: '10am' });
      if (result?.ok) this.writeMarker('flowtask_10am_backup_date', today);
      return result;
    }
  },

  start10AmHeartbeat() {
    if (typeof setInterval === 'undefined') return;
    if (this._heartbeat) clearInterval(this._heartbeat);
    this._heartbeat = setInterval(() => this.runAutomaticBackups(), 60000);
  },

  async runAutomaticBackups() {
    const login = await this.checkFirstLoginBackup();
    if (login?.serviceUnavailable || login?.busy) return;
    const scheduled = await this.check10AmCatchup();
    if (scheduled?.serviceUnavailable || scheduled?.busy) return;
    if (this._pendingLatest) await this.performBackup({ quiet: true, type: 'latest' });
  },

  async checkFirstLoginBackup() {
    if (DB._loadFailed) return;
    const today = this.getTodayStr();
    const lastLoginDate = this.readMarker('flowtask_first_login_backup_date');
    // 规则：每天第一次登录网站就备份一份，后面点开就不备份了
    if (lastLoginDate === today) {
      return;
    }
    const result = await this.performBackup({ quiet: true, reason: 'first_login', type: 'login' });
    if (result?.ok) this.writeMarker('flowtask_first_login_backup_date', today);
    return result;
  },

  async checkAndBackupDaily() {
    await this.checkFirstLoginBackup();
  },

  scheduleBackup(delayMs = 2000) {
    if (typeof setTimeout === 'undefined') return;
    this._pendingLatest = true;
    this._latestRevision++;
    if (this._timer) clearTimeout(this._timer);
    // 日常编辑操作仅静默更新 latest.json 快照，不覆盖每日首次登录与固定定时备份归档文件
    this._timer = setTimeout(() => {
      this._timer = null;
      if (this._pendingLatest) return this.performBackup({ quiet: true, type: 'latest' });
    }, delayMs);
  },

  async _writeToServer(dateStr, data, options = {}) {
    if (typeof fetch === 'undefined') return null;
    const endpoints = this.backupEndpoints();

    const payload = {
      date: dateStr,
      data,
      type: options.type || undefined,
      filename: options.filename || undefined
    };

    for (const ep of endpoints) {
      let tid;
      try {
        let signal;
        if (typeof AbortController !== 'undefined') {
          const ctrl = new AbortController();
          signal = ctrl.signal;
          if (typeof setTimeout !== 'undefined') {
            tid = setTimeout(() => ctrl.abort(), 3000);
          }
        }
        const res = await fetch(ep, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          signal
        });
        const json = await res.json();
        if (res.ok && json?.ok) return json;
        if (res.status === 409) return { ...json, conflict: true };
        if (typeof json?.error === 'string') return { ok: false, error: json.error };
      } catch {
        // Try next endpoint
      } finally {
        if (tid && typeof clearTimeout !== 'undefined') clearTimeout(tid);
      }
    }
    return null;
  },

  _reportSuccess(targetPath, reason, quiet) {
    let msg = `✅ 已自动备份至 ${targetPath}`;
    let notifTitle = 'FlowTask 待办清单';
    let notifBody = `已自动备份至 ${targetPath}`;

    if (reason === 'first_login') {
      msg = `🌅 今日首次登录备份已完成，已保存至 ${targetPath}`;
      notifTitle = 'FlowTask 待办清单';
      notifBody = `🌅 今日首次登录已备份，后续点开不再重复备份`;
    } else if (reason === '10am_schedule') {
      msg = `⏰ 10:00 定时备份已完成，已保存至 ${targetPath}`;
      notifTitle = 'FlowTask 待办清单';
      notifBody = `⏰ 10:00 定时备份完成，已安全保存至 backup 目录`;
    } else if (reason === '10am_catchup') {
      msg = `⏰ 检测到当前已过 10:00，已自动补做今日固定备份 (${targetPath})`;
      notifTitle = 'FlowTask 待办清单';
      notifBody = `已自动为您补做今日 10:00 固定待办备份`;
    } else if (reason === 'manual') {
      msg = `✅ 待办清单已手动备份至 ${targetPath}`;
      notifTitle = 'FlowTask 待办清单';
      notifBody = `待办清单已手动备份至 backup 目录`;
    }

    if (!quiet && typeof showToast === 'function') {
      showToast(msg, 'success');
    }
    this._notify(notifTitle, notifBody);
  },

  async flushLatest() {
    clearTimeout(this._timer);
    this._timer = null;
    while (this._activeBackup) await this._activeBackup;
    return this.performBackup({ quiet: true, type: 'latest' });
  },

  async performBackup(options = {}) {
    if (this._activeBackup) return { ok: false, busy: true };
    if (DB._loadFailed) return { ok: false, error: '主库未正常打开，未生成空备份' };
    const backup = this._performBackup(options);
    this._activeBackup = backup;
    try {
      this.updateUI();
      return await backup;
    } finally {
      this._activeBackup = null;
      this.updateUI();
    }
  },

  async _performBackup(options) {
    const quiet = !!options.quiet;
    const reason = options.reason || '';
    const type = options.latest ? 'latest' : options.type || (reason === 'first_login' ? 'login' : (reason.startsWith('10am') ? '10am' : 'manual'));
    const today = this.getTodayStr();
    const revision = this._latestRevision;

    let filename = `flowtask-backup-${today}.json`;
    if (type === 'login') {
      filename = `flowtask-backup-${today}-login.json`;
    } else if (type === '10am') {
      filename = `flowtask-backup-${today}-1000.json`;
    } else if (type === 'manual') {
      filename = `flowtask-backup-${today}-manual.json`;
    } else if (type === 'latest') {
      filename = 'latest.json';
    }

    try {
      const data = DB._primary ? JSON.parse(await DB.currentRaw()) : DB._data;
      // 1. Local HTTP server backup (most seamless, zero-click)
      const serverRes = await this._writeToServer(today, data, { type: type === 'latest' ? undefined : type, filename });
      if (serverRes && serverRes.ok) {
        this._directory = serverRes.directory || this._directory;
        this._locationError = '';
        this._writeError = '';
        if (revision === this._latestRevision) this._pendingLatest = false;
        this.writeMarker('flowtask_last_daily_backup_time', new Date().toISOString());
        if (type !== 'latest') this.writeMarker('flowtask_last_daily_backup_date', today);
        if (type === 'login') this.writeMarker('flowtask_first_login_backup_date', today);
        if (type === '10am') this.writeMarker('flowtask_10am_backup_date', today);
        this._lastSuccess = { channel: 'server', time: new Date(), filename: serverRes.filename || filename, path: serverRes.path, type };
        this.updateUI();
        if (!quiet) this._reportSuccess(serverRes.path || `backup/${filename}`, reason, quiet);
        return { ok: true, channel: 'server', path: serverRes.path || `backup/${filename}` };
      }

      if (serverRes?.error) {
        this._locationError = '';
        this._writeError = serverRes.error;
        this.updateUI();
        if (!quiet && typeof showToast === 'function') showToast(`备份未完成：${serverRes.error}`, 'warning');
        return { ok: false, error: serverRes.error, conflict: serverRes.conflict, path: serverRes.path };
      }

      this._locationError = this.unavailableMessage();
      this.updateUI();
      if (!quiet && typeof showToast === 'function') showToast(this._locationError, 'warning');
      return { ok: false, serviceUnavailable: true };
    } catch (err) {
      this._writeError = err.message;
      this.updateUI();
      if (!quiet && typeof showToast === 'function') {
        showToast(`备份失败: ${err.message}`, 'warning');
      }
      return { ok: false, error: err.message };
    }
  },

  updateUI() {
    if (typeof document === 'undefined' || typeof document.getElementById !== 'function') return;
    updateSaveStatus();
    const locationNote = document.getElementById('backup-location');
    const backupTime = this.readMarker('flowtask_last_daily_backup_time');
    const lastBackup = backupTime ? new Date(backupTime) : null;
    const issues = [this._locationError, this._writeError ? `上次写入未完成：${this._writeError}` : ''].filter(Boolean);
    if (locationNote) locationNote.textContent = [this.locationDescription(),
      lastBackup && Number.isFinite(lastBackup.getTime()) ? `最近写入成功：${lastBackup.toLocaleString('zh-CN', { hour12: false })}。` : '',
      ...issues].filter(Boolean).join(' ');
    const btn = document.getElementById('btn-backup-now');
    const today = this.getTodayStr();
    const hasLoginBackup = this.readMarker('flowtask_first_login_backup_date') === today;
    const has10AmBackup = this.readMarker('flowtask_10am_backup_date') === today;

    if (btn) {
      if (issues.length) {
        btn.classList.remove('backed-up');
        btn.title = '磁盘备份未完成，查看备份状态或点击重试';
      } else if (hasLoginBackup && has10AmBackup) {
        btn.classList.add('backed-up');
        btn.title = `每日自动备份：今日已全部完成（首次登录备份 + 10:00 定时备份）`;
      } else if (hasLoginBackup) {
        btn.classList.add('backed-up');
        btn.title = `每日自动备份：今日首次登录已备份，10:00 定时备份将准时执行`;
      } else if (has10AmBackup) {
        btn.classList.add('backed-up');
        btn.title = `每日自动备份：今日 10:00 定时备份已完成`;
      } else {
        btn.classList.remove('backed-up');
        btn.title = '每日自动备份：今日尚未备份，可点击立即备份';
      }
    }
  }
};

// ============================================================
// NATURAL LANGUAGE INPUT PARSER (Enhanced)
// ============================================================
const NLParser = {
  priorities: {
    '!p1': 1, '!p2': 2, '!p3': 3, '!1': 1, '!2': 2, '!3': 3,
    '!高': 1, '!中': 2, '!低': 3, '!紧急': 1, '!重要': 1
  },

  quickKeywords: ['快速', '顺手', '2分钟', '两分钟', '随手', '小事', '马上'],
  urgentKeywords: ['紧急', '急', '立刻', '马上', '今天必须', '截止今天'],
  importantKeywords: ['重要', '关键', '核心', '必须', '优先'],

  datePatterns: [
    { re: /今天/g, fn: () => getTodayStr() },
    { re: /明天/g, fn: () => getUpcomingDates(1)[0] },
    { re: /大后天/g, fn: () => getUpcomingDates(3)[2] },
    { re: /后天/g, fn: () => getUpcomingDates(2)[1] },
    { re: /下周([一二三四五六日天])/g, fn: (m, d) => {
      const map = { '一':1,'二':2,'三':3,'四':4,'五':5,'六':6,'日':0,'天':0 };
      const today = new Date();
      const diff = (map[d] || 7) - (today.getDay() || 7) + 7;
      const date = new Date(today);
      date.setDate(today.getDate() + diff);
      return toLocalDateStr(date);
    }},
    { re: /本周([一二三四五六日天])/g, fn: (m, d) => {
      const map = { '一':1,'二':2,'三':3,'四':4,'五':5,'六':6,'日':0,'天':0 };
      const today = new Date();
      const diff = (map[d] || 7) - (today.getDay() || 7);
      const date = new Date(today);
      date.setDate(today.getDate() + diff);
      return toLocalDateStr(date);
    }},
    { re: /(\d+)天后/g, fn: (m, n) => {
      const d = new Date();
      d.setDate(d.getDate() + parseInt(n));
      return toLocalDateStr(d);
    }},
    { re: /(?<!\d)\d{4}-\d{2}-\d{2}(?!\d)/g, fn: m => m },
    { re: /(\d{1,2})\s*月\s*(\d{1,2})\s*[日号]/g, fn: (m, mo, d) =>
      `${new Date().getFullYear()}-${String(mo).padStart(2,'0')}-${String(d).padStart(2,'0')}` },
    // Bare numeric dates must stand alone, and quantity ranges such as “3-5 道” are titles.
    { re: /(?<!\S)(\d{1,2})[\/\-月](\d{1,2})[日号]?(?=\s|$)(?!\s*(?:道|题|章|节|页|个|次|项|条|本|份|小时|分钟))/g, fn: (m, mo, d) => {
      const year = new Date().getFullYear();
      return `${year}-${String(mo).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
    }}
  ],

  parse(text) {
    let title = text;
    let priority = 0;
    let dueDate = null;
    let projectId = null;
    let tags = [];
    let isQuick = false;
    let urgent = 0;
    let important = 0;

    // Priority
    for (const [key, val] of Object.entries(this.priorities)) {
      if (title.toLowerCase().includes(key)) {
        priority = val;
        title = title.replace(new RegExp(key.replace(/!/g, '\\!'), 'gi'), '').trim();
        break;
      }
    }

    // Quick task (GTD 2-min rule)
    for (const kw of this.quickKeywords) {
      if (title.includes(kw)) { isQuick = true; break; }
    }

    // Urgency / Importance auto-detect
    for (const kw of this.urgentKeywords) {
      if (title.includes(kw)) { urgent = 1; break; }
    }
    for (const kw of this.importantKeywords) {
      if (title.includes(kw)) { important = 1; break; }
    }
    if (priority === 1) important = 1;

    // Project #tag
    const projMatch = title.match(/#([^\s#]+)/g);
    if (projMatch) {
      projMatch.forEach(tag => {
        const name = tag.slice(1);
        const proj = DB.projects.find(p => p.name === name);
        if (proj) { projectId = proj.id; }
        else { tags.push(name); }
        title = title.replace(tag, '').trim();
      });
    }

    // Dates
    for (const pat of this.datePatterns) {
      pat.re.lastIndex = 0;
      const match = pat.re.exec(text);
      if (match) {
        try { dueDate = pat.fn(...match); } catch(e) {}
        if (!isValidDateStr(dueDate)) { dueDate = null; break; }
        pat.re.lastIndex = 0;
        title = title.replace(pat.re, '').trim();
        pat.re.lastIndex = 0;
        // urgency if due today/tomorrow
        if (dueDate && (dueDate <= getTodayStr() || dueDate === getUpcomingDates(1)[0])) {
          urgent = 1;
        }
        break;
      }
    }

    title = title.replace(/\s+/g, ' ').trim();
    return { title, priority, dueDate, projectId, tags, isQuick, urgent, important };
  },

  getPreviewTokens(text) {
    if (!text.trim()) return [];
    const result = this.parse(text);
    const tokens = [];
    const prioColors = { 1: 'var(--p1)', 2: 'var(--p2)', 3: 'var(--p3)' };
    if (result.isQuick) tokens.push({ type: 'quick', label: '⚡ 2分钟' });
    if (result.priority > 0) tokens.push({ type: 'priority', label: `P${result.priority}`, prio: result.priority, color: prioColors[result.priority] });
    if (result.dueDate) tokens.push({ type: 'date', label: `📅 ${formatDate(result.dueDate)}` });
    if (result.urgent || result.important) {
      const qn = (result.urgent && result.important) ? 'Q1' : result.important ? 'Q2' : 'Q3';
      tokens.push({ type: 'matrix', label: qn });
    }
    if (result.projectId) {
      const p = DB.projects.find(pr => pr.id === result.projectId);
      if (p) tokens.push({ type: 'project', label: `# ${p.name}`, color: p.color });
    }
    result.tags.forEach(t => tokens.push({ type: 'tag', label: `# ${t}` }));
    return tokens;
  }
};

// ============================================================
// TASK DECOMPOSITION (固定参考模板)
// ============================================================
const DECOMPOSE_TEMPLATES = {
  default: (title) => [
    `📋 梳理「${title}」的目标与范围`,
    `🔍 收集所需资料与参考`,
    `✏️ 完成核心输出（第一版草稿）`,
    `🔄 检查与修改`,
    `✅ 完成并交付`
  ],
  report: (title) => [
    `📊 收集数据与素材`,
    `🗂️ 整理并分析数据`,
    `📝 撰写报告主体框架`,
    `💬 完善内容细节`,
    `📤 校对与发送「${title}」`
  ],
  meeting: (title) => [
    `📋 确定「${title}」的议题清单`,
    `📢 通知相关参与方`,
    `🔧 准备会议材料与设备`,
    `💬 主持会议并做记录`,
    `📝 整理会议纪要并跟进行动项`
  ]
};

async function decomposeTask(taskId) {
  const task = DB.tasks.find(t => t.id === taskId);
  if (!task) return;
  const title = task.title;
  let template = DECOMPOSE_TEMPLATES.default;
  if (/报告|总结|汇报|报表/.test(title)) template = DECOMPOSE_TEMPLATES.report;
  if (/会议|开会|汇报会|讨论/.test(title)) template = DECOMPOSE_TEMPLATES.meeting;

  const steps = template(title);
  // Only add subtasks that don't exist yet
  const existingTexts = task.subtasks.map(s => s.text);
  await DB.write(draft => {
    steps.forEach(step => { if (!existingTexts.includes(step)) draft.addSubtask(taskId, step); });
  });
  showToast(`🪄 已拆解为 ${steps.length} 个子步骤`, 'success');
  // Expand advanced section
  if (!advancedOpen) toggleAdvanced();
  renderSubtasks(taskId);
}

// ============================================================
// AUDIO FEEDBACK
// ============================================================
const Audio = {
  ctx: null,
  getCtx() {
    if (!this.ctx) {
      try { this.ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch(e) {}
    }
    return this.ctx;
  },
  playComplete() {
    const ctx = this.getCtx(); if (!ctx) return;
    [440, 554, 659].forEach((freq, i) => {
      const osc = ctx.createOscillator(), gain = ctx.createGain();
      osc.connect(gain); gain.connect(ctx.destination);
      osc.type = 'sine'; osc.frequency.setValueAtTime(freq, ctx.currentTime + i * 0.07);
      gain.gain.setValueAtTime(0, ctx.currentTime + i * 0.07);
      gain.gain.linearRampToValueAtTime(0.12, ctx.currentTime + i * 0.07 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.07 + 0.3);
      osc.start(ctx.currentTime + i * 0.07); osc.stop(ctx.currentTime + i * 0.07 + 0.35);
    });
  },
  playAdd() {
    const ctx = this.getCtx(); if (!ctx) return;
    const osc = ctx.createOscillator(), gain = ctx.createGain();
    osc.connect(gain); gain.connect(ctx.destination);
    osc.type = 'sine'; osc.frequency.setValueAtTime(660, ctx.currentTime);
    osc.frequency.linearRampToValueAtTime(880, ctx.currentTime + 0.08);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.2);
    osc.start(ctx.currentTime); osc.stop(ctx.currentTime + 0.2);
  }
};

// ============================================================
// CONFETTI
// ============================================================
const Confetti = {
  canvas: null, ctx: null, particles: [], running: false,
  init() { this.canvas = document.getElementById('confetti-canvas'); this.ctx = this.canvas.getContext('2d'); },
  trigger(x, y) {
    this.canvas.style.display = 'block';
    const colors = ['#7c6af7','#06b6d4','#22c55e','#f59e0b','#ef4444','#ec4899','#a78bfa'];
    for (let i = 0; i < 60; i++) {
      this.particles.push({
        x: x || window.innerWidth / 2, y: y || window.innerHeight / 2,
        vx: (Math.random() - 0.5) * 14, vy: (Math.random() - 3) * 8,
        color: colors[Math.floor(Math.random() * colors.length)],
        size: Math.random() * 6 + 3, rotation: Math.random() * 360,
        rotSpeed: (Math.random() - 0.5) * 12,
        life: 1, decay: 0.012 + Math.random() * 0.01
      });
    }
    if (!this.running) this.animate();
  },
  animate() {
    this.running = true;
    this.canvas.width = window.innerWidth; this.canvas.height = window.innerHeight;
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.particles.forEach(p => {
      p.x += p.vx; p.y += p.vy; p.vy += 0.3;
      p.rotation += p.rotSpeed; p.life -= p.decay;
      this.ctx.save();
      this.ctx.translate(p.x, p.y); this.ctx.rotate(p.rotation * Math.PI / 180);
      this.ctx.globalAlpha = Math.max(0, p.life);
      this.ctx.fillStyle = p.color;
      this.ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.5);
      this.ctx.restore();
    });
    this.particles = this.particles.filter(p => p.life > 0);
    if (this.particles.length > 0) requestAnimationFrame(() => this.animate());
    else { this.running = false; this.canvas.style.display = 'none'; }
  }
};

// ============================================================
// TOAST
// ============================================================
function showToast(msg, type = 'info') {
  if (typeof document === 'undefined' || typeof document.createElement !== 'function' || !document.body) return;
  const toast = document.createElement('div');
  toast.className = 'toast';
  const colors = { warning: 'var(--warning)', success: 'var(--success)', info: 'var(--accent)' };
  toast.style.borderLeft = `3px solid ${colors[type] || colors.info}`;
  toast.textContent = msg;
  document.body.appendChild(toast);
  setTimeout(() => { toast.classList.add('fade-out'); setTimeout(() => toast.remove(), 300); }, 2800);
}

// ============================================================
// GLOBAL TOOLTIP (0.5s Delay Floating Tooltip)
// ============================================================
const Tooltip = {
  el: null,
  timer: null,
  currentTarget: null,

  init() {
    this.el = document.createElement('div');
    this.el.id = 'app-tooltip';
    this.el.className = 'app-tooltip';
    document.body.appendChild(this.el);

    document.addEventListener('mouseover', async e => {
      const target = e.target.closest('[data-tooltip]');
      if (!target) return;
      if (this.currentTarget === target) return;

      this.currentTarget = target;
      clearTimeout(this.timer);
      this.hide();

      const text = target.getAttribute('data-tooltip');
      if (!text) return;

      this.timer = setTimeout(() => {
        if (this.currentTarget === target && document.body.contains(target)) {
          this.show(target, text);
        }
      }, 500); // 0.5s delay
    });

    document.addEventListener('mouseout', async e => {
      const target = e.target.closest('[data-tooltip]');
      if (target && target === this.currentTarget) {
        clearTimeout(this.timer);
        this.currentTarget = null;
        this.hide();
      }
    });

    document.addEventListener('click', async () => {
      clearTimeout(this.timer);
      this.currentTarget = null;
      this.hide();
    });

    window.addEventListener('scroll', async () => {
      clearTimeout(this.timer);
      this.currentTarget = null;
      this.hide();
    }, true);
  },

  show(target, text) {
    if (!this.el) return;
    this.el.textContent = text;
    this.el.classList.add('visible');

    const rect = target.getBoundingClientRect();
    const ttRect = this.el.getBoundingClientRect();

    let top = rect.bottom + 6;
    let left = rect.left + (rect.width - ttRect.width) / 2;

    if (top + ttRect.height > window.innerHeight - 8) {
      top = rect.top - ttRect.height - 6;
    }
    if (left < 8) left = 8;
    if (left + ttRect.width > window.innerWidth - 8) {
      left = window.innerWidth - ttRect.width - 8;
    }

    this.el.style.top = `${Math.round(top)}px`;
    this.el.style.left = `${Math.round(left)}px`;
  },

  hide() {
    if (!this.el) return;
    this.el.classList.remove('visible');
  }
};

// ============================================================
// THEME MANAGER
// ============================================================
const ThemeManager = {
  currentTheme: 'dark',
  themes: { dark: '午夜紫', light: '极简白', forest: '纸感森林', pop: '荧光波普', system: '跟随系统' },

  init() {
    let saved;
    try { saved = localStorage.getItem('flowtask_theme'); } catch (e) {}
    if ((!saved || DB._primary) && DB._data && DB._data.settings && DB._data.settings.theme) {
      saved = DB._data.settings.theme;
    }
    if (!Object.hasOwn(this.themes, saved)) saved = 'dark';
    this.currentTheme = saved;
    this.applyTheme(false);
    window.addEventListener('study-appearance-change', () => this.applyTheme(false));

    if (window.matchMedia) {
      window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', async () => {
        if (this.currentTheme === 'system') {
          this.applyTheme(false);
        }
      });
    }

    const headerBtn = document.getElementById('btn-toggle-theme');
    if (headerBtn) {
      headerBtn.addEventListener('click', () => this.openPicker());
    }

    const sidebarBtn = document.getElementById('btn-toggle-theme-sidebar');
    if (sidebarBtn) {
      sidebarBtn.addEventListener('click', () => this.openPicker());
    }
    const overlay = document.getElementById('theme-overlay');
    overlay.addEventListener('click', async event => {
      if (event.target.closest('[data-close-theme]')) this.closePicker();
      const card = event.target.closest('[data-theme-choice]');
      if (!card) return;
      try { await this.setTheme(card.dataset.themeChoice); }
      catch (error) { showToast(`主题未保存：${error.message}`, 'error'); }
    });
    overlay.addEventListener('keydown', event => {
      if (event.key === 'Escape') { event.stopPropagation(); this.closePicker(); }
      if (event.key === 'Tab') {
        event.stopPropagation();
        const buttons = [...overlay.querySelectorAll('button')];
        const first = buttons[0], last = buttons[buttons.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }
    });
  },

  getEffectiveTheme() {
    const suiteTheme = document.documentElement.dataset.suiteSkin;
    if (suiteTheme === 'dark' || suiteTheme === 'light') return suiteTheme;
    if (this.currentTheme === 'system') {
      return (window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches) ? 'light' : 'dark';
    }
    return Object.hasOwn(this.themes, this.currentTheme) ? this.currentTheme : 'dark';
  },

  applyTheme(notify = false) {
    const effective = this.getEffectiveTheme();
    document.documentElement.setAttribute('data-theme', effective);
    this.updateButtons(effective);
    document.querySelectorAll('[data-theme-choice]').forEach(button => {
      button.setAttribute('aria-pressed', String(button.dataset.themeChoice === this.currentTheme));
    });

    if (notify) {
      const label = `已切换为${this.themes[this.currentTheme]}`;
      showToast(label, 'info');
    }
  },

  async setTheme(theme, notify = true, persist = true) {
    if (!Object.hasOwn(this.themes, theme)) theme = 'dark';
    if (persist && DB._data && DB._data.settings) await DB.write(draft => { draft.settings.theme = theme; });
    this.currentTheme = theme;
    try { localStorage.setItem('flowtask_theme', theme); } catch (e) {}
    this.applyTheme(notify);
  },

  toggleTheme() {
    const overlay = document.getElementById('theme-overlay');
    if (overlay.style.display !== 'none') { this.closePicker(); return; }
    this.openPicker();
  },

  openPicker() {
    if (document.documentElement.dataset.suiteSkin) return;
    const overlay = document.getElementById('theme-overlay');
    if (overlay.style.display !== 'none') return;
    this.returnFocus = document.activeElement;
    overlay.style.display = 'flex';
    queueMicrotask(() => overlay.querySelector(`[data-theme-choice="${this.currentTheme}"]`).focus());
  },

  closePicker() {
    document.getElementById('theme-overlay').style.display = 'none';
    queueMicrotask(() => this.returnFocus?.focus());
  },

  updateButtons(effective) {
    const headerBtn = document.getElementById('btn-toggle-theme');
    const sidebarBtn = document.getElementById('btn-toggle-theme-sidebar');
    const tooltipText = `选择主题 · 当前${this.themes[this.currentTheme]} (Ctrl+Shift+D)`;

    if (headerBtn) {
      headerBtn.setAttribute('title', tooltipText);
      headerBtn.setAttribute('aria-label', tooltipText);
      headerBtn.setAttribute('data-tooltip', tooltipText);
    }
    if (sidebarBtn) {
      sidebarBtn.setAttribute('title', tooltipText);
      sidebarBtn.setAttribute('data-tooltip', tooltipText);
    }
  }
};

// ============================================================
// APP STATE
// ============================================================
const State = {
  currentView: 'today',
  planDate: null,
  planOffset: 0,
  currentProjectId: null,
  showCompleted: false,
  dragSrcId: null
};

// ============================================================
// HELPERS
// ============================================================
function escapeHtml(s) {
  return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

function getQuadrant(task) {
  return DB.getQuadrant(task);
}

function getQuadrantLabel(q) {
  return ['未分类','🔴 Q1','🟢 Q2','🟡 Q3','⚪ Q4'][q];
}

function getSubtaskProgress(task) {
  if (!task.subtasks || task.subtasks.length === 0) return null;
  const done = task.subtasks.filter(s => s.done).length;
  return { done, total: task.subtasks.length };
}

function calculateStreak(rem) {
  if (!rem.completedDates || rem.completedDates.length === 0) return 0;
  const dates = new Set(rem.completedDates);
  const curr = new Date();
  const todayStr = getTodayStr();
  let streak = 0;

  if (!dates.has(todayStr)) {
    curr.setDate(curr.getDate() - 1);
  }

  while (true) {
    const dStr = toLocalDateStr(curr);
    if (dates.has(dStr)) {
      streak++;
      curr.setDate(curr.getDate() - 1);
    } else {
      break;
    }
  }
  return streak;
}

function getViewName(view) {
  return { inbox:'收件箱', today:'今天', upcoming:'计划', someday:'以后再做', completed:'已完成', matrix:'计划', reminders:'周期事项', deadlines:'目标与截止日', memberships:'会员与订阅', project:'项目' }[view] || view;
}

function getPlanDates(offset = State.planOffset) {
  return Array.from({ length: 7 }, (_, i) => {
    const date = new Date(getTodayStr() + 'T12:00:00');
    date.setDate(date.getDate() + offset + i);
    return toLocalDateStr(date);
  });
}

function getVisibleTasks() {
  if (State.currentView !== 'upcoming') return DB.getTasksByView(State.currentView, State.currentProjectId);
  const dates = State.planDate ? [State.planDate] : getPlanDates();
  return DB.tasks.filter(t => !t.frozen && dates.includes(t.dueDate));
}

function getTodayOverview() {
  const tasks = DB.getTasksByView('today');
  const active = tasks.filter(t => t.status === 'active').sort((a, b) => a.order - b.order);
  const estimated = active.reduce((sum, t) => sum + Math.max(0, t.estimatedMinutes || 0), 0);
  return { active, completed: tasks.filter(t => t.status === 'completed').length, estimated,
    unknown: active.filter(t => !(t.estimatedMinutes > 0)).length,
    capacity: DB.settings.dailyWorkloadLimit || 360 };
}

function renderNavigation() {
  const primary = State.currentView === 'matrix' ? 'upcoming' : State.currentView;
  document.querySelectorAll('[data-view]').forEach(button => {
    const selected = button.closest('.mobile-navigation, .sidebar-nav') ? button.dataset.view === primary : button.dataset.view === State.currentView;
    button.classList.toggle('active', selected);
    if (selected) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  });
  const more = document.getElementById('sidebar-more');
  if (['project', 'someday', 'completed'].includes(State.currentView)) more.open = true;
  const mobileMore = document.getElementById('btn-mobile-more');
  if (mobileMore) mobileMore.classList.toggle('active', ['project', 'someday', 'completed'].includes(State.currentView));
}

function renderPlanToolbar() {
  const toolbar = document.getElementById('plan-toolbar');
  const byDate = State.currentView === 'upcoming';
  const matrix = State.currentView === 'matrix';
  const heading = document.getElementById('plan-task-heading');
  heading.hidden = !byDate;
  toolbar.hidden = !byDate && !matrix;
  if (toolbar.hidden) return;
  document.getElementById('plan-calendar').hidden = !byDate;
  document.getElementById('plan-matrix-hint').hidden = !matrix;
  if (!byDate) return;
  const dates = getPlanDates();
  document.getElementById('plan-range').textContent = `${formatDate(dates[0])} — ${formatDate(dates[6])}`;
  heading.textContent = State.planDate === getTodayStr() ? '今天的任务'
    : State.planDate ? `${formatDate(State.planDate)}的任务` : '这七天的任务';
  const container = document.getElementById('plan-days');
  container.innerHTML = '';
  const today = getTodayStr();
  const counts = new Map();
  DB.tasks.filter(t => !t.frozen && t.status === 'active').forEach(t => counts.set(t.dueDate, (counts.get(t.dueDate) || 0) + 1));
  dates.forEach(date => {
    const button = document.createElement('button');
    const weekday = ['日', '一', '二', '三', '四', '五', '六'][new Date(date + 'T12:00:00').getDay()];
    button.className = 'plan-day';
    if (date === today) button.setAttribute('aria-current', 'date');
    button.setAttribute('aria-pressed', String(State.planDate === date));
    button.setAttribute('aria-label', `${date}，${counts.get(date) || 0}项待办`);
    button.innerHTML = `<span>${date === today ? '今天' : '周' + weekday}</span><strong>${Number(date.slice(-2))}</strong><span>${counts.get(date) || 0} 项</span>`;
    button.addEventListener('click', async () => { State.planDate = date; renderTasks(); });
    container.appendChild(button);
  });
  document.getElementById('btn-plan-all').setAttribute('aria-pressed', String(!State.planDate));
}

function openSettings() {
  if (hasOpenDataEditor()) return;
  if (window.innerWidth <= 680) toggleSidebar(false);
  document.getElementById('settings-theme').value = ThemeManager.currentTheme || 'dark';
  document.getElementById('settings-capacity').value = DB.settings.dailyWorkloadLimit || 360;
  renderDateResolution();
  renderDeletedTasks();
  document.getElementById('settings-overlay').style.display = 'flex';
  DailyBackupManager.refreshLocation();
  document.getElementById('settings-theme').focus();
}

function closeSettings() {
  document.getElementById('settings-overlay').style.display = 'none';
}

let dateResolutionPreview = null;
let checkpointBusy = false;
async function runCheckpointAction(action) {
  if (checkpointBusy) return;
  checkpointBusy = true;
  const status = document.getElementById('checkpoint-status');
  status.textContent = '正在处理，请稍候…';
  try { await action(); }
  catch (error) { status.textContent = `操作未完成：${error.message}。请核对清单与历史快照后重试。`; }
  finally { checkpointBusy = false; }
}

async function renderCheckpoints() {
  const rows = await Checkpoints.list();
  const container = document.getElementById('checkpoint-list');
  container.innerHTML = '';
  rows.forEach(row => {
    const button = document.createElement('button');
    button.className = 'text-action';
    button.textContent = `${new Date(row.createdAt).toLocaleString()} · ${row.valid === false ? '异常原文（需导出核对）' : row.taskCount + ' 个任务'} · ${row.reason === 'before-restore' ? '恢复前' : '手动'}快照`;
    button.disabled = row.valid === false;
    button.addEventListener('click', async () => runCheckpointAction(async () => {
      if (DB._pendingFailed) throw new Error('有未保存内容，请先导出失败草稿');
      const expectedRaw = DB._lastRaw;
      const raw = await Checkpoints.read(row.id);
      const data = DB.readSnapshot(raw);
      DB.validateData(data);
      if (!confirm(`恢复预览：${data.tasks.length} 个任务、${data.tasks.filter(t=>t.status === 'completed').length} 个已完成、${data.deadlines.length} 个 DDL。将替换当前清单，并先保存恢复前快照。确认恢复？`)) {
        document.getElementById('checkpoint-status').textContent = '已取消，当前清单未改变。'; return;
      }
      if ((await DB.currentRaw()) !== expectedRaw) throw new Error('其他页面已更新清单，请重新打开设置');
      if (expectedRaw !== null) await Checkpoints.create(expectedRaw, 'before-restore');
      await DB.replace(data, expectedRaw);
      renderTasks(); renderProjects(); renderDeletedTasks(); renderDateResolution();
      await ThemeManager.setTheme(DB.settings.theme || 'dark', false, false);
      document.getElementById('checkpoint-status').textContent = '已恢复。恢复前快照已保留，可查看历史快照找回。';
      closeSettings(); showToast('已恢复历史快照，恢复前清单已另存', 'success');
    }));
    container.appendChild(button);
    const download = document.createElement('button');
    download.className = 'text-action';
    download.textContent = '导出这份快照';
    download.setAttribute('aria-label', `导出 ${new Date(row.createdAt).toLocaleString()} 的快照`);
    download.addEventListener('click', async () => runCheckpointAction(async () => {
      downloadSnapshot(await Checkpoints.read(row.id), `flowtask-checkpoint-${row.id}`);
      document.getElementById('checkpoint-status').textContent = '已发起快照下载，请核对浏览器下载记录。';
    }));
    container.appendChild(download);
  });
  document.getElementById('checkpoint-status').textContent = rows.length ? `共 ${rows.length} 份快照，选择一份可预览恢复。` : '尚无历史快照。';
}

async function createCheckpoint() {
  await runCheckpointAction(async () => {
    if (DB._loadFailed || DB._pendingFailed) throw new Error('当前数据需要恢复，请先导出原始数据或失败草稿');
    const raw = await DB.currentRaw();
    if (raw === null || raw !== DB._lastRaw) throw new Error('数据已变化，请关闭设置后重新打开');
    await Checkpoints.create(raw);
    await renderCheckpoints();
    document.getElementById('checkpoint-status').textContent = '快照已保存到本机事务备份库。';
  });
}
function renderDeletedTasks() {
  const container = document.getElementById('deleted-task-list');
  container.innerHTML = '';
  const rows = DB._data.deletedTasks || [];
  if (!rows.length) { container.textContent = '回收站为空。'; return; }
  rows.forEach(row => {
    const button = document.createElement('button');
    button.className = 'text-action';
    button.textContent = `恢复：${row.task.title}`;
    button.addEventListener('click', async () => {
      try { await DB.write('restoreTask', row.id); renderDeletedTasks(); renderDateResolution(); renderTasks(); showToast('任务已恢复', 'success'); }
      catch (error) { showToast(error.message, 'warning'); }
    });
    container.appendChild(button);
  });
}
function renderDateResolution() {
  dateResolutionPreview = null;
  const rows = DB.tasks.filter(task => TaskDates.pending(task));
  document.getElementById('date-resolution-list').innerHTML = rows.length ? rows.map(task =>
    `<label class="date-resolution-row"><input type="checkbox" value="${escapeHtml(task.id)}" /><span>${escapeHtml(task.title)} · ${escapeHtml(task.legacyDueDate || task.dueDate)}</span></label>`).join('') : '<p>没有需要确认的旧日期。</p>';
  document.getElementById('date-resolution-preview').textContent = '此项可选。旧日期会保留；已手动修改的计划日不会因以后确认而回退。';
  document.getElementById('btn-apply-date-resolution').disabled = true;
}

function previewDateResolution() {
  try {
    const ids = Array.from(document.querySelectorAll('#date-resolution-list input:checked'), input => input.value);
    const choice = document.getElementById('date-resolution-choice').value;
    const result = DB.previewDateResolution(ids, choice);
    dateResolutionPreview = { ids, choice, raw: DB._lastRaw };
    document.getElementById('date-resolution-preview').textContent = `将确认 ${result.count} 项。今日待办 ${result.before.today} → ${result.after.today}；七天待办 ${result.before.plan} → ${result.after.plan}；计划逾期 ${result.before.overdue} → ${result.after.overdue}。原日期保留，DDL 目标数量不变。`;
    document.getElementById('btn-apply-date-resolution').disabled = false;
  } catch (error) { showToast(error.message, 'warning'); }
}

async function applyDateResolution() {
  if (!dateResolutionPreview) return;
  try {
    const { ids, choice, raw } = dateResolutionPreview;
    await DB.write('confirmDateResolution', ids, choice, raw);
    renderDateResolution(); renderTasks();
    showToast('日期含义已确认，原日期已保留', 'success');
  } catch (error) { showToast(error.message, 'warning'); }
}

async function confirmSettings() {
  const capacity = Number(document.getElementById('settings-capacity').value);
  const theme = document.getElementById('settings-theme').value;
  if (!Number.isInteger(capacity) || capacity < 1 || capacity > 1440) {
    showToast('每日可用时间请输入 1–1440 的整数分钟', 'warning'); return;
  }
  if (!Object.hasOwn(ThemeManager.themes, theme)) return;
  await DB.write(draft => { draft.settings.dailyWorkloadLimit = capacity; draft.settings.theme = theme; });
  ThemeManager.currentTheme = theme;
  try { localStorage.setItem('flowtask_theme', theme); } catch (e) {}
  ThemeManager.applyTheme(false);
  closeSettings();
  renderTasks();
  showToast('设置已保存', 'success');
}

// ============================================================
// RENDER: TASK ITEM
// ============================================================
function renderTaskItem(task, opts = {}) {
  const div = document.createElement('div');
  div.className = 'task-item' + (task.status === 'completed' ? ' completed' : '') + (task.deferCount >= 3 && task.status !== 'completed' ? ' deferred' : '') + (task.frozen ? ' frozen' : '');
  div.dataset.id = task.id;
  div.setAttribute('draggable', 'true');

  const project = task.projectId ? DB.projects.find(p => p.id === task.projectId) : null;
  const prioClass = ['p0','p1','p2','p3'][task.priority] || 'p0';
  const subProg = getSubtaskProgress(task);
  const q = getQuadrant(task);
  const overdue = isOverdue(task.dueDate) && task.status !== 'completed' && !task.frozen;

  div.innerHTML = `
    <div class="drag-handle"><span></span><span></span><span></span></div>
    <button class="task-checkbox ${task.status === 'completed' ? 'checked' : ''}" data-id="${escapeHtml(task.id)}" aria-label="${task.status === 'completed' ? '取消完成' : '完成'}：${escapeHtml(task.title)}">
      <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="3"><polyline points="20 6 9 17 4 12"/></svg>
    </button>
    <div class="task-prio ${prioClass}"></div>
    <div class="task-content">
      <button class="task-title task-title-button" data-action="open" aria-label="查看任务：${escapeHtml(task.title)}">${escapeHtml(task.title)}</button>
      ${subProg ? `
        <div class="task-subtask-progress">
          <div class="subtask-progress-track"><div class="subtask-progress-fill" style="width:${Math.round(subProg.done/subProg.total*100)}%"></div></div>
          <span class="subtask-progress-text">${subProg.done}/${subProg.total} 子任务</span>
        </div>` : ''}
      <div class="task-meta">
        ${TaskDates.pending(task) ? '<span class="task-duedate">旧日期可选确认</span>' : ''}
        ${task.deadlineAt ? `<span class="task-duedate ${isOverdue(task.deadlineAt) && task.status !== 'completed' ? 'overdue' : ''}">截止 ${formatDate(task.deadlineAt)}</span>` : ''}
        ${task.dueDate && (!isToday(task.dueDate) || State.currentView !== 'today') ? `<span class="task-duedate ${overdue?'overdue':isToday(task.dueDate)?'today':''}">
          <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
          ${formatDate(task.dueDate)}</span>` : ''}
        ${task.estimatedMinutes > 0 ? `<span class="task-duedate">⏱ ${task.estimatedMinutes >= 60 ? (task.estimatedMinutes/60).toFixed(1)+'h' : task.estimatedMinutes+'m'}</span>` : ''}
        ${task.noteImages?.length ? `<span class="task-duedate">图片 ${task.noteImages.length} 张</span>` : ''}
        ${project ? `<span class="task-tag" style="background:${project.color}22;color:${project.color};border:1px solid ${project.color}44">${escapeHtml(project.name)}</span>` : ''}
        ${(task.tags||[]).map(t => `<span class="task-tag task-custom-tag" style="background:var(--bg-elevated);color:var(--text-secondary);border:1px solid var(--border)">${escapeHtml(t)}</span>`).join('')}
        ${task.isQuick ? `<span class="task-quick-badge">⚡ 快速</span>` : ''}
        ${!opts.hideMatrix && !task.frozen ? `<span class="task-q-badge q${q}">${getQuadrantLabel(q)}</span>` : ''}
        ${task.frozen ? `<span class="task-frozen-badge">已暂缓</span>` : ''}
        ${task.frozen ? `<button class="task-unfreeze-btn" data-action="unfreeze" data-id="${escapeHtml(task.id)}" title="唤醒此任务，重新排期到今天">⚡ 唤醒到今天</button>` : ''}
        ${task.trigger ? `<span class="task-trigger-badge" title="${escapeHtml(task.trigger)}">⚡ ${escapeHtml(task.trigger.length > 15 ? task.trigger.slice(0,15)+'…' : task.trigger)}</span>` : ''}
        ${task.deferCount >= 3 && task.status !== 'completed' ? `<span class="task-defer-badge">⚠️ 延期${task.deferCount}次</span>` : ''}
      </div>
    </div>
    <div class="task-actions">
      ${overdue ? `
        <button class="icon-btn small" data-action="postpone-today" data-id="${escapeHtml(task.id)}" title="顺延至今天">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="var(--accent)" stroke-width="2.5"><polyline points="13 17 18 12 13 7"/><polyline points="6 17 11 12 6 7"/></svg>
        </button>
        <button class="icon-btn small" data-action="freeze-now" data-id="${escapeHtml(task.id)}" title="暂缓到以后再做">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#06b6d4" stroke-width="2.5"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
        </button>
      ` : ''}
      <button class="icon-btn small" data-action="detail" data-id="${escapeHtml(task.id)}" title="编辑详情">
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
      </button>
      <button class="icon-btn small" data-action="delete" data-id="${escapeHtml(task.id)}" title="删除">
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 01-2 2H8a2 2 0 01-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4h6v2"/></svg>
      </button>
    </div>
  `;

  div.querySelector('.task-checkbox').addEventListener('click', async e => { e.stopPropagation(); toggleTask(task.id, div.querySelector('.task-checkbox')); });
  div.querySelector('[data-action="open"]').addEventListener('click', e => { e.stopPropagation(); openDetail(task.id); });
  div.querySelector('[data-action="detail"]').addEventListener('click', async e => { e.stopPropagation(); openDetail(task.id); });
  div.querySelector('[data-action="delete"]').addEventListener('click', async e => { e.stopPropagation(); deleteTask(task.id); });

  const unfreezeBtn = div.querySelector('[data-action="unfreeze"]');
  if (unfreezeBtn) {
    unfreezeBtn.addEventListener('click', async e => {
      e.stopPropagation();
      await DB.write('unfreezeTask', task.id, getTodayStr());
      showToast('⚡ 任务已唤醒并排入今天', 'success');
      renderTasks(); renderProjects();
    });
  }

  const postponeBtn = div.querySelector('[data-action="postpone-today"]');
  if (postponeBtn) {
    postponeBtn.addEventListener('click', async e => {
      e.stopPropagation();
      await DB.write('postponeTask', task.id, getTodayStr());
      showToast('📅 任务已顺延至今天', 'success');
      renderTasks(); renderProjects();
    });
  }

  const freezeBtn = div.querySelector('[data-action="freeze-now"]');
  if (freezeBtn) {
    freezeBtn.addEventListener('click', async e => {
      e.stopPropagation();
      await DB.write('freezeTask', task.id);
      showToast('❄️ 任务已移入「以后再做」', 'info');
      renderTasks(); renderProjects();
    });
  }

  div.addEventListener('click', async () => openDetail(task.id));

  // Drag & Drop
  div.addEventListener('dragstart', async e => { State.dragSrcId = task.id; div.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; });
  div.addEventListener('dragend', async () => { div.classList.remove('dragging'); document.querySelectorAll('.task-item').forEach(el => el.classList.remove('drag-over')); });
  div.addEventListener('dragover', async e => { e.preventDefault(); if (State.dragSrcId !== task.id) { document.querySelectorAll('.task-item').forEach(el => el.classList.remove('drag-over')); div.classList.add('drag-over'); } });
  div.addEventListener('drop', async e => { e.preventDefault(); if (State.dragSrcId && State.dragSrcId !== task.id) reorderByDrop(State.dragSrcId, task.id); div.classList.remove('drag-over'); });

  return div;
}

async function reorderByDrop(srcId, targetId) {
  const tasks = DB.tasks.slice().sort((a,b) => a.order - b.order);
  const si = tasks.findIndex(t => t.id === srcId), ti = tasks.findIndex(t => t.id === targetId);
  if (si === -1 || ti === -1) return;
  const [moved] = tasks.splice(si, 1);
  tasks.splice(ti, 0, moved);
  await DB.write('reorderTasks', tasks.map(t => t.id));
  renderTasks();
}

// ============================================================
// RENDER: MATRIX VIEW
// ============================================================
function renderMatrixView() {
  const groups = DB.getMatrixGroups();
  [0,1,2,3,4].forEach(q => {
    const container = document.getElementById(`q${q}-tasks`);
    const tasks = groups[q].sort((a,b) => a.order - b.order);
    const quadrant = container.parentElement;
    quadrant.hidden = q === 0 && tasks.length === 0;
    quadrant.querySelector('.q-count').textContent = `${tasks.length} 项`;
    container.replaceChildren();
    if (!tasks.length) {
      if (q !== 0) container.innerHTML = '<p class="matrix-empty">暂无任务</p>';
      return;
    }
    tasks.forEach(task => {
      const item = document.createElement('div');
      item.className = 'matrix-task-item';
      item.setAttribute('draggable', 'true');
      const project = task.projectId ? DB.projects.find(p => p.id === task.projectId) : null;
      item.innerHTML = `
        <button type="button" class="task-checkbox ${task.status==='completed'?'checked':''}" data-id="${escapeHtml(task.id)}" aria-label="${task.status === 'completed' ? '取消完成' : '完成'}：${escapeHtml(task.title)}">
          <svg width="8" height="8" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="3"><polyline points="20 6 9 17 4 12"/></svg>
        </button>
        <div class="task-content">
          <button type="button" class="task-title task-title-button ${task.status==='completed'?'completed':''}">${escapeHtml(task.title)}</button>
          <div class="task-meta">
            ${task.dueDate ? `<span class="task-duedate ${isOverdue(task.dueDate)?'overdue':isToday(task.dueDate)?'today':''}">${formatDate(task.dueDate)}</span>` : ''}
            ${project ? `<span class="task-tag" style="background:${project.color}22;color:${project.color};border:1px solid ${project.color}44;font-size:10px">${escapeHtml(project.name)}</span>` : ''}
          </div>
        </div>
      `;
      item.querySelector('.task-checkbox').addEventListener('click', async e => { e.stopPropagation(); toggleTask(task.id, item.querySelector('.task-checkbox')); });
      item.addEventListener('click', async () => openDetail(task.id));

      item.addEventListener('dragstart', async e => {
        State.dragSrcId = task.id;
        item.classList.add('dragging');
        e.dataTransfer.effectAllowed = 'move';
      });
      item.addEventListener('dragend', async () => {
        item.classList.remove('dragging');
        document.querySelectorAll('.matrix-quadrant').forEach(el => el.classList.remove('drag-over'));
      });

      container.appendChild(item);
    });
  });
}

// ============================================================
// RENDER: TASKS
// ============================================================
function renderTasks() {
  renderNavigation();
  renderPlanToolbar();
  renderCreationContext();
  const list = document.getElementById('task-list');
  const emptyState = document.getElementById('empty-state');
  const matrixView = document.getElementById('matrix-view');
  const remindersView = document.getElementById('reminders-view');
  const deadlinesView = document.getElementById('deadlines-view');
  const membershipsView = document.getElementById('memberships-view');

  list.innerHTML = '';
  if (matrixView) matrixView.style.display = 'none';
  if (remindersView) remindersView.style.display = 'none';
  if (deadlinesView) deadlinesView.style.display = 'none';
  if (membershipsView) membershipsView.style.display = 'none';
  list.style.display = 'flex';

  // Title
  if (State.currentView === 'project') {
    const proj = DB.projects.find(p => p.id === State.currentProjectId);
    document.getElementById('view-title').textContent = proj ? proj.name : '项目';
  } else {
    document.getElementById('view-title').textContent = getViewName(State.currentView);
  }

  // Deadlines view
  if (State.currentView === 'deadlines') {
    list.style.display = 'none';
    if (matrixView) matrixView.style.display = 'none';
    if (remindersView) remindersView.style.display = 'none';
    if (emptyState) emptyState.style.display = 'none';
    if (deadlinesView) deadlinesView.style.display = 'flex';
    const activeCount = (DB.deadlines || []).filter(d => d.status === 'active').length;
    document.getElementById('view-count').textContent = `${activeCount} 个进行中的目标`;
    renderDeadlinesView();
    updateBadges();
    renderTodayExtras();
    return;
  }

  // Reminders view
  if (State.currentView === 'reminders') {
    list.style.display = 'none';
    if (matrixView) matrixView.style.display = 'none';
    if (emptyState) emptyState.style.display = 'none';
    if (remindersView) remindersView.style.display = 'flex';
    document.getElementById('view-count').textContent = `${DB.reminders.length} 个周期事项`;
    renderRemindersView();
    updateBadges();
    renderTodayExtras();
    return;
  }

  // Memberships view
  if (State.currentView === 'memberships') {
    list.style.display = 'none';
    if (matrixView) matrixView.style.display = 'none';
    if (remindersView) remindersView.style.display = 'none';
    if (deadlinesView) deadlinesView.style.display = 'none';
    if (emptyState) emptyState.style.display = 'none';
    if (membershipsView) membershipsView.style.display = 'flex';
    renderMembershipsView();
    updateBadges();
    renderTodayExtras();
    return;
  }

  // Matrix view
  if (State.currentView === 'matrix') {
    document.getElementById('view-count').textContent = `${DB.getTasksByView('matrix').length} 个待办`;
    document.getElementById('btn-toggle-completed-inline').hidden = true;
    list.style.display = 'none';
    matrixView.style.display = 'flex';
    emptyState.style.display = 'none';
    renderMatrixView();
    updateBadges();
    renderTodayExtras();
    return;
  }

  const tasks = getVisibleTasks();

  tasks.sort((a,b) => {
    if (a.order !== b.order) return a.order - b.order;
    return b.priority - a.priority;
  });

  const active = tasks.filter(t => t.status === 'active');
  const completed = tasks.filter(t => t.status === 'completed');

  document.getElementById('view-count').textContent =
    `${active.length} 个待办${completed.length > 0 ? `，${completed.length} 个已完成` : ''}`;
  const completedToggle = document.getElementById('btn-toggle-completed-inline');
  completedToggle.hidden = State.currentView === 'completed' || !completed.length;
  completedToggle.dataset.hidden = String(!State.showCompleted);
  completedToggle.title = State.showCompleted ? '隐藏已完成任务' : '显示已完成任务';
  completedToggle.setAttribute('aria-label', completedToggle.title);
  completedToggle.setAttribute('aria-pressed', String(State.showCompleted));

  updateBadges();
  renderTodayExtras();

  const toShow = State.currentView === 'completed' ? completed : active;

  if (toShow.length === 0 && (State.currentView !== 'completed' ? completed.length === 0 : true)) {
    emptyState.style.display = State.currentView === 'today' ? 'none' : 'flex';
  } else {
    emptyState.style.display = 'none';
    toShow.forEach(task => list.appendChild(renderTaskItem(task)));

    if (State.currentView !== 'completed' && completed.length > 0) {
      const sep = document.createElement('div');
      sep.className = 'completed-separator';
      if (State.showCompleted) {
        sep.textContent = `已完成 · ${completed.length}`;
        list.appendChild(sep);
        completed.forEach(task => list.appendChild(renderTaskItem(task)));
      }
    }
  }
}

function updateBadges() {
  const today = getTodayStr();
  const inboxCount = DB.tasks.filter(t => t.status === 'active' && !t.projectId && !t.dueDate && !t.frozen).length;
  const todayCount = DB.tasks.filter(t => t.status === 'active' && t.dueDate === today && !t.frozen).length;
  const bi = document.getElementById('badge-inbox');
  const bt = document.getElementById('badge-today');
  if (bi) { bi.textContent = inboxCount; bi.hidden = !inboxCount; }
  if (bt) { bt.textContent = todayCount; bt.hidden = !todayCount; }

  const unfin = DB.getUnfinishedTodayReminders().length;
  const br = document.getElementById('badge-reminders');
  if (br) {
    br.textContent = unfin > 0 ? unfin : '✓';
    br.hidden = !DB.reminders.length;
    br.style.background = unfin > 0 ? 'var(--warning)' : 'rgba(34, 197, 94, 0.15)';
    br.style.color = unfin > 0 ? 'var(--bg-surface)' : 'var(--success)';
  }
  const mobileBadge = document.getElementById('badge-mobile-reminders');
  if (mobileBadge) {
    mobileBadge.textContent = unfin;
    mobileBadge.hidden = !unfin;
  }
  for (const id of ['nav-reminders', 'nav-mobile-reminders']) {
    const nav = document.getElementById(id);
    if (!nav) continue;
    nav.classList.toggle('needs-attention', unfin > 0);
    nav.setAttribute('aria-label', unfin ? `周期事项，今天还有 ${unfin} 项待打卡` : '周期事项');
  }

  const bddl = document.getElementById('badge-deadlines');
  if (bddl) {
    const urgentCount = DB.getUrgentDeadlinesCount();
    const totalActive = (DB.deadlines || []).filter(d => d.status === 'active').length;
    bddl.textContent = urgentCount > 0 ? urgentCount : totalActive > 0 ? totalActive : '0';
    bddl.hidden = !totalActive;
    bddl.style.background = urgentCount > 0 ? 'rgba(239, 68, 68, 0.18)' : 'var(--bg-elevated)';
    bddl.style.color = urgentCount > 0 ? 'var(--danger)' : 'var(--text-muted)';
  }

  const bmem = document.getElementById('badge-memberships');
  if (bmem) {
    const memRemind = DB.getMembershipRemindWindowItems().length;
    const memActive = MembershipRules.select(DB.memberships).length;
    bmem.textContent = memRemind > 0 ? memRemind : memActive > 0 ? memActive : '0';
    bmem.hidden = !(memRemind || memActive);
    bmem.style.background = memRemind > 0 ? 'rgba(239, 68, 68, 0.18)' : 'var(--bg-elevated)';
    bmem.style.color = memRemind > 0 ? 'var(--danger)' : 'var(--text-muted)';
  }

  const brev = document.getElementById('badge-review');
  if (brev) {
    const overdueCount = DB.getOverdueTasks().length;
    brev.textContent = overdueCount;
    brev.style.display = overdueCount > 0 ? 'inline-block' : 'none';
  }
  renderHomePrompts();
}

/**
 * 今天视图特有：工时进度条 + GTD快速任务条
 */
function renderTodayExtras() {
  const card = document.getElementById('today-overview');
  card.hidden = State.currentView !== 'today';
  if (card.hidden) return;
  const summary = getTodayOverview();
  document.getElementById('today-date-label').textContent = new Date().toLocaleDateString('zh-CN', { month: 'long', day: 'numeric', weekday: 'long' });
  document.getElementById('today-summary-title').textContent = summary.active.length
    ? summary.completed ? '继续，一件一件来' : '留出时间，专注眼前' : summary.completed ? '今天的安排已完成' : '今天，从一件事开始';
  const load = document.getElementById('today-load-summary');
  const duration = m => m >= 60 ? (m / 60).toFixed(1) + ' 小时' : m + ' 分钟';
  load.textContent = summary.active.length
    ? summary.active.length + ' 件待办 · ' + (summary.estimated ? '预计 ' + duration(summary.estimated) : '尚未估算用时') + (summary.estimated ? ' / 可用 ' + duration(summary.capacity) : '') + (summary.unknown && summary.estimated ? ' · ' + summary.unknown + ' 件未估时' : '') + (summary.estimated > summary.capacity ? ' · 建议精简今天的安排' : '')
    : summary.completed ? '已完成 ' + summary.completed + ' 项，可以留些时间给自己。' : '在下方记下今天想完成的事，稍后再补充细节。';
  load.classList.toggle('over-capacity', summary.estimated > summary.capacity);
  const total = summary.active.length + summary.completed;
  card.classList.toggle('has-tasks', !!total);
  const percent = total ? Math.round(summary.completed / total * 100) : 0;
  const progress = document.getElementById('today-progress');
  if (progress) {
    progress.hidden = !total;
    document.getElementById('today-progress-text').textContent = `已完成 ${summary.completed} / ${total} 件`;
    document.getElementById('today-progress-percent').textContent = percent + '%';
    document.getElementById('today-progress-fill').style.width = percent + '%';
    document.getElementById('today-progress-track').setAttribute('aria-valuenow', String(percent));
  }
  const start = document.getElementById('btn-today-start');
  if (start) {
    start.hidden = !!total;
    start.onclick = focusCreation;
  }
  document.getElementById('btn-today-adjust').hidden = !summary.active.length && !DB.getOverdueTasks().length;
  const advice = document.getElementById('today-usage-text');
  if (advice) advice.textContent = summary.estimated > summary.capacity
    ? '小建议：把可以等待的任务挪到其他日期，让今天的安排更从容。'
    : summary.unknown && summary.active.length ? '小建议：在任务详情中估算用时，给今天留一点余量。'
    : summary.active.length ? '小建议：一次专注一件事。较大的任务可以在详情中拆成几步。'
    : summary.completed ? '安排完成了。休息一下，也是一件值得做的事。'
    : '小建议：把任务写成一个具体动作，例如「读完 10 页」，更容易开始。';
  document.getElementById('btn-today-adjust').onclick = openDailyReviewModal;
}

function renderProjects() {
  const list = document.getElementById('project-list');
  list.innerHTML = '';
  const activeCounts = new Map();
  DB.tasks.forEach(t => {
    if (t.status === 'active') activeCounts.set(t.projectId, (activeCounts.get(t.projectId) || 0) + 1);
  });
  DB.projects.forEach(proj => {
    const btn = document.createElement('button');
    btn.className = 'project-item' + (State.currentView === 'project' && State.currentProjectId === proj.id ? ' active' : '');
    const count = activeCounts.get(proj.id) || 0;
    btn.innerHTML = `
      <span class="project-dot" style="background:${proj.color}"></span>
      <span class="project-name">${escapeHtml(proj.name)}</span>
      ${count > 0 ? `<span class="project-count">${count}</span>` : ''}
    `;
    btn.addEventListener('click', async () => {
      State.currentView = 'project'; State.currentProjectId = proj.id;
      document.querySelectorAll('.nav-item').forEach(el => el.classList.remove('active'));
      document.querySelectorAll('.project-item').forEach(el => el.classList.remove('active'));
      btn.classList.add('active');
      if (window.innerWidth <= 680) toggleSidebar(false);
      renderTasks();
    });
    list.appendChild(btn);
  });
  if (!DB.projects.length) {
    const hint = document.createElement('p');
    hint.className = 'project-empty-hint';
    hint.textContent = '用上方加号创建第一个项目';
    list.appendChild(hint);
  }

  // Sync project select in detail
  const sel = document.getElementById('detail-project');
  if (sel) {
    const val = sel.value;
    sel.innerHTML = '<option value="">无</option>';
    DB.projects.forEach(p => {
      const opt = document.createElement('option');
      opt.value = p.id; opt.textContent = p.name;
      sel.appendChild(opt);
    });
    sel.value = val;
  }
}

// ============================================================
// TASK ACTIONS
// ============================================================
async function toggleTask(id, checkboxEl) {
  const task = DB.tasks.find(t => t.id === id);
  if (!task) return;
  if (task.status === 'completed') {
    await DB.write('uncompleteTask', id);
    checkboxEl.classList && checkboxEl.classList.remove('checked');
  } else {
    await DB.write('completeTask', id);
    checkboxEl.classList && checkboxEl.classList.add('checked');
  }
  setTimeout(() => { renderTasks(); renderProjects(); }, 250);
}

async function deleteTask(id) {
  await DB.write('deleteTask', id);
  renderTasks(); renderProjects();
  showToast('任务已移入回收站，可在设置中恢复');
}

async function addTask(parsed) {
  if (!parsed.title.trim()) return;
  const task = await DB.write('addTask', parsed);
  Audio.playAdd();
  renderTasks(); renderProjects();
  return task;
}

// The desktop host calls this finite domain command through preload. Storage
// ownership and commit verification stay inside planner; standalone web usage
// has no bridge and continues to use the normal task UI.
async function createHostReviewTask(input) {
  const allowed = ['title', 'priority', 'dueDate', 'tags', 'isQuick', 'source'];
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(key => !allowed.includes(key)) ||
      typeof input.title !== 'string' || !input.title.trim() || input.title.length > 200 || /[\x00-\x1f\x7f]/.test(input.title) ||
      !Number.isInteger(input.priority) || input.priority < 0 || input.priority > 3 || input.isQuick !== false ||
      !Array.isArray(input.tags) || input.tags.length > 6 || input.tags.some(tag => typeof tag !== 'string' || !tag || tag.length > 40 || /[\x00-\x1f\x7f\s#]/.test(tag))) {
    throw new Error('计划任务参数无效。');
  }
  if (input.dueDate !== null) {
    if (typeof input.dueDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(input.dueDate)) throw new Error('计划任务日期无效。');
    const date = new Date(`${input.dueDate}T00:00:00Z`);
    if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== input.dueDate) throw new Error('计划任务日期无效。');
  }
  const source = input.source === undefined ? undefined : TaskSource.validate(input.source);
  if (!DB._primary || DB._loadFailed) throw new Error('学习计划主库尚未正常打开，未创建任务。');
  const task = await DB.write('addTask', { title: input.title.trim(), priority: input.priority,
    dueDate: input.dueDate, tags: [...input.tags], isQuick: false, ...(source ? { source } : {}) });
  // Verify the committed record rather than treating an in-memory result or a
  // UI refresh as proof of persistence. Never retry an ambiguous write here.
  let saved;
  try { saved = JSON.parse(await DB.currentRaw()).tasks.find(item => item.id === task?.id); }
  catch { throw new Error('任务保存结果未确认，请检查计划列表后再操作。'); }
  if (!saved || saved.title !== input.title.trim()) throw new Error('任务保存结果未确认，请检查计划列表后再操作。');
  try { Audio.playAdd(); renderTasks(); renderProjects(); } catch (error) { console.error('刷新已保存任务显示失败', error); }
  return { ok: true, id: saved.id, title: saved.title };
}

// ============================================================
// QUICK SETUP PANEL (创建前快速设置)
// ============================================================
let pendingTaskData = null;

// Per-page drafts preserve the intended object and project. Nothing is persisted
// until the matching form has been validated and its transaction has committed.
const Creation = { drafts: {}, forms: {}, activeKey: null, context: null, submitting: false };
function creationKey() {
  return State.currentView === 'project' ? `project:${State.currentProjectId}` : State.currentView;
}
function renderCreationContext() {
  const input = document.getElementById('quick-input');
  if (!input) return;
  const key = creationKey();
  if (Creation.activeKey !== key) {
    if (Creation.activeKey) Creation.drafts[Creation.activeKey] = input.value;
    Creation.activeKey = key;
    input.value = Creation.drafts[key] || '';
  }
  const hints = {
    inbox: ['收集一件待办…', '按 Enter 直接保存 · 日期、项目与分类可在更多选项中设置'],
    today: ['添加今天要做的事…', '按 Enter 保存到今天 · 更多选项可补充完整设置'],
    upcoming: ['添加计划任务…', State.planDate ? `按 Enter 保存到 ${State.planDate} · 更多选项可调整日期` : '请选择安排日期，不自动猜测明天'],
    project: ['添加到当前项目…', '按 Enter 保存到当前项目 · 更多选项可补充设置'],
    someday: ['记录以后再考虑的事…', '按 Enter 保存到以后再做 · 随时可以补充设置'],
    matrix: ['添加任务…', '按 Enter 保存 · 未分类任务可稍后拖入象限或在更多选项中选择'],
    reminders: ['新增周期事项…', '每日、工作日或指定星期，可设置生效范围'],
    memberships: ['新增会员或订阅…', '记录到期日期、提醒和费用；可先填写名称再补充'],
    deadlines: ['新增截止目标，例如 10 月 15 日提交作品…', '创建 DDL，确认标题与截止日期后保存'],
    completed: ['', '']
  };
  const [placeholder, hint] = hints[State.currentView] || hints.inbox;
  input.placeholder = placeholder;
  input.setAttribute('aria-label', placeholder);
  document.querySelector('.input-bar-wrapper').hidden = State.currentView === 'completed';
  document.getElementById('creation-hint').textContent = hint;
  const button = document.getElementById('btn-quick-add');
  const label = State.currentView === 'deadlines' ? '新增截止目标' : State.currentView === 'reminders' ? '新增周期事项' : State.currentView === 'memberships' ? '新增会员' : '添加任务';
  button.title = label;
  button.setAttribute('aria-label', label);
  document.getElementById('btn-create-options').hidden = ['deadlines', 'reminders', 'memberships', 'completed'].includes(State.currentView);
  const completedToggle = document.getElementById('btn-toggle-completed-inline');
  completedToggle.hidden = ['deadlines', 'reminders', 'memberships', 'matrix', 'completed'].includes(State.currentView);
  const empty = document.querySelector('#empty-state .empty-sub');
  if (empty) empty.textContent = { inbox:'先把想做的事记下来，安排时间可以稍后再说。', upcoming: State.planDate ? '这一天还没有安排，添加任务或选择其他日期。' : '这七天还没有安排，选一个日期开始规划。', someday:'暂时不做的想法可以留在这里，准备好时再唤醒。', completed:'完成的任务会保存在这里，每一步都算数。', project:'给项目添加一个具体的下一步。' }[State.currentView] || placeholder;
  const emptyTitle = document.querySelector('#empty-state .empty-title');
  if (emptyTitle) emptyTitle.textContent = { inbox:'清空脑袋，把想法放在这里', upcoming:'给这一天留一点空间', someday:'好想法，可以慢慢来', completed:'期待你的第一个完成', project:'从一个小步骤开始' }[State.currentView] || '给新的安排留一点空间';
  const emptyCreate = document.getElementById('btn-empty-create');
  if (emptyCreate) emptyCreate.hidden = State.currentView === 'completed';
  const description = document.getElementById('view-description');
  if (description) description.textContent = { today:'把注意力留给今天重要的事', inbox:'先收集，再安排', upcoming:'给任务一个合适的时间', matrix:'用重要程度与紧急程度梳理优先顺序', someday:'给暂时不做的想法一个位置', completed:'每一个完成，都在向前', project:'把项目拆成可以开始的下一步', reminders:'让日常的小事，有规律地发生', deadlines:'让重要节点，心中有数', memberships:'掌握到期时间，也照顾每一笔支出' }[State.currentView] || '';
  const review = document.getElementById('btn-open-daily-review');
  if (review) review.hidden = State.currentView === 'today';
  updateInputPreview(input.value);
}
function focusCreation() {
  if (State.currentView === 'completed') {
    switchView('inbox');
    showToast('新增普通任务，保存到收件箱', 'info');
  }
  document.getElementById('quick-input').focus();
}
function rememberCreationForm(modalId) {
  if (!Creation.context) return;
  const fields = Array.from(document.querySelectorAll(`#${modalId} input, #${modalId} select, #${modalId} textarea`))
    .filter(el => el.id).map(el => ({ id: el.id, value: el.value, checked: el.checked }));
  const active = Array.from(document.querySelectorAll(`#${modalId} button.active`)).map(el => ({
    prio: el.dataset.prio, urgent: el.dataset.urgent, important: el.dataset.important, color: el.dataset.color, assigned: el.dataset.assigned
  }));
  Creation.forms[Creation.context.key] = { modalId, fields, active,
    milestones: JSON.parse(JSON.stringify(currentModalMilestones)), color: selectedDeadlineColor,
    noteImages: modalId === 'deadline-modal' ? NoteImages.get('deadline') : [] };
  Creation.context = null;
  document.getElementById('quick-input').focus();
}
function restoreCreationForm() {
  const saved = Creation.forms[Creation.context.key];
  if (!saved) return;
  saved.fields.forEach(field => {
    const el = document.getElementById(field.id);
    el.value = field.value;
    if (el.type === 'radio' || el.type === 'checkbox') el.checked = field.checked;
  });
  document.querySelectorAll(`#${saved.modalId} button[data-prio], #${saved.modalId} button[data-urgent], #${saved.modalId} button[data-color]`).forEach(el => {
    const selected = saved.active.some(a => Object.keys(a).every(k => a[k] === el.dataset[k]));
    el.classList.toggle('active', selected);
    if (el.dataset.prio !== undefined || el.dataset.urgent !== undefined) el.setAttribute('aria-pressed', String(selected));
  });
  if (saved.modalId === 'deadline-modal') {
    NoteImages.set('deadline', saved.noteImages || []);
    currentModalMilestones = JSON.parse(JSON.stringify(saved.milestones));
    selectedDeadlineColor = saved.color;
    renderModalMilestones();
  }
  if (saved.modalId === 'reminder-modal') {
    document.getElementById('reminder-range-inputs').style.display = document.getElementById('radio-range').checked ? 'flex' : 'none';
    updateReminderFrequencyFields();
  }
  if (saved.modalId === 'membership-modal') selectedMembershipNewCatColor = saved.active.find(a => a.color)?.color || '#7c6af7';
}
function finishCreation() {
  const key = Creation.context?.key || creationKey();
  delete Creation.drafts[key];
  delete Creation.forms[key];
  if (key === Creation.activeKey) document.getElementById('quick-input').value = '';
  Creation.context = null;
  updateInputPreview(document.getElementById('quick-input').value);
}
function parseDeadlineInput(text) {
  // DDL titles must not lose task-only #tags or priority syntax.
  const dueDate = NLParser.parse(text).dueDate;
  if (!dueDate) return { title: text, dueDate: null };
  for (const pattern of NLParser.datePatterns) {
    const re = new RegExp(pattern.re.source, pattern.re.flags);
    const match = re.exec(text);
    if (match && pattern.fn(...match) === dueDate) {
      return { title: text.replace(match[0], '').trim() || text, dueDate };
    }
  }
  return { title: text, dueDate };
}
async function submitCreation(options = {}) {
  if (DB._inFlight || Creation.submitting) return;
  if (hasOpenDataEditor()) return;
  if (State.currentView === 'completed') { focusCreation(); return; }
  const input = document.getElementById('quick-input');
  const text = input.value.trim();
  const key = creationKey();
  Creation.drafts[key] = input.value;
  const view = State.currentView;
  if (!text && !['deadlines', 'reminders', 'memberships'].includes(view)) { input.focus(); return; }
  Creation.context = { key, view };
  if (view === 'reminders') {
    openReminderModal();
    document.getElementById('reminder-title-input').value = text;
    restoreCreationForm();
    return;
  }
  if (view === 'memberships') {
    const parsed = parseDeadlineInput(text);
    openMembershipModal(null, parsed.title);
    if (parsed.dueDate) document.getElementById('membership-expire-input').value = parsed.dueDate;
    restoreCreationForm();
    return;
  }
  const parsed = view === 'deadlines' ? parseDeadlineInput(text) : NLParser.parse(text);
  if (view === 'deadlines') {
    openDeadlineModal();
    document.getElementById('deadline-title-input').value = parsed.title || text;
    document.getElementById('deadline-target-date').value = parsed.dueDate || '';
    restoreCreationForm();
    return;
  }
  if (!parsed.title) { showToast('请输入任务标题', 'warning'); Creation.context = null; return; }
  applyViewContext(parsed);
  const uncertainDate = !parsed.dueDate && /(?<!\S)\d{1,4}\s*[-/月]\s*\d[\d\-/月日号]*(?=\s|$)(?!\s*(?:道|题|章|节|页|个|次|项|条|本|份|小时|分钟))/.test(text);
  if (uncertainDate) showToast('日期未能确认，已保留原文，请检查标题和日期', 'warning');
  if (options.settings || Creation.forms[key] || uncertainDate || (view === 'upcoming' && !parsed.dueDate)) {
    openQuickSetup(parsed);
    restoreCreationForm();
    return;
  }
  Creation.submitting = true;
  try {
    const task = await addTask({ ...parsed, quadrantAssigned: !!(parsed.urgent || parsed.important) });
    finishCreation();
    showCreatedTask(task);
  } finally {
    Creation.submitting = false;
  }
}
function showCreatedTask(task) {
  const visible = getVisibleTasks().some(t => t.id === task.id);
  showToast(visible ? '✓ 任务已创建' : '✓ 已创建，已打开任务详情供查看', 'success');
  if (!visible) openDetail(task.id);
}

function applyViewContext(parsed) {
  // Auto-fill based on current view
  if (State.currentView === 'today' && !parsed.dueDate) {
    parsed.dueDate = getTodayStr();
  }
  if (State.currentView === 'someday') parsed.frozen = true;
  if (State.currentView === 'upcoming' && !parsed.dueDate && State.planDate) parsed.dueDate = State.planDate;
  if (State.currentView === 'project' && State.currentProjectId && !parsed.projectId) {
    parsed.projectId = State.currentProjectId;
  }
  return parsed;
}

function openQuickSetup(parsed) {
  pendingTaskData = parsed;

  // Title preview
  document.getElementById('quick-setup-task-title').value = parsed.title;

  // Header context hint
  const headerLabel = document.querySelector('.quick-setup-title-label');
  const viewHints = {
    today: '📅 今天',
    upcoming: '📆 计划',
    project: '📁 ' + (State.currentProjectId ? (DB.projects.find(p => p.id === State.currentProjectId) || {}).name || '项目' : '项目')
  };
  const hint = viewHints[State.currentView];
  headerLabel.innerHTML = '新建任务' + (hint ? `<span class="quick-setup-context-hint">${escapeHtml(hint)}</span>` : '');

  // Priority buttons
  document.querySelectorAll('.qs-prio-btn').forEach(btn => {
    const selected = parseInt(btn.dataset.prio) === parsed.priority;
    btn.classList.toggle('active', selected);
    btn.setAttribute('aria-pressed', String(selected));
  });

  // Matrix buttons
  document.querySelectorAll('.qs-matrix-btn').forEach(btn => {
    const u = parseInt(btn.dataset.urgent), imp = parseInt(btn.dataset.important);
    const assigned = !!(parsed.urgent || parsed.important);
    const selected = assigned ? btn.dataset.assigned !== 'false' && u === parsed.urgent && imp === parsed.important : btn.dataset.assigned === 'false';
    btn.classList.toggle('active', selected);
    btn.setAttribute('aria-pressed', String(selected));
  });

  // Due date
  document.getElementById('quick-setup-duedate').value = parsed.dueDate || '';

  // Project selector
  const sel = document.getElementById('quick-setup-project');
  sel.innerHTML = '<option value="">无</option>';
  DB.projects.forEach(p => {
    const opt = document.createElement('option');
    opt.value = p.id; opt.textContent = p.name;
    sel.appendChild(opt);
  });
  sel.value = parsed.projectId || '';

  // Show overlay
  document.getElementById('quick-setup-overlay').style.display = 'flex';
  // Start at the choices so a held Enter cannot immediately submit the form.
  setTimeout(() => document.querySelector('.qs-prio-btn.active')?.focus(), 80);
}

function closeQuickSetup() {
  rememberCreationForm('quick-setup-overlay');
  document.getElementById('quick-setup-overlay').style.display = 'none';
  pendingTaskData = null;
}

async function confirmQuickSetup() {
  if (DB._inFlight) return;
  if (!pendingTaskData) return;

  // Read values from the panel
  const activePrio = document.querySelector('.qs-prio-btn.active');
  const activeMatrix = document.querySelector('.qs-matrix-btn.active');

  pendingTaskData.priority = activePrio ? parseInt(activePrio.dataset.prio) : 0;
  pendingTaskData.urgent = activeMatrix ? parseInt(activeMatrix.dataset.urgent) : 0;
  pendingTaskData.important = activeMatrix ? parseInt(activeMatrix.dataset.important) : 0;
  pendingTaskData.quadrantAssigned = !!activeMatrix && activeMatrix.dataset.assigned !== 'false';
  pendingTaskData.dueDate = document.getElementById('quick-setup-duedate').value || null;
  pendingTaskData.projectId = document.getElementById('quick-setup-project').value || null;
  pendingTaskData.title = document.getElementById('quick-setup-task-title').value.trim();
  if (!pendingTaskData.title) { showToast('请输入任务标题', 'warning'); return; }
  if (Creation.context?.view === 'upcoming' && !pendingTaskData.dueDate) {
    showToast('请选择计划日期', 'warning');
    document.getElementById('quick-setup-duedate').focus();
    return;
  }
  const task = await addTask(pendingTaskData);
  finishCreation();
  closeQuickSetup();
  showCreatedTask(task);
}

// ============================================================
// DETAIL MODAL (Progressive Disclosure)
// ============================================================
let currentDetailId = null;
let advancedOpen = false;

async function openDetail(id) {
  const task = DB.tasks.find(t => t.id === id);
  if (!task) return;
  currentDetailId = id;

  document.getElementById('detail-title').value = task.title;
  renderTaskSource(task);
  const labels = document.getElementById('detail-labels');
  labels.textContent = (task.tags || []).map(tag => `#${tag}`).concat(task.isQuick ? ['快速任务'] : []).join(' · ');
  labels.hidden = !labels.textContent;
  document.getElementById('detail-notes').value = task.notes || '';
  NoteImages.set('task', task.noteImages || []);
  document.getElementById('detail-duedate').value = task.dueDate || '';
  document.getElementById('detail-plan-locked').checked = !!task.planLocked;
  document.getElementById('detail-duedate').disabled = false;
  document.getElementById('detail-date-notice').textContent = TaskDates.pending(task) ? '旧日期的含义可稍后在设置中确认；现在可直接调整计划日期或真实截止日期，原日期会保留。' : '调整计划日期不会改变真实截止日期。';
  document.getElementById('detail-deadline').value = task.deadlineAt || '';
  document.getElementById('detail-deadline').disabled = false;
  document.getElementById('detail-project').value = task.projectId || '';
  renderTaskGoalFields(task);
  const classification = document.getElementById('detail-classification');
  if (classification) classification.open = !!(task.projectId || task.priority);
  const goalOptions = document.getElementById('detail-goal-options');
  if (goalOptions) goalOptions.open = !!task.goalId;
  document.getElementById('detail-trigger').value = task.trigger || '';
  document.getElementById('detail-minutes').value = task.estimatedMinutes || '';

  // Priority
  document.querySelectorAll('#detail-overlay .prio-btn').forEach(btn => {
    btn.classList.toggle('active', parseInt(btn.dataset.prio) === task.priority);
  });

  // Matrix quadrant
  document.querySelectorAll('#detail-overlay .matrix-btn').forEach(btn => {
    const u = parseInt(btn.dataset.urgent), imp = parseInt(btn.dataset.important);
    const selected = task.quadrantAssigned === false ? btn.dataset.assigned === 'false' : btn.dataset.assigned !== 'false' && u === task.urgent && imp === task.important;
    btn.classList.toggle('active', selected);
    btn.setAttribute('aria-pressed', String(selected));
  });

  // Time buttons
  document.querySelectorAll('.time-btn').forEach(btn => {
    btn.classList.toggle('active', parseInt(btn.dataset.mins) === task.estimatedMinutes);
  });

  // Defer badge
  const deferBadge = document.getElementById('detail-defer-badge');
  if (task.deferCount >= 3) {
    deferBadge.textContent = `⚠️ 已延期 ${task.deferCount} 次`;
    deferBadge.style.display = '';
    // Show diagnosis dialog for newly detected defer
    if (task.deferCount >= 3 && !task._diagShown) {
      await DB.write('updateTask', id, { _diagShown: true });
      setTimeout(() => openDeferDiag(id, task.deferCount), 600);
    }
  } else {
    deferBadge.style.display = 'none';
  }

  // Reset advanced panel
  advancedOpen = false;
  const adv = document.getElementById('detail-advanced');
  const toggle = document.getElementById('btn-toggle-advanced');
  adv.style.display = 'none';
  toggle.classList.remove('open');
  toggle.setAttribute('aria-expanded', 'false');

  renderSubtasks(id);
  document.getElementById('detail-overlay').style.display = 'flex';
  document.getElementById('detail-title').focus();
}

function toggleAdvanced() {
  advancedOpen = !advancedOpen;
  const adv = document.getElementById('detail-advanced');
  const toggle = document.getElementById('btn-toggle-advanced');
  adv.style.display = advancedOpen ? 'flex' : 'none';
  toggle.classList.toggle('open', advancedOpen);
  toggle.setAttribute('aria-expanded', String(advancedOpen));
}

function renderSubtasks(taskId) {
  const task = DB.tasks.find(t => t.id === taskId);
  if (!task) return;
  const container = document.getElementById('subtask-list');
  container.innerHTML = '';
  (task.subtasks || []).forEach(sub => {
    const item = document.createElement('div');
    item.className = 'subtask-item' + (sub.done ? ' done' : '');
    item.innerHTML = `
      <button class="subtask-checkbox ${sub.done ? 'checked' : ''}" data-sub-id="${escapeHtml(sub.id)}" aria-label="${sub.done ? '取消完成子任务' : '完成子任务'}：${escapeHtml(sub.text)}">
        <svg width="8" height="8" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="3"><polyline points="20 6 9 17 4 12"/></svg>
      </button>
      <span class="subtask-text">${escapeHtml(sub.text)}</span>
      <button class="icon-btn small subtask-del" data-del-sub="${escapeHtml(sub.id)}" title="删除">
        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
      </button>
    `;
    item.querySelector('.subtask-checkbox').addEventListener('click', async () => {
      await DB.write('toggleSubtask', taskId, sub.id);
      renderSubtasks(taskId);
      renderTasks();
    });
    item.querySelector('[data-del-sub]').addEventListener('click', async () => {
      await DB.write('deleteSubtask', taskId, sub.id);
      renderSubtasks(taskId);
      renderTasks();
    });
    container.appendChild(item);
  });

  // Check if all done → prompt parent completion
  if (task.subtasks.length > 0 && task.subtasks.every(s => s.done) && task.status === 'active') {
    const hint = document.createElement('div');
    hint.style.cssText = 'text-align:center;padding:8px;font-size:12px;color:var(--success);font-weight:600';
    hint.textContent = '🎉 所有子任务已完成！可以标记父任务完成了';
    container.appendChild(hint);
  }
}

function closeDetail() {
  document.getElementById('detail-overlay').style.display = 'none';
  NoteImages.set('task');
  currentDetailId = null;
  document.getElementById('subtask-input-row').style.display = 'none';
}

async function saveDetail() {
  if (DB._inFlight || !NoteImages.ready('task')) return;
  if (!currentDetailId) return;
  const title = document.getElementById('detail-title').value.trim();
  if (!title) { showToast('任务标题不能为空', 'warning'); return; }

  const activePrio = document.querySelector('#detail-overlay .prio-btn.active');
  const activeMatrix = document.querySelector('#detail-overlay .matrix-btn.active');
  const mins = parseInt(document.getElementById('detail-minutes').value) || 0;
  if (mins < 0 || !Number.isFinite(mins)) { showToast('预估工时必须为非负数', 'warning'); return; }

  await DB.write('updateTask', currentDetailId, {
    title,
    notes: document.getElementById('detail-notes').value.trim(),
    noteImages: NoteImages.get('task'),
    priority: activePrio ? parseInt(activePrio.dataset.prio) : 0,
    urgent: activeMatrix ? parseInt(activeMatrix.dataset.urgent) : 0,
    important: activeMatrix ? parseInt(activeMatrix.dataset.important) : 0,
    quadrantAssigned: activeMatrix ? activeMatrix.dataset.assigned !== 'false' : DB.tasks.find(task => task.id === currentDetailId)?.quadrantAssigned,
    dueDate: document.getElementById('detail-duedate').value || null,
    planLocked: document.getElementById('detail-plan-locked').checked,
    deadlineAt: document.getElementById('detail-deadline').value || null,
    projectId: document.getElementById('detail-project').value || null,
    goalId: document.getElementById('detail-goal').value || null,
    milestoneId: document.getElementById('detail-milestone').value || null,
    trigger: document.getElementById('detail-trigger').value.trim(),
    estimatedMinutes: mins
  });

  closeDetail();
  renderTasks(); renderProjects();
  showToast('✓ 已保存', 'success');
}

function renderTaskSource(task) {
  const button = document.getElementById('btn-task-source');
  const label = document.getElementById('task-source-label');
  if (!button || !label) return;
  button.hidden = true;
  label.textContent = '';
  button.onclick = null;
  if (task.source === undefined) return;
  let source;
  try { source = TaskSource.validate(task.source); } catch { return; }
  label.textContent = source.label;
  button.hidden = false;
  button.onclick = async () => {
    if (typeof window.studyPlanner?.openSource !== 'function') { showToast('需在学习工作台中打开实验快照', 'warning'); return; }
    try {
      const result = await window.studyPlanner.openSource(source);
      if (result?.ok === false) throw new Error(result.error || '实验快照暂时无法打开');
    } catch (error) { showToast(`打开实验快照失败：${error.message}`, 'warning'); }
  };
}

function renderTaskGoalFields(task) {
  const select = document.getElementById('detail-goal');
  select.innerHTML = '<option value="">不关联目标</option>' + DB.deadlines.map(d =>
    `<option value="${escapeHtml(d.id)}">${escapeHtml(d.title)}${d.status === 'completed' ? '（已达成）' : ''}</option>`).join('');
  if (task.goalId && !DB.deadlines.some(d => d.id === task.goalId)) select.innerHTML += `<option value="${escapeHtml(task.goalId)}">原目标已不存在（可解除关联）</option>`;
  select.value = task.goalId || '';
  const fillMilestones = (selected = null) => {
    const milestones = DB.deadlines.find(d => d.id === select.value)?.milestones || [];
    const field = document.getElementById('detail-milestone');
    field.innerHTML = '<option value="">不指定里程碑</option>' + milestones.map(m => `<option value="${escapeHtml(m.id)}">${escapeHtml(m.text)}</option>`).join('');
    if (selected && !milestones.some(m => m.id === selected)) field.innerHTML += `<option value="${escapeHtml(selected)}">原里程碑已不存在（可解除关联）</option>`;
    field.value = selected || '';
  };
  fillMilestones(task.milestoneId);
  select.onchange = () => fillMilestones();
}

// ============================================================
// DEFER DIAGNOSIS MODAL
// ============================================================
function openDeferDiag(taskId, count) {
  document.getElementById('diag-count').textContent = count;
  document.getElementById('defer-diag-overlay').style.display = 'flex';

  document.querySelectorAll('.diag-opt').forEach(btn => {
    btn.onclick = () => {
      const reason = btn.dataset.reason;
      closeDeferDiag();
      handleDiagReason(taskId, reason);
    };
  });
}

function closeDeferDiag() {
  document.getElementById('defer-diag-overlay').style.display = 'none';
}

function handleDiagReason(taskId, reason) {
  switch (reason) {
    case 'toobig':
      showToast('💡 建议：点击「拆解任务」将其分解为子步骤', 'info');
      if (!advancedOpen) toggleAdvanced();
      break;
    case 'unclear':
      showToast('💡 建议：在备注中写下更具体的执行目标', 'info');
      document.getElementById('detail-notes').focus();
      break;
    case 'emotion':
      showToast('💡 建议：试试只做「打开文件」这一个最小行动', 'info');
      break;
    case 'lowvalue':
      showToast('💡 建议：考虑降低优先级或删除此任务', 'info');
      break;
    case 'ok':
      showToast('继续加油！', 'success');
      break;
  }
}

// ============================================================
// COMMAND PALETTE
// ============================================================
const Commands = [
  { id: 'settings', icon: '⚙', label: '打开设置', desc: '外观、每日可用时间、数据与备份', action: openSettings },
  { id: 'new-context', icon: '➕', label: '在当前页面新增', desc: '使用当前页面的对象与草稿', action: () => { focusCreation(); submitCreation(); } },
  { id: 'daily-review',  icon: '🌅', label: '开启晨间/日终复盘', desc: '快速分流与清空未完成任务', action: openDailyReviewModal },
  { id: 'sidebar-toggle',icon: '☰', label: '折叠 / 展开侧边栏', desc: 'Toggle Sidebar (Ctrl+\\)', action: toggleSidebar },
  { id: 'theme-toggle',  icon: '🎨', label: '选择外观主题', desc: 'Theme Gallery (Ctrl+Shift+D)', action: () => ThemeManager.toggleTheme() },
  { id: 'theme-forest', icon: '🌿', label: '切换为纸感森林', desc: 'Forest', action: () => ThemeManager.setTheme('forest') },
  { id: 'theme-pop', icon: '🎨', label: '切换为荧光波普', desc: 'Pop / Neo Brutalism', action: () => ThemeManager.setTheme('pop') },
  { id: 'theme-dark',    icon: '🌙', label: '切换为夜晚模式',   desc: 'Dark / Night Mode', action: () => ThemeManager.setTheme('dark') },
  { id: 'theme-light',   icon: '☀️', label: '切换为白天模式',   desc: 'Light / Day Mode',  action: () => ThemeManager.setTheme('light') },
  { id: 'theme-system',  icon: '⚙️', label: '跟随系统主题',     desc: 'Auto / Follow System', action: () => ThemeManager.setTheme('system') },
  { id: 'view-inbox',    icon: '📥', label: '切换到收件箱',     desc: 'Inbox',       action: () => switchView('inbox') },
  { id: 'view-today',    icon: '📅', label: '切换到今天',       desc: 'Today',       action: () => switchView('today') },
  { id: 'view-upcoming', icon: '✅', label: '切换到计划', desc: '近期七天 / 即将到来', action: () => switchView('upcoming') },
  { id: 'view-someday',  icon: '❄️', label: '打开以后再做', desc: '查看暂缓的任务与想法', action: () => switchView('someday') },
  { id: 'view-matrix',   icon: '🔲', label: '四象限矩阵视图',   desc: 'Eisenhower Matrix', action: () => switchView('matrix') },
  { id: 'view-reminders',icon: '🔁', label: '切换到每日必办',   desc: 'Daily Reminders', action: () => switchView('reminders') },
  { id: 'view-deadlines',icon: '⏳', label: '切换到倒计时 & DDL', desc: 'Deadlines & Events', action: () => switchView('deadlines') },
  { id: 'new-deadline',  icon: '➕', label: '新建 DDL / 截止目标', desc: '进入目标页面创建', action: () => { switchView('deadlines'); submitCreation(); } },
  { id: 'view-memberships', icon: '💳', label: '切换到会员与订阅', desc: 'Memberships & Subscriptions', action: () => switchView('memberships') },
  { id: 'new-membership', icon: '➕', label: '新建会员 / 订阅', desc: '记录到期与支出', action: () => startMembershipCreation() },
  { id: 'membership-import', icon: '📥', label: '导入会员 JSON', desc: '从原会员项目导出文件合并导入（先预览）', action: () => { switchView('memberships'); openMembershipImportPicker(); } },
  { id: 'membership-export', icon: '📤', label: '导出会员 JSON', desc: '兼容原会员项目格式', action: () => exportMembershipsJSON() },
  { id: 'daily-checkin', icon: '☀️', label: '进入每日必办打卡', desc: '在页面内完成打卡', action: () => switchView('reminders') },
  { id: 'view-completed',icon: '✓',  label: '查看已完成',       desc: 'Completed',   action: () => switchView('completed') },
  { id: 'export',        icon: '📤', label: '导出数据 (JSON)',  desc: '备份全部数据', action: exportData },
  { id: 'import',        icon: '📥', label: '导入数据 (JSON)',  desc: '从备份恢复',  action: () => document.getElementById('import-file-input').click() },
  { id: 'backup-now',    icon: '💾', label: '每日自动备份',      desc: '立即备份至 backup 文件夹', action: () => DailyBackupManager.performBackup({ quiet: false, reason: 'manual', interactive: true }) },
  { id: 'new-project',   icon: '🗂️', label: '新建项目',         desc: '创建项目分类', action: openProjectModal },
];

let cmdFocusIndex = -1, cmdItems = [];

function openCommandPalette() {
  if (window.innerWidth <= 680) toggleSidebar(false);
  document.getElementById('cmd-overlay').style.display = 'flex';
  const input = document.getElementById('cmd-input');
  input.value = ''; cmdFocusIndex = -1;
  renderCmdResults('');
  setTimeout(() => input.focus(), 50);
}

function closeCommandPalette() {
  document.getElementById('cmd-overlay').style.display = 'none';
}

function renderCmdResults(query) {
  const container = document.getElementById('cmd-results');
  container.innerHTML = ''; cmdItems = [];
  const q = query.toLowerCase().trim();
  const availableCommands = document.documentElement.dataset.suiteSkin
    ? Commands.filter(command => !command.id.startsWith('theme-'))
    : Commands;

  if (!q) {
    const label = document.createElement('div');
    label.className = 'cmd-section-label'; label.textContent = '命令';
    container.appendChild(label);
    availableCommands.forEach(cmd => { const btn = createCmdItem(cmd.icon, cmd.label, cmd.desc, cmd.action); container.appendChild(btn); cmdItems.push(btn); });
  } else {
    const results = DB.searchTasks(q);
    if (results.length > 0) {
      const label = document.createElement('div');
      label.className = 'cmd-section-label'; label.textContent = '任务';
      container.appendChild(label);
      results.forEach(task => {
        const btn = createCmdItem(task.status === 'completed' ? '✓' : '○', task.title, task.dueDate ? formatDate(task.dueDate) : '', () => { closeCommandPalette(); openDetail(task.id); });
        container.appendChild(btn); cmdItems.push(btn);
      });
    }
    const matchCmds = availableCommands.filter(c => c.label.toLowerCase().includes(q) || (c.desc && c.desc.toLowerCase().includes(q)));
    if (matchCmds.length > 0) {
      const label = document.createElement('div');
      label.className = 'cmd-section-label'; label.textContent = '命令';
      container.appendChild(label);
      matchCmds.forEach(cmd => { const btn = createCmdItem(cmd.icon, cmd.label, cmd.desc, cmd.action); container.appendChild(btn); cmdItems.push(btn); });
    }
    if (results.length === 0 && matchCmds.length === 0) {
      container.innerHTML = '<div style="padding:24px;text-align:center;color:var(--text-muted);font-size:13px">未找到匹配结果</div>';
    }
  }
}

function createCmdItem(icon, title, desc, action) {
  const btn = document.createElement('button');
  btn.className = 'cmd-item';
  btn.innerHTML = `<div class="cmd-item-icon">${icon}</div><div class="cmd-item-text"><div class="cmd-item-title">${escapeHtml(title)}</div>${desc ? `<div class="cmd-item-sub">${escapeHtml(desc)}</div>` : ''}</div>`;
  btn.addEventListener('click', async () => { action(); closeCommandPalette(); });
  return btn;
}

function navigateCmd(dir) {
  if (cmdItems.length === 0) return;
  cmdItems.forEach(el => el.classList.remove('focused'));
  cmdFocusIndex = (cmdFocusIndex + dir + cmdItems.length) % cmdItems.length;
  cmdItems[cmdFocusIndex].classList.add('focused');
  cmdItems[cmdFocusIndex].scrollIntoView({ block: 'nearest' });
}

function executeCmd() {
  if (cmdFocusIndex >= 0 && cmdItems[cmdFocusIndex]) cmdItems[cmdFocusIndex].click();
}

// ============================================================
// REMINDERS VIEW & MANAGEMENT
// ============================================================
function renderRemindersView() {
  const listEl = document.getElementById('reminders-list');
  const statusEl = document.getElementById('reminders-today-status');
  if (!listEl) return;

  const today = getTodayStr();
  const todayReminders = DB.getTodayReminders();
  const unfinished = todayReminders.filter(r => !r.doneToday && !r.skippedToday);
  const doneCount = todayReminders.filter(r => r.doneToday).length;
  const skippedCount = todayReminders.filter(r => r.skippedToday).length;

  if (statusEl) {
    if (todayReminders.length === 0) {
      statusEl.textContent = '今日暂无有效必办事项';
    } else if (unfinished.length === 0) {
      statusEl.textContent = `今日已处理：完成 ${doneCount} · 跳过 ${skippedCount}`;
    } else {
      statusEl.textContent = `今日完成 ${doneCount} · 跳过 ${skippedCount} · 待处理 ${unfinished.length}`;
    }
  }

  listEl.innerHTML = '';
  const allReminders = DB.reminders;
  document.getElementById('reminders-view')?.classList?.toggle('is-empty', !allReminders.length);

  if (allReminders.length === 0) {
    listEl.innerHTML = `<div class="deadlines-empty-state"><div class="deadlines-empty-icon" aria-hidden="true">↻</div><div class="deadlines-empty-title">把小习惯，变成日常</div><div class="deadlines-empty-sub">设置每日、工作日或每周重复的事项，打开应用时打卡。</div><div class="empty-state-actions"><button id="btn-routine-empty" class="primary-btn">添加周期事项</button></div></div>`;
    listEl.querySelector('#btn-routine-empty')?.addEventListener('click', () => submitCreation());
    return;
  }

  allReminders.forEach(rem => {
    const isActiveToday = DB.isReminderActiveOn(rem, today);
    const isDoneToday = RoutineSchedule.status(rem, today) === 'done';
    const isSkipped = RoutineSchedule.status(rem, today) === 'skipped';

    const card = document.createElement('div');
    card.className = 'reminder-card-item' + (isDoneToday ? ' done' : '');

    let periodLabel = '';
    let periodClass = 'permanent';
    if (rem.type === 'permanent') {
      periodLabel = RoutineSchedule.label(rem);
      periodClass = 'permanent';
    } else {
      periodClass = 'range';
      const s = rem.startDate || '不限';
      const e = rem.endDate || '不限';
      periodLabel = `${RoutineSchedule.label(rem)} · ${s} ~ ${e}`;
    }

    card.innerHTML = `
      <button class="reminder-check-btn ${isDoneToday ? 'checked' : ''}" title="${isDoneToday ? '取消今日打卡' : '点击打卡'}" aria-label="${isDoneToday ? '取消打卡' : '打卡'}：${escapeHtml(rem.title)}" ${!isActiveToday ? 'disabled style="opacity:0.4;cursor:not-allowed"' : ''}>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="3.5"><polyline points="20 6 9 17 4 12"/></svg>
      </button>
      <div class="reminder-info">
        <div class="reminder-title-row">
          <span class="reminder-title">${escapeHtml(rem.title)}</span>
          ${!rem.isActive ? `<span class="reminder-badge inactive">已暂停</span>` : !isActiveToday ? `<span class="reminder-badge inactive">今日无安排</span>` : isSkipped ? '<span class="reminder-badge">今日已跳过</span>' : ''}
        </div>
        <div class="reminder-badges">
          <span class="reminder-badge ${periodClass}">${periodLabel}</span>
          <span class="reminder-badge" style="background:var(--bg-base);color:var(--text-muted);border:1px solid var(--border)">累计打卡 ${(rem.completedDates || []).length} 次</span>
        </div>
      </div>
      <div class="reminder-actions">
        <button class="ghost-btn small" data-action="skip" ${!isActiveToday ? 'disabled' : ''}>${isSkipped ? '撤销跳过' : '跳过今天'}</button>
        <button class="ghost-btn small" data-action="pause">${rem.isActive ? '暂停' : '恢复'}</button>
        <button class="icon-btn small" data-action="edit" title="编辑">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
        </button>
        <button class="icon-btn small" data-action="delete" title="删除">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 01-2 2H8a2 2 0 01-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4h6v2"/></svg>
        </button>
      </div>
    `;

    card.querySelector('.reminder-check-btn').addEventListener('click', async e => {
      e.stopPropagation();
      if (!isActiveToday) return;
      await toggleDailyCheckin(rem.id);
    });

    card.querySelector('[data-action="edit"]').addEventListener('click', async e => {
      e.stopPropagation();
      openReminderModal(rem.id);
    });
    card.querySelector('[data-action="skip"]').addEventListener('click', async () => {
      await DB.write('setReminderRecord', rem.id, today, isSkipped ? 'pending' : 'skipped');
      renderTasks(); updateBadges();
    });
    card.querySelector('[data-action="pause"]').addEventListener('click', async () => {
      await DB.write('updateReminder', rem.id, { isActive: !rem.isActive });
      renderTasks(); updateBadges();
    });

    card.querySelector('[data-action="delete"]').addEventListener('click', async e => {
      e.stopPropagation();
      deleteReminderItem(rem.id);
    });

    listEl.appendChild(card);
  });
}

// ============================================================
// DEADLINES & COMPETITIONS VIEW & MANAGEMENT
// ============================================================
const DeadlineCategories = {
  competition: { label: '竞赛比赛', icon: '🏆', color: '#7c6af7' },
  exam:        { label: '考试考证', icon: '🎓', color: '#06b6d4' },
  project:     { label: '工作项目', icon: '💼', color: '#f59e0b' },
  homework:    { label: '课业作业', icon: '📝', color: '#ec4899' },
  goal:        { label: '个人目标', icon: '🎯', color: '#22c55e' },
  custom:      { label: '其他事项', icon: '📌', color: '#60a5fa' }
};

let deadlineFilterCat = 'all';
let deadlineSortBy = 'countdown';

function calculateDeadlineCountdown(targetDate, targetTime = '23:59') {
  if (!targetDate) return { isOverdue: false, isToday: false, days: 0, hours: 0, minutes: 0, text: '无日期', urgency: 'normal', badgeClass: 'normal', digits: 0, unit: '天' };

  const now = new Date();
  const timeStr = targetTime ? (targetTime.length === 5 ? targetTime + ':00' : targetTime) : '23:59:00';
  const target = new Date(`${targetDate}T${timeStr}`);
  const diffMs = target.getTime() - now.getTime();

  const todayStr = getTodayStr();
  const isTodayDate = (targetDate === todayStr);

  if (diffMs < 0) {
    const overdueDays = Math.max(1, Math.floor(Math.abs(diffMs) / (1000 * 60 * 60 * 24)));
    return {
      isOverdue: true,
      isToday: isTodayDate,
      days: overdueDays,
      hours: 0,
      minutes: 0,
      text: `已逾期 ${overdueDays} 天`,
      urgency: 'overdue',
      badgeClass: 'overdue',
      digits: overdueDays,
      unit: '天前'
    };
  }

  const days = Math.floor(diffMs / (1000 * 60 * 60 * 24));
  const hours = Math.floor((diffMs % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
  const minutes = Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60));

  let text = '';
  let urgency = 'normal';
  let badgeClass = 'active';

  if (days === 0) {
    text = `${isTodayDate ? '今日截止' : '即将截止'} · 剩 ${hours}h ${minutes}m`;
    urgency = 'critical';
    badgeClass = 'critical';
    return { isOverdue: false, isToday: isTodayDate, days: 0, hours, minutes, text, urgency, badgeClass, digits: hours, unit: `h ${minutes}m` };
  } else if (days <= 3) {
    text = `剩 ${days} 天 ${hours} 小时`;
    urgency = 'critical';
    badgeClass = 'critical';
    return { isOverdue: false, isToday: false, days, hours, minutes, text, urgency, badgeClass, digits: days, unit: '天' };
  } else if (days <= 7) {
    text = `剩 ${days} 天`;
    urgency = 'urgent';
    badgeClass = 'urgent';
    return { isOverdue: false, isToday: false, days, hours, minutes, text, urgency, badgeClass, digits: days, unit: '天' };
  } else if (days <= 30) {
    text = `剩 ${days} 天`;
    urgency = 'active';
    badgeClass = 'active';
    return { isOverdue: false, isToday: false, days, hours, minutes, text, urgency, badgeClass, digits: days, unit: '天' };
  } else {
    text = `剩 ${days} 天`;
    urgency = 'longterm';
    badgeClass = 'longterm';
    return { isOverdue: false, isToday: false, days, hours, minutes, text, urgency, badgeClass, digits: days, unit: '天' };
  }
}

function calculateDeadlineTimeProgress(startDate, targetDate, targetTime = '23:59') {
  if (!startDate || !targetDate) return null;
  const start = new Date(startDate + 'T00:00:00').getTime();
  const timeStr = targetTime ? (targetTime.length === 5 ? targetTime + ':00' : targetTime) : '23:59:00';
  const target = new Date(`${targetDate}T${timeStr}`).getTime();
  const now = new Date().getTime();

  if (target <= start) return 100;
  if (now <= start) return 0;
  if (now >= target) return 100;

  const pct = Math.round(((now - start) / (target - start)) * 100);
  return Math.min(100, Math.max(0, pct));
}

function getMilestoneProgress(milestones) {
  if (!Array.isArray(milestones) || milestones.length === 0) return null;
  const done = milestones.filter(m => m.done).length;
  const total = milestones.length;
  const pct = Math.round((done / total) * 100);
  return { done, total, pct };
}

function renderDeadlinesView() {
  const grid = document.getElementById('deadlines-grid');
  const summaryText = document.getElementById('deadlines-summary-text');
  const urgentCountEl = document.getElementById('stat-urgent-count');
  const weekCountEl = document.getElementById('stat-week-count');
  const activeCountEl = document.getElementById('stat-active-count');
  const completedCountEl = document.getElementById('stat-completed-count');
  if (!grid) return;

  const all = DB.deadlines || [];
  document.getElementById('deadlines-view')?.classList?.toggle('is-empty', !all.length);
  const activeList = all.filter(d => d.status === 'active');
  const completedList = all.filter(d => d.status === 'completed');
  const statsBanner = document.getElementById('deadlines-stats');
  if (statsBanner) statsBanner.hidden = !all.length;
  document.querySelectorAll('#deadlines-filter-tabs .ddl-filter-btn').forEach(button => {
    button.classList.toggle('active', button.dataset.cat === deadlineFilterCat);
    button.setAttribute('aria-pressed', String(button.dataset.cat === deadlineFilterCat));
  });

  // Stats calculation
  let urgent3Days = 0;
  let near7Days = 0;
  activeList.forEach(d => {
    const cd = calculateDeadlineCountdown(d.targetDate, d.targetTime);
    if (cd.isOverdue || cd.days <= 3) urgent3Days++;
    else if (cd.days <= 7) near7Days++;
  });

  if (urgentCountEl) urgentCountEl.textContent = urgent3Days;
  if (weekCountEl) weekCountEl.textContent = near7Days;
  if (activeCountEl) activeCountEl.textContent = activeList.length;
  if (completedCountEl) completedCountEl.textContent = completedList.length;

  if (summaryText) {
    if (urgent3Days > 0) {
      summaryText.textContent = `${urgent3Days} 个目标临近截止或已逾期，建议优先检查下一步。`;
    } else if (near7Days > 0) {
      summaryText.textContent = `${near7Days} 个目标将在一周内截止，可以提前安排。`;
    } else if (activeList.length > 0) {
      summaryText.textContent = '把目标拆成下一步，按自己的节奏推进。';
    } else {
      summaryText.textContent = '记录比赛、考试或项目的截止日期，提前留出时间。';
    }
  }

  // Filter items
  let filtered = [];
  if (deadlineFilterCat === 'all') {
    filtered = activeList;
  } else if (deadlineFilterCat === 'completed') {
    filtered = completedList;
  } else {
    filtered = activeList.filter(d => d.category === deadlineFilterCat);
  }

  // Sort items
  filtered.sort((a, b) => {
    if (deadlineSortBy === 'countdown') {
      const ta = new Date(`${a.targetDate}T${a.targetTime || '23:59'}:00`).getTime();
      const tb = new Date(`${b.targetDate}T${b.targetTime || '23:59'}:00`).getTime();
      return ta - tb;
    } else if (deadlineSortBy === 'priority') {
      return (a.priority || 1) - (b.priority || 1);
    } else {
      return new Date(b.createdAt) - new Date(a.createdAt);
    }
  });

  grid.innerHTML = '';

  if (filtered.length === 0) {
    const filteredEmpty = deadlineFilterCat !== 'all' && deadlineFilterCat !== 'completed' && activeList.length > 0;
    const emptyMsg = deadlineFilterCat === 'completed'
      ? '完成的目标会保存在这里，记录你的每一步。'
      : filteredEmpty ? '试试其他分类，或查看全部进行中的目标。' : '记下一个截止日，再拆成可以执行的小步骤。';
    grid.innerHTML = `
      <div class="deadlines-empty-state">
        <div class="deadlines-empty-icon" aria-hidden="true">◎</div>
        <div class="deadlines-empty-title">${deadlineFilterCat === 'completed' ? '期待你的第一个达成' : filteredEmpty ? '这个分类还没有目标' : '为重要的事，留出时间'}</div>
        <div class="deadlines-empty-sub">${emptyMsg}</div>
        ${deadlineFilterCat !== 'completed' ? `<div class="empty-state-actions"><button class="primary-btn" id="btn-deadline-empty">${filteredEmpty ? '查看全部目标' : '添加目标'}</button></div>` : ''}
      </div>
    `;
    grid.querySelector('#btn-deadline-empty')?.addEventListener('click', () => {
      if (filteredEmpty) { deadlineFilterCat = 'all'; renderDeadlinesView(); }
      else submitCreation();
    });
    return;
  }

  filtered.forEach(item => {
    grid.appendChild(renderDeadlineCard(item));
  });
}

function renderDeadlineCard(item) {
  const isDone = item.status === 'completed';
  const cd = calculateDeadlineCountdown(item.targetDate, item.targetTime);
  const cat = DeadlineCategories[item.category] || DeadlineCategories.custom;
  const timeProgress = calculateDeadlineTimeProgress(item.startDate, item.targetDate, item.targetTime);
  const mileProgress = getMilestoneProgress(item.milestones);
  const taskProgress = DB.goalProgress(item.id);
  const prioLabel = item.priority === 1 ? '🔴 P1 高关注' : item.priority === 2 ? '🟡 P2 重要' : '🔵 P3 普通';
  const cardColor = item.color || cat.color || '#7c6af7';

  const card = document.createElement('div');
  card.className = `deadline-card ${isDone ? 'completed' : cd.badgeClass}`;
  card.dataset.id = item.id;
  card.style.setProperty('--card-accent', cardColor);

  // Linkify notes helper
  const linkify = (text) => {
    if (!text) return '';
    const escaped = escapeHtml(text);
    return escaped.replace(/(https?:\/\/[^\s]+)/g, '<a href="$1" target="_blank" rel="noopener noreferrer" class="ddl-link">$1</a>');
  };

  const formattedNotes = linkify(item.notes);

  card.innerHTML = `
    <div class="deadline-card-top-bar" style="background:${cardColor}"></div>
    <div class="deadline-card-body">
      <div class="deadline-card-header">
        <div class="deadline-tags-row">
          <span class="deadline-cat-tag" style="background:${cardColor}18;color:${cardColor};border:1px solid ${cardColor}33">
            ${cat.icon} ${cat.label}
          </span>
          <span class="deadline-prio-tag ${item.priority === 1 ? 'p1' : item.priority === 2 ? 'p2' : 'p3'}">${prioLabel}</span>
          ${isDone ? `<span class="deadline-status-tag done">🏆 已圆满达成</span>` : ''}
        </div>
        <div class="deadline-quick-actions">
          <button class="icon-btn small" data-action="toggle-complete" title="${isDone ? '取消达成标记' : '标记为已攻克/达成'}">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="${isDone ? 'var(--success)' : 'none'}" stroke="${isDone ? 'var(--success)' : 'currentColor'}" stroke-width="2.5"><polyline points="20 6 9 17 4 12"/></svg>
          </button>
          <button class="icon-btn small" data-action="create-task" title="一键生成关联备战待办任务">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 5v14M5 12h14"/></svg>
          </button>
          <button class="icon-btn small" data-action="edit" title="编辑 DDL">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
          </button>
          <button class="icon-btn small" data-action="delete" title="删除事项">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 01-2 2H8a2 2 0 01-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4h6v2"/></svg>
          </button>
        </div>
      </div>

      <div class="deadline-main-content">
        <h3 class="deadline-title">${escapeHtml(item.title)}</h3>

        <div class="deadline-countdown-box ${isDone ? 'done' : cd.badgeClass}">
          ${isDone ? `
            <div class="countdown-done-display">
              <span class="done-icon">🎉</span>
              <div class="done-text-wrap">
                <span class="done-title">已攻克圆满达成</span>
                <span class="done-date">${item.completedAt ? formatDate(toLocalDateStr(new Date(item.completedAt))) : '已达成'}</span>
              </div>
            </div>
          ` : `
            <div class="countdown-digits-wrap">
              <div class="countdown-digits">
                <span class="num">${cd.digits !== undefined ? cd.digits : cd.days}</span>
                <span class="unit">${cd.unit || '天'}</span>
              </div>
              <div class="countdown-meta">
                <span class="countdown-status-text">${cd.text}</span>
                <span class="countdown-target-time">🎯 截止: ${item.targetDate} ${item.targetTime || '23:59'}</span>
              </div>
            </div>
          `}
        </div>

        ${timeProgress !== null && !isDone ? `
          <div class="deadline-progress-section">
            <div class="deadline-progress-info">
              <span>⏱ 筹备时间已消耗</span>
              <span>${timeProgress}%</span>
            </div>
            <div class="deadline-progress-track">
              <div class="deadline-progress-fill" style="width:${timeProgress}%;background:${cardColor}"></div>
            </div>
          </div>
        ` : ''}

        <section class="goal-task-progress" aria-label="关联任务进度">
          ${!isDone ? '<button class="ghost-btn" data-action="plan">生成倒排计划</button>' : ''}
          <strong>关联任务完成：${taskProgress.done}/${taskProgress.total}${taskProgress.percent === null ? '' : ` · ${taskProgress.percent}%`}</strong>
          <p>按任务数量计算，不代表工作量完成率。目标与里程碑是否达成仍由你确认。</p>
          ${taskProgress.total ? `<details><summary>查看关联任务</summary><div class="goal-task-list">${taskProgress.tasks.map(task => `<button class="ghost-btn" data-linked-task="${escapeHtml(task.id)}">${task.status === 'completed' ? '✓' : '○'} ${escapeHtml(task.title)}</button>`).join('')}</div></details>` : '<p>尚无关联任务，可从目标或里程碑创建，也可在任务详情关联。</p>'}
        </section>
        ${item.milestones && item.milestones.length > 0 ? `
          <div class="deadline-milestones-section">
            <div class="milestones-header-row">
              <span class="milestones-title">🚩 阶段里程碑</span>
              ${mileProgress ? `<span class="milestones-badge">${mileProgress.done}/${mileProgress.total} 已达成</span>` : ''}
            </div>
            <div class="deadline-milestones-checklist">
              ${item.milestones.map(m => `
                <div class="deadline-milestone-item ${m.done ? 'done' : ''}" data-mid="${escapeHtml(m.id)}">
                  <button type="button" class="milestone-checkbox ${m.done ? 'checked' : ''}" data-toggle-milestone="${escapeHtml(m.id)}" aria-label="${m.done ? '取消达成' : '标记达成'}：${escapeHtml(m.text)}" aria-pressed="${!!m.done}">
                    <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="3.5"><polyline points="20 6 9 17 4 12"/></svg>
                  </button>
                  <span class="milestone-text">${escapeHtml(m.text)}</span>
                  ${m.date ? `<span class="milestone-date ${isOverdue(m.date) && !m.done ? 'overdue' : ''}">${formatDate(m.date)}</span>` : ''}
                  <span class="goal-milestone-count">任务 ${DB.goalProgress(item.id, m.id).done}/${DB.goalProgress(item.id, m.id).total}</span>
                  <button class="ghost-btn small" data-create-milestone="${escapeHtml(m.id)}" aria-label="为 ${escapeHtml(m.text)} 新建任务">＋任务</button>
                </div>
              `).join('')}
            </div>
          </div>
        ` : ''}

        ${formattedNotes ? `
          <div class="deadline-notes-box">
            <div class="notes-icon">📝</div>
            <div class="notes-content">${formattedNotes}</div>
          </div>
        ` : ''}
        ${item.noteImages?.length ? `<div class="note-image-gallery">${item.noteImages.map((img, index) => `<button type="button" class="note-image-thumb" data-note-preview="${index}" aria-label="放大查看：${escapeHtml(img.name)}"><img src="${escapeHtml(img.data)}" alt="${escapeHtml(img.name)}" loading="lazy" /></button>`).join('')}</div>` : ''}
      </div>
    </div>
  `;

  // Milestone check clicks
  card.querySelectorAll('[data-note-preview]').forEach(button => button.addEventListener('click', () => NoteImages.preview(item.noteImages[Number(button.dataset.notePreview)])));
  card.querySelectorAll('[data-toggle-milestone]').forEach(mEl => {
    mEl.addEventListener('click', async e => {
      e.stopPropagation();
      const mid = mEl.dataset.toggleMilestone;
      const nowDone = await DB.write('toggleDeadlineMilestone', item.id, mid);
      if (nowDone) Audio.playComplete();
      renderDeadlinesView();
    });
  });

  card.querySelectorAll('[data-create-milestone]').forEach(button => button.addEventListener('click', async () => {
    await createTaskFromDeadline(item.id, button.dataset.createMilestone);
  }));
  card.querySelectorAll('[data-linked-task]').forEach(button => button.addEventListener('click', async () => {
    await openDetail(button.dataset.linkedTask);
  }));
  card.querySelector('[data-action="plan"]')?.addEventListener('click', () => openExecutionPlan(item.id));

  // Action clicks
  card.querySelector('[data-action="toggle-complete"]').addEventListener('click', async e => {
    e.stopPropagation();
    const nowDone = await DB.write('toggleDeadlineComplete', item.id);
    if (nowDone) {
      Audio.playComplete();
      Confetti.trigger();
      showToast(`🏆 祝贺！"${item.title}" 已标记达成！`, 'success');
    } else {
      showToast(`已恢复 "${item.title}" 为进行中`, 'info');
    }
    renderDeadlinesView();
    updateBadges();
  });

  card.querySelector('[data-action="create-task"]').addEventListener('click', async e => {
    e.stopPropagation();
    await createTaskFromDeadline(item.id);
  });

  card.querySelector('[data-action="edit"]').addEventListener('click', async e => {
    e.stopPropagation();
    openDeadlineModal(item.id);
  });

  card.querySelector('[data-action="delete"]').addEventListener('click', async e => {
    e.stopPropagation();
    await confirmDeleteGoal(item.id);
  });

  return card;
}

async function createTaskFromDeadline(deadlineId, milestoneId = null) {
  if (DB._inFlight) return;
  const task = await DB.write('addGoalTask', deadlineId, milestoneId);
  renderTasks(); updateBadges();
  await openDetail(task.id);
  showToast('已创建关联任务，可补充执行日期与具体动作', 'success');
}

async function confirmDeleteGoal(id) {
  const goal = DB.deadlines.find(d => d.id === id);
  if (!goal || DB._inFlight) return false;
  const expectedRaw = DB._lastRaw;
  const linked = DB.goalProgress(id);
  if (!confirm(`删除目标「${goal.title}」？\n将保留 ${linked.total} 个关联任务（已完成 ${linked.done} 个），解除目标及里程碑关联；任务日期和完成状态保持不变。回收站里的任务也会保留。`)) return false;
  await DB.write('deleteDeadline', id, { keepTasks: true, expectedRaw });
  renderTasks(); updateBadges();
  showToast('已删除目标，关联任务已保留');
  return true;
}

// ============================================================
// DEADLINE ADD / EDIT MODAL
// ============================================================
let editingDeadlineId = null;
let currentModalMilestones = [];
let selectedDeadlineColor = '#7c6af7';
let goalEditRaw = null;
let goalImpactSignature = null;

function openDeadlineModal(id = null) {
  editingDeadlineId = id;
  goalEditRaw = DB._lastRaw;
  goalImpactSignature = null;
  document.getElementById('deadline-impact').hidden = true;
  document.getElementById('btn-save-deadline').textContent = '保存';
  const modal = document.getElementById('deadline-modal');
  const modalTitle = document.getElementById('deadline-modal-title');
  const titleInput = document.getElementById('deadline-title-input');
  const catSelect = document.getElementById('deadline-category-select');
  const targetDateInput = document.getElementById('deadline-target-date');
  const targetTimeInput = document.getElementById('deadline-target-time');
  const startDateInput = document.getElementById('deadline-start-date');
  const notesInput = document.getElementById('deadline-notes-input');
  NoteImages.set('deadline', id ? (DB.deadlines.find(d => d.id === id)?.noteImages || []) : []);
  const deleteBtn = document.getElementById('btn-delete-deadline');
  const prioBtns = document.querySelectorAll('.ddl-prio-btn');
  const colorBtns = document.querySelectorAll('#deadline-colors .color-btn');

  currentModalMilestones = [];

  if (id) {
    const item = (DB.deadlines || []).find(d => d.id === id);
    if (!item) return;
    modalTitle.textContent = '编辑 DDL / 赛事';
    titleInput.value = item.title;
    catSelect.value = item.category || 'competition';
    targetDateInput.value = item.targetDate || getTodayStr();
    targetTimeInput.value = item.targetTime || '23:59';
    startDateInput.value = item.startDate || '';
    notesInput.value = item.notes || '';
    selectedDeadlineColor = item.color || '#7c6af7';
    currentModalMilestones = JSON.parse(JSON.stringify(item.milestones || []));
    if (deleteBtn) deleteBtn.style.display = 'block';

    prioBtns.forEach(btn => {
      btn.classList.toggle('active', parseInt(btn.dataset.prio) === (item.priority || 1));
    });
  } else {
    modalTitle.textContent = '新建目标';
    titleInput.value = '';
    catSelect.value = 'competition';
    targetDateInput.value = '';
    targetTimeInput.value = '23:59';
    startDateInput.value = '';
    notesInput.value = '';
    selectedDeadlineColor = '#7c6af7';
    currentModalMilestones = [];
    if (deleteBtn) deleteBtn.style.display = 'none';

    prioBtns.forEach(btn => {
      btn.classList.toggle('active', btn.dataset.prio === '1');
    });
  }

  // Update color selection buttons
  colorBtns.forEach(btn => {
    btn.classList.toggle('active', btn.dataset.color === selectedDeadlineColor);
  });

  renderModalMilestones();
  const mRow = document.getElementById('milestone-input-row');
  if (mRow) mRow.style.display = 'none';

  modal.style.display = 'flex';
  titleInput.focus();
}

function closeDeadlineModal() {
  if (!editingDeadlineId) rememberCreationForm('deadline-modal');
  NoteImages.set('deadline');
  const modal = document.getElementById('deadline-modal');
  if (modal) modal.style.display = 'none';
  editingDeadlineId = null;
  currentModalMilestones = [];
}

function renderModalMilestones() {
  const list = document.getElementById('deadline-milestones-list');
  if (!list) return;
  list.innerHTML = '';

  if (currentModalMilestones.length === 0) {
    list.innerHTML = `<div style="font-size:12px;color:var(--text-muted);padding:6px 0">暂无阶段里程碑，点击右上角加号添加拆解步骤</div>`;
    return;
  }

  currentModalMilestones.forEach((m, idx) => {
    const row = document.createElement('div');
    row.className = 'modal-milestone-row';
    row.innerHTML = `
      <span class="milestone-index">${idx + 1}</span>
      <input type="text" class="milestone-text-field" value="${escapeHtml(m.text)}" placeholder="阶段目标..." />
      <input type="date" class="detail-date-input mini-date" value="${m.date || ''}" />
      <button class="icon-btn small" data-idx="${idx}" title="删除此阶段">
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
      </button>
    `;

    row.querySelector('.milestone-text-field').addEventListener('input', async e => {
      currentModalMilestones[idx].text = e.target.value;
    });

    row.querySelector('.mini-date').addEventListener('change', async e => {
      currentModalMilestones[idx].date = e.target.value;
    });

    row.querySelector('button').addEventListener('click', async () => {
      currentModalMilestones.splice(idx, 1);
      renderModalMilestones();
    });

    list.appendChild(row);
  });
}

async function confirmDeadlineModal() {
  if (DB._inFlight || !NoteImages.ready('deadline')) return;
  if (document.getElementById('deadline-modal').style.display === 'none') return;
  const title = document.getElementById('deadline-title-input').value.trim();
  if (!title) {
    showToast('请输入比赛或事项名称', 'warning');
    return;
  }

  const category = document.getElementById('deadline-category-select').value;
  const targetDate = document.getElementById('deadline-target-date').value;
  if (!isValidDateStr(targetDate)) {
    showToast('请选择截止日期 (DDL)', 'warning');
    return;
  }

  const targetTime = document.getElementById('deadline-target-time').value || '23:59';
  const startDate = document.getElementById('deadline-start-date').value || null;
  const notes = document.getElementById('deadline-notes-input').value.trim();
  if (startDate && (!isValidDateStr(startDate) || startDate > targetDate)) {
    showToast('开始日期不能晚于截止日期', 'warning'); return;
  }

  let priority = 1;
  const activePrio = document.querySelector('.ddl-prio-btn.active');
  if (activePrio) priority = parseInt(activePrio.dataset.prio) || 1;

  // Clean milestones
  const validMilestones = currentModalMilestones
    .filter(m => m.text && m.text.trim())
    .map(m => ({
      id: m.id || DB.generateId(),
      text: m.text.trim(),
      date: m.date || null,
      done: !!m.done
    }));

  const data = {
    title,
    category,
    targetDate,
    targetTime,
    startDate,
    priority,
    color: selectedDeadlineColor,
    notes,
    noteImages: NoteImages.get('deadline'),
    milestones: validMilestones
  };
  if (validMilestones.some(m => m.date && !isValidDateStr(m.date))) { showToast('里程碑日期无效', 'warning'); return; }

  if (editingDeadlineId) {
    const impact = DB.previewGoalChange(editingDeadlineId, data);
    const signature = JSON.stringify(data);
    if ((impact.dateChanged && (impact.tasks.length || impact.lateMilestones.length) || impact.detachedCount) && goalImpactSignature !== signature) {
      renderGoalImpact(impact, data);
      goalImpactSignature = signature;
      return;
    }
    const checkedIds = name => Array.from(document.querySelectorAll(`#deadline-impact input[data-adjust="${name}"]:checked`), el => el.dataset.taskId);
    await DB.write('updateDeadline', editingDeadlineId, data, { expectedRaw: goalEditRaw,
      confirmImpact: true, detachMilestones: true,
      deadlineTaskIds: impact.dateChanged ? checkedIds('deadline') : [],
      planTaskIds: impact.dateChanged ? checkedIds('plan') : [] });
    showToast('✓ 已更新 DDL 事项', 'success');
  } else {
    await DB.write('addDeadline', data);
    finishCreation();
    deadlineFilterCat = 'all';
    document.querySelectorAll('#deadlines-filter-tabs .ddl-filter-btn').forEach(btn => btn.classList.toggle('active', btn.dataset.cat === 'all'));
    showToast('✓ 已创建 DDL 事项', 'success');
  }

  closeDeadlineModal();
  renderTasks();
}

function renderGoalImpact(impact, data) {
  const panel = document.getElementById('deadline-impact');
  panel.hidden = false;
  panel.innerHTML = `<h3>目标变更预览</h3><p>新目标期限：${escapeHtml(data.targetDate)} ${escapeHtml(data.targetTime)}。任务日期默认保留；勾选后才会调整为新目标的全天日期，不同步具体时刻。</p>
    ${impact.detachedCount ? `<p>移除里程碑将解除 ${impact.detachedCount} 个任务的阶段关联，任务及其目标关联会保留。</p>` : ''}
    ${impact.lateMilestones.length ? `<p>以下里程碑晚于新目标期限，日期暂时保留，可返回阶段列表调整：${impact.lateMilestones.map(m => `${escapeHtml(m.text)}（${escapeHtml(m.date)}）`).join('、')}</p>` : ''}
    ${impact.tasks.map(task => {
      const canAdjust = impact.dateChanged && task.status === 'active';
      return `<div class="goal-impact-task"><strong>${escapeHtml(task.title)}</strong><span>计划：${escapeHtml(task.dueDate || '未安排')}；期限：${escapeHtml(task.deadlineAt || '未设置')}${task.status === 'completed' ? ' · 已完成' : TaskDates.pending(task) ? ' · 旧日期可选确认' : ''}</span>
      ${canAdjust ? `<label><input type="checkbox" data-adjust="deadline" data-task-id="${escapeHtml(task.id)}"> 期限改为 ${escapeHtml(data.targetDate)}</label>${task.planLocked ? '<span>计划已锁定，日期保持不变；可在任务详情解锁后重新预览。</span>' : `<label><input type="checkbox" data-adjust="plan" data-task-id="${escapeHtml(task.id)}"> 计划移至 ${escapeHtml(data.targetDate)}${task.frozen ? '（保持暂缓）' : ''}</label>`}` : '<span>保留任务日期</span>'}</div>`;
    }).join('')}`;
  document.getElementById('btn-save-deadline').textContent = '确认更新目标与所选任务';
  panel.scrollIntoView?.({ block: 'nearest' });
}

// ============================================================
// DAILY CHECK-IN POPUP MODAL (每日打开自动打卡弹窗)
// ============================================================
function checkDailyRemindersPopup() {
  renderHomePrompts();
}

function openDailyCheckinModal() {
  const dateEl = document.getElementById('daily-checkin-date');
  if (dateEl) {
    const today = getTodayStr();
    dateEl.textContent = `${formatDate(today)} (${today})`;
  }
  renderDailyCheckinModal();
  document.getElementById('daily-checkin-overlay').style.display = 'flex';
}

function closeDailyCheckinModal() {
  document.getElementById('daily-checkin-overlay').style.display = 'none';
}

function renderDailyCheckinModal() {
  const itemsContainer = document.getElementById('daily-checkin-items');
  const progressText = document.getElementById('daily-checkin-progress-text');
  const pctEl = document.getElementById('daily-checkin-pct');
  const fillEl = document.getElementById('daily-checkin-fill');
  if (!itemsContainer) return;

  itemsContainer.innerHTML = '';
  const list = DB.getTodayReminders();

  if (list.length === 0) {
    itemsContainer.innerHTML = `<div style="text-align:center;padding:24px;color:var(--text-muted);font-size:13px">今日暂无需要打卡的必办事项</div>`;
    progressText.textContent = '完成进度 0/0';
    pctEl.textContent = '100%';
    fillEl.style.width = '100%';
    return;
  }

  const doneCount = list.filter(r => r.doneToday).length;
  const total = list.length;
  const skipped = list.filter(r => r.skippedToday).length;
  const pct = Math.round((doneCount / total) * 100);

  progressText.textContent = `完成 ${doneCount}/${total} · 跳过 ${skipped}`;
  pctEl.textContent = `${pct}%`;
  fillEl.style.width = `${pct}%`;

  list.forEach(item => {
    const el = document.createElement('div');
    el.className = 'daily-checkin-item' + (item.doneToday ? ' checked' : '');
    el.innerHTML = `
      <div class="reminder-check-btn ${item.doneToday ? 'checked' : ''}">
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="3.5"><polyline points="20 6 9 17 4 12"/></svg>
      </div>
      <span class="daily-checkin-item-title">${escapeHtml(item.title)}</span>
      ${item.skippedToday ? '<span>今日已跳过</span>' : ''}
    `;

    el.addEventListener('click', async () => {
      toggleDailyCheckin(item.id);
    });

    itemsContainer.appendChild(el);
  });
}

async function toggleDailyCheckin(id) {
  const isDone = await DB.write('toggleReminderCheckin', id);
  if (isDone) {
    Audio.playComplete();
  }
  renderDailyCheckinModal();
  updateBadges();
  if (State.currentView === 'reminders') renderRemindersView();

  const unfinished = DB.getUnfinishedTodayReminders();
  if (unfinished.length === 0) {
    showToast('今日周期事项已处理，可随时在记录中更正', 'success');
    setTimeout(() => {
      closeDailyCheckinModal();
    }, 900);
  }
}

// ============================================================
// REMINDER MODAL (新建/编辑规则)
// ============================================================
let editingReminderId = null;

function updateReminderFrequencyFields() {
  document.getElementById('reminder-weekdays').hidden = document.getElementById('reminder-frequency').value !== 'weekly';
}
function renderReminderRecords(id) {
  const rem = DB.reminders.find(item => item.id === id);
  const rows = Object.entries(rem?.records || {}).sort(([a],[b]) => b.localeCompare(a));
  document.getElementById('reminder-record-list').innerHTML = rows.length ? '<p>最近 14 条记录（完整记录随 JSON 导出）</p>' + rows.slice(0,14).map(([date, record]) =>
    `<div>${escapeHtml(date)} · ${{done:'完成',skipped:'跳过',pending:'已撤销'}[record.status]}${record.source === 'backfill' ? ' · 补记/更正' : ''}</div>`).join('') : '<p>暂无记录</p>';
}
async function saveReminderRecord() {
  if (!editingReminderId || DB._inFlight) return;
  await DB.write('setReminderRecord', editingReminderId, document.getElementById('reminder-record-date').value, document.getElementById('reminder-record-status').value);
  renderReminderRecords(editingReminderId); renderTasks(); updateBadges(); showToast('记录已保存', 'success');
}

function openReminderModal(id = null) {
  editingReminderId = id;
  const titleInput = document.getElementById('reminder-title-input');
  const modalTitle = document.getElementById('reminder-modal-title');
  const radioPerm = document.getElementById('radio-permanent');
  const radioRange = document.getElementById('radio-range');
  const rangeInputs = document.getElementById('reminder-range-inputs');
  const startDate = document.getElementById('reminder-start-date');
  const endDate = document.getElementById('reminder-end-date');
  radioPerm.checked = true; radioRange.checked = false;
  const current = DB.reminders.find(rem => rem.id === id);
  document.getElementById('reminder-frequency').value = current?.frequency || 'daily';
  document.getElementById('reminder-active').checked = current?.isActive !== false;
  for (let day = 0; day < 7; day++) document.getElementById(`reminder-day-${day}`).checked = (current?.weekdays || []).includes(day);
  updateReminderFrequencyFields();
  document.getElementById('reminder-frequency').onchange = updateReminderFrequencyFields;
  document.getElementById('reminder-records-panel').hidden = !id;
  document.getElementById('reminder-record-date').value = getTodayStr();
  document.getElementById('reminder-record-date').max = getTodayStr();
  document.getElementById('reminder-record-status').value = 'done';
  document.getElementById('btn-save-reminder-record').onclick = saveReminderRecord;
  if (id) renderReminderRecords(id);

  if (id) {
    const rem = DB.reminders.find(r => r.id === id);
    if (!rem) return;
    modalTitle.textContent = '编辑每日必办';
    titleInput.value = rem.title;
    if (rem.type === 'range') {
      radioRange.checked = true;
      rangeInputs.style.display = 'flex';
      startDate.value = rem.startDate || '';
      endDate.value = rem.endDate || '';
    } else {
      radioPerm.checked = true;
      rangeInputs.style.display = 'none';
      startDate.value = '';
      endDate.value = '';
    }
  } else {
    modalTitle.textContent = '新建每日必办';
    titleInput.value = '';
    radioPerm.checked = true;
    rangeInputs.style.display = 'none';
    startDate.value = getTodayStr();
    endDate.value = getUpcomingDates(30)[0];
  }

  document.getElementById('reminder-modal').style.display = 'flex';
  titleInput.focus();
}

function closeReminderModal() {
  if (!editingReminderId) rememberCreationForm('reminder-modal');
  document.getElementById('reminder-modal').style.display = 'none';
  editingReminderId = null;
}

async function confirmReminderModal() {
  if (DB._inFlight) return;
  if (document.getElementById('reminder-modal').style.display === 'none') return;
  const title = document.getElementById('reminder-title-input').value.trim();
  if (!title) {
    showToast('请输入事项名称', 'warning');
    return;
  }

  const isRange = document.getElementById('radio-range').checked;
  const type = isRange ? 'range' : 'permanent';
  const startDate = isRange ? document.getElementById('reminder-start-date').value || null : null;
  const endDate = isRange ? document.getElementById('reminder-end-date').value || null : null;
  if (isRange && (!isValidDateStr(startDate) || !isValidDateStr(endDate) || startDate > endDate)) {
    showToast('请选择有效的起止日期，结束日期不能早于开始日期', 'warning'); return;
  }

  const rule = { title, type, startDate, endDate, frequency: document.getElementById('reminder-frequency').value || 'daily',
    weekdays: Array.from({length:7}, (_,day) => day).filter(day => document.getElementById(`reminder-day-${day}`).checked),
    isActive: document.getElementById('reminder-active').checked };
  try { RoutineSchedule.validate(rule); } catch (error) { showToast(error.message, 'warning'); return; }
  if (editingReminderId) {
    await DB.write('updateReminder', editingReminderId, rule);
    showToast('✓ 已更新每日必办', 'success');
  } else {
    await DB.write('addReminder', rule);
    finishCreation();
    showToast('✓ 已创建每日必办', 'success');
  }

  closeReminderModal();
  renderTasks();
}

async function deleteReminderItem(id) {
  await DB.write('deleteReminder', id);
  renderTasks();
  showToast('每日必办已删除');
}

// ============================================================
// DAILY TRIAGE & REVIEW MODAL (晨间/日终复盘向导)
// ============================================================
function checkDailyReviewPrompt() {
  renderHomePrompts();
}

let homePromptsDismissedOn = '';
function dismissHomePrompts() {
  homePromptsDismissedOn = getTodayStr();
  renderHomePrompts();
}

function renderHomePrompts() {
  const card = document.getElementById('home-prompts');
  if (!card) return;
  const pending = DB.getUnfinishedTodayReminders().length;
  const overdue = DB.getOverdueTasks().length;
  const today = getTodayStr();
  const showOverdue = State.currentView === 'today' && homePromptsDismissedOn !== today && overdue > 0;
  const threshold = DB.settings.autoFreezeDays || 0;
  const suggested = showOverdue && threshold ? DB.getOverdueTasks().filter(t =>
    Math.round((new Date(today + 'T00:00:00') - new Date(t.dueDate + 'T00:00:00')) / 86400000) >= threshold).length : 0;
  card.hidden = !(pending || showOverdue);
  card.classList.toggle('routine-priority', pending > 0);
  document.getElementById('home-prompt-text').textContent = pending
    ? `今天还有 ${pending} 项周期事项未打卡`
    : `${overdue} 项积压任务待整理${suggested ? `，${suggested} 项可考虑暂缓` : ''}`;
  const action = document.getElementById('btn-home-routines');
  action.textContent = pending ? '立即打卡' : '去整理';
  document.getElementById('btn-dismiss-home-prompts').hidden = pending > 0;
}

function openDailyReviewModal() {
  const overlay = document.getElementById('daily-review-overlay');
  if (!overlay) return;

  const sel = document.getElementById('auto-freeze-select');
  if (sel) {
    sel.value = String(DB.settings.autoFreezeDays !== undefined ? DB.settings.autoFreezeDays : 3);
  }

  renderDailyReviewModal();
  overlay.style.display = 'flex';
}

async function closeDailyReviewModal() {
  const overlay = document.getElementById('daily-review-overlay');
  if (overlay) overlay.style.display = 'none';
  updateBadges();
  renderTasks();
  renderProjects();
}

async function finishDailyReview() {
  await DB.write(draft => { draft.settings.lastReviewDate = getTodayStr(); });
  await closeDailyReviewModal();
  showToast('复盘已记录，可随时继续调整', 'success');
}

function renderDailyReviewModal() {
  const container = document.getElementById('daily-review-items');
  if (!container) return;
  const tasks = DB.tasks.filter(task => task.status === 'active');
  const today = getTodayOverview();
  document.getElementById('daily-review-sub').textContent = `未完成 ${tasks.length} 项；今日已估 ${today.estimated} / 可用 ${today.capacity} 分钟${today.unknown ? `，另有 ${today.unknown} 项未估时` : ''}。选择原因，再决定下一步。`;
  container.innerHTML = '';
  if (!tasks.length) { container.innerHTML = '<p class="creation-hint">目前没有未完成任务。需要时再来调整安排。</p>'; return; }
  tasks.forEach(task => {
    const card = document.createElement('div'); card.className = 'review-task-card';
    const protectedPlan = task.planLocked;
    card.innerHTML = `<h4>${escapeHtml(task.title)}</h4>
      <p>计划 ${escapeHtml(task.dueDate || '未安排')} · 期限 ${escapeHtml(task.deadlineAt || '未设置')} · ${task.estimatedMinutes ? task.estimatedMinutes + ' 分钟' : '未估时'}${task.frozen ? ' · 暂缓中' : ''}</p>
      ${protectedPlan ? '<p>计划已锁定，请到详情解锁后改期。</p>' : ''}
      <label>调整原因 <select data-reason class="detail-select"><option value="">请选择</option><option value="overload">安排过多</option><option value="large">任务太大</option><option value="blocked">条件尚未满足</option><option value="other">其他 / 主动调整</option></select></label>
      <div class="planning-controls"><label>新的计划日期<input data-date type="date" value="${getUpcomingDates(1)[0]}" min="${getTodayStr()}" class="detail-date-input" /></label>
      <button class="ghost-btn" data-act="reschedule" ${protectedPlan ? 'disabled' : ''}>改期</button><button class="ghost-btn" data-act="unschedule" ${protectedPlan ? 'disabled' : ''}>移出当前计划</button><button class="ghost-btn" data-act="lower">降低优先级</button></div>
      <details><summary>拆成可执行小步骤</summary><p>每行一个步骤，可编辑后确认；不会自动改变计划日或工时。</p><textarea data-steps class="detail-notes" aria-label="可执行步骤"></textarea><button class="ghost-btn" data-template>填入参考模板</button><button class="ghost-btn" data-act="split">确认添加子步骤</button></details>
      <button class="ghost-btn" data-detail>打开详情 / 估时 / 解锁</button>`;
    card.querySelector('[data-template]').onclick = () => { card.querySelector('[data-steps]').value = DECOMPOSE_TEMPLATES.default(task.title).join('\n'); };
    card.querySelector('[data-detail]').onclick = async () => { await closeDailyReviewModal(); await openDetail(task.id); };
    card.querySelectorAll('[data-act]').forEach(button => button.onclick = async () => {
      await DB.write('reviewTask', task.id, card.querySelector('[data-reason]').value, button.dataset.act,
        { date: card.querySelector('[data-date]').value, steps: card.querySelector('[data-steps]').value });
      renderDailyReviewModal(); renderTasks(); updateBadges(); showToast('已保存调整，真实期限保持不变', 'success');
    });
    container.appendChild(card);
  });
}
function animateCardOut(cardEl, callback) {
  cardEl.style.transition = 'all 0.22s cubic-bezier(0.4, 0, 0.2, 1)';
  cardEl.style.opacity = '0';
  cardEl.style.transform = 'translateX(20px) scale(0.96)';
  setTimeout(() => {
    if (callback) callback();
  }, 200);
}

// ============================================================
// NAVIGATION
// ============================================================
function switchView(view) {
  const changed = State.currentView !== view;
  if (view === 'upcoming') { State.planOffset = 0; State.planDate = getTodayStr(); }
  State.currentView = view; State.currentProjectId = null; State.showCompleted = false;
  document.querySelectorAll('.nav-item').forEach(el => el.classList.toggle('active', el.dataset.view === view));
  document.querySelectorAll('.project-item').forEach(el => el.classList.remove('active'));
  if (window.innerWidth <= 680) toggleSidebar(false);
  renderTasks();
  if (changed) {
    const container = document.getElementById('task-list-container');
    if (container) container.scrollTop = 0;
  }
}

// ============================================================
// PROJECT MODAL
// ============================================================
let selectedProjectColor = '#7c6af7';

function openProjectModal() {
  document.getElementById('project-modal').style.display = 'flex';
  document.getElementById('project-name-input').value = '';
  setTimeout(() => document.getElementById('project-name-input').focus(), 50);
}

function closeProjectModal() { document.getElementById('project-modal').style.display = 'none'; }

async function confirmProject() {
  const name = document.getElementById('project-name-input').value.trim();
  if (!name) { showToast('请输入项目名称', 'warning'); return; }
  await DB.write('addProject', { name, color: selectedProjectColor });
  renderProjects(); closeProjectModal();
  showToast(`项目 "${name}" 已创建`, 'success');
}

// ============================================================
// DATA EXPORT / IMPORT
// ============================================================
function exportData() {
  if (DB._loadFailed && DB._lastRaw !== null) {
    downloadSnapshot(DB._lastRaw, 'flowtask-original');
    showToast('已导出未改动的原始数据', 'info');
    return;
  }
  const data = { ...(DB._pendingFailed || DB._data), exportedAt: new Date().toISOString(), version: DB._primary ? 3 : 2 };
  downloadSnapshot(JSON.stringify(data, null, 2), DB._pendingFailed ? 'flowtask-unsaved' : 'flowtask-backup');
  showToast(DB._pendingFailed ? '已导出未保存的修改，请保留备份' : '✓ 数据已导出', 'success');
}

function downloadSnapshot(raw, prefix) {
  const blob = new Blob([raw], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = `${prefix}-${toLocalDateStr(new Date())}.json`;
  a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function openRecoveryBackups() {
  const dialog = document.createElement('dialog');
  dialog.setAttribute('aria-label', '本地恢复备份');
  dialog.style.cssText = 'max-width:480px;width:90%;padding:24px;border:1px solid var(--border);border-radius:16px;background:var(--bg-base);color:var(--text-primary);';
  const heading = document.createElement('h3');
  heading.textContent = '本地恢复备份';
  const help = document.createElement('p');
  await DailyBackupManager.refreshLocation();
  help.textContent = DailyBackupManager.locationDescription() + ' 以下是浏览器内的保护副本，可先下载核对，再使用导入恢复。';
  help.style.overflowWrap = 'anywhere';
  dialog.append(heading, help);
  const backups = [];
  if (DB._primary) {
    try { for (const row of await PrimaryStore.recovery()) backups.push([row.id, row.id === 'original' ? '升级前原始数据' : row.id === 'manual-import' ? '主库重建前的恢复原文' : '上次事务提交前的数据', row.raw]); }
    catch (error) { help.textContent += ` 事务库备份暂时不可读：${error.message}`; }
    try { backups.push(['legacy-v2-current', '旧页面当前数据（仅供核对）', localStorage.getItem('flowtask_v2')]); } catch {}
  } else {
    for (const [key, title] of [['flowtask_recovery_original', '首次保护的原始数据'], ['flowtask_recovery_previous', '上次保存前的数据']]) {
      try { backups.push([key, title, localStorage.getItem(key)]); } catch {}
    }
  }
  for (const [key, title, raw] of backups) {
    const button = document.createElement('button');
    button.className = 'btn-secondary';
    button.style.cssText = 'display:block;margin:12px 0;padding:10px;';
    button.textContent = `${title}${raw ? ' · 下载' : ' · 暂无'}`;
    button.disabled = !raw;
    button.addEventListener('click', async () => downloadSnapshot(raw, key));
    dialog.append(button);
  }
  const close = document.createElement('button');
  close.className = 'btn-secondary';
  close.textContent = '关闭';
  close.addEventListener('click', async () => dialog.close());
  dialog.addEventListener('close', async () => dialog.remove());
  dialog.append(close);
  document.body.append(dialog);
  dialog.showModal();
}

function updateSaveStatus() {
  if (typeof document === 'undefined' || typeof document.getElementById !== 'function') return;
  const primary = document.getElementById('primary-save-status');
  if (primary) {
    primary.textContent = DB._inFlight ? '主库保存中…' : DB._loadFailed || DB._saveError ? '主库保存失败 · 草稿已保留，请重试原操作' : '主库已保存';
    if (primary.dataset) primary.dataset.state = DB._inFlight ? 'saving' : DB._loadFailed || DB._saveError ? 'error' : 'saved';
  }
  const backup = document.getElementById('backup-save-status');
  const time = DailyBackupManager._lastSuccess?.time || DailyBackupManager.readMarker('flowtask_last_daily_backup_time');
  const date = time ? new Date(time) : null;
  const last = date && Number.isFinite(date.getTime()) ? date.toLocaleString('zh-CN', { hour12: false }) : '尚无成功记录';
  const error = DailyBackupManager._locationError || DailyBackupManager._writeError;
  if (backup) {
    backup.textContent = `备份最近成功：${last}` + (DailyBackupManager._activeBackup ? ' · 备份中…' : error ? ` · ${error}` : '');
    if (backup.dataset) backup.dataset.state = DailyBackupManager._activeBackup ? 'saving' : error ? 'error' : 'saved';
  }
  const retry = document.getElementById('btn-retry-backup');
  if (retry) { retry.hidden = !error; retry.disabled = DailyBackupManager._activeBackup || !!DB._inFlight; }
}

function updateStorageNotice() {
  updateSaveStatus();
  let notice = document.getElementById('data-storage-notice');
  if (!notice) {
    notice = document.createElement('div');
    notice.id = 'data-storage-notice';
    notice.setAttribute('role', 'status');
    notice.style.cssText = 'padding:10px 16px;background:var(--bg-elevated);color:var(--warning);font-size:13px;border-bottom:1px solid var(--border);';
    document.getElementById('main')?.prepend(notice);
  }
  const message = DB._saveError || (DB._inFlight ? '正在提交到本机事务库，请稍候…' : DB._loadFailed ? '数据读取失败，原始数据仍保留。请用导出按钮保存原文，勿清理浏览器数据。' : DB._legacyChanged ? '检测到旧版页面修改了旧库。新版主库未被覆盖；请从恢复备份下载旧库核对，关闭旧版页面。' : '');
  if (typeof document.createElement !== 'function') {
    notice.textContent = message;
    notice.style.display = message ? 'block' : 'none';
    return;
  }
  notice.textContent = '';
  if (message) {
    const text = document.createElement('span');
    text.textContent = message;
    notice.appendChild(text);
    if (DB._loadFailed && DB._recovery) {
      const button = document.createElement('button');
      button.className = 'btn-secondary';
      button.textContent = '恢复此备份';
      button.style.cssText = 'margin-left:12px;padding:4px 12px;white-space:nowrap;';
      button.addEventListener('click', recoverFromServerBackup);
      notice.appendChild(button);
    }
  }
  notice.style.display = message ? 'flex' : 'none';
  notice.style.alignItems = 'center';
  notice.style.flexWrap = 'wrap';
  notice.style.gap = '8px';
}

async function recoverFromServerBackup() {
  const snapshot = DB._recovery;
  if (!snapshot) return;
  const when = snapshot.savedAt ? new Date(snapshot.savedAt).toLocaleString('zh-CN', { hour12: false, timeZone: 'Asia/Shanghai' }) : '最近一次';
  if (!confirm(`将从 ${when} 的自动备份恢复 ${snapshot.data.tasks.length} 个任务。备份之后删除的任务会重新出现，请核对后再继续。`)) return;
  try {
    await DB.replace(snapshot.data, DB._lastRaw);
    DB._recovery = null;
    DB._primaryMissing = false;
    updateStorageNotice();
    renderProjects();
    renderTasks();
    showToast('已从本机自动备份恢复', 'success');
  } catch (error) {
    showToast(`恢复失败：${error.message}`, 'warning');
  }
}

function hasOpenDataEditor() {
  return ['detail-overlay', 'quick-setup-overlay', 'project-modal', 'reminder-modal', 'deadline-modal', 'membership-modal', 'membership-import-overlay', 'settings-overlay', 'execution-plan-overlay', 'daily-review-overlay'].some(id => {
    const el = document.getElementById(id);
    return el && el.style.display !== 'none';
  });
}

let loadedOnDay = getTodayStr();
async function syncPageData() {
  // 编辑过程中保留表单基线，关闭后再刷新数据和跨天状态。
  if (hasOpenDataEditor()) return;
  try {
    const changed = await DB.refresh();
    const today = getTodayStr();
    const dayChanged = today !== loadedOnDay;
    if (changed || dayChanged) {
      loadedOnDay = today;
      renderProjects(); renderTasks();
      const checkin = document.getElementById('daily-checkin-overlay');
      if (checkin && checkin.style.display !== 'none') renderDailyCheckinModal();
      if (dayChanged) showToast('🌅 新的一天开始了，清单已刷新', 'info');
    }
  } catch (err) {
    DB._saveError = '其他页面的数据暂时无法读取，请先导出当前备份';
  }
  updateStorageNotice();
  notifyMembershipReminders();
}

function importData(file) {
  const reader = new FileReader();
  reader.onload = async e => {
    try {
      const expectedRaw = DB._lastRaw;
      const data = DB.validateData(JSON.parse(e.target.result));
      const nextData = {
        ...DB._data,
        tasks: data.tasks.map(t => DB._migrateTask(t, data.meta?.version || 1)),
        deletedTasks: data.deletedTasks || [],
        recoveryRecords: data.recoveryRecords || [],
        projects: data.projects || [],
        reminders: data.reminders === undefined ? DB.reminders : data.reminders.map(r => DB._migrateReminder(r)),
        deadlines: data.deadlines === undefined ? DB.deadlines : data.deadlines.map(d => DB._migrateDeadline(d)),
        memberships: data.memberships === undefined ? DB.memberships.map(m => DB._migrateMembership(m)) : data.memberships.map(m => DB._migrateMembership(m)),
        membershipCategories: data.membershipCategories === undefined ? DB.membershipCategories.map(c => DB._migrateMembershipCategory(c)) : data.membershipCategories.map(c => DB._migrateMembershipCategory(c)),
        settings: { ...DB.settings, ...(data.settings || {}) }
      };
      const taskCount = data.tasks.length;
      const ddlCount = Array.isArray(data.deadlines) ? data.deadlines.length : 0;
      const memCount = Array.isArray(data.memberships) ? data.memberships.length : DB.memberships.length;
      if (confirm(`导入预览：${taskCount} 个任务（已完成 ${data.tasks.filter(t => t.status === 'completed').length} 个）、${(data.projects || []).length} 个项目、${ddlCount} 个 DDL、${memCount} 个会员条目、${(data.deletedTasks || []).length} 条回收记录。将替换当前清单，保存前会保留当前备份。确认导入？`)) {
        // Persist first: quota errors must not partially replace live data.
        try {
          await DB.replace(nextData, expectedRaw);
        }
        catch (err) { showToast('导入失败：无法保存，现有数据未更改', 'warning'); return; }
        updateStorageNotice();
        closeDetail();
        closeSettings();
        await ThemeManager.setTheme(DB.settings.theme || 'dark', false, false);
        renderProjects(); renderTasks();
        showToast(`✓ 已导入数据`, 'success');
      }
    } catch(err) { showToast('导入失败：文件格式不正确', 'warning'); }
  };
  reader.onerror = () => showToast('导入失败：文件读取失败', 'warning');
  reader.readAsText(file);
}

// ============================================================
// STORAGE PERSISTENCE
// ============================================================
async function requestPersistence() {
  let message = '持久化许可：当前环境不支持查询';
  let persisted = false;
  if (typeof navigator !== 'undefined' && navigator.storage?.persist) {
    try {
      persisted = await navigator.storage.persist();
      message = persisted ? '持久化许可：已授予（仍建议备份）' : '持久化许可：未授予，浏览器可能清理数据';
    } catch { message = '持久化许可：查询受限（不代表主库保存失败）'; }
  }
  const dot = document.getElementById('storage-dot');
  if (dot) dot.className = persisted ? 'storage-dot' : 'storage-dot warning';
  for (const id of ['storage-label', 'persistence-status']) {
    const label = document.getElementById(id);
    if (label) label.textContent = message;
  }
}

// ============================================================
// INPUT BAR
// ============================================================
function updateInputPreview(text) {
  const tokens = ['reminders', 'memberships'].includes(State.currentView) ? [] : NLParser.getPreviewTokens(text).filter(t => State.currentView !== 'deadlines' || t.type === 'date');
  const preview = document.getElementById('input-preview');
  preview.innerHTML = '';

  if (tokens.length === 0 || !text.trim()) { preview.style.display = 'none'; return; }
  preview.style.display = 'flex';

  const colorMap = {
    priority: (t) => ({ bg: `${t.color}22`, color: t.color, border: `${t.color}44` }),
    date:     () => ({ bg: 'rgba(245,158,11,0.1)', color: 'var(--warning)', border: 'rgba(245,158,11,0.3)' }),
    project:  (t) => ({ bg: `${t.color}22`, color: t.color, border: `${t.color}44` }),
    quick:    () => ({ bg: 'rgba(245,158,11,0.1)', color: 'var(--warning)', border: 'rgba(245,158,11,0.2)' }),
    matrix:   (t) => {
      const c = { Q1: '#ef4444', Q2: '#22c55e', Q3: '#f59e0b', Q4: '#555568' }[t.label] || 'var(--accent)';
      return { bg: `${c}22`, color: c, border: `${c}44` };
    },
    tag:      () => ({ bg: 'var(--bg-elevated)', color: 'var(--text-secondary)', border: 'var(--border)' })
  };

  tokens.forEach(tok => {
    const span = document.createElement('button');
    span.type = 'button';
    span.title = '点击确认或修改解析结果';
    span.addEventListener('click', async () => submitCreation({ settings: true }));
    span.className = 'input-tag-badge';
    const style = (colorMap[tok.type] || colorMap.tag)(tok);
    span.style.background = style.bg; span.style.color = style.color; span.style.border = `1px solid ${style.border}`;
    span.textContent = tok.label;
    preview.appendChild(span);
  });
}

// ============================================================
// SIDEBAR TOGGLE
// ============================================================
function toggleSidebar(forceState) {
  const sidebar = document.getElementById('sidebar');
  if (!sidebar) return;
  const isMobile = window.innerWidth <= 680;
  const wasOpen = sidebar.classList.contains('mobile-open');
  if (isMobile) {
    const willOpen = typeof forceState === 'boolean' ? forceState : !sidebar.classList.contains('mobile-open');
    sidebar.classList.toggle('mobile-open', willOpen);
    const backdrop = document.getElementById('sidebar-backdrop');
    if (backdrop) {
      backdrop.style.display = willOpen ? 'block' : 'none';
      backdrop.style.opacity = willOpen ? '1' : '0';
      backdrop.style.pointerEvents = willOpen ? 'auto' : 'none';
    }
  } else {
    const willCollapse = typeof forceState === 'boolean' ? !forceState : !sidebar.classList.contains('collapsed');
    sidebar.classList.toggle('collapsed', willCollapse);
    try {
      localStorage.setItem('flowtask_sidebar_collapsed', willCollapse ? 'true' : 'false');
    } catch (e) {}
  }
  syncSidebarAccess();
  if (isMobile && wasOpen !== sidebar.classList.contains('mobile-open')) document.getElementById(sidebar.classList.contains('mobile-open') ? 'btn-open-cmd' : 'btn-mobile-more')?.focus();
}

function syncSidebarAccess() {
  const sidebar = document.getElementById('sidebar');
  const mobile = window.innerWidth <= 680;
  const visible = mobile ? sidebar.classList.contains('mobile-open') : !sidebar.classList.contains('collapsed');
  sidebar.inert = !visible;
  sidebar.setAttribute('aria-hidden', String(!visible));
  document.getElementById('main').inert = mobile && visible;
  document.getElementById('btn-mobile-more').setAttribute('aria-expanded', String(mobile && visible));
}

// ============================================================
// KEYBOARD SHORTCUTS
// ============================================================
function setupKeyboard() {
  document.addEventListener('keydown', async e => {
    if (document.getElementById('membership-reminder-overlay')?.style.display === 'flex') {
      if (e.key === 'Escape') { e.preventDefault(); closeMembershipReminderPopup(); }
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
      e.preventDefault();
      const overlay = document.getElementById('cmd-overlay');
      overlay.style.display === 'none' ? openCommandPalette() : closeCommandPalette();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === 'D' || e.key === 'd')) {
      e.preventDefault();
      ThemeManager.toggleTheme();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key === '\\') {
      e.preventDefault();
      toggleSidebar();
      return;
    }
    if (e.key === 'Escape') {
      if (document.getElementById('execution-plan-overlay')?.style.display === 'flex') { closeExecutionPlan(); return; }
      if (document.getElementById('settings-overlay').style.display !== 'none') { closeSettings(); return; }
      if (document.getElementById('deadline-modal').style.display !== 'none') { closeDeadlineModal(); return; }
      if (document.getElementById('daily-review-overlay').style.display !== 'none') { closeDailyReviewModal(); return; }
      if (document.getElementById('daily-checkin-overlay').style.display !== 'none') { closeDailyCheckinModal(); return; }
      if (document.getElementById('reminder-modal').style.display !== 'none') { closeReminderModal(); return; }
      if (document.getElementById('quick-setup-overlay').style.display !== 'none') { closeQuickSetup(); return; }
      if (document.getElementById('defer-diag-overlay').style.display !== 'none') { closeDeferDiag(); return; }
      if (document.getElementById('cmd-overlay').style.display !== 'none') { closeCommandPalette(); return; }
      if (document.getElementById('detail-overlay').style.display !== 'none') { closeDetail(); return; }
      if (document.getElementById('project-modal').style.display !== 'none') { closeProjectModal(); return; }
      if (document.getElementById('sidebar').classList.contains('mobile-open')) { toggleSidebar(false); return; }
      return;
    }
    if (document.getElementById('cmd-overlay').style.display !== 'none') {
      if (e.key === 'ArrowDown') { e.preventDefault(); navigateCmd(1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); navigateCmd(-1); }
      else if (e.key === 'Enter') { e.preventDefault(); executeCmd(); }
      return;
    }
    if (e.key === 'n' && !isInputFocused()) {
      e.preventDefault();
      if (!hasOpenDataEditor()) focusCreation();
    }
  });
}

function setupDialogFocus() {
  const overlays = Array.from(document.querySelectorAll('.cmd-overlay'));
  let current = null;
  let returnTo = null;
  const observer = new MutationObserver(() => {
    const open = overlays.filter(el => el.style.display !== 'none');
    const next = open[open.length - 1] || null;
    if (next === current) return;
    if (next && !current) returnTo = document.activeElement;
    current = next;
    document.getElementById('app').inert = !!current;
    if (!current) {
      const target = returnTo?.isConnected && returnTo.offsetParent !== null && !returnTo.closest('[inert]') ? returnTo : document.getElementById('quick-input');
      target?.focus();
    }
  });
  overlays.forEach(el => observer.observe(el, { attributes: true, attributeFilter: ['style'] }));
  document.addEventListener('keydown', async event => {
    const layer = current || (window.innerWidth <= 680 ? document.querySelector('.sidebar.mobile-open') : null);
    if (event.key !== 'Tab' || !layer) return;
    const focusable = Array.from(layer.querySelectorAll('button, input, select, textarea, summary, [tabindex="0"]'))
      .filter(el => !el.disabled && el.offsetParent !== null);
    const first = focusable[0], last = focusable[focusable.length - 1];
    if (!first) return;
    if (!layer.contains(document.activeElement) || (!event.shiftKey && document.activeElement === last)) {
      event.preventDefault(); first.focus();
    } else if (event.shiftKey && document.activeElement === first) {
      event.preventDefault(); last.focus();
    }
  });
}

function isInputFocused() {
  const el = document.activeElement;
  return el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.contentEditable === 'true');
}

// ============================================================
// INIT
// ============================================================
async function init() {
  document.getElementById('app').inert = true;
  await DB.loadPrimary();
  document.getElementById('app').inert = false;
  updateStorageNotice();
  if (DB._primaryMissing) DB.findRecoverySnapshot();
  for (const type of ['click', 'keydown', 'beforeinput']) document.addEventListener(type, event => {
    if (DB._inFlight) { event.preventDefault(); event.stopImmediatePropagation(); }
  }, true);
  window.addEventListener('unhandledrejection', event => {
    if (event.reason?.name === 'FlowTaskSaveError') { event.preventDefault(); updateStorageNotice(); }
  });
  window.addEventListener('error', async event => {
    if (event.error?.name === 'FlowTaskSaveError') {
      event.preventDefault();
      renderProjects(); renderTasks();
      updateStorageNotice();
    }
  });
  window.addEventListener('beforeunload', async event => {
    if (DB._inFlight || DB._pendingFailed || hasOpenDataEditor() || document.getElementById('quick-input')?.value.trim() || Object.values(Creation.drafts).some(t => t.trim()) || Object.keys(Creation.forms).length) { event.preventDefault(); event.returnValue = ''; }
  });
  window.addEventListener('storage', async event => { if (['flowtask_v2', 'flowtask_v3_signal', null].includes(event.key)) await syncPageData(); });
  window.addEventListener('focus', syncPageData);
  document.addEventListener('visibilitychange', async () => { if (!document.hidden) syncPageData(); });
  ThemeManager.init();
  Confetti.init();
  Tooltip.init();
  requestPersistence();
  setupKeyboard();
  setupDialogFocus();
  NoteImages.init();
  for (const [id, label] of Object.entries({ 'btn-backup-now': '立即备份', 'btn-export': '导出 JSON', 'btn-import': '导入 JSON' })) {
    const text = document.createElement('span');
    text.textContent = label;
    document.getElementById(id).appendChild(text);
  }
  for (const [id, label] of Object.entries({ 'btn-close-deadline-modal': '关闭截止目标表单', 'btn-close-quick-setup': '关闭任务设置', 'btn-close-detail': '关闭任务详情' })) {
    document.getElementById(id).setAttribute('aria-label', label);
  }
  document.querySelectorAll('.color-btn').forEach(button => button.setAttribute('aria-label', `颜色 ${button.dataset.color}`));
  document.querySelectorAll('label').forEach(label => {
    if (label.htmlFor) return;
    const input = label.parentElement.querySelector('input, select, textarea');
    if (input?.id) label.htmlFor = input.id;
  });
  const recoveryButton = document.createElement('button');
  recoveryButton.className = 'icon-btn';
  recoveryButton.textContent = '恢复备份';
  recoveryButton.title = '本地恢复备份';
  recoveryButton.setAttribute('aria-label', '本地恢复备份');
  recoveryButton.addEventListener('click', openRecoveryBackups);
  document.getElementById('btn-export')?.after(recoveryButton);
  document.getElementById('btn-home-routines').addEventListener('click', async () => {
    if (DB.getUnfinishedTodayReminders().length) switchView('reminders');
    else openDailyReviewModal();
  });
  document.getElementById('btn-empty-create')?.addEventListener('click', focusCreation);
  document.getElementById('btn-dismiss-home-prompts').addEventListener('click', dismissHomePrompts);
  document.querySelectorAll('button[title]').forEach(button => {
    if (!button.hasAttribute('aria-label')) button.setAttribute('aria-label', button.title);
  });

  // Restore sidebar collapsed state
  try {
    const isCollapsed = localStorage.getItem('flowtask_sidebar_collapsed') === 'true';
    if (isCollapsed && window.innerWidth > 680) {
      document.getElementById('sidebar')?.classList.add('collapsed');
    }
  } catch (e) {}

  syncSidebarAccess();
  renderProjects();
  renderTasks();

  // 定时检查和恢复焦点共用跨天刷新，确保每天的周期提醒重新出现。
  setInterval(async () => {
    if (document.hidden) return;
    await syncPageData();
    if (State.currentView === 'deadlines' && !hasOpenDataEditor()) renderDeadlinesView();
  }, 30 * 1000);

  // Nav items
  document.querySelectorAll('[data-view]').forEach(btn => {
    btn.addEventListener('click', async () => switchView(btn.dataset.view));
  });

  // Sidebar toggle buttons & backdrop
  document.getElementById('btn-toggle-sidebar')?.addEventListener('click', async () => toggleSidebar());
  document.getElementById('btn-expand-sidebar')?.addEventListener('click', async () => toggleSidebar());
  document.getElementById('sidebar-backdrop')?.addEventListener('click', async () => toggleSidebar(false));
  document.getElementById('btn-mobile-more').addEventListener('click', async () => {
    document.getElementById('sidebar-more').open = true;
    toggleSidebar(true);
  });
  document.getElementById('btn-open-settings').addEventListener('click', openSettings);
  document.getElementById('btn-close-settings').addEventListener('click', closeSettings);
  document.getElementById('settings-backdrop').addEventListener('click', closeSettings);
  document.getElementById('btn-save-settings').addEventListener('click', confirmSettings);
  document.getElementById('btn-create-checkpoint').addEventListener('click', createCheckpoint);
  document.getElementById('btn-list-checkpoints').addEventListener('click', async () => runCheckpointAction(renderCheckpoints));
  document.getElementById('btn-preview-date-resolution').addEventListener('click', previewDateResolution);
  document.getElementById('btn-apply-date-resolution').addEventListener('click', applyDateResolution);
  const invalidateDatePreview = () => { dateResolutionPreview = null; document.getElementById('btn-apply-date-resolution').disabled = true; document.getElementById('date-resolution-preview').textContent = '选择已变化，请重新预览。'; };
  document.getElementById('date-resolution-list').addEventListener('change', invalidateDatePreview);
  document.getElementById('date-resolution-choice').addEventListener('change', invalidateDatePreview);
  document.getElementById('btn-settings-routines').addEventListener('click', async () => { closeSettings(); switchView('reminders'); });
  document.getElementById('btn-plan-prev').addEventListener('click', async () => { State.planOffset -= 7; State.planDate = null; renderTasks(); });
  document.getElementById('btn-plan-next').addEventListener('click', async () => { State.planOffset += 7; State.planDate = null; renderTasks(); });
  document.getElementById('btn-plan-reset').addEventListener('click', async () => { State.planOffset = 0; State.planDate = getTodayStr(); renderTasks(); });
  document.getElementById('btn-plan-all').addEventListener('click', async () => { State.planDate = null; renderTasks(); });
  const updateViewport = () => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    document.documentElement.style.setProperty('--app-height', `${viewport.height}px`);
    document.body.classList.toggle('keyboard-open', window.innerWidth <= 680 && viewport.height < window.innerHeight - 120 && isInputFocused());
  };
  window.visualViewport?.addEventListener('resize', updateViewport);
  document.addEventListener('focusin', updateViewport);
  document.addEventListener('focusout', updateViewport);
  updateViewport();

  window.addEventListener('resize', async () => {
    if (window.innerWidth > 680) {
      const sidebar = document.getElementById('sidebar');
      if (sidebar) sidebar.classList.remove('mobile-open');
      const backdrop = document.getElementById('sidebar-backdrop');
      if (backdrop) {
        backdrop.style.display = 'none';
        backdrop.style.opacity = '0';
        backdrop.style.pointerEvents = 'none';
      }
    }
    syncSidebarAccess();
  });

  // Command palette
  document.getElementById('btn-open-cmd').addEventListener('click', openCommandPalette);
  document.getElementById('cmd-input').addEventListener('input', async e => renderCmdResults(e.target.value));
  document.getElementById('cmd-backdrop').addEventListener('click', closeCommandPalette);

  // Detail panel
  document.getElementById('detail-backdrop').addEventListener('click', closeDetail);
  document.getElementById('btn-close-detail').addEventListener('click', closeDetail);
  document.getElementById('btn-save-detail').addEventListener('click', saveDetail);
  document.getElementById('btn-delete-task').addEventListener('click', async () => { if (currentDetailId) { await deleteTask(currentDetailId); closeDetail(); } });
  document.getElementById('btn-decompose-task').addEventListener('click', async () => { if (currentDetailId) decomposeTask(currentDetailId); });

  // Progressive Disclosure toggle
  document.getElementById('btn-toggle-advanced').addEventListener('click', toggleAdvanced);

  // Priority buttons (detail modal)
  document.querySelectorAll('#detail-overlay .prio-btn').forEach(btn => {
    btn.addEventListener('click', async () => { document.querySelectorAll('#detail-overlay .prio-btn').forEach(b => b.classList.remove('active')); btn.classList.add('active'); });
  });

  // Matrix buttons (detail modal)
  document.querySelectorAll('#detail-overlay .matrix-btn').forEach(btn => {
    btn.addEventListener('click', async () => { document.querySelectorAll('#detail-overlay .matrix-btn').forEach(b => b.classList.remove('active')); btn.classList.add('active'); });
  });

  // Time selector
  document.querySelectorAll('.time-btn').forEach(btn => {
    btn.addEventListener('click', async () => {
      document.querySelectorAll('.time-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      document.getElementById('detail-minutes').value = btn.dataset.mins;
    });
  });
  document.getElementById('detail-minutes').addEventListener('input', async () => {
    document.querySelectorAll('.time-btn').forEach(b => b.classList.remove('active'));
  });

  // Subtask controls
  document.getElementById('btn-add-subtask').addEventListener('click', async () => {
    const row = document.getElementById('subtask-input-row');
    row.style.display = row.style.display === 'none' ? 'flex' : 'none';
    if (row.style.display === 'flex') document.getElementById('subtask-input').focus();
  });
  document.getElementById('btn-confirm-subtask').addEventListener('click', async () => {
    const input = document.getElementById('subtask-input');
    const text = input.value.trim();
    if (text && currentDetailId) {
      await DB.write('addSubtask', currentDetailId, text);
      renderSubtasks(currentDetailId);
      renderTasks();
      input.value = '';
      if (!advancedOpen) toggleAdvanced();
    }
  });
  document.getElementById('subtask-input').addEventListener('keydown', async e => {
    if (e.key === 'Enter') document.getElementById('btn-confirm-subtask').click();
    if (e.key === 'Escape') { document.getElementById('subtask-input-row').style.display = 'none'; }
  });

  // Detail Ctrl+Enter save
  document.getElementById('detail-overlay').addEventListener('keydown', async e => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); saveDetail(); }
  });

  // Defer diagnosis backdrop
  document.getElementById('defer-diag-backdrop').addEventListener('click', closeDeferDiag);

  // Quick Setup Panel
  document.getElementById('quick-setup-backdrop').addEventListener('click', closeQuickSetup);
  document.getElementById('btn-close-quick-setup').addEventListener('click', closeQuickSetup);
  document.getElementById('btn-cancel-quick-setup').addEventListener('click', closeQuickSetup);
  document.getElementById('btn-confirm-quick-setup').addEventListener('click', confirmQuickSetup);
  // Priority buttons in quick setup
  document.querySelectorAll('.qs-prio-btn').forEach(btn => {
    btn.addEventListener('click', async () => {
      document.querySelectorAll('.qs-prio-btn').forEach(b => { b.classList.remove('active'); b.setAttribute('aria-pressed', 'false'); });
      btn.classList.add('active');
      btn.setAttribute('aria-pressed', 'true');
    });
  });
  // Matrix buttons in quick setup
  document.querySelectorAll('.qs-matrix-btn').forEach(btn => {
    btn.addEventListener('click', async () => {
      document.querySelectorAll('.qs-matrix-btn').forEach(b => { b.classList.remove('active'); b.setAttribute('aria-pressed', 'false'); });
      btn.classList.add('active');
      btn.setAttribute('aria-pressed', 'true');
    });
  });
  // Enter/Esc in quick setup overlay
  document.getElementById('quick-setup-overlay').addEventListener('keydown', async e => {
    if (e.key === 'Escape') { e.preventDefault(); closeQuickSetup(); }
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) {
      const tag = document.activeElement?.tagName;
      if (['SELECT', 'BUTTON', 'SUMMARY'].includes(tag)) return;
      e.preventDefault();
      confirmQuickSetup();
    }
  });

  // Matrix quadrants drag & drop
  document.querySelectorAll('.matrix-quadrant').forEach(quadEl => {
    quadEl.addEventListener('dragover', async e => {
      e.preventDefault();
      quadEl.classList.add('drag-over');
    });
    quadEl.addEventListener('dragleave', async e => {
      if (!quadEl.contains(e.relatedTarget)) quadEl.classList.remove('drag-over');
    });
    quadEl.addEventListener('drop', async e => {
      e.preventDefault();
      quadEl.classList.remove('drag-over');
      const taskId = State.dragSrcId;
      if (!taskId) return;
      const targetQ = parseInt(quadEl.dataset.q);
      if (![1, 2, 3, 4].includes(targetQ)) return;

      const urgent = (targetQ === 1 || targetQ === 3) ? 1 : 0;
      const important = (targetQ === 1 || targetQ === 2) ? 1 : 0;

      await DB.write('updateTask', taskId, { urgent, important, quadrantAssigned: true });
      renderMatrixView();
      renderTasks();
      updateBadges();
      showToast(`✓ 已移入 ${getQuadrantLabel(targetQ)}`, 'success');
    });
  });

  // Daily Check-in modal controls
  document.getElementById('btn-open-daily-checkin')?.addEventListener('click', openDailyCheckinModal);
  document.getElementById('btn-close-daily-checkin')?.addEventListener('click', closeDailyCheckinModal);
  document.getElementById('btn-dismiss-daily-checkin')?.addEventListener('click', closeDailyCheckinModal);
  document.getElementById('btn-finish-daily-checkin')?.addEventListener('click', closeDailyCheckinModal);
  document.getElementById('daily-checkin-backdrop')?.addEventListener('click', closeDailyCheckinModal);
  document.getElementById('daily-checkin-overlay')?.addEventListener('keydown', async e => {
    if (e.key === 'Escape') { e.preventDefault(); closeDailyCheckinModal(); }
    if (e.key === 'Enter') { e.preventDefault(); closeDailyCheckinModal(); }
  });

  // Reminder rules modal controls
  document.getElementById('btn-add-reminder')?.addEventListener('click', async () => openReminderModal(null));
  document.getElementById('reminder-backdrop')?.addEventListener('click', closeReminderModal);
  document.getElementById('btn-cancel-reminder')?.addEventListener('click', closeReminderModal);
  document.getElementById('btn-confirm-reminder')?.addEventListener('click', confirmReminderModal);
  document.getElementById('reminder-title-input')?.addEventListener('keydown', async e => {
    if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) confirmReminderModal();
    if (e.key === 'Escape') closeReminderModal();
  });
  document.querySelectorAll('input[name="reminder-type"]').forEach(r => {
    r.addEventListener('change', async () => {
      const isRange = document.getElementById('radio-range').checked;
      const rangeInputs = document.getElementById('reminder-range-inputs');
      if (rangeInputs) rangeInputs.style.display = isRange ? 'flex' : 'none';
    });
  });

  // Quick input
  const quickInput = document.getElementById('quick-input');
  quickInput.addEventListener('input', async () => {
    Creation.drafts[creationKey()] = quickInput.value;
    delete Creation.forms[creationKey()];
    updateInputPreview(quickInput.value);
  });
  quickInput.addEventListener('keydown', async e => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) {
      e.preventDefault();
      submitCreation();
    }
  });
  document.getElementById('btn-quick-add').addEventListener('click', async () => submitCreation());
  document.getElementById('btn-create-options').addEventListener('click', async () => submitCreation({ settings: true }));

  // Projects
  document.getElementById('btn-add-project').addEventListener('click', openProjectModal);
  document.getElementById('project-backdrop').addEventListener('click', closeProjectModal);
  document.getElementById('btn-cancel-project').addEventListener('click', closeProjectModal);
  document.getElementById('btn-confirm-project').addEventListener('click', confirmProject);
  document.getElementById('project-name-input').addEventListener('keydown', async e => {
    if (e.key === 'Enter') confirmProject();
    if (e.key === 'Escape') closeProjectModal();
  });
  document.querySelectorAll('.color-btn').forEach(btn => {
    btn.addEventListener('click', async () => {
      selectedProjectColor = btn.dataset.color;
      document.querySelectorAll('.color-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
    });
  });

  // Export / Import / Daily Backup
  document.getElementById('btn-export').addEventListener('click', exportData);
  document.getElementById('btn-import').addEventListener('click', async () => document.getElementById('import-file-input').click());
  document.getElementById('import-file-input').addEventListener('change', async e => { if (e.target.files[0]) importData(e.target.files[0]); e.target.value = ''; });
  document.getElementById('btn-retry-backup')?.addEventListener('click', async () => {
    await DailyBackupManager.performBackup({ quiet: false, reason: 'manual' });
  });
  document.getElementById('btn-backup-now')?.addEventListener('click', async () => {
    DailyBackupManager.performBackup({ quiet: false, reason: 'manual', interactive: true });
  });

  // Toggle completed inline
  document.getElementById('btn-toggle-completed-inline').addEventListener('click', async () => {
    State.showCompleted = !State.showCompleted;
    const btn = document.getElementById('btn-toggle-completed-inline');
    btn.dataset.hidden = State.showCompleted ? 'false' : 'true';
    btn.title = State.showCompleted ? '隐藏已完成任务' : '显示已完成任务';
    renderTasks();
  });

  // Daily Review modal controls
  document.getElementById('btn-open-daily-review')?.addEventListener('click', openDailyReviewModal);
  document.getElementById('btn-close-daily-review')?.addEventListener('click', closeDailyReviewModal);
  document.getElementById('btn-finish-daily-review')?.addEventListener('click', finishDailyReview);
  document.getElementById('daily-review-backdrop')?.addEventListener('click', closeDailyReviewModal);

  // Batch actions in Daily Review
  document.getElementById('btn-batch-postpone-today')?.addEventListener('click', async () => {
    const count = await DB.write('postponeAllOverdueToToday');
    if (count > 0) Confetti.trigger();
    showToast(`✓ 已将 ${count} 个任务顺延至今天`, 'success');
    renderDailyReviewModal();
    updateBadges();
    renderTasks();
    renderProjects();
  });

  document.getElementById('btn-batch-freeze-someday')?.addEventListener('click', async () => {
    const count = await DB.write('freezeAllOverdue');
    if (count > 0) Confetti.trigger();
    showToast(`❄️ 已将 ${count} 个任务移入「以后再做」`, 'info');
    renderDailyReviewModal();
    updateBadges();
    renderTasks();
    renderProjects();
  });

  // Auto freeze setting selector
  document.getElementById('auto-freeze-select')?.addEventListener('change', async e => {
    const days = parseInt(e.target.value);
    await DB.write(draft => { draft.settings.autoFreezeDays = days; });
    showToast('✓ 整理建议阈值已更新，不会自动移动任务', 'success');
  });

  // Deadline & Competition Modal Controls
  document.getElementById('btn-add-deadline')?.addEventListener('click', async () => openDeadlineModal(null));
  document.getElementById('btn-close-deadline-modal')?.addEventListener('click', closeDeadlineModal);
  document.getElementById('btn-cancel-deadline')?.addEventListener('click', closeDeadlineModal);
  document.getElementById('deadline-backdrop')?.addEventListener('click', closeDeadlineModal);
  document.getElementById('btn-save-deadline')?.addEventListener('click', confirmDeadlineModal);
  document.getElementById('btn-delete-deadline')?.addEventListener('click', async () => {
    if (editingDeadlineId && await confirmDeleteGoal(editingDeadlineId)) {
      closeDeadlineModal();
    }
  });

  // Deadline colors in modal
  document.querySelectorAll('#deadline-colors .color-btn').forEach(btn => {
    btn.addEventListener('click', async () => {
      selectedDeadlineColor = btn.dataset.color;
      document.querySelectorAll('#deadline-colors .color-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
    });
  });

  // Priority in deadline modal
  document.querySelectorAll('.ddl-prio-btn').forEach(btn => {
    btn.addEventListener('click', async () => {
      document.querySelectorAll('.ddl-prio-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
    });
  });

  // Milestones add in modal
  document.getElementById('btn-add-milestone-row')?.addEventListener('click', async () => {
    const row = document.getElementById('milestone-input-row');
    if (!row) return;
    row.style.display = row.style.display === 'none' ? 'flex' : 'none';
    if (row.style.display === 'flex') {
      const input = document.getElementById('milestone-input-text');
      if (input) input.focus();
    }
  });

  document.getElementById('btn-confirm-milestone-row')?.addEventListener('click', async () => {
    const mInput = document.getElementById('milestone-input-text');
    const dInput = document.getElementById('milestone-input-date');
    const txt = mInput?.value.trim();
    if (txt) {
      currentModalMilestones.push({
        id: 'm_' + Date.now() + Math.random().toString(36).slice(2, 5),
        text: txt,
        date: dInput?.value || null,
        done: false
      });
      renderModalMilestones();
      if (mInput) mInput.value = '';
      if (dInput) dInput.value = '';
    }
  });

  document.getElementById('milestone-input-text')?.addEventListener('keydown', async e => {
    if (e.key === 'Enter') {
      e.preventDefault();
      document.getElementById('btn-confirm-milestone-row')?.click();
    }
    if (e.key === 'Escape') {
      const row = document.getElementById('milestone-input-row');
      if (row) row.style.display = 'none';
    }
  });

  // Deadline view filter tabs
  document.querySelectorAll('#deadlines-filter-tabs .ddl-filter-btn').forEach(btn => {
    btn.addEventListener('click', async () => {
      document.querySelectorAll('#deadlines-filter-tabs .ddl-filter-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      deadlineFilterCat = btn.dataset.cat;
      renderDeadlinesView();
    });
  });

  // Deadline view sort select
  document.getElementById('deadlines-sort-select')?.addEventListener('change', async e => {
    deadlineSortBy = e.target.value;
    renderDeadlinesView();
  });

  // Deadline modal keyboard shortcuts
  document.getElementById('deadline-modal')?.addEventListener('keydown', async e => {
    if (e.key === 'Escape') {
      e.preventDefault();
      closeDeadlineModal();
    }
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      confirmDeadlineModal();
    }
  });

  bindMembershipUI();

  // First use starts with an empty real list; example fixtures are never inserted.

  // 会员到期提醒：每天首次打开弹窗，跨天和恢复可见时通过同步重新检查。
  notifyMembershipReminders();

  // Check daily reminders and trigger popup if unfinished
  checkDailyRemindersPopup();

  // Check daily review and auto-freeze
  checkDailyReviewPrompt();

  // Initialize daily backup manager
  if (typeof DailyBackupManager !== 'undefined' && DailyBackupManager.init) {
    DailyBackupManager.init();
  }

  // Do not summon a phone keyboard on launch.
  if (window.innerWidth > 680) setTimeout(() => {
    if (!Array.from(document.querySelectorAll('.cmd-overlay')).some(el => el.style.display !== 'none')) quickInput.focus();
  }, 300);
  window.dispatchEvent(new Event('flowtask:ready'));
  if (typeof window.studyPlanner?.registerTaskHandler === 'function') {
    try { await window.studyPlanner.registerTaskHandler(createHostReviewTask); }
    catch (error) { console.error('学习计划宿主任务连接失败', error); }
  }
}

function addDemoData() {
  const workProj = DB.projects.find(p => p.name === '工作') || DB.addProject({ name: '工作', color: '#7c6af7' });
  const studyProj = DB.projects.find(p => p.name === '学习') || DB.addProject({ name: '学习', color: '#06b6d4' });
  const personalProj = DB.projects.find(p => p.name === '个人') || DB.addProject({ name: '个人', color: '#22c55e' });
  const today = getTodayStr();
  const tomorrow = getUpcomingDates(1)[0];

  DB.addTask({ title: '欢迎！试试在底部输入「明天开会 !p1 #工作」体验智能解析', priority: 0 });
  DB.addTask({ title: '完成季度绩效报告', priority: 1, projectId: workProj.id, dueDate: today, urgent: 1, important: 1, estimatedMinutes: 120, trigger: '每天上午9点', subtasks: [
    { id: 'sub1', text: '📊 收集Q3销售数据', done: true },
    { id: 'sub2', text: '📝 撰写报告框架', done: false },
    { id: 'sub3', text: '📤 发送给主管审核', done: false }
  ] });
  DB.addTask({ title: '规划下季度团队技术提升路线图', priority: 2, projectId: workProj.id, dueDate: tomorrow, urgent: 0, important: 1, estimatedMinutes: 60 });
  DB.addTask({ title: 'C语言系统编程学习1小时', priority: 2, projectId: studyProj.id, dueDate: today, urgent: 1, important: 1, estimatedMinutes: 60 });
  DB.addTask({ title: '回复客户邮件（可委派给助理）', priority: 3, projectId: workProj.id, dueDate: today, urgent: 1, important: 0, estimatedMinutes: 15, isQuick: true });
  DB.addTask({ title: '整理桌面文件夹', priority: 0, urgent: 0, important: 0 });
  DB.addTask({ title: '购买生鲜食材', priority: 0, projectId: personalProj.id, dueDate: today, isQuick: true, estimatedMinutes: 30 });
  DB.addTask({ title: '阅读《深度工作》第三章并做笔记', priority: 2, projectId: studyProj.id, urgent: 0, important: 1, estimatedMinutes: 45 });
  DB.addTask({ title: '探索新的副业方向', priority: 0, trigger: '每周日晚上' });
  DB.addTask({ title: '按 Ctrl+K 打开命令面板，试试「四象限矩阵」视图', priority: 1, urgent: 0, important: 1 });

  renderProjects(); renderTasks();
}

document.addEventListener('DOMContentLoaded', init);
