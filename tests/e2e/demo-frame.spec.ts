import { expect, test } from '@playwright/test';

test('keeps portfolio navigation accessible from 320 to 1440 pixels', async ({ page }) => {
  await page.goto('./');
  await expect(page.getByTestId('welcome')).toBeVisible();
  const bar = page.getByRole('navigation', { name: 'Brett Adams' });
  const back = bar.getByRole('link', { name: 'Brett Adams' });
  const source = bar.getByRole('link', { name: 'Source' });
  const resume = bar.getByRole('link', { name: 'Résumé' });
  const menu = bar.getByText('Links', { exact: true });

  for (const width of [320, 390, 1024, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(back).toBeVisible();
    await expect(back).toHaveAttribute('href', 'https://brettadams.ca/#projects');
    expect((await bar.boundingBox())?.height).toBe(44);
    if (width < 640) {
      await expect(source).toBeHidden();
      expect((await menu.boundingBox())?.height).toBeGreaterThanOrEqual(44);
      await menu.click();
    } else {
      await expect(menu).toBeHidden();
    }
    await expect(source).toHaveAttribute('href', 'https://github.com/brettadams0/soundcheck');
    await expect(resume).toHaveAttribute('href', 'https://brettadams.ca/assets/resume/Resume_BrettAdams.pdf');
    for (const target of [back, source, resume]) {
      await expect(target).toBeVisible();
      const bounds = (await target.boundingBox())!;
      expect(bounds.height).toBeGreaterThanOrEqual(44);
      expect(bounds.x).toBeGreaterThanOrEqual(0);
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    if (width < 640) {
      await source.click({ trial: true });
      await source.focus();
      await page.keyboard.press('Escape');
      await expect(menu).toBeFocused();
      await expect(source).toBeHidden();
    }
  }

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByTestId('try-library').click();
  const modePill = page.getByTestId('data-mode-pill');
  await expect(modePill).toBeVisible();
  for (const { width, headerTop } of [{ width: 390, headerTop: -54 }, { width: 1024, headerTop: 0 }]) {
    await page.setViewportSize({ width, height: 844 });
    await page.evaluate(() => window.scrollTo({ top: 300, behavior: 'instant' }));
    await expect.poll(async () => (await page.locator('.top-header').boundingBox())?.y).toBe(headerTop);
    const controls = (await modePill.boundingBox())!;
    expect(controls.y).toBeGreaterThanOrEqual(0);
    const barBounds = (await bar.boundingBox())!;
    expect(barBounds.y + barBounds.height).toBeLessThanOrEqual(0);
  }
});

for (const [colorScheme, theme] of [['light', 'paper'], ['dark', 'tape']] as const) {
  test(`starts in ${theme} for a ${colorScheme} device and preserves an explicit choice`, async ({ page }, info) => {
    await page.emulateMedia({ colorScheme });
    if (page.viewportSize()?.width === 390) await page.setViewportSize({ width: 390, height: 844 });
    const entryScripts = /\/(?:assets\/[^/]+\.js|src\/main\.tsx)(?:\?.*)?$/;
    await page.route(entryScripts, route => route.abort());
    await page.goto('./');
    const html = page.locator('html');
    await expect(html).toHaveAttribute('data-theme', theme);
    await expect(html).toHaveCSS('background-color', theme === 'tape' ? 'rgb(20, 20, 19)' : 'rgb(250, 248, 244)');
    await expect(page.locator('#root')).toBeEmpty();
    await page.unroute(entryScripts);
    await page.reload();
    await expect(page.getByTestId('welcome')).toBeVisible();
    await expect(html).toHaveAttribute('data-theme', theme);
    expect(await page.evaluate(() => localStorage.getItem('soundcheck_theme'))).toBeNull();
    await page.screenshot({ path: info.outputPath(`welcome-${colorScheme}.png`), animations: 'disabled' });

    const chosen = theme === 'paper' ? 'tape' : 'paper';
    await page.getByTestId('theme-toggle-btn').click();
    await expect(html).toHaveAttribute('data-theme', chosen);
    await page.route(entryScripts, route => route.abort());
    await page.reload();
    await expect(page.locator('#root')).toBeEmpty();
    await expect(html).toHaveAttribute('data-theme', chosen);
    await page.unroute(entryScripts);
    await page.reload();
    await expect(page.getByTestId('welcome')).toBeVisible();
    await expect(html).toHaveAttribute('data-theme', chosen);
  });
}
