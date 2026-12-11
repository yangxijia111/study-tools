'use strict';

// ============================================================
// MEMBERSHIPS VIEW & MANAGEMENT (会员与订阅)
// ============================================================
let membershipFilterCat = 'all';
let membershipStatusFilter = 'active';
let membershipSortBy = 'expire';
let editingMembershipId = null;
let selectedMembershipNewCatColor = '#7c6af7';
let membershipImportPreview = null;
let membershipImportLimits = {};
let membershipEditRaw = null;
let membershipRenewalProposal = null;
const MEMBERSHIP_REMINDER_DAY_KEY = 'flowtask_membership_reminder_day';
let membershipReminderShownDay = null;
let membershipReminderPopupSnapshot = null;

function startMembershipCreation() {
  if (DB._inFlight || hasOpenDataEditor()) return;
  if (State.currentView !== 'memberships') switchView('memberships');
  return submitCreation();
}

function updateMembershipCheckinPreview() {
  const checkins = DB.reminders.filter(r => r.membershipId === editingMembershipId && r.type === 'range');
  const panel = document.getElementById('membership-checkin-update');
  panel.hidden = !checkins.length;
  document.getElementById('membership-checkin-preview').textContent = checkins.length
    ? `${checkins.length} 项签到的结束日将从 ${checkins.map(r => r.endDate || '未设置').join('、')} 改为 ${document.getElementById('membership-expire-input').value || '新到期日'}。签到频率与历史记录保留。`
    : '';
}

function openMembershipRenewal(id) {
  const item = DB.memberships.find(m => m.id === id);
  if (!item) return;
  const months = item.costCycle === 'yearly' ? 12 : item.costCycle === 'monthly' ? 1 : 0;
  if (!months) { showToast('请在编辑中设置新的到期日', 'info'); return; }
  const renewalDay = item.renewalDay || Number(item.expireDate.slice(8));
  const expireDate = MembershipRules.addMonths(item.expireDate, months, renewalDay);
  openMembershipModal(id);
  membershipRenewalProposal = { expireDate, renewalDay };
  document.getElementById('membership-expire-input').value = expireDate;
  document.getElementById('membership-modal-title').textContent = `续费确认：${item.expireDate} → ${expireDate}`;
  document.getElementById('btn-save-membership').textContent = '确认续费';
  updateMembershipCheckinPreview();
}

function getMembershipStatusLabel(item, today = getTodayStr()) {
  if (item.status === 'deleted') return { text: '🗑 回收站中', cls: 'muted' };
  if (item.used) return { text: '✔ 已使用', cls: 'muted' };
  const days = MembershipRules.daysUntil(item.expireDate, today);
  if (days < 0) return { text: `🔴 已过期 ${-days} 天`, cls: 'overdue' };
  if (days === 0) return { text: '🟠 今天到期', cls: 'critical' };
  if (days <= (item.remindDays ?? 7)) return { text: `🟠 ${days} 天后到期（提醒中）`, cls: 'urgent' };
  if (days <= 30) return { text: `🟡 ${days} 天后到期`, cls: 'active' };
  return { text: `🟢 ${days} 天后到期`, cls: 'longterm' };
}

function getVisibleMemberships() {
  const today = getTodayStr();
  let list = MembershipRules.select(DB.memberships, membershipStatusFilter);
  if (membershipFilterCat !== 'all') list = list.filter(m => (m.categoryId || 'uncategorized') === membershipFilterCat);
  list.sort((a, b) => {
    if (membershipSortBy === 'cost') return (b.cost ?? -1) - (a.cost ?? -1);
    if (membershipSortBy === 'created') return new Date(b.createdAt) - new Date(a.createdAt);
    if (membershipSortBy === 'name') return a.name.localeCompare(b.name, 'zh-CN');
    return MembershipRules.daysUntil(a.expireDate, today) - MembershipRules.daysUntil(b.expireDate, today);
  });
  return list;
}

function renderMembershipsView() {
  const viewEl = document.getElementById('memberships-view');
  if (!viewEl) return;
  viewEl.classList?.toggle('is-empty', !DB.memberships.length);
  const stats = DB.getMembershipStats();
  if (State.currentView === 'memberships') {
    document.getElementById('view-count').textContent = `${stats.validCount} 个未使用会员（含过期）`;
  }

  document.getElementById('mem-stat-valid').textContent = stats.validCount;
  document.getElementById('mem-stat-expiring').textContent = stats.expiring;
  document.getElementById('mem-stat-monthly').textContent = `¥${stats.monthly % 1 === 0 ? stats.monthly : stats.monthly.toFixed(1)}`;
  document.getElementById('mem-stat-annual').textContent = `¥${stats.annual % 1 === 0 ? stats.annual : stats.annual.toFixed(1)}`;

  const summary = document.getElementById('memberships-summary-text');
  if (stats.expired > 0) summary.textContent = `⚠️ 有 ${stats.expired} 个会员已过期待处理；提醒窗口内 ${stats.expiring} 个`;
  else if (stats.expiring > 0) summary.textContent = `⚡ ${stats.expiring} 个会员进入提前提醒窗口，请关注续费`;
  else if (stats.validCount > 0) summary.textContent = `共 ${stats.validCount} 个未使用会员，月支出估算 ${document.getElementById('mem-stat-monthly').textContent}`;
  else summary.textContent = '记录订阅的到期日，提前安排续费';

  renderMembershipRemindBanner();
  renderMembershipCategoryFilters();
  renderMembershipCategoryManager();
  renderMembershipCharts();
  renderMembershipGrid();
}

