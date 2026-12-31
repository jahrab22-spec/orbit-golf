/* Orbit Golf: rendering, input, menus and game flow. The physics lives in physics.js. */
(function () {
  'use strict';
  const P = window.OGPhys, K = P.K, DY = window.OGDaily, AU = window.OGAudio, FG = window.OGForge;
  const LEVELS = window.OGLevels.levels, WORLDS = window.OGLevels.worlds;
  const SOL = window.OGSolutions || {};
  // extension point for mech.js (new mechanics): { draws: [fn(cx, w, fl, time, H)], events: { name: fn(ev, f, H) } }
  const MECH = window.OGMech = window.OGMech || { draws: [], events: {} };   // one 3-star shot per course, for the Ghost demo
  const $ = id => document.getElementById(id);
  const TAU = Math.PI * 2;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const reduceMotion = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  const PREVIEW_STEPS = 100;   // about 0.4 s of flight: enough to read the launch, not the whole curve
  const TRAIL_PTS = 70;

  function mulberry(a) {
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function buzz(p) {
    try {
      const ua = navigator.userActivation;
      if (navigator.vibrate && (!ua || ua.hasBeenActive)) navigator.vibrate(p);
    } catch (e) { /* no haptics */ }
  }

  // ---------------------------------------------------------------- save
  const SAVE_KEY = 'orbit-golf-v1';
  const SIGHT_MAX = 3;   // Star Sight hints you can hold at once
  const GHOST_MAX = 3;   // Ghost demos you can hold at once
  const save = { stars: {}, trail: 'ion', muted: false, daily: null, dailyWins: 0, tut: false, sight: SIGHT_MAX, cons: [], voyage: null };
  try {
    const s = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null');
    if (s && typeof s === 'object') Object.assign(save, s);
  } catch (e) { /* storage blocked: play without saving */ }
  if (!save.stars || typeof save.stars !== 'object') save.stars = {};
  if (typeof save.sight !== 'number' || !(save.sight >= 0)) save.sight = SIGHT_MAX;
  if (!Array.isArray(save.cons)) save.cons = [];
  if (!save.voyage || typeof save.voyage !== 'object') save.voyage = { best: 0, bestStars: 0, runs: 0 };
  // players who already have 30+ stars start with two Ghost demos; new players get their first at course 10
  if (typeof save.ghost !== 'number' || !(save.ghost >= 0)) save.ghost = Object.keys(save.stars).reduce((a, k) => a + (save.stars[k] | 0), 0) >= 30 ? 2 : 0;
  if (!save.tour || typeof save.tour !== 'object') save.tour = { best: {}, rounds: 0, ghostCups: [] };
  if (!save.tour.best || typeof save.tour.best !== 'object') save.tour.best = {};
  if (!Array.isArray(save.tour.ghostCups)) save.tour.ghostCups = [];
  if (!save.rush || typeof save.rush !== 'object') save.rush = { best: 0, bestHoles: 0, runs: 0 };
  if (!save.pp || typeof save.pp !== 'object') save.pp = { n: 2, names: [], rounds: 0 };
  if (!Array.isArray(save.pp.names)) save.pp.names = [];
  if (!save.badges || typeof save.badges !== 'object') save.badges = {};
  function persist() { try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch (e) { /* ignore */ } }
  function totalStars() { let n = 0; for (const k in save.stars) n += save.stars[k] | 0; return n; }
  function galaxyLevels(wi) { return LEVELS.filter(l => l.world === wi); }
  function galaxyStars(wi) { return galaxyLevels(wi).reduce((a, l) => a + (save.stars[l.id] | 0), 0); }
  function conDone(wi) { return galaxyLevels(wi).every(l => (save.stars[l.id] | 0) === 3); }
  function frontier() { let n = 1; while (n < LEVELS.length && (save.stars[n] | 0) > 0) n++; return n; }

  // ---------------------------------------------------------------- constellations
  // Each galaxy's courses are the stars of a constellation (points in a 100 x 64 box, one per course, in order).
  // Three stars on every course of a galaxy lights the whole figure and unlocks its trail.
  const CONST = [
    { name: 'The Comet', pts: [[6, 58], [20, 50], [32, 43], [45, 37], [58, 31], [71, 27], [86, 21], [77, 9]], lines: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 7], [7, 5]] },
    { name: 'The Phoenix', pts: [[50, 60], [50, 45], [29, 37], [8, 20], [50, 30], [92, 20], [71, 37], [50, 12]], lines: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 1], [4, 7], [1, 4]] },
    { name: 'The Keyhole', pts: [[50, 62], [50, 46], [36, 38], [31, 22], [43, 9], [57, 9], [69, 22], [64, 38]], lines: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 7], [7, 1]] },
    { name: 'The Kite', pts: [[30, 58], [44, 48], [50, 30], [27, 22], [52, 6], [74, 20]], lines: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 2]] },
    { name: 'The Jellyfish', pts: [[26, 30], [50, 10], [74, 30], [36, 50], [50, 60], [64, 50]], lines: [[0, 1], [1, 2], [2, 0], [0, 3], [3, 4], [4, 5], [5, 2]] },
    { name: 'The Padlock', pts: [[30, 32], [36, 16], [50, 7], [64, 16], [70, 32], [70, 58], [30, 58], [50, 45]], lines: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 0], [0, 4]] },
    { name: 'The Arrow', pts: [[6, 58], [20, 50], [34, 42], [48, 34], [62, 26], [88, 10], [62, 6], [84, 38]], lines: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [5, 7]] },
    { name: 'The Twins', pts: [[30, 8], [30, 28], [20, 58], [40, 58], [70, 8], [70, 28], [60, 58], [80, 58]], lines: [[0, 1], [1, 2], [1, 3], [4, 5], [5, 6], [5, 7], [1, 5]] },
    { name: 'The Serpent', pts: [[8, 52], [22, 60], [38, 52], [34, 36], [50, 26], [66, 32], [78, 18], [93, 10]], lines: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 7]] },
    { name: 'The Whale', pts: [[10, 34], [24, 22], [48, 16], [72, 22], [84, 36], [68, 48], [38, 48], [94, 16]], lines: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 0], [4, 7]] },
    { name: 'The Clock', pts: [[50, 4], [80, 16], [80, 48], [50, 60], [20, 48], [20, 16], [50, 32], [66, 22]], lines: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 0], [6, 0], [6, 7]] },
    { name: 'The Owl', pts: [[28, 8], [42, 20], [58, 20], [72, 8], [72, 40], [50, 58], [28, 40], [50, 36]], lines: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 0], [1, 7], [7, 2]] },
    { name: 'The Crown', pts: [[14, 54], [12, 22], [32, 38], [50, 8], [68, 38], [88, 22], [86, 54], [50, 54]], lines: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 7], [7, 0]] }
  ];
  // galaxies from 14 on (levels3.js) carry their own constellation
  WORLDS.forEach((w, wi) => { if (!CONST[wi] && w.con) CONST[wi] = w.con; });

  // ---------------------------------------------------------------- trails
  const TRAILS = [
    { id: 'ion', name: 'Ion', need: 0, stops: [[235, 255, 255], [90, 220, 255], [40, 110, 255]] },
    { id: 'ember', name: 'Ember', need: 8, stops: [[255, 246, 190], [255, 150, 40], [220, 40, 30]] },
    { id: 'aurora', name: 'Aurora', need: 20, stops: [[210, 255, 225], [80, 240, 160], [150, 90, 255]] },
    { id: 'nebula', name: 'Nebula', need: 35, stops: [[255, 225, 245], [255, 100, 190], [90, 130, 255]] },
    { id: 'prism', name: 'Prism', need: 55, prism: true },
    { id: 'gold', name: 'Gold Leaf', need: 80, stops: [[255, 252, 225], [255, 205, 70], [190, 110, 20]] },
    { id: 'sunrise', name: 'Sunrise', daily: true, stops: [[255, 238, 160], [255, 120, 120], [160, 120, 255]] },
    { id: 'starlight', name: 'Starlight', con: 0, stops: [[255, 255, 255], [190, 215, 255], [110, 120, 255]] },
    { id: 'phoenix', name: 'Phoenix', con: 1, stops: [[255, 255, 210], [255, 160, 50], [255, 50, 110]] },
    { id: 'void', name: 'Void', con: 2, stops: [[210, 255, 255], [130, 80, 255], [40, 10, 90]] },
    { id: 'kite', name: 'Skylark', con: 3, stops: [[255, 250, 220], [120, 230, 255], [255, 120, 200]] },
    { id: 'jelly', name: 'Jellyfish', con: 4, stops: [[235, 255, 250], [110, 255, 220], [255, 100, 220]] },
    { id: 'laser', name: 'Laser', con: 5, stops: [[255, 240, 245], [255, 92, 120], [150, 20, 70]] },
    { id: 'tailwind', name: 'Tailwind', con: 6, stops: [[235, 255, 250], [120, 255, 200], [40, 140, 255]] },
    { id: 'binary', name: 'Binary', con: 7, stops: [[255, 255, 220], [255, 170, 60], [120, 200, 255]] },
    { id: 'portal', name: 'Portal', con: 8, stops: [[240, 230, 255], [179, 136, 255], [110, 243, 255]] },
    { id: 'bubblegum', name: 'Bubblegum', con: 9, stops: [[255, 240, 250], [255, 120, 220], [120, 200, 255]] },
    { id: 'brass', name: 'Brass', con: 10, stops: [[255, 245, 215], [230, 180, 90], [140, 90, 40]] },
    { id: 'riddle', name: 'Riddle', con: 11, stops: [[230, 255, 230], [160, 120, 255], [60, 220, 160]] },
    { id: 'crown', name: 'Crown', con: 12, stops: [[255, 255, 240], [255, 215, 90], [255, 70, 70]] },
    { id: 'pinwheel', name: 'Pinwheel', con: 13, stops: [[255, 250, 235], [200, 255, 120], [205, 160, 255]] },
    { id: 'carnival', name: 'Carnival', con: 14, stops: [[255, 245, 230], [255, 120, 160], [255, 200, 60]] },
    { id: 'eureka', name: 'Eureka', con: 15, stops: [[255, 255, 225], [255, 230, 110], [80, 200, 255]] },
    { id: 'rocket', name: 'Rocket', con: 16, stops: [[255, 255, 255], [255, 175, 90], [255, 60, 40]] },
    { id: 'hourglass', name: 'Hourglass', con: 17, stops: [[255, 248, 225], [240, 200, 130], [120, 160, 255]] },
    { id: 'bulb', name: 'Bright Idea', con: 18, stops: [[255, 255, 240], [255, 240, 150], [255, 150, 60]] },
    { id: 'loop', name: 'Loop-de-loop', con: 19, stops: [[255, 255, 255], [120, 255, 240], [255, 90, 200]] },
    { id: 'trophy', name: 'Trophy', con: 20, stops: [[255, 252, 230], [255, 200, 70], [210, 120, 30]] },
    { id: 'crayon', name: 'Crayon', con: 21, stops: [[255, 250, 240], [255, 110, 130], [90, 190, 255]] },
    { id: 'gallery', name: 'Masterpiece', con: 22, stops: [[255, 248, 230], [190, 140, 255], [255, 200, 90]] },
    { id: 'tophat', name: 'Top Hat', con: 23, stops: [[255, 255, 255], [200, 120, 255], [255, 90, 160]] },
    { id: 'padlock', name: 'Padlock', con: 24, stops: [[255, 240, 200], [255, 200, 60], [120, 255, 200]] },
    { id: 'zigzag', name: 'Zigzag', con: 25, stops: [[240, 255, 255], [90, 255, 230], [255, 120, 220]] },
    { id: 'firework', name: 'Firework', con: 26, stops: [[255, 255, 230], [255, 140, 60], [140, 120, 255]] },
    { id: 'quark', name: 'Quark', con: 27, stops: [[230, 255, 240], [120, 255, 140], [80, 170, 255]] },
    { id: 'singular', name: 'Singularity', con: 28, stops: [[255, 255, 255], [255, 90, 90], [60, 40, 120]] }
  ].filter(t => t.con == null || t.con < WORLDS.length);
  const trailById = id => TRAILS.find(t => t.id === id) || TRAILS[0];
  const trailOpen = t => (t.con != null ? conDone(t.con) : t.daily ? (save.dailyWins | 0) > 0 : totalStars() >= t.need);
  function hsl2rgb(h, s, l) {
    h = ((h % 360) + 360) % 360 / 360;
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
    const f = t => { t = (t + 1) % 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 0.5 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; };
    return [f(h + 1 / 3) * 255 | 0, f(h) * 255 | 0, f(h - 1 / 3) * 255 | 0];
  }
  function trailRGB(t, u, time) {
    if (t.prism) return hsl2rgb(time * 220 + u * 300, 1, 0.66 + (1 - u) * 0.12);
    const s = t.stops, f = u * (s.length - 1), i = Math.min(s.length - 2, Math.floor(f)), k = f - i;
    return [lerp(s[i][0], s[i + 1][0], k) | 0, lerp(s[i][1], s[i + 1][1], k) | 0, lerp(s[i][2], s[i + 1][2], k) | 0];
  }
  function trailCSS(t) {
    if (t.prism) return 'linear-gradient(90deg,#ff5f6d,#ffc371,#7dffb0,#6ec8ff,#c58bff)';
    return 'linear-gradient(90deg,' + t.stops.map(c => `rgb(${c})`).reverse().join(',') + ')';
  }

  // ---------------------------------------------------------------- canvas
  const cv = $('game');
  const cx = cv.getContext('2d');
  let W = 1, H = 1, DPR = 1, S = 1, OX = 0, OY = 0, twinkles = [];
  const cache = new Map();

  // each galaxy has its own sky
  const THEMES = [
    { top: '#130e3c', mid: '#0a0a26', bot: '#04050e', neb: ['91,42,160', '27,90,140', '150,40,110', '40,60,150', '20,120,130'], dens: 1 },
    { top: '#2c0f1d', mid: '#170a1b', bot: '#07040a', neb: ['175,60,40', '150,40,90', '140,85,20', '120,30,70', '170,95,40'], dens: 0.9 },
    { top: '#09243a', mid: '#08132b', bot: '#03060f', neb: ['20,140,140', '140,40,150', '30,80,170', '90,40,150', '20,130,100'], dens: 1 },
    { top: '#0b0f2e', mid: '#060818', bot: '#020309', neb: ['40,60,150', '60,40,120', '20,90,130', '30,40,110', '70,60,160'], dens: 1.8 },
    { top: '#2a1040', mid: '#150a2e', bot: '#06040f', neb: ['210,60,170', '40,200,175', '120,70,230', '40,150,210', '235,90,150'], dens: 1.1 },
    { top: '#2c0b22', mid: '#150818', bot: '#050309', neb: ['200,40,90', '140,30,120', '220,70,70', '90,30,130', '180,50,110'], dens: 1 },
    { top: '#06292b', mid: '#071a21', bot: '#02070a', neb: ['30,170,130', '30,110,170', '60,200,160', '20,80,140', '80,210,190'], dens: 1.1 },
    { top: '#2e1a08', mid: '#170c08', bot: '#070403', neb: ['200,110,30', '170,60,30', '220,150,60', '120,50,90', '60,90,160'], dens: 0.9 },
    { top: '#160a36', mid: '#0b0824', bot: '#03030c', neb: ['120,70,230', '40,160,220', '150,50,200', '60,90,200', '30,180,200'], dens: 1.2 },
    { top: '#33082e', mid: '#1b0a26', bot: '#08040e', neb: ['240,80,190', '90,160,240', '200,60,220', '255,120,170', '120,90,240'], dens: 1 },
    { top: '#1c1a2a', mid: '#0f0e1b', bot: '#050509', neb: ['170,120,50', '90,90,150', '150,100,60', '60,70,120', '190,150,80'], dens: 1.4 },
    { top: '#0a2024', mid: '#0a0d22', bot: '#03040b', neb: ['40,160,120', '90,60,180', '30,120,150', '110,80,200', '50,190,140'], dens: 1.3 },
    { top: '#300808', mid: '#140406', bot: '#050102', neb: ['200,40,40', '220,150,40', '150,20,40', '180,90,20', '120,20,60'], dens: 1.6 },
    { top: '#14233a', mid: '#0c1426', bot: '#04060d', neb: ['150,200,90', '140,100,220', '60,160,220', '200,150,60', '90,200,170'], dens: 1.1 },
    { top: '#2e0f2a', mid: '#170a20', bot: '#07040b', neb: ['230,90,140', '240,170,50', '120,80,220', '60,170,230', '220,110,90'], dens: 1 },
    { top: '#0d1f2e', mid: '#0a1222', bot: '#03050b', neb: ['230,200,90', '60,170,230', '120,90,210', '200,160,60', '40,140,180'], dens: 1.2 },
    { top: '#2a130a', mid: '#160b0c', bot: '#060304', neb: ['240,130,60', '200,60,50', '90,110,200', '230,170,80', '150,60,120'], dens: 1 },
    { top: '#1d1a30', mid: '#100e1e', bot: '#05050b', neb: ['200,170,110', '90,120,220', '170,130,80', '70,90,170', '220,190,130'], dens: 1.4 },
    { top: '#24200a', mid: '#13110a', bot: '#050403', neb: ['240,210,90', '120,90,220', '230,150,60', '70,130,200', '250,230,140'], dens: 1.2 },
    { top: '#0a2430', mid: '#0a1424', bot: '#03060c', neb: ['60,230,220', '240,80,190', '80,140,240', '120,240,180', '200,90,230'], dens: 1.1 },
    { top: '#2a1c06', mid: '#160f08', bot: '#060403', neb: ['250,190,60', '200,110,40', '240,220,120', '140,80,160', '230,150,50'], dens: 1.3 },
    { top: '#1b1440', mid: '#0e0c26', bot: '#04040c', neb: ['255,120,150', '90,190,255', '255,210,90', '130,230,150', '190,120,255'], dens: 1.1 },
    { top: '#26122c', mid: '#140b1c', bot: '#06040a', neb: ['190,140,255', '255,190,90', '120,90,200', '240,120,160', '90,160,220'], dens: 1.2 },
    { top: '#25103a', mid: '#120a26', bot: '#05040e', neb: ['170,60,200', '90,40,160', '200,70,140', '60,50,150', '140,90,210'], dens: 1.1 },
    { top: '#1f1a08', mid: '#110f0a', bot: '#050403', neb: ['180,140,40', '150,90,30', '90,120,60', '160,110,50', '120,80,40'], dens: 0.9 },
    { top: '#062a2a', mid: '#06161e', bot: '#02070a', neb: ['30,170,150', '40,110,170', '120,200,160', '20,90,120', '60,150,190'], dens: 1 },
    { top: '#2a0b12', mid: '#14080f', bot: '#060305', neb: ['200,70,50', '170,50,100', '210,120,40', '120,40,80', '180,90,60'], dens: 1 },
    { top: '#0b2210', mid: '#08140c', bot: '#030805', neb: ['60,170,80', '40,120,150', '120,190,70', '30,100,70', '80,160,120'], dens: 1 },
    { top: '#160a20', mid: '#0a0612', bot: '#020104', neb: ['140,40,60', '80,30,120', '160,60,100', '60,20,80', '120,50,140'], dens: 0.8 },
  ];
  const bgs = new Map();
  function themeNow() {
    if (G.screen === 'play') return G.mode === 'daily' ? 0 : G.mode === 'voyage' ? (G.idx + 5) % THEMES.length : G.mode === 'tour' ? G.def.world : G.mode === 'lab' ? 14 : LEVELS[G.idx].world;
    if (G.screen === 'voyage') return 8;
    return LEVELS[frontier() - 1].world;
  }

  function resize() {
    DPR = Math.min(2, window.devicePixelRatio || 1);
    W = Math.max(1, window.innerWidth); H = Math.max(1, window.innerHeight);
    cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR);
    S = Math.min(W / K.W, H / K.H);
    OX = (W - K.W * S) / 2; OY = (H - K.H * S) / 2;
    cache.clear();
    bgs.clear();
    buildTwinkles();
  }
  function bgFor(ti) {
    let c = bgs.get(ti);
    if (!c) { c = buildBackground(THEMES[ti] || THEMES[0], ti); bgs.set(ti, c); }
    return c;
  }

  function buildBackground(th, ti) {
    const bg = document.createElement('canvas');
    bg.width = cv.width; bg.height = cv.height;
    const g = bg.getContext('2d'), w = bg.width, h = bg.height, rnd = mulberry(1234 + ti * 77);
    let gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, th.top); gr.addColorStop(0.5, th.mid); gr.addColorStop(1, th.bot);
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    const neb = th.neb;
    for (let i = 0; i < 7; i++) {
      const x = rnd() * w, y = rnd() * h, r = (0.25 + rnd() * 0.45) * Math.max(w, h), c = neb[i % neb.length];
      gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, `rgba(${c},0.22)`); gr.addColorStop(1, `rgba(${c},0)`);
      g.fillStyle = gr; g.fillRect(0, 0, w, h);
    }
    const n = Math.round((W * H) / 2400 * th.dens);
    for (let i = 0; i < n; i++) {
      const x = rnd() * w, y = rnd() * h, s = DPR * (rnd() < 0.92 ? 0.5 + rnd() * 0.7 : 1.3 + rnd());
      g.globalAlpha = 0.2 + rnd() * 0.6;
      const c = rnd();
      g.fillStyle = c < 0.12 ? '#ffd9a8' : c < 0.3 ? '#a8d8ff' : '#ffffff';
      g.fillRect(x, y, s, s);
    }
    g.globalAlpha = 1;
    return bg;
  }
  function buildTwinkles() {
    const rnd = mulberry(99);
    twinkles = [];
    for (let i = 0; i < 46; i++) twinkles.push({ x: rnd() * W, y: rnd() * H, s: 1 + rnd() * 1.5, p: rnd() * TAU, f: 0.6 + rnd() * 1.8 });
  }

  const setView = (sx, sy) => cx.setTransform(DPR * S, 0, 0, DPR * S, DPR * (OX + sx), DPR * (OY + sy));

  // ---------------------------------------------------------------- sprites
  const PAL = {
    teal: ['#a6f7ec', '#2ec4b6', '#0b4352'], coral: ['#ffd3c6', '#ff7f6b', '#6e1f33'], lilac: ['#e6dcff', '#a98bff', '#34266e'],
    sand: ['#fff1cc', '#e8b86b', '#5f3f1a'], mint: ['#d8ffe8', '#6fe3a0', '#1a5c40'], rose: ['#ffd4e6', '#ff6fa8', '#6e1b44'],
    ice: ['#e8f8ff', '#8fd3ff', '#20486e'], jelly: ['#ffe6f7', '#ff7ad6', '#8a1f7c'], moon: ['#f4f5fa', '#b4b8c8', '#383c4e'], rock: ['#cdbca8', '#7d6b5d', '#2c231d']
  };
  const PLANET_ORDER = ['teal', 'coral', 'lilac', 'sand', 'mint', 'rose', 'ice'];
  const hexRGB = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)).join(',');
  const palOf = b => PAL[b.k === 'moon' ? 'moon' : b.k === 'rock' ? 'rock' : b.k === 'jelly' ? 'jelly' : b.c] || PAL.teal;

  function sprite(key, units, draw) {
    let c = cache.get(key);
    if (!c) {
      const px = Math.max(4, Math.ceil(units * S * DPR));
      c = document.createElement('canvas');
      c.width = c.height = px;
      draw(c.getContext('2d'), px);
      cache.set(key, c);
    }
    return c;
  }
  function glowSprite(rgb) {
    const key = 'g' + rgb;
    let c = cache.get(key);
    if (!c) {
      c = document.createElement('canvas'); c.width = c.height = 128;
      const g = c.getContext('2d'), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
      gr.addColorStop(0, `rgba(${rgb},1)`); gr.addColorStop(0.22, `rgba(${rgb},0.5)`);
      gr.addColorStop(0.55, `rgba(${rgb},0.12)`); gr.addColorStop(1, `rgba(${rgb},0)`);
      g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
      cache.set(key, c);
    }
    return c;
  }
  function glow(rgb, x, y, r, a) {
    if (a <= 0 || r <= 0) return;
    cx.globalAlpha = Math.min(1, a);
    cx.drawImage(glowSprite(rgb), x - r, y - r, r * 2, r * 2);
    cx.globalAlpha = 1;
  }

  function planetSprite(b) {
    const pal = palOf(b), size = b.r * 2 + 4;
    return sprite('p' + b.k + b.r + (b.c || '') + '_' + b.seed, size, (g, px) => {
      const c0 = px / 2, R = c0 * (b.r * 2) / size, rnd = mulberry(b.seed * 97 + b.r * 13 + (b.c || 'm').length * 7);
      g.save();
      g.beginPath(); g.arc(c0, c0, R, 0, TAU); g.clip();
      let gr = g.createRadialGradient(c0 - R * 0.35, c0 - R * 0.4, R * 0.08, c0, c0, R * 1.05);
      gr.addColorStop(0, pal[0]); gr.addColorStop(0.5, pal[1]); gr.addColorStop(1, pal[2]);
      g.fillStyle = gr; g.fillRect(0, 0, px, px);
      if (b.k === 'planet' && b.r >= 24) {
        g.translate(c0, c0); g.rotate(-0.38);
        for (let i = 0; i < 5; i++) {
          g.globalAlpha = 0.1 + rnd() * 0.14;
          g.fillStyle = rnd() < 0.5 ? pal[0] : pal[2];
          g.fillRect(-R * 1.2, (rnd() * 2 - 1) * R * 0.85, R * 2.4, R * (0.06 + rnd() * 0.16));
        }
        g.setTransform(1, 0, 0, 1, 0, 0);
      } else {
        for (let i = 0; i < 6; i++) {
          const a = rnd() * TAU, d = rnd() * R * 0.72, cr = R * (0.08 + rnd() * 0.14);
          const x = c0 + Math.cos(a) * d, y = c0 + Math.sin(a) * d;
          g.globalAlpha = 0.28; g.fillStyle = pal[2]; g.beginPath(); g.arc(x, y, cr, 0, TAU); g.fill();
          g.globalAlpha = 0.22; g.strokeStyle = pal[0]; g.lineWidth = Math.max(1, cr * 0.25);
          g.beginPath(); g.arc(x + cr * 0.12, y + cr * 0.12, cr, Math.PI * 0.1, Math.PI * 0.9); g.stroke();
        }
      }
      g.globalAlpha = 1;
      gr = g.createRadialGradient(c0 - R * 0.45, c0 - R * 0.5, R * 0.55, c0 - R * 0.2, c0 - R * 0.2, R * 1.55);
      gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(6,4,24,0.78)');
      g.fillStyle = gr; g.fillRect(0, 0, px, px);
      g.restore();
      g.globalAlpha = 0.55; g.strokeStyle = pal[0]; g.lineWidth = Math.max(1, px * 0.014);
      g.beginPath(); g.arc(c0, c0, R - g.lineWidth / 2, Math.PI * 0.95, Math.PI * 1.55); g.stroke();
    });
  }
  function sunSprite(b) {
    return sprite('sun' + b.r, b.r * 2 + 2, (g, px) => {
      const c0 = px / 2, R = c0 * (b.r * 2) / (b.r * 2 + 2), rnd = mulberry(b.r);
      const gr = g.createRadialGradient(c0 - R * 0.25, c0 - R * 0.25, R * 0.05, c0, c0, R);
      gr.addColorStop(0, '#fffdf2'); gr.addColorStop(0.35, '#ffe37c'); gr.addColorStop(0.8, '#ffab2e'); gr.addColorStop(1, '#ff7a1a');
      g.fillStyle = gr; g.beginPath(); g.arc(c0, c0, R, 0, TAU); g.fill();
      g.save(); g.clip();
      for (let i = 0; i < 26; i++) {
        const a = rnd() * TAU, d = rnd() * R, r = R * (0.05 + rnd() * 0.08);
        g.globalAlpha = 0.18; g.fillStyle = rnd() < 0.5 ? '#fff6c8' : '#ff8a1f';
        g.beginPath(); g.arc(c0 + Math.cos(a) * d, c0 + Math.sin(a) * d, r, 0, TAU); g.fill();
      }
      g.restore();
    });
  }
  function rockSprite(b) {
    const v = b.seed % 7;
    return sprite('rock' + b.r + '_' + v, b.r * 2.3, (g, px) => {
      const c0 = px / 2, k = px / (b.r * 2.3), rnd = mulberry(v * 31 + 7), n = 9, pts = [];
      for (let i = 0; i < n; i++) {
        const a = (i / n) * TAU + rnd() * 0.3, rr = b.r * (0.88 + rnd() * 0.2) * k;
        pts.push([c0 + Math.cos(a) * rr, c0 + Math.sin(a) * rr]);
      }
      g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); g.closePath();
      const gr = g.createRadialGradient(c0 - b.r * k * 0.4, c0 - b.r * k * 0.4, 1, c0, c0, b.r * k * 1.1);
      gr.addColorStop(0, PAL.rock[0]); gr.addColorStop(0.55, PAL.rock[1]); gr.addColorStop(1, PAL.rock[2]);
      g.fillStyle = gr; g.fill();
      g.lineWidth = Math.max(1, px * 0.03); g.strokeStyle = 'rgba(20,14,10,0.8)'; g.stroke();
      for (let i = 0; i < 3; i++) {
        g.fillStyle = 'rgba(40,30,24,0.45)';
        g.beginPath(); g.arc(c0 + (rnd() - 0.5) * b.r * k, c0 + (rnd() - 0.5) * b.r * k, b.r * k * (0.1 + rnd() * 0.12), 0, TAU); g.fill();
      }
    });
  }

  function jellySprite(r) {
    return sprite('jelly' + r, r * 2 + 4, (g, px) => {
      const c0 = px / 2, R = c0 * (r * 2) / (r * 2 + 4), rnd = mulberry(r * 5 + 1);
      let gr = g.createRadialGradient(c0, c0 + R * 0.2, R * 0.1, c0, c0, R);
      gr.addColorStop(0, 'rgba(255,190,240,0.55)'); gr.addColorStop(0.75, 'rgba(255,110,215,0.75)'); gr.addColorStop(1, 'rgba(160,30,140,0.95)');
      g.fillStyle = gr; g.beginPath(); g.arc(c0, c0, R, 0, TAU); g.fill();
      for (let i = 0; i < 5; i++) {   // bubbles caught in the jelly
        const a = rnd() * TAU, d = rnd() * R * 0.6, br = R * (0.06 + rnd() * 0.08);
        g.strokeStyle = 'rgba(255,235,250,0.55)'; g.lineWidth = Math.max(1, px * 0.01);
        g.beginPath(); g.arc(c0 + Math.cos(a) * d, c0 + Math.sin(a) * d, br, 0, TAU); g.stroke();
      }
      gr = g.createRadialGradient(c0 - R * 0.38, c0 - R * 0.42, 0, c0 - R * 0.38, c0 - R * 0.42, R * 0.5);
      gr.addColorStop(0, 'rgba(255,255,255,0.85)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.beginPath(); g.arc(c0, c0, R, 0, TAU); g.fill();
      g.strokeStyle = 'rgba(255,215,245,0.9)'; g.lineWidth = Math.max(1, px * 0.02);
      g.beginPath(); g.arc(c0, c0, R - g.lineWidth / 2, 0, TAU); g.stroke();
    });
  }
  const NEB_COL = [['150,100,255', '255,110,210', '90,200,255'], ['60,225,200', '120,130,255', '255,140,220'], ['255,120,160', '255,190,110', '180,90,255']];
  function nebulaSprite(n, i) {
    const cols = NEB_COL[(n.c || i) % NEB_COL.length];
    return sprite('neb' + n.r + '_' + (n.c || i), n.r * 2.2, (g, px) => {
      const c0 = px / 2, k = px / (n.r * 2.2), rnd = mulberry(n.r * 13 + i * 7 + 3);
      g.globalCompositeOperation = 'lighter';
      for (let j = 0; j < 14; j++) {
        const a = rnd() * TAU, d = Math.sqrt(rnd()) * n.r * 0.62 * k, br = n.r * k * (0.3 + rnd() * 0.32), col = cols[j % cols.length];
        const x = c0 + Math.cos(a) * d, y = c0 + Math.sin(a) * d;
        const gr = g.createRadialGradient(x, y, 0, x, y, br);
        gr.addColorStop(0, `rgba(${col},0.2)`); gr.addColorStop(0.6, `rgba(${col},0.08)`); gr.addColorStop(1, `rgba(${col},0)`);
        g.fillStyle = gr; g.fillRect(0, 0, px, px);
      }
      for (let j = 0; j < 40; j++) {   // specks of dust
        const a = rnd() * TAU, d = Math.sqrt(rnd()) * n.r * 0.85 * k;
        g.fillStyle = `rgba(255,255,255,${0.15 + rnd() * 0.35})`;
        g.fillRect(c0 + Math.cos(a) * d, c0 + Math.sin(a) * d, Math.max(1, px * 0.006), Math.max(1, px * 0.006));
      }
    });
  }

  // ---------------------------------------------------------------- state
  const G = {
    screen: 'title', mode: 'level', idx: 0, def: null, world: null, clock: 0,
    phase: 'aim', flight: null, drag: null, attempts: 0,
    trail: [], ghost: [], ghostNew: [], preview: [], previewEnd: null,
    cometX: 0, cometY: 0, sink: null, endT: 0, introT: 9, time: 0,
    shake: 0, flash: 0, flashRGB: '255,255,255', goalFlash: 0, lastEnd: null,
    sightOn: false, sightEnd: 0, sightPts: [], sightRes: null, pickOrder: [], dustLine: null,
    demo: null, demoShot: false, pending: null, ghostUsed: false
  };
  const parts = [], pops = [], rings = [], EV = [];
  let dailyDef = null, dailyKey = null;

  const demoWorld = P.build({
    tee: [60, 600], goal: { x: 286, y: 226 },
    bodies: [
      { k: 'planet', x: 176, y: 330, r: 40, c: 'lilac', seed: 3 },
      { k: 'moon', r: 11, orb: { at: 0, r: 92, w: 0.55, p: 200 } },
      { k: 'planet', x: 74, y: 210, r: 16, c: 'teal', seed: 5 }
    ],
    picks: []
  });
  const demoTrail = [];

  function colorize(w) {
    let i = 0;
    w.bodies.forEach((b, k) => {
      if (b.k === 'planet' && !b.c) b.c = PLANET_ORDER[i++ % PLANET_ORDER.length];
      b.hitT = -9;
      if (!b.seed) b.seed = k * 7 + 3;
    });
  }

  // ---------------------------------------------------------------- flow
  function loadCourse(def, mode, idx) {
    G.mode = mode; G.idx = idx; G.def = def;
    G.world = P.build(def);
    colorize(G.world);
    G.attempts = 0; G.ghost = []; G.introT = 0; G.sightOn = false; G.sightUsed = false;
    G.demo = null; G.demoShot = false; G.pending = null; G.ghostUsed = false;
    parts.length = 0; rings.length = 0;
    showScreen('play');
    resetShot();
  }
  function startLevel(i) {
    i = clamp(i | 0, 0, LEVELS.length - 1);
    loadCourse(LEVELS[i], 'level', i);
    const w = WORLDS[LEVELS[i].world];
    if (i > 0 && LEVELS[i - 1].world !== LEVELS[i].world && !(save.stars[i + 1] | 0)) toast(w.name + ': ' + w.sub.toLowerCase());
  }
  function ensureDaily() {
    const key = DY.dateKey();
    if (dailyKey !== key) { dailyDef = DY.generate(key); dailyKey = key; }
    if (!save.daily || save.daily.key !== key) { save.daily = { key, shots: [], cleared: false, stars: 0 }; persist(); }
  }
  function playDaily() { ensureDaily(); loadCourse(dailyDef, 'daily', 0); }

  // ---------------------------------------------------------------- tour: nine holes against par
  const TOURS = SOL.tours || [];
  const TR = { run: null, last: null };
  const MEDAL = ['', '\uD83E\uDD49', '\uD83E\uDD48', '\uD83E\uDD47'];   // bronze, silver, gold
  const parOf = id => (SOL[id] && SOL[id][6]) || 3;
  const fmtPar = d => d === 0 ? 'E' : (d > 0 ? '+' : '\u2212') + Math.abs(d);
  const tourMax = h => TR.run.pars[h] + 3;   // shots allowed on a hole; run out and you score par + 4
  function tourLabel(n, par) {
    if (n === 1) return 'Hole in one!';
    const d = n - par;
    return d <= -3 ? 'Albatross!' : d === -2 ? 'Eagle!' : d === -1 ? 'Birdie!' : d === 0 ? 'Par' : d === 1 ? 'Bogey' : d === 2 ? 'Double bogey' : fmtPar(d);
  }
  function tourTotal(run) { let d = 0; run.cards.forEach((v, i) => { d += v - run.pars[i]; }); return d; }
  function wildIds() {   // three easy, three middling and three hard holes, new every round
    const pool = LEVELS.map(l => l.id).filter(id => SOL[id] && SOL[id][7] >= 0.0002).sort((a, b) => SOL[b][7] - SOL[a][7]);
    const third = Math.floor(pool.length / 3), ids = [];
    for (let b = 0; b < 3; b++) {
      const band = pool.slice(b * third, b === 2 ? pool.length : (b + 1) * third), got = [];
      while (got.length < 3) { const id = band[Math.floor(Math.random() * band.length)]; if (got.indexOf(id) < 0) got.push(id); }
      ids.push(...got.sort((x, y) => SOL[y][7] - SOL[x][7]));
    }
    return ids;
  }
  function tourStart(ci) {
    let ids, name;
    if (ci === 'wild') { ids = wildIds(); name = 'Wild Tour'; } else { ids = TOURS[ci].ids.slice(); name = TOURS[ci].name; }
    TR.run = { ci, name, ids, pars: ids.map(parOf), cards: [], h: 0, att: 0, over: false };
    TR.last = null;
    tourHole(0);
  }
  function tourHole(h, resume) {
    const run = TR.run;
    if (!resume) { run.h = h; run.over = false; run.att = 0; }
    loadCourse(LEVELS[run.ids[run.h] - 1], 'tour', run.h);
    if (resume) { G.attempts = run.att | 0; updateHUD(); }   // leaving and coming back does not reset your shots
    toast((run.h === 0 && !resume ? run.name + ' \u00b7 ' : '') + 'Hole ' + (run.h + 1) + ' \u00b7 par ' + run.pars[run.h]);
  }
  function tourOut() { const run = TR.run; run.cards[run.h] = run.pars[run.h] + 4; run.over = true; }
  function tourNext() {
    const run = TR.run;
    if (!run) { showScreen('tour'); return; }
    if (run.h + 1 < run.ids.length) tourHole(run.h + 1); else tourEnd();
  }
  function tourEnd() {
    const run = TR.run;
    run.strokes = run.cards.reduce((a, b) => a + b, 0); run.par = run.pars.reduce((a, b) => a + b, 0);
    const d = run.total = run.strokes - run.par;
    run.medal = d < 0 ? 3 : d <= 4 ? 2 : 1;
    const key = run.ci === 'wild' ? 'wild' : 'c' + run.ci, b = save.tour.best[key];
    run.best = !b || d < b.d;
    if (run.best) save.tour.best[key] = { d, s: run.strokes, m: Math.max(run.medal, b ? b.m : 0) };
    else if (run.medal > b.m) b.m = run.medal;
    save.tour.rounds = (save.tour.rounds | 0) + 1;
    if (d < 0 && run.ci !== 'wild' && save.tour.ghostCups.indexOf(run.ci) < 0) {
      save.tour.ghostCups.push(run.ci);
      if (save.ghost < GHOST_MAX) { save.ghost++; run.ghost = true; }
    }
    persist();
    TR.last = run; TR.run = null;
    toastQ.length = 0; showToast();   // drop leftover hole notices
    AU.play(run.medal === 3 ? 'constellation' : 'unlock'); buzz([20, 40, 20, 40, 60]);
    showScreen('tour');
    if (run.ghost) setTimeout(() => toast('Under par! +1 Ghost demo'), 500);
    else if (run.best && b) setTimeout(() => toast('New best round!'), 500);
  }
  function scorecard(run) {
    let h = '<tr><th>Hole</th>', p = '<tr><th>Par</th>', y = '<tr><th>You</th>';
    run.ids.forEach((id, i) => {
      const v = run.cards[i], par = run.pars[i], c = v == null ? '' : v === 1 ? 'a' : v < par ? 'u' : v > par ? 'o' : '';
      h += '<td>' + (i + 1) + '</td>'; p += '<td>' + par + '</td>'; y += '<td class="' + c + '"><span>' + (v == null ? '\u2013' : v) + '</span></td>';
    });
    return '<table class="sc">' + h + '<td>Tot</td></tr>' + p + '<td>' + run.par + '</td></tr>' + y + '<td><b>' + run.strokes + '</b></td></tr></table>';
  }
  function tourText(run) {
    const dot = (v, p) => v === 1 ? '\u2B50' : v < p ? '\uD83D\uDFE2' : v === p ? '\u26AA' : v === p + 1 ? '\uD83D\uDFE0' : '\uD83D\uDD34';
    return 'Orbit Golf Tour \u26F3 ' + run.name + '\n' + run.cards.map((v, i) => dot(v, run.pars[i])).join('') + '\n' +
      fmtPar(run.total) + ' (' + run.strokes + ' shots, par ' + run.par + ') ' + MEDAL[run.medal];
  }
  function buildTour() {
    const last = TR.last, run = TR.run;
    $('t-over').hidden = !last;
    if (last) {
      $('t-res').textContent = last.name + ' \u00b7 ' + fmtPar(last.total) + ' ' + MEDAL[last.medal];
      $('t-detail').textContent = last.strokes + ' shots, par ' + last.par + (last.best ? ' \u00b7 best round yet!' : '');
      $('t-card').innerHTML = scorecard(last);
    }
    $('t-resume').hidden = !run;
    if (run) $('t-resume').textContent = 'Continue ' + run.name + ': hole ' + (run.h + 1);
    const cup = (key, label, sub) => {
      const b = save.tour.best[key];
      return '<button class="btn cup" data-c="' + key + '"><span><b>' + label + '</b><small>' + sub + '</small></span><span class="cb">' + (b ? fmtPar(b.d) + ' ' + MEDAL[b.m] : '') + '</span></button>';
    };
    $('t-cups').innerHTML = TOURS.map((t, i) => cup('c' + i, t.name, t.sub + ' \u00b7 par ' + t.par)).join('') + cup('wild', 'Wild Tour', 'Nine random holes, new every round');
    $('t-gold').textContent = TOURS.filter((t, i) => save.tour.best['c' + i] && save.tour.best['c' + i].m === 3).length + ' / ' + TOURS.length;
    $('t-copy').hidden = !last; $('t-box').hidden = true; $('t-copymsg').hidden = true;
  }
  function copyTour() {
    const last = TR.last;
    if (!last) return;
    const text = tourText(last);
    const fallback = () => {
      const b = $('t-box');
      b.value = text; b.hidden = false;
      $('t-copymsg').textContent = 'Copying is blocked here. Select the text above and copy it.'; $('t-copymsg').hidden = false;
      try { b.focus(); b.select(); } catch (e) { /* ignore */ }
    };
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(() => toast('Scorecard copied'), fallback);
      else fallback();
    } catch (e) { fallback(); }
  }

  // ---------------------------------------------------------------- space lab: build your own space, then fling
  const LAB_SIZES = { planet: [16, 24, 34], sun: [14, 20, 26], moon: [7, 10, 13], jelly: [16, 22, 30] };
  const LAB_TURNS = [180, 90, 270];
  const LAB_MAX = 16;   // things you can place
  const LAB = { build: true, tool: 'planet', drag: null, nc: 0 };
  function labDefault() {
    return { tee: [180, 570], goal: { x: 180, y: 130, r: 22 }, bodies: [{ k: 'planet', x: 214, y: 330, r: 24, c: 'teal' }], picks: [[150, 450]], hooks: [] };
  }
  function labClean(d) {   // anything loaded from a save or a link is checked before use
    const n = (v, lo, hi, dflt) => { v = +v; return v === v ? clamp(Math.round(v), lo, hi) : dflt; };
    const out = { tee: [n(d.tee && d.tee[0], 14, 346, 180), n(d.tee && d.tee[1], 70, 626, 570)], goal: { x: 180, y: 130, r: 22 }, bodies: [], picks: [], hooks: [] };
    if (d.goal) { out.goal.x = n(d.goal.x, 14, 346, 180); out.goal.y = n(d.goal.y, 70, 626, 130); }
    (Array.isArray(d.bodies) ? d.bodies : []).forEach(b => {
      if (!b || !LAB_SIZES[b.k] || out.bodies.length >= LAB_MAX) return;
      const sz = LAB_SIZES[b.k];
      out.bodies.push({ k: b.k, x: n(b.x, 0, 360, 180), y: n(b.y, 60, 640, 320), r: sz.indexOf(+b.r) >= 0 ? +b.r : sz[1], c: PLANET_ORDER.indexOf(b.c) >= 0 ? b.c : PLANET_ORDER[out.bodies.length % PLANET_ORDER.length] });
    });
    (Array.isArray(d.picks) ? d.picks : []).slice(0, 8).forEach(p => { if (Array.isArray(p)) out.picks.push([n(p[0], 8, 352, 180), n(p[1], 64, 632, 320)]); });
    (Array.isArray(d.hooks) ? d.hooks : []).slice(0, 4).forEach(p => { if (Array.isArray(p)) out.hooks.push([n(p[0], 8, 352, 180), n(p[1], 64, 632, 320), LAB_TURNS.indexOf(+p[2]) >= 0 ? +p[2] : 180, 44]); });
    return out;
  }
  // a layout as a short code for a link: t180,570;g180,130;p214,330,1;d150,450;h180,300,0
  const LAB_KEY = { planet: 'p', sun: 's', moon: 'm', jelly: 'j' };
  function labCode(d) {
    const parts = ['t' + d.tee[0] + ',' + d.tee[1], 'g' + d.goal.x + ',' + d.goal.y];
    d.bodies.forEach(b => parts.push(LAB_KEY[b.k] + b.x + ',' + b.y + ',' + LAB_SIZES[b.k].indexOf(b.r)));
    d.picks.forEach(p => parts.push('d' + p[0] + ',' + p[1]));
    d.hooks.forEach(h => parts.push('h' + h[0] + ',' + h[1] + ',' + LAB_TURNS.indexOf(h[2])));
    return parts.join(';');
  }
  function labParse(code) {
    const d = { tee: [180, 570], goal: { x: 180, y: 130 }, bodies: [], picks: [], hooks: [] };
    const kinds = { p: 'planet', s: 'sun', m: 'moon', j: 'jelly' };
    String(code).split(';').forEach(part => {
      const c = part.charAt(0), v = part.slice(1).split(',').map(Number);
      if (c === 't') d.tee = [v[0], v[1]];
      else if (c === 'g') d.goal = { x: v[0], y: v[1] };
      else if (kinds[c]) d.bodies.push({ k: kinds[c], x: v[0], y: v[1], r: LAB_SIZES[kinds[c]][clamp(v[2] | 0, 0, 2)] });
      else if (c === 'd') d.picks.push([v[0], v[1]]);
      else if (c === 'h') d.hooks.push([v[0], v[1], LAB_TURNS[clamp(v[2] | 0, 0, 2)]]);
    });
    return labClean(d);
  }
  try { save.lab = labClean(save.lab || labDefault()); } catch (e) { save.lab = labDefault(); }
  function labDef() { const d = save.lab; d.name = 'Space Lab'; return d; }
  function labOpen() {
    LAB.build = true; LAB.drag = null;
    loadCourse(labDef(), 'lab', 0);
    labUI();
  }
  function labRebuild() {
    save.lab = labClean(save.lab); persist();
    G.def = labDef();
    G.world = P.build(G.def); colorize(G.world);
    resetShot();
  }
  function labUI() {
    const lab = G.screen === 'play' && G.mode === 'lab';
    $('lab-bar').hidden = !lab || !LAB.build;
    $('b-lab').hidden = !lab;
    $('b-retry').hidden = lab && LAB.build;
    if (!lab) return;
    $('b-lab').innerHTML = LAB.build ? LAB_PLAY : LAB_EDIT;
    $('b-lab').setAttribute('aria-label', LAB.build ? 'Fling' : 'Build');
    document.querySelectorAll('#lab-bar .lt').forEach(b => b.classList.toggle('on', b.dataset.t === LAB.tool));
    $('lab-count').textContent = labCount() + ' / ' + LAB_MAX;
  }
  function labCount() { const d = save.lab; return d.bodies.length + d.picks.length + d.hooks.length; }
  function labMode(build) {
    LAB.build = build; LAB.drag = null;
    resetShot(); labUI();
    toast(build ? 'Build: tap to place, drag to move' : 'Fling! Your whole path shows as you aim');
  }
  function labWorld(e) { return [(e.clientX - OX) / S, (e.clientY - OY) / S]; }
  function labHit(x, y) {
    const d = save.lab, near = (px, py, r) => (px - x) * (px - x) + (py - y) * (py - y) < r * r;
    if (near(d.tee[0], d.tee[1], 24)) return { t: 'tee' };
    if (near(d.goal.x, d.goal.y, 30)) return { t: 'goal' };
    for (let i = d.hooks.length - 1; i >= 0; i--) if (near(d.hooks[i][0], d.hooks[i][1], 18)) return { t: 'hook', i };
    for (let i = d.picks.length - 1; i >= 0; i--) if (near(d.picks[i][0], d.picks[i][1], 18)) return { t: 'dust', i };
    for (let i = d.bodies.length - 1; i >= 0; i--) if (near(d.bodies[i].x, d.bodies[i].y, Math.max(18, d.bodies[i].r + 6))) return { t: 'body', i };
    return null;
  }
  function labPos(h) {
    const d = save.lab;
    return h.t === 'tee' ? d.tee : h.t === 'goal' ? [d.goal.x, d.goal.y] : h.t === 'hook' ? d.hooks[h.i] : h.t === 'dust' ? d.picks[h.i] : [d.bodies[h.i].x, d.bodies[h.i].y];
  }
  function labSet(h, x, y) {
    const d = save.lab;
    x = clamp(Math.round(x), 14, 346); y = clamp(Math.round(y), 70, 626);
    if (h.t === 'tee') d.tee = [x, y];
    else if (h.t === 'goal') { d.goal.x = x; d.goal.y = y; }
    else if (h.t === 'hook') { d.hooks[h.i][0] = x; d.hooks[h.i][1] = y; }
    else if (h.t === 'dust') d.picks[h.i] = [x, y];
    else { d.bodies[h.i].x = x; d.bodies[h.i].y = y; }
  }
  function labDown(e) {
    e.preventDefault();
    LAB.used = true;
    const [x, y] = labWorld(e), h = labHit(x, y), d = save.lab;
    if (h) {
      const p = labPos(h);
      LAB.drag = { id: e.pointerId, h, sx: e.clientX, sy: e.clientY, ox: p[0] - x, oy: p[1] - y, moved: false };
    } else if (LAB.tool !== 'erase') {
      if (labCount() >= LAB_MAX) { toast('Space is full: erase something first'); return; }
      if (y < 64 || y > 632) return;
      const t = LAB.tool;
      if (LAB_SIZES[t]) d.bodies.push({ k: t, x, y, r: LAB_SIZES[t][1], c: PLANET_ORDER[LAB.nc++ % PLANET_ORDER.length] });
      else if (t === 'dust') d.picks.push([x, y]);
      else if (t === 'hook') { if (d.hooks.length >= 4) { toast('Four hook posts at most'); return; } d.hooks.push([x, y, 180, 44]); }
      labSet(t === 'dust' ? { t: 'dust', i: d.picks.length - 1 } : t === 'hook' ? { t: 'hook', i: d.hooks.length - 1 } : { t: 'body', i: d.bodies.length - 1 }, x, y);
      AU.play('star', 0); buzz(8);
      labRebuild(); labUI();
      return;
    }
    try { cv.setPointerCapture(e.pointerId); } catch (err) { /* fine */ }
  }
  function labMove(e) {
    const g = LAB.drag;
    if (!g || e.pointerId !== g.id) return;
    if (!g.moved && Math.hypot(e.clientX - g.sx, e.clientY - g.sy) < 7) return;
    g.moved = true;
    const [x, y] = labWorld(e);
    labSet(g.h, x + g.ox, y + g.oy);
    G.def = labDef(); G.world = P.build(G.def); colorize(G.world);
    G.cometX = G.def.tee[0]; G.cometY = G.def.tee[1];
  }
  function labUp(e) {
    const g = LAB.drag;
    if (!g || e.pointerId !== g.id) return;
    LAB.drag = null;
    const d = save.lab, h = g.h;
    if (!g.moved) {   // a tap: erase, or try the next size
      if (LAB.tool === 'erase' && h.t !== 'tee' && h.t !== 'goal') {
        if (h.t === 'body') d.bodies.splice(h.i, 1); else if (h.t === 'dust') d.picks.splice(h.i, 1); else d.hooks.splice(h.i, 1);
        AU.play('lost'); buzz(10);
      } else if (h.t === 'body') {
        const b = d.bodies[h.i], sz = LAB_SIZES[b.k];
        b.r = sz[(sz.indexOf(b.r) + 1) % sz.length]; AU.play('tick', 0.6);
      } else if (h.t === 'hook') {
        const k = d.hooks[h.i];
        k[2] = LAB_TURNS[(LAB_TURNS.indexOf(k[2]) + 1) % LAB_TURNS.length]; AU.play('tick', 0.6);
        toast('Hook swings you ' + k[2] + '\u00b0');
      }
    }
    labRebuild(); labUI();
  }
  function labShare() {
    const url = 'https://jahrab22-spec.github.io/orbit-golf/#lab=' + labCode(save.lab);
    const fallback = () => {
      const b = $('lab-box');
      b.value = url; b.hidden = false;
      try { b.focus(); b.select(); } catch (e) { /* ignore */ }
      toast('Copying is blocked here. Copy the link from the box');
    };
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(() => toast('Link copied: send it to a friend'), fallback);
      else fallback();
    } catch (e) { fallback(); }
  }

  // ---------------------------------------------------------------- voyage: endless forged courses, 3 lives
  const VY = { run: null, job: null, waitFor: null, lastRun: null };
  function vyStart() {
    const seed = ((Date.now() ^ Math.floor(Math.random() * 4294967296)) >>> 0).toString(36);
    VY.run = { seed, n: 0, lives: 3, score: 0, stars: 0, perfect: 0, defs: {}, over: false, prevBest: save.voyage.best | 0 };
    VY.lastRun = null;
    save.voyage.runs = (save.voyage.runs | 0) + 1; persist();
    vyGo(0);
  }
  function vyQueue(n) {
    const run = VY.run;
    if (!run || run.defs[n] || (VY.job && VY.job.run === run && VY.job.n === n)) return;
    VY.job = { n, run, gen: FG.voyageGen(run.seed, n), tries: 0 };
  }
  // the forge runs a few milliseconds a frame, so the next course is ready by the time you need it
  function vyPump(ms) {
    const j = VY.job;
    if (!j) return;
    const t0 = performance.now();
    try {
      while (performance.now() - t0 < ms) {
        const res = j.gen.next();
        if (!res.done) continue;
        let def = res.value;
        if (!def && ++j.tries < 3) { j.gen = FG.voyageGen(j.run.seed + '~' + j.tries, j.n); continue; }
        VY.job = null;
        if (j.run !== VY.run) return;
        if (!def) {   // the forge came up empty three times: borrow a hand-made course of about the right difficulty
          def = JSON.parse(JSON.stringify(LEVELS[Math.min(LEVELS.length - 1, 4 + j.n * 3)]));
          delete def.hint; delete def.id; delete def.world;
        }
        delete def.forge;
        def.name = FG.voyageName(j.run.seed, j.n);
        j.run.defs[j.n] = def;
        if (VY.waitFor === j.n) { VY.waitFor = null; vyLoad(j.n); }
        return;
      }
    } catch (e) { VY.job = null; }
  }
  function vyGo(n) {
    const run = VY.run;
    if (!run) return;
    if (run.defs[n]) { vyLoad(n); return; }
    VY.waitFor = n; vyQueue(n);
    if (G.screen === 'play') { $('win').hidden = true; $('banner').hidden = true; $('vy-wait').hidden = false; }
    else { const b = $('v-play'); b.disabled = true; b.textContent = 'Charting a course\u2026'; }
  }
  function vyLoad(n) {
    const run = VY.run;
    run.n = n;
    $('vy-wait').hidden = true;
    loadCourse(run.defs[n], 'voyage', n);
    delete run.defs[n - 1];
    vyQueue(n + 1);
    if (n === 0) toast('Voyage: every course is brand new');
  }
  function vyMiss() {
    const run = VY.run;
    if (!run || run.over) return;
    run.lives--;
    if (run.lives <= 0) { run.over = true; setTimeout(vyOver, 1500); }
    updateHUD();
  }
  function vyOver() {
    const run = VY.run;
    if (!run) return;
    const v = save.voyage;
    run.best = run.score > (v.best | 0);
    v.best = Math.max(v.best | 0, run.score); v.bestStars = Math.max(v.bestStars | 0, run.stars);
    persist();
    VY.lastRun = run; VY.run = null; VY.job = null; VY.waitFor = null;
    AU.play('gameover'); buzz([30, 60, 30]);
    showScreen('voyage');
    if (run.best && run.score > 0) setTimeout(() => toast('New best voyage: ' + run.score + (run.score === 1 ? ' course' : ' courses') + '!'), 400);
  }
  function vyText(run) {
    return 'Orbit Golf Voyage \u2604\uFE0F\n' + run.score + (run.score === 1 ? ' course' : ' courses') + ' \u00b7 ' + run.stars + ' \u2605' +
      (run.perfect ? ' \u00b7 ' + run.perfect + ' perfect' : '') + '\nBest ' + (save.voyage.best | 0);
  }

  // ---------------------------------------------------------------- shared helpers for the newer modes
  function copyText(text, box, msg, okMsg) {
    const fallback = () => {
      const b = $(box);
      b.value = text; b.hidden = false;
      if (msg) { $(msg).textContent = 'Copying is blocked here. Select the text above and copy it.'; $(msg).hidden = false; }
      try { b.focus(); b.select(); } catch (e) { /* ignore */ }
    };
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(() => toast(okMsg), fallback);
      else fallback();
    } catch (e) { fallback(); }
  }
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtClock = s => { s = Math.max(0, Math.ceil(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  const fmtNum = n => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  // courses from easiest to hardest, by the share of random shots that hole (solutions.js)
  function easyOrder() { return LEVELS.map(l => l.id).filter(id => SOL[id] && SOL[id][7] > 0).sort((a, b) => SOL[b][7] - SOL[a][7]); }

  // ---------------------------------------------------------------- comet rush: three minutes, as many holes as you can
  const RUSH_SEC = 180, RUSH_MISS = 5, RUSH_SKIP = 10;
  const RU = { run: null, last: null };
  function rushStart() {
    RU.run = { pool: easyOrder(), used: [], left: RUSH_SEC, score: 0, holes: 0, skips: 0, misses: 0, combo: 0, bestCombo: 0, stars: 0,
      h: 0, cur: -1, att: 0, done: false, over: false, log: [], nextAt: 0, sec: -1, prevBest: save.rush.best | 0 };
    RU.last = null;
    save.rush.runs = (save.rush.runs | 0) + 1; persist();
    rushNext();
    toast('Comet Rush: 3:00 on the clock!');
  }
  const rushTier = run => Math.min(4, Math.floor(run.holes / 3));   // three holes per step up, five steps from easy to hard
  function rushNext() {
    const run = RU.run;
    if (!run) return;
    const n = run.pool.length, tier = rushTier(run), free = id => run.used.indexOf(id) < 0;
    let band = run.pool.slice(Math.floor(tier * n / 5), Math.floor((tier + 1) * n / 5)).filter(free);
    if (!band.length) band = run.pool.filter(free);
    if (!band.length) { run.used = []; band = run.pool.slice(); }
    const id = band[Math.floor(Math.random() * band.length)];
    run.used.push(id); run.cur = id; run.h++; run.done = false; run.nextAt = 0; run.att = 0;
    loadCourse(LEVELS[id - 1], 'rush', id - 1);
  }
  function rushResume() {
    const run = RU.run;
    if (!run) return;
    if (run.done || run.cur < 0) { if (run.left <= 0) { rushOver(); return; } rushNext(); return; }
    loadCourse(LEVELS[run.cur - 1], 'rush', run.cur - 1);
    G.attempts = run.att | 0; updateHUD();
  }
  function rushTick(dt) {   // from updatePlay, so the clock stops while paused or away
    const run = RU.run;
    if (!run || run.over || G.mode !== 'rush') return;
    if (run.done) { if (run.nextAt && G.time >= run.nextAt) { if (run.left <= 0) rushOver(); else rushNext(); } return; }
    if (G.phase === 'sink' || G.phase === 'win') return;
    if (run.left > 0) {
      run.left = Math.max(0, run.left - dt);
      const s = Math.ceil(run.left);
      if (s !== run.sec) { run.sec = s; updateHUD(); if (s <= 10 && s > 0) AU.play('tick', 1); }
    }
    // a comet in the air when time runs out still counts
    if (run.left <= 0 && (G.phase === 'aim' || (G.phase === 'fail' && G.time - G.endT > 1.2))) rushOver();
  }
  function rushPenalty(sec) {
    const run = RU.run;
    run.left = Math.max(0, run.left - sec); run.combo = 0; run.sec = -1;
    pop('\u2212' + sec + ' s', clamp(G.cometX, 40, 320), clamp(G.cometY - 22, 100, 600), '#ff8a8a');
    updateHUD();
  }
  function rushMiss() { const run = RU.run; if (!run || run.over || run.done) return; run.misses++; rushPenalty(RUSH_MISS); }
  function rushSkip() {
    const run = RU.run;
    if (!run || run.over || run.done || G.screen !== 'play' || G.mode !== 'rush' || G.phase === 'fly' || G.phase === 'sink' || G.phase === 'win') return;
    run.skips++; run.log.push('skip'); rushPenalty(RUSH_SKIP);
    AU.play('worm'); buzz(10);
    toast('Skipped \u00b7 \u2212' + RUSH_SKIP + ' s');
    if (run.left <= 0) rushOver(); else rushNext();
  }
  function rushWin(n) {   // n = stars on this shot
    const run = RU.run;
    const tier = rushTier(run), first = G.attempts === 1;
    run.combo = first ? run.combo + 1 : 0; run.bestCombo = Math.max(run.bestCombo, run.combo);
    const base = 100 + tier * 25, sb = (n - 1) * 50, cb = run.combo > 1 ? (run.combo - 1) * 50 : 0, pts = base + sb + cb;
    run.score += pts; run.holes++; run.stars += n; run.log.push(n); run.done = true; run.nextAt = G.time + 1.6;
    return { pts, sb, cb };
  }
  function rushOver() {
    const run = RU.run;
    if (!run) return;
    run.over = true;
    const r = save.rush;
    run.best = run.score > (r.best | 0);
    r.best = Math.max(r.best | 0, run.score); r.bestHoles = Math.max(r.bestHoles | 0, run.holes);
    persist();
    RU.last = run; RU.run = null;
    toastQ.length = 0; showToast();
    AU.play(run.best && run.score > 0 ? 'constellation' : 'gameover'); buzz([30, 60, 30]);
    showScreen('rush');
    if (run.best && run.score > 0) { confettiBurst(); setTimeout(() => toast('New best rush: ' + fmtNum(run.score) + ' points!'), 400); }
  }
  function rushText(run) {
    const em = v => v === 'skip' ? '\u23E9' : v === 3 ? '\u2B50' : v === 2 ? '\uD83D\uDFE1' : '\u26F3';
    let s = run.log.map(em);
    if (s.length > 24) s = s.slice(0, 24).concat('\u2026');
    return 'Orbit Golf Comet Rush \u2604\uFE0F\n' + fmtNum(run.score) + ' pts \u00b7 ' + run.holes + (run.holes === 1 ? ' hole' : ' holes') +
      (run.bestCombo > 1 ? ' \u00b7 combo \u00d7' + run.bestCombo : '') + '\n' + s.join('') + '\nBest ' + fmtNum(save.rush.best | 0);
  }
  function buildRush() {
    const last = RU.last, run = RU.run;
    $('r-best').textContent = fmtNum(save.rush.best | 0);
    $('r-over').hidden = !last;
    if (last) {
      $('r-score').textContent = fmtNum(last.score) + ' points' + (last.best && last.score ? ' \u00b7 new best!' : '');
      $('r-detail').textContent = last.holes + (last.holes === 1 ? ' hole' : ' holes') + ', ' + last.stars + ' \u2605' + (last.bestCombo > 1 ? ', best combo \u00d7' + last.bestCombo : '') +
        (last.skips ? ', ' + last.skips + (last.skips === 1 ? ' skip' : ' skips') : '') + '.';
      $('r-log').textContent = rushText(last).split('\n')[2];
    }
    $('r-play').textContent = run ? 'New rush' : last ? 'Rush again' : 'Start a rush';
    $('r-resume').hidden = !run;
    if (run) $('r-resume').textContent = 'Continue: ' + fmtClock(run.left) + ' left \u00b7 ' + fmtNum(run.score) + ' pts';
    $('r-copy').hidden = !last; $('r-box').hidden = true; $('r-copymsg').hidden = true;
  }

  // ---------------------------------------------------------------- pass & play: 2-4 players share one phone
  const PP = { run: null, last: null };
  function ppNames() {
    const n = clamp(save.pp.n | 0, 2, 4), out = [];
    for (let i = 0; i < n; i++) out.push(String(save.pp.names[i] || '').trim().slice(0, 12) || 'Player ' + (i + 1));
    return out;
  }
  function ppReadInputs() {
    document.querySelectorAll('#pp-names .pname').forEach((el, i) => { save.pp.names[i] = el.value.slice(0, 12); });
  }
  function ppStart(ci) {
    if (G.screen === 'pp') ppReadInputs();
    persist();
    const names = PP.last && ci === 'again' ? PP.last.players.map(p => p.name) : ppNames();
    if (ci === 'again') ci = PP.last ? PP.last.ci : 'wild';
    const ids = ci === 'wild' ? wildIds() : TOURS[ci].ids.slice();
    PP.run = { ci, name: ci === 'wild' ? 'Wild nine' : TOURS[ci].name, ids, pars: ids.map(parOf), players: names.map(name => ({ name, cards: [] })),
      h: 0, order: names.map((_, i) => i), turn: 0, att: 0, over: false };
    PP.last = null;
    ppTurn();
  }
  const ppCur = () => PP.run.players[PP.run.order[PP.run.turn]];
  const ppMax = () => PP.run.pars[PP.run.h] + 3;   // shots allowed on a hole; run out and you score par + 4
  function ppTot(p, run) { let d = 0; p.cards.forEach((v, i) => { if (v != null) d += v - run.pars[i]; }); return d; }
  function ppTurn(resume) {
    const run = PP.run;
    if (!run) return;
    if (!resume) { run.att = 0; run.over = false; }
    loadCourse(LEVELS[run.ids[run.h] - 1], 'pp', run.ids[run.h] - 1);
    if (resume) { G.attempts = run.att | 0; updateHUD(); }
    const p = ppCur();
    $('pp-hole').textContent = 'Hole ' + (run.h + 1) + ' of ' + run.ids.length + ' \u00b7 par ' + run.pars[run.h];
    $('pp-to').textContent = (resume ? 'Back to ' : 'Pass to ') + p.name;
    $('pp-stand').textContent = run.h || run.turn ? run.players.map(q => q.name + ' ' + fmtPar(ppTot(q, run))).join('  \u00b7  ') : G.def.name + ': fewest shots wins';
    $('pp-go').textContent = p.name.length <= 11 ? p.name + ', tee off!' : 'Tee off!';
    $('pp-pass').hidden = false; G.paused = true; G.drag = null;
    AU.play('ui');
  }
  function ppGo() {
    $('pp-pass').hidden = true; G.paused = false;
    if (G.screen === 'play' && G.mode === 'pp' && G.phase !== 'aim') resetShot();
    G.introT = 0;
  }
  function ppOut() { const run = PP.run; ppCur().cards[run.h] = ppMax() + 1; run.over = true; }
  function ppAdvance() {
    const run = PP.run;
    if (!run) { showScreen('pp'); return; }
    run.turn++;
    if (run.turn >= run.players.length) {
      run.turn = 0; run.h++;
      run.order.push(run.order.shift());   // a different player tees off first on each hole
      if (run.h >= run.ids.length) { ppEnd(); return; }
    }
    ppTurn();
  }
  function ppNextLabel() {
    const run = PP.run;
    if (!run) return 'Results';
    if (run.turn + 1 < run.players.length) { const nm = run.players[run.order[run.turn + 1]].name; return nm.length <= 9 ? 'Pass to ' + nm : 'Next player'; }
    return run.h + 1 < run.ids.length ? 'Next hole' : 'Results';
  }
  function ppEnd() {
    const run = PP.run;
    run.par = run.pars.reduce((a, b) => a + b, 0);
    run.players.forEach(p => { p.total = p.cards.reduce((a, b) => a + (b | 0), 0); });
    const low = Math.min(...run.players.map(p => p.total));
    run.winners = run.players.filter(p => p.total === low).map(p => p.name);
    save.pp.rounds = (save.pp.rounds | 0) + 1; persist();
    PP.last = run; PP.run = null;
    toastQ.length = 0; showToast();
    AU.play('constellation'); buzz([20, 40, 20, 40, 60]);
    showScreen('pp');
    confettiBurst();
  }
  function ppCard(run) {
    let h = '<tr><th>Hole</th>', p = '<tr><th>Par</th>';
    run.ids.forEach((id, i) => { h += '<td>' + (i + 1) + '</td>'; p += '<td>' + run.pars[i] + '</td>'; });
    const rows = run.players.map(pl => {
      let y = '<tr' + (run.winners.indexOf(pl.name) >= 0 ? ' class="win"' : '') + '><th class="nm">' + esc(pl.name) + '</th>';
      run.ids.forEach((id, i) => {
        const v = pl.cards[i], par = run.pars[i], c = v == null ? '' : v === 1 ? 'a' : v < par ? 'u' : v > par ? 'o' : '';
        y += '<td class="' + c + '"><span>' + (v == null ? '\u2013' : v) + '</span></td>';
      });
      return y + '<td><b>' + pl.total + '</b></td></tr>';
    }).join('');
    return '<table class="sc">' + h + '<td>Tot</td></tr>' + p + '<td>' + run.par + '</td></tr>' + rows + '</table>';
  }
  function buildPP() {
    const last = PP.last, run = PP.run;
    $('pp-over').hidden = !last;
    if (last) {
      const w = last.winners;
      $('pp-cup').textContent = last.name + ' \u00b7 par ' + last.par;
      $('pp-win').textContent = '\uD83C\uDFC6 ' + (w.length === 1 ? w[0] + ' wins!' : 'A tie: ' + w.join(' & ') + '!');
      const top = last.players.find(p => p.name === w[0]);
      $('pp-detail').textContent = top.total + ' shots, ' + fmtPar(top.total - last.par);
      $('pp-card').innerHTML = ppCard(last);
    }
    $('pp-resume').hidden = !run;
    if (run) $('pp-resume').textContent = 'Continue: hole ' + (run.h + 1) + ', ' + ppCur().name;
    const n = clamp(save.pp.n | 0, 2, 4);
    document.querySelectorAll('#pp-n button').forEach(b => b.classList.toggle('on', +b.dataset.n === n));
    let names = '';
    for (let i = 0; i < n; i++) names += '<input class="pname" maxlength="12" autocomplete="off" enterkeyhint="done" aria-label="Player ' + (i + 1) + ' name" placeholder="Player ' + (i + 1) + '" value="' + esc(save.pp.names[i] || '') + '">';
    $('pp-names').innerHTML = names;
    const cup = (key, label, sub) => '<button class="btn cup" data-c="' + key + '"><span><b>' + label + '</b><small>' + sub + '</small></span><span class="cb">\u25B6</span></button>';
    $('pp-cups').innerHTML = TOURS.map((t, i) => cup('c' + i, t.name, t.sub + ' \u00b7 par ' + t.par)).join('') + cup('wild', 'Wild nine', 'Nine random holes, easy to hard');
  }

  // ---------------------------------------------------------------- bounties: three trick-shot badges per course
  // per course: [type, param, witness deg, witness power, witness release tick], found by a sweep of every course (each one holes)
  const BOUNTIES = /*BOUNTY-DATA*/{"1":[["nodust",0,259,0.3,0],["long",2.1,259.5,0.3,0],["hard",0,266,0.95,0]],"2":[["long",2.4,206,0.3,0],["hard",0,279.5,0.95,0],["dunk",0,350.8,0.26,0]],"3":[["long",2.3,193,0.3,0],["hard",0,252.5,0.95,0],["perfect",0,253.45,0.982,0]],"4":[["long",2.1,197.6,0.26,0],["dunk",0,347.7,0.27,0],["back",0,179.7,0.25,0]],"5":[["nodust",0,209,0.45,0],["quick",1,269.5,0.65,0],["skim2",0,270,0.585,0]],"6":[["hard",0,280.5,0.95,0],["long",2.3,354,0.3,0],["dunk",0,233.7,0.29,0]],"7":[["long",2.7,278.5,0.3,0],["back",0,244.3,0.43,0],["hard",0,349.2,0.92,0]],"8":[["dunk",0,53,0.26,0],["hard",0,284.5,0.95,0],["back",0,52.7,0.26,0]],"9":[["hard",0,249,0.95,0],["long",2.2,198,0.35,0],["perfect",0,249.5,0.95,0]],"10":[["back",0,1.6,0.26,0],["long",3.6,8,0.25,0],["dunk",0,359.9,0.27,0]],"11":[["nodust",0,307,0.3,0],["quick",1,291.7,0.75,0],["hard",0,290.5,0.95,0]],"12":[["long",2.6,200.5,0.3,60],["skim2",0,282.8,0.86,0],["dunk",0,205,0.3,240]],"13":[["nodust",0,216.5,0.3,0],["dunk",0,259.9,0.39,840],["skim2",0,265.2,0.3,0]],"14":[["long",2.4,345.5,0.3,1380],["perfect",0,330.5,0.4,1380],["hard",0,263.5,0.95,0]],"15":[["nodust",0,324.5,0.4,0],["dunk",0,204.2,0.3,1680],["back",0,194,0.27,1320]],"16":[["nodust",0,262.5,0.3,360],["long",2.3,262,0.3,360],["hard",0,268,0.95,360]],"17":[["quick",0.6,223.5,0.95,0],["nodust",0,221.5,0.98,0],["soft",0,207.2,0.44,0]],"18":[["quick",1.3,226.5,0.75,0],["nodust",0,225.1,0.78,0],["loop",0,309.5,0.25,0]],"19":[["nodust",0,319.5,0.25,0],["dunk",0,219.3,0.26,0],["quick",2.4,226,0.3,0]],"20":[["quick",0.9,326.5,0.8,0],["nodust",0,331.5,0.5,0],["soft",0,332.7,0.44,0]],"21":[["dunk",0,346.5,0.25,0],["nodust",0,340.4,0.26,0],["back",0,347.5,0.25,0]],"22":[["quick",0.9,270,0.75,960],["hard",0,271.5,0.95,960],["back",0,99.2,0.25,840]],"23":[["quick",1.2,255.5,0.75,0],["perfect",0,219.5,0.65,0],["hard",0,252.5,0.95,0]],"24":[["perfect",0,214.1,0.39,0],["quick",0.8,218.5,0.75,0],["hard",0,217.5,0.95,0]],"25":[["quick",0.6,268,0.7,420],["hard",0,252,0.95,840],["dunk",0,293.28,0.29,840]],"26":[["perfect",0,246.5,0.85,900],["long",2.2,334.5,0.36,900],["hard",0,249.5,0.95,900]],"27":[["quick",0.9,269.5,0.8,0],["hard",0,268.5,0.95,60],["back",0,72,0.25,0]],"28":[["quick",1.6,258.5,0.57,0],["dunk",0,256,0.67,0],["soft",0,250.7,0.44,0]],"29":[["perfect",0,285.2,0.27,0],["quick",1.9,287,0.3,0],["nodust",0,277.6,0.26,0]],"30":[["quick",0.9,268,0.75,1440],["hard",0,270,0.95,1440],["dunk",0,206.2,0.35,0]],"31":[["long",3.1,314.03,0.293,0],["hard",0,313.5,0.95,0],["dunk",0,313.93,0.283,0]],"32":[["dunk",0,284.5,0.88,0],["hard",0,283.9,0.94,0],["loop",0,283.25,0.945,0]],"33":[["pinball",0,291.8,0.28,0],["loop",0,280.3,0.69,0],["dunk",0,281.2,0.61,0]],"34":[["perfect",0,286,0.3,900],["long",2.2,264.5,0.3,1140],["hard",0,282,0.95,0]],"35":[["nodust",0,247,0.5,0],["dunk",0,229.5,0.25,1380],["loop",0,229.5,0.25,1380]],"36":[["boing",0,217.8,0.92,0],["back",0,166.5,0.3,720],["loop",0,182.2,0.34,1080]],"37":[["dunk",0,352,0.3,0],["back",0,0,0.3,0],["loop",0,339,0.4,0]],"38":[["perfect",0,293.5,0.35,0],["quick",0.9,289.5,0.43,0]],"39":[["soft",0,287.5,0.35,0],["quick",1.3,277,0.55,0],["nodust",0,286.2,0.42,0]],"40":[["perfect",0,216,0.4,0],["quick",1.3,219,0.45,0]],"41":[["perfect",0,323,0.55,0],["quick",1,319.8,0.62,0]],"42":[["quick",0.9,301.1,0.64,0],["nodust",0,315.4,0.46,0],["soft",0,316,0.45,0]],"43":[["perfect",0,231.7,0.44,0],["soft",0,229.1,0.41,0],["quick",1.2,234.5,0.5,0]],"44":[["nodust",0,138.5,0.25,0],["back",0,138.5,0.25,0],["dunk",0,130,0.25,0]],"45":[["quick",0.5,228.5,0.75,0],["hard",0,227,0.95,0],["back",0,64.5,0.25,0]],"46":[["perfect",0,209.5,0.3,0],["quick",1.2,215.5,0.35,0],["nodust",0,237,0.26,0]],"47":[["quick",1,264,0.75,0],["perfect",0,226.3,0.26,0],["hard",0,259.5,0.95,0]],"48":[["perfect",0,291.5,0.39,0],["quick",1.5,290.4,0.38,0]],"49":[["perfect",0,289,0.35,0],["quick",1.4,290,0.45,0],["dunk",0,288,0.32,0]],"50":[["perfect",0,222,0.8,0],["quick",0.7,222,0.8,0],["hard",0,222.5,0.95,0]],"51":[["perfect",0,240.5,0.65,0],["quick",0.6,242,0.75,0],["hard",0,242.5,0.95,0]],"52":[["quick",0.9,290,0.7,0],["skim2",0,293.4,0.34,0],["back",0,93.5,0.25,0]],"53":[["skim2",0,258.7,0.75,0],["back",0,130.4,0.26,0],["loop",0,28,0.35,0]],"54":[["long",2.1,212.8,0.31,0],["hard",0,250.5,0.95,0],["dunk",0,340.5,0.3,0]],"55":[["quick",0.9,239,0.55,0],["perfect",0,320.7,0.29,0],["back",0,156.2,0.25,0]],"56":[["nodust",0,335.5,0.3,0],["soft",0,335.5,0.3,0],["long",2.4,335,0.3,0]],"57":[["long",2.2,288,0.3,0],["hard",0,252,0.95,0],["dunk",0,288,0.3,0]],"58":[["nodust",0,304,0.4,0],["back",0,73,0.25,0],["skim2",0,169.5,0.25,0]],"59":[["quick",2.2,317.5,0.31,0],["dunk",0,319.4,0.31,0],["nodust",0,330.5,0.25,0]],"60":[["quick",1,237.5,0.85,0],["nodust",0,217,0.4,0],["hard",0,237.5,0.95,0]],"61":[["quick",1,241,0.8,0],["skim2",0,242.6,0.82,0],["back",0,4,0.35,0]],"62":[["quick",0.6,200.5,0.8,0],["hard",0,198.5,0.95,0],["nodust",0,179.8,0.26,0]],"63":[["perfect",0,342.5,0.65,0],["quick",0.7,341.25,0.723,0],["hard",0,338,0.95,0]],"64":[["quick",0.8,296.5,0.8,0],["hard",0,295,0.95,0],["back",0,24.5,0.25,0]],"65":[["perfect",0,328.5,0.6,0],["quick",0.5,325.5,0.75,0],["hard",0,322.5,0.95,0]],"66":[["perfect",0,211.55,0.485,0],["quick",1.6,211.65,0.485,0]],"67":[["perfect",0,189.1,0.27,0],["quick",0.6,199.5,0.75,0],["hard",0,199,0.95,0]],"68":[["quick",0.7,347.5,0.8,0],["hard",0,345.5,0.95,0],["dunk",0,347.5,0.35,0]],"69":[["long",2.7,188.5,0.3,0],["dunk",0,208,0.362,0],["loop",0,221.8,0.25,0]],"70":[["dunk",0,249.1,0.32,0],["long",2.2,247.7,0.28,0],["loop",0,260.7,0.55,0]],"71":[["boing",0,260.5,0.3,0],["dunk",0,201.2,0.31,0],["back",0,153.2,0.25,0]],"72":[["nodust",0,201,0.26,0],["long",3.1,201,0.26,0],["boing",0,267.3,0.86,0]],"73":[["dunk",0,307,0.4,0],["long",4.3,3,0.25,0],["loop",0,337.5,0.35,0]],"74":[["quick",0.9,321,0.85,0],["hard",0,320.5,0.95,0],["nodust",0,288.4,0.26,0]],"75":[["dunk",0,303.1,0.27,0],["nodust",0,241,0.26,0],["boing",0,243.2,0.46,0]],"76":[["boing",0,233,0.85,0],["quick",0.9,232,0.85,0],["nodust",0,260,0.45,0]],"77":[["perfect",0,256.4,0.29,360],["long",2.7,348.5,0.25,420],["back",0,20,0.25,0]],"78":[["long",2.3,16,0.25,0],["back",0,16,0.25,0],["skim2",0,251.7,0.89,0]],"79":[["long",2.3,211.4,0.26,0],["dunk",0,257.4,0.26,540],["skim2",0,277.4,0.327,420]],"80":[["skim2",0,265,0.9,0],["dunk",0,345,0.3,1800],["loop",0,265,0.25,1800]],"81":[["dunk",0,219.9,0.29,360],["long",4,222.3,0.3,360],["back",0,5.3,0.36,600]],"82":[["quick",1,237,0.8,1080],["dunk",0,328.2,0.25,1080],["skim2",0,251.8,0.94,1080]],"83":[["quick",1,251.3,0.85,360],["hard",0,254,0.95,360],["dunk",0,192.5,0.35,0]],"84":[["nodust",0,57,0.25,0],["back",0,57,0.25,0],["dunk",0,350.3,0.31,0]],"85":[["perfect",0,337,0.45,0],["quick",0.9,335.5,0.45,0],["back",0,90,0.25,0]],"86":[["perfect",0,346,0.35,0],["quick",0.6,340,0.7,0],["hard",0,338.5,0.95,0]],"87":[["perfect",0,231.4,0.33,0],["quick",1.1,243,0.45,0]],"88":[["perfect",0,262,0.35,0],["quick",1.3,263.7,0.43,0]],"89":[["perfect",0,317.3,0.37,0],["quick",2.2,317.5,0.37,0],["nodust",0,330.4,0.32,0]],"90":[["soft",0,318.43,0.433,0],["quick",1.4,315.5,0.45,0],["nodust",0,325.3,0.39,0]],"91":[["long",2.1,307.5,0.4,0],["hard",0,300,0.95,0],["nodust",0,309.4,0.26,0]],"92":[["perfect",0,262,0.6,0],["quick",1.4,262.1,0.61,0],["soft",0,257,0.45,0]],"93":[["quick",1,282.5,0.9,0],["soft",0,292,0.4,0],["nodust",0,291.9,0.38,0]],"94":[["perfect",0,296.4,0.36,0],["quick",1.8,296.4,0.36,0],["nodust",0,305.7,0.27,0]],"95":[["nodust",0,331.5,0.5,0],["dunk",0,231.5,0.25,0],["back",0,58,0.3,360]],"96":[["perfect",0,343.2,0.27,0],["quick",0.7,328,0.8,0],["hard",0,327,0.95,0]],"97":[["perfect",0,227.5,0.85,0],["quick",1,227.6,0.92,0],["hard",0,227.6,0.93,0]],"98":[["quick",1.4,287.4,0.585,0],["nodust",0,284.3,0.7,0],["soft",0,294,0.45,0]],"99":[["perfect",0,313.8,0.45,0],["soft",0,315.2,0.43,0],["quick",1.4,310.3,0.52,0]],"100":[["quick",4.4,246.5,0.3,360],["skim2",0,245.1,0.29,360],["nodust",0,237.3,0.27,180]],"101":[["quick",1.1,267.5,0.75,0],["perfect",0,225.5,0.65,0],["hard",0,266,0.95,0]],"102":[["quick",1.1,268.2,0.79,0],["nodust",0,260,0.4,0],["soft",0,260,0.4,0]],"103":[["quick",1.3,246,0.45,0],["nodust",0,235.5,0.3,0],["perfect",0,247,0.4,0]],"104":[["nodust",0,230.6,0.45,0],["dunk",0,235.5,0.5,0],["long",5.6,235.1,0.49,0]],"105":[["nodust",0,266,0.3,0],["perfect",0,272,0.3,0],["quick",2,265.5,0.4,0]],"106":[["dunk",0,252,0.4,0],["nodust",0,255,0.4,0],["long",6.4,258.6,0.39,0]],"107":[["nodust",0,232.5,0.3,0],["long",3.1,227.3,0.26,0],["dunk",0,229.3,0.28,0]],"108":[["perfect",0,269,0.7,0],["long",2.4,272,0.3,0],["hard",0,265,0.95,0]],"109":[["soft",0,294.5,0.35,0],["quick",1.7,291,0.55,0],["perfect",0,295,0.35,0]],"110":[["dunk",0,251.5,0.5,0],["long",4.5,241.9,0.56,0],["skim2",0,251.7,0.5,0]],"111":[["quick",0.9,271,0.8,480],["hard",0,253,0.95,0],["dunk",0,245.3,0.4,180]],"112":[["nodust",0,290.5,0.5,420],["quick",0.8,261,0.85,0],["dunk",0,257.6,0.25,540]],"113":[["long",2.1,293.63,0.263,360],["perfect",0,293.7,0.26,360],["dunk",0,293.4,0.28,0]],"114":[["dunk",0,203.4,0.29,1080],["loop",0,268.7,0.34,1080],["skim2",0,213.5,0.3,1080]],"115":[["dunk",0,302.1,0.39,0],["skim2",0,214.7,0.39,0],["loop",0,311.2,0.45,0]],"116":[["dunk",0,251.6,0.26,360],["nodust",0,263.5,0.5,360],["quick",1.6,263.5,0.5,360]],"117":[["dunk",0,321,0.25,1020],["skim2",0,262.7,0.36,1020],["loop",0,286.3,0.25,480]],"118":[["nodust",0,316.6,0.26,0],["dunk",0,223.5,0.35,720],["long",4.9,222.1,0.28,480]],"119":[["quick",1,254.5,0.7,0],["perfect",0,286.28,0.36,360],["hard",0,257,0.95,360]],"120":[["nodust",0,266,0.3,0],["dunk",0,245.9,0.26,360],["loop",0,252.5,0.25,300]],"121":[["nodust",0,137.7,0.36,0],["long",4.4,139.1,0.3,0],["dunk",0,151.45,0.392,0]],"122":[["dunk",0,190,0.35,0],["back",0,190,0.35,0],["nodust",0,190,0.35,0]],"123":[["quick",0.7,88,0.85,0],["hard",0,88.5,0.95,0],["nodust",0,101.2,0.26,0]],"124":[["back",0,3,0.35,0],["dunk",0,161.5,0.35,0],["loop",0,0.1,0.36,0]],"125":[["quick",0.8,314,0.5,0],["nodust",0,344,0.36,0],["back",0,347,0.35,0]],"126":[["perfect",0,332.5,0.65,0],["quick",0.4,330,0.8,0],["hard",0,327,0.95,0]],"127":[["quick",0.5,272,0.75,0],["nodust",0,253,0.3,0],["hard",0,271.5,0.95,0]],"128":[["perfect",0,339.9,0.41,0],["long",5.8,340,0.3,0],["loop",0,340.1,0.41,0]],"129":[["quick",0.7,315,0.8,0],["hard",0,315.5,0.95,0],["nodust",0,342.8,0.25,0]],"130":[["perfect",0,284.5,0.4,0],["quick",1.4,283.2,0.44,0]],"131":[["perfect",0,267,0.55,0],["long",2.7,257,0.3,0],["hard",0,269,0.95,0]],"132":[["perfect",0,317,0.3,0],["dunk",0,317.9,0.28,0],["quick",2.3,314.5,0.35,0]],"133":[["perfect",0,269.5,0.32,0],["long",2.4,269.65,0.315,0],["hard",0,266.5,0.95,0]],"134":[["perfect",0,267,0.65,0],["quick",2.2,267,0.7,0]],"135":[["perfect",0,272,0.7,0],["long",2.4,267,0.3,0],["hard",0,272,0.95,0]],"136":[["soft",0,298.7,0.44,0],["quick",1.2,295,0.6,0],["nodust",0,303.5,0.35,0]],"137":[["quick",1.4,297.5,0.45,0],["nodust",0,297.5,0.45,0],["dunk",0,304.4,0.25,0]],"138":[["perfect",0,279.5,0.52,0],["quick",1.6,279.55,0.515,0]],"139":[["quick",1.2,292.5,0.6,0],["soft",0,302.5,0.35,0],["nodust",0,302.5,0.35,0]],"140":[["perfect",0,270.5,0.4,0],["soft",0,270,0.4,0],["quick",1.9,268.3,0.46,0]],"141":[["long",2.3,201.6,0.34,0],["skim3",0,284.2,0.26,0],["back",0,98.1,0.25,0]],"142":[["long",2.3,307.2,0.26,0],["skim2",0,285.4,0.27,0],["dunk",0,216.1,0.26,0]],"143":[["quick",1,290,0.7,0],["skim3",0,295.6,0.37,0],["back",0,104.8,0.25,360]],"144":[["quick",1.1,290.5,0.65,120],["nodust",0,289.5,0.8,120],["hard",0,289,0.95,120]],"145":[["nodust",0,268.5,0.85,0],["long",2.3,299,0.26,360],["hard",0,269,0.95,0]],"146":[["quick",1,283.5,0.8,0],["hard",0,281.5,0.95,0],["skim3",0,256,0.86,60]],"147":[["loop",0,214,0.25,660],["long",7.7,214,0.25,660],["skim2",0,214.7,0.25,660]],"148":[["nodust",0,291.5,0.55,480],["soft",0,189,0.25,120],["dunk",0,189,0.25,120]],"149":[["nodust",0,236,0.45,660],["quick",1.1,292.6,0.75,660],["hard",0,289.1,0.92,0]],"150":[["quick",1,260.5,0.65,360],["perfect",0,333.2,0.3,360],["hard",0,263.5,0.94,360]],"151":[["quick",0.6,173,0.6,0],["soft",0,146.5,0.35,0],["nodust",0,146,0.35,0]],"152":[["perfect",0,267.5,0.6,0],["quick",0.6,268,0.85,0],["hard",0,269,0.95,0]],"153":[["perfect",0,327,0.35,0],["quick",1.8,326.5,0.35,0],["nodust",0,340,0.25,0]],"154":[["perfect",0,341,0.5,0],["quick",0.9,342,0.5,0],["soft",0,336,0.35,0]],"155":[["perfect",0,338,0.45,0],["quick",1.2,336.4,0.47,0],["nodust",0,354,0.35,0]],"156":[["perfect",0,192.5,0.5,0],["soft",0,200,0.35,0],["quick",0.8,190.9,0.57,0]],"157":[["quick",0.8,216.5,0.8,0],["back",0,355,0.4,0],["dunk",0,215.7,0.3,0]],"158":[["perfect",0,310.5,0.5,0],["soft",0,309.5,0.44,0],["quick",1.4,313.5,0.6,0]],"159":[["perfect",0,277,0.4,0],["quick",1.6,276.5,0.4,0]],"160":[["quick",0.9,165.9,0.53,0],["soft",0,152.7,0.44,0],["nodust",0,144,0.4,0]],"161":[["perfect",0,243.5,0.38,0],["quick",1.8,243.5,0.38,0]],"162":[["quick",1.8,239.5,0.4,0],["perfect",0,262.5,0.5,0]],"163":[["dunk",0,100.5,0.4,0],["long",2.8,98.4,0.41,0],["loop",0,96.2,0.4,0]],"164":[["perfect",0,345.2,0.26,1800],["quick",0.8,324,0.65,1800],["hard",0,318.3,0.95,1800]],"165":[["quick",0.9,212,0.65,0],["soft",0,162,0.35,0],["back",0,162,0.35,0]],"166":[["quick",1.2,340.5,0.7,0],["back",0,1,0.55,0],["dunk",0,4.5,0.55,0]],"167":[["perfect",0,90.5,0.5,0],["quick",1.8,90.5,0.5,0]],"168":[["perfect",0,38.33,0.528,0],["skim2",0,38.33,0.528,0],["quick",1.8,37.83,0.528,0]],"169":[["quick",2,187.1,0.45,0],["back",0,187.1,0.45,0],["soft",0,185,0.45,0]],"170":[["perfect",0,188,0.4,0],["quick",1.4,188,0.4,0],["back",0,186.3,0.39,0]],"171":[["quick",2.1,235.5,0.34,600],["perfect",0,235.5,0.35,600]],"172":[["quick",1.7,70.7,0.46,0],["soft",0,71,0.45,0],["dunk",0,65,0.51,0]],"173":[["perfect",0,292.5,0.4,0],["quick",1.8,292.5,0.4,0]],"174":[["perfect",0,89,0.51,0],["quick",1.8,88.8,0.51,0]],"175":[["quick",1.1,338.5,0.72,900],["back",0,1.5,0.55,660],["dunk",0,4,0.55,660]],"176":[["dunk",0,257.7,0.91,0],["pinball",0,252.3,0.95,0],["loop",0,249.8,0.26,0]],"177":[["perfect",0,91.5,0.4,0],["long",2.4,90.53,0.38,0],["hard",0,92.5,0.95,0]],"178":[["pinball",0,278,0.42,0],["long",4.8,276.8,0.382,0],["hard",0,281,0.95,0]],"179":[["pinball",0,332.5,0.8,0],["long",3.3,204.5,0.3,0],["dunk",0,225.7,0.31,0]],"180":[["perfect",0,285.5,0.45,0],["soft",0,286.5,0.44,0],["quick",1.5,277,0.55,0]],"181":[["quick",1.5,324,0.4,0],["back",0,0.4,0.32,0],["dunk",0,190.88,0.348,0]],"182":[["quick",0.9,249,0.6,0],["hard",0,255,0.95,0],["skim2",0,256.3,0.99,0]],"183":[["quick",0.8,272.5,0.8,0],["hard",0,270,0.95,0],["nodust",0,290,0.3,0]],"184":[["long",3.3,333.5,0.35,0],["back",0,179.8,0.39,0],["dunk",0,152,0.35,0]],"185":[["long",2,187.7,0.44,0],["dunk",0,175,0.4,0],["back",0,348.8,0.42,0]],"186":[["soft",0,200.5,0.35,0],["quick",1.1,235.8,0.66,0],["dunk",0,194.5,0.35,0]],"187":[["dunk",0,241.55,0.382,0],["quick",1.4,245,0.4,0],["nodust",0,228,0.3,0]],"188":[["long",2.6,194.8,0.26,0],["perfect",0,194.8,0.26,0]],"189":[["quick",0.8,269,0.7,0],["nodust",0,269.5,0.75,0],["hard",0,268.5,0.95,0]],"190":[["quick",1,276,0.6,0],["nodust",0,274.5,0.75,0],["hard",0,274,0.95,0]],"191":[["perfect",0,294.5,0.3,0],["quick",1.8,288.5,0.4,0],["nodust",0,303.9,0.26,0]],"192":[["perfect",0,269.5,0.3,540],["nodust",0,277.6,0.26,540],["quick",2.8,267.7,0.31,540]],"193":[["quick",2.2,248,0.35,0],["nodust",0,246.5,0.31,0],["perfect",0,238.2,0.26,0]],"194":[["boost",0,241.5,0.5,0],["quick",1,271.5,0.65,0],["hard",0,267.5,0.95,0]],"195":[["perfect",0,278,0.3,0],["quick",0.7,282,0.75,0],["hard",0,281.5,0.95,0]],"196":[["perfect",0,249.1,0.26,0],["quick",1,255,0.45,0]],"197":[["soft",0,271.3,0.42,0],["quick",2.1,265.5,0.5,0],["nodust",0,263.4,0.54,0]],"198":[["nodust",0,293,0.7,0],["quick",0.8,253.5,0.95,0],["soft",0,232.7,0.44,0]],"199":[["perfect",0,281.5,0.3,0],["quick",0.8,278.5,0.7,0],["hard",0,277.6,0.93,0]],"200":[["perfect",0,227,0.31,0],["nodust",0,195,0.25,0],["long",3.2,195,0.25,0]]}/*END*/;
  const BDEF = {
    skim2: { ic: '\u25CE', nm: 'Double skim', d: () => 'Skim two worlds, then hole it', sh: () => '2 skims', t: s => s.skim >= 2 },
    skim3: { ic: '\u25CE', nm: 'Triple skim', d: () => 'Skim three worlds, then hole it', sh: () => '3 skims', t: s => s.skim >= 3 },
    boing: { ic: '\u25CD', nm: 'Boing!', d: () => 'Bounce off jelly on the way in', sh: () => 'Bounce', t: s => s.bounces >= 1 },
    pinball: { ic: '\u25CD', nm: 'Pinball', d: () => 'Bounce off jelly three times', sh: () => '3 bounces', t: s => s.bounces >= 3 },
    warp: { ic: '\u25C9', nm: 'Warp drive', d: () => 'Go through a wormhole on the way', sh: () => 'Wormhole', t: s => s.warps >= 1 },
    hook: { ic: '\u21BB', nm: 'Hooked', d: () => 'Swing round a hook post', sh: () => 'Hook', t: s => s.hooks >= 1 },
    boost: { ic: '\u00BB', nm: 'Booster', d: () => 'Fly through a boost ring', sh: () => 'Boost', t: s => s.boosts >= 1 },
    flip: { ic: '\u21C5', nm: 'Flipper', d: () => 'Hit a gravity switch', sh: () => 'Switch', t: s => s.flips >= 1 },
    nodust: { ic: '\u2205', nm: 'Dust-free', d: () => 'Hole it without touching any stardust', sh: () => 'No dust', t: s => s.picks > 0 && s.npick === 0 },
    soft: { ic: '\u2022', nm: 'Feather', d: () => 'Hole it with a gentle pull (45% power or less)', sh: () => 'Soft pull', t: s => s.pow <= 0.45 },
    hard: { ic: '\u2191', nm: 'Full send', d: () => 'Hole it with a full pull (92% power or more)', sh: () => 'Full pull', t: s => s.pow >= 0.92 },
    loop: { ic: '\u27F3', nm: 'Loop-the-loop', d: () => 'Turn a full circle on the way in', sh: () => 'Loop', t: s => s.loop },
    dunk: { ic: '\u2193', nm: 'Slam dunk', d: () => 'Drop into the hole moving down the screen', sh: () => 'Drop in', t: s => s.dunk },
    back: { ic: '\u21A9', nm: 'Boomerang', d: () => 'Launch away from the hole and still sink it', sh: () => 'Boomerang', t: s => s.back },
    quick: { ic: '\u23F1', nm: 'Express', d: p => 'Hole it in under ' + p + ' s of flight', sh: p => 'Under ' + p + ' s', t: (s, p) => s.t <= p },
    long: { ic: '\u221E', nm: 'Scenic route', d: p => 'Fly for ' + p + ' s or more, then hole it', sh: p => p + ' s+', t: (s, p) => s.t >= p },
    perfect: { ic: '\u2605', nm: 'Perfect', d: () => 'All three stars in one shot', sh: () => '3 stars', t: s => s.three }
  };
  const BT = { list: null };
  function bountiesOf(id) {
    const raw = BOUNTIES[id];
    if (raw) return raw.filter(b => BDEF[b[0]]).map(b => ({ type: b[0], p: b[1], wit: b.slice(2) }));
    return SOL[id] ? [{ type: 'perfect', p: 0, wit: [SOL[id][0], SOL[id][1], SOL[id][2]] }] : [];
  }
  const popc = m => { let n = 0; for (; m; m &= m - 1) n++; return n; };
  function badgeCount() {
    let got = 0, all = 0;
    LEVELS.forEach(l => { const n = bountiesOf(l.id).length; all += n; got += popc((save.badges[l.id] | 0) & ((1 << n) - 1)); });
    return { got, all };
  }
  // what a finished shot did, measured the same way as the sweep that picked the bounties
  function statsOf(w, def, f, wind, ang, pow) {
    const g = w.goal, ga = Math.atan2(g.cy - def.tee[1], g.cx - def.tee[0]);
    const da = Math.abs(Math.atan2(Math.sin(ang - ga), Math.cos(ang - ga)));
    return { win: f.end === 'goal', skim: f.skim, bounces: f.bounces | 0, warps: f.warps | 0, hooks: f.hooks | 0, boosts: popc(f.boosted | 0), flips: f.flips | 0,
      npick: f.npick, picks: w.picks.length, t: f.n / 240, pow, back: da > Math.PI / 2, loop: Math.abs(wind) >= TAU, dunk: f.vy > 0,
      three: f.npick === w.picks.length && f.skim > 0 };
  }
  function windStep(f, st) {   // heading turned this tick (jelly bounces don't count)
    const a = Math.atan2(f.vy, f.vx);
    if (f.bounces === st.pb) { let d = a - st.pa; d = ((d + 3 * Math.PI) % TAU) - Math.PI; st.wind += d; }
    st.pb = f.bounces; st.pa = a;
  }
  function simStats(def, deg, pow, tick) {
    const w = P.build(def), ang = deg * P.DEG, v = P.launchVel(ang, pow), f = new P.Flight(w, tick, v[0], v[1]);
    const st = { wind: 0, pb: 0, pa: Math.atan2(f.vy, f.vx) };
    while (!f.end) { f.step(null); windStep(f, st); }
    return statsOf(w, def, f, st.wind, ang, pow);
  }
  function bountyVerify() {   // debug: every bounty's sample shot must still earn it
    const bad = [];
    let n = 0;
    LEVELS.forEach(l => bountiesOf(l.id).forEach(b => {
      n++;
      const s = simStats(l, b.wit[0], b.wit[1], b.wit[2]);
      if (!s.win || !BDEF[b.type].t(s, b.p)) bad.push(l.id + ':' + b.type);
    }));
    return { checked: n, bad };
  }
  function bountyOpen(id) { return id <= frontier() && bountiesOf(id).length > 0; }
  function bountyLeft(id) { const n = bountiesOf(id).length; return n - popc((save.badges[id] | 0) & ((1 << n) - 1)); }
  function bountyNextIdx(from) {
    for (let k = 1; k <= LEVELS.length; k++) {
      const i = (from + k + LEVELS.length) % LEVELS.length, id = i + 1;
      if (bountyOpen(id) && bountyLeft(id) > 0) return i;
    }
    return -1;
  }
  function bountyPlay(i) {
    BT.list = bountiesOf(i + 1);
    loadCourse(LEVELS[i], 'bounty', i);
    const left = bountyLeft(i + 1);
    if (!left) toast('All three badges won here. Play for fun!');
  }
  function bountyNext(from) {
    const i = bountyNextIdx(from);
    if (i < 0) { toast('Every bounty collected. Legend!'); showScreen('bounty'); return; }
    bountyPlay(i);
  }
  function bountyWin(st) {
    const id = G.def.id, list = BT.list || [], had = save.badges[id] | 0, fresh = [];
    list.forEach((b, k) => { if (!(had & (1 << k)) && BDEF[b.type].t(st, b.p)) fresh.push(k); });
    let m = had;
    fresh.forEach(k => { m |= 1 << k; });
    save.badges[id] = m;
    return { fresh, had };
  }
  function bbarHTML() {
    const id = G.def.id, m = save.badges[id] | 0;
    return (BT.list || []).map((b, k) => '<button class="chip' + (m & (1 << k) ? ' done' : '') + '" data-k="' + k + '">' + BDEF[b.type].ic + ' ' + esc(BDEF[b.type].sh(b.p)) + '</button>').join('');
  }
  function buildBounty() {
    const c = badgeCount(), fr = frontier();
    $('bt-total').textContent = c.got + ' / ' + c.all;
    const ni = bountyNextIdx(-1);
    $('bt-next').disabled = ni < 0;
    $('bt-next-sub').textContent = ni < 0 ? 'Every open bounty collected' : 'Course ' + (ni + 1) + ' \u00b7 ' + LEVELS[ni].name;
    $('bt-list').innerHTML = WORLDS.map((w, wi) => {
      const ls = galaxyLevels(wi);
      let got = 0, all = 0;
      const tiles = ls.map(l => {
        const list = bountiesOf(l.id), m = save.badges[l.id] | 0, op = bountyOpen(l.id);
        all += list.length;
        const pips = list.map((b, k) => '<i' + (m & (1 << k) ? ' class="on"' : '') + '></i>').join('');
        const g = popc(m & ((1 << list.length) - 1)); got += g;
        return '<button class="bt' + (list.length && g === list.length ? ' full' : '') + '" data-i="' + (l.id - 1) + '"' + (op ? '' : ' disabled') +
          ' aria-label="Course ' + l.id + ', ' + g + ' of ' + list.length + ' badges">' + (op ? l.id + '<span class="bp">' + pips + '</span>' : LOCK) + '</button>';
      }).join('');
      if (ls[0].id > fr) return '';
      return '<div class="bgal"><h3>' + w.name + '<span>\uD83C\uDFC5 ' + got + ' / ' + all + '</span></h3><div class="bgrid">' + tiles + '</div></div>';
    }).join('');
  }

  // confetti for winners, on its own layer above the menus
  const confetti = [], cfv = $('confetti'), cfx = cfv ? cfv.getContext('2d') : null;
  function confettiBurst() {
    if (reduceMotion || !cfx) return;
    const cols = ['#ffd84d', '#ff6fa8', '#7df9ff', '#8ff7a0', '#b388ff', '#ffb547'];
    for (let i = 0; i < 150; i++) {
      confetti.push({ x: Math.random() * W, y: -10 - Math.random() * H * 0.4, vx: (Math.random() - 0.5) * 90, vy: 60 + Math.random() * 160,
        r: Math.random() * TAU, vr: (Math.random() - 0.5) * 12, w: 5 + Math.random() * 4, h: 8 + Math.random() * 7, c: cols[i % cols.length] });
    }
  }
  function drawConfetti(dt) {
    if (!cfx || (!confetti.length && !cfv.dirty)) return;
    if (cfv.width !== cv.width || cfv.height !== cv.height) { cfv.width = cv.width; cfv.height = cv.height; }
    cfx.setTransform(1, 0, 0, 1, 0, 0);
    cfx.clearRect(0, 0, cfv.width, cfv.height);
    cfv.dirty = confetti.length > 0;
    for (let i = confetti.length - 1; i >= 0; i--) {
      const p = confetti[i];
      p.vy += 220 * dt; p.vx *= Math.exp(-dt); p.x += p.vx * dt; p.y += p.vy * dt; p.r += p.vr * dt;
      if (p.y > H + 20) { confetti[i] = confetti[confetti.length - 1]; confetti.pop(); continue; }
      cfx.setTransform(DPR, 0, 0, DPR, DPR * p.x, DPR * p.y);
      cfx.rotate(p.r); cfx.scale(Math.cos(p.r * 1.7), 1);
      cfx.fillStyle = p.c; cfx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
    }
  }

  function resetShot() {
    G.clock = 0; P.setTime(G.world, 0);
    G.phase = 'aim'; G.flight = null; G.drag = null; G.sink = null; G.pending = null; G.demoShot = false;
    G.trail.length = 0; G.preview.length = 0; pops.length = 0; G.sightPts.length = 0; G.dustLine = null;
    G.cometX = G.def.tee[0]; G.cometY = G.def.tee[1];
    if (G.mode === 'lab') { G.sightOn = !LAB.build; G.sightEnd = 1e12; }
    $('banner').hidden = true; $('win').hidden = true;
    updateHUD(); updateHint();
  }
  function abortShot() {
    if (G.phase === 'fly' && G.demoShot) { G.ghost = G.ghostNew; demoDone(true); return; }
    const scored = G.mode === 'tour' || G.mode === 'pp' || G.mode === 'rush';
    if (scored && (G.phase === 'win' || G.phase === 'sink')) return;   // a holed shot is on the card: no replaying it
    if (G.mode === 'tour' && TR.run && TR.run.over) { tourNext(); return; }
    if (G.mode === 'pp' && PP.run && PP.run.over) { ppAdvance(); return; }
    if (G.mode === 'rush' && (!RU.run || RU.run.done || RU.run.over)) return;
    if (G.phase === 'fly' && G.mode === 'tour' && TR.run && G.attempts >= tourMax(TR.run.h)) {   // bailing out of the last shot ends the hole
      G.ghost = G.ghostNew; tourOut(); G.phase = 'fail'; G.endT = G.time; G.flight = null; showBanner('Out of shots'); return;
    }
    if (G.phase === 'fly' && G.mode === 'pp' && PP.run && G.attempts >= ppMax()) {
      G.ghost = G.ghostNew; ppOut(); G.phase = 'fail'; G.endT = G.time; G.flight = null; showBanner('Out of shots'); return;
    }
    if (G.phase === 'fly') {
      G.ghost = G.ghostNew; recordDaily('abort');
      if (G.mode === 'voyage') {   // bailing out mid-flight still costs the shot
        vyMiss();
        if (VY.run && VY.run.over) { G.phase = 'fail'; G.endT = G.time; showBanner('Out of lives'); return; }
      }
      if (G.mode === 'rush') {   // and costs time in a rush
        rushMiss();
        if (RU.run && RU.run.left <= 0) { G.phase = 'fail'; G.endT = G.time; G.flight = null; showBanner('Time!'); return; }
      }
    }
    if (G.mode === 'voyage' && VY.run && VY.run.over) return;
    resetShot();
  }

  function launch(ang, power, demo) {
    const v = P.launchVel(ang, power);
    G.flight = new P.Flight(G.world, G.clock, v[0], v[1]);
    G.phase = 'fly'; G.demoShot = !!demo; if (!demo) G.attempts++; G.minGoal = 1e9;
    if (G.mode === 'tour' && TR.run) TR.run.att = G.attempts;
    if (G.mode === 'pp' && PP.run) PP.run.att = G.attempts;
    if (G.mode === 'rush' && RU.run) RU.run.att = G.attempts;
    G.shotAng = ang; G.shotPow = power; G.wst = { wind: 0, pb: 0, pa: Math.atan2(v[1], v[0]) };
    G.trail.length = 0; G.ghostNew = []; G.pickOrder = []; G.dustLine = null;
    if (G.sightOn) { G.sightOn = false; G.sightPts.length = 0; }   // Star Sight lasts for one shot
    AU.play('launch', power); buzz(12);
    G.shake = Math.max(G.shake, 1.5 + power * 3);
    const t = G.def.tee, c = trailRGB(trailById(save.trail), 0.4, G.time);
    for (let i = 0; i < 16; i++) {
      const a = ang + Math.PI + (Math.random() - 0.5) * 1.6, s = 40 + Math.random() * 120;
      spawn(t[0], t[1], Math.cos(a) * s, Math.sin(a) * s, 0.35 + Math.random() * 0.3, 1.5 + Math.random() * 2, c.join(','), 4);
    }
    rings.push({ x: t[0], y: t[1], t: 0, max: 0.35, r0: 8, r1: 34, rgb: c.join(','), w: 2 });
    if (G.mode === 'level' && G.idx === 0 && !save.tut) { save.tut = true; persist(); }
    updateHUD(); updateHint();
  }

  const FAIL = {
    crash: ['Crashed!', 'Kaboom!', 'Splat!', 'Ouch!'], burn: ['Burned up!', 'Toasted!', 'Too hot!'],
    lost: ['Lost in space'], orbit: ['Stuck in orbit'], close: ['So close!', 'Just missed!', 'Almost!'],
    zap: ['Zapped!', 'Need the key!', 'Locked out!']
  };
  function endShot(f) {
    G.ghost = G.ghostNew;
    G.lastEnd = f.end;
    if (f.end === 'goal') {
      const g = G.world.goal;
      G.phase = 'sink';
      G.sink = { t: 0, a0: Math.atan2(f.y - g.cy, f.x - g.cx), r0: Math.hypot(f.x - g.cx, f.y - g.cy), done: false };
      AU.play('goal'); buzz([15, 40, 30]);
      G.shake = Math.max(G.shake, 3); G.goalFlash = G.time;
      rings.push({ x: g.cx, y: g.cy, t: 0, max: 0.6, r0: 60, r1: 8, rgb: '255,190,120', w: 3 });
      recordDaily('goal');
      return;
    }
    G.phase = 'fail'; G.endT = G.time;
    if (G.demoShot) { demoDone(); return; }
    const close = G.minGoal < G.world.goal.r + 30;
    const list = f.end === 'zap' ? FAIL.zap : close ? FAIL.close : FAIL[f.end] || FAIL.lost;
    if (f.end === 'crash' || f.end === 'burn' || f.end === 'zap') {
      const hit = f.hit, body = hit && hit.k ? palOf(hit)[1] : '#bff6ff';
      const brgb = f.end === 'burn' ? '255,150,40' : f.end === 'zap' ? KEYCOL[hit.id % 3] : hexRGB(body);
      const crgb = trailRGB(trailById(save.trail), 0.2, G.time).join(',');
      burst(f.x, f.y, 34, 240, crgb, 0.8, 2.6);
      burst(f.x, f.y, 26, 170, brgb, 1.1, 3.4);
      if (f.end === 'burn') burst(f.x, f.y, 20, 90, '255,230,120', 1.4, 2);
      rings.push({ x: f.x, y: f.y, t: 0, max: 0.45, r0: 6, r1: 54, rgb: brgb, w: 3 });
      AU.play(f.end); buzz([30, 30, 70]);
      G.shake = 11; G.flash = 0.32; G.flashRGB = f.end === 'burn' ? '255,170,80' : f.end === 'zap' ? brgb : '255,255,255';
    } else {
      AU.play('lost'); buzz(20);
    }
    if (G.mode === 'voyage') vyMiss();
    if (G.mode === 'rush') rushMiss();
    if (G.mode === 'tour' && TR.run && G.attempts >= tourMax(TR.run.h)) tourOut();
    if (G.mode === 'pp' && PP.run && G.attempts >= ppMax()) ppOut();
    showBanner((G.mode === 'tour' && TR.run && TR.run.over) || (G.mode === 'pp' && PP.run && PP.run.over) ? 'Out of shots'
      : G.mode === 'rush' && RU.run && RU.run.left <= 0 ? 'Time!' : list[(G.attempts - 1) % list.length]);
    recordDaily(f.end);
    updateHUD();
  }

  function win() {
    if (G.demoShot) { demoDone(); return; }
    if (G.mode === 'lab') {
      const g = G.world.goal;
      burst(g.cx, g.cy, 46, 220, '255,200,130', 1.1, 2.6);
      rings.push({ x: g.cx, y: g.cy, t: 0, max: 0.7, r0: 10, r1: 110, rgb: '255,200,140', w: 4 });
      AU.play('star', 2);
      G.phase = 'fail'; G.endT = G.time;
      showBanner('In the hole!');
      return;
    }
    G.phase = 'win';
    const f = G.flight, npk = G.world.picks.length;
    const got = [true, f.npick === npk, f.skim > 0];
    const n = got.filter(Boolean).length;
    const g = G.world.goal;
    burst(g.cx, g.cy, 46, 220, '255,200,130', 1.1, 2.6);
    burst(g.cx, g.cy, 24, 120, trailRGB(trailById(save.trail), 0.2, G.time).join(','), 1.2, 2.2);
    rings.push({ x: g.cx, y: g.cy, t: 0, max: 0.7, r0: 10, r1: 110, rgb: '255,200,140', w: 4 });
    const before = totalStars(), unlocked = [];
    let best = n;
    const notes = [];
    let lit = null;
    if (G.mode === 'level') {
      const id = G.def.id, prev = save.stars[id] | 0;
      if (n > prev) save.stars[id] = n;
      best = Math.max(prev, n);
      if (id === 10 && !save.ghostGift) { save.ghostGift = true; if (save.ghost < GHOST_MAX) { save.ghost++; notes.push('+1 Ghost demo: it can show you a shot'); } }
      const after = totalStars();
      TRAILS.forEach(t => { if (!t.daily && t.con == null && t.need > before && t.need <= after) unlocked.push(t.name); });
      if (n === 3 && prev < 3 && !G.sightUsed && !G.ghostUsed && save.sight < SIGHT_MAX) { save.sight++; notes.push('+1 Star Sight'); }   // no refund for a sighted course
      const wi = G.def.world;
      if (conDone(wi) && save.cons.indexOf(wi) < 0) {
        save.cons.push(wi); lit = wi;
        if (save.ghost < GHOST_MAX) { save.ghost++; notes.push('+1 Ghost demo'); }
        const t = TRAILS.find(t => t.con === wi);
        if (t) unlocked.push(t.name);
      }
    } else if (G.mode === 'voyage') {
      const run = VY.run;
      if (run) {
        run.score++; run.stars += n;
        if (run.score === 10 && save.ghost < GHOST_MAX) { save.ghost++; notes.push('+1 Ghost demo'); }
        if (n === 3) { run.perfect++; if (run.lives < 3) { run.lives++; notes.push('+1 life'); setTimeout(() => AU.play('life'), 900); } }
        if (run.prevBest > 0 && run.score === run.prevBest + 1) notes.push('New best voyage!');
      }
    } else if (G.mode === 'tour') {
      if (TR.run) TR.run.cards[TR.run.h] = G.attempts;
    } else if (G.mode === 'rush') {
      if (!RU.run) return;
      const r = rushWin(n);
      $('banner-t').textContent = '+' + r.pts;
      $('banner-s').textContent = [G.attempts === 1 ? 'First try!' : 'Holed', r.sb ? '\u2605'.repeat(n) + ' +' + r.sb : '', r.cb ? 'combo \u00d7' + RU.run.combo + ' +' + r.cb : ''].filter(Boolean).join(' \u00b7 ');
      const b = $('banner');
      b.hidden = false; b.classList.remove('show'); void b.offsetWidth; b.classList.add('show');
      $('hint').hidden = true;
      pop('+' + r.pts, g.cx, g.cy - 30, '#ffd84d');
      AU.play('star', Math.min(2, n - 1 + (r.cb ? 1 : 0))); buzz([10, 30, 10]);
      updateHUD();
      return;
    } else if (G.mode === 'pp') {
      if (PP.run) ppCur().cards[PP.run.h] = G.attempts;
    } else if (G.mode === 'bounty') {
      const res = bountyWin(statsOf(G.world, G.def, f, G.wst ? G.wst.wind : 0, G.shotAng, G.shotPow));
      persist();
      showWin(got, n, npk, f.npick, res);
      if (res.fresh.length) setTimeout(() => { AU.play('unlock'); res.fresh.forEach(k => toast('Badge: ' + BDEF[BT.list[k].type].nm + '!')); }, 900);
      return;
    } else {
      const d = save.daily;
      d.stars = Math.max(d.stars | 0, n); best = d.stars;
      if (d.cleared && (save.dailyWins | 0) === 1 && !d.toldSunrise) { d.toldSunrise = true; unlocked.push('Sunrise'); }
      if (d.cleared && !d.sightGiven) { d.sightGiven = true; if (save.sight < SIGHT_MAX) { save.sight++; notes.push('+1 Star Sight'); } }
    }
    persist();
    showWin(got, best, npk, f.npick);
    setTimeout(() => {
      if (lit != null) { AU.play('constellation'); buzz([20, 40, 20, 40, 60]); toast(CONST[lit].name + ' is lit up!'); }
      else if (unlocked.length) AU.play('unlock');
      if (unlocked.length) toast('New trail unlocked: ' + unlocked.join(', '));
      notes.forEach(t => toast(t));
    }, 1100);
  }

  // ---------------------------------------------------------------- Ghost demo: plays the winning shot, then guides yours
  function demoSol() { return G.mode === 'level' && G.def ? SOL[G.def.id] || null : null; }
  function useGhost() {
    const sol = demoSol();
    if (!sol || G.demo || !(G.phase === 'aim' || G.phase === 'fail')) return;
    if (save.ghost <= 0) { toast('No Ghost demos left. Light up a constellation to earn one'); return; }
    save.ghost--; save.ghostTip = true; persist();
    G.ghostUsed = true;
    G.demo = { sol, phase: 'watch', t: G.time, at: Math.max(sol[2], 300), path: [] };
    if (G.sightOn) { G.sightOn = false; G.sightPts.length = 0; }
    resetShot();
    AU.play('ghost'); buzz([10, 30, 10]);
  }
  function demoDone(quiet) {
    const dm = G.demo;
    if (!dm) return;
    dm.phase = 'guide'; G.demoShot = false;
    if (quiet) { resetShot(); return; }
    G.phase = 'fail'; G.endT = G.time;
    $('banner-t').textContent = 'Your turn!';
    $('banner-s').textContent = 'Put your comet on the Ghost · tap to start';
    const b = $('banner');
    b.hidden = false; b.classList.remove('show'); void b.offsetWidth; b.classList.add('show');
    $('hint').hidden = true;
    updateHUD();
  }

  function recordDaily(outcome) {
    if (G.mode !== 'daily' || !save.daily) return;
    const d = save.daily;
    if (!d.cleared) {
      d.shots.push(outcome);
      if (outcome === 'goal') { d.cleared = true; save.dailyWins = (save.dailyWins | 0) + 1; }
      persist();
    }
  }

  // ---------------------------------------------------------------- effects
  function spawn(x, y, vx, vy, life, size, rgb, drag) {
    if (parts.length > 500) parts.shift();
    parts.push({ x, y, vx, vy, life, max: life, size, col: `rgb(${rgb})`, drag: drag || 0 });
  }
  function burst(x, y, n, speed, rgb, life, size) {
    if (reduceMotion) n = Math.ceil(n / 3);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU, s = speed * (0.25 + Math.random() * 0.75);
      spawn(x, y, Math.cos(a) * s, Math.sin(a) * s, life * (0.5 + Math.random() * 0.5), size * (0.5 + Math.random()), rgb, 2.4);
    }
  }
  function pop(text, x, y, color) { pops.push({ text, x, y, t: 0, color }); }

  function handleEvent(ev) {
    const f = G.flight;
    if (ev.e === 'skim') {
      pop(ev.b.k === 'sun' ? 'Hot skim!' : 'Skim!', ev.x, ev.y - 16, ev.b.k === 'sun' ? '#ffb547' : '#7df9ff');
      AU.play('skim'); buzz(8);
      rings.push({ x: ev.x, y: ev.y, t: 0, max: 0.4, r0: 4, r1: 26, rgb: '125,249,255', w: 2 });
      burst(ev.x, ev.y, 10, 90, '200,255,255', 0.5, 1.6);
    } else if (ev.e === 'pick') {
      pop('Stardust ' + f.npick + '/' + G.world.picks.length, ev.p.x, ev.p.y - 18, '#ffd84d');
      AU.play('pick', f.npick - 1); buzz(10);
      burst(ev.p.x, ev.p.y, 18, 130, '255,216,77', 0.7, 2.2);
      rings.push({ x: ev.p.x, y: ev.p.y, t: 0, max: 0.4, r0: 4, r1: 30, rgb: '255,216,77', w: 2 });
      G.pickOrder.push(ev.p);
      if (G.pickOrder.length >= 2 && f.npick === G.world.picks.length) {   // every stardust caught: they join into a little constellation
        G.dustLine = { pts: G.pickOrder.slice(), t: G.time };
        setTimeout(() => AU.play('unlock'), 120);
        pop('Constellation!', ev.p.x, ev.p.y - 40, '#ffe9a8');
      }
      updateHUD();
    } else if (ev.e === 'worm') {
      G.trail.push(NaN, NaN);
      G.ghostNew.push(NaN, NaN);
      const col = WCOL[ev.from.pair % 2];
      burst(ev.from.x, ev.from.y, 14, 100, col[0], 0.6, 2);
      burst(ev.to.x, ev.to.y, 18, 140, col[1], 0.7, 2.2);
      rings.push({ x: ev.to.x, y: ev.to.y, t: 0, max: 0.4, r0: 6, r1: 34, rgb: col[1], w: 2 });
      AU.play('worm'); buzz(12);
    } else if (ev.e === 'bounce') {
      const b = ev.b;
      b.hitT = G.time; b.hx = ev.hx; b.hy = ev.hy;
      AU.play('bounce', ev.v); buzz(10);
      burst(ev.x, ev.y, 12, 110, '255,140,220', 0.5, 2);
      rings.push({ x: ev.hx, y: ev.hy, t: 0, max: 0.3, r0: 4, r1: 24, rgb: '255,150,230', w: 2 });
      if (f.bounces <= 3) pop(['Boing!', 'Boing!!', 'Boinng!!!'][f.bounces - 1], ev.x, ev.y - 16, '#ff9be6');
      G.shake = Math.max(G.shake, 2);
    } else if (ev.e === 'key') {
      const c = KEYCOL[ev.k.id % 3];
      pop('Unlocked!', ev.k.x, ev.k.y - 20, `rgb(${c})`);
      AU.play('key'); buzz([10, 30, 10]);
      burst(ev.k.x, ev.k.y, 22, 150, c, 0.7, 2.4);
      rings.push({ x: ev.k.x, y: ev.k.y, t: 0, max: 0.45, r0: 6, r1: 36, rgb: c, w: 2.5 });
      for (const g of G.world.gates) if (g.id === ev.k.id) {
        g.offT = G.time;
        for (let u = 0; u <= 1; u += 0.12) burst(g.x0 + (g.x1 - g.x0) * u, g.y0 + (g.y1 - g.y0) * u, 3, 60, c, 0.5, 1.8);
      }
      setTimeout(() => AU.play('gateoff'), 140);
    } else if (ev.e === 'boost') {
      const b = ev.b;
      b.hitT = G.time;
      pop('Boost!', b.x, b.y - 24, '#9dffd8');
      AU.play('boost'); buzz(14);
      G.shake = Math.max(G.shake, 4);
      rings.push({ x: b.x, y: b.y, t: 0, max: 0.4, r0: 10, r1: 44, rgb: '120,255,200', w: 3 });
      for (let i = 0; i < 18; i++) {
        const a = b.a + (Math.random() - 0.5) * 0.7, sp = 80 + Math.random() * 200;
        spawn(b.x, b.y, Math.cos(a) * sp, Math.sin(a) * sp, 0.4 + Math.random() * 0.3, 1.5 + Math.random() * 2, '160,255,215', 3);
      }
    } else if (ev.e === 'neb') {
      ev.nb.hitT = G.time;
      AU.play('neb');
    } else if (ev.e === 'field') {
      ev.f.hitT = G.time;
      AU.play('field'); buzz(6);
    } else if (ev.e === 'wind') {
      ev.s.hitT = G.time;
      AU.play('neb');
      for (let i = 0; i < 10; i++) {
        const a = ev.s.a + (Math.random() - 0.5) * 0.5, sp = 70 + Math.random() * 130;
        spawn(ev.x, ev.y, Math.cos(a) * sp, Math.sin(a) * sp, 0.4 + Math.random() * 0.3, 1.2 + Math.random() * 1.2, WINDC, 1.5);
      }
    } else if (ev.e === 'switch') {
      const s = ev.s, c = SWCOL[s.id % SWCOL.length], L = G.world.flipb.filter(b => b.flip.id === s.id);
      s.hitT = G.time;
      let txt = 'Flipped!';
      const say = b => b.flip.a === 0 ? 'Gravity off!' : b.flip.b === 0 ? 'Gravity on!' : b.flip.a < 0 ? 'Push!' : 'Pull!';
      if (L.length && L.every(b => say(b) === say(L[0]))) txt = say(L[0]);
      pop(txt, s.x, s.y - 22, `rgb(${c})`);
      AU.play('flip'); buzz([8, 24, 8]);
      burst(s.x, s.y, 20, 140, c, 0.6, 2.2);
      rings.push({ x: s.x, y: s.y, t: 0, max: 0.4, r0: 6, r1: 34, rgb: c, w: 2.5 });
      for (const b of L) {
        b.flipT = G.time;
        rings.push({ x: b.cx, y: b.cy, t: 0, max: 0.55, r0: b.cr + 4, r1: b.cr + 48, rgb: c, w: 3 });
      }
      G.shake = Math.max(G.shake, 3);
    } else if (ev.e === 'hook') {
      const o = ev.o;
      o.hitT = G.time;
      pop('Hooked!', o.x, o.y - o.r - 14, `rgb(${HOOKC})`);
      AU.play('hook'); buzz(12);
      rings.push({ x: o.x, y: o.y, t: 0, max: 0.35, r0: o.r * 0.4, r1: o.r + 12, rgb: HOOKC, w: 2.5 });
      burst(ev.x, ev.y, 10, 90, HOOKC, 0.45, 1.8);
    } else if (ev.e === 'unhook') {
      const sp = Math.hypot(f.vx, f.vy) || 1, ux = f.vx / sp, uy = f.vy / sp;
      for (let i = 0; i < 12; i++) {
        const k = 60 + Math.random() * 120;
        spawn(ev.x, ev.y, ux * k + (Math.random() - 0.5) * 50, uy * k + (Math.random() - 0.5) * 50, 0.35 + Math.random() * 0.3, 1.3 + Math.random() * 1.4, HOOKC, 3);
      }
      AU.play('tick', 1);
    } else if (MECH.events[ev.e]) MECH.events[ev.e](ev, f, MH);
  }
  // helpers handed to mech.js
  const MH = { pop: (...a) => pop(...a), burst: (...a) => burst(...a), spawn: (...a) => spawn(...a), ring: o => rings.push(Object.assign({ t: 0 }, o)),
    play: (n, x) => AU.play(n, x), buzz: p => buzz(p), shake: v => { G.shake = Math.max(G.shake, v); }, now: () => G.time, TAU, lerp, clamp };

  // ---------------------------------------------------------------- input
  function maxPull() { return clamp(0.36 * Math.min(W, H), 110, 190); }

  function onDown(e) {
    AU.init();
    if (G.screen !== 'play' || G.drag) return;
    if (G.mode === 'lab' && LAB.build) { if (!LAB.drag) labDown(e); return; }
    if (G.pending || (G.demo && G.demo.phase === 'watch' && G.phase === 'aim')) return;   // the Ghost is about to shoot
    if (G.mode === 'rush' && RU.run && RU.run.done) { if (G.phase === 'win' && RU.run.nextAt - G.time < 1.2) RU.run.nextAt = G.time; return; }   // tap to hurry on to the next hole
    if (e.button != null && e.button > 0) return;
    if (G.phase === 'fly' && G.flight && G.flight.n > 50) abortShot();          // tap mid-flight: instant retry
    else if (G.phase === 'fail' && G.mode === 'tour' && TR.run && TR.run.over) { if (G.time - G.endT > 0.6) tourNext(); return; }   // out of shots: on to the next hole
    else if (G.phase === 'fail' && G.mode === 'pp' && PP.run && PP.run.over) { if (G.time - G.endT > 0.6) ppAdvance(); return; }
    else if (G.phase === 'fail' && G.time - G.endT > 0.2 && !(G.mode === 'voyage' && (!VY.run || VY.run.over)) && !(G.mode === 'rush' && (!RU.run || RU.run.left <= 0))) resetShot();   // tap after a miss: retry
    if (G.phase !== 'aim') return;
    e.preventDefault();
    G.drag = { id: e.pointerId, sx: e.clientX, sy: e.clientY, x: e.clientX, y: e.clientY, power: 0, ang: -Math.PI / 2, tick: 0 };
    try { cv.setPointerCapture(e.pointerId); } catch (err) { /* fine */ }
  }
  function onMove(e) {
    if (LAB.drag) { labMove(e); return; }
    const d = G.drag;
    if (!d || e.pointerId !== d.id) return;
    d.x = e.clientX; d.y = e.clientY;
    const dx = d.x - d.sx, dy = d.y - d.sy, len = Math.hypot(dx, dy);
    d.power = Math.min(1, len / maxPull());
    if (len > 2) d.ang = Math.atan2(-dy, -dx);
    const dm = G.demo;
    if (dm && dm.phase === 'guide' && d.power >= K.MIN_POWER) {   // close to the Ghost: snap onto it
      const ta = dm.sol[0] * P.DEG, da = Math.abs(Math.atan2(Math.sin(d.ang - ta), Math.cos(d.ang - ta))), dp = Math.abs(d.power - dm.sol[1]);
      const snap = da < 5 * P.DEG && dp < 0.08;
      if (snap) { d.ang = ta; d.power = dm.sol[1]; }
      if (snap && !d.snap) { AU.play('tick', 1); buzz(8); }
      d.snap = snap;
    }
    const step = Math.floor(d.power * 10);
    if (step !== d.tick) { d.tick = step; if (d.power >= K.MIN_POWER) AU.play('tick', d.power); }
  }
  function onUp(e) {
    if (LAB.drag) { labUp(e); return; }
    const d = G.drag;
    if (!d || e.pointerId !== d.id) return;
    onMove(e);
    G.drag = null;
    if (G.phase === 'aim' && d.power >= K.MIN_POWER) {
      const dm = G.demo;
      if (dm && dm.phase === 'guide' && d.snap && G.world.isMoving && G.clock < dm.sol[2]) { G.pending = { ang: d.ang, p: d.power, at: dm.sol[2] }; AU.play('tick', 0.5); }
      else launch(d.ang, d.power);
    }
  }
  function onCancel(e) { if (G.drag && e.pointerId === G.drag.id) G.drag = null; }

  cv.addEventListener('pointerdown', onDown);
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onCancel);
  cv.addEventListener('contextmenu', e => e.preventDefault());
  window.addEventListener('keydown', e => {
    if (G.screen !== 'play') return;
    if (e.key === 'r' || e.key === 'R') abortShot();
    else if (e.key === 'Escape') { if (!$('pause').hidden) closePause(); else openPause(); }
  });

  // ---------------------------------------------------------------- update
  function fixedStep() {
    if (G.phase === 'fly') {
      const f = G.flight;
      EV.length = 0;
      f.step(EV);
      if (G.wst) windStep(f, G.wst);
      G.clock = f.tick;
      G.cometX = f.x; G.cometY = f.y;
      const gd = Math.hypot(f.x - G.world.goal.cx, f.y - G.world.goal.cy);
      if (gd < G.minGoal) G.minGoal = gd;
      if (f.n % 2 === 0) { G.trail.push(f.x, f.y); if (G.trail.length > TRAIL_PTS * 2) G.trail.splice(0, 2); }
      if (f.n % 4 === 0) G.ghostNew.push(f.x, f.y);
      if (G.demoShot && f.n % 3 === 0) G.demo.path.push(f.x, f.y);
      for (let i = 0; i < EV.length; i++) handleEvent(EV[i]);
      if (f.end) endShot(f);
    } else {
      if (G.phase === 'aim') {   // the Ghost lets go at its moment; a guided shot waits for it
        const dm = G.demo;
        if (dm && dm.phase === 'watch' && G.clock >= dm.at) { launch(dm.sol[0] * P.DEG, dm.sol[1], true); return; }
        if (G.pending && G.clock >= G.pending.at) { const pd = G.pending; G.pending = null; launch(pd.ang, pd.p); return; }
      }
      G.clock++;
      P.setTime(G.world, G.clock * K.DT);
    }
  }

  let acc = 0;
  function updatePlay(dt) {
    G.introT += dt;
    if (G.mode === 'rush') rushTick(dt);
    acc += dt;
    let n = 0;
    while (acc >= K.DT && n < 40) { acc -= K.DT; n++; fixedStep(); }
    if (n >= 40) acc = 0;
    if (G.phase === 'sink') {
      const s = G.sink, g = G.world.goal;
      s.t += dt;
      const u = Math.min(1, s.t / 0.6), r = s.r0 * Math.pow(1 - u, 1.6), a = s.a0 + u * 9;
      G.cometX = g.cx + Math.cos(a) * r; G.cometY = g.cy + Math.sin(a) * r;
      G.trail.push(G.cometX, G.cometY);
      if (G.trail.length > TRAIL_PTS * 2) G.trail.splice(0, 2);
      if (u >= 1 && !s.done) { s.done = true; win(); }
    } else if ((G.phase === 'win' || G.phase === 'fail') && G.trail.length) {
      G.trail.splice(0, 4);
    }
    if (G.sightOn && G.time > G.sightEnd) { G.sightOn = false; G.sightPts.length = 0; updateHUD(); updateHint(); }
    const d = G.drag;
    if (G.phase === 'aim' && d && d.power >= K.MIN_POWER) {
      const v = P.launchVel(d.ang, d.power);
      G.previewEnd = P.preview(G.world, G.clock, v[0], v[1], PREVIEW_STEPS, 6, G.preview);
      if (G.sightOn) sightPath(v);
    } else G.preview.length = 0;
    // a moving comet sheds sparks
    if (G.phase === 'fly' && Math.random() < 0.6) {
      const c = trailRGB(trailById(save.trail), 0.3 + Math.random() * 0.5, G.time);
      spawn(G.cometX, G.cometY, (Math.random() - 0.5) * 40 - G.flight.vx * 0.05, (Math.random() - 0.5) * 40 - G.flight.vy * 0.05, 0.4 + Math.random() * 0.3, 0.8 + Math.random() * 1.4, c.join(','), 1.5);
    }
  }

  // Star Sight: the whole flight of the shot you are aiming, with what it would earn
  function sightPath(v) {
    const f = new P.Flight(G.world, G.clock, v[0], v[1]), out = G.sightPts;
    out.length = 0;
    let lx = f.x, ly = f.y;
    while (!f.end) {
      f.step(null);
      if (f.n % 3 === 0 || f.end) {
        if (Math.abs(f.x - lx) + Math.abs(f.y - ly) > 40) out.push(NaN, NaN);   // a wormhole jump
        out.push(f.x, f.y); lx = f.x; ly = f.y;
      }
    }
    P.setTime(G.world, G.clock * K.DT);
    G.sightRes = { end: f.end, x: f.x, y: f.y, stars: f.end === 'goal' ? 1 + (f.npick === G.world.picks.length ? 1 : 0) + (f.skim > 0 ? 1 : 0) : 0 };
  }
  function useSight() {
    if (G.screen !== 'play' || G.mode !== 'level' || G.phase === 'fly' || G.phase === 'sink' || G.phase === 'win') return;
    if (G.sightOn) return;
    if (save.sight <= 0) { toast('No Star Sight left. Earn one with each new 3-star course'); return; }
    if (G.phase === 'fail') resetShot();
    save.sight--; save.sightTip = true; persist();
    G.sightOn = true; G.sightEnd = G.time + 15; G.sightUsed = true;
    AU.play('sight'); buzz(15);
    toast('Star Sight on for 15 seconds');
    updateHUD(); updateHint();
  }

  function updateMenu() {
    P.setTime(demoWorld, G.time);
    const a = G.time * 1.15, ex = Math.cos(a) * 128, ey = Math.sin(a) * 70, rot = -0.45;
    G.cometX = 176 + ex * Math.cos(rot) - ey * Math.sin(rot);
    G.cometY = 330 + ex * Math.sin(rot) + ey * Math.cos(rot);
    demoTrail.push(G.cometX, G.cometY);
    if (demoTrail.length > TRAIL_PTS * 2) demoTrail.splice(0, 2);
  }

  function updateFx(dt) {
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      p.life -= dt;
      if (p.life <= 0) { parts[i] = parts[parts.length - 1]; parts.pop(); continue; }
      const k = Math.exp(-p.drag * dt);
      p.vx *= k; p.vy *= k;
      p.x += p.vx * dt; p.y += p.vy * dt;
    }
    for (let i = pops.length - 1; i >= 0; i--) { pops[i].t += dt; if (pops[i].t > 1.1) pops.splice(i, 1); }
    for (let i = rings.length - 1; i >= 0; i--) { rings[i].t += dt; if (rings[i].t > rings[i].max) rings.splice(i, 1); }
    G.shake *= Math.exp(-dt * 9);
    G.flash = Math.max(0, G.flash - dt * 1.6);
  }

  let last = 0;
  let wasAiming = false;
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = last ? Math.min(0.05, Math.max(0, (now - last) / 1000)) : 0.016;
    last = now;
    G.time += dt;
    const aiming = G.screen === 'play' && !!G.drag && G.drag.power >= K.MIN_POWER;   // hints fade while you aim, so nothing on the course is hidden
    if (aiming !== wasAiming) { wasAiming = aiming; document.body.classList.toggle('aiming', aiming); }
    if (G.screen === 'play') { if (!G.paused) updatePlay(dt); } else updateMenu(dt);
    if (VY.job) vyPump(VY.waitFor != null ? 24 : 5);
    updateFx(dt);
    render();
    drawConfetti(dt);
  }

  // ---------------------------------------------------------------- render
  const WCOL = [['179,136,255', '110,243,255'], ['125,255,176', '255,122,217']];
  const easeBack = t => 1 + 2.70158 * Math.pow(t - 1, 3) + 1.70158 * Math.pow(t - 1, 2);
  function popScale(i) {
    if (G.screen !== 'play') return 1;
    return easeBack(clamp(G.introT * 3.2 - i * 0.12, 0, 1));
  }

  function render() {
    cx.setTransform(1, 0, 0, 1, 0, 0);
    cx.globalCompositeOperation = 'source-over';
    cx.drawImage(bgFor(themeNow()), 0, 0);
    cx.setTransform(DPR, 0, 0, DPR, 0, 0);
    cx.fillStyle = '#fff';
    for (const t of twinkles) {
      cx.globalAlpha = 0.15 + 0.6 * Math.abs(Math.sin(G.time * t.f + t.p));
      cx.fillRect(t.x, t.y, t.s, t.s);
    }
    cx.globalAlpha = 1;
    const sh = reduceMotion ? 0 : G.shake;
    setView((Math.random() - 0.5) * sh, (Math.random() - 0.5) * sh);
    const play = G.screen === 'play';
    const w = play ? G.world : demoWorld;
    drawWorld(w);
    if (play) drawPlay(); else drawDemo();
    drawFx();
    if (play && OX > 6) {   // wide screens: mark the course edges, past which the comet is lost
      cx.setTransform(DPR, 0, 0, DPR, 0, 0);
      const r = OX + K.W * S;
      cx.fillStyle = 'rgba(3,3,14,0.55)';
      cx.fillRect(0, 0, OX, H); cx.fillRect(r, 0, W - r, H);
      cx.fillStyle = 'rgba(125,249,255,0.14)';
      cx.fillRect(OX - 1, 0, 1, H); cx.fillRect(r, 0, 1, H);
      setView(0, 0);
    }
    if (play) { drawIntro(); drawIndicator(); }
    if (G.flash > 0 && !reduceMotion) {
      cx.setTransform(1, 0, 0, 1, 0, 0);
      cx.fillStyle = `rgba(${G.flashRGB},${G.flash * 0.5})`;
      cx.fillRect(0, 0, cv.width, cv.height);
    }
  }

  function drawWorld(w) {
    const time = G.time;
    cx.lineWidth = 1;
    // orbit and drift guides
    cx.setLineDash([3, 6]);
    cx.strokeStyle = 'rgba(200,210,255,0.14)';
    for (const b of w.moving) {
      if (b.orb && b.k !== 'rock') {
        const o = b.orb;
        const ox = o.at != null ? w.bodies[o.at].cx : o.c ? o.c[0] : b.x, oy = o.at != null ? w.bodies[o.at].cy : o.c ? o.c[1] : b.y;
        cx.beginPath(); cx.arc(ox, oy, o.r, 0, TAU); cx.stroke();
      }
      if (b.mv && b.k === 'rock') {
        cx.beginPath(); cx.moveTo(b.x - b.mv.dx, b.y - b.mv.dy); cx.lineTo(b.x + b.mv.dx, b.y + b.mv.dy); cx.stroke();
      }
    }
    cx.setLineDash([]);
    for (let i = 0; i < w.nebulae.length; i++) drawNebula(w.nebulae[i], i, time);
    if (w.winds && w.winds.length) drawWinds(w, time);
    for (const f of w.fields) drawField(f, time);
    drawWorms(w, time);
    // gravity wells pulse inward
    cx.lineWidth = 1.3;
    for (let i = 0; i < w.pull.length; i++) {
      const b = w.pull[i];
      if (b.k === 'goal' || b.m <= 0 || b.flip) continue;   // switch-linked bodies draw their own wells (drawFlips)
      const sc = popScale(i);
      if (sc < 1) continue;
      const pul = b.k === 'pulsar', reach = b.cr + 14 + Math.sqrt(pul ? b.m0 : b.m) / 26;
      const rgb = b.k === 'sun' ? '255,170,70' : pul ? '150,235,255' : hexRGB(palOf(b)[0]);
      const amp = b.k === 'sun' ? 0.3 : pul ? 0.04 + 0.4 * b.str : 0.22, spd = pul ? 0.42 + 1.2 * b.str : 0.42;
      for (let k = 0; k < 2; k++) {
        const u = (time * spd + i * 0.37 + k * 0.5) % 1;
        cx.strokeStyle = `rgba(${rgb},${Math.sin(u * Math.PI) * amp})`;
        cx.beginPath(); cx.arc(b.cx, b.cy, lerp(reach, b.cr + 3, u), 0, TAU); cx.stroke();
      }
    }
    for (const a of w.arcs) drawArc(a, time);
    for (const p of w.pads) drawPad(p, time);
    const fl = G.screen === 'play' && G.flight && G.phase !== 'aim' && w === G.world ? G.flight : null;
    for (const g of w.gates) drawGate(g, time, !(fl && (fl.keys & (1 << g.id))));
    for (let i = 0; i < w.boosts.length; i++) drawBoost(w.boosts[i], time, fl && (fl.boosted & (1 << i)));
    if (w.switches && w.switches.length) drawSwitches(w, fl ? fl.sw : 0, time);
    if (w.hooks && w.hooks.length) drawHooks(w, fl, time);
    for (const fn of MECH.draws) fn(cx, w, fl, time, MH);
    for (let i = 0; i < w.bodies.length; i++) drawBody(w.bodies[i], i, time);
    if (w.flipb && w.flipb.length) drawFlips(w, fl ? fl.sw : 0, time);
    drawGoal(w.goal, time);
  }

  function drawBody(b, i, time) {
    const sc = popScale(i);
    if (sc <= 0.02) return;
    const x = b.cx, y = b.cy, r = b.r * sc;
    if (b.k === 'sun') {
      cx.globalCompositeOperation = 'lighter';
      glow('255,150,50', x, y, (b.cr + 40) * sc * (1 + 0.05 * Math.sin(time * 6)), 0.7);
      glow('255,230,150', x, y, r * 1.7, 0.75);
      const N = 16;
      cx.lineCap = 'round';
      for (let k = 0; k < N; k++) {
        const a = (k / N) * TAU + time * 0.35, len = (b.cr - b.r) * sc * (0.55 + 0.45 * Math.sin(time * 5 + k * 1.7));
        cx.strokeStyle = `rgba(255,${150 + (k % 3) * 30},60,0.55)`;
        cx.lineWidth = 3;
        cx.beginPath(); cx.moveTo(x + Math.cos(a) * r * 0.9, y + Math.sin(a) * r * 0.9);
        cx.lineTo(x + Math.cos(a) * (r + len), y + Math.sin(a) * (r + len)); cx.stroke();
      }
      cx.globalCompositeOperation = 'source-over';
      cx.setLineDash([5, 5]); cx.lineDashOffset = -time * 14;
      cx.strokeStyle = `rgba(255,120,50,${0.45 + 0.2 * Math.sin(time * 4)})`; cx.lineWidth = 1.5;
      cx.beginPath(); cx.arc(x, y, b.cr * sc, 0, TAU); cx.stroke();
      cx.setLineDash([]); cx.lineDashOffset = 0;
      cx.drawImage(sunSprite(b), x - r - sc, y - r - sc, (b.r * 2 + 2) * sc, (b.r * 2 + 2) * sc);
    } else if (b.k === 'jelly') {
      const e = G.time - (b.hitT || -9), wob = e < 0.6 ? Math.exp(-e * 7) * Math.sin(e * 38) * 0.22 : 0;
      let ang = 0;
      if (e < 0.6 && b.hx != null) ang = Math.atan2(b.hy - y, b.hx - x);
      cx.globalCompositeOperation = 'lighter'; glow('255,110,215', x, y, r * 1.7, 0.3 + (e < 0.3 ? (0.3 - e) * 2 : 0)); cx.globalCompositeOperation = 'source-over';
      const s = (b.r * 2 + 4) * sc;
      cx.save(); cx.translate(x, y); cx.rotate(ang); cx.scale(1 - wob, 1 + wob); cx.rotate(-ang);
      cx.drawImage(jellySprite(b.r), -s / 2, -s / 2, s, s);
      cx.restore();
    } else if (b.k === 'pulsar') {
      drawPulsar(b, x, y, sc, time);
    } else if (b.k === 'rock') {
      const spr = rockSprite(b), s = b.r * 2.3 * sc;
      cx.save(); cx.translate(x, y); cx.rotate(time * ((b.seed % 5) - 2) * 0.35 + b.seed);
      cx.drawImage(spr, -s / 2, -s / 2, s, s);
      cx.restore();
    } else {
      const pal = palOf(b);
      if (b.k === 'planet') { cx.globalCompositeOperation = 'lighter'; glow(hexRGB(pal[1]), x, y, r * 1.6, 0.28); cx.globalCompositeOperation = 'source-over'; }
      const s = (b.r * 2 + 4) * sc;
      cx.drawImage(planetSprite(b), x - s / 2, y - s / 2, s, s);
    }
  }

  function drawNebula(n, i, time) {
    const spr = nebulaSprite(n, i), s = n.r * 2.2, hit = n.hitT ? Math.max(0, 1 - (G.time - n.hitT) * 1.5) : 0;
    cx.save(); cx.translate(n.x, n.y); cx.rotate(time * 0.05 + i);
    const br = 1 + 0.03 * Math.sin(time * 0.9 + i);
    cx.globalCompositeOperation = 'lighter';
    cx.globalAlpha = 0.85 + hit * 0.15;
    cx.drawImage(spr, -s / 2 * br, -s / 2 * br, s * br, s * br);
    cx.restore();
    cx.globalAlpha = 1;
    // slow motes drift through the gas: a hint that things move slowly in here
    cx.fillStyle = 'rgba(230,240,255,0.5)';
    for (let k = 0; k < 9; k++) {
      const a = k * 2.39996 + time * 0.12 * (k % 2 ? 1 : -1), d = n.r * (0.25 + ((k * 0.37) % 0.6));
      cx.fillRect(n.x + Math.cos(a) * d - 1, n.y + Math.sin(a) * d - 1, 2, 2);
    }
    cx.globalCompositeOperation = 'source-over';
  }

  function drawPad(p, time) {
    const e = G.time - (p.hitT || -9), dx = p.x1 - p.x0, dy = p.y1 - p.y0, len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len, ny = dx / len;
    cx.lineCap = 'round';
    cx.globalCompositeOperation = 'lighter';
    cx.strokeStyle = `rgba(255,110,215,${0.18 + (e < 0.4 ? (0.4 - e) : 0)})`; cx.lineWidth = p.r * 2 + 10;
    cx.beginPath(); cx.moveTo(p.x0, p.y0); cx.lineTo(p.x1, p.y1); cx.stroke();
    cx.globalCompositeOperation = 'source-over';
    cx.strokeStyle = 'rgba(190,40,160,0.95)'; cx.lineWidth = p.r * 2;
    cx.beginPath(); cx.moveTo(p.x0, p.y0); cx.lineTo(p.x1, p.y1); cx.stroke();
    cx.strokeStyle = 'rgba(255,120,220,0.9)'; cx.lineWidth = p.r * 1.45;
    cx.beginPath(); cx.moveTo(p.x0, p.y0); cx.lineTo(p.x1, p.y1); cx.stroke();
    cx.strokeStyle = 'rgba(255,225,248,0.7)'; cx.lineWidth = p.r * 0.35;
    cx.beginPath(); cx.moveTo(p.x0 - nx * p.r * 0.4, p.y0 - ny * p.r * 0.4); cx.lineTo(p.x1 - nx * p.r * 0.4, p.y1 - ny * p.r * 0.4); cx.stroke();
    cx.strokeStyle = 'rgba(255,235,250,0.5)'; cx.lineWidth = 1;   // bubbles drift along the pad
    for (let k = 0; k < len / 26; k++) {
      const u = ((k * 0.618 + time * 0.04) % 1), bx = p.x0 + dx * u + nx * Math.sin(k * 3 + time) * p.r * 0.4, by = p.y0 + dy * u + ny * Math.sin(k * 3 + time) * p.r * 0.4;
      cx.beginPath(); cx.arc(bx, by, 1.5 + (k % 3), 0, TAU); cx.stroke();
    }
    if (e < 0.5 && p.hx != null) {   // the wall wobbles where it was hit
      const a = Math.exp(-e * 6), wob = Math.sin(e * 34) * a;
      cx.fillStyle = `rgba(255,140,225,${0.8 * a})`;
      cx.beginPath(); cx.ellipse(p.hx, p.hy, p.r * (1.1 + 0.25 * wob), p.r * (1.1 - 0.2 * wob), Math.atan2(dy, dx), 0, TAU); cx.fill();
    }
  }

  function drawPulsar(b, x, y, sc, time) {
    const st = b.str, rr = b.r * sc;
    cx.globalCompositeOperation = 'lighter';
    glow('120,220,255', x, y, (18 + 46 * st) * sc, 0.25 + 0.75 * st);
    // two lighthouse beams sweep around; they blaze when the pull is on
    const a0 = time * 2.2 + b.seed;
    for (const side of [0, Math.PI]) {
      const a = a0 + side, L = (40 + 70 * st) * sc, w = 0.16;
      const gr = cx.createLinearGradient(x, y, x + Math.cos(a) * L, y + Math.sin(a) * L);
      gr.addColorStop(0, `rgba(200,245,255,${0.15 + 0.6 * st})`); gr.addColorStop(1, 'rgba(200,245,255,0)');
      cx.fillStyle = gr;
      cx.beginPath(); cx.moveTo(x, y);
      cx.lineTo(x + Math.cos(a - w) * L, y + Math.sin(a - w) * L); cx.lineTo(x + Math.cos(a + w) * L, y + Math.sin(a + w) * L);
      cx.closePath(); cx.fill();
    }
    glow('255,255,255', x, y, rr * (1.6 + st), 0.9);
    cx.globalCompositeOperation = 'source-over';
    cx.fillStyle = '#f4fcff';
    cx.beginPath(); cx.arc(x, y, rr * 0.75, 0, TAU); cx.fill();
    cx.strokeStyle = `rgba(150,235,255,${0.5 + 0.5 * st})`; cx.lineWidth = 1.6;
    cx.beginPath(); cx.arc(x, y, rr + 2 + st * 2, 0, TAU); cx.stroke();
  }

  function drawGoal(g, time) {
    const x = g.cx, y = g.cy, R = g.r;
    const pulse = G.goalFlash ? Math.max(0, 1 - (G.time - G.goalFlash) * 1.8) : 0;
    cx.globalCompositeOperation = 'lighter';
    glow('255,140,70', x, y, R * (4.6 + pulse * 3), 0.5 + pulse * 0.5);
    glow('255,80,170', x, y, R * 2.6, 0.32);
    cx.lineCap = 'round';
    const cols = ['rgba(255,220,160,0.9)', 'rgba(255,150,90,0.7)', 'rgba(255,90,170,0.55)'];
    for (let k = 0; k < 3; k++) {
      const rot = time * (2.6 - k * 0.6) + k * 2.1, rr = R * (1.24 + k * 0.3);
      cx.strokeStyle = cols[k]; cx.lineWidth = 2.6 - k * 0.5;
      cx.beginPath(); cx.arc(x, y, rr, rot, rot + 2.2); cx.stroke();
      cx.beginPath(); cx.arc(x, y, rr, rot + Math.PI, rot + Math.PI + 1.3); cx.stroke();
    }
    for (let i = 0; i < 12; i++) {
      const u = (time * 0.5 + i / 12) % 1, rr = R * (3.3 - 2.3 * u), a = i * 2.4 + u * 4;
      cx.fillStyle = `rgba(255,205,160,${u * 0.85})`;
      cx.fillRect(x + Math.cos(a) * rr - 0.9, y + Math.sin(a) * rr - 0.9, 1.8, 1.8);
    }
    cx.globalCompositeOperation = 'source-over';
    cx.fillStyle = '#020108';
    cx.beginPath(); cx.arc(x, y, R * 0.98, 0, TAU); cx.fill();
    cx.strokeStyle = 'rgba(255,228,195,0.95)'; cx.lineWidth = 1.6;
    cx.beginPath(); cx.arc(x, y, R, 0, TAU); cx.stroke();
  }

  function drawField(f, time) {
    const hit = f.hitT ? Math.max(0, 1 - (G.time - f.hitT) * 2.5) : 0;
    const gr = cx.createRadialGradient(f.x, f.y, 0, f.x, f.y, f.r);
    gr.addColorStop(0, `rgba(255,80,200,${0.3 + hit * 0.35})`);
    gr.addColorStop(0.7, `rgba(255,80,200,${0.08 + hit * 0.1})`);
    gr.addColorStop(1, 'rgba(255,80,200,0)');
    cx.fillStyle = gr;
    cx.beginPath(); cx.arc(f.x, f.y, f.r, 0, TAU); cx.fill();
    cx.lineWidth = 1.5;
    for (let k = 0; k < 3; k++) {
      const u = (time * 0.6 + k / 3) % 1;
      cx.strokeStyle = `rgba(255,130,225,${(1 - u) * 0.5})`;
      cx.beginPath(); cx.arc(f.x, f.y, lerp(f.r * 0.12, f.r, u), 0, TAU); cx.stroke();
    }
    cx.setLineDash([6, 6]); cx.lineDashOffset = time * 10;
    cx.strokeStyle = 'rgba(255,140,230,0.5)';
    cx.beginPath(); cx.arc(f.x, f.y, f.r, 0, TAU); cx.stroke();
    cx.setLineDash([]); cx.lineDashOffset = 0;
    cx.strokeStyle = 'rgba(255,190,240,0.7)'; cx.lineWidth = 2; cx.lineCap = 'round'; cx.lineJoin = 'round';
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * TAU + time * 0.3, r0 = f.r * 0.45 + ((time * 18) % 10);
      const px = f.x + Math.cos(a) * r0, py = f.y + Math.sin(a) * r0, ca = Math.cos(a), sa = Math.sin(a);
      cx.beginPath();
      cx.moveTo(px - ca * 4 - sa * 5, py - sa * 4 + ca * 5); cx.lineTo(px + ca * 2, py + sa * 2); cx.lineTo(px - ca * 4 + sa * 5, py - sa * 4 - ca * 5);
      cx.stroke();
    }
    cx.globalCompositeOperation = 'lighter';
    glow('255,110,220', f.x, f.y, 16, 0.8);
    cx.globalCompositeOperation = 'source-over';
  }

  function drawWorms(w, time) {
    for (let i = 0; i < w.worms.length; i += 2) {
      const a = w.worms[i], b = w.worms[i + 1], col = WCOL[a.pair % 2];
      cx.setLineDash([2, 7]); cx.lineDashOffset = -time * 20;
      cx.strokeStyle = `rgba(${col[0]},0.2)`; cx.lineWidth = 1.5;
      const mx = (a.x + b.x) / 2 + (b.y - a.y) * 0.15, my = (a.y + b.y) / 2 - (b.x - a.x) * 0.15;
      cx.beginPath(); cx.moveTo(a.x, a.y); cx.quadraticCurveTo(mx, my, b.x, b.y); cx.stroke();
      cx.setLineDash([]); cx.lineDashOffset = 0;
      drawMouth(a, col, time, 1); drawMouth(b, col, time, -1);
    }
  }
  function drawMouth(m, col, time, dir) {
    const R = K.WORM_R;
    cx.globalCompositeOperation = 'lighter';
    glow(col[0], m.x, m.y, R * 2.4, 0.55);
    cx.lineCap = 'round'; cx.lineWidth = 2.2;
    for (let k = 0; k < 4; k++) {
      const rot = dir * time * (1.6 + k * 0.8) + k * 1.3;
      cx.strokeStyle = `rgba(${k % 2 ? col[1] : col[0]},${0.9 - k * 0.15})`;
      cx.beginPath(); cx.arc(m.x, m.y, R * (1 - k * 0.19), rot, rot + 3.7); cx.stroke();
    }
    cx.globalCompositeOperation = 'source-over';
    cx.fillStyle = '#06020f';
    cx.beginPath(); cx.arc(m.x, m.y, R * 0.28, 0, TAU); cx.fill();
  }

  function drawArc(a, time) {
    const s0 = a.rot + a.a0, s1 = s0 + a.span;
    cx.lineCap = 'round';
    cx.globalCompositeOperation = 'lighter';
    cx.strokeStyle = 'rgba(110,220,255,0.22)'; cx.lineWidth = a.th + 8;
    cx.beginPath(); cx.arc(a.cx, a.cy, a.r, s0, s1); cx.stroke();
    cx.strokeStyle = 'rgba(120,225,255,0.65)'; cx.lineWidth = a.th;
    cx.beginPath(); cx.arc(a.cx, a.cy, a.r, s0, s1); cx.stroke();
    cx.strokeStyle = 'rgba(225,252,255,0.95)'; cx.lineWidth = a.th * 0.35;
    cx.beginPath(); cx.arc(a.cx, a.cy, a.r, s0, s1); cx.stroke();
    for (let k = 0; k < 4; k++) {
      const u = (time * 0.35 + k / 4) % 1, ang = s0 + a.span * u;
      glow('200,250,255', a.cx + Math.cos(ang) * a.r, a.cy + Math.sin(ang) * a.r, 7, 0.8);
    }
    cx.globalCompositeOperation = 'source-over';
  }

  // laser gates and their keys share a colour
  const KEYCOL = ['255,92,120', '110,255,160', '255,200,80'];
  function seg(x0, y0, x1, y1) { cx.beginPath(); cx.moveTo(x0, y0); cx.lineTo(x1, y1); cx.stroke(); }
  function drawGate(g, time, on) {
    const c = KEYCOL[g.id % 3], dx = g.x1 - g.x0, dy = g.y1 - g.y0, len = Math.hypot(dx, dy) || 1;
    const e = on ? 1 : Math.max(0, 1 - (G.time - (g.offT || -9)) * 2.5);
    cx.lineCap = 'round';
    if (e > 0) {
      const fl = 0.78 + 0.22 * Math.sin(time * 37 + g.x0) * Math.sin(time * 23 + g.y0);
      cx.globalCompositeOperation = 'lighter';
      cx.strokeStyle = `rgba(${c},${0.16 * fl * e})`; cx.lineWidth = 13; seg(g.x0, g.y0, g.x1, g.y1);
      cx.strokeStyle = `rgba(${c},${0.8 * fl * e})`; cx.lineWidth = 3.2; seg(g.x0, g.y0, g.x1, g.y1);
      cx.strokeStyle = `rgba(255,244,246,${0.9 * fl * e})`; cx.lineWidth = 1.1; seg(g.x0, g.y0, g.x1, g.y1);
      for (let k = 0; k < len / 45; k++) {   // sparks crawl along the beam
        const u = (time * 0.5 + k * 0.618) % 1;
        glow(c, g.x0 + dx * u, g.y0 + dy * u, 6, 0.7 * e);
      }
      cx.globalCompositeOperation = 'source-over';
    }
    if (!on) {
      cx.setLineDash([3, 7]); cx.strokeStyle = `rgba(${c},0.28)`; cx.lineWidth = 1.2;
      seg(g.x0, g.y0, g.x1, g.y1); cx.setLineDash([]);
    }
    for (const [px, py] of [[g.x0, g.y0], [g.x1, g.y1]]) {   // emitter posts
      if (px < -4 || px > K.W + 4) continue;
      cx.globalCompositeOperation = 'lighter'; glow(c, px, py, 12, on ? 0.8 : 0.25); cx.globalCompositeOperation = 'source-over';
      cx.fillStyle = '#1a1024'; cx.beginPath(); cx.arc(px, py, 4.6, 0, TAU); cx.fill();
      cx.strokeStyle = `rgba(${c},${on ? 1 : 0.4})`; cx.lineWidth = 1.8; cx.beginPath(); cx.arc(px, py, 4.6, 0, TAU); cx.stroke();
    }
  }
  function drawKeys(w, got, time) {
    for (let i = 0; i < w.keys.length; i++) {
      const k = w.keys[i];
      if (got & (1 << k.id)) continue;
      const c = KEYCOL[k.id % 3], y = k.y + Math.sin(time * 2.6 + i) * 2.4, rot = Math.sin(time * 1.4 + i) * 0.35 - 0.5;
      cx.globalCompositeOperation = 'lighter'; glow(c, k.x, y, 26, 0.75); cx.globalCompositeOperation = 'source-over';
      cx.setLineDash([3, 4]); cx.lineDashOffset = -time * 12;
      cx.strokeStyle = `rgba(${c},0.6)`; cx.lineWidth = 1.2;
      cx.beginPath(); cx.arc(k.x, y, 13, 0, TAU); cx.stroke();
      cx.setLineDash([]); cx.lineDashOffset = 0;
      cx.save(); cx.translate(k.x, y); cx.rotate(rot);
      for (const [col, lw] of [['#fff7f2', 3.4], [`rgb(${c})`, 1.6]]) {
        cx.strokeStyle = col; cx.lineWidth = lw; cx.lineCap = 'round';
        cx.beginPath(); cx.arc(-5, 0, 3.6, 0, TAU); cx.stroke();
        cx.beginPath(); cx.moveTo(-1.4, 0); cx.lineTo(8.5, 0); cx.moveTo(5, 0); cx.lineTo(5, 3.6); cx.moveTo(8.3, 0); cx.lineTo(8.3, 3); cx.stroke();
      }
      cx.restore();
    }
  }
  function drawBoost(b, time, used) {
    const R = K.BOOST_R, ca = Math.cos(b.a), sa = Math.sin(b.a), al = used ? 0.3 : 1, c = '120,255,200';
    const hit = b.hitT ? Math.max(0, 1 - (G.time - b.hitT) * 2) : 0;
    cx.globalCompositeOperation = 'lighter';
    glow(c, b.x, b.y, R * (2.2 + hit), (0.45 + hit * 0.5) * al);
    cx.strokeStyle = `rgba(${c},${0.85 * al})`; cx.lineWidth = 2.6;
    cx.beginPath(); cx.arc(b.x, b.y, R, 0, TAU); cx.stroke();
    cx.setLineDash([4, 5]); cx.lineDashOffset = time * 16;
    cx.strokeStyle = `rgba(220,255,240,${0.5 * al})`; cx.lineWidth = 1.2;
    cx.beginPath(); cx.arc(b.x, b.y, R + 5, 0, TAU); cx.stroke();
    cx.setLineDash([]); cx.lineDashOffset = 0;
    cx.lineCap = 'round'; cx.lineJoin = 'round'; cx.lineWidth = 2.6;
    for (let k = 0; k < 3; k++) {   // chevrons stream the way it throws you
      const u = (time * 1.5 + k / 3) % 1, o = -R * 0.62 + u * R * 1.24, a = Math.sin(u * Math.PI) * al;
      const px = b.x + ca * o, py = b.y + sa * o;
      cx.strokeStyle = `rgba(230,255,245,${a})`;
      cx.beginPath();
      cx.moveTo(px - ca * 5 - sa * 6, py - sa * 5 + ca * 6); cx.lineTo(px + ca * 2, py + sa * 2); cx.lineTo(px - ca * 5 + sa * 6, py - sa * 5 - ca * 6);
      cx.stroke();
    }
    cx.globalCompositeOperation = 'source-over';
  }

  // ---------------------------------------------------------------- toys: solar wind, gravity switches, hook posts
  const WINDC = '200,232,255', HOOKC = '200,255,120', SWCOL = ['205,160,255', '255,175,90'];
  function chevron(px, py, ca, sa, s) {   // a little arrowhead pointing along (ca, sa)
    cx.beginPath();
    cx.moveTo(px - ca * s - sa * s * 1.2, py - sa * s + ca * s * 1.2); cx.lineTo(px + ca * s * 0.4, py + sa * s * 0.4); cx.lineTo(px - ca * s + sa * s * 1.2, py - sa * s - ca * s * 1.2);
    cx.stroke();
  }
  function drawWinds(w, time) {
    for (let i = 0; i < w.winds.length; i++) {
      const s = w.winds[i], ang = Math.atan2(s.uy, s.ux), hl = s.len / 2, hw = s.hw, rel = s.a - ang;
      const hit = s.hitT ? Math.max(0, 1 - (G.time - s.hitT) * 1.5) : 0;
      cx.save();
      cx.translate(s.x0 + s.ux * hl, s.y0 + s.uy * hl); cx.rotate(ang);
      cx.globalCompositeOperation = 'lighter';
      const gr = cx.createLinearGradient(0, -hw, 0, hw);
      gr.addColorStop(0, `rgba(${WINDC},0.03)`); gr.addColorStop(0.5, `rgba(${WINDC},${0.1 + hit * 0.08})`); gr.addColorStop(1, `rgba(${WINDC},0.03)`);
      cx.fillStyle = gr; cx.fillRect(-hl, -hw, s.len, hw * 2);
      cx.setLineDash([3, 7]); cx.lineDashOffset = -time * 20;
      cx.strokeStyle = `rgba(${WINDC},0.3)`; cx.lineWidth = 1;
      seg(-hl, -hw, hl, -hw); seg(-hl, hw, hl, hw);
      cx.setLineDash([]); cx.lineDashOffset = 0;
      cx.beginPath(); cx.rect(-hl, -hw, s.len, hw * 2); cx.clip();
      // chevrons ripple the way it blows
      const cr = Math.cos(rel), sr = Math.sin(rel), nc = Math.max(1, Math.round(s.len / 70));
      cx.lineCap = 'round'; cx.lineJoin = 'round'; cx.lineWidth = 2;
      for (let k = 0; k < nc; k++) {
        const px = -hl + (k + 0.5) * s.len / nc, ph = (px * cr) / 60 - time * 2.2;
        cx.strokeStyle = `rgba(235,246,255,${0.16 + 0.22 * (0.5 + 0.5 * Math.sin(ph * 2.5))})`;
        chevron(px, 0, cr, sr, 6);
      }
      // streaks fly through it
      cx.rotate(rel);
      const R = Math.hypot(hl, hw), n = Math.max(9, Math.round(s.len * hw / 260)), sp = 60 + Math.abs(s.s) * 0.22;
      cx.lineWidth = 1.6;
      for (let k = 0; k < n; k++) {
        const lat = -R + 2 * R * ((k * 0.618034) % 1), L = 12 + (k % 4) * 6, span = 2 * R + L;
        const x = -R + ((time * sp * (0.75 + 0.5 * ((k * 0.377) % 1)) + k * 97) % span), a = 0.4 + 0.4 * ((k * 0.73) % 1) + hit * 0.3;
        cx.strokeStyle = `rgba(${WINDC},${a * 0.35})`; seg(x - L, lat, x - L * 0.45, lat);
        cx.strokeStyle = `rgba(${WINDC},${a})`; seg(x - L * 0.45, lat, x, lat);
      }
      cx.restore();
      cx.globalCompositeOperation = 'source-over';
    }
  }
  function drawSwitches(w, on, time) {
    for (let i = 0; i < w.switches.length; i++) {
      const s = w.switches[i], c = SWCOL[s.id % SWCOL.length], hit = !!(on & (1 << s.id));
      const e = hit ? Math.max(0, 1 - (G.time - (s.hitT || -9)) * 2) : 0;
      // faint wires to every body this switch controls
      cx.setLineDash([2, 6]); cx.lineDashOffset = -time * (hit ? 34 : 9);
      cx.strokeStyle = `rgba(${c},${hit ? 0.34 : 0.2})`; cx.lineWidth = 1.2;
      for (const b of w.flipb) if (b.flip.id === s.id) seg(s.x, s.y, b.cx, b.cy);
      cx.setLineDash([]); cx.lineDashOffset = 0;
      cx.globalCompositeOperation = 'lighter';
      glow(c, s.x, s.y, 24 + e * 22, hit ? 0.95 : 0.5 + 0.2 * Math.sin(time * 4 + i));
      cx.globalCompositeOperation = 'source-over';
      if (!hit) {
        cx.setLineDash([3, 4]); cx.lineDashOffset = -time * 12;
        cx.strokeStyle = `rgba(${c},0.6)`; cx.lineWidth = 1.2;
        cx.beginPath(); cx.arc(s.x, s.y, 15, 0, TAU); cx.stroke();
        cx.setLineDash([]); cx.lineDashOffset = 0;
      }
      cx.fillStyle = hit ? `rgb(${c})` : '#170c28';
      cx.beginPath(); cx.arc(s.x, s.y, 10, 0, TAU); cx.fill();
      cx.strokeStyle = `rgb(${c})`; cx.lineWidth = 2;
      cx.beginPath(); cx.arc(s.x, s.y, 10, 0, TAU); cx.stroke();
      cx.strokeStyle = hit ? '#1c0f30' : '#f4ecff'; cx.lineWidth = 2; cx.lineCap = 'round';   // a power glyph
      cx.beginPath(); cx.arc(s.x, s.y + 0.6, 5, -Math.PI / 2 + 0.8, Math.PI * 1.5 - 0.8); cx.stroke();
      seg(s.x, s.y - 6.2, s.x, s.y - 0.8);
    }
  }
  function drawFlips(w, on, time) {
    for (const b of w.flipb) {
      const f = b.flip, c = SWCOL[f.id % SWCOL.length], mul = on & (1 << f.id) ? f.a : f.b, r = b.cr;
      const e = Math.max(0, 1 - (G.time - (b.flipT || -9)) * 1.5), reach = r + 16 + Math.sqrt(b.m0) / 26;
      if (mul === 0) {   // asleep: no pull
        cx.fillStyle = 'rgba(8,6,22,0.55)';
        cx.beginPath(); cx.arc(b.cx, b.cy, b.r + 1, 0, TAU); cx.fill();
      }
      cx.globalCompositeOperation = 'lighter';
      if (mul !== 0) {   // pull rings flow in, push rings flow out
        const amp = (mul < 0 ? 0.3 : 0.2) * Math.min(1, Math.abs(mul));
        cx.lineWidth = 1.4;
        for (let k = 0; k < 2; k++) {
          let u = (time * 0.45 + k / 2) % 1;
          if (mul < 0) u = 1 - u;
          cx.strokeStyle = `rgba(${c},${Math.sin(u * Math.PI) * amp})`;
          cx.beginPath(); cx.arc(b.cx, b.cy, lerp(reach, r + 4, u), 0, TAU); cx.stroke();
        }
        if (mul < 0) {   // pushing: arrows stream outward
          const d0 = r + 10 + (time * 14) % 10;
          cx.strokeStyle = `rgba(${c},0.7)`; cx.lineWidth = 2; cx.lineCap = 'round'; cx.lineJoin = 'round';
          for (let k = 0; k < 6; k++) {
            const a = (k / 6) * TAU + time * 0.25, ca = Math.cos(a), sa = Math.sin(a);
            chevron(b.cx + ca * d0, b.cy + sa * d0, ca, sa, 4);
          }
        }
      }
      if (e > 0) glow(c, b.cx, b.cy, r * 1.8 + 20, e * 0.8);
      cx.globalCompositeOperation = 'source-over';
      cx.setLineDash([4, 5]); cx.lineDashOffset = time * 6;
      cx.strokeStyle = `rgba(${c},${0.55 + 0.4 * e})`; cx.lineWidth = 1.6;
      cx.beginPath(); cx.arc(b.cx, b.cy, r + 5, 0, TAU); cx.stroke();
      cx.setLineDash([]); cx.lineDashOffset = 0;
    }
  }
  function drawHooks(w, fl, time) {
    for (let i = 0; i < w.hooks.length; i++) {
      const o = w.hooks[i], riding = !!(fl && fl.hk && fl.hk.o === o && G.phase === 'fly');
      const used = fl && (fl.hooked & (1 << i)) && !riding, al = used ? 0.32 : 1;
      const hit = o.hitT ? Math.max(0, 1 - (G.time - o.hitT) * 2) : 0;
      cx.globalCompositeOperation = 'lighter';
      glow(HOOKC, o.x, o.y, o.r * 1.25 + hit * 14, (0.32 + hit * 0.5 + (riding ? 0.3 : 0)) * al);
      cx.setLineDash([5, 5]); cx.lineDashOffset = -time * 10;
      cx.strokeStyle = `rgba(${HOOKC},${0.55 * al})`; cx.lineWidth = 1.4;
      cx.beginPath(); cx.arc(o.x, o.y, o.r, 0, TAU); cx.stroke();
      cx.setLineDash([]); cx.lineDashOffset = 0;
      // how far it turns you: an arc with an arrowhead at each end, either way round
      const rr = o.r * 0.6, a0 = time * 0.9 + i * 1.3, span = Math.min(o.turn, TAU - 0.6);
      cx.strokeStyle = `rgba(${HOOKC},${0.9 * al})`; cx.lineWidth = 2; cx.lineCap = 'round'; cx.lineJoin = 'round';
      cx.beginPath(); cx.arc(o.x, o.y, rr, a0, a0 + span); cx.stroke();
      for (const [th, d] of [[a0 + span, 1], [a0, -1]]) {
        const ca = Math.cos(th), sa = Math.sin(th);
        chevron(o.x + ca * rr, o.y + sa * rr, -sa * d, ca * d, 3.6);
      }
      if (riding) {   // the tether
        cx.strokeStyle = `rgba(${HOOKC},0.85)`; cx.lineWidth = 2.2;
        seg(o.x, o.y, G.cometX, G.cometY);
        cx.strokeStyle = 'rgba(250,255,235,0.9)'; cx.lineWidth = 0.9;
        seg(o.x, o.y, G.cometX, G.cometY);
      }
      cx.globalCompositeOperation = 'source-over';
      cx.fillStyle = used ? '#5d6b48' : '#f6ffe8';
      cx.beginPath(); cx.arc(o.x, o.y, 4.2, 0, TAU); cx.fill();
      cx.strokeStyle = `rgba(${HOOKC},${al})`; cx.lineWidth = 1.6;
      cx.beginPath(); cx.arc(o.x, o.y, 6.2, 0, TAU); cx.stroke();
    }
  }

  function drawPicks(w, got, time) {
    for (let i = 0; i < w.picks.length; i++) {
      if (got & (1 << i)) continue;
      const p = w.picks[i], y = p.y + Math.sin(time * 3 + i) * 2.2, rot = time * 1.4 + i;
      cx.globalCompositeOperation = 'lighter';
      glow('255,216,77', p.x, y, 20, 0.7);
      cx.globalCompositeOperation = 'source-over';
      cx.fillStyle = '#fff4b8';
      cx.beginPath();
      for (let k = 0; k < 8; k++) {
        const a = rot + (k / 8) * TAU, r = k % 2 ? 2.6 : 7.5;
        k ? cx.lineTo(p.x + Math.cos(a) * r, y + Math.sin(a) * r) : cx.moveTo(p.x + Math.cos(a) * r, y + Math.sin(a) * r);
      }
      cx.closePath(); cx.fill();
    }
  }

  function drawTrail(pts, t) {
    const n = pts.length / 2;
    if (n < 2) return;
    cx.globalCompositeOperation = 'lighter';
    cx.lineCap = 'round';
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 1; i < n; i++) {
        const x0 = pts[i * 2 - 2], y0 = pts[i * 2 - 1], x1 = pts[i * 2], y1 = pts[i * 2 + 1];
        if (x0 !== x0 || x1 !== x1) continue;
        const u = 1 - i / (n - 1), c = trailRGB(t, u, G.time), a = (1 - u);
        cx.strokeStyle = `rgba(${c[0]},${c[1]},${c[2]},${pass ? a * 0.9 : a * 0.22})`;
        cx.lineWidth = pass ? 1 + a * 6 : 4 + a * 12;
        cx.beginPath(); cx.moveTo(x0, y0); cx.lineTo(x1, y1); cx.stroke();
      }
    }
    cx.globalCompositeOperation = 'source-over';
  }

  function drawComet(x, y, scale) {
    const t = trailById(save.trail), c = trailRGB(t, 0.15, G.time).join(',');
    cx.globalCompositeOperation = 'lighter';
    glow(c, x, y, 26 * scale, 0.9);
    glow('255,255,255', x, y, 9 * scale, 0.9);
    cx.globalCompositeOperation = 'source-over';
    cx.fillStyle = '#ffffff';
    cx.beginPath(); cx.arc(x, y, K.COMET_R * 0.8 * scale, 0, TAU); cx.fill();
  }

  function drawTee(t, idle) {
    const pulse = idle ? 0.5 + 0.5 * Math.sin(G.time * 4) : 0;
    cx.strokeStyle = `rgba(125,249,255,${0.3 + pulse * 0.25})`;
    cx.lineWidth = 1.5;
    cx.beginPath(); cx.arc(t[0], t[1], 13 + pulse * 3, 0, TAU); cx.stroke();
    cx.setLineDash([2, 4]);
    cx.beginPath(); cx.arc(t[0], t[1], 22, 0, TAU); cx.stroke();
    cx.setLineDash([]);
  }

  function drawPlay() {
    const w = G.world, t = G.def.tee, d = G.drag;
    drawPicks(w, G.flight && G.phase !== 'aim' ? G.flight.got : 0, G.time);
    drawKeys(w, G.flight && G.phase !== 'aim' ? G.flight.keys : 0, G.time);
    if (G.phase === 'aim' && G.ghost.length) {
      cx.fillStyle = 'rgba(205,220,255,0.2)';
      for (let i = 0; i < G.ghost.length; i += 2) {
        const x = G.ghost[i], y = G.ghost[i + 1];
        if (x === x) cx.fillRect(x - 1, y - 1, 2, 2);
      }
    }
    drawTee(t, G.phase === 'aim' && !d);
    if (G.sightOn && G.phase === 'aim') drawSight(t);
    if (G.demo) drawGhostGuide(t, d);
    if (G.dustLine) drawDustLine();
    if (G.phase === 'aim') {
      if (d && d.power >= K.MIN_POWER) {
        const p = d.power, hue = lerp(185, 8, p), col = `hsl(${hue},100%,66%)`;
        const pts = G.preview, n = pts.length / 2;
        for (let i = 0; i < n; i++) {
          const u = i / Math.max(1, n - 1);
          cx.globalAlpha = 0.95 - u * 0.8;
          cx.fillStyle = '#e8fdff';
          cx.beginPath(); cx.arc(pts[i * 2], pts[i * 2 + 1], 2.8 - u * 1.7, 0, TAU); cx.fill();
        }
        cx.globalAlpha = 1;
        if (n && G.previewEnd && G.previewEnd !== 'goal') {
          const ex = pts[n * 2 - 2], ey = pts[n * 2 - 1];
          cx.strokeStyle = '#ff5a5a'; cx.lineWidth = 2.4; cx.lineCap = 'round';
          cx.beginPath(); cx.moveTo(ex - 5, ey - 5); cx.lineTo(ex + 5, ey + 5); cx.moveTo(ex + 5, ey - 5); cx.lineTo(ex - 5, ey + 5); cx.stroke();
        }
        const ca = Math.cos(d.ang), sa = Math.sin(d.ang);
        const kx = t[0] - ca * p * 58, ky = t[1] - sa * p * 58;
        cx.strokeStyle = 'rgba(255,255,255,0.12)'; cx.lineWidth = 3;
        cx.beginPath(); cx.arc(t[0], t[1], 28, 0, TAU); cx.stroke();
        cx.strokeStyle = col; cx.lineWidth = 3.4; cx.lineCap = 'round';
        cx.beginPath(); cx.arc(t[0], t[1], 28, -Math.PI / 2, -Math.PI / 2 + p * TAU); cx.stroke();
        cx.lineWidth = lerp(3.4, 1.4, p);
        for (const s of [-1, 1]) {
          cx.beginPath(); cx.moveTo(t[0] - sa * 13 * s, t[1] + ca * 13 * s); cx.lineTo(kx, ky); cx.stroke();
        }
        cx.fillStyle = col;
        for (const s of [-1, 1]) { cx.beginPath(); cx.arc(t[0] - sa * 13 * s, t[1] + ca * 13 * s, 3, 0, TAU); cx.fill(); }
        drawComet(kx, ky, 1 + p * 0.15);
      } else {
        drawComet(t[0], t[1], 1 + 0.08 * Math.sin(G.time * 4));
        if (G.mode === 'level' && G.idx === 0 && !save.tut && !d) drawTutorial(t);
      }
    }
    drawTrail(G.trail, trailById(save.trail));
    if (G.phase === 'fly') { if (G.demoShot) cx.globalAlpha = 0.7; drawComet(G.cometX, G.cometY, 1); cx.globalAlpha = 1; }
    else if (G.phase === 'sink') drawComet(G.cometX, G.cometY, Math.max(0.2, 1 - G.sink.t / 0.6));
  }

  // the Ghost: its winning path, where to pull (a ghost comet on the sling) and, on moving courses, when to let go
  const GHC = '200,185,255', GHON = '150,255,170';
  function drawGhostGuide(t, d) {
    const dm = G.demo, s = dm.sol, ta = s[0] * P.DEG, ca = Math.cos(ta), sa = Math.sin(ta), time = G.time;
    if (dm.path.length && G.phase !== 'fly') {
      cx.fillStyle = `rgb(${GHC})`;
      for (let i = 0; i < dm.path.length; i += 2) {
        cx.globalAlpha = ((i / 2 + time * 14) % 6) < 3 ? 0.6 : 0.22;   // beads drift along the path
        cx.beginPath(); cx.arc(dm.path[i], dm.path[i + 1], 1.9, 0, TAU); cx.fill();
      }
      cx.globalAlpha = 1;
    }
    if (G.phase !== 'aim') return;
    let k = 1;
    if (dm.phase === 'watch') k = clamp((time - dm.t - 0.3) / 0.9, 0, 1);   // the ghost hand pulls back
    const p = s[1] * k * (2 - k), kx = t[0] - ca * p * 58, ky = t[1] - sa * p * 58;
    const on = (d && d.snap) || G.pending, col = on ? GHON : GHC, pulse = 0.5 + 0.5 * Math.sin(time * 5);
    cx.save();
    cx.lineCap = 'round';
    cx.strokeStyle = `rgba(${col},0.85)`; cx.lineWidth = 2; cx.setLineDash([4, 4]); cx.lineDashOffset = -time * 20;
    for (const sg of [-1, 1]) { cx.beginPath(); cx.moveTo(t[0] - sa * 13 * sg, t[1] + ca * 13 * sg); cx.lineTo(kx, ky); cx.stroke(); }
    cx.strokeStyle = `rgba(${GHC},0.45)`; cx.setLineDash([2, 7]);
    cx.beginPath(); cx.moveTo(t[0] + ca * 22, t[1] + sa * 22); cx.lineTo(t[0] + ca * 96, t[1] + sa * 96); cx.stroke();
    cx.setLineDash([]);
    cx.fillStyle = `rgba(${col},${0.35 + 0.25 * pulse})`;
    cx.beginPath(); cx.arc(kx, ky, 9, 0, TAU); cx.fill();
    cx.strokeStyle = `rgba(${col},0.9)`; cx.lineWidth = 1.6;
    cx.beginPath(); cx.arc(kx, ky, 13 + 3 * pulse, 0, TAU); cx.stroke();
    if (dm.phase === 'watch') { cx.strokeStyle = 'rgba(255,255,255,0.85)'; cx.lineWidth = 2.2; cx.beginPath(); cx.arc(kx, ky, 19, 0, TAU); cx.stroke(); }
    if (G.world.isMoving && dm.phase === 'guide') {
      const u = G.clock / s[2], late = G.clock > s[2] + 12 && !G.pending;
      cx.lineWidth = 4;
      cx.strokeStyle = 'rgba(255,255,255,0.12)'; cx.beginPath(); cx.arc(t[0], t[1], 40, 0, TAU); cx.stroke();
      cx.strokeStyle = late ? 'rgba(255,110,110,0.85)' : u >= 1 ? `rgba(${GHON},0.95)` : `rgba(${GHC},0.9)`;
      cx.beginPath(); cx.arc(t[0], t[1], 40, -Math.PI / 2, -Math.PI / 2 + Math.min(1, u) * TAU); cx.stroke();
      cx.font = '600 13px Fredoka, ui-rounded, system-ui, sans-serif'; cx.textAlign = 'center'; cx.textBaseline = 'middle';
      cx.fillStyle = late ? 'rgba(255,160,160,0.95)' : `rgba(${GHC},0.95)`;
      if (late || G.pending) cx.fillText(late ? 'Too late: tap retry' : 'Wait for it\u2026', t[0], t[1] - 54);
    }
    cx.restore();
  }

  function drawSight(t) {
    const left = Math.max(0, G.sightEnd - G.time) / 15;
    cx.strokeStyle = 'rgba(255,226,122,0.85)'; cx.lineWidth = 2.5; cx.lineCap = 'round';   // time left, around the tee
    cx.beginPath(); cx.arc(t[0], t[1], 36, -Math.PI / 2, -Math.PI / 2 + left * TAU); cx.stroke();
    const pts = G.sightPts, n = pts.length / 2;
    if (!G.drag || n < 2) return;
    cx.globalCompositeOperation = 'lighter';
    for (let i = 1; i < n; i++) {
      const x0 = pts[i * 2 - 2], y0 = pts[i * 2 - 1], x1 = pts[i * 2], y1 = pts[i * 2 + 1];
      if (x0 !== x0 || x1 !== x1) continue;
      const u = i / n, pulse = 0.5 + 0.5 * Math.sin(G.time * 6 - i * 0.15);
      cx.strokeStyle = `rgba(255,220,110,${(0.55 - u * 0.3) * (0.6 + 0.4 * pulse)})`;
      cx.lineWidth = 2.2;
      cx.beginPath(); cx.moveTo(x0, y0); cx.lineTo(x1, y1); cx.stroke();
    }
    cx.globalCompositeOperation = 'source-over';
    const res = G.sightRes;
    if (!res) return;
    if (res.end === 'goal') {
      const g = G.world.goal;
      cx.strokeStyle = 'rgba(255,230,140,0.95)'; cx.lineWidth = 3;
      cx.beginPath(); cx.arc(g.cx, g.cy, g.r + 8 + 3 * Math.sin(G.time * 8), 0, TAU); cx.stroke();
      cx.font = '700 18px Fredoka, ui-rounded, system-ui, sans-serif'; cx.textAlign = 'center'; cx.textBaseline = 'middle';
      cx.lineWidth = 4; cx.strokeStyle = 'rgba(5,4,20,0.85)';
      const txt = '\u2605'.repeat(res.stars) + '\u2606'.repeat(3 - res.stars), ty = g.cy + g.r + 26 > 620 ? g.cy - g.r - 22 : g.cy + g.r + 22;
      cx.strokeText(txt, g.cx, ty); cx.fillStyle = '#ffd84d'; cx.fillText(txt, g.cx, ty);
    } else {
      cx.strokeStyle = '#ff6a6a'; cx.lineWidth = 2.4;
      cx.beginPath(); cx.moveTo(res.x - 6, res.y - 6); cx.lineTo(res.x + 6, res.y + 6); cx.moveTo(res.x + 6, res.y - 6); cx.lineTo(res.x - 6, res.y + 6); cx.stroke();
    }
  }

  function drawDustLine() {
    const L = G.dustLine, e = G.time - L.t;
    if (e > 3) { G.dustLine = null; return; }
    const grow = Math.min(1, e / 0.5), a = e < 2.2 ? 1 : 1 - (e - 2.2) / 0.8, P2 = L.pts;
    cx.globalCompositeOperation = 'lighter';
    cx.strokeStyle = `rgba(255,226,140,${0.75 * a})`; cx.lineWidth = 1.8; cx.lineCap = 'round';
    cx.setLineDash([5, 4]); cx.lineDashOffset = -G.time * 20;
    const segs = (P2.length - 1) * grow;
    cx.beginPath(); cx.moveTo(P2[0].x, P2[0].y);
    for (let i = 1; i < P2.length && i - 1 < segs; i++) {
      const k = Math.min(1, segs - (i - 1));
      cx.lineTo(lerp(P2[i - 1].x, P2[i].x, k), lerp(P2[i - 1].y, P2[i].y, k));
    }
    cx.stroke(); cx.setLineDash([]); cx.lineDashOffset = 0;
    for (const p of P2) glow('255,216,77', p.x, p.y, 16, 0.8 * a);
    cx.globalCompositeOperation = 'source-over';
  }

  function drawTutorial(t) {
    const u = (G.time % 2.4) / 2.4;
    const m = u < 0.15 ? 0 : u < 0.65 ? (u - 0.15) / 0.5 : 1;
    const a = u < 0.1 ? u / 0.1 : u > 0.85 ? (1 - u) / 0.15 : 1;
    const fx = t[0] + 0, fy = t[1] + 10 + m * 60;
    cx.globalAlpha = a * 0.9;
    cx.setLineDash([4, 5]); cx.strokeStyle = '#ffffff'; cx.lineWidth = 2;
    cx.beginPath(); cx.moveTo(t[0], t[1] + 10); cx.lineTo(fx, fy); cx.stroke();
    cx.setLineDash([]);
    cx.fillStyle = 'rgba(255,255,255,0.25)'; cx.strokeStyle = '#fff';
    cx.beginPath(); cx.arc(fx, fy, 11, 0, TAU); cx.fill(); cx.stroke();
    if (m > 0.5) {
      cx.strokeStyle = 'rgba(125,249,255,0.9)'; cx.lineWidth = 3; cx.lineCap = 'round';
      const ay = t[1] - 34 - (m - 0.5) * 30;
      cx.beginPath(); cx.moveTo(t[0], t[1] - 26); cx.lineTo(t[0], ay); cx.moveTo(t[0] - 7, ay + 8); cx.lineTo(t[0], ay); cx.lineTo(t[0] + 7, ay + 8); cx.stroke();
    }
    cx.globalAlpha = 1;
  }

  function drawDemo() {
    drawTrail(demoTrail, trailById(save.trail));
    drawComet(G.cometX, G.cometY, 1);
  }

  function drawFx() {
    cx.globalCompositeOperation = 'lighter';
    for (const p of parts) {
      const a = p.life / p.max;
      cx.globalAlpha = a;
      cx.fillStyle = p.col;
      const s = p.size * (0.4 + 0.6 * a);
      cx.fillRect(p.x - s / 2, p.y - s / 2, s, s);
    }
    cx.globalAlpha = 1;
    for (const r of rings) {
      const u = r.t / r.max;
      cx.strokeStyle = `rgba(${r.rgb},${(1 - u) * 0.8})`;
      cx.lineWidth = r.w * (1 - u) + 0.5;
      cx.beginPath(); cx.arc(r.x, r.y, lerp(r.r0, r.r1, 1 - Math.pow(1 - u, 2)), 0, TAU); cx.stroke();
    }
    cx.globalCompositeOperation = 'source-over';
    cx.textAlign = 'center'; cx.textBaseline = 'middle';
    for (const p of pops) {
      const u = p.t / 1.1, sc = p.t < 0.15 ? easeBack(p.t / 0.15) : 1;
      cx.globalAlpha = u < 0.7 ? 1 : 1 - (u - 0.7) / 0.3;
      cx.font = `700 ${Math.round(16 * sc)}px Fredoka, ui-rounded, system-ui, sans-serif`;
      cx.lineWidth = 4; cx.strokeStyle = 'rgba(5,4,20,0.85)';
      const y = p.y - p.t * 26;
      cx.strokeText(p.text, p.x, y);
      cx.fillStyle = p.color; cx.fillText(p.text, p.x, y);
    }
    cx.globalAlpha = 1;
  }

  function drawIntro() {
    const t = G.introT;
    if (t > 1.5) return;
    const a = t < 0.2 ? t / 0.2 : Math.max(0, 1 - (t - 1.0) / 0.5);
    cx.globalAlpha = a;
    cx.textAlign = 'center'; cx.textBaseline = 'middle';
    const top = G.mode === 'daily' ? 'Daily #' + DY.dayNumber(G.def.daily) : G.mode === 'voyage' ? 'Voyage \u00b7 Course ' + (G.idx + 1)
      : G.mode === 'tour' ? 'Hole ' + (G.idx + 1) : G.mode === 'rush' ? 'Comet Rush \u00b7 Hole ' + (RU.run ? RU.run.h : '') : G.mode === 'pp' && PP.run ? ppCur().name + ' \u00b7 Hole ' + (PP.run.h + 1)
      : G.mode === 'bounty' ? 'Bounty \u00b7 Course ' + (G.idx + 1) : 'Course ' + (G.idx + 1);
    cx.font = '600 16px Fredoka, ui-rounded, system-ui, sans-serif';
    cx.fillStyle = '#a6add6'; cx.fillText(top, K.W / 2, 296);
    cx.font = '700 34px Fredoka, ui-rounded, system-ui, sans-serif';
    cx.lineWidth = 6; cx.strokeStyle = 'rgba(5,4,20,0.8)';
    cx.strokeText(G.def.name, K.W / 2, 326);
    cx.fillStyle = '#ffffff'; cx.fillText(G.def.name, K.W / 2, 326);
    cx.globalAlpha = 1;
  }

  function drawIndicator() {
    if (G.phase !== 'fly') return;
    const sx = OX + G.cometX * S, sy = OY + G.cometY * S, m = 18;
    if (sx > 0 && sx < W && sy > 0 && sy < H) return;
    const px = clamp(sx, m, W - m), py = clamp(sy, m + 50, H - m), a = Math.atan2(sy - py, sx - px);
    cx.setTransform(DPR, 0, 0, DPR, 0, 0);
    cx.translate(px, py); cx.rotate(a);
    cx.fillStyle = '#7df9ff';
    cx.beginPath(); cx.moveTo(10, 0); cx.lineTo(-6, -7); cx.lineTo(-6, 7); cx.closePath(); cx.fill();
  }

  // ---------------------------------------------------------------- DOM UI
  const SCREENS = { title: $('s-title'), levels: $('s-levels'), trails: $('s-trails'), daily: $('s-daily'), voyage: $('s-voyage'), tour: $('s-tour'),
    modes: $('s-modes'), rush: $('s-rush'), pp: $('s-pp'), bounty: $('s-bounty') };
  const LAB_PLAY = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.5v13l10.5-6.5z"/></svg>';
  const LAB_EDIT = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20l4.5-1 10-10-3.5-3.5-10 10z"/><path d="M13.5 6.5l3.5 3.5"/></svg>';
  const LOCK = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 10V7.5a5 5 0 0 1 10 0V10h1a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1zm2 0h6V7.5a3 3 0 0 0-6 0z"/></svg>';
  const starStr = n => '<b>' + '\u2605'.repeat(n) + '</b>' + '\u2605'.repeat(3 - n);
  const SOUND_ON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/></svg>';
  const SOUND_OFF = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor"/><path d="M16 9.5l5 5M21 9.5l-5 5"/></svg>';

  function showScreen(name) {
    G.screen = name;
    for (const k in SCREENS) SCREENS[k].hidden = k !== name;
    const play = name === 'play';
    $('hud').hidden = !play;
    if (!play && $('pause')) closePause();
    if (!play) { $('banner').hidden = true; $('win').hidden = true; $('hint').hidden = true; $('pp-pass').hidden = true; $('b-skip').hidden = true; G.drag = null; LAB.drag = null; }
    if (play && confetti.length) { confetti.length = 0; cfv.dirty = true; }
    const bty = play && G.mode === 'bounty';
    $('bbar').hidden = !bty; document.body.classList.toggle('bty', bty);
    labUI();
    if (name === 'title') buildTitle();
    else if (name === 'modes') buildModes();
    else if (name === 'rush') buildRush();
    else if (name === 'pp') buildPP();
    else if (name === 'bounty') buildBounty();
    else if (name === 'levels') buildLevels();
    else if (name === 'trails') buildTrails();
    else if (name === 'daily') buildDaily();
    else if (name === 'voyage') buildVoyage();
    else if (name === 'tour') buildTour();
  }
  function buildVoyage() {
    const v = save.voyage, last = VY.lastRun, run = VY.run;
    $('v-best').textContent = (v.best | 0) + (v.best === 1 ? ' course' : ' courses');
    $('v-over').hidden = !last;
    if (last) {
      $('v-score').textContent = last.score + (last.score === 1 ? ' course' : ' courses') + (last.best && last.score ? ' \u00b7 new best!' : '');
      $('v-detail').textContent = last.stars + ' \u2605 collected' + (last.perfect ? ', ' + last.perfect + ' perfect' : '') + '. Best ever: ' + (v.best | 0) + '.';
    }
    const b = $('v-play');
    b.disabled = VY.waitFor != null && !!run && !run.defs[VY.waitFor];
    b.textContent = b.disabled ? 'Charting a course\u2026' : last || run ? 'New voyage' : 'Start a voyage';
    $('v-resume').hidden = !run || run.over;
    if (run) $('v-resume').textContent = 'Continue: course ' + (run.n + 1) + ' \u00b7 ' + '\u2665'.repeat(run.lives);
    $('v-copy').hidden = !last;
    $('v-box').hidden = true; $('v-copymsg').hidden = true;
  }
  function copyVoyage() {
    const run = VY.lastRun;
    if (!run) return;
    const text = vyText(run);
    const fallback = () => {
      const b = $('v-box');
      b.value = text; b.hidden = false;
      $('v-copymsg').textContent = 'Copying is blocked here. Select the text above and copy it.';
      $('v-copymsg').hidden = false;
      try { b.focus(); b.select(); } catch (e) { /* ignore */ }
    };
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(() => toast('Result copied'), fallback);
      else fallback();
    } catch (e) { fallback(); }
  }

  function buildTitle() {
    const f = frontier();
    $('b-play-sub').textContent = 'Course ' + f + ' \u00b7 ' + LEVELS[f - 1].name;
    $('t-stars').textContent = totalStars() + ' / ' + LEVELS.length * 3;
    const vb = save.voyage.best | 0;
    $('b-voyage-sub').textContent = VY.run && !VY.run.over ? 'Voyage in progress: course ' + (VY.run.n + 1) : vb ? 'Endless courses \u00b7 best ' + vb : 'Endless new courses, 3 lives';
    const tg = TOURS.filter((t, i) => save.tour.best['c' + i] && save.tour.best['c' + i].m === 3).length;
    $('b-tour-sub').textContent = TR.run ? 'Round in progress: hole ' + (TR.run.h + 1) : tg ? 'Golf rounds \u00b7 ' + tg + ' of ' + TOURS.length + ' gold' : 'Nine holes against par';
    $('b-modes-sub').textContent = RU.run ? 'Comet Rush paused \u00b7 ' + fmtClock(RU.run.left) + ' left' : PP.run ? 'Pass & Play round waiting: hole ' + (PP.run.h + 1)
      : 'Comet Rush \u00b7 Pass & Play \u00b7 Bounties';
    soundIcon();
  }
  function buildModes() {
    const r = save.rush.best | 0, c = badgeCount();
    $('m-rush-sub').textContent = RU.run ? 'Paused: ' + fmtClock(RU.run.left) + ' left, ' + fmtNum(RU.run.score) + ' pts' : r ? 'Best ' + fmtNum(r) + ' points' : 'Set the first record';
    $('m-pp-sub').textContent = PP.run ? 'Round waiting: hole ' + (PP.run.h + 1) + ', ' + ppCur().name + '\u2019s turn' : save.pp.rounds ? save.pp.rounds + (save.pp.rounds === 1 ? ' round' : ' rounds') + ' played' : 'Grab a friend';
    $('m-bounty-sub').textContent = '\uD83C\uDFC5 ' + c.got + ' / ' + c.all + ' badges';
  }
  function soundIcon() {
    const b = $('b-sound');
    b.innerHTML = save.muted ? SOUND_OFF : SOUND_ON;
    b.setAttribute('aria-label', save.muted ? 'Sound off' : 'Sound on');
  }

  function buildLevels() {
    const fr = frontier(), nextId = LEVELS.every(l => (save.stars[l.id] | 0) > 0) ? -1 : fr;
    $('l-stars').textContent = totalStars() + ' / ' + LEVELS.length * 3;
    $('lv-list').innerHTML = WORLDS.map((w, wi) => {
      const ls = galaxyLevels(wi), C = CONST[wi], got = galaxyStars(wi), done = conDone(wi), th = THEMES[wi] || THEMES[0];
      const open = ls[0].id <= fr, left = ls.length * 3 - got;
      const lines = C.lines.map(([a, b]) => {
        const sa = save.stars[ls[a].id] | 0, sb = save.stars[ls[b].id] | 0;
        const cls = sa === 3 && sb === 3 ? ' gold' : sa && sb ? ' on' : '';
        return `<line class="ln${cls}" x1="${C.pts[a][0]}" y1="${C.pts[a][1]}" x2="${C.pts[b][0]}" y2="${C.pts[b][1]}"/>`;
      }).join('');
      const stars = ls.map((l, k) => {
        const s = save.stars[l.id] | 0, op = l.id <= fr, p = C.pts[k];
        return `<button class="ls${s === 3 ? ' done' : s ? ' lit' : ''}${l.id === nextId ? ' next' : ''}" style="left:${p[0]}%;top:${(p[1] / 64 * 100).toFixed(2)}%" data-i="${l.id - 1}"${op ? '' : ' disabled'} aria-label="Course ${l.id}, ${l.name}${op ? ', ' + s + ' stars' : ', locked'}">` +
          (op ? l.id : LOCK) + (op ? `<span class="pips">${starStr(s)}</span>` : '') + '</button>';
      }).join('');
      const con = done ? '\u2726 ' + C.name + ' is lit up' : C.name + ' \u00b7 ' + left + ' more \u2605 to light it';
      return `<div class="gal${done ? ' done' : ''}${open ? '' : ' locked'}" style="background:radial-gradient(110% 80% at 85% 0%,rgba(${th.neb[0]},.38),rgba(0,0,0,0) 62%),radial-gradient(90% 70% at 0% 100%,rgba(${th.neb[1]},.25),rgba(0,0,0,0) 60%),linear-gradient(165deg,${th.top},${th.bot})">` +
        `<h3>${w.name}<span>\u2605 ${got} / ${ls.length * 3}</span></h3><p class="sub">${w.sub}</p><p class="con">${con}</p>` +
        `<div class="map"><svg viewBox="0 0 100 64" preserveAspectRatio="none" aria-hidden="true">${lines}</svg>${stars}</div></div>`;
    }).join('');
    const nx = $('lv-list').querySelector('.ls.next');
    if (nx) requestAnimationFrame(() => { try { nx.closest('.gal').scrollIntoView({ block: 'center' }); } catch (e) { /* fine */ } });
  }

  function buildTrails() {
    $('tr-stars').textContent = totalStars() + ' / ' + LEVELS.length * 3;
    $('tr-list').innerHTML = TRAILS.map(t => {
      const open = trailOpen(t), sel = save.trail === t.id;
      const req = t.con != null ? 'Light up ' + CONST[t.con].name : t.daily ? 'Clear any Daily Course' : t.need ? '\u2605 ' + t.need + ' stars' : 'Starter trail';
      return `<button class="trail${sel ? ' sel' : ''}" data-t="${t.id}"${open ? '' : ' disabled'}>` +
        `<span class="sw" style="background:${trailCSS(t)}"></span><span class="nm">${t.name}<small>${open ? (sel ? 'Equipped' : 'Tap to equip') : req}</small></span>` +
        (open ? '' : LOCK) + '</button>';
    }).join('');
  }

  const EMO = { goal: '\u26F3', crash: '\u{1F4A5}', burn: '\u{1F525}', lost: '\u{1F300}', orbit: '\u{1F300}', abort: '\u21A9\uFE0F', zap: '\u26A1' };
  function shotLine(d) {
    let s = d.shots.map(o => EMO[o] || '\u00b7');
    if (s.length > 12) s = s.slice(0, 5).concat(['\u2026']).concat(s.slice(-6));
    return s.join('');
  }
  function dailyText() {
    const d = save.daily, n = d.shots.length;
    const res = d.cleared ? (n === 1 ? 'Hole in one!' : 'Holed in ' + n + ' shots') : n + ' shots, still orbiting';
    return 'Orbit Golf Daily #' + DY.dayNumber(d.key) + ' \u00b7 ' + dailyDef.name + '\n' + shotLine(d) + '\n' + res + ' ' +
      '\u2605'.repeat(d.stars | 0) + '\u2606'.repeat(3 - (d.stars | 0));
  }
  function buildDaily() {
    ensureDaily();
    const d = save.daily, n = d.shots.length;
    const [y, m, day] = d.key.split('-').map(Number);
    let dateTxt = d.key;
    try { dateTxt = new Date(y, m - 1, day).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' }); } catch (e) { /* keep iso */ }
    $('d-date').textContent = 'Daily #' + DY.dayNumber(d.key) + ' \u00b7 ' + dateTxt;
    $('d-name').textContent = dailyDef.name;
    $('d-shots').textContent = shotLine(d);
    $('d-status').textContent = d.cleared
      ? (n === 1 ? 'Hole in one! ' : 'Holed in ' + n + ' shots. ') + 'Best ' + '\u2605'.repeat(d.stars | 0) + '\u2606'.repeat(3 - (d.stars | 0))
      : n ? n + (n === 1 ? ' shot' : ' shots') + ' so far. Keep going.' : 'Not played yet today.';
    $('d-play').textContent = d.cleared ? 'Replay for stars' : n ? 'Keep trying' : "Play today's course";
    $('d-copy').hidden = !n;
    $('d-box').hidden = true; $('d-copymsg').hidden = true;
  }
  function copyResult() {
    const text = dailyText();
    const fallback = () => {
      if (G.screen !== 'daily') showScreen('daily');
      const b = $('d-box');
      b.value = text; b.hidden = false;
      $('d-copymsg').textContent = 'Copying is blocked here. Select the text above and copy it.';
      $('d-copymsg').hidden = false;
      try { b.focus(); b.select(); } catch (e) { /* ignore */ }
    };
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(() => toast('Result copied'), fallback);
      else fallback();
    } catch (e) { fallback(); }
  }

  function updateHUD() {
    if (!G.def) return;
    const npk = G.world.picks.length, got = G.flight && G.phase !== 'aim' ? G.flight.npick : 0;
    $('hud-title').textContent = G.mode === 'daily' ? 'Daily \u00b7 ' + G.def.name : G.mode === 'voyage' ? 'Voyage ' + (G.idx + 1) + ' \u00b7 ' + G.def.name : (G.idx + 1) + ' \u00b7 ' + G.def.name;
    if (G.mode === 'lab') {
      $('hud-title').textContent = 'Space Lab';
      $('hud-sub').textContent = LAB.build ? 'Building \u00b7 tap \u25B6 to fling' : 'Flinging \u00b7 tap \u270E to build';
      $('b-sight').hidden = true; $('b-ghost').hidden = true;
      return;
    }
    if (G.mode === 'tour') {
      const run = TR.run || TR.last;
      $('hud-title').textContent = 'Hole ' + (G.idx + 1) + ' \u00b7 ' + G.def.name;
      if (run) {
        const max = run.pars[G.idx] + 3, n = Math.min(max, G.attempts + (G.phase === 'aim' ? 1 : 0));
        $('hud-sub').textContent = (npk ? '\u2726 ' + got + '/' + npk + '  \u00b7  ' : '') + 'Par ' + run.pars[G.idx] + '  \u00b7  Shot ' + Math.max(1, n) + '/' + max + '  \u00b7  ' + fmtPar(tourTotal(run));
      }
      $('b-sight').hidden = true; $('b-ghost').hidden = true;
      return;
    }
    const skipOn = G.mode === 'rush' && !!RU.run && !RU.run.done && (G.phase === 'aim' || G.phase === 'fail') && RU.run.left > 0;
    $('b-skip').hidden = !skipOn;
    if (G.mode === 'rush' || G.mode === 'pp' || G.mode === 'bounty') { $('b-sight').hidden = true; $('b-ghost').hidden = true; }
    if (G.mode === 'rush') {
      const run = RU.run || RU.last;
      $('hud-title').textContent = 'Rush \u00b7 ' + G.def.name;
      if (run) {
        const low = run.left <= 15;
        $('hud-sub').innerHTML = '<span' + (low ? ' class="low"' : '') + '>\u23F1 ' + fmtClock(run.left) + '</span>  \u00b7  ' + fmtNum(run.score) + ' pts' +
          (run.combo > 1 ? '  \u00b7  \u00d7' + run.combo : '') + (npk ? '  \u00b7  \u2726 ' + got + '/' + npk : '');
      }
      return;
    }
    if (G.mode === 'pp') {
      const run = PP.run;
      if (run) {
        const p = ppCur(), n = Math.min(ppMax(), G.attempts + (G.phase === 'aim' ? 1 : 0));
        $('hud-title').textContent = p.name + ' \u00b7 Hole ' + (run.h + 1);
        $('hud-sub').textContent = 'Par ' + run.pars[run.h] + '  \u00b7  Shot ' + Math.max(1, n) + '/' + ppMax() + '  \u00b7  ' + fmtPar(ppTot(p, run)) + (npk ? '  \u00b7  \u2726 ' + got + '/' + npk : '');
      }
      return;
    }
    if (G.mode === 'bounty') {
      const id = G.def.id, n = (BT.list || []).length;
      $('hud-title').textContent = 'Bounty \u00b7 ' + G.def.name;
      $('hud-sub').textContent = '\uD83C\uDFC5 ' + popc((save.badges[id] | 0) & ((1 << n) - 1)) + '/' + n + '  \u00b7  Shot ' + Math.max(1, G.attempts + (G.phase === 'aim' ? 1 : 0)) + (npk ? '  \u00b7  \u2726 ' + got + '/' + npk : '');
      $('bbar').innerHTML = bbarHTML();
      return;
    }
    if (G.mode === 'voyage') {
      const run = VY.run || VY.lastRun, L = run ? Math.max(0, run.lives) : 0;
      $('hud-sub').innerHTML = '<span class="lives">' + '\u2665'.repeat(L) + '\u2661'.repeat(3 - L) + '</span>  \u00b7  ' +
        (npk ? '\u2726 ' + got + '/' + npk + '  \u00b7  ' : '') + (run ? run.stars : 0) + ' \u2605';
      $('b-sight').hidden = true; $('b-ghost').hidden = true;
      return;
    }
    const d = save.daily;
    const n = G.mode === 'daily' && d && !d.cleared
      ? d.shots.length + (G.phase === 'aim' || G.phase === 'fly' ? 1 : 0)
      : G.attempts + (G.phase === 'aim' ? 1 : 0);
    const shot = 'Shot ' + Math.max(1, n);
    $('hud-sub').textContent = (npk ? '\u2726 ' + got + '/' + npk + '  \u00b7  ' : '') + shot;
    // Star Sight appears once you have missed a course three times this visit
    const sb = $('b-sight'), show = G.mode === 'level' && !G.sightOn && (G.phase === 'aim' || G.phase === 'fail') && G.attempts >= 3;
    sb.hidden = !show;
    if (show) {
      $('sight-n').textContent = save.sight;
      sb.classList.toggle('ready', save.sight > 0);
      sb.classList.toggle('empty', save.sight <= 0);
      sb.setAttribute('aria-label', 'Star Sight, ' + save.sight + ' left');
    }
    // the Ghost demo appears after five misses
    const gb = $('b-ghost'), gshow = G.mode === 'level' && !G.demo && !!demoSol() && (G.phase === 'aim' || G.phase === 'fail') && G.attempts >= 5;
    gb.hidden = !gshow;
    if (gshow) {
      $('ghost-n').textContent = save.ghost;
      gb.classList.toggle('ready', save.ghost > 0);
      gb.classList.toggle('empty', save.ghost <= 0);
      gb.setAttribute('aria-label', 'Ghost demo, ' + save.ghost + ' left');
    }
  }
  function updateHint() {
    const h = $('hint');
    let text = '';
    if (G.phase === 'aim') {
      if (G.mode === 'level' && G.idx === 0 && G.attempts === 0) text = 'Drag back anywhere, then let go';
      else if (G.mode === 'voyage' && G.idx === 0 && G.attempts === 0) text = 'A miss costs a life. Three stars wins one back';
      else if (G.def.hint && G.attempts < 3) text = G.def.hint;
      else if (G.attempts === 1 && G.mode === 'daily') text = 'Your last path stays faint. Adjust and fire';
      if (G.sightOn) text = 'Star Sight is on: drag to see the whole path';
      else if (G.mode === 'level' && G.attempts >= 3 && !save.sightTip && save.sight > 0) text = 'Stuck? Tap the eye for Star Sight';
      if (G.mode === 'rush' && RU.run && RU.run.h === 1 && G.attempts === 0) text = 'A miss costs 5 s. Stuck? Skip for 10 s'
      if (G.mode === 'bounty') text = !save.btTip && G.attempts < 3 ? 'Tap a bounty above to see what it asks' : '';
      if (G.mode === 'lab') text = LAB.build && !LAB.used ? 'Pick a thing below, tap to place it. Tap it again to resize, drag to move' : '';
      if (G.demo && G.demo.phase === 'watch') text = 'Ghost demo: watch the winning shot';
      else if (G.demo && G.demo.phase === 'guide') text = G.world.isMoving ? 'Put your comet on the Ghost. Let go before the ring fills' : 'Drag until your comet sits on the Ghost';
      else if (G.mode === 'level' && G.attempts >= 5 && !save.ghostTip && save.ghost > 0 && demoSol()) text = 'Really stuck? The Ghost can show you the shot';
    } else if (G.phase === 'fly' && G.demoShot) text = 'Ghost demo: watch the winning shot';
    else if (G.phase === 'fly' && G.attempts <= 2 && G.mode === 'level' && G.idx < 2) text = 'Tap to retry at any time';
    h.textContent = text;
    h.hidden = !text;
  }

  function showBanner(text) {
    $('banner-t').textContent = text;
    const run = VY.run;
    const tr = TR.run;
    $('banner-s').textContent = G.mode === 'lab' ? 'Tap to fling again' : G.mode === 'tour' && tr ? (tr.over ? 'You score ' + tr.cards[tr.h] + ' \u00b7 tap for the next hole' : 'Shot ' + G.attempts + ' of ' + tourMax(tr.h) + ' \u00b7 tap to retry')
      : G.mode === 'rush' && RU.run ? (RU.run.left <= 0 ? 'Time is up' : '\u2212' + RUSH_MISS + ' s \u00b7 tap to retry')
      : G.mode === 'pp' && PP.run ? (PP.run.over ? ppCur().name + ' scores ' + ppCur().cards[PP.run.h] + ' \u00b7 tap to pass' : 'Shot ' + G.attempts + ' of ' + ppMax() + ' \u00b7 tap to retry')
      : G.mode !== 'voyage' || !run ? 'Tap to retry'
      : run.over ? 'Out of lives' : '\u2665 ' + run.lives + (run.lives === 1 ? ' life' : ' lives') + ' left \u00b7 tap to retry';
    const b = $('banner');
    b.hidden = false;
    b.classList.remove('show'); void b.offsetWidth; b.classList.add('show');
    $('hint').hidden = true;
  }

  function showWin(got, best, npk, npick, bres) {
    const n = got.filter(Boolean).length;
    const lbl = ['Holed', null, 'Skim'];
    for (let i = 0; i < 3; i++) { const sl = $('w-s' + i); sl.hidden = false; if (lbl[i]) sl.querySelector('span').textContent = lbl[i]; }
    $('w-title').textContent = n === 3 ? 'Perfect orbit!' : n === 2 ? 'Great shot!' : 'Holed out!';
    $('w-dust').textContent = npk ? 'Stardust ' + npick + '/' + npk : 'Stardust';
    for (let i = 0; i < 3; i++) $('w-s' + i).classList.remove('on');
    const d = save.daily, run = VY.run;
    $('w-retry').hidden = G.mode === 'voyage' || G.mode === 'tour' || G.mode === 'pp';
    const tr = TR.run;
    if (G.mode === 'tour' && tr) $('w-title').textContent = tourLabel(G.attempts, tr.pars[tr.h]);
    if (G.mode === 'pp' && PP.run) $('w-title').textContent = tourLabel(G.attempts, PP.run.pars[PP.run.h]);
    $('w-best').textContent = G.mode === 'pp' && PP.run ? ppCur().name + ' \u00b7 hole ' + (PP.run.h + 1) + ' of ' + PP.run.ids.length + ' \u00b7 total ' + fmtPar(ppTot(ppCur(), PP.run))
      : G.mode === 'tour' && tr ? 'Hole ' + (tr.h + 1) + ' of ' + tr.ids.length + ' \u00b7 total ' + fmtPar(tourTotal(tr))
      : G.mode === 'voyage' && run
      ? run.score + (run.score === 1 ? ' course' : ' courses') + ' cleared \u00b7 \u2665 ' + run.lives
      : G.mode === 'daily'
      ? (d.cleared ? 'Holed in ' + d.shots.length + (d.shots.length === 1 ? ' shot' : ' shots') + ' today' : '')
      : best > n ? 'Best: ' + '\u2605'.repeat(best) + '\u2606'.repeat(3 - best) : G.attempts === 1 ? 'First try!' : '';
    const next = $('w-next');
    if (G.mode === 'daily') next.textContent = 'Copy result';
    else if (G.mode === 'tour') next.textContent = tr && tr.h + 1 < tr.ids.length ? 'Next hole' : 'Scorecard';
    else if (G.mode === 'pp') next.textContent = ppNextLabel();
    else if (G.mode === 'bounty') next.textContent = 'Next bounty';
    else next.textContent = G.idx + 1 < LEVELS.length ? 'Next' : 'Finish';
    $('w-menu').setAttribute('aria-label', G.mode === 'tour' ? 'Tour screen' : G.mode === 'daily' ? 'Daily screen' : G.mode === 'voyage' ? 'Voyage screen' : G.mode === 'pp' ? 'Pass and Play screen' : G.mode === 'bounty' ? 'Bounty board' : 'Course list');
    $('win').hidden = false;
    $('hint').hidden = true;
    if (bres) {   // bounties: the three slots show this course's badges; new ones pop
      const list = BT.list || [];
      $('w-title').textContent = bres.fresh.length ? (bres.fresh.length === 1 ? 'Badge won!' : bres.fresh.length + ' badges won!') : bres.had === (1 << list.length) - 1 ? 'Holed out!' : 'Holed, but no badge';
      const m = save.badges[G.def.id] | 0;
      $('w-best').textContent = popc(m & ((1 << list.length) - 1)) + ' of ' + list.length + ' badges on this course' + (bres.fresh.length ? '' : ' \u00b7 try another way in');
      for (let i = 0; i < 3; i++) {
        const sl = $('w-s' + i), b = list[i];
        sl.hidden = !b;
        if (!b) continue;
        sl.querySelector('span').textContent = BDEF[b.type].nm;
        if ((bres.had & (1 << i))) sl.classList.add('on');
      }
      bres.fresh.forEach((k, j) => setTimeout(() => { if (G.phase !== 'win') return; $('w-s' + k).classList.add('on'); AU.play('star', j); buzz(8); }, 300 + j * 300));
      updateHUD();
      return;
    }
    got.forEach((on, i) => {
      if (!on) return;
      setTimeout(() => {
        if (G.phase !== 'win') return;
        $('w-s' + i).classList.add('on');
        AU.play('star', i); buzz(8);
      }, 260 + i * 260);
    });
    updateHUD();
  }

  let toastTimer = 0;
  const toastQ = [];
  function toast(text) {
    if (toastQ.indexOf(text) >= 0) return;
    toastQ.push(text);
    if (toastQ.length === 1) showToast();
  }
  function showToast() {
    const t = $('toast');
    document.body.classList.toggle('toasting', toastQ.length > 0);   // the hint steps aside while a toast shows
    if (!toastQ.length) { t.hidden = true; return; }
    t.textContent = toastQ[0]; t.hidden = false;
    t.style.animation = 'none'; void t.offsetWidth; t.style.animation = '';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toastQ.shift(); showToast(); }, 2200);
  }

  // the burger menu pauses instead of leaving: the course clock stops until you choose
  function openPause() {
    if (G.screen !== 'play') return;
    G.paused = true; G.drag = null; LAB.drag = null;
    const m = G.mode;
    if (!$('pp-pass').hidden) return;
    $('p-sub').textContent = m === 'rush' ? 'The clock is stopped. Leave and your rush waits on the Comet Rush screen.' : m === 'pp' ? 'Leave and your round waits on the Pass & Play screen.'
      : m === 'bounty' ? (BT.list || []).map(b => BDEF[b.type].ic + ' ' + BDEF[b.type].nm + ': ' + BDEF[b.type].d(b.p)).join('\n') : m === 'tour' ? 'Leave and your round waits on the Tour screen.' : m === 'voyage' ? 'Leave and your voyage waits on the Voyage screen.'
      : m === 'daily' ? 'Your shots today are kept.' : m === 'lab' ? 'Your Space Lab build is saved.' : (G.idx + 1) + ' \u00b7 ' + G.def.name;
    $('p-quit').textContent = m === 'rush' ? 'Comet Rush menu' : m === 'pp' ? 'Pass & Play menu' : m === 'bounty' ? 'Bounty board' : m === 'tour' ? 'Tour menu' : m === 'voyage' ? 'Voyage menu' : m === 'daily' ? 'Daily screen' : m === 'lab' ? 'Main menu' : 'Course list';
    $('p-retry').hidden = G.phase === 'win' || G.phase === 'sink' || (m === 'lab' && LAB.build);
    $('p-retry').textContent = G.phase === 'fly' ? 'Abandon this shot' : 'Restart shot';
    $('pause').hidden = false;
  }
  function closePause() { G.paused = false; $('pause').hidden = true; }
  function backFromPlay() { $('vy-wait').hidden = true; $('pp-pass').hidden = true; showScreen(G.mode === 'rush' ? 'rush' : G.mode === 'pp' ? 'pp' : G.mode === 'bounty' ? 'bounty' : G.mode === 'daily' ? 'daily' : G.mode === 'voyage' ? 'voyage' : G.mode === 'tour' ? 'tour' : G.mode === 'lab' ? 'title' : 'levels'); }

  function click(id, fn) {
    $(id).addEventListener('click', e => { AU.init(); AU.play('ui'); fn(e); });
  }
  click('b-play', () => startLevel(frontier() - 1));
  click('b-levels', () => showScreen('levels'));
  click('b-trails', () => showScreen('trails'));
  click('b-daily', () => showScreen('daily'));
  click('b-sound', () => { save.muted = !save.muted; AU.setMuted(save.muted); persist(); soundIcon(); });
  click('b-menu', openPause);
  click('p-resume', closePause);
  click('p-retry', () => { closePause(); abortShot(); });
  click('p-quit', () => { closePause(); backFromPlay(); });
  click('b-retry', abortShot);
  $('b-sight').addEventListener('click', () => { AU.init(); useSight(); });
  $('b-ghost').addEventListener('click', () => { AU.init(); useGhost(); });
  click('d-play', playDaily);
  click('b-voyage', () => showScreen('voyage'));
  click('b-tour', () => showScreen('tour'));
  click('b-lab-open', labOpen);
  click('b-lab', () => labMode(!LAB.build));
  click('lab-clear', () => { save.lab = labDefault(); save.lab.bodies = []; save.lab.picks = []; labRebuild(); labUI(); toast('Cleared: a fresh patch of space'); });
  click('lab-share', labShare);
  document.querySelectorAll('#lab-bar .lt').forEach(b => b.addEventListener('click', () => { AU.init(); AU.play('ui'); LAB.tool = b.dataset.t; labUI(); }));
  click('t-resume', () => { if (TR.run) tourHole(TR.run.h, true); });
  click('t-copy', copyTour);
  $('t-cups').addEventListener('click', e => {
    const b = e.target.closest('.cup');
    if (!b) return;
    AU.init(); AU.play('ui');
    const c = b.dataset.c;
    tourStart(c === 'wild' ? 'wild' : +c.slice(1));
  });
  click('v-play', () => { if (!$('v-play').disabled) vyStart(); });
  click('v-resume', () => { if (VY.run) vyGo(VY.run.n); });
  click('v-copy', copyVoyage);
  click('d-copy', copyResult);
  click('w-retry', resetShot);
  click('w-menu', backFromPlay);
  click('w-next', () => {
    if (G.mode === 'daily') { copyResult(); return; }
    if (G.mode === 'voyage') { if (VY.run) vyGo(VY.run.n + 1); else showScreen('voyage'); return; }
    if (G.mode === 'tour') { tourNext(); return; }
    if (G.mode === 'pp') { ppAdvance(); return; }
    if (G.mode === 'bounty') { bountyNext(G.idx); return; }
    if (G.idx + 1 < LEVELS.length) startLevel(G.idx + 1);
    else { toast('Every course cleared. Now chase the stars!'); showScreen('levels'); }
  });
  document.querySelectorAll('.b-back').forEach(b => b.addEventListener('click', () => {
    AU.play('ui');
    if (G.screen === 'pp') { ppReadInputs(); persist(); }
    showScreen(G.screen === 'rush' || G.screen === 'pp' || G.screen === 'bounty' ? 'modes' : 'title');
  }));
  click('b-modes', () => showScreen('modes'));
  click('m-rush', () => showScreen('rush'));
  click('m-pp', () => showScreen('pp'));
  click('m-bounty', () => showScreen('bounty'));
  click('r-play', rushStart);
  click('r-resume', rushResume);
  click('r-copy', () => { if (RU.last) copyText(rushText(RU.last), 'r-box', 'r-copymsg', 'Result copied'); });
  click('b-skip', rushSkip);
  click('pp-resume', () => { if (PP.run) ppTurn(true); });
  click('pp-again', () => ppStart('again'));
  click('pp-go', ppGo);
  click('pp-leave', () => { $('pp-pass').hidden = true; G.paused = false; backFromPlay(); });
  $('pp-n').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    AU.init(); AU.play('ui');
    ppReadInputs(); save.pp.n = +b.dataset.n; persist(); buildPP();
  });
  $('pp-names').addEventListener('change', () => { ppReadInputs(); persist(); });
  $('pp-names').addEventListener('keydown', e => { if (e.key === 'Enter') e.target.blur(); });
  $('pp-cups').addEventListener('click', e => {
    const b = e.target.closest('.cup');
    if (!b) return;
    AU.init(); AU.play('ui');
    const c = b.dataset.c;
    ppStart(c === 'wild' ? 'wild' : +c.slice(1));
  });
  click('bt-next', () => bountyNext(-1));
  $('bbar').addEventListener('click', e => {
    const c = e.target.closest('.chip'), b = c && BT.list && BT.list[+c.dataset.k];
    if (!b) return;
    AU.init(); AU.play('ui');
    if (!save.btTip) { save.btTip = true; persist(); updateHint(); }
    toastQ.length = 0; toast(BDEF[b.type].nm + ': ' + BDEF[b.type].d(b.p) + ((save.badges[G.def.id] | 0) & (1 << +c.dataset.k) ? ' \u2713' : ''));
  });
  $('bt-list').addEventListener('click', e => {
    const b = e.target.closest('.bt');
    if (!b || b.disabled) return;
    AU.init(); AU.play('ui');
    bountyPlay(+b.dataset.i);
  });
  $('lv-list').addEventListener('click', e => {
    const b = e.target.closest('.ls');
    if (!b || b.disabled) return;
    AU.init(); AU.play('ui');
    startLevel(+b.dataset.i);
  });
  $('tr-list').addEventListener('click', e => {
    const b = e.target.closest('.trail');
    if (!b || b.disabled) return;
    AU.init(); AU.play('ui');
    save.trail = b.dataset.t; persist(); buildTrails();
  });

  // ---------------------------------------------------------------- boot
  window.addEventListener('resize', resize);
  AU.setMuted(save.muted);
  resize();

  const hot = window.claude && window.claude.hot;
  if (hot && hot.snapshot) hot.snapshot(() => ({ screen: G.screen, mode: G.mode, idx: G.idx }));

  function start(data) {
    data = data || {};
    $('loading').hidden = true;
    if (data.screen === 'play' && data.mode === 'voyage') showScreen('voyage');
    else if (data.screen === 'play' && (data.mode === 'tour' || data.mode === 'lab')) showScreen(data.mode === 'tour' ? 'tour' : 'title');
    else if (data.screen === 'play' && (data.mode === 'rush' || data.mode === 'pp' || data.mode === 'bounty')) showScreen(data.mode);
    else if (data.screen === 'play') { if (data.mode === 'daily') playDaily(); else startLevel(data.idx | 0); }
    else showScreen(SCREENS[data.screen] ? data.screen : 'title');
    let fresh = 0;
    WORLDS.forEach((w, wi) => { if (conDone(wi) && save.cons.indexOf(wi) < 0) { save.cons.push(wi); fresh++; } });
    if (fresh) {
      persist();
      setTimeout(() => toast('Your stars lit up ' + fresh + (fresh > 1 ? ' constellations' : ' constellation') + '! New trails unlocked'), 700);
    }
    try {   // a shared Space Lab link opens straight into that layout
      const m = /#lab=([^&]+)/.exec(location.hash || '');
      if (m) { save.lab = labParse(decodeURIComponent(m[1])); persist(); history.replaceState(null, '', location.pathname + location.search); labOpen(); setTimeout(() => toast('A friend\u2019s Space Lab: fling away!'), 400); }
    } catch (e) { /* bad link: ignore */ }
    requestAnimationFrame(frame);
  }
  if (hot && hot.ready) hot.ready(start); else start((hot && hot.data) || {});

  // debugging and automated play-testing hook
  function advance(sec) {   // run the game forward without waiting for animation frames
    for (let t = 0; t < sec; t += 1 / 60) { G.time += 1 / 60; if (G.screen === 'play') updatePlay(1 / 60); if (VY.job) vyPump(20); updateFx(1 / 60); }
    render();
  }
  window.OrbitGolf = { G, VY, startLevel, playDaily, launch, resetShot, abortShot, advance, save, useSight, useGhost, SOL, TR, tourStart, tourNext, LAB, labOpen, labMode, labCode, labParse, showScreen, vyStart, vyPump,
    RU, rushStart, rushNext, rushSkip, rushResume, PP, ppStart, ppGo, ppAdvance, ppTurn, BT, BOUNTIES, BDEF, bountiesOf, bountyPlay, bountyNext, bountyVerify, simStats, badgeCount, confettiBurst };
})();
