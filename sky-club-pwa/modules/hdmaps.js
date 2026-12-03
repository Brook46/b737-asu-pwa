// hdmaps.js — the sharp 2048×1024 planet maps, loaded only when a planet is opened.
//
// Colour maps: Solar System Scope textures (CC BY 4.0), via Wikimedia Commons.
// Earth: NASA Blue Marble (public domain), the same 4096 px map as the zoom.
// Mars relief: NASA MOLA elevation (PDS MEGDR, public domain), as three grey panels
// stacked: slope east, slope north (byte = 128 + slope×220), and height
// (−9000 m + byte/255 × 31000 m).
//
// A decoded map is 8–32 MB of pixels, so only the last few are kept.

const KEEP = 3;
const cache = new Map();

function load(src, then) {
  const img = new Image();
  img.onload = () => {
    const c = document.createElement('canvas');
    c.width = img.width; c.height = img.height;
    const x = c.getContext('2d', { willReadFrequently: true });
    x.drawImage(img, 0, 0);
    then(x.getImageData(0, 0, img.width, img.height).data, img.width, img.height);
    c.width = c.height = 1; // give the memory back at once (iOS counts canvases)
  };
  img.onerror = () => cache.delete(src); // offline on first use: try again next time
  img.src = src;
}

const pathOf = (id) => (id === 'earth' ? 'icons/textures/earth_4k.jpg' : `icons/textures/hd/${id}.jpg`);

/** A texture object for Globe.render: { ready, data, w, h }. */
export function hdTexture(id) {
  const src = pathOf(id);
  let tex = cache.get(src);
  if (tex) { cache.delete(src); cache.set(src, tex); return tex; }
  tex = { src, ready: false, w: 0, h: 0, data: null };
  cache.set(src, tex);
  load(src, (data, w, h) => { Object.assign(tex, { data, w, h, ready: true }); });
  while (cache.size > KEEP) cache.delete(cache.keys().next().value);
  return tex;
}

let mars = null;
/** Mars's mountains and canyons, for Globe.render's `relief` option. */
export function marsRelief() {
  if (mars) return mars;
  mars = { ready: false, strength: 2.6, radius: 3389500, hMin: -9000, hSpan: 31000, slopeK: 220 };
  load('icons/textures/hd/mars_relief.jpg', (data, w, h3) => {
    const h = h3 / 3, n = w * h;
    const se = new Uint8Array(n), sn = new Uint8Array(n), ht = new Uint8Array(n);
    for (let i = 0; i < n; i++) { se[i] = data[i * 4]; sn[i] = data[(n + i) * 4]; ht[i] = data[(2 * n + i) * 4]; }
    Object.assign(mars, { se, sn, ht, w, h, ready: true });
  });
  return mars;
}