function renderMembershipRemindBanner() {
  const banner = document.getElementById('membership-remind-banner');
  if (!banner) return;
  const today = getTodayStr();
  const items = DB.getMembershipRemindWindowItems();
  if (!items.length) { banner.hidden = true; banner.innerHTML = ''; return; }
  const expired = items.filter(m => MembershipRules.daysUntil(m.expireDate, today) < 0);
  const parts = items.slice(0, 6).map(m => {
    const days = MembershipRules.daysUntil(m.expireDate, today);
    const status = days < 0 ? `已过期 ${-days} 天` : days === 0 ? '今天到期' : `剩余 ${days} 天`;
    return `<button type="button" class="membership-remind-chip" data-goto-membership="${escapeHtml(m.id)}" aria-label="查看 ${escapeHtml(m.name)}，${status}">${escapeHtml(m.name)} · ${status}</button>`;
  }).join('');
  banner.hidden = false;
  banner.innerHTML = `
    <div class="membership-remind-title">🔔 ${items.length} 项到期待处理${expired.length ? ` · ${expired.length} 项已过期` : ''}</div>
    <div class="membership-remind-chips">${parts}</div>
    <p class="membership-remind-note">点击条目处理续费${items.length > 6 ? ` · 另有 ${items.length - 6} 项待处理` : ''}</p>`;
  banner.querySelectorAll('[data-goto-membership]').forEach(chip => {
    chip.addEventListener('click', () => openMembershipModal(chip.dataset.gotoMembership));
  });
}

function renderMembershipCategoryFilters() {
  const wrap = document.getElementById('membership-cat-filters');
  if (!wrap) return;
  const counts = new Map();
  const items = MembershipRules.select(DB.memberships, membershipStatusFilter);
  items.forEach(m => {
    const key = m.categoryId || 'uncategorized';
    counts.set(key, (counts.get(key) || 0) + 1);
  });
  const cats = DB.membershipCategories.slice();
  const hasUncategorized = counts.has('uncategorized');
  const buttons = [{ key: 'all', label: '全部', count: items.length }];
  cats.forEach(c => buttons.push({ key: c.id, label: c.name, count: counts.get(c.id) || 0 }));
  if (hasUncategorized) buttons.push({ key: 'uncategorized', label: '未分类', count: counts.get('uncategorized') || 0 });
  if (!buttons.some(btn => btn.key === membershipFilterCat)) membershipFilterCat = 'all';
  wrap.innerHTML = '';
  buttons.forEach(btn => {
    const el = document.createElement('button');
    el.className = 'ddl-filter-btn' + (membershipFilterCat === btn.key ? ' active' : '');
    el.textContent = `${btn.label} (${btn.count})`;
    el.setAttribute('aria-pressed', String(membershipFilterCat === btn.key));
    el.setAttribute('aria-label', `${btn.label}分类，${btn.count} 项`);
    el.addEventListener('click', () => { membershipFilterCat = btn.key; renderMembershipsView(); });
    wrap.appendChild(el);
  });
}

function renderMembershipCategoryManager() {
  const listEl = document.getElementById('membership-category-list');
  if (!listEl) return;
  const counts = new Map();
  DB.memberships.forEach(m => { if (m.status !== 'deleted' && m.categoryId) counts.set(m.categoryId, (counts.get(m.categoryId) || 0) + 1); });
  listEl.innerHTML = '';
  if (!DB.membershipCategories.length) {
    listEl.innerHTML = '<p class="creation-hint">添加或编辑订阅时，可以新建分类。</p>';
    return;
  }
  DB.membershipCategories.forEach(cat => {
    const row = document.createElement('div');
    row.className = 'membership-category-row';
    row.innerHTML = `
      <span class="project-dot" style="background:${escapeHtml(cat.color)}" aria-hidden="true"></span>
      <span class="membership-category-name">${escapeHtml(cat.name)}</span>
      <span class="membership-category-count">${counts.get(cat.id) || 0} 条</span>
      <button class="icon-btn small" title="删除分类（条目归入未分类）" aria-label="删除分类 ${escapeHtml(cat.name)}">×</button>`;
    row.querySelector('button').addEventListener('click', async () => {
      if (!confirm(`删除分类「${cat.name}」？该分类下的条目将归入「未分类」，不会被删除。`)) return;
      try {
        await DB.write('deleteMembershipCategory', cat.id);
        showToast('✓ 分类已删除，相关条目已归入未分类', 'success');
        renderMembershipsView();
      } catch (error) { showToast(error.message, 'warning'); }
    });
    listEl.appendChild(row);
  });
}

