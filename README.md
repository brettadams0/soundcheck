# Soundcheck

**Your Spotify listening tape — decoded, curated, and cleaned.**

Soundcheck is a standalone, 100% client-side Spotify analytics, library cleanup, and podcast management web studio designed for deployment at **`https://brettadams.ca/soundcheck/`**.

## Highlights

- **Triple-Mode Unified Data Architecture**
  - **Mode A — Interactive Demo Studio (Instant Default):** Deterministic 2022–2026 listening archive (4,680+ music & podcast streams, 230+ Liked Songs with stale/exact/ISRC/fuzzy dupes/orphans/unavailable/high-skip tracks, 12 playlists including read-only, mixed music+podcast, and local files, 16 followed shows, and 48 saved episodes with `resume_point` states).
  - **Mode B — Local Export Analyzer (Unlimited Public Visitors):** Drag-and-drop Spotify `my_spotify_data.zip` or JSON files (`Streaming_History_Audio/Video_*.json`, `endsong_*.json`, `StreamingHistory_music/podcast_*.json`, `YourLibrary.json`, `Playlist*.json`, `Marquee.json`, `Inferences.json`). Parsed off-main-thread via `fflate` Web Worker, with **strict PII stripping** (`ip_addr`, `ip_addr_decrypted`, `user_agent_decrypted`, `username`) before persisting to IndexedDB (`soundcheckDB`), overlap deduplication, and the verified 2015–2022 `skipped` heuristic.
  - **Mode C — Live Spotify Account (PKCE S256 + Guided BYO Client ID):** RFC 7636 PKCE (`S256`) at the canonical root redirect URI (`https://brettadams.ca/soundcheck/` in production, `http://127.0.0.1:5173/` locally — never `localhost`). Supports `VITE_SPOTIFY_CLIENT_ID` and user-entered BYO Client ID in `localStorage` with clear HTTP 403 allowlist fallback UX.
- **December 2026 Spotify Web API Personal Tier Compliance**
  - Zero calls to deprecated endpoints (`/audio-features`, `/audio-analysis`, `/recommendations`, `/artists/{id}/related-artists`, `/browse/featured-playlists`, `/browse/categories`, `/playlists/{id}/tracks`, `/users/{id}/playlists`, legacy `PUT/DELETE /me/tracks|albums|shows|episodes|following`).
  - Uses Unified Library (`PUT/DELETE /v1/me/library?uris=` & `GET /v1/me/library/contains?uris=`, chunked `<= 40`), `POST /v1/me/playlists`, `/v1/playlists/{id}/items?additional_types=track,episode` with defensive `entry.item ?? entry.track`, `/v1/search` capped at `limit=10`, immutable `account_id`, safe `204 No Content` handling on `/v1/me/player`, and burst `429` vs hard `QUOTA_EXCEEDED` `429` differentiation.
- **Two-Speed UX:** Effortless **Guided Mode** by default (with 6 plain-English 3-step Quick Action Wizards) plus a persistent **Power Mode** toggle unlocking regex smart rules, playlist diff/merge/split, and Sonic Bridge interpolation.
- **Universal Safety Net:** Every write operation previews an exact **Dry-Run Diff Modal**, captures a full restore snapshot, logs to **Action History**, and supports **1-click Undo / Restore**.
- **Equal First-Class Parity for Music & Podcasts:** Dedicated Podcast Studio with `Your Episodes` Batch Sweeper, Show-Grouped Backlog Pivot, Dormant Show Manager, Commute Duration Packer (exact remaining time using `resume_point`), and Podcast Completion/Burn-Down Analytics.
- **Editorial Hi-Fi Visual System (Vanilla CSS):** Dual **Liner Paper** (light) & **Studio Tape** (dark) themes, `Instrument Serif` + `Plus Jakarta Sans` + `JetBrains Mono`, WCAG AA contrast, reduced-motion safety, and deterministic offline SVG sleeve art.
- **Share Studio & Zero-Server Compatibility:** 5 print-ready artifact templates (Thermal Receipt, 6-Tier Iceberg, Vinyl Liner Notes, Cover Grid 3×3/4×4/5×5, Festival Poster) × 4 themes × 3 aspect ratios with CORS-safe 2x PNG & SVG export, 6-slide Mini-Wrapped Story Deck, and zero-server `SC1-` Taste Code compatibility + 1-click Blend playlist builder.

## Local Development

```bash
npm install
npm run dev          # Serves at http://127.0.0.1:5173/ (Spotify loopback compliant)
npm run typecheck    # Strict TypeScript check
npm run lint         # ESLint check
npm test             # Vitest unit test suite
VITE_BASE_PATH=/soundcheck/ npm run build
npm run test:e2e     # Playwright E2E suite (desktop + 375px mobile)
```

## Deploying to `https://brettadams.ca/soundcheck/`

1. Keep this repository private while iterating; when ready to publish on `brettadams.ca` (GitHub Pages user site `brettadams0.github.io`), flip the repository to public (or enable GitHub Pages on a Pro plan) and set **Settings → Pages → Source: GitHub Actions**.
2. Push to `main` — `.github/workflows/deploy.yml` builds with `VITE_BASE_PATH=/soundcheck/`, generates `dist/404.html`, and deploys automatically.
3. Optional: add `https://brettadams.ca/soundcheck/` and `http://127.0.0.1:5173/` as Redirect URIs in your Spotify Developer Dashboard app, or let visitors supply their own BYO Client ID in `#/data`.
