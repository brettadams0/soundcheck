import { test, expect } from '@playwright/test';
import { zipSync, strToU8 } from 'fflate';

test.describe('Soundcheck Opaque-Box E2E Suite', () => {
  test('boots instantly in Demo Studio with zero errors, supports dual themes, Two-Speed UX, and reduced motion', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });

    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('#/');

    await expect(page.getByRole('heading', { level: 1 })).toContainText('listening tape');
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

  test('executes Guided 3-Step Quick Action Wizard -> Dry-Run Diff -> Apply -> 1-Click Undo Restore', async ({ page }) => {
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

  test('navigates Analytics Studio, tests rankings, filters, Entity Detail Drawer, and Audition Bar', async ({ page }) => {
    await page.goto('#/analytics');
    await expect(page.getByRole('heading', { name: 'Listening Analytics Studio' })).toBeVisible();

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
    await drawer.getByRole('button', { name: 'Audition', exact: true }).click();
    await expect(page.getByTestId('audition-bar')).toBeVisible();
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
    await expect(page.getByText('3-Layer Duplicate Detector')).toBeVisible();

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
    await expect(page.getByRole('heading', { name: /Personalization & Share Studio/i })).toBeVisible();

    // Toggle Friendly Liner-Note Critique
    await page.getByTestId('toggle-critique-btn').click();
    await expect(page.getByTestId('friendly-critique-box')).toBeVisible();

    // Cycle all 5 templates and verify live SVG updates
    for (const tpl of ['receipt', 'iceberg', 'vinyl', 'grid', 'festival']) {
      await page.getByTestId(`share-tpl-${tpl}`).click();
      await expect(page.getByTestId('share-preview-svg').locator('svg')).toBeVisible();
    }

    // Advance 6-slide Mini-Wrapped Story Deck
    await page.getByTestId('story-next-btn').click();
    await expect(page.getByTestId('story-deck-card')).toContainText('Slide 02 / 06');

    // Taste Code Compatibility & 1-click Blend Playlist
    await expect(page.getByTestId('compatibility-result')).toContainText('% Match');
    await page.getByTestId('create-blend-btn').click();
    await expect(page.getByTestId('dry-run-modal')).toBeVisible();
    await page.getByTestId('dry-run-confirm').click();

    // Adversarial test: malformed Taste Code shows clean inline validation instead of crashing
    await page.getByLabel(/Compare with Friend/i).fill('INVALID_GARBAGE_CODE');
    await expect(page.getByText(/Invalid Taste Code format/i)).toBeVisible();
  });

  test('imports real Spotify ZIP in Data Hub, strips PII, switches to Export Mode, and purges vault cleanly', async ({ page }) => {
    await page.goto('#/data');
    await expect(page.getByRole('heading', { name: /Data Hub/i })).toBeVisible();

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
    await expect(page.getByTestId('data-mode-pill')).toContainText(/Local Export/i);

    // Purge IndexedDB vault and confirm clean reset back to Demo
    await page.getByTestId('purge-vault-btn').click();
    await expect(page.getByTestId('data-mode-pill')).toContainText(/Demo Tape/i);
  });
});
