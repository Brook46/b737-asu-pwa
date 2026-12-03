// build-icons.mjs — writes the icon block inside app.css: the app's own symbols, in the rounded style
// of Apple's SF Symbols. Each icon is a CSS mask, so it takes the text colour.
//   node tools/build-icons.mjs
import fs from 'node:fs';

const W = (w) => `fill="none" stroke="#000" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"`;
const S = W(2.1);
const F = 'fill="#000"';
const FR = 'fill="#000" stroke="#000" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"';
const sunRays = (cx, cy, r0, r1, list) => list.map((d) => { const a = (d * Math.PI) / 180; return `M${(cx + Math.cos(a) * r0).toFixed(2)} ${(cy - Math.sin(a) * r0).toFixed(2)}L${(cx + Math.cos(a) * r1).toFixed(2)} ${(cy - Math.sin(a) * r1).toFixed(2)}`; }).join('');
const star = (cx, cy, R, r) => 'M' + Array.from({ length: 10 }, (_, i) => { const a = -Math.PI / 2 + (i * Math.PI) / 5, q = i % 2 ? r : R; return `${(cx + Math.cos(a) * q).toFixed(2)} ${(cy + Math.sin(a) * q).toFixed(2)}`; }).join('L') + 'Z';
const spark = (cx, cy, R) => `M${cx} ${cy - R}C${cx + R * 0.12} ${cy - R * 0.35} ${cx + R * 0.35} ${cy - R * 0.12} ${cx + R} ${cy}C${cx + R * 0.35} ${cy + R * 0.12} ${cx + R * 0.12} ${cy + R * 0.35} ${cx} ${cy + R}C${cx - R * 0.12} ${cy + R * 0.35} ${cx - R * 0.35} ${cy + R * 0.12} ${cx - R} ${cy}C${cx - R * 0.35} ${cy - R * 0.12} ${cx - R * 0.12} ${cy - R * 0.35} ${cx} ${cy - R}Z`;