// 纯 SVG/CSS 图表：分类占比环形图 + 未来 12 个月到期条形图（无外部依赖）。
function renderMembershipCharts() {
  const pieEl = document.getElementById('membership-pie-chart');
  const barEl = document.getElementById('membership-timeline-chart');
  if (!pieEl || !barEl) return;
  const valid = MembershipRules.select(DB.memberships);

  // 分类占比（按条目数）
  const byCat = new Map();
  valid.forEach(m => {
    const cat = DB.membershipCategoryLabel(m);
    byCat.set(cat.name, { count: (byCat.get(cat.name)?.count || 0) + 1, color: cat.color });
  });
  const total = valid.length;
  if (!total) {
    pieEl.innerHTML = '<p class="creation-hint">暂无未使用的订阅</p>';
  } else {
    let offset = 0;
    const radius = 15.9155; // 周长 100 的圆半径
    const segments = [...byCat.entries()].map(([name, info]) => {
      const share = info.count / total * 100;
      const seg = `<circle r="${radius}" cx="21" cy="21" fill="transparent" stroke="${escapeHtml(info.color)}" stroke-width="6"
        stroke-dasharray="${share} ${100 - share}" stroke-dashoffset="${offset}" data-pie-name="${escapeHtml(name)}"></circle>`;
      offset = (offset - share + 100) % 100;
      return seg;
    }).join('');
    const legend = [...byCat.entries()].map(([name, info]) =>
      `<span class="membership-legend-item"><i style="background:${escapeHtml(info.color)}"></i>${escapeHtml(name)} · ${info.count}</span>`).join('');
    pieEl.innerHTML = `
      <div class="membership-pie-row">
        <svg viewBox="0 0 42 42" class="membership-pie-svg" role="img" aria-label="${escapeHtml([...byCat.entries()].map(([name, info]) => `${name} ${info.count} 项`).join('，'))}">${segments}</svg>
        <div class="membership-legend">${legend}</div>
      </div>`;
  }

  // 本月及后续 11 个月到期分布（所有未删除条目，含已使用）
  const months = MembershipRules.monthBuckets();
  MembershipRules.select(DB.memberships, 'all').forEach(m => {
    const key = m.expireDate.slice(0, 7);
    const month = months.find(mu => mu.key === key);
    if (month) month.count++;
  });
  const max = Math.max(1, ...months.map(mu => mu.count));
  if (!months.some(mu => mu.count)) {
    barEl.innerHTML = '<p class="creation-hint">未来 12 个月没有到期的订阅</p>';
    return;
  }
  barEl.innerHTML = `<div class="membership-bar-row" role="img" aria-label="${escapeHtml(months.map(mu => `${mu.key} 到期 ${mu.count} 项`).join('，'))}">${months.map(mu => `
    <div class="membership-bar-col" title="${mu.key}：到期 ${mu.count} 个">
      <span class="membership-bar-num">${mu.count || ''}</span>
      <div class="membership-bar" style="height:${Math.max(3, mu.count / max * 100)}%"></div>
      <span class="membership-bar-label">${mu.label}</span>
    </div>`).join('')}</div>`;
}

function renderMembershipGrid() {
  const grid = document.getElementById('memberships-grid');
  if (!grid) return;
  const list = getVisibleMemberships();
  grid.innerHTML = '';
  if (!list.length) {
    const states = {
      deleted: { title: '回收站为空', message: '移入回收站的订阅会保留在这里，可随时恢复。', action: 'active', label: '返回订阅列表' },
      used: { title: '暂无已使用的订阅', message: '用完的权益可以标记为已使用，保留记录。', action: 'active', label: '查看未使用订阅' },
      all: { title: '记录你的第一项订阅', message: '会员、软件授权或域名，都可以在这里记录到期日期。', action: 'create', label: '添加订阅' },
      active: MembershipRules.select(DB.memberships, 'all').length
        ? { title: '暂无未使用的订阅', message: '已使用的订阅仍保留在全部列表中。', action: 'all', label: '查看全部订阅' }
        : { title: '记录你的第一项订阅', message: '添加到期日期，打开应用时即可查看续费提醒。', action: 'create', label: '添加订阅' }
    };
    const state = membershipFilterCat !== 'all'
      ? { title: '这个分类暂无订阅', message: '当前状态下没有匹配条目，试试其他分类。', action: 'reset-category', label: '查看全部分类' }
      : states[membershipStatusFilter] || states.active;
    grid.innerHTML = `<div class="deadlines-empty-state">
      <div class="deadlines-empty-icon" aria-hidden="true">💳</div>
      <div class="deadlines-empty-title">${state.title}</div>
      <div class="deadlines-empty-sub">${state.message}</div>
      <div class="empty-state-actions">
        <button type="button" class="primary-btn" data-membership-empty="${state.action}">${state.label}</button>
        ${state.action === 'create' ? '<button type="button" class="ghost-btn" data-membership-empty="import">导入已有数据</button>' : ''}
      </div>
    </div>`;
    grid.querySelectorAll('[data-membership-empty]').forEach(button => {
      button.addEventListener('click', () => {
        const action = button.dataset.membershipEmpty;
        if (action === 'create') { startMembershipCreation(); return; }
        if (action === 'import') { openMembershipImportPicker(); return; }
        membershipFilterCat = 'all';
        if (action !== 'reset-category') {
          membershipStatusFilter = action;
          document.getElementById('membership-status-filter').value = action;
        }
        renderMembershipsView();
      });
    });
    return;
  }
  list.forEach(item => grid.appendChild(renderMembershipCard(item)));
}

function closeMembershipCardMenus(except = null) {
  document.querySelectorAll('#memberships-grid .membership-card-more[open]').forEach(menu => {
    if (menu !== except) menu.open = false;
  });
}

