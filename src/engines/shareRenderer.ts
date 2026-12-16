import type { AnalyticsSummary } from './analyticsEngine';
import type { AudioPersona } from './personaEngine';
import { formatDurationMs, formatMinutesHuman } from '../utils/format';
import { hashString } from '../utils/prng';
import { generateSleeveInnerSvg } from '../utils/sleeveArt';

export type ShareTemplateId = 'receipt' | 'iceberg' | 'vinyl' | 'grid' | 'festival';
export type ShareThemeId = 'paper' | 'tape' | 'thermal' | 'cobalt';
export type ShareAspectId = '4:5' | '9:16' | '1:1';

export interface ShareRenderOptions {
  template: ShareTemplateId;
  theme: ShareThemeId;
  aspect: ShareAspectId;
  gridSize: 3 | 4 | 5;
  displayName: string;
}

interface Palette {
  bg: string;
  panel: string;
  ink: string;
  muted: string;
  accent: string;
  secondary: string;
  border: string;
}

const PALETTES: Record<ShareThemeId, Palette> = {
  paper: {
    bg: '#F6F3EC',
    panel: '#FFFDF9',
    ink: '#1A1917',
    muted: '#635D54',
    accent: '#E04F26',
    secondary: '#1B7A78',
    border: '#D9D0C1',
  },
  tape: {
    bg: '#171614',
    panel: '#22201D',
    ink: '#F3EFE6',
    muted: '#A19A8E',
    accent: '#F0643C',
    secondary: '#2FA8A4',
    border: '#3A3630',
  },
  thermal: {
    bg: '#FAF8F2',
    panel: '#FFFFFF',
    ink: '#1C1B19',
    muted: '#5E5B55',
    accent: '#1C1B19',
    secondary: '#4B4842',
    border: '#D4D0C5',
  },
  cobalt: {
    bg: '#102A2C',
    panel: '#163739',
    ink: '#F5F1E8',
    muted: '#9EC2C0',
    accent: '#E5A93C',
    secondary: '#3EB4AF',
    border: '#254F52',
  },
};

export function getAspectDimensions(aspect: ShareAspectId): { width: number; height: number } {
  if (aspect === '9:16') return { width: 540, height: 960 };
  if (aspect === '1:1') return { width: 640, height: 640 };
  return { width: 560, height: 700 }; // 4:5
}

