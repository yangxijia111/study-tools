'use strict';

// Loaded only by the desktop export. The standalone browser app keeps its own
// startup, storage origin and backup service.
(() => {
  if (location.protocol !== 'study:' || location.hostname !== 'planner') return;
  const views = new Set(['today', 'upcoming', 'inbox', 'deadlines', 'matrix', 'reminders', 'memberships', 'someday', 'completed']);
  const key = 'flowtask_workbench_view';
  window.addEventListener('flowtask:ready', () => {
    document.documentElement.dataset.workbench = 'planner';
    document.querySelector('.app-name').textContent = '学习计划';
    document.title = '学习计划 · FlowTask';
    const originalSwitch = switchView;
    let routing = false;
    const savedView = () => { try { return localStorage.getItem(key); } catch { return null; } };
    const remember = view => { try { localStorage.setItem(key, view); } catch { /* Primary data still uses IndexedDB. */ } };
    switchView = view => {
      originalSwitch(view);
      if (!views.has(view)) return;
      remember(view);
      if (!routing && location.hash !== `#/${view}`) history.pushState(null, '', `#/${view}`);
    };
    const applyRoute = () => {
      const requested = location.hash.slice(2);
      if (!views.has(requested)) return;
      routing = true;
      try { switchView(requested); } finally { routing = false; }
    };
    window.addEventListener('hashchange', applyRoute);
    window.addEventListener('popstate', applyRoute);
    const initial = location.hash.slice(2) || savedView() || 'today';
    history.replaceState(null, '', `#/${views.has(initial) ? initial : 'today'}`);
    applyRoute();

    const note = document.createElement('aside');
    note.className = 'workbench-note';
    note.setAttribute('aria-label', '工作台数据说明');
    const message = document.createElement('span');
    message.textContent = '学习计划保存在本机。旧清单导入和备份管理见数据设置。';
    const settings = document.createElement('button');
    settings.className = 'text-action';
    settings.textContent = '打开数据设置';
    settings.addEventListener('click', () => document.getElementById('btn-open-settings').click());
    const dismiss = document.createElement('button');
    dismiss.className = 'icon-btn';
    dismiss.textContent = '×';
    dismiss.setAttribute('aria-label', '收起工作台数据说明');
    dismiss.addEventListener('click', () => { note.hidden = true; localStorage.setItem('flowtask_workbench_hint_dismissed', '1'); });
    note.append(message, settings, dismiss);
    note.hidden = localStorage.getItem('flowtask_workbench_hint_dismissed') === '1';
    document.querySelector('.main-header').after(note);

    // The host awaits this hook before closing any module or Chromium storage.
    // Saved tasks are flushed, while unfinished editor drafts remain visible for
    // the user to save or cancel instead of silently disappearing on exit.
    window.__studyToolsFlush = async () => {
      await DB._writeQueue;
      if (DB._loadFailed || DB._pendingFailed || DB._inFlight) throw new Error('学习计划尚有保存失败的内容，请先在学习计划中处理后再退出。');
      if (hasOpenDataEditor() || document.getElementById('quick-input').value.trim() ||
        Object.values(Creation.drafts).some(text => text.trim()) || Object.keys(Creation.forms).length) {
        throw new Error('学习计划有未提交的任务或编辑面板，请先保存或取消后再退出工作台。');
      }
      const backup = await DailyBackupManager.flushLatest();
      if (!backup?.ok) throw new Error(backup?.error || '学习计划退出前备份失败，请稍后重试。');
    };
  }, { once: true });
})();
