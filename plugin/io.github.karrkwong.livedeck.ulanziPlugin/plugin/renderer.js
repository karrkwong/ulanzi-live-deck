/**
 * Pure-SVG renderer for Ulanzi Live Deck:
 * - Metric Card (200x200 Keypad & Encoder)
 * - Wide Progress Strip (458x196 for D200X SmallViewMode 2)
 */

const BG = '#12151D';
const BORDER = '#262C3A';
const TRACK = '#242936';
const TEXT = '#F8FAFC';
const MUTED = '#94A3B8';
const FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif";

export const THEMES = {
  midnight: ['#4285F4', '#6366F1', '#A78BFA'],
  ocean: ['#06B6D4', '#38BDF8', '#3B82F6'],
  emerald: ['#10B981', '#3ECF6B', '#34D399'],
  amber: ['#F59E0B', '#F97316', '#EF4444'],
};

const STATE_DOT_COLOR = {
  idle: '#4B5563',
  running: '#38BDF8',
  alert: '#F59E0B',
  done: '#3ECF6B',
  error: '#EF4444',
};

function escapeXml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function toDataUrl(svg) {
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
}

function themeStops(themeName) {
  return THEMES[themeName] || THEMES.midnight;
}

function heroFontSize(str, base = 52) {
  const len = String(str ?? '').length;
  if (len <= 4) return base;
  if (len <= 6) return Math.round(base * 0.80);
  if (len <= 8) return Math.round(base * 0.62);
  return Math.round(base * 0.48);
}

function wideHeroFontSize(str) {
  const len = String(str ?? '').length;
  if (len <= 5) return 54;
  if (len <= 8) return 44;
  if (len <= 11) return 34;
  return 26;
}

export function renderMetricCard(data = {}, opts = {}) {
  const SIZE = 200;
  const encoder = Boolean(opts.encoder);
  const stops = themeStops(opts.theme);
  const title = String(data.title || 'LIVE METRIC').toUpperCase().slice(0, 14);
  const value = String(data.value ?? '--').slice(0, 12);
  const subLeft = String(data.subLeft ?? '').slice(0, 16);
  const subRight = String(data.subRight ?? '').slice(0, 16);
  const pct = data.percent === null || data.percent === undefined
    ? null
    : Math.max(0, Math.min(100, Math.round(Number(data.percent) || 0)));
  const status = String(data.status || 'idle');
  const dotColor = STATE_DOT_COLOR[status] || STATE_DOT_COLOR.idle;
  const accent = data.color || stops[0];

  const fSize = heroFontSize(value, 52);
  const heroY = pct !== null ? 108 : 118;
  const barW = pct !== null ? Math.max(pct > 0 ? 10 : 0, Math.round((156 * pct) / 100)) : 0;

  const shell = encoder
    ? [
        `<defs>`,
        `<linearGradient id="mg" x1="0%" y1="0%" x2="100%" y2="0%">`,
        `<stop offset="0%" stop-color="${stops[0]}"/>`,
        `<stop offset="55%" stop-color="${stops[1]}"/>`,
        `<stop offset="100%" stop-color="${stops[2]}"/>`,
        `</linearGradient>`,
        `<clipPath id="mc"><rect x="2" y="2" width="196" height="196" rx="20"/></clipPath>`,
        `</defs>`,
        `<g clip-path="url(#mc)">`,
        `<rect x="2" y="2" width="196" height="196" rx="20" fill="${BG}"/>`,
        `<rect x="2" y="2" width="196" height="8" fill="url(#mg)"/>`,
        `</g>`,
      ]
    : [
        `<defs>`,
        `<linearGradient id="mg" x1="0%" y1="0%" x2="100%" y2="0%">`,
        `<stop offset="0%" stop-color="${stops[0]}"/>`,
        `<stop offset="55%" stop-color="${stops[1]}"/>`,
        `<stop offset="100%" stop-color="${stops[2]}"/>`,
        `</linearGradient>`,
        `<clipPath id="mc"><rect x="6" y="6" width="188" height="188" rx="22"/></clipPath>`,
        `</defs>`,
        `<rect x="0" y="0" width="${SIZE}" height="${SIZE}" fill="#000000"/>`,
        `<g clip-path="url(#mc)">`,
        `<rect x="6" y="6" width="188" height="188" rx="22" fill="${BG}"/>`,
        `<rect x="6" y="6" width="188" height="6" fill="url(#mg)"/>`,
        `</g>`,
        `<rect x="6" y="6" width="188" height="188" rx="22" fill="none" stroke="${BORDER}" stroke-width="2"/>`,
      ];

  const parts = [
    ...shell,
    `<circle cx="26" cy="34" r="5" fill="${accent}"/>`,
    `<text x="38" y="39" font-family="${FONT}" font-size="14" font-weight="700" letter-spacing="0.5" fill="${TEXT}">${escapeXml(title)}</text>`,
    `<circle cx="172" cy="34" r="5" fill="${dotColor}"/>`,
    `<text x="100" y="${heroY}" font-family="${FONT}" font-size="${fSize}" font-weight="800" text-anchor="middle" fill="${accent}">${escapeXml(value)}</text>`,
    pct !== null ? `<rect x="22" y="128" width="156" height="12" rx="6" fill="${TRACK}"/>` : '',
    pct !== null && barW > 0 ? `<rect x="22" y="128" width="${barW}" height="12" rx="6" fill="${accent}"/>` : '',
    `<text x="22" y="170" font-family="${FONT}" font-size="15" font-weight="600" fill="${MUTED}">${escapeXml(subLeft)}</text>`,
    `<text x="178" y="170" font-family="${FONT}" font-size="15" font-weight="600" text-anchor="end" fill="${MUTED}">${escapeXml(subRight)}</text>`,
  ].join('');

  return {
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SIZE} ${SIZE}" width="${SIZE}" height="${SIZE}">${parts}</svg>`,
    dataUrl: toDataUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SIZE} ${SIZE}" width="${SIZE}" height="${SIZE}">${parts}</svg>`),
    text: encoder ? value.slice(0, 8) : '',
  };
}

