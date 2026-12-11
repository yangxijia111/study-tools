export async function clickComputerModule(application, hub, expect, moduleId) {
  const toggle = hub.locator('#computer-menu-toggle');
  if (!await toggle.count()) {
    // 资料库验收也可运行仍使用平铺顶栏的旧便携版。
    await hub.locator(`[data-module="${moduleId}"]`).click();
    return;
  }
  await toggle.click();
  const getOverlay = () => application.context().pages().find(page => page.url() === 'study://hub/index.html?utility-overlay');
  await expect.poll(() => Boolean(getOverlay())).toBe(true);
  await getOverlay().locator(`#computer-menu-items button[data-module="${moduleId}"]`).click();
}
