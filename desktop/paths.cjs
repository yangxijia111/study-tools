'use strict';
const path = require('node:path');
const fs = require('node:fs');

function isInside(root, target) {
  const rel = path.relative(path.resolve(root), path.resolve(target));
  return rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
}

function resolveAsset(root, pathname, { cleanUrls = false } = {}) {
  let decoded;
  try { decoded = decodeURIComponent(pathname); } catch { return null; }
  if (decoded.includes('\0') || decoded.includes('\\') || decoded.split('/').includes('..')) return null;
  let filename = path.resolve(root, `.${decoded === '/' ? '/index.html' : decoded}`);
  if (!isInside(root, filename)) return null;
  // Next static exports emit /lab.html while links retain the clean /lab URL.
  if (cleanUrls && !path.extname(filename)) {
    let isFile = false;
    try { isFile = fs.statSync(filename).isFile(); } catch { /* Try the exported document. */ }
    if (!isFile) filename += '.html';
  }
  try {
    if (!isInside(fs.realpathSync(root), fs.realpathSync(filename))) return null;
    return fs.statSync(filename).isFile() ? filename : null;
  } catch { return null; }
}

function validRoute(route) {
  return route === undefined || (typeof route === 'string' && route.length <= 4096 &&
    route.startsWith('/') && !route.startsWith('//') && !/[\x00-\x1f\\]/.test(route));
}

module.exports = { isInside, resolveAsset, validRoute };
