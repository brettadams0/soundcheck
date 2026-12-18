import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

test('first launch and deep links require personal data, then restore only the imported archive', async ({ page }, info) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('#/');
  const welcome = page.getByTestId('welcome');
  await expect(welcome).toBeVisible();
  await expect(page.getByTestId('home-signin-spotify-btn')).toBeVisible();
  const width = page.viewportSize()!.width;
  for (const theme of ['paper', 'tape']) {
    if (theme === 'tape') await page.getByTestId('theme-toggle-btn').click();
    await page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all(document.getAnimations().filter(a => a.effect?.getTiming().iterations === 1).map(a => a.finished.catch(() => {})));
    });
    await page.screenshot({ path: info.outputPath(`${width}-${theme}-welcome.jpg`), quality: 90 });
    const results = await new AxeBuilder({ page }).withRules(['color-contrast', 'label', 'button-name']).analyze();
    expect(results.violations.map(v => v.nodes.map(n => n.target))).toEqual([]);
  }
  for (const route of ['workbench', 'share', 'podcasts', 'analytics']) {
    await page.goto('#/' + route);
    await expect(welcome).toBeVisible();
    await expect(page.locator('body')).not.toContainText(/sample|demo tape|99% Invisible/i);
    await expect(page.locator('.kpi-tile')).toHaveCount(0);
  }
  const input = page.getByTestId('export-file-input');
  await input.setInputFiles({ name: 'empty.json', mimeType: 'application/json', buffer: Buffer.from('[]') });
  await expect(page.getByRole('alert')).toContainText('No recognized');
  await input.setInputFiles({
    name: 'Streaming_History_Audio_2026.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify([{
      ts: '2026-01-05T18:32:50Z', ms_played: 67000,
      master_metadata_track_name: 'My personal track', master_metadata_album_artist_name: 'Local artist',
      spotify_track_uri: 'spotify:track:1234567890123456789012',
    }])),
  });
  await expect(page.getByTestId('data-mode-pill')).toContainText('Local export');
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Listening Analytics' })).toBeVisible();
  await expect(page.locator('a[href="https://open.spotify.com/track/1234567890123456789012"]').first()).toBeVisible();
  await expect(page.getByText('My personal track').first()).toBeVisible();
  await expect(page.locator('body')).not.toContainText(/sample|demo tape|99% Invisible/i);
  expect(errors).toEqual([]);
});

test('declined Spotify login stays on the connection screen', async ({ page }) => {
  await page.goto('?error=access_denied#/');
  await expect(page.getByRole('alert')).toContainText('cancelled');
  await expect(page.getByTestId('welcome')).toBeVisible();
  await expect(page.locator('.kpi-tile')).toHaveCount(0);
});

