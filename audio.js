/* Orbit Golf sound: every effect is synthesized with WebAudio, no audio files.
   The context is created on the first tap (browsers only allow audio after a gesture). */
(function () {
  'use strict';
  const S = { ctx: null, out: null, noise: null, muted: false };

  function init() {
    try {
      if (S.ctx) { if (S.ctx.state === 'suspended') S.ctx.resume().catch(() => {}); return; }
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const ctx = new AC();
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -14; comp.ratio.value = 4;
      const out = ctx.createGain();
      out.gain.value = S.muted ? 0 : 0.55;
      out.connect(comp); comp.connect(ctx.destination);
      const len = ctx.sampleRate;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      S.ctx = ctx; S.out = out; S.noise = buf;
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    } catch (e) { S.ctx = null; }
  }

  function ok() { return S.ctx && !S.muted && S.ctx.state === 'running'; }

  function env(g, t, a, peak, dec) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + dec);
  }

  function tone(type, f0, f1, dur, vol, delay, attack) {
    if (!ok()) return;
    const c = S.ctx, t = c.currentTime + (delay || 0);
    const o = c.createOscillator(), g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    if (f1 && f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    env(g, t, attack || 0.005, vol, dur);
    o.connect(g); g.connect(S.out);
    o.start(t); o.stop(t + dur + 0.05);
  }

  function noise(filter, f0, f1, dur, vol, delay, q) {
    if (!ok()) return;
    const c = S.ctx, t = c.currentTime + (delay || 0);
    const src = c.createBufferSource(), bf = c.createBiquadFilter(), g = c.createGain();
    src.buffer = S.noise;
    bf.type = filter; bf.Q.value = q || 1;
    bf.frequency.setValueAtTime(f0, t);
    if (f1 && f1 !== f0) bf.frequency.exponentialRampToValueAtTime(f1, t + dur);
    env(g, t, 0.01, vol, dur);
    src.connect(bf); bf.connect(g); g.connect(S.out);
    src.start(t, Math.random() * 0.5); src.stop(t + dur + 0.05);
  }

  const PENTA = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21];
  const note = n => 523.25 * Math.pow(2, n / 12);

  const sfx = {
    tick(p) { tone('triangle', 300 + p * 700, 0, 0.04, 0.05); },
    launch(p) {
      noise('bandpass', 400, 2400 + p * 2000, 0.35, 0.22 + p * 0.2, 0, 1.4);
      tone('sine', 180, 60, 0.18, 0.25);
      tone('triangle', 440 + p * 300, 880 + p * 500, 0.12, 0.07);
    },
    skim() {
      tone('sine', 1100, 2200, 0.16, 0.12);
      tone('triangle', 1650, 3300, 0.12, 0.05, 0.04);
    },
    pick(n) {
      const k = PENTA[Math.min(n, PENTA.length - 1)] + 7;
      tone('triangle', note(k), 0, 0.25, 0.14);
      tone('sine', note(k + 12), 0, 0.3, 0.06, 0.05);
    },
    crash() {
      noise('lowpass', 1800, 120, 0.55, 0.6);
      tone('sine', 140, 38, 0.4, 0.5);
    },
    burn() {
      noise('highpass', 3000, 900, 0.6, 0.35);
      noise('lowpass', 900, 100, 0.5, 0.35);
      tone('sawtooth', 220, 55, 0.4, 0.08);
    },
    lost() {
      tone('triangle', 392, 370, 0.22, 0.1);
      tone('triangle', 311, 262, 0.4, 0.1, 0.2);
    },
    worm() {
      tone('sine', 300, 1400, 0.22, 0.16);
      tone('sine', 1400, 500, 0.25, 0.12, 0.2);
      noise('bandpass', 2000, 600, 0.4, 0.08, 0, 6);
    },
    field() {
      tone('sine', 260, 620, 0.16, 0.16);
      tone('square', 520, 1240, 0.08, 0.03);
    },
    goal() {
      tone('sine', 900, 160, 0.55, 0.2);
      noise('bandpass', 2500, 300, 0.55, 0.12, 0, 3);
      [0, 4, 7, 12].forEach((n, i) => tone('triangle', note(n), 0, 0.5, 0.12, 0.45 + i * 0.07));
    },
    star(i) {
      tone('triangle', note(12 + i * 4), 0, 0.5, 0.16);
      tone('sine', note(24 + i * 4), 0, 0.6, 0.06, 0.02);
    },
    bounce(v) {   // a jelly boing: a quick pitch wobble, brighter for harder hits
      const k = Math.min(1, (v || 100) / 400);
      tone('sine', 220 + k * 160, 520 + k * 300, 0.09, 0.14 + k * 0.1);
      tone('sine', 520 + k * 300, 300 + k * 120, 0.16, 0.1, 0.08);
      tone('triangle', 880 + k * 400, 0, 0.05, 0.03);
    },
    neb() { noise('lowpass', 500, 1600, 0.5, 0.12, 0, 0.8); tone('sine', 330, 247, 0.5, 0.04, 0, 0.12); },
    sight() {
      [7, 12, 16, 19, 24].forEach((n, i) => tone('sine', note(n), 0, 0.5, 0.06, i * 0.05, 0.02));
      noise('highpass', 5000, 9000, 0.6, 0.05);
    },
    constellation() {
      [0, 4, 7, 11, 14, 19].forEach((n, i) => {
        tone('triangle', note(n + 12), 0, 0.7, 0.09, i * 0.09);
        tone('sine', note(n + 24), 0, 0.8, 0.035, i * 0.09 + 0.02);
      });
    },
    key() {   // a key caught: a bright two-note jingle and a lock clunk
      tone('triangle', note(12), 0, 0.12, 0.12); tone('triangle', note(19), 0, 0.3, 0.12, 0.07);
      tone('sine', note(31), 0, 0.3, 0.04, 0.09);
      noise('bandpass', 1800, 900, 0.08, 0.1, 0.16, 4);
    },
    gateoff() { tone('sawtooth', 900, 120, 0.25, 0.05); noise('highpass', 6000, 2000, 0.2, 0.05); },
    zap() {
      tone('sawtooth', 1800, 90, 0.3, 0.14);
      tone('square', 2400, 200, 0.18, 0.05, 0.02);
      noise('highpass', 4000, 800, 0.35, 0.22);
    },
    boost() {   // whoosh up
      noise('bandpass', 500, 4200, 0.35, 0.3, 0, 2);
      tone('sine', 220, 880, 0.25, 0.14);
      tone('triangle', 440, 1320, 0.2, 0.05, 0.05);
    },
    flip() {   // a gravity switch: a relay clunk, then the pitch turns over
      noise('bandpass', 1400, 500, 0.08, 0.14, 0, 3);
      tone('square', 330, 660, 0.08, 0.04, 0.01);
      tone('sine', 700, 240, 0.32, 0.13, 0.07);
      tone('triangle', note(7), note(19), 0.24, 0.06, 0.12);
    },
    ghost() {   // the Ghost: a soft rising and falling wooo
      tone('sine', 300, 620, 0.45, 0.07);
      tone('sine', 620, 320, 0.55, 0.05, 0.4);
      tone('triangle', note(12), note(19), 0.3, 0.035, 0.12);
    },
    hook() {   // a hook post catches: a springy twang that winds up
      tone('triangle', 330, 990, 0.2, 0.12);
      tone('sine', 165, 495, 0.24, 0.1, 0.02);
      noise('bandpass', 3200, 1300, 0.12, 0.06, 0, 5);
    },
    phase() {   // phase ring: a shimmering detuned chord that slides up and thins out
      [0, 7, 12].forEach((n, i) => { tone('sine', note(n), note(n + 5), 0.5, 0.06, i * 0.03, 0.04); tone('sine', note(n) * 1.012, note(n + 5) * 1.012, 0.5, 0.04, i * 0.03, 0.04); });
      noise('highpass', 6000, 3000, 0.4, 0.04);
    },
    phaseoff() { tone('triangle', note(12), note(0), 0.18, 0.07); noise('bandpass', 900, 400, 0.08, 0.06, 0.02, 3); },
    overdrive() {   // speed gate x2: a revving zip up
      tone('sawtooth', 180, 1400, 0.22, 0.06);
      tone('square', 360, 2000, 0.16, 0.025, 0.03);
      noise('bandpass', 800, 6000, 0.25, 0.18, 0, 2);
    },
    brake() {   // speed gate x0.5: a soft air-brake sigh down
      tone('sawtooth', 700, 160, 0.3, 0.05);
      noise('lowpass', 3000, 300, 0.35, 0.16, 0, 0.8);
    },
    cannonload() {   // into the barrel: a hollow clunk and a ratchet
      tone('sine', 220, 110, 0.12, 0.18);
      noise('bandpass', 600, 300, 0.1, 0.12, 0, 4);
      [0, 1, 2].forEach(i => noise('bandpass', 2500 + i * 400, 2000, 0.03, 0.05, 0.1 + i * 0.08, 8));
    },
    cannon() {   // fire: a thump and a whoosh
      tone('sine', 120, 40, 0.35, 0.45);
      noise('lowpass', 2400, 200, 0.4, 0.4);
      noise('bandpass', 600, 3500, 0.3, 0.12, 0.03, 1.5);
    },
    life() { tone('triangle', note(7), note(12), 0.2, 0.1); tone('sine', note(19), 0, 0.4, 0.06, 0.12); },
    gameover() { [7, 4, 0, -5].forEach((n, i) => tone('triangle', note(n), 0, 0.45, 0.1, i * 0.16)); },
    ui() { tone('triangle', 660, 520, 0.06, 0.07); },
    unlock() { [0, 7, 12, 16, 19].forEach((n, i) => tone('triangle', note(n), 0, 0.4, 0.1, i * 0.06)); }
  };

  function play(name, a) { try { if (sfx[name]) sfx[name](a); } catch (e) { /* sound is optional */ } }
  function setMuted(m) {
    S.muted = !!m;
    try { if (S.out) S.out.gain.setTargetAtTime(S.muted ? 0 : 0.55, S.ctx.currentTime, 0.02); } catch (e) {}
  }

  window.OGAudio = { init, play, setMuted, get muted() { return S.muted; } };
})();
