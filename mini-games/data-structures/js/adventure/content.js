(function (window) {
  'use strict';

  const G = window.G = window.G || {};
  const width = 28;
  const height = 20;
  const districtInfo = [
    { id: 'array', name: '载荷广场', subtitle: '把散落的货箱排进有序街巷', theme: { water: '#4d8d9b', ground: '#9db584', accent: '#f0bd67' }, facilities: ['铺板台', '仓库整备架', '货运编组台'], first: [8, 10], second: [17, 10], hidden: [12, 16], layout: 0 },
    { id: 'linkedlist', name: '星轨街区', subtitle: '沿着星轨接续每一段城市记忆', theme: { water: '#477e98', ground: '#8fae9a', accent: '#e7a4ce' }, facilities: ['星轨换接台', '灌溉接管台', '伙伴编队站'], first: [9, 9], second: [18, 12], hidden: [22, 3], layout: 1 },
    { id: 'stack', name: '层叠高地', subtitle: '向上叠放补给，再沿原路回溯', theme: { water: '#488a9a', ground: '#a99d78', accent: '#f0a568' }, facilities: ['货物叠装台', '探洞回溯站', '反应炉控制台'], first: [7, 11], second: [17, 9], hidden: [4, 16], layout: 2 },
    { id: 'queue', name: '候车港区', subtitle: '让乘客与货运都按抵达顺序出发', theme: { water: '#4d8798', ground: '#8aa9a4', accent: '#e6c86e' }, facilities: ['营地食堂', '渡口候船站', '广播哨站'], first: [8, 10], second: [16, 11], hidden: [25, 3], layout: 3 },
    { id: 'tree', name: '苗圃环城', subtitle: '让枝叶、供能与街道层层相连', theme: { water: '#4e8b86', ground: '#91ae78', accent: '#d7c86b' }, facilities: ['苗圃嫁接台', '供能分流树', '树屋巡检台'], first: [9, 12], second: [17, 8], hidden: [13, 16], layout: 4 },
    { id: 'graph', name: '联路新区', subtitle: '踏勘交叉路网，找到彼此相连的节点', theme: { water: '#4c8296', ground: '#8fa5a4', accent: '#7bc8d2' }, facilities: ['道路施工台', '勘探前哨', '救援导航台'], first: [7, 9], second: [18, 11], hidden: [20, 3], layout: 5 },
    { id: 'hash', name: '密钥旧城', subtitle: '按键索引街坊深处的遗物与信标', theme: { water: '#497b8d', ground: '#a59778', accent: '#cd9ee2' }, facilities: ['实体钥匙柜', '遗物档案馆', '传送信标台'], first: [8, 11], second: [16, 10], hidden: [24, 16], layout: 6 },
    { id: 'heap', name: '云端中枢', subtitle: '优先调度最急需的维修与补给', theme: { water: '#4d8494', ground: '#9cae92', accent: '#83b8ed' }, facilities: ['营地急救塔', '自动工坊', '补给调度台'], first: [9, 10], second: [17, 9], hidden: [3, 16], layout: 7 }
  ];
  const districtsById = Object.create(null);
  const items = {
    gear: { id: 'gear', name: '零件', type: 'material', description: '用于营地建筑升级的城市通用零件。' },
    crystal: { id: 'crystal', name: '能量晶', type: 'material', description: '为高阶观测、工坊与电车设备供能。' }
  };
  const companionStyles = {
    copper: { id: 'copper', name: '初始铜色', color: '#b88347', title: '数据城新旅人', blueprintId: null }
  };
  const styleNames = ['载荷琥珀', '星轨紫光', '层叠熔金', '候船晴空', '苗圃新芽', '联路青岚', '旧城秘银', '云端极光'];
  const titles = ['广场整备员', '星轨接线师', '高地回溯者', '港区调度员', '苗圃巡护员', '联路勘探员', '遗物检索员', '云端调度师'];

  const upgrades = {
    beacon: {
      name: '观测塔', description: '每级扩大一格视野，让地图外缘和营地支路更早显现。', maxLevel: 3,
      effects: ['视野半径 +1', '视野半径 +1', '视野半径 +1'],
      costs: [
        { coins: 8, items: { gear: 2 } },
        { coins: 20, items: { gear: 4, crystal: 1 } },
        { coins: 36, items: { gear: 6, crystal: 3 } }
      ]
    },
    workshop: {
      name: '伙伴工坊', description: '逐级扩大伙伴雷达：近处目标、远处与密藏信号，最终可扫描全区。', maxLevel: 3,
      effects: ['6 格内指示最近设施', '12 格内感应隐藏箱', '全区扫描未修设施与未领宝箱'],
      costs: [
        { coins: 8, items: { gear: 2 } },
        { coins: 22, items: { gear: 4, crystal: 1 } },
        { coins: 38, items: { gear: 6, crystal: 3 } }
      ]
    },
    dock: {
      name: '电车站', description: '一级往返已访问街区，二级扩展到全部开放街区，三级快速抵达时优先在面向出发地的站台旁落客。', maxLevel: 3,
      effects: ['快速往返已访问街区，落在街区出生点', '可直达所有已开放街区，包括未访问街区', '快速抵达时改在朝向出发街区的进出站台旁落客'],
      costs: [
        { coins: 10, items: { gear: 3 } },
        { coins: 24, items: { gear: 4, crystal: 1 } },
        { coins: 40, items: { gear: 6, crystal: 3 } }
      ]
    }
  };
  const rewards = {
    repair: { coins: 8, xp: 60, score: 100, items: { gear: 1 } },
    chest1: { coins: 14, xp: 20, score: 25, items: { gear: 3, crystal: 1 } },
    chest2: { coins: 18, xp: 25, score: 30, items: { gear: 3, crystal: 2 } },
    hidden: { coins: 22, xp: 30, score: 40, items: { gear: 2, crystal: 2 } }
  };
  const xpThresholds = [0, 100, 250, 450, 700, 1000, 1400, 1850, 2350, 2900, 3550, 4300, 5200];

  const layouts = [
    { gardens: [[2, 2, 4, 4], [19, 2, 5, 3], [2, 15, 5, 3], [20, 15, 4, 3]], buildings: [[2, 3, 2, 2], [20, 3, 3, 2], [2, 16, 3, 2], [21, 16, 2, 2]], water: [[19, 5, 2, 1]] },
    { gardens: [[2, 2, 6, 3], [20, 3, 5, 3], [1, 15, 6, 3], [20, 15, 6, 3]], buildings: [[3, 3, 3, 2], [21, 4, 3, 2], [2, 16, 3, 2], [22, 16, 3, 2]], water: [[3, 6, 4, 1], [21, 7, 4, 1]] },
    { gardens: [[1, 2, 3, 4], [20, 2, 5, 3], [1, 15, 5, 4], [21, 15, 5, 3]], buildings: [[2, 3, 2, 2], [21, 3, 3, 2], [2, 16, 3, 2], [22, 16, 2, 2]], water: [[19, 4, 1, 3], [3, 14, 3, 1]] },
    { gardens: [[2, 2, 4, 4], [20, 2, 6, 3], [1, 15, 4, 4], [20, 15, 5, 3]], buildings: [[2, 3, 3, 2], [21, 3, 4, 2], [2, 16, 2, 2], [21, 16, 3, 2]], water: [[2, 7, 4, 1], [20, 7, 5, 1]] },
    { gardens: [[1, 2, 5, 4], [20, 2, 5, 4], [1, 15, 5, 4], [20, 15, 5, 4]], buildings: [[3, 3, 2, 2], [21, 3, 3, 2], [2, 16, 3, 2], [21, 16, 3, 2]], water: [[22, 7, 2, 2]] },
    { gardens: [[1, 2, 4, 4], [21, 2, 5, 4], [1, 15, 5, 4], [21, 15, 5, 3]], buildings: [[2, 3, 2, 2], [22, 3, 3, 2], [2, 16, 3, 2], [22, 16, 3, 2]], water: [[19, 4, 2, 3], [3, 7, 2, 1]] },
    { gardens: [[1, 2, 4, 3], [21, 2, 6, 4], [2, 15, 4, 3], [21, 15, 5, 4]], buildings: [[2, 3, 2, 2], [22, 3, 4, 2], [2, 16, 3, 2], [22, 16, 3, 2]], water: [[3, 6, 3, 1], [21, 7, 4, 1]] },
    { gardens: [[2, 2, 4, 4], [20, 2, 5, 4], [1, 15, 5, 3], [21, 15, 4, 4]], buildings: [[3, 3, 2, 2], [21, 3, 3, 2], [2, 16, 3, 2], [22, 16, 2, 2]], water: [[20, 8, 4, 1]] }
  ];

  const setRect = (grid, rect, tile) => {
    const [x, y, w, h] = rect;
    for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) {
      if (xx >= 0 && yy >= 0 && xx < width && yy < height) grid[yy][xx] = tile;
    }
  };
  const setLine = (grid, x1, y1, x2, y2, tile) => {
    if (x1 === x2) for (let y = Math.min(y1, y2); y <= Math.max(y1, y2); y++) grid[y][x1] = tile;
    else if (y1 === y2) for (let x = Math.min(x1, x2); x <= Math.max(x1, x2); x++) grid[y1][x] = tile;
  };
  const facilityId = (districtId, rank) => districtId + '-' + rank;

  function makeTiles(info) {
    const grid = Array.from({ length: height }, () => Array(width).fill('.'));
    const layout = layouts[info.layout];
    for (const area of layout.gardens) setRect(grid, area, ':');
    for (const area of layout.water) setRect(grid, area, '~');
    for (const area of layout.buildings) setRect(grid, area, '#');

    // 主街、设施支路和营地步道构成真实可步行的城区路网。
    setLine(grid, 1, 10, 26, 10, '=');
    for (const [x, y] of [[5, 8], [11, 8], [14, 7], [20, 8], [23, 8], info.hidden]) setLine(grid, x, y, x, 10, '=');
    setLine(grid, 6, 10, 6, 14, '=');
    setLine(grid, 1, 10, 1, 9, '=');
    setLine(grid, 25, 10, 26, 10, '=');
    for (const [bridgeX, bridgeY] of [info.first, info.second]) {
      const upper = Math.min(10, bridgeY);
      const lower = Math.max(10, bridgeY);
      setLine(grid, bridgeX - 1, upper, bridgeX - 1, lower, '=');
      setLine(grid, bridgeX + 1, upper, bridgeX + 1, lower, '=');
    }
    // 运河横贯南北，只有各自的一格桥面能通过；桥位随街区地形改变。
    for (const [bridgeX, bridgeY] of [info.first, info.second]) {
      for (let y = 0; y < height; y++) grid[y][bridgeX] = '~';
      grid[bridgeY][bridgeX] = '=';
    }

    // 隐藏支路不能被外观装饰堵死；实体脚下留作可通行地面。
    for (let y = Math.min(10, info.hidden[1]); y <= Math.max(10, info.hidden[1]); y++) grid[y][info.hidden[0]] = '=';
    const clear = [[3, 10], [3, 9], [5, 8], [11, 8], [14, 7], [20, 8], [23, 8], info.hidden,
      [6, 12], [2, 12], [4, 12], [3, 13], [6, 14], [1, 9], [26, 10]];
    for (const [x, y] of clear) grid[y][x] = y === 10 ? '=' : (grid[y][x] === ':' ? ':' : '.');
    return grid.map(row => row.join(''));
  }

  function makeEntities(info, index) {
    const hiddenRequires = info.hidden[0] > info.second[0] ? [facilityId(info.id, 2)]
      : info.hidden[0] > info.first[0] ? [facilityId(info.id, 1)] : [];
    const facilityPositions = [[5, 8], [14, 7], [23, 8]];
    const chestPositions = [[11, 8], [20, 8], info.hidden];
    const entities = [];
    info.facilities.forEach((name, i) => entities.push({
      id: info.id + '-facility-' + (i + 1), type: 'facility', x: facilityPositions[i][0], y: facilityPositions[i][1], name,
      facilityId: facilityId(info.id, i + 1), requires: i === 1 ? [facilityId(info.id, 1)] : i === 2 ? [facilityId(info.id, 2)] : []
    }));
    entities.push(
      { id: info.id + '-chest-1', type: 'chest', x: chestPositions[0][0], y: chestPositions[0][1], name: '桥后补给箱', requires: [facilityId(info.id, 1)] },
      { id: info.id + '-chest-2', type: 'chest', x: chestPositions[1][0], y: chestPositions[1][1], name: '远街补给箱', requires: [facilityId(info.id, 2)] },
      { id: info.id + '-chest-hidden', type: 'chest', x: chestPositions[2][0], y: chestPositions[2][1], name: '隐巷密藏', hidden: true, requires: hiddenRequires }
    );
    const hiddenDirection = info.hidden[1] < 10 ? '北' : '南';
    entities.push({ id: info.id + '-guide', type: 'npc', x: 6, y: 12, name: '街区向导', requires: [],
      dialogue: ['沿主街找到横坐标 ' + info.hidden[0] + ' 的岔路口。', '从路口向' + hiddenDirection + '走 ' + Math.abs(info.hidden[1] - 10) + ' 格，尽头就是隐巷密藏。'] });
    if (index === 0) {
      entities.push(
        { id: 'camp-beacon', type: 'camp', x: 2, y: 12, name: '观测塔', buildingId: 'beacon', requires: [] },
        { id: 'camp-workshop', type: 'camp', x: 4, y: 12, name: '伙伴工坊', buildingId: 'workshop', requires: [] },
        { id: 'camp-dock', type: 'camp', x: 3, y: 13, name: '电车站', buildingId: 'dock', requires: [] },
        { id: 'training-center', type: 'training', x: 6, y: 14, name: '训练中心', requires: [] }
      );
    }
    if (index > 0) entities.push({ id: info.id + '-portal-in', type: 'portal', x: 1, y: 9, name: '返程电车站', targetDistrict: districtInfo[index - 1].id, requires: [] });
    if (index < districtInfo.length - 1) entities.push({
      id: info.id + '-portal-out', type: 'portal', x: 26, y: 10, name: '前往下一街区', targetDistrict: districtInfo[index + 1].id,
      requires: [facilityId(info.id, 1), facilityId(info.id, 2), facilityId(info.id, 3)]
    });
    else entities.push({ id: info.id + '-portal-out', type: 'portal', x: 26, y: 10, name: '城市核心终点', requires: [facilityId(info.id, 1), facilityId(info.id, 2), facilityId(info.id, 3)] });
    return entities;
  }

  districtInfo.forEach((info, index) => {
    const entities = makeEntities(info, index);
    const tiles = makeTiles(info).map(row => row.split(''));
    for (const entity of entities) tiles[entity.y][entity.x] = tiles[entity.y][entity.x] === '~' || tiles[entity.y][entity.x] === '#' ? '.' : tiles[entity.y][entity.x];
    const firstId = facilityId(info.id, 1);
    const secondId = facilityId(info.id, 2);
    const district = {
      id: info.id, name: info.name, subtitle: info.subtitle, width, height, spawn: { x: 3, y: 10 },
      tiles: tiles.map(row => row.join('')), theme: Object.assign({}, info.theme), entities,
      gates: [
        { id: info.id + '-bridge-1', cells: [{ x: info.first[0], y: info.first[1] }], requires: [firstId] },
        { id: info.id + '-bridge-2', cells: [{ x: info.second[0], y: info.second[1] }], requires: [secondId] }
      ]
    };
    districtsById[info.id] = district;
  });

  districtInfo.forEach((info, index) => {
    const blueprintId = 'blueprint-' + info.id;
    items[blueprintId] = { id: blueprintId, name: info.name + '图纸', type: 'blueprint', description: '在' + info.name + '的隐巷密藏中找到的涂装图纸。', style: info.id, color: info.theme.accent, title: titles[index] };
    companionStyles[info.id] = { id: info.id, name: styleNames[index], color: info.theme.accent, title: titles[index], blueprintId };
  });

  const clone = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value));
  function freeze(value) {
    if (value && typeof value === 'object' && !Object.isFrozen(value)) {
      Object.keys(value).forEach(key => freeze(value[key]));
      Object.freeze(value);
    }
    return value;
  }
  const districts = districtInfo.map(info => districtsById[info.id]);
  freeze(districts);
  freeze(items);
  freeze(companionStyles);
  freeze(upgrades);
  freeze(rewards);
  freeze(xpThresholds);

  G.ExplorationContent = Object.freeze({
    width, height, districts, items, companionStyles, upgrades, rewards, xpThresholds, discoveryScore: 5,
    rewardFor(entity) {
      if (!entity) return null;
      let reward = null;
      if (entity.type === 'facility') reward = rewards.repair;
      else if (entity.type === 'chest') reward = entity.hidden ? rewards.hidden : entity.id.endsWith('-chest-1') ? rewards.chest1 : rewards.chest2;
      if (!reward) return null;
      const payout = clone(reward);
      if (entity.type === 'chest' && entity.hidden) {
        const owner = districts.find(district => district.entities.some(candidate => candidate.id === entity.id));
        if (owner) payout.items['blueprint-' + owner.id] = 1;
      }
      return payout;
    },
    getDistrict(id) { return clone(districtsById[id] || null); }
  });
})(globalThis.window || globalThis);
