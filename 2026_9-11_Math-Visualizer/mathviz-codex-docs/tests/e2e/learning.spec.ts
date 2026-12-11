import { expect, test, type Locator, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { LEARNING_CHAPTERS, LEARNING_LESSONS, type LearningLesson } from '../../src/content/calculus-curriculum';
import { DEFAULT_LIMIT } from '../../src/domain/limit';
import { DEFAULT_DERIVATIVE } from '../../src/domain/derivative';

function requireLesson(id: string): LearningLesson {
  const lesson = LEARNING_LESSONS.find(item => item.id === id);
  if (!lesson) throw new Error(`Missing learning fixture: ${id}`);
  return lesson;
}

function titlePattern(title: string): RegExp {
  return new RegExp(title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
}

function trackErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  return errors;
}

async function setLatex(field: Locator, value: string): Promise<void> {
  await field.evaluate((element, latex) => {
    (element as HTMLElement & { value: string }).value = latex;
    element.dispatchEvent(new Event('input', { bubbles: true }));
  }, value);
}

async function fieldValue(field: Locator): Promise<string> {
  return field.evaluate(element => (element as HTMLElement & { value: string }).value);
}

async function audit(page: Page): Promise<void> {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  expect(result.violations).toEqual([]);
}

test('章节学习：极限预设、导数观察、自测与修改后的恢复', async ({ page }, info) => {
  const errors = trackErrors(page);
  const limit = requireLesson('limit-sinc');
  const derivative = requireLesson('derivative-secant');
  const derivativeChapter = LEARNING_CHAPTERS.find(item => item.lessonIds.includes(derivative.id));
  if (!derivativeChapter) throw new Error('Derivative lesson must belong to a chapter');

  await page.goto('/lab');
  await expect(page.locator('math-field').first()).toBeVisible();
  await page.getByRole('button', { name: titlePattern(limit.title) }).click();
  await expect(page.locator('#lesson-guide').getByRole('heading', { name: limit.title, exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /更换知识点/ })).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByRole('navigation', { name: '高数章节' })).not.toBeVisible();
  await expect(page.locator('math-field')).toHaveCount(1);
  await expect(page.getByText('✓ 公式有效', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '极限', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByLabel('极限目标 c')).toHaveValue(String(limit.settings?.limit?.c ?? DEFAULT_LIMIT.c));
  await expect(page.getByLabel('极限目标 c')).toHaveValue('0');
  await expect(page.getByLabel('极限接近程度')).toHaveValue(String(-Math.log10(limit.settings?.limit?.h ?? DEFAULT_LIMIT.h)));
  await expect(page.getByLabel('目标函数值')).toHaveText('不可用');
  await expect(page.locator('[data-lesson-point="L"]')).toHaveCount(1);
  await expect(page.locator('[data-lesson-point="R"]')).toHaveCount(1);
  await page.getByLabel('极限接近程度').fill('4');
  await expect(page.getByLabel('极限接近程度')).toHaveValue('4');
  await expect(page.getByLabel('极限数值候选')).toHaveText('1');
  const originalLimit = await fieldValue(page.locator('math-field').first());
  await audit(page);

  await page.getByRole('button', { name: /更换知识点/ }).click();
  await expect(page.getByRole('button', { name: /收起课程目录/ })).toHaveAttribute('aria-expanded', 'true');
  await page.getByRole('navigation', { name: '高数章节' }).getByRole('button', { name: titlePattern(derivativeChapter.title) }).click();
  await page.getByRole('button', { name: titlePattern(derivative.title) }).click();
  await expect(page.locator('math-field')).toHaveCount(2);
  await expect.poll(() => fieldValue(page.locator('math-field').first())).toBe(originalLimit);
  await expect(page.getByText('✓ 公式有效', { exact: true })).toHaveCount(2);
  await expect(page.getByRole('button', { name: '导数', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: '极限', exact: true })).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByLabel('观察点 x0')).toHaveValue(String(derivative.settings?.derivative?.x0 ?? DEFAULT_DERIVATIVE.x0));

  const guide = page.locator('#lesson-guide');
  await expect(guide.getByRole('heading', { name: derivative.title, exact: true })).toBeVisible();
  await expect(guide.getByTestId('lesson-reference')).toHaveCount(0);
  await expect(guide.getByText(derivative.answer, { exact: true })).toHaveCount(0);
  await expect(guide.getByTestId('submit-answer')).toBeDisabled();
  await guide.getByLabel('本课回答', { exact: true }).fill('割线两点靠近时斜率接近切线斜率。');
  await guide.getByTestId('submit-answer').click();
  await expect(guide.getByTestId('lesson-reference')).toBeVisible();
  await expect(guide.getByText(derivative.answer, { exact: true })).toBeVisible();
  await guide.getByTestId('rating-uncertain').click();
  await expect(guide.getByTestId('rating-uncertain')).toHaveAttribute('aria-pressed', 'true');
  await guide.getByLabel('本课回答', { exact: true }).fill('修改后的解释：极限存在时才能得到切线斜率。');
  await expect(guide.getByTestId('lesson-reference')).toHaveCount(0);
  await guide.getByTestId('submit-answer').click();
  await expect(guide.getByTestId('rating-uncertain')).toHaveAttribute('aria-pressed', 'false');
  await guide.getByTestId('rating-again').click();
  await guide.getByRole('button', { name: /找到本课控制区/ }).click();
  await expect(page.locator('#panel-derivative')).toBeFocused();
  await audit(page);
  await page.screenshot({ path: info.outputPath('learning-derivative.png'), fullPage: true });

  await setLatex(page.locator('math-field').nth(1), 'x^3');
  await expect(page.getByText(/当前公式或实验已改变/)).toBeVisible();
  await expect(page.locator('#lesson-guide')).toHaveCount(0);
  await expect(page.getByText('✓ 公式有效', { exact: true })).toHaveCount(2);
  const editedDerivative = await fieldValue(page.locator('math-field').nth(1));
  await page.getByRole('button', { name: '回到本课演示', exact: true }).click();
  await expect(page.locator('#lesson-guide').getByRole('heading', { name: derivative.title, exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '导数', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('math-field')).toHaveCount(3);
  await expect.poll(() => fieldValue(page.locator('math-field').first())).toBe(originalLimit);
  await expect.poll(() => fieldValue(page.locator('math-field').nth(1))).toBe(editedDerivative);
  await page.getByRole('button', { name: '重置本课实验', exact: true }).click();
  await expect(page.locator('math-field')).toHaveCount(3);
  await page.getByRole('group', { name: '学习方式' }).getByRole('button', { name: '自由探索', exact: true }).click();
  await expect(page.getByRole('button', { name: /今天，想探索什么/ })).toBeVisible();
  await expect(page.locator('math-field')).toHaveCount(3);
  await audit(page);
  expect(errors).toEqual([]);
});

test('七章入口、跨章节搜索、支持范围与三维课程链接', async ({ page }, info) => {
  const errors = trackErrors(page);
  const derivative = requireLesson('derivative-secant');
  const unsupported = LEARNING_CHAPTERS.find(item => item.number === 7);
  const spaceChapter = LEARNING_CHAPTERS.find(item => item.number === 4);
  if (!unsupported?.limitation || !spaceChapter?.space) throw new Error('Missing chapter learning fixtures');

  await page.goto('/lab');
  const chapters = page.getByRole('navigation', { name: '高数章节' });
  await expect(chapters.getByRole('button')).toHaveCount(7);
  for (const chapter of LEARNING_CHAPTERS) {
    await expect(chapters.getByRole('button', { name: titlePattern(chapter.title) })).toBeVisible();
  }
  await audit(page);
  await page.screenshot({ path: info.outputPath('learning-chapters.png'), fullPage: true });

  const search = page.getByRole('searchbox', { name: '搜索高数知识点' });
  await search.fill('不存在的高数演示 xyz-unknown');
  await expect(page.getByText(/暂无匹配的可视化演示/)).toBeVisible();
  await expect(page.locator('.lesson-cards').getByRole('button')).toHaveCount(0);
  await search.fill('切线');
  await expect(page.getByRole('button', { name: titlePattern(derivative.title) })).toBeVisible();
  await expect(page.getByText(/找到 \d+ 个相关演示/)).toBeVisible();
  await expect(chapters.getByRole('button', { name: titlePattern(LEARNING_CHAPTERS[0].title) })).toHaveAttribute('aria-pressed', 'false');

  await chapters.getByRole('button', { name: titlePattern(unsupported.title) }).click();
  await expect(search).toHaveValue('');
  await expect(page.getByText(unsupported.limitation, { exact: false })).toBeVisible();
  await expect(page.locator('.lesson-cards').getByRole('button')).toHaveCount(0);
  await expect(page.locator('#lesson-guide')).toHaveCount(0);
  await expect(page.locator('math-field')).toHaveCount(1);

  await chapters.getByRole('button', { name: titlePattern(spaceChapter.title) }).click();
  const spaceLink = page.getByRole('link', { name: titlePattern(spaceChapter.space.label) });
  await expect(spaceLink).toHaveAttribute('href', `/space?shape=${spaceChapter.space.shape}`);
  await spaceLink.click();
  await expect(page).toHaveURL(new RegExp(`/space\\?shape=${spaceChapter.space.shape}$`));
  await expect(page.getByRole('combobox', { name: '三维曲面' })).toHaveValue(spaceChapter.space.shape);
  await expect(page.getByText('三维视图已就绪', { exact: true })).toBeVisible();
  await expect(page.locator('.space-observation-card')).toBeVisible();
  await page.getByRole('slider', { name: '曲面参数', exact: true }).fill('3');
  await expect(page.getByRole('slider', { name: '曲面参数', exact: true })).toHaveValue('3');
  await audit(page);
  expect(errors).toEqual([]);
  await page.screenshot({ path: info.outputPath('learning-space-entry.png'), fullPage: true });
});