export function renderWideStrip(data = {}, opts = {}) {
  const W = 458;
  const H = 196;
  const stops = themeStops(opts.theme);
  const title = String(data.title || 'LIVE STRIP').toUpperCase().slice(0, 20);
  const hero = String(data.hero ?? '--').slice(0, 16);
  const subText = String(data.subText ?? '').slice(0, 22);
  const rightLabel = String(data.rightLabel ?? '').toUpperCase().slice(0, 12);
  const rightValue = String(data.rightValue ?? '').slice(0, 10);
  const rightSub = String(data.rightSub ?? '').slice(0, 14);

  const rawProg = Number(data.progress);
  const hasProg = Number.isFinite(rawProg) && rawProg >= 0;
  const prog = hasProg ? Math.max(0, Math.min(1, rawProg)) : 0;
  const accent = data.accent || stops[0];

  const circum = 2 * Math.PI * 34;
  const dash = (circum * prog).toFixed(1);
  const ringSvg =
    prog > 0.01
      ? `<circle cx="58" cy="84" r="34" fill="none" stroke="${accent}" stroke-width="7" stroke-linecap="round" stroke-dasharray="${dash} 214" transform="rotate(-90 58 84)"/>`
      : '';
  const fillW = prog > 0 ? Math.max(14, Math.round(414 * prog)) : 0;
  const hSize = wideHeroFontSize(hero);

  const body = [
    `<defs>`,
    `<linearGradient id="wa" x1="0%" y1="0%" x2="100%" y2="0%">`,
    `<stop offset="0%" stop-color="${stops[0]}"/>`,
    `<stop offset="50%" stop-color="${stops[1]}"/>`,
    `<stop offset="100%" stop-color="${stops[2]}"/>`,
    `</linearGradient>`,
    `<clipPath id="wc"><rect x="2" y="2" width="454" height="192" rx="20"/></clipPath>`,
    `</defs>`,
    `<rect x="0" y="0" width="${W}" height="${H}" fill="#000000"/>`,
    `<g clip-path="url(#wc)">`,
    `<rect x="2" y="2" width="454" height="192" rx="20" fill="#10141C"/>`,
    `<rect x="2" y="2" width="454" height="6" fill="url(#wa)"/>`,
    `</g>`,
    `<rect x="2" y="2" width="454" height="192" rx="20" fill="none" stroke="${BORDER}" stroke-width="2"/>`,
    `<circle cx="58" cy="84" r="34" fill="none" stroke="${TRACK}" stroke-width="7"/>`,
    ringSvg,
    `<circle cx="58" cy="84" r="10" fill="${accent}"/>`,
    `<text x="114" y="46" font-family="${FONT}" font-size="14" font-weight="700" letter-spacing="1.2" fill="${MUTED}">${escapeXml(title)}</text>`,
    `<text x="114" y="108" font-family="${FONT}" font-size="${hSize}" font-weight="900" fill="${TEXT}">${escapeXml(hero)}</text>`,
    `<text x="114" y="140" font-family="${FONT}" font-size="15" font-weight="600" fill="#CBD5E1">${escapeXml(subText)}</text>`,
    `<text x="434" y="46" font-family="${FONT}" font-size="14" font-weight="700" text-anchor="end" letter-spacing="1.0" fill="${MUTED}">${escapeXml(rightLabel)}</text>`,
    `<text x="434" y="104" font-family="${FONT}" font-size="38" font-weight="900" text-anchor="end" fill="${accent}">${escapeXml(rightValue)}</text>`,
    `<text x="434" y="140" font-family="${FONT}" font-size="15" font-weight="600" text-anchor="end" fill="${MUTED}">${escapeXml(rightSub)}</text>`,
    `<rect x="22" y="164" width="414" height="14" rx="7" fill="${TRACK}"/>`,
    fillW > 0 ? `<rect x="22" y="164" width="${fillW}" height="14" rx="7" fill="${accent}"/>` : '',
  ].join('');

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">${body}</svg>`;
  return { svg, dataUrl: toDataUrl(svg), text: '' };
}
