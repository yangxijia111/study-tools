import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { root, modules, benchDir, inside, localEnv } from './lib.mjs';
import { waitForBoot } from './wait-for-boot.mjs';

const require = createRequire(path.join(root, modules[0].directory, 'package.json'));
const { _electron } = require('playwright');
const { expect } = require('@playwright/test');
const benchRequire = createRequire(path.join(benchDir, 'package.json'));
const label = process.argv.find((arg) => arg.startsWith('--label='))?.slice(8) ?? 'after';
if (!/^[a-z0-9-]+$/.test(label)) throw new Error('Invalid capture label');
const dir = inside('artifacts/optimization', label);
fs.mkdirSync(dir, { recursive: true });
const app = await _electron.launch({
  executablePath: benchRequire('electron'), args: [root, `--study-data=artifacts/optimization/capture-${label}`],
  cwd: root, env: localEnv(), timeout: 30000,
});
app.process().stderr?.on('data', (chunk) => fs.appendFileSync(path.join(dir, 'electron.log'), chunk));
app.context().on('page', (page) => page.on('pageerror', (error) => console.error(page.url(), error.message)));
try {
  const hub = await waitForBoot(app);
  await hub.waitForSelector('.module-card', { state: 'attached' });
  const captures = [
    ['algorithms', '/', 'algorithms-home'],
    ['algorithms', '/sorting/bubble-sort', 'algorithms-player'],
    ['c-visualizer', '/', 'c-visualizer'],
    ['codebench', '/problems', 'codebench-problems'],
    ['structures', '/', 'structures-home'],
    ['structures', '/lab', 'structures-lab'],
    ['structures', '/coding', 'structures-coding'],
  ];
  for (const [id, route, name] of captures) {
    await hub.evaluate(({ id, route }) => window.studyTools.open(id, route), { id, route });
    const item = modules.find((m) => m.id === id);
    await expect.poll(() => app.context().pages().some((p) => id === 'codebench' ? p.url().includes(item.directory) : p.url().startsWith(`study://${id}/`))).toBe(true);
    const page = app.context().pages().find((p) => id === 'codebench' ? p.url().includes(item.directory) : p.url().startsWith(`study://${id}/`));
    await page.waitForSelector('#root > *');
    await page.waitForTimeout(650);
    if (id === 'c-visualizer') {
      await page.getByRole('button', { name: '🐞 调试', exact: true }).click();
      await expect(page.locator('.step-indicator')).toHaveText(/第 1 \/ \d+ 步/);
    }
    if (name === 'structures-coding') {
      await page.locator('.coding-item').first().click();
    }
    await page.screenshot({ path: path.join(dir, `${name}.png`) });
    const layout = await page.evaluate(() => ({ width: innerWidth, height: innerHeight, scrollWidth: document.documentElement.scrollWidth, text: document.body.innerText.slice(0, 1400) }));
    fs.writeFileSync(path.join(dir, `${name}.json`), JSON.stringify(layout, null, 2));
    console.log(`Captured ${name} (${layout.width} x ${layout.height})`);
  }
} catch (error) {
  for (const [i, page] of app.context().pages().entries()) {
    console.error(page.url(), (await page.locator('body').innerText().catch(() => '')).slice(0, 1000));
    await page.screenshot({ path: path.join(dir, `failure-${i}.png`) }).catch(() => {});
  }
  throw error;
} finally { await app.close(); }
