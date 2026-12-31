/* Orbit Golf: drawing and effects for newer mechanics. Loaded after physics.js, before game.js.
   Register with window.OGMech: draws (fn(cx, world, flight|null, time, H)) and events ({ name: fn(ev, flight, H) }).
   H = { pop, burst, spawn, ring, play, buzz, shake, now, TAU, lerp, clamp } from game.js. */
(function (root) {
  const M = root.OGMech = root.OGMech || { draws: [], events: {} };
})(typeof self !== 'undefined' ? self : this);