function renderMembershipCard(item) {
  const today = getTodayStr();
  const cat = DB.membershipCategoryLabel(item);
  const days = MembershipRules.daysUntil(item.expireDate, today);
  const inWindow = MembershipRules.inRemindWindow(item, today);
  const checkin = DB.membershipCheckinReminder(item.id);
  const isDeleted = item.status === 'deleted';

  const card = document.createElement('div');
  card.className = `membership-card ${isDeleted ? 'deleted' : item.used ? 'used' : days < 0 ? 'overdue' : inWindow ? 'urgent' : ''}`;
  card.dataset.id = item.id;

  const countdownHtml = isDeleted
    ? `<div class="membership-countdown muted"><span class="membership-days-num">🗑</span><span>删除于 ${item.deletedAt ? toLocalDateStr(new Date(item.deletedAt)) : '—'}</span></div>`
    : item.used
      ? `<div class="membership-countdown muted"><span class="membership-days-num">✔</span><span>已使用${item.usedAt ? ' · ' + toLocalDateStr(new Date(item.usedAt)) : ''}</span></div>`
      : `<div class="membership-countdown ${days < 0 ? 'overdue' : inWindow ? 'urgent' : ''}">
          <span class="membership-days-num">${days === 0 ? '今天' : Math.abs(days)}</span>
          <span class="membership-days-unit">${days < 0 ? '天前过期' : days === 0 ? '到期' : '天后到期'}</span>
          <span class="membership-days-meta">到期 ${item.expireDate}</span>
        </div>`;

  const actionsHtml = isDeleted
    ? `<div class="deadline-quick-actions">
        <button type="button" class="ghost-btn small-btn" data-action="restore" aria-label="恢复 ${escapeHtml(item.name)}">恢复</button>
        <details class="membership-card-more">
          <summary class="icon-btn small" aria-label="${escapeHtml(item.name)}的更多操作">⋯</summary>
          <div class="membership-card-menu">
            <button type="button" class="danger-btn small-btn" data-action="purge" title="彻底删除，不可恢复" aria-label="彻底删除 ${escapeHtml(item.name)}">彻底删除</button>
          </div>
        </details>
      </div>`
    : `<div class="deadline-quick-actions">
        ${!item.used && item.costCycle && item.costCycle !== 'one_time' ? `<button type="button" class="ghost-btn small-btn" data-action="renew" title="确认后延长一个计费周期" aria-label="续费 ${escapeHtml(item.name)}">续费</button>` : ''}
        ${item.used ? `<button type="button" class="ghost-btn small-btn" data-action="unuse" title="取消已使用标记" aria-label="将 ${escapeHtml(item.name)}恢复为未使用">恢复未使用</button>` : ''}
        <button type="button" class="icon-btn small" data-action="edit" title="编辑订阅" aria-label="编辑 ${escapeHtml(item.name)}">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
        </button>
        <details class="membership-card-more">
          <summary class="icon-btn small" aria-label="${escapeHtml(item.name)}的更多操作">⋯</summary>
          <div class="membership-card-menu">
            ${!item.used && !checkin ? `<button type="button" class="ghost-btn small-btn" data-action="checkin" title="创建关联的每日签到事项" aria-label="为 ${escapeHtml(item.name)}创建签到">创建签到</button>` : ''}
            ${!item.used ? `<button type="button" class="ghost-btn small-btn" data-action="use" title="标记后不再计入统计" aria-label="将 ${escapeHtml(item.name)}标记为已使用">标记已使用</button>` : ''}
            <button type="button" class="ghost-btn small-btn" data-action="copy" aria-label="复制 ${escapeHtml(item.name)}">复制订阅</button>
            <button type="button" class="danger-btn small-btn" data-action="delete" aria-label="将 ${escapeHtml(item.name)}移入回收站">移入回收站</button>
          </div>
        </details>
      </div>`;

  card.innerHTML = `
    <div class="deadline-card-top-bar" style="background:${escapeHtml(cat.color)}"></div>
    <div class="membership-card-body">
      <div class="deadline-card-header">
        <div class="deadline-tags-row">
          <span class="deadline-cat-tag" style="background:${escapeHtml(cat.color)}18;color:${escapeHtml(cat.color)};border:1px solid ${escapeHtml(cat.color)}33">${escapeHtml(cat.name)}</span>
          ${inWindow && !isDeleted && !item.used ? '<span class="deadline-prio-tag p1">🔔 提醒中</span>' : ''}
          ${checkin && !isDeleted ? '<span class="membership-checkin-tag">🔁 已关联签到</span>' : ''}
        </div>
        ${actionsHtml}
      </div>
      <h3 class="membership-title">${escapeHtml(item.name)}</h3>
      ${countdownHtml}
      <div class="membership-meta-row">
        <span>💸 ${MembershipRules.formatCost(item.cost, item.costCycle)}</span>
        <span>⏰ 提前 ${item.remindDays} 天</span>
      </div>
      ${item.note ? `<p class="membership-note">${escapeHtml(item.note)}</p>` : ''}
    </div>`;

  card.addEventListener('click', async event => {
    const actionEl = event.target.closest('[data-action]');
    if (!actionEl) return;
    event.stopPropagation();
    closeMembershipCardMenus();
    const action = actionEl.dataset.action;
    try {
      if (action === 'edit') { openMembershipModal(item.id); return; }
      if (action === 'copy') { await DB.write('copyMembership', item.id); showToast('✓ 已复制条目', 'success'); renderMembershipsView(); updateBadges(); return; }
      if (action === 'delete') {
        if (!confirm(`将「${item.name}」移入回收站？可随时恢复。`)) return;
        await DB.write('deleteMembership', item.id);
        showToast('已移入回收站', 'info');
        renderMembershipsView(); updateBadges(); return;
      }
      if (action === 'restore') { await DB.write('restoreMembership', item.id); showToast('✓ 已恢复', 'success'); renderMembershipsView(); updateBadges(); return; }
      if (action === 'purge') {
        if (!confirm(`彻底删除「${item.name}」？此操作不可恢复。`)) return;
        await DB.write('purgeMembership', item.id);
        showToast('已彻底删除', 'info');
        renderMembershipsView(); updateBadges(); return;
      }
      if (action === 'use' || action === 'unuse') {
        await DB.write('toggleMembershipUsed', item.id);
        showToast(action === 'use' ? '已标记为已使用' : '已取消已使用标记', 'info');
        renderMembershipsView(); updateBadges(); return;
      }
      if (action === 'renew') {
        openMembershipRenewal(item.id); return;
      }
      if (action === 'checkin') {
        await DB.write('linkMembershipCheckin', item.id);
        showToast('✓ 已创建周期事项，可在「周期事项」页打卡签到', 'success');
        renderMembershipsView(); return;
      }
    } catch (error) { showToast(error.message, 'warning'); }
  });
  const menu = card.querySelector('.membership-card-more');
  menu.addEventListener('toggle', () => { if (menu.open) closeMembershipCardMenus(menu); });
  menu.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !menu.open) return;
    event.preventDefault();
    event.stopPropagation();
    menu.open = false;
    menu.querySelector('summary').focus();
  });
  return card;
}

