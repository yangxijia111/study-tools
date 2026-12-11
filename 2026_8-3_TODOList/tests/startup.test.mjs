import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { once } from 'node:events';
import { fileURLToPath, pathToFileURL } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';
import { APP_URL, inspectService } from '../scripts/start.mjs';

test('Windows entrypoint remains ASCII with CRLF line endings in a Unicode project path', () => {
  const bytes = fs.readFileSync(new URL('../start.bat', import.meta.url));
  assert.ok(bytes.every(byte => byte < 128), 'Chinese output belongs in the Node launcher, not cmd parsing');
  assert.doesNotMatch(bytes.toString(), /(?<!\r)\n/);
  assert.match(bytes.toString(), /node "%~dp0scripts\\start.mjs"/);
});

test('launcher opens the existing local-file data origin', () => {
  const root = fileURLToPath(new URL('..', import.meta.url));
  assert.equal(APP_URL, pathToFileURL(path.join(root, 'index.html')).href);
});

test('startup distinguishes this project service, tests, unrelated occupants and a stopped server', async () => {
  const root = fileURLToPath(new URL('..', import.meta.url));
  let status = 200;
  let payload = { app: 'FlowTask', mode: 'production', root, backupDirectory: path.join(root, 'backup'), backupSafetyVersion: 1 };
  const server = http.createServer((request, response) => {
    assert.equal(request.url, '/api/health');
    response.writeHead(status, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify(payload));
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const endpoint = `http://127.0.0.1:${server.address().port}`;
  try {
    assert.equal(await inspectService(endpoint, root), 'ready');
    payload = { ...payload, backupSafetyVersion: undefined };
    assert.equal(await inspectService(endpoint, root), 'occupied');
    payload = { ...payload, backupSafetyVersion: 1 };
    payload = { ...payload, mode: 'test' };
    assert.equal(await inspectService(endpoint, root), 'occupied');
    payload = { ...payload, mode: 'production', root: path.join(root, 'other-project') };
    assert.equal(await inspectService(endpoint, root), 'occupied');
    status = 404;
    assert.equal(await inspectService(endpoint, root), 'occupied');
  } finally { await new Promise(resolve => server.close(resolve)); }
  assert.equal(await inspectService(endpoint, root), 'stopped');
});
