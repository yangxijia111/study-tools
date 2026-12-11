import { expect, test } from "@playwright/test";

for (const [name, forward] of [["arcsin", "sin"], ["arccos", "cos"], ["arctan", "tan"]]) {
  test(`${name} 从数学键盘插入、绘图并在刷新后恢复`, async ({ page }, info) => {
    const errors: string[] = [];
    page.on("pageerror", e => errors.push(e.message));
    page.on("console", m => { if (m.type() === "error") errors.push(m.text()); });
    await page.goto("/lab");
    const field = page.locator("math-field").first();
    await expect(field).toBeVisible();
    await field.click();
    await page.getByRole("tab", { name: "函数", exact: true }).click();
    await page.getByRole("button", { name: `插入${name}`, exact: true }).click();
    await page.keyboard.type("x");
    await expect(page.getByText("✓ 公式有效", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "关闭数学键盘" }).click();
    const paths = page.locator("[data-expression-id]");
    await expect(paths).toHaveCount(1);
    const original = await paths.first().getAttribute("d");
    expect(original).toBeTruthy();
    expect(original).not.toMatch(/NaN|Infinity/);
    await expect(page.getByRole("slider", { name: /^参数 / })).toHaveCount(0);
    await expect(page.getByText("输入函数，即刻看到图像", { exact: true })).toHaveCount(0);
    const inserted = await field.evaluate(element => (element as HTMLElement & { value: string }).value);
    expect(inserted).toContain(`\\${name}`);
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("mathviz.snapshot.v1") ?? "null")?.expressions[0]?.lastValidLatex)).toBe(inserted);
    await page.reload();
    await expect(page.getByText("✓ 公式有效", { exact: true })).toBeVisible();
    await expect(paths).toHaveCount(1);
    await expect(paths.first()).toHaveAttribute("d", original!);
    if (name === "arcsin") await page.screenshot({ path: info.outputPath("arcsin.png"), fullPage: true });
    // Also accept the common inverse-function notation entered as LaTeX.
    await field.evaluate((element, value) => {
      (element as HTMLElement & { value: string }).value = value;
      element.dispatchEvent(new Event("input", { bubbles: true }));
    }, `y=\\${forward}^{-1}(x)`);
    const inverse = await field.evaluate(element => (element as HTMLElement & { value: string }).value);
    expect(inverse).toContain(`\\${forward}^{-1}`);
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("mathviz.snapshot.v1") ?? "null")?.expressions[0]?.lastValidLatex)).toBe(inverse);
    await expect(page.getByText("✓ 公式有效", { exact: true })).toBeVisible();
    await expect(paths.first()).toHaveAttribute("d", original!);
    expect(errors).toEqual([]);
  });
}

test("arcsin 的导数在区间内部可用，端点隐藏奇异切线", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.goto("/lab");
  const field = page.locator("math-field").first();
  await expect(field).toBeVisible();
  await field.evaluate(element => {
    (element as HTMLElement & { value: string }).value = String.raw`\arcsin(x)`;
    element.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await expect(page.getByText("✓ 公式有效", { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '导数', exact: true }).click();
  await page.getByLabel("观察点 x0").fill("0");
  await expect(page.getByLabel("切线斜率")).toHaveText("1");
  await expect(page.locator('[data-expression-id="lesson:tangent"]')).toHaveCount(1);
  await page.getByLabel("观察点 x0").fill("1");
  await expect(page.getByLabel("切线斜率")).toHaveText("不可用");
  await expect(page.locator('[data-expression-id="lesson:tangent"]')).toHaveCount(0);
  await expect(page.locator('[data-expression-id="expression-1"]')).toHaveCount(1);
  expect(errors).toEqual([]);
});

test("反三角函数标注区分真实端点与渐近线，适合函数视图恢复正常形状", async ({ page }, info) => {
  const errors: string[] = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("console", m => { if (m.type() === "error") errors.push(m.text()); });
  await page.addInitScript(() => localStorage.setItem("mathviz.snapshot.v1", JSON.stringify({
    version: 1, mode: "graph", parameters: {},
    expressions: [{ id: "expression-1", rawLatex: String.raw`\arcsin(x)`, lastValidLatex: String.raw`\arcsin(x)`, visible: true }],
    viewport: { xMin: 0.99, xMax: 1.01, yMin: -50, yMax: 50 },
  })));
  await page.goto("/lab");
  await expect(page.getByText("✓ 公式有效", { exact: true })).toBeVisible();
  const note = page.getByRole("note", { name: "当前函数的端点与渐近线" });
  await expect(note).toContainText("曲线会到达它们");
  await page.getByRole("button", { name: "适合当前函数视图" }).click();
  await expect(page.getByLabel("当前视口")).toHaveAttribute("data-x-min", "-1.5");
  await expect(page.locator("[data-function-endpoint]")).toHaveCount(2);
  await expect(page.locator("[data-function-asymptote]")).toHaveCount(0);
  const path = page.locator('[data-expression-id="expression-1"]');
  const boardWidth = await page.locator(".graph-board").evaluate(e => e.clientWidth);
  await expect.poll(() => path.evaluate(e => (e as SVGGraphicsElement).getBBox().width)).toBeGreaterThan(boardWidth * 0.6);
  const panel = page.getByRole("region", { name: "二维函数图像", exact: true });
  const panelBox = (await panel.boundingBox())!, viewportBox = (await page.getByLabel("当前视口").boundingBox())!;
  expect(viewportBox.y + viewportBox.height).toBeLessThanOrEqual(panelBox.y + panelBox.height);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await panel.screenshot({ path: info.outputPath("closed-endpoints.png") });
  const field = page.locator("math-field").first();
  const set = async (latex: string): Promise<void> => {
    await field.evaluate((e, value) => { (e as HTMLElement & { value: string }).value = value; e.dispatchEvent(new Event("input", { bubbles: true })); }, latex);
  };
  await set(String.raw`\arctan(x)`);
  await expect(note).toContainText("水平渐近线");
  await page.getByRole("button", { name: "适合当前函数视图" }).click();
  await expect(page.getByLabel("当前视口")).toHaveAttribute("data-x-min", "-8");
  await expect(page.locator("[data-function-endpoint]")).toHaveCount(0);
  await expect(page.locator("[data-function-asymptote]")).toHaveCount(2);
  // At this scale, the mathematical gap remains visible on both sides of the graph.
  await expect.poll(async () => {
    const curve = await path.boundingBox();
    const lower = await page.locator('[data-function-asymptote$=":0"]').boundingBox();
    const upper = await page.locator('[data-function-asymptote$=":1"]').boundingBox();
    return !!curve && !!lower && !!upper && curve.y > upper.y + 3 && curve.y + curve.height < lower.y - 3;
  }).toBe(true);
  await page.getByRole("region", { name: "二维函数图像", exact: true }).screenshot({ path: info.outputPath("horizontal-asymptotes.png") });
  await page.getByRole("button", { name: "隐藏表达式 1" }).click();
  await expect(page.locator("[data-function-asymptote]")).toHaveCount(0);
  await expect(note).toHaveCount(0);
  await page.getByRole("button", { name: "显示表达式 1" }).click();
  await expect(page.locator("[data-function-asymptote]")).toHaveCount(2);
  await set("x^2");
  await expect(note).toHaveCount(0);
  await expect(page.locator("[data-function-asymptote]")).toHaveCount(0);
  expect(errors).toEqual([]);
});