// --- 会员新增 / 编辑弹窗 ---
function buildMembershipCategoryOptions(selectedId) {
  const sel = document.getElementById('membership-category-select');
  if (!sel) return;
  const val = selectedId ?? sel.value;
  sel.innerHTML = '<option value="">未分类</option>';
  DB.membershipCategories.forEach(cat => {
    const opt = document.createElement('option');
    opt.value = cat.id; opt.textContent = cat.name;
    sel.appendChild(opt);
  });
  sel.value = val && [...sel.options].some(o => o.value === val) ? val : '';
}

function openMembershipModal(id = null, presetName = '') {
  editingMembershipId = id;
  const modalTitle = document.getElementById('membership-modal-title');
  const item = id ? DB.memberships.find(m => m.id === id) : null;
  if (id && !item) { showToast('会员条目已不存在，请刷新', 'warning'); return; }
  membershipEditRaw = DB._lastRaw;
  membershipRenewalProposal = null;
  selectedMembershipNewCatColor = '#7c6af7';
  document.querySelectorAll('#membership-newcat-colors .color-btn').forEach(btn => {
    const selected = btn.dataset.color === selectedMembershipNewCatColor;
    btn.classList.toggle('active', selected);
    btn.setAttribute('aria-pressed', String(selected));
  });
  buildMembershipCategoryOptions(item?.categoryId || '');
  document.getElementById('membership-newcat-input').value = '';
  document.getElementById('membership-name-input').value = item ? item.name : presetName;
  document.getElementById('membership-expire-input').value = item ? item.expireDate : '';
  document.getElementById('membership-remind-input').value = item ? item.remindDays : 7;
  document.getElementById('membership-cost-input').value = item && item.cost != null ? item.cost : '';
  document.getElementById('membership-cycle-select').value = item?.costCycle || '';
  document.getElementById('membership-note-input').value = item?.note || '';
  document.getElementById('membership-sync-checkin').checked = false;
  for (const field of ['name', 'expire', 'remind', 'cost']) {
    document.getElementById(`membership-${field}-input`).setAttribute('aria-invalid', 'false');
  }
  updateMembershipCheckinPreview();
  document.getElementById('btn-delete-membership').style.display = id ? '' : 'none';
  modalTitle.textContent = id ? '编辑会员 / 订阅' : '新增会员 / 订阅';
  document.getElementById('btn-save-membership').textContent = id ? '保存更改' : '添加订阅';
  document.getElementById('membership-modal').style.display = 'flex';
  setTimeout(() => {
    if (document.getElementById('membership-modal').style.display !== 'flex' || editingMembershipId !== id) return;
    document.getElementById(membershipRenewalProposal ? 'membership-expire-input' : 'membership-name-input').focus();
  }, 50);
}

function closeMembershipModal() {
  if (DB._inFlight) return;
  if (!editingMembershipId) rememberCreationForm('membership-modal');
  document.getElementById('membership-modal').style.display = 'none';
  editingMembershipId = null;
}

