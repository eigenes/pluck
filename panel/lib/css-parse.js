// Parse raw CSS text (for cross-origin stylesheets the page couldn't expose via CSSOM)
const abs = (u, base) => { try { return new URL(u, base).href; } catch (_) { return null; } };

function findBlock(text, openIdx) {
  let depth = 0;
  for (let i = openIdx; i < text.length; i++) {
    if (text[i] === '{') depth++;
    else if (text[i] === '}') { depth--; if (depth === 0) return i; }
  }
  return -1;
}

export function parseCss(text, baseUrl) {
  const fontFaces = [];
  const keyframes = [];
  const imports = [];
  const clean = text.replace(/\/\*[\s\S]*?\*\//g, '');

  clean.replace(/@import\s+(?:url\()?\s*['"]?([^'")\s;]+)['"]?\s*\)?[^;]*;/g, (_, u) => {
    const full = abs(u, baseUrl);
    if (full) imports.push(full);
    return _;
  });

  const ffRe = /@font-face\s*\{([^}]*)\}/g;
  let m;
  while ((m = ffRe.exec(clean))) {
    const body = m[1];
    const get = (prop) => {
      const r = body.match(new RegExp('(?:^|;|\\s)' + prop + '\\s*:\\s*([^;]+)', 'i'));
      return r ? r[1].trim() : '';
    };
    const files = [];
    get('src').replace(/url\(\s*(['"]?)(.*?)\1\s*\)\s*(?:format\(\s*['"]?([\w-]+)['"]?\s*\))?/g, (_, q, u, fmt) => {
      const full = abs(u, baseUrl);
      if (full && full.length < 500000) {
        files.push({ url: full, format: fmt || (u.match(/\.(woff2?|ttf|otf|eot)(\?|#|$)/i) || [])[1] || '' });
      }
      return _;
    });
    fontFaces.push({
      family: get('font-family').replace(/^['"]|['"]$/g, ''),
      weight: get('font-weight') || '400',
      style: get('font-style') || 'normal',
      range: get('unicode-range'),
      files
    });
  }

  const kfRe = /@(?:-webkit-|-moz-)?keyframes\s+([\w-]+)\s*\{/g;
  while ((m = kfRe.exec(clean))) {
    const open = clean.indexOf('{', m.index);
    const close = findBlock(clean, open);
    if (close < 0) break;
    keyframes.push({ name: m[1], css: clean.slice(m.index, close + 1).slice(0, 6000) });
    kfRe.lastIndex = close;
  }
  return { fontFaces, keyframes, imports };
}
