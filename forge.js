/* Orbit Golf: the course forge.
   Builds courses from a seed: an archetype lays out a puzzle (a sealed tee with a portal, a vault behind a laser gate,
   a hairpin round a wall with a boost ring...), then the real simulation sweeps every aim and power to check it is
   fair: solvable with a wide enough window, never won by aiming straight at the hole, hard enough for its difficulty,
   and, for a puzzle about one toy, won almost only by using that toy. Stardust goes on a real skimming solution,
   so 3 stars is always possible.
   Used offline by tools/forge-pick.js to make the numbered courses, and live by Voyage mode.
   evaluate() is a generator, so the browser can spread the work over many frames. */
(function (root, factory) {
  const api = factory(root.OGPhys || (typeof require === 'function' ? require('./physics.js') : null));
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.OGForge = api;
})(typeof self !== 'undefined' ? self : this, function (P) {
  'use strict';
  const DEG = P.DEG;
  const lerp = (a, b, t) => a + (b - a) * t;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const COLS = ['teal', 'coral', 'lilac', 'sand', 'mint', 'rose', 'ice'];

  function hash(str) {
    let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
    for (let i = 0; i < str.length; i++) {
      const c = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 2654435761); h2 = Math.imul(h2 ^ c, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    return h1 >>> 0;
  }
  function mulberry32(a) {
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // rock shapes
  function wall(y, x0, x1, r, step) { const o = []; for (let x = x0; x <= x1 + 0.1; x += step) o.push([Math.round(x), Math.round(y), r]); return o; }
  function column(x, y0, y1, r, step) { const o = []; for (let y = y0; y <= y1 + 0.1; y += step) o.push([Math.round(x), Math.round(y), r]); return o; }
  // a ring of rocks round (cx, cy) with an opening of gapW radians facing gapDir
  function cup(cx, cy, R, gapDir, gapW, r) {
    const o = [], n = Math.ceil(TAU() * R / (r * 1.8));
    for (let i = 0; i < n; i++) {
      const a = i / n * TAU();
      let da = Math.abs(((a - gapDir) % TAU() + TAU() * 1.5) % TAU() - Math.PI);
      if (da < gapW / 2) continue;
      o.push([Math.round(cx + R * Math.cos(a)), Math.round(cy + R * Math.sin(a)), r]);
    }
    return o;
  }
  function TAU() { return Math.PI * 2; }
  // the two ends of a cup's opening, for a laser gate across it
  function mouth(cx, cy, R, gapDir, gapW) {
    const a0 = gapDir - gapW / 2 - 0.05, a1 = gapDir + gapW / 2 + 0.05;
    return [Math.round(cx + R * Math.cos(a0)), Math.round(cy + R * Math.sin(a0)), Math.round(cx + R * Math.cos(a1)), Math.round(cy + R * Math.sin(a1))];
  }

  /* ---------- building blocks ---------- */
  function Ctx(rnd) {
    this.rnd = rnd;
    this.def = { tee: [180, 585], goal: { x: 180, y: 130 }, bodies: [], rocks: [], fields: [], worms: [], pads: [], nebulae: [], keys: [], gates: [], boosts: [], arcs: [], picks: [] };
    this.placed = [];
    this.col = Math.floor(rnd() * COLS.length);
  }
  Ctx.prototype.r = function (a, b) { return a + (b - a) * this.rnd(); };
  Ctx.prototype.ri = function (a, b) { return Math.floor(this.r(a, b + 1)); };
  Ctx.prototype.pick = function (arr) { return arr[Math.floor(this.rnd() * arr.length)]; };
  Ctx.prototype.chance = function (p) { return this.rnd() < p; };
  Ctx.prototype.free = function (x, y, rad, gap) {
    const d = this.def;
    if (Math.hypot(x - d.tee[0], y - d.tee[1]) < rad + 70) return false;
    if (Math.hypot(x - d.goal.x, y - d.goal.y) < rad + 55) return false;
    for (const p of this.placed) if (Math.hypot(x - p[0], y - p[1]) < rad + p[2] + gap) return false;
    return true;
  };
  Ctx.prototype.spot = function (rad, x0, x1, y0, y1, gap) {
    for (let k = 0; k < 50; k++) {
      const x = Math.round(this.r(x0, x1)), y = Math.round(this.r(y0, y1));
      if (this.free(x, y, rad, gap == null ? 40 : gap)) { this.placed.push([x, y, rad]); return [x, y]; }
    }
    return null;
  };
  Ctx.prototype.block = function (x, y, rad) { this.placed.push([x, y, rad]); };
  Ctx.prototype.planet = function (rad, x0, x1, y0, y1, gap) {
    const p = this.spot(rad, x0, x1, y0, y1, gap);
    if (!p) return -1;
    this.def.bodies.push({ k: 'planet', x: p[0], y: p[1], r: rad, c: COLS[this.col++ % COLS.length] });
    return this.def.bodies.length - 1;
  };
  Ctx.prototype.sun = function (rad, x0, x1, y0, y1, gap) {
    const p = this.spot(rad + 14, x0, x1, y0, y1, gap);
    if (!p) return -1;
    this.def.bodies.push({ k: 'sun', x: p[0], y: p[1], r: rad, burn: 12 });
    return this.def.bodies.length - 1;
  };
  Ctx.prototype.rocks = function (list) {
    const d = this.def;
    for (const rk of list) {
      if (Math.hypot(rk[0] - d.tee[0], rk[1] - d.tee[1]) < rk[2] + 26) continue;
      if (Math.hypot(rk[0] - d.goal.x, rk[1] - d.goal.y) < rk[2] + 24) continue;
      d.rocks.push(rk);
      this.placed.push([rk[0], rk[1], rk[2]]);
    }
  };
  // a planet (or sun) right on the straight line from tee to hole, so the obvious shot never works
  Ctx.prototype.guard = function (kind, rad, t0, t1) {
    const d = this.def;
    for (let k = 0; k < 30; k++) {
      const t = this.r(t0 || 0.35, t1 || 0.65);
      const x = d.tee[0] + (d.goal.x - d.tee[0]) * t + this.r(-24, 24), y = d.tee[1] + (d.goal.y - d.tee[1]) * t + this.r(-30, 30);
      const rr = kind === 'sun' ? rad + 14 : rad;
      if (this.free(x, y, rr, 30)) {
        this.placed.push([x, y, rr]);
        const b = kind === 'sun' ? { k: 'sun', x: Math.round(x), y: Math.round(y), r: rad, burn: 12 } : { k: kind, x: Math.round(x), y: Math.round(y), r: rad, c: COLS[this.col++ % COLS.length] };
        if (kind === 'pulsar') { delete b.r; delete b.c; b.m = 2.4e6; b.pw = +this.r(1.2, 1.7).toFixed(2); b.pp = this.ri(0, 359); }
        d.bodies.push(b);
        return d.bodies.length - 1;
      }
    }
    return -1;
  };
  Ctx.prototype.bottomTee = function () { this.def.tee = [Math.round(this.r(70, 290)), 585]; };
  Ctx.prototype.topGoal = function (y0, y1) { this.def.goal = { x: Math.round(this.r(70, 290)), y: Math.round(this.r(y0 || 105, y1 || 165)) }; };

  /* ---------- archetypes ----------
     Each lays out one kind of puzzle. need: which toy the winning shots must use ('key', 'boost', 'bounce', 'warp'). */
  const ARCH = {};

  // Bend: a planet in the way, others to curve round
  ARCH.bend = function (c, d) {
    c.bottomTee(); c.topGoal();
    if (c.sunP && c.chance(c.sunP)) c.guard('sun', c.ri(20, 28)); else c.guard('planet', c.ri(26, 40));
    c.planet(c.ri(16, 30), 40, 320, 190, 480);
    if (c.chance(0.4 + d * 0.4)) c.planet(c.ri(14, 24), 40, 320, 190, 480);
    if (d > 0.4 && c.chance(0.5)) { const p = c.spot(11, 40, 320, 200, 470, 30); if (p) c.def.rocks.push([p[0], p[1], 11]); }
  };

  // Twin suns: two burning stars either side, the hole somewhere above
  ARCH.twin = function (c, d) {
    c.bottomTee(); c.topGoal();
    const y = c.r(250, 420), gap = c.r(110, 170) - d * 20, mx = c.r(130, 230);
    const ra = c.ri(18, 26), rb = c.ri(18, 26);
    const ax = clamp(mx - gap / 2, 40, 320), bx = clamp(mx + gap / 2, 40, 320), ay = Math.round(y + c.r(-50, 50)), by = Math.round(y + c.r(-50, 50));
    if (c.free(ax, ay, ra + 14, 0)) { c.block(ax, ay, ra + 14); c.def.bodies.push({ k: 'sun', x: Math.round(ax), y: ay, r: ra, burn: 12 }); }
    if (c.free(bx, by, rb + 14, 0)) { c.block(bx, by, rb + 14); c.def.bodies.push({ k: 'sun', x: Math.round(bx), y: by, r: rb, burn: 12 }); }
    if (c.chance(0.5)) c.planet(c.ri(14, 22), 40, 320, 170, 300);
    if (d > 0.5 && c.chance(0.6)) c.rocks(wall(Math.round(c.r(200, 240)), c.r(0, 60), c.r(120, 200), 11, 22));
  };

  // Wall: a rock wall across the sky with one gap, away from the straight line
  ARCH.wall = function (c, d) {
    c.bottomTee(); c.topGoal();
    const Y = Math.round(c.r(300, 420)), gw = lerp(104, 66, d);
    const tx = c.def.tee[0] + (c.def.goal.x - c.def.tee[0]) * (c.def.tee[1] - Y) / (c.def.tee[1] - c.def.goal.y);
    let gx;
    for (let k = 0; k < 20; k++) { gx = c.r(50, 310); if (Math.abs(gx - tx) > 90) break; }
    c.rocks(wall(Y, 0, 360, 12, 24).filter(rk => Math.abs(rk[0] - gx) > gw / 2 + 12));
    const side = gx < 180 ? 1 : -1;
    const px = gx + side * (gw / 2 + c.r(30, 60)), py = Y + c.pick([-1, 1]) * c.r(50, 90), pr = c.ri(18, 28);
    if (c.free(px, py, pr, 10)) { c.block(px, py, pr); c.def.bodies.push({ k: c.chance(0.25 + d * 0.3) ? 'sun' : 'planet', x: Math.round(px), y: Math.round(py), r: pr, burn: 12, c: COLS[c.col++ % COLS.length] }); }
    if (d > 0.35 && c.chance(0.6)) {
      const Y2 = Y - c.r(120, 160), gx2 = clamp(360 - gx + c.r(-40, 40), 50, 310);
      if (Y2 > c.def.goal.y + 60) c.rocks(wall(Y2, 0, 360, 12, 24).filter(rk => Math.abs(rk[0] - gx2) > gw / 2 + 12));
    } else c.planet(c.ri(16, 26), 40, 320, c.def.goal.y + 70, Y - 40);
  };

  /* ---------- path-first puzzles ----------
     Fly a real shot through the gravity first, put the hole on its path, then carve rocks, vaults and lasers
     round that path. The course is solvable by construction; the sweep then decides if it is fair and tight. */
  const CR = P.K.COMET_R;
  Ctx.prototype.trial = function (deg, p, secs) {
    const d = this.def, g = d.goal;
    d.goal = { x: -5000, y: -5000, m: 0, r: 1 };
    const w = P.build(d);
    d.goal = g;
    const v = P.launchVel(deg * DEG, p), f = new P.Flight(w, 0, v[0], v[1]), pts = [];
    const lim = 240 * (secs || 4.5);
    while (!f.end && f.n < lim) {
      f.step(null);
      if (f.n % 3 === 0) pts.push({ x: f.x, y: f.y, vx: f.vx, vy: f.vy, n: f.n, k: f.keys, b: f.boosted, wp: f.warps, bo: f.bounces, s: f.skim });
    }
    return { deg, p, pts, end: f.end };
  };
  // the real flight with the hole in place: every point until it drops in (or not)
  Ctx.prototype.fly = function (sh, anyEnd) {
    const w = P.build(this.def), v = P.launchVel(sh.deg * DEG, sh.p), f = new P.Flight(w, 0, v[0], v[1]), pts = [];
    while (!f.end) { f.step(null); if (f.n % 2 === 0) pts.push({ x: f.x, y: f.y, bo: f.bounces, wp: f.warps, b: f.boosted }); }
    pts.skim = f.skim;
    return f.end === 'goal' && (f.skim > 0 || anyEnd) ? pts : null;
  };
  // a shot that skims nothing gets a little moon beside its path (light, so it hardly bends it), for the Skim star
  Ctx.prototype.skimHelp = function (sh) {
    const path = sh.path, d = this.def;
    for (let k = 0; k < 14; k++) {
      const i = Math.floor(path.length * this.r(0.25, 0.75)), q = path[i], n = path[Math.min(i + 2, path.length - 1)];
      const tx = n.x - q.x, ty = n.y - q.y, tl = Math.hypot(tx, ty) || 1, side = this.chance(0.5) ? 1 : -1;
      const mr = this.ri(9, 12), off = mr + CR + this.r(4, 9);
      const x = Math.round(q.x - ty / tl * off * side), y = Math.round(q.y + tx / tl * off * side);
      if (x < 25 || x > 335 || y < 40 || y > 600) continue;
      if (minDist(path, x, y) < mr + CR + 3 || !this.free(x, y, mr, 14)) continue;
      if (d.keys.some(kk => Math.hypot(x - kk[0], y - kk[1]) < 30) || d.rocks.some(rk => Math.hypot(x - rk[0], y - rk[1]) < rk[2] + mr + 8)) continue;
      d.bodies.push({ k: 'moon', x, y, r: mr, m: Math.round(this.r(1.2e5, 2.5e5)) });
      const p2 = this.fly(sh);
      if (p2) { this.placed.push([x, y, mr]); sh.path = p2; return true; }
      d.bodies.pop();
    }
    return false;
  };
  const turn = (a, b) => { let t = Math.abs(Math.atan2(a.vy, a.vx) - Math.atan2(b.vy, b.vx)) / DEG; return t > 180 ? 360 - t : t; };
  function minDist(pts, x, y) { let m = 1e9; for (const q of pts) { const dd = (q.x - x) * (q.x - x) + (q.y - y) * (q.y - y); if (dd < m) m = dd; } return Math.sqrt(m); }
  function lineDist(x, y, a, b) {
    const sx = b[0] - a[0], sy = b[1] - a[1], l2 = sx * sx + sy * sy || 1;
    const t = clamp(((x - a[0]) * sx + (y - a[1]) * sy) / l2, 0, 1);
    return Math.hypot(x - a[0] - sx * t, y - a[1] - sy * t);
  }
  // is this a decent spot for the hole?
  Ctx.prototype.goalOK = function (x, y) {
    const d = this.def;
    if (x < 40 || x > 320 || y < 90 || y > 560) return false;
    if (Math.hypot(x - d.tee[0], y - d.tee[1]) < 190) return false;
    for (const b of d.bodies) if (b.x != null && Math.hypot(x - b.x, y - b.y) < (b.r || 9) + (b.k === 'sun' ? (b.burn || 12) : 0) + 46) return false;
    for (const wm of d.worms) if (Math.hypot(x - wm[0], y - wm[1]) < 56 || Math.hypot(x - wm[2], y - wm[3]) < 56) return false;
    for (const bo of d.boosts) if (Math.hypot(x - bo[0], y - bo[1]) < 56) return false;
    return true;
  };
  /* Try shots until one makes a good path. o: { deg: [a, b], p: [a, b], tries, t: [s0, s1] seconds, turn, ok(pt, path, i) } */
  Ctx.prototype.findShot = function (o) {
    for (let k = 0; k < (o.tries || 40); k++) {
      const sh = this.trial(this.r(o.deg[0], o.deg[1]), this.r(o.p[0], o.p[1]));
      const pts = sh.pts, cand = [], skimmed = [];
      for (let i = 0; i < pts.length; i++) {
        const q = pts[i], t = q.n / 240;
        if (t < o.t[0] || t > o.t[1]) continue;
        if (o.turn && turn(pts[0], q) < o.turn) continue;
        if (!this.goalOK(q.x, q.y)) continue;
        if (o.ok && !o.ok(q, pts, i)) continue;
        cand.push(i);
        if (q.s) skimmed.push(i);
      }
      if (!cand.length) continue;
      const from = skimmed.length ? skimmed : cand, i = from[Math.floor(this.rnd() * from.length)], q = pts[i];
      const saved = this.def.goal;
      this.def.goal = Object.assign({ x: Math.round(q.x), y: Math.round(q.y) }, o.goal || {});
      const path = this.fly(sh, true);
      if (path) {
        sh.path = path; sh.i = i;
        if (path.skim || o.noSkim || this.skimHelp(sh)) { this.shot = sh; return sh; }
      }
      this.def.goal = saved;
    }
    return null;
  };
  // drop the rocks of a shape that the path runs through; margin is the elbow room left round the path
  Ctx.prototype.carve = function (list, path, margin) {
    const keep = [], gone = [];
    for (const rk of list) (minDist(path, rk[0], rk[1]) >= rk[2] + CR + margin ? keep : gone).push(rk);
    return { keep, gone };
  };
  // a ring of rocks round the hole, opened only where the path comes in. Returns the opening's two posts.
  Ctx.prototype.vaultRing = function (path, R, margin, gate) {
    const g = this.def.goal, n = Math.ceil(Math.PI * 2 * R / 18), ring = [];
    for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2; ring.push([Math.round(g.x + R * Math.cos(a)), Math.round(g.y + R * Math.sin(a)), 10]); }
    const open = ring.map(rk => minDist(path, rk[0], rk[1]) < rk[2] + CR + margin);
    const nOpen = open.filter(Boolean).length;
    if (!nOpen || nOpen > n * 0.4) return null;
    // the opening must be one run of rocks
    let runs = 0;
    for (let i = 0; i < n; i++) if (open[i] && !open[(i + n - 1) % n]) runs++;
    if (runs !== 1) return null;
    let s = 0; while (!(open[s] && !open[(s + n - 1) % n])) s++;
    let e = s; while (open[(e + 1) % n]) e = (e + 1) % n;
    const a = ring[(s + n - 1) % n], b = ring[(e + 1) % n];
    ring.forEach((rk, i) => { if (!open[i]) { this.def.rocks.push(rk); this.placed.push([rk[0], rk[1], 10]); } });
    this.block(g.x, g.y, R + 10);
    if (gate != null) this.def.gates.push([a[0], a[1], b[0], b[1], gate]);
    return [a, b];
  };
  // a key on the path, between fractions f0 and f1 of the way, well off the straight line (so it is a detour)
  Ctx.prototype.keyOn = function (path, f0, f1, id, lat) {
    const d = this.def, g = [d.goal.x, d.goal.y], cand = [];
    for (let i = Math.floor(path.length * f0); i < path.length * f1; i++) {
      const q = path[i];
      if (q.x < 25 || q.x > 335 || q.y < 50) continue;
      if (Math.hypot(q.x - d.tee[0], q.y - d.tee[1]) < 90 || Math.hypot(q.x - g[0], q.y - g[1]) < 80) continue;
      if (lineDist(q.x, q.y, d.tee, g) < lat) continue;
      if (d.bodies.some(b => b.x != null && Math.hypot(q.x - b.x, q.y - b.y) < (b.r || 9) + 30)) continue;
      if (d.keys.some(k => Math.hypot(q.x - k[0], q.y - k[1]) < 60)) continue;
      cand.push(i);
    }
    if (!cand.length) return -1;
    const i = cand[Math.floor(this.rnd() * cand.length)];
    d.keys.push([Math.round(path[i].x), Math.round(path[i].y), id]);
    return i;
  };
  // gravity to shape the path: a planet or two (or a sun) in the middle of the sky
  Ctx.prototype.wells = function (n, y0, y1, sunP) {
    for (let i = 0; i < n; i++) {
      if (this.chance(Math.max(sunP || 0, this.sunP || 0))) this.sun(this.ri(18, 26), 50, 310, y0, y1, 40);
      else this.planet(this.ri(18, 34), 50, 310, y0, y1, 40);
    }
  };
  const UP = [-160, -20];
  const room = d => lerp(17, 7, d);   // elbow room carved round the solution path

  // Pocket: the hole in a ring of rocks, open only on the side your curve comes in from
  ARCH.pocket = function (c, d) {
    c.bottomTee(); c.wells(c.ri(1, 2), 200, 470, 0.2);
    const sh = c.findShot({ deg: UP, p: [0.3, 0.95], t: [1, 4], turn: 50 });
    if (!sh) return false;
    return !!c.vaultRing(sh.path, c.r(44, 50), room(d), null);
  };

  // Vault: the same ring, sealed by a laser; the key hangs out on the curve
  ARCH.vault = function (c, d) {
    c.bottomTee(); c.wells(c.ri(1, 2), 200, 470, 0.2);
    const sh = c.findShot({ deg: UP, p: [0.3, 0.95], t: [1, 4], turn: 40 });
    if (!sh) return false;
    if (!c.vaultRing(sh.path, c.r(44, 50), room(d), 0)) return false;
    return c.keyOn(sh.path, 0.2, 0.75, 0, lerp(40, 80, d)) >= 0;
  };
  ARCH.vault.need = 'key';

  // Laser fence: a laser right across the sky; the key is on your side of it, off to one side
  ARCH.fence = function (c, d) {
    c.bottomTee(); c.wells(c.ri(1, 2), 180, 480, 0.25);
    const sh = c.findShot({ deg: UP, p: [0.3, 0.95], t: [1, 4], turn: 30 });
    if (!sh) return false;
    const path = sh.path, ki = c.keyOn(path, 0.1, 0.7, 0, lerp(30, 70, d));
    if (ki < 0) return false;
    let lo = 1e9;
    for (let i = 0; i <= ki; i++) lo = Math.min(lo, path[i].y);
    const Y0 = c.def.goal.y + 50, Y1 = lo - 26;
    if (Y1 - Y0 < 20) return false;
    const Y = Math.round(c.r(Y0, Y1));
    c.def.gates.push([-12, Y, 372, Y, 0]);
    if (d > 0.4) { const cv = c.carve(wall(Math.round(c.r(Y + 90, 520)), 0, 360, 12, 24), path, lerp(14, 6, d)); if (cv.gone.length && cv.gone.length < 6) cv.keep.forEach(rk => c.def.rocks.push(rk)); }
    return true;
  };
  ARCH.fence.need = 'key';

  // Two locks: a key for the fence, then a key for the vault
  ARCH.double = function (c, d) {
    c.bottomTee(); c.wells(2, 180, 480, 0.2);
    const sh = c.findShot({ deg: UP, p: [0.35, 0.95], t: [1.4, 4.2], turn: 60 });
    if (!sh) return false;
    if (!c.vaultRing(sh.path, c.r(44, 50), room(d), 1)) return false;
    const path = sh.path, k0 = c.keyOn(path, 0.1, 0.4, 0, 40);
    if (k0 < 0) return false;
    const k1 = c.keyOn(path, 0.45, 0.8, 1, 30);
    if (k1 < 0) return false;
    let lo = 1e9, hi = -1e9;
    for (let i = 0; i <= k0; i++) lo = Math.min(lo, path[i].y);
    for (let i = k1; i < path.length; i++) hi = Math.max(hi, path[i].y);
    if (path[k1].y >= lo - 50) return false;
    const Y = Math.round(c.r(Math.max(hi, path[k1].y) + 20, lo - 20));
    if (!(Y > c.def.goal.y + 60)) return false;
    // the fence must be crossed once, between the keys
    let cross = 0;
    for (let i = 1; i < path.length; i++) if ((path[i - 1].y - Y) * (path[i].y - Y) < 0) cross++;
    if (cross !== 1) return false;
    c.def.gates.push([-12, Y, 372, Y, 0]);
    return true;
  };
  ARCH.double.need = 'key';

  // Portal: the tee is walled in; a wormhole is the only way out
  ARCH.portal = function (c, d, o) {
    c.bottomTee();
    const Y = Math.round(c.r(450, 495));
    c.def.rocks.push(...wall(Y, 0, 360, 12, 24)); c.block(180, Y, 0);
    let ax = 0, ay = 0;
    for (let k = 0; k < 20; k++) { ax = Math.round(c.r(40, 320)); ay = Math.round(c.r(Y + 42, 560)); if (Math.hypot(ax - c.def.tee[0], ay - c.def.tee[1]) > 90) break; }
    const ex = Math.round(c.r(50, 310)), ey = Math.round(c.r(250, Y - 70));
    c.def.worms.push([ax, ay, ex, ey]); c.block(ax, ay, 24); c.block(ex, ey, 40);
    c.wells(c.ri(1, 2), 140, Y - 60, 0.2);
    const aim = Math.atan2(ay - c.def.tee[1], ax - c.def.tee[0]) / DEG;
    const sh = c.findShot({ deg: [aim - 3, aim + 3], p: [0.3, 0.9], t: [0.8, 4], tries: 50, ok: q => q.wp > 0 && q.y < Y - 60 });
    if (!sh) return false;
    if (o && o.lock) {
      if (!c.vaultRing(sh.path, 46, room(d), 0)) return false;
      const j = sh.path.findIndex(q => q.wp > 0);
      return c.keyOn(sh.path, j / sh.path.length + 0.05, 0.85, 0, 20) >= 0;
    }
    if (d > 0.4 && c.chance(0.6)) c.vaultRing(sh.path, 46, room(d), null);
    return true;
  };
  ARCH.portal.need = 'warp';

  // Through the portal, catch the key, into the vault
  ARCH.portalVault = function (c, d) { return ARCH.portal(c, d, { lock: true }); };
  ARCH.portalVault.need = 'key';

  // Redirect: a boost ring mid-flight throws you round a corner into a pocket
  ARCH.redirect = function (c, d, o) {
    c.bottomTee(); c.wells(c.ri(1, 2), 190, 480, 0.25);
    let sh = null;
    for (let k = 0; k < 12 && !sh; k++) {
      const p0 = c.trial(c.r(UP[0], UP[1]), c.r(0.35, 0.85));
      const cand = p0.pts.filter(q => q.n > 60 && q.n < 320 && q.x > 50 && q.x < 310 && q.y > 190 && q.y < 500 && c.free(q.x, q.y, 20, 16));
      if (!cand.length) continue;
      const q = cand[Math.floor(c.rnd() * cand.length)];
      const va = Math.atan2(q.vy, q.vx) / DEG, ang = Math.round(va + c.pick([-1, 1]) * c.r(70, 130));
      c.def.boosts.push([Math.round(q.x), Math.round(q.y), ang, Math.round(c.r(170, 250))]); c.block(q.x, q.y, 24);
      sh = c.findShot({ deg: [p0.deg, p0.deg], p: [p0.p, p0.p], tries: 1, t: [q.n / 240 + 0.35, 4], ok: z => z.b > 0 });
      if (!sh) { c.def.boosts.pop(); c.placed.pop(); }
    }
    if (!sh) return false;
    const end = o && o.end;
    if (end === 'wall') {   // walls across the sky, holed only where the boosted path crosses
      const by = c.def.boosts[0][1], g = c.def.goal;
      let n = 0;
      for (const Y of [g.y + c.r(50, 80), (g.y + by) / 2 + c.r(-20, 20)]) {
        if (Y > by - 40 || Y < g.y + 40) continue;
        const cv = c.carve(wall(Math.round(Y), 0, 360, 12, 24), sh.path, room(d));
        if (cv.gone.length && cv.gone.length <= 5) { cv.keep.forEach(rk => c.def.rocks.push(rk)); n++; }
      }
      return n > 0;
    }
    if (!c.vaultRing(sh.path, c.r(44, 50), room(d), end === 'lock' ? 0 : null)) return false;
    if (end === 'lock') { const j = sh.path.findIndex(q => q.b > 0); return c.keyOn(sh.path, j / sh.path.length + 0.03, 0.85, 0, 10) >= 0; }
    return true;
  };
  ARCH.redirect.need = 'boost';
  ARCH.slipwall = function (c, d) { return ARCH.redirect(c, d, { end: 'wall' }); };
  ARCH.slipwall.need = 'boost';
  ARCH.boostKey = function (c, d) { return ARCH.redirect(c, d, { end: 'lock' }); };
  ARCH.boostKey.need = 'boost';

  // Bank shot: a jelly wall down one side; the hole hides behind a shelf you can only reach on the rebound
  ARCH.bank = function (c, d, o) {
    const left = c.chance(0.5), padX = left ? 20 : 340;
    c.def.tee = [Math.round(c.r(130, 230)), 585];
    const y0 = Math.round(c.r(130, 220)), y1 = Math.round(c.r(390, 480));
    c.def.pads.push([padX, y0, padX, y1, 12, 1]); c.block(padX, (y0 + y1) / 2, 0);
    if (c.chance(0.5)) c.planet(c.ri(16, 26), 90, 270, 250, 470, 40);
    const aim = Math.atan2((y0 + y1) / 2 - 585, padX - c.def.tee[0]) / DEG;
    const sh = c.findShot({ deg: [aim - 25, aim + 25], p: [0.35, 0.95], t: [0.6, 4], noSkim: !c.def.bodies.length, ok: q => q.bo > 0 && (q.x - 180) * (padX - 180) < 0 });
    if (!sh) return false;
    if (!c.vaultRing(sh.path, c.r(44, 50), room(d), o && o.lock ? 0 : null)) return false;
    const g = c.def.goal, gl = g.x < 180;
    const cv = c.carve(wall(Math.round(g.y + c.r(62, 90)), gl ? 0 : g.x - 30, gl ? g.x + 30 : 360, 11, 22), sh.path, room(d));
    if (cv.gone.length <= 2) cv.keep.forEach(rk => { if (Math.hypot(rk[0] - g.x, rk[1] - g.y) > 60) c.def.rocks.push(rk); });
    if (o && o.lock) {
      const j = sh.path.findIndex(q => q.bo > 0);
      return c.keyOn(sh.path, j / sh.path.length + 0.03, 0.85, 0, 10) >= 0;
    }
    return true;
  };
  ARCH.bank.need = 'bounce';

  // Bank for the key: rebound off the jelly to pick up the key, then into the vault
  ARCH.bankKey = function (c, d) { return ARCH.bank(c, d, { lock: true }); };
  ARCH.bankKey.need = 'key';

  // Bumpers: jelly moons everywhere, a planet to bend, fog to slow
  ARCH.bumpers = function (c, d) {
    c.bottomTee(); c.topGoal();
    c.guard('jelly', c.ri(22, 30), 0.35, 0.65);
    for (let i = 0; i < 2 + (d > 0.5 ? 1 : 0); i++) { const p = c.spot(20, 50, 310, 180, 470, 30); if (p) c.def.bodies.push({ k: 'jelly', x: p[0], y: p[1], r: c.ri(14, 22) }); }
    c.planet(c.ri(16, 26), 40, 320, 180, 480);
    if (c.chance(0.6)) { const p = c.spot(60, 60, 300, 150, 460, -40); if (p) c.def.nebulae.push({ x: p[0], y: p[1], r: c.ri(60, 90), d: +c.r(1.4, 2.4).toFixed(2), c: c.ri(0, 2) }); }
  };

  // Fog: a sun or planet to swing round and a nebula to catch you at the end
  ARCH.fog = function (c, d) {
    c.bottomTee(); c.topGoal();
    c.guard(c.chance(0.5) ? 'sun' : 'planet', c.ri(22, 32), 0.4, 0.7);
    const g = c.def.goal;
    c.def.nebulae.push({ x: Math.round(g.x + c.r(-30, 30)), y: Math.round(g.y + c.r(-10, 40)), r: c.ri(70, 100), d: +c.r(1.6, 2.8).toFixed(2), c: c.ri(0, 2) });
    c.planet(c.ri(16, 26), 40, 320, 200, 480);
    if (d > 0.4) c.rocks(wall(Math.round(c.r(g.y + 60, g.y + 110)), g.x < 180 ? 0 : 200, g.x < 180 ? 160 : 360, 11, 22));
  };

  // Pulse: pulsars on guard
  ARCH.pulse = function (c, d) {
    c.bottomTee(); c.topGoal();
    c.guard('pulsar', 9, 0.35, 0.65);
    if (c.chance(0.5 + d * 0.3)) { const p = c.spot(20, 40, 320, 190, 480, 40); if (p) c.def.bodies.push({ k: 'pulsar', x: p[0], y: p[1], m: 2.2e6, pw: +c.r(1.2, 1.7).toFixed(2), pp: c.ri(0, 359) }); }
    if (c.chance(0.5)) c.planet(c.ri(14, 24), 40, 320, 190, 480);
  };

  // Spinner: a shield ring turns round the hole; time the gap
  ARCH.spinner = function (c, d) {
    c.bottomTee(); c.topGoal(130, 200);
    const g = c.def.goal;
    c.def.arcs.push({ at: 'goal', r: 44, th: 8, gap: [c.ri(0, 359), Math.round(lerp(110, 80, d))], spin: +(c.pick([-1, 1]) * c.r(0.5, 1.0)).toFixed(2) });
    c.block(g.x, g.y, 54); g.m = 1.4e6;
    c.guard('planet', c.ri(22, 32), 0.4, 0.7);
    if (c.chance(0.5)) c.planet(c.ri(14, 22), 40, 320, 230, 480);
  };

  // Moons: a big planet with moons going round it
  ARCH.moons = function (c, d) {
    c.bottomTee(); c.topGoal();
    const gi = c.guard('planet', c.ri(28, 38), 0.4, 0.6);
    if (gi < 0) return;
    const gb = c.def.bodies[gi], n = d > 0.5 && c.chance(0.5) ? 2 : 1, w = +(c.pick([-1, 1]) * c.r(0.6, 1.1)).toFixed(2), R = gb.r + c.r(30, 46);
    c.block(gb.x, gb.y, R + 12);
    for (let i = 0; i < n; i++) c.def.bodies.push({ k: 'moon', r: c.ri(9, 12), orb: { at: gi, r: Math.round(R), w, p: c.ri(0, 359) + i * 180 } });
    if (c.chance(0.5)) c.planet(c.ri(14, 22), 40, 320, 190, 480);
  };

  // Sliders: a rock wall whose gap is made of rocks that slide open and shut
  ARCH.sliders = function (c, d) {
    c.bottomTee(); c.topGoal();
    const Y = Math.round(c.r(300, 400)), gx = c.r(80, 280), w = +c.r(0.8, 1.3).toFixed(2), amp = Math.round(c.r(36, 50));
    c.rocks(wall(Y, 0, 360, 12, 24).filter(rk => Math.abs(rk[0] - gx) > 60));
    c.def.rocks.push([Math.round(gx - 24), Y, 12, [-amp, 0, w, 0]], [Math.round(gx + 24), Y, 12, [amp, 0, w, 0]]);
    c.block(gx, Y, 60);
    c.planet(c.ri(18, 28), 40, 320, Y + 50, 500);
    c.planet(c.ri(16, 26), 40, 320, c.def.goal.y + 60, Y - 50);
  };

  /* ---------- checking ---------- */
  function uses(f, need) {
    if (need === 'key') return f.keys !== 0;
    if (need === 'boost') return f.boosted !== 0;
    if (need === 'bounce') return f.bounces > 0;
    if (need === 'warp') return f.warps > 0;
    return true;
  }

  /* Sweep every aim and power (and a few release times if something moves). A generator: yields now and then. */
  function* evaluate(def, opt) {
    opt = opt || {};
    const w = P.build(def);
    const aStep = opt.aStep || 1.5, pStep = opt.pStep || 0.05, maxSteps = opt.maxSteps || 240 * 7;
    const nA = Math.round(360 / aStep), need = opt.need || null;
    const offs = w.isMoving ? (opt.offs || [0, 300, 600, 900, 1200, 1500]) : [0];
    let hits = 0, total = 0, used = 0, n = 0;
    const per = [];
    let best = { w: 0 }, skim = { w: 0 };
    for (const off of offs) {
      let bo = 0;
      for (let p = 0.25; p <= 1.0001; p += pStep) {
        const row = new Uint8Array(nA);
        for (let ai = 0; ai < nA; ai++) {
          const f = P.simulate(w, off, ai * aStep * DEG, p, maxSteps);
          total++;
          if (f.end === 'goal') { hits++; row[ai] = f.skim > 0 ? 2 : 1; if (uses(f, need)) used++; }
          if (++n % 24 === 0) yield n;
        }
        let r1 = 0, r2 = 0;
        for (let k = 0; k < nA * 2; k++) {
          const v = row[k % nA];
          r1 = v ? Math.min(r1 + 1, nA) : 0; r2 = v === 2 ? Math.min(r2 + 1, nA) : 0;
          if (r1 * aStep > bo) bo = r1 * aStep;
          if (r1 * aStep > best.w) best = { w: r1 * aStep, off, deg: ((k - (r1 >> 1)) % nA) * aStep, p: +p.toFixed(2) };
          if (r2 * aStep > skim.w) skim = { w: r2 * aStep, off, deg: ((k - (r2 >> 1)) % nA) * aStep, p: +p.toFixed(2) };
        }
      }
      per.push(bo);
    }
    // no free lunch: aiming straight at the hole, or straight up, must not score
    let direct = false;
    const aims = [Math.atan2(def.goal.y - def.tee[1], def.goal.x - def.tee[0]), -Math.PI / 2];
    for (const a0 of aims) for (let da = -2; da <= 2 && !direct; da++) for (let p = 0.25; p <= 1.0001 && !direct; p += 0.05) {
      if (P.simulate(w, 0, a0 + da * DEG, p, maxSteps).end === 'goal') direct = true;
    }
    return { hits, total, frac: hits / total, use: hits ? used / hits : 0, best, skim, per, direct, moving: w.isMoving };
  }
  function run(gen) { let r = gen.next(); while (!r.done) r = gen.next(); return r.value; }

  // the bar a course must clear, by difficulty d (0 easy .. 1 brutal)
  function accept(e, d, need) {
    const lo = lerp(5, 2.5, d), hi = lerp(22, 8, d);
    if (e.direct || e.hits < 3) return false;
    if (e.frac > lerp(0.05, 0.012, d)) return false;
    if (e.skim.w < (d > 0.85 ? 1.5 : 3)) return false;
    if (need && e.use < 0.8) return false;
    if (e.moving) {
      const good = e.per.filter(x => x >= lo).length / e.per.length;
      if (good < lerp(0.5, 0.3, d)) return false;
      const mean = e.per.reduce((a, b) => a + b, 0) / e.per.length;
      return mean <= hi;
    }
    return e.best.w >= lo && e.best.w <= hi;
  }

  function pathOf(def, shot) {
    const w = P.build(def);
    const v = P.launchVel(shot.deg * DEG, shot.p);
    const f = new P.Flight(w, shot.off || 0, v[0], v[1]);
    const pts = [];
    while (!f.end) { f.step(null); pts.push([f.x, f.y]); }
    return { end: f.end, pts };
  }

  // stardust on the skimming solution, spread along it, clear of the tee, the hole, keys and rings
  function dust(def, shot, n) {
    const pts = pathOf(def, shot).pts;
    def.picks = [];
    const near = (x, y) => Math.hypot(x - def.goal.x, y - def.goal.y) < 45 || Math.hypot(x - def.tee[0], y - def.tee[1]) < 60 ||
      def.keys.some(k => Math.hypot(x - k[0], y - k[1]) < 34) || def.boosts.some(b => Math.hypot(x - b[0], y - b[1]) < 36) ||
      def.picks.some(p => Math.hypot(x - p[0], y - p[1]) < 60) || x < 12 || x > 348 || y < 20;
    for (let i = 0; i < n; i++) {
      const t0 = (i + 0.5) / n;
      for (let dt = 0; dt < 0.3; dt += 0.02) {
        let done = false;
        for (const t of [t0 + dt, t0 - dt]) {
          const p = pts[Math.floor(clamp(t, 0.05, 0.95) * pts.length)];
          if (p && !near(p[0], p[1])) { def.picks.push([Math.round(p[0]), Math.round(p[1])]); done = true; break; }
        }
        if (done) break;
      }
    }
  }

  function tidy(def) {
    for (const k of ['bodies', 'rocks', 'fields', 'worms', 'pads', 'nebulae', 'keys', 'gates', 'boosts', 'arcs']) if (def[k] && !def[k].length) delete def[k];
    return def;
  }

  /* Forge one course. opt: { kinds: [archetype names], d: difficulty 0..1, tries, picks } */
  function* forgeGen(seed, opt) {
    opt = opt || {};
    const rnd = mulberry32(typeof seed === 'number' ? seed : hash(String(seed)));
    const kinds = opt.kinds || Object.keys(ARCH), d = opt.d != null ? opt.d : 0.5;
    const tries = opt.tries || 40;
    for (let t = 0; t < tries; t++) {
      const kind = kinds[Math.floor(rnd() * kinds.length)];
      const c = new Ctx(rnd);
      if (opt.sunny) c.sunP = 0.7;
      if (ARCH[kind](c, d) === false) { yield 0; continue; }
      const def = c.def;
      const need = ARCH[kind].need || null;
      const e = yield* evaluate(def, { need, offs: opt.offs, aStep: opt.aStep, pStep: opt.pStep });
      if (!accept(e, d, need)) continue;
      const np = opt.picks != null ? opt.picks : (d < 0.3 ? 1 : rnd() < 0.5 ? 1 : 2);
      dust(def, e.skim, np);
      // the dust sits on that shot's path, so the very same shot still collects it all, skims, and scores
      const w = P.build(def), f = P.simulate(w, e.skim.off || 0, e.skim.deg * DEG, e.skim.p);
      if (f.end !== 'goal' || f.npick !== def.picks.length || !f.skim) continue;
      def.forge = { kind, d: +d.toFixed(2), win: e.best.w, skim: e.skim.w, frac: +(e.frac * 100).toFixed(2), use: +e.use.toFixed(2), shot: e.skim, tries: t + 1 };
      return tidy(def);
    }
    return null;
  }
  function forge(seed, opt) { return run(forgeGen(seed, opt)); }

  /* Voyage: an endless run. Course n gets harder, and new toys join as you go. */
  const ADJ = ['Quiet', 'Crimson', 'Lonely', 'Silver', 'Hungry', 'Twin', 'Drifting', 'Burning', 'Hidden', 'Restless', 'Velvet', 'Frozen', 'Hollow', 'Golden', 'Sleepy', 'Wild', 'Far', 'Bright'];
  const NOUN = ['Reach', 'Drift', 'Gate', 'Spiral', 'Crossing', 'Harbor', 'Loop', 'Veil', 'Passage', 'Orbit', 'Shoal', 'Hook', 'Lantern', 'Tide', 'Detour', 'Hollow', 'Rift', 'Shore'];
  const VOYAGE_KINDS = [
    [0, ['bend', 'twin', 'wall', 'pocket']],
    [3, ['portal', 'fence', 'vault', 'fog']],
    [6, ['redirect', 'boostKey', 'bumpers', 'spinner', 'moons']],
    [10, ['double', 'portalVault', 'bank', 'bankKey', 'slipwall', 'pulse', 'sliders']]
  ];
  function voyageGen(seed, n) {
    const kinds = [];
    VOYAGE_KINDS.forEach(([from, ks]) => { if (n >= from) kinds.push(...ks); });
    const d = Math.min(0.85, 0.12 + n * 0.03);
    return forgeGen(seed + '/' + n, { kinds, d, tries: 30, offs: [0, 400, 800, 1200], picks: n < 4 ? 1 : null });
  }
  function voyageName(seed, n) {
    const h = hash(seed + '#' + n);
    return ADJ[h % ADJ.length] + ' ' + NOUN[(h >>> 8) % NOUN.length];
  }

  return { ARCH, Ctx, evaluate, run, accept, forge, forgeGen, voyageGen, voyageName, dust, hash, mulberry32, wall, column, cup, mouth };
});