async function confirmMembershipModal() {
  if (DB._inFlight) return;
  if (document.getElementById('membership-modal').style.display === 'none') return;
  const name = document.getElementById('membership-name-input').value.trim();
  const expireDate = document.getElementById('membership-expire-input').value;
  const remindDays = Number(document.getElementById('membership-remind-input').value);
  const costRaw = document.getElementById('membership-cost-input').value;
  const costCycle = document.getElementById('membership-cycle-select').value || null;
  const note = document.getElementById('membership-note-input').value.trim();
  const newCatName = document.getElementById('membership-newcat-input').value.trim();
  const categoryId = document.getElementById('membership-category-select').value || null;
  const showFieldError = (field, message) => {
    const input = document.getElementById(`membership-${field}-input`);
    input.setAttribute('aria-invalid', 'true');
    input.focus();
    showToast(message, 'warning');
  };
  for (const field of ['name', 'expire', 'remind', 'cost']) {
    document.getElementById(`membership-${field}-input`).setAttribute('aria-invalid', 'false');
  }
  if (!name) { showFieldError('name', '请输入订阅名称'); return; }
  if (!isValidDateStr(expireDate)) { showFieldError('expire', '请选择到期日期'); return; }
  const cost = costRaw === '' ? null : Number(costRaw);
  if (cost !== null && (!Number.isFinite(cost) || cost < 0)) { showFieldError('cost', '金额必须为 0 或正数'); return; }
  if (!Number.isInteger(remindDays) || remindDays < 0 || remindDays > 365) { showFieldError('remind', '提醒天数应为 0–365 的整数'); return; }

  const payload = { name, expireDate, remindDays, cost, costCycle, note };
  if (newCatName) {
    payload.categoryName = newCatName;
    payload.categoryColor = selectedMembershipNewCatColor;
  } else {
    payload.categoryId = categoryId;
  }
  try {
    if (editingMembershipId) {
      if (membershipRenewalProposal?.expireDate === expireDate) payload.renewalDay = membershipRenewalProposal.renewalDay;
      await DB.write('updateMembership', editingMembershipId, payload, { expectedRaw: membershipEditRaw, syncCheckin: document.getElementById('membership-sync-checkin').checked });
      showToast('✓ 已更新会员条目', 'success');
    } else {
      await DB.write('addMembership', payload);
      finishCreation();
      showToast('✓ 已添加会员条目', 'success');
    }
    closeMembershipModal();
    renderMembershipsView();
    updateBadges();
  } catch (error) { showToast(error.message, 'warning'); }
}

// --- 导出（兼容原会员项目格式） ---
function exportMembershipsJSON() {
  const items = DB.memberships.map(m => {
    const cat = DB.membershipCategoryLabel(m);
    return {
      id: m.id, name: m.name, category: cat.name === '未分类' && !m.categoryId ? '' : cat.name,
      expire_date: m.expireDate, remind_days: m.remindDays, note: m.note,
      created_at: m.createdAt, updated_at: m.updatedAt,
      renewal_day: m.renewalDay, used_at: m.usedAt, deleted_at: m.deletedAt,
      deleted: m.status === 'deleted' ? 1 : 0, used: m.used ? 1 : 0,
      cost: m.cost, cost_cycle: m.costCycle
    };
  });
  const payload = {
    version: '1.0',
    export_time: new Date().toISOString().slice(0, 19).replace('T', ' '),
    source: 'FlowTask 会员与订阅模块',
    item_count: items.length,
    category_count: DB.membershipCategories.length,
    items,
    categories: DB.membershipCategories.map(c => ({ name: c.name, color: c.color }))
  };
  downloadSnapshot(JSON.stringify(payload, null, 2), 'membership-export');
  showToast('✓ 会员数据已导出', 'success');
}

// --- 导入（先预览，确认后写入） ---
function openMembershipImportPicker() {
  document.getElementById('membership-import-file-input').click();
}

function handleMembershipImportFile(file) {
  const reader = new FileReader();
  reader.onload = e => {
    let parsed;
    try { parsed = JSON.parse(e.target.result); }
    catch { showToast('导入失败：文件不是有效的 JSON', 'warning'); return; }
    try {
      const preview = MembershipImport.buildPreview(parsed, DB.memberships, DB.membershipCategories);
      preview.expectedRaw = DB._lastRaw;
      membershipImportPreview = preview;
      membershipImportLimits = {};
      document.getElementById('membership-import-include-dup').checked = false;
      document.getElementById('membership-import-include-deleted').checked = true;
      renderMembershipImportPreview();
    } catch (error) {
      showToast(`导入失败：${error.message}`, 'warning');
    }
  };
  reader.onerror = () => showToast('导入失败：文件读取失败', 'warning');
  reader.readAsText(file);
}

function getMembershipImportOptions() {
  return {
    includeDuplicates: document.getElementById('membership-import-include-dup').checked,
    includeDeleted: document.getElementById('membership-import-include-deleted').checked
  };
}

