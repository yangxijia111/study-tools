'use strict';

// 会员项目 JSON 导出文件 → FlowTask 会员条目的解析与预览。
// 支持两种格式：原项目 { items, categories }（snake_case）与本应用导出 { memberships, membershipCategories }。
const MembershipImport = {
  // 预览、确认和实际写入使用同一套选择规则；不修改预览或原始记录。
  selectEntries(preview, existingItems, options = {}) {
    const { includeDuplicates = false, includeDeleted = true } = options;
    const existingKeys = new Set(existingItems.map(m => `${m.name.trim()}|${m.expireDate}`));
    const pending = [], duplicatesSkipped = [], deletedSkipped = [];
    for (const entry of preview.entries) {
      if (entry.duplicate && !includeDuplicates) { duplicatesSkipped.push(entry.item); continue; }
      if (entry.item.status === 'deleted' && !includeDeleted) { deletedSkipped.push(entry.item); continue; }
      const key = `${entry.item.name}|${entry.item.expireDate}`;
      if (!includeDuplicates && existingKeys.has(key)) { duplicatesSkipped.push(entry.item); continue; }
      existingKeys.add(key);
      pending.push(entry.item);
    }
    return { pending, duplicatesSkipped, deletedSkipped };
  },
  parse(fileData) {
    if (!fileData || typeof fileData !== 'object' || Array.isArray(fileData)) throw new Error('无法识别的会员 JSON 格式');
    const isLegacy = Array.isArray(fileData.items);
    const isFlowTask = Array.isArray(fileData.memberships);
    if (!isLegacy && !isFlowTask) throw new Error('文件中未找到 items 或 memberships 数组，请确认这是会员项目的导出文件');
    const rawItems = isLegacy ? fileData.items : fileData.memberships;
    const rawCategories = isLegacy ? fileData.categories : fileData.membershipCategories;
    if (rawCategories !== undefined && !Array.isArray(rawCategories)) throw new Error('分类数据格式错误');
    return { rawItems, rawCategories: rawCategories || [], isLegacy };
  },
  normalizeDate(value) {
    if (typeof value !== 'string') return null;
    const match = value.trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
    if (!match) return null;
    const date = `${match[1]}-${match[2].padStart(2, '0')}-${match[3].padStart(2, '0')}`;
    return isValidDateStr(date) ? date : null;
  },
  normalizeTimestamp(value) {
    if (typeof value !== 'string' || !value.trim()) return null;
    const iso = new Date(value.replace(' ', 'T'));
    return Number.isFinite(iso.getTime()) ? iso.toISOString() : null;
  },
  safeColor(value, fallback = '#60a5fa') {
    return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value : fallback;
  },
  // 把单条原始记录转成 FlowTask 会员条目；无法解析时返回 { invalid, reason }。
  normalizeItem(raw, isLegacy, nowIso) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { invalid: true, reason: '记录不是对象', name: '' };
    const name = typeof raw.name === 'string' ? raw.name.trim() : '';
    if (!name) return { invalid: true, reason: '缺少名称', name: String(raw?.name ?? '') };
    const expireDate = this.normalizeDate(isLegacy ? raw.expire_date : raw.expireDate);
    if (!expireDate) return { invalid: true, reason: '到期日期缺失或无效', name };
    const rawRemind = Number(isLegacy ? raw.remind_days : raw.remindDays);
    const remindDays = Number.isFinite(rawRemind) ? Math.min(365, Math.max(0, Math.round(rawRemind))) : 7;
    let cost = raw.cost;
    if (typeof cost === 'string' && cost.trim() !== '' && Number.isFinite(Number(cost))) cost = Number(cost);
    if (typeof cost !== 'number' || !Number.isFinite(cost) || cost < 0) cost = null;
    const rawCycle = isLegacy ? raw.cost_cycle : raw.costCycle;
    const costCycle = MembershipRules.COST_CYCLES.includes(rawCycle) ? rawCycle : null;
    const usedRaw = raw.used;
    const used = usedRaw === true || usedRaw === 1 || usedRaw === '1';
    const deletedRaw = isLegacy ? raw.deleted : raw.status === 'deleted';
    const deleted = deletedRaw === true || deletedRaw === 1 || deletedRaw === '1' || deletedRaw === 'deleted';
    const categoryName = raw.categoryName ?? raw.category;
    const renewalDay = isLegacy ? raw.renewal_day : raw.renewalDay;
    return {
      invalid: false,
      item: {
        id: null, // 由 DB 分配
        name,
        categoryId: null, // 预览阶段先记分类名，确认时映射为 id
        categoryName: typeof categoryName === 'string' && categoryName.trim() ? categoryName.trim() : null,
        expireDate, remindDays,
        note: String(raw.note ?? ''),
        cost, costCycle, used,
        status: deleted ? 'deleted' : 'active',
        renewalDay: Number.isInteger(renewalDay) && renewalDay >= 1 && renewalDay <= 31 ? renewalDay : null,
        usedAt: this.normalizeTimestamp(isLegacy ? raw.used_at : raw.usedAt),
        deletedAt: this.normalizeTimestamp(isLegacy ? raw.deleted_at : raw.deletedAt),
        createdAt: this.normalizeTimestamp(isLegacy ? raw.created_at : raw.createdAt) || nowIso,
        updatedAt: this.normalizeTimestamp(isLegacy ? raw.updated_at : raw.updatedAt) || nowIso,
        order: 0
      }
    };
  },
  // 生成导入预览：新分类、条目（含重复标记）、跳过项。不写库。
  buildPreview(fileData, existingItems, existingCategories) {
    const { rawItems, rawCategories, isLegacy } = this.parse(fileData);
    const nowIso = new Date().toISOString();
    const existingKeys = new Set(existingItems.map(m => `${m.name.trim()}|${m.expireDate}`));
    const existingCatNames = new Set(existingCategories.map(c => c.name.trim()));
    // 分类：文件里合法的新分类才会新建，重名沿用现有。
    const newCategories = [];
    const categoryColorByName = new Map();
    rawCategories.forEach(cat => {
      if (!cat || typeof cat !== 'object') return;
      const name = typeof cat.name === 'string' ? cat.name.trim() : '';
      if (!name) return;
      categoryColorByName.set(name, this.safeColor(cat.color));
      if (!existingCatNames.has(name) && !newCategories.some(c => c.name === name)) newCategories.push({ name, color: this.safeColor(cat.color) });
    });
    const skipped = [];
    const entries = [];
    const seenInFile = new Set();
    rawItems.forEach((raw, index) => {
      const category = !isLegacy && raw?.categoryId != null ? rawCategories.find(cat => cat && String(cat.id) === String(raw.categoryId)) : null;
      const result = this.normalizeItem(category ? { ...raw, categoryName: category.name } : raw, isLegacy, nowIso);
      if (result.invalid) { skipped.push({ name: result.name || `第 ${index + 1} 条`, reason: result.reason }); return; }
      const item = result.item;
      if (item.categoryName && !existingCatNames.has(item.categoryName) && !newCategories.some(c => c.name === item.categoryName)) {
        newCategories.push({ name: item.categoryName, color: categoryColorByName.get(item.categoryName) || '#60a5fa' });
      }
      const key = `${item.name}|${item.expireDate}`;
      const duplicate = existingKeys.has(key) || seenInFile.has(key);
      seenInFile.add(key);
      entries.push({ item, duplicate });
    });
    return { id: `membership-import-${Date.now()}-${Math.random().toString(36).slice(2)}`, entries, newCategories, skipped, isLegacy };
  }
};

