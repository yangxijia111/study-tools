// Isolated browser verification: node tests/serve.mjs
// Binds only to loopback and serves only public application assets.
import http from 'node:http';
import fs from 'node:fs';
const assets = {
  '/': ['../index.html', 'text/html; charset=utf-8'],
  '/index.html': ['../index.html', 'text/html; charset=utf-8'],
  '/app.js': ['../app.js', 'text/javascript; charset=utf-8'],
  '/src/domain/memberships.js': ['../src/domain/memberships.js', 'text/javascript; charset=utf-8'],
  '/src/domain/membership-import.js': ['../src/domain/membership-import.js', 'text/javascript; charset=utf-8'],
  '/src/ui/memberships.js': ['../src/ui/memberships.js', 'text/javascript; charset=utf-8'],
  '/src/ui/execution.js': ['../src/ui/execution.js', 'text/javascript; charset=utf-8'],
  '/src/ui/note-images.js': ['../src/ui/note-images.js', 'text/javascript; charset=utf-8'],
  '/src/storage/checkpoints.js': ['../src/storage/checkpoints.js', 'text/javascript; charset=utf-8'],
  '/src/storage/primary.js': ['../src/storage/primary.js', 'text/javascript; charset=utf-8'],
  '/style.css': ['../style.css', 'text/css; charset=utf-8']
};
http.createServer((req, res) => {
  const asset = assets[new URL(req.url, 'http://127.0.0.1').pathname];
  if (!asset) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'Content-Type': asset[1], 'Cache-Control': 'no-store' });
  res.end(fs.readFileSync(new URL(asset[0], import.meta.url)));
}).listen(Number(process.env.FLOWTASK_TEST_PORT || 8767), '127.0.0.1', function () {
  console.log(`Browser verification: http://127.0.0.1:${this.address().port}`);
});
