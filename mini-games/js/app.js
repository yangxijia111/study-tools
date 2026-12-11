(() => {
  "use strict";

  const C = globalThis.WORDWILD_CONTENT;
  const E = globalThis.WORDWILD_ENGINE;
  const X = globalThis.WORDWILD_EXAM_ENGINE;
  if (!C || !E) return;

  const regionIcons = ["🌳", "🏘️", "⛵", "🪨", "🎈", "🏰"];
  const skills = {
    word: "词语辨认",
    listen: "耳朵侦察",
    spell: "拼写补给",
    sentence: "句子搭建",
    dialogue: "勇气对话",
    boss: "守关考验"
  };
  const relicIcons = ["🌱", "🔔", "🐚", "☀️", "☁️", "⭐"];
  const decorations = [
    { id: "mushroom", name: "蘑菇精灵", icon: "🍄", price: 75, description: "熟悉每一条林间小径。", tint: "#f8eee5" },
    { id: "star", name: "星星旅行家", icon: "🌟", price: 100, description: "给每段旅程添一点星光。", tint: "#f9f0d7" },
    { id: "bear", name: "森林小熊", icon: "🐻", price: 125, description: "慢慢走，也会到达远方。", tint: "#f2e9df" },
    { id: "cloud", name: "云朵精灵", icon: "☁️", price: 150, description: "带着高空的微风启程。", tint: "#eaf2f4" },
    { id: "flower", name: "花园邮差", icon: "🌼", price: 175, description: "把晨光森林的问候送给你。", tint: "#eff2df" },
    { id: "dragon", name: "灯塔小龙", icon: "🐲", price: 220, description: "守护六枚失落的词语碎片。", tint: "#ebf1df" }
  ];
  const missions = [
    { id: "first-step", icon: "🧭", title: "踏出第一步", description: "完成任意 1 个关卡", reward: 18, check: state => state.completed.length >= 1 },
    { id: "travel-book", icon: "📚", title: "装满旅行书", description: "在词语图鉴收集 10 个词", reward: 22, check: state => state.learned.length >= 10 },
    { id: "new-clues", icon: "🔎", title: "找到新线索", description: "学习两个不同区域的词语", reward: 20, check: state => new Set(state.learned.map(word => word.region)).size >= 2 },
    { id: "starlight-practice", icon: "✨", title: "星光练习", description: "任意 2 关获得三星", reward: 24, check: state => Object.values(state.stars).filter(stars => stars >= 3).length >= 2 }
  ];

  let state = E.loadState();
  E.ensureDaily(state);
  let page = "map";
  let selectedRegion = 0;
  let activeRun = null;
  let suspendedExamRun = null;
  let activeDialog = null;
  let vocabRegion = "all";
  let vocabularyMode = "learned";
  let examSubview = "expedition";
  let examRegionIndex = 0;
  let examDictionaryQuery = "";
  let examDictionaryLetter = "all";
  let examDictionaryStatus = "all";
  let examDictionaryPage = 1;
  let examWordCache = null;
  let toastTimer = 0;
  let saveNotice = "";
  let modalReturnFocus = null;

  const el = (selector, root) => (root || document).querySelector(selector);
  const esc = value => String(value == null ? "" : value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  const safeId = value => String(value).replace(/[^a-zA-Z0-9_-]/g, "");
  const regionFor = index => C.regions[Math.max(0, Math.min(C.regions.length - 1, index))];
  const levelKey = (region, level) => E.levelKey(region.id, level);
  const starsFor = (region, level) => Number(state.stars[levelKey(region, level)]) || 0;
  const starsText = (value, max) => "★".repeat(value) + "☆".repeat(Math.max(0, (max || 3) - value));
  const pct = (part, total) => total ? Math.round(part / total * 100) : 0;
  const currentRegionIndex = () => E.getBestRegionIndex(state);
  const learnedIn = regionId => state.learned.filter(word => word.region === regionId);
  const allWords = () => C.regions.flatMap(region => region.words.map(word => Object.assign({}, word, { region: region.id, regionName: region.name })));

  function avatarMarkup(size) {
    if (state.selectedFox && state.selectedFox !== "fox") {
      const item = decorations.find(decoration => decoration.id === state.selectedFox);
      if (item) return '<span class="avatar-emoji" style="font-size:' + (size || 58) + 'px;line-height:1" role="img" aria-label="伙伴装扮">' + item.icon + "</span>";
    }
    return '<img src="assets/fox.svg" alt="" width="' + (size || 58) + '" height="' + (size || 58) + '">';
  }

  function renderHeader() {
    const level = Math.floor(state.xp / 100) + 1;
    const into = state.xp % 100;
    return '<header class="topbar"><div class="shell topbar__inner">' +
      '<a class="brand" href="#main-content" data-action="home" aria-label="词境漫游首页"><span class="brand__symbol" aria-hidden="true">✦</span><span class="brand__word">词境漫游<small>WORDWILD</small></span></a>' +
      '<div class="topbar__right">' +
      '<span class="level-pill"><span>Lv.</span><strong>' + level + '</strong><span class="xp-meter" aria-label="距离下一级还需 ' + (100 - into) + ' 经验"><span class="xp-meter__fill" style="display:block;width:' + into + '%"></span></span></span>' +
      '<span class="stat-chip stat-chip--xp" title="冒险经验"><span class="stat-chip__icon">✦</span><span>' + state.xp + '</span></span>' +
      '<button class="stat-chip stat-chip--gems" type="button" data-action="shop" aria-label="进入旅行商店，拥有 ' + state.gems + ' 枚宝石"><span class="stat-chip__icon">◆</span><span>' + state.gems + '</span><span class="stat-label">宝石</span></button>' +
      '<button class="sound-button" type="button" data-action="settings" aria-label="打开设置" title="设置">⚙</button></div></div></header>';
  }

  function renderNav() {
    const items = [["map", "🗺️", "冒险地图"], ["words", "📖", "单词图鉴"], ["collection", "💎", "碎片收藏"], ["review", "🔁", "错词复习"], ["shop", "🎒", "旅行商店"], ["missions", "🎯", "今日任务"], ["achievements", "🏆", "成就图册"], ["exam", "✦", "专插本"]];
    return '<nav class="game-nav" style="grid-template-columns:repeat(8,minmax(0,1fr))" aria-label="游戏导航">' + items.map(item => {
      const isActionPage = item[0] === "missions" || item[0] === "achievements";
      const isActive = page === item[0];
      const action = isActionPage ? item[0] : "navigate";
      return '<button class="game-nav__button ' + (isActive ? "is-active" : "") + '" type="button" data-action="' + action + '"' + (isActionPage ? "" : ' data-page="' + item[0] + '"') + (isActive ? ' aria-current="page"' : "") + '><span aria-hidden="true">' + item[1] + "</span><span>" + item[2] + (item[0] === "review" && state.mistakes.length ? '<i class="nav-count">' + state.mistakes.length + "</i>" : "") + (item[0] === "missions" && state.daily.done ? '<i class="nav-done">✓</i>' : "") + "</span></button>";
    }).join("") + "</nav>";
  }

  function regionProgress(region) {
    let count = 0;
    for (let i = 0; i < region.levels.length; i++) if (state.completed.includes(levelKey(region, i))) count++;
    return count;
  }

  function renderMap() {
    const unlockedTo = currentRegionIndex();
    const shown = regionFor(selectedRegion);
    const completeCount = regionProgress(shown);
    const totalStars = shown.levels.reduce((sum, level, index) => sum + starsFor(shown, index), 0);
    const unlockedCount = C.regions.filter((_region, index) => index <= unlockedTo).length;
    const allPossibleStars = C.regions.reduce((sum, region) => sum + region.levels.length * 3, 0);
    const totalCollectedStars = Object.values(state.stars).reduce((sum, n) => sum + Number(n), 0);

    const points = [[13.8, 67], [29.1, 34.8], [46.1, 62], [61.1, 25.8], [77.2, 56.8], [88.1, 23.8]];
    const mapNodes = C.regions.map((region, index) => {
      const opened = index <= unlockedTo;
      const isSelected = index === selectedRegion;
      const stars = region.levels.reduce((sum, level, levelIndex) => sum + starsFor(region, levelIndex), 0);
      const at = points[index];
      const next = opened && index === unlockedTo;
      return '<button class="region-node ' + (opened ? "" : "is-locked") + " " + (isSelected ? "is-current" : "") + '" type="button" data-action="region" data-region="' + index + '" style="--x:' + at[0] + '%;--y:' + at[1] + "%;--node-color:" + esc(region.color) + '" aria-label="' + esc(region.name + (opened ? "，完成 " + regionProgress(region) + " 关" : "，尚未解锁")) + '"' + (opened ? "" : " aria-disabled=\"true\"") + ">" +
        '<span class="region-node__marker">' + regionIcons[index] + (opened ? "" : '<span class="region-node__lock" aria-hidden="true">⌑</span>') + "</span><span class=\"region-node__name\">" + esc(region.name) + "</span>" +
        (opened && (stars || next) ? '<span class="region-node__stars">' + (stars ? starsText(Math.min(3, Math.round(stars / Math.max(1, region.levels.length * 3) * 3))) : "● " + completeCount + "/" + shown.levels.length) + "</span>" : "") +
        "</button>";
    }).join("");

    const nextLevelIndex = shown.levels.findIndex((_level, index) => !state.completed.includes(levelKey(shown, index)));
    const proposedLevel = Math.max(0, nextLevelIndex);
    const allLevelsFinished = nextLevelIndex === -1;
    const levelList = shown.levels.map((level, index) => {
      const unlocked = E.isLevelUnlocked(state, shown, index);
      const passed = state.completed.includes(levelKey(shown, index));
      const isNext = unlocked && !passed && !shown.levels.slice(0, index).some((_item, j) => !state.completed.includes(levelKey(shown, j)));
      const starScore = starsFor(shown, index);
      const icon = ["🧩", "👂", "🔡", "🧱", "💬", "👑"][["word", "listen", "spell", "sentence", "dialogue", "boss"].indexOf(level.skill)] || "✦";
      return '<button class="path-card ' + (isNext ? "is-next" : "") + '" type="button" data-action="start" data-region="' + selectedRegion + '" data-level="' + index + '"' + (unlocked ? "" : " disabled") + ' aria-label="第 ' + (index + 1) + " 关：" + esc(level.name) + (passed ? "，" + starScore + " 星" : unlocked ? "" : "，未解锁") + '">' +
        '<span class="path-card__top"><span>' + (passed ? "✓ 已通关" : unlocked ? "第 " + (index + 1) + " 关" : "🔒 未解锁") + '</span><span class="path-card__icon">' + icon + "</span></span><span class=\"path-card__title\">" + esc(level.name) + '</span>' +
        (passed ? '<span class="path-card__stars" aria-label="' + starScore + ' 颗星">' + starsText(starScore, 3) + "</span>" : "") +
        "</button>";
    }).join("");

    const regionGlobalProgress = regionProgress(shown);
    return '<div class="game-header"><div><p class="eyebrow">你好，英语探险家 👋</p><h1>今天想去哪里？</h1><p class="game-header__sub">找到地图上闪闪发亮的下一站！</p></div><div class="header-actions"><button class="quiet-btn" type="button" data-action="missions">🎯 今日挑战</button><button class="quiet-btn leaderboard-btn" type="button" data-action="achievements">🏆 成就</button></div></div>' +
      '<section class="map-panel" aria-label="六大冒险区域的互动地图"><img class="map-image" src="assets/world-map.svg" alt="六座相连的奇幻岛屿冒险地图">' +
      '<span class="map-sparkle sparkle-a" aria-hidden="true">✦</span><span class="map-sparkle sparkle-b" aria-hidden="true">✧</span><span class="map-sparkle sparkle-c" aria-hidden="true">✦</span>' +
      '<span class="map-bubble"><span>✦</span> 通关关卡收集星星</span><span class="map-day">☁ 好奇心 · +1</span>' + mapNodes +
      '<span class="map-compass" aria-hidden="true">N ↑</span></section>' +
      '<div class="map-lower"><article class="region-card" style="--region-soft:' + esc(shown.color) + '1c"><span class="region-emblem">' + regionIcons[selectedRegion] + "</span><div class=\"region-card__copy\"><span class=\"region-card__label\">第 " + String(selectedRegion + 1).padStart(2, "0") + " 片大陆 · " + esc(shown.difficulty) + '</span><h2>' + esc(shown.name) + '</h2><p>' + esc(shown.topic) + "</p></div><div class=\"region-card__extra\"><strong>" + regionGlobalProgress + "/" + shown.levels.length + "</strong><span>关已完成</span></div></article>" +
      (allLevelsFinished ? '<button class="continue-card" type="button" data-action="continue-next"><span aria-hidden="true">🎉</span><strong>' + (selectedRegion === C.regions.length - 1 ? "踏上最终旅程" : "前往下一站") + "</strong></button>" :
        '<button class="continue-card" type="button" data-action="start" data-region="' + selectedRegion + '" data-level="' + proposedLevel + '"><span aria-hidden="true">' + (shown.levels[proposedLevel] && shown.levels[proposedLevel].skill === "boss" ? "👑" : "▶️") + '</span><strong>继续冒险</strong></button>') +
      "</div>" +
      '<section><div class="section-head"><h2>' + regionIcons[selectedRegion] + " " + esc(shown.name) + " · 六段旅程</h2><span>" + totalStars + " / 18 ⭐</span></div><div class=\"path-strip\" role=\"group\" aria-label=\"选择关卡\">" + levelList + "</div></section>" +
      `<section class="progress-card"><span class="progress-orb" style="--value:${pct(state.completed.length, C.regions.length * 6)}%" aria-label="${state.completed.length} 关已完成"><span>${pct(state.completed.length, 36)}%</span></span><span class="progress-card__text"><strong>你的环球英语旅程</strong><span>已经走过 ${unlockedCount} 个区域 · 集齐 ${state.collection.length} 枚碎片</span></span><span class="progress-card__relic">${relicIcons[Math.min(state.collection.length, relicIcons.length - 1)]}</span><span class="sr-only">已获得 ${totalCollectedStars} 颗星，满星总数 ${allPossibleStars}。</span></section>`;
  }

  function activeWordCount() {
    return state.learned.length;
  }

  function renderSide() {
    const daily = E.ensureDaily(state);
    const streak = [];
    const dayLabels = ["一", "二", "三", "四", "五", "六", "日"];
    const today = new Date();
    const monday = new Date(today);
    monday.setDate(today.getDate() - ((today.getDay() + 6) % 7));
    const offset = (today.getDay() + 6) % 7;
    for (let i = 0; i < 7; i++) {
      const date = new Date(monday);
      date.setDate(monday.getDate() + i);
      const marked = (state.activities || []).includes(E.dateKey(date));
      streak.push('<span class="week-day ' + (marked ? "is-active " : "") + (offset === i ? "is-today" : "") + '"><span class="week-day__dot">' + (marked ? "✓" : "·") + "</span>周" + dayLabels[i] + "</span>");
    }
    const dailyDone = daily.done;
    const guideRegion = regionFor(Math.min(currentRegionIndex(), C.regions.length - 1));
    const guideLines = ["等一下，路牌上的“quiet”是安静的意思！", "今天想听故事，还是先去找找星星？", "你认识的词越来越多啦，继续走走看！", "滴答，灯塔的方向在那片云朵后面！", "犯错也没关系，每位探险家都会学习。"];
    const guide = guideLines[state.completed.length % guideLines.length];

    return '<aside class="game-aside"><section class="aside-card daily-card"><div class="aside-heading"><span class="aside-title">今日小挑战</span><span class="aside-note">' + (dailyDone ? "已完成 ✓" : "⏱ 约 3 分钟") + '</span></div><div class="daily-card__art"><img src="assets/forest-camp.svg" alt="星光下的森林帐篷与篝火"></div><div class="daily-copy"><h3>' + (dailyDone ? "星灯已经点亮！" : "营火旁的七道谜题") + '</h3><p>' + (dailyDone ? "明天再来领取一份新的旅程。" : "做完 7 题，领 30 宝石和今日徽章。") + '</p><div class="daily-progress" role="progressbar" aria-label="今日挑战进度" aria-valuenow="' + daily.progress + '" aria-valuemin="0" aria-valuemax="7"><div class="daily-progress__fill" style="width:' + pct(daily.progress, 7) + '%"></div></div><button class="small-btn" type="button" data-action="' + (dailyDone ? "missions" : "daily") + '">' + (dailyDone ? "查看今日任务 ✓" : "▶ 开始挑战") + "</button></div></section>" +
      '<section class="aside-card guide-card"><div class="guide-card__text"><p>同行伙伴 · 转达' + esc(guideRegion.guide) + '的留言</p><h3>嗨，旅行家！</h3><span>' + esc(guide) + '</span></div><div class="guide-card__avatar">' + avatarMarkup(76) + "</div></section>" +
      '<section class="aside-card streak-card"><div class="streak-card__header"><strong>🔥 每周脚印</strong><span>' + state.streak + " 天连续出发</span></div><div class=\"week-row\">" + streak.join("") + "</div></section>" +
      '<section class="aside-card book-card"><div class="aside-heading"><span class="aside-title">📚 我的旅行书</span><span class="aside-note">Lv. ' + (Math.floor(state.xp / 100) + 1) + '</span></div><div class="book-card__body"><div class="book-stats"><span>已学词汇</span><strong>' + activeWordCount() + " 个</strong></div><div class=\"book-progress\"><div class=\"book-progress__fill\" style=\"width:" + Math.min(100, pct(activeWordCount(), 180)) + '%"></div></div><div class="book-stats" style="margin-top:11px"><span>待复习</span><strong>' + state.mistakes.length + " 个</strong></div></div></section></aside>";
  }

  function renderExamMapEntry() {
    const summary = X && X.ready ? X.stats(state.exam, E.dateKey()) : { seen: 0, completedGroups: 0 };
    return '<section class="exam-map-entry" aria-labelledby="exam-map-title"><span class="exam-map-entry__symbol" aria-hidden="true">✦</span><div class="exam-map-entry__copy"><span class="exam-map-entry__eyebrow">公开版基础词汇示例 · 120词</span><h2 id="exam-map-title">开启六域远征</h2><p>6站 × 20词（自写示例） · 先翻阅词卡，再完成认义与拼写。</p><span class="exam-map-entry__progress">已接触 ' + summary.seen + ' 词 · 已通过 ' + summary.completedGroups + ' 组</span></div><button class="exam-map-entry__button" type="button" data-action="navigate" data-page="exam" aria-label="进入基础词汇示例远征">进入远征 <span aria-hidden="true">→</span></button></section>';
  }

  function renderHome() {
    return '<main class="shell main-layout" id="main-content"><div class="game-column">' + renderNav() + renderExamMapEntry() + renderMap() + '</div>' + renderSide() + "</main>";
  }

  function renderWords() {
    const vocabulary = vocabularyMode === "learned"
      ? state.learned.map(learned => {
          const base = allWords().find(word => word.en === learned.en);
          return base || learned;
        }).filter(word => vocabRegion === "all" || word.region === vocabRegion)
      : allWords().filter(word => vocabRegion === "all" || word.region === vocabRegion);
    const sorted = vocabulary.slice().sort((a, b) => C.regions.findIndex(region => region.id === a.region) - C.regions.findIndex(region => region.id === b.region) || a.en.localeCompare(b.en));
    const regionSelector = '<label class="sr-only" for="vocab-region">按冒险区域筛选</label><select class="vocab-filter" id="vocab-region" data-action="vocab-region"><option value="all"' + (vocabRegion === "all" ? " selected" : "") + ">全部冒险区域</option>" + C.regions.map(region => '<option value="' + esc(region.id) + '"' + (vocabRegion === region.id ? " selected" : "") + ">" + esc(region.name) + "</option>").join("") + "</select>";
    const tabs = '<div class="vocab-tabs" role="tablist" aria-label="图鉴内容筛选"><button type="button" data-action="vocab-mode" data-mode="learned" role="tab" aria-selected="' + (vocabularyMode === "learned") + '" class="' + (vocabularyMode === "learned" ? "is-selected" : "") + '">已认识的词 (' + state.learned.length + ')</button><button type="button" data-action="vocab-mode" data-mode="all" role="tab" aria-selected="' + (vocabularyMode === "all") + '" class="' + (vocabularyMode === "all" ? "is-selected" : "") + '">旅途词库 (' + allWords().length + ")</button></div>";
    const rows = sorted.map(word => '<article class="vocab-row"><div><strong class="vocab-row__english" lang="en">' + esc(word.en) + '</strong><span class="vocab-row__ipa">' + esc(word.ipa || "") + "</span></div><span class=\"vocab-row__translation\">" + esc(word.zh) + "</span>" +
      '<button class="vocab-audio" type="button" data-action="speak" data-text="' + esc(word.en) + '" aria-label="播放 ' + esc(word.en) + ' 的发音">🔊</button>' +
      (word.example ? '<details class="vocab-example"><summary>看例句</summary><p lang="en">' + esc(word.example) + '</p><p>' + esc(word.translation || "") + '</p></details>' : "") + '</article>').join("");
    const empty = sorted.length === 0;
    return '<section class="content-page" aria-labelledby="page-title"><div class="book-page-head"><span class="book-page-head__icon">📖</span><div><h2 id="page-title">我的英语旅行书</h2><p>认识的新词都会在这里安家，也可以随时听一听发音。</p></div></div>' + tabs +
      '<div class="section-head"><h2>' + (vocabularyMode === "learned" ? "已经认识的词语" : "旅程中的 180 个词") + '</h2>' + regionSelector + "</div>" +
      (empty ? '<div class="empty-state"><span>🍃</span><strong>' + (state.learned.length ? "这个区域还没有新词入册" : "旅程刚刚开始") + '</strong><p>在冒险地图练习，答对的新词会收进旅行书。也可以切换到旅途词库，提前看看例句。</p><button class="small-btn" type="button" data-action="navigate" data-page="map">🗺 去地图闯关</button></div>' : '<div class="vocab-list">' + rows + "</div>") + "</section>";
  }

  function renderCollection() {
    const fragmentCount = state.collection.length;
    return '<section class="content-page" aria-labelledby="page-title"><div class="book-page-head"><span class="book-page-head__icon">💎</span><div><h2 id="page-title">天空灯塔的失落碎片</h2><p>' + fragmentCount + " / 6 枚回到你的旅程里。每座岛的守关者都保管着一枚碎片。</p></div></div><div class=\"section-head\"><h2>六座岛屿的旅程纪念</h2><span>集齐碎片 · 点亮天空</span></div><div class=\"collection-grid\">" +
      C.regions.map((region, index) => {
        const collected = state.collection.includes(region.id);
        return '<article class="collection-card ' + (collected ? "" : "is-empty") + '" style="--region-soft:' + esc(region.color) + "24" + '" aria-label="' + esc(region.name + (collected ? "，已经获得" : "，尚未获得")) + '"><span class="collection-card__icon">' + (collected ? relicIcons[index] : "🔒") + '</span><span><strong>' + esc(region.relic) + "</strong><span>" + esc(region.name) + " · " + (collected ? "已经收集" : "完成守关解锁") + "</span></span></article>";
      }).join("") + "</div><div class=\"section-head\"><h2>星星收藏</h2><span>⭐ " + Object.values(state.stars).reduce((sum, n) => sum + Number(n), 0) + " 颗星</span></div><div class=\"collection-note\"><span>🌟</span>关卡答得越准确，就能拿到越多星星。得到的最佳星级会留在地图上。</div></section>";
  }

  function renderReview() {
    const mistakes = state.mistakes.slice().sort((a, b) => b.count - a.count);
    const rows = mistakes.map(word => '<article class="vocab-row"><div><strong class="vocab-row__english">' + esc(word.en) + '</strong><span class="vocab-row__ipa">' + esc(word.region || "") + "</span></div><span class=\"vocab-row__translation\">" + esc(word.zh) + "</span>" +
      '<button class="vocab-audio" type="button" data-action="speak" data-text="' + esc(word.en) + '" aria-label="播放 ' + esc(word.en) + ' 的发音">🔊</button></article>').join("");
    return '<section class="content-page" aria-labelledby="page-title"><div class="review-banner"><div><h2 id="page-title">🌱 错词复习</h2><p>在旅途中记下来的词，可以换一个方式再遇见它们。</p></div>' +
      (mistakes.length ? '<button class="small-btn" type="button" data-action="review">↻ 复习这 ' + mistakes.length + " 个词</button>" : "") + "</div>" +
      '<div class="section-head"><h2>你的易错词收藏</h2><span>' + mistakes.length + " 个词待温习</span></div>" +
      (mistakes.length ? '<div class="vocab-list">' + rows + "</div>" : '<div class="empty-state"><span>🦋</span><strong>这本复习册还空着呢</strong><p>每次答错的词都会自动收进来，答对之后它就从复习本里毕业啦。</p><button class="small-btn" type="button" data-action="navigate" data-page="map">🗺 去地图闯关</button></div>') + "</section>";
  }

  function renderShop() {
    return '<section class="content-page" aria-labelledby="page-title"><div class="book-page-head"><span class="book-page-head__icon">🎒</span><div><h2 id="page-title">旅行用品小铺</h2><p>挑选一位同行伙伴。闯关、每日挑战都可以找到宝石。</p></div><span class="shop-wallet-inline">◆ ' + state.gems + "</span></div>" +
      '<div class="section-head"><h2>下一位同行伙伴</h2><span>解锁后可随时切换</span></div><div class="shop-grid">' +
      decorations.map(item => {
        const owned = state.cosmetics.includes(item.id);
        const wearing = state.selectedFox === item.id;
        return '<article class="shop-item" style="--item-tint:' + esc(item.tint) + '"><span class="shop-item__icon">' + item.icon + "</span><h3>" + esc(item.name) + "</h3><p>" + (wearing ? "正在陪你旅行" : owned ? "随时可以一起出发" : esc(item.description)) + "</p>" +
          (wearing ? '<button class="small-btn shop-wearing" type="button" disabled>✓ 正在同行</button>' : owned ? '<button class="small-btn" type="button" data-action="wear" data-decoration="' + esc(item.id) + '">邀请一起出发</button>' :
            '<button class="small-btn" type="button" data-action="buy" data-decoration="' + esc(item.id) + '"' + (state.gems < item.price ? " disabled" : "") + ">◆ " + item.price + " 宝石</button>") + "</article>";
      }).join("") + '</div><div class="shop-tip">◆ 宝石会保存在你的设备里。重复闯关也能继续收集。</div>' +
      '<button class="quiet-btn" type="button" data-action="wear" data-decoration="fox"' + (state.selectedFox === "fox" ? " disabled" : "") + '>' + (state.selectedFox === "fox" ? "🦊 小狐狸正在同行" : "🦊 邀请小狐狸回来") + '</button></section>';
  }

  function missionProgress() {
    const daily = E.ensureDaily(state);
    const items = missions.map(mission => {
      const done = mission.check(state);
      const claimed = state.missionClaims.includes(mission.id);
      return {
        id: mission.id, icon: mission.icon, title: mission.title, description: mission.description, reward: mission.reward,
        done: done, claimed: claimed, claimable: done && !claimed
      };
    });
    const claimed = state.dailyClaims.includes(daily.date);
    items.push({ id: "daily-" + daily.date, icon: "✨", title: "七题营火挑战", description: "完成今天的 7 道混合练习，结算时领取", reward: 30, done: daily.done || claimed, claimed: claimed, claimable: false });
    return items;
  }

  function renderMissions() {
    return missionProgress().map(mission => '<article class="mission"><span class="mission__icon">' + mission.icon + '</span><span class="mission__text"><strong>' + esc(mission.title) + '</strong><span>' + esc(mission.description) + '</span></span><span class="mission__reward">' +
      (mission.claimable ? '<button class="small-btn" type="button" data-action="claim-mission" data-mission="' + esc(mission.id) + '">领取 +' + mission.reward + ' 宝石</button>' : mission.claimed ? "✓ 已领取" : mission.done ? "✓ 已完成" : "◆ " + mission.reward + " 宝石") + "</span></article>"
    ).join("");
  }

  function claimMission(id) {
    const mission = missions.find(item => item.id === id);
    if (!mission || !mission.check(state) || state.missionClaims.includes(id)) return;
    state.gems += mission.reward;
    state.missionClaims.push(id);
    const saved = persist();
    if (activeDialog === "missions") showMissions();
    if (saved) notify("任务奖励已领取，获得 " + mission.reward + " 枚宝石！");
  }

  function earnedCount(items) {
    return (items || achievementProgress()).filter(item => item.unlocked).length;
  }

  function achievementProgress() {
    return [
      { icon: "🧭", name: "迈出第一步", description: "完成第一个关卡", unlocked: state.completed.length >= 1 },
      { icon: "🗺️", name: "森林小径", description: "完成晨光森林的旅程", unlocked: state.completed.includes("forest-6") },
      { icon: "🛶", name: "乘风启程", description: "开启珊瑚海港的冒险", unlocked: currentRegionIndex() >= 2 },
      { icon: "⭐", name: "接住星星", description: "任意关卡答对所有题", unlocked: Object.values(state.stars).some(stars => stars >= 3) },
      { icon: "🌟", name: "星光收藏家", description: "获得 6 关的三星", unlocked: Object.values(state.stars).filter(stars => stars === 3).length >= 6 },
      { icon: "📖", name: "三十个新朋友", description: "学会 30 个英语词汇", unlocked: state.learned.length >= 30 },
      { icon: "🔥", name: "常来走走", description: "连续练习 3 天", unlocked: state.streak >= 3 },
      { icon: "🌱", name: "旅程的见证", description: "找回 1 枚词语碎片", unlocked: state.collection.length >= 1 },
      { icon: "💎", name: "星语的守护者", description: "找齐全部 6 枚词语碎片", unlocked: state.collection.length === 6 },
      { icon: "🎒", name: "喜欢上学习", description: "完成 18 个不同关卡", unlocked: state.completed.length >= 18 },
      { icon: "🏅", name: "认真练习", description: "完成 5 个满分关卡", unlocked: state.perfect >= 5 },
      { icon: "☁️", name: "长大一点点", description: "学会 90 个新词", unlocked: state.learned.length >= 90 },
      { icon: "🎯", name: "营火常客", description: "完成今日挑战", unlocked: state.daily.done }
    ];
  }

  function renderAchievements() {
    const items = achievementProgress();
    return '<section class="content-page" aria-labelledby="page-title"><div class="book-page-head"><span class="book-page-head__icon">🏆</span><div><h2 id="page-title">旅程中的小小成就</h2><p>' + earnedCount(items) + " / " + items.length + " 个徽章已经在旅途中找到。</p></div></div><div class=\"section-head\"><h2>徽章图册</h2><span>每一步都算数</span></div><div class=\"achievement-list\">" + items.map(item => '<article class="achievement ' + (item.unlocked ? "" : "is-locked") + '"><span class="achievement__icon">' + (item.unlocked ? item.icon : "◌") + '</span><span><strong>' + esc(item.name) + "</strong><span>" + esc(item.description) + "</span></span></article>").join("") + "</div></section>";
  }

  function isExamRun(run) {
    return !!run && (run.type === "exam" || run.type === "exam-review");
  }

  function examCurrentRegionIndex() {
    if (!X || !X.ready) return 0;
    const next = X.nextGroup(state.exam);
    if (next) {
      const station = X.stations.find(item => item.id === next.stationId);
      if (station) return station.regionIndex;
    }
    return Math.max(0, C.regions.length - 1);
  }

  function renderExamTabs() {
    return '<div class="exam-subnav" role="tablist" aria-label="示例远征内容"><button class="' + (examSubview === "expedition" ? "is-selected" : "") + '" type="button" role="tab" aria-selected="' + (examSubview === "expedition") + '" data-action="exam-view" data-view="expedition">远征地图</button><button class="' + (examSubview === "dictionary" ? "is-selected" : "") + '" type="button" role="tab" aria-selected="' + (examSubview === "dictionary") + '" data-action="exam-view" data-view="dictionary">120词示例词典</button></div>';
  }

  function renderExamRegionTabs() {
    const progress = state.exam;
    return '<div class="exam-region-tabs" role="group" aria-label="选择远征区域">' + C.regions.map((region, index) => {
      const stations = X.stations.filter(station => station.regionIndex === index);
      const completeGroups = stations.reduce((count, station) => count + station.groups.filter((_group, groupIndex) => {
        const group = X.getGroup(progress, station.id, groupIndex);
        return group && group.completed;
      }).length, 0);
      const stamped = progress.regionClaims.includes(region.id);
      return '<button class="exam-region-tab ' + (examRegionIndex === index ? "is-selected" : "") + (stamped ? " is-stamped" : "") + '" type="button" data-action="exam-region" data-region-index="' + index + '" aria-pressed="' + (examRegionIndex === index) + '" aria-label="' + esc(region.name + '，' + completeGroups + ' / 4 组' + (stamped ? '，区域印章已获得' : '，区域印章未获得')) + '"><span aria-hidden="true">' + regionIcons[index] + '</span><span>' + esc(region.name) + '</span><small>' + completeGroups + ' / 4组</small><i aria-hidden="true">' + (stamped ? "✦" : "○") + '</i></button>';
    }).join("") + '</div>';
  }

  function renderExamStations(regionIndex) {
    const region = regionFor(regionIndex);
    const stations = X.stations.filter(station => station.regionIndex === regionIndex);
    return '<div class="exam-station-grid" aria-label="' + esc(region.name) + '的1个示例远征站点">' + stations.map(station => {
      const completeGroups = station.groups.map((_group, groupIndex) => X.getGroup(state.exam, station.id, groupIndex)).filter(group => group && group.completed).length;
      const stamped = state.exam.stationClaims.includes(station.id);
      const groups = station.groups.map((_wordIds, groupIndex) => {
        const group = X.getGroup(state.exam, station.id, groupIndex);
        if (!group) return "";
        const label = '第' + (groupIndex + 1) + '组' + (group.completed ? '，已通过，可重练' : group.unlocked ? '，已解锁' : '，尚未解锁');
        const mark = group.completed ? "✓" : group.unlocked ? String(groupIndex + 1) : "锁";
        return '<button class="exam-group-button ' + (group.completed ? "is-complete" : "") + '" type="button" data-action="exam-start-group" data-station="' + esc(station.id) + '" data-group="' + groupIndex + '" aria-label="' + esc('第' + station.number + '站，第' + (groupIndex + 1) + '组，5个词' + label) + '"' + (group.unlocked ? "" : " disabled") + '>' + mark + '</button>';
      }).join("");
      return '<article class="exam-station-card ' + (stamped ? "is-stamped" : "") + '"><div class="exam-station-card__heading"><span><strong>第 ' + String(station.number).padStart(3, "0") + ' 站</strong><small>' + completeGroups + ' / 4 组已通过</small></span><span class="exam-station-stamp" aria-label="' + (stamped ? "站点印章已获得" : "站点印章尚未获得") + '" title="' + (stamped ? "站点印章已获得" : "站点印章尚未获得") + '">' + (stamped ? "✦" : "○") + '</span></div><div class="exam-station-groups" role="group" aria-label="第' + station.number + '站的四组练习">' + groups + '</div></article>';
    }).join("") + '</div>';
  }

  function renderExamExpedition() {
    if (!X || !X.ready) return '<div class="empty-state exam-unavailable"><span aria-hidden="true">📚</span><strong>远征词库暂时无法载入</strong><p>' + esc(X ? X.contentError : "考试远征模块尚未载入。") + '</p></div>';
    const today = E.dateKey();
    const stats = X.stats(state.exam, today);
    const next = X.nextGroup(state.exam);
    const currentRegionIndex = examCurrentRegionIndex();
    const region = regionFor(currentRegionIndex);
    const dueWords = X.dueWords(state.exam, today, 5);
    let nextMarkup;
    if (suspendedExamRun) {
      const suspendedLabel = suspendedExamRun.type === "exam-review" ? "到期复习" : "示例远征练习";
      nextMarkup = '<article class="exam-next-card exam-next-card--resume"><span class="exam-next-card__icon" aria-hidden="true">Ⅱ</span><div><span class="exam-card-eyebrow">已暂停的练习</span><h3>继续刚才的' + suspendedLabel + '</h3><p>词卡位置、题目进度和已作答内容都已保留。</p></div><button class="exam-primary-button" type="button" data-action="exam-resume">继续练习</button></article>';
    } else if (next) {
      const station = X.stations.find(item => item.id === next.stationId);
      const nextRegion = station ? regionFor(station.regionIndex) : region;
      nextMarkup = '<article class="exam-next-card"><span class="exam-next-card__icon" aria-hidden="true">✦</span><div><span class="exam-card-eyebrow">下一组 · ' + esc(nextRegion.name) + '</span><h3>第 ' + (station ? String(station.number).padStart(3, "0") : "—") + ' 站 · 第 ' + (next.groupIndex + 1) + ' 组</h3><p>5 张可翻阅词卡，接着完成 10 道认义与拼写题。</p></div><button class="exam-primary-button" type="button" data-action="exam-start-next">开始学习</button></article>';
    } else {
      nextMarkup = '<article class="exam-next-card exam-next-card--complete"><span class="exam-next-card__icon" aria-hidden="true">✦</span><div><span class="exam-card-eyebrow">远征完成</span><h3>120个示例词都已通过</h3><p>可以到完整词典检索词义，或复习今天到期的词。</p></div></article>';
    }
    const regionStamps = C.regions.map((item, index) => '<span class="exam-stamp-chip ' + (state.exam.regionClaims.includes(item.id) ? "is-earned" : "") + '" aria-label="' + esc(item.name + (state.exam.regionClaims.includes(item.id) ? '区域印章已获得' : '区域印章未获得')) + '"><span aria-hidden="true">' + regionIcons[index] + '</span><span>' + esc(item.name) + '</span><strong>' + (state.exam.regionClaims.includes(item.id) ? "✦ 已盖章" : "待集齐") + '</strong></span>').join("");
    return '<div class="exam-metrics" aria-label="示例远征记忆进度"><article><strong>' + stats.seen + '<small> / 120</small></strong><span>已接触</span></article><article><strong>' + stats.consolidated + '<small> / 120</small></strong><span>已巩固</span></article><article><strong>' + stats.due + '</strong><span>今日待复习</span></article></div>' +
      '<section class="exam-overview"><div class="exam-overview__copy"><span class="exam-card-eyebrow">当前区域</span><h2>' + regionIcons[currentRegionIndex] + ' ' + esc(region.name) + '</h2><p>累计通过 ' + stats.completedGroups + ' / 24 组 · ' + stats.completedStations + ' / 6 站 · ' + stats.completedRegions + ' / 6 区</p></div><button class="exam-review-button" type="button" data-action="exam-review"' + (dueWords.length ? "" : " disabled") + '><strong>复习到期词</strong><span>' + (dueWords.length ? '开始今天的 ' + dueWords.length + ' 个词' : '今天暂无到期词') + '</span></button></section>' + nextMarkup +
      '<section class="exam-stamps" aria-labelledby="exam-stamp-title"><div class="section-head"><h2 id="exam-stamp-title">六域区域印章</h2><span>每区1站全部通过后获得</span></div><div class="exam-stamp-row">' + regionStamps + '</div></section>' +
      '<section class="exam-stations-section" aria-labelledby="exam-stations-title"><div class="section-head"><h2 id="exam-stations-title">远征站点</h2><span>每站4组 · 每组5词</span></div>' + renderExamRegionTabs() + renderExamStations(examRegionIndex) + '</section>';
  }

  function examWordStatusLabel(status) {
    return ({ new: "未接触", learning: "学习中", due: "今日待复习", consolidated: "已巩固" })[status] || "未接触";
  }

  function examWords() {
    if (examWordCache) return examWordCache;
    examWordCache = X && X.ready ? X.stations.flatMap(station => station.wordIds.map(id => X.getWord(id))).filter(Boolean).sort((left, right) => left.number - right.number) : [];
    return examWordCache;
  }

  function renderExamDictionaryResults() {
    if (!X || !X.ready) return '<div class="empty-state"><strong>词典暂不可用</strong><p>' + esc(X ? X.contentError : "考试远征模块尚未载入。") + '</p></div>';
    const query = examDictionaryQuery.trim().toLocaleLowerCase();
    const numberQuery = query.replace(/[^0-9]/g, "");
    const today = E.dateKey();
    const filtered = examWords().filter(word => {
      if (examDictionaryLetter !== "all" && word.en.trim().charAt(0).toLocaleUpperCase() !== examDictionaryLetter) return false;
      const status = X.wordStatus(state.exam, word.id, today);
      if (examDictionaryStatus !== "all" && status !== examDictionaryStatus) return false;
      if (!query) return true;
      return word.en.toLocaleLowerCase().includes(query) || word.zh.toLocaleLowerCase().includes(query) ||
        word.id.toLocaleLowerCase().includes(query) || (numberQuery && String(word.number).includes(numberQuery));
    });
    const totalPages = Math.max(1, Math.ceil(filtered.length / 30));
    examDictionaryPage = Math.min(Math.max(1, examDictionaryPage), totalPages);
    const start = (examDictionaryPage - 1) * 30;
    const rows = filtered.slice(start, start + 30).map(word => {
      const status = X.wordStatus(state.exam, word.id, today);
      const record = state.exam.words[word.id];
      const reviewDate = record && record.due ? record.due : "尚未安排";
      return '<article class="exam-word-row"><div class="exam-word-row__main"><div class="exam-word-row__title"><strong lang="en">' + esc(word.en) + '</strong><span>原编号 ' + String(word.number).padStart(4, "0") + ' · 词典第 ' + word.page + ' 页</span></div><div class="exam-word-row__details"><span lang="en">' + esc(word.ipa || "未标注音标") + '</span><span>' + esc(word.pos || "未标注词性") + '</span></div><p>' + esc(word.zh) + '</p><div class="exam-word-row__foot"><span class="exam-status exam-status--' + status + '">' + examWordStatusLabel(status) + '</span><span>下次复习：' + esc(reviewDate) + '</span></div></div><button class="vocab-audio" type="button" data-action="speak" data-text="' + esc(word.en) + '" aria-label="播放 ' + esc(word.en) + ' 的发音">🔊</button></article>';
    }).join("");
    return '<div class="exam-dictionary-result-head"><span>找到 ' + filtered.length + ' 个词</span><span>第 ' + examDictionaryPage + ' / ' + totalPages + ' 页 · 每页最多30词</span></div>' +
      (rows ? '<div class="exam-word-list">' + rows + '</div>' : '<div class="empty-state exam-dictionary-empty"><span aria-hidden="true">⌕</span><strong>没有找到符合条件的词</strong><p>试试英文、中文释义、原编号，或调整筛选条件。</p></div>') +
      '<nav class="exam-pagination" aria-label="词典分页"><button class="quiet-btn" type="button" data-action="exam-page-prev"' + (examDictionaryPage <= 1 ? " disabled" : "") + '>上一页</button><span>第 ' + examDictionaryPage + ' 页，共 ' + totalPages + ' 页</span><button class="quiet-btn" type="button" data-action="exam-page-next"' + (examDictionaryPage >= totalPages ? " disabled" : "") + '>下一页</button></nav>';
  }

  function renderExamDictionary() {
    const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("").map(letter => '<option value="' + letter + '"' + (examDictionaryLetter === letter ? " selected" : "") + '>' + letter + '</option>').join("");
    return '<section class="exam-dictionary" aria-label="基础英语示例词典"><div class="exam-dictionary-toolbar"><div class="exam-search-field"><label class="sr-only" for="exam-dictionary-search">搜索英文、中文释义或原编号</label><input id="exam-dictionary-search" type="search" autocomplete="off" value="' + esc(examDictionaryQuery) + '" placeholder="搜索英文、中文或原编号" aria-label="搜索英文、中文释义或原编号"></div><label class="exam-filter-field">首字母<select id="exam-letter" aria-label="按英文首字母筛选"><option value="all"' + (examDictionaryLetter === "all" ? " selected" : "") + '>全部字母</option>' + letters + '</select></label><label class="exam-filter-field">记忆状态<select id="exam-status" aria-label="按记忆状态筛选"><option value="all"' + (examDictionaryStatus === "all" ? " selected" : "") + '>全部状态</option><option value="new"' + (examDictionaryStatus === "new" ? " selected" : "") + '>未接触</option><option value="learning"' + (examDictionaryStatus === "learning" ? " selected" : "") + '>学习中</option><option value="due"' + (examDictionaryStatus === "due" ? " selected" : "") + '>今日待复习</option><option value="consolidated"' + (examDictionaryStatus === "consolidated" ? " selected" : "") + '>已巩固</option></select></label></div><div id="exam-dictionary-results" aria-live="polite">' + renderExamDictionaryResults() + '</div></section>';
  }

  function renderExamPage() {
    const body = examSubview === "dictionary" ? renderExamDictionary() : renderExamExpedition();
    return '<section class="content-page exam-page" aria-labelledby="page-title"><div class="book-page-head exam-page-head"><span class="book-page-head__icon" aria-hidden="true">✦</span><div><h2 id="page-title">基础词汇示例远征</h2><p>六个区域 · ' + X.stations.length + '个站点 · 每站四组，每组五个词。原有36关仍在冒险地图中保留。</p></div></div>' + renderExamTabs() + body + '</section>';
  }

  function renderPage() {
    if (page === "exam") return renderExamPage();
    if (page === "words") return renderWords();
    if (page === "collection") return renderCollection();
    if (page === "review") return renderReview();
    if (page === "shop") return renderShop();
    if (page === "achievements") return renderAchievements();
    if (page === "missions") return '<section class="content-page overlay-page" aria-labelledby="page-title"><div class="book-page-head"><span class="book-page-head__icon">🎯</span><div><h2 id="page-title">旅途上的今日挑战</h2><p>每天稍微练一练，今天学过的词也会留得更牢。</p></div></div><div class="mission-list" style="margin-top:17px">' + renderMissions() + '</div><div class="dialog__foot">四个旅程任务各可领取一次；每日挑战的奖励在完成挑战时领取。</div></section>';
    return renderMap();
  }

  function storageNotice() {
    if (state.storageIssue && state.storageIssue.kind === "conflict") return "存档冲突，请刷新";
    if (saveNotice || state.storageIssue) return saveNotice || "尚未保存，请稍后重试";
    return "已保存到此设备";
  }

  function render() {
    const host = el("#app");
    if (!host) return;
    E.ensureDaily(state);
    const content = page === "map" ? renderHome() : '<main class="shell main-layout" id="main-content"><div class="game-column">' + renderNav() + renderPage() + '</div>' + renderSide() + "</main>";
    host.innerHTML = renderHeader() + content + '<footer class="site-footer"><span>🗺 词境漫游 Wordwild</span><span>每学会一个词，就多走一小步。</span><span class="footer-mini">' + state.completed.length + " / 36 关 · " + state.collection.length + " / 6 碎片 · " + esc(storageNotice()) + "</span></footer>";
  }

  function notify(message) {
    const root = el("#toast-root");
    if (!root) return;
    root.textContent = message;
    root.classList.add("toast", "is-visible");
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => root.classList.remove("is-visible"), 2300);
  }

  function persist() {
    E.ensureDaily(state);
    const saved = E.saveState(state) === true;
    saveNotice = saved ? "" : state.storageIssue && state.storageIssue.kind === "conflict" ? "存档冲突，请刷新" : "尚未保存，请稍后重试";
    render();
    if (!saved) notify(saveNotice);
    return saved;
  }

  function pickDistractors(list, correct, count, random) {
    const unique = [];
    list.forEach(item => {
      if (item && item !== correct && !unique.includes(item)) unique.push(item);
    });
    return E.shuffle(unique, random).slice(0, count);
  }

  function seededRandom(seed) {
    let value = seed >>> 0;
    return () => {
      value += 0x6D2B79F5;
      let t = value;
      t = Math.imul(t ^ t >>> 15, t | 1);
      t ^= t + Math.imul(t ^ t >>> 7, t | 61);
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  function allRegionWords(regionIndex) {
    const region = regionFor(regionIndex);
    return region.words.map(word => Object.assign({}, word, { region: region.id }));
  }

  function pickPracticeItem(list, key, rng, seen, preferNew) {
    const remaining = list.filter(item => !seen.has(item[key]));
    const fresh = preferNew ? remaining.filter(item => !state.learned.some(word => word.en === item.en)) : [];
    const pool = fresh.length ? fresh : remaining.length ? remaining : list;
    const item = pool[Math.floor(rng() * pool.length)];
    seen.add(item[key]);
    return item;
  }

  function makeWordQuestion(wordList, mode, rng, seen) {
    const word = pickPracticeItem(wordList, "en", rng, seen, true);
    const allMeanings = wordList.map(item => item.zh);
    const allSpellings = wordList.map(item => item.en);
    const isListening = mode === "listen";
    const choices = isListening
      ? [word.zh].concat(pickDistractors(allMeanings, word.zh, 3, rng))
      : [word.en].concat(pickDistractors(allSpellings, word.en, 3, rng));
    const options = E.shuffle(choices, rng);
    return {
      kind: isListening ? "listen" : "word",
      prompt: isListening ? "听一听，选出你听到的意思。" : "这段旅途中，“" + word.zh + "”用英文怎么说？",
      sub: isListening ? "" : "选出最适合这个词的英语表达",
      options: options,
      correctIndex: options.indexOf(isListening ? word.zh : word.en),
      sound: isListening ? word.en : "",
      word: word,
      explanation: word.en + " · " + word.zh + (word.ipa ? " · " + word.ipa : "")
    };
  }

  function makeSpellQuestion(wordList, rng, seen) {
    const word = pickPracticeItem(wordList, "en", rng, seen, true);
    return {
      kind: "spell",
      prompt: "帮旅行笔记补上英文单词。",
      sub: "写出这个词；不确定时，想想沿途看到的东西。",
      answer: word.en,
      word: word,
      explanation: "正确拼写： " + word.en + " · " + word.zh
    };
  }

  function makeSentenceQuestion(sentences, rng, seen) {
    const sentence = pickPracticeItem(sentences, "en", rng, seen, false);
    const tokens = sentence.en.trim().split(/\s+/);
    const shuffledTokens = E.shuffle(tokens.map((text, index) => ({ text: text, index: index })), rng);
    return {
      kind: "sentence",
      prompt: "把旅行笔记排成正确的英语句子。",
      sub: "点击下方单词，把句子一块一块搭起来。",
      sentence: sentence,
      tokens: shuffledTokens,
      answer: tokens.join(" ").replace(/[.!?]+$/, "").toLowerCase(),
      explanation: sentence.en + " · " + sentence.zh,
      note: sentence.note
    };
  }

  function makeDialogueQuestion(dialogue, rng) {
    const answer = dialogue.choices[dialogue.answer];
    const options = E.shuffle(dialogue.choices, rng);
    return {
      kind: "dialogue",
      prompt: dialogue.line,
      sub: dialogue.translation,
      speaker: dialogue.speaker,
      options: options,
      correctIndex: options.indexOf(answer),
      explanation: answer,
      note: dialogue.explanation
    };
  }

  function createExamRun(type, stationId, groupIndex) {
    if (!X || !X.ready) return null;
    const today = E.dateKey();
    let group = null;
    let words = [];
    if (type === "exam") {
      group = X.getGroup(state.exam, stationId, groupIndex);
      if (!group || !group.unlocked || group.words.some(word => !word)) return null;
      words = group.words;
    } else if (type === "exam-review") {
      words = X.dueWords(state.exam, today, 5);
      if (!words.length) return null;
    } else return null;
    const wordIds = words.map(word => word.id);
    const questions = X.createQuestions(wordIds, Date.now() >>> 0);
    if (questions.length !== wordIds.length * 2) return null;
    const wordAnswers = Object.fromEntries(wordIds.map(id => [id, { recognitionCorrect: false, spellingCorrect: false, hasRecognition: false, hasSpelling: false }]));
    return {
      type, region: null, level: null, levelIndex: 0, stationId: group ? group.stationId : null,
      groupIndex: group ? group.groupIndex : null, group: group, examWords: words, wordIds: wordIds,
      questions: questions, index: 0, correct: 0, mistakes: 0, lives: 3, answered: false,
      sentenceSelection: [], combo: 0, wordAnswers: wordAnswers, date: today,
      phase: type === "exam" ? "cards" : "questions", cardIndex: 0, cardFlipped: false,
      visitedCards: new Set(type === "exam" ? [0] : [])
    };
  }

  function generateRun(runKind, regionIndex, levelIndex, options) {
    if (runKind === "exam") return createExamRun("exam", options && options.stationId, options && options.groupIndex);
    if (runKind === "exam-review") return createExamRun("exam-review");
    const region = regionFor(regionIndex);
    const seed = Date.now() >>> 0;
    const rng = seededRandom(seed);
    const seenWords = new Set();
    const seenSentences = new Set();
    const seenDialogues = new Set();
    let list = allRegionWords(regionIndex);
    if (runKind === "review") {
      const mistakes = state.mistakes.slice();
      const mixed = E.shuffle(mistakes, rng).slice(0, 7).map(mistake => {
        const found = allWords().find(word => word.en === mistake.en);
        return Object.assign({}, found || mistake, { region: mistake.region });
      });
      if (!mixed.length) return null;
      list = mixed;
      const pool = allWords();
      const questions = mixed.map(word => {
        const candidates = pool.filter(candidate => candidate.en !== word.en).map(candidate => candidate.en);
        const options = E.shuffle([word.en].concat(pickDistractors(candidates, word.en, 3, rng)), rng);
        return { kind: "review", prompt: "旅行笔记里记下了“" + word.zh + "”，还记得它的英文吗？", sub: "选出你要重新记住的词。", options: options, correctIndex: options.indexOf(word.en), word: word, explanation: word.en + " · " + word.zh + (word.ipa ? " · " + word.ipa : "") };
      });
      return { type: "review", region: region, level: null, levelIndex: 0, questions: questions, index: 0, correct: 0, mistakes: 0, lives: 3, answered: false, sentenceSelection: [], combo: 0 };
    }

    if (runKind === "daily") {
      const accessible = C.regions.slice(0, currentRegionIndex() + 1);
      const questions = [];
      for (let i = 0; i < 7; i++) {
        const chapter = accessible[i % accessible.length];
        const chapterIndex = C.regions.indexOf(chapter);
        const chapterWords = allRegionWords(chapterIndex);
        const modes = ["word", "listen", "spell", "sentence", "dialogue", "word", "sentence"];
        const mode = modes[i];
        if (mode === "sentence") questions.push(makeSentenceQuestion(chapter.sentences, rng, seenSentences));
        else if (mode === "dialogue") questions.push(makeDialogueQuestion(pickPracticeItem(chapter.dialogues, "line", rng, seenDialogues, false), rng));
        else if (mode === "spell") questions.push(makeSpellQuestion(chapterWords, rng, seenWords));
        else questions.push(makeWordQuestion(chapterWords, mode, rng, seenWords));
        questions[questions.length - 1].region = chapter;
      }
      return { type: "daily", region: accessible[0], level: null, levelIndex: 0, questions: questions, index: 0, correct: 0, mistakes: 0, lives: 3, answered: false, sentenceSelection: [], combo: 0 };
    }

    const level = region.levels[levelIndex];
    const questions = [];
    const roundSize = 5;
    const skillsForBoss = ["word", "listen", "spell", "sentence", "dialogue"];
    for (let i = 0; i < roundSize; i++) {
      const skill = level.skill === "boss" ? skillsForBoss[i] : level.skill;
      if (skill === "word" || skill === "listen") questions.push(makeWordQuestion(list, skill, rng, seenWords));
      else if (skill === "spell") questions.push(makeSpellQuestion(list, rng, seenWords));
      else if (skill === "sentence") questions.push(makeSentenceQuestion(region.sentences, rng, seenSentences));
      else if (skill === "dialogue") questions.push(makeDialogueQuestion(pickPracticeItem(region.dialogues, "line", rng, seenDialogues, false), rng));
    }
    return { type: "level", region: region, level: level, levelIndex: levelIndex, questions: questions, index: 0, correct: 0, mistakes: 0, lives: 3, answered: false, sentenceSelection: [], combo: 0 };
  }

  function startRun(kind, regionIndex, levelIndex, options) {
    const daily = E.ensureDaily(state);
    if (activeRun) {
      if (!activeRun.finished) createDialogueConfirm();
      return;
    }
    if (kind === "daily" && daily.done) {
      notify("今天的营火挑战已经完成，明天再来吧！");
      return;
    }
    if (kind === "level" && !E.isLevelUnlocked(state, regionFor(regionIndex), levelIndex)) {
      notify("先完成前面的旅程，下一关就会亮起来。");
      return;
    }
    if ((kind === "exam" || kind === "exam-review") && (!X || !X.ready)) {
      notify("示例远征词库暂时无法载入。");
      return;
    }
    if (kind === "exam-review" && !X.dueWords(state.exam, E.dateKey(), 5).length) {
      notify("今天没有到期复习词，先去完成下一组远征吧。");
      return;
    }
    const run = generateRun(kind, regionIndex, levelIndex, options);
    if (!run) {
      notify(kind === "exam-review" ? "没有可开始的到期复习词。" : kind === "exam" ? "这一组暂时无法生成练习，请稍后重试。" : "复习册还没有新内容。先去地图走走吧！");
      return;
    }
    if (kind === "daily") run.date = E.dateKey();
    rememberModalFocus();
    activeDialog = null;
    activeRun = run;
    renderQuestion();
  }

  function questionCaption(run, question) {
    if (run.type === "exam") return question.kind === "spell" ? "示例远征 · 拼写" : question.kind === "listen" ? "示例远征 · 听力认义" : "示例远征 · 词义认读";
    if (run.type === "exam-review") return question.kind === "spell" ? "到期复习 · 拼写" : question.kind === "listen" ? "到期复习 · 听力认义" : "到期复习 · 词义认读";
    if (question.kind === "review") return "复习本 · 找回记忆";
    if (question.kind === "listen") return "👂 听力 · 仔细听";
    if (question.kind === "spell") return "🔡 拼写 · 笔尖准备好";
    if (question.kind === "sentence") return "🧱 句子 · 一块块搭建";
    if (question.kind === "dialogue") return "💬 对话 · " + esc(question.speaker || "路上的伙伴");
    if (run.type === "daily") return "🔥 今日挑战 · 冒险 " + (run.index + 1);
    if (run.level && run.level.skill === "boss") return ["🌳 森林总管","🌊 海风守望者","👑 最终守关"][Math.min(C.regions.indexOf(run.region), 2)] + " · 综合试炼";
    return skills[question.kind] || "旅途练习";
  }

  function renderChoiceOptions(run, question) {
    return '<div class="answer-grid" role="group" aria-label="选择答案">' + question.options.map((option, index) => {
      let resultClass = "";
      if (run.answered && index === question.correctIndex) resultClass = " is-right";
      else if (run.answered && index === run.chosen && !run.lastCorrect) resultClass = " is-wrong";
      return '<button class="answer-option' + resultClass + '" type="button" data-action="choose" data-index="' + index + '" aria-pressed="' + (run.chosen === index) + '"' + (run.answered ? " disabled" : "") + ">" +
        '<span class="option-index">' + String.fromCharCode(65 + index) + '</span><span>' + esc(option) + "</span>" +
        (run.answered && index === question.correctIndex ? '<span aria-hidden="true" class="option-mark">✓</span>' : "") +
        "</button>";
    }).join("") + "</div>";
  }

  function renderSentenceBuilder(run, question) {
    const chosen = run.sentenceSelection || [];
    const selected = new Set(chosen);
    const slots = chosen.map(index => '<button class="sentence-slot" type="button" data-action="unslot" data-token="' + index + '" aria-label="移除单词 ' + esc(question.tokens.find(token => token.index === index).text) + '"' + (run.answered ? " disabled" : "") + ">" + esc(question.tokens.find(token => token.index === index).text) + "</button>");
    for (let index = slots.length; index < question.tokens.length; index++) slots.push('<span class="sentence-slot is-placeholder" aria-hidden="true">＿</span>');
    const bank = question.tokens.map(token => '<button class="word-token" type="button" data-action="token" data-token="' + token.index + '"' + (selected.has(token.index) || run.answered ? " disabled" : "") + ">" + esc(token.text) + "</button>").join("");
    return '<div class="sentence-slots" aria-label="已拼好的句子">' + slots.join("") + '</div><div class="word-bank" aria-label="选择句子单词">' + bank + "</div>";
  }

  function renderInput(run, question) {
    if (run.answered) {
      const correct = run.lastCorrect;
      return '<input id="spell-answer" class="answer-input ' + (correct ? "is-right" : "is-wrong") + '" type="text" value="' + esc(correct ? question.answer : (run.typedAnswer || "")) + '" autocomplete="off" disabled aria-label="英语单词拼写结果">' +
        '<p class="answer-input__hint">正确答案：<strong>' + esc(question.answer) + "</strong></p>";
    }
    return '<label class="sr-only" for="spell-answer">输入单词英语拼写</label><input id="spell-answer" class="answer-input" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="65" placeholder="写下这个词…" aria-label="输入英语单词拼写" value="' + esc(run.typedAnswer || "") + '">' +
      '<p class="answer-input__hint">输好后点击下方按钮；大小写不影响判分。</p>';
  }

  function renderFeedback(run, question) {
    if (!run.answered) return '<div class="answer-note" aria-live="polite"></div>';
    const correct = run.lastCorrect;
    const note = question.note && (question.kind === "dialogue" || question.kind === "sentence") ? '<span class="answer-note__why">' + esc(question.note) + "</span>" : "";
    const example = question.word && question.word.example ? '<span class="answer-note__why" lang="en">' + esc(question.word.example) + '</span>' : "";
    const translation = state.settings.showTranslation && question.word && question.word.translation ? '<span class="answer-note__why">' + esc(question.word.translation) + '</span>' : "";
    return '<div class="answer-note is-shown ' + (correct ? "is-correct" : "is-incorrect") + '" aria-live="polite"><strong>' + (correct ? (run.combo > 1 ? "✨ 连对 " + run.combo + " 题，答得漂亮！" : "答对啦，继续向前！") : "差一点就想起来啦") + "</strong><span class=\"answer-note__why\">" + esc(question.explanation || "") + "</span>" + note + example + translation + "</div>";
  }

  function legacyExampleFor(word) {
    const target = String(word.en || "").trim().toLocaleLowerCase();
    const match = allWords().find(item => String(item.en || "").trim().toLocaleLowerCase() === target);
    return match && match.example ? match : null;
  }

  function renderExamCards(run) {
    activeDialog = null;
    const word = run.examWords[run.cardIndex];
    const example = legacyExampleFor(word);
    const back = run.cardFlipped;
    const cardFace = back
      ? '<span class="exam-flashcard__label">中文释义</span><strong>' + esc(word.zh) + '</strong>' + (example ? '<div class="exam-flashcard__example"><span lang="en">' + esc(example.example) + '</span>' + (example.translation ? '<small>' + esc(example.translation) + '</small>' : '') + '</div>' : '')
      : '<strong lang="en">' + esc(word.en) + '</strong><span lang="en">' + esc(word.ipa || "") + '</span><small>' + esc(word.pos || "") + '</small>';
    const controls = run.examWords.map((_item, index) => '<button class="exam-card-dot ' + (run.cardIndex === index ? "is-current" : "") + '" type="button" data-action="exam-card-select" data-index="' + index + '" aria-label="查看第' + (index + 1) + '张词卡" aria-current="' + (run.cardIndex === index ? "step" : "false") + '">' + (index + 1) + '</button>').join("");
    const canStart = run.visitedCards.size === run.examWords.length;
    const root = el("#modal-root");
    root.innerHTML = '<div class="quest-overlay" data-modal="quest" role="presentation"><section class="quest-panel exam-session-panel" role="dialog" aria-modal="true" aria-labelledby="quest-title"><div class="quest-top"><button class="quest-close" type="button" data-action="quit" aria-label="暂停并离开这一组">←</button><div class="quest-progress" role="progressbar" aria-label="词卡进度" aria-valuenow="' + (run.cardIndex + 1) + '" aria-valuemin="1" aria-valuemax="' + run.examWords.length + '"><div class="quest-progress__fill" style="width:' + pct(run.cardIndex + 1, run.examWords.length) + '%"></div></div><span class="exam-run-badge">词卡 ' + (run.cardIndex + 1) + ' / ' + run.examWords.length + '</span></div><div class="quest-meta"><span>示例远征 · 第 ' + String(X.stations.find(station => station.id === run.stationId).number).padStart(3, "0") + ' 站 · 第 ' + (run.groupIndex + 1) + ' 组</span><span class="skill-chip">先认识这5个词</span></div><section class="exam-flashcard-area"><h2 id="quest-title" class="exam-flashcard-title">先翻阅这组五个词</h2><p class="question-caption">第 ' + (run.cardIndex + 1) + ' 张词卡 · 词典第 ' + word.page + ' 页</p><button class="exam-flashcard ' + (back ? "is-flipped" : "") + '" type="button" data-action="exam-card-flip" aria-pressed="' + back + '" aria-label="翻转词卡，' + (back ? "查看英文" : "查看中文释义") + '">' + cardFace + '<span class="exam-flashcard__hint">' + (back ? "点按卡片查看英文" : "点按卡片翻看中文释义") + '</span></button><div class="exam-card-dots" role="group" aria-label="词卡位置">' + controls + '</div></section><div class="exam-card-navigation"><button class="quiet-btn" type="button" data-action="exam-card-prev"' + (run.cardIndex === 0 ? " disabled" : "") + '>上一张</button><button class="quiet-btn" type="button" data-action="speak" data-text="' + esc(word.en) + '" aria-label="播放 ' + esc(word.en) + ' 的发音">🔊 听发音</button><button class="quiet-btn" type="button" data-action="exam-card-next"' + (run.cardIndex >= run.examWords.length - 1 ? " disabled" : "") + '>下一张</button></div><div class="exam-card-footer"><span>' + (canStart ? "五张词卡都已浏览，可以开始答题。" : "先依次浏览全部五张词卡，再进入10道练习。") + '</span><button class="exam-primary-button" type="button" data-action="exam-start-questions"' + (canStart ? "" : " disabled") + '>开始10道练习</button></div></section></div>';
    syncModal();
    const focusTarget = el('[data-action="exam-card-flip"]', root);
    if (focusTarget) focusTarget.focus({ preventScroll: true });
  }

  function renderQuestion() {
    if (!activeRun || activeRun.finished) return;
    if (isExamRun(activeRun) && activeRun.phase === "cards") {
      renderExamCards(activeRun);
      return;
    }
    activeDialog = null;
    const run = activeRun;
    const question = run.questions[run.index];
    const level = run.level;
    const total = run.questions.length;
    const caption = questionCaption(run, question);
    const title = run.type === "daily" ? "营火旁的七道谜题" : run.type === "review" ? "把旅行笔记里的词找回来" : isExamRun(run) ? (run.type === "exam-review" ? "专插本到期复习" : "专插本词汇远征") : level.title + (level.skill === "boss" ? " · 综合试炼" : "");
    const story = run.type === "daily" ? "星星还差一点就排成一条线啦。准备好了吗？" : run.type === "review" ? "每一次想起来，单词都会再清楚一点点。" : isExamRun(run) ? (run.type === "exam-review" ? "把今天到期的词再想一遍，让记忆继续向前。" : "认义和拼写各练一次，完成这组五词远征。") : level.story;
    const lifeMarkup = isExamRun(run) ? '<span class="exam-run-badge">' + (run.phase === "questions" ? "练习 " + (run.index + 1) + " / " + total : "到期复习") + '</span><span class="quest-lives" aria-label="还有 ' + run.lives + ' 颗提示心">' + "♥".repeat(run.lives) + '<span style="color:#e5e2dc">' + "♥".repeat(3 - run.lives) + "</span></span>" : '<span class="quest-lives" aria-label="还有 ' + run.lives + ' 颗提示心">' + "♥".repeat(run.lives) + '<span style="color:#e5e2dc">' + "♥".repeat(3 - run.lives) + "</span></span>";
    let prompt;
    let titleMarkup = '<h2 id="quest-title" class="question-title">' + esc(question.prompt) + "</h2>";
    let subMarkup = question.sub ? '<p class="question-sub">' + esc(question.sub) + "</p>" : "";
    if (question.kind === "listen") {
      const clue = run.listenText ? '<p class="listen-clue"><small>文字线索</small><span lang="en">' + esc(question.sound) + '</span></p>' : "";
      prompt = '<button class="audio-prompt" type="button" data-action="speak" data-text="' + esc(question.sound) + '" aria-label="播放英语发音">♫</button>' +
        '<button class="listen-fallback" type="button" data-action="listen-text" aria-expanded="' + !!run.listenText + '">' + (run.listenText ? "收起文字线索" : "听不到？使用文字线索") + '</button>' + clue + renderChoiceOptions(run, question);
      titleMarkup = '<h2 id="quest-title" class="question-title">你听到的词是什么意思？</h2>';
      subMarkup = '<p class="question-sub">可以多听几次；也可以看英文线索，选择它的中文意思。</p>';
    } else if (question.kind === "spell") {
      titleMarkup = '<h2 id="quest-title" class="question-title">' + esc(question.prompt) + "</h2>";
      subMarkup = '<p class="question-sub">提示：' + esc(question.word.zh) + (question.word.pos ? " · " + esc(question.word.pos) : "") + "</p>";
      prompt = renderInput(run, question);
    } else if (question.kind === "sentence") {
      titleMarkup = '<h2 id="quest-title" class="question-title">' + esc(question.prompt) + "</h2>";
      subMarkup = '<p class="question-sub">' + esc(question.sentence.zh) + "</p>";
      prompt = renderSentenceBuilder(run, question);
    } else if (question.kind === "dialogue") {
      titleMarkup = '<div class="speaker-line"><span>' + esc(question.speaker || "路上的伙伴") + "</span></div><h2 id=\"quest-title\" class=\"question-title dialogue-line\">" + esc(question.prompt) + "</h2>";
      subMarkup = '<p class="question-sub dialogue-translation">' + esc(question.sub || "") + "</p>";
      prompt = renderChoiceOptions(run, question);
    } else {
      prompt = renderChoiceOptions(run, question);
    }

    const action = run.answered
      ? '<button class="answer-next" type="button" data-action="next">' + (run.index >= total - 1 ? "查看旅途收获 ✨" : "继续下一题 →") + "</button>"
      : question.kind === "spell"
        ? '<button class="quest-submit ' + ((run.typedAnswer || "").trim() ? "is-ready" : "") + '" type="button" data-action="spell-submit"' + ((run.typedAnswer || "").trim() ? "" : " disabled") + ">确认拼写 ✓</button>"
        : question.kind === "sentence"
          ? '<button class="quest-submit ' + ((run.sentenceSelection || []).length === question.tokens.length ? "is-ready" : "") + '" type="button" data-action="sentence-submit"' + ((run.sentenceSelection || []).length === question.tokens.length ? "" : " disabled") + ">确认句子 ✓</button>"
          : '<span class="keyboard-hint">选择后查看解析，再继续下一题</span>';

    const overlay = '<div class="quest-overlay" data-modal="quest" role="presentation"><section class="quest-panel" role="dialog" aria-modal="true" aria-labelledby="quest-title">' +
      '<div class="quest-top"><button class="quest-close" type="button" data-action="quit" aria-label="' + (isExamRun(run) ? "暂停并返回示例远征" : "暂停并离开这一关") + '">←</button><div class="quest-progress" role="progressbar" aria-label="答题进度" aria-valuenow="' + (run.index + 1) + '" aria-valuemin="1" aria-valuemax="' + total + '"><div class="quest-progress__fill" style="width:' + pct(run.index, total) + '%"></div></div>' + lifeMarkup + "</div>" +
      '<div class="quest-meta"><span>' + esc(title) + " · " + (run.index + 1) + "/" + total + '</span><span class="skill-chip">' + esc(caption) + "</span></div>" +
      '<div class="quest-story"><span class="quest-story__avatar">' + avatarMarkup(46) + '</span><p>' + esc(story) + "</p></div>" +
      '<section class="question-area"><p class="question-caption">' + caption + "</p>" + titleMarkup + subMarkup + prompt + renderFeedback(run, question) + "</section>" +
      '<div class="quest-actions">' + (run.answered ? '<button class="quest-skip" type="button" data-action="speak" data-text="' + esc(question.word ? question.word.en : question.sentence ? question.sentence.en : "") + '">🔊 听发音</button>' : '<button class="quest-skip" type="button" data-action="skip">跳过这题</button>') +
      action + '</div><p class="quest-rules">' + (run.type === "level" ? "答对至少 3 / 5 题通关；" : run.type === "daily" ? "完成七题即可领取当天奖励；" : isExamRun(run) ? (run.type === "exam" ? "每个词各有认义和拼写题，答对至少 4 / 5 词可通过本组；" : "每个到期词都要完成认义和拼写；") : "每次回想都让记忆更清楚；") + '提示心归零仍可继续练习。</p></section></div>';

    const root = el("#modal-root");
    root.innerHTML = overlay;
    syncModal();
    const focusTarget = run.answered ? el('[data-action="next"]', root)
      : question.kind === "spell" ? el("#spell-answer", root)
        : el('.answer-option:not([disabled]), .sentence-slot:not([disabled]), .word-token:not([disabled]), .quest-submit:not([disabled])', root);
    if (focusTarget) focusTarget.focus({ preventScroll: true });
  }

  function normalizedAnswer(value) {
    return String(value || "").trim().toLowerCase().replace(/[.!?,;:'"‘’“”()[\]{}]/g, "").replace(/\s+/g, " ");
  }

  function recordAnswer(run, question, isCorrect) {
    if (!run || run.finished || run.answered) return false;
    const examRun = isExamRun(run);
    if (examRun && (!question.examId || !run.wordAnswers[question.examId])) return false;
    run.answered = true;
    run.lastCorrect = isCorrect;
    run.combo = isCorrect ? run.combo + 1 : 0;
    if (isCorrect) {
      run.correct++;
      if (!examRun && question.word) E.addLearned(state, question.word);
      if (!examRun && question.word) E.reviewCorrect(state, question.word.en);
    } else {
      run.mistakes++;
      run.lives = Math.max(0, run.lives - 1);
      if (!examRun && question.word) E.addMistake(state, question.word);
    }
    if (examRun) {
      const result = run.wordAnswers[question.examId];
      if (question.kind === "spell") {
        result.spellingCorrect = isCorrect;
        result.hasSpelling = true;
      } else {
        result.recognitionCorrect = isCorrect;
        result.hasRecognition = true;
      }
    }

    if (!examRun) E.ensureDaily(state);
    if (run.type === "daily" && run.date === state.daily.date && !state.daily.done) {
      state.daily.progress = Math.min(7, run.index + 1);
      state.daily.score = run.correct;
    }
    const saved = examRun ? true : persist();
    playTone(isCorrect ? 660 : 245);
    renderQuestion();
    return saved;
  }

  function answerChoice(index) {
    if (!activeRun || activeRun.finished || activeRun.answered) return;
    const question = activeRun.questions[activeRun.index];
    if (!question.options || index < 0 || index >= question.options.length) return;
    activeRun.chosen = index;
    recordAnswer(activeRun, question, question.examId && X ? X.checkAnswer(question, index) : index === question.correctIndex);
  }

  function answerText() {
    if (!activeRun || activeRun.finished || activeRun.answered) return;
    const question = activeRun.questions[activeRun.index];
    if (question.kind !== "spell") return;
    const typed = el("#spell-answer");
    const value = typed ? typed.value : activeRun.typedAnswer;
    if (!(value || "").trim()) return;
    activeRun.typedAnswer = value;
    recordAnswer(activeRun, question, question.examId && X ? X.checkAnswer(question, value) : normalizedAnswer(value) === normalizedAnswer(question.answer));
  }

  function answerSentence() {
    if (!activeRun || activeRun.finished || activeRun.answered) return;
    const run = activeRun;
    const question = run.questions[run.index];
    if (question.kind !== "sentence") return;
    if (run.sentenceSelection.length !== question.tokens.length) {
      notify("把剩下的单词也放进句子里吧。");
      return;
    }
    const answer = run.sentenceSelection.map(index => question.tokens.find(token => token.index === index).text).join(" ");
    recordAnswer(run, question, normalizedAnswer(answer) === normalizedAnswer(question.answer));
  }

  function advance() {
    if (!activeRun || activeRun.finished || !activeRun.answered) return;
    if (activeRun.index < activeRun.questions.length - 1) {
      activeRun.index++;
      activeRun.answered = false;
      activeRun.lastCorrect = false;
      activeRun.chosen = -1;
      activeRun.typedAnswer = "";
      activeRun.listenText = false;
      activeRun.sentenceSelection = [];
      renderQuestion();
      return;
    }
    finishRun();
  }

  function finishExamRun(run) {
    const results = run.wordIds.map(id => {
      const answer = run.wordAnswers[id] || {};
      const complete = answer.hasRecognition === true && answer.hasSpelling === true;
      const correct = complete && answer.recognitionCorrect === true && answer.spellingCorrect === true;
      return { id: id, correct: correct, spelled: complete && answer.spellingCorrect === true };
    });
    const session = { type: run.type, date: run.date, results: results };
    if (run.type === "exam") {
      session.stationId = run.stationId;
      session.groupIndex = run.groupIndex;
    }
    const reward = X.finishSession(state, session, E.dateKey());
    if (!reward || reward.valid !== true) {
      run.finished = false;
      notify("远征结果暂未通过记录校验，题目仍保留；请再次尝试结算。");
      renderQuestion();
      return;
    }
    run.reward = reward;
    run.finished = true;
    E.recordActivity(state);
    run.reward.saved = persist();
    showResult(run);
  }

  function finishRun() {
    const run = activeRun;
    if (!run || run.finished) return;
    if (isExamRun(run)) {
      finishExamRun(run);
      return;
    }
    if (!["daily", "review", "level"].includes(run.type)) {
      notify("这类练习暂时不能结算。");
      return;
    }
    run.finished = true;
    const total = run.questions.length;
    const accuracy = total ? run.correct / total : 0;
    if (run.type === "daily") {
      run.reward = E.finishDaily(state, run.date, run.correct, total);
    } else if (run.type === "review") {
      const priorXp = state.xp;
      const priorGems = state.gems;
      state.xp += 10 + run.correct * 3;
      state.gems += run.correct;
      run.reward = { earnedXp: state.xp - priorXp, earnedGems: state.gems - priorGems, accuracy: accuracy, stars: Math.max(1, Math.min(3, Math.ceil(accuracy * 3))) };
    } else if (run.type === "level") {
      run.reward = E.finishLevel(state, run.region, run.levelIndex, { correct: run.correct, total: total });
    }
    E.recordActivity(state);
    persist();
    showResult(run);
  }

  function showResult(run) {
    const reward = run.reward;
    const accuracy = reward.accuracy;
    const examRun = isExamRun(run);
    let resultTitle;
    let resultLine;
    let relic = "";
    if (examRun && run.type === "exam-review") {
      resultTitle = reward.accuracy === 1 ? "到期词都记起来啦！" : reward.passed ? "这一轮复习完成" : "继续按间隔练习";
      resultLine = "复习 " + reward.total + " 个到期词，其中 " + reward.correct + " 个词的认义和拼写都正确。";
    } else if (examRun && !reward.passed) {
      resultTitle = "这组还差一点";
      resultLine = "答对 " + reward.correct + " / 5 个词。你可以重练这一组，后面的组仍会保持锁定。";
    } else if (examRun && reward.newRegion) {
      const region = C.regions.find(item => item.id === reward.regionId);
      resultTitle = "六域印章点亮！";
      resultLine = "本组通过，" + (region ? region.name : "新区域") + "的全部站点都已完成。";
      relic = '<div class="result-relic"><span>✦</span>' + esc(region ? region.name : "区域") + "印章与站点印章已获得</div>";
      confetti();
    } else if (examRun && reward.newStation) {
      const station = X.stations.find(item => item.id === reward.stationId);
      resultTitle = "站点印章获得！";
      resultLine = "本组通过，" + (station ? "第 " + String(station.number).padStart(3, "0") + " 站" : "本远征站") + "的四组练习都已完成。";
      relic = '<div class="result-relic"><span>✦</span>第 ' + (station ? String(station.number).padStart(3, "0") : "—") + " 站印章已获得</div>";
      confetti();
    } else if (examRun) {
      resultTitle = reward.accuracy === 1 ? "五词全对，真棒！" : reward.firstClear ? "这一组顺利通过！" : "这组练习完成";
      resultLine = reward.firstClear ? "答对 " + reward.correct + " / 5 个词，下一组已经开放。" : "答对 " + reward.correct + " / 5 个词；已通过的组可以随时重练。";
    } else if (run.type === "daily") {
      const challengeDay = run.date === E.dateKey() ? "今日" : run.date;
      resultTitle = "营火的星灯点亮啦！";
      resultLine = "七道挑战都完成了，" + run.correct + " 题答对啦。" + (reward.earnedGems ? "这一天的旅途收获已经记下。" : "这一天的挑战奖励已经领取过啦。");
      relic = '<div class="result-relic"><span>🎯</span>' + esc(challengeDay) + "营火徽章 · " + (reward.earnedGems ? "已领取 " + reward.earnedGems + " 枚宝石" : "奖励已领取") + "</div>";
      if (reward.earnedGems) confetti();
    } else if (run.type === "review") {
      resultTitle = accuracy === 1 ? "都记起来啦，真棒！" : "每次练习都算进步。";
      resultLine = "刚才复习的 " + run.correct + " 个词，已经离你更近一步了。";
    } else if (!reward.passed) {
      resultTitle = "还差一点";
      resultLine = "沿途认识的词都收进旅行书了，去复习册再练一练，准备好后再来挑战吧。";
    } else if (reward.passed && reward.newRelic) {
      resultTitle = "一整片新大陆都亮起来了！";
      resultLine = run.region.outro;
      relic = '<div class="result-relic"><span>' + relicIcons[C.regions.indexOf(run.region)] + "</span>找到 " + esc(run.region.relic) + " · 已收入碎片收藏</div>";
      confetti();
    } else if (accuracy === 1) {
      resultTitle = "完美通关，满天都是星星！";
      resultLine = "你把 " + run.level.name + " 的每道谜题都答对啦。";
      confetti();
    } else {
      resultTitle = "这一段旅程顺利通关！";
      resultLine = "答对 " + run.correct + " 题，认识新词、记住用法，旅程就一步步往前走。";
    }
    const total = examRun ? reward.total : run.questions.length;
    const correct = examRun ? reward.correct : run.correct;
    const stars = run.type === "level" && !reward.passed ? 0 : reward.stars;
    const saveStatus = examRun && reward.saved === false ? '<p class="exam-save-note" role="status">本次结果暂未保存到设备，请先处理页面顶部显示的存档提示。</p>' : "";
    const markup = '<div class="modal-backdrop" data-modal="result" role="presentation"><section class="dialog result-dialog" role="dialog" aria-modal="true" aria-labelledby="result-title"><div class="result-wrap">' +
      '<div class="result-illustration"><span class="result-stars" aria-label="' + stars + ' 颗星">' + starsText(stars, 3) + '</span><span class="result-fox">' + avatarMarkup(145) + "</span></div>" +
      '<h2 id="result-title">' + esc(resultTitle) + '</h2><p class="result-wrap__sub">' + esc(resultLine) + "</p>" + saveStatus +
      '<div class="reward-row"><div class="reward-stat"><strong>✦ +' + reward.earnedXp + '</strong><span>冒险经验</span></div><div class="reward-stat"><strong>◆ +' + reward.earnedGems + '</strong><span>闪亮宝石</span></div><div class="reward-stat"><strong>' + correct + " / " + total + '</strong><span>' + (examRun ? "两题都正确的词" : "答对题目") + '</span></div></div>' +
      relic + '<button class="primary-button" type="button" data-action="result-close">继续旅行 →</button></div></section></div>';
    activeDialog = "result";
    el("#modal-root").innerHTML = markup;
    syncModal();
    el("#modal-root .primary-button").focus({ preventScroll: true });
  }

  function confetti() {
    const root = el("#celebration");
    const colors = ["#89ad72", "#f3c45f", "#e88272", "#80b5a2", "#db9861", "#c5cf82"];
    let pieces = '<div class="confetti-layer" aria-hidden="true">';
    for (let i = 0; i < 38; i++) {
      const rng = seededRandom(Date.now() + i * 2711);
      const left = Math.round(rng() * 100);
      const delay = Math.round(rng() * 700);
      const time = Math.round(1600 + rng() * 1500);
      const drift = Math.round((rng() - .5) * 180);
      pieces += '<span class="confetti" style="--x:' + left + "%;--d:" + delay + "ms;--t:" + time + "ms;--drift:" + drift + "px;--spin:" + Math.round(rng() * 1200 - 600) + "deg;--w:" + Math.round(5 + rng() * 6) + "px;--h:" + Math.round(8 + rng() * 8) + "px;--c:" + colors[Math.floor(rng() * colors.length)] + ";--r:" + (rng() > .5 ? "50%" : "3px") + '"></span>';
    }
    root.innerHTML = pieces + "</div>";
    window.setTimeout(() => { root.innerHTML = ""; }, 3600);
  }

  function speak(text) {
    if (!text) return;
    const unavailable = () => {
      const question = activeRun && activeRun.questions[activeRun.index];
      notify(question && question.kind === "listen" ? "语音暂时不可用，点击“使用文字线索”也能继续。" : "这台设备暂时无法播放语音，可以阅读图鉴中的例句。");
    };
    if (!window.speechSynthesis || typeof window.SpeechSynthesisUtterance !== "function") {
      unavailable();
      return;
    }
    try {
      window.speechSynthesis.cancel();
      const utterance = new window.SpeechSynthesisUtterance(text);
      utterance.lang = "en-GB";
      utterance.rate = .82;
      utterance.pitch = 1.04;
      utterance.onerror = event => {
        if (event.error !== "canceled" && event.error !== "interrupted") unavailable();
      };
      window.speechSynthesis.speak(utterance);
    } catch { unavailable(); }
  }

  function playTone(frequency) {
    if (!state.settings.sound || !window.AudioContext && !window.webkitAudioContext) return;
    try {
      const Audio = window.AudioContext || window.webkitAudioContext;
      const context = new Audio();
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = "sine";
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(.055, context.currentTime);
      gain.gain.exponentialRampToValueAtTime(.001, context.currentTime + .12);
      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.start();
      oscillator.stop(context.currentTime + .13);
      oscillator.onended = () => context.close();
    } catch { /* 浏览器禁用了声音时继续游戏。 */ }
  }

  function rememberModalFocus() {
    if (!el("#modal-root").firstElementChild) modalReturnFocus = document.activeElement;
  }

  function syncModal() {
    const open = !!el("#modal-root").firstElementChild;
    const host = el("#app");
    const skip = el(".skip-link");
    if (host) host.toggleAttribute("inert", open);
    if (skip) skip.toggleAttribute("inert", open);
    document.body.style.overflow = open ? "hidden" : "";
  }

  function restoreModalFocus() {
    const previous = modalReturnFocus;
    modalReturnFocus = null;
    const canRestore = previous && previous.isConnected && !previous.disabled && previous.matches('button, input, select, textarea, a[href], [tabindex]');
    const target = canRestore ? previous : el('.game-nav__button[aria-current="page"]') || el("#main-content button");
    if (target) target.focus({ preventScroll: true });
  }

  function closeDialog() {
    const kind = activeDialog;
    activeDialog = null;
    if (kind === "quit" && activeRun && !activeRun.finished) {
      renderQuestion();
      return;
    }
    if (activeRun && !activeRun.finished) {
      renderQuestion();
      return;
    }
    el("#modal-root").innerHTML = "";
    syncModal();
    restoreModalFocus();
  }

  function closeResult() {
    if (!activeRun || !activeRun.finished) return;
    const examRun = isExamRun(activeRun);
    activeRun = null;
    activeDialog = null;
    el("#modal-root").innerHTML = "";
    if (examRun) {
      page = "exam";
      examSubview = "expedition";
      examRegionIndex = examCurrentRegionIndex();
    } else {
      page = "map";
      selectedRegion = Math.min(currentRegionIndex(), C.regions.length - 1);
    }
    render();
    syncModal();
    restoreModalFocus();
  }

  function showDialog(markup, wide, kind) {
    rememberModalFocus();
    activeDialog = kind || "dialog";
    el("#modal-root").innerHTML = '<div class="modal-backdrop" data-modal="' + safeId(activeDialog) + '" role="presentation"><section class="dialog ' + (wide ? "dialog--wide" : "") + '" role="dialog" aria-modal="true">' +
      '<button class="dialog__close" type="button" data-action="dialog-close" aria-label="关闭">×</button>' + markup + "</section></div>";
    syncModal();
    const close = el("#modal-root .dialog__close");
    if (close) close.focus({ preventScroll: true });
  }

  function showMissions() {
    const daily = E.ensureDaily(state);
    showDialog('<p class="dialog__eyebrow">把一点点练习留给今天</p><h2 class="dialog__title">营火边的小挑战</h2><p class="dialog__desc">每天完成 7 道混合英语练习，还能获得营火徽章与宝石。四个旅程任务各可领取一次。</p><div class="daily-progress" role="progressbar" aria-label="今日练习进度" aria-valuenow="' + daily.progress + '" aria-valuemin="0" aria-valuemax="7"><div class="daily-progress__fill" style="width:' + pct(daily.progress, 7) + '%"></div></div><div class="mission-list">' + renderMissions() + '</div><div class="dialog__foot">' + (daily.done ? "今日挑战奖励已领取，明天继续收集星星！" : '<button class="small-btn" type="button" data-action="daily">🔥 开始 7 道今日挑战</button>') + "</div>", true, "missions");
  }

  function showShopDialog() {
    activeDialog = null;
    el("#modal-root").innerHTML = "";
    page = "shop";
    render();
    syncModal();
    const first = el(".shop-item button:not([disabled])");
    if (first) first.focus({ preventScroll: true });
  }

  function showSettings() {
    const settings = state.settings;
    const toggle = (name, title, description) => '<div class="settings-row"><span><strong>' + title + '</strong><span>' + description + '</span></span><button class="toggle ' + (settings[name] ? "is-on" : "") + '" type="button" data-action="toggle-setting" data-setting="' + name + '" role="switch" aria-checked="' + settings[name] + '" aria-label="' + title + '"><span class="toggle__dot"></span></button></div>';
    showDialog('<p class="dialog__eyebrow">安心设置自己的旅程</p><h2 class="dialog__title">旅行设置</h2><p class="dialog__desc">设置会保存在当前浏览器里。</p><div class="settings-list">' + toggle("sound", "答题音效", "正确与错误时播放轻柔提示音。") + toggle("showTranslation", "显示中文解释", "反馈中同时显示单词例句的中文翻译。") +
      '<button class="settings-row reset-save" type="button" data-action="reset"><span><strong>重新开始这段旅程</strong><span>清除保存在这台设备上的冒险进度。</span></span><span class="settings-reset-icon">↻</span></button></div><div class="dialog__foot">声音使用浏览器本地生成；单词发音也由你的设备朗读。</div>', false, "settings");
  }

  function showAchievements() {
    page = "achievements";
    activeDialog = null;
    el("#modal-root").innerHTML = "";
    render();
    syncModal();
  }

  function createDialogueConfirm() {
    if (!activeRun || activeRun.finished || activeDialog === "quit") return;
    const examRun = isExamRun(activeRun);
    const heading = examRun ? "暂停这次远征？" : "先回地图歇一歇？";
    const description = examRun ? "词卡位置、题目进度和已作答内容都会保留；返回后可从示例远征页继续。" : "这一关的练习会重新开始，但已经收进旅行书的单词会保留下来。";
    const returnLabel = examRun ? "返回远征页" : "回到地图";
    showDialog('<p class="dialog__eyebrow">暂停一下</p><h2 class="dialog__title">' + heading + '</h2><p class="dialog__desc">' + description + '</p><div class="confirm-actions"><button class="quiet-btn" type="button" data-action="dialog-close">继续练习</button><button class="small-btn" type="button" data-action="quit-confirm">' + returnLabel + '</button></div>', false, "quit");
  }

  function resetConfirm() {
    showDialog('<p class="dialog__eyebrow">重新整理你的旅行书</p><h2 class="dialog__title">从头开始一段新旅程？</h2><p class="dialog__desc">地图、宝石、收藏、错词和成就都会从这台设备上清除。</p><div class="confirm-actions"><button class="quiet-btn" type="button" data-action="dialog-close">再想一想</button><button class="small-btn button-danger" type="button" data-action="reset-confirm">确认重来</button></div>', false, "reset");
  }

  document.addEventListener("click", event => {
    const trigger = event.target.closest("[data-action]");
    if (!trigger || !trigger.isConnected || trigger.disabled) return;
    const root = el("#modal-root");
    const quest = el('[data-modal="quest"]', root);
    // 模态打开时，背景控件不能改变页面或替换当前练习。
    if ((activeRun || root.firstElementChild) && !root.contains(trigger) && !(quest && quest.contains(trigger))) {
      event.preventDefault();
      return;
    }
    const action = trigger.getAttribute("data-action");

    if (action === "home") { event.preventDefault(); page = "map"; render(); return; }
    if (action === "navigate") {
      const destination = trigger.getAttribute("data-page") || "map";
      if (destination === "exam" && page !== "exam") examSubview = "expedition";
      page = destination;
      render();
      return;
    }
    if (action === "region") {
      const index = Number(trigger.getAttribute("data-region"));
      if (index > currentRegionIndex()) { notify("完成本区守关后，新的岛屿就会解锁。"); return; }
      selectedRegion = index;
      page = "map";
      render();
      return;
    }
    if (action === "exam-view") {
      const view = trigger.getAttribute("data-view");
      if (view !== "expedition" && view !== "dictionary") return;
      examSubview = view;
      render();
      const tab = el('[data-action="exam-view"][data-view="' + view + '"]');
      if (tab) tab.focus({ preventScroll: true });
      return;
    }
    if (action === "exam-region") {
      const index = Number(trigger.getAttribute("data-region-index"));
      if (!X || !X.ready || !Number.isInteger(index) || index < 0 || index >= C.regions.length) return;
      examRegionIndex = index;
      render();
      const tab = el('[data-action="exam-region"][data-region-index="' + index + '"]');
      if (tab) tab.focus({ preventScroll: true });
      return;
    }
    if (action === "exam-start-next") {
      const next = X && X.ready ? X.nextGroup(state.exam) : null;
      if (!next) { notify("示例词汇远征已经全部完成。"); return; }
      startRun("exam", 0, 0, { stationId: next.stationId, groupIndex: next.groupIndex });
      return;
    }
    if (action === "exam-start-group") {
      const stationId = trigger.getAttribute("data-station");
      const groupIndex = Number(trigger.getAttribute("data-group"));
      const group = X && X.ready ? X.getGroup(state.exam, stationId, groupIndex) : null;
      if (!group || !group.unlocked) { notify("先完成前一组，这组就会开放。"); return; }
      startRun("exam", 0, 0, { stationId: stationId, groupIndex: groupIndex });
      return;
    }
    if (action === "exam-review") { startRun("exam-review", 0, 0); return; }
    if (action === "exam-resume") {
      if (!suspendedExamRun || activeRun) return;
      rememberModalFocus();
      activeRun = suspendedExamRun;
      suspendedExamRun = null;
      renderQuestion();
      return;
    }
    if (action === "exam-card-flip") {
      if (!isExamRun(activeRun) || activeRun.phase !== "cards") return;
      activeRun.cardFlipped = !activeRun.cardFlipped;
      renderQuestion();
      return;
    }
    if (action === "exam-card-select" || action === "exam-card-prev" || action === "exam-card-next") {
      if (!isExamRun(activeRun) || activeRun.phase !== "cards") return;
      const delta = action === "exam-card-prev" ? -1 : action === "exam-card-next" ? 1 : 0;
      const targetIndex = action === "exam-card-select" ? Number(trigger.getAttribute("data-index")) : activeRun.cardIndex + delta;
      if (!Number.isInteger(targetIndex) || targetIndex < 0 || targetIndex >= activeRun.examWords.length) return;
      activeRun.cardIndex = targetIndex;
      activeRun.cardFlipped = false;
      activeRun.visitedCards.add(targetIndex);
      renderQuestion();
      return;
    }
    if (action === "exam-start-questions") {
      if (!isExamRun(activeRun) || activeRun.phase !== "cards" || activeRun.visitedCards.size !== activeRun.examWords.length) return;
      activeRun.phase = "questions";
      renderQuestion();
      return;
    }
    if (action === "start") { startRun("level", Number(trigger.getAttribute("data-region")), Number(trigger.getAttribute("data-level"))); return; }
    if (action === "continue-next") {
      if (selectedRegion < C.regions.length - 1 && E.isLevelUnlocked(state, regionFor(selectedRegion + 1), 0)) { selectedRegion++; }
      else if (selectedRegion === C.regions.length - 1 && state.completed.includes("castle-6")) { notify("天空灯塔已经重新点亮！你完成了全部旅程。"); return; }
      else if (selectedRegion === C.regions.length - 1) { selectedRegion = C.regions.length - 1; }
      render();
      return;
    }
    if (action === "daily") { startRun("daily", selectedRegion, 0); return; }
    if (action === "missions") { showMissions(); return; }
    if (action === "claim-mission") { claimMission(trigger.getAttribute("data-mission")); return; }
    if (action === "achievements") { showAchievements(); return; }
    if (action === "shop") { page = "shop"; render(); return; }
    if (action === "settings") { showSettings(); return; }
    if (action === "dialog-close") { closeDialog(); return; }
    if (action === "quit") { createDialogueConfirm(); return; }
    if (action === "quit-confirm") {
      if (activeDialog !== "quit" || !activeRun || activeRun.finished) return;
      const leavingRun = activeRun;
      const examRun = isExamRun(leavingRun);
      if (examRun) {
        suspendedExamRun = leavingRun;
        if (leavingRun.stationId) {
          const station = X.stations.find(item => item.id === leavingRun.stationId);
          if (station) examRegionIndex = station.regionIndex;
        }
      }
      activeRun = null;
      activeDialog = null;
      root.innerHTML = "";
      page = examRun ? "exam" : "map";
      if (examRun) examSubview = "expedition";
      render();
      syncModal();
      restoreModalFocus();
      return;
    }
    if (action === "choose") { answerChoice(Number(trigger.getAttribute("data-index"))); return; }
    if (action === "spell-submit") { answerText(); return; }
    if (action === "sentence-submit") { answerSentence(); return; }
    if (action === "token") {
      if (!activeRun || activeRun.finished || activeRun.answered) return;
      const question = activeRun.questions[activeRun.index];
      const index = Number(trigger.getAttribute("data-token"));
      if (question.kind !== "sentence" || !question.tokens.some(token => token.index === index)) return;
      if (!activeRun.sentenceSelection.includes(index)) activeRun.sentenceSelection.push(index);
      renderQuestion();
      return;
    }
    if (action === "unslot") {
      if (!activeRun || activeRun.finished || activeRun.answered) return;
      const index = Number(trigger.getAttribute("data-token"));
      activeRun.sentenceSelection = activeRun.sentenceSelection.filter(token => token !== index);
      renderQuestion();
      return;
    }
    if (action === "next") { advance(); return; }
    if (action === "skip") {
      if (!activeRun || activeRun.finished || activeRun.answered) return;
      const question = activeRun.questions[activeRun.index];
      activeRun.typedAnswer = "";
      activeRun.chosen = -1;
      if (recordAnswer(activeRun, question, false)) notify("先看答案把这个词记下来，下一题继续！");
      return;
    }
    if (action === "result-close") { closeResult(); return; }
    if (action === "exam-page-prev" || action === "exam-page-next") {
      examDictionaryPage = Math.max(1, examDictionaryPage + (action === "exam-page-prev" ? -1 : 1));
      render();
      const focusTarget = el('.exam-pagination [data-action="exam-page-prev"]:not([disabled])') || el('.exam-pagination [data-action="exam-page-next"]:not([disabled])') || el("#exam-dictionary-search");
      if (focusTarget) focusTarget.focus({ preventScroll: true });
      return;
    }
    if (action === "listen-text") {
      if (!activeRun || activeRun.finished || activeRun.questions[activeRun.index].kind !== "listen") return;
      activeRun.listenText = !activeRun.listenText;
      renderQuestion();
      el('[data-action="listen-text"]', root).focus({ preventScroll: true });
      return;
    }
    if (action === "speak") { speak(trigger.getAttribute("data-text")); return; }
    if (action === "vocab-mode") { vocabularyMode = trigger.getAttribute("data-mode"); render(); return; }
    if (action === "buy") {
      const item = decorations.find(decoration => decoration.id === trigger.getAttribute("data-decoration"));
      if (!item || state.cosmetics.includes(item.id)) return;
      if (state.gems < item.price) { notify("宝石不够哦，试试再完成几关！"); return; }
      state.gems -= item.price;
      state.cosmetics.push(item.id);
      state.selectedFox = item.id;
      if (persist()) notify("新伙伴已解锁，正在陪你旅行！");
      return;
    }
    if (action === "wear") {
      const id = trigger.getAttribute("data-decoration");
      if (id !== "fox" && !state.cosmetics.includes(id)) return;
      state.selectedFox = id;
      if (persist()) notify("同行伙伴已经准备好，一起出发吧！");
      return;
    }
    if (action === "toggle-setting") {
      const setting = trigger.getAttribute("data-setting");
      if (!Object.prototype.hasOwnProperty.call(state.settings, setting)) return;
      state.settings[setting] = !state.settings[setting];
      persist();
      showSettings();
      return;
    }
    if (action === "reset") { resetConfirm(); return; }
    if (action === "reset-confirm") {
      if (activeDialog !== "reset" || !trigger.closest('[data-modal="reset"]')) return;
      // 明确确认重置后使用新状态，解除旧坏档的写入保护。
      state = E.blankState();
      E.ensureDaily(state);
      selectedRegion = 0;
      activeRun = null;
      activeDialog = null;
      root.innerHTML = "";
      page = "map";
      const saved = persist();
      syncModal();
      restoreModalFocus();
      if (saved) notify("新旅程已经准备好，来认识阿栗吧！");
      return;
    }
    if (action === "review") { startRun("review", selectedRegion, 0); return; }
  });

  document.addEventListener("input", event => {
    if (event.target && event.target.id === "spell-answer" && activeRun && !activeRun.answered) {
      activeRun.typedAnswer = event.target.value;
      const button = el('[data-action="spell-submit"]');
      if (button) {
        button.disabled = !event.target.value.trim();
        button.classList.toggle("is-ready", !!event.target.value.trim());
      }
      return;
    }
    if (event.target && event.target.id === "exam-dictionary-search") {
      examDictionaryQuery = event.target.value;
      examDictionaryPage = 1;
      const results = el("#exam-dictionary-results");
      if (results) results.innerHTML = renderExamDictionaryResults();
    }
  });

  document.addEventListener("change", event => {
    if (event.target && event.target.id === "vocab-region") {
      vocabRegion = event.target.value;
      render();
      return;
    }
    if (event.target && event.target.id === "exam-letter") {
      examDictionaryLetter = event.target.value;
      examDictionaryPage = 1;
      render();
      const filter = el("#exam-letter");
      if (filter) filter.focus({ preventScroll: true });
      return;
    }
    if (event.target && event.target.id === "exam-status") {
      examDictionaryStatus = event.target.value;
      examDictionaryPage = 1;
      render();
      const filter = el("#exam-status");
      if (filter) filter.focus({ preventScroll: true });
    }
  });

  document.addEventListener("focusin", event => {
    const root = el("#modal-root");
    if (!root.firstElementChild || root.contains(event.target)) return;
    const target = el('button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex="0"]', root);
    if (target) target.focus({ preventScroll: true });
  });

  document.addEventListener("keydown", event => {
    if (event.isComposing || event.repeat || event.defaultPrevented) return;
    const root = el("#modal-root");
    if (event.key === "Tab" && root.firstElementChild) {
      const controls = Array.from(root.querySelectorAll('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex="0"]'));
      const first = controls[0];
      const last = controls[controls.length - 1];
      if (!first) { event.preventDefault(); return; }
      const outside = !root.contains(document.activeElement);
      if (event.shiftKey && (document.activeElement === first || outside)) {
        event.preventDefault();
        last.focus({ preventScroll: true });
      } else if (!event.shiftKey && (document.activeElement === last || outside)) {
        event.preventDefault();
        first.focus({ preventScroll: true });
      }
      return;
    }
    if (event.key === "Escape") {
      if (!root.firstElementChild) return;
      event.preventDefault();
      if (activeDialog === "result") closeResult();
      else if (activeDialog || el(".dialog", root)) closeDialog();
      else if (el('[data-modal="quest"]', root) && activeRun && !activeRun.finished) createDialogueConfirm();
      return;
    }
    if (event.key !== "Enter" || el(".dialog", root) || activeDialog || !activeRun || activeRun.finished || activeRun.answered) return;
    const target = event.target;
    if (!target || !target.closest || !target.closest('[data-modal="quest"] .quest-panel')) return;
    const question = activeRun.questions[activeRun.index];
    if (question.kind === "spell" && target.id === "spell-answer") {
      event.preventDefault();
      answerText();
    } else if (question.kind === "sentence" && activeRun.sentenceSelection.length === question.tokens.length) {
      const sentenceControl = target.closest('.sentence-slots, .word-bank, [data-action="sentence-submit"]');
      const otherControl = target.closest("button, a, input, select, textarea");
      if (sentenceControl || !otherControl) {
        event.preventDefault();
        answerSentence();
      }
    }
  });

  persist();
})();
