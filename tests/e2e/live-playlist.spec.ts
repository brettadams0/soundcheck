import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

test('song statistics distinguish recent repeats, rank-only songs and a failed Spotify read', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('soundcheck_token_bundle', JSON.stringify({
    clientId: 'fixture', accessToken: 'fixture', expiresAt: Date.now() + 3600000,
  })));
  const songs = Array.from({ length: 51 }, (_, i) => ({
    id: String(i).padStart(22, '0'), name: 'Song ' + i, type: 'track',
    artists: [{ id: 'artist', name: 'Artist' }], duration_ms: i === 1 ? 30000 : 240000,
  }));
  let unavailable = true;
  const writes: string[] = [];
  await page.route('https://api.spotify.com/**', async route => {
    const req = route.request();
    if (req.method() !== 'GET') writes.push(req.method());
    const url = new URL(req.url());
    const path = url.pathname;
    if (path === '/v1/me') return route.fulfill({ json: { id: 'fixture' } });
    if (path === '/v1/me/player') return route.fulfill({ status: 204 });
    if (path === '/v1/me/top/tracks') return route.fulfill({ json: {
      items: url.searchParams.get('time_range') === 'short_term' ? [songs[1]] : songs.slice(0, 50),
    } });
    if (path === '/v1/me/player/recently-played') {
      if (unavailable) return route.fulfill({ status: 403 });
      const items = [songs[1], songs[1], songs[50], ...songs.slice(2, 28)].map((track, i) => ({
        track, played_at: new Date(Date.UTC(2026, 4, 8, 9, 59 - i)).toISOString(),
      }));
      return route.fulfill({ json: { items: [...items, items[0]] } });
    }
    return route.fulfill({ json: { items: [] } });
  });
  const id = (key: string) => page.getByTestId(key);
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await page.goto('#/analytics');
  await expect(page.getByText('Spotify couldn’t load recent plays.')).toBeVisible();
  unavailable = false;
  await button('Retry Spotify sync').click();
  await expect(page.getByText('29 recent plays across 28 songs')).toBeVisible();
  await expect(page.locator('.rank-row').first()).toContainText('Rank only');
  await expect(page.locator('.rank-row').nth(1)).toContainText('2 recent');
  await button('Song 0').click();
  await expect(id('song-stats')).toContainText('outside the recent plays');
  await expect(id('song-stats')).not.toContainText(/0 plays|0m|0 recent/);
  await button('Close entity detail').click();
  await button('Song 1').click();
  await expect(id('song-stats')).toContainText('2 plays');
  await expect(id('song-stats')).toContainText('Last played');
  await expect(id('song-stats')).toContainText('4 weeks#1');
  await expect(id('song-stats')).toContainText('About a year#2');
  expect((await new AxeBuilder({ page }).include('[data-testid="entity-detail-drawer"]').analyze()).violations.map(v => v.id)).toEqual([]);
  await button('Close entity detail').click();
  await button('Show all 50 songs').click();
  await expect(button('Song 49')).toBeVisible();
  await button('Recent plays').click();
  await expect(page.locator('.rank-row').first()).toContainText('2 plays');
  await button('Show all 28 songs').click();
  await expect(button('Song 50')).toBeVisible();
  await expect(button('Song 0')).toHaveCount(0);
  await expect(page.locator('.rank-row')).toHaveCount(28);
  await id('range-30d').click();
  await expect(button('Spotify rank')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.rank-row')).toHaveCount(1);
  await expect(page.locator('.rank-row')).toContainText('2 recent');
  expect(writes).toEqual([]);
});

