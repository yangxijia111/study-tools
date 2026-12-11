'use strict';
// 随心记页面逻辑：全部本地交互通过 window.studyNotes（notes-preload.cjs）落盘。
// 页面本身无 Node 能力；正文通过离线 Markdown 渲染器严格清洗后显示。
(() => {
  const bridge = window.studyNotes;
  const $ = (id) => document.getElementById(id);
  const elements = {};
  for (const node of document.querySelectorAll('[id]')) elements[node.id] = node;

  const AUTOSAVE_DELAY = 1200;
  const PREVIEW_DELAY = 140;
  const CUSTOM_SUBJECT = '__custom__';

  const state = {
    notes: [],
    modules: [],
    subjects: [],
    studyContext: null,
    view: 'list', // list | trash
    selectedId: null,
    draft: null,          // { title, body, tags, subject, link }
    savedAttachments: [], // 已保存附件描述
    pending: [],          // 新增图片 { key, name, mime, dataUrl, bytes }
    removedIds: [],
    status: 'clean',      // clean | dirty | saving | saved | error
    savedAt: null,
    error: '',
    search: '',
    subjectFilter: 'all',
    bodyView: 'edit',     // edit | split | preview
    attachmentCache: new Map(),
  };
  let autosaveTimer = 0;
  let previewTimer = 0;
  let toastTimer = 0;
  let pendingCounter = 0;
  let editSession = 0; // 每次切换/新建笔记递增，防止迟到的保存结果覆盖新的编辑状态
  let editRevision = 0;
  let savePromise = null; // 同一编辑会话只允许一条保存链，后续修订在返回后继续提交。
  const attachmentReads = new Map(); // editSession -> Set<{ promise, resolve }>

  const activeNotes = () => state.notes.filter((note) => !note.deletedAt);
  const currentNote = () => state.notes.find((note) => note.id === state.selectedId) ?? null;
  const isDirty = () => ['dirty', 'saving', 'error'].includes(state.status);

  function toast(message) {
    elements.toast.textContent = message;
    elements.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { elements.toast.hidden = true; }, 5200);
  }

  function fmtTime(iso) {
    if (!iso) return '';
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return '';
    const sameYear = date.getFullYear() === new Date().getFullYear();
    return `${sameYear ? '' : `${date.getFullYear()}·`}${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')} ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
  }

  function parseTags(text) {
    return [...new Set(text.split(/[,，;；\s]+/).map((tag) => tag.replace(/^#/, '').trim()).filter(Boolean).map((tag) => tag.slice(0, 40).toLowerCase()))].slice(0, 12);
  }

  let noteRouteSequence = 0;
  let refreshPromise = null;
  function parseNoteRoute(hash = location.hash) {
    const queryAt = hash.indexOf('?');
    const path = queryAt < 0 ? hash : hash.slice(0, queryAt);
    if (path === '#/trash') return { view: 'trash' };
    if (path !== '#/') return { view: 'list' };
    const params = new URLSearchParams(queryAt < 0 ? '' : hash.slice(queryAt + 1));
    if (!params.has('note')) return { view: 'list' };
    const noteId = params.get('note');
    return /^[a-z0-9][a-z0-9_-]{3,63}$/.test(noteId ?? '')
      ? { view: 'list', noteId }
      : { view: 'list', invalidNote: true };
  }

  function noteRouteHash(view, noteId = null) {
    const currentHash = location.hash || '#/';
    const queryAt = currentHash.indexOf('?');
    const params = new URLSearchParams(queryAt >= 0 ? currentHash.slice(queryAt + 1) : '');
    params.delete('note');
    if (noteId) params.set('note', noteId);
    const query = params.toString();
    return `${view === 'trash' ? '#/trash' : '#/'}${query ? `?${query}` : ''}`;
  }

  function selectedNoteHash(noteId) {
    return noteRouteHash('list', noteId);
  }

  function syncSelectedNoteHash(noteId) {
    const hash = noteRouteHash('list', noteId);
    if (location.hash !== hash) history.replaceState(null, '', hash);
  }

  function syncListHash() {
    const hash = noteRouteHash('list');
    if (location.hash !== hash) history.replaceState(null, '', hash);
  }

  function renderBody(body) {
    window.studyNotesMarkdown.render(elements['body-preview'], body);
  }

  // —— 列表渲染 ——
  const PAGE_SIZE = 50;
  let visibleLimit = PAGE_SIZE;
  let lastListFilters = '';

  function appendHighlights(target, text, ranges) {
    let offset = 0;
    for (const [start, end] of ranges) {
      target.append(text.slice(offset, start));
      const mark = document.createElement('mark');
      mark.textContent = text.slice(start, end);
      target.append(mark);
      offset = end;
    }
    target.append(text.slice(offset));
  }

  function revealBodyMatch(area, [start, end]) {
    state.bodyView = 'edit';
    syncPreviewTabs();
    area.focus();
    area.setSelectionRange(start, end);
    if (area.scrollHeight <= area.clientHeight) return;

    // 同宽的临时文本框按实际字体和折行排版，测出命中行的位置，不改动编辑器或撤销历史。
    const measure = document.createElement('textarea');
    measure.tabIndex = -1;
    measure.setAttribute('aria-hidden', 'true');
    const style = getComputedStyle(area);
    for (const property of ['font-family', 'font-size', 'font-weight', 'font-style', 'line-height', 'letter-spacing',
      'word-spacing', 'tab-size', 'padding', 'direction', 'text-indent', 'word-break', 'overflow-wrap']) {
      measure.style.setProperty(property, style.getPropertyValue(property));
    }
    Object.assign(measure.style, {
      position: 'fixed', top: '0', left: '0', visibility: 'hidden', overflow: 'hidden',
      boxSizing: 'border-box', border: '0', width: `${area.clientWidth}px`, height: '0', minHeight: '0',
    });
    measure.value = area.value.slice(0, start) + '\u200b';
    document.body.append(measure);
    const matchTop = measure.scrollHeight - parseFloat(style.paddingBottom) - parseFloat(style.lineHeight);
    measure.remove();
    area.scrollTop = Math.max(0, matchTop - area.clientHeight / 3);
  }

  async function openSearchResult(result) {
    const { note } = result;
    const query = state.search;
    const subject = state.subjectFilter;
    const sequence = ++noteRouteSequence;
    const isCurrent = () => state.view === 'list' && sequence === noteRouteSequence
      && state.search === query && state.subjectFilter === subject;
    await selectNote(note.id, { requireSaved: Boolean(query.trim() || subject !== 'all'), isCurrent });
    if (!isCurrent() || state.selectedId !== note.id) return;
    if (!result.bodyMatch) {
      if (query.trim()) elements['note-title'].focus();
      return;
    }
    const area = elements['note-body'];
    // 文本框会将 CRLF 转为 LF；当前笔记也可能刚编辑过，必须用显示中的源码定位。
    const range = area.value === note.body ? result.bodyMatch : window.studyNotesSearch.searchNotes(
      [{ ...note, body: area.value }], { query, subject, trash: false }
    )[0]?.bodyMatch;
    if (range) revealBodyMatch(area, range);
  }

  function renderList() {
    const list = elements['note-list'];
    const trash = state.view === 'trash';
    const total = state.notes.reduce((count, note) => count + Number(Boolean(note.deletedAt) === trash), 0);
    const filterKey = JSON.stringify([trash, state.search.trim(), state.subjectFilter]);
    if (filterKey !== lastListFilters) {
      lastListFilters = filterKey;
      visibleLimit = PAGE_SIZE;
      list.scrollTop = 0;
    }
    const filtered = Boolean(state.search.trim() || state.subjectFilter !== 'all');
    const shown = window.studyNotesSearch.searchNotes(state.notes, {
      query: state.search, subject: state.subjectFilter, trash,
    });
    const rows = document.createDocumentFragment();
    for (const result of shown.slice(0, visibleLimit)) {
      const { note } = result;
      const row = document.createElement('div');
      row.setAttribute('role', 'listitem');
      const item = trash ? row : document.createElement('button');
      if (!trash) {
        item.type = 'button';
        row.append(item);
        item.addEventListener('click', () => void openSearchResult(result));
      }
      item.className = 'note-item';
      item.dataset.id = note.id;
      if (!trash && note.id === state.selectedId) item.setAttribute('aria-current', 'true');
      const title = document.createElement('span');
      title.className = 'item-title';
      const titleText = document.createElement('span');
      titleText.className = 'item-title-text';
      appendHighlights(titleText, note.title, result.titleRanges);
      title.append(titleText);
      if (note.attachments.length) {
        const clip = document.createElement('span');
        clip.className = 'clip';
        clip.title = `${note.attachments.length} 张图片`;
        clip.textContent = `📎${note.attachments.length}`;
        title.append(clip);
      }
      const snippet = document.createElement('span');
      snippet.className = 'item-snippet';
      appendHighlights(snippet, result.snippet, result.snippetRanges);
      const meta = document.createElement('span');
      meta.className = 'item-meta';
      const time = document.createElement('span');
      time.textContent = trash ? `删除于 ${fmtTime(note.deletedAt)}` : `更新 ${fmtTime(note.updatedAt)}`;
      const subject = document.createElement('span');
      subject.className = 'chip subject';
      if (result.subjectMatched) subject.classList.add('is-match');
      subject.textContent = note.subject;
      meta.append(time, subject);
      for (const tag of new Set([...note.tags.slice(0, 4), ...result.matchedTags])) {
        const chip = document.createElement('span');
        chip.className = 'chip';
        if (result.matchedTags.includes(tag)) chip.classList.add('is-match');
        chip.textContent = `#${tag}`;
        meta.append(chip);
      }
      item.append(title, snippet, meta);
      if (note.link) {
        const link = document.createElement('span');
        link.className = 'item-link';
        if (result.linkMatched) link.classList.add('is-match');
        link.textContent = `↗ ${note.link.label}`;
        item.append(link);
      }
      if (trash) {
        const actions = document.createElement('span');
        actions.className = 'trash-actions';
        const restore = document.createElement('button');
        restore.type = 'button';
        restore.textContent = '恢复';
        restore.addEventListener('click', (event) => { event.stopPropagation(); void restoreNote(note.id); });
        const purge = document.createElement('button');
        purge.type = 'button';
        purge.textContent = '彻底删除';
        purge.addEventListener('click', (event) => {
          event.stopPropagation();
          if (window.confirm(`彻底删除「${note.title}」？图片将一并删除，无法恢复。`)) void purgeNote(note.id);
        });
        actions.append(restore, purge);
        item.append(actions);
      }
      rows.append(row);
    }
    list.replaceChildren(rows);
    elements['search-count'].textContent = filtered ? `匹配 ${shown.length} / ${total} 篇` : `共 ${total} 篇`;
    const more = elements['more-notes'];
    more.hidden = shown.length <= visibleLimit;
    if (!more.hidden) more.textContent = `再显示 ${Math.min(PAGE_SIZE, shown.length - visibleLimit)} 篇`;
    elements['clear-filters'].hidden = !filtered;
    elements['empty-list'].hidden = trash || filtered || total > 0;
    elements['empty-search'].hidden = !filtered || shown.length > 0;
    elements['empty-trash'].hidden = !trash || filtered || total > 0;
    elements['tab-list'].setAttribute('aria-selected', String(state.view === 'list'));
    elements['tab-trash'].setAttribute('aria-selected', String(state.view === 'trash'));
    document.querySelector('.notes-app').dataset.view = state.view;
    // 回收站不进入编辑器；未打开任何笔记/草稿时显示空态。
    if (state.view === 'trash') {
      elements.editor.hidden = true;
      elements['editor-empty'].hidden = false;
      elements['editor-empty'].querySelector('.empty-title').textContent = '回收站中的笔记不进入编辑';
      elements['editor-empty'].querySelector('p:nth-of-type(2)').textContent = '恢复后即可继续编辑。';
      elements['editor-empty'].querySelector('.primary').hidden = true;
    } else if (!state.draft) {
      elements.editor.hidden = true;
      elements['editor-empty'].hidden = false;
      elements['editor-empty'].querySelector('.empty-title').textContent = '选择左侧的笔记开始阅读，或新建一篇';
      elements['editor-empty'].querySelector('p:nth-of-type(2)').innerHTML = '支持直接粘贴 AI Markdown，或导入 .md 文件自动预览；<br>图片请通过「添加图片」、粘贴或拖入管理，还可关联章节与建立复习任务。';
      elements['editor-empty'].querySelector('.primary').hidden = false;
    } else {
      elements.editor.hidden = false;
      elements['editor-empty'].hidden = true;
    }
  }

  function renderSubjectFilter() {
    const select = elements['subject-filter'];
    const known = [...new Set([...state.subjects, ...state.notes.map((note) => note.subject)])].filter(Boolean).sort();
    const current = state.subjectFilter;
    select.textContent = '';
    const all = document.createElement('option');
    all.value = 'all';
    all.textContent = '全部学科';
    select.append(all);
    for (const subject of known) {
      const option = document.createElement('option');
      option.value = subject;
      option.textContent = subject;
      select.append(option);
    }
    select.value = known.includes(current) || current === 'all' ? current : 'all';
    state.subjectFilter = select.value;
  }

  // —— 编辑器 ——
  function fillEditor(note) {
    elements['note-title'].value = state.draft.title;
    elements['note-body'].value = state.draft.body;
    elements['note-tags'].value = state.draft.tags;
    fillSubjectSelect(state.draft.subject);
    fillLinkControls(state.draft.link);
    renderAttachments();
    renderPreview();
    renderSaveState();
    renderFootMeta(note);
  }

  function fillSubjectSelect(selected) {
    const select = elements['note-subject'];
    const known = [...new Set([...state.subjects, ...activeNotes().map((note) => note.subject), selected].filter(Boolean))].sort();
    const custom = !known.includes(selected) && selected;
    select.textContent = '';
    for (const subject of known) {
      const option = document.createElement('option');
      option.value = subject;
      option.textContent = subject;
      select.append(option);
    }
    const other = document.createElement('option');
    other.value = CUSTOM_SUBJECT;
    other.textContent = '自定义…';
    select.append(other);
    select.value = custom ? CUSTOM_SUBJECT : (selected || known[0] || '');
    elements['subject-custom'].hidden = !custom;
    elements['subject-custom'].value = custom ? selected : '';
  }

  function subjectValue() {
    if (elements['note-subject'].value === CUSTOM_SUBJECT) {
      return elements['subject-custom'].value.trim() || '未分类';
    }
    return elements['note-subject'].value || '未分类';
  }

  function fillLinkControls(link) {
    const moduleSelect = elements['link-module'];
    const routeSelect = elements['link-route'];
    if (!moduleSelect.options.length) {
      for (const item of state.modules) {
        const option = document.createElement('option');
        option.value = item.id;
        option.textContent = item.name;
        moduleSelect.append(option);
      }
    }
    if (link) {
      moduleSelect.value = link.moduleId;
      fillRouteSelect(link.moduleId, link.route);
      elements['link-label'].value = link.label || '';
    } else {
      moduleSelect.value = state.modules[0]?.id ?? '';
      fillRouteSelect(moduleSelect.value, undefined);
      elements['link-label'].value = '';
    }
    const hasCapture = Boolean(state.studyContext);
    elements['btn-capture-link'].title = hasCapture
      ? `关联到「${state.studyContext.moduleName}」当前页面`
      : '点击后会重新检查最近浏览的学习页面';
    renderLinkHint(link);
  }

  function fillRouteSelect(moduleId, route) {
    const item = state.modules.find((entry) => entry.id === moduleId);
    const select = elements['link-route'];
    select.textContent = '';
    const home = document.createElement('option');
    home.value = '';
    home.textContent = '模块首页';
    select.append(home);
    for (const shortcut of item?.shortcuts ?? []) {
      const option = document.createElement('option');
      option.value = shortcut.route;
      option.textContent = shortcut.label;
      select.append(option);
    }
    if (route !== undefined && route !== '' && ![...select.options].some((option) => option.value === route)) {
      // 快捷入口之外的真实路由（例如捕获的章节页）：原样保留，避免保存时丢失。
      const option = document.createElement('option');
      option.value = route;
      option.textContent = `当前页面 · ${route}`;
      select.append(option);
    }
    select.value = route !== undefined && [...select.options].some((option) => option.value === route)
      ? route
      : '';
  }

  function currentLinkFromControls() {
    const moduleId = elements['link-module'].value;
    if (!moduleId) return null;
    const route = elements['link-route'].value || undefined;
    const label = elements['link-label'].value.trim() || (() => {
      const item = state.modules.find((entry) => entry.id === moduleId);
      const routeLabel = [...elements['link-route'].options].find((option) => option.value === (route ?? ''))?.textContent;
      return route ? `${item?.name ?? moduleId} · ${routeLabel ?? route}` : `${item?.name ?? moduleId} 首页`;
    })();
    return { moduleId, ...(route ? { route } : {}), label };
  }

  function renderLinkHint(link) {
    const hint = elements['link-hint'];
    if (!link) { hint.hidden = true; return; }
    const item = state.modules.find((entry) => entry.id === link.moduleId);
    hint.hidden = false;
    hint.textContent = `将随笔记保存：${item?.name ?? link.moduleId}${link.route ? `（${link.route}）` : ''} · ${link.label}`;
  }

  async function attachmentDataUrl(noteId, attachment) {
    const key = `${noteId}:${attachment.id}`;
    if (state.attachmentCache.has(key)) return state.attachmentCache.get(key);
    const data = await bridge.attachment(noteId, attachment.id);
    const url = `data:${data.mime};base64,${data.dataBase64}`;
    state.attachmentCache.set(key, url);
    return url;
  }

  function renderAttachments() {
    const strip = elements['attach-strip'];
    strip.textContent = '';
    const total = state.savedAttachments.length - state.removedIds.length + state.pending.length;
    strip.hidden = total === 0;
    for (const attachment of state.savedAttachments) {
      if (state.removedIds.includes(attachment.id)) continue;
      const thumb = document.createElement('div');
      thumb.className = 'attach-thumb';
      const image = document.createElement('img');
      image.alt = attachment.name;
      image.decoding = 'async';
      void attachmentDataUrl(state.selectedId, attachment).then((url) => { image.src = url; }).catch(() => { image.alt = '图片加载失败'; });
      const name = document.createElement('span');
      name.className = 'attach-name';
      name.textContent = attachment.name;
      name.title = `${attachment.name} · ${(attachment.bytes / 1024).toFixed(1)} KB`;
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'attach-remove';
      remove.title = '从笔记中移除这张图片';
      remove.textContent = '×';
      remove.addEventListener('click', () => {
        state.removedIds.push(attachment.id);
        markDirty();
        renderAttachments();
      });
      thumb.append(remove, image, name);
      strip.append(thumb);
    }
    for (const pending of state.pending) {
      const thumb = document.createElement('div');
      thumb.className = 'attach-thumb';
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'attach-remove';
      remove.title = '放弃这张未保存的图片';
      remove.textContent = '×';
      remove.addEventListener('click', () => {
        state.pending = state.pending.filter((item) => item.key !== pending.key);
        markDirty();
        renderAttachments();
      });
      const image = document.createElement('img');
      image.src = pending.dataUrl;
      image.alt = pending.name;
      const name = document.createElement('span');
      name.className = 'attach-name';
      name.textContent = pending.name;
      name.title = `${pending.name} · ${(pending.bytes / 1024).toFixed(1)} KB · 保存后写入本地`;
      const fresh = document.createElement('span');
      fresh.className = 'fresh';
      fresh.textContent = '待保存';
      thumb.append(remove, image, name, fresh);
      strip.append(thumb);
    }
  }

  function renderPreview(immediate = true) {
    clearTimeout(previewTimer);
    previewTimer = 0;
    if (!state.draft || state.bodyView === 'edit') return;
    const session = editSession;
    const render = () => {
      previewTimer = 0;
      if (session !== editSession || !state.draft || state.bodyView === 'edit') return;
      renderBody(elements['note-body'].value);
    };
    if (immediate) render();
    else previewTimer = setTimeout(render, PREVIEW_DELAY);
  }

  function renderSaveState() {
    const status = elements['save-status'];
    status.className = `status-${state.status}`;
    status.textContent = {
      clean: '无修改',
      dirty: '未保存的修改…',
      saving: '正在保存…',
      saved: state.savedAt ? `已保存 ${fmtTime(state.savedAt)}` : '已保存',
      error: '保存失败 · 内容与图片已保留',
    }[state.status];
    elements['btn-save'].disabled = state.status === 'saving';
    const banner = elements['save-banner'];
    banner.hidden = state.status !== 'error';
    if (state.status === 'error') elements['save-banner-text'].textContent = `保存失败：${state.error}。当前草稿与图片都还在，可直接重试。`;
  }

  function renderFootMeta(note) {
    elements['foot-meta'].textContent = note ? `创建于 ${fmtTime(note.createdAt)} · ${note.attachments.length} 张图片` : '新笔记，保存后写入本地';
  }

  function markDirty() {
    editRevision++;
    if (state.status !== 'saving') state.status = 'dirty';
    renderSaveState();
    clearTimeout(autosaveTimer);
    autosaveTimer = setTimeout(() => { void performSave('auto'); }, AUTOSAVE_DELAY);
  }

  function buildPayload() {
    return {
      ...(state.selectedId ? { id: state.selectedId } : {}),
      title: elements['note-title'].value,
      body: elements['note-body'].value,
      tags: parseTags(elements['note-tags'].value),
      subject: subjectValue(),
      link: currentLinkFromControls(),
      attachments: state.savedAttachments.filter((file) => !state.removedIds.includes(file.id)),
      removedAttachmentIds: [...state.removedIds],
      newAttachments: state.pending.map((item) => ({ name: item.name, mime: item.mime, dataBase64: item.dataUrl.split(',')[1] ?? '' })),
    };
  }

  function performSave(trigger) {
    clearTimeout(autosaveTimer);
    if (savePromise) return savePromise;
    if (!state.draft) return Promise.resolve();
    const session = editSession;
    savePromise = (async () => {
      do {
        const revision = editRevision;
        const payload = buildPayload();
        if (!state.selectedId && !payload.title.trim() && !payload.body.trim() && !payload.newAttachments.length) {
          state.status = 'clean';
          renderSaveState();
          return;
        }
        const sentPending = [...state.pending];
        const sentKeys = new Set(sentPending.map((item) => item.key));
        const sentRemoved = new Set(state.removedIds);
        const previousIds = new Set(state.savedAttachments.map((item) => item.id));
        state.status = 'saving';
        renderSaveState();
        try {
          const saved = await bridge.save(payload);
          const index = state.notes.findIndex((note) => note.id === saved.id);
          if (index >= 0) state.notes[index] = saved;
          else state.notes.push(saved);
          if (session !== editSession) return;
          // 主进程按 newAttachments 的顺序追加新附件；保存中移除的待存图片
          // 在获知其持久化 ID 后，于下一次保存删除，不能因旧响应重新出现。
          const added = saved.attachments.filter((item) => !previousIds.has(item.id));
          const remainingKeys = new Set(state.pending.map((item) => item.key));
          const removedWhileSaving = sentPending.flatMap((item, at) =>
            !remainingKeys.has(item.key) && added[at] ? [added[at].id] : []);
          state.selectedId = saved.id;
          state.draft = {
            title: elements['note-title'].value, body: elements['note-body'].value,
            tags: elements['note-tags'].value, subject: subjectValue(), link: currentLinkFromControls(),
          };
          state.savedAttachments = [...saved.attachments];
          state.pending = state.pending.filter((item) => !sentKeys.has(item.key));
          state.removedIds = [...new Set([
            ...state.removedIds.filter((id) => !sentRemoved.has(id)), ...removedWhileSaving,
          ])];
          state.status = revision === editRevision ? 'saved' : 'dirty';
          state.savedAt = new Date();
          state.error = '';
          renderSaveState();
          renderAttachments();
          renderSubjectFilter();
          renderList();
          renderFootMeta(saved);
        } catch (err) {
          if (session === editSession) {
            state.status = 'error';
            state.error = err?.message ?? String(err);
            renderSaveState();
          }
          if (trigger === 'manual') toast(`保存失败：${err?.message ?? err}`);
          return;
        }
      } while (session === editSession && state.status === 'dirty');
      if (trigger === 'manual' && session === editSession) toast(`已保存「${currentNote()?.title ?? '笔记'}」`);
    })().finally(() => { savePromise = null; });
    return savePromise;
  }

  function pendingAttachmentReads(session = editSession) {
    // Isolated regression harnesses may extract these functions without renderer-wide bindings.
    return typeof attachmentReads === 'undefined' ? 0 : (attachmentReads.get(session)?.size ?? 0);
  }

  function waitForAttachmentReads(session = editSession) {
    const reads = typeof attachmentReads === 'undefined' ? null : attachmentReads.get(session);
    return reads?.size ? Promise.all([...reads].map((read) => read.promise)) : Promise.resolve();
  }

  async function leaveEditing({ requireSaved = false } = {}) {
    if (!state.draft) return true;
    const session = editSession;
    while (session === editSession) {
      await waitForAttachmentReads(session);
      if (session !== editSession) return false;
      if (state.status === 'dirty' || state.status === 'saving' || (requireSaved && state.status === 'error')) await performSave('auto');
      if (session !== editSession) return false;
      if (pendingAttachmentReads(session) || state.status === 'dirty' || state.status === 'saving') continue;
      break;
    }
    if (state.status === 'error') {
      if (requireSaved) {
        toast('当前笔记保存失败，草稿与图片已保留。请先重试保存。');
        return false;
      }
      return window.confirm('当前笔记保存失败，切换后将丢失这次未保存的修改。仍要切换吗？');
    }
    return true;
  }

  // 同步重置编辑器为一篇新草稿（newDraft 与 acceptFile 共用）。
  function openDraft() {
    state.view = 'list';
    state.selectedId = null;
    state.draft = { title: '', body: '', tags: '', subject: defaultSubject(), link: null };
    state.savedAttachments = [];
    state.pending = [];
    state.removedIds = [];
    state.status = 'clean';
    state.savedAt = null;
    state.error = '';
    state.bodyView = 'edit';
    editSession++;
    syncPreviewTabs();
    fillEditor(null);
    renderList();
    syncListHash();
  }

  async function selectNote(id, { requireSaved = false, isCurrent = () => true } = {}) {
    if (id === state.selectedId || !isCurrent()) return;
    if (!(await leaveEditing({ requireSaved })) || !isCurrent()) return;
    const note = state.notes.find((item) => item.id === id);
    if (!note || note.deletedAt) return;
    state.selectedId = id;
    state.draft = { title: note.title, body: note.body, tags: note.tags.join(' '), subject: note.subject, link: note.link };
    state.savedAttachments = [...note.attachments];
    state.pending = [];
    state.removedIds = [];
    state.status = 'clean';
    state.savedAt = null;
    state.error = '';
    state.bodyView = 'edit';
    editSession++;
    syncPreviewTabs();
    fillEditor(note);
    renderList();
    syncSelectedNoteHash(id);
    elements['note-title'].focus({ preventScroll: true });
  }

  async function newDraft() {
    if (!(await leaveEditing())) return;
    openDraft();
    elements['note-title'].focus({ preventScroll: true });
  }

  function defaultSubject() {
    return state.subjectFilter !== 'all' ? state.subjectFilter : (state.subjects[0] ?? '编程');
  }

  async function deleteCurrent() {
    if (!state.selectedId) {
      toast('新笔记尚未保存，直接离开即可丢弃。');
      return;
    }
    const note = currentNote();
    if (!(await leaveEditing())) return;
    try {
      await bridge.remove(state.selectedId);
      const target = state.notes.find((item) => item.id === state.selectedId);
      if (target) target.deletedAt = new Date().toISOString();
      state.selectedId = null;
      state.draft = null;
      editSession++;
      toast(`已把「${note?.title ?? '笔记'}」移入回收站，可在回收站恢复。`);
      renderList();
      const next = elements['note-list'].querySelector('button.note-item');
      if (next) await selectNote(next.dataset.id);
      else { elements.editor.hidden = true; elements['editor-empty'].hidden = false; syncListHash(); }
    } catch (err) {
      toast(`删除失败：${err?.message ?? err}`);
    }
  }

  async function restoreNote(id) {
    try {
      const note = await bridge.restore(id);
      const index = state.notes.findIndex((item) => item.id === id);
      if (index >= 0) state.notes[index] = note;
      toast(`已恢复「${note.title}」`);
      renderList();
    } catch (err) { toast(`恢复失败：${err?.message ?? err}`); }
  }

  async function purgeNote(id) {
    try {
      await bridge.purge(id);
      state.notes = state.notes.filter((item) => item.id !== id);
      toast('笔记已彻底删除。');
      renderSubjectFilter();
      renderList();
    } catch (err) { toast(`删除失败：${err?.message ?? err}`); }
  }

  // —— 图片：粘贴 / 拖放 / 文件选择 ——
  function acceptFile(file) {
    if (!file) return;
    if (!/^image\/(png|jpeg|gif|webp|bmp|svg\+xml)$/.test(file.type)) {
      toast(`仅支持图片文件，已跳过「${file.name || file.type || '未知文件'}」。`);
      return;
    }
    if (file.size > 8 * 1024 * 1024) { toast('单张图片不能超过 8 MB。'); return; }
    if (state.view === 'trash') return;
    if (!state.draft) openDraft();
    const session = editSession;
    const reads = attachmentReads.get(session) ?? new Set();
    const attachmentCount = state.pending.length + state.savedAttachments.length - state.removedIds.length + reads.size;
    if (attachmentCount >= 24) { toast('每条笔记最多 24 张图片。'); return; }
    let reader;
    try { reader = new FileReader(); }
    catch { toast('读取图片失败，请重试。'); return; }
    if (!attachmentReads.has(session)) attachmentReads.set(session, reads);
    let finishRead;
    const readPromise = new Promise((resolve) => { finishRead = resolve; });
    const read = { promise: readPromise, resolve: finishRead };
    reads.add(read);
    const name = file.name || `剪贴板图片.${(file.type.split('/')[1] || 'png').replace('+xml', '')}`;
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      reads.delete(read);
      if (reads.size === 0) attachmentReads.delete(session);
      read.resolve();
    };
    reader.onload = () => {
      try {
        if (session !== editSession || state.view === 'trash' || !state.draft) return;
        // 二次确认：读取期间其余编辑可能已占用剩余名额。
        const currentCount = state.pending.length + state.savedAttachments.length - state.removedIds.length;
        if (currentCount >= 24) { toast('每条笔记最多 24 张图片。'); return; }
        state.pending.push({ key: `p${++pendingCounter}`, name, mime: file.type, dataUrl: String(reader.result), bytes: file.size });
        markDirty();
        renderAttachments();
        toast(`已添加图片「${name}」，将随笔记一起保存。`);
      } finally { finish(); }
    };
    reader.onerror = () => { finish(); toast('读取图片失败，请重试。'); };
    reader.onabort = () => { finish(); };
    try { reader.readAsDataURL(file); }
    catch (err) { finish(); toast(`读取图片失败，请重试。`); }
  }

  document.addEventListener('paste', (event) => {
    if (state.view === 'trash' || !state.draft) return;
    const files = [...(event.clipboardData?.items ?? [])]
      .filter((item) => item.kind === 'file' && item.type.startsWith('image/'))
      .map((item) => item.getAsFile())
      .filter(Boolean);
    if (!files.length) return;
    event.preventDefault();
    for (const file of files) acceptFile(file);
  });

  let dragDepth = 0;
  document.addEventListener('dragover', (event) => {
    if (![...(event.dataTransfer?.types ?? [])].includes('Files')) return;
    event.preventDefault();
  });
  document.addEventListener('dragenter', (event) => {
    if (![...(event.dataTransfer?.types ?? [])].includes('Files')) return;
    dragDepth++;
    if (state.view !== 'trash') elements['drop-overlay'].hidden = false;
  });
  document.addEventListener('dragleave', () => {
    dragDepth = Math.max(0, dragDepth - 1);
    if (!dragDepth) elements['drop-overlay'].hidden = true;
  });
  document.addEventListener('drop', (event) => {
    dragDepth = 0;
    elements['drop-overlay'].hidden = true;
    if (![...(event.dataTransfer?.types ?? [])].includes('Files')) return;
    event.preventDefault();
    if (state.view === 'trash') return;
    for (const file of [...(event.dataTransfer?.files ?? [])]) acceptFile(file);
  });

  elements['btn-add-image'].addEventListener('click', () => elements['file-input'].click());
  elements['file-input'].addEventListener('change', (event) => {
    for (const file of [...event.target.files ?? []]) acceptFile(file);
    event.target.value = '';
  });

  // —— 导出 / 导入 ——
  elements['btn-export'].addEventListener('click', async () => {
    try {
      if (!(await leaveEditing({ requireSaved: true }))) return;
      const result = await bridge.exportFile();
      if (result.canceled) return;
      toast(`已备份 ${result.notes} 条笔记及图片到 ${result.filePath}`);
    } catch (err) { toast(`备份失败：${err?.message ?? err}`); }
  });
  elements['btn-export-markdown'].addEventListener('click', async () => {
    if (!state.draft || state.view === 'trash') { toast('请先选择或新建一篇笔记。'); return; }
    const session = editSession;
    const button = elements['btn-export-markdown'];
    button.disabled = true;
    try {
      if (!(await leaveEditing({ requireSaved: true })) || session !== editSession) return;
      // 导出源正文，绝不把预览 HTML 当作 Markdown；后端仍独立校验 payload。
      const result = await bridge.exportMarkdown({ title: elements['note-title'].value, body: elements['note-body'].value });
      if (result.canceled) return;
      toast(`已导出当前笔记 Markdown 到 ${result.filePath}（图片请使用 JSON 备份）。`);
    } catch (err) { toast(`Markdown 导出失败：${err?.message ?? err}`); }
    finally { button.disabled = false; }
  });

  let importToken = null;
  let importKind = 'backup';
  let importResult = null; // 导入成功后刷新失败时只重试刷新，避免再次消费已完成的 token。
  let importing = false;
  elements['btn-import'].addEventListener('click', async () => {
    if (importing) return;
    try {
      const picked = await bridge.importPick();
      if (picked.canceled) return;
      importToken = picked.token;
      importKind = picked.kind === 'markdown' ? 'markdown' : 'backup';
      importResult = null;
      elements['import-summary'].textContent = importKind === 'markdown'
        ? `Markdown 文件：${picked.file}（${(picked.size / 1024).toFixed(1)} KB）· 将新增一篇笔记，导入后自动预览。文中图片不会联网加载，请通过「添加图片」管理附件。`
        : `JSON 备份：${picked.file}（${(picked.size / 1024).toFixed(1)} KB）· 共 ${picked.count} 条笔记，` +
          `其中 ${picked.withAttachments} 条带图片（${picked.attachmentCount} 张，约 ${(picked.attachmentBytes / 1024).toFixed(1)} KB）` +
          (picked.conflicts.length ? `· ${picked.conflicts.length} 条与现有笔记编号重复，将保存为新副本` : '');
      const titles = elements['import-titles'];
      elements['import-kind-note'].textContent = importKind === 'markdown'
        ? '单篇 .md 只包含 Markdown 正文，不含图片附件、标签、学科或关联；确认后新增一篇并打开预览。要备份带图片的整份笔记，请改选 JSON 备份。'
        : '随心记 JSON 备份可包含导出时的多篇笔记及图片附件；它是需手动传递的备份文件，不会同步设备或迁移其他学习模块。';
      titles.textContent = '';
      for (const title of picked.titles) {
        const item = document.createElement('li');
        item.textContent = title;
        titles.append(item);
      }
      elements['dlg-import'].showModal();
    } catch (err) {
      toast(`无法导入：${err?.message ?? err}`);
    }
  });
  const cancelImport = () => {
    if (importing) return;
    importToken = null;
    importResult = null;
    elements['dlg-import'].close();
  };
  elements['import-cancel'].addEventListener('click', cancelImport);
  elements['dlg-import'].addEventListener('cancel', (event) => {
    event.preventDefault();
    cancelImport();
  });
  elements['import-confirm'].addEventListener('click', async () => {
    if ((!importToken && !importResult) || importing) return;
    importing = true;
    elements['import-confirm'].disabled = true;
    elements['import-cancel'].disabled = true;
    try {
      // 保存失败时保留 token 和对话框；确认导入之前不允许放弃当前草稿。
      if (!(await leaveEditing({ requireSaved: true }))) return;
      if (!importResult) {
        importResult = await bridge.importConfirm(importToken);
        importToken = null;
      }
      const result = importResult;
      await refresh();
      if (importKind === 'markdown' && result.noteId) {
        state.view = 'list';
        state.search = '';
        state.subjectFilter = 'all';
        elements['search-input'].value = '';
        renderSubjectFilter();
        renderList();
        await selectNote(result.noteId);
        if (state.selectedId !== result.noteId) throw new Error('笔记已导入，请重试刷新以打开预览');
        state.bodyView = 'preview';
        syncPreviewTabs();
      }
      toast(`已导入 ${result.imported} 条笔记${result.copied ? `（其中 ${result.copied} 条保存为新副本）` : ''}${importKind === 'markdown' ? '，已打开 Markdown 预览' : ''}。`);
      importResult = null;
      elements['dlg-import'].close();
    } catch (err) {
      toast(`${importResult ? '笔记已导入，但刷新失败，可再次确认重试' : '导入失败，可再次确认重试'}：${err?.message ?? err}`);
    } finally {
      importing = false;
      elements['import-confirm'].disabled = false;
      elements['import-cancel'].disabled = false;
    }
  });

  // —— 复习任务 ——
  elements['btn-review-task'].addEventListener('click', () => {
    if (!state.draft) return;
    elements['review-title'].value = `复习：${elements['note-title'].value.trim() || '未命名笔记'}`;
    elements['review-tags'].value = parseTags(elements['note-tags'].value).slice(0, 3).join(' ');
    elements['review-due'].value = '';
    elements['review-priority'].value = '1';
    elements['dlg-review'].showModal();
    elements['review-title'].focus();
  });
  elements['dlg-review'].addEventListener('close', () => {
    if (elements['dlg-review'].returnValue !== 'ok') return;
    const draft = {
      title: elements['review-title'].value.trim(),
      priority: Number(elements['review-priority'].value),
      dueDate: elements['review-due'].value || null,
      tags: parseTags(elements['review-tags'].value),
    };
    void bridge.addReviewTask(draft).then((result) => {
      if (result?.ok) toast(`复习任务已保存到学习计划：${draft.title}`);
      else toast(`学习计划未能保存任务：${result?.error ?? '未知错误'}`);
    }).catch((err) => toast(`学习计划未能保存任务：${err?.message ?? err}`));
  });

  // —— 关联跳转 ——
  elements['link-module'].addEventListener('change', () => {
    fillRouteSelect(elements['link-module'].value, undefined);
    elements['link-label'].value = '';
    markDirty();
    renderLinkHint(currentLinkFromControls());
  });
  elements['link-route'].addEventListener('change', () => { markDirty(); renderLinkHint(currentLinkFromControls()); });
  elements['link-label'].addEventListener('input', () => { markDirty(); renderLinkHint(currentLinkFromControls()); });
  elements['btn-clear-link'].addEventListener('click', () => {
    fillLinkControls(null);
    markDirty();
    toast('已清除关联，保存后生效。');
  });
  elements['btn-capture-link'].addEventListener('click', async () => {
    // 页面可能在其他模块停留过，取最新的“上次学习位置”。
    try { await refresh(); } catch { /* 保持现有上下文 */ }
    const context = state.studyContext;
    if (!context) { toast('还没有可关联的学习页面，先去别的模块看看。'); return; }
    elements['link-module'].value = context.moduleId;
    fillRouteSelect(context.moduleId, context.route);
    elements['link-label'].value = context.label;
    markDirty();
    renderLinkHint(currentLinkFromControls());
    toast(`已关联「${context.label}」，保存笔记后可一键跳转。`);
  });
  elements['btn-open-link'].addEventListener('click', async () => {
    const link = currentLinkFromControls();
    if (!link) return;
    try {
      const result = await bridge.openModule(link.moduleId, link.route);
      if (!result?.ok) toast(`打开失败：${result?.message ?? '模块未就绪'}`);
    } catch (err) { toast(`打开失败：${err?.message ?? err}`); }
  });

  // —— 通用编辑事件 ——
  for (const id of ['note-title', 'note-body', 'note-tags']) {
    elements[id].addEventListener('input', () => {
      if (!state.draft) return;
      markDirty();
      if (id === 'note-body') renderPreview(false);
    });
  }
  elements['note-subject'].addEventListener('change', () => {
    elements['subject-custom'].hidden = elements['note-subject'].value !== CUSTOM_SUBJECT;
    markDirty();
  });
  elements['subject-custom'].addEventListener('input', markDirty);

  elements['btn-save'].addEventListener('click', () => void performSave('manual'));
  elements['btn-retry-save'].addEventListener('click', () => void performSave('manual'));
  elements['btn-delete'].addEventListener('click', () => void deleteCurrent());
  elements['btn-new'].addEventListener('click', () => void newDraft());
  elements['empty-new'].addEventListener('click', () => void newDraft());
  elements['empty-new-2'].addEventListener('click', () => void newDraft());

  function wrapSelection(marker, block) {
    const area = elements['note-body'];
    const { selectionStart: start, selectionEnd: end, value } = area;
    const selected = value.slice(start, end) || (block ? '在这里输入' : '内容');
    const piece = block ? `${marker}\n${selected}\n${marker}` : `${marker}${selected}${marker}`;
    area.setRangeText(piece, start, end, 'select');
    area.focus();
    area.dispatchEvent(new Event('input', { bubbles: true }));
  }
  elements['btn-code'].addEventListener('click', () => wrapSelection('```', true));
  elements['btn-formula'].addEventListener('click', () => wrapSelection('$$', true));

  function syncPreviewTabs() {
    for (const view of ['edit', 'split', 'preview']) {
      elements[`tab-${view}`].setAttribute('aria-selected', String(state.bodyView === view));
    }
    elements['note-body'].hidden = state.bodyView === 'preview';
    elements['body-preview'].hidden = state.bodyView === 'edit';
    elements['note-body'].parentElement.dataset.bodyView = state.bodyView;
    // 切笔记或切视图立即清理旧防抖，不允许旧正文覆盖新会话。
    renderPreview();
  }
  for (const view of ['edit', 'split', 'preview']) {
    elements[`tab-${view}`].addEventListener('click', () => { state.bodyView = view; syncPreviewTabs(); });
  }

  // —— 视图与搜索 ——
  async function setView(view, { isCurrent = () => true } = {}) {
    if (view === 'trash' && state.view !== 'trash' && !(await leaveEditing())) return;
    if (!isCurrent()) return;
    state.view = view;
    renderList();
    const hash = noteRouteHash(view, view === 'list' ? state.selectedId : null);
    if (location.hash !== hash) history.replaceState(null, '', hash);
  }
  async function applyNoteRoute() {
    const sequence = ++noteRouteSequence;
    const hash = location.hash;
    const isCurrent = () => sequence === noteRouteSequence && hash === location.hash;
    const route = parseNoteRoute(hash);
    if (route.view === 'trash') {
      await setView('trash', { isCurrent });
      if (!isCurrent()) return;
      if (state.view !== 'trash') {
        if (state.selectedId) syncSelectedNoteHash(state.selectedId);
        else syncListHash();
      }
      return;
    }
    if (state.view === 'trash') {
      state.view = 'list';
      renderList();
    }
    if (route.invalidNote) {
      toast('笔记链接编号无效，请从工作台重新打开笔记。');
      return;
    }
    if (route.noteId) {
      try { await refresh(); }
      catch (error) {
        if (isCurrent()) toast(`刷新笔记失败，暂时无法定位：${error?.message ?? error}`);
        return;
      }
      if (!isCurrent()) return;
      const target = state.notes.find((note) => note.id === route.noteId && !note.deletedAt);
      if (!target) {
        toast('找不到这篇笔记，或它已在回收站中；请从工作台重新打开。');
        return;
      }
      await selectNote(route.noteId, { requireSaved: true, isCurrent });
      if (isCurrent() && state.selectedId !== route.noteId) syncSelectedNoteHash(state.selectedId);
      return;
    }
    if (state.selectedId && location.hash !== selectedNoteHash(state.selectedId)) {
      // 没有笔记参数时保持现有选择与 URL 一致，不追加第二次同样的导航。
      syncSelectedNoteHash(state.selectedId);
    }
  }
  elements['tab-list'].addEventListener('click', () => setView('list'));
  elements['tab-trash'].addEventListener('click', () => setView('trash'));
  window.addEventListener('hashchange', () => { void applyNoteRoute(); });

  elements['search-input'].addEventListener('input', (event) => {
    state.search = event.target.value;
    renderList();
  });
  elements['search-input'].addEventListener('keydown', (event) => {
    if (event.isComposing || event.keyCode === 229) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.target.value = '';
      state.search = '';
      renderList();
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      const first = elements['note-list'].firstElementChild;
      if (state.view === 'list') first?.querySelector('button.note-item')?.click();
      else first?.querySelector('.trash-actions button')?.focus();
    }
  });
  elements['subject-filter'].addEventListener('change', (event) => {
    state.subjectFilter = event.target.value;
    renderList();
  });
  elements['clear-filters'].addEventListener('click', () => {
    state.search = '';
    state.subjectFilter = 'all';
    elements['search-input'].value = '';
    elements['subject-filter'].value = 'all';
    renderList();
    elements['search-input'].focus();
  });
  elements['more-notes'].addEventListener('click', () => {
    const previous = visibleLimit;
    visibleLimit += PAGE_SIZE;
    renderList();
    elements['note-list'].children[previous]?.querySelector('button')?.focus();
  });

  // —— 键盘 ——
  document.addEventListener('keydown', (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
      event.preventDefault();
      void performSave('manual');
    }
  });

  // 工作台退出前钩子：完成挂起的自动保存；失败时阻止退出并提示用户处理草稿。
  window.__studyToolsFlush = async () => {
    clearTimeout(autosaveTimer);
    const session = editSession;
    while (session === editSession) {
      await waitForAttachmentReads(session);
      if (session !== editSession) return;
      if (state.status === 'dirty' || state.status === 'saving') await performSave('auto');
      if (session !== editSession) return;
      if (pendingAttachmentReads(session) || state.status === 'dirty' || state.status === 'saving') continue;
      break;
    }
    if (state.status === 'error') throw new Error('随心记有保存失败的笔记，请先重试保存或复制内容后再退出。');
  };

  async function refresh() {
    if (refreshPromise) return refreshPromise;
    refreshPromise = (async () => {
      const data = await bridge.list();
      state.notes = data.notes;
      state.modules = data.modules;
      state.subjects = data.subjects;
      state.studyContext = data.studyContext;
      // 列表刷新只更新已保存快照，不能清空尚未保存或正在读取附件的编辑会话。
      const hasDraft = ['dirty', 'saving', 'error'].includes(state.status) || pendingAttachmentReads() > 0;
      if (!hasDraft && state.selectedId && !state.notes.some((note) => note.id === state.selectedId && !note.deletedAt)) {
        state.selectedId = null;
        state.draft = null;
      }
      renderSubjectFilter();
      if (!hasDraft) fillLinkControls(state.draft?.link ?? null);
      renderList();
    })().finally(() => { refreshPromise = null; });
    return refreshPromise;
  }

  // 从其他模块切回随心记时，刷新“上次学习位置”等上下文（编辑中的内容不受影响）。
  if (typeof bridge.onShown === 'function') bridge.onShown(() => {
    void refresh().catch((err) => toast(`随心记刷新失败：${err?.message ?? err}`));
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void refresh().catch((err) => toast(`随心记刷新失败：${err?.message ?? err}`));
  });
  window.addEventListener('focus', () => {
    void refresh().catch((err) => toast(`随心记刷新失败：${err?.message ?? err}`));
  });

  (async () => {
    try {
      await refresh();
      await applyNoteRoute();
      renderList();
    } catch (err) {
      toast(`随心记初始化失败：${err?.message ?? err}`);
    }
  })();
})();