test('previews every duplicate in a large import, persists the edit and restores the original', async ({ page }) => {
  await page.goto('#/');
  const items = Array.from({ length: 87 }, () => ({
    track: { trackUri: 'spotify:track:1234567890123456789012', trackName: 'Repeat', artistName: 'Test' },
  }));
  await page.getByTestId('export-file-input').setInputFiles({
    name: 'Playlist1.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ playlists: [{ name: 'Large mix', items }] })),
  });
  const launch = page.getByTestId('wizard-launch-deduplicate');
  await launch.click();
  const wizard = page.getByTestId('guided-wizard-modal');
  await expect(wizard).toContainText('86 duplicate entries');
  await page.getByTestId('wizard-next-btn').focus();
  await page.keyboard.press('Tab');
  await expect(wizard.getByLabel('Close wizard')).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(page.getByTestId('wizard-next-btn')).toBeFocused();
  await page.getByTestId('wizard-next-btn').click();
  await page.getByTestId('wizard-next-btn').click();
  await page.getByTestId('wizard-finish-btn').click();
  const preview = page.getByTestId('dry-run-modal');
  await preview.getByRole('button', { name: 'Next' }).click();
  await preview.getByRole('button', { name: 'Next' }).click();
  await expect(preview).toContainText('Position #87');
  await page.getByTestId('dry-run-confirm').click();
  await expect(preview).toBeHidden();
  await launch.click();
  await expect(wizard).toContainText('0 duplicate entries');
  await page.reload();
  await launch.click();
  await expect(wizard).toContainText('0 duplicate entries');
  await page.keyboard.press('Escape');
  await page.getByTestId('history-btn').click();
  await page.getByRole('button', { name: /Undo & Restore/ }).click();
  await expect(page.getByText('Restored', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await launch.click();
  await expect(wizard).toContainText('86 duplicate entries');
});

test('history alone supports playlist creation without inventing likes', async ({ page }) => {
  await page.goto('#/');
  const plays = Array.from({ length: 5 }, (_, i) => ({
    ts: `2026-04-0${i + 1}T09:30:00Z`, ms_played: 180000, skipped: false,
    master_metadata_track_name: 'History only', master_metadata_album_artist_name: 'Test artist',
    spotify_track_uri: 'spotify:track:1234567890123456789012',
  }));
  await page.getByTestId('export-file-input').setInputFiles({
    name: 'Streaming_History_Audio.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(plays)),
  });
  await page.getByTestId('wizard-launch-clean-stale').click();
  await expect(page.getByTestId('guided-wizard-modal')).toContainText('No liked songs');
  await page.keyboard.press('Escape');
  for (const action of ['pack-commute', 'smart-playlist']) {
    await page.getByTestId('wizard-launch-' + action).click();
    await page.getByTestId('wizard-next-btn').click();
    await page.getByTestId('wizard-next-btn').click();
    await page.getByTestId('wizard-finish-btn').click();
    await expect(page.getByTestId('dry-run-modal')).toContainText('History only');
    await page.getByTestId('dry-run-cancel').click();
  }
});

test('practice edits use only selected rows, undo locally and disappear on exit', async ({ page }, info) => {
  const writes: string[] = [];
  page.on('request', req => {
    if (req.url().includes('api.spotify.com')) writes.push(req.method());
  });
  await page.goto('#/');
  await page.getByTestId('try-library').click();
  await expect(page.getByTestId('data-mode-pill')).toHaveText('Practice');
  const wizard = page.getByTestId('guided-wizard-modal');
  for (const tool of ['clean-stale', 'deduplicate', 'sweep-podcasts', 'pack-commute', 'smart-playlist']) {
    await page.getByTestId('wizard-launch-' + tool).click();
    await page.getByTestId('wizard-next-btn').click();
    if (tool === 'clean-stale' || tool === 'deduplicate') {
      await wizard.getByText('Clear selection').click();
      await expect(page.getByTestId('wizard-next-btn')).toBeDisabled();
      await wizard.getByRole('checkbox').first().check();
      if (tool === 'deduplicate') {
        await page.screenshot({ path: info.outputPath('review.jpg'), animations: 'disabled' });
        const audit = await new AxeBuilder({ page }).include('.modal-panel').withRules(['label', 'button-name', 'color-contrast']).analyze();
        expect(audit.violations.map(v => v.nodes.map(n => n.target))).toEqual([]);
      }
    }
    await page.getByTestId('wizard-next-btn').click();
    await page.getByTestId('wizard-finish-btn').click();
    const preview = page.getByTestId('dry-run-modal');
    await expect(preview).toContainText('Practice only');
    if (tool === 'clean-stale' || tool === 'deduplicate') await expect(preview.locator('.diff-item')).toHaveCount(1);
    await page.getByTestId('dry-run-confirm').click();
    await expect(preview).toBeHidden();
    await page.getByTestId('history-btn').click();
    await page.getByRole('button', { name: /Undo & Restore/ }).click();
    await expect(page.getByText('Restored', { exact: true }).first()).toBeVisible();
    await page.keyboard.press('Escape');
  }
  await page.getByTestId('data-mode-pill').click();
  await page.getByText('Exit practice', { exact: true }).click();
  await expect(page.getByTestId('welcome')).toBeVisible();
  await page.getByTestId('try-library').click();
  await expect(page.getByTestId('history-btn')).toHaveText('0');
  expect(writes).toEqual([]);
});

test('practice Workbench previews rules, merge, split and bridge on both layouts', async ({ page }) => {
  await page.goto('#/');
  await page.getByTestId('try-library').click();
  await page.getByTestId('data-mode-pill').waitFor();
  await page.goto('#/workbench');
  const id = (name: string) => page.getByTestId(name);
  const preview = async (button: ReturnType<typeof id>) => {
    await button.click();
    await expect(id('dry-run-confirm')).toBeEnabled();
    await id('dry-run-cancel').click();
  };
  await id('wb-tab-smart').click();
  await page.getByRole('button', { name: 'Low-skip favorites' }).click();
  await preview(id('save-rules-btn'));
  await page.getByLabel('Rule 1 field').selectOption('title');
  await expect(page.getByLabel('Rule 1 comparison')).toHaveValue('contains');
  await expect(id('save-rules-btn')).toBeDisabled();
  await id('ux-power-btn').click();
  await id('wb-tab-ops').click();
  await preview(id('merge-playlists-btn'));
  await preview(id('split-bucket-btn').first());
  await id('wb-tab-bridge').click();
  await preview(page.getByRole('button', { name: 'Save Sonic Bridge Playlist' }));
});
