import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { root, benchDir, modules, inside, localEnv, buildsReady } from './lib.mjs';
import { waitForBoot } from './wait-for-boot.mjs';

// 英语智能辅助 · 真实模型最小验证：用源码工作台的当前助手配置（不复制凭证、不读取私人文章或聊天），
// 以构造的短文本完成一次翻译、一次语境释义、一次语言检查。
// 通过英语页面的受控任务 IPC 直接调用（aiRun 无副作用：不写文章、译文、缓存或聊天记录）。
// 结果写入 artifacts/english-ai-real/，供验收报告引用。未配置模型时如实记录原因并退出。
if (!buildsReady()) throw new Error('请先执行 npm run build。');
const require = createRequire(path.join(root, modules[0].directory, 'package.json'));
const { _electron } = require('playwright');
const benchRequire = createRequire(path.join(benchDir, 'package.json'));
const executablePath = benchRequire('electron');
const reportDir = inside('artifacts/english-ai-real');
fs.mkdirSync(reportDir, { recursive: true });
const report = { date: new Date().toISOString(), attempts: [], configured: false, results: {} };
let application;

try {
  // 直接使用真实数据目录启动（助手配置在主进程内解密，凭证不出边界）。
  // 若工作台已在运行会因单实例锁退出，此时如实记录。
  application = await _electron.launch({
    executablePath, args: [root], cwd: root, env: localEnv(), timeout: 45000,
  });
  let exited = false;
  application.process().once('exit', () => { exited = true; });
  const hub = await waitForBoot(application, 60000);
  if (exited) throw new Error('工作台已在运行（单实例锁），请先退出后重试真实模型验证。');
  await hub.waitForSelector('.module-card', { timeout: 30000 });
  const openResult = await hub.evaluate(() => window.studyTools.open('english'));
  assert.equal(openResult.ok, true);
  let english;
  for (let attempt = 0; attempt < 100; attempt++) {
    english = application.context().pages().find((p) => p.url().startsWith('study://english/'));
    if (english) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  await english.waitForSelector('#root .fe-app');

  const status = await english.evaluate(() => window.flashEnglish.aiStatus());
  report.configured = Boolean(status.configured);
  report.status = status;
  if (!status.configured) {
    report.reason = status.reason || status.error || '当前助手连接未配置模型或密钥。';
    console.log(`未配置真实模型连接，跳过真实验证：${report.reason}`);
  } else {
    console.log(`当前连接：${status.providerLabel} ${status.model}`);

    const runTask = (input) => english.evaluate(async (payload) => {
      const started = Date.now();
      const result = await window.flashEnglish.aiRun(payload);
      return { ...result, durationMs: Date.now() - started };
    }, input);

    // 1) 翻译：一句构造短句。
    const translateInput = 'The lighthouse keeper counted the ships until the fog rolled in.';
    const translate = await runTask({ kind: 'translate', taskId: 'realchecktr0001', text: translateInput, targetLang: 'zh-CN', priority: 'normal' });
    report.attempts.push({ kind: 'translate', inputChars: translateInput.length, ok: translate.ok, code: translate.code, durationMs: translate.durationMs });
    report.results.translate = translate.ok
      ? { translation: String(translate.translation).slice(0, 200), model: translate.model, providerLabel: translate.providerLabel }
      : { error: translate.error };
    console.log(`翻译 ${translate.ok ? '成功' : `失败(${translate.code})`}：${translate.ok ? translate.translation.slice(0, 60) : translate.error}`);

    // 2) 语境释义：一个词 + 一句上下文。
    const define = await runTask({ kind: 'define', taskId: 'realcheckdf0001', word: 'invariably', sentence: 'The meeting invariably starts late on Mondays.', priority: 'high' });
    report.attempts.push({ kind: 'define', ok: define.ok, code: define.code, durationMs: define.durationMs });
    report.results.define = define.ok
      ? { senses: define.senses?.slice(0, 2) ?? [], contextMeaning: define.contextMeaning ?? null, notFound: define.notFound ?? false, model: define.model }
      : { error: define.error };
    console.log(`释义 ${define.ok ? '成功' : `失败(${define.code})`}：${define.ok ? JSON.stringify(define.senses?.[0] ?? define.notFound) : define.error}`);

    // 3) 语言检查：一段带拼写与语法问题的构造文本。
    const checkInput = 'She dont like the weather, and the meating was canceld.';
    const check = await runTask({ kind: 'check', taskId: 'realcheckck0001', text: checkInput, priority: 'normal' });
    report.attempts.push({ kind: 'check', inputChars: checkInput.length, ok: check.ok, code: check.code, durationMs: check.durationMs });
    report.results.check = check.ok
      ? { items: (check.items ?? []).slice(0, 5).map((item) => ({ category: item.category, original: item.original, suggestion: item.suggestion })), model: check.model }
      : { error: check.error };
    console.log(`检查 ${check.ok ? '成功' : `失败(${check.code})`}：${check.ok ? `${(check.items ?? []).length} 条建议` : check.error}`);

    // 验证任务无副作用：不追加聊天历史（读取助手页面历史长度）。
    const assistantPage = application.context().pages().find((p) => p.url().endsWith('/assistant.html'));
    if (assistantPage) {
      report.chatHistoryLength = await assistantPage.evaluate(() => window.studyAssistant.getHistory().length);
    }
    // 验证真实响应不是测试桩特征（模拟接口返回以【译】开头）。
    if (translate.ok && String(translate.translation).startsWith('【译】')) {
      throw new Error('疑似命中模拟接口，不能记录为真实模型验证。');
    }
  }
} catch (err) {
  report.error = String(err?.message ?? err);
  console.error(err);
  process.exitCode = 1;
} finally {
  if (application) {
    try { await application.close(); } catch { /* 忽略关闭错误 */ }
  }
  fs.writeFileSync(path.join(reportDir, 'real-model-check.json'), JSON.stringify(report, null, 2));
  console.log(`验证记录已写入 artifacts/english-ai-real/real-model-check.json`);
}
