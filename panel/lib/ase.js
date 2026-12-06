// Adobe Swatch Exchange (.ase) writer — opens in Illustrator, Photoshop, InDesign, and AE via scripts.
import { hexToRgb } from './color.js';

function utf16Name(name) {
  const chars = Array.from(name).slice(0, 60);
  const buf = new DataView(new ArrayBuffer((chars.length + 1) * 2));
  let i = 0;
  for (const ch of chars) { buf.setUint16(i, ch.charCodeAt(0), false); i += 2; }
  buf.setUint16(i, 0, false);
  return { bytes: new Uint8Array(buf.buffer), len: chars.length + 1 };
}

/** colors: [{ name, hex }] */
export function makeAse(colors, groupName = 'Pluck') {
  const blocks = [];
  const group = utf16Name(groupName);
  // group start
  {
    const b = new DataView(new ArrayBuffer(6 + 2 + group.bytes.length));
    b.setUint16(0, 0xc001); b.setUint32(2, 2 + group.bytes.length); b.setUint16(6, group.len);
    new Uint8Array(b.buffer).set(group.bytes, 8);
    blocks.push(new Uint8Array(b.buffer));
  }
  for (const c of colors) {
    const n = utf16Name(c.name || c.hex);
    const [r, g, bl] = hexToRgb(c.hex);
    const bodyLen = 2 + n.bytes.length + 4 + 12 + 2;
    const b = new DataView(new ArrayBuffer(6 + bodyLen));
    b.setUint16(0, 0x0001);
    b.setUint32(2, bodyLen);
    b.setUint16(6, n.len);
    new Uint8Array(b.buffer).set(n.bytes, 8);
    let o = 8 + n.bytes.length;
    'RGB '.split('').forEach((ch, i) => b.setUint8(o + i, ch.charCodeAt(0)));
    o += 4;
    b.setFloat32(o, r / 255); b.setFloat32(o + 4, g / 255); b.setFloat32(o + 8, bl / 255);
    b.setUint16(o + 12, 2); // normal
    blocks.push(new Uint8Array(b.buffer));
  }
  // group end
  {
    const b = new DataView(new ArrayBuffer(6));
    b.setUint16(0, 0xc002); b.setUint32(2, 0);
    blocks.push(new Uint8Array(b.buffer));
  }
  const head = new DataView(new ArrayBuffer(12));
  'ASEF'.split('').forEach((ch, i) => head.setUint8(i, ch.charCodeAt(0)));
  head.setUint16(4, 1); head.setUint16(6, 0); head.setUint32(8, blocks.length);
  return new Blob([head.buffer, ...blocks], { type: 'application/octet-stream' });
}
