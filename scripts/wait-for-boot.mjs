// Let the real startup video finish before testing the workbench or assistant.
export async function waitForBoot(application, timeout = 30000) {
  const deadline = Date.now() + timeout;
  let hub;
  while (Date.now() < deadline) {
    hub = application.context().pages().find((page) =>
      !page.isClosed() && page.url() === 'study://hub/index.html');
    if (hub) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  if (!hub) throw new Error(`等待开屏结束失败：${timeout / 1000} 秒内未找到工作台页面。`);
  // Poll from Node: waitForFunction treats an async predicate's Promise as truthy.
  while (Date.now() < deadline) {
    const state = await hub.evaluate(() => window.studyTools?.getState?.() ?? null);
    if (state?.bootActive === false) return hub;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`等待开屏结束失败：${timeout / 1000} 秒内开屏仍未完成。`);
}
