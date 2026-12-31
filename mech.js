/* Orbit Golf: drawing and effects for newer mechanics. Loaded after physics.js, before game.js.
   Register with window.OGMech: draws (fn(cx, world, flight|null, time, H)) and events ({ name: fn(ev, flight, H) }).
   H = { pop, burst, spawn, ring, play, buzz, shake, now, TAU, lerp, clamp } from game.js. */
(function (root) {
  const M = root.OGMech = root.OGMech || { draws: [], events: {} };
})(typeof self !== 'undefined' ? self : this);

/* mech2: phase rings (ghost through solids), speed gates (x2 / x0.5), cannons (catch, hold, fire). */
(function (root) {
  'use strict';
  const M = root.OGMech = root.OGMech || { draws: [], events: {} };
  if (typeof document === 'undefined') return;
  const TAU = Math.PI * 2;
  const FAST = '70,190,255', SLOW = '255,130,70', CAN = '255,225,140';
  const sprites = new Map();
  function glow(cx, rgb, x, y, r, a) {
    if (a <= 0 || r <= 0) return;
    let s = sprites.get(rgb);
    if (!s) {
      s = document.createElement('canvas'); s.width = s.height = 96;
      const g = s.getContext('2d'), gr = g.createRadialGradient(48, 48, 0, 48, 48, 48);
      gr.addColorStop(0, `rgba(${rgb},1)`); gr.addColorStop(0.25, `rgba(${rgb},0.45)`);
      gr.addColorStop(0.6, `rgba(${rgb},0.1)`); gr.addColorStop(1, `rgba(${rgb},0)`);
      g.fillStyle = gr; g.fillRect(0, 0, 96, 96);
      sprites.set(rgb, s);
    }
    cx.globalAlpha = Math.min(1, a);
    cx.drawImage(s, x - r, y - r, r * 2, r * 2);
    cx.globalAlpha = 1;
  }
  const hue = (t, k) => `hsla(${((t * 90 + k) % 360).toFixed(0)},100%,72%,`;
  function seg(cx, x0, y0, x1, y1) { cx.beginPath(); cx.moveTo(x0, y0); cx.lineTo(x1, y1); cx.stroke(); }
  const fade = (t0, now, k) => t0 ? Math.max(0, 1 - (now - t0) * k) : 0;

  // ---- phase rings: a prismatic ring with a little ghost inside
  function ghost(cx, x, y, s, fill) {
    cx.beginPath();
    cx.moveTo(x - s, y + s);
    cx.lineTo(x - s, y - s * 0.1);
    cx.arc(x, y - s * 0.1, s, Math.PI, 0);
    cx.lineTo(x + s, y + s);
    for (let k = 0; k < 3; k++) { const x0 = x + s - (k + 0.5) * (2 * s / 3); cx.quadraticCurveTo(x0, y + s * 0.55, x0 - s / 3, y + s); }
    cx.closePath(); cx.fillStyle = fill; cx.fill();
    cx.fillStyle = '#1a1030';
    cx.beginPath(); cx.arc(x - s * 0.38, y - s * 0.15, s * 0.2, 0, TAU); cx.arc(x + s * 0.38, y - s * 0.15, s * 0.2, 0, TAU); cx.fill();
  }
  function drawPhases(cx, w, fl, time, H) {
    const now = H.now();
    for (let i = 0; i < w.phases.length; i++) {
      const o = w.phases[i], used = !!(fl && (fl.phUsed & (1 << i))), al = used ? 0.3 : 1, hit = fade(o.hitT, now, 2);
      cx.globalCompositeOperation = 'lighter';
      glow(cx, '200,160,255', o.x, o.y, o.r * 1.9 + hit * 20, (0.4 + 0.15 * Math.sin(time * 3 + i) + hit * 0.5) * al);
      cx.lineWidth = 3;
      for (let k = 0; k < 6; k++) {   // six coloured arcs chase round
        const a = time * 1.6 + k * TAU / 6;
        cx.strokeStyle = hue(time, k * 60) + (0.9 * al) + ')';
        cx.beginPath(); cx.arc(o.x, o.y, o.r - 1, a, a + TAU / 6 - 0.12); cx.stroke();
      }
      cx.setLineDash([2, 5]); cx.lineDashOffset = time * 10; cx.lineWidth = 1.2;
      cx.strokeStyle = `rgba(235,220,255,${0.5 * al})`;
      cx.beginPath(); cx.arc(o.x, o.y, o.r + 5 + Math.sin(time * 2.4 + i) * 1.5, 0, TAU); cx.stroke();
      cx.setLineDash([]); cx.lineDashOffset = 0;
      cx.globalCompositeOperation = 'source-over';
      cx.globalAlpha = al * (0.75 + 0.25 * Math.sin(time * 2 + i));
      ghost(cx, o.x, o.y + Math.sin(time * 2.5 + i) * 1.2, 6.5, '#f3ecff');
      cx.globalAlpha = 1;
    }
    if (fl && fl.phT > 0 && !fl.end) {   // the comet is ghostly: a prismatic aura and a draining timer ring
      const u = fl.phT / (fl._m2ph || fl.phT), x = fl.x, y = fl.y, warn = u < 0.3 && Math.sin(time * 30) > 0;
      cx.globalCompositeOperation = 'lighter';
      glow(cx, warn ? '255,255,255' : '200,160,255', x, y, 30, 0.6);
      cx.lineWidth = 2.5; cx.lineCap = 'round';
      cx.strokeStyle = hue(time * 3, 0) + (warn ? 1 : 0.85) + ')';
      cx.beginPath(); cx.arc(x, y, 13, -Math.PI / 2, -Math.PI / 2 + TAU * u); cx.stroke();
      cx.globalCompositeOperation = 'source-over';
    }
  }

  // ---- speed gates: two pylons, a shimmering line, a badge that says what it does
  function drawGates(cx, w, fl, time, H) {
    const now = H.now();
    for (let i = 0; i < w.sgates.length; i++) {
      const g = w.sgates[i], fast = g.f >= 1, c = fast ? FAST : SLOW, used = !!(fl && (fl.sgUsed & (1 << i))), al = used ? 0.3 : 1;
      const hit = fade(g.hitT, now, 1.8), len = Math.sqrt(g.l2), ux = g.dx / len, uy = g.dy / len, nx = -uy, ny = ux;
      const mx = (g.x0 + g.x1) / 2, my = (g.y0 + g.y1) / 2;
      cx.globalCompositeOperation = 'lighter';
      // a soft band either side
      const gr = cx.createLinearGradient(mx - nx * 12, my - ny * 12, mx + nx * 12, my + ny * 12);
      gr.addColorStop(0, `rgba(${c},0)`); gr.addColorStop(0.5, `rgba(${c},${(0.22 + hit * 0.3) * al})`); gr.addColorStop(1, `rgba(${c},0)`);
      cx.fillStyle = gr;
      cx.beginPath(); cx.moveTo(g.x0 - nx * 12, g.y0 - ny * 12); cx.lineTo(g.x1 - nx * 12, g.y1 - ny * 12); cx.lineTo(g.x1 + nx * 12, g.y1 + ny * 12); cx.lineTo(g.x0 + nx * 12, g.y0 + ny * 12); cx.fill();
      // dashes stream along the line: quick for overdrive, lazy for brake
      cx.setLineDash(fast ? [10, 6] : [3, 9]); cx.lineDashOffset = -time * (fast ? 90 : 12);
      cx.strokeStyle = `rgba(${c},${0.9 * al})`; cx.lineWidth = 2.4; cx.lineCap = 'butt';
      seg(cx, g.x0, g.y0, g.x1, g.y1);
      cx.setLineDash([]); cx.lineDashOffset = 0;
      // chevrons across the line: pointing out (speed up) or in (slow down), both ways
      cx.lineWidth = 2; cx.lineCap = 'round'; cx.lineJoin = 'round';
      const nc = Math.max(1, Math.floor(len / 48));
      for (let k = 0; k < nc; k++) {
        const t = (k + 0.5) / nc; if (Math.abs(t - 0.5) < 0.12 && nc > 1) continue;
        const px = g.x0 + g.dx * t, py = g.y0 + g.dy * t;
        for (const sd of [1, -1]) {
          const ph = (time * (fast ? 2.2 : 0.8) + k * 0.3) % 1, d = fast ? 5 + ph * 8 : 13 - ph * 8, dir = fast ? sd : -sd;
          cx.strokeStyle = `rgba(${c},${Math.sin(ph * Math.PI) * 0.8 * al})`;
          const qx = px + nx * d * sd, qy = py + ny * d * sd, s = 4;
          cx.beginPath();
          cx.moveTo(qx - nx * dir * s - ux * s * 1.2, qy - ny * dir * s - uy * s * 1.2); cx.lineTo(qx, qy); cx.lineTo(qx - nx * dir * s + ux * s * 1.2, qy - ny * dir * s + uy * s * 1.2);
          cx.stroke();
        }
      }
      for (const [px, py] of [[g.x0, g.y0], [g.x1, g.y1]]) glow(cx, c, px, py, 12 + hit * 8, 0.8 * al);
      glow(cx, c, mx, my, 22 + hit * 18, (0.5 + hit * 0.5) * al);
      cx.globalCompositeOperation = 'source-over';
      for (const [px, py] of [[g.x0, g.y0], [g.x1, g.y1]]) {
        cx.fillStyle = '#0d1526'; cx.strokeStyle = `rgba(${c},${al})`; cx.lineWidth = 1.6;
        cx.beginPath(); cx.arc(px, py, 3.6, 0, TAU); cx.fill(); cx.stroke();
      }
      cx.fillStyle = used ? '#2a2f3c' : '#0d1526'; cx.strokeStyle = `rgba(${c},${al})`; cx.lineWidth = 2;
      cx.beginPath(); cx.arc(mx, my, 11, 0, TAU); cx.fill(); cx.stroke();
      cx.fillStyle = `rgba(${fast ? '225,245,255' : '255,232,215'},${al})`;
      cx.font = 'bold 11px system-ui, sans-serif'; cx.textAlign = 'center'; cx.textBaseline = 'middle';
      cx.fillText(fast ? '\u00d7' + (+g.f.toFixed(1)) : g.f === 0.5 ? '\u00bd' : '\u00d7' + (+g.f.toFixed(2)), mx, my + 0.5);
    }
  }

  // ---- cannons: a barrel on a turret, a dotted aim line, a charge ring while loaded
  function drawCannons(cx, w, fl, time, H) {
    const now = H.now();
    for (let i = 0; i < w.cannons.length; i++) {
      const o = w.cannons[i], loaded = !!(fl && fl.cn && fl.cn.o === o && !fl.end), used = !!(fl && (fl.cnUsed & (1 << i))) && !loaded;
      const al = used ? 0.35 : 1, fire = fade(o.fireT, now, 4), hit = fade(o.hitT, now, 3);
      const a = o.rot, ca = Math.cos(a), sa = Math.sin(a), rec = fire * 5;
      cx.globalCompositeOperation = 'lighter';
      glow(cx, CAN, o.x, o.y, 28 + hit * 12 + (loaded ? 6 : 0), (0.3 + hit * 0.4 + (loaded ? 0.35 : 0)) * al);
      cx.setLineDash([3, 5]); cx.lineDashOffset = time * 8; cx.strokeStyle = `rgba(${CAN},${0.35 * al})`; cx.lineWidth = 1.2;
      cx.beginPath(); cx.arc(o.x, o.y, o.r, 0, TAU); cx.stroke(); cx.setLineDash([]); cx.lineDashOffset = 0;
      // aim line
      cx.setLineDash([2, 6]); cx.lineDashOffset = -time * 24;
      const L = o.spin ? 46 : 70;
      const ag = cx.createLinearGradient(o.x + ca * 20, o.y + sa * 20, o.x + ca * (20 + L), o.y + sa * (20 + L));
      ag.addColorStop(0, `rgba(${CAN},${0.75 * al})`); ag.addColorStop(1, `rgba(${CAN},0)`);
      cx.strokeStyle = ag; cx.lineWidth = 1.6;
      seg(cx, o.x + ca * 20, o.y + sa * 20, o.x + ca * (20 + L), o.y + sa * (20 + L));
      cx.setLineDash([]); cx.lineDashOffset = 0;
      if (o.spin) {   // which way it turns
        const d = o.spin > 0 ? 1 : -1, r = o.r + 4, b0 = a + Math.PI * 0.35 * d, b1 = a + Math.PI * 0.95 * d;
        cx.strokeStyle = `rgba(${CAN},${0.55 * al})`; cx.lineWidth = 1.4; cx.lineCap = 'round';
        cx.beginPath(); cx.arc(o.x, o.y, r, Math.min(b0, b1), Math.max(b0, b1)); cx.stroke();
        const ex = o.x + Math.cos(b1) * r, ey = o.y + Math.sin(b1) * r, tx = -Math.sin(b1) * d, ty = Math.cos(b1) * d;
        seg(cx, ex, ey, ex - tx * 4 + Math.cos(b1) * 3, ey - ty * 4 + Math.sin(b1) * 3);
        seg(cx, ex, ey, ex - tx * 4 - Math.cos(b1) * 3, ey - ty * 4 - Math.sin(b1) * 3);
      }
      if (loaded) {   // charge ring fills until it fires
        const u = 1 - fl.cn.left / o.n;
        cx.strokeStyle = `rgba(${CAN},0.95)`; cx.lineWidth = 3; cx.lineCap = 'round';
        cx.beginPath(); cx.arc(o.x, o.y, 16, -Math.PI / 2, -Math.PI / 2 + TAU * u); cx.stroke();
      }
      cx.globalCompositeOperation = 'source-over';
      // barrel
      cx.save(); cx.translate(o.x, o.y); cx.rotate(a); cx.globalAlpha = al;
      const bl = 20 - rec;
      const bg = cx.createLinearGradient(0, -6, 0, 6);
      bg.addColorStop(0, '#9aa6c0'); bg.addColorStop(0.45, '#e9eefc'); bg.addColorStop(1, '#4b5470');
      cx.fillStyle = bg; cx.fillRect(0, -5.5, bl, 11);
      cx.fillStyle = loaded ? `rgb(${CAN})` : '#c9d2ea'; cx.fillRect(bl - 4, -7, 4, 14);
      cx.strokeStyle = `rgba(${CAN},0.9)`; cx.lineWidth = 1; cx.strokeRect(bl - 4, -7, 4, 14);
      cx.restore();
      // turret
      cx.globalAlpha = al;
      cx.fillStyle = '#1b2036'; cx.strokeStyle = `rgb(${CAN})`; cx.lineWidth = 2;
      cx.beginPath(); cx.arc(o.x, o.y, 9.5, 0, TAU); cx.fill(); cx.stroke();
      cx.fillStyle = loaded ? '#fff6d8' : `rgba(${CAN},0.6)`;
      cx.beginPath(); cx.arc(o.x, o.y, 3.2, 0, TAU); cx.fill();
      cx.globalAlpha = 1;
    }
  }


  M.draws.push(function (cx, w, fl, time, H) {
    if (w.phases && w.phases.length) drawPhases(cx, w, fl, time, H);
    if (w.sgates && w.sgates.length) drawGates(cx, w, fl, time, H);
    if (w.cannons && w.cannons.length) drawCannons(cx, w, fl, time, H);
  });

  const RAINBOW = ['255,120,160', '255,200,90', '140,255,150', '110,220,255', '190,140,255'];
  M.events.phase = function (ev, f, H) {
    const o = ev.o; o.hitT = H.now(); if (f) f._m2ph = o.n;
    H.pop('Ghost mode!', o.x, o.y - 26, '#e2c9ff');
    H.play('phase'); H.buzz([6, 20, 6]);
    RAINBOW.forEach((c, k) => H.burst(o.x, o.y, 5, 120, c, 0.7, 2));
    H.ring({ x: o.x, y: o.y, max: 0.5, r0: 8, r1: 44, rgb: '220,190,255', w: 2.5 });
  };
  M.events.phaseoff = function (ev, f, H) {
    H.pop('Solid', ev.x, ev.y - 18, '#cfc2e6');
    H.play('phaseoff'); H.buzz(6);
    H.ring({ x: ev.x, y: ev.y, max: 0.3, r0: 18, r1: 6, rgb: '220,190,255', w: 2 });
  };
  M.events.speedgate = function (ev, f, H) {
    const g = ev.g, fast = ev.f >= 1, c = fast ? FAST : SLOW;
    g.hitT = H.now();
    H.pop(fast ? 'Overdrive!' : 'Brake!', ev.x, ev.y - 22, fast ? '#8fd6ff' : '#ffb08a');
    H.play(fast ? 'overdrive' : 'brake'); H.buzz(fast ? 14 : [6, 30, 6]);
    if (fast) H.shake(4);
    H.ring({ x: ev.x, y: ev.y, max: 0.35, r0: fast ? 6 : 34, r1: fast ? 34 : 6, rgb: c, w: 2.5 });
    if (f) {
      const sp = Math.hypot(f.vx, f.vy) || 1, ux = f.vx / sp, uy = f.vy / sp;
      for (let i = 0; i < 14; i++) {
        const k = fast ? -(40 + Math.random() * 160) : 30 + Math.random() * 80, j = (Math.random() - 0.5) * 60;
        H.spawn(ev.x, ev.y, ux * k - uy * j, uy * k + ux * j, 0.3 + Math.random() * 0.3, 1.2 + Math.random() * 1.5, c, 3);
      }
    }
  };
  M.events.cannon = function (ev, f, H) {
    const o = ev.o; o.hitT = H.now();
    H.pop('Loaded!', o.x, o.y - 26, '#ffe9a8');
    H.play('cannonload'); H.buzz(10);
    H.ring({ x: o.x, y: o.y, max: 0.3, r0: 26, r1: 8, rgb: CAN, w: 2.5 });
  };
  M.events.cannonfire = function (ev, f, H) {
    const o = ev.o, ca = Math.cos(ev.a), sa = Math.sin(ev.a), mx = o.x + ca * 20, my = o.y + sa * 20;
    o.fireT = H.now();
    H.pop('Fire!', o.x, o.y - 26, '#ffd27a');
    H.play('cannon'); H.buzz([20, 20, 30]); H.shake(7);
    H.ring({ x: mx, y: my, max: 0.35, r0: 4, r1: 30, rgb: '255,210,120', w: 3 });
    for (let i = 0; i < 22; i++) {
      const a = ev.a + (Math.random() - 0.5) * 0.9, sp = 60 + Math.random() * 220;
      H.spawn(mx, my, Math.cos(a) * sp, Math.sin(a) * sp, 0.25 + Math.random() * 0.35, 1.4 + Math.random() * 2, i % 3 ? '255,200,110' : '255,255,220', 3);
    }
    H.burst(o.x, o.y, 10, 60, '200,200,220', 0.8, 2.6);
  };
})(typeof self !== 'undefined' ? self : this);
