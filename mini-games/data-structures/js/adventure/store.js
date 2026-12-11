(function (window) {
  'use strict';

  const G = window.G = window.G || {};
  const KEY = 'ds-exploration-save-v1';
  const LEGACY_KEY = 'ds-adventure-save-v2';
  const data = G.ExplorationContent;
  const world = G.ExplorationWorld;
  const own = (value, key) => value !== null && typeof value === 'object' && Object.prototype.hasOwnProperty.call(value, key);
  const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  const integer = value => Number.isSafeInteger(value) && value >= 0;
  const copy = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value));
  const districtIds = new Set(data.districts.map(district => district.id));
  const knowledgeIds = new Set(data.districts.map(district => district.id));
  const facilityIds = new Set(world.facilityIds);
  const entityLocations = data.districts.flatMap(district => district.entities.map(entity => ({ districtId: district.id, district, entity })));
  const allClaims = new Set(entityLocations.flatMap(({ entity }) => entity.type === 'facility' ? ['repair:' + entity.facilityId]
    : entity.type === 'chest' ? ['chest:' + entity.id] : []));
  const itemIds = Object.keys(data.items);
  const buildingIds = Object.keys(data.upgrades);
  const sameMembers = (left, right) => Array.isArray(left) && left.length === right.length && left.every(value => right.includes(value));
  const uniqueList = (values, allowed) => Array.isArray(values) && values.length <= allowed.size
    && values.every(value => typeof value === 'string' && allowed.has(value)) && new Set(values).size === values.length;
  const goal = state => {
    try { return Boolean(G.ExplorationFacilities && G.ExplorationFacilities.goal(copy(state)) === true); }
    catch { return false; }
  };

  function restoreFacility(id, raw) {
    try {
      const facilities = G.ExplorationFacilities;
      if (!facilities || typeof facilities.restore !== 'function' || !object(raw) || raw.id !== id) return null;
      const state = facilities.restore(id, copy(raw));
      if (!object(state) || state.id !== id) return null;
      const normalized = copy(state);
      return JSON.stringify(normalized) === JSON.stringify(raw) ? normalized : null;
    } catch { return null; }
  }

  function normalizeKnowledgeStrict(raw) {
    if (!object(raw) || !object(raw.records)) return null;
    const allowed = knowledgeIds;
    if (Object.keys(raw.records).some(id => !allowed.has(id))) return null;
    for (const record of Object.values(raw.records)) {
      if (!object(record) || Object.keys(record).some(key => !['stars', 'bestScore', 'bestCombo'].includes(key))
        || !Number.isSafeInteger(record.stars) || record.stars < 1 || record.stars > 3
        || !Number.isSafeInteger(record.bestScore) || record.bestScore < 0 || record.bestScore > 999999
        || !Number.isSafeInteger(record.bestCombo) || record.bestCombo < 0 || record.bestCombo > 999) return null;
    }
    return world.normalizeKnowledge(raw);
  }

  function reachableCells(save, district) {
    const start = district.spawn.y * district.width + district.spawn.x;
    const visited = new Set([start]);
    const queue = [start];
    for (let cursor = 0; cursor < queue.length; cursor++) {
      const index = queue[cursor];
      const x = index % district.width;
      const y = Math.floor(index / district.width);
      for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
        const nx = x + dx;
        const ny = y + dy;
        if (!world.isWalkable(save, district.id, nx, ny)) continue;
        const next = ny * district.width + nx;
        if (!visited.has(next)) { visited.add(next); queue.push(next); }
      }
    }
    return visited;
  }

  function validate(raw) {
    if (!object(raw) || raw.version !== 1 || raw.worldVersion !== 1 || !integer(raw.revision)) return null;
    if (!object(raw.settings) || !['system', 'reduced'].includes(raw.settings.motion) || typeof raw.settings.sound !== 'boolean') return null;
    const styleId = own(raw.settings, 'companionStyle') ? raw.settings.companionStyle : 'copper';
    if (typeof styleId !== 'string' || !own(data.companionStyles, styleId)) return null;
    if (!object(raw.player) || !districtIds.has(raw.player.districtId) || !integer(raw.player.x) || !integer(raw.player.y)
      || !integer(raw.player.xp) || !integer(raw.player.score) || !['up', 'down', 'left', 'right'].includes(raw.player.facing)) return null;
    if (!integer(raw.coins) || !object(raw.bag) || !object(raw.camp) || !object(raw.world)) return null;
    if (Object.keys(raw.bag).some(id => !own(data.items, id)) || itemIds.some(id => !integer(raw.bag[id]))) return null;
    if (Object.keys(raw.camp).some(id => !buildingIds.includes(id)) || buildingIds.some(id => !integer(raw.camp[id]) || raw.camp[id] > data.upgrades[id].maxLevel)) return null;
    const knowledge = normalizeKnowledgeStrict(raw.knowledge);
    if (!knowledge) return null;

    const state = raw.world;
    if (!uniqueList(state.visited, districtIds) || state.visited[0] !== data.districts[0].id
      || !state.visited.includes(raw.player.districtId) || !uniqueList(state.completedFacilities, facilityIds)
      || !object(state.explored) || !object(state.facilities) || !object(state.repairProofs)) return null;
    if (Object.keys(state.facilities).some(id => !facilityIds.has(id))
      || Object.keys(state.explored).some(id => !districtIds.has(id))
      || Object.keys(state.repairProofs).some(id => !facilityIds.has(id) || !state.completedFacilities.includes(id))) return null;

    let save;
    try { save = world.create({ knowledge, settings: raw.settings }); }
    catch { return null; }
    save.revision = raw.revision;
    save.player = copy(raw.player);
    save.coins = raw.coins;
    save.bag = copy(raw.bag);
    save.camp = copy(raw.camp);
    save.settings.companionStyle = styleId;
    save.world.visited = copy(state.visited);
    save.world.completedFacilities = copy(state.completedFacilities);
    save.world.facilities = {};
    save.world.repairProofs = {};
    save.world.explored = {};

    for (const [id, rawScene] of Object.entries(state.facilities)) {
      const restored = restoreFacility(id, rawScene);
      const location = entityLocations.find(entry => entry.entity.facilityId === id);
      if (!restored || !location || !state.visited.includes(location.districtId)
        || !location.entity.requires.every(requiredId => state.completedFacilities.includes(requiredId))) return null;
      const entityIndex = location.entity.y * location.district.width + location.entity.x;
      if (!Array.isArray(state.explored[location.districtId]) || !state.explored[location.districtId].includes(entityIndex)) return null;
      save.world.facilities[id] = restored;
    }
    for (const id of state.completedFacilities) {
      if (!own(save.world.facilities, id)) return null;
      const rawProof = own(state.repairProofs, id) ? state.repairProofs[id] : null;
      const proof = rawProof && restoreFacility(id, rawProof);
      if (!proof || !goal(proof)) return null;
      save.world.repairProofs[id] = proof;
    }
    if (!sameMembers(Object.keys(state.repairProofs), state.completedFacilities)) return null;
    for (const [id, scene] of Object.entries(save.world.facilities)) {
      if (goal(scene) && !state.completedFacilities.includes(id)) return null;
    }

    for (const districtId of state.visited) {
      const district = data.districts.find(entry => entry.id === districtId);
      const indices = state.explored[districtId];
      if (!Array.isArray(indices) || indices.length > district.width * district.height
        || indices.some(index => !integer(index) || index >= district.width * district.height)
        || new Set(indices).size !== indices.length) return null;
      save.world.explored[districtId] = indices.slice().sort((a, b) => a - b);
    }
    if (Object.keys(state.explored).some(id => !state.visited.includes(id))) return null;

    // 已访街区必须是按主线连续开放的前缀；设施依赖也须符合两座桥的顺序。
    const prefix = data.districts.slice(0, state.visited.length).map(district => district.id);
    if (!sameMembers(state.visited, prefix) || state.visited.some((id, index) => id !== prefix[index])) return null;
    const opened = world.openedDistricts(save);
    if (state.visited.some(id => !opened.includes(id))) return null;
    for (const district of data.districts) {
      const ids = district.entities.filter(entity => entity.type === 'facility').map(entity => entity.facilityId);
      if (ids.slice(1).some((id, index) => state.completedFacilities.includes(id) && !state.completedFacilities.includes(ids[index]))) return null;
    }

    if (!uniqueList(raw.claims, allClaims)) return null;
    const repairClaims = raw.claims.filter(claim => claim.startsWith('repair:')).map(claim => claim.slice(7));
    if (!sameMembers(repairClaims, state.completedFacilities)) return null;
    for (const claim of raw.claims) {
      const entry = entityLocations.find(({ entity }) => claim === 'repair:' + entity.facilityId || claim === 'chest:' + entity.id);
      if (!entry || !state.visited.includes(entry.districtId)) return null;
      const entity = entry.entity;
      const index = entity.y * entry.district.width + entity.x;
      if (!save.world.explored[entry.districtId].includes(index)) return null;
      if (claim.startsWith('repair:') && !state.completedFacilities.includes(entity.facilityId)) return null;
      if (entity.type === 'chest' && !entity.requires.every(id => state.completedFacilities.includes(id))) return null;
    }
    save.claims = copy(raw.claims);

    // 扩展后的可见格必须来自真实步行范围；当前坐标无效时才回到安全出生点。
    for (const districtId of state.visited) {
      const district = data.districts.find(entry => entry.id === districtId);
      const reachable = reachableCells(save, district);
      const radius = 4 + save.camp.beacon;
      for (const index of save.world.explored[districtId]) {
        const x = index % district.width;
        const y = Math.floor(index / district.width);
        let plausible = false;
        for (let dy = -radius; dy <= radius && !plausible; dy++) {
          for (let dx = -radius; dx <= radius; dx++) {
            if (Math.abs(dx) + Math.abs(dy) > radius) continue;
            const px = x + dx;
            const py = y + dy;
            if (px >= 0 && py >= 0 && px < district.width && py < district.height
              && reachable.has(py * district.width + px)) { plausible = true; break; }
          }
        }
        if (!plausible) return null;
      }
    }

    const allowed = world.openedDistricts(save);
    const district = data.districts.find(entry => entry.id === save.player.districtId);
    const atSpawn = save.player.x === district.spawn.x && save.player.y === district.spawn.y;
    const replay = copy(save);
    replay.player.x = district.spawn.x;
    replay.player.y = district.spawn.y;
    if (!world.isWalkable(save, district.id, save.player.x, save.player.y)
      || (!atSpawn && world.findPath(replay, save.player.x, save.player.y).length === 0)
      || !allowed.includes(save.player.districtId)) {
      save.player.x = district.spawn.x;
      save.player.y = district.spawn.y;
      save.player.facing = 'down';
    }
    const expected = world.economy(save.claims, save.camp, save.world.explored);
    if (!expected || expected.coins !== save.coins || expected.xp !== save.player.xp || expected.score !== save.player.score
      || itemIds.some(id => expected.bag[id] !== save.bag[id])) return null;
    if (save.settings.companionStyle !== 'copper' && data.companionStyles[save.settings.companionStyle].blueprintId
      && save.bag[data.companionStyles[save.settings.companionStyle].blueprintId] < 1) return null;
    const upgradeCount = Object.values(save.camp).reduce((sum, level) => sum + level, 0);
    if (save.revision < save.claims.length + upgradeCount) return null;
    return save;
  }

  function legacySnapshot(storage) {
    try {
      if (G.Progress && typeof G.Progress.readSnapshot === 'function') {
        const snapshot = G.Progress.readSnapshot(storage, [...knowledgeIds]);
        return object(snapshot) ? snapshot : null;
      }
      if (!storage || typeof storage.getItem !== 'function' || !G.Progress || typeof G.Progress.normalize !== 'function') return null;
      const text = storage.getItem(LEGACY_KEY);
      if (typeof text !== 'string') return null;
      const normalized = G.Progress.normalize(JSON.parse(text), [...knowledgeIds]);
      return object(normalized) ? normalized : null;
    } catch { return null; }
  }

  function open(storage) {
    let save = world.create();
    let writable = true;
    let protectedSave = false;
    let dirty = false;
    let reason = '';
    let source = null;

    function protect(message) {
      protectedSave = true;
      writable = false;
      reason = message;
    }

    try {
      if (!storage || typeof storage.getItem !== 'function') protect('浏览器存储不可读取，进度仅保留在当前会话。');
      else {
        source = storage.getItem(KEY);
        if (source !== null) {
          let raw = null;
          try { raw = typeof source === 'string' ? JSON.parse(source) : null; }
          catch { protect('数据城存档 JSON 已损坏，已保护原文，进度仅保留在当前会话。'); }
          if (!protectedSave) {
            if (!object(raw) || raw.version !== 1 || raw.worldVersion !== 1) protect('数据城存档版本无法识别，已保护原文，进度仅保留在当前会话。');
            else {
              const restored = validate(raw);
              if (!restored) protect('数据城存档的现场、探索、领取或经济记录不一致，已保护原文，进度仅保留在当前会话。');
              else save = restored;
            }
          }
        } else {
          const old = legacySnapshot(storage);
          if (old) {
            save = world.create({ knowledge: old, settings: { motion: old.settings && old.settings.motion } });
          } else if (G.Progress && typeof G.Progress.readSnapshot === 'function') {
            reason = '旧训练成绩无法导入；新的数据城进度仍可正常保存。';
          }
        }
        if (!protectedSave && typeof storage.setItem !== 'function') {
          writable = false;
          reason = '浏览器存储不可写入，进度仅保留在当前会话。';
        }
      }
    } catch {
      protect('读取数据城存档失败，已保护现有原档，进度仅保留在当前会话。');
    }

    function persist() {
      if (protectedSave) return false;
      if (!dirty) return writable;
      try {
        const current = storage.getItem(KEY);
        if (current !== source) {
          protect('另一个页面更新了数据城存档；请刷新后继续，当前进度尚未写回。');
          return false;
        }
      } catch {
        protect('再次读取存档失败，已保护现有原档；当前完整进度仍保留在会话。');
        return false;
      }
      try {
        const text = JSON.stringify(save);
        storage.setItem(KEY, text);
        source = text;
        dirty = false;
        writable = true;
        reason = '';
        return true;
      } catch {
        writable = false;
        reason = '写入数据城存档失败，完整状态与领取凭据保留在当前会话，可重试保存。';
        return false;
      }
    }

    return Object.freeze({
      snapshot() { return copy(save); },
      dispatch(command) {
        const outcome = world.reduce(save, command);
        const changed = outcome.state.revision !== save.revision;
        if (changed) { save = copy(outcome.state); dirty = true; }
        const saved = changed ? persist() : !dirty && writable && !protectedSave;
        return Object.assign({}, copy(outcome), { state: copy(save), saved });
      },
      flush() { return persist(); },
      status() { return { writable, protected: protectedSave, dirty, reason }; },
      handleStorageEvent(event) {
        if (!event || (event.key !== KEY && event.key !== null)) return false;
        if (event.key === KEY && event.newValue === source) return false;
        protect('另一个页面更新了数据城存档；请刷新后继续，当前进度尚未写回。');
        return true;
      }
    });
  }

  G.ExplorationStore = Object.freeze({ KEY, open, validate });
})(globalThis.window || globalThis);
