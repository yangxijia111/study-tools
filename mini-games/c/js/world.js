(function (global) {
  'use strict';

  const CL = global.CL = global.CL || {};
  const data = CL.AdventureData;
  const copy = value => JSON.parse(JSON.stringify(value));
  const own = (value, key) => Object.prototype.hasOwnProperty.call(value, key);
  const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  const integer = value => Number.isSafeInteger(value) && value >= 0;
  const directions = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
  const islands = data.islands;
  const islandById = id => islands.find(island => island.id === id);
  const facilityEntities = islands.flatMap(island => island.entities.filter(entity => entity.type === 'facility'));
  const ids = facilityEntities.map(entity => entity.facilityId);

  function goal(state) {
    try { return Boolean(CL.Facilities && CL.Facilities.goal(state) === true); }
    catch { return false; }
  }

  function completed(save, id) {
    // 已修好的装置可以重新试验，首次达标的真实现场作为永久修复凭据。
    if (!save.world.completedFacilities.includes(id)) return false;
    return goal(save.world.repairProofs?.[id]) || goal(save.world.facilities[id]);
  }

  function meets(save, requirements) { return (requirements || []).every(id => completed(save, id)); }
  function openedIslands(save) {
    const result = [islands[0].id];
    for (let index = 1; index < islands.length; index++) {
      if (!islands[index - 1].entities.filter(entity => entity.type === 'facility').every(entity => completed(save, entity.facilityId))) break;
      result.push(islands[index].id);
    }
    return result;
  }

  function isWalkable(save, islandId, x, y) {
    const island = islandById(islandId);
    if (!island || !Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= island.width || y >= island.height) return false;
    if (!'.:='.includes(island.tiles[y][x])) return false;
    if (island.gates.some(gate => gate.cells.some(cell => cell.x === x && cell.y === y) && !meets(save, gate.requires))) return false;
    if (island.entities.some(entity => entity.x === x && entity.y === y)) return false;
    return true;
  }

  function vision(save) { return 4 + save.camp.beacon; }
  function explore(save) {
    const island = islandById(save.player.islandId);
    const before = new Set(save.world.explored[island.id] || []);
    const explored = new Set(before);
    const radius = vision(save);
    for (let y = Math.max(0, save.player.y - radius); y <= Math.min(island.height - 1, save.player.y + radius); y++) {
      for (let x = Math.max(0, save.player.x - radius); x <= Math.min(island.width - 1, save.player.x + radius); x++) {
        if (Math.abs(x - save.player.x) + Math.abs(y - save.player.y) <= radius) explored.add(y * island.width + x);
      }
    }
    const discoveries = island.entities.filter(entity => {
      const index = entity.y * island.width + entity.x;
      return !before.has(index) && explored.has(index);
    });
    // 发现积分直接对应持久探索格，同一格再次进入、刷新或返航都不会再次加分。
    save.player.score += discoveries.length * data.discoveryScore;
    save.world.explored[island.id] = [...explored].sort((a, b) => a - b);
    return discoveries.map(entity => ({ type: 'reward', kind: 'discovery', id: entity.id, name: '发现' + entity.name,
      coins: 0, xp: 0, score: data.discoveryScore, items: {} }));
  }

  function validRecord(record) {
    return object(record) && record.completed === true && typeof record.independent === 'boolean'
      && integer(record.bestStars) && record.bestStars >= 1 && record.bestStars <= 3
      && typeof record.reviewCorrect === 'boolean' && integer(record.attempts) && record.attempts > 0 && integer(record.lastPlayed);
  }

  function knowledge(raw) {
    const result = { records: {} };
    if (!object(raw)) return result;
    const records = object(raw.records) ? raw.records : raw;
    for (const id of ids) if (own(records, id) && validRecord(records[id])) {
      const record = records[id];
      result.records[id] = { completed: true, independent: record.independent, bestStars: record.bestStars,
        reviewCorrect: record.reviewCorrect, attempts: record.attempts, lastPlayed: record.lastPlayed };
    }
    return result;
  }

  function create(options = {}) {
    const save = {
      version: 1, worldVersion: 1, revision: 0,
      settings: { motion: options.settings?.motion === 'reduced' ? 'reduced' : 'system', sound: typeof options.settings?.sound === 'boolean' ? options.settings.sound : false, companionStyle: 'copper' },
      knowledge: knowledge(options.knowledge),
      player: { islandId: islands[0].id, x: islands[0].spawn.x, y: islands[0].spawn.y, facing: 'down', xp: 0, score: 0 },
      coins: 0,
      bag: Object.fromEntries(Object.keys(data.items).map(id => [id, 0])),
      camp: { beacon: 0, workshop: 0, dock: 0 },
      claims: [],
      world: { visited: [islands[0].id], explored: {}, completedFacilities: [], facilities: {}, repairProofs: {} }
    };
    explore(save);
    return save;
  }

  function currentEntity(save, id) { return islandById(save.player.islandId)?.entities.find(entity => entity.id === id); }
  function adjacent(save, entity) {
    return Boolean(entity && Math.abs(entity.x - save.player.x) + Math.abs(entity.y - save.player.y) === 1);
  }
  function usable(save, entity) { return adjacent(save, entity) && meets(save, entity.requires); }
  function result(save, status, message, events = []) { return { state: copy(save), status, message, events: copy(events) }; }
  function changed(before, next, message, events = []) {
    if (JSON.stringify(before) === JSON.stringify(next)) return result(before, 'idle', message, events);
    if (before.revision >= Number.MAX_SAFE_INTEGER || !integer(next.player.score)) return result(before, 'blocked', '存档数值已达到安全上限。');
    next.revision = before.revision + 1;
    return result(next, 'ok', message, events);
  }

  function reward(save, entity) {
    const payout = data.rewardFor(entity);
    if (!payout) return null;
    const amounts = [save.coins + payout.coins, save.player.xp + payout.xp, save.player.score + payout.score];
    if (!amounts.every(integer) || Object.entries(payout.items).some(([id, count]) => !integer((save.bag[id] || 0) + count))) return null;
    save.coins = amounts[0];
    save.player.xp = amounts[1];
    save.player.score = amounts[2];
    for (const [id, count] of Object.entries(payout.items)) save.bag[id] = (save.bag[id] || 0) + count;
    return Object.assign({ type: 'reward', id: entity.id, name: entity.name }, copy(payout));
  }

  function arrive(save, islandId, returnTrip) {
    const island = islandById(islandId);
    let spot = island.spawn;
    if (returnTrip) {
      const portal = island.entities.find(entity => entity.type === 'portal' && entity.targetIsland === save.player.islandId);
      if (portal) spot = Object.values(directions).map(([dx, dy]) => ({ x: portal.x + dx, y: portal.y + dy }))
        .find(position => isWalkable(save, islandId, position.x, position.y)) || spot;
    }
    save.player.islandId = islandId;
    save.player.x = spot.x;
    save.player.y = spot.y;
    save.player.facing = 'down';
    if (!save.world.visited.includes(islandId)) save.world.visited.push(islandId);
    const discoveries = explore(save);
    return [{ type: 'travel', id: islandId, islandId, name: island.name }, ...discoveries];
  }

  function reduce(save, command) {
    if (!object(command) || typeof command.type !== 'string') return result(save, 'blocked', '无法识别这条远征命令。');
    const next = copy(save);
    if (command.type === 'move') {
      if (!own(directions, command.direction)) return result(save, 'blocked', '请选择上、下、左或右。');
      const [dx, dy] = directions[command.direction];
      const x = save.player.x + dx;
      const y = save.player.y + dy;
      if (!isWalkable(save, save.player.islandId, x, y)) return result(save, 'blocked', '前面是水域、障碍或尚未修复的桥。');
      next.player.x = x;
      next.player.y = y;
      next.player.facing = command.direction;
      const discoveries = explore(next);
      return changed(save, next, '沿着小路前进了一格。', discoveries);
    }
    if (command.type === 'setSettings') {
      if ((own(command, 'motion') && !['system', 'reduced'].includes(command.motion))
        || (own(command, 'sound') && typeof command.sound !== 'boolean')) return result(save, 'blocked', '设置值无效。');
      if (own(command, 'companionStyle')) {
        const style = own(data.companionStyles, command.companionStyle) ? data.companionStyles[command.companionStyle] : null;
        if (!style || (style.blueprintId && save.bag[style.blueprintId] < 1)) return result(save, 'blocked', '找到对应浮岛的隐藏蓝图后，才能装备这套涂装与称号。');
        next.settings.companionStyle = style.id;
      }
      if (own(command, 'motion')) next.settings.motion = command.motion;
      if (own(command, 'sound')) next.settings.sound = command.sound;
      return changed(save, next, '远征设置已更新。');
    }
    if (command.type === 'fastTravel') {
      if (save.camp.dock < 1) return result(save, 'blocked', '先在营地升级往返码头。');
      if (!save.world.visited.includes(command.islandId) || !openedIslands(save).includes(command.islandId)) return result(save, 'blocked', '快捷航路只通向已访问的浮岛。');
      if (command.islandId === save.player.islandId) return result(save, 'idle', '你已经在这座浮岛上。');
      return changed(save, next, '快捷航路已抵达。', arrive(next, command.islandId, false));
    }
    if (command.type === 'upgradeCamp') {
      const definition = data.upgrades[command.buildingId];
      const entity = islandById(save.player.islandId).entities.find(entry => entry.type === 'camp' && entry.buildingId === command.buildingId);
      if (!definition || !own(data.upgrades, command.buildingId) || !usable(save, entity)) return result(save, 'blocked', '请先走到对应营地建筑旁。');
      if (command.expectedRevision !== save.revision) return result(save, 'blocked', '建设面板已过期，请查看最新的营地配方。');
      const level = save.camp[command.buildingId];
      if (command.targetLevel !== level + 1 || level >= definition.maxLevel) return result(save, 'blocked', '建筑等级已经变化，不能重复升级。');
      const cost = definition.costs[level];
      if (save.coins < cost.coins || Object.entries(cost.items).some(([id, count]) => save.bag[id] < count)) return result(save, 'blocked', '齿轮币或材料还不足，继续探索即可收集。');
      next.coins -= cost.coins;
      for (const [id, count] of Object.entries(cost.items)) next.bag[id] -= count;
      next.camp[command.buildingId] = command.targetLevel;
      const discoveries = explore(next);
      return changed(save, next, definition.name + '升级完成。', [{ type: 'upgrade', id: entity.id, buildingId: command.buildingId,
        name: definition.name, level: command.targetLevel, coins: -cost.coins, items: Object.fromEntries(Object.entries(cost.items).map(([id, count]) => [id, -count])) }, ...discoveries]);
    }

    const entity = currentEntity(save, command.targetId);
    if (!entity || !usable(save, entity)) return result(save, 'blocked', '请先走到目标旁边，并修好沿途的装置。');
    if (command.type === 'interact') return result(save, 'ok', '正在查看' + entity.name + '。', [{ type: entity.type, id: entity.id, name: entity.name }]);
    if (command.type === 'claimChest') {
      if (entity.type !== 'chest') return result(save, 'blocked', '这里没有可开启的宝箱。');
      const claim = 'chest:' + entity.id;
      if (save.claims.includes(claim)) return result(save, 'idle', '这个宝箱已经领取过了。');
      const payout = reward(next, entity);
      if (!payout) return result(save, 'blocked', '奖励数值超出了安全范围。');
      next.claims.push(claim);
      return changed(save, next, '开启' + entity.name + '，获得远征补给。', [Object.assign({}, payout, { type: 'chest' }), payout]);
    }
    if (command.type === 'travel') {
      if (entity.type !== 'portal' || !entity.targetIsland || !openedIslands(save).includes(entity.targetIsland)) return result(save, 'blocked', '修复本岛三处装置后，下一条航路才会开启。');
      const returnTrip = islands.findIndex(island => island.id === entity.targetIsland) < islands.findIndex(island => island.id === save.player.islandId);
      return changed(save, next, '航行抵达了新的岸边。', arrive(next, entity.targetIsland, returnTrip));
    }
    if (command.type === 'facility') {
      if (entity.type !== 'facility' || !CL.Facilities) return result(save, 'blocked', '装置尚未就绪。');
      let outcome;
      try {
        const state = next.world.facilities[entity.facilityId] || CL.Facilities.create(entity.facilityId);
        outcome = CL.Facilities.act(copy(state), copy(command.operation));
      } catch { return result(save, 'blocked', '这项装置操作无效。'); }
      if (!object(outcome) || !object(outcome.state) || outcome.state.id !== entity.facilityId) return result(save, 'blocked', '装置没有返回有效现场。');
      if (['blocked', 'bad', 'invalid', 'error'].includes(outcome.status)) return result(save, 'blocked', outcome.message || '这项操作暂时无法执行。');
      if (outcome.status === 'idle') return result(save, 'idle', outcome.message || '装置现场保持不变。');
      next.world.facilities[entity.facilityId] = copy(outcome.state);
      const events = [];
      if (!completed(save, entity.facilityId) && goal(outcome.state)) {
        const claim = 'repair:' + entity.facilityId;
        if (save.claims.includes(claim)) return result(save, 'blocked', '这项修复凭据已经存在。');
        next.world.completedFacilities.push(entity.facilityId);
        next.world.repairProofs[entity.facilityId] = copy(outcome.state);
        next.claims.push(claim);
        const payout = reward(next, entity);
        if (!payout) return result(save, 'blocked', '奖励数值超出了安全范围。');
        events.push(Object.assign({}, payout, { type: 'repair', facilityId: entity.facilityId }), payout);
      }
      events.push(...explore(next));
      return changed(save, next, outcome.message || '装置现场已更新。', events);
    }
    return result(save, 'blocked', '无法识别这条远征命令。');
  }

  function findPath(save, x, y) {
    const islandId = save.player.islandId;
    const island = islandById(islandId);
    if (!isWalkable(save, islandId, x, y)) return [];
    const start = save.player.y * island.width + save.player.x;
    const target = y * island.width + x;
    const queue = [start];
    const previous = new Map([[start, null]]);
    for (let cursor = 0; cursor < queue.length && !previous.has(target); cursor++) {
      const current = queue[cursor];
      for (const [direction, [dx, dy]] of Object.entries(directions)) {
        const nx = current % island.width + dx;
        const ny = Math.floor(current / island.width) + dy;
        const index = ny * island.width + nx;
        if (!previous.has(index) && isWalkable(save, islandId, nx, ny)) {
          previous.set(index, { index: current, direction });
          queue.push(index);
        }
      }
    }
    if (!previous.has(target)) return [];
    const result = [];
    let cursor = target;
    while (previous.get(cursor)) {
      const entry = previous.get(cursor);
      result.push(entry.direction);
      cursor = entry.index;
    }
    return result.reverse();
  }

  function radar(save, entities) {
    if (save.camp.workshop === 0) return '伙伴正在观察海岸。升级工坊后可以感应附近目标。';
    const candidates = entities.filter(entity => (entity.type === 'facility' && !entity.complete)
      || (entity.type === 'chest' && !entity.open && (entity.discovered || save.camp.workshop >= 2)));
    candidates.sort((a, b) => Math.abs(a.x - save.player.x) + Math.abs(a.y - save.player.y) - Math.abs(b.x - save.player.x) - Math.abs(b.y - save.player.y));
    const nearest = candidates[0];
    if (!nearest) return '这座岛的装置与补给已经全部找到了。';
    const distance = Math.abs(nearest.x - save.player.x) + Math.abs(nearest.y - save.player.y);
    const range = [0, 6, 12, 48][save.camp.workshop];
    if (distance > range) return '附近没有信号，沿着主路继续探索吧。';
    const dx = nearest.x - save.player.x;
    const dy = nearest.y - save.player.y;
    const direction = Math.abs(dx) >= Math.abs(dy) ? dx >= 0 ? '东' : '西' : dy >= 0 ? '南' : '北';
    return direction + '方约 ' + distance + ' 格有' + (nearest.hidden && !nearest.discovered ? '遗迹的微弱信号' : nearest.name) + '。';
  }

  function project(save) {
    const island = islandById(save.player.islandId);
    const explored = new Set(save.world.explored[island.id] || []);
    const entities = island.entities.map(entity => {
      const view = Object.assign(copy(entity), { discovered: explored.has(entity.y * island.width + entity.x) });
      if (entity.type === 'chest') view.open = save.claims.includes('chest:' + entity.id);
      if (entity.type === 'facility') view.complete = completed(save, entity.facilityId);
      if (entity.type === 'camp') view.level = save.camp[entity.buildingId];
      if (entity.type === 'portal') view.open = meets(save, entity.requires) && Boolean(entity.targetIsland && openedIslands(save).includes(entity.targetIsland));
      return view;
    });
    const pending = entities.find(entity => entity.type === 'facility' && !entity.complete);
    const ending = ids.every(id => completed(save, id));
    const objective = pending
      ? { title: '修复' + pending.name, body: '沿着小路靠近装置，完成真实现场目标；修好三处装置即可开启下一岛。' }
      : ending ? { title: '七岛信标全部点亮', body: '主线远征已完成。回到支路寻找遗迹密藏，收齐七张蓝图。' }
        : { title: '下一条航路已开放', body: '沿着东侧主路走到码头，乘船前往下一座浮岛。' };
    let level = 1;
    data.xpThresholds.forEach((threshold, index) => { if (save.player.xp >= threshold) level = index + 1; });
    const companionStyles = Object.values(data.companionStyles).map(style => Object.assign(copy(style), { unlocked: !style.blueprintId || save.bag[style.blueprintId] > 0 }));
    const companionStyle = companionStyles.find(style => style.id === save.settings.companionStyle && style.unlocked) || companionStyles[0];
    return { island: copy(island), entities, level, vision: vision(save), adjacent: entities.filter(entity => adjacent(save, entity) && entity.discovered),
      objective, openedIslands: openedIslands(save), radar: radar(save, entities), ending,
      companionStyles, companionStyle: copy(companionStyle), playerTitle: companionStyle.title };
  }

  // 校验经济时只从领取凭据和已购配方重算，避免字段各自合法却能重复获奖。
  function economy(claims, camp, explored = {}) {
    const result = { coins: 0, xp: 0, score: 0, bag: Object.fromEntries(Object.keys(data.items).map(id => [id, 0])) };
    for (const island of islands) {
      const seen = new Set(explored[island.id] || []);
      result.score += island.entities.filter(entity => seen.has(entity.y * island.width + entity.x)).length * data.discoveryScore;
    }
    for (const claim of claims) {
      const entity = claim.startsWith('repair:') ? facilityEntities.find(entry => entry.facilityId === claim.slice(7))
        : claim.startsWith('chest:') ? islands.flatMap(island => island.entities).find(entry => entry.type === 'chest' && entry.id === claim.slice(6)) : null;
      if (!entity) return null;
      const payout = data.rewardFor(entity);
      result.coins += payout.coins;
      result.xp += payout.xp;
      result.score += payout.score;
      for (const [id, count] of Object.entries(payout.items)) result.bag[id] += count;
    }
    for (const id of Object.keys(data.upgrades)) {
      if (!integer(camp[id]) || camp[id] > data.upgrades[id].maxLevel) return null;
      for (let level = 0; level < camp[id]; level++) {
        const cost = data.upgrades[id].costs[level];
        result.coins -= cost.coins;
        for (const [item, count] of Object.entries(cost.items)) result.bag[item] -= count;
      }
    }
    return [result.coins, result.xp, result.score, ...Object.values(result.bag)].every(integer) ? result : null;
  }

  CL.World = Object.freeze({ create, reduce, project, findPath, isWalkable, completed, openedIslands, economy, explore,
    normalizeKnowledge: knowledge, facilityIds: Object.freeze(ids.slice()) });
})(globalThis);
