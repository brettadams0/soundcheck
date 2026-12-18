import { test, expect } from '@playwright/test';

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
  expect(writes).toEqual(Array(8).fill('PUT /v1/playlists/own/items'));
});
