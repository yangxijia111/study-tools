'use strict';
const api = window.studyAssistant;
const $ = (selector) => document.querySelector(selector);
const pet = new window.AgnesPet([$('#pet-canvas'), $('#avatar-canvas')]);
let settings;
let busy = false;
let preparing = true;
let attachments = [];
let currentReply;
let currentText = '';
let streamFrame;
let retryUser;
let conversations = { activeId: '', conversations: [] };
let documents;
let renaming;
let remembering;
const drafts = new Map();
let thinking = false;
let reasoningSaving = false;
let requestConnection;
let modelUI;
let panelDrag;
let panelResizeFrame;
let petActionRejected = false;

function panelSize(value) {
  if (!value) return;
  const handle = $('#panel-resizer');
  handle.setAttribute('aria-valuenow', String(value.width));
  handle.setAttribute('aria-valuemin', String(value.min));
  handle.setAttribute('aria-valuemax', String(value.max));
  handle.setAttribute('aria-valuetext', `${value.width} 像素`);
}
function resizePanel(width, persist = false) {
  return api.resizePanel({ width, persist }).then(panelSize).catch((err) => notice(err.message, true));
}
$('#panel-resizer').addEventListener('pointerdown', (event) => {
  if (event.button !== 0) return;
  event.preventDefault();
  const handle = event.currentTarget;
  handle.setPointerCapture(event.pointerId);
  panelDrag = { id: event.pointerId, startX: event.screenX, startWidth: innerWidth, width: innerWidth };
  document.body.classList.add('resizing-panel');
});
$('#panel-resizer').addEventListener('pointermove', (event) => {
  if (!panelDrag || event.pointerId !== panelDrag.id) return;
  panelDrag.width = panelDrag.startWidth + panelDrag.startX - event.screenX;
  if (!panelResizeFrame) panelResizeFrame = requestAnimationFrame(() => {
    panelResizeFrame = null;
    if (panelDrag) void resizePanel(panelDrag.width);
  });
});
function finishPanelResize() {
  if (!panelDrag) return;
  const drag = panelDrag;
  panelDrag = null;
  cancelAnimationFrame(panelResizeFrame);
  panelResizeFrame = null;
  document.body.classList.remove('resizing-panel');
  const handle = $('#panel-resizer');
  if (handle.hasPointerCapture(drag.id)) handle.releasePointerCapture(drag.id);
  void resizePanel(drag.width, true);
}
for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) $('#panel-resizer').addEventListener(type, finishPanelResize);
window.addEventListener('blur', finishPanelResize);
$('#panel-resizer').addEventListener('dblclick', () => resizePanel(420, true));
$('#panel-resizer').addEventListener('keydown', (event) => {
  const handle = event.currentTarget;
  const width = Number(handle.getAttribute('aria-valuenow'));
  const step = event.shiftKey ? 64 : 24;
  let next;
  if (event.key === 'ArrowLeft') next = width + step;
  else if (event.key === 'ArrowRight') next = width - step;
  else if (event.key === 'Home') next = Number(handle.getAttribute('aria-valuemin'));
  else if (event.key === 'End') next = Number(handle.getAttribute('aria-valuemax'));
  else return;
  event.preventDefault();
  void resizePanel(next, true);
});

