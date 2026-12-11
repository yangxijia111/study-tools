'use strict';

(function (G) {
  const $ = selector => document.querySelector(selector);
  const esc = value => G.esc(value ?? '');
  const Content = G.ExplorationContent;
  const World = G.ExplorationWorld;
  const Facilities = G.ExplorationFacilities;
  const TILE = 56;
  const directions = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', w: 'up', s: 'down', a: 'left', d: 'right' };
  const notes = {
    array: '顺序表的有效元素连续存放，下标从 0 开始。插入需要把后续元素向后搬，删除后要紧凑前移；长度与容量是两个不同的量。',
    linkedlist: '链表用引用连接节点。先保留后继，再修改连接；摘链不等于释放，仍被引用的节点不能回收。暂存节点还不属于从头节点可达的队伍。',
    stack: '栈只在栈顶出入，最后放进去的先取出。回溯按来路反向返回；括号匹配要求右括号与当前栈顶配对，不能跳过栈顶。',
    queue: '循环队列按 FIFO 处理。本城采用留一空位法：front = rear 为空，(rear + 1) % max = front 为满，可用容量比数组长度少一。',
    tree: '一般二叉树的节点最多有左右两个孩子，每个孩子只能有一个父节点，连接不能成环。前、中、后序由访问根节点的时机区分；中序不保证数值有序。',
    graph: 'BFS 在发现节点时立即标记并入队，避免同一节点反复入队。无权图中按层找到最少边数；存在多条等长最短路线时，每条都可能正确。',
    hash: '哈希表先计算起始槽，再沿探测序列寻找键。未使用空槽可终止查询，墓碑需要继续探测；墓碑可以复用，最多检查一圈。',
    heap: '最小堆的每个父节点优先级不大于孩子。插入从末尾上浮，派单取根并用尾元素补根，再选择较小孩子下沉；同优先级不承诺先来先出。'
  };
  const sprite = (name, extra = '') => `<span class="sprite sprite--${esc(name)}${extra ? ' ' + esc(extra) : ''}" aria-hidden="true"></span>`;
  const button = (action, label, extra = '', primary = false) => `<button type="button" class="btn${primary ? ' btn-gold' : ''}" data-action="${esc(action)}" ${extra}>${esc(label)}</button>`;
  let storage;
  try { storage = window.localStorage; }
  catch { storage = { getItem() { throw new Error('浏览器存储不可用'); }, setItem() { throw new Error('浏览器存储不可用'); } }; }
  const store = G.ExplorationStore.open(storage);
  let save = store.snapshot();
  let projection = World.project(save);
  let districtId = null;
  let panel = null;
  let panelGeneration = 0;
  let previousFocus = null;
  let route = [];
  let routeTimer = null;
  let routeTarget = null;
  let heldDirection = null;
  let heldTimer = null;
  let walkingTimer = null;
  let toastTimer = null;
  let camera = { x: 0, y: 0 };
  let feedback = null;
  let activeTool = null;
  let showHint = false;
  let endingShown = Boolean(projection.ending);
  const drafts = new Map();
  const entityNodes = new Map();
  const fogNodes = [];
  const viewport = $('#world-viewport');
  const root = $('#panel-root');
  const playerNode = $('#player');
  const sceneNode = $('#world-scene');
  const shell = $('.game-shell');

  function text(selector, value) {
    const node = $(selector);
    const next = String(value ?? '');
    if (node.textContent !== next) node.textContent = next;
  }
  function completed(id) { return World.completed(save, id); }
  function entityById(id) { return projection.district.entities.find(entity => entity.id === id); }
  function isNear(entity) { return Boolean(entity && Math.abs(save.player.x - entity.x) + Math.abs(save.player.y - entity.y) === 1); }
  function gateOpen(gate) { return (gate.requires || []).every(completed); }
  function tileAt(district, x, y) { return district.tiles[y]?.[x] || '~'; }
  function itemName(id) { return Content.items[id]?.name || id; }
  function hue(color) {
    if (!/^#[0-9a-f]{6}$/i.test(color || '')) return 0;
    const [r, g, b] = color.slice(1).match(/.{2}/g).map(value => parseInt(value, 16));
    return Math.atan2(Math.sqrt(3) * (g - b), 2 * r - g - b) * 180 / Math.PI - 32;
  }
  function companionPortrait() { return sprite(save.camp.workshop ? 'companion-up' : 'companion', 'companion-look'); }

  function toast(message, kind = 'ok') {
    if (!message) return;
    const node = $('#toast');
    node.textContent = message;
    node.dataset.kind = kind;
    node.hidden = false;
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => { node.hidden = true; }, 4200);
    text('#announcer', message);
  }
  function playSound(kind) {
    if (!save.settings.sound) return;
    G.Sfx.configure({ volume: 35, muted: false });
    G.Sfx.play(kind === 'repair' || kind === 'chest' || kind === 'upgrade' ? 'win' : 'click');
  }
  function particles() {
    if (save.settings.motion === 'reduced' || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const node = $('#particles');
    node.innerHTML = Array.from({ length: 16 }, (_, index) => `<i style="--dx:${Math.round(Math.cos(index * 2.4) * (80 + index * 8))}px;--dy:${Math.round(Math.sin(index * 2.4) * 170)}px;background:${index % 3 ? '#e9c078' : '#b9d5a5'};animation-delay:${index % 4 * .025}s"></i>`).join('');
    window.setTimeout(() => node.replaceChildren(), 1200);
  }
  function entitySprite(entity) {
    if (entity.type === 'facility') return `machine-${entity.facilityId.split('-')[0]}${completed(entity.facilityId) ? '-on' : ''}`;
    if (entity.type === 'chest') return save.claims.includes(`chest:${entity.id}`) ? 'chest-open' : 'chest';
    if (entity.type === 'npc') return 'npc';
    if (entity.type === 'portal') return (entity.requires || []).every(completed) ? 'portal-on' : 'portal';
    if (entity.type === 'training') return 'training';
    if (entity.type === 'camp') {
      if (entity.buildingId === 'beacon') return save.camp.beacon ? 'beacon-on' : 'beacon';
      if (entity.buildingId === 'workshop') return save.camp.workshop ? 'workshop-up' : 'workshop';
      return 'dock';
    }
    return 'sign';
  }

  function buildDistrict(district) {
    districtId = district.id;
    entityNodes.clear(); fogNodes.length = 0;
    sceneNode.style.width = `${district.width * TILE}px`;
    sceneNode.style.height = `${district.height * TILE}px`;
    viewport.style.setProperty('--sea', district.theme.water);
    viewport.style.setProperty('--ground', district.theme.ground);
    const terrain = [];
    const decor = [];
    const fog = [];
    const land = (x, y) => x >= 0 && x < district.width && y >= 0 && y < district.height && tileAt(district, x, y) !== '~';
    for (let y = 0; y < district.height; y++) for (let x = 0; x < district.width; x++) {
      const tile = tileAt(district, x, y);
      const position = `left:${x * TILE}px;top:${y * TILE}px`;
      if (tile !== '~') {
        const kind = tile === '=' ? 'path' : tile === ':' ? 'garden' : tile === '#' ? 'building' : 'grass';
        const edges = `${!land(x, y + 1) ? ' tile--edge-s' : ''}${!land(x, y - 1) ? ' tile--edge-n' : ''}${!land(x + 1, y) ? ' tile--edge-e' : ''}${!land(x - 1, y) ? ' tile--edge-w' : ''}`;
        terrain.push(`<div class="tile tile--${kind}${edges}" style="${position}"></div>`);
        if (tile === '#') {
          const art = district.id === 'tree' ? 'tree' : (x * 3 + y) % 5 === 0 ? 'tree' : 'building';
          decor.push(`<div class="decoration" style="left:${x * TILE - 4}px;top:${y * TILE - 16}px;z-index:${100 + y}">${sprite(art)}</div>`);
        } else if (!district.entities.some(entity => entity.x === x && entity.y === y) && tile !== '=' && (x * 13 + y * 7) % 19 === 0) {
          decor.push(`<div class="decoration" style="left:${x * TILE - 4}px;top:${y * TILE - 14}px;z-index:2;opacity:.8">${sprite(tile === ':' ? 'flower' : 'lamp')}</div>`);
        }
      }
      fog.push(`<div class="fog-tile" style="${position}"></div>`);
    }
    $('#terrain-layer').innerHTML = terrain.join('');
    $('#decor-layer').innerHTML = decor.join('');
    $('#gate-layer').innerHTML = district.gates.flatMap(gate => gate.cells.map(cell => `<div class="tile tile--gate" data-gate="${esc(gate.id)}" style="left:${cell.x * TILE}px;top:${cell.y * TILE}px"></div>`)).join('');
    $('#entity-layer').innerHTML = district.entities.map(entity => `<button type="button" class="world-entity" data-entity="${esc(entity.id)}" aria-label="${esc(entity.name)}" style="left:${entity.x * TILE - 4}px;top:${entity.y * TILE - 16}px;z-index:${100 + entity.y}" hidden>${sprite(entitySprite(entity))}<span class="entity-marker" aria-hidden="true"></span><span class="entity-label">${esc(entity.name)}</span></button>`).join('');
    $('#entity-layer').querySelectorAll('[data-entity]').forEach(node => entityNodes.set(node.dataset.entity, node));
    $('#fog-layer').innerHTML = fog.join('');
    fogNodes.push(...$('#fog-layer').children);
    $('#fog-layer').style.zIndex = '800';
  }
  function updateCamera() {
    const rect = viewport.getBoundingClientRect();
    const width = rect.width || window.innerWidth || 1280;
    const height = rect.height || Math.max(350, window.innerHeight - 114);
    const focusX = panel && width > 820 ? width * .26 : width * .5;
    const focusY = width <= 820 && panel ? height * .22 : height * .51;
    const clamp = (target, total, visible) => Math.max(visible * .5 - total, Math.min(visible * .5, target));
    camera = { x: clamp(focusX - (save.player.x + .5) * TILE, projection.district.width * TILE, width), y: clamp(focusY - (save.player.y + .5) * TILE, projection.district.height * TILE, height) };
    sceneNode.style.transform = `translate(${camera.x}px,${camera.y}px)`;
  }
  function mapDrawing() {
    const district = projection.district;
    const explored = new Set(save.world.explored[district.id] || []);
    const colors = { '.': district.theme.ground, ':': '#b1bf8f', '=': '#c7bb92', '#': '#56776c' };
    let html = '<rect width="280" height="200" fill="#204751"/>';
    for (let y = 0; y < district.height; y++) for (let x = 0; x < district.width; x++) if (explored.has(y * district.width + x) && colors[tileAt(district, x, y)]) html += `<rect x="${x * 10}" y="${y * 10}" width="10" height="10" fill="${colors[tileAt(district, x, y)]}"/>`;
    for (const gate of district.gates) if (gateOpen(gate)) for (const cell of gate.cells) html += `<rect x="${cell.x * 10}" y="${cell.y * 10}" width="10" height="10" fill="#e0c282"/>`;
    for (const entity of projection.entities) if (entity.discovered !== false && explored.has(entity.y * district.width + entity.x)) html += `<rect x="${entity.x * 10 + 2}" y="${entity.y * 10 + 2}" width="6" height="6" fill="${entity.type === 'chest' ? '#ebc273' : entity.type === 'facility' ? completed(entity.facilityId) ? '#c8e0a7' : '#ce926b' : '#e4e2b8'}"/>`;
    return html + `<circle cx="${save.player.x * 10 + 5}" cy="${save.player.y * 10 + 5}" r="6" fill="#ffe5a3" stroke="#2b5957" stroke-width="2"/>`;
  }
  function renderWorld() {
    save = store.snapshot(); projection = World.project(save);
    const district = projection.district;
    if (districtId !== district.id) buildDistrict(district);
    const level = projection.level || 1;
    const floor = Content.xpThresholds[level - 1] ?? Content.xpThresholds.at(-1);
    const next = Content.xpThresholds[level] ?? floor + 700;
    const percent = Math.max(0, Math.min(100, (save.player.xp - floor) / (next - floor) * 100));
    text('#player-level', `Lv. ${level}`);
    text('#player-rank', projection.playerTitle || '见习维护员');
    text('#player-score', save.player.score); text('#player-coins', save.coins);
    $('#xp-fill').style.width = `${percent}%`;
    $('.xp-track').setAttribute('aria-valuenow', String(Math.round(percent)));
    $('.xp-track').setAttribute('aria-valuetext', `等级 ${level}，累计经验 ${save.player.xp}`);
    document.documentElement.style.setProperty('--companion-hue', `${hue(projection.companionStyle?.color || '#b88347')}deg`);
    text('#district-index', `${String(Content.districts.findIndex(entry => entry.id === district.id) + 1).padStart(2, '0')} / 08`);
    text('#district-name', district.name); text('#district-subtitle', district.subtitle);
    text('#quest-title', projection.objective?.title || '继续探索城市');
    text('#quest-body', projection.objective?.body || '寻找设施、居民和支路，让城市恢复活力。');
    text('#facility-count', `${save.world.completedFacilities.length} / 24 修复`);
    const chests = save.claims.filter(id => id.startsWith('chest:')).length;
    text('#chest-count', `${chests} / 24 宝箱`);
    const explored = new Set(save.world.explored[district.id] || []);
    for (let index = 0; index < fogNodes.length; index++) {
      const x = index % district.width; const y = Math.floor(index / district.width);
      const visible = Math.abs(x - save.player.x) + Math.abs(y - save.player.y) <= projection.vision;
      const nextClass = visible ? 'fog-tile visible' : explored.has(index) ? 'fog-tile explored' : 'fog-tile';
      if (fogNodes[index].className !== nextClass) fogNodes[index].className = nextClass;
    }
    for (const entity of projection.entities) {
      const node = entityNodes.get(entity.id);
      if (!node) continue;
      node.hidden = entity.discovered === false || !explored.has(entity.y * district.width + entity.x);
      node.classList.toggle('near', isNear(entity));
      const done = entity.type === 'facility' && completed(entity.facilityId);
      const open = save.claims.includes(`chest:${entity.id}`);
      node.classList.toggle('complete', Boolean(done)); node.classList.toggle('open', open);
      const appearance = `sprite sprite--${entitySprite(entity)}`;
      if (node.firstElementChild.className !== appearance) node.firstElementChild.className = appearance;
      if (entity.type === 'camp') {
        node.dataset.level = String(save.camp[entity.buildingId] || 0);
        node.querySelector('.entity-label').textContent = `${entity.name} · Lv. ${node.dataset.level}`;
      }
      node.setAttribute('aria-label', `${entity.name}${open ? '，已开启' : done ? '，已修复' : ''}`);
    }
    for (const gate of district.gates) $('#gate-layer').querySelectorAll('[data-gate]').forEach(node => {
      if (node.dataset.gate === gate.id) node.className = `tile tile--gate ${gateOpen(gate) ? 'open' : 'closed'}`;
    });
    playerNode.style.transform = `translate(${save.player.x * TILE - 4}px,${save.player.y * TILE - 16}px)`;
    playerNode.style.zIndex = String(110 + save.player.y); playerNode.dataset.facing = save.player.facing;
    const buddy = $('#companion');
    buddy.style.transform = `translate(${save.player.x * TILE + 25}px,${save.player.y * TILE - 35}px)`;
    buddy.style.zIndex = String(111 + save.player.y);
    buddy.firstElementChild.className = `sprite sprite--${save.camp.workshop ? 'companion-up' : 'companion'} companion-look`;
    $('#companion-message').firstElementChild.className = buddy.firstElementChild.className;
    updateCamera();
    $('#minimap-svg').innerHTML = mapDrawing();
    const landCount = district.tiles.join('').split('').filter(tile => tile !== '~').length;
    const knownLand = [...explored].filter(index => tileAt(district, index % district.width, Math.floor(index / district.width)) !== '~').length;
    text('#explored-label', `探索 ${Math.round(knownLand / landCount * 100)}%`);
    const adjacent = projection.adjacent || [];
    const nearest = adjacent.find(entity => entity.type === 'facility' && !completed(entity.facilityId)) || adjacent.find(entity => entity.type === 'chest' && !save.claims.includes(`chest:${entity.id}`)) || adjacent[0];
    $('#interaction-bar').hidden = !nearest || Boolean(panel);
    if (nearest) {
      text('#interaction-name', nearest.name);
      text('#interaction-verb', nearest.type === 'chest' ? '查看宝箱' : nearest.type === 'facility' ? '操作装置' : nearest.type === 'portal' ? '乘坐电车' : nearest.type === 'camp' ? '建设升级' : nearest.type === 'training' ? '进入训练' : '交谈');
    }
    $('#nearby-list').innerHTML = adjacent.length ? adjacent.map(entity => `<button type="button" data-action="nearby" data-id="${esc(entity.id)}">${esc(entity.name)}</button>`).join('') : '<p>走近装置、居民或宝箱，就可以互动。</p>';
    const radar = typeof projection.radar === 'string' ? projection.radar : projection.radar?.message || '';
    text('#radar-text', radar);
    const buddyText = !save.world.completedFacilities.length ? '去铺板台试试。把板块排好，断桥就会变成可以走过的道路。' : !chests ? '桥面已经展开！走到桥后的补给箱旁，把奖励带回基地吧。' : !save.camp.workshop ? '有材料了！回伙伴工坊升级，我就能帮你寻找更远的目标。' : radar || (projection.ending ? '城市又流动起来了。还有支路与图纸，等着我们一起发现。' : '向导知道隐巷的位置。听听线索，再看看小地图上的街道。');
    text('#companion-text', buddyText);
    $('#companion-message').hidden = Boolean(panel) || Boolean(nearest) && window.innerWidth <= 820;
    document.documentElement.dataset.motion = save.settings.motion;
    const status = store.status();
    text('#save-status', status.protected ? `原档已保护 · ${status.reason}` : status.dirty || !status.writable ? `未保存 · ${status.reason || '可在设置重试'}` : '探索进度已自动保存');
    $('#save-status').dataset.ok = String(status.writable && !status.dirty);
    $('#save-status').title = status.reason || '位置、设施、探索、宝箱和成长保存在当前浏览器。';
    document.querySelectorAll('.topnav [data-action]').forEach(node => node.setAttribute('aria-pressed', String(panel?.kind === node.dataset.action)));
    if (projection.ending && !endingShown) { endingShown = true; toast('八区网络全部恢复！数据城重新连成了一座生机勃勃的城市。'); playSound('repair'); particles(); }
  }

  function dispatch(command, options = {}) {
    const before = save;
    const outcome = store.dispatch(command);
    renderWorld();
    if (command.type === 'facility') feedback = { status: outcome.status, message: outcome.message };
    if (outcome.status === 'blocked') { if (!options.quiet) toast(outcome.message, 'blocked'); return outcome; }
    if (command.type === 'facility') {
      if (save.world.completedFacilities.length > before.world.completedFacilities.length) { toast('修复成功！道路已永久连通，回街区看看变化吧。'); playSound('repair'); particles(); }
    } else if (command.type === 'claimChest' && save.claims.length > before.claims.length) {
      playSound('chest'); particles(); showReward(before, save, entityById(command.targetId)?.name || '探索宝箱');
    } else if (command.type === 'upgradeCamp' && save.revision !== before.revision) {
      toast(`${Content.upgrades[command.buildingId].name}升级成功，新的探索能力已生效。`); playSound('upgrade'); particles();
    } else if (save.player.districtId !== before.player.districtId) {
      stopMovement(); toast(`抵达${projection.district.name}。沿着街道，开始新一段探索。`);
    }
    return outcome;
  }
  function stopRoute() { window.clearTimeout(routeTimer); routeTimer = null; route = []; routeTarget = null; }
  function stopHeld() { heldDirection = null; window.clearInterval(heldTimer); heldTimer = null; playerNode.classList.remove('walking'); }
  function stopMovement() { stopRoute(); stopHeld(); }
  function step(direction, quiet = false) {
    if (panel) return false;
    const position = `${save.player.x},${save.player.y}`;
    const outcome = dispatch({ type: 'move', direction }, { quiet });
    const moved = position !== `${save.player.x},${save.player.y}`;
    if (moved) { playerNode.classList.add('walking'); window.clearTimeout(walkingTimer); walkingTimer = window.setTimeout(() => playerNode.classList.remove('walking'), 190); }
    return moved && outcome.status === 'ok';
  }
  function hold(direction) {
    if (panel || heldDirection === direction) return;
    stopRoute(); stopHeld(); heldDirection = direction;
    step(direction, true);
    heldTimer = window.setInterval(() => { if (!document.hidden && !panel && heldDirection) step(heldDirection, true); else stopHeld(); }, 155);
  }
  function walkPath(path, target = null) {
    stopMovement(); route = path.slice(); routeTarget = target;
    const tick = () => {
      if (panel || document.hidden) { stopRoute(); return; }
      if (!route.length) { const destination = routeTarget; stopRoute(); if (destination) openEntity(destination); return; }
      if (!step(route.shift(), true)) { stopRoute(); toast('前方暂时无法通行，先看看需要修复哪处设施。', 'blocked'); return; }
      routeTimer = window.setTimeout(tick, 155);
    };
    tick();
  }
  function goToEntity(entity) {
    if (!entity) return;
    if (isNear(entity)) { openEntity(entity.id); return; }
    let best = null;
    for (const [dx, dy] of [[0, 1], [-1, 0], [1, 0], [0, -1]]) {
      const x = entity.x + dx; const y = entity.y + dy;
      if (!World.isWalkable(save, save.player.districtId, x, y)) continue;
      const path = World.findPath(save, x, y);
      if (Array.isArray(path) && (path.length || x === save.player.x && y === save.player.y) && (best === null || path.length < best.length)) best = path;
    }
    if (best === null) { toast('通向这里的道路尚未连通。寻找附近的装置，让城市恢复运行。', 'blocked'); return; }
    walkPath(best, entity.id);
  }
  function interactNearest() {
    if (panel) return;
    const adjacent = projection.adjacent || [];
    const delta = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] }[save.player.facing] || [0, 1];
    const target = adjacent.find(entity => entity.x === save.player.x + delta[0] && entity.y === save.player.y + delta[1]) || adjacent.find(entity => entity.type === 'facility' && !completed(entity.facilityId)) || adjacent[0];
    if (target) openEntity(target.id); else toast('走近装置、居民或宝箱，再按 E 互动。');
  }
  function openEntity(id) {
    const entity = entityById(id);
    if (!entity) return;
    const outcome = dispatch({ type: 'interact', targetId: id });
    if (outcome.status === 'blocked') return;
    if (entity.type === 'chest') {
      if (save.claims.includes(`chest:${id}`)) { toast('宝箱已经打开，找到的材料和图纸还在背包里。'); return; }
      dispatch({ type: 'claimChest', targetId: id });
    } else if (entity.type === 'portal') dispatch({ type: 'travel', targetId: id });
    else if (entity.type === 'facility') { activeTool = null; showHint = false; feedback = null; openPanel('facility', { targetId: id }); }
    else if (entity.type === 'camp') openPanel('camp', { targetId: id });
    else if (entity.type === 'training') openPanel('training', { targetId: id });
    else openPanel('npc', { targetId: id });
  }

  function modal(title, eyebrow, content, wide = false) {
    return `<div class="panel-backdrop" data-action="close" aria-hidden="true"></div><section class="game-panel${wide ? ' wide' : ''}" role="dialog" aria-modal="true" aria-labelledby="panel-title" tabindex="-1"><header class="panel-header"><div><p class="panel-eyebrow">${esc(eyebrow)}</p><h2 id="panel-title">${esc(title)}</h2></div><button type="button" class="close-button" data-action="close" aria-label="关闭面板">×</button></header><div class="panel-content">${content}</div></section>`;
  }
  function openPanel(kind, payload = {}) {
    stopMovement();
    if (!panel) previousFocus = document.activeElement;
    panel = { kind, ...payload };
    shell.inert = true;
    renderPanel(); renderWorld();
    root.querySelector('.game-panel')?.focus({ preventScroll: true });
  }
  function closePanel() {
    panel = null; panelGeneration++; root.replaceChildren(); shell.inert = false;
    renderWorld();
    if (previousFocus?.isConnected && !previousFocus.hidden) previousFocus.focus({ preventScroll: true });
    else viewport.focus({ preventScroll: true });
    previousFocus = null;
  }
  function currentFacility() {
    const entity = entityById(panel?.targetId);
    if (!entity || entity.type !== 'facility') return null;
    return { entity, state: save.world.facilities[entity.facilityId] || Facilities.create(entity.facilityId) };
  }
  function facilityContent() {
    const current = currentFacility();
    if (!current) return modal('装置不可用', '街区设施', '<p>回到街区后重新靠近装置。</p>');
    const { entity, state } = current;
    const view = Facilities.view(state);
    const tools = view.tools || [];
    if (!tools.some(tool => tool.id === activeTool)) activeTool = tools[0]?.id || null;
    const tool = tools.find(entry => entry.id === activeTool);
    let html = `<p class="panel-intro">${esc(view.description)}</p><div class="goal-line"><small>城市维修目标</small>${esc(view.target)}</div><div class="facility-board" aria-label="${esc(entity.name)}的当前数据结构">${view.board}</div><div class="facility-facts">${(view.facts || []).map(fact => `<span>${esc(fact.label)}<strong>${esc(fact.value)}</strong></span>`).join('')}</div>`;
    if (completed(entity.facilityId)) html += `<div class="facility-success"><strong>◆ 道路已恢复 · 首修奖励已领取</strong><p>城市保留这次修复。现在可以回到街道，也可以继续操作和重演。</p>${button('close', '回到街区，看看变化', '', true)}</div>`;
    html += `<div class="facility-tools"><h3>亲手调整装置</h3><div class="tool-tabs" role="group" aria-label="装置操作工具">${tools.map(entry => `<button type="button" data-action="tool" data-tool="${esc(entry.id)}" data-focus="tool:${esc(entry.id)}" data-generation="${panelGeneration}" aria-pressed="${activeTool === entry.id}">${esc(entry.label)}</button>`).join('')}</div>`;
    if (tool) {
      const draft = drafts.get(`${entity.facilityId}:${tool.id}`) || {};
      const fields = (tool.fields || []).map((field, index) => {
        const fieldId = `facility-field-${index}`;
        let value = Object.hasOwn(draft, field.name) ? draft[field.name] : field.value ?? '';
        if (field.type === 'select' && !(field.options || []).some(option => String(option.value) === String(value))) value = field.value ?? field.options?.[0]?.value ?? '';
        const control = field.type === 'select' ? `<select id="${fieldId}" name="${esc(field.name)}" data-focus="field:${esc(field.name)}">${(field.options || []).map(option => `<option value="${esc(option.value)}"${String(option.value) === String(value) ? ' selected' : ''}>${esc(option.label)}</option>`).join('')}</select>` : `<input id="${fieldId}" name="${esc(field.name)}" data-focus="field:${esc(field.name)}" type="${field.type === 'number' ? 'number' : 'text'}" value="${esc(value)}" ${field.type === 'number' ? `step="${field.step || 1}"${Number.isFinite(field.min) ? ` min="${field.min}"` : ''}${Number.isFinite(field.max) ? ` max="${field.max}"` : ''}` : 'maxlength="100"'} required autocomplete="off">`;
        return `<label for="${fieldId}">${esc(field.label)}${control}</label>`;
      }).join('');
      html += `<form class="tool-form" data-tool="${esc(tool.id)}" data-generation="${panelGeneration}" novalidate><div class="fields-grid">${fields}</div><button type="submit" class="btn btn-gold" data-focus="execute">执行${esc(tool.label)}</button></form>`;
    }
    html += `</div><div id="facility-feedback" class="facility-feedback" data-kind="${esc(feedback?.status || 'ok')}" role="status">${esc(feedback?.message || '每次合法操作都会改变现场。可以自由尝试，再对照维修目标调整。')}</div><div class="facility-footer">${button('facility-undo', '撤销操作', `data-generation="${panelGeneration}"`)}${button('facility-reset', '复位装置', `data-generation="${panelGeneration}"`)}${button('hint', showHint ? '收起伙伴线索' : '伙伴线索')}</div>${showHint ? `<p class="hint-note">小栈：${esc(view.hint)}</p>` : ''}<details class="trace-panel"${panel.traceOpen ? ' open' : ''}><summary data-focus="trace">最近操作轨迹</summary><ol>${(view.trace || []).map(line => `<li>${esc(line)}</li>`).join('') || '<li>操作装置后，在这里查看实际变化。</li>'}</ol></details><details class="code-mirror"${panel.codeOpen ? ' open' : ''}><summary data-focus="code">查看对应 C 代码镜像</summary><pre><code>${G.codeWithLines(Array.isArray(view.code) ? view.code.join('\n') : view.code || '', view.lines || [])}</code></pre></details>`;
    return modal(entity.name, `${projection.district.name} · 数据结构实操`, html);
  }
  function mapContent() {
    const rows = Content.districts.map((district, index) => {
      const count = district.entities.filter(entity => entity.type === 'facility' && completed(entity.facilityId)).length;
      const opened = projection.openedDistricts.includes(district.id);
      const visited = save.world.visited.includes(district.id);
      const canTravel = save.camp.dock > 0 && (visited || save.camp.dock >= 2 && opened);
      return `<div class="district-row${opened ? '' : ' locked'}"><span class="district-number">${String(index + 1).padStart(2, '0')}</span><div><h3>${esc(district.name)}</h3><p>${count} / 3 设施修复 · ${visited ? '已经抵达' : opened ? '线路已开放' : '等待前区恢复'}</p></div>${district.id === save.player.districtId ? '<span class="district-state">你在这里</span>' : canTravel ? button('fast-travel', '快捷前往', `data-id="${esc(district.id)}"`) : `<span class="district-state">${opened ? '沿电车线路前往' : '尚未开放'}</span>`}</div>`;
    }).join('');
    return modal('城市地图', '八个街区 · 一座重新流动的城市', `<p class="panel-intro">脚步逐渐揭开街区。修复三处设施后，电车会带你前往下一区；主街之外，向导知道一些隐巷的秘密。</p><div class="atlas-map"><svg viewBox="0 0 280 200" role="img" aria-label="${esc(projection.district.name)}已探索地图">${mapDrawing()}</svg></div>${rows}<div class="btn-row">${button('find-portal', '寻找前进电车站')}${button('close', '回到探索', '', true)}</div>`, true);
  }
  function bagContent() {
    const materials = ['gear', 'crystal'].map(id => `<div class="bag-item">${sprite(id)}<h3>${esc(itemName(id))}</h3><p>持有 <b>${save.bag[id] || 0}</b></p></div>`).join('');
    const styles = (projection.companionStyles || []).map(style => {
      const equipped = style.id === save.settings.companionStyle;
      return `<div class="collection${style.unlocked ? ' found' : ''}${equipped ? ' equipped' : ''}" style="--style-color:${esc(style.color)};--style-hue:${hue(style.color)}deg">${sprite(style.unlocked ? 'companion-up' : 'scroll')}<span><i class="style-swatch" aria-hidden="true"></i>${esc(style.name)}</span><p>${style.unlocked ? `称号 · ${esc(style.title)}` : '寻找对应街区的隐巷密藏'}</p>${equipped ? '<p>◆ 当前已装备</p>' : style.unlocked ? button('equip-style', '免费装备', `data-id="${esc(style.id)}" data-generation="${panelGeneration}"`) : '<p>尚未解锁</p>'}</div>`;
    }).join('');
    return modal('背包与伙伴', '把城市的故事带在身边', `<div class="camp-portrait">${companionPortrait()}<div><h3>小栈 · ${esc(projection.companionStyle?.name || '初始铜色')}</h3><p>工坊等级 ${save.camp.workshop} · 视野 ${projection.vision} 格</p><p>${esc(projection.radar || '升级伙伴工坊，解锁新的探测能力。')}</p></div></div><h3 class="subheading">基地材料</h3><div class="bag-grid">${materials}</div><h3 class="subheading">八区图纸 · 九套涂装与称号</h3><div class="collection-grid">${styles}</div><p class="panel-intro" style="margin-top:18px">每张密藏图纸解锁一套伙伴涂装与专属称号，装备免费。数据币和材料可带回基地，升级观测塔、伙伴工坊与电车站。</p>`);
  }
  function costText(cost) {
    return [`${cost.coins || 0} 数据币`, ...Object.entries(cost.items || {}).map(([id, quantity]) => `${quantity} ${itemName(id)}`)].join(' ＋ ');
  }
  function campContent() {
    const cards = Object.entries(Content.upgrades).map(([id, definition]) => {
      const level = save.camp[id];
      const entity = projection.district.entities.find(item => item.type === 'camp' && item.buildingId === id);
      const icon = id === 'beacon' ? level ? 'beacon-on' : 'beacon' : id === 'workshop' ? level ? 'workshop-up' : 'workshop' : 'dock';
      return `<article class="upgrade-card"><div class="upgrade-head">${sprite(icon)}<div><h3>${esc(definition.name)}<small>Lv. ${level} / ${definition.maxLevel}</small></h3><p>${esc(definition.description)}</p></div></div><p class="upgrade-effect">${level >= definition.maxLevel ? '已完成全部建设，所有效果持续生效。' : `下一级效果：${esc(definition.effects[level])}`}</p><p class="upgrade-cost">${level >= definition.maxLevel ? '已达到最高等级' : `建设需要 ${esc(costText(definition.costs[level]))}`}</p>${level >= definition.maxLevel ? button('close', '继续探索') : isNear(entity) ? button('upgrade', '建设升级', `data-id="${esc(id)}" data-target="${level + 1}" data-revision="${save.revision}" data-generation="${panelGeneration}"`, true) : button('find-camp', save.player.districtId === 'array' ? '走到建筑旁' : '回到载荷广场后建设', `data-id="${esc(id)}"${save.player.districtId === 'array' ? '' : ' disabled'}`)}</article>`;
    }).join('');
    return modal('维护员基地', '把每次探索的收获，变成下一次出发的力量', `<div class="camp-portrait">${companionPortrait()}<div><h3>小栈与你的城市之家</h3><p>${save.coins} 数据币 · ${save.bag.gear} 零件 · ${save.bag.crystal} 能量晶</p><p>基地位于载荷广场，走到建筑旁即可建设。</p></div></div>${cards}`);
  }
  function journalContent() {
    const records = save.knowledge?.records || {};
    const entries = Content.districts.map(district => {
      const entities = district.entities.filter(entity => entity.type === 'facility');
      const record = records[district.id];
      return `<details class="journal-entry"${district.id === save.player.districtId ? ' open' : ''}><summary>${esc(district.name)}<small>${entities.filter(entity => completed(entity.facilityId)).length} / 3 修复</small></summary><p>${esc(notes[district.id])}</p>${entities.map(entity => `<div class="journal-milestone">${completed(entity.facilityId) ? '◆ 已经修复' : '◇ 等待修复'} · ${esc(entity.name)}</div>`).join('')}${record ? `<div class="knowledge-record">训练记录：${'★'.repeat(record.stars)} · 最佳 ${record.bestScore} 分 · 最佳连击 ${record.bestCombo}</div>` : ''}</details>`;
    }).join('');
    return modal('维护日志', '学会的规则，走过的街道', `<p class="panel-intro">${projection.ending ? '八区城市网络已恢复！你可以继续寻找未开的宝箱与图纸，也可以重演设施，试试另一种操作路线。' : '每次操作留下真实变化。理解一条规则，就能让城市多恢复一分活力。'}${Object.keys(records).length ? ` 已只读保留 ${Object.keys(records).length} 项训练成绩。` : ''}</p>${entries}<h3 class="subheading">继续练习</h3><p class="panel-intro">训练中心保留八关实操、复盘、星级、每日挑战和城市委托。探索进度已另行保存。</p><a class="btn" href="practice.html">进入训练中心 ↗</a>`);
  }
  function settingsContent() {
    const status = store.status();
    return modal('探索设置', '按照自己的节奏，让城市苏醒', `<label class="settings-row"><div><strong>减少动画</strong><span>关闭镜头缓动、伙伴浮动和开箱粒子。</span></div><input id="motion" type="checkbox"${save.settings.motion === 'reduced' ? ' checked' : ''}></label><label class="settings-row"><div><strong>开启游戏音效</strong><span>修复、开箱和基地升级时播放轻量提示音。</span></div><input id="sound" type="checkbox"${save.settings.sound ? ' checked' : ''}></label><h3 class="subheading">操作手册</h3><ul class="help-list"><li>WASD／方向键移动，E 与身旁对象交互。</li><li>世界获得焦点时，Enter 也可以交互。</li><li>点击地面寻路；点击已发现对象后会先走近。</li><li>Esc 关闭面板，切换窗口或打开面板时停止行走。</li><li>设施内可自由试验、撤销与复位，已修好的道路一直保留。</li></ul><h3 class="subheading">本地存档</h3><p class="panel-intro">${esc(status.reason || '位置、探索、设施现场、宝箱和基地成长已保存在当前浏览器。')} 固定使用同一浏览器与入口地址，可继续你的冒险。</p>${button('flush', '重试保存进度')}<h3 class="subheading">训练中心</h3><a class="btn" href="practice.html">八关训练、每日与城市委托 ↗</a>`);
  }
  function npcContent() {
    const entity = entityById(panel.targetId);
    return modal(entity.name, `${projection.district.name} · 居民的线索`, `<div class="npc-portrait">${sprite('npc')}<strong>每条街巷，都藏着自己的故事。</strong></div>${(entity.dialogue || []).map(line => `<p class="dialogue-line">${esc(line)}</p>`).join('')}<p class="panel-intro" style="margin-top:18px">小地图会记住已经走过的地方，横坐标从左侧 0 开始。沿着主街找到对应支路，再按方向与格数寻找。</p>${button('close', '记住线索，出发', '', true)}`);
  }
  function showReward(before, after, name) {
    const items = Object.entries(after.bag).filter(([id, amount]) => amount > (before.bag[id] || 0)).map(([id, amount]) => ({ id, quantity: amount - (before.bag[id] || 0) }));
    openPanel('reward', { reward: { name, coins: after.coins - before.coins, xp: after.player.xp - before.player.xp, score: after.player.score - before.player.score, items } });
  }
  function rewardContent() {
    const reward = panel.reward;
    return modal('发现城市补给', '宝箱已开启 · 奖励已经放入背包', `<div class="reward-content">${sprite('chest-open')}<h3>${esc(reward.name)}</h3><p class="reward-subtitle">新的材料、新的故事，还有更远的街道。</p><div class="reward-grid"><div><strong>＋${reward.coins}</strong><small>数据币</small></div><div><strong>＋${reward.xp}</strong><small>维护员经验</small></div><div><strong>＋${reward.score}</strong><small>探索积分</small></div></div>${reward.items.map(item => `<p class="reward-item">${esc(itemName(item.id))} × ${item.quantity}</p>`).join('')}<div class="btn-row" style="justify-content:center">${button('bag', '看看背包')}${button('close', '继续探索', '', true)}</div></div>`);
  }
  function focusKey(node) {
    return node?.dataset.focus || node?.id || node?.name || (node?.dataset.action ? `${node.dataset.action}:${node.dataset.id || ''}` : null);
  }
  function panelFocusables() {
    return [...root.querySelectorAll('button:not(:disabled),a[href],input:not(:disabled),select:not(:disabled),summary,[tabindex="0"]')].filter(node => {
      if (node.hidden || node.closest('[hidden]')) return false;
      for (let parent = node.parentElement; parent && parent !== root; parent = parent.parentElement) {
        if (parent.tagName === 'DETAILS' && !parent.open) {
          const summary = [...parent.children].find(child => child.tagName === 'SUMMARY');
          if (!summary?.contains(node)) return false;
        }
      }
      return true;
    });
  }
  function renderPanel() {
    if (!panel) return;
    const scroll = root.querySelector('.panel-content')?.scrollTop || 0;
    const focus = document.activeElement;
    const key = root.contains(focus) ? focusKey(focus) : null;
    panelGeneration++;
    const content = { facility: facilityContent, map: mapContent, bag: bagContent, camp: campContent, journal: journalContent, settings: settingsContent, npc: npcContent, reward: rewardContent, training: () => modal('城市训练中心', '复盘、练习与每日挑战', `<p class="panel-intro">这里保留完整八关实操、复盘、星级、实验室、每日挑战和城市委托。你的探索位置、修复和成长已经自动保存，随时可以回来。</p><a class="btn btn-gold" href="practice.html">进入训练中心 ↗</a><div class="btn-row">${button('close', '继续探索')}</div>`) };
    root.innerHTML = (content[panel.kind] || settingsContent)();
    root.querySelector('.panel-content').scrollTop = scroll;
    if (key) {
      const next = panelFocusables().find(node => focusKey(node) === key);
      (next || root.querySelector('.game-panel')).focus({ preventScroll: true });
    }
  }
  function rememberDraft(form) {
    const current = currentFacility();
    if (!current || !form) return;
    drafts.set(`${current.entity.facilityId}:${form.dataset.tool}`, Object.fromEntries([...form.querySelectorAll('input,select')].map(field => [field.name, field.value])));
  }
  function submitFacility(form) {
    if (panel?.kind !== 'facility' || Number(form.dataset.generation) !== panelGeneration || !form.isConnected) return;
    const current = currentFacility();
    if (!current) return;
    const tool = Facilities.view(current.state).tools.find(entry => entry.id === form.dataset.tool);
    if (!tool) return;
    const operation = { type: tool.id };
    let invalid = null;
    for (const field of tool.fields || []) {
      const input = [...form.querySelectorAll('input,select')].find(node => node.name === field.name);
      if (!input || input.value.trim() === '' || !input.checkValidity()) {
        if (input) { input.setAttribute('aria-invalid', 'true'); input.setAttribute('aria-describedby', 'facility-feedback'); }
        invalid ||= input;
        continue;
      }
      input.removeAttribute('aria-invalid'); input.removeAttribute('aria-describedby');
      operation[field.name] = field.type === 'number' ? Number(input.value) : input.value;
    }
    if (invalid) {
      feedback = { status: 'blocked', message: '请填写当前操作需要的有效数值或选项。' };
      const node = $('#facility-feedback'); node.textContent = feedback.message; node.dataset.kind = 'blocked';
      invalid.focus({ preventScroll: true }); return;
    }
    rememberDraft(form);
    dispatch({ type: 'facility', targetId: current.entity.id, operation }); renderPanel();
  }
  function action(node) {
    const name = node.dataset.action;
    if (node.disabled) return;
    if (node.dataset.generation && Number(node.dataset.generation) !== panelGeneration) return;
    if (['map', 'bag', 'camp', 'journal', 'settings'].includes(name)) { openPanel(name); return; }
    if (name === 'close') closePanel();
    else if (name === 'interact') interactNearest();
    else if (name === 'nearby') goToEntity(entityById(node.dataset.id));
    else if (name === 'tool' && panel?.kind === 'facility') { rememberDraft(root.querySelector('form')); activeTool = node.dataset.tool; renderPanel(); }
    else if (name === 'hint' && panel?.kind === 'facility') { showHint = !showHint; renderPanel(); }
    else if (name === 'facility-undo' || name === 'facility-reset') {
      const current = currentFacility();
      if (!current) return;
      if (name === 'facility-reset') for (const key of drafts.keys()) if (key.startsWith(`${current.entity.facilityId}:`)) drafts.delete(key);
      dispatch({ type: 'facility', targetId: current.entity.id, operation: { type: name === 'facility-undo' ? 'undo' : 'reset' } }); renderPanel();
    } else if (name === 'upgrade') {
      dispatch({ type: 'upgradeCamp', buildingId: node.dataset.id, targetLevel: Number(node.dataset.target), expectedRevision: Number(node.dataset.revision) }); renderPanel();
    } else if (name === 'equip-style') { dispatch({ type: 'setSettings', companionStyle: node.dataset.id }); renderPanel(); }
    else if (name === 'find-camp') {
      const entity = projection.district.entities.find(item => item.type === 'camp' && item.buildingId === node.dataset.id);
      closePanel(); goToEntity(entity);
    } else if (name === 'fast-travel') {
      const result = dispatch({ type: 'fastTravel', districtId: node.dataset.id });
      if (result.status === 'ok') closePanel(); else renderPanel();
    } else if (name === 'find-portal') {
      const currentIndex = Content.districts.findIndex(district => district.id === save.player.districtId);
      const entity = projection.district.entities.find(item => item.type === 'portal' && item.targetDistrict === Content.districts[currentIndex + 1]?.id) || projection.district.entities.find(item => item.type === 'portal' && !item.targetDistrict);
      closePanel(); if (entity) goToEntity(entity); else toast('这条线路暂时没有可用的前进站点。');
    } else if (name === 'flush') { store.flush(); renderWorld(); renderPanel(); toast(store.status().dirty || store.status().protected ? store.status().reason : '探索进度已保存。'); }
  }

  document.addEventListener('click', event => {
    const control = event.target.closest('[data-action]');
    if (control && !control.closest('[inert]') && !control.disabled) { action(control); return; }
    if (panel) return;
    const entity = event.target.closest('[data-entity]');
    if (entity && !entity.hidden) { goToEntity(entityById(entity.dataset.entity)); return; }
    if (!event.target.closest('#world-viewport')) return;
    const rect = viewport.getBoundingClientRect();
    const x = Math.floor((event.clientX - rect.left - camera.x) / TILE);
    const y = Math.floor((event.clientY - rect.top - camera.y) / TILE);
    const path = World.findPath(save, x, y);
    if (Array.isArray(path) && path.length) walkPath(path);
    else if (x !== save.player.x || y !== save.player.y) toast('那里暂时无法抵达。试试已修好的街道。', 'blocked');
    viewport.focus({ preventScroll: true });
  });
  root.addEventListener('submit', event => { event.preventDefault(); submitFacility(event.target); });
  root.addEventListener('input', event => { if (event.target.closest('.tool-form')) rememberDraft(event.target.closest('form')); });
  root.addEventListener('change', event => {
    if (event.target.id === 'motion') { dispatch({ type: 'setSettings', motion: event.target.checked ? 'reduced' : 'system' }); }
    else if (event.target.id === 'sound') { dispatch({ type: 'setSettings', sound: event.target.checked }); if (event.target.checked) playSound('click'); }
    else if (event.target.closest('.tool-form')) rememberDraft(event.target.closest('form'));
  });
  root.addEventListener('toggle', event => {
    if (!panel || !event.target.isConnected) return;
    if (event.target.matches('.code-mirror')) panel.codeOpen = event.target.open;
    if (event.target.matches('.trace-panel')) panel.traceOpen = event.target.open;
  }, true);
  document.addEventListener('keydown', event => {
    const editing = event.target.closest('input,select,textarea,[contenteditable=true]');
    if (event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
    if (panel) {
      if (event.key === 'Escape') { event.preventDefault(); closePanel(); }
      else if (event.key === 'Tab') {
        const items = panelFocusables();
        if (!items.length) { event.preventDefault(); return; }
        if (event.shiftKey && (document.activeElement === items[0] || document.activeElement === root.querySelector('.game-panel'))) { event.preventDefault(); items.at(-1).focus(); }
        else if (!event.shiftKey && document.activeElement === items.at(-1)) { event.preventDefault(); items[0].focus(); }
      }
      return;
    }
    if (editing) return;
    const direction = directions[event.key] || directions[event.key.toLowerCase()];
    if (direction) { event.preventDefault(); if (!event.repeat) hold(direction); }
    else if (event.key.toLowerCase() === 'e' || event.key === 'Enter' && event.target === viewport) { event.preventDefault(); if (!event.repeat) interactNearest(); }
    else if (event.key === 'Escape') stopMovement();
  });
  document.addEventListener('keyup', event => { const direction = directions[event.key] || directions[event.key.toLowerCase()]; if (direction && direction === heldDirection) stopHeld(); });
  document.querySelectorAll('[data-move]').forEach(node => {
    node.addEventListener('pointerdown', event => {
      if (event.button !== 0 || panel) return;
      event.preventDefault(); node.setPointerCapture?.(event.pointerId); hold(node.dataset.move);
    });
    node.addEventListener('pointerup', stopHeld); node.addEventListener('pointercancel', stopHeld); node.addEventListener('lostpointercapture', stopHeld);
    node.addEventListener('click', event => { if (event.detail === 0 && !panel) { stopMovement(); step(node.dataset.move, true); } });
  });
  window.addEventListener('blur', stopMovement);
  document.addEventListener('visibilitychange', () => { if (document.hidden) stopMovement(); });
  window.addEventListener('resize', () => { updateCamera(); });
  window.addEventListener('storage', event => {
    if (event.key !== G.ExplorationStore.KEY && event.key !== null) return;
    store.handleStorageEvent(event); renderWorld(); if (panel) renderPanel();
  });
  window.addEventListener('pagehide', () => { stopMovement(); store.flush(); });
  renderWorld();
  G.ExplorationApp = Object.freeze({
    get state() { return store.snapshot(); },
    get projection() { return World.project(store.snapshot()); },
    get panel() { return panel ? JSON.parse(JSON.stringify(panel)) : null; }
  });
})(window.G);
