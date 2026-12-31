/* Orbit Golf: the gravity simulation.
   Shared by the game, the Daily Course generator and the Node solver (tools/solve.js),
   so a shot behaves exactly the same in the preview, in play and in the solvability check.
   Course units: 360 wide, 640 tall, y grows downward. Time advances in fixed ticks of 1/240 s. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.OGPhys = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const TAU = Math.PI * 2, DEG = Math.PI / 180;

  const K = {
    W: 360, H: 640,
    DT: 1 / 240,
    COMET_R: 6,
    VMAX: 520,               // launch speed at a full pull
    MIN_POWER: 0.1,          // a release below this cancels the shot
    MAX_STEPS: 240 * 9,      // a comet still flying after 9 s is lost in orbit
    BOUNDS: [-10, -70, 370, 700],
    SKIM: 12,                // near-miss band beyond a body's crash radius
    PICK_R: 15,              // pickup reach, comet radius included
    KEY_R: 16,               // key reach
    BOOST_R: 17,             // boost ring reach
    GATE_W: 3,               // half thickness of a laser gate
    WORM_R: 16,
    SWITCH_R: 16,            // gravity switch reach
    HOOK_R: 26,              // default hook post reach (the comet swings round at this radius)
    PHASE_R: 16,             // phase ring reach
    CANNON_R: 17,            // cannon mouth reach
    SOFT2: 64
  };
  const DENSITY = { planet: 4860, sun: 6480, moon: 4680 };
  const pulseOf = (b, t) => { const c = 0.5 + 0.5 * Math.cos(b.pulse.w * t + b.pulse.p); return c * c; };

  function mkBody(d) {
    const k = d.k;
    const r = d.r || (k === 'rock' ? 10 : k === 'moon' ? 11 : k === 'jelly' ? 16 : k === 'pulsar' ? 9 : 28);
    let m = d.m;
    if (m == null) m = k === 'pulsar' ? 2.4e6 : DENSITY[k] ? DENSITY[k] * r * r : 0;
    const b = {
      k, r, m, x: d.x || 0, y: d.y || 0, cx: d.x || 0, cy: d.y || 0,
      cr: k === 'sun' ? r + (d.burn != null ? d.burn : 16) : r,
      c: d.c || null, seed: d.seed || 0, orb: null, mv: null,
      sk: k === 'planet' || k === 'sun' || k === 'moon' || k === 'pulsar',
      bnc: k === 'jelly' ? (d.e != null ? d.e : 0.9) : 0,     // jelly moons bounce the comet instead of breaking it
      m0: m, pulse: null, str: 1, flip: null
    };
    if (k === 'pulsar') b.pulse = { w: d.pw || 1.6, p: (d.pp || 0) * DEG };   // gravity throbs from full to nothing
    if (d.flip != null) {   // flip [id, before, after]: pull scaled by 'before' until switch id is hit, then by 'after' (-1 = push)
      const f = [].concat(d.flip);
      b.flip = { id: f[0] | 0, b: f[1] != null ? f[1] : 1, a: f[2] != null ? f[2] : -1 };
    }
    if (d.orb) b.orb = { at: d.orb.at, c: d.orb.c, r: d.orb.r, w: d.orb.w || 0, p: (d.orb.p || 0) * DEG };
    if (d.mv) b.mv = { dx: d.mv[0], dy: d.mv[1], w: d.mv[2], p: (d.mv[3] || 0) * DEG };
    return b;
  }

  /* Turn a level definition into a world the simulation can step. */
  function build(def) {
    const w = {
      def, tee: def.tee.slice(), bodies: [], solid: [], pull: [], moving: [], pulsars: [],
      fields: [], nebulae: [], pads: [], keys: [], gates: [], boosts: [], worms: [], arcs: [], picks: [], goal: null,
      winds: [], switches: [], flipb: [], hooks: [], phases: [], sgates: [], cannons: []
    };
    (def.bodies || []).forEach(d => w.bodies.push(mkBody(d)));
    (def.belts || []).forEach((bt, bi) => {
      const n = bt.n, gap = bt.gap || 0;
      for (let i = gap; i < n; i++) {
        w.bodies.push(mkBody({
          k: 'rock', r: bt.rr || 9, seed: bi * 31 + i,
          orb: { at: bt.at, c: bt.at == null ? [bt.x, bt.y] : null, r: bt.r, w: bt.w || 0, p: (bt.p || 0) + i * 360 / n }
        }));
      }
    });
    (def.rocks || []).forEach((rk, i) => {
      w.bodies.push(mkBody({ k: 'rock', x: rk[0], y: rk[1], r: rk[2] || 11, seed: 100 + i, mv: rk[3] || null }));
    });
    const g = def.goal;
    w.goal = mkBody({ k: 'goal', x: g.x, y: g.y, r: g.r || 17, m: g.m != null ? g.m : 1.2e6, orb: g.orb, mv: g.mv });
    w.goal.cr = 0;
    let si = 0;
    w.bodies.forEach(b => {
      if (b.cr > 0) { w.solid.push(b); if (b.sk) b.si = si++; }
      if (b.m) w.pull.push(b);
      if (b.orb || b.mv) w.moving.push(b);
      if (b.pulse) w.pulsars.push(b);
      if (b.flip) w.flipb.push(b);
    });
    if (w.goal.m) w.pull.push(w.goal);
    if (w.goal.orb || w.goal.mv) w.moving.push(w.goal);
    (def.fields || []).forEach(f => w.fields.push({ x: f.x, y: f.y, r: f.r, s: f.s || 2400 }));
    // jelly pads: flat gummy walls (capsules) that bounce the comet like a billiard cushion
    (def.pads || []).forEach(p => w.pads.push({ x0: p[0], y0: p[1], x1: p[2], y1: p[3], r: p[4] || 10, e: p[5] != null ? p[5] : 0.9 }));
    (def.nebulae || []).forEach(n => w.nebulae.push({ x: n.x, y: n.y, r: n.r, d: n.d || 1.6, c: n.c || 0 }));
    (def.worms || []).forEach(p => {
      const a = { x: p[0], y: p[1], to: null, pair: w.worms.length >> 1 };
      const b = { x: p[2], y: p[3], to: a, pair: a.pair };
      a.to = b;
      w.worms.push(a, b);
    });
    (def.arcs || []).forEach(a => {
      const gc = (a.gap ? a.gap[0] : 0) * DEG, gw = (a.gap ? a.gap[1] : 0) * DEG;
      w.arcs.push({
        at: a.at, x: a.x || 0, y: a.y || 0, cx: a.x || 0, cy: a.y || 0, r: a.r, th: a.th || 8,
        a0: gc + gw / 2, span: TAU - gw, spin: a.spin || 0, p: (a.p || 0) * DEG
      });
    });
    (def.picks || []).forEach(p => w.picks.push({ x: p[0], y: p[1] }));
    // keys [x, y, id] switch off every laser gate [x0, y0, x1, y1, id] of the same id, for the rest of that shot
    (def.keys || []).forEach(k => w.keys.push({ x: k[0], y: k[1], id: k[2] || 0 }));
    (def.gates || []).forEach(g => w.gates.push({ x0: g[0], y0: g[1], x1: g[2], y1: g[3], id: g[4] || 0 }));
    // boost rings [x, y, direction in degrees, speed added]: fly through one and it flings you its way, once a shot
    (def.boosts || []).forEach(b => w.boosts.push({ x: b[0], y: b[1], a: (b[2] || 0) * DEG, s: b[3] || 220 }));
    // solar wind [x0, y0, x1, y1, half width, push, direction in degrees]: a strip that pushes the comet while it is inside.
    // It blows from (x0, y0) toward (x1, y1) unless a direction is given
    (def.winds || []).forEach(p => {
      const dx = p[2] - p[0], dy = p[3] - p[1], len = Math.hypot(dx, dy) || 1, ux = dx / len, uy = dy / len;
      const a = p[6] != null ? p[6] * DEG : Math.atan2(uy, ux), f = p[5] != null ? p[5] : 300;
      w.winds.push({ x0: p[0], y0: p[1], x1: p[2], y1: p[3], ux, uy, len, hw: p[4] || 30, s: f, a, ax: Math.cos(a) * f, ay: Math.sin(a) * f });
    });
    // gravity switches [x, y, id]: fly through one and every body with flip [id, ...] changes its pull for the rest of the shot
    (def.switches || []).forEach(p => w.switches.push({ x: p[0], y: p[1], id: p[2] || 0 }));
    // hook posts [x, y, turn in degrees, reach]: the comet catches the post, swings round it at the same speed
    // and lets go once its heading has turned by exactly 'turn', the way it was already curling. Once a shot
    (def.hooks || []).forEach(p => w.hooks.push({ x: p[0], y: p[1], turn: (p[2] != null ? p[2] : 180) * DEG, r: p[3] || K.HOOK_R }));
    // phase rings [x, y, seconds, reach]: fly through one and the comet turns ghostly for that long (default 1.2 s): it passes
    // through planets, suns, moons, rocks, jelly, pads, shields and laser gates. Gravity still pulls. A body you ghost
    // through can't give a skim that shot. If it wears off inside something, you crash. Once a shot each
    (def.phases || []).forEach(p => w.phases.push({ x: p[0], y: p[1], n: Math.max(1, Math.round((p[2] || 1.2) / K.DT)), r: p[3] || K.PHASE_R }));
    // speed gates [x0, y0, x1, y1, factor]: cross the line either way and your speed is multiplied by factor
    // (2 = overdrive, 0.5 = brake), heading unchanged. Once a shot each
    (def.sgates || []).forEach(p => {
      const dx = p[2] - p[0], dy = p[3] - p[1];
      w.sgates.push({ x0: p[0], y0: p[1], x1: p[2], y1: p[3], dx, dy, l2: dx * dx + dy * dy || 1, f: p[4] != null ? p[4] : 2 });
    });
    // cannons [x, y, aim in degrees, speed, spin in deg/s, hold in s, reach]: fly into the mouth and the barrel holds you for
    // 'hold' (default 0.5 s), then fires you the way it points at 'speed' (default 300). A spinning barrel fires
    // wherever it points at that moment. Once a shot each
    (def.cannons || []).forEach(p => w.cannons.push({
      x: p[0], y: p[1], a: (p[2] || 0) * DEG, s: p[3] || 300, spin: (p[4] || 0) * DEG,
      n: Math.max(1, Math.round((p[5] != null ? p[5] : 0.5) / K.DT)), rot: (p[2] || 0) * DEG, r: p[6] || K.CANNON_R
    }));
    w.isMoving = w.moving.length > 0 || w.pulsars.length > 0 || w.arcs.some(a => a.spin) || w.cannons.some(c => c.spin);
    setTime(w, 0);
    if (w.flipb.length) applyFlips(w, 0);
    return w;
  }

  // set the pull of every switch-linked body for a shot whose pressed switches are 'mask'
  function applyFlips(w, mask) {
    const L = w.flipb;
    for (let i = 0; i < L.length; i++) {
      const b = L[i], f = b.flip;
      b.m = (b.pulse ? b.m0 * b.str : b.m0) * (mask & (1 << f.id) ? f.a : f.b);
    }
  }

  function setTime(w, t) {
    const mv = w.moving;
    for (let i = 0; i < mv.length; i++) {
      const b = mv[i];
      let bx = b.x, by = b.y;
      if (b.orb) {
        let ox, oy;
        if (b.orb.at != null) { const p = w.bodies[b.orb.at]; ox = p.cx; oy = p.cy; }
        else { ox = b.orb.c ? b.orb.c[0] : b.x; oy = b.orb.c ? b.orb.c[1] : b.y; }
        const a = b.orb.p + b.orb.w * t;
        bx = ox + b.orb.r * Math.cos(a);
        by = oy + b.orb.r * Math.sin(a);
      }
      if (b.mv) {
        const s = Math.sin(b.mv.w * t + b.mv.p);
        bx += b.mv.dx * s;
        by += b.mv.dy * s;
      }
      b.cx = bx; b.cy = by;
    }
    for (let i = 0; i < w.pulsars.length; i++) {
      const b = w.pulsars[i];
      b.str = pulseOf(b, t);
      b.m = b.m0 * b.str;
    }
    for (let i = 0; i < w.arcs.length; i++) {
      const a = w.arcs[i];
      if (a.at === 'goal') { a.cx = w.goal.cx; a.cy = w.goal.cy; }
      else if (a.at != null) { a.cx = w.bodies[a.at].cx; a.cy = w.bodies[a.at].cy; }
      a.rot = a.p + a.spin * t;
    }
    const Cn = w.cannons;
    if (Cn) for (let i = 0; i < Cn.length; i++) Cn[i].rot = Cn[i].a + Cn[i].spin * t;
  }

  const A = [0, 0];
  function accel(w, x, y) {
    let ax = 0, ay = 0;
    const B = w.pull;
    for (let i = 0; i < B.length; i++) {
      const b = B[i], dx = b.cx - x, dy = b.cy - y;
      const r2 = dx * dx + dy * dy + K.SOFT2;
      const k = b.m / (r2 * Math.sqrt(r2));
      ax += dx * k; ay += dy * k;
    }
    const F = w.fields;
    for (let i = 0; i < F.length; i++) {
      const f = F[i], dx = x - f.x, dy = y - f.y, d2 = dx * dx + dy * dy;
      if (d2 < f.r * f.r && d2 > 1e-6) {
        const d = Math.sqrt(d2), k = f.s * (1 - d / f.r) / d;
        ax += dx * k; ay += dy * k;
      }
    }
    const Wd = w.winds;
    if (Wd) for (let i = 0; i < Wd.length; i++) {
      const s = Wd[i], qx = x - s.x0, qy = y - s.y0, t = qx * s.ux + qy * s.uy;
      if (t >= 0 && t <= s.len) {
        const n = qx * s.uy - qy * s.ux;
        if (n < s.hw && n > -s.hw) { ax += s.ax; ay += s.ay; }
      }
    }
    A[0] = ax; A[1] = ay;
  }

  /* One comet in flight. Velocity Verlet, one fixed tick per step. */
  function Flight(w, tick0, vx, vy) {
    this.w = w;
    this.tick = tick0; this.n = 0;
    this.x = w.tee[0]; this.y = w.tee[1];
    this.vx = vx; this.vy = vy;
    this.end = null; this.hit = null;
    this.got = 0; this.npick = 0;
    this.skim = 0; this.band = 0; this.skimmed = 0;
    this.inWorm = null; this.inField = 0; this.inNeb = 0; this.bounces = 0;
    this.keys = 0; this.boosted = 0; this.warps = 0;
    this.sw = 0; this.flips = 0; this.inWind = 0; this.hk = null; this.hooked = 0; this.hooks = 0;
    this.phT = 0; this.phUsed = 0; this.sgUsed = 0; this.cn = null; this.cnUsed = 0;
    setTime(w, tick0 * K.DT);
    if (w.flipb.length) applyFlips(w, 0);
    accel(w, this.x, this.y);
    this.ax = A[0]; this.ay = A[1];
  }

  Flight.prototype.step = function (ev) {
    if (this.end) return;
    const w = this.w, dt = K.DT, cr = K.COMET_R, ox = this.x, oy = this.y;
    if (this.hk) this.ride(ev);   // swinging round a hook post
    else if (this.cn) this.hold(ev);   // loaded in a cannon
    else {
      this.x += this.vx * dt + 0.5 * this.ax * dt * dt;
      this.y += this.vy * dt + 0.5 * this.ay * dt * dt;
      this.vx += 0.5 * this.ax * dt;
      this.vy += 0.5 * this.ay * dt;
      this.tick++; this.n++;
      setTime(w, this.tick * dt);
      if (w.flipb.length) applyFlips(w, this.sw);
      accel(w, this.x, this.y);
      this.vx += 0.5 * A[0] * dt; this.vy += 0.5 * A[1] * dt;
      this.ax = A[0]; this.ay = A[1];
    }
    let x = this.x, y = this.y;

    // nebulae: thick gas slows the comet, most at the core, so gravity bends it harder
    const N = w.nebulae;
    for (let i = 0; i < N.length; i++) {
      const nb = N[i], bit = 1 << i, ddx = x - nb.x, ddy = y - nb.y, q = (ddx * ddx + ddy * ddy) / (nb.r * nb.r);
      if (q < 1) {
        const k = Math.exp(-nb.d * (1 - q) * dt);
        this.vx *= k; this.vy *= k;
        if (!(this.inNeb & bit)) { this.inNeb |= bit; if (ev) ev.push({ e: 'neb', nb, x, y }); }
      } else this.inNeb &= ~bit;
    }

    // phase rings: count down, then catch
    if (this.phT) { this.phT--; if (!this.phT && ev) ev.push({ e: 'phaseoff', x, y }); }
    const Ph = w.phases;
    for (let i = 0; i < Ph.length; i++) {
      const o = Ph[i], bit = 1 << i;
      if (this.phUsed & bit) continue;
      const qx = x - o.x, qy = y - o.y;
      if (qx * qx + qy * qy < o.r * o.r) {
        this.phUsed |= bit; this.phT = o.n;
        if (ev) ev.push({ e: 'phase', o, x, y });
      }
    }
    const ph = this.phT > 0;

    // speed gates: did this tick's move cross the line?
    const Sg = w.sgates;
    for (let i = 0; i < Sg.length; i++) {
      const g = Sg[i], bit = 1 << i;
      if (this.sgUsed & bit) continue;
      const s0 = (ox - g.x0) * g.dy - (oy - g.y0) * g.dx, s1 = (x - g.x0) * g.dy - (y - g.y0) * g.dx;
      if ((s0 < 0) === (s1 < 0) || s0 === s1) continue;
      const t = s0 / (s0 - s1), ix = ox + (x - ox) * t, iy = oy + (y - oy) * t;
      const u = ((ix - g.x0) * g.dx + (iy - g.y0) * g.dy) / g.l2, m = cr / Math.sqrt(g.l2);
      if (u < -m || u > 1 + m) continue;
      this.sgUsed |= bit;
      this.vx *= g.f; this.vy *= g.f;
      if (ev) ev.push({ e: 'speedgate', g, x, y, f: g.f });
    }

    // the hole
    const g = w.goal;
    let dx = x - g.cx, dy = y - g.cy;
    if (dx * dx + dy * dy < g.r * g.r) { this.end = 'goal'; this.hit = g; return; }

    // planets, suns, moons, rocks
    const S = w.solid;
    for (let i = 0; i < S.length; i++) {
      const b = S[i];
      dx = x - b.cx; dy = y - b.cy;
      const d2 = dx * dx + dy * dy, rr = b.cr + cr;
      if (d2 < rr * rr) {
        if (ph) {   // ghosting through: no crash, and no skim from this body this shot
          if (b.sk && b.si < 30) { this.band &= ~(1 << b.si); this.skimmed |= 1 << b.si; }
          continue;
        }
        if (b.bnc) {
          const d = Math.sqrt(d2) || 1e-6, nx = dx / d, ny = dy / d, vn = this.vx * nx + this.vy * ny;
          this.x = x = b.cx + nx * (rr + 0.05); this.y = y = b.cy + ny * (rr + 0.05);
          if (vn < 0) { this.vx -= (1 + b.bnc) * vn * nx; this.vy -= (1 + b.bnc) * vn * ny; }
          this.bounces++;
          if (ev) ev.push({ e: 'bounce', b, x, y, v: -vn, hx: b.cx + nx * b.r, hy: b.cy + ny * b.r });
          continue;
        }
        this.end = b.k === 'sun' ? 'burn' : 'crash'; this.hit = b; return;
      }
      if (b.sk && b.si < 30) {
        const bit = 1 << b.si, rs = rr + K.SKIM;
        if (d2 < rs * rs) this.band |= bit;
        else if (this.band & bit) {
          this.band &= ~bit;
          if (!(this.skimmed & bit)) { this.skimmed |= bit; this.skim++; if (ev) ev.push({ e: 'skim', b, x, y }); }
        }
      }
    }

    // jelly pads
    const Pd = w.pads;
    for (let i = 0; i < Pd.length; i++) {
      const p = Pd[i], sx = p.x1 - p.x0, sy = p.y1 - p.y0, l2 = sx * sx + sy * sy || 1;
      let t = ((x - p.x0) * sx + (y - p.y0) * sy) / l2;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const qx = p.x0 + sx * t, qy = p.y0 + sy * t, ex = x - qx, ey = y - qy, rr = p.r + cr, e2 = ex * ex + ey * ey;
      if (e2 < rr * rr && !ph) {
        const d = Math.sqrt(e2) || 1e-6, nx = ex / d, ny = ey / d, vn = this.vx * nx + this.vy * ny;
        this.x = x = qx + nx * (rr + 0.05); this.y = y = qy + ny * (rr + 0.05);
        if (vn < 0) { this.vx -= (1 + p.e) * vn * nx; this.vy -= (1 + p.e) * vn * ny; }
        this.bounces++;
        if (ev) ev.push({ e: 'bounce', b: p, x, y, v: -vn, hx: qx, hy: qy });
      }
    }

    // laser gates: deadly until their key is caught
    const Gt = w.gates;
    for (let i = 0; i < Gt.length; i++) {
      const p = Gt[i];
      if (this.keys & (1 << p.id)) continue;
      const sx = p.x1 - p.x0, sy = p.y1 - p.y0, l2 = sx * sx + sy * sy || 1;
      let t = ((x - p.x0) * sx + (y - p.y0) * sy) / l2;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const ex = x - (p.x0 + sx * t), ey = y - (p.y0 + sy * t), rr = K.GATE_W + cr;
      if (ex * ex + ey * ey < rr * rr && !ph) { this.end = 'zap'; this.hit = p; return; }
    }

    // keys
    const Ky = w.keys;
    for (let i = 0; i < Ky.length; i++) {
      const k = Ky[i], bit = 1 << k.id;
      if (this.keys & bit) continue;
      dx = x - k.x; dy = y - k.y;
      if (dx * dx + dy * dy < K.KEY_R * K.KEY_R) { this.keys |= bit; if (ev) ev.push({ e: 'key', k }); }
    }

    // boost rings
    const Bo = w.boosts;
    for (let i = 0; i < Bo.length; i++) {
      const b = Bo[i], bit = 1 << i;
      if (this.boosted & bit) continue;
      dx = x - b.x; dy = y - b.y;
      if (dx * dx + dy * dy < K.BOOST_R * K.BOOST_R) {
        this.boosted |= bit;
        this.vx += Math.cos(b.a) * b.s; this.vy += Math.sin(b.a) * b.s;
        if (ev) ev.push({ e: 'boost', b });
      }
    }

    // gravity switches
    const Sw = w.switches;
    for (let i = 0; i < Sw.length; i++) {
      const s = Sw[i], bit = 1 << s.id;
      if (this.sw & bit) continue;
      dx = x - s.x; dy = y - s.y;
      if (dx * dx + dy * dy < K.SWITCH_R * K.SWITCH_R) {
        this.sw |= bit; this.flips++;
        applyFlips(w, this.sw);
        if (ev) ev.push({ e: 'switch', s });
      }
    }

    // hook posts: catch, then ride (see ride)
    const Hk = w.hooks;
    if (!this.hk && !this.cn) {
      for (let i = 0; i < Hk.length; i++) {
        const o = Hk[i], bit = 1 << i;
        if (this.hooked & bit) continue;
        dx = x - o.x; dy = y - o.y;
        if (dx * dx + dy * dy < o.r * o.r) {
          const v = Math.sqrt(this.vx * this.vx + this.vy * this.vy) || 1;
          const sg = dx * this.vy - dy * this.vx >= 0 ? 1 : -1, a0 = Math.atan2(dy, dx);
          let lead = sg * (Math.atan2(this.vy, this.vx) - a0) - Math.PI / 2;   // how far the heading already points inward
          lead = ((lead % TAU) + TAU + Math.PI) % TAU - Math.PI;
          lead = lead < 0 ? 0 : lead > Math.PI / 2 ? Math.PI / 2 : lead;
          this.hooked |= bit; this.hooks++;
          this.hk = { o, i, sg, v, a: a0, left: o.turn + lead, da: v * dt / o.r };
          this.x = x = o.x + o.r * Math.cos(a0); this.y = y = o.y + o.r * Math.sin(a0);
          this.vx = -Math.sin(a0) * sg * v; this.vy = Math.cos(a0) * sg * v;
          if (ev) ev.push({ e: 'hook', o, sg, x, y });
          break;
        }
      }
    }

    // cannons: catch, then hold (see hold)
    const Cn = w.cannons;
    if (!this.hk && !this.cn) {
      for (let i = 0; i < Cn.length; i++) {
        const o = Cn[i], bit = 1 << i;
        if (this.cnUsed & bit) continue;
        const qx = x - o.x, qy = y - o.y;
        if (qx * qx + qy * qy < o.r * o.r) {
          this.cnUsed |= bit;
          this.cn = { o, i, left: o.n, v: Math.sqrt(this.vx * this.vx + this.vy * this.vy) };
          this.x = x = o.x; this.y = y = o.y; this.vx = 0; this.vy = 0;
          if (ev) ev.push({ e: 'cannon', o, x, y });
          break;
        }
      }
    }

    // solar wind (for feedback only; the push is in accel)
    const Wd = w.winds;
    for (let i = 0; i < Wd.length; i++) {
      const s = Wd[i], bit = 1 << i, qx = x - s.x0, qy = y - s.y0, t = qx * s.ux + qy * s.uy, n = qx * s.uy - qy * s.ux;
      const inside = t >= 0 && t <= s.len && n < s.hw && n > -s.hw;
      if (inside && !(this.inWind & bit)) { this.inWind |= bit; if (ev) ev.push({ e: 'wind', s, x, y }); }
      else if (!inside) this.inWind &= ~bit;
    }

    // shield arcs
    const R = w.arcs;
    for (let i = 0; i < R.length; i++) {
      const a = R[i];
      dx = x - a.cx; dy = y - a.cy;
      const d = Math.sqrt(dx * dx + dy * dy), half = a.th / 2 + cr;
      if (Math.abs(d - a.r) < half + 2) {
        let ang = Math.atan2(dy, dx) - a.rot - a.a0;
        ang = ((ang % TAU) + TAU) % TAU;
        let hitArc = ang <= a.span && Math.abs(d - a.r) < half;
        if (!hitArc) {
          for (let e = 0; e < 2; e++) {
            const ea = a.rot + a.a0 + (e ? a.span : 0);
            const ex = a.cx + a.r * Math.cos(ea) - x, ey = a.cy + a.r * Math.sin(ea) - y;
            if (ex * ex + ey * ey < half * half) hitArc = true;
          }
        }
        if (hitArc && !ph) { this.end = 'crash'; this.hit = a; return; }
      }
    }

    // wormholes: enter one mouth, leave the other at the same offset and velocity
    const Wm = w.worms;
    if (this.inWorm) {
      const p = this.inWorm;
      dx = x - p.x; dy = y - p.y;
      if (dx * dx + dy * dy > (K.WORM_R + 4) * (K.WORM_R + 4)) this.inWorm = null;
    } else {
      for (let i = 0; i < Wm.length; i++) {
        const p = Wm[i];
        dx = x - p.x; dy = y - p.y;
        if (dx * dx + dy * dy < K.WORM_R * K.WORM_R) {
          this.x = x = p.to.x + dx; this.y = y = p.to.y + dy;
          this.inWorm = p.to; this.warps++;
          accel(w, x, y); this.ax = A[0]; this.ay = A[1];
          if (ev) ev.push({ e: 'worm', from: p, to: p.to });
          break;
        }
      }
    }

    // repulsor fields (for feedback only; the push is in accel)
    const F = w.fields;
    for (let i = 0; i < F.length; i++) {
      const f = F[i], bit = 1 << i;
      dx = x - f.x; dy = y - f.y;
      const inside = dx * dx + dy * dy < f.r * f.r;
      if (inside && !(this.inField & bit)) { this.inField |= bit; if (ev) ev.push({ e: 'field', f }); }
      else if (!inside) this.inField &= ~bit;
    }

    // stardust
    const P = w.picks;
    for (let i = 0; i < P.length; i++) {
      const bit = 1 << i;
      if (this.got & bit) continue;
      dx = x - P[i].x; dy = y - P[i].y;
      if (dx * dx + dy * dy < K.PICK_R * K.PICK_R) {
        this.got |= bit; this.npick++;
        if (ev) ev.push({ e: 'pick', i, p: P[i] });
      }
    }

    const Bd = K.BOUNDS;
    if (x < Bd[0] || y < Bd[1] || x > Bd[2] || y > Bd[3]) { this.end = 'lost'; return; }
    if (this.n >= K.MAX_STEPS) this.end = 'orbit';
  };

  /* Swing round a hook post at constant speed, gravity ignored, then let go along the tangent. */
  Flight.prototype.ride = function (ev) {
    const w = this.w, h = this.hk, o = h.o, dt = K.DT;
    this.tick++; this.n++;
    setTime(w, this.tick * dt);
    let da = h.da, done = false;
    if (da >= h.left) { da = h.left; done = true; }
    h.left -= da; h.a += h.sg * da;
    const c = Math.cos(h.a), s = Math.sin(h.a);
    this.x = o.x + o.r * c; this.y = o.y + o.r * s;
    this.vx = -s * h.sg * h.v; this.vy = c * h.sg * h.v;
    if (done) {
      this.hk = null;
      if (w.flipb.length) applyFlips(w, this.sw);
      accel(w, this.x, this.y); this.ax = A[0]; this.ay = A[1];
      if (ev) ev.push({ e: 'unhook', o, x: this.x, y: this.y });
    }
  };

  /* Sit in a cannon barrel, gravity ignored, then fire along the barrel. */
  Flight.prototype.hold = function (ev) {
    const w = this.w, h = this.cn, o = h.o, dt = K.DT;
    this.tick++; this.n++;
    setTime(w, this.tick * dt);
    if (--h.left <= 0) {
      this.cn = null;
      const a = o.rot;
      this.vx = Math.cos(a) * o.s; this.vy = Math.sin(a) * o.s;
      if (w.flipb.length) applyFlips(w, this.sw);
      accel(w, this.x, this.y); this.ax = A[0]; this.ay = A[1];
      if (ev) ev.push({ e: 'cannonfire', o, x: this.x, y: this.y, a });
    }
  };

  function launchVel(angle, power) {
    const v = K.VMAX * power;
    return [Math.cos(angle) * v, Math.sin(angle) * v];
  }

  /* Run a whole shot. Used by the solver and the Daily generator. */
  function simulate(w, tick0, angle, power, maxSteps) {
    const v = launchVel(angle, power);
    const f = new Flight(w, tick0, v[0], v[1]);
    const lim = maxSteps || K.MAX_STEPS;
    while (!f.end && f.n < lim) f.step(null);
    return f;
  }

  /* The short dotted preview: the first few tenths of a second of the real flight. */
  function preview(w, tick0, vx, vy, steps, every, out) {
    const f = new Flight(w, tick0, vx, vy);
    out.length = 0;
    for (let i = 1; i <= steps && !f.end; i++) {
      f.step(null);
      if (i % every === 0 || f.end) out.push(f.x, f.y);
    }
    setTime(w, tick0 * K.DT);
    return f.end;
  }

  return { K, DEG, TAU, build, setTime, Flight, simulate, preview, launchVel };
});
