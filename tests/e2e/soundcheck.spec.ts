import AxeBuilder from '@axe-core/playwright';
import { buildDemoDataset } from '../../src/data/demoSeed';
import { test, expect } from '@playwright/test';
import { zipSync, strToU8 } from 'fflate';

test.describe('Soundcheck Opaque-Box E2E Suite', () => {
  // Seed a saved export only in isolated browser tests. The optional practice library is tested separately.
  test.beforeEach(async ({ page }, info) => {
    if (/imports real|PKCE OAuth|tracks podcast plays|surfaces live/.test(info.title)) return;
    await page.goto('index.html');
    await expect(page.getByTestId('welcome')).toBeVisible();
    const { streams, library, inferences, defaultPinned } = buildDemoDataset();
    await page.evaluate(async ({ streams, library, inferences, defaultPinned }) => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open('soundcheckDB');
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const tx = db.transaction('kv', 'readwrite');
      const store = tx.objectStore('kv');
      store.put(defaultPinned, 'pinned_playlists');
      const musicEvents = streams.filter(e => e.contentType === 'music').length;
      store.put({ streams, library, inferences, importSummary: {
        importedAt: new Date().toISOString(), totalEventsKept: streams.length, piiFieldsStripped: {},
        savedItemsVerified: true,
        musicEvents, podcastEvents: streams.length - musicEvents, duplicatesRemoved: 0,
        dateMin: streams.at(-1)!.ts, dateMax: streams[0]!.ts, sourceFiles: [],
      } }, 'export_vault');
      await new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      db.close();
    }, { streams, library, inferences, defaultPinned });
  });

  test('boots cleanly with zero errors, supports dual themes, Two-Speed UX, brettadams.ca navigation, and reduced motion', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });

    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('#/');

    await expect(page.getByRole('heading', { level: 1 })).toContainText('Soundcheck');
    await expect(page.getByTestId('data-mode-pill')).toContainText('Local export');
    await expect(page.getByRole('link', { name: 'Brett Adams' })).toHaveAttribute('href', 'https://brettadams.ca/#projects');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'paper');

    // Toggle to Studio Tape dark theme and Power Mode, verify persistence across reload
    await page.getByTestId('theme-toggle-btn').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'tape');

    await page.getByTestId('ux-power-btn').click();
    await expect(page.getByTestId('ux-power-btn')).toHaveAttribute('aria-pressed', 'true');

    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'tape');
    await expect(page.getByTestId('ux-power-btn')).toHaveAttribute('aria-pressed', 'true');

    // Check zero broken images and no horizontal overflow
    const brokenImgs = await page.evaluate(() =>
      Array.from(document.querySelectorAll('img')).filter((img) => !img.complete || img.naturalWidth === 0).length,
    );
    expect(brokenImgs).toBe(0);

    const overflowPx = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflowPx).toBeLessThanOrEqual(2);
    expect(errors).toEqual([]);
  });

  test('executes Guided Quick Action -> Dry-Run Diff -> Apply -> 1-Click Undo Restore', async ({ page }) => {
    await page.goto('#/');

    // Launch Deduplicate wizard
    await page.getByTestId('wizard-launch-deduplicate').click();
    await expect(page.getByTestId('guided-wizard-modal')).toBeVisible();

    await page.getByTestId('wizard-next-btn').click();
    await page.getByTestId('wizard-next-btn').click();
    await page.getByTestId('wizard-finish-btn').click();

    // Dry-Run modal appears before any mutation
    await expect(page.getByTestId('dry-run-modal')).toBeVisible();
    await page.getByTestId('dry-run-confirm').click();
    await expect(page.getByTestId('dry-run-modal')).toBeHidden();

    // Verify Action History recorded snapshot and supports 1-click Undo
    await page.getByTestId('history-btn').click();
    await expect(page.getByTestId('action-history-drawer')).toBeVisible();
    const undoBtn = page.getByRole('button', { name: /Undo & Restore/i }).first();
    await expect(undoBtn).toBeVisible();
    await undoBtn.click();
    await expect(page.getByText('Restored', { exact: true }).first()).toBeVisible();
  });

  test('navigates Analytics, tests rankings, filters, Entity Detail Drawer, and Spotify link', async ({ page }) => {
    await page.goto('#/analytics');
    await expect(page.getByRole('heading', { name: 'Listening Analytics' })).toBeVisible();

    // Switch time range and content filter
    await page.getByTestId('range-1y').click();
    await page.getByTestId('filter-podcast').click();
    await page.getByTestId('filter-all').click();

    // Cycle ranking tabs including Podcasts
    await page.getByTestId('rank-tab-shows').click();
    await expect(page.getByText('99% Invisible').first()).toBeVisible();
    await page.getByTestId('rank-tab-tracks').click();

    // Open Universal Entity Detail Drawer
    await page.locator('.data-row.interactive').first().click();
    const drawer = page.getByTestId('entity-detail-drawer');
    await expect(drawer).toBeVisible();
    await expect(drawer.getByRole('link', { name: /in Spotify/ })).toHaveAttribute('href', /^https:\/\/open.spotify.com\//);
    await drawer.getByRole('button', { name: 'Close entity detail' }).click();

    // Save Top Tracks as Playlist via Dry-Run
    await page.getByTestId('save-top-playlist-btn').click();
    await expect(page.getByTestId('dry-run-modal')).toBeVisible();
    await page.getByTestId('dry-run-confirm').click();
  });

  test('operates Music Workbench (Read-Only guard + Clone, Dedupe, True Shuffle, Smart Rules, Sonic Bridge)', async ({ page }) => {
    await page.goto('#/workbench');
    await expect(page.getByRole('heading', { name: 'Music & Playlist Workbench' })).toBeVisible();

    // Select Read-Only Spotify Editorial playlist and verify Read-Only callout + Clone
    if (page.viewportSize()!.width <= 1140) await page.locator('.mobile-shelf-toggle').click();
    await page.getByTestId('playlist-item-pl_editorial_ro').click();
    await expect(page.getByText(/Read-Only Playlist:/i)).toBeVisible();
    await page.getByTestId('clone-playlist-btn').click();
    await expect(page.getByTestId('dry-run-modal')).toBeVisible();
    await page.getByTestId('dry-run-confirm').click();

    // Run True Fisher-Yates Shuffle on editable cloned playlist
    await page.getByTestId('true-shuffle-btn').click();
    await expect(page.getByTestId('dry-run-modal')).toBeVisible();
    await page.getByTestId('dry-run-confirm').click();

    // Cleanup tab -> 3-layer duplicate detector
    await page.getByTestId('wb-tab-cleanup').click();
    await expect(page.getByText('Find duplicates')).toBeVisible();

    // Smart Rules & Sonic Bridge tabs
    await page.getByTestId('wb-tab-smart').click();
    await expect(page.getByText('Smart Rule Builder')).toBeVisible();
    await page.getByTestId('wb-tab-bridge').click();
    await expect(page.getByText(/Sonic Bridge/i).first()).toBeVisible();
  });

  test('operates Podcast Studio (Batch Sweeper, Backlog Pivot, Commute Packer, Dormant Shows)', async ({ page }) => {
    await page.goto('#/podcasts');
    await expect(page.getByRole('heading', { name: /Podcast Studio/i })).toBeVisible();

    // Sweep Finished Episodes via Dry-Run
    await page.getByTestId('sweep-finished-btn').click();
    await expect(page.getByTestId('dry-run-modal')).toBeVisible();
    await page.getByTestId('dry-run-confirm').click();

    // Switch to Commute Duration Packer and save exact-minute queue
    await page.getByTestId('pod-tab-commute').click();
    await expect(page.getByText('Commute Duration Packer')).toBeVisible();
    await page.getByTestId('save-commute-btn').click();
    await expect(page.getByTestId('dry-run-modal')).toBeVisible();
    await page.getByTestId('dry-run-confirm').click();

    // Check Dormant Shows tab
    await page.getByTestId('pod-tab-shows').click();
    await expect(page.getByText(/Dormancy Manager/i)).toBeVisible();
  });

  test('operates Share Studio (Persona Critique, 5 Templates, Story Deck, Taste Code Compatibility + Adversarial Input)', async ({ page }) => {
    await page.goto('#/share');
    await expect(page.getByRole('heading', { name: /Share Studio/i })).toBeVisible();

    // Toggle Friendly Liner-Note Critique
    await page.getByTestId('toggle-critique-btn').click();
    await expect(page.getByTestId('friendly-critique-box')).toBeVisible();

    // Cycle all 5 templates and verify live SVG updates
    for (const tpl of ['receipt', 'iceberg', 'vinyl', 'grid', 'festival']) {
      await page.getByTestId(`share-tpl-${tpl}`).click();
      await expect(page.getByTestId('share-preview-svg').locator('svg').first()).toBeVisible();
    }

    // Advance 6-slide Mini-Wrapped Story Deck
    await page.getByTestId('story-next-btn').click();
    await expect(page.getByTestId('story-deck-card')).toContainText('Slide 02 / 06');

    await expect(page.getByLabel(/Compare with Friend/i)).toHaveValue('');
    await page.getByLabel(/Compare with Friend/i).fill(await page.getByTestId('my-taste-code').inputValue());
    await expect(page.getByTestId('compatibility-result')).toContainText('% Match');
    await page.getByTestId('create-blend-btn').click();
    await expect(page.getByTestId('dry-run-modal')).toBeVisible();
    await page.getByTestId('dry-run-confirm').click();

    // Adversarial test: malformed Taste Code shows clean inline validation instead of crashing
    await page.getByLabel(/Compare with Friend/i).fill('INVALID_GARBAGE_CODE');
    await expect(page.getByText(/Invalid Taste Code format/i)).toBeVisible();
  });

  test('imports real Spotify ZIP in Data Hub, strips PII, switches to Export Mode, checks BYO disclosure, and purges vault cleanly', async ({ page }) => {
    await page.goto('#/data');
    await expect(page.getByRole('heading', { name: /Data & Spotify Connection/i })).toBeVisible();
    await expect(page.getByTestId('byo-client-disclosure')).toBeVisible();
    await expect(page.getByTestId('pkce-connect-btn')).toBeVisible();

    const sampleExportJson = JSON.stringify([
      {
        ts: '2026-10-02T21:14:00Z',
        ms_played: 260000,
        master_metadata_track_name: 'May Ninth',
        master_metadata_album_artist_name: 'Khruangbin',
        master_metadata_album_album_name: 'A LA SALA',
        spotify_track_uri: 'spotify:track:zip_test_1',
        reason_end: 'trackdone',
        skipped: false,
        platform: 'macOS',
        ip_addr_decrypted: '198.51.100.88',
        username: 'private_zip_user',
      },
      {
        ts: '2026-10-03T08:10:00Z',
        ms_played: 1920000,
        episode_name: 'Modular Record Stores of Tokyo',
        episode_show_name: '99% Invisible',
        spotify_episode_uri: 'spotify:episode:zip_ep_1',
        reason_end: 'trackdone',
        skipped: false,
        platform: 'CarPlay',
        ip_addr: '203.0.113.77',
      },
    ]);

    const zipBytes = zipSync({
      'Spotify Extended Streaming History/Streaming_History_Audio_2026_0.json': strToU8(sampleExportJson),
    });

    await page.getByTestId('export-file-input').setInputFiles({
      name: 'my_spotify_data.zip',
      mimeType: 'application/zip',
      buffer: Buffer.from(zipBytes),
    });

    await expect(page.getByTestId('import-summary-card')).toBeVisible();
    await expect(page.getByTestId('import-summary-card')).toContainText('2 streams kept');
    await expect(page.getByTestId('import-summary-card')).toContainText('3 fields');
    await expect(page.getByTestId('data-mode-pill')).toContainText(/Local export/i);

    // Purge IndexedDB vault and confirm clean return to sign-in
    await page.getByTestId('purge-vault-btn').click();
    await expect(page.getByTestId('welcome')).toBeVisible();
    await page.reload();
    await expect(page.getByTestId('welcome')).toBeVisible();
  });

  test('verifies keyboard navigation (Escape closing modals/drawers), aria-live toasts, and Guided vs Power disclosure', async ({ page }) => {
    await page.goto('#/');

    // Open ActionHistoryDrawer and dismiss with Escape
    await page.getByTestId('history-btn').click();
    await expect(page.getByTestId('action-history-drawer')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('action-history-drawer')).toBeHidden();

    // Open GuidedWizardModal and dismiss with Escape
    await page.getByTestId('wizard-launch-clean-stale').click();
    await expect(page.getByTestId('guided-wizard-modal')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('guided-wizard-modal')).toBeHidden();

    // Open EntityDetailDrawer and dismiss with Escape
    await page.locator('.data-row.interactive').first().click();
    await expect(page.getByTestId('entity-detail-drawer')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('entity-detail-drawer')).toBeHidden();

    // Verify Guided Mode hides raw URI re-import & set-math diff behind Power Mode prompts
    await page.goto('#/workbench');
    await expect(page.getByTestId('guided-reimport-prompt')).toBeVisible();
    await page.getByTestId('wb-tab-ops').click();
    await expect(page.getByTestId('guided-ops-prompt')).toBeVisible();

    // Switching to Power Mode reveals full set-math diff + raw URI re-import
    await page.getByTestId('ux-power-btn').click();
    await expect(page.getByText('Compare & Merge Playlists')).toBeVisible();

    // Open Dry-Run modal and cancel via Escape
    await page.getByTestId('wb-tab-curator').click();
    await expect(page.getByTestId('reimport-panel')).toBeVisible();
    await page.getByTestId('clone-playlist-btn').click();
    await expect(page.getByTestId('dry-run-modal')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('dry-run-modal')).toBeHidden();

    // Confirm a mutation triggers aria-live toast announcement
    await page.getByTestId('clone-playlist-btn').click();
    await page.getByTestId('dry-run-confirm').click();
    const toastRegion = page.locator('[role="status"][aria-live="polite"]');
    await expect(toastRegion).toBeVisible();
    await expect(toastRegion).toContainText(/applied/i);
  });

  test('verifies Share Studio PNG & SVG downloads, Cover Grid custom SVG sleeves, Story Deck arrow keys, and Analytics Era Compare', async ({ page }) => {
    await page.goto('#/share');

    // Switch to Cover Grid and verify embedded mid-century SVG sleeves
    await page.getByTestId('share-tpl-grid').click();
    const sleeveTiles = page.getByTestId('share-preview-svg').locator('[data-sleeve-tile]');
    await expect(sleeveTiles).toHaveCount(9);

    // Trigger real SVG download
    const svgDownloadPromise = page.waitForEvent('download');
    await page.getByTestId('export-svg-btn').click();
    const svgDownload = await svgDownloadPromise;
    expect(svgDownload.suggestedFilename()).toMatch(/soundcheck-grid-paper\.svg$/);

    // Trigger real 2x PNG download
    const pngDownloadPromise = page.waitForEvent('download');
    await page.getByTestId('export-png-btn').click();
    const pngDownload = await pngDownloadPromise;
    expect(pngDownload.suggestedFilename()).toMatch(/soundcheck-grid-paper-2x\.png$/);

    // Keyboard ArrowRight / ArrowLeft on Story Deck
    const deck = page.getByTestId('story-deck-card');
    await deck.focus();
    await page.keyboard.press('ArrowRight');
    await expect(deck).toContainText('Slide 02 / 06');
    await page.keyboard.press('ArrowLeft');
    await expect(deck).toContainText('Slide 01 / 06');

    // Analytics Compare Two Years & On This Day Time Capsule
    await page.goto('#/analytics');
    await expect(page.getByTestId('era-compare-card')).toBeVisible();
    await expect(page.getByTestId('time-capsule-card')).toBeVisible();
    await page.getByTestId('compare-year-a').selectOption('2022');
    await expect(page.getByTestId('era-compare-card')).toContainText('2022');

    await expect(page.getByRole('button', { name: /Audition/i })).toHaveCount(0);
  });

  for (const theme of ['paper', 'tape']) {
    test(`checks readability, mode switching and layout on every page in ${theme}`, async ({ page }, info) => {
      test.setTimeout(120_000);
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto('#/');
      if (theme === 'tape') await page.getByTestId('theme-toggle-btn').click();
      const width = page.viewportSize()!.width;
      for (const route of ['', 'analytics', 'workbench', 'podcasts', 'share', 'data']) {
        await page.goto('#/' + route);
        await expect(page.getByTestId('guided-hint')).toBeVisible();
        await page.evaluate(() => document.fonts.ready);
        const name = route || 'home';
        await page.screenshot({ path: info.outputPath(`${width}-${theme}-${name}.jpg`), quality: 80 });
        const audit = await new AxeBuilder({ page }).withRules(['color-contrast', 'label', 'button-name', 'select-name', 'link-name']).analyze();
        for (const issue of audit.violations) {
          expect.soft(issue.nodes.map(n => [n.target, n.failureSummary]).slice(0, 5), name + ' ' + issue.id).toEqual([]);
        }
        await page.getByTestId('ux-power-btn').click();
        await expect(page.getByTestId('power-tools')).toBeVisible();
        await expect(page.getByTestId('guided-hint')).toBeHidden();
        for (const mode of ['power', 'guided']) {
          if (mode === 'guided') await page.getByTestId('ux-guided-btn').click();
          for (const w of width === 390 ? [320, 375, 430, 390] : [width]) {
            await page.setViewportSize({ width: w, height: page.viewportSize()!.height });
            const overflow = await page.evaluate(() => [document.documentElement, document.querySelector('main')!]
              .map(el => el.scrollWidth - el.clientWidth));
            expect.soft(Math.max(...overflow), `${name} ${w} ${mode}`).toBeLessThanOrEqual(2);
          }
        }
        expect(await page.evaluate(() => [...document.images].filter(i => !i.naturalWidth).length)).toBe(0);
      }
    });
  }

  test('completes full PKCE OAuth callback and hydrates live Spotify account using real browser window.fetch', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));

    await page.addInitScript(() => {
      localStorage.setItem('soundcheck_byo_client_id', 'test_live_client_id');
      sessionStorage.setItem('soundcheck_pkce_state', 'pkce_state_ok');
      sessionStorage.setItem('soundcheck_pkce_verifier', 'pkce_verifier_ok');
    });

    await page.route('https://accounts.spotify.com/api/token', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          access_token: 'live_access_tok',
          refresh_token: 'live_refresh_tok',
          expires_in: 3600,
        }),
      });
    });

    await page.route('https://api.spotify.com/v1/**', async (route) => {
      const url = route.request().url();
      if (url.endsWith('/v1/me')) {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ account_id: 'brett_live_id', display_name: 'Brett Live' }),
        });
      }
      if (url.includes('/v1/me/player?')) {
        return route.fulfill({ status: 204 });
      }
      if (url.includes('/v1/me/player/recently-played')) {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            items: [
              {
                played_at: '2026-12-16T18:00:00Z',
                track: {
                  id: 'live_trk_1',
                  uri: 'spotify:track:live_trk_1',
                  name: 'Live OAuth Track',
                  artists: [{ id: 'live_art_1', name: 'Live Artist' }],
                  album: { id: 'live_alb_1', name: 'Live Album', release_date: '2025-05-01', images: [] },
                  duration_ms: 215000,
                },
              },
            ],
          }),
        });
      }
      if (url.includes('/v1/me/top/tracks')) {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            items: [
              {
                id: 'live_trk_1',
                uri: 'spotify:track:live_trk_1',
                name: 'Live OAuth Track',
                artists: [{ id: 'live_art_1', name: 'Live Artist' }],
                album: { id: 'live_alb_1', name: 'Live Album', release_date: '2025-05-01', images: [] },
                duration_ms: 215000,
              },
            ],
          }),
        });
      }
      if (url.includes('/v1/me/top/artists')) {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            items: [{ id: 'live_art_1', uri: 'spotify:artist:live_art_1', name: 'Live Artist', images: [] }],
          }),
        });
      }
      if (url.includes('/v1/me/following')) {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ artists: { items: [], next: null } }),
        });
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ items: [], next: null }),
      });
    });

    await page.goto('?code=oauth_code_123&state=pkce_state_ok#/');

    await expect(page.getByTestId('data-mode-pill')).toContainText('Brett Live', { timeout: 10_000 });
    await expect(page.getByText('Live OAuth Track', { exact: true })).toBeVisible();
    expect(errors).toEqual([]);

    // Sign out cleanly
    await page.getByTestId('header-signout-btn').click();
    await expect(page.getByTestId('welcome')).toBeVisible();
    await page.reload();
    await expect(page.getByTestId('welcome')).toBeVisible();
  });

  test('verifies Guided Wizard step reset, empty-match guard, layered Escape priority, and keyboard row activation', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });

    await page.goto('#/');

    // Open Deduplicate wizard, advance to Step 2, dismiss with Escape, reopen -> must start on Step 1
    await page.getByTestId('wizard-launch-deduplicate').click();
    await expect(page.getByTestId('guided-wizard-modal')).toBeVisible();
    await page.getByTestId('wizard-next-btn').click();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('guided-wizard-modal')).toBeHidden();

    await page.getByTestId('wizard-launch-deduplicate').click();
    await expect(page.getByLabel(/Choose Library or Playlist/i)).toBeVisible();

    // Keep the liked-song workflow distinct from the default playlist.
    await page.locator('#wiz-dedupe-target').selectOption('liked');
    await page.getByTestId('wizard-next-btn').click();
    await page.getByTestId('wizard-next-btn').click();
    await page.getByTestId('wizard-finish-btn').click();
    await page.getByTestId('dry-run-confirm').click();
    await expect(page.getByTestId('dry-run-modal')).toBeHidden();

    // Reopen the same target and check the empty guard.
    await page.getByTestId('wizard-launch-deduplicate').click();
    await page.locator('#wiz-dedupe-target').selectOption('liked');
    await page.getByTestId('wizard-next-btn').click();
    await page.getByTestId('wizard-next-btn').click();
    await expect(page.getByTestId('wizard-empty-step3')).toBeVisible();
    await expect(page.getByTestId('wizard-finish-btn')).toBeDisabled();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('guided-wizard-modal')).toBeHidden();

    // Keyboard Enter on Top Track row opens EntityDetailDrawer, and Escape dismisses it cleanly
    const firstTrackRow = page.locator('.data-row.interactive').first();
    await firstTrackRow.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('entity-detail-drawer')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('entity-detail-drawer')).toBeHidden();

    // Backdrop click closes GuidedWizardModal
    await page.getByTestId('wizard-launch-clean-stale').click();
    await expect(page.getByTestId('guided-wizard-modal')).toBeVisible();
    if (page.viewportSize()!.width <= 640) await page.getByRole('button', { name: 'Close wizard' }).click();
    else await page.getByTestId('guided-wizard-modal').click({ position: { x: 8, y: 8 } });
    await expect(page.getByTestId('guided-wizard-modal')).toBeHidden();

    expect(errors).toEqual([]);
  });

  test('verifies Virtual Folders assignment, Analytics VirtualList search after scroll, Podcast select-all, and Share fallback Blend', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });

    // Workbench: create a virtual folder via Enter, assign active playlist, filter by it
    await page.goto('#/workbench');
    const folderInput = page.getByLabel('New virtual folder name');
    if (page.viewportSize()!.width <= 1140) await page.locator('.mobile-shelf-toggle').click();
    await folderInput.fill('Weekend Vinyl');
    await folderInput.press('Enter');
    const assignChip = page.getByRole('button', { name: /\+ Weekend Vinyl/i });
    await expect(assignChip).toBeVisible();
    await assignChip.click();
    await expect(page.getByRole('button', { name: /✓ Weekend Vinyl/i })).toHaveAttribute('aria-pressed', 'true');

    // Filter sidebar by the new virtual folder
    await page.getByRole('button', { name: 'Weekend Vinyl', exact: true }).click();
    await expect(page.locator('[data-testid^="playlist-item-"]')).toHaveCount(1);

    // Analytics: filter Rankings to Podcasts while on Tracks tab -> empty state & disabled Save button
    await page.goto('#/analytics');
    await page.getByTestId('filter-podcast').click();
    await expect(page.getByTestId('rankings-empty-state')).toBeVisible();
    await expect(page.getByTestId('save-top-playlist-btn')).toBeDisabled();
    await page.getByTestId('filter-all').click();
    await expect(page.getByTestId('save-top-playlist-btn')).toBeEnabled();

    // Scroll virtualized listening log far down, then search -> filtered rows must render visibly (not blank)
    const logRegion = page.getByRole('region', { name: 'Virtualized listening log' });
    await logRegion.evaluate((el) => {
      el.scrollTop = 6000;
    });
    await page.getByLabel('Search listening history').fill('Khruangbin');
    await expect(logRegion.getByText('Khruangbin').first()).toBeVisible();

    // Podcasts: select visible episodes and verify batch Remove Selected button
    await page.goto('#/podcasts');
    await page.getByTestId('toggle-select-visible-episodes').click();
    await expect(page.getByTestId('remove-selected-episodes-btn')).toBeVisible();
    await page.getByTestId('toggle-select-visible-episodes').click();
    await expect(page.getByTestId('remove-selected-episodes-btn')).toBeHidden();

    await page.goto('#/share');
    await page.getByLabel(/Compare with Friend/i).fill('BAD_CODE');
    await page.getByTestId('reset-friend-code-btn').click();
    await expect(page.getByLabel(/Compare with Friend/i)).toHaveValue('');
    await expect(page.getByTestId('compatibility-result')).toHaveCount(0);

    expect(errors).toEqual([]);
  });

  test('provides unique contextual accessible names for Open controls across routes', async ({ page }) => {
    const collectOpenNames = async () =>
      page.evaluate(() => {
        const controls = Array.from(document.querySelectorAll('button, a[href]')).filter((el) => {
          const st = getComputedStyle(el);
          return st.display !== 'none' && st.visibility !== 'hidden' && el.getBoundingClientRect().width > 0;
        });
        return controls
          .map((el) => (el.getAttribute('aria-label') || el.textContent || '').replace(/\s+/g, ' ').trim())
          .filter((name) => /^(Open|Audition)\b/i.test(name));
      });

    // Home: 6 Quick Action buttons must not share bare "Open"
    await page.goto('#/');
    await expect(page.getByTestId('wizard-launch-deduplicate')).toBeVisible();
    const homeNames = await collectOpenNames();
    expect(homeNames.filter((n) => n === 'Open')).toEqual([]);
    expect(homeNames).toContain('Open Clean stale likes');
    expect(homeNames).toContain('Open Deduplicate playlists');
    expect(new Set(homeNames).size).toBe(homeNames.length);

    for (const route of ['analytics', 'podcasts', 'workbench']) {
      await page.goto('#/' + route);
      await expect(page.getByTestId('guided-hint')).toBeVisible();
      await expect(page.getByRole('button', { name: /^(Audition|Play )/ })).toHaveCount(0);
    }
  });

  test('renders Share 1:1 Iceberg card without truncating or overflowing artist names', async ({ page }) => {
    await page.goto('#/share');
    await page.getByTestId('share-tpl-iceberg').click();
    await page.getByRole('button', { name: '1:1', exact: true }).click();
    await page.evaluate(() => document.fonts.ready);

    const check = await page.evaluate(() => {
      const svg = document.querySelector('[data-testid="share-preview-svg"] svg') as SVGSVGElement;
      const shelfRects = Array.from(svg.querySelectorAll('rect')).slice(1);
      const artistTexts = Array.from(svg.querySelectorAll('text[data-iceberg-artists]')) as SVGTextElement[];
      return artistTexts.map((el) => {
        const tierIdx = Number(el.getAttribute('data-iceberg-artists'));
        const rect = shelfRects[tierIdx]!;
        const rectX = parseFloat(rect.getAttribute('x') ?? '0');
        const rectY = parseFloat(rect.getAttribute('y') ?? '0');
        const rectW = parseFloat(rect.getAttribute('width') ?? '0');
        const rectH = parseFloat(rect.getAttribute('height') ?? '0');
        const bbox = el.getBBox();
        return {
          tierIdx,
          text: el.textContent ?? '',
          hasEllipsis: (el.textContent ?? '').includes('…'),
          overflowRightPx: bbox.x + bbox.width - (rectX + rectW - 8),
          overflowBottomPx: bbox.y + bbox.height - (rectY + rectH),
        };
      });
    });

    expect(check.length).toBeGreaterThanOrEqual(6);
    for (const row of check) {
      expect(row.hasEllipsis, `Truncated artist text in tier ${row.tierIdx}: ${row.text}`).toBe(false);
      expect(row.overflowRightPx, `Right overflow in tier ${row.tierIdx}: ${row.text}`).toBeLessThanOrEqual(0);
      expect(row.overflowBottomPx, `Bottom overflow in tier ${row.tierIdx}: ${row.text}`).toBeLessThanOrEqual(0);
    }
  });

  test('keeps header controls within bounds when Spotify sign-in is shown and prevents Guided Wizard pill/footer clipping', async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('soundcheck_byo_client_id', 'test_header_layout_client_id');
    });

    await page.goto('#/');
    await expect(page.getByTestId('header-signin-btn')).toBeVisible();
    await page.evaluate(() => document.fonts.ready);

    // Theme toggle must stay strictly inside both the header container and the document viewport
    const headerBounds = await page.evaluate(() => {
      const inner = document.querySelector('.top-header-inner')!;
      const toggle = document.querySelector('[data-testid="theme-toggle-btn"]')!;
      const innerRect = inner.getBoundingClientRect();
      const toggleRect = toggle.getBoundingClientRect();
      return {
        docClientWidth: document.documentElement.clientWidth,
        innerScrollWidth: inner.scrollWidth,
        innerClientWidth: inner.clientWidth,
        innerRight: innerRect.right,
        toggleLeft: toggleRect.left,
        toggleRight: toggleRect.right,
      };
    });
    expect(headerBounds.innerScrollWidth).toBeLessThanOrEqual(headerBounds.innerClientWidth + 1);
    expect(headerBounds.toggleRight).toBeLessThanOrEqual(headerBounds.innerRight + 1);
    expect(headerBounds.toggleRight).toBeLessThanOrEqual(headerBounds.docClientWidth);
    expect(headerBounds.toggleLeft).toBeGreaterThanOrEqual(0);

    // Guided Wizard: step pills must have equal heights and Step 3 footer buttons must stay inside modal bounds
    await page.getByTestId('wizard-launch-deduplicate').click();
    await expect(page.getByTestId('guided-wizard-modal')).toBeVisible();

    const pillHeights = await page.evaluate(() =>
      Array.from(document.querySelectorAll('.wizard-step-pill')).map((el) => el.getBoundingClientRect().height),
    );
    expect(pillHeights).toHaveLength(3);
    expect(Math.max(...pillHeights) - Math.min(...pillHeights)).toBeLessThanOrEqual(1);

    await page.getByTestId('wizard-next-btn').click();
    await page.getByTestId('wizard-next-btn').click();

    const footerBounds = await page.evaluate(() => {
      const panel = document.querySelector('.modal-panel')!.getBoundingClientRect();
      const footer = document.querySelector('.modal-footer')!;
      const buttons = Array.from(footer.querySelectorAll('button')).map((btn) => {
        const r = btn.getBoundingClientRect();
        return { text: btn.textContent?.trim() ?? '', left: r.left, right: r.right };
      });
      return {
        panelLeft: panel.left,
        panelRight: panel.right,
        footerScrollWidth: footer.scrollWidth,
        footerClientWidth: footer.clientWidth,
        buttons,
      };
    });
    expect(footerBounds.buttons).toHaveLength(3);
    expect(footerBounds.footerScrollWidth).toBeLessThanOrEqual(footerBounds.footerClientWidth + 1);
    for (const btn of footerBounds.buttons) {
      expect(btn.left, `Button "${btn.text}" clipped off left`).toBeGreaterThanOrEqual(footerBounds.panelLeft - 1);
      expect(btn.right, `Button "${btn.text}" clipped off right`).toBeLessThanOrEqual(footerBounds.panelRight + 1);
    }
  });

  test('tracks podcast plays, minutes, and shows from Extended and 1-Year exports across Podcasts, Analytics, and Home', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });

    await page.goto('#/data');

    const extendedJson = JSON.stringify([
      {
        ts: '2026-10-02T21:14:00Z',
        ms_played: 240_000,
        master_metadata_track_name: 'May Ninth',
        master_metadata_album_artist_name: 'Khruangbin',
        master_metadata_album_album_name: 'A LA SALA',
        spotify_track_uri: 'spotify:track:pod_exp_trk_1',
        reason_end: 'trackdone',
        skipped: false,
        platform: 'macOS',
      },
      {
        ts: '2026-10-03T08:10:00Z',
        ms_played: 2_400_000,
        episode_name: 'Modular Record Stores of Tokyo',
        episode_show_name: '99% Invisible',
        spotify_episode_uri: 'spotify:episode:pod_exp_ep_1',
        reason_end: 'trackdone',
        skipped: false,
        platform: 'CarPlay',
      },
      {
        ts: '2026-10-04T08:10:00Z',
        ms_played: 1_200_000,
        episode_name: 'The Sound of Vinyl',
        episode_show_name: '99% Invisible',
        spotify_episode_uri: 'spotify:episode:pod_exp_ep_2',
        reason_end: 'endplay',
        skipped: false,
        platform: 'iOS',
      },
    ]);

    const oneYearPodcastJson = JSON.stringify([
      {
        endTime: '2026-10-05 09:30',
        podcastName: 'Darknet Diaries',
        episodeName: 'EP 140: The Vault',
        msPlayed: 1_800_000,
      },
    ]);

    const zipBytes = zipSync({
      'Spotify Extended Streaming History/Streaming_History_Audio_2026_0.json': strToU8(extendedJson),
      'MyData/StreamingHistory_podcast_0.json': strToU8(oneYearPodcastJson),
    });

    await page.getByTestId('export-file-input').setInputFiles({
      name: 'podcasts_export.zip',
      mimeType: 'application/zip',
      buffer: Buffer.from(zipBytes),
    });

    await expect(page.getByTestId('import-summary-card')).toContainText('1 music · 3 podcasts');

    // Podcasts page shows real podcast minutes, plays, shows, and episodes from both formats
    await page.goto('#/podcasts');
    const kpiStrip = page.getByTestId('podcast-kpi-strip');
    await expect(kpiStrip).toBeVisible();
    await expect(kpiStrip).toContainText('1h 30m');
    await expect(kpiStrip).toContainText('3 plays logged');
    await expect(kpiStrip).toContainText('99% Invisible');
    const played = page.getByRole('region', { name: 'Episodes played' });
    await expect(played.getByText('Modular Record Stores of Tokyo')).toBeVisible();
    await expect(played.getByText('EP 140: The Vault')).toBeVisible();
    await expect(page.getByText('No saved episodes match this filter.')).toBeVisible();

    await page.getByTestId('pod-tab-shows').click();
    const heard = page.getByRole('region', { name: 'Shows played', exact: true });
    await expect(heard.getByText('99% Invisible')).toBeVisible();
    await expect(heard.getByText('Darknet Diaries')).toBeVisible();
    await expect(page.getByText('No followed podcast shows in this library.')).toBeVisible();

    // Analytics page shows both podcast shows and episodes
    await page.goto('#/analytics');
    await page.getByTestId('rank-tab-shows').click();
    await expect(page.getByText('99% Invisible').first()).toBeVisible();
    await expect(page.getByText('Darknet Diaries').first()).toBeVisible();

    // Home page shows Top podcasts
    await page.goto('#/');
    await expect(page.getByText('99% Invisible').first()).toBeVisible();
    await expect(page.getByText('Darknet Diaries').first()).toBeVisible();

    // Cleanup vault
    await page.goto('#/data');
    await page.getByTestId('purge-vault-btn').click();
    expect(errors).toEqual([]);
  });

  test('surfaces live podcast resume_point progress and explains Spotify Web API limits honestly when none exist', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));

    await page.addInitScript(() => {
      localStorage.setItem('soundcheck_byo_client_id', 'test_live_pod_client');
      sessionStorage.setItem('soundcheck_pkce_state', 'pkce_pod_state');
      sessionStorage.setItem('soundcheck_pkce_verifier', 'pkce_pod_verifier');
    });

    await page.route('https://accounts.spotify.com/api/token', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          access_token: 'live_pod_access_tok',
          refresh_token: 'live_pod_refresh_tok',
          expires_in: 3600,
        }),
      });
    });

    let includeResumeProgress = true;

    await page.route('https://api.spotify.com/v1/**', async (route) => {
      const url = route.request().url();
      if (url.endsWith('/v1/me')) {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ account_id: 'pod_live_user', display_name: 'Pod Live' }),
        });
      }
      if (url.includes('/v1/me/player?')) {
        return route.fulfill({ status: 204 });
      }
      if (url.includes('/v1/me/player/recently-played')) {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            items: [
              {
                played_at: '2026-12-16T18:00:00Z',
                track: {
                  id: 'm_1',
                  uri: 'spotify:track:m_1',
                  name: 'Live Music Track',
                  artists: [{ id: 'a_1', name: 'Live Music Artist' }],
                  album: { id: 'alb_1', name: 'Live Album', release_date: '2025-05-01', images: [] },
                  duration_ms: 210_000,
                },
              },
            ],
          }),
        });
      }
      if (url.includes('/v1/me/shows')) {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            items: [
              {
                added_at: '2026-01-01T00:00:00Z',
                show: {
                  id: 'sh_live_1',
                  uri: 'spotify:show:sh_live_1',
                  name: 'Twenty Thousand Hertz',
                  publisher: 'Defacto Sound',
                  description: 'Stories behind the world’s most recognizable sounds.',
                  total_episodes: 220,
                  images: [],
                },
              },
            ],
            next: null,
          }),
        });
      }
      if (url.includes('/v1/shows/sh_live_1/episodes')) {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            items: [
              {
                id: 'ep_live_show_1',
                uri: 'spotify:episode:ep_live_show_1',
                name: 'The THX Deep Note',
                duration_ms: 2_100_000,
                release_date: '2026-12-12',
                ...(includeResumeProgress
                  ? { resume_point: { fully_played: true, resume_position_ms: 0 } }
                  : {}),
              },
            ],
          }),
        });
      }
      if (url.includes('/v1/me/following')) {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ artists: { items: [], next: null } }),
        });
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ items: [], next: null }),
      });
    });

    // 1. Live mode WITH resume_point on followed show episode
    await page.goto('?code=pod_code_1&state=pkce_pod_state#/podcasts');
    await expect(page.getByTestId('data-mode-pill')).toContainText('Pod Live', { timeout: 10_000 });
    await expect(page.getByTestId('live-podcast-notice')).toContainText(/resume progress/i);
    await expect(page.getByTestId('podcast-kpi-strip')).toContainText('35m');
    await expect(page.getByTestId('podcast-kpi-strip')).toContainText('Twenty Thousand Hertz');

    // 2. Re-sync WITHOUT resume_point -> UI plainly states Spotify Web API limitation instead of 0 podcasts
    includeResumeProgress = false;
    await page.goto('#/');
    await page.getByRole('button', { name: /Refresh library/i }).click();
    await expect(page.getByTestId('home-podcast-api-note')).toContainText(/Spotify API has no play history/i, { timeout: 10_000 });
    await expect(page.getByTestId('home-top-podcasts-live-note')).toContainText(/Spotify’s Web API/i);
    await expect(page.getByText('Twenty Thousand Hertz').first()).toBeVisible();

    await page.goto('#/podcasts');
    await expect(page.getByTestId('live-podcast-notice')).toContainText(/does not provide podcast play history/i);
    await expect(page.getByTestId('podcast-funnel-empty')).toBeVisible();

    await page.goto('#/analytics');
    await page.getByTestId('rank-tab-shows').click();
    await expect(page.getByTestId('rankings-empty-state')).toContainText(/Spotify’s live API/i);

    expect(errors).toEqual([]);
  });

  test('formats minute totals as hours/minutes on Home top podcasts and Analytics devices/decades', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });

    await page.goto('#/');
    const topPodcastsCard = page.getByTestId('home-top-podcasts-card');
    await expect(topPodcastsCard).toBeVisible();
    await expect(topPodcastsCard).toContainText(/\d+h(\s+\d+m)?/);
    await expect(topPodcastsCard).not.toContainText(/\b\d{4,}m\b/);

    await page.goto('#/analytics');
    const devicesList = page.getByTestId('analytics-devices-list');
    await expect(devicesList).toBeVisible();
    await expect(devicesList).toContainText(/\(\d+h(\s+\d+m)?\)/);
    await expect(devicesList).not.toContainText(/\b\d{4,}m\b/);

    const decadesList = page.getByTestId('analytics-decades-list');
    await expect(decadesList).toBeVisible();
    await expect(decadesList).toContainText(/\(\d+h(\s+\d+m)?\)/);
    await expect(decadesList).not.toContainText(/\b\d{4,}m\b/);

    const overflowPx = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflowPx).toBeLessThanOrEqual(2);
    expect(errors).toEqual([]);
  });
});
