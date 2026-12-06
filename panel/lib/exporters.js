// Generators for palette / motion export files
import { hexToRgb, formatColor } from './color.js';
import { parseEasing, aeInfluence } from './easing.js';

const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'color';

export function paletteJson(data, colors) {
  return JSON.stringify({
    source: data.meta.url,
    extracted: new Date().toISOString(),
    colors: colors.map((c) => ({ hex: c.hex, alpha: c.alpha, rgb: hexToRgb(c.hex), roles: c.roles, uses: c.count })),
    tokens: data.vars.filter((v) => v.kind === 'color').map((v) => ({ name: v.name, value: v.value, hex: v.hex, alpha: v.alpha })),
    gradients: data.gradients.map((g) => g.css)
  }, null, 2);
}

export function paletteCss(data, colors) {
  const lines = colors.map((c, i) => `  --pluck-${i + 1}: ${formatColor(c.hex, c.alpha, 'hex')};`);
  const tokens = data.vars.filter((v) => v.kind === 'color').map((v) => `  ${v.name}: ${v.value};`);
  const grads = data.gradients.map((g, i) => `  --pluck-gradient-${i + 1}: ${g.css};`);
  return `/* Pluck · ${data.meta.url} */\n:root {\n${lines.join('\n')}\n${tokens.length ? '\n  /* site tokens */\n' + tokens.join('\n') + '\n' : ''}${grads.length ? '\n  /* gradients */\n' + grads.join('\n') + '\n' : ''}}\n`;
}

/** After Effects ExtendScript: builds a palette comp with solids + a "Palette" null with Color Controls. */
export function paletteAeJsx(data, colors) {
  const list = colors.slice(0, 24).map((c) => {
    const [r, g, b] = hexToRgb(c.hex).map((v) => +(v / 255).toFixed(4));
    return `[${r}, ${g}, ${b}, "${c.hex}"]`;
  });
  const name = `Pluck · ${data.meta.host}`.replace(/"/g, '');
  return `// ${name}
// After Effects: File > Scripts > Run Script File… and pick this file.
(function () {
  var colors = [${list.join(', ')}];
  app.beginUndoGroup("Pluck palette");
  var comp = app.project.items.addComp("${name}", 1920, 1080, 1, 10, 30);
  var w = Math.ceil(1920 / colors.length);
  for (var i = colors.length - 1; i >= 0; i--) {
    var c = colors[i];
    var solid = comp.layers.addSolid([c[0], c[1], c[2]], c[3], w, 1080, 1);
    solid.property("Position").setValue([w * i + w / 2, 540]);
  }
  var ctrl = comp.layers.addNull();
  ctrl.name = "Palette";
  for (var j = 0; j < colors.length; j++) {
    var fx = ctrl.property("Effects").addProperty("ADBE Color Control");
    fx.name = colors[j][3];
    fx.property(1).setValue([colors[j][0], colors[j][1], colors[j][2]]);
  }
  comp.openInViewer();
  app.endUndoGroup();
})();
`;
}

export function motionJson(data) {
  return JSON.stringify({
    source: data.meta.url,
    easings: data.motion.easings.map((e) => {
      const p = parseEasing(e.value);
      const ae = aeInfluence(p);
      return {
        css: e.value,
        bezier: p.type === 'bezier' ? p.p : null,
        uses: e.count,
        durations: e.durations,
        properties: e.props,
        afterEffects: ae ? { outgoingInfluence: ae.outInf, incomingInfluence: ae.inInf, outgoingSpeedFactor: +ae.outSpeed.toFixed(3), incomingSpeedFactor: +ae.inSpeed.toFixed(3) } : null
      };
    }),
    durations: data.motion.durations,
    tokens: data.vars.filter((v) => v.kind === 'easing' || v.kind === 'duration'),
    keyframes: data.motion.keyframes.map((k) => k.name),
    running: data.motion.running
  }, null, 2);
}

export function keyframesCss(data) {
  return data.motion.keyframes.map((k) => k.css).join('\n\n');
}

export function fontsJson(data, families) {
  return JSON.stringify({
    source: data.meta.url,
    families: families.map((f) => ({
      family: f.family, stack: f.stack, source: f.source, share: +f.share.toFixed(3),
      weights: Object.keys(f.weights), sizes: Object.keys(f.sizes),
      files: f.faces.flatMap((x) => x.files.map((fl) => ({ weight: x.weight, style: x.style, url: fl.url, format: fl.format })))
    }))
  }, null, 2);
}

export { slug };
