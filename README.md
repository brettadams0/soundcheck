# Soundcheck

[Open Soundcheck](https://brettadams.ca/soundcheck/) to explore your Spotify listening history, make playlists and review library edits. The welcome screen starts with your own data. Choose **Explore a practice library** to try every tool on sample data. Practice edits, folders and pins stay in memory and disappear on exit or reload. Theme and interface preferences persist.

## Start with Spotify

Sign in to see Spotify’s [top tracks and artists](https://developer.spotify.com/documentation/web-api/reference/get-users-top-artists-and-tracks) while your library loads. Switch between four weeks, six months and about a year. Your choice carries through to Home and Analytics. Spotify supplies rankings without exact play counts. The preview is read-only and uses the same requests as the dashboard.

For older music, **Liked Songs by year** opens at the earliest known save year among up to 2,000 loaded likes. These are [Spotify save dates](https://developer.spotify.com/documentation/web-api/reference/get-users-saved-tracks) in UTC. They cannot establish when you listened to a song. Missing dates stay separate.

### Check a song on mobile

Open **Stats → Tracks**. **Spotify rank** shows your favourites for the selected period. **Recent plays** lists songs from the latest Spotify response, including songs outside those rankings. Counts cover up to 50 recent music plays across all songs. Changing the ranking period cannot extend that sample. “Rank only” means the recording did not appear in the sample.

Tap a song to see its available Spotify rankings and, when reported, the recent count and latest play time. Soundcheck matches the recording by Spotify ID. Repeats at different times count separately. If the recent request fails, use **Retry Spotify sync**.

## Data sources and limits

- **Spotify** supplies saved songs, playlists and podcast progress. Soundcheck requests one page of up to 50 [recent music plays](https://developer.spotify.com/documentation/web-api/reference/get-recently-played) per sync. The period selector changes Spotify’s track and artist rankings only. Missing rankings stay empty. Track lengths and episode resume positions give estimates. Undated podcast progress stays out of the clock and calendar. Episodes with unknown progress are excluded from automatic cleanup. They cannot establish skips, exact podcast play dates or repeat listens. Music links open in Spotify.
- **Import a ZIP or JSON files** from [Spotify privacy settings](https://www.spotify.com/account/privacy/). Extended Streaming History supplies plays. Account data supplies playlist and library files. Select both together to combine them. Each import replaces the browser’s previous archive. An imported track can be used in a playlist without counting as a like. Episode lists can include past plays. Durations, genres and episode completion states can be estimates. Unknown release dates stay unknown.
- **Combine both** by importing history while signed in. In this mode previews apply to the live library. Check that the archive belongs to the signed-in account. Stale-like cleanup requires dated likes and history spanning the chosen window. Live checks also require recent history with Spotify track IDs and an overlapping like. Recent Spotify plays protect songs from removal without extending archive coverage. In the guided cleanup review, uncheck any songs you want to keep.

Guided mode explains each page and steps through changes. Power mode shows page shortcuts, tighter layouts and advanced Workbench tools such as regex, bulk import and playlist comparison. The browser remembers your mode and theme. The interface follows your reduced motion setting.

## Reviewing edits

Inspect all pages of the preview before applying. Local edits stay in this browser. Action History keeps up to 25 recent records across sources. Undo the newest edit first. Live undo restores playlist order or saves removed items again. Spotify can assign new save dates and playlist entry metadata. Cover uploads have no undo. Reimporting a different archive starts a separate local history.

Duplicate checks keep the first matching entry within one playlist. Identical Spotify IDs and matching recording codes count by default. Similar editions by title and artist are opt-in. Live order changes stop on hidden or empty entries, local files or a changed sequence. Soundcheck reads back the resulting order after live playlist edits and undo. Larger edits require several requests, and an interrupted rewrite can leave the playlist shorter until you undo it. Refresh and inspect Action History after an interruption.

## Development

Use Node 22.12 or newer.

```bash
npm ci
npm run dev
npm run typecheck
npm run lint
npm test
npx playwright install chromium
VITE_BASE_PATH=/soundcheck/ npm run build
npm run test:e2e
```

In PowerShell set `$env:VITE_BASE_PATH='/soundcheck/'` before building. Browser tests use isolated fixtures and simulated Spotify endpoints. They cover desktop and mobile, both themes, contrast and accessible names, and layout at 320, 375, 390, 430 and 1440 pixels. The simulated live playlist test checks the saved order after reload and again after undo for moves, sorting, shuffling and deduplication.

## Private archive check

Put your ZIP or JSON files directly in the ignored `local-data/` directory. After the production build, run `npm run check:local`. It skips if there are no files. A fresh browser blocks external requests, imports the archive, opens the six tools and checks pages, tabs, PNG and SVG export. Where data permits, it also opens and cancels Workbench and Podcast previews for clone, shuffle, sort, duplicates, rules, merge, Sonic Bridge, finished episodes and commute queues. It reports timings and empty states without printing personal records or saving screenshots or traces. It never confirms a write. Remove your files when finished. Keep exports, browser profiles, tokens and personal screenshots out of Git.

## Private Spotify playlists

When creating a private Spotify playlist, Soundcheck first requests an empty list named “Soundcheck”. It checks ownership and privacy in both the playlist details and your playlist library before sending the requested name and description. It checks again before adding songs. If verification fails, inspect the empty list in Spotify or undo the partial action from History. Spotify may report a new list as public even after accepting a private creation request.

## Live verification checklist

1. Sign in personally. Check account identity, library counts, chart periods and podcast progress. Initial sync preloads up to eight owned playlists of at most 200 items each. Select larger lists in Workbench to load every page before editing. Sync caps are 2,000 likes, 500 saved episodes, 200 playlists, 200 each of followed artists, shows and albums, and progress lookups for up to 15 shows.
2. Preview stale likes with and without a recent matching archive. Check that the live-only source refuses. Compare saved dates and recent plays for several candidates. Cancel the preview.
3. Use a disposable playlist with repeated tracks, an episode and different editions. Compare the duplicate preview to positions in Spotify. Check read-only handling on a followed playlist. Preview Workbench shuffle, sorting, reorder, recommendations, merge, split and Sonic Bridge.
4. Preview a podcast sweep, commute queue and rule playlist. Compare the selected episodes, remaining time and track rules. Test PNG and SVG downloads privately.
5. Only with the account owner’s explicit approval, apply a test edit on the disposable playlist. Refresh Spotify, verify every position, undo from History, then refresh again. Never use a personal library for a bulk test. Record only pass/fail, timings and redacted symptoms.

## Spotify App Configuration

1. Create an app at [developer.spotify.com/dashboard](https://developer.spotify.com/dashboard).
2. Add Redirect URIs:
   - Production: `https://brettadams.ca/soundcheck/`
   - Local dev: `http://127.0.0.1:5173/` *(Spotify rejects `localhost`)*
3. Add your Client ID as a GitHub Actions Repository Variable (`VITE_SPOTIFY_CLIENT_ID`) under **Settings → Secrets and variables → Actions → Variables**.