test('private ranking export stops on a public read-back and offers undo for the empty list', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('soundcheck_token_bundle', JSON.stringify({
    clientId: 'fixture', accessToken: 'fixture', expiresAt: Date.now() + 3600000,
  })));
  const placeholder = { id: 'copy', name: 'Soundcheck', owner: { id: 'fixture' }, collaborative: false, items: { total: 0 } };
  const writes: string[] = [];
  let created = false;
  await page.route('https://api.spotify.com/**', async route => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname;
    if (req.method() !== 'GET') {
      writes.push(req.method() + ' ' + path);
      if (req.method() === 'POST' && path === '/v1/me/playlists') {
        expect(req.postDataJSON()).toEqual({ name: 'Soundcheck', description: '', public: false });
        created = true;
        return route.fulfill({ status: 201, json: { ...placeholder, public: false } });
      }
      if (req.method() === 'DELETE' && path === '/v1/me/library') {
        expect(url.searchParams.get('uris')).toBe('spotify:playlist:copy');
        created = false;
        return route.fulfill({ status: 204 });
      }
      return route.abort();
    }
    if (path === '/v1/me') return route.fulfill({ json: { id: 'fixture' } });
    if (path === '/v1/me/player') return route.fulfill({ status: 204 });
    if (path === '/v1/me/top/tracks') return route.fulfill({ json: { items: [{ id: '1'.repeat(22), name: 'Test song' }] } });
    if (path === '/v1/playlists/copy') return route.fulfill({ json: { ...placeholder, public: true } });
    if (path === '/v1/me/playlists') return route.fulfill({ json: { items: created ? [{ ...placeholder, public: true }] : [] } });
    return route.fulfill({ json: { items: [] } });
  });
  await page.goto('#/analytics');
  await page.getByTestId('save-top-playlist-btn').click();
  await page.getByTestId('dry-run-confirm').click();
  await expect(page.locator('.toast-stack')).toContainText('No tracks were added');
  expect(writes).toEqual(['POST /v1/me/playlists']);
  await page.reload();
  await page.getByTestId('history-btn').click();
  await page.getByRole('button', { name: 'Undo & Restore' }).click();
  await expect.poll(() => created).toBe(false);
  expect(writes).toEqual(['POST /v1/me/playlists', 'DELETE /v1/me/library']);
});

