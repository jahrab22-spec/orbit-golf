/* Orbit Golf: the hand-made courses (1 to 36), joined with the forged ones from levels2.js (37 to 100)
   and the course agents' ones from levels3.js (101 to 200).
   Course is 360 x 640, y down. Angles in degrees, orbit speeds (w) in radians per second.
   Body kinds: planet (pulls, solid), sun (pulls hard, burns inside its glow), moon (small, usually orbits),
   rocks [x, y, r, mv] (no pull), belts (rings of rocks), fields (repulsors), worms (wormhole pairs),
   arcs (shield walls with a gap), picks (stardust).
   Jelly Nebula adds: jelly (round moon that bounces you), pads [x0, y0, x1, y1, r, bounce] (flat jelly walls),
   nebulae { x, y, r, d } (gas that slows you), pulsar (gravity that throbs; pw speed, pp phase). Every course is checked by tools/solve.js. */
(function (root, factory) {
  const need = f => { try { return require(f); } catch (e) { return null; } };
  const api = factory(root.OGLevels2 || (typeof require === 'function' ? require('./levels2.js') : null),
    root.OGLevels3 || (typeof require === 'function' ? need('./levels3.js') : null),
    root.OGLevels4 || (typeof require === 'function' ? need('./levels4.js') : null));
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.OGLevels = api;
})(typeof self !== 'undefined' ? self : this, function (more, more3, more4) {
  'use strict';

  function wall(y, x0, x1, r, step) {
    const out = [];
    for (let x = x0; x <= x1 + 0.1; x += step) out.push([x, y, r]);
    return out;
  }
  function column(x, y0, y1, r, step) {
    const out = [];
    for (let y = y0; y <= y1 + 0.1; y += step) out.push([x, y, r]);
    return out;
  }

  const worlds = [
    { name: 'First Light', sub: 'Gravity basics' },
    { name: 'Fire & Stone', sub: 'Suns, rocks and moons' },
    { name: 'Strange Space', sub: 'Wormholes, repulsors, shields' },
    { name: 'Deep Field', sub: 'Everything at once' },
    { name: 'Jelly Nebula', sub: 'Jelly moons, nebulae, pulsars' }
  ];

  const levels = [
    // ---------- World 1: First Light ----------
    {
      name: 'Hello, Comet', tee: [180, 570], goal: { x: 180, y: 130, r: 22, m: 1.6e6 },
      bodies: [{ k: 'planet', x: 214, y: 340, r: 18, m: 2e5, c: 'teal' }],
      picks: [[180, 420]],
      hint: 'Drag back anywhere, then let go'
    },
    {
      name: 'The Bend', tee: [180, 570], goal: { x: 180, y: 120 },
      bodies: [{ k: 'planet', x: 132, y: 340, r: 30, c: 'coral' }],
      picks: [[90, 326]],
      hint: 'Planets pull. Use the bend'
    },
    {
      name: 'Around', tee: [180, 570], goal: { x: 180, y: 110 },
      bodies: [{ k: 'planet', x: 180, y: 340, r: 34, c: 'lilac' }],
      picks: [[128, 340]],
      hint: 'Fly close past a planet for the Skim star'
    },
    {
      name: 'Hide and Seek', tee: [180, 580], goal: { x: 180, y: 150 },
      bodies: [{ k: 'planet', x: 180, y: 290, r: 40, c: 'sand' }],
      picks: [[128, 290]],
      hint: 'Let gravity swing you behind it'
    },
    {
      name: 'Needle', tee: [180, 570], goal: { x: 180, y: 110 },
      bodies: [
        { k: 'planet', x: 130, y: 330, r: 33, c: 'teal' },
        { k: 'planet', x: 230, y: 330, r: 33, c: 'coral' }
      ],
      picks: [[180, 330]],
      hint: 'Thread the gap'
    },
    {
      name: 'Hook Shot', tee: [70, 570], goal: { x: 292, y: 140 },
      bodies: [{ k: 'planet', x: 196, y: 300, r: 38, c: 'mint' }],
      picks: [[150, 274]]
    },
    {
      name: 'Boomerang', tee: [70, 580], goal: { x: 290, y: 580 },
      bodies: [
        { k: 'planet', x: 180, y: 250, r: 20, m: 8e6, c: 'rose' },
        { k: 'planet', x: 180, y: 646, r: 74, m: 3.2e6, c: 'sand' }
      ],
      picks: [[180, 214]],
      hint: 'Swing around and come back'
    },
    {
      name: 'Slalom', tee: [270, 580], goal: { x: 250, y: 105 },
      bodies: [
        { k: 'planet', x: 118, y: 462, r: 28, c: 'teal' },
        { k: 'planet', x: 244, y: 330, r: 28, c: 'coral' },
        { k: 'planet', x: 110, y: 205, r: 28, c: 'lilac' }
      ],
      picks: [[98, 372], [180, 250]]
    },

    // ---------- World 2: Fire & Stone ----------
    {
      name: 'Sunburn', tee: [180, 580], goal: { x: 180, y: 110 },
      bodies: [{ k: 'sun', x: 180, y: 330, r: 36 }],
      picks: [[116, 318]],
      hint: 'Suns burn. Keep out of the glow'
    },
    {
      name: 'Solar Sling', tee: [60, 580], goal: { x: 70, y: 130 },
      bodies: [{ k: 'sun', x: 220, y: 340, r: 30, burn: 12 }],
      rocks: wall(350, 12, 156, 12, 24),
      picks: [[268, 304]]
    },
    {
      name: 'Rock Garden', tee: [180, 580], goal: { x: 300, y: 150 },
      bodies: [
        { k: 'planet', x: 170, y: 220, r: 26, c: 'mint' },
        { k: 'planet', x: 268, y: 236, r: 14, c: 'rose' }
      ],
      rocks: wall(350, 16, 224, 13, 26).concat([[344, 350, 13]]),
      picks: [[290, 262]],
      hint: 'Rocks do not pull, but they hurt'
    },
    {
      name: 'Moonrise', tee: [180, 580], goal: { x: 180, y: 110 },
      bodies: [
        { k: 'planet', x: 180, y: 330, r: 30, c: 'teal' },
        { k: 'moon', r: 11, orb: { at: 0, r: 76, w: 1.1, p: 0 } }
      ],
      picks: [[256, 330]],
      hint: 'Moons move. Time your shot'
    },
    {
      name: 'Binary', tee: [180, 580], goal: { x: 180, y: 100 },
      bodies: [
        { k: 'planet', r: 24, c: 'coral', orb: { c: [180, 320], r: 64, w: 0.9, p: 0 } },
        { k: 'planet', r: 24, c: 'teal', orb: { c: [180, 320], r: 64, w: 0.9, p: 180 } }
      ],
      picks: [[180, 320]]
    },
    {
      name: 'Ring Road', tee: [180, 580], goal: { x: 180, y: 170 },
      bodies: [{ k: 'planet', x: 300, y: 430, r: 24, c: 'lilac' }],
      belts: [{ x: 180, y: 170, r: 72, n: 14, gap: 4, w: 0.8, rr: 10 }],
      picks: [[334, 425]],
      hint: 'Wait for the gap'
    },
    {
      name: 'Corona', tee: [180, 580], goal: { x: 300, y: 110 },
      bodies: [
        { k: 'sun', x: 170, y: 300, r: 30 },
        { k: 'moon', r: 12, orb: { at: 0, r: 88, w: -1.0, p: 90 } }
      ],
      picks: [[292, 300]]
    },
    {
      name: 'Shooting Gallery', tee: [180, 580], goal: { x: 180, y: 100 },
      bodies: [{ k: 'planet', x: 222, y: 172, r: 18, m: 7e5, c: 'sand' }],
      rocks: [
        [90, 455, 14, [80, 0, 1.5, 0]], [270, 455, 14, [80, 0, 1.5, 0]],
        [60, 330, 14, [-60, 0, 1.2, 0]], [180, 330, 14, [-60, 0, 1.2, 0]], [300, 330, 14, [-60, 0, 1.2, 0]],
        [120, 210, 14, [90, 0, 1.9, 90]], [240, 210, 14, [90, 0, 1.9, 90]]
      ],
      picks: [[180, 270]]
    },

    // ---------- World 3: Strange Space ----------
    {
      name: 'Wormhole', tee: [180, 580], goal: { x: 190, y: 100 },
      bodies: [{ k: 'planet', x: 150, y: 500, r: 16, c: 'lilac' }],
      rocks: wall(330, 12, 348, 12, 24),
      worms: [[90, 460, 270, 200]],
      picks: [[250, 172]],
      hint: 'Wormholes keep your speed and direction'
    },
    {
      name: 'Bumper', tee: [250, 580], goal: { x: 250, y: 110 },
      bodies: [{ k: 'planet', x: 200, y: 470, r: 20, c: 'mint' }],
      rocks: wall(330, 190, 348, 12, 24),
      fields: [{ x: 110, y: 330, r: 85, s: 1800 }],
      picks: [[160, 304]],
      hint: 'Repulsors push you away. Bounce around the wall'
    },
    {
      name: 'Deflector', tee: [180, 580], goal: { x: 180, y: 140 },
      bodies: [
        { k: 'planet', x: 60, y: 210, r: 26, c: 'coral' },
        { k: 'planet', x: 300, y: 210, r: 26, c: 'teal' }
      ],
      fields: [{ x: 180, y: 320, r: 72, s: 2600 }],
      picks: [[38, 380]]
    },
    {
      name: 'Portal Hook', tee: [120, 580], goal: { x: 218, y: 150 },
      bodies: [{ k: 'planet', x: 150, y: 160, r: 28, c: 'sand' }],
      rocks: wall(390, 12, 348, 12, 24),
      worms: [[280, 470, 60, 300]],
      picks: [[128, 242]]
    },
    {
      name: 'Shielded', tee: [180, 580], goal: { x: 110, y: 280 },
      bodies: [{ k: 'planet', x: 250, y: 380, r: 30, c: 'lilac' }],
      arcs: [{ at: 'goal', r: 42, th: 8, gap: [0, 80] }],
      picks: [[288, 440]],
      hint: 'Shields block. Curve in through the gap'
    },
    {
      name: 'Turnstile', tee: [180, 580], goal: { x: 180, y: 180 },
      bodies: [
        { k: 'planet', x: 76, y: 360, r: 24, c: 'teal' },
        { k: 'planet', x: 292, y: 420, r: 22, c: 'coral' }
      ],
      arcs: [{ at: 'goal', r: 44, th: 8, gap: [90, 80], spin: 1.3 }],
      picks: [[46, 336]],
      hint: 'Wait for the gate to come round'
    },
    {
      name: 'Hot Bumper', tee: [300, 580], goal: { x: 64, y: 110 },
      bodies: [{ k: 'sun', x: 120, y: 320, r: 28 }],
      fields: [{ x: 290, y: 250, r: 72, s: 2600 }],
      picks: [[54, 290]]
    },
    {
      name: 'Double Portal', tee: [180, 580], goal: { x: 210, y: 120 },
      bodies: [{ k: 'planet', x: 180, y: 300, r: 20, c: 'mint' }],
      rocks: wall(430, 12, 348, 12, 24).concat(wall(250, 12, 348, 12, 24)),
      worms: [[90, 500, 280, 380], [200, 310, 300, 200]],
      picks: [[118, 531], [241, 344]]
    },

    // ---------- World 4: Deep Field ----------
    {
      name: 'Carousel', tee: [180, 580], goal: { x: 180, y: 250, m: 9e5, orb: { at: 0, r: 84, w: 0.7, p: 0 } },
      bodies: [{ k: 'planet', x: 180, y: 250, r: 28, c: 'coral' }],
      picks: [[229, 440]],
      hint: 'The hole is moving. Lead your shot'
    },
    {
      name: 'Gauntlet', tee: [180, 580], goal: { x: 180, y: 140 },
      bodies: [{ k: 'sun', x: 180, y: 390, r: 28 }],
      belts: [{ x: 180, y: 140, r: 60, n: 12, gap: 3, w: -1.0, rr: 9 }],
      picks: [[124, 396]]
    },
    {
      name: 'Lock and Key', tee: [180, 580], goal: { x: 180, y: 150 },
      bodies: [
        { k: 'planet', r: 22, c: 'teal', orb: { c: [180, 360], r: 58, w: 1.0, p: 0 } },
        { k: 'planet', r: 22, c: 'sand', orb: { c: [180, 360], r: 58, w: 1.0, p: 180 } }
      ],
      arcs: [{ at: 'goal', r: 40, th: 8, gap: [90, 76] }],
      picks: [[180, 360]]
    },
    {
      name: 'Pinball', tee: [60, 580], goal: { x: 300, y: 120 },
      bodies: [
        { k: 'planet', x: 180, y: 240, r: 30, c: 'lilac' },
        { k: 'planet', x: 70, y: 300, r: 22, c: 'mint' }
      ],
      fields: [{ x: 300, y: 420, r: 70, s: 2800 }, { x: 60, y: 140, r: 64, s: 2800 }],
      rocks: wall(470, 100, 200, 12, 25),
      picks: [[34, 320], [160, 162]]
    },
    {
      name: 'Grand Tour', tee: [70, 580], goal: { x: 290, y: 300, m: 2.2e6, r: 20 },
      bodies: [{ k: 'sun', x: 190, y: 200, r: 26, burn: 12 }],
      rocks: column(180, 252, 640, 12, 24).concat(wall(340, 12, 168, 12, 24)),
      worms: [[100, 450, 60, 220]],
      picks: [[95, 186], [250, 191]],
      hint: 'Out through the portal, then ride over the sun'
    },
    {
      name: 'Event Horizon', tee: [180, 590], goal: { x: 180, y: 170, m: 2.6e6 },
      bodies: [
        { k: 'sun', x: 90, y: 300, r: 24, burn: 12 },
        { k: 'planet', x: 280, y: 420, r: 24, c: 'coral' }
      ],
      arcs: [{ at: 'goal', r: 40, th: 8, gap: [90, 70], spin: 0.9 }],
      picks: [[88, 499], [33, 337]],
      hint: 'The last hole pulls hard. Ride it in'
    },

    // ---------- World 5: Jelly Nebula ----------
    {
      name: 'Boing!', tee: [90, 590], goal: { x: 120, y: 130, r: 22, m: 2.2e6 },
      bodies: [{ k: 'moon', x: 230, y: 180, r: 10 }],
      pads: [[340, 180, 340, 480, 12, 1]],
      rocks: wall(350, 12, 204, 12, 24),
      picks: [[285, 225]],
      hint: 'Jelly moons bounce you. Bank it off the wall'
    },
    {
      name: 'Fog Bank', tee: [180, 590], goal: { x: 180, y: 110 },
      bodies: [{ k: 'sun', x: 180, y: 340, r: 26, burn: 12 }],
      nebulae: [{ x: 180, y: 120, r: 90, d: 2.5 }],
      picks: [[225, 315]],
      hint: 'Nebulae slow you down. Let the fog catch you'
    },
    {
      name: 'Bubble Bath', tee: [180, 590], goal: { x: 290, y: 130 },
      bodies: [
        { k: 'planet', x: 70, y: 420, r: 18, c: 'ice' },
        { k: 'jelly', x: 180, y: 300, r: 26 }, { k: 'jelly', x: 100, y: 220, r: 18 }, { k: 'jelly', x: 260, y: 220, r: 18 }
      ],
      nebulae: [{ x: 180, y: 260, r: 150, d: 1.5 }],
      picks: [[120, 285]]
    },
    {
      name: 'Lighthouse', tee: [180, 590], goal: { x: 180, y: 110 },
      bodies: [{ k: 'pulsar', x: 205, y: 340, m: 2.4e6, pw: 1.6 }],
      picks: [[228, 340]],
      hint: 'Pulsars pull hard when they flash, then let go'
    },
    {
      name: 'Heartbeat', tee: [180, 590], goal: { x: 180, y: 110 },
      bodies: [
        { k: 'pulsar', x: 110, y: 340, m: 2.4e6, pw: 1.4, pp: 0 },
        { k: 'pulsar', x: 250, y: 340, m: 2.4e6, pw: 1.4, pp: 180 }
      ],
      rocks: column(180, 260, 400, 12, 24),
      picks: [[140, 300]],
      hint: 'They take turns. Feel the beat'
    },
    {
      name: 'Supernova', tee: [260, 590], goal: { x: 290, y: 120 },
      bodies: [
        { k: 'sun', x: 250, y: 440, r: 22, burn: 12 },
        { k: 'pulsar', x: 190, y: 210, m: 2e6, pw: 1.3 }
      ],
      pads: [[16, 140, 16, 470, 12, 1]],
      rocks: wall(320, 140, 348, 12, 24),
      nebulae: [{ x: 285, y: 130, r: 90, d: 2 }],
      picks: [[60, 370], [150, 225]]
    }
  ];

  const SIZES = [8, 8, 8, 6, 6];   // courses per galaxy
  [more, more3, more4].forEach(m => {   // 37-100 levels2.js (forged), 101-200 levels3.js and 201+ levels4.js (course agents)
    if (!m) return;
    worlds.push(...m.worlds);
    levels.push(...m.levels);
    SIZES.push(...m.sizes);
  });
  levels.forEach((l, i) => {
    l.id = i + 1;
    let w = 0, n = i;
    while (w < SIZES.length - 1 && n >= SIZES[w]) n -= SIZES[w++];
    l.world = w;
  });
  return { worlds, levels };
});