const ICONS = {
  play: `<path ${FR} d="M8 5.6v12.8L18.4 12z"/>`,
  pause: `<rect ${F} x="6" y="4.5" width="4.4" height="15" rx="1.8"/><rect ${F} x="13.6" y="4.5" width="4.4" height="15" rx="1.8"/>`,
  'caret-left': `<path ${W(2.8)} d="M14.8 5 8 12l6.8 7"/>`,
  'caret-right': `<path ${W(2.8)} d="M9.2 5 16 12l-6.8 7"/>`,
  x: `<path ${W(2.8)} d="M6 6l12 12M18 6 6 18"/>`,
  plus: `<path ${W(2.8)} d="M12 5v14M5 12h14"/>`,
  minus: `<path ${W(2.8)} d="M5 12h14"/>`,
  clock: `<circle ${S} cx="12" cy="12" r="9"/><path ${S} d="M12 7v5.2l3.4 2"/>`,
  'clock-counter-clockwise': `<path ${S} d="M3.6 12a8.4 8.4 0 1 0 2.6-6.1L3.6 8.4M3.6 3.8v4.6h4.6M12 8v4.4l3 1.8"/>`,
  moon: `<path ${F} d="M13.6 2.6a9.6 9.6 0 1 0 8 13.9 8 8 0 0 1-8-13.9z"/>`,
  'moon-stars': `<path ${F} d="M11.4 5.2a8.2 8.2 0 1 0 7.9 11.5 6.8 6.8 0 0 1-7.9-11.5z"/><path ${F} d="${spark(18, 6, 4)}"/>`,
  planet: `<circle ${F} cx="12" cy="12" r="6.4"/><path ${W(1.8)} d="M6 9.4C3.2 11 1.7 12.8 2.4 14c1 1.700 6 .9 11.200-1.800S22.600 6 21.600 4.300c-.700-1.200-3-1.200-6-.200"/>`,
  star: `<path ${FR} d="${star(12, 12.6, 9, 4.2)}"/>`,
  sparkle: `<path ${F} d="${spark(10, 13, 8.5)}"/><path ${F} d="${spark(18.5, 5.5, 4.5)}"/>`,
  'speaker-high': `<path ${FR} d="M3.8 9.4h2.9L11 5.6v12.8l-4.3-3.8H3.8z"/><path ${S} d="M14.6 9a4.4 4.4 0 0 1 0 6M17.6 6.2a8.6 8.6 0 0 1 0 11.6"/>`,
  'speaker-slash': `<path ${FR} d="M3.8 9.4h2.9L11 5.6v12.8l-4.3-3.8H3.8z"/><path ${S} d="M15 9.2l6 5.8M21 9.2 15 15"/>`,
  binoculars: `<path ${F} d="M6.6 4.6h2.8a1.4 1.4 0 0 1 1.4 1.4v1h2.4V6a1.4 1.4 0 0 1 1.4-1.4h2.8c.8 0 1.4.5 1.6 1.300l2.7 9.100a4.6 4.6 0 1 1-8.500 2.200v-5.100h-2.400v5.100A4.600 4.600 0 1 1 2.300 15L5 5.900c.200-.800.800-1.300 1.600-1.300z"/>`,
  ruler: `<path ${S} d="M3.5 15.5 15.5 3.5a1.2 1.2 0 0 1 1.7 0l3.300 3.300a1.200 1.200 0 0 1 0 1.700l-12 12a1.200 1.200 0 0 1-1.700 0L3.500 17.200a1.200 1.200 0 0 1 0-1.700zM7.500 12.5l2 2M10.500 9.5l3 3M13.5 6.500l2 2"/>`,
  'rocket-launch': `<path ${F} d="M21.200 2.800c-6.200.100-10.400 2.800-13.100 7.600l5.500 5.500c4.800-2.700 7.500-6.900 7.600-13.100zM6.4 11.200 3 12.200l2.800 1.9zM12.8 17.6l-1 3.400-1.900-2.8z"/><path ${S} d="M7 17c-1.600.4-2.8 1.6-3.200 3.200C5.400 19.800 6.6 18.6 7 17z"/>`,
  medal: `<path ${S} d="M7.5 3.5 10 9M16.5 3.5 14 9"/><circle ${F} cx="12" cy="15" r="6.4"/>`,
  compass: `<path ${F} fill-rule="evenodd" d="M12 2.5a9.5 9.5 0 1 1 0 19 9.5 9.5 0 0 1 0-19zm4.4 5.100-6 2.600-2.800 6.200 6.200-2.800z"/>`,
  circle: `<circle ${F} cx="12" cy="12" r="8.6"/>`,
  'circle-half': `<circle ${S} cx="12" cy="12" r="8.2"/><path ${F} d="M12 3.800a8.200 8.200 0 0 1 0 16.400z"/>`,
  'circle-dashed': `<circle ${S} cx="12" cy="12" r="8.2" stroke-dasharray="3.2 3.240"/>`,
  waves: `<path ${S} d="M3 7c2.2-2 4.300-2 6.500 0s4.300 2 6.500 0 3.500-1.800 5 -.600M3 12.500c2.200-2 4.300-2 6.500 0s4.300 2 6.500 0 3.500-1.800 5-.600M3 18c2.200-2 4.300-2 6.500 0s4.300 2 6.500 0 3.500-1.800 5-.600"/>`,
  'sun-horizon': `<path ${F} d="M6.8 17a5.2 5.2 0 0 1 10.400 0z"/><path ${S} d="M2.500 17h19M6 20.5h12${sunRays(12, 17, 7.6, 10, [90, 45, 135, 12, 168])}"/>`,
  'sun-max': `<circle ${F} cx="12" cy="12" r="4.8"/><path ${S} d="${sunRays(12, 12, 7.4, 9.8, [0, 45, 90, 135, 180, 225, 270, 315])}"/>`,
  'map-pin': `<path ${F} fill-rule="evenodd" d="M12 2.500a7.500 7.500 0 0 1 7.500 7.500c0 5.400-7.500 11.500-7.500 11.500S4.500 15.400 4.500 10A7.500 7.500 0 0 1 12 2.500zm0 4.700a2.800 2.800 0 1 0 0 5.600 2.800 2.800 0 0 0 0-5.600z"/>`,
  'magnifying-glass-plus': `<circle ${S} cx="10.500" cy="10.500" r="7"/><path ${S} d="M16 16l4.800 4.800M10.500 7.500v6M7.500 10.500h6"/>`,
  move: `<path ${S} d="M12 3v18M3 12h18M9 5.5 12 2.800l3 2.700M9 18.500l3 2.700 3-2.700M5.5 9 2.800 12l2.700 3M18.500 9l2.700 3-2.700 3"/>`,
  cube: `<path ${S} d="M12 2.800 20 7.200v9.600l-8 4.400-8-4.400V7.200zM4.300 7.400 12 11.700l7.700-4.300M12 11.700v9.200"/>`,
  'arrows-in': `<path ${S} d="M4 4l5.500 5.500M9.500 4.500v5h-5M20 20l-5.500-5.500M14.500 19.5v-5h5M20 4l-5.500 5.500M19.500 9.500h-5v-5M4 20l5.500-5.500M4.500 14.5h5v5"/>`,
  'seal-check': `<path ${F} fill-rule="evenodd" d="M12 2.5a9.5 9.5 0 1 1 0 19 9.5 9.5 0 0 1 0-19zm4.5 6.2-6 6-3-3-1.600 1.600 4.600 4.600 7.600-7.600z"/>`,
};

// A repeated attribute makes the whole SVG invalid and the icon silently vanishes.
for (const [n, body] of Object.entries(ICONS)) for (const tag of body.match(/<[^>]+>/g) || []) { const names = [...tag.matchAll(/\s([a-z-]+)="/g)].map((m) => m[1]); if (new Set(names).size !== names.length) throw new Error('repeated attribute in icon ' + n); }
const uri = (body) => `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">${body}</svg>`).replace(/'/g, '%27')}")`;
let css = '/* Generated by tools/build-icons.mjs — edit there. */\n.ic { display: inline-block; width: 1.12em; height: 1.12em; vertical-align: -0.17em; flex: none; background-color: currentColor; -webkit-mask: var(--g) center / contain no-repeat; mask: var(--g) center / contain no-repeat; }\n';
for (const [name, body] of Object.entries(ICONS)) css += `.ic-${name} { --g: ${uri(body)}; }\n`;
const target = new URL('../app.css', import.meta.url);
const START = '/* icons:start */', END = '/* icons:end */';
let sheet = fs.readFileSync(target, 'utf8');
const block = START + '\n' + css + END + '\n';
sheet = sheet.includes(START) ? sheet.slice(0, sheet.indexOf(START)) + block + sheet.slice(sheet.indexOf(END) + END.length + 1) : sheet + '\n' + block;
fs.writeFileSync(target, sheet);
console.log(Object.keys(ICONS).length, 'icons,', css.length, 'bytes');
