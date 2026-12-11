'use strict';
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { validRoute } = require('./paths.cjs');

function moduleUrl(root, item, route) {
  if (!validRoute(route)) throw new Error('页面路径无效。');
  if (item.routing === 'view' && route !== undefined && !item.routes.includes(route)) {
    throw new Error('该工具不支持此页面。');
  }
  if (item.routing === 'document') {
    const url = new URL(route ?? item.defaultRoute, `study://${item.id}`);
    if (url.protocol !== 'study:' || url.host !== item.id || !item.routes.includes(url.pathname)) {
      throw new Error('该模块不支持此页面。');
    }
    return url.href;
  }
  const entry = item.id === 'codebench'
    ? pathToFileURL(path.join(root, item.directory, item.entry)).href
    : `study://${item.id}/index.html`;
  return entry + (route ? `#${route}` : '');
}

function allowedNavigation(entry, destination, routes = []) {
  try {
    const base = new URL(entry);
    const url = new URL(destination);
    return url.protocol === base.protocol && url.host === base.host &&
      !url.username && !url.password &&
      (url.pathname === base.pathname || routes.includes(url.pathname));
  } catch { return false; }
}

module.exports = { moduleUrl, allowedNavigation };
