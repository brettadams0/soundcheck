// No test reporter, traces, HARs or screenshots for personal archives.
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from '@playwright/test';
import { preview } from 'vite';

const files = existsSync('local-data')
  ? readdirSync('local-data', { withFileTypes: true })
    .filter(file => file.isFile() && /\.(zip|json)$/i.test(file.name))
    .map(file => join('local-data', file.name))
  : [];
if (!files.length) {
  console.log('Skipped. No local Spotify export.');
  process.exit(0);
}

const server = await preview({ base: '/soundcheck/', preview: { port: 4292, host: '127.0.0.1' } });
let browser;
let stage = 'startup';
let pageErrors = 0;
async function check(name, task) {
  stage = name;
  const start = performance.now();
  const result = await task();
  const elapsed = Math.round(performance.now() - start);
  console.log(name, result ?? 'ok', elapsed + 'ms', elapsed > 3000 ? '(slow)' : '');
}
try {
  browser = await chromium.launch();
  const page = await browser.newPage();
  const origin = 'http://127.0.0.1:4292';
  page.on('pageerror', () => { pageErrors++; });
  await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  const id = name => page.getByTestId(name);
  const previewAction = async button => {
    if (!await button.isVisible() || !await button.isEnabled()) return 'no eligible items';
    await button.click();
    const modal = id('dry-run-modal');
    await modal.waitFor({ timeout: 10000 });
    if (!await modal.locator('.diff-item').count() || !await id('dry-run-confirm').isEnabled()) throw Error();
    await id('dry-run-cancel').click();
    await modal.waitFor({ state: 'hidden' });
    return 'previewed';
  };
  const go = async name => {
    await page.goto(origin + '/soundcheck/#/' + name);
    await id('guided-hint').or(id('share-empty')).waitFor();
  };
  await check('import', async () => {
    await page.goto(origin + '/soundcheck/');
    await id('export-file-input').setInputFiles(files);
    await id('data-mode-pill').waitFor({ timeout: 180000 });
    if (!(await id('data-mode-pill').innerText()).includes('Local export')) throw Error();
  });
  for (const wizard of ['clean-stale', 'deduplicate', 'sweep-podcasts', 'pack-commute', 'smart-playlist', 'share-card']) {
    await check(wizard, async () => {
      await id('wizard-launch-' + wizard).click();
      if (wizard === 'share-card') {
        await id('wizard-finish-btn').click();
        await id('share-preview-svg').or(id('share-empty')).waitFor();
        if (await id('share-empty').isVisible()) return 'no plays to share';
        return;
      }
      if (await id('wizard-next-btn').isDisabled()) {
        await page.keyboard.press('Escape');
        return 'blocked or no matches, check source coverage';
      }
      await id('wizard-next-btn').click();
      if (await id('wizard-next-btn').isDisabled()) {
        await page.keyboard.press('Escape');
        return 'no eligible items';
      }
      await id('wizard-next-btn').click();
      if (await id('wizard-finish-btn').isDisabled()) {
        await page.keyboard.press('Escape');
        return 'no eligible items, review archive coverage';
      }
      return previewAction(id('wizard-finish-btn'));
    });
  }
  for (const name of ['analytics', 'workbench', 'podcasts', 'share', 'data', '']) {
    await check(name || 'home', async () => {
      await go(name);
      if (name === 'analytics' && await id('rankings-empty-state').isVisible()) return 'empty music rankings';
      if (name === 'share') {
        if (await id('share-empty').isVisible()) return 'no plays to share';
        await id('share-preview-svg').locator('svg').first().waitFor();
        for (const format of ['svg', 'png']) {
          const [download] = await Promise.all([page.waitForEvent('download'), id('export-' + format + '-btn').click()]);
          if (await download.failure()) throw Error();
          await download.delete();
        }
      }
    });
    const tabs = name === 'workbench' ? ['curator', 'cleanup', 'recommend', 'smart', 'ops', 'bridge']
      : name === 'podcasts' ? ['sweeper', 'backlog', 'commute', 'shows', 'recommend'] : [];
    for (const tab of tabs) {
      await check(name + '/' + tab, async () => {
        const button = id((name === 'workbench' ? 'wb' : 'pod') + '-tab-' + tab);
        await button.click();
        if (await button.getAttribute('aria-selected') !== 'true') throw Error();
        if (name === 'workbench' && !(await page.locator('#workbench-panel').innerText()).trim()) return 'empty panel';
      });
      if (tab === 'smart' && await id('save-rules-btn').isDisabled()) {
        await page.getByRole('button', { name: 'Low-skip favorites' }).click();
      }
      const actions = {
        curator: ['clone-playlist-btn', 'true-shuffle-btn'],
        cleanup: ['dedupe-remove-btn'], smart: ['save-rules-btn'],
        sweeper: ['sweep-finished-btn'], commute: ['save-commute-btn'],
      };
      for (const action of actions[tab] ?? []) await check(action, () => previewAction(id(action)));
      if (tab === 'curator' && await page.locator('#wb-sort').isVisible()) {
        await page.locator('#wb-sort').selectOption('title');
        await check('sort', () => previewAction(id('save-order-btn')));
      }
      if (tab === 'ops') {
        await id('ux-power-btn').click();
        await check('merge', () => previewAction(id('merge-playlists-btn')));
        await check('split', () => previewAction(id('split-bucket-btn').first()));
        await id('ux-guided-btn').click();
      }
      if (tab === 'bridge') await check('bridge', () => previewAction(page.getByRole('button', { name: 'Save Sonic Bridge Playlist' })));
    }
  }
  if (pageErrors) throw Error();
} catch {
  console.error('Failed during', stage, 'with', pageErrors, 'page errors. Details suppressed for privacy.');
  process.exitCode = 1;
} finally {
  await browser?.close();
  server.httpServer.close();
}
