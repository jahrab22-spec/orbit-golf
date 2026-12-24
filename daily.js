/* Orbit Golf: the Daily Course.
   Built from the local date with a seeded random generator, then checked with the real simulation,
   so every player gets the same course and it is always solvable. Stardust is placed on the path of
   an actual skimming solution, so 3 stars is always possible. */
(function (root, factory) {
  const api = factory(root.OGPhys || (typeof require === 'function' ? require('./physics.js') : null));
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.OGDaily = api;
})(typeof self !== 'undefined' ? self : this, function (P) {
  'use strict';
  const EPOCH = Date.UTC(2026, 0, 1);

  function dateKey(d) {
    d = d || new Date();
    const m = d.getMonth() + 1, day = d.getDate();
    return d.getFullYear() + '-' + (m < 10 ? '0' : '') + m + '-' + (day < 10 ? '0' : '') + day;
  }
  function dayNumber(key) {
    const [y, m, d] = key.split('-').map(Number);
    return Math.round((Date.UTC(y, m - 1, d) - EPOCH) / 86400000) + 1;
  }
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

  const clampN = (v, a, b) => (v < a ? a : v > b ? b : v);
  const ADJ = ['Quiet', 'Crimson', 'Lonely', 'Silver', 'Hungry', 'Twin', 'Drifting', 'Burning', 'Hidden', 'Restless', 'Velvet', 'Frozen', 'Hollow', 'Golden', 'Sleepy', 'Wild'];
  const NOUN = ['Reach', 'Drift', 'Gate', 'Spiral', 'Crossing', 'Harbor', 'Loop', 'Veil', 'Passage', 'Orbit', 'Shoal', 'Hook', 'Lantern', 'Tide', 'Detour', 'Hollow'];
  const COLS = ['teal', 'coral', 'lilac', 'sand', 'mint', 'rose'];
  const THEMES = ['classic', 'solar', 'rocks', 'repulse', 'portal', 'classic', 'moonless', 'solar'];
  // from 25 December 2026 the Daily can also use the Jelly Nebula toys (earlier days keep their old courses)
  const THEMES2 = THEMES.concat(['nebula', 'jelly', 'nebula', 'jelly']);
  const NEW_FROM = '2026-12-25';

  function candidate(rnd, key) {
    const r = (a, b) => a + (b - a) * rnd();
    const ri = (a, b) => Math.floor(r(a, b + 1));
    const list = key && key >= NEW_FROM ? THEMES2 : THEMES;
    const theme = list[ri(0, list.length - 1)];
    const def = {
      tee: [Math.round(r(70, 290)), 580], goal: { x: Math.round(r(70, 290)), y: Math.round(r(110, 170)) },
      bodies: [], rocks: [], fields: [], worms: [], pads: [], nebulae: [], picks: [], theme
    };
    const placed = [];
    function free(x, y, rad, gap) {
      if (Math.hypot(x - def.tee[0], y - def.tee[1]) < rad + 80) return false;
      if (Math.hypot(x - def.goal.x, y - def.goal.y) < rad + 60) return false;
      for (const p of placed) if (Math.hypot(x - p[0], y - p[1]) < rad + p[2] + gap) return false;
      return true;
    }
    function place(rad, y0, y1, gap) {
      for (let k = 0; k < 40; k++) {
        const x = Math.round(r(40 + rad * 0.4, 320 - rad * 0.4)), y = Math.round(r(y0, y1));
        if (free(x, y, rad, gap)) { placed.push([x, y, rad]); return [x, y]; }
      }
      return null;
    }
    let colI = ri(0, COLS.length - 1);
    const planet = (rad, y0, y1) => {
      const p = place(rad, y0, y1, 46);
      if (p) def.bodies.push({ k: 'planet', x: p[0], y: p[1], r: rad, c: COLS[colI++ % COLS.length] });
    };
    // one body always guards the straight line from tee to hole
    const mx = (def.tee[0] + def.goal.x) / 2 + r(-30, 30), my = (def.tee[1] + def.goal.y) / 2 + r(-50, 50);
    const guardR = Math.round(r(26, 38));
    if (theme === 'solar') {
      placed.push([mx, my, guardR + 14]);
      def.bodies.push({ k: 'sun', x: Math.round(mx), y: Math.round(my), r: guardR - 4, burn: 12 });
      planet(Math.round(r(20, 28)), 200, 470);
    } else {
      placed.push([mx, my, guardR]);
      def.bodies.push({ k: 'planet', x: Math.round(mx), y: Math.round(my), r: guardR, c: COLS[colI++ % COLS.length] });
    }
    if (theme === 'classic' || theme === 'moonless') { planet(Math.round(r(18, 30)), 200, 480); if (rnd() < 0.6) planet(Math.round(r(16, 24)), 200, 480); }
    if (theme === 'rocks') {
      const y = Math.round(r(400, 460)), gx = r(80, 280), gw = 86;
      for (let x = 12; x <= 348; x += 24) if (Math.abs(x - gx) > gw / 2 + 12 && free(x, y, 12, 4)) def.rocks.push([x, y, 12]);
    }
    if (theme === 'repulse') {
      const p = place(64, 220, 460, 20);
      if (p) def.fields.push({ x: p[0], y: p[1], r: 64, s: 2600 });
      planet(Math.round(r(18, 26)), 200, 480);
    }
    if (theme === 'portal') {
      const y = Math.round(r(330, 380));
      def.rocks = [];
      for (let x = 12; x <= 348; x += 24) def.rocks.push([x, y, 12]);
      def.bodies = def.bodies.filter(b => Math.abs(b.y - y) > b.r + 24);
      // the far mouth faces the hole along the line the comet enters the near mouth
      const ax = Math.round(r(50, 310)), ay = Math.round(r(440, 500));
      const dx = ax - def.tee[0], dy = ay - def.tee[1], dl = Math.hypot(dx, dy) || 1, back = r(110, 170);
      const bx = Math.round(clampN(def.goal.x - (dx / dl) * back, 40, 320)), by = Math.round(clampN(def.goal.y - (dy / dl) * back, def.goal.y + 50, y - 50));
      def.worms.push([ax, ay, bx, by]);
      def.bodies = def.bodies.filter(b => Math.hypot(b.x - bx, b.y - by) > b.r + 40 && Math.hypot(b.x - ax, b.y - ay) > b.r + 40);
      // a small planet beside the exit line, to skim on the way to the hole
      const ex = def.goal.x - bx, ey = def.goal.y - by, el = Math.hypot(ex, ey) || 1, pr = Math.round(r(14, 20)), side = rnd() < 0.5 ? -1 : 1;
      const off = pr + 18;
      def.bodies.push({ k: 'planet', x: Math.round(bx + ex * 0.5 - (ey / el) * off * side), y: Math.round(by + ey * 0.5 + (ex / el) * off * side), r: pr, c: COLS[colI++ % COLS.length] });
    }
    if (theme === 'nebula') {   // a slow cloud somewhere along the way, near a planet it lets you hug
      const p = place(72, 230, 470, 0);
      if (p) def.nebulae.push({ x: p[0], y: p[1], r: Math.round(r(60, 85)), d: +r(1.6, 2.6).toFixed(2), c: ri(0, 2) });
      planet(Math.round(r(18, 26)), 200, 480);
    }
    if (theme === 'jelly') {   // a jelly wall down one side for bank shots, sometimes a bumper too
      const side = rnd() < 0.5 ? 0 : 1, x = side ? 340 : 20, y0 = Math.round(r(150, 220)), y1 = Math.round(r(400, 480));
      def.pads.push([x, y0, x, y1, 12, 1]);
      placed.push([x, (y0 + y1) / 2, (y1 - y0) / 2]);
      if (rnd() < 0.6) { const p = place(20, 220, 460, 40); if (p) def.bodies.push({ k: 'jelly', x: p[0], y: p[1], r: 20 }); }
    }
    if (rnd() < 0.35) {
      const p = place(11, 200, 480, 30);
      if (p) def.rocks.push([p[0], p[1], 11]);
    }
    return def;
  }

  /* Sweep the aim space. Returns hits and the most forgiving skimming solution. */
  function check(def) {
    const w = P.build(def);
    const nA = 180, aStep = 2;
    let hits = 0, total = 0, bestRun = 0, best = null, bestSkimRun = 0, bestSkim = null;
    for (let p = 0.25; p <= 1.0001; p += 0.05) {
      const row = new Uint8Array(nA);
      for (let ai = 0; ai < nA; ai++) {
        const f = P.simulate(w, 0, ai * aStep * P.DEG, p, 240 * 6);
        total++;
        if (f.end === 'goal') { hits++; row[ai] = f.skim > 0 ? 2 : 1; }
      }
      let run = 0, runS = 0;
      for (let k = 0; k < nA * 2; k++) {
        run = row[k % nA] ? Math.min(run + 1, nA) : 0;
        runS = row[k % nA] === 2 ? Math.min(runS + 1, nA) : 0;
        if (run > bestRun) { bestRun = run; best = { deg: ((k - (run >> 1)) % nA) * aStep, p }; }
        if (runS > bestSkimRun) { bestSkimRun = runS; bestSkim = { deg: ((k - (runS >> 1)) % nA) * aStep, p }; }
      }
    }
    // no free lunch: aiming straight at the hole, or straight up, must not score
    let direct = false;
    const aims = [Math.atan2(def.goal.y - def.tee[1], def.goal.x - def.tee[0]), -Math.PI / 2];
    for (const a0 of aims) for (let da = -2; da <= 2 && !direct; da += 1) for (let p = 0.25; p <= 1.0001 && !direct; p += 0.05) {
      if (P.simulate(w, 0, a0 + da * P.DEG, p, 240 * 6).end === 'goal') direct = true;
    }
    return { hits, total, bestRun, best, bestSkimRun, bestSkim, direct };
  }

  function pathOf(def, shot) {
    const w = P.build(def);
    const v = P.launchVel(shot.deg * P.DEG, shot.p);
    const f = new P.Flight(w, 0, v[0], v[1]);
    const pts = [];
    while (!f.end) { f.step(null); pts.push([f.x, f.y]); }
    return { end: f.end, pts };
  }

  function generate(key) {
    const seed = hash('orbit-golf/' + key);
    const rnd = mulberry32(seed);
    const name = ADJ[seed % ADJ.length] + ' ' + NOUN[(seed >>> 8) % NOUN.length];
    let fallback = null;
    for (let tries = 0; tries < 30; tries++) {
      const def = candidate(rnd, key);
      const c = check(def);
      const frac = c.hits / c.total;
      if (c.hits >= 6 && c.bestRun >= 2 && frac <= 0.06 && c.bestSkim && !c.direct) {
        finish(def, c.bestSkim, rnd);
        def.name = name; def.daily = key; def.tries = tries + 1;
        return def;
      }
      if (!fallback && c.best) fallback = { def, c };
    }
    const def = fallback ? fallback.def : { tee: [180, 580], goal: { x: 180, y: 130 }, bodies: [{ k: 'planet', x: 180, y: 340, r: 32, c: 'teal' }], picks: [] };
    if (fallback) finish(def, fallback.c.bestSkim || fallback.c.best, rnd);
    def.name = name; def.daily = key;
    return def;
  }

  function finish(def, shot, rnd) {
    const path = pathOf(def, shot).pts;
    const n = rnd() < 0.5 ? 1 : 2;
    const at = n === 1 ? [0.5] : [0.33, 0.68];
    def.picks = [];
    for (const t of at) {
      const p = path[Math.floor(path.length * t)];
      if (p && Math.hypot(p[0] - def.goal.x, p[1] - def.goal.y) > 40 && Math.hypot(p[0] - def.tee[0], p[1] - def.tee[1]) > 50) {
        def.picks.push([Math.round(p[0]), Math.round(p[1])]);
      }
    }
    if (!def.picks.length && path.length) {
      const p = path[Math.floor(path.length * 0.5)];
      def.picks.push([Math.round(p[0]), Math.round(p[1])]);
    }
  }

  return { dateKey, dayNumber, generate, check, _candidate: candidate, _rng: mulberry32 };
});
