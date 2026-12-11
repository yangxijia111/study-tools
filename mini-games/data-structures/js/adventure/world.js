(function (window) {
  'use strict';

  const G = window.G = window.G || {};
  const data = G.ExplorationContent;
  const copy = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value));
  const own = (value, key) => value !== null && typeof value === 'object' && Object.prototype.hasOwnProperty.call(value, key);
  const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  const integer = value => Number.isSafeInteger(value) && value >= 0;
  const directions = Object.freeze({ up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] });
  const districts = data.districts;
  const districtById = id => districts.find(district => district.id === id);
  const allEntities = districts.flatMap(district => district.entities.map(entity => ({ districtId: district.id, entity })));
  const facilityEntities = allEntities.filter(entry => entry.entity.type === 'facility');
  const facilityIds = facilityEntities.map(entry => entry.entity.facilityId);
  const itemIds = Object.keys(data.items);
  const buildingIds = Object.keys(data.upgrades);
  const knownDistrictIds = new Set(districts.map(district => district.id));
  const knownFacilityIds = new Set(facilityIds);

  function goal(state) {
    try { return Boolean(G.ExplorationFacilities && G.ExplorationFacilities.goal(copy(state)) === true); }
    catch { return false; }
  }

  function completed(save, id) {
    if (!object(save) || !object(save.world) || !Array.isArray(save.world.completedFacilities)
      || !save.world.completedFacilities.includes(id)) return false;
    const proof = save.world.repairProofs && save.world.repairProofs[id];
    const current = save.world.facilities && save.world.facilities[id];
    return goal(proof) || goal(current);
  }

  function meets(save, requirements) {
    return Array.isArray(requirements) && requirements.every(id => completed(save, id));
  }

  function openedDistricts(save) {
    const opened = [districts[0].id];
    for (let index = 1; index < districts.length; index++) {
      const previous = districts[index - 1];
      const required = previous.entities.filter(entity => entity.type === 'facility').map(entity => entity.facilityId);
      if (!required.every(id => completed(save, id))) break;
      opened.push(districts[index].id);
    }
    return opened;
  }

  function isWalkable(save, districtId, x, y) {
    const district = districtById(districtId);
    if (!district || !Number.isSafeInteger(x) || !Number.isSafeInteger(y)
      || x < 0 || y < 0 || x >= district.width || y >= district.height) return false;
    if (!'.:='.includes(district.tiles[y][x])) return false;
    if (district.gates.some(gate => gate.cells.some(cell => cell.x === x && cell.y === y) && !meets(save, gate.requires))) return false;
    if (district.entities.some(entity => entity.x === x && entity.y === y)) return false;
    return true;
  }

  function normalizeKnowledge(raw) {
    const records = Object.create(null);
    if (!object(raw)) return { records: {} };
    const source = object(raw.records) ? raw.records : raw;
    for (const district of districts) {
      const id = district.id;
      const record = source[id];
      if (!object(record) || !Number.isSafeInteger(record.stars) || record.stars < 1 || record.stars > 3) continue;
      const bestScore = Number.isSafeInteger(record.bestScore) && record.bestScore >= 0 && record.bestScore <= 999999 ? record.bestScore : 0;
      const bestCombo = Number.isSafeInteger(record.bestCombo) && record.bestCombo >= 0 && record.bestCombo <= 999 ? record.bestCombo : 0;
      records[id] = { stars: record.stars, bestScore, bestCombo };
    }
    return { records: copy(records) };
  }

  function create(options = {}) {
    const settings = object(options.settings) ? options.settings : {};
    const save = {
      version: 1, worldVersion: 1, revision: 0,
      settings: {
        motion: settings.motion === 'reduced' ? 'reduced' : 'system',
        sound: typeof settings.sound === 'boolean' ? settings.sound : false,
        companionStyle: 'copper'
      },
      knowledge: normalizeKnowledge(options.knowledge),
      player: { districtId: districts[0].id, x: districts[0].spawn.x, y: districts[0].spawn.y, facing: 'down', xp: 0, score: 0 },
      coins: 0,
      bag: Object.fromEntries(itemIds.map(id => [id, 0])),
      camp: { beacon: 0, workshop: 0, dock: 0 },
      claims: [],
      world: { visited: [districts[0].id], explored: {}, completedFacilities: [], facilities: {}, repairProofs: {} }
    };
    return explore(save).state;
  }

  function currentEntity(save, id) {
    const district = districtById(save && save.player && save.player.districtId);
    return district && district.entities.find(entity => entity.id === id);
  }

  function adjacent(save, entity) {
    return Boolean(entity && Math.abs(entity.x - save.player.x) + Math.abs(entity.y - save.player.y) === 1);
  }

  function usable(save, entity) {
    return Boolean(entity && adjacent(save, entity) && meets(save, entity.requires || []));
  }

  function result(save, status, message, events = []) {
    return { state: copy(save), status, message, events: copy(events) };
  }

  function changed(before, next, message, events = []) {
    if (JSON.stringify(before) === JSON.stringify(next)) return result(before, 'idle', message, events);
    if (!integer(before.revision) || before.revision >= Number.MAX_SAFE_INTEGER || !integer(next.player.score)) {
      return result(before, 'blocked', '存档数值已达到安全范围上限。');
    }
    next.revision = before.revision + 1;
    return result(next, 'ok', message, events);
  }

  function discoveryScore(explored) {
    let score = 0;
    for (const district of districts) {
      const seen = new Set(Array.isArray(explored[district.id]) ? explored[district.id] : []);
      score += district.entities.filter(entity => seen.has(entity.y * district.width + entity.x)).length * data.discoveryScore;
    }
    return score;
  }

  function explore(save) {
    const next = copy(save);
    const district = districtById(next && next.player && next.player.districtId);
    if (!district || !object(next.world) || !object(next.world.explored) || !integer(next.player.x) || !integer(next.player.y)) {
      return { state: copy(save), events: [] };
    }
    const previous = new Set(Array.isArray(next.world.explored[district.id]) ? next.world.explored[district.id] : []);
    const seen = new Set(previous);
    const radius = 4 + (integer(next.camp && next.camp.beacon) ? next.camp.beacon : 0);
    for (let y = Math.max(0, next.player.y - radius); y <= Math.min(district.height - 1, next.player.y + radius); y++) {
      for (let x = Math.max(0, next.player.x - radius); x <= Math.min(district.width - 1, next.player.x + radius); x++) {
        if (Math.abs(x - next.player.x) + Math.abs(y - next.player.y) <= radius) seen.add(y * district.width + x);
      }
    }
    next.world.explored[district.id] = [...seen].sort((a, b) => a - b);
    const discovered = district.entities.filter(entity => {
      const cell = entity.y * district.width + entity.x;
      return !previous.has(cell) && seen.has(cell);
    });
    const totals = economy(next.claims, next.camp, next.world.explored);
    if (totals) next.player.score = totals.score;
    const events = discovered.map(entity => ({
      type: 'reward', kind: 'discovery', id: entity.id, name: '发现' + entity.name,
      xp: 0, coins: 0, score: data.discoveryScore, items: {}
    }));
    return { state: next, events };
  }

  function addReward(save, entity) {
    const payout = data.rewardFor(entity);
    if (!payout || !integer(save.coins + payout.coins) || !integer(save.player.xp + payout.xp)
      || !integer(save.player.score + payout.score)) return null;
    for (const [id, count] of Object.entries(payout.items)) {
      if (!own(data.items, id) || !integer(count) || !integer((save.bag[id] || 0) + count)) return null;
    }
    save.coins += payout.coins;
    save.player.xp += payout.xp;
    save.player.score += payout.score;
    for (const [id, count] of Object.entries(payout.items)) save.bag[id] = (save.bag[id] || 0) + count;
    return Object.assign({ type: entity.type === 'facility' ? 'repair' : 'chest', id: entity.id, name: entity.name }, copy(payout));
  }

  function landingNear(district, fromDistrictId) {
    const sourceIndex = districts.findIndex(entry => entry.id === fromDistrictId);
    const targetIndex = districts.findIndex(entry => entry.id === district.id);
    let portal = district.entities.find(entity => entity.type === 'portal' && entity.targetDistrict === fromDistrictId);
    if (!portal) {
      const stationId = sourceIndex < targetIndex ? district.id + '-portal-in' : district.id + '-portal-out';
      portal = district.entities.find(entity => entity.id === stationId);
    }
    if (!portal) return copy(district.spawn);
    const offsets = [[-1, 0], [1, 0], [0, -1], [0, 1]];
    for (const [dx, dy] of offsets) {
      const x = portal.x + dx;
      const y = portal.y + dy;
      if (x >= 0 && y >= 0 && x < district.width && y < district.height
        && '.:='.includes(district.tiles[y][x]) && !district.entities.some(entity => entity.x === x && entity.y === y)) return { x, y };
    }
    return copy(district.spawn);
  }

  function arrive(save, districtId, fromDistrictId, stationLanding) {
    const district = districtById(districtId);
    const position = stationLanding ? landingNear(district, fromDistrictId) : copy(district.spawn);
    save.player.districtId = districtId;
    save.player.x = position.x;
    save.player.y = position.y;
    save.player.facing = 'down';
    if (!save.world.visited.includes(districtId)) save.world.visited.push(districtId);
    const discovery = explore(save);
    Object.assign(save, discovery.state);
    return [{ type: 'travel', id: districtId, districtId, name: district.name, xp: 0, coins: 0, score: 0, items: {} }, ...discovery.events];
  }

  function reduce(save, command) {
    if (!object(save) || !object(save.player) || !object(save.world)) return result(save, 'blocked', '世界快照无效。');
    if (!object(command) || typeof command.type !== 'string') return result(save, 'blocked', '无法识别这条城市命令。');
    let next;
    try { next = copy(save); } catch { return result(save, 'blocked', '城市快照无法复制。'); }

    if (command.type === 'move') {
      if (!own(directions, command.direction)) return result(save, 'blocked', '请选择上、下、左或右。');
      const [dx, dy] = directions[command.direction];
      const x = save.player.x + dx;
      const y = save.player.y + dy;
      if (!isWalkable(save, save.player.districtId, x, y)) return result(save, 'blocked', '前方是运河、建筑、实体或尚未修好的桥。');
      next.player.x = x; next.player.y = y; next.player.facing = command.direction;
      const discovery = explore(next);
      return changed(save, discovery.state, '沿着街道前进了一格。', discovery.events);
    }

    if (command.type === 'setSettings') {
      if ((own(command, 'motion') && !['system', 'reduced'].includes(command.motion))
        || (own(command, 'sound') && typeof command.sound !== 'boolean')) return result(save, 'blocked', '设置值无效。');
      if (own(command, 'companionStyle')) {
        const style = own(data.companionStyles, command.companionStyle) ? data.companionStyles[command.companionStyle] : null;
        if (!style || (style.blueprintId && (!integer(save.bag[style.blueprintId]) || save.bag[style.blueprintId] < 1))) {
          return result(save, 'blocked', '找到对应街区的隐藏图纸后，才能装备这套涂装与称号。');
        }
        next.settings.companionStyle = style.id;
      }
      if (own(command, 'motion')) next.settings.motion = command.motion;
      if (own(command, 'sound')) next.settings.sound = command.sound;
      return changed(save, next, '城市设置已更新。');
    }

    if (command.type === 'fastTravel') {
      if (save.camp.dock < 1) return result(save, 'blocked', '先在首区升级电车站。');
      const canVisit = save.camp.dock >= 2 ? openedDistricts(save) : save.world.visited;
      if (!knownDistrictIds.has(command.districtId) || !canVisit.includes(command.districtId)) return result(save, 'blocked', '电车只通向已访问或当前等级已开放的街区。');
      if (command.districtId === save.player.districtId) return result(save, 'idle', '你已经在这个街区。');
      const events = arrive(next, command.districtId, save.player.districtId, save.camp.dock >= 3);
      return changed(save, next, '电车已抵达目标街区。', events);
    }

    if (command.type === 'upgradeCamp') {
      if (!own(data.upgrades, command.buildingId)) return result(save, 'blocked', '找不到这座营地建筑。');
      const district = districtById(save.player.districtId);
      const entity = district && district.entities.find(entry => entry.type === 'camp' && entry.buildingId === command.buildingId);
      if (!usable(save, entity)) return result(save, 'blocked', '请先回到首区并走到对应营地建筑旁。');
      if (command.expectedRevision !== save.revision) return result(save, 'blocked', '建设面板已过期，请读取最新的升级配方。');
      const definition = data.upgrades[command.buildingId];
      const level = save.camp[command.buildingId];
      if (!integer(level) || command.targetLevel !== level + 1 || level >= definition.maxLevel) return result(save, 'blocked', '建筑等级已改变，不能跳级或重复升级。');
      const cost = definition.costs[level];
      if (save.coins < cost.coins || Object.entries(cost.items).some(([id, count]) => !integer(save.bag[id]) || save.bag[id] < count)) {
        return result(save, 'blocked', '城市币或升级材料不足，继续探索即可收集。');
      }
      next.coins -= cost.coins;
      for (const [id, count] of Object.entries(cost.items)) next.bag[id] -= count;
      next.camp[command.buildingId] = command.targetLevel;
      const discovery = explore(next);
      const itemCost = Object.fromEntries(Object.entries(cost.items).map(([id, count]) => [id, -count]));
      const event = { type: 'upgrade', id: entity.id, buildingId: command.buildingId, name: definition.name,
        level: command.targetLevel, xp: 0, coins: -cost.coins, score: 0, items: itemCost };
      return changed(save, discovery.state, definition.name + '升级完成：' + definition.effects[level] + '。', [event, ...discovery.events]);
    }

    const entity = currentEntity(save, command.targetId);
    if (!entity || !usable(save, entity)) return result(save, 'blocked', '请走到目标旁边，并先修好沿途要求的设施。');
    if (command.type === 'interact') {
      return result(save, 'ok', '正在查看' + entity.name + '。', [{ type: entity.type, id: entity.id, name: entity.name }]);
    }

    if (command.type === 'claimChest') {
      if (entity.type !== 'chest') return result(save, 'blocked', '这里没有可开启的宝箱。');
      const claim = 'chest:' + entity.id;
      if (save.claims.includes(claim)) return result(save, 'idle', '这个补给箱已经领取过了。');
      const event = addReward(next, entity);
      if (!event) return result(save, 'blocked', '奖励数值超出了安全范围。');
      next.claims.push(claim);
      return changed(save, next, '开启' + entity.name + '，收到城区补给。', [event]);
    }

    if (command.type === 'travel') {
      if (entity.type !== 'portal' || !entity.targetDistrict || !openedDistricts(save).includes(entity.targetDistrict)) {
        return result(save, 'blocked', '修复本区三处设施后，下一条电车线才会开放。');
      }
      const events = arrive(next, entity.targetDistrict, save.player.districtId, false);
      return changed(save, next, '电车抵达了新的街区。', events);
    }

    if (command.type === 'facility') {
      const facilities = G.ExplorationFacilities;
      if (entity.type !== 'facility' || !facilities || typeof facilities.create !== 'function' || typeof facilities.act !== 'function') {
        return result(save, 'blocked', '设施操作模块尚未就绪。');
      }
      let outcome;
      try {
        const initial = own(next.world.facilities, entity.facilityId) ? copy(next.world.facilities[entity.facilityId]) : facilities.create(entity.facilityId);
        outcome = facilities.act(copy(initial), copy(command.operation));
      } catch { return result(save, 'blocked', '这项设施操作无效。'); }
      if (!object(outcome) || !object(outcome.state) || outcome.state.id !== entity.facilityId) return result(save, 'blocked', '设施未返回有效现场。');
      if (['blocked', 'bad', 'invalid', 'error'].includes(outcome.status)) return result(save, 'blocked', outcome.message || '这项操作暂时无法执行。');
      if (outcome.status === 'idle') return result(save, 'idle', outcome.message || '设施现场保持不变。');
      if (outcome.status !== 'ok') return result(save, 'blocked', '设施未确认这项操作。');
      try { next.world.facilities[entity.facilityId] = copy(outcome.state); }
      catch { return result(save, 'blocked', '设施现场无法安全保存。'); }
      const events = [];
      if (!completed(save, entity.facilityId) && goal(outcome.state)) {
        const claim = 'repair:' + entity.facilityId;
        if (save.claims.includes(claim)) return result(save, 'blocked', '设施修复凭据已存在。');
        next.world.completedFacilities.push(entity.facilityId);
        next.world.repairProofs[entity.facilityId] = copy(outcome.state);
        next.claims.push(claim);
        const reward = addReward(next, entity);
        if (!reward) return result(save, 'blocked', '奖励数值超出了安全范围。');
        events.push(reward);
      }
      const discovery = explore(next);
      events.push(...discovery.events);
      return changed(save, discovery.state, outcome.message || '设施现场已更新。', events);
    }
    return result(save, 'blocked', '无法识别这条城市命令。');
  }

  function findPath(save, x, y, districtId) {
    const id = districtId || (save && save.player && save.player.districtId);
    const district = districtById(id);
    if (!district || !Number.isSafeInteger(x) || !Number.isSafeInteger(y) || !isWalkable(save, id, x, y)) return [];
    const startX = save.player.x;
    const startY = save.player.y;
    if (!Number.isSafeInteger(startX) || !Number.isSafeInteger(startY) || !isWalkable(save, id, startX, startY)) return [];
    if (startX === x && startY === y) return [];
    const start = startY * district.width + startX;
    const target = y * district.width + x;
    const queue = [start];
    const previous = new Map([[start, null]]);
    for (let cursor = 0; cursor < queue.length && !previous.has(target); cursor++) {
      const current = queue[cursor];
      for (const [direction, [dx, dy]] of Object.entries(directions)) {
        const nx = current % district.width + dx;
        const ny = Math.floor(current / district.width) + dy;
        const index = ny * district.width + nx;
        if (!previous.has(index) && isWalkable(save, id, nx, ny)) {
          previous.set(index, { index: current, direction });
          queue.push(index);
        }
      }
    }
    if (!previous.has(target)) return [];
    const route = [];
    let cursor = target;
    while (previous.get(cursor)) {
      const entry = previous.get(cursor);
      route.push(entry.direction);
      cursor = entry.index;
    }
    return route.reverse();
  }

  function radar(save, entities) {
    const level = save.camp.workshop;
    if (level === 0) return '伙伴正在观察街区；升级伙伴工坊后可感应补给与设施。';
    const candidates = entities.filter(entity => (entity.type === 'facility' && !entity.complete)
      || (entity.type === 'chest' && !entity.open && (entity.discovered || level >= 2)));
    candidates.sort((a, b) => Math.abs(a.x - save.player.x) + Math.abs(a.y - save.player.y)
      - Math.abs(b.x - save.player.x) - Math.abs(b.y - save.player.y));
    const nearest = candidates[0];
    if (!nearest) return '本区已发现的设施和补给都已处理。';
    const distance = Math.abs(nearest.x - save.player.x) + Math.abs(nearest.y - save.player.y);
    const range = [0, 6, 12, Number.MAX_SAFE_INTEGER][level];
    if (distance > range) return '暂时没有近处信号，沿主街继续探索。';
    const dx = nearest.x - save.player.x;
    const dy = nearest.y - save.player.y;
    const direction = Math.abs(dx) >= Math.abs(dy) ? dx >= 0 ? '东' : '西' : dy >= 0 ? '南' : '北';
    if (nearest.hidden && !nearest.discovered) return direction + '方约 ' + distance + ' 格有一处隐巷微弱信号。';
    return direction + '方约 ' + distance + ' 格有' + nearest.name + '。';
  }

  function project(save) {
    const district = districtById(save.player.districtId) || districts[0];
    const explored = new Set(Array.isArray(save.world.explored[district.id]) ? save.world.explored[district.id] : []);
    const entities = district.entities.map(entity => {
      const view = Object.assign(copy(entity), { discovered: explored.has(entity.y * district.width + entity.x) });
      if (entity.type === 'chest') view.open = save.claims.includes('chest:' + entity.id);
      if (entity.type === 'facility') view.complete = completed(save, entity.facilityId);
      if (entity.type === 'camp') view.level = save.camp[entity.buildingId];
      if (entity.type === 'portal') view.open = Boolean(entity.targetDistrict && openedDistricts(save).includes(entity.targetDistrict));
      return view;
    });
    const pending = entities.find(entity => entity.type === 'facility' && !entity.complete);
    const ending = facilityIds.every(id => completed(save, id));
    const nextDistrict = districtById(districts[districts.findIndex(entry => entry.id === district.id) + 1]?.id);
    const objective = pending
      ? { title: '修复' + pending.name, body: '靠近设施并完成真实现场目标。每区三项修复会打开两座桥，并接通下一街区。' }
      : ending
        ? { title: '数据城全面重启', body: '八区设施均已修复。继续搜寻隐巷密藏、升级营地或搭乘电车自由探索。' }
        : nextDistrict
          ? { title: '前往' + nextDistrict.name, body: '本区三项设施均已修复，沿东侧主街前往电车站。' }
          : { title: '继续探索数据城', body: '回访已开放街区，检查尚未完成的设施。' };
    let level = 1;
    data.xpThresholds.forEach((threshold, index) => { if (save.player.xp >= threshold) level = index + 1; });
    const styles = Object.values(data.companionStyles).map(style => Object.assign(copy(style), {
      unlocked: !style.blueprintId || save.bag[style.blueprintId] > 0
    }));
    const companionStyle = styles.find(style => style.id === save.settings.companionStyle && style.unlocked) || styles[0];
    return {
      district: copy(district), entities, level, vision: 4 + save.camp.beacon,
      adjacent: entities.filter(entity => adjacent(save, entity) && entity.discovered), objective,
      openedDistricts: openedDistricts(save), radar: radar(save, entities), ending,
      companionStyles: styles, companionStyle: copy(companionStyle), playerTitle: companionStyle.title
    };
  }

  function economy(claims, camp, explored = {}) {
    if (!Array.isArray(claims) || !object(camp) || !object(explored)) return null;
    const totals = { coins: 0, xp: 0, score: discoveryScore(explored), bag: Object.fromEntries(itemIds.map(id => [id, 0])) };
    const seenClaims = new Set();
    for (const claim of claims) {
      if (typeof claim !== 'string' || seenClaims.has(claim)) return null;
      seenClaims.add(claim);
      let entity = null;
      if (claim.startsWith('repair:')) entity = facilityEntities.find(entry => entry.entity.facilityId === claim.slice(7))?.entity;
      else if (claim.startsWith('chest:')) entity = allEntities.find(entry => entry.entity.type === 'chest' && entry.entity.id === claim.slice(6))?.entity;
      if (!entity) return null;
      const payout = data.rewardFor(entity);
      if (!payout) return null;
      totals.coins += payout.coins; totals.xp += payout.xp; totals.score += payout.score;
      for (const [id, count] of Object.entries(payout.items)) {
        if (!own(totals.bag, id)) return null;
        totals.bag[id] += count;
      }
    }
    for (const id of buildingIds) {
      if (!integer(camp[id]) || camp[id] > data.upgrades[id].maxLevel) return null;
      for (let level = 0; level < camp[id]; level++) {
        const cost = data.upgrades[id].costs[level];
        totals.coins -= cost.coins;
        for (const [item, count] of Object.entries(cost.items)) totals.bag[item] -= count;
      }
    }
    if (!integer(totals.coins) || !integer(totals.xp) || !integer(totals.score)
      || Object.values(totals.bag).some(value => !integer(value))) return null;
    return copy(totals);
  }

  G.ExplorationWorld = Object.freeze({
    create, reduce, project, findPath, isWalkable, completed, openedDistricts, economy, explore,
    normalizeKnowledge, facilityIds: Object.freeze(facilityIds.slice())
  });
})(globalThis.window || globalThis);
