import { expect, test } from '@playwright/test';
import { arrayValues, clickNext, controlButton, readStepCounter, seekTo, setSpeed } from './utils';

declare global {
  interface Window {
    testedBarDurations: number[];
  }
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    window.testedBarDurations = [];
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (...args) {
      const animation = animate.apply(this, args);
      if (this.hasAttribute('data-array-bar')) window.testedBarDurations.push(Number(animation.effect?.getTiming().duration));
      return animation;
    };
  });
});

test('实际互换时两根柱子移动，直接定位和减少动态时即刻展示', async ({ page }) => {
  await page.goto('/#/sorting/bubble-sort?a=9%2C4%2C7%2C1');
  await expect.poll(() => arrayValues(page)).toEqual(['9', '4', '7', '1']);
  await seekTo(page, 3);
  await clickNext(page);
  await expect.poll(() => arrayValues(page)).toEqual(['4', '9', '7', '1']);
  expect(await page.evaluate(() => window.testedBarDurations)).toEqual([180, 180]);

  await seekTo(page, 3);
  await seekTo(page, 4);
  expect(await page.evaluate(() => window.testedBarDurations)).toHaveLength(2);

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await seekTo(page, 3);
  await clickNext(page);
  await expect.poll(() => arrayValues(page)).toEqual(['4', '9', '7', '1']);
  expect(await page.evaluate(() => window.testedBarDurations)).toHaveLength(2);
});

test('4x 交换过渡短于单步，模块返回时不跨过隐藏期间的步骤', async ({ page }) => {
  await page.clock.install();
  await page.goto('/#/sorting/bubble-sort?a=9%2C4%2C7%2C1');
  await setSpeed(page, '4x');
  await controlButton(page, '播放').click();
  await page.clock.runFor(580);
  expect(await page.evaluate(() => window.testedBarDurations)).toContain(80);

  const slider = page.getByRole('slider', { name: '时间轴' });
  const hiddenAt = await slider.evaluate(element => {
    document.documentElement.dataset.suiteActive = 'false';
    window.dispatchEvent(new Event('study-visibility-change'));
    return Number((element as HTMLInputElement).value);
  });
  await page.clock.runFor(2000);
  await expect(slider).toHaveValue(String(hiddenAt));
  await page.evaluate(() => {
    document.documentElement.dataset.suiteActive = 'true';
    window.dispatchEvent(new Event('study-visibility-change'));
  });
  await page.clock.runFor(1000);
  await expect(slider).toHaveValue(String(hiddenAt));
  await controlButton(page, '播放').click();
  await page.clock.runFor(145);
  const advanced = (await readStepCounter(page)).index - (hiddenAt + 1);
  expect(advanced).toBeGreaterThanOrEqual(1);
  expect(advanced).toBeLessThanOrEqual(2);
});
