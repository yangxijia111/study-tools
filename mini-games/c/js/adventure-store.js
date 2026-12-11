(function (global) {
  'use strict';

  const CL = global.CL = global.CL || {};
  const KEY = 'c-adventure-save-v1';
  const LEGACY_KEY = 'c-learning-save-v1';
  const own = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
  const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  const integer = value => Number.isSafeInteger(value) && value >= 0;
  const copy = value => JSON.parse(JSON.stringify(value));
  const data = CL.AdventureData;
  const world = CL.World;
  const islandIds = new Set(data.islands.map(island => island.id));
  const facilityIds = new Set(world.facilityIds);
  const itemIds = Object.keys(data.items);
  const buildings = Object.keys(data.upgrades);
  const allEntities = data.islands.flatMap(island => island.entities.map(entity => ({ islandId: island.id, entity })));
  const sameSet = (left, right) => left.length === right.length && left.every(value => right.includes(value));
  const list = (values, allowed) => Array.isArray(values) && values.length <= allowed.size
    && values.every(value => typeof value === 'string' && allowed.has(value)) && new Set(values).size === values.length;
  const goal = state => { try { return CL.Facilities.goal(state) === true; } catch { return false; } };

  function restoreFacility(id, raw) {
    try {
      if (!CL.Facilities || !object(raw) || raw.id !== id) return null;
      const state = CL.Facilities.restore(id, copy(raw));
      return object(state) && state.id === id ? copy(state) : null;
    } catch { return null; }
  }

  function validate(raw) {
    if (!object(raw) || raw.version !== 1 || raw.worldVersion !== 1 || !integer(raw.revision)) return null;
    if (!object(raw.settings) || !['system', 'reduced'].includes(raw.settings.motion) || typeof raw.settings.sound !== 'boolean') return null;
    const styleId = own(raw.settings, 'companionStyle') ? raw.settings.companionStyle : 'copper';
    if (typeof styleId !== 'string' || !own(data.companionStyles, styleId)) return null;
    if (!object(raw.player) || !islandIds.has(raw.player.islandId) || !integer(raw.player.x) || !integer(raw.player.y)
      || !integer(raw.player.xp) || !integer(raw.player.score) || !['up', 'down', 'left', 'right'].includes(raw.player.facing)) return null;
    if (!integer(raw.coins) || !object(raw.bag) || !object(raw.camp) || !object(raw.world)) return null;
    if (Object.keys(raw.bag).some(id => !own(data.items, id)) || itemIds.some(id => !integer(raw.bag[id]))) return null;
    if (Object.keys(raw.camp).some(id => !buildings.includes(id)) || buildings.some(id => !integer(raw.camp[id]) || raw.camp[id] > 3)) return null;
    const state = raw.world;
    if (!list(state.visited, islandIds) || state.visited[0] !== data.islands[0].id || !state.visited.includes(raw.player.islandId)
      || !list(state.completedFacilities, facilityIds) || !object(state.explored) || !object(state.facilities)) return null;
    if (Object.keys(state.facilities).some(id => !facilityIds.has(id)) || Object.keys(state.explored).some(id => !islandIds.has(id))) return null;
    if (state.repairProofs !== undefined && !object(state.repairProofs)) return null;
    if (Object.keys(state.repairProofs || {}).some(id => !facilityIds.has(id) || !state.completedFacilities.includes(id))) return null;

    const save = world.create({ knowledge: raw.knowledge, settings: raw.settings });
    save.revision = raw.revision;
    save.player = copy(raw.player);
    save.coins = raw.coins;
    save.bag = copy(raw.bag);
    save.camp = copy(raw.camp);
    const style = data.companionStyles[styleId];
    if (style.blueprintId && save.bag[style.blueprintId] < 1) return null;
    save.settings.companionStyle = styleId;
    save.world.visited = copy(state.visited);
    save.world.completedFacilities = copy(state.completedFacilities);
    save.world.facilities = {};
    save.world.repairProofs = {};
    save.world.explored = {};
    for (const [id, rawState] of Object.entries(state.facilities)) {
      const restored = restoreFacility(id, rawState);
      if (!restored) return null;
      const location = allEntities.find(entry => entry.entity.facilityId === id);
      if (!state.visited.includes(location.islandId)) return null;
      save.world.facilities[id] = restored;
    }
    for (const id of state.completedFacilities) {
      if (!own(save.world.facilities, id)) return null;
      const proof = own(state.repairProofs || {}, id) ? restoreFacility(id, state.repairProofs[id]) : save.world.facilities[id];
      if (!proof || !goal(proof)) return null;
      save.world.repairProofs[id] = copy(proof);
    }
    // 真实目标已达到的现场也必须具有对应的首次修复记录。
    for (const [id, facility] of Object.entries(save.world.facilities)) if (goal(facility) && !state.completedFacilities.includes(id)) return null;

    for (const [id, indices] of Object.entries(state.explored)) {
      const island = data.islands.find(entry => entry.id === id);
      if (!state.visited.includes(id) || !Array.isArray(indices) || indices.length > island.width * island.height
        || indices.some(index => !integer(index) || index >= island.width * island.height) || new Set(indices).size !== indices.length) return null;
      save.world.explored[id] = copy(indices).sort((a, b) => a - b);
    }
    if (state.visited.some(id => !Array.isArray(save.world.explored[id]))) return null;
    const opened = world.openedIslands(save);
    if (state.visited.some(id => !opened.includes(id))) return null;
    const prefix = data.islands.slice(0, state.visited.length).map(island => island.id);
    if (!sameSet(prefix, state.visited)) return null;
    for (const island of data.islands) {
      const ids = island.entities.filter(entity => entity.type === 'facility').map(entity => entity.facilityId);
      if (ids.slice(1).some((id, index) => state.completedFacilities.includes(id) && !state.completedFacilities.includes(ids[index]))) return null;
    }

    const allowedClaims = new Set(allEntities.flatMap(({ entity }) => entity.type === 'chest' ? ['chest:' + entity.id]
      : entity.type === 'facility' ? ['repair:' + entity.facilityId] : []));
    if (!list(raw.claims, allowedClaims)) return null;
    const repairClaims = raw.claims.filter(id => id.startsWith('repair:')).map(id => id.slice(7));
    if (!sameSet(repairClaims, state.completedFacilities)) return null;
    for (const claim of raw.claims) {
      const location = allEntities.find(({ entity }) => claim === 'chest:' + entity.id || claim === 'repair:' + entity.facilityId);
      if (!location || !state.visited.includes(location.islandId)) return null;
      const island = data.islands.find(entry => entry.id === location.islandId);
      const entity = location.entity;
      if (!save.world.explored[island.id].includes(entity.y * island.width + entity.x)) return null;
      if (entity.type === 'chest' && !state.completedFacilities.includes(island.id + '-1')) return null;
      if (entity.type === 'chest' && entity.id.endsWith('-chest-2') && !state.completedFacilities.includes(island.id + '-2')) return null;
    }
    save.claims = copy(raw.claims);
    const economy = world.economy(save.claims, save.camp, save.world.explored);
    if (!economy || economy.coins !== save.coins || economy.xp !== save.player.xp || economy.score !== save.player.score
      || itemIds.some(id => economy.bag[id] !== save.bag[id])) return null;
    if (save.revision < save.claims.length + Object.values(save.camp).reduce((sum, level) => sum + level, 0)) return null;

    // 坐标落在水、障碍或尚未开放的区域时恢复到当前岛的安全出生点。
    const landingIsland = data.islands.find(island => island.id === save.player.islandId);
    const spawnSave = copy(save);
    spawnSave.player.x = landingIsland.spawn.x;
    spawnSave.player.y = landingIsland.spawn.y;
    const onSpawn = save.player.x === landingIsland.spawn.x && save.player.y === landingIsland.spawn.y;
    if (!world.isWalkable(save, save.player.islandId, save.player.x, save.player.y)
      || (!onSpawn && world.findPath(spawnSave, save.player.x, save.player.y).length === 0)) {
      save.player.x = landingIsland.spawn.x;
      save.player.y = landingIsland.spawn.y;
      save.player.facing = 'down';
    }
    world.explore(save);
    return save;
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
          let raw;
          try { raw = typeof source === 'string' ? JSON.parse(source) : null; }
          catch { protect('远征存档 JSON 已损坏，已保护原文，进度仅保留在当前会话。'); }
          if (!protectedSave) {
            if (!object(raw) || raw.version !== 1 || raw.worldVersion !== 1) protect('远征存档版本无法识别，已保护原文，进度仅保留在当前会话。');
            else {
              const restored = validate(raw);
              if (!restored) protect('远征存档的现场、领取或经济记录不一致，已保护原文，进度仅保留在当前会话。');
              else save = restored;
            }
          }
        } else {
          // 旧档只作只读导入；坏旧档不妨碍创建新远征存档。
          try {
            const legacyText = storage.getItem(LEGACY_KEY);
            const legacy = typeof legacyText === 'string' ? JSON.parse(legacyText) : null;
            if (object(legacy) && legacy.version === 1) save = world.create({ knowledge: legacy, settings: { motion: legacy.settings?.motion } });
          } catch { reason = '旧学习记录无法导入；新的远征进度仍可正常保存。'; }
        }
        if (!protectedSave && typeof storage.setItem !== 'function') {
          writable = false;
          reason = '浏览器存储不可写入，进度仅保留在当前会话。';
        }
      }
    } catch { protect('读取远征存档失败，已保护原档，进度仅保留在当前会话。'); }

    function persist() {
      if (protectedSave) return false;
      if (!dirty) return writable;
      try {
        // 写入前核对原文，阻止旧标签页覆盖另一个标签的新领取凭据。
        const current = storage.getItem(KEY);
        if (current !== source) {
          protect('另一个页面更新了远征存档；请刷新后继续，当前会话尚未写回。');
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
        reason = '写入远征存档失败，完整状态与领取凭据保留在当前会话，可重试保存。';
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
        protect('另一个页面更新了远征存档；请刷新后继续，当前会话尚未写回。');
        return true;
      }
    });
  }

  CL.AdventureStore = Object.freeze({ KEY, open, validate });
})(globalThis);