test('Spotify rankings work during sync and older likes use save dates only', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('soundcheck_token_bundle', JSON.stringify({
    clientId: 'fixture', accessToken: 'fixture', expiresAt: Date.now() + 3600000,
  })));
  let resume!: () => void;
  const pending = new Promise<void>(resolve => { resume = resolve; });
  const topRequests: string[] = [];
  const writes: string[] = [];
  await page.route('https://api.spotify.com/**', async route => {
    const url = new URL(route.request().url());
    if (route.request().method() !== 'GET') writes.push(route.request().method());
    if (url.pathname === '/v1/me') return route.fulfill({ json: { id: 'test' } });
    if (url.pathname.startsWith('/v1/me/top/')) {
      topRequests.push(url.href);
      const type = url.pathname.endsWith('artists') ? 'Artist' : 'Track';
      const range = url.searchParams.get('time_range');
      const items = range === 'medium_term' ? [] : [{
        id: '1'.repeat(22), name: type + ' ' + range + ' ' + 'Long'.repeat(40),
      }];
      return route.fulfill({ json: { items } });
    }
    if (url.pathname === '/v1/me/tracks') {
      await pending;
      const items = Array.from({ length: 8 }, (_, i) => ({
        added_at: i === 0 ? undefined : i === 1 ? '2024-01-02T00:00:00Z' : '2015-12-31T23:59:59Z',
        track: { id: String(i).repeat(22), name: 'Saved song ' + i, album: { release_date: '1999' } },
      }));
      return route.fulfill({ json: { items } });
    }
    if (url.pathname === '/v1/me/player') return route.fulfill({ status: 204 });
    return route.fulfill({ json: { items: [] } });
  });
  await page.goto('#/');
  const ranks = page.getByTestId('spotify-rankings');
  try {
    await expect(ranks).toContainText('Artist long_term');
    await expect(page.getByTestId('live-sync-ribbon')).toBeVisible();
    await expect(page.getByTestId('wizard-launch-deduplicate')).toHaveCount(0);
    await ranks.getByText('6 months').click();
    await expect(ranks).toContainText('No rankings available');
    await ranks.getByText('4 weeks').click();
    await expect(ranks).toContainText('Track short_term');
    await expect(ranks.locator('a[href*="/artist/"]')).toHaveCount(1);
    expect((await new AxeBuilder({ page }).analyze()).violations.map(v => v.id)).toEqual([]);
  } finally {
    resume();
  }
  const likes = page.getByTestId('saved-songs');
  await expect(likes).toBeVisible();
  await expect(page.getByText(/Recent listening is unavailable/)).toBeVisible();
  await expect(page.getByText('Music only')).toHaveCount(0);
  await expect(ranks.getByText('4 weeks')).toHaveAttribute('aria-pressed', 'true');
  await expect(likes.getByRole('combobox')).toHaveValue('2015');
  await likes.getByText('Next').click();
  await expect(likes).toContainText('Saved song 7');
  await likes.getByRole('combobox').selectOption('Unknown date');
  await expect(likes).toContainText('Saved song 0');
  await likes.getByRole('combobox').selectOption('2024');
  await expect(likes).toContainText('Saved song 1');
  await expect(likes).not.toContainText('1999');
  expect((await new AxeBuilder({ page }).include('[data-testid="saved-songs"]').analyze()).violations.map(v => v.id)).toEqual([]);
  await page.getByRole('button', { name: 'Open analytics' }).click();
  await expect(page.getByTestId('range-30d')).toHaveClass(/active/);
  await expect(page.getByText(/Recent listening is unavailable/)).toBeVisible();
  await expect(page.getByText('Biggest day')).toHaveCount(0);
  await expect(page.getByText(/Track short_term/).first()).toBeVisible();
  await expect(page.getByTestId('live-scope-banner')).not.toContainText('ZIP');
  expect(topRequests).toHaveLength(6);
  expect(new Set(topRequests).size).toBe(6);
  expect(writes).toEqual([]);
});

test('discards the Spotify preview when library access fails and recovers on retry', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('soundcheck_token_bundle', JSON.stringify({
    clientId: 'fixture', accessToken: 'fixture', refreshToken: 'fixture', expiresAt: Date.now() + 3600000,
  })));
  let fail = true;
  await page.route('https://api.spotify.com/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/v1/me') return route.fulfill({ json: { id: 'test' } });
    if (path === '/v1/me/top/tracks') return route.fulfill({ json: { items: [{ name: 'First preview', id: '1'.repeat(22) }] } });
    if (path === '/v1/me/tracks' && fail) return route.fulfill({ status: 429, body: 'QUOTA_EXCEEDED' });
    if (path === '/v1/me/player') return route.fulfill({ status: 204 });
    return route.fulfill({ json: { items: [] } });
  });
  await page.goto('#/');
  await expect(page.getByRole('alert')).toContainText('quota');
  await expect(page.getByTestId('spotify-rankings')).toHaveCount(0);
  await expect(page.getByTestId('live-sync-ribbon')).toHaveCount(0);
  fail = false;
  await page.getByText('Retry Spotify sync').click();
  await expect(page.getByTestId('data-mode-pill')).toBeVisible();
  await expect(page.getByTestId('spotify-rankings')).toContainText('First preview');
  await expect(page.getByTestId('saved-songs')).toHaveCount(0);
});