function renderMembershipImportPreview() {
  const overlay = document.getElementById('membership-import-overlay');
  if (!membershipImportPreview || !overlay) return;
  const { entries, newCategories, skipped, isLegacy } = membershipImportPreview;
  const { pending, duplicatesSkipped, deletedSkipped } = MembershipImport.selectEntries(membershipImportPreview, DB.memberships, getMembershipImportOptions());
  const toRecycle = pending.filter(item => item.status === 'deleted');

  document.getElementById('membership-import-summary').textContent =
    `识别为${isLegacy ? '原会员项目' : 'FlowTask'}导出文件：共 ${entries.length + skipped.length} 条记录，` +
    `待导入 ${pending.length} 条（其中 ${toRecycle.length} 条将进入回收站），` +
    `跳过重复 ${duplicatesSkipped.length} 条、回收站条目 ${deletedSkipped.length} 条、无效记录 ${skipped.length} 条，将新建分类 ${newCategories.length} 个。`;
  document.getElementById('btn-confirm-membership-import').textContent = `确认导入（${pending.length} 条）`;

  const sections = document.getElementById('membership-import-sections');
  sections.innerHTML = '';

  const mkList = (title, rows, cls, format) => {
    if (!rows.length) return '';
    const shown = Math.min(rows.length, membershipImportLimits[cls] || 100);
    return `<details class="membership-import-group ${cls}" ${cls === 'skipped' ? '' : 'open'}>
      <summary>${title}（${rows.length}）</summary>
      <ul class="membership-import-list">${rows.slice(0, shown).map(row => `<li>${format(row)}</li>`).join('')}</ul>
      <p class="creation-hint">已显示 ${shown} / ${rows.length} 条${shown < rows.length ? ` <button type="button" class="ghost-btn small-btn" data-import-more="${cls}" aria-label="${escapeHtml(title)}：再显示 ${Math.min(100, rows.length - shown)} 条">再显示 ${Math.min(100, rows.length - shown)} 条</button>` : ''}</p>
    </details>`;
  };

  sections.innerHTML =
    mkList('将导入的条目', pending, 'valid', m =>
      `「${escapeHtml(m.name)}」 · ${m.expireDate}${m.cost != null ? ` · ${MembershipRules.formatCost(m.cost, m.costCycle)}` : ''}${m.categoryName ? ` · 分类：${escapeHtml(m.categoryName)}` : ''}${m.status === 'deleted' ? ' · 进入回收站' : m.used ? ' · 已使用' : ''}`) +
    mkList('跳过的重复项（同名且同到期日）', duplicatesSkipped, 'dup', m => `「${escapeHtml(m.name)}」 · ${m.expireDate}`) +
    mkList('跳过的回收站条目', deletedSkipped, 'deleted', m => `「${escapeHtml(m.name)}」 · ${m.expireDate}`) +
    mkList('跳过的无效记录', skipped, 'skipped', sk => `「${escapeHtml(sk.name)}」 — ${escapeHtml(sk.reason)}`) +
    mkList('将新建的分类', newCategories, 'cats', cat => `「${escapeHtml(cat.name)}」`);
  sections.querySelectorAll('[data-import-more]').forEach(button => {
    button.addEventListener('click', () => {
      const group = button.dataset.importMore;
      membershipImportLimits[group] = (membershipImportLimits[group] || 100) + 100;
      renderMembershipImportPreview();
    });
  });
  overlay.style.display = 'flex';
}

async function confirmMembershipImportApply() {
  if (DB._inFlight) return;
  if (!membershipImportPreview) return;
  const options = getMembershipImportOptions();
  const { pending } = MembershipImport.selectEntries(membershipImportPreview, DB.memberships, options);
  const confirmText = `确认导入 ${pending.length} 条会员记录，新建 ${membershipImportPreview.newCategories.length} 个分类？` +
    '数据将合并到现有列表。';
  if (!confirm(confirmText)) return;
  try {
    const result = await DB.write('applyMembershipImport', membershipImportPreview, options);
    document.getElementById('membership-import-overlay').style.display = 'none';
    membershipImportPreview = null;
    renderMembershipsView();
    updateBadges();
    showToast(`✓ 已导入 ${result.imported} 条会员${result.categoriesCreated ? `、新建 ${result.categoriesCreated} 个分类` : ''}${result.duplicatesSkipped ? `、跳过重复 ${result.duplicatesSkipped} 条` : ''}`, 'success');
  } catch (error) {
    showToast(`导入未完成：${error.message}`, 'warning');
  }
}

function closeMembershipImport() {
  if (DB._inFlight) return;
  document.getElementById('membership-import-overlay').style.display = 'none';
  membershipImportPreview = null;
}

// 每个本地自然日展示一次；独立展示记录不修改会员数据或主库。
function rememberMembershipReminderDay(today) {
  membershipReminderShownDay = today;
  try { localStorage.setItem(MEMBERSHIP_REMINDER_DAY_KEY, today); } catch (error) {
    // 浏览器禁用本地存储时，至少保证当前页面当天不重复弹出。
  }
}

function renderMembershipReminderPopup(items, today) {
  const snapshot = JSON.stringify([today, items.map(m => [m.id, m.name, m.expireDate, m.remindDays])]);
  if (snapshot === membershipReminderPopupSnapshot) return;
  membershipReminderPopupSnapshot = snapshot;
  const expired = items.filter(m => MembershipRules.daysUntil(m.expireDate, today) < 0).length;
  document.getElementById('membership-reminder-summary').textContent =
    `${today} · ${items.length} 项需要关注${expired ? `，其中 ${expired} 项已过期` : ''}`;
  const list = document.getElementById('membership-reminder-list');
  list.innerHTML = items.map(item => {
    const days = MembershipRules.daysUntil(item.expireDate, today);
    const status = days < 0 ? `已过期 ${-days} 天` : days === 0 ? '今天到期' : `剩余 ${days} 天`;
    return `<button type="button" class="membership-reminder-item ${days < 0 ? 'overdue' : 'urgent'}" data-reminder-membership="${escapeHtml(item.id)}" aria-label="查看 ${escapeHtml(item.name)}，${status}">
      <span class="membership-reminder-name">${escapeHtml(item.name)}</span>
      <span class="membership-reminder-status">${status}</span>
      <span class="membership-reminder-date">到期日 ${escapeHtml(item.expireDate)} · 提前 ${item.remindDays ?? 7} 天提醒</span>
    </button>`;
  }).join('');
  list.querySelectorAll('[data-reminder-membership]').forEach(button => {
    button.addEventListener('click', () => {
      const item = DB.memberships.find(m => m.id === button.dataset.reminderMembership);
      if (!item || !MembershipRules.inRemindWindow(item)) { notifyMembershipReminders(); return; }
      closeMembershipReminderPopup();
      openMembershipModal(item.id);
    });
  });
}

