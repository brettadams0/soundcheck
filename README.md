# Soundcheck

Connect your Spotify account or drop a data export to inspect listening habits, deduplicate playlists, and clear podcast backlogs. Every edit previews a diff and keeps a one-click undo snapshot.

Live at **`https://brettadams.ca/soundcheck/`**.

## What it does

- **Live Spotify OAuth (PKCE S256):** One-click sign-in with automatic refresh-token rotation and persistent sessions. Hydrates your profile, liked songs, playlists, saved albums, followed artists/shows, saved episodes, recently played history, and top tracks/artists (`short_term`, `medium_term`, `long_term`), plus live currently-playing state.
- **Local Export ZIP & Hybrid Mode:** Drop `my_spotify_data.zip` or Extended Streaming History JSON files directly in the browser. Parsed in an `fflate` Web Worker with automatic PII stripping (`ip_addr`, `ip_addr_decrypted`, `user_agent_decrypted`, `username`) before IndexedDB storage. Pair an export ZIP with a live Spotify session to combine multi-year skip/heatmap history with live library mutations.
- **Built-in Sample Library:** Boots immediately with a 2022–2026 sample archive so anyone can try every chart, cleanup tool, and dry-run diff without signing in.
- **Universal Write Safety:** Every playlist or library edit previews an exact dry-run diff, captures a restore snapshot, logs to Action History, and supports one-click undo (restoring liked tracks, saved episodes, shows, artists, albums, and playlist items/order).
- **Music & Podcast Parity:** Dedicated Podcast Studio with resume-point-aware Batch Sweeper, Show Backlog grouping, Dormant Show audit, and Commute Duration Packer alongside full playlist curation, 3-layer deduplication (Exact URI / ISRC / Fuzzy), Smart Rules, and Sonic Bridge.
- **Share Studio:** Five templates (Receipt, Iceberg, Vinyl Liner Notes, Cover Grid, Festival Poster) with CORS-safe 2x PNG and SVG export, a 6-slide summary deck, and client-side Taste Code comparison.
- **December 2026 Spotify Web API Compliant:** Uses active Unified Library (`/v1/me/library?uris=`), `/v1/me/playlists`, `/v1/playlists/{id}/items?additional_types=track,episode`, `/v1/me/player/recently-played`, `/v1/me/top/{tracks,artists}`, `/v1/search` (`limit=10`), and safe `204` / `429` handling. Zero deprecated endpoints.

## Local Development

```bash
npm ci
npm run dev          # Serves at http://127.0.0.1:5173/ (Spotify loopback rule)
npm run typecheck    # Strict TypeScript check
npm run lint         # ESLint check
npm test             # Vitest unit tests
VITE_BASE_PATH=/soundcheck/ npm run build
npm run test:e2e     # Playwright E2E suite (Desktop 1440×900 + Mobile 375×812)
```

## Spotify App Configuration

1. Create an app at [developer.spotify.com/dashboard](https://developer.spotify.com/dashboard).
2. Add Redirect URIs:
   - Production: `https://brettadams.ca/soundcheck/`
   - Local dev: `http://127.0.0.1:5173/` *(Spotify rejects `localhost`)*
3. Add your Client ID as a GitHub Actions Repository Variable (`VITE_SPOTIFY_CLIENT_ID`) under **Settings → Secrets and variables → Actions → Variables**.