test('removes the live workspace when Spotify rejects a refresh during use', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('soundcheck_token_bundle', JSON.stringify({
    clientId: 'fixture', accessToken: 'fixture', refreshToken: 'fixture', expiresAt: Date.now() + 3600000,
  })));
  let expired = false;
  await page.route('https://accounts.spotify.com/api/token', route => route.fulfill({
    status: 400, json: { error: 'invalid_grant' },
  }));
  await page.route('https://api.spotify.com/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (expired) return route.fulfill({ status: 401 });
    if (path === '/v1/me') return route.fulfill({ json: { id: 'fixture' } });
    if (path === '/v1/me/player') return route.fulfill({ status: 204 });
    return route.fulfill({ json: { items: [] } });
  });
  await page.goto('#/');
  await expect(page.getByTestId('header-signout-btn')).toBeVisible();
  expired = true;
  await page.getByRole('button', { name: 'Refresh library' }).click();
  await expect(page.getByTestId('welcome')).toBeVisible();
  await expect(page.getByTestId('welcome')).toContainText('session expired');
  await expect(page.getByTestId('spotify-rankings')).toHaveCount(0);
  await expect(page.getByTestId('data-mode-pill')).toHaveCount(0);
});

test('defers large playlists and reads every page before enabling comparison', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('soundcheck_token_bundle', JSON.stringify({
    clientId: 'fixture', accessToken: 'fixture', expiresAt: Date.now() + 3600000,
  })));
  const offsets: number[] = [];
  await page.route('https://api.spotify.com/**', async route => {
    const url = new URL(route.request().url());
    const owner = { id: 'test' };
    if (url.pathname === '/v1/me') return route.fulfill({ json: owner });
    if (url.pathname === '/v1/me/playlists') return route.fulfill({ json: { items: [
      { id: 'small', name: 'Empty', owner, items: { total: 0 } },
      { id: 'big', name: 'Box set', owner, items: { total: 201 } },
    ] } });
    if (url.pathname === '/v1/playlists/big/items') {
      const offset = Number(url.searchParams.get('offset'));
      offsets.push(offset);
      const items = Array.from({ length: Math.min(50, 201 - offset) }, (_, i) =>
        ({ item: { uri: 'spotify:track:' + (offset + i), name: 'Title ' + (offset + i) } }));
      url.searchParams.set('offset', String(offset + 50));
      return route.fulfill({ json: { items, total: 201, next: offset < 200 ? url.href : null } });
    }
    if (url.pathname === '/v1/me/player') return route.fulfill({ status: 204 });
    return route.fulfill({ json: { items: [] } });
  });
  await page.goto('#/workbench');
  await page.getByTestId('ux-power-btn').click();
  await page.getByTestId('wb-tab-ops').click();
  const merge = page.getByTestId('merge-playlists-btn');
  await expect(merge).toBeDisabled();
  expect(offsets).toEqual([]);
  await page.getByRole('button', { name: 'Load comparison tracks' }).click();
  await expect(merge).toBeEnabled();
  expect(offsets).toEqual([0, 50, 100, 150, 200]);
  await merge.click();
  await expect(page.getByTestId('dry-run-modal')).toContainText('201 unique items');
  await page.getByTestId('dry-run-cancel').click();
});

