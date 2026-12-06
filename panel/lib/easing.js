// Easing parsing + visualisation helpers
const KEYWORDS = {
  ease: [0.25, 0.1, 0.25, 1],
  'ease-in': [0.42, 0, 1, 1],
  'ease-out': [0, 0, 0.58, 1],
  'ease-in-out': [0.42, 0, 0.58, 1],
  linear: [0, 0, 1, 1]
};

export function parseEasing(value) {
  const v = (value || '').trim();
  if (KEYWORDS[v]) return { type: 'bezier', p: KEYWORDS[v], keyword: v };
  let m = v.match(/^cubic-bezier\(\s*([-\d.e]+)\s*,\s*([-\d.e]+)\s*,\s*([-\d.e]+)\s*,\s*([-\d.e]+)\s*\)$/);
  if (m) return { type: 'bezier', p: m.slice(1, 5).map(Number) };
  m = v.match(/^steps\(\s*(\d+)\s*(?:,\s*([\w-]+))?\s*\)$/);
  if (m) return { type: 'steps', n: +m[1], pos: m[2] || 'end' };
  if (v === 'step-start') return { type: 'steps', n: 1, pos: 'start' };
  if (v === 'step-end') return { type: 'steps', n: 1, pos: 'end' };
  m = v.match(/^linear\((.*)\)$/);
  if (m) {
    const stops = m[1].split(',').map((s) => s.trim().split(/\s+/));
    const pts = [];
    stops.forEach((s, i) => {
      const y = parseFloat(s[0]);
      const xs = s.slice(1).map((p) => parseFloat(p) / 100);
      if (!xs.length) pts.push([null, y]);
      else xs.forEach((x) => pts.push([x, y]));
    });
    if (pts.length && pts[0][0] == null) pts[0][0] = 0;
    if (pts.length && pts[pts.length - 1][0] == null) pts[pts.length - 1][0] = 1;
    // fill missing x by interpolation
    for (let i = 0; i < pts.length; i++) {
      if (pts[i][0] != null) continue;
      let j = i;
      while (pts[j][0] == null) j++;
      const x0 = pts[i - 1][0], x1 = pts[j][0];
      for (let k = i; k < j; k++) pts[k][0] = x0 + ((x1 - x0) * (k - i + 1)) / (j - i + 1);
      i = j;
    }
    return { type: 'linear', pts };
  }
  return { type: 'unknown' };
}

/** SVG path for a 100x100 box, with padding for overshoot. Returns { d, viewBox } */
export function easingPath(e) {
  const P = (x, y) => `${(x * 100).toFixed(2)},${(100 - y * 100).toFixed(2)}`;
  if (e.type === 'bezier') {
    const [x1, y1, x2, y2] = e.p;
    return `M${P(0, 0)} C${P(x1, y1)} ${P(x2, y2)} ${P(1, 1)}`;
  }
  if (e.type === 'steps') {
    const start = e.pos === 'start' || e.pos === 'jump-start';
    const yAt = (i) => Math.min(1, (start ? i + 1 : i) / e.n);
    let d = `M${P(0, yAt(0))}`;
    for (let i = 0; i < e.n; i++) {
      const x = (i + 1) / e.n;
      d += ` L${P(x, yAt(i))} L${P(x, i + 1 < e.n ? yAt(i + 1) : 1)}`;
    }
    return d;
  }
  if (e.type === 'linear') return 'M' + e.pts.map(([x, y]) => P(x, y)).join(' L');
  return `M${P(0, 0)} L${P(1, 1)}`;
}

export function easingBounds(e) {
  let min = 0, max = 1;
  if (e.type === 'bezier') { min = Math.min(0, e.p[1], e.p[3]); max = Math.max(1, e.p[1], e.p[3]); }
  if (e.type === 'linear') e.pts.forEach(([, y]) => { min = Math.min(min, y); max = Math.max(max, y); });
  return { min, max };
}

/** After Effects keyframe influence approximation for a cubic-bezier */
export function aeInfluence(e) {
  if (e.type !== 'bezier') return null;
  const [x1, y1, x2, y2] = e.p;
  const outInf = Math.max(0.1, Math.min(100, x1 * 100));
  const inInf = Math.max(0.1, Math.min(100, (1 - x2) * 100));
  const outSpeed = x1 > 0 ? y1 / x1 : (y1 > 0 ? Infinity : 0);
  const inSpeed = 1 - x2 > 0 ? (1 - y2) / (1 - x2) : ((1 - y2) > 0 ? Infinity : 0);
  return { outInf: Math.round(outInf), inInf: Math.round(inInf), outSpeed, inSpeed };
}

export function easingLabel(e, raw) {
  if (e.keyword) return e.keyword;
  if (e.type === 'bezier') return e.p.map((n) => +n.toFixed(3)).join(', ');
  if (e.type === 'steps') return `steps(${e.n}${e.pos !== 'end' ? ', ' + e.pos : ''})`;
  if (e.type === 'linear') return `linear() · ${e.pts.length} pts`;
  return raw;
}

/** A friendly descriptive name for common curve shapes */
export function easingNickname(e) {
  if (e.type !== 'bezier') return e.type === 'steps' ? 'Stepped' : e.type === 'linear' ? 'Spring / custom' : 'Custom';
  const [x1, y1, x2, y2] = e.p;
  if (y1 > 1 || y2 > 1) return 'Overshoot';
  if (y1 < 0 || y2 < 0) return 'Anticipate';
  if (x1 === 0 && y1 === 0 && x2 === 1 && y2 === 1) return 'Linear';
  const outHeavy = y1 / Math.max(x1, 0.001) > 2;
  const inHeavy = (1 - y2) / Math.max(1 - x2, 0.001) > 2;
  if (outHeavy && !inHeavy) return 'Snappy ease-out';
  if (inHeavy && !outHeavy) return 'Ease-in';
  if (x1 > 0.3 && x2 < 0.7) return 'Smooth in-out';
  return 'Ease-out';
}
