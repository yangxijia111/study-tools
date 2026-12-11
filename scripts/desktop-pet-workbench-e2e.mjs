import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { root, inside, benchDir, modules, localEnv } from './lib.mjs';
import { waitForBoot } from './wait-for-boot.mjs';
const require = createRequire(path.join(root, modules[0].directory, 'package.json'));
const { _electron } = require('playwright');
const benchRequire = createRequire(path.join(benchDir, 'package.json'));
const results = [];
for (const packaged of [false, true]) {
  const storage = packaged ? inside('release/StudyTools-win-x64') : root;
  const profile = packaged ? '.desktop-mode-validation/run-' + Date.now() : 'artifacts/desktop-mode-validation/run-' + Date.now();
  let application, assistant;
  try {
    application = await _electron.launch({ executablePath: packaged ? path.join(storage, 'StudyTools.exe') : benchRequire('electron'),
      args: [...(packaged ? [] : [root]), '--study-data=' + profile], cwd: root,
      env: localEnv({ QT_QPA_PLATFORM: 'offscreen' }), timeout: 30000 });
    await waitForBoot(application);
    assistant = application.context().pages().find(page => page.url().endsWith('/assistant.html'));
    await assistant.waitForFunction(() => !preparing && settings);
    assert.equal(await assistant.locator('#open-desktop-pet').count(), 1);
    const started = await assistant.evaluate(() => window.studyAssistant.desktopPet('start'));
    assert(started.running && started.available);
    assert.equal((await assistant.evaluate(() => window.studyAssistant.getSettings())).petVisible, false);
    const expected = path.join(storage, profile, 'desktop-pet');
    assert.equal(path.resolve(started.profile), path.resolve(expected));
    await assistant.evaluate(() => window.studyAssistant.desktopPet('talk'));
    const runtime = JSON.parse(fs.readFileSync(path.join(expected, 'runtime.json'), 'utf8'));
    assert(runtime.selfTalkTimerActive);
    await assistant.evaluate(() => window.studyAssistant.desktopPet('stop'));
    assert.equal((await assistant.evaluate(() => window.studyAssistant.getSettings())).petVisible, true);
    assert.equal(fs.existsSync(path.join(expected, 'runtime.json')), false);
    results.push({ packaged, ok: true, startThroughTrustedIpc: true, talkThroughTrustedIpc: true,
      embeddedPetHidden: true, embeddedPetRestored: true, isolatedProfile: expected });
    console.log('PASS ' + (packaged ? '便携版' : '源码') + '工作台 → 原生桌宠 → 碎碎念 → 退出恢复');
  } finally {
    if (assistant) await assistant.evaluate(() => window.studyAssistant.desktopPet('stop')).catch(() => {});
    if (application) await application.close();
    fs.mkdirSync(inside('artifacts/desktop-pet-workbench'), { recursive: true });
    fs.writeFileSync(inside('artifacts/desktop-pet-workbench/results.json'), JSON.stringify(results, null, 2));
  }
}
