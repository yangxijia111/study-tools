'use strict';
if (!['settings-overlay', 'utility-overlay'].some(mode => new URLSearchParams(location.search).has(mode))) {
const bridge = window.studyTools;
const $ = (selector) => document.querySelector(selector);
const moduleNav = $('.module-nav');
const moduleTabs = $('#tabs');
const computerToggle = $('#computer-menu-toggle');
const computerCurrent = $('#computer-menu-current');
const moduleViewport = $('#module-tab-viewport');
const previousTabs = $('#module-tabs-prev');
const nextTabs = $('#module-tabs-next');
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
const compactTabNames = { math: '数学', english: '英语', politics: '政治' };
const { isComputerModule } = window.studyToolsLearningHelpers;
let current;
let toastTimer;

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function toast(message) {
  $('#toast').textContent = message;
  $('#toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('#toast').hidden = true; }, 5000);
}

async function open(id, route) {
  try { await bridge.open(id, route); }
  catch (err) { toast(err.message); }
}

function revealModuleTab(tab) {
  if (!tab) return;
  const viewport = moduleViewport.getBoundingClientRect();
  const bounds = tab.getBoundingClientRect();
  if (bounds.left < viewport.left + 4) {
    moduleViewport.scrollBy({ left: bounds.left - viewport.left - 4, behavior: 'instant' });
  } else if (bounds.right > viewport.right - 4) {
    moduleViewport.scrollBy({ left: bounds.right - viewport.right + 4, behavior: 'instant' });
  }
}

function updateModuleTabArrows() {
  const { scrollLeft, scrollWidth, clientWidth } = moduleViewport;
  previousTabs.disabled = scrollLeft <= 1;
  nextTabs.disabled = scrollLeft >= scrollWidth - clientWidth - 1;
}

const moduleNavResize = new ResizeObserver(() => {
  const fits = moduleTabs.offsetWidth <= moduleNav.clientWidth;
  previousTabs.hidden = nextTabs.hidden = fits;
  revealModuleTab(moduleTabs.querySelector('[aria-current]'));
  updateModuleTabArrows();
});
moduleNavResize.observe(moduleNav);
moduleNavResize.observe(moduleTabs);
moduleViewport.addEventListener('scroll', updateModuleTabArrows, { passive: true });

function slideModuleTabs(direction) {
  moduleViewport.scrollBy({
    left: direction * moduleViewport.clientWidth * 0.85,
    behavior: reduceMotion.matches ? 'instant' : 'smooth',
  });
}
previousTabs.addEventListener('click', () => slideModuleTabs(-1));
nextTabs.addEventListener('click', () => slideModuleTabs(1));
moduleViewport.addEventListener('wheel', (event) => {
  if (previousTabs.hidden || event.ctrlKey || event.metaKey || Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
  if (event.deltaY < 0 ? previousTabs.disabled : nextTabs.disabled) return;
  const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? moduleViewport.clientWidth : 1;
  event.preventDefault();
  moduleViewport.scrollLeft += event.deltaY * unit;
}, { passive: false });

moduleTabs.addEventListener('focusin', (event) => revealModuleTab(event.target));
moduleTabs.addEventListener('keydown', (event) => {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  let target;
  switch (event.key) {
    case 'ArrowLeft': target = event.target.previousElementSibling; break;
    case 'ArrowRight': target = event.target.nextElementSibling; break;
    case 'Home': target = moduleTabs.firstElementChild; break;
    case 'End': target = moduleTabs.lastElementChild; break;
  }
  if (!target) return;
  event.preventDefault();
  target.focus({ preventScroll: true });
});

function createCard(item, index) {
  const isGame = item.id === 'mini-games';
  const card = element('article', 'module-card');
  card.dataset.search = [item.subject, item.name, item.original, item.description, ...item.features, ...item.shortcuts.map((s) => s.label)].join(' ').toLowerCase();
  card.dataset.id = item.id;
  card.dataset.subject = item.subject;
  card.style.setProperty('--accent', item.color);
  const top = element('div', 'card-top');
  top.append(element('span', 'module-symbol', item.symbol), element('span', 'module-number', `0${index + 1} / ${item.original}`));
  card.append(top, element('h3', null, item.name), element('p', 'card-description', item.description));
  const art = element('div', 'module-art');
  art.setAttribute('aria-hidden', 'true');
  // Decorative diagrams are fixed local markup, never user-supplied content.
  const diagrams = {
    planner: '<rect x="47" y="4" width="126" height="58" rx="9"/><path d="M64 19L69 24L78 14M88 20H154M64 37L69 42L78 32M88 38H138M64 54H77M88 54H149"/>',
    notes: '<rect x="20" y="6" width="118" height="55" rx="8"/><path d="M36 21H98M36 33H112M36 45H84" opacity=".6"/><g opacity=".85"><path d="M166 16l20 20-27 27-23 4 4-23z"/><path d="M160 42l13 13"/></g>',
    english: '<rect x="14" y="8" width="132" height="50" rx="8" opacity=".5"/><path d="M30 42L44 18L58 42M35 34H53" opacity=".9"/><path d="M74 24H124M74 34H112" opacity=".45"/><g opacity=".85"><rect x="152" y="14" width="52" height="38" rx="7"/><path d="M162 26H194M162 34H186" opacity=".55"/><circle cx="178" cy="43" r="1.5" fill="currentColor" stroke="none"/></g>',
    math: '<path d="M14 38H208M110 7V62" opacity=".3"/><path d="M18 50C45 50 62 12 87 12S130 54 153 54S182 16 205 16" stroke-width="2.5"/><circle cx="87" cy="12" r="4" fill="currentColor"/><path d="M61 12H111" stroke-dasharray="3 4" opacity=".6"/>',
    algorithms: '<path d="M10 57H210" opacity=".15"/><g fill="currentColor" stroke="none"><rect x="22" y="32" width="20" height="24" rx="4" opacity=".35"/><rect x="53" y="12" width="20" height="44" rx="4" opacity=".6"/><rect x="84" y="25" width="20" height="31" rx="4" opacity=".45"/><rect x="115" y="4" width="20" height="52" rx="4" opacity=".9"/><rect x="146" y="20" width="20" height="36" rx="4" opacity=".55"/><rect x="177" y="39" width="20" height="17" rx="4" opacity=".3"/></g><path d="M62 4Q89-10 124-4" opacity=".6"/>',
    'c-visualizer': '<g opacity=".7"><rect x="12" y="7" width="86" height="48" rx="8"/><rect x="139" y="7" width="70" height="48" rx="8"/><path d="M98 31H139M132 25L139 31L132 37"/><path d="M25 21H59M25 31H81M25 41H68M152 23H196M152 39H180" opacity=".5"/></g><circle cx="174" cy="31" r="3" fill="currentColor" stroke="none"/>',
    codebench: '<g opacity=".7"><rect x="12" y="3" width="196" height="56" rx="9"/><path d="M12 17H208" opacity=".4"/><path d="M29 29L37 35L29 41M45 41H65M92 29H177M92 40H149M92 50H163"/><circle cx="25" cy="10" r="1.5"/><circle cx="33" cy="10" r="1.5"/><circle cx="41" cy="10" r="1.5"/></g>',
    structures: '<path d="M110 15V26H51V43M110 26H170V43" opacity=".45"/><g fill="currentColor" fill-opacity=".1"><rect x="92" y="1" width="36" height="22" rx="6"/><rect x="33" y="40" width="36" height="22" rx="6"/><rect x="152" y="40" width="36" height="22" rx="6"/></g><g fill="currentColor" stroke="none"><circle cx="110" cy="12" r="3"/><circle cx="51" cy="51" r="3"/><circle cx="170" cy="51" r="3"/></g>',
    politics: '<g opacity=".7"><rect x="14" y="8" width="86" height="52" rx="8"/><rect x="139" y="8" width="70" height="52" rx="8"/><path d="M100 34H139M132 28L139 34L132 40"/><path d="M28 22H82M28 32H66M28 42H74M152 22H196M152 32H178M152 42H188" opacity=".55"/></g><circle cx="174" cy="50" r="2.5" fill="currentColor" stroke="none"/>',
  };
  art.innerHTML = `<svg viewBox="0 0 220 68" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round">${diagrams[item.id] || (item.id === 'c-library' ? diagrams.notes : '')}</svg>`;
  if (!isGame) card.append(art);
  const features = element('ul', 'features');
  for (const label of item.features) features.append(element('li', null, label));
  card.append(features);
  if (item.shortcuts.length) {
    const shortcuts = element('div', 'shortcuts');
    for (const shortcut of item.shortcuts) {
      const button = element('button', null, shortcut.label);
      button.addEventListener('click', () => open(item.id, shortcut.route));
      shortcuts.append(button);
    }
    card.append(shortcuts);
  } else if (!isGame) card.append(element('p', 'card-note', '直接编辑代码，或从内置示例开始。'));
  const enter = element('button', 'enter-module', isGame ? '打开小游戏' : item.kind === 'tool' ? '打开学习计划' : '进入学习空间');
  enter.append(element('span', null, '↗'));
  enter.addEventListener('click', () => open(item.id, isGame ? item.defaultRoute : undefined));
  card.append(enter);
  return card;
}

function initialize(state) {
  const lastCardBySubject = new Map();
  state.modules.forEach((item, index) => {
    const isTool = item.kind === 'tool';
    if (!isComputerModule(item)) {
      const tab = element('button');
      tab.type = 'button';
      tab.dataset.module = item.id;
      tab.dataset.subject = item.subject;
      const tabName = item.id === 'mini-games' ? '小游戏' : item.name;
      tab.setAttribute('aria-label', tabName);
      tab.append(element('span', 'module-tab-label', tabName));
      if (compactTabNames[item.id]) {
        const shortLabel = element('span', 'module-tab-short', compactTabNames[item.id]);
        shortLabel.setAttribute('aria-hidden', 'true');
        tab.append(shortLabel);
      }
      if (isTool) tab.classList.add('tool-tab');
      tab.title = index < 9 ? `${item.original} · Alt + ${index + 1}` : item.original;
      tab.addEventListener('click', () => {
        const reopenLobby = item.id === 'mini-games' && current?.active === item.id;
        return open(item.id, reopenLobby ? item.defaultRoute : undefined);
      });
      moduleTabs.insertBefore(tab, isTool ? computerToggle : null);
    }
    if (isTool) {
      $('#tool-grid').append(createCard(item, index));
      return;
    }
    const card = createCard(item, index);
    const previous = lastCardBySubject.get(item.subject);
    if (previous) {
      previous.after(card);
    } else {
      const heading = element('h3', 'subject-heading', item.subject);
      heading.dataset.subjectHeading = item.subject;
      $('#module-grid').append(heading, card);
    }
    lastCardBySubject.set(item.subject, card);
  });
  $('[data-module="home"]').addEventListener('click', () => open(null));
  document.querySelectorAll('[data-open]').forEach((button) => {
    button.addEventListener('click', () => open(button.dataset.open, button.dataset.route));
  });
}

function render(state) {
  const activeChanged = !current || current.active !== state.active;
  const restoreComputerFocus = !activeChanged && current.utilityOpen === 'computer' && !state.utilityOpen && !state.settingsOpen;
  if (!current) initialize(state);
  current = state;
  document.body.classList.toggle('settings-open', state.settingsOpen);
  $('#settings-toggle').setAttribute('aria-expanded', String(state.settingsOpen));
  document.body.classList.toggle('assistant-open', Boolean(state.assistantOpen));
  document.documentElement.style.setProperty('--assistant-width', `${state.assistantWidth || 420}px`);
  $('#agnes-toggle').setAttribute('aria-expanded', String(Boolean(state.assistantOpen)));
  $('#assistant-toggle-name').textContent = state.assistantName || 'cuin';
  $('#agnes-toggle').setAttribute('aria-label', `与 ${state.assistantName || 'cuin'} 对话`);
  $('#agnes-toggle').title = `与 ${state.assistantName || 'cuin'} 对话 · 也可右键顶部`;
  const active = state.active;
  $('#home').hidden = active !== null;
  document.body.classList.toggle('module-open', active !== null);
  const status = active ? state.status[active] : null;
  $('#module-state').hidden = !active || status?.phase === 'ready';
  if (active) {
    const item = state.modules.find((m) => m.id === active);
    $('#state-title').textContent = status?.phase === 'error' ? `${item.name}暂时无法打开` : `正在打开${item.name}…`;
    $('#state-message').textContent = status?.message ?? '首次打开时正在载入完整功能。';
    $('#retry').hidden = status?.phase !== 'error';
  }
  const computerModule = state.modules.find(module => module.id === active && isComputerModule(module));
  computerToggle.setAttribute('aria-label', computerModule ? `计算机，当前为${computerModule.name}` : '计算机');
  computerToggle.title = computerModule?.name || '计算机模块';
  computerCurrent.textContent = computerModule ? ` · ${computerModule.name}` : '';
  moduleTabs.querySelectorAll('button').forEach((button) => {
    const selected = button === computerToggle ? Boolean(computerModule) : button.dataset.module === (active ?? 'home');
    if (selected) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  });
  if (activeChanged) revealModuleTab(moduleTabs.querySelector('[aria-current]'));
  if (restoreComputerFocus) computerToggle.focus({ preventScroll: true });
  for (const name of ['back', 'forward', 'reload']) $(`#${name}`).disabled = !active;
  const languages = [...new Set(state.toolchains.map((tool) => tool.language))];
  $('#environment-status').textContent = state.backendError ? `编程环境需要检查：${state.backendError}`
    : languages.length ? `已发现 ${languages.map((lang) => ({ c: 'C', cpp: 'C++', python: 'Python' })[lang] ?? lang).join(' / ')} 工具链，可在编程模块中运行与判题。`
      : '动画与课程可直接使用；本地判题需要 C 编译器或 Python，可在模块设置中指定。';
  if (state.closing) toast('正在保存学习记录并关闭工作台…');
  $('#boot-replay').disabled = Boolean(state.bootActive);
  $('#boot-state-label').textContent = state.bootActive ? '正在播放 · 按 Esc 跳过' : '每次启动，开启新的探索';
  window.learningHub?.render(state);
}

$('#brand').addEventListener('click', () => open(null));
$('#explore-modules').addEventListener('click', () => {
  $('#search').focus({ preventScroll: true });
  $('#modules-heading').scrollIntoView({ behavior: reduceMotion.matches ? 'instant' : 'smooth', block: 'start' });
});
document.addEventListener('keydown', (event) => {
  if (current?.settingsOpen || current?.utilityOpen || document.querySelector('.learning-dialog[open]')) return;
  if (current?.active || event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
  if (event.target instanceof Element && event.target.closest('input,textarea,select,[contenteditable="true"]')) return;
  if (event.key === '/') { event.preventDefault(); $('#global-search-toggle').click(); }
});
$('#search').addEventListener('keydown', (event) => {
  if (event.key === 'Escape') { event.preventDefault(); event.target.value = ''; event.target.dispatchEvent(new Event('input')); }
  if (event.key === 'Enter') {
    const visible = [...document.querySelectorAll('.module-card')].filter((card) => !card.hidden);
    if (visible.length === 1) void open(visible[0].dataset.id);
  }
});
$('#agnes-toggle').addEventListener('click', () => bridge.assistant().catch((err) => toast(err.message)));
$('#return-home').addEventListener('click', () => open(null));
$('#retry').addEventListener('click', () => { if (current?.active) void open(current.active); });
for (const action of ['back', 'forward', 'reload']) {
  $(`#${action}`).addEventListener('click', () => bridge.navigate(action).catch((err) => toast(err.message)));
}
$('#data-folder').addEventListener('click', () => bridge.revealData().catch((err) => toast(err.message)));
$('#search').addEventListener('input', (event) => {
  const query = event.target.value.trim().toLowerCase();
  let count = 0;
  document.querySelectorAll('.module-card').forEach((card) => {
    card.hidden = query.length > 0 && !card.dataset.search.includes(query);
    if (!card.hidden) count++;
  });
  document.querySelectorAll('[data-subject-heading]').forEach((heading) => {
    heading.hidden = ![...document.querySelectorAll('.module-card')].some((card) =>
      card.dataset.subject === heading.dataset.subjectHeading && !card.hidden);
  });
  $('#no-results').hidden = count > 0;
  $('#learning-tools').hidden = ![...document.querySelectorAll('#tool-grid .module-card')].some(card => !card.hidden);
});
bridge.onState(render);
bridge.getState().then(render).catch((err) => toast(`初始化失败：${err.message}`));
bridge.bootSettings().then((settings) => { $('#boot-settings-enabled').checked = settings.enabled; }).catch((err) => toast(err.message));
$('#boot-settings-enabled').addEventListener('change', async (event) => {
  const checkbox = event.target;
  checkbox.disabled = true;
  try { await bridge.saveBootSettings({ enabled: checkbox.checked }); }
  catch (err) { checkbox.checked = !checkbox.checked; toast(err.message); }
  finally { checkbox.disabled = false; }
});
$('#boot-replay').addEventListener('click', () => bridge.replayBoot().catch((err) => toast(err.message)));
}
