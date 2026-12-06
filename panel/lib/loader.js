// Glowing pixel-grid loader drawn on canvas. Modes: grid | ring | wave | tri
export class PixelLoader {
  constructor(canvas, opts = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.mode = opts.mode || 'grid';
    this.color = opts.color || '#30d158';
    this.size = opts.size || canvas.clientWidth || 44;
    this.raf = 0;
    this.t0 = performance.now();
    this.phase = Array.from({ length: 81 }, () => Math.random() * Math.PI * 2);
    this.speed = Array.from({ length: 81 }, () => 1.8 + Math.random() * 2.4);
    this.resize();
  }
  resize() {
    const dpr = window.devicePixelRatio || 1;
    this.canvas.width = this.size * dpr;
    this.canvas.height = this.size * dpr;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  set(mode, color) { this.mode = mode; this.color = color; }
  start() {
    if (this.raf) return;
    const loop = (now) => { this.draw((now - this.t0) / 1000); this.raf = requestAnimationFrame(loop); };
    this.raf = requestAnimationFrame(loop);
  }
  stop() { cancelAnimationFrame(this.raf); this.raf = 0; }

  cell(x, y, s, intensity, color = this.color) {
    const c = this.ctx;
    const a = 0.1 + 0.9 * intensity;
    c.globalAlpha = a;
    c.shadowColor = color;
    c.shadowBlur = 10 * intensity;
    c.fillStyle = color;
    const r = Math.min(1.6, s / 4);
    c.beginPath();
    c.roundRect ? c.roundRect(x, y, s, s, r) : c.rect(x, y, s, s);
    c.fill();
  }

  draw(t) {
    const c = this.ctx, S = this.size;
    c.clearRect(0, 0, S, S);
    c.globalCompositeOperation = 'source-over';
    if (this.mode === 'ring') return this.drawRing(t);
    if (this.mode === 'tri') return this.drawTri(t);
    const N = 5, pad = S * 0.12, pitch = (S - pad * 2) / N, s = pitch * 0.72;
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        const k = j * N + i;
        let f = 0;
        if (this.mode === 'grid') {
          const ring = i === 0 || j === 0 || i === N - 1 || j === N - 1;
          const tw = Math.pow(Math.max(0, Math.sin(t * this.speed[k] + this.phase[k])), 3);
          f = ring ? 0.35 + 0.65 * tw : 0.15 + 0.85 * tw * 0.8;
        } else if (this.mode === 'wave') {
          if (i > j + 1) { this.cell(pad + i * pitch, pad + j * pitch, s, 0.02); continue; }
          const d = i + (N - 1 - j);
          f = 0.5 + 0.5 * Math.sin(d * 0.95 - t * 5.2);
          f = Math.pow(f, 1.6);
        }
        this.cell(pad + i * pitch, pad + j * pitch, s, f);
      }
    }
    this.ctx.globalAlpha = 1;
    this.ctx.shadowBlur = 0;
  }

  drawRing(t) {
    const N = 7, S = this.size, pad = S * 0.08, pitch = (S - pad * 2) / N, s = pitch * 0.74;
    const c = this.ctx;
    const cx = (N - 1) / 2;
    const head = (t * 4.2) % (Math.PI * 2);
    const layers = [['#ff2d55', -0.8], ['#32d2ff', 0.8], [this.color, 0]];
    for (const [col, off] of layers) {
      c.globalCompositeOperation = off === 0 ? 'source-over' : 'lighter';
      for (let j = 0; j < N; j++) {
        for (let i = 0; i < N; i++) {
          const dx = i - cx, dy = j - cx;
          const dist = Math.hypot(dx, dy);
          if (dist < 2.1 || dist > 3.4) continue;
          let ang = Math.atan2(dy, dx); if (ang < 0) ang += Math.PI * 2;
          let diff = (head - ang + Math.PI * 4) % (Math.PI * 2);
          let f = Math.max(0, 1 - diff / (Math.PI * 1.6));
          f = Math.pow(f, 1.4);
          const scale = off === 0 ? 1 : 0.5;
          this.cell(pad + i * pitch + off, pad + j * pitch, s, f * scale, col);
        }
      }
    }
    c.globalCompositeOperation = 'source-over';
    c.globalAlpha = 1; c.shadowBlur = 0;
  }

  drawTri(t) {
    const c = this.ctx, S = this.size, N = 5, pad = S * 0.12, pitch = (S - pad * 2) / N, s = pitch * 0.62;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) this.cell(pad + i * pitch + (pitch - s) / 2, pad + j * pitch + (pitch - s) / 2, s, 0.05);
    const cx = S / 2, cy = S / 2, R = S * 0.3;
    const pts = [0, 1, 2].map((k) => {
      const a = t * 1.3 + (k * Math.PI * 2) / 3 + Math.sin(t * 2 + k) * 0.25;
      const r = R * (0.85 + 0.15 * Math.sin(t * 3 + k * 2));
      return [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
    });
    c.globalAlpha = 0.95;
    c.shadowColor = this.color; c.shadowBlur = 8;
    c.strokeStyle = this.color; c.lineWidth = 1.4;
    c.beginPath(); c.moveTo(...pts[0]); c.lineTo(...pts[1]); c.lineTo(...pts[2]); c.closePath(); c.stroke();
    c.fillStyle = this.color;
    for (const p of pts) { c.beginPath(); c.arc(p[0], p[1], S * 0.065, 0, Math.PI * 2); c.fill(); }
    c.globalAlpha = 1; c.shadowBlur = 0;
  }
}
