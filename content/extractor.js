// Pluck — page extractor.
// Injected with tabs.executeScript({file}); the value of the last expression is returned.
// Must return structured-cloneable data only.
(() => {
  const doc = document;
  const win = window;
  const MAX_ELEMENTS = 8000;
  const t0 = performance.now();

  const abs = (u, base) => {
    if (!u) return null;
    try { return new URL(u, base || doc.baseURI).href; } catch (_) { return null; }
  };

  // ---------- color normalisation ----------
  const cvs = doc.createElement('canvas');
  cvs.width = cvs.height = 1;
  const ctx = cvs.getContext('2d', { willReadFrequently: true });
  const colorCache = new Map();
  const hex2 = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');

  function normColor(c) {
    if (!c) return null;
    c = c.trim();
    if (!c || c === 'transparent' || c === 'none' || /^currentcolor$/i.test(c) || c.startsWith('url(')) return null;
    if (colorCache.has(c)) return colorCache.get(c);
    let rgba = null;
    const m = c.match(/^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/i);
    if (m) {
      let a = m[4] === undefined ? 1 : m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
      rgba = [+m[1], +m[2], +m[3], a];
    } else {
      // Anything else (oklch, color(), named, hsl…) → let canvas resolve it.
      ctx.fillStyle = '#010203';
      ctx.fillStyle = c;
      if (ctx.fillStyle === '#010203' && !/^#010203$/i.test(c)) { colorCache.set(c, null); return null; }
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillRect(0, 0, 1, 1);
      const d = ctx.getImageData(0, 0, 1, 1).data;
      rgba = [d[0], d[1], d[2], d[3] / 255];
    }
    let res = null;
    if (rgba && rgba[3] > 0.04) {
      const a = Math.round(rgba[3] * 100) / 100;
      const hex = '#' + hex2(rgba[0]) + hex2(rgba[1]) + hex2(rgba[2]);
      res = { hex: hex.toUpperCase(), a, key: a < 1 ? hex.toUpperCase() + hex2(a * 255).toUpperCase() : hex.toUpperCase() };
    }
    colorCache.set(c, res);
    return res;
  }

  const colorMap = new Map();
  function addColor(raw, role, weight) {
    const n = normColor(raw);
    if (!n) return;
    let e = colorMap.get(n.key);
    if (!e) {
      e = { hex: n.hex, alpha: n.a, key: n.key, score: 0, count: 0, roles: {} };
      colorMap.set(n.key, e);
    }
    e.count++;
    e.score += weight || 1;
    e.roles[role] = (e.roles[role] || 0) + 1;
  }

  const COLOR_IN_TEXT = /(rgba?\([^)]*\)|hsla?\([^)]*\)|oklch\([^)]*\)|oklab\([^)]*\)|lab\([^)]*\)|lch\([^)]*\)|color\([^)]*\)|#[0-9a-f]{3,8}\b)/gi;
  // split on top-level commas only (respects nested parentheses like rgb() inside gradients)
  const splitTop = (s) => {
    const out = [];
    let depth = 0, cur = '';
    for (const ch of String(s || '')) {
      if (ch === '(') depth++;
      else if (ch === ')') depth = Math.max(0, depth - 1);
      if (ch === ',' && depth === 0) { out.push(cur.trim()); cur = ''; } else cur += ch;
    }
    if (cur.trim()) out.push(cur.trim());
    return out.filter(Boolean);
  };

  // ---------- collectors ----------
  const fontMap = new Map();      // stack → info
  const gradientMap = new Map();
  const imageMap = new Map();     // url → info
  const easingMap = new Map();
  const durationMap = new Map();
  const animNames = new Map();
  const svgs = [];
  const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'META', 'LINK', 'HEAD', 'TITLE', 'BR', 'WBR', 'IFRAME', 'OBJECT', 'SOURCE', 'TRACK']);
  const SVG_PAINT_TAGS = new Set(['svg', 'g', 'path', 'circle', 'rect', 'polygon', 'ellipse', 'line', 'polyline', 'text', 'tspan', 'stop', 'use']);
  const PAINT_PROPS = ['fill', 'stroke', 'stroke-width', 'fill-opacity', 'stroke-opacity', 'opacity', 'stroke-linecap', 'stroke-linejoin', 'fill-rule', 'stop-color', 'stop-opacity', 'font-family', 'font-size', 'font-weight', 'letter-spacing'];
  const PAINT_DEFAULTS = { fill: 'rgb(0, 0, 0)', stroke: 'none', 'stroke-width': '1px', 'fill-opacity': '1', 'stroke-opacity': '1', opacity: '1', 'stroke-linecap': 'butt', 'stroke-linejoin': 'miter', 'fill-rule': 'nonzero', 'stop-color': 'rgb(0, 0, 0)', 'stop-opacity': '1', 'letter-spacing': 'normal' };
  const SVG_SHAPES = new Set(['path', 'circle', 'rect', 'polygon', 'ellipse', 'line', 'polyline', 'text', 'tspan', 'use']);

  function addImage(url, type, info) {
    const u = abs(url);
    if (!u || u.startsWith('about:') || u.startsWith('javascript:')) return;
    let e = imageMap.get(u);
    if (!e) {
      e = { url: u, type, width: 0, height: 0, alt: '', count: 0 };
      imageMap.set(u, e);
    }
    e.count++;
    if (info) {
      if (info.width && info.width > e.width) { e.width = info.width; e.height = info.height; }
      if (info.alt && !e.alt) e.alt = info.alt;
    }
    if (/\.svg(\?|#|$)/i.test(u) || u.startsWith('data:image/svg')) e.isSvg = true;
  }

  function largestFromSrcset(srcset) {
    if (!srcset) return null;
    let best = null, bestW = -1;
    for (const part of srcset.split(/,\s+(?=\S)/)) {
      const [u, d] = part.trim().split(/\s+/);
      const w = d ? parseFloat(d) * (d.endsWith('x') ? 1000 : 1) : 1;
      if (u && w > bestW) { best = u; bestW = w; }
    }
    return best;
  }

  function addFont(cs, el, chars) {
    const stack = cs.fontFamily;
    if (!stack) return;
    let f = fontMap.get(stack);
    if (!f) {
      f = { stack, family: splitTop(stack)[0].replace(/^['"]|['"]$/g, ''), chars: 0, elements: 0, weights: {}, sizes: {}, styles: {}, tags: {}, lineHeights: {}, letterSpacings: {}, transforms: {} };
      fontMap.set(stack, f);
    }
    f.chars += chars;
    f.elements++;
    const inc = (o, k) => { o[k] = (o[k] || 0) + chars; };
    inc(f.weights, cs.fontWeight);
    inc(f.sizes, cs.fontSize);
    inc(f.styles, cs.fontStyle);
    inc(f.lineHeights, cs.lineHeight);
    inc(f.letterSpacings, cs.letterSpacing);
    if (cs.textTransform && cs.textTransform !== 'none') inc(f.transforms, cs.textTransform);
    const tag = el.tagName.toLowerCase();
    f.tags[tag] = (f.tags[tag] || 0) + 1;
  }

  function addMotion(durations, easings, props, kind) {
    const ds = splitTop(durations || '');
    const es = splitTop(easings || '');
    const ps = splitTop(props || '');
    ds.forEach((d, i) => {
      const ms = d.endsWith('ms') ? parseFloat(d) : parseFloat(d) * 1000;
      if (!ms) return;
      const ease = es[i % (es.length || 1)] || 'ease';
      const prop = ps.length ? ps[i % ps.length] : '';
      const key = Math.round(ms) + 'ms';
      durationMap.set(key, (durationMap.get(key) || 0) + 1);
      let e = easingMap.get(ease);
      if (!e) { e = { value: ease, count: 0, durations: {}, props: {}, kinds: {} }; easingMap.set(ease, e); }
      e.count++;
      e.durations[key] = (e.durations[key] || 0) + 1;
      if (prop) e.props[prop] = (e.props[prop] || 0) + 1;
      e.kinds[kind] = (e.kinds[kind] || 0) + 1;
    });
  }

  function directText(el) {
    let n = 0;
    for (const c of el.childNodes) if (c.nodeType === 3) n += c.nodeValue.trim().length;
    return n;
  }

  const vw = win.innerWidth, vh = win.innerHeight;

  // ---------- element walk ----------
  const all = doc.body ? doc.body.getElementsByTagName('*') : [];
  const total = all.length;
  const step = total > MAX_ELEMENTS ? total / MAX_ELEMENTS : 1;
  let visited = 0;

  const scan = (el) => {
    if (SKIP.has(el.tagName)) return;
    const cs = win.getComputedStyle(el);
    if (cs.display === 'none') return;
    const rect = el.getBoundingClientRect();
    const visible = cs.visibility !== 'hidden' && parseFloat(cs.opacity) > 0 && rect.width > 0 && rect.height > 0;
    const isSvg = el instanceof SVGElement;
    visited++;

    // motion applies even to invisible elements (menus, modals…)
    if (cs.transitionDuration && cs.transitionDuration !== '0s') addMotion(cs.transitionDuration, cs.transitionTimingFunction, cs.transitionProperty, 'transition');
    if (cs.animationName && cs.animationName !== 'none') {
      addMotion(cs.animationDuration, cs.animationTimingFunction, '', 'animation');
      splitTop(cs.animationName).forEach((n) => animNames.set(n, (animNames.get(n) || 0) + 1));
    }

    if (!visible) return;
    const area = Math.min(rect.width, vw * 1.5) * Math.min(rect.height, vh * 2);
    const areaW = Math.max(1, Math.sqrt(area) / 12);
    const onScreen = rect.bottom > 0 && rect.top < vh * 3;

    if (isSvg) {
      const tag = el.tagName.toLowerCase();
      if (SVG_SHAPES.has(tag)) {
        if (cs.fill && cs.fill !== 'none' && !cs.fill.startsWith('url')) addColor(cs.fill, 'svg', 2);
        if (cs.stroke && cs.stroke !== 'none' && !cs.stroke.startsWith('url')) addColor(cs.stroke, 'svg', 1);
      }
      if (tag === 'stop') addColor(cs.stopColor, 'gradient', 1);
    } else {
      // background
      addColor(cs.backgroundColor, 'background', areaW * (onScreen ? 1.5 : 1));
      // text
      const chars = directText(el);
      if (chars > 0) {
        addColor(cs.color, 'text', 1 + Math.min(chars, 400) / 40);
        addFont(cs, el, chars);
      } else if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'BUTTON') {
        addFont(cs, el, 4);
      }
      // borders
      for (const side of ['Top', 'Right', 'Bottom', 'Left']) {
        if (parseFloat(cs['border' + side + 'Width']) > 0 && cs['border' + side + 'Style'] !== 'none') addColor(cs['border' + side + 'Color'], 'border', 0.5);
      }
      if (parseFloat(cs.outlineWidth) > 0 && cs.outlineStyle !== 'none') addColor(cs.outlineColor, 'border', 0.3);
      // shadows
      if (cs.boxShadow && cs.boxShadow !== 'none') (cs.boxShadow.match(COLOR_IN_TEXT) || []).forEach((c) => addColor(c, 'shadow', 0.3));
      // background images & gradients
      const bgs = [cs.backgroundImage];
      for (const pseudo of ['::before', '::after']) {
        const ps = win.getComputedStyle(el, pseudo);
        if (ps.content && ps.content !== 'none' && ps.backgroundImage !== 'none') bgs.push(ps.backgroundImage);
      }
      for (const bg of bgs) {
        if (!bg || bg === 'none') continue;
        for (const layer of splitTop(bg)) {
          if (layer.includes('gradient(')) {
            let g = gradientMap.get(layer);
            if (!g) { g = { css: layer, count: 0, area: 0 }; gradientMap.set(layer, g); }
            g.count++;
            g.area = Math.max(g.area, Math.round(area));
            (layer.match(COLOR_IN_TEXT) || []).forEach((c) => addColor(c, 'gradient', areaW * 0.5));
          }
          const um = layer.match(/url\(\s*(['"]?)(.*?)\1\s*\)/);
          if (um) addImage(um[2], 'background', { width: Math.round(rect.width), height: Math.round(rect.height) });
        }
      }
      // media
      if (el.tagName === 'IMG') {
        const src = el.currentSrc || el.src || largestFromSrcset(el.srcset);
        if (src && el.naturalWidth > 2 && el.naturalHeight > 2) {
          addImage(src, 'image', { width: el.naturalWidth, height: el.naturalHeight, alt: el.alt });
          const big = largestFromSrcset(el.srcset);
          if (big && abs(big) !== abs(src)) addImage(big, 'image', { width: 0, height: 0, alt: el.alt });
        } else if (src && !el.complete) {
          addImage(src, 'image', { alt: el.alt });
        }
      } else if (el.tagName === 'VIDEO') {
        const src = el.currentSrc || el.src || (el.querySelector('source') || {}).src;
        if (src && !src.startsWith('blob:')) addImage(src, 'video', { width: el.videoWidth, height: el.videoHeight });
        if (el.poster) addImage(el.poster, 'image', { width: Math.round(rect.width), height: Math.round(rect.height), alt: 'video poster' });
      }
    }
  };

  for (let i = 0; i < total; i += step) {
    try { scan(all[Math.floor(i)]); } catch (_) { /* ignore odd elements */ }
  }
  // html/body backgrounds
  for (const el of [doc.documentElement, doc.body]) {
    if (!el) continue;
    const cs = win.getComputedStyle(el);
    addColor(cs.backgroundColor, 'background', 120);
    if (cs.backgroundImage && cs.backgroundImage !== 'none') {
      for (const layer of splitTop(cs.backgroundImage)) {
        if (layer.includes('gradient(') && !gradientMap.has(layer)) gradientMap.set(layer, { css: layer, count: 1, area: vw * vh });
      }
    }
  }

  // ---------- inline SVGs ----------
  const svgEls = Array.from(doc.querySelectorAll('svg')).filter((s) => !s.parentElement || !s.parentElement.closest('svg'));
  const seenSvg = new Set();
  for (const s of svgEls) {
    if (svgs.length >= 250) break;
    try {
      const r = s.getBoundingClientRect();
      const cs = win.getComputedStyle(s);
      // skip sprite containers (hidden <svg> full of <symbol>)
      if ((r.width === 0 || r.height === 0 || cs.display === 'none') && s.querySelector('symbol')) continue;
      const clone = s.cloneNode(true);
      // bake page-CSS paint styles into attributes so the exported file looks the same standalone
      const srcEls = [s, ...s.querySelectorAll('*')];
      const dstEls = [clone, ...clone.querySelectorAll('*')];
      if (srcEls.length < 4000) {
        for (let k = 0; k < srcEls.length; k++) {
          const se = srcEls[k], de = dstEls[k];
          if (!de || !(se instanceof SVGElement)) continue;
          const tag = se.tagName.toLowerCase();
          if (!SVG_PAINT_TAGS.has(tag)) continue;
          const ecs = win.getComputedStyle(se);
          if (ecs.display === 'none' && tag !== 'svg') { de.setAttribute('display', 'none'); continue; }
          for (const prop of PAINT_PROPS) {
            if ((prop.startsWith('font') || prop === 'letter-spacing') && tag !== 'text' && tag !== 'tspan') continue;
            if (prop.startsWith('stop') && tag !== 'stop') continue;
            let v = ecs.getPropertyValue(prop);
            if (!v) continue;
            if (v !== PAINT_DEFAULTS[prop] || de.hasAttribute(prop)) {
              if (/currentcolor/i.test(v)) v = ecs.color;
              de.setAttribute(prop, v.replace(/url\("?([^")]*)"?\)/, (m, u) => 'url(' + (u.includes('#') ? '#' + u.split('#').pop() : u) + ')'));
            }
          }
        }
      }
      // resolve <use href="#id"> from sprites
      clone.querySelectorAll('use').forEach((u) => {
        const href = u.getAttribute('href') || u.getAttribute('xlink:href') || '';
        if (!href.startsWith('#')) return;
        const ref = doc.getElementById(href.slice(1));
        if (!ref) return;
        const g = doc.createElementNS('http://www.w3.org/2000/svg', 'g');
        for (const attr of Array.from(u.attributes)) {
          if (PAINT_PROPS.includes(attr.name) || attr.name === 'transform' || attr.name === 'display') g.setAttribute(attr.name, attr.value);
        }
        const ux = parseFloat(u.getAttribute('x')) || 0, uy = parseFloat(u.getAttribute('y')) || 0;
        if (ux || uy) g.setAttribute('transform', `${g.getAttribute('transform') || ''} translate(${ux} ${uy})`.trim());
        if (ref.tagName.toLowerCase() === 'symbol') {
          Array.from(ref.childNodes).forEach((n) => g.appendChild(n.cloneNode(true)));
          const vb = ref.getAttribute('viewBox');
          if (vb && !clone.getAttribute('viewBox')) clone.setAttribute('viewBox', vb);
        } else {
          g.appendChild(ref.cloneNode(true));
        }
        u.replaceWith(g);
      });
      clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
      if (!clone.getAttribute('width') && r.width) clone.setAttribute('width', Math.round(r.width));
      if (!clone.getAttribute('height') && r.height) clone.setAttribute('height', Math.round(r.height));
      clone.removeAttribute('class');
      let markup = clone.outerHTML;
      const cur = normColor(cs.color);
      if (cur) markup = markup.replace(/currentColor/gi, cur.hex);
      if (markup.length > 400000 || markup.length < 40) continue;
      if (seenSvg.has(markup)) continue;
      seenSvg.add(markup);
      if (!/<(path|circle|rect|polygon|ellipse|line|polyline|text|image|g)\b/i.test(markup)) continue;
      const label = s.getAttribute('aria-label') || (s.querySelector('title') || {}).textContent || s.closest('[aria-label]')?.getAttribute('aria-label') || '';
      svgs.push({
        markup,
        width: Math.round(r.width),
        height: Math.round(r.height),
        label: label.trim().slice(0, 60),
        inHeader: !!s.closest('header, nav, [class*="logo" i], [id*="logo" i], a[href="/"]')
      });
    } catch (_) {}
  }

  // ---------- head assets ----------
  doc.querySelectorAll('link[rel~="icon"], link[rel="apple-touch-icon"], link[rel="apple-touch-icon-precomposed"], link[rel="mask-icon"]').forEach((l) => {
    const sizes = (l.getAttribute('sizes') || '').split('x');
    addImage(l.href, 'icon', { width: parseInt(sizes[0]) || 0, height: parseInt(sizes[1]) || 0, alt: l.rel });
  });
  const metaImg = [];
  doc.querySelectorAll('meta[property="og:image"], meta[name="og:image"], meta[name="twitter:image"], meta[property="twitter:image"]').forEach((m) => {
    if (m.content) { addImage(m.content, 'social', { alt: m.getAttribute('property') || m.getAttribute('name') }); metaImg.push(abs(m.content)); }
  });
  doc.querySelectorAll('picture source[srcset]').forEach((s) => {
    const big = largestFromSrcset(s.srcset);
    if (big) addImage(big, 'image', {});
  });

  // ---------- Lottie ----------
  const lottie = new Set();
  doc.querySelectorAll('lottie-player, dotlottie-player, dotlottie-wc, [data-lottie], [data-animation-path], [data-src$=".json"], [data-src$=".lottie"]').forEach((el) => {
    const src = el.getAttribute('src') || el.getAttribute('data-src') || el.getAttribute('data-lottie') || el.getAttribute('data-animation-path') || el.getAttribute('path');
    if (src) lottie.add(abs(src));
  });
  try {
    performance.getEntriesByType('resource').forEach((r) => {
      const n = r.name;
      if (/\.lottie(\?|$)/i.test(n)) lottie.add(n);
      else if (/\.json(\?|$)/i.test(n) && /lottie|anim|bodymovin|motion/i.test(n)) lottie.add(n);
    });
  } catch (_) {}

  // ---------- stylesheets ----------
  const fontFaces = [];
  const keyframes = [];
  const blockedSheets = [];
  const varNames = new Set();

  function walkRules(rules, base) {
    for (const rule of rules) {
      try {
        const type = rule.constructor && rule.constructor.name;
        if (type === 'CSSFontFaceRule' || rule.type === 5) {
          const st = rule.style;
          const src = st.getPropertyValue('src');
          const files = [];
          src.replace(/url\(\s*(['"]?)(.*?)\1\s*\)\s*(?:format\(\s*['"]?([\w-]+)['"]?\s*\))?/g, (_, q, u, fmt) => {
            const full = abs(u, base);
            if (full) files.push({ url: full, format: fmt || (u.match(/\.(woff2?|ttf|otf|eot)(\?|#|$)/i) || [])[1] || '' });
            return _;
          });
          fontFaces.push({
            family: st.getPropertyValue('font-family').replace(/^['"]|['"]$/g, '').trim(),
            weight: st.getPropertyValue('font-weight') || '400',
            style: st.getPropertyValue('font-style') || 'normal',
            range: st.getPropertyValue('unicode-range') || '',
            files
          });
        } else if (type === 'CSSKeyframesRule' || rule.type === 7) {
          keyframes.push({ name: rule.name, css: rule.cssText.slice(0, 6000) });
        } else if (type === 'CSSImportRule' || rule.type === 3) {
          try { if (rule.styleSheet) walkRules(rule.styleSheet.cssRules, rule.styleSheet.href || base); }
          catch (_) { if (rule.href) blockedSheets.push(abs(rule.href, base)); }
        } else if (rule.style && rule.selectorText) {
          for (let i = 0; i < rule.style.length; i++) {
            const p = rule.style[i];
            if (p.startsWith('--')) varNames.add(p);
          }
          if (rule.cssRules && rule.cssRules.length) walkRules(rule.cssRules, base);
        } else if (rule.cssRules) {
          walkRules(rule.cssRules, base);
        }
      } catch (_) {}
    }
  }

  for (const sheet of Array.from(doc.styleSheets)) {
    try {
      walkRules(sheet.cssRules, sheet.href || doc.baseURI);
    } catch (_) {
      if (sheet.href) blockedSheets.push(sheet.href);
    }
  }
  try {
    for (const sheet of doc.adoptedStyleSheets || []) walkRules(sheet.cssRules, doc.baseURI);
  } catch (_) {}

  // custom properties: names from rules + any enumerable on the root computed style
  const rootCS = win.getComputedStyle(doc.documentElement);
  for (let i = 0; i < rootCS.length; i++) if (rootCS[i].startsWith('--')) varNames.add(rootCS[i]);
  const bodyCS = doc.body ? win.getComputedStyle(doc.body) : rootCS;
  const vars = [];
  for (const name of varNames) {
    if (vars.length > 600) break;
    const v = (rootCS.getPropertyValue(name) || bodyCS.getPropertyValue(name)).trim();
    if (!v || v.length > 300) continue;
    let kind = null, color = null;
    if (/^(#|rgb|hsl|oklch|oklab|lab|lch|color\(|hwb)/i.test(v) || /^[a-z]+$/i.test(v)) {
      color = normColor(v);
      if (color) kind = 'color';
    }
    if (!kind && /cubic-bezier|steps\(|linear\(|^ease|^linear$/.test(v)) kind = 'easing';
    if (!kind && /^-?[\d.]+m?s$/.test(v)) kind = 'duration';
    if (!kind && /gradient\(/.test(v)) kind = 'gradient';
    if (!kind && /,/.test(v) && /(sans|serif|mono|system-ui|["'])/i.test(v) && /font|family|ff/i.test(name)) kind = 'font';
    if (!kind) continue;
    vars.push({ name, value: v, kind, hex: color ? color.hex : null, alpha: color ? color.a : null });
  }

  // ---------- document.fonts ----------
  const loadedFonts = [];
  try {
    doc.fonts.forEach((f) => {
      loadedFonts.push({ family: f.family.replace(/^['"]|['"]$/g, ''), weight: f.weight, style: f.style, status: f.status });
    });
  } catch (_) {}

  // ---------- Web Animations (running, incl. JS-driven) ----------
  const running = [];
  try {
    for (const a of doc.getAnimations().slice(0, 120)) {
      const eff = a.effect;
      if (!eff) continue;
      const t = eff.getTiming();
      let frames = [];
      try { frames = eff.getKeyframes().slice(0, 12).map((k) => { const o = {}; for (const key in k) if (k[key] != null && key !== 'computedOffset') o[key] = String(k[key]); return o; }); } catch (_) {}
      const kind = a.constructor.name === 'CSSTransition' ? 'transition' : a.constructor.name === 'CSSAnimation' ? 'animation' : 'script';
      running.push({ kind, name: a.animationName || a.transitionProperty || a.id || '', duration: typeof t.duration === 'number' ? t.duration : 0, easing: t.easing, iterations: t.iterations === Infinity ? 'infinite' : t.iterations, delay: t.delay, frames });
      if (kind === 'script' && typeof t.duration === 'number' && t.duration > 0) addMotion(t.duration + 'ms', t.easing, '', 'script');
    }
  } catch (_) {}

  // ---------- meta ----------
  const meta = (sel) => (doc.querySelector(sel) || {}).content || '';
  const iconLink = doc.querySelector('link[rel="apple-touch-icon"], link[rel~="icon"][sizes], link[rel~="icon"]');
  const result = {
    version: 1,
    meta: {
      url: location.href,
      host: location.hostname,
      title: doc.title || location.hostname,
      description: meta('meta[name="description"]') || meta('meta[property="og:description"]'),
      siteName: meta('meta[property="og:site_name"]'),
      themeColor: meta('meta[name="theme-color"]'),
      favicon: iconLink ? iconLink.href : abs('/favicon.ico'),
      socialImage: metaImg[0] || '',
      lang: doc.documentElement.lang || '',
      viewport: { width: vw, height: vh, dpr: win.devicePixelRatio, scrollHeight: doc.documentElement.scrollHeight }
    },
    colors: Array.from(colorMap.values()).sort((a, b) => b.score - a.score).slice(0, 160),
    gradients: Array.from(gradientMap.values()).sort((a, b) => b.area - a.area).slice(0, 40),
    vars,
    fonts: Array.from(fontMap.values()).sort((a, b) => b.chars - a.chars).slice(0, 30),
    fontFaces,
    loadedFonts,
    images: Array.from(imageMap.values()).slice(0, 600),
    svgs,
    lottie: Array.from(lottie).filter(Boolean).slice(0, 30),
    motion: {
      easings: Array.from(easingMap.values()).sort((a, b) => b.count - a.count).slice(0, 40),
      durations: Array.from(durationMap.entries()).map(([k, v]) => ({ value: k, count: v })).sort((a, b) => b.count - a.count).slice(0, 30),
      keyframes: keyframes.slice(0, 80),
      animationNames: Array.from(animNames.entries()).map(([k, v]) => ({ name: k, count: v })),
      running
    },
    blockedSheets: Array.from(new Set(blockedSheets)).slice(0, 40),
    stats: { elements: total, visited, ms: Math.round(performance.now() - t0) }
  };
  return result;
})();