function closeMembershipReminderPopup() {
  const overlay = document.getElementById('membership-reminder-overlay');
  if (overlay) overlay.style.display = 'none';
}

function notifyMembershipReminders() {
  if (document.hidden || DB._loadFailed || DB._inFlight) return;
  const overlay = document.getElementById('membership-reminder-overlay');
  if (!overlay) return;
  const today = getTodayStr();
  const items = DB.getMembershipRemindWindowItems();
  if (overlay.style.display === 'flex') {
    if (!items.length) { closeMembershipReminderPopup(); return; }
    renderMembershipReminderPopup(items, today);
    if (membershipReminderShownDay !== today) rememberMembershipReminderDay(today);
    return;
  }
  if (membershipReminderShownDay === today) return;
  try { if (localStorage.getItem(MEMBERSHIP_REMINDER_DAY_KEY) === today) return; } catch (error) {}
  if (!items.length) return;
  // 正在编辑或其他弹窗打开时暂缓，后续页面同步再检查。
  if (hasOpenDataEditor() || Array.from(document.querySelectorAll('.cmd-overlay')).some(el => el.style.display !== 'none')) return;
  renderMembershipReminderPopup(items, today);
  overlay.style.display = 'flex';
  rememberMembershipReminderDay(today);
  document.getElementById('btn-view-membership-reminders').focus();
}

function bindMembershipUI() {
  document.addEventListener('click', event => {
    if (!event.target.closest?.('.membership-card-more')) closeMembershipCardMenus();
  });
  for (const id of ['btn-close-membership-reminder', 'btn-dismiss-membership-reminder', 'membership-reminder-backdrop']) {
    document.getElementById(id)?.addEventListener('click', closeMembershipReminderPopup);
  }
  document.getElementById('btn-view-membership-reminders')?.addEventListener('click', () => {
    closeMembershipReminderPopup();
    membershipFilterCat = 'all';
    membershipStatusFilter = 'active';
    membershipSortBy = 'expire';
    document.getElementById('membership-status-filter').value = 'active';
    document.getElementById('membership-sort-select').value = 'expire';
    switchView('memberships');
  });
  // Membership view & modal controls
  document.getElementById('membership-expire-input')?.addEventListener('input', updateMembershipCheckinPreview);
  document.getElementById('btn-membership-import')?.addEventListener('click', openMembershipImportPicker);
  document.getElementById('btn-membership-export')?.addEventListener('click', exportMembershipsJSON);
  document.getElementById('membership-import-file-input')?.addEventListener('change', async e => { if (e.target.files[0]) handleMembershipImportFile(e.target.files[0]); e.target.value = ''; });
  document.getElementById('btn-close-membership-modal')?.addEventListener('click', closeMembershipModal);
  document.getElementById('btn-cancel-membership')?.addEventListener('click', closeMembershipModal);
  document.getElementById('membership-backdrop')?.addEventListener('click', closeMembershipModal);
  document.getElementById('btn-save-membership')?.addEventListener('click', confirmMembershipModal);
  document.getElementById('btn-delete-membership')?.addEventListener('click', async () => {
    if (!editingMembershipId) return;
    const item = DB.memberships.find(m => m.id === editingMembershipId);
    if (item && confirm(`将「${item.name}」移入回收站？可随时恢复。`)) {
      try {
        await DB.write('deleteMembership', editingMembershipId);
        closeMembershipModal();
        renderMembershipsView();
        updateBadges();
        showToast('已移入回收站', 'info');
      } catch (error) { showToast(error.message, 'warning'); }
    }
  });
  document.querySelectorAll('#membership-newcat-colors .color-btn').forEach(btn => {
    btn.addEventListener('click', async () => {
      selectedMembershipNewCatColor = btn.dataset.color;
      document.querySelectorAll('#membership-newcat-colors .color-btn').forEach(b => {
        b.classList.remove('active');
        b.setAttribute('aria-pressed', 'false');
      });
      btn.classList.add('active');
      btn.setAttribute('aria-pressed', 'true');
    });
  });
  document.getElementById('membership-name-input')?.addEventListener('keydown', async e => {
    if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); confirmMembershipModal(); }
  });
  document.getElementById('membership-modal')?.addEventListener('keydown', async e => {
    if (e.key === 'Escape') { e.preventDefault(); closeMembershipModal(); }
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); confirmMembershipModal(); }
  });
  document.getElementById('membership-status-filter')?.addEventListener('change', async e => {
    membershipStatusFilter = e.target.value;
    renderMembershipsView();
  });
  document.getElementById('membership-sort-select')?.addEventListener('change', async e => {
    membershipSortBy = e.target.value;
    renderMembershipsView();
  });
  document.getElementById('btn-close-membership-import')?.addEventListener('click', closeMembershipImport);
  document.getElementById('btn-cancel-membership-import')?.addEventListener('click', closeMembershipImport);
  document.getElementById('membership-import-backdrop')?.addEventListener('click', closeMembershipImport);
  document.getElementById('btn-confirm-membership-import')?.addEventListener('click', confirmMembershipImportApply);
  document.getElementById('membership-import-include-dup')?.addEventListener('change', renderMembershipImportPreview);
  document.getElementById('membership-import-include-deleted')?.addEventListener('change', renderMembershipImportPreview);

}