const node = (tag, className, text) => {
  const result = document.createElement(tag);
  if (className) result.className = className;
  if (text !== undefined) result.textContent = text;
  return result;
};
function notice(text, error = false) {
  $('#notice').textContent = text;
  $('#notice').hidden = !text;
  $('#notice').classList.toggle('error', error);
}
function syncQuestionState() {
  const length = $('#question').value.length;
  $('#composer').classList.toggle('has-text', length > 0);
  $('#char-count').textContent = length ? `${length}/12000` : '';
}
function controls() {
  syncQuestionState();
  $('#send').hidden = busy;
  $('#stop').hidden = !busy;
  for (const id of ['upload', 'capture', 'new-chat', 'history-button', 'personalize-button', 'settings-button', 'send']) $("#" + id).disabled = busy || preparing || reasoningSaving;
  modelUI?.setBusy();
  for (const id of ['upload', 'capture']) {
    $("#" + id).disabled = busy || preparing || !settings?.connection?.vision;
    $("#" + id).title = settings?.connection?.vision ? (id === 'upload' ? '上传图片，最多 4 张，每张 12 MB' : '截取当前学习页面，预览后发送') : '当前模型连接未启用图片能力，可在模型设置中切换';
  }
  $('#question').disabled = busy || preparing;
  $('#retry').disabled = busy || preparing;
  modelUI?.scheduleContext();
  document.querySelectorAll('.attachment .remove, .suggestions button, .remember-message, .conversation-item button').forEach((button) => { button.disabled = busy || preparing; });
}
function scrollIfNear() {
  const list = $('#messages');
  if (list.scrollHeight - list.scrollTop - list.clientHeight < 150) list.scrollTop = list.scrollHeight;
}
function preview(image) {
  $('#full-image').src = image.dataUrl;
  $('#image-name').textContent = image.name;
  $('#image-dialog').showModal();
}
function thumbnail(image) {
  const button = node('button', 'thumbnail');
  button.type = 'button';
  button.title = `查看 ${image.name}`;
  const img = node('img');
  img.src = image.dataUrl;
  img.alt = image.name;
  button.append(img);
  button.addEventListener('click', () => preview(image));
  return button;
}
function renderAttachments() {
  const list = $('#attachments');
  list.replaceChildren();
  list.hidden = !attachments.length;
  for (const image of attachments) {
    const wrap = node('div', 'attachment');
    const remove = node('button', 'remove', '×');
    remove.type = 'button';
    remove.setAttribute('aria-label', `移除 ${image.name}`);
    remove.addEventListener('click', () => {
      attachments = attachments.filter((item) => item.id !== image.id);
      void api.release([image.id]);
      renderAttachments();
    });
    wrap.append(thumbnail(image), remove, node('small', null, image.name));
    list.append(wrap);
  }
  controls();
}
async function addImages(images) {
  const available = 4 - attachments.length;
  const accepted = images.slice(0, available);
  const rejected = images.slice(available);
  if (rejected.length) {
    await api.release(rejected.map((image) => image.id));
    notice('一次最多附带 4 张图片，多余图片未添加。', true);
  }
  attachments.push(...accepted);
  renderAttachments();
}
async function prepare(fn) {
  if (busy || preparing) return;
  if (!settings?.connection?.vision) { notice('当前模型连接未启用图片能力，请切换连接或在模型设置中启用。', true); return; }
  if (attachments.length >= 4) { notice('已附带 4 张图片，请先移除一张。', true); return; }
  preparing = true;
  controls();
  try { await fn(); }
  catch (err) { notice(err.message, true); }
  finally { preparing = false; controls(); }
}
async function capture() {
  await prepare(async () => {
    const image = await api.capture();
    await addImages([image]);
    notice(`已附上「${image.module}」画面与页面代码资料，发送时才会上传。切换页面后可重新截图。`);
  });
}
function renderMarkdown(target, text) {
  const html = window.marked.parse(text, { breaks: true, gfm: true });
  target.innerHTML = window.DOMPurify.sanitize(html, {
    FORBID_TAGS: ['img', 'svg', 'math', 'style', 'form', 'input', 'button', 'iframe', 'video', 'audio'],
    FORBID_ATTR: ['style', 'id', 'name'],
  });
  target.querySelectorAll('a').forEach((link) => {
    if (!/^https?:\/\//i.test(link.getAttribute('href') || '')) link.removeAttribute('href');
    else { link.target = '_blank'; link.rel = 'noopener noreferrer'; }
  });
}
function message(role, text, images = [], id) {
  $('#welcome').hidden = true;
  const article = node('article', `message ${role}`);
  article.append(node('div', 'message-label', role === 'user' ? '你' : `✦  ${settings?.assistantName || 'cuin'}`));
  if (images.length) {
    const previews = node('div', 'message-images');
    for (const image of images) {
      if (image.dataUrl) previews.append(thumbnail(image));
      else previews.append(node('span', 'history-image', `▧ ${image.name}（需重新附图）`));
    }
    article.append(previews);
  }
  const body = node('div', 'message-body');
  if (role === 'assistant') renderMarkdown(body, text);
  else body.textContent = text;
  article.append(body);
  $('#messages').append(article);
  const result = { article, body };
  if (id) rememberAction(result, text, id);
  return result;
}
function rememberAction(reply, text, id) {
  reply.article.dataset.messageId = id;
  let actions = reply.article.querySelector('.message-actions');
  if (!actions) { actions = node('div', 'message-actions'); reply.article.append(actions); }
  const button = node('button', 'remember-message', '记住这条');
  button.type = 'button';
  button.addEventListener('click', () => openRemember(id, text).catch((err) => notice(err.message, true)));
  actions.append(button);
}
function finishMessage(reply, text) {
  reply.article.classList.remove('streaming');
  renderMarkdown(reply.body, text);
  let actions = reply.article.querySelector('.message-actions');
  if (!actions) { actions = node('div', 'message-actions'); reply.article.append(actions); }
  const copy = node('button', null, '复制回答');
  copy.addEventListener('click', () => api.copy(text).then(() => notice('回答已复制。')).catch((err) => notice(err.message, true)));
  actions.append(copy);
  for (const block of reply.body.querySelectorAll('pre')) {
    const codeCopy = node('button', null, '复制这段代码');
    codeCopy.addEventListener('click', () => api.copy(block.textContent).then(() => notice('代码已复制。')).catch((err) => notice(err.message, true)));
    actions.append(codeCopy);
  }
}
async function send() {
  if (busy || preparing || reasoningSaving) return;
  const text = $('#question').value.trim();
  if (!text && !attachments.length) { $('#question').focus(); return; }
  if (!settings?.configured) { notice('请先选择已启用的供应商和模型，并配置对应密钥或使用本机服务。'); await openSettings(); return; }
  busy = true;
  requestConnection = { ...settings.connection };
  $('#thought-status').textContent = '';
  controls();
  notice('');
  $('#retry-row').hidden = true;
  if (retryUser) { retryUser.remove(); retryUser = null; }
  const sentImages = attachments.slice();
  const user = message('user', text || '请帮我分析这张图片。', sentImages);
  const reply = message('assistant', '');
  reply.article.classList.add('streaming');
  currentReply = reply;
  currentText = '';
  thinking = false;
  pet.set('think');
  $('#messages').scrollTop = $('#messages').scrollHeight;
  try {
    const result = await api.ask({ text, attachmentIds: sentImages.map((image) => image.id), conversationId: conversations.activeId });
    cancelAnimationFrame(streamFrame);
    streamFrame = null;
    if (result.ok) {
      finishMessage(reply, result.text);
      if (!result.warning) {
        rememberAction(user, text || '请帮我分析这张图片。', result.userId);
        rememberAction(reply, result.text, result.replyId);
      }
      $('#question').value = '';
      attachments = [];
      renderAttachments();
      if (result.warning) notice(result.warning, true);
      pet.set('wave');
      await refreshConversations().catch((err) => notice(`回答已完成；历史列表刷新失败：${err.message}`, true));
    } else {
      reply.article.remove();
      retryUser = user.article;
      notice(result.error, !result.cancelled);
      $('#retry-row').hidden = false;
      if (result.partial) {
        const partial = message('assistant', `${result.partial}\n\n> 此回答未完成；未加入后续对话上下文。`);
        partial.article.dataset.partial = 'true';
      }
      pet.set('idle');
    }
  } catch (err) {
    reply.article.remove();
    retryUser = user.article;
    notice(err.message, true);
    $('#retry-row').hidden = false;
    pet.set('idle');
  } finally {
    busy = false;
    currentReply = null;
    controls();
    $('#question').focus();
    scrollIfNear();
  }
}
async function openSettings() { if (!busy) return modelUI.openSettings(); }
function updateSettings(value) {
  settings = value;
  $('#assistant-name').textContent = value.assistantName;
  $('#placeholder-name').textContent = value.assistantName;
  document.title = `${value.assistantName} · 学习伙伴`;
  $('#chat').setAttribute('aria-label', `${value.assistantName} 学习助手`);
  $('#pet').setAttribute('aria-label', `与 ${value.assistantName} 对话，长按头部摸头，可拖动位置`);
  $('#memory-state').textContent = value.memoryEnabled ? '记忆已启用' : '记忆已关闭';
  $('#memory-state').classList.toggle('off', !value.memoryEnabled);
  modelUI.renderSelection(value);
  controls();
  if (value.error) notice(value.error, true);
}
$('#settings-button').addEventListener('click', () => openSettings().catch((err) => notice(err.message, true)));
$('#minimize').addEventListener('click', () => api.show(false));
$('#composer').addEventListener('submit', (event) => { event.preventDefault(); void send(); });
$('#retry').addEventListener('click', () => { document.querySelectorAll('[data-partial]').forEach((item) => item.remove()); void send(); });
$('#question').addEventListener('input', syncQuestionState);
$('#question').addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && event.keyCode !== 229) { event.preventDefault(); void send(); }
});
$('#question').addEventListener('paste', (event) => {
  if ([...(event.clipboardData?.items || [])].some((item) => item.type.startsWith('image/'))) {
    event.preventDefault();
    void prepare(async () => { const image = await api.pasteImage(); if (image) await addImages([image]); });
  }
});
$('#upload').addEventListener('click', () => prepare(async () => addImages(await api.pickImages())));
$('#capture').addEventListener('click', capture);
$('#stop').addEventListener('click', () => api.cancel());
$('#new-chat').addEventListener('click', () => changeConversation());
$('#close-image').addEventListener('click', () => $('#image-dialog').close());
document.querySelectorAll('[data-question]').forEach((button) => button.addEventListener('click', async () => {
  $('#question').value = button.dataset.question;
  $('#question').dispatchEvent(new Event('input', { bubbles: true }));
  if (button.dataset.capture) await capture();
  $('#question').focus();
}));
api.onEvent((event) => {
  if (event.type === 'render-visibility') { pet.setVisible(event.visible); return; }
  if (event.type === 'pet-layout') {
    for (const [property, value] of Object.entries({
      'pet-width': event.petWidth, 'pet-height': event.buttonHeight, 'pet-canvas-height': event.canvasHeight,
      'bubble-bottom': event.bubbleBottom, 'bubble-top': event.bubbleTop,
    })) $('#pet-stage').style.setProperty(`--${property}`, `${value}px`);
    $('#pet-stage').style.setProperty('--pet-left', `${event.petLeft}px`);
    $('#pet-stage').style.setProperty('--pet-bottom', `${event.petBottom}px`);
    $('#pet-stage').style.setProperty('--bubble-tail', `${event.bubbleTail}px`);
    $('#pet-stage').dataset.placement = event.placement;
    return;
  }
  if (event.type === 'bubble') {
    // 菜单动作被时间线拒绝时（如回答进行中），随后的动作反馈气泡一并吞掉，避免“只有气泡没有动作”。
    const swallow = petActionRejected && event.bubble?.kind === 'reaction';
    petActionRejected = false;
    $('#pet-bubble').hidden = !event.bubble || swallow;
    $('#pet-bubble-message').textContent = event.bubble?.text || '';
    if (event.bubble && !swallow && event.bubble.kind !== 'reaction' && !busy && pet.timeline.action === 'idle') pet.set('wave');
    return;
  }
  if (event.type === 'pet-action') {
    petActionRejected = !pet.interact(event.action) && !busy;
    return;
  }
  if (event.type === 'visibility') {
    if (event.open) $('#pet-bubble').hidden = true;
    $('#pet-stage').hidden = event.open;
    $('#chat').hidden = !event.open;
    if (event.open) { $('#question').focus(); if (!busy) pet.set('wave'); }
    if (event.action === 'capture') void capture();
    if (event.action === 'settings') void openSettings();
  } else if (event.type === 'panel-size') {
    panelSize(event);
  } else if (event.type === 'thinking' && currentReply && !currentText) {
    thinking = true;
    notice(`正在思考 · ${requestConnection.model} · ${settings.reasoningLabels[requestConnection.reasoning] || requestConnection.reasoning}`);
  } else if (event.type === 'delta' && currentReply) {
    if (thinking) { thinking = false; notice(''); }
    currentText += event.delta;
    pet.set('talk');
    if (!streamFrame) streamFrame = requestAnimationFrame(() => {
      streamFrame = null;
      if (currentReply) { currentReply.body.textContent = currentText; scrollIfNear(); }
    });
  } else if (event.type === 'notice') notice(event.message, true);
});
let drag;
$('#pet').addEventListener('pointerdown', (event) => {
  if (event.button !== 0) return;
  $('#pet').setPointerCapture(event.pointerId);
  if (pet.timeline.action === 'sleep') pet.interact('idle');
  drag = { x: event.screenX, y: event.screenY, originX: event.screenX, originY: event.screenY, moved: false, petted: false };
  const rect = $('#pet-canvas').getBoundingClientRect();
  if (!busy && event.clientY < rect.top + rect.height * .6) {
    const held = drag;
    drag.holdTimer = setTimeout(() => {
      if (drag === held && !drag.moved) {
        drag.petted = pet.interact('pet');
        if (drag.petted) void api.petReaction('pet');
      }
    }, 450);
  }
});
$('#pet').addEventListener('pointermove', (event) => {
  if (!drag) return;
  if (Math.hypot(event.screenX - drag.originX, event.screenY - drag.originY) > 5) drag.moved = true;
  if (!drag.moved) return;
  clearTimeout(drag.holdTimer);
  const delta = { x: event.screenX - drag.x, y: event.screenY - drag.y };
  drag.x = event.screenX;
  drag.y = event.screenY;
  pet.drag(delta.x);
  void api.move(delta);
});
function releaseDrag(cancelled = false) {
  if (!drag) return;
  const moved = drag.moved;
  const petted = drag.petted;
  clearTimeout(drag.holdTimer);
  drag = null;
  pet.release();
  if (!cancelled && !moved && !petted) void api.show(true);
}
$('#pet').addEventListener('pointerup', () => releaseDrag());
$('#pet').addEventListener('pointercancel', () => releaseDrag(true));
$('#pet').addEventListener('lostpointercapture', () => releaseDrag(true));
$('#pet').addEventListener('keydown', (event) => {
  if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); void api.show(true); }
});
$('#pet').addEventListener('pointerenter', () => {
  // 只在待机时挥手致意；玩游戏机/打瞌睡等单次动作播放中不被鼠标经过打断。
  if (!busy && !drag && pet.timeline.action === 'idle') pet.set('wave');
});
$('#pet-stage').addEventListener('contextmenu', (event) => { event.preventDefault(); void api.menu(); });
$('#dismiss-pet-bubble').addEventListener('click', () => api.dismissBubble());
$('#pet-bubble-message').addEventListener('click', () => api.show(true));
$('#preview-pet-self-talk').addEventListener('click', async () => {
  try {
    if (!$('#pet-visible').checked || !$('#pet-bubbles-enabled').checked) {
      $('#manager-status').textContent = '请先开启“显示工作台桌宠”和“桌宠主动气泡”，再预览。';
      return;
    }
    await modelUI.savePetPreferences();
    $('#settings-dialog').close();
    await api.show(false);
    await api.petSelfTalk();
  } catch (error) { $('#manager-status').textContent = error.message; }
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && !modelUI?.hasPopover() && !document.querySelector('dialog[open]')) void api.show(false);
});
function conversationTitle() {
  const title = conversations.conversations.find((item) => item.id === conversations.activeId)?.title || '新对话';
  $('#conversation-title').textContent = title;
  $('#conversation-title').title = title;
}
async function refreshConversations() {
  conversations = await api.getConversations();
  conversationTitle();
  if ($('#history-dialog').open) renderConversations();
}
function renderHistory(history) {
  document.querySelectorAll('.message').forEach((item) => item.remove());
  $('#welcome').hidden = history.length > 0;
  for (const item of history) {
    const reply = message(item.role, item.text, item.images, item.id);
    if (item.role === 'assistant') finishMessage(reply, item.text);
  }
  $('#messages').scrollTop = $('#messages').scrollHeight;
}
async function changeConversation(id) {
  if (busy || preparing) return;
  preparing = true;
  controls();
  const oldId = conversations.activeId;
  drafts.set(oldId, { text: $('#question').value, attachments: attachments.slice() });
  try {
    conversations = id ? await api.selectConversation(id) : await api.newConversation();
    renderHistory(await api.getHistory());
    const draft = drafts.get(conversations.activeId);
    $('#question').value = draft?.text || '';
    attachments = draft?.attachments.slice() || [];
    retryUser = null;
    currentReply = null;
    $('#retry-row').hidden = true;
    renderAttachments();
    conversationTitle();
    if ($('#history-dialog').open) $('#history-dialog').close();
    notice(id ? '已继续这条对话。' : '已开始新对话，之前的聊天保留在“历史”中。');
    pet.set('wave');
  } catch (err) { notice(err.message, true); }
  finally { preparing = false; controls(); $('#question').focus(); }
}
function renderConversations() {
  const query = $('#history-search').value.trim().toLocaleLowerCase();
  const matches = conversations.conversations.filter((item) => `${item.title}\n${item.preview}`.toLocaleLowerCase().includes(query));
  $('#history-count').textContent = `${matches.length} / ${conversations.conversations.length} 条对话`;
  const list = $('#conversation-list');
  list.replaceChildren();
  if (!matches.length) list.append(node('p', 'history-empty', '没有找到匹配的对话。'));
  for (const item of matches) {
    const row = node('section', `conversation-item${item.id === conversations.activeId ? ' active' : ''}`);
    row.dataset.conversationId = item.id;
    const open = node('button', 'conversation-open');
    open.type = 'button';
    open.append(node('strong', null, `${item.pinned ? '⌃ ' : ''}${item.title}${item.id === conversations.activeId ? ' · 当前' : ''}`), node('small', null, item.preview || '还没有消息，随时开始。'));
    open.addEventListener('click', () => changeConversation(item.id));
    const actions = node('div', 'conversation-actions');
    actions.append(node('span', null, `${item.messageCount} 条消息 · ${new Date(item.updatedAt).toLocaleDateString('zh-CN')}`));
    const pin = node('button', null, item.pinned ? '取消置顶' : '置顶');
    pin.type = 'button';
    pin.dataset.action = 'pin';
    pin.addEventListener('click', async () => {
      pin.disabled = true;
      try { conversations = await api.updateConversation({ id: item.id, pinned: !item.pinned }); renderConversations(); }
      catch (err) { notice(err.message, true); pin.disabled = false; }
    });
    const rename = node('button', null, '重命名');
    rename.type = 'button';
    rename.dataset.action = 'rename';
    rename.addEventListener('click', () => {
      renaming = item.id;
      $('#conversation-name').value = item.title;
      $('#rename-error').hidden = true;
      $('#rename-dialog').showModal();
      $('#conversation-name').select();
    });
    const copy = node('button', null, '复制 Markdown');
    copy.type = 'button';
    copy.dataset.action = 'export';
    copy.addEventListener('click', async () => {
      try { await api.copy(await api.exportConversation(item.id)); $('#history-count').textContent = '这条对话已复制为 Markdown。'; }
      catch (err) { notice(err.message, true); }
    });
    actions.append(pin, rename, copy);
    row.append(open, actions);
    list.append(row);
  }
}
$('#history-button').addEventListener('click', async () => {
  try { await refreshConversations(); $('#history-search').value = ''; renderConversations(); $('#history-dialog').showModal(); }
  catch (err) { notice(err.message, true); }
});
$('#history-search').addEventListener('input', renderConversations);
$('#close-history').addEventListener('click', () => $('#history-dialog').close());
$('#cancel-rename').addEventListener('click', () => $('#rename-dialog').close());
$('#rename-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  $('#save-rename').disabled = true;
  try {
    conversations = await api.updateConversation({ id: renaming, title: $('#conversation-name').value });
    conversationTitle(); renderConversations(); $('#rename-dialog').close();
  } catch (err) { $('#rename-error').textContent = err.message; $('#rename-error').hidden = false; }
  finally { $('#save-rename').disabled = false; }
});
function preferenceTab(kind) {
  $('#personalize-status').hidden = true;
  for (const name of ['soul', 'memory']) {
    const selected = name === kind;
    $(`#${name}-panel`).hidden = !selected;
    $(`#${name}-tab`).setAttribute('aria-selected', String(selected));
    $(`#${name}-tab`).tabIndex = selected ? 0 : -1;
  }
}
async function loadDocuments() {
  const [value, loaded] = await Promise.all([api.getSettings(), api.getDocuments()]);
  updateSettings(value);
  documents = loaded;
  $('#assistant-name-input').value = value.assistantName;
  $('#memory-enabled').checked = value.memoryEnabled;
  for (const kind of ['soul', 'memory']) {
    $(`#${kind}-editor`).value = documents[kind].text;
    $(`#${kind}-path`).textContent = documents[kind].path;
  }
  const presets = $('#personality-preset');
  presets.replaceChildren(new Option('自定义性格', 'custom'));
  for (const [key, item] of Object.entries(documents.presets)) presets.add(new Option(item.label, key));
  presets.value = Object.keys(documents.presets).find((key) => documents.presets[key].text === documents.soul.text) || 'custom';
  $('#personalize-status').hidden = true;
}
$('#personalize-button').addEventListener('click', async () => {
  if (busy || preparing) return;
  try { await loadDocuments(); preferenceTab('soul'); $('#personalize-dialog').showModal(); }
  catch (err) { notice(err.message, true); }
});
$('#close-personalize').addEventListener('click', () => $('#personalize-dialog').close());
for (const kind of ['soul', 'memory']) {
  $(`#${kind}-tab`).addEventListener('click', () => preferenceTab(kind));
  $(`#${kind}-tab`).addEventListener('keydown', (event) => {
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault(); const other = kind === 'soul' ? 'memory' : 'soul'; preferenceTab(other); $(`#${other}-tab`).focus();
    }
  });
  $(`#${kind}-panel`).addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = $(`#save-${kind}`);
    button.disabled = true;
    try {
      const settingsValue = kind === 'soul' ? { assistantName: $('#assistant-name-input').value } : { memoryEnabled: $('#memory-enabled').checked };
      if (kind === 'soul' && !settingsValue.assistantName.trim()) throw new Error('请填写助手称呼。');
      documents[kind] = await api.saveDocument({ kind, text: $(`#${kind}-editor`).value, version: documents[kind].version });
      updateSettings(await api.saveSettings(settingsValue));
      $('#personalize-status').textContent = `${kind === 'soul' ? '性格' : '记忆'}已保存，从下一次提问起生效。`;
      $('#personalize-status').classList.remove('error');
    } catch (err) { $('#personalize-status').textContent = err.message; $('#personalize-status').classList.add('error'); }
    finally { $('#personalize-status').hidden = false; button.disabled = false; }
  });
}
$('#personality-preset').addEventListener('change', () => {
  const preset = documents?.presets[$('#personality-preset').value];
  if (preset) $('#soul-editor').value = preset.text;
});
$('#soul-editor').addEventListener('input', () => { $('#personality-preset').value = 'custom'; });
$('#reload-documents').addEventListener('click', () => loadDocuments().catch((err) => {
  $('#personalize-status').textContent = err.message; $('#personalize-status').hidden = false; $('#personalize-status').classList.add('error');
}));
async function openRemember(id, text) {
  if (busy || preparing) return;
  const data = await api.getDocuments();
  remembering = { messageId: id, version: data.memory.version };
  $('#remember-editor').value = text.slice(0, 4000);
  $('#remember-error').hidden = true;
  $('#remember-dialog').showModal();
}
$('#close-remember').addEventListener('click', () => $('#remember-dialog').close());
$('#remember-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  $('#confirm-remember').disabled = true;
  try {
    await api.remember({ ...remembering, text: $('#remember-editor').value });
    $('#remember-dialog').close();
    notice(settings.memoryEnabled ? '已加入长期记忆，新对话也会参考。' : '已保存记忆；当前未启用，可在“性格与记忆”中开启。');
  } catch (err) { $('#remember-error').textContent = err.message; $('#remember-error').hidden = false; }
  finally { $('#confirm-remember').disabled = false; }
});
modelUI = new window.CuinModelUI({ api, notify: notice, onSettings: updateSettings,
  getState: () => ({ settings, busy, preparing }),
  getDraft: () => ({ text: $('#question').value, attachmentIds: attachments.map(item => item.id) }),
  onPending: value => { reasoningSaving = value; controls(); },
});
controls();
Promise.all([api.getSettings(), api.getHistory(), api.getConversations()]).then(([value, history, saved]) => {
  updateSettings(value);
  conversations = saved;
  conversationTitle();
  renderHistory(history);
}).catch((err) => notice(err.message, true)).finally(() => { preparing = false; controls(); });
pet.ready.catch((err) => notice(err.message, true));
