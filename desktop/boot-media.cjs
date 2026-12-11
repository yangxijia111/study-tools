'use strict';
const fs = require('node:fs');
const { Readable } = require('node:stream');

// A single local media resource; no caller-supplied filesystem paths.
function bootMediaResponse(request, filename) {
  const headers = new Headers({ 'Accept-Ranges': 'bytes', 'Content-Type': 'video/mp4',
    'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' });
  if (!['GET', 'HEAD'].includes(request.method)) return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } });
  let size;
  try { size = fs.statSync(filename).size; } catch { return new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } }); }
  if (!size) return new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } });
  const range = request.headers.get('range');
  let start = 0, end = size - 1;
  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range);
    const invalid = () => new Response(null, { status: 416, headers: {
      'Content-Range': `bytes */${size}`, 'Cache-Control': 'no-store', 'Accept-Ranges': 'bytes',
    } });
    if (!match || (!match[1] && !match[2])) return invalid();
    if (!match[1]) {
      const suffix = Number(match[2]);
      if (!Number.isSafeInteger(suffix) || suffix <= 0) return invalid();
      start = Math.max(0, size - suffix);
    } else {
      start = Number(match[1]);
      const requestedEnd = match[2] ? Number(match[2]) : end;
      if (!Number.isSafeInteger(start) || !Number.isSafeInteger(requestedEnd) || start >= size || requestedEnd < start) return invalid();
      end = Math.min(end, requestedEnd);
    }
    headers.set('Content-Range', `bytes ${start}-${end}/${size}`);
  }
  headers.set('Content-Length', String(end - start + 1));
  const body = request.method === 'HEAD' ? null : Readable.toWeb(fs.createReadStream(filename, { start, end }));
  return new Response(body, { status: range ? 206 : 200, headers });
}
module.exports = { bootMediaResponse };
