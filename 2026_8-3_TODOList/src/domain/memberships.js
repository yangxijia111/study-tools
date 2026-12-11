'use strict';

// ============================================================
// MEMBERSHIP RULES (会员与订阅；date-only，独立于任务与 DDL)
// ============================================================
const MembershipRules = {
  COST_CYCLES: ['monthly', 'yearly', 'one_time'],
  select(items, status = 'active') {
    return items.filter(item => status === 'deleted' ? item.status === 'deleted' :
      item.status === 'active' && (status === 'all' || (status === 'used' ? item.used : !item.used)));
  },
  addMonths(date, months, anchorDay = Number(date.slice(8))) {
    if (!isValidDateStr(date) || !Number.isInteger(months) || months < 1 || months > 1200) throw new Error('续费周期应为 1–1200 个月');
    const target = new Date(date + 'T12:00:00');
    target.setDate(1);
    target.setMonth(target.getMonth() + months);
    const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
    target.setDate(Math.min(anchorDay, lastDay));
    return toLocalDateStr(target);
  },
  monthBuckets(today = getTodayStr()) {
    const date = new Date(today + 'T12:00:00');
    date.setDate(1);
    return Array.from({ length: 12 }, (_, offset) => {
      const month = new Date(date);
      month.setMonth(month.getMonth() + offset);
      return { key: toLocalDateStr(month).slice(0, 7), label: `${month.getMonth() + 1}月`, count: 0 };
    });
  },
  // 通用分类字典仅在新库初始化时生成，历史条目永不注入。
  defaultCategories() {
    return [
      { name: '订阅服务', color: '#7c6af7' },
      { name: '软件许可证', color: '#22c55e' },
      { name: '平台会员', color: '#f59e0b' },
      { name: 'API / Token', color: '#06b6d4' },
      { name: '域名', color: '#ec4899' },
      { name: '其他', color: '#60a5fa' }
    ];
  },
  validate(m) {
    if (typeof m.name !== 'string' || !m.name.trim()) throw new Error('会员条目名称不能为空');
    if (!isValidDateStr(m.expireDate)) throw new Error('会员到期日期无效');
    if (!Number.isInteger(m.remindDays) || m.remindDays < 0 || m.remindDays > 365) throw new Error('提前提醒天数应为 0–365 的整数');
    if (m.cost !== null && m.cost !== undefined && (typeof m.cost !== 'number' || !Number.isFinite(m.cost) || m.cost < 0)) throw new Error('金额必须是不小于 0 的数字');
    if (m.costCycle !== null && m.costCycle !== undefined && !this.COST_CYCLES.includes(m.costCycle)) throw new Error('计费周期无效');
    if (m.status !== undefined && !['active', 'deleted'].includes(m.status)) throw new Error('会员状态无效');
    if (m.used !== undefined && typeof m.used !== 'boolean') throw new Error('已使用状态必须为布尔值');
    if (m.categoryId !== null && m.categoryId !== undefined && typeof m.categoryId !== 'string') throw new Error('会员分类无效');
    if (m.renewalDay != null && (!Number.isInteger(m.renewalDay) || m.renewalDay < 1 || m.renewalDay > 31)) throw new Error('续费日无效');
  },
  // 距到期天数：过期为负、当天为 0。
  daysUntil(expireDate, today = getTodayStr()) {
    return Math.round((Date.parse(expireDate + 'T00:00:00') - Date.parse(today + 'T00:00:00')) / 86400000);
  },
  // 是否已进入提前提醒窗口（含已过期）。
  inRemindWindow(m, today = getTodayStr()) {
    if (m.status !== 'active' || m.used) return false;
    return this.daysUntil(m.expireDate, today) <= (m.remindDays ?? 7);
  },
  // 统计口径：未删除且未标记已使用，含过期条目；金额是折算估算，不是账单。
  stats(items, today = getTodayStr()) {
    const active = this.select(items, 'all');
    const valid = this.select(items);
    let monthly = 0, oneTime = 0, recurringCount = 0, oneTimeCount = 0;
    valid.forEach(m => {
      if (m.cost == null || !m.costCycle) return;
      if (m.costCycle === 'monthly') { monthly += m.cost; recurringCount++; }
      else if (m.costCycle === 'yearly') { monthly += m.cost / 12; recurringCount++; }
      else { oneTime += m.cost; oneTimeCount++; }
    });
    const expiring = valid.filter(m => this.inRemindWindow(m, today)).length;
    const expired = valid.filter(m => this.daysUntil(m.expireDate, today) < 0).length;
    return { total: items.length, activeCount: active.length, validCount: valid.length, usedCount: active.filter(m => m.used).length,
      deletedCount: items.filter(m => m.status === 'deleted').length,
      expiring, expired, monthly, annual: monthly * 12 + oneTime, recurringCount, oneTimeCount, oneTimeTotal: oneTime };
  },
  formatCost(cost, cycle) {
    if (cost == null || !Number.isFinite(cost)) return '—';
    const num = Number.isInteger(cost) ? String(cost) : cost.toFixed(2);
    return `¥${num}${cycle === 'monthly' ? '/月' : cycle === 'yearly' ? '/年' : cycle === 'one_time' ? '（一次性）' : ''}`;
  }
};

