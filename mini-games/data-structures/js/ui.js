"use strict";

G.UI = (() => {
  const { esc } = G;
  const icons = {
    city: '<path d="M3 21h18M5 21V9l6-3v15m0-11 8-4v15M8 11v1m0 3v1m6-4v1m3-3v1m-3 4v1m3-3v1"/>',
    chip: '<rect x="5" y="5" width="14" height="14" rx="2"/><rect x="9" y="9" width="6" height="6" rx="1"/><path d="M9 2v3m6-3v3M9 19v3m6-3v3M2 9h3m-3 6h3m14-6h3m-3 6h3"/>',
    map: '<path d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3V6Zm6-3v15m6-12v15"/>',
    lab: '<path d="M9 3h6m-5 0v7l-5 8a2 2 0 0 0 1.7 3h10.6a2 2 0 0 0 1.7-3l-5-8V3m-6.3 12h8.6M11 17h.01m3 2h.01"/>',
    calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18m-13 5h2m4 0h2m-8 3h2"/>',
    trophy: '<path d="M8 21h8m-4-4v4M7 4h10v7a5 5 0 0 1-10 0V4Zm0 2H3v2a4 4 0 0 0 4 4m10-6h4v2a4 4 0 0 1-4 4"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M10 3h4l.7 2.5 2 .9 2.3-1.1 2 3.4-1.7 1.8v2.9l1.7 1.8-2 3.4-2.3-1.1-2 .9L14 21h-4l-.7-2.5-2-.9L5 18.7l-2-3.4 1.7-1.8v-2.9L3 8.8l2-3.4 2.3 1.1 2-.9L10 3Z"/>',
    arrow: '<path d="M4 12h15m-6-6 6 6-6 6"/>',
    back: '<path d="M20 12H5m6-6-6 6 6 6"/>',
    chevron: '<path d="m9 5 7 7-7 7"/>',
    bolt: '<path d="m13 2-9 12h7l-1 8 10-12h-7l1-8Z"/>',
    cloud: '<path d="M7 17a4 4 0 1 1 .4-8 5 5 0 0 1 9.5 1.5A3.4 3.4 0 1 1 17 17H7Z"/><path d="m10 13 1.5 1.5 3-3"/>',
    star: '<path d="m12 3 2.7 5.6 6.2.9-4.5 4.4 1.1 6.1-5.5-2.9L6.5 20l1.1-6.1L3.1 9.5l6.2-.9L12 3Z"/>',
    lock: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V6a4 4 0 0 1 8 0v4m-4 5v2"/>',
    check: '<path d="m5 12 4 4L19 6"/>',
    cross: '<path d="m6 6 12 12M18 6 6 18"/>',
    array: '<rect x="2" y="8" width="20" height="9" rx="2"/><path d="M9 8v9m6-9v9M5 5h14"/>',
    linkedlist: '<rect x="2" y="8" width="7" height="8" rx="1"/><rect x="15" y="8" width="7" height="8" rx="1"/><path d="M9 12h6m-3-2 2 2-2 2"/>',
    stack: '<path d="m12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5M3 16l9 5 9-5"/>',
    queue: '<path d="M4 8a8 8 0 0 1 14-2l2 2m0-5v5h-5m5 8a8 8 0 0 1-14 2l-2-2m0 5v-5h5"/><circle cx="12" cy="12" r="2"/>',
    tree: '<rect x="9" y="3" width="6" height="5" rx="1"/><rect x="2" y="16" width="6" height="5" rx="1"/><rect x="16" y="16" width="6" height="5" rx="1"/><path d="M12 8v4m-7 4v-4h14v4"/>',
    graph: '<circle cx="12" cy="4" r="2.5"/><circle cx="4" cy="15" r="2.5"/><circle cx="20" cy="15" r="2.5"/><circle cx="12" cy="20" r="2"/><path d="m10.5 6-5 7m8-7 5 7M6 16l4.3 3M18 16l-4.3 3m-7.3-4h11.2"/>',
    layers: '<path d="m12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5M3 16l9 5 9-5"/>',
    light: '<path d="M9 18h6m-5 3h4m-5-6c0-2-3-3-3-6a6 6 0 1 1 12 0c0 3-3 4-3 6H9Z"/>',
    redo: '<path d="M3 12a9 9 0 1 1 3 6.7M3 5v7h7"/>',
    undo: '<path d="m8 5-5 5 5 5m-5-5h10a6 6 0 0 1 0 12"/>',
    play: '<path d="m8 4 12 8-12 8V4Z"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    keyboard: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M6 9h.01M10 9h.01M14 9h.01M18 9h.01M6 12h.01M10 12h.01M14 12h.01M18 12h.01M7 15h10"/>',
    volume: '<path d="M11 4 5 9H2v6h3l6 5V4Zm5 5a4 4 0 0 1 0 6m3-9a8 8 0 0 1 0 12"/>',
    muted: '<path d="M11 4 5 9H2v6h3l6 5V4Zm5 5 6 6m0-6-6 6"/>',
    terminal: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="m6 9 3 3-3 3m6 0h6"/>',
    target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
    flag: '<path d="M5 22V3m0 1c5-4 9 4 15 0v11c-6 4-10-4-15 0"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-8h.01"/>',
    book: '<path d="M12 6C9 3 5 3 2 4v15c3-1 7-1 10 2m0-15c3-3 7-3 10-2v15c-3-1-7-1-10 2V6Z"/>',
    shuffle: '<path d="M3 5h3c5 0 7 14 12 14h3m-4-4 4 4-4 4M3 19h3c1.5 0 3-2 4-4m4-7c1-2 2-3 4-3h3m-4-4 4 4-4 4"/>',
    hash: '<path d="m9 3-3 18M18 3l-3 18M3 9h18M2 15h18"/>',
    heap: '<rect x="9" y="2" width="6" height="5" rx="1"/><rect x="2" y="15" width="6" height="6" rx="1"/><rect x="16" y="15" width="6" height="6" rx="1"/><path d="m12 7-7 8m7-8 7 8m-8-4h2"/>',
    briefcase: '<rect x="3" y="7" width="18" height="14" rx="2"/><path d="M8 7V4h8v3M3 12c6 4 12 4 18 0m-9 0v4"/>',
    expand: '<path d="M9 3H3v6m12-6h6v6M3 15v6h6m12-6v6h-6"/>'
  };

  function icon(name, className = "") {
    if (!Object.hasOwn(icons, name)) return "";
    return `<svg class="icon ${esc(className)}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${icons[name]}</svg>`;
  }

  function action(id, content, options = {}) {
    const { label, kind = "", hotkey, disabled, pressed, drag, drop, className = "", style } = options;
    const tone = ["primary", "plain", "danger"].includes(kind) ? ` btn-${kind}` : "";
    const key = typeof hotkey === "string" && /^[1-9]$/.test(hotkey) ? hotkey : "";
    return `<button type="button" data-action="${esc(id)}" class="btn${tone}${className ? ` ${esc(className)}` : ""}"${label ? ` aria-label="${esc(label)}"` : ""}${disabled ? " disabled" : ""}${typeof pressed === "boolean" ? ` aria-pressed="${pressed}"` : ""}${key ? ` data-key="${key}" aria-keyshortcuts="${key}"` : ""}${drag ? ' draggable="true" data-drag="true"' : ""}${drop ? ' data-drop="true"' : ""}${style ? ` style="${esc(style)}"` : ""}>${content}${key ? `<kbd aria-hidden="true">${key}</kbd>` : ""}</button>`;
  }

  function stars(count) {
    return `<span class="stars" aria-label="${count} 星" role="img">${[1, 2, 3].map((i) => icon("star", i <= count ? "star-earned" : "")).join("")}</span>`;
  }

  function time(ms) {
    const seconds = Math.floor(ms / 1000);
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  }

  function preventRepeatedActivation(event) {
    if (!event.repeat || !["Enter", " "].includes(event.key) || !event.target.closest("button")) return false;
    event.preventDefault();
    return true;
  }

  return { icon, action, stars, time, preventRepeatedActivation };
})();