// The API below is entirely simulated. Never point this test at a connected browser.
test('re-reads the saved order, persists undo across reloads and never writes outside the chosen playlist', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('soundcheck_token_bundle', JSON.stringify({
      clientId: 'fixture', accessToken: 'fixture', expiresAt: Date.now() + 3600000,
    }));
  });
  const tracks = ['Zulu', 'Alpha', 'Echo'].map((name, i) => ({
    name, id: String(i).repeat(22), uri: 'spotify:track:' + String(i).repeat(22), type: 'track',
    artists: [{ name: 'Test' }], duration_ms: 100000,
  }));
  const original = [tracks[0]!, tracks[1]!, tracks[0]!, tracks[2]!];
  let order = [...original];
  let revision = 1;
  let loseReply = false;
  const writes: string[] = [];
  await page.route('https://api.spotify.com/**', async route => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (req.method() !== 'GET') {
      writes.push(req.method() + ' ' + path);
      if (path !== '/v1/playlists/own/items' || req.method() !== 'PUT') return route.abort();
      const body = req.postDataJSON();
      if (body.uris) order = body.uris.map((uri: string) => tracks.find(track => track.uri === uri)!);
      else {
        const [moved] = order.splice(body.range_start, 1);
        order.splice(body.insert_before > body.range_start ? body.insert_before - 1 : body.insert_before, 0, moved!);
      }
      revision++;
      if (loseReply) {
        loseReply = false;
        return route.abort();
      }
      return route.fulfill({ json: { snapshot_id: String(revision) } });
    }
    if (path === '/v1/me') return route.fulfill({ json: { id: 'fixture', display_name: 'Fixture' } });
    if (path === '/v1/me/playlists') return route.fulfill({ json: { items: [
      { id: 'own', name: 'Practice queue', snapshot_id: String(revision), owner: { id: 'fixture' }, items: { total: order.length } },
      { id: 'other', name: 'Read only', owner: { id: 'other' }, items: { total: 10 } },
    ] } });
    if (path === '/v1/playlists/own/items') return route.fulfill({ json: {
      items: order.map(item => ({ item })), total: order.length,
    } });
    if (path === '/v1/me/player') return route.fulfill({ status: 204 });
    return route.fulfill({ json: { items: [] } });
  });

  const id = (key: string) => page.getByTestId(key);
  const titles = page.locator('.curator-item-row .entity-link');
  const initial = original.map(t => t.name);
  await page.goto('#/');
  await id('wizard-launch-clean-stale').click();
  await expect(id('guided-wizard-modal')).toContainText('Extended Streaming History');
  await expect(id('wizard-next-btn')).toBeDisabled();
  await page.keyboard.press('Escape');
  await page.goto('#/workbench');
  await expect(titles).toHaveText(initial);
  const checkAndUndo = async (expected: string[]) => {
    await id('dry-run-confirm').click();
    await expect(page.locator('.toast-stack')).toContainText('applied');
    await page.reload();
    await expect(titles).toHaveText(expected);
    expect(order.map(t => t.name)).toEqual(expected);
    await id('history-btn').click();
    await page.getByRole('button', { name: 'Undo & Restore' }).click();
    await expect(page.locator('.toast-stack')).toContainText('Undid');
    await page.keyboard.press('Escape');
    await expect(titles).toHaveText(initial);
    expect(order.map(t => t.name)).toEqual(initial);
    await page.reload();
    await expect(titles).toHaveText(initial);
  };
  await page.getByRole('button', { name: 'Move Zulu down' }).first().click();
  await checkAndUndo(['Alpha', 'Zulu', 'Zulu', 'Echo']);
  await page.locator('#wb-sort').selectOption('title');
  await id('save-order-btn').click();
  await checkAndUndo(['Alpha', 'Echo', 'Zulu', 'Zulu']);
  await id('true-shuffle-btn').click();
  const preview = await id('dry-run-modal').locator('.diff-item .truncate:first-child').allTextContents();
  await checkAndUndo(preview.map(text => text.replace(/^.*?#\d+ /, '')));
  await id('wb-tab-cleanup').click();
  await id('dedupe-remove-btn').click();
  await expect(id('dry-run-modal')).toContainText('#3');
  await checkAndUndo(['Zulu', 'Alpha', 'Echo']);
  // Spotify applies this edit, but the browser never hears back.
  loseReply = true;
  await id('wb-tab-cleanup').click();
  await id('dedupe-remove-btn').click();
  await id('dry-run-confirm').click();
  await expect(page.locator('.toast-stack')).toContainText('Partial edit');
  expect(order.map(t => t.name)).toEqual(['Zulu', 'Alpha', 'Echo']);
  await page.reload();
  await id('history-btn').click();
  await page.getByRole('button', { name: 'Undo & Restore' }).click();
  await expect(page.locator('.toast-stack')).toContainText('Undid');
  expect(order.map(t => t.name)).toEqual(initial);
  expect(writes).toEqual(Array(10).fill('PUT /v1/playlists/own/items'));
});
