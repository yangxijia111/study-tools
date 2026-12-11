'use strict';

(function (CL) {
  const $ = selector => document.querySelector(selector);
  const esc = value => String(value ?? '').replace(/[&<>"']/g, token => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[token]);
  const TILE = 56;
  const directions = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', w: 'up', s: 'down', a: 'left', d: 'right' };
  const ranks = ['岸边探险家', '遗迹寻路人', '远征领航员', '信标守望者', '群岛修复师', '星海探险家'];
  const sprite = (name, extra = '') => `<span class="sprite sprite--${esc(name)}${extra ? ' ' + esc(extra) : ''}" aria-hidden="true"></span>`;
  const companionPortrait = () => sprite(save.camp.workshop ? 'companion-up' : 'companion', 'companion-look');
  const button = (action, text, extra = '', primary = false) => `<button type="button" class="btn${primary ? ' btn-gold' : ''}" data-action="${action}" ${extra}>${esc(text)}</button>`;
  let storage;
  try { storage = window.localStorage; }
  catch { storage = { getItem() { throw new Error('浏览器存储不可用'); }, setItem() { throw new Error('浏览器存储不可用'); } }; }
  const store = CL.AdventureStore.open(storage);
  let save = store.snapshot();
  let projection = CL.World.project(save);
  let islandId = null;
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
  let loopTimer = null;
  let camera = { x: 0, y: 0 };
  let feedback = null;
  let activeTool = 0;
  let showHint = false;
  let audio = null;
  let endingShown = Boolean(projection.ending);
  const drafts = new Map();
  const entityNodes = new Map();
  const fogNodes = [];
  const viewport = $('#world-viewport');
  const root = $('#panel-root');
  const playerNode = $('#player');
  const sceneNode = $('#world-scene');

  function highlight(source) {
    const pattern = /\/\/[^\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\b(?:int|char|void|const|return|if|else|while|for|break|NULL)\b|\b\d+\b/g;
    let html = '';
    let cursor = 0;
    for (const match of String(source).matchAll(pattern)) {
      const token = match[0];
      const kind = token.startsWith('//') ? 'comment' : /^['"]/.test(token) ? 'string' : /^\d/.test(token) ? 'number' : 'keyword';
      html += esc(String(source).slice(cursor, match.index)) + `<span class="syntax-${kind}">${esc(token)}</span>`;
      cursor = match.index + token.length;
    }
    return html + esc(String(source).slice(cursor));
  }

  function text(selector, value) { const node = $(selector); if (node.textContent !== String(value)) node.textContent = value; }
  function itemName(id) { const item = CL.AdventureData.items?.[id]; return typeof item === 'string' ? item : item?.name || id; }
  function entityById(id) { return projection.island.entities.find(entity => entity.id === id); }
  function completed(id) { return save.world.completedFacilities.includes(id); }
  function isNear(entity) { return entity && Math.abs(save.player.x - entity.x) + Math.abs(save.player.y - entity.y) === 1; }
  function gateOpen(gate) { return (gate.requires || []).every(completed); }
  function tileAt(island, x, y) { return island.tiles[y]?.[x] || '~'; }
  function fogVisible(x, y) { return Math.abs(x - save.player.x) + Math.abs(y - save.player.y) <= projection.vision; }

  function toast(message, kind = 'ok') {
    if (!message) return;
    const node = $('#toast');
    node.textContent = message;
    node.dataset.kind = kind;
    node.hidden = false;
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => { node.hidden = true; }, 3800);
  }

  function playSound(kind) {
    if (!save.settings.sound) return;
    try {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      if (!AudioContext) return;
      if (!audio) audio = new AudioContext();
      if (audio.state === 'suspended') audio.resume().catch(() => {});
      const notes = kind === 'chest' ? [523.25, 659.25, 783.99, 1046.5] : kind === 'repair' ? [392, 523.25, 659.25] : kind === 'upgrade' ? [440, 554.37, 880] : [349.23];
      notes.forEach((note, index) => {
        const oscillator = audio.createOscillator();
        const gain = audio.createGain();
        const start = audio.currentTime + index * .09;
        oscillator.type = 'triangle';
        oscillator.frequency.value = note;
        gain.gain.setValueAtTime(0, start);
        gain.gain.linearRampToValueAtTime(.035, start + .015);
        gain.gain.exponentialRampToValueAtTime(.001, start + .28);
        oscillator.connect(gain); gain.connect(audio.destination);
        oscillator.start(start); oscillator.stop(start + .3);
      });
    } catch { /* 音效不可用时继续正常游玩。 */ }
  }

  function particles() {
    if (save.settings.motion === 'reduced' || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const node = $('#particles');
    node.innerHTML = Array.from({ length: 18 }, (_, i) => `<i style="--dx:${Math.round(Math.cos(i * 2.4) * (75 + i * 7))}px;--dy:${Math.round(Math.sin(i * 2.4) * 160)}px;background:${i % 3 === 0 ? '#b5d3b1' : '#f0ce84'};animation-delay:${i % 4 * .025}s"></i>`).join('');
    window.setTimeout(() => { node.replaceChildren(); }, 1200);
  }

  function entitySprite(entity) {
    if (entity.type === 'facility') return completed(entity.facilityId) ? 'machine-on' : 'machine';
    if (entity.type === 'chest') return entity.open ? 'chest-open' : 'chest';
    if (entity.type === 'npc') return 'npc';
    if (entity.type === 'portal') return entity.targetIsland === 'variables' ? 'boat' : 'portal-on';
    if (entity.type === 'camp') {
      const level = save.camp[entity.buildingId] || 0;
      if (entity.buildingId === 'beacon') return level ? 'beacon-on' : 'beacon';
      if (entity.buildingId === 'dock') return 'dock';
      return level ? 'workshop-up' : 'workshop';
    }
    return 'sign';
  }

  function buildIsland(island) {
    islandId = island.id;
    entityNodes.clear(); fogNodes.length = 0;
    sceneNode.style.width = `${island.width * TILE}px`;
    sceneNode.style.height = `${island.height * TILE}px`;
    viewport.style.setProperty('--sea', island.theme?.water || '#315563');
    viewport.style.setProperty('--ground', island.theme?.ground || '#829775');
    const terrain = [];
    const decor = [];
    const fog = [];
    const nonWater = (x, y) => tileAt(island, x, y) !== '~';
    for (let y = 0; y < island.height; y++) {
      for (let x = 0; x < island.width; x++) {
        const cell = tileAt(island, x, y);
        const position = `left:${x * TILE}px;top:${y * TILE}px`;
        if (cell !== '~') {
          const material = cell === ':' ? 'sand' : cell === '=' ? 'path' : cell === '#' ? 'rock' : 'grass';
          const edges = `${!nonWater(x, y + 1) ? ' tile--edge-s' : ''}${!nonWater(x, y - 1) ? ' tile--edge-n' : ''}${!nonWater(x - 1, y) ? ' tile--edge-w' : ''}${!nonWater(x + 1, y) ? ' tile--edge-e' : ''}`;
          terrain.push(`<div class="tile tile--${material}${edges}" style="${position}"></div>`);
          if (cell === '#') {
            const tree = island.id === 'variables' || island.id === 'strings' ? 'palm' : island.id === 'loops' ? 'pine' : 'tree';
            decor.push(`<div class="decoration" style="left:${x * TILE - 4}px;top:${y * TILE - 16}px;z-index:${100 + y}">${sprite((x * 3 + y) % 4 ? tree : 'rock')}</div>`);
          } else if (cell === '.' && (x * 13 + y * 7) % 17 === 0 && !island.entities.some(entity => entity.x === x && entity.y === y)) {
            decor.push(`<div class="decoration" style="left:${x * TILE - 4}px;top:${y * TILE - 12}px;z-index:2;opacity:.7">${sprite((x + y) % 3 ? 'flower' : 'shrub')}</div>`);
          }
        }
        fog.push(`<div class="fog-tile" style="${position}" data-cell="${y * island.width + x}"></div>`);
      }
    }
    $('#terrain-layer').innerHTML = terrain.join('');
    $('#decor-layer').innerHTML = decor.join('');
    $('#gate-layer').innerHTML = (island.gates || []).flatMap(gate => gate.cells.map(cell => `<div class="tile tile--gate" data-gate="${esc(gate.id)}" style="left:${cell.x * TILE}px;top:${cell.y * TILE}px"></div>`)).join('');
    $('#entity-layer').innerHTML = island.entities.map(entity => `<button type="button" class="world-entity" data-entity="${esc(entity.id)}" aria-label="${esc(entity.name)}" style="left:${entity.x * TILE - 4}px;top:${entity.y * TILE - 16}px;z-index:${100 + entity.y}" hidden>${sprite(entitySprite(entity))}<span class="entity-marker" aria-hidden="true"></span><span class="entity-label">${esc(entity.name)}</span></button>`).join('');
    $('#entity-layer').querySelectorAll('[data-entity]').forEach(node => entityNodes.set(node.dataset.entity, node));
    $('#fog-layer').innerHTML = fog.join('');
    fogNodes.push(...$('#fog-layer').children);
    $('#fog-layer').style.zIndex = '800';
  }

  function updateCamera() {
    const rect = viewport.getBoundingClientRect();
    const width = rect.width || window.innerWidth || 1280;
    const height = rect.height || Math.max(400, window.innerHeight - 125);
    const island = projection.island;
    const focusX = panel?.kind === 'facility' && width > 900 ? width * .28 : width * .5;
    const focusY = width <= 820 && panel ? height * .25 : height * .52;
    const clampCamera = (target, total, visible) => Math.max(visible * .5 - total, Math.min(visible * .5, target));
    camera = {
      x: clampCamera(focusX - (save.player.x + .5) * TILE, island.width * TILE, width),
      y: clampCamera(focusY - (save.player.y + .5) * TILE, island.height * TILE, height)
    };
    sceneNode.style.transform = `translate(${camera.x}px,${camera.y}px)`;
  }

  function mapDrawing(large = false) {
    const island = projection.island;
    const explored = new Set(save.world.explored[island.id] || []);
    const colors = { '.': '#789578', ':': '#c6b789', '=': '#b5b082', '#': '#4c6b5b' };
    const scale = 10;
    let html = `<rect width="280" height="200" fill="#153945"/>`;
    for (let y = 0; y < island.height; y++) for (let x = 0; x < island.width; x++) {
      if (explored.has(y * island.width + x) && colors[tileAt(island, x, y)]) html += `<rect x="${x * scale}" y="${y * scale}" width="10" height="10" fill="${colors[tileAt(island, x, y)]}"/>`;
    }
    for (const gate of island.gates || []) if (gateOpen(gate)) for (const cell of gate.cells) html += `<rect x="${cell.x * scale}" y="${cell.y * scale}" width="10" height="10" fill="#c9af7a"/>`;
    for (const entity of projection.entities) if (entity.discovered !== false && explored.has(entity.y * island.width + entity.x)) html += `<rect x="${entity.x * scale + 2}" y="${entity.y * scale + 2}" width="6" height="6" fill="${entity.type === 'chest' ? '#e5c071' : entity.type === 'facility' ? completed(entity.facilityId) ? '#c8e8ad' : '#db9d77' : '#d7dfc0'}"/>`;
    html += `<circle cx="${save.player.x * scale + 5}" cy="${save.player.y * scale + 5}" r="${large ? 5 : 6}" fill="#ffe4a0" stroke="#1c4143" stroke-width="2"/>`;
    return html;
  }

  function renderWorld() {
    save = store.snapshot();
    projection = CL.World.project(save);
    const island = projection.island;
    if (island.id !== islandId) buildIsland(island);
    const level = projection.level || 1;
    const thresholds = CL.AdventureData.xpThresholds || [0, 100, 250, 450, 700, 1000, 1400, 1900, 2500];
    const floor = thresholds[level - 1] ?? thresholds.at(-1);
    const next = thresholds[level] ?? floor + 500;
    const percent = Math.max(0, Math.min(100, (save.player.xp - floor) / (next - floor) * 100));
    text('#player-level', `Lv. ${level}`);
    text('#player-rank', projection.companionStyle?.id !== 'copper' && projection.playerTitle ? projection.playerTitle : ranks[Math.min(ranks.length - 1, Math.floor((level - 1) / 2))]);
    const coat = projection.companionStyle?.color || '#c9904f';
    const [r, g, b] = coat.slice(1).match(/.{2}/g).map(value => parseInt(value, 16));
    const hue = Math.atan2(Math.sqrt(3) * (g - b), 2 * r - g - b) * 180 / Math.PI - 32;
    document.documentElement.style.setProperty('--companion-color', coat);
    document.documentElement.style.setProperty('--companion-hue', `${hue}deg`);
    text('#player-score', save.player.score);
    text('#player-coins', save.coins);
    $('#xp-fill').style.width = `${percent}%`;
    $('.xp-track').setAttribute('aria-valuenow', String(Math.round(percent)));
    $('.xp-track').setAttribute('aria-valuetext', `等级 ${level}，累计经验 ${save.player.xp}`);
    text('#island-index', `${String(CL.AdventureData.islands.findIndex(item => item.id === island.id) + 1).padStart(2, '0')} / 07`);
    text('#island-name', island.name);
    text('#island-subtitle', island.subtitle || '失落的信标，等待重新点亮。');
    text('#quest-title', projection.objective?.title || '继续向岛屿深处探索');
    text('#quest-body', projection.objective?.body || '寻找机关和宝箱，让这座岛屿恢复生机。');
    const chests = save.claims.filter(id => id.startsWith('chest:')).length;
    text('#facility-count', `${save.world.completedFacilities.length} / 21 修复`);
    text('#chest-count', `${chests} / 21 宝箱`);
    const explored = new Set(save.world.explored[island.id] || []);
    for (let index = 0; index < fogNodes.length; index++) {
      const x = index % island.width;
      const y = Math.floor(index / island.width);
      const className = fogVisible(x, y) ? 'fog-tile visible' : explored.has(index) ? 'fog-tile explored' : 'fog-tile';
      if (fogNodes[index].className !== className) fogNodes[index].className = className;
    }
    for (const entity of projection.entities) {
      const node = entityNodes.get(entity.id);
      if (!node) continue;
      const visible = entity.discovered !== false && explored.has(entity.y * island.width + entity.x);
      node.hidden = !visible;
      node.classList.toggle('near', isNear(entity));
      node.classList.toggle('complete', entity.type === 'facility' && completed(entity.facilityId));
      node.classList.toggle('open', Boolean(entity.open));
      if (entity.type === 'camp') {
        node.dataset.building = entity.buildingId;
        node.dataset.level = String(save.camp[entity.buildingId] || 0);
        node.querySelector('.entity-label').textContent = `${entity.name} · Lv. ${node.dataset.level}`;
      }
      const appearance = `sprite sprite--${entitySprite(entity)}`;
      if (node.firstElementChild.className !== appearance) node.firstElementChild.className = appearance;
      node.setAttribute('aria-label', `${entity.name}${entity.open ? '，已开启' : entity.type === 'facility' && completed(entity.facilityId) ? '，已修复' : ''}`);
    }
    for (const gate of island.gates || []) {
      const open = gateOpen(gate);
      $('#gate-layer').querySelectorAll('[data-gate]').forEach(node => {
        if (node.dataset.gate !== gate.id) return;
        const className = `tile tile--gate ${open ? 'open' : 'closed'}`;
        if (node.className !== className) node.className = className;
      });
    }
    playerNode.style.transform = `translate(${save.player.x * TILE - 4}px,${save.player.y * TILE - 16}px)`;
    playerNode.style.zIndex = String(110 + save.player.y);
    playerNode.dataset.facing = save.player.facing;
    const buddy = $('#companion');
    buddy.style.transform = `translate(${save.player.x * TILE + 26}px,${save.player.y * TILE - 37}px)`;
    buddy.style.zIndex = String(111 + save.player.y);
    buddy.firstElementChild.className = `sprite sprite--${save.camp.workshop ? 'companion-up' : 'companion'} companion-look`;
    $('#companion-message').firstElementChild.classList.add('companion-look');
    updateCamera();
    $('#minimap-svg').innerHTML = mapDrawing();
    const land = island.tiles.join('').split('').filter(char => char !== '~').length;
    const discoveredLand = [...explored].filter(index => tileAt(island, index % island.width, Math.floor(index / island.width)) !== '~').length;
    text('#explored-label', `探索 ${Math.min(100, Math.round(discoveredLand / Math.max(1, land) * 100))}%`);
    const adjacent = projection.adjacent || [];
    const nearest = adjacent.find(entity => entity.type === 'facility' && !completed(entity.facilityId)) || adjacent.find(entity => entity.type === 'chest' && !entity.open) || adjacent[0];
    $('#interaction-bar').hidden = !nearest || Boolean(panel);
    if (nearest) {
      text('#interaction-name', nearest.name);
      text('#interaction-verb', nearest.type === 'chest' ? nearest.open ? '查看宝箱' : '开启宝箱' : nearest.type === 'facility' ? '操作装置' : nearest.type === 'portal' ? '乘船远征' : nearest.type === 'camp' ? '建设升级' : '交谈');
    }
    $('#nearby-list').innerHTML = adjacent.length ? adjacent.map(entity => `<button type="button" data-action="nearby" data-id="${esc(entity.id)}">${esc(entity.name)}</button>`).join('') : '<p style="padding:8px">再走近一些，看看有什么发现。</p>';
    text('#radar-text', projection.radar || '');
    const buddyText = save.world.completedFacilities.length === 0 ? '看到发光的装置了吗？靠近它，把电流送到断桥两侧。' : chests === 0 ? '桥已经展开了！走到另一边，看看箱子里装着什么。' : save.camp.workshop === 0 ? '背包里有材料了。回到岸边工坊，我也能换上寻宝装备！' : projection.radar || (projection.ending ? '七座岛都亮起来了。谢谢你，远征队长！' : '每条小路都有它的故事。地图上还没亮起的角落，也许藏着宝箱。');
    text('#companion-text', buddyText);
    $('#companion-message').hidden = Boolean(panel) || Boolean(nearest) && window.innerWidth <= 820;
    document.documentElement.dataset.motion = save.settings.motion;
    const status = store.status();
    text('#save-status', status.protected ? `原档已保护 · ${status.reason}` : status.dirty || !status.writable ? `未保存 · ${status.reason || '可在设置中重试保存'}` : '远征进度已自动保存');
    $('#save-status').dataset.ok = String(status.writable && !status.dirty);
    $('#save-status').title = status.reason || '位置、探索、设施、宝箱和成长保存在当前浏览器。';
    document.querySelectorAll('.topnav [data-action]').forEach(node => node.setAttribute('aria-pressed', String(panel?.kind === node.dataset.action)));
    if (projection.ending && !endingShown) {
      endingShown = true;
      toast('七盏信标全部点亮！你让群岛重新连在一起。');
      particles(); playSound('repair');
    }
  }

  function dispatch(command, options = {}) {
    const before = save;
    const outcome = store.dispatch(command);
    renderWorld();
    const events = outcome.events || [];
    if (outcome.status === 'blocked') {
      if (!options.quiet) toast(outcome.message, 'blocked');
      return outcome;
    }
    if (command.type === 'move') {
      const discoveries = events.filter(event => event.kind === 'discovery');
      if (discoveries.length) {
        toast(`${discoveries.map(event => event.name).join('、')} · ＋${discoveries.length * 5} 探索积分`);
        playSound('discovery');
      }
    }
    if (command.type === 'facility') {
      feedback = { status: outcome.status, message: outcome.message };
      if (events.some(event => event.type === 'repair') || save.world.completedFacilities.length > before.world.completedFacilities.length) {
        toast('装置修复成功！新的道路已经连通。');
        playSound('repair'); particles();
      }
    } else if (command.type === 'claimChest' && save.claims.length > before.claims.length) {
      playSound('chest'); particles();
      showReward(before, save, entityById(command.targetId)?.name || '探索宝箱');
    } else if (command.type === 'upgradeCamp' && save.revision !== before.revision) {
      playSound('upgrade'); particles(); toast('升级完成！营地和伙伴焕然一新。');
    } else if (command.type === 'travel' || command.type === 'fastTravel') {
      if (save.player.islandId !== before.player.islandId) { stopMovement(); toast(`抵达${projection.island.name}，开始新的探索。`); }
    }
    return outcome;
  }

  function stopRoute() {
    window.clearTimeout(routeTimer); routeTimer = null; route = []; routeTarget = null;
  }
  function stopHeld() {
    heldDirection = null; window.clearInterval(heldTimer); heldTimer = null;
    playerNode.classList.remove('walking');
  }
  function stopMovement() {
    stopRoute(); stopHeld(); stopLoop();
  }
  function step(direction, quiet = false) {
    if (panel) return false;
    const old = `${save.player.x},${save.player.y}`;
    const outcome = dispatch({ type: 'move', direction }, { quiet });
    const moved = old !== `${save.player.x},${save.player.y}`;
    if (moved) {
      playerNode.classList.add('walking');
      window.clearTimeout(walkingTimer);
      walkingTimer = window.setTimeout(() => playerNode.classList.remove('walking'), 190);
    }
    return moved && outcome.status === 'ok';
  }
  function hold(direction) {
    if (panel || heldDirection === direction) return;
    stopRoute(); stopHeld(); heldDirection = direction;
    step(direction, true);
    heldTimer = window.setInterval(() => { if (!document.hidden && !panel && heldDirection) step(heldDirection, true); else stopHeld(); }, 155);
  }
  function walkPath(path, target = null) {
    stopMovement();
    route = path.slice(); routeTarget = target;
    const tick = () => {
      if (panel || document.hidden) { stopRoute(); return; }
      if (!route.length) {
        const destination = routeTarget;
        stopRoute();
        if (destination) openEntity(destination);
        return;
      }
      const direction = route.shift();
      if (!step(direction, true)) { stopRoute(); toast('前方暂时无法通行，换一条路试试。', 'blocked'); return; }
      routeTimer = window.setTimeout(tick, 165);
    };
    tick();
  }
  function goToEntity(entity) {
    if (!entity) return;
    if (isNear(entity)) { openEntity(entity.id); return; }
    let best = null;
    for (const [dx, dy] of [[0, 1], [-1, 0], [1, 0], [0, -1]]) {
      const x = entity.x + dx; const y = entity.y + dy;
      if (!CL.World.isWalkable(save, save.player.islandId, x, y)) continue;
      const path = CL.World.findPath(save, x, y);
      if (Array.isArray(path) && (path.length || x === save.player.x && y === save.player.y) && (!best || path.length < best.length)) best = path;
    }
    if (!best) { toast('这里还没有可达的道路。先找找附近需要修复的装置。', 'blocked'); return; }
    walkPath(best, entity.id);
  }
  function interactNearest() {
    if (panel) return;
    const adjacent = projection.adjacent || [];
    const facing = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] }[save.player.facing] || [0, 1];
    const target = adjacent.find(entity => entity.x === save.player.x + facing[0] && entity.y === save.player.y + facing[1]) || adjacent.find(entity => entity.type === 'facility' && !completed(entity.facilityId)) || adjacent[0];
    if (target) openEntity(target.id);
    else toast('走近装置、居民或宝箱，再按 E 互动。');
  }
  function openEntity(id) {
    const entity = entityById(id);
    if (!entity) return;
    const outcome = dispatch({ type: 'interact', targetId: id });
    if (outcome.status === 'blocked') return;
    if (entity.type === 'chest') {
      const projected = projection.entities.find(item => item.id === id);
      if (projected?.open) { toast('这只宝箱已被你打开，收藏还在背包里。'); return; }
      dispatch({ type: 'claimChest', targetId: id });
    } else if (entity.type === 'portal') {
      dispatch({ type: 'travel', targetId: id });
    } else if (entity.type === 'facility') {
      activeTool = 0; showHint = false; feedback = null;
      openPanel('facility', { targetId: id });
    } else if (entity.type === 'camp') {
      openPanel('camp', { targetId: id });
    } else openPanel('npc', { targetId: id });
  }

  function modal(title, eyebrow, content, wide = false, extra = '') {
    return `<div class="panel-backdrop" data-action="close"></div><section class="game-panel${wide ? ' wide' : ''}${extra}" role="dialog" aria-modal="true" aria-labelledby="panel-title" tabindex="-1"><header class="panel-header"><div><p class="panel-eyebrow">${esc(eyebrow)}</p><h2 id="panel-title">${esc(title)}</h2></div><button type="button" class="close-button" data-action="close" aria-label="关闭面板">×</button></header><div class="panel-content">${content}</div></section>`;
  }
  function openPanel(kind, payload = {}) {
    stopMovement();
    if (!panel) previousFocus = document.activeElement;
    panel = { kind, ...payload };
    $('#main').inert = true;
    renderPanel(); renderWorld();
    root.querySelector('.game-panel')?.focus({ preventScroll: true });
  }
  function closePanel() {
    stopLoop(); panel = null; root.replaceChildren(); panelGeneration++;
    $('#main').inert = false;
    renderWorld();
    if (previousFocus?.isConnected && !previousFocus.hidden) previousFocus.focus({ preventScroll: true });
    else viewport.focus({ preventScroll: true });
    previousFocus = null;
  }
  function stopLoop() { window.clearInterval(loopTimer); loopTimer = null; }

  function facilityScene(view) {
    let html = '';
    if (view.robot) {
      const points = [...new Set([0, ...view.robot.route || [], view.robot.position, view.robot.goal].filter(Number.isFinite))].sort((a, b) => a - b).slice(0, 35);
      html += `<div class="robot-route" aria-label="机器人位置 ${view.robot.position}，目标 ${view.robot.goal}"><div class="route-stops">${points.map(point => `<span class="route-stop${point === view.robot.position ? ' here' : ''}">${point}</span>`).join('')}</div></div>`;
    }
    if (view.vars?.length) html += `<div class="scene-vars">${view.vars.map(variable => `<div class="variable"><span>${esc(variable.name)}</span><strong>${esc(variable.value)}</strong><small>int</small><div class="meter"><i style="--fill:${Math.max(4, Math.min(100, Math.abs(Number(variable.value) || 0) * 5))}%"></i></div></div>`).join('')}</div>`;
    for (const array of view.arrays || []) {
      const chars = entityById(panel.targetId)?.facilityId.startsWith('strings');
      html += `<div class="memory-block"><div class="memory-title"><code>${esc(array.name)}</code><span>容量 ${array.values.length}</span></div><div class="memory-cells">${array.values.map((value, index) => `<div class="memory-cell${index === array.cursor ? ' current' : ''}${chars && value === 0 ? ' terminator' : ''}"><small>[${index}]</small><strong>${esc(chars ? value === 0 ? '\\0' : String.fromCharCode(value) : value)}</strong>${chars ? `<em>ASCII ${esc(value)}</em>` : ''}</div>`).join('')}</div></div>`;
    }
    for (const pointer of view.pointers || []) html += `<div class="pointer-wire"><span>${esc(pointer.name)}</span><i aria-hidden="true"></i><span>${pointer.target ? '&amp;' + esc(pointer.target) : 'NULL'}</span></div>`;
    for (const frame of view.frames || []) html += `<div class="call-frame"><strong>${esc(frame.name)} · 局部作用域</strong><div>${(frame.vars || []).map(variable => `<span>${esc(variable.name)} = ${esc(variable.value)}</span>`).join('')}</div></div>`;
    if (view.output !== undefined && view.output !== '') html += `<div class="scene-output"><span>现场输出</span><code>${esc(view.output)}</code></div>`;
    return html;
  }

  function facilityContent() {
    const entity = entityById(panel.targetId);
    const state = save.world.facilities[entity.facilityId] || CL.Facilities.create(entity.facilityId);
    const view = CL.Facilities.view(state);
    const tools = view.tools || [];
    if (activeTool >= tools.length) activeTool = 0;
    const tool = tools[activeTool];
    let html = `<p class="panel-intro">${esc(view.story || '将装置接入正确的对象，观察每次执行如何改变现场。')}</p><div class="goal-line">${esc(view.objective)}</div>${facilityScene(view)}`;
    if (view.done || completed(entity.facilityId)) html += `<div class="facility-success"><strong>修复成功 · 新的道路已连通</strong><p>回到岛上看看变化吧。你也可以继续在这台装置上试验。</p>${button('close', '回到岛上', '', true)}</div>`;
    html += `<div class="facility-tools"><h3>装置控制台</h3><div class="tool-tabs">${tools.map((entry, index) => `<button type="button" data-action="tool" data-index="${index}" data-generation="${panelGeneration}" aria-pressed="${activeTool === index}">${esc(entry.title || entry.button)}</button>`).join('')}</div>`;
    if (tool) {
      const draft = drafts.get(`${entity.facilityId}:${tool.type}`) || {};
      const fields = (tool.fields || []).map((field, index) => {
        const fieldId = `machine-field-${index}`;
        const initial = Object.hasOwn(draft, field.name) ? draft[field.name] : field.value ?? '';
        const control = field.kind === 'select' ? `<select id="${fieldId}" name="${esc(field.name)}">${(field.options || []).map(option => `<option value="${esc(option.value)}"${String(option.value) === String(initial) ? ' selected' : ''}>${esc(option.label)}</option>`).join('')}</select>` : `<input id="${fieldId}" name="${esc(field.name)}" type="${field.kind === 'number' ? 'number' : 'text'}" value="${esc(initial)}" ${field.kind === 'number' ? `step="${field.step || 1}"${Number.isFinite(field.min) ? ` min="${field.min}"` : ''}${Number.isFinite(field.max) ? ` max="${field.max}"` : ''}` : 'maxlength="32"'} required autocomplete="off">`;
        return `<label for="${fieldId}">${esc(field.label)}${control}</label>`;
      }).join('');
      html += `<form class="tool-form" data-tool="${esc(tool.type)}" data-generation="${panelGeneration}" novalidate><div class="operation-circuit" aria-label="当前装置接线"></div><div class="fields-grid">${fields}</div><button type="submit" class="btn btn-gold">${esc(tool.button || '执行操作')}</button></form>`;
    }
    html += `</div><div id="facility-feedback" class="facility-feedback" data-kind="${esc(feedback?.status || 'ok')}" role="status">${esc(feedback?.message || '操作会真正改变装置。没有达到目标时，可以撤销或重新调整。')}</div><div class="facility-footer">${button('facility-undo', '撤销操作')}${button('facility-reset', '复位装置')}${button('hint', showHint ? '收起线索' : '伙伴提示')}${view.canStep !== undefined ? button('auto-run', loopTimer ? '暂停运行' : '连续运行') : ''}</div>${showHint ? `<p class="hint-note">${esc(view.hint)}</p>` : ''}<details class="code-mirror"${panel.codeOpen ? ' open' : ''}><summary>查看代码镜像 · 真实执行轨迹</summary><pre><code>${highlight((view.code || []).join('\n'))}</code></pre></details>`;
    return modal(entity.name || view.title, `${projection.island.name} · C 机制`, html);
  }

  function facilityFormState() {
    const form = root.querySelector('.tool-form');
    if (!form) return;
    const fields = Object.fromEntries([...form.querySelectorAll('input,select')].map(field => [field.name, field]));
    const hidden = new Set();
    const useSource = (source, literal, variable, off = false) => {
      if (!fields[source]) return;
      if (off) hidden.add(source);
      if (off || fields[source].value !== 'literal') hidden.add(literal);
      if (off || fields[source].value !== 'var') hidden.add(variable);
    };
    useSource('source', 'value', 'sourceVar');
    useSource('rhsSource', 'rhsValue', 'rhsVar', fields.calc?.value === 'none');
    useSource('rightSource', 'rightValue', 'rightVar');
    const single = fields.logic && ['single', '!'].includes(fields.logic.value);
    useSource('rightSource2', 'rightValue2', 'rightVar2', single);
    if (single) { hidden.add('sensor2'); hidden.add('compare2'); }
    for (const [name, field] of Object.entries(fields)) {
      field.closest('label').hidden = hidden.has(name);
      if (hidden.has(name)) {
        field.removeAttribute('aria-invalid');
        field.removeAttribute('aria-describedby');
        if (!field.checkValidity()) field.value = field.defaultValue;
      }
    }
    const preview = form.querySelector('.operation-circuit');
    if (!preview) return;
    const value = name => fields[name]?.value || '';
    const left = value('source') === 'var' ? value('sourceVar') : value('value');
    const right = value('rhsSource') === 'var' ? value('rhsVar') : value('rhsValue');
    const destination = fields.target ? value('target') : fields.pointer ? '*' + value('pointer') : fields.index ? 'a[' + value('index') + ']' : '';
    preview.hidden = !fields.op;
    if (fields.op) preview.innerHTML = `<span>${esc(left)}${fields.calc && value('calc') !== 'none' ? ' ' + esc(value('calc')) + ' ' + esc(right) : ''}</span><i aria-hidden="true">→</i><span>${esc(destination)} <small>${esc(value('op'))}</small></span>`;
  }

  function mapContent() {
    const rows = CL.AdventureData.islands.map((island, index) => {
      const count = save.world.completedFacilities.filter(id => id.startsWith(`${island.id}-`)).length;
      const opened = projection.openedIslands.includes(island.id);
      const visited = save.world.visited.includes(island.id);
      return `<div class="island-row${opened ? '' : ' locked'}"><span class="island-number">${String(index + 1).padStart(2, '0')}</span><div><h3>${esc(island.name)}</h3><p>${count} / 3 装置修复 · ${visited ? '已抵达' : opened ? '航路已开放' : '等待信标恢复'}</p></div>${island.id === save.player.islandId ? '<span class="island-state">你在这里</span>' : visited && save.camp.dock > 0 ? button('fast-travel', '快捷前往', `data-id="${esc(island.id)}"`) : '<span class="island-state">' + (opened ? '经船坞前往' : '未开放') + '</span>'}</div>`;
    }).join('');
    return modal('航海图', '群岛航路 · 七盏失落信标', `<p class="panel-intro">脚步会点亮地图。修复一座岛的三处装置，就能开启下一段航路；隐藏宝箱留在支路深处。</p><div class="atlas-map"><svg viewBox="0 0 280 200" aria-label="${esc(projection.island.name)}探索地图">${mapDrawing(true)}</svg></div><div class="island-list">${rows}</div><div class="btn-row">${button('find-portal', '寻找附近船坞')}${button('close', '回到探索', '', true)}</div>`, true);
  }

  function bagContent() {
    const materials = Object.entries(CL.AdventureData.items || {}).filter(([id, item]) => !id.includes('blueprint') && !id.includes('plan') && item?.type !== 'blueprint');
    const cards = materials.map(([id, item]) => `<div class="bag-item">${sprite(id.includes('crystal') ? 'crystal' : id.includes('gear') ? 'gear' : 'scroll')}<h3>${esc(itemName(id))}</h3><p>持有 <b>${save.bag[id] || 0}</b></p></div>`).join('');
    const blueprints = (projection.companionStyles || []).map(style => {
      const equipped = style.id === projection.companionStyle.id;
      return `<div class="collection${style.unlocked ? ' found' : ''}${equipped ? ' equipped' : ''}" style="--style-color:${esc(style.color)}">${sprite(style.unlocked ? 'companion-up' : 'scroll')}<span><i class="style-swatch" aria-hidden="true"></i>${esc(style.name)}</span><p>${style.unlocked ? '称号 · ' + esc(style.title) : '寻找对应浮岛的遗迹密藏'}</p>${equipped ? '<p>◆ 已装备</p>' : style.unlocked ? button('equip-style', '装备涂装与称号', `data-id="${esc(style.id)}" data-generation="${panelGeneration}"`) : '<p>尚未解锁</p>'}</div>`;
    }).join('');
    return modal('远征背包', '收藏与材料', `<div class="camp-portrait">${companionPortrait()}<div><h3>小铜 · ${esc(projection.companionStyle?.name || '机械伙伴')}</h3><p>工坊等级 ${save.camp.workshop} · 探索视野 ${projection.vision} 格</p><p>${esc(projection.radar || '升级工坊后，伙伴能感应更远处的宝箱。')}</p></div></div><h3 class="subheading">营地材料</h3><div class="bag-grid">${cards || '<p>从宝箱和修复奖励中寻找材料。</p>'}</div><h3 class="subheading">群岛收藏 · 伙伴涂装与称号</h3><div class="collection-grid">${blueprints}</div><p class="panel-intro" style="margin-top:20px">每张隐藏图纸解锁一套涂装和专属称号，可随时免费切换。齿轮币和材料可以在海岸营地升级灯塔、工坊与码头。</p>`);
  }

  function upgradeDefinition(id) {
    const definitions = CL.AdventureData.upgrades;
    return Array.isArray(definitions) ? definitions.find(entry => entry.id === id) || {} : definitions?.[id] || {};
  }
  function upgradeCost(definition, level) {
    if (Array.isArray(definition.costs)) return definition.costs[level] || {};
    return definition.costs?.[level + 1] || definition.levels?.[level]?.cost || {};
  }
  function costText(cost) {
    const values = [];
    if (cost.coins) values.push(`${cost.coins} 齿轮币`);
    for (const [id, quantity] of Object.entries(cost.bag || cost.items || {})) if (quantity) values.push(`${quantity} ${itemName(id)}`);
    return values.join(' ＋ ') || '查看营地配方';
  }
  function campContent() {
    const names = { beacon: '营地灯塔', workshop: '伙伴工坊', dock: '远征码头' };
    const descriptions = { beacon: '扩大探索视野，让地图上更远的角落亮起来。', workshop: '为小铜装上寻宝装备，扩大宝箱感应范围。', dock: '开放已访问浮岛的快捷往返，点亮远征航路。' };
    const cards = ['beacon', 'workshop', 'dock'].map(id => {
      const definition = upgradeDefinition(id);
      const level = save.camp[id] || 0;
      const max = definition.maxLevel || 3;
      const cost = upgradeCost(definition, level);
      const entity = projection.island.entities.find(item => item.type === 'camp' && item.buildingId === id);
      const nearby = isNear(entity);
      return `<article class="upgrade-card"><div class="upgrade-head">${sprite(id === 'beacon' ? level ? 'beacon-on' : 'beacon' : id === 'workshop' ? level ? 'workshop-up' : 'workshop' : 'dock')}<div><h3>${esc(definition.name || names[id])} <small>Lv. ${level} / ${max}</small></h3><p>${esc(definition.description || descriptions[id])}</p></div></div><p class="upgrade-cost">${level >= max ? '已经达到最高等级' : '下一级：' + esc(costText(cost))}</p>${level >= max ? button('close', '继续远征') : nearby ? button('upgrade', '建设升级', `data-id="${id}" data-target="${level + 1}" data-revision="${save.revision}" data-generation="${panelGeneration}"`, true) : button('find-camp', save.player.islandId === 'variables' ? '走到建筑旁' : '返回海岸后建设', `data-id="${id}"${save.player.islandId === 'variables' ? '' : ' disabled'}`)}</article>`;
    }).join('');
    return modal('海岸营地', '把收获变成下一次出发的力量', `<div class="camp-portrait">${companionPortrait()}<div><h3>小铜的远征之家</h3><p>${save.coins} 齿轮币 · 探索视野 ${projection.vision} 格</p><p>升级会改变营地建筑、伙伴外观与探索能力。</p></div></div>${cards}`);
  }

  function journalContent() {
    const notes = {
      variables: '赋值把表达式的结果存入目标对象。整除向零截断，余数保留被除数的符号。试着换一个来源，再看看电量的变化。',
      conditions: '比较与逻辑运算产生 0 或 1。改变传感器输入，观察条件边界如何让物资进入不同通道。',
      loops: '每一轮都先检查条件，再执行循环体，最后更新循环变量。终点是否包含在内，会改变机器人实际走过的路线。',
      arrays: '下标从 0 开始，长度不是合法下标。对一个槽位的写入只改变那个元素，遍历会按顺序处理多个元素。',
      functions: '实参值复制到形参。局部修改留在当前调用帧里；函数返回值要被接收，才能改变调用者的结果。',
      pointers: '指针保存对象引用。两个指针可以指向同一对象，重接其中一个不会重接另一个；经解引用写入会改变所指对象。',
      strings: '字符串从第一个字符读到首个零字符之前。零字符后面的槽位仍存在，追加字符时要为新的终止符留出容量。'
    };
    const imported = Object.keys(save.knowledge?.records || {}).length;
    const entries = CL.AdventureData.islands.map(island => {
      const entities = island.entities.filter(entity => entity.type === 'facility');
      const count = entities.filter(entity => completed(entity.facilityId)).length;
      return `<details class="journal-entry"${island.id === save.player.islandId ? ' open' : ''}><summary>${esc(island.name)}<small>${count} / 3 修复</small></summary><p>${esc(notes[island.id])}</p>${entities.map(entity => `<div class="journal-milestone">${completed(entity.facilityId) ? '◆ 已修复' : '◇ 等待发现'} · ${esc(entity.name)}</div>`).join('')}</details>`;
    }).join('');
    return modal('冒险日志', '学会的规则，走过的地方', `<p class="panel-intro">${projection.ending ? '七盏信标已恢复。你已完成主线远征，还可以回到支路寻找遗落的图纸。' : '让你看见的变化，成为理解代码的线索。靠近装置后，可随时打开代码镜像查看实际执行轨迹。'}${imported ? ` 已保留旧版 ${imported} 项学习记录。` : ''}</p>${entries}`);
  }

  function settingsContent() {
    const status = store.status();
    return modal('远征设置', '按照自己的节奏探索', `<label class="settings-row"><div><strong>减少动画</strong><span>关闭镜头缓动、海浪、伙伴浮动与开箱粒子。</span></div><input id="motion" type="checkbox"${save.settings.motion === 'reduced' ? ' checked' : ''}></label><label class="settings-row"><div><strong>开启游戏音效</strong><span>装置修复、开箱和升级时播放轻量音效。</span></div><input id="sound" type="checkbox"${save.settings.sound ? ' checked' : ''}></label><h3 class="subheading">操作手册</h3><ul class="help-list"><li>WASD／方向键移动，E 或 Enter 与邻近事物互动。</li><li>点击地面自动寻路；点击事物，角色会先走到旁边。</li><li>Esc 关闭面板。打开面板、切换窗口时暂停行走。</li><li>装置内自由试验，撤销和复位帮助你观察不同选择。</li></ul><h3 class="subheading">本地存档</h3><p class="panel-intro">${esc(status.reason || '远征位置、探索范围、装置、宝箱和成长已保存在当前浏览器。')} 使用同一浏览器和入口地址，可以继续你的旅途。</p>${button('flush', '重试保存进度')}`);
  }

  function npcContent() {
    const entity = entityById(panel.targetId);
    let lines = entity.dialogue || ['海风把古老的机器吹停了。岛上的路，需要有人重新接起来。'];
    if (!Array.isArray(lines)) lines = [String(lines)];
    if (save.world.completedFacilities.filter(id => id.startsWith(`${save.player.islandId}-`)).length === 3) lines = ['信标又亮起来了！新的航路已经开放，但支路里还有遗落的图纸等着你。', ...lines.slice(-1)];
    return modal(entity.name, '浮岛居民', `<div class="npc-portrait">${sprite('npc')}<span>${esc(projection.island.name)}<br>愿每次出发都有新的发现。</span></div><div class="dialogue-text">${lines.map(line => `<p>${esc(line)}</p>`).join('')}</div><div class="btn-row">${button('find-facility', '寻找待修复装置')}${button('close', '继续探索', '', true)}</div>`);
  }

  function showReward(before, after, name) {
    const items = [];
    if (after.coins > before.coins) items.push(`＋${after.coins - before.coins} 齿轮币`);
    if (after.player.xp > before.player.xp) items.push(`＋${after.player.xp - before.player.xp} 经验`);
    if (after.player.score > before.player.score) items.push(`＋${after.player.score - before.player.score} 积分`);
    for (const [id, quantity] of Object.entries(after.bag)) if (quantity > (before.bag[id] || 0)) {
      items.push(`＋${quantity - (before.bag[id] || 0)} ${itemName(id)}`);
      const style = Object.values(CL.AdventureData.companionStyles).find(entry => entry.blueprintId === id);
      if (style) items.push(`解锁「${style.name}」涂装与「${style.title}」称号`);
    }
    openPanel('reward', { title: name, items });
  }
  function panelFocusKey(node) {
    if (!node || !root.contains(node)) return null;
    if (node.id) return `id:${node.id}`;
    if (node.dataset.action) return `action:${node.dataset.action}:${node.dataset.id || node.dataset.index || ''}`;
    if (node.type === 'submit') return 'submit';
    return null;
  }
  function renderPanel() {
    if (!panel) return;
    const focusKey = panelFocusKey(document.activeElement);
    const scroll = root.querySelector('.panel-content')?.scrollTop || 0;
    panel.codeOpen = root.querySelector('.code-mirror')?.open ?? panel.codeOpen ?? false;
    panelGeneration++;
    let html;
    if (panel.kind === 'facility') html = facilityContent();
    else if (panel.kind === 'map') html = mapContent();
    else if (panel.kind === 'bag') html = bagContent();
    else if (panel.kind === 'camp') html = campContent();
    else if (panel.kind === 'journal') html = journalContent();
    else if (panel.kind === 'settings') html = settingsContent();
    else if (panel.kind === 'npc') html = npcContent();
    else html = `<div class="panel-backdrop" data-action="close"></div><section class="game-panel reward-panel" role="dialog" aria-modal="true" aria-labelledby="panel-title" tabindex="-1"><div class="panel-content"><p class="panel-eyebrow">探索有了新的收获</p><div class="reward-emblem">${sprite('chest-open')}</div><h2 id="panel-title">${esc(panel.title)}</h2><div class="reward-items">${panel.items.map(item => `<span>${esc(item)}</span>`).join('')}</div><p>宝藏已放入背包。<br>带上它，去看看下一条小路吧。</p>${button('close', '收好宝藏，继续探索', '', true)}</div></section>`;
    root.innerHTML = html;
    facilityFormState();
    if (focusKey) {
      const replacement = [...root.querySelectorAll('button,input,select,summary')].find(node => panelFocusKey(node) === focusKey && !node.disabled && !node.closest('[hidden]'));
      (replacement || root.querySelector('.game-panel')).focus({ preventScroll: true });
    }
    root.querySelector('.panel-content').scrollTop = scroll;
  }

  function applyFacility(operation) {
    if (panel?.kind !== 'facility') return;
    const outcome = dispatch({ type: 'facility', targetId: panel.targetId, operation }, { quiet: true });
    feedback = { status: outcome.status, message: outcome.message };
    if (outcome.status === 'blocked') {
      const node = $('#facility-feedback');
      node.textContent = outcome.message; node.dataset.kind = 'blocked';
    } else renderPanel();
  }
  function autoRun() {
    if (loopTimer) { stopLoop(); renderPanel(); return; }
    if (panel?.kind !== 'facility') return;
    const entity = entityById(panel.targetId);
    const current = save.world.facilities[entity.facilityId] || CL.Facilities.create(entity.facilityId);
    if (!CL.Facilities.view(current).canStep) { toast('先配置并启动装置，再进行连续运行。'); return; }
    let budget = 0;
    loopTimer = window.setInterval(() => {
      if (panel?.kind !== 'facility' || document.hidden || budget++ >= 80) { stopLoop(); if (panel) renderPanel(); return; }
      applyFacility({ type: 'step' });
      const state = save.world.facilities[entity.facilityId];
      if (!state || !CL.Facilities.view(state).canStep || feedback?.status === 'blocked') { stopLoop(); renderPanel(); }
    }, 350);
    renderPanel();
  }

  function findAndWalk(type, predicate = () => true) {
    const target = projection.island.entities.find(entity => entity.type === type && predicate(entity));
    closePanel();
    if (target) goToEntity(target);
    else toast(type === 'portal' ? '修复岛上的装置后，再从船坞继续远征。' : '这座岛的装置已恢复，沿着支路找找宝箱吧。');
  }

  document.addEventListener('click', event => {
    const direction = event.target.closest('[data-direction]');
    if (direction) { if (event.detail === 0) step(direction.dataset.direction); return; }
    const entityNode = event.target.closest('[data-entity]');
    if (entityNode && !panel) { goToEntity(entityById(entityNode.dataset.entity)); return; }
    const node = event.target.closest('[data-action]');
    if (!node || node.disabled || !node.isConnected) return;
    if (node.dataset.generation && Number(node.dataset.generation) !== panelGeneration) return;
    const action = node.dataset.action;
    if (action === 'close') closePanel();
    else if (['map', 'bag', 'journal', 'camp', 'settings'].includes(action)) openPanel(action);
    else if (action === 'interact') interactNearest();
    else if (action === 'nearby') { $('#nearby-menu').open = false; openEntity(node.dataset.id); }
    else if (action === 'tool') { activeTool = Number(node.dataset.index); renderPanel(); }
    else if (action === 'facility-undo') { stopLoop(); applyFacility({ type: 'undo' }); }
    else if (action === 'facility-reset') { stopLoop(); drafts.clear(); applyFacility({ type: 'reset' }); }
    else if (action === 'hint') { showHint = !showHint; renderPanel(); }
    else if (action === 'auto-run') autoRun();
    else if (action === 'upgrade') { dispatch({ type: 'upgradeCamp', buildingId: node.dataset.id, targetLevel: Number(node.dataset.target), expectedRevision: Number(node.dataset.revision) }); renderPanel(); }
    else if (action === 'equip-style') {
      const result = dispatch({ type: 'setSettings', companionStyle: node.dataset.id });
      if (result.status === 'ok') { renderPanel(); playSound('upgrade'); toast('小铜换上了新涂装，专属称号已佩戴。'); }
    }
    else if (action === 'fast-travel') { const result = dispatch({ type: 'fastTravel', islandId: node.dataset.id }); if (result.status === 'ok') closePanel(); }
    else if (action === 'find-camp') findAndWalk('camp', entity => entity.buildingId === node.dataset.id);
    else if (action === 'find-facility') findAndWalk('facility', entity => !completed(entity.facilityId));
    else if (action === 'find-portal') {
      const index = CL.AdventureData.islands.findIndex(island => island.id === save.player.islandId);
      const next = CL.AdventureData.islands[index + 1];
      findAndWalk('portal', entity => next ? entity.targetIsland === next.id : !entity.targetIsland);
    }
    else if (action === 'flush') { store.flush(); renderWorld(); renderPanel(); toast(store.status().dirty ? '当前还无法保存，请查看存档说明。' : '远征进度已保存。'); }
  });

  document.addEventListener('submit', event => {
    const form = event.target;
    if (!form.matches('.tool-form')) return;
    event.preventDefault();
    if (!form.isConnected || panel?.kind !== 'facility' || Number(form.dataset.generation) !== panelGeneration) return;
    const fields = [...form.querySelectorAll('input,select')];
    const invalid = fields.find(field => field.value === '' || !field.checkValidity());
    if (invalid) {
      invalid.setAttribute('aria-invalid', 'true'); invalid.setAttribute('aria-describedby', 'facility-feedback');
      text('#facility-feedback', '请检查字段范围，再拉动执行杆。'); invalid.focus(); return;
    }
    const values = Object.fromEntries(fields.map(field => [field.name, field.type === 'number' ? Number(field.value) : field.value]));
    const entity = entityById(panel.targetId);
    drafts.set(`${entity.facilityId}:${form.dataset.tool}`, values);
    stopLoop();
    applyFacility({ type: form.dataset.tool, ...values });
  });
  document.addEventListener('input', event => {
    if (event.target.closest('.tool-form') && panel?.kind === 'facility') facilityFormState();
  });
  document.addEventListener('change', event => {
    if (event.target.id === 'motion') { dispatch({ type: 'setSettings', motion: event.target.checked ? 'reduced' : 'system' }); }
    if (event.target.id === 'sound') { dispatch({ type: 'setSettings', sound: event.target.checked }); playSound('upgrade'); }
    const form = event.target.closest('.tool-form');
    if (form && panel?.kind === 'facility') {
      const entity = entityById(panel.targetId);
      drafts.set(`${entity.facilityId}:${form.dataset.tool}`, Object.fromEntries([...form.querySelectorAll('input,select')].map(field => [field.name, field.type === 'number' ? Number(field.value) : field.value])));
      facilityFormState();
    }
  });

  viewport.addEventListener('click', event => {
    if (panel || event.target.closest('button,details,.world-top-left,.world-bottom,.touch-controls')) return;
    const rect = viewport.getBoundingClientRect();
    const x = Math.floor((event.clientX - rect.left - camera.x) / TILE);
    const y = Math.floor((event.clientY - rect.top - camera.y) / TILE);
    if (!CL.World.isWalkable(save, save.player.islandId, x, y)) { toast('那里暂时走不过去，沿着小路探索吧。', 'blocked'); return; }
    const path = CL.World.findPath(save, x, y);
    if (!path?.length) return;
    walkPath(path);
  });
  document.querySelectorAll('[data-direction]').forEach(node => {
    node.addEventListener('pointerdown', event => {
      if (panel || event.button > 0) return;
      event.preventDefault();
      try { node.setPointerCapture(event.pointerId); } catch { /* 部分浏览器不提供指针捕获。 */ }
      hold(node.dataset.direction);
    });
    node.addEventListener('pointerup', stopHeld);
    node.addEventListener('pointercancel', stopHeld);
    node.addEventListener('lostpointercapture', stopHeld);
  });
  window.addEventListener('pointerup', stopHeld);
  window.addEventListener('pointercancel', stopHeld);
  document.addEventListener('keydown', event => {
    if (event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey) return;
    if (event.key === 'Escape' && panel) { event.preventDefault(); closePanel(); return; }
    if (panel) {
      if (event.key === 'Tab') {
        const nodes = [...root.querySelectorAll('button:not(:disabled),input,select,summary,[tabindex="0"]')].filter(node => !node.closest('[hidden]'));
        if (!nodes.length) return;
        if (event.shiftKey && (document.activeElement === nodes[0] || document.activeElement === root.querySelector('.game-panel'))) { event.preventDefault(); nodes.at(-1).focus(); }
        else if (!event.shiftKey && (document.activeElement === nodes.at(-1) || !root.contains(document.activeElement))) { event.preventDefault(); nodes[0].focus(); }
      }
      return;
    }
    if (/INPUT|SELECT|TEXTAREA/.test(event.target.tagName) || event.target.isContentEditable) return;
    const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    const direction = directions[key];
    if (direction) {
      // 原生按钮仍接受方向键之外的激活操作，世界移动统一走规则层。
      event.preventDefault(); if (!event.repeat) hold(direction); return;
    }
    if ((key === 'e' || key === 'Enter' && event.target === viewport) && !event.repeat) { event.preventDefault(); interactNearest(); }
  });
  document.addEventListener('keyup', event => {
    const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    if (directions[key] === heldDirection) stopHeld();
  });
  window.addEventListener('blur', stopMovement);
  document.addEventListener('visibilitychange', () => { if (document.hidden) stopMovement(); });
  window.addEventListener('resize', updateCamera);
  window.addEventListener('storage', event => {
    if (store.handleStorageEvent(event)) {
      stopMovement(); renderWorld();
      if (panel) renderPanel();
      toast('另一个页面更新了远征存档。当前进度保留在会话中，请刷新后继续。', 'blocked');
    }
  });
  window.addEventListener('pagehide', () => { stopMovement(); if (store.status().dirty) store.flush(); });

  CL.App = Object.freeze({ store, get state() { return store.snapshot(); }, get projection() { return CL.World.project(store.snapshot()); }, get panel() { return panel ? { ...panel } : null; }, refresh() { renderWorld(); if (panel) renderPanel(); } });
  renderWorld();
})(globalThis.CL = globalThis.CL || {});
