import { hashString, createPrng } from './prng';

/**
 * Generates deterministic, editorial mid-century record sleeve SVG data URIs.
 * Completely offline, CORS-safe for 2x Canvas PNG export, zero broken placeholder URLs.
 */

const MUSIC_PALETTES: readonly [string, string, string, string][] = [
  ['#1E1C19', '#E04F26', '#F4EFE4', '#C88A1E'],
  ['#2A241E', '#D15B2E', '#EFE8DA', '#6D7F68'],
  ['#F2ECE0', '#1A1917', '#E04F26', '#C88A1E'],
  ['#1B2A29', '#E04F26', '#F3EDE0', '#2FA8A4'],
  ['#2E2622', '#C88A1E', '#F6F1E6', '#A6462A'],
  ['#EBE3D3', '#23201D', '#B84422', '#526B5C'],
  ['#202328', '#E06738', '#F2EDE2', '#B5893D'],
];

const PODCAST_PALETTES: readonly [string, string, string, string][] = [
  ['#123131', '#2FA8A4', '#F3EFE6', '#E5A93C'],
  ['#1B4342', '#F3EFE6', '#C88A1E', '#7AC4C0'],
  ['#ECE7DC', '#1B7A78', '#1A1917', '#C88A1E'],
  ['#1A262A', '#3EB4AF', '#EFEAE0', '#D96B38'],
  ['#223532', '#D99E30', '#F5F1E8', '#2FA8A4'],
];

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function generateSleeveInnerSvg(
  seed: string,
  label: string,
  kind: 'music' | 'podcast' = 'music',
): string {
  const hash = hashString(`${kind}:${seed}`);
  const rng = createPrng(hash);
  const palettes = kind === 'podcast' ? PODCAST_PALETTES : MUSIC_PALETTES;
  const [bg, p1, p2, p3] = palettes[hash % palettes.length]!;
  const motif = hash % 5;

  const initials = label
    .replace(/[^a-zA-Z0-9\s]/g, '')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('') || 'SC';

  let artwork = '';
  if (motif === 0) {
    // Concentric hi-fi vinyl grooves
    const cx = 64 + Math.round((rng() - 0.5) * 18);
    const cy = 64 + Math.round((rng() - 0.5) * 18);
    artwork = `
      <circle cx="${cx}" cy="${cy}" r="50" fill="${p1}" opacity="0.92"/>
      <circle cx="${cx}" cy="${cy}" r="34" fill="none" stroke="${p2}" stroke-width="2.5" opacity="0.7"/>
      <circle cx="${cx}" cy="${cy}" r="18" fill="${p3}"/>
      <circle cx="${cx}" cy="${cy}" r="5" fill="${bg}"/>
    `;
  } else if (motif === 1) {
    // Swiss split blocks + tone arm
    const split = 44 + Math.round(rng() * 34);
    artwork = `
      <rect x="0" y="0" width="${split}" height="128" fill="${p1}"/>
      <circle cx="${split}" cy="64" r="28" fill="${p3}"/>
      <rect x="${split + 14}" y="22" width="42" height="10" fill="${p2}"/>
      <rect x="${split + 14}" y="38" width="28" height="6" fill="${p2}" opacity="0.6"/>
    `;
  } else if (motif === 2) {
    // Cassette reel dual circles
    artwork = `
      <rect x="14" y="28" width="100" height="72" rx="8" fill="${p2}" opacity="0.14" stroke="${p2}" stroke-width="2"/>
      <circle cx="44" cy="64" r="16" fill="${p1}"/>
      <circle cx="84" cy="64" r="16" fill="${p3}"/>
      <circle cx="44" cy="64" r="5" fill="${bg}"/>
      <circle cx="84" cy="64" r="5" fill="${bg}"/>
      <line x1="44" y1="80" x2="84" y2="80" stroke="${p2}" stroke-width="2.5"/>
    `;
  } else if (motif === 3) {
    // Bauhaus frequency bars
    const bars = [26, 54, 78, 44, 68, 36].map((h, idx) => {
      const x = 18 + idx * 16;
      const fill = idx % 2 === 0 ? p1 : idx === 3 ? p3 : p2;
      return `<rect x="${x}" y="${108 - h}" width="11" height="${h}" rx="2" fill="${fill}" opacity="${idx === 4 ? 0.75 : 0.95}"/>`;
    });
    artwork = bars.join('');
  } else {
    // Editorial arch + horizon
    artwork = `
      <path d="M20 112 V56 A44 44 0 0 1 108 56 V112 Z" fill="${p1}"/>
      <circle cx="64" cy="56" r="20" fill="${p2}"/>
      <rect x="0" y="96" width="128" height="32" fill="${p3}" opacity="0.88"/>
    `;
  }

  return `
    <rect width="128" height="128" fill="${bg}"/>
    ${artwork}
    <rect x="8" y="8" width="28" height="18" rx="3" fill="${bg}" opacity="0.82"/>
    <text x="22" y="21" text-anchor="middle" font-family="monospace" font-size="10" font-weight="700" fill="${p2}">${escapeXml(initials)}</text>
  `;
}

export function generateSleeveSvg(
  seed: string,
  label: string,
  kind: 'music' | 'podcast' = 'music',
): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" width="128" height="128">${generateSleeveInnerSvg(seed, label, kind)}</svg>`;
}

export function generateSleeveDataUrl(
  seed: string,
  label: string,
  kind: 'music' | 'podcast' = 'music',
): string {
  const svg = generateSleeveSvg(seed, label, kind);
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
