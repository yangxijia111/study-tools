(function (global) {
  'use strict';

  const CL = global.CL = global.CL || {};
  const width = 28;
  const height = 20;
  const topics = [
    { id: 'variables', name: '变量海岸', subtitle: '把数值送上浮岛', theme: { water: '#6b9eaa', ground: '#8ea879', accent: '#e8b15c' } },
    { id: 'conditions', name: '条件雾港', subtitle: '让判断决定航道', theme: { water: '#598c9c', ground: '#83a18d', accent: '#ed896d' } },
    { id: 'loops', name: '循环林地', subtitle: '沿着回环补给前行', theme: { water: '#548b9a', ground: '#9c9b70', accent: '#e6ca61' } },
    { id: 'arrays', name: '数组矿场', subtitle: '逐格找到安全路径', theme: { water: '#6799aa', ground: '#85a88d', accent: '#70c1a8' } },
    { id: 'functions', name: '函数工坊', subtitle: '把结果传向下一站', theme: { water: '#638da4', ground: '#8ca2a0', accent: '#78a9df' } },
    { id: 'pointers', name: '指针遗迹', subtitle: '沿着引用连接彼此', theme: { water: '#567c7b', ground: '#879d8c', accent: '#b9b876' } },
    { id: 'strings', name: '字符信标', subtitle: '追踪字符直到终止符', theme: { water: '#678ca2', ground: '#a78c99', accent: '#e39bb8' } }
  ];

  const items = {
    gear: { id: 'gear', name: '齿轮', type: 'material', description: '用于修理营地设施的金属齿轮。' },
    crystal: { id: 'crystal', name: '浮晶', type: 'material', description: '稳定浮岛能量的晶体。' }
  };
  const companionStyles = {
    copper: { id: 'copper', name: '原铜涂装', color: '#b88347', title: '初航旅人', blueprintId: null }
  };
  const styleNames = ['海岸琥珀', '雾港珊瑚', '林地麦金', '矿场青玉', '工坊天蓝', '遗迹苔金', '信标玫瑰'];
  const titles = ['海岸调度员', '雾港守门人', '林地巡航者', '矿场领航员', '工坊工程师', '遗迹寻路人', '信标传讯者'];
  topics.forEach((topic, index) => {
    const id = 'blueprint-' + topic.id;
    items[id] = { id, name: topic.name + '蓝图', type: 'blueprint', description: '从南岸遗迹中找到的独特收藏。',
      style: topic.id, color: topic.theme.accent, title: titles[index] };
    companionStyles[topic.id] = { id: topic.id, name: styleNames[index], color: topic.theme.accent, title: titles[index], blueprintId: id };
  });

  const upgrades = {
    beacon: { name: '营地信标', description: '逐级扩大探索视野，照亮更远的角落。', maxLevel: 3,
      costs: [{ coins: 10, items: { gear: 2 } }, { coins: 24, items: { gear: 4, crystal: 1 } }, { coins: 40, items: { gear: 6, crystal: 3 } }] },
    workshop: { name: '伙伴工坊', description: '让伙伴感应装置、补给箱和隐藏遗迹。', maxLevel: 3,
      costs: [{ coins: 12, items: { gear: 2 } }, { coins: 24, items: { gear: 4, crystal: 1 } }, { coins: 42, items: { gear: 6, crystal: 3 } }] },
    dock: { name: '往返码头', description: '在航海图上快捷往返已访问的浮岛。', maxLevel: 3,
      costs: [{ coins: 16, items: { gear: 3 } }, { coins: 30, items: { gear: 5, crystal: 2 } }, { coins: 48, items: { gear: 8, crystal: 4 } }] }
  };
  const rewards = {
    repair: { coins: 8, xp: 60, score: 100, items: { gear: 1 } },
    chest1: { coins: 14, xp: 20, score: 25, items: { gear: 3, crystal: 1 } },
    chest2: { coins: 18, xp: 25, score: 30, items: { gear: 3, crystal: 2 } },
    hidden: { coins: 22, xp: 30, score: 40, items: { gear: 2, crystal: 2 } }
  };
  const firstBridgeY = [10, 9, 11, 10, 12, 9, 11];
  const secondBridgeY = [10, 12, 9, 11, 8, 11, 10];

  const xpThresholds = [0, 100, 250, 450, 700, 1000, 1400, 1850, 2350, 2900];
  const hiddenPositions = [
    { x: 13, y: 17 }, { x: 14, y: 18 }, { x: 12, y: 17 },
    { x: 13, y: 18 }, { x: 14, y: 17 }, { x: 12, y: 18 }, { x: 13, y: 18 }
  ];
  const islandShapes = [
    { kind: 'oval', offset: 0 }, { kind: 'cliff', offset: 1 }, { kind: 'crescent', offset: -1 },
    { kind: 'terrace', offset: 1 }, { kind: 'ridge', offset: 0 }, { kind: 'bay', offset: -1 }, { kind: 'spire', offset: 1 }
  ];

  function keyFor(island, suffix) { return island.id + '-' + suffix; }

  function insideRoom(x, y, left, right, islandIndex, zone) {
    const shape = islandShapes[islandIndex];
    const center = (left + right) / 2 + (zone - 1) * 0.2;
    const span = (right - left) / 2;
    const t = Math.min(1, Math.abs((x - center) / span));
    const localY = y - 10 - shape.offset;
    const wave = Math.sin((x + islandIndex * 2 + zone) * 0.9);
    let radius;
    switch (shape.kind) {
      case 'cliff': radius = t > 0.72 ? 2 : 4; break;
      case 'crescent': radius = 2 + Math.floor(2 * (1 - t)) + (wave > 0.4 ? 1 : 0); break;
      case 'terrace': radius = (t < 0.45 ? 4 : t < 0.8 ? 3 : 2); break;
      case 'ridge': radius = 2 + Math.floor(2 * (1 - t)) + (wave > 0 ? 1 : 0); break;
      case 'bay': radius = 2 + Math.floor(2 * (1 - t)) - (wave < -0.65 ? 1 : 0); break;
      case 'spire': radius = 1 + Math.floor(3 * (1 - t)) + (x % 3 === islandIndex % 3 ? 1 : 0); break;
      default: radius = 1 + Math.floor(3 * Math.sqrt(Math.max(0, 1 - t * t))); break;
    }
    return Math.abs(localY) <= Math.max(1, radius);
  }

  function makeTileGrid(index) {
    const rows = Array.from({ length: height }, () => Array(width).fill('~'));
    const zones = [[1, 7], [9, 16], [18, 26]];
    zones.forEach((range, zone) => {
      for (let x = range[0]; x <= range[1]; x++) {
        for (let y = 5; y <= 16; y++) {
          if (insideRoom(x, y, range[0], range[1], index, zone)) {
            const noise = (x * 13 + y * 7 + index * 17 + zone * 5) % 11;
            rows[y][x] = noise === 0 ? ':' : noise === 1 ? '=' : '.';
          }
        }
      }
    });

    // 每座浮岛都保留同一条主路，地形轮廓、岔路和障碍按岛屿主题变化。
    for (let x = 1; x <= 26; x++) rows[10][x] = '=';
    rows[10][8] = '=';
    rows[10][17] = '=';

    const hidden = hiddenPositions[index];
    const branches = [
      { x: 5, top: 8, bottom: 10 },
      { x: 11, top: 8, bottom: 10 },
      { x: 14, top: 7, bottom: 10 },
      { x: 20, top: 8, bottom: 10 },
      { x: 23, top: 8, bottom: 10 },
      { x: hidden.x, top: 10, bottom: hidden.y }
    ];
    for (const branch of branches) {
      const start = Math.min(branch.top, branch.bottom);
      const end = Math.max(branch.top, branch.bottom);
      for (let y = start; y <= end; y++) rows[y][branch.x] = y === 10 ? '=' : ':';
    }
    for (let y = 10; y <= 13; y++) rows[y][4] = y === 10 ? '=' : ':';
    for (let y = 10; y <= 13; y++) rows[y][6] = y === 10 ? '=' : ':';
    rows[13][5] = ':';
    rows[13][6] = ':';
    rows[13][4] = ':';
    for (let y = 10; y < hidden.y; y++) rows[y][hidden.x] = y === 10 ? '=' : ':';
    rows[hidden.y][hidden.x] = ':';

    // 两条狭窄水道形成真正的单格桥，关闭时不能绕行。
    for (let y = 0; y < height; y++) {
      rows[y][8] = '~';
      rows[y][17] = '~';
    }
    rows[firstBridgeY[index]][8] = '=';
    rows[secondBridgeY[index]][17] = '=';
    for (const [near, far, targetY] of [[7, 9, firstBridgeY[index]], [16, 18, secondBridgeY[index]]]) {
      for (const x of [near, far]) for (let y = Math.min(targetY, 10); y <= Math.max(targetY, 10); y++) rows[y][x] = '=';
    }
    // 出生营地留有环行空地，建筑和居民不会堵住主航道。
    for (let y = 11; y <= 14; y++) for (let x = 1; x <= 6; x++) rows[y][x] = ':';
    rows[9][2] = ':';

    const rocks = [
      [[2, 7], [6, 13], [12, 6], [15, 13], [22, 6]],
      [[3, 13], [6, 7], [10, 6], [15, 12], [24, 13]],
      [[2, 8], [7, 12], [12, 7], [15, 14], [21, 6], [25, 12]],
      [[2, 13], [6, 7], [10, 13], [15, 6], [22, 12]],
      [[3, 7], [7, 13], [11, 6], [15, 13], [25, 7]],
      [[2, 12], [6, 7], [10, 6], [15, 13], [21, 13], [25, 7]],
      [[2, 7], [6, 13], [11, 13], [15, 6], [22, 7], [25, 13]]
    ][index];
    for (const [x, y] of rocks) if (rows[y][x] !== '~') rows[y][x] = '#';
    return rows.map(row => row.join(''));
  }

  function makeEntities(topic, index) {
    const facilityIds = [1, 2, 3].map(rank => keyFor(topic, rank));
    const hidden = hiddenPositions[index];
    const titles = [
      ['电量浮桥', '整箱补给', '负数账本'], ['通行闸门', '双重许可', '边界分流'],
      ['三段轨道', '累计补给', '倒数边界'], ['定位与改写', '巡检累加', '边界修复'],
      ['参数副本', '局部工作台', '返回接力'], ['对象接线', '共享目标', '引用补给'], ['字符改装', '短波广播', '容量守门']
    ][index];
    const entities = [
      { id: keyFor(topic, 'facility-1'), type: 'facility', x: 5, y: 8, name: titles[0], facilityId: facilityIds[0] },
      { id: keyFor(topic, 'chest-1'), type: 'chest', x: 11, y: 8, name: '桥头补给箱', requires: [facilityIds[0]] },
      { id: keyFor(topic, 'facility-2'), type: 'facility', x: 14, y: 7, name: titles[1], facilityId: facilityIds[1], requires: [facilityIds[0]] },
      { id: keyFor(topic, 'chest-2'), type: 'chest', x: 20, y: 8, name: '航路补给箱', requires: [facilityIds[1]] },
      { id: keyFor(topic, 'facility-3'), type: 'facility', x: 23, y: 8, name: titles[2], facilityId: facilityIds[2], requires: [facilityIds[1]] },
      { id: keyFor(topic, 'chest-hidden'), type: 'chest', x: hidden.x, y: hidden.y, name: '遗迹密藏', hidden: true, requires: [facilityIds[0]] },
      {
        id: keyFor(topic, 'guide'), type: 'npc', x: 6, y: 12, name: '漂流向导',
        dialogue: ['先通过第一座桥，沿着主路走到横坐标 ' + hidden.x + ' 的沙色岔口。', '从岔口一直向南走 ' + (hidden.y - 10) + ' 格，遗迹密藏就在尽头。']
      }
    ];
    if (index === 0) {
      entities.push(
        { id: 'camp-beacon', type: 'camp', x: 2, y: 12, name: '营地信标', buildingId: 'beacon' },
        { id: 'camp-workshop', type: 'camp', x: 4, y: 12, name: '伙伴工坊', buildingId: 'workshop' },
        { id: 'camp-dock', type: 'camp', x: 3, y: 13, name: '往返码头', buildingId: 'dock' }
      );
    }
    if (index > 0) {
      entities.push({ id: keyFor(topic, 'portal-in'), type: 'portal', x: 2, y: 9, name: '返航入口', targetIsland: topics[index - 1].id });
    }
    if (index < topics.length - 1) {
      entities.push({ id: keyFor(topic, 'portal-out'), type: 'portal', x: 26, y: 10, name: '前往下一浮岛', targetIsland: topics[index + 1].id,
        requires: facilityIds.slice() });
    } else {
      entities.push({ id: keyFor(topic, 'portal-out'), type: 'portal', x: 26, y: 10, name: '远征终点' });
    }
    return entities;
  }

  const islands = topics.map((topic, index) => {
    const facilityIds = [1, 2, 3].map(rank => keyFor(topic, rank));
    const entities = makeEntities(topic, index);
    const tiles = makeTileGrid(index).map(row => row.split(''));
    for (const entity of entities) tiles[entity.y][entity.x] = ':';
    return {
      id: topic.id,
      name: topic.name,
      subtitle: topic.subtitle,
      width,
      height,
      spawn: { x: 3, y: 10 },
      tiles: tiles.map(row => row.join('')),
      theme: Object.assign({}, topic.theme),
      entities,
      gates: [
        { id: topic.id + '-first-bridge', cells: [{ x: 8, y: firstBridgeY[index] }], requires: [facilityIds[0]] },
        { id: topic.id + '-second-bridge', cells: [{ x: 17, y: secondBridgeY[index] }], requires: [facilityIds[1]] }
      ]
    };
  });

  function clone(value) { return JSON.parse(JSON.stringify(value)); }
  const frozen = value => {
    if (value && typeof value === 'object' && !Object.isFrozen(value)) {
      Object.keys(value).forEach(key => frozen(value[key]));
      Object.freeze(value);
    }
    return value;
  };
  frozen(islands);
  frozen(items);
  frozen(companionStyles);
  frozen(upgrades);
  frozen(rewards);
  frozen(xpThresholds);

  CL.AdventureData = Object.freeze({
    width,
    height,
    islands,
    items,
    companionStyles,
    upgrades,
    rewards,
    xpThresholds,
    discoveryScore: 5,
    rewardFor(entity) {
      if (!entity) return null;
      const reward = entity.type === 'facility' ? rewards.repair : entity.type === 'chest'
        ? entity.hidden ? rewards.hidden : entity.id.endsWith('-chest-1') ? rewards.chest1 : rewards.chest2 : null;
      if (!reward) return null;
      const result = clone(reward);
      if (entity.hidden) {
        const island = islands.find(item => item.entities.some(candidate => candidate.id === entity.id));
        if (island) result.items['blueprint-' + island.id] = 1;
      }
      return result;
    },
    getIsland(id) { return clone(islands.find(island => island.id === id) || null); }
  });
})(globalThis);
