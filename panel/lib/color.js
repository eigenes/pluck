// Color helpers
export function hexToRgb(hex) {
  const h = hex.replace('#', '');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

export function rgbToHex([r, g, b]) {
  return '#' + [r, g, b].map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('').toUpperCase();
}

export function rgbToHsl([r, g, b]) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  let h = 0, s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
  }
  return [Math.round(h), Math.round(s * 100), Math.round(l * 100)];
}

export function formatColor(hex, alpha = 1, fmt = 'hex') {
  const rgb = hexToRgb(hex);
  const a = Math.round(alpha * 100) / 100;
  if (fmt === 'rgb') return a < 1 ? `rgba(${rgb.join(', ')}, ${a})` : `rgb(${rgb.join(', ')})`;
  if (fmt === 'hsl') {
    const [h, s, l] = rgbToHsl(rgb);
    return a < 1 ? `hsla(${h}, ${s}%, ${l}%, ${a})` : `hsl(${h}, ${s}%, ${l}%)`;
  }
  return a < 1 ? hex + Math.round(a * 255).toString(16).padStart(2, '0').toUpperCase() : hex;
}

export function luminance(hex) {
  const c = hexToRgb(hex).map((v) => {
    v /= 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}

export const isLight = (hex) => luminance(hex) > 0.42;

export function saturation(hex) {
  return rgbToHsl(hexToRgb(hex))[1];
}

export function distance(a, b) {
  const x = hexToRgb(a), y = hexToRgb(b);
  // weighted euclidean ("redmean")
  const rm = (x[0] + y[0]) / 2;
  const dr = x[0] - y[0], dg = x[1] - y[1], db = x[2] - y[2];
  return Math.sqrt((2 + rm / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rm) / 256) * db * db) / 3;
}

// Pick a set of visually distinct colors from a ranked list
export function distinct(list, max = 8, minDist = 16) {
  const out = [];
  for (const c of list) {
    if (out.every((o) => distance(o.hex, c.hex) > minDist)) out.push(c);
    if (out.length >= max) break;
  }
  return out;
}

export function mix(hex, withHex, t) {
  const a = hexToRgb(hex), b = hexToRgb(withHex);
  return rgbToHex(a.map((v, i) => v + (b[i] - v) * t));
}

// Quantize an image (data URL / URL) into its dominant on-screen colors
export async function renderedPalette(src, max = 8) {
  const img = new Image();
  img.decoding = 'async';
  img.src = src;
  await img.decode();
  const w = 160, h = Math.max(1, Math.round((img.naturalHeight / img.naturalWidth) * 160));
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, w, h);
  const d = ctx.getImageData(0, 0, w, h).data;
  const buckets = new Map();
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 200) continue;
    const key = ((d[i] >> 3) << 10) | ((d[i + 1] >> 3) << 5) | (d[i + 2] >> 3);
    let b = buckets.get(key);
    if (!b) { b = [0, 0, 0, 0]; buckets.set(key, b); }
    b[0] += d[i]; b[1] += d[i + 1]; b[2] += d[i + 2]; b[3]++;
  }
  const total = (d.length / 4) || 1;
  const ranked = Array.from(buckets.values())
    .sort((a, b) => b[3] - a[3])
    .slice(0, 200)
    .map((b) => ({ hex: rgbToHex([b[0] / b[3], b[1] / b[3], b[2] / b[3]]), share: b[3] / total }));
  // merge near-duplicates into the dominant entry
  const out = [];
  for (const c of ranked) {
    const near = out.find((o) => distance(o.hex, c.hex) < 22);
    if (near) near.share += c.share;
    else out.push({ ...c });
  }
  return out.sort((a, b) => b.share - a.share).slice(0, max);
}