function esc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function trunc(s: string, max: number): string {
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

export function renderShareSvg(
  analytics: AnalyticsSummary,
  persona: AudioPersona,
  opts: ShareRenderOptions,
): string {
  const { width, height } = getAspectDimensions(opts.aspect);
  const p = PALETTES[opts.theme];
  const pad = 34;

  let body = '';

  if (opts.template === 'receipt') {
    const items = analytics.topTracks.slice(0, opts.aspect === '9:16' ? 12 : 8);
    const totalMins = items.reduce((a, t) => a + t.minutes, 0);
    const rows = items
      .map((item, idx) => {
        const y = 196 + idx * 34;
        return `
          <text x="${pad + 8}" y="${y}" font-family="monospace" font-size="13" fill="${p.ink}">${String(idx + 1).padStart(2, '0')}  ${esc(trunc(item.name.toUpperCase(), 24))}</text>
          <text x="${width - pad - 8}" y="${y}" text-anchor="end" font-family="monospace" font-size="13" fill="${p.ink}">${Math.round(item.minutes)}m</text>
          <text x="${pad + 34}" y="${y + 13}" font-family="monospace" font-size="10" fill="${p.muted}">${esc(trunc(item.subtitle, 30))} · ${item.streams}x</text>
        `;
      })
      .join('');

    const footerY = height - 110;
    const totalStr = formatMinutesHuman(analytics.totalMinutes);
    const barcodeCount = Math.floor((width - pad * 2 - 40) / 9);
    const barcodeStartX = Math.round((width - barcodeCount * 9) / 2);
    const barcodeBars = Array.from({ length: barcodeCount }, (_, i) => {
      const h = hashString(`${opts.displayName}:${i}`);
      const w = (h % 3) + 1.5;
      return `<rect x="${barcodeStartX + i * 9}" y="${footerY + 46}" width="${w}" height="28" fill="${p.ink}" opacity="0.85"/>`;
    }).join('');

    body = `
      <rect x="${pad - 6}" y="${pad - 6}" width="${width - (pad - 6) * 2}" height="${height - (pad - 6) * 2}" rx="4" fill="${p.panel}" stroke="${p.border}"/>
      <text x="${width / 2}" y="76" text-anchor="middle" font-family="Georgia, serif" font-size="30" fill="${p.ink}">SOUNDCHECK</text>
      <text x="${width / 2}" y="98" text-anchor="middle" font-family="monospace" font-size="11" letter-spacing="2" fill="${p.muted}">LISTENING TAPE RECEIPT · ${esc(opts.displayName.toUpperCase())}</text>
      <line x1="${pad + 8}" y1="118" x2="${width - pad - 8}" y2="118" stroke="${p.border}" stroke-dasharray="4 4"/>
      <text x="${pad + 8}" y="140" font-family="monospace" font-size="11" fill="${p.muted}">QTY  ITEM</text>
      <text x="${width - pad - 8}" y="140" text-anchor="end" font-family="monospace" font-size="11" fill="${p.muted}">TIME</text>
      <line x1="${pad + 8}" y1="154" x2="${width - pad - 8}" y2="154" stroke="${p.border}"/>
      ${rows}
      <line x1="${pad + 8}" y1="${footerY - 12}" x2="${width - pad - 8}" y2="${footerY - 12}" stroke="${p.border}" stroke-dasharray="4 4"/>
      <text x="${pad + 8}" y="${footerY + 10}" font-family="monospace" font-size="12.5" font-weight="700" fill="${p.ink}">TOTAL (${analytics.totalStreams.toLocaleString()} PLAYS)</text>
      <text x="${width - pad - 8}" y="${footerY + 10}" text-anchor="end" font-family="monospace" font-size="12.5" font-weight="700" fill="${p.accent}">${esc(totalStr)}</text>
      <text x="${pad + 8}" y="${footerY + 28}" font-family="monospace" font-size="10" fill="${p.muted}">TOP ${items.length}: ${Math.round(totalMins)}m · MUS ${analytics.musicSharePct}% / POD ${analytics.podcastSharePct}% · OBSCURITY ${analytics.obscurityIndex}</text>
      ${barcodeBars}
    `;
  } else if (opts.template === 'iceberg') {
    const tierH = Math.floor((height - 170) / 6);
    const shelves = analytics.iceberg
      .map((tier, idx) => {
        const y = 118 + idx * tierH;
        const opacity = 0.08 + idx * 0.1;
        const names = tier.artists.slice(0, 5).map((a) => a.name).join('  ·  ') || '—';
        return `
          <rect x="${pad}" y="${y}" width="${width - pad * 2}" height="${tierH - 8}" rx="6" fill="${p.secondary}" fill-opacity="${opacity}" stroke="${p.border}"/>
          <text x="${pad + 14}" y="${y + 20}" font-family="monospace" font-size="10" letter-spacing="1" fill="${p.muted}">${esc(tier.label.toUpperCase())}</text>
          <text x="${width - pad - 14}" y="${y + 20}" text-anchor="end" font-family="monospace" font-size="10" fill="${p.muted}">${esc(tier.depthRange)}</text>
          <text x="${pad + 14}" y="${y + 44}" font-family="Georgia, serif" font-size="18" fill="${p.ink}">${esc(trunc(names, 54))}</text>
        `;
      })
      .join('');

    body = `
      <text x="${pad}" y="62" font-family="Georgia, serif" font-size="34" fill="${p.ink}">The Listening Iceberg</text>
      <text x="${pad}" y="86" font-family="monospace" font-size="11" fill="${p.muted}">${esc(opts.displayName)} · OBSCURITY INDEX ${analytics.obscurityIndex}/100 · SOUNDCHECK</text>
      ${shelves}
    `;
  } else if (opts.template === 'vinyl') {
    const sideA = analytics.topTracks.slice(0, 5);
    const sideB = analytics.topShows.slice(0, 4);
    const sideARows = sideA
      .map(
        (t, i) => `
        <text x="${pad + 14}" y="${262 + i * 28}" font-family="monospace" font-size="12" fill="${p.ink}">A${i + 1}  ${esc(trunc(t.name, 26))}</text>
        <text x="${width - pad - 14}" y="${262 + i * 28}" text-anchor="end" font-family="monospace" font-size="11" fill="${p.muted}">${esc(trunc(t.subtitle, 16))} · ${Math.round(t.minutes)}m</text>
      `,
      )
      .join('');
    const sideBRows = sideB
      .map(
        (s, i) => `
        <text x="${pad + 14}" y="${452 + i * 28}" font-family="monospace" font-size="12" fill="${p.ink}">B${i + 1}  ${esc(trunc(s.name, 28))}</text>
        <text x="${width - pad - 14}" y="${452 + i * 28}" text-anchor="end" font-family="monospace" font-size="11" fill="${p.secondary}">${Math.round(s.minutes)}m</text>
      `,
      )
      .join('');

    body = `
      <rect x="${pad}" y="${pad}" width="${width - pad * 2}" height="${height - pad * 2}" rx="8" fill="${p.panel}" stroke="${p.border}"/>
      <circle cx="${width - pad - 56}" cy="${pad + 56}" r="36" fill="${p.ink}"/>
      <circle cx="${width - pad - 56}" cy="${pad + 56}" r="14" fill="${p.accent}"/>
      <circle cx="${width - pad - 56}" cy="${pad + 56}" r="4" fill="${p.panel}"/>
      <text x="${pad + 18}" y="${pad + 42}" font-family="monospace" font-size="10.5" letter-spacing="1.4" fill="${p.muted}">LINER NOTES · CAT NO. SC-2026</text>
      <text x="${pad + 18}" y="${pad + 82}" font-family="Georgia, serif" font-size="30" fill="${p.ink}">${esc(trunc(persona.archetype, 30))}</text>
      <text x="${pad + 18}" y="${pad + 108}" font-family="sans-serif" font-size="12.5" fill="${p.muted}">${esc(trunc(persona.tagline, 56))}</text>
      <line x1="${pad + 14}" y1="${pad + 132}" x2="${width - pad - 14}" y2="${pad + 132}" stroke="${p.border}"/>
      <text x="${pad + 14}" y="232" font-family="monospace" font-size="11" font-weight="700" fill="${p.accent}">SIDE A — HEAVY ROTATION MUSIC (${analytics.musicSharePct}%)</text>
      ${sideARows}
      <line x1="${pad + 14}" y1="410" x2="${width - pad - 14}" y2="410" stroke="${p.border}"/>
      <text x="${pad + 14}" y="432" font-family="monospace" font-size="11" font-weight="700" fill="${p.secondary}">SIDE B — PODCAST COMPANIONS (${analytics.podcastSharePct}%)</text>
      ${sideBRows}
      <text x="${pad + 14}" y="${height - pad - 18}" font-family="monospace" font-size="10.5" fill="${p.muted}">LISTENING AGE ${analytics.listeningAge} · ${analytics.chronotype.label.toUpperCase()} · BRETTADAMS.CA/SOUNDCHECK</text>
    `;
  } else if (opts.template === 'grid') {
    const n = opts.gridSize;
    const albums = [...analytics.topAlbums, ...analytics.topShows].slice(0, n * n);
    const gridArea = Math.min(width - pad * 2, height - 156);
    const gap = 8;
    const cell = Math.floor((gridArea - gap * (n - 1)) / n);
    const startX = Math.round((width - (cell * n + gap * (n - 1))) / 2);
    const startY = 104;

    const clipDefs = Array.from({ length: n * n }, (_, idx) => {
      const col = idx % n;
      const row = Math.floor(idx / n);
      const x = startX + col * (cell + gap);
      const y = startY + row * (cell + gap);
      return `<clipPath id="sc-cell-${idx}"><rect x="${x}" y="${y}" width="${cell}" height="${cell}" rx="4"/></clipPath>`;
    }).join('');

    const cells = Array.from({ length: n * n }, (_, idx) => {
      const col = idx % n;
      const row = Math.floor(idx / n);
      const x = startX + col * (cell + gap);
      const y = startY + row * (cell + gap);
      const item = albums[idx];
      const seed = item?.seed ?? `grid_slot_${idx}`;
      const rawName = item?.name ?? `Cut #${idx + 1}`;
      const kind = item?.kind ?? 'music';
      const label = trunc(rawName, n >= 5 ? 11 : n === 4 ? 14 : 18);
      const sleeveInner = generateSleeveInnerSvg(seed, rawName, kind);
      const captionH = n >= 5 ? 20 : 24;

      return `
        <g clip-path="url(#sc-cell-${idx})" data-sleeve-tile="${idx}">
          <svg x="${x}" y="${y}" width="${cell}" height="${cell}" viewBox="0 0 128 128" preserveAspectRatio="xMidYMid slice">
            ${sleeveInner}
          </svg>
          <rect x="${x}" y="${y + cell - captionH}" width="${cell}" height="${captionH}" fill="#171614" opacity="0.78"/>
          <text x="${x + 7}" y="${y + cell - (n >= 5 ? 6 : 8)}" font-family="monospace" font-size="${n >= 5 ? 8.5 : 10}" font-weight="600" fill="#FFFDF9">${esc(label)}</text>
        </g>
        <rect x="${x}" y="${y}" width="${cell}" height="${cell}" rx="4" fill="none" stroke="${p.border}" stroke-width="1"/>
      `;
    }).join('');

    body = `
      <defs>${clipDefs}</defs>
      <text x="${pad}" y="58" font-family="Georgia, serif" font-size="32" fill="${p.ink}">${n}×${n} Rotation Sleeve Grid</text>
      <text x="${pad}" y="82" font-family="monospace" font-size="11" fill="${p.muted}">${esc(opts.displayName)} · ${formatMinutesHuman(analytics.totalMinutes).toUpperCase()} · SOUNDCHECK</text>
      ${cells}
      <text x="${pad}" y="${height - pad + 4}" font-family="monospace" font-size="10" fill="${p.muted}">CUSTOM MID-CENTURY SLEEVES · BRETTADAMS.CA/SOUNDCHECK</text>
    `;
  } else {
    // Festival Poster
    const headliners = analytics.topArtists.slice(0, 3).map((a) => a.name.toUpperCase());
    const subliners = analytics.topArtists.slice(3, 9).map((a) => a.name);
    const deepCuts = analytics.topArtists.slice(9, 15).map((a) => a.name);
    const podcastStage = analytics.topShows.slice(0, 5).map((s) => s.name);

    body = `
      <rect x="${pad - 4}" y="${pad - 4}" width="${width - (pad - 4) * 2}" height="${height - (pad - 4) * 2}" rx="8" fill="${p.panel}" stroke="${p.border}"/>
      <text x="${width / 2}" y="82" text-anchor="middle" font-family="monospace" font-size="11" letter-spacing="3" fill="${p.accent}">SOUNDCHECK PRESENTS · DEC 2026</text>
      <text x="${width / 2}" y="132" text-anchor="middle" font-family="Georgia, serif" font-size="44" fill="${p.ink}">TAPE FEST</text>
      <text x="${width / 2}" y="156" text-anchor="middle" font-family="monospace" font-size="11" fill="${p.muted}">CURATED BY ${esc(opts.displayName.toUpperCase())} · OBSCURITY ${analytics.obscurityIndex}/100</text>
      <line x1="${pad + 36}" y1="178" x2="${width - pad - 36}" y2="178" stroke="${p.border}"/>

      <text x="${width / 2}" y="220" text-anchor="middle" font-family="monospace" font-size="10.5" letter-spacing="2" fill="${p.muted}">MAIN STAGE HEADLINERS</text>
      <text x="${width / 2}" y="262" text-anchor="middle" font-family="Georgia, serif" font-size="30" fill="${p.ink}">${esc(headliners[0] ?? 'KHRUANGBIN')}</text>
      <text x="${width / 2}" y="298" text-anchor="middle" font-family="Georgia, serif" font-size="25" fill="${p.accent}">${esc(headliners.slice(1).join('   •   '))}</text>

      <text x="${width / 2}" y="350" text-anchor="middle" font-family="monospace" font-size="10.5" letter-spacing="2" fill="${p.muted}">SUNSET &amp; TWILIGHT SETS</text>
      <text x="${width / 2}" y="382" text-anchor="middle" font-family="sans-serif" font-size="15" font-weight="600" fill="${p.ink}">${esc(subliners.slice(0, 3).join('  ·  '))}</text>
      <text x="${width / 2}" y="408" text-anchor="middle" font-family="sans-serif" font-size="14" fill="${p.ink}">${esc(subliners.slice(3, 6).join('  ·  '))}</text>
      <text x="${width / 2}" y="438" text-anchor="middle" font-family="monospace" font-size="11.5" fill="${p.muted}">${esc(deepCuts.join('  /  '))}</text>

      <line x1="${pad + 36}" y1="474" x2="${width - pad - 36}" y2="474" stroke="${p.border}"/>
      <text x="${width / 2}" y="506" text-anchor="middle" font-family="monospace" font-size="10.5" letter-spacing="2" fill="${p.secondary}">SPOKEN WORD &amp; PODCAST TENT</text>
      <text x="${width / 2}" y="538" text-anchor="middle" font-family="Georgia, serif" font-size="20" fill="${p.ink}">${esc(podcastStage.slice(0, 3).join('  ·  '))}</text>
      <text x="${width / 2}" y="566" text-anchor="middle" font-family="sans-serif" font-size="13" fill="${p.muted}">${esc(podcastStage.slice(3, 5).join('  ·  '))}</text>

      <text x="${width / 2}" y="${height - pad - 18}" text-anchor="middle" font-family="monospace" font-size="10" fill="${p.muted}">PASS LENGTH ${formatDurationMs(analytics.totalMinutes * 60_000)} · SOUNDCHECK STUDIO</text>
    `;
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">
    <rect width="${width}" height="${height}" fill="${p.bg}"/>
    ${body}
  </svg>`;
}

/**
 * Renders any generated SVG string cleanly to a 2x Hi-DPI PNG Blob via HTML Canvas.
 * 100% client-side, zero cross-origin tainted canvas risk.
 */
export async function exportSvgTo2xPngBlob(svgMarkup: string, width: number, height: number): Promise<Blob> {
  const scale = 2;
  const canvas = document.createElement('canvas');
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable.');

  const svgBlob = new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(svgBlob);

  try {
    await new Promise<void>((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        ctx.scale(scale, scale);
        ctx.drawImage(img, 0, 0, width, height);
        resolve();
      };
      img.onerror = () => reject(new Error('Failed to rasterize SVG artifact.'));
      img.src = url;
    });

    const pngBlob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!pngBlob) throw new Error('PNG export failed.');
    return pngBlob;
  } finally {
    URL.revokeObjectURL(url);
  }
}
