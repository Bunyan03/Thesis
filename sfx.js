// Procedural Tron-style sound for FORK.
// Uses Web Audio API — no assets, works offline. All sounds are synthesized
// at call time: detuned sawtooth drone for ambient, and short envelope-shaped
// oscillator bursts for action SFX.
//
// Public API (window.sfx):
//   sfx.startAmbient()   start the looping background drone
//   sfx.stopAmbient()
//   sfx.select()         generic dwell-confirm chirp
//   sfx.transact()       downward glass sweep
//   sfx.corrupt()        dissonant glitch buzz
//   sfx.secure()         ascending triad (resolved)
//   sfx.mint()           metallic coin chime
//   sfx.vote()           crisp digital blip
//   sfx.puzzleWin()      rising arp
//   sfx.puzzleFail()     minor thud
//   sfx.toggleMute()
(function () {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) { window.sfx = stubbed(); return; }

  let ctx = null;
  let master, ambientBus, sfxBus, delay, delayFb, delayWet;
  let muted = localStorage.getItem('sfx_muted') === '1';
  let ambient = { started: false, nodes: [] };

  function ensureCtx() {
    if (ctx) return ctx;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.85;
    master.connect(ctx.destination);

    // Shared "space": a short feedback delay used by SFX for Tron-ish depth.
    delay = ctx.createDelay(1.0);
    delay.delayTime.value = 0.22;
    delayFb = ctx.createGain();
    delayFb.gain.value = 0.32;
    delayWet = ctx.createGain();
    delayWet.gain.value = 0.35;
    delay.connect(delayFb);
    delayFb.connect(delay);
    delay.connect(delayWet);
    delayWet.connect(master);

    ambientBus = ctx.createGain();
    ambientBus.gain.value = 0.18;
    ambientBus.connect(master);

    sfxBus = ctx.createGain();
    sfxBus.gain.value = 0.9;
    sfxBus.connect(master);
    sfxBus.connect(delay); // feed SFX into the delay line too
    return ctx;
  }

  // --- Ambient drone: detuned saws through LFO-swept lowpass + shimmer ---
  function startAmbient() {
    ensureCtx();
    if (ambient.started) return;
    ambient.started = true;

    const now = ctx.currentTime;

    // Bass drone: three detuned saws, filtered
    const filt = ctx.createBiquadFilter();
    filt.type = 'lowpass';
    filt.frequency.value = 420;
    filt.Q.value = 3;

    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.07;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 180;
    lfo.connect(lfoGain);
    lfoGain.connect(filt.frequency);
    lfo.start(now);

    const droneG = ctx.createGain();
    droneG.gain.value = 0.9;
    filt.connect(droneG);
    droneG.connect(ambientBus);

    [55, 55.27, 82.5].forEach((freq) => {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = freq;
      o.connect(filt);
      o.start(now);
      ambient.nodes.push(o);
    });
    ambient.nodes.push(lfo, lfoGain, filt, droneG);

    // High shimmer: bandpass-swept sine
    const shimFilt = ctx.createBiquadFilter();
    shimFilt.type = 'bandpass';
    shimFilt.frequency.value = 1800;
    shimFilt.Q.value = 8;
    const shimLfo = ctx.createOscillator();
    shimLfo.frequency.value = 0.11;
    const shimLfoG = ctx.createGain();
    shimLfoG.gain.value = 900;
    shimLfo.connect(shimLfoG);
    shimLfoG.connect(shimFilt.frequency);
    shimLfo.start(now);

    const shimO = ctx.createOscillator();
    shimO.type = 'sawtooth';
    shimO.frequency.value = 220;
    const shimG = ctx.createGain();
    shimG.gain.value = 0.22;
    shimO.connect(shimFilt);
    shimFilt.connect(shimG);
    shimG.connect(ambientBus);
    shimG.connect(delay);
    shimO.start(now);
    ambient.nodes.push(shimFilt, shimLfo, shimLfoG, shimO, shimG);
  }

  function stopAmbient() {
    if (!ambient.started) return;
    ambient.nodes.forEach(n => { try { n.stop && n.stop(); } catch (_) {} try { n.disconnect && n.disconnect(); } catch (_) {} });
    ambient.nodes = [];
    ambient.started = false;
  }

  // --- Utility: play a single tone with ADSR envelope ---
  function tone(opts) {
    ensureCtx();
    const {
      freq = 440, type = 'sine',
      attack = 0.005, decay = 0.08, sustain = 0.0, release = 0.12,
      dur = 0.18, vol = 0.4, detune = 0,
      filter = null, sweepTo = null, sweepDur = null,
      delaySend = 0.5,
    } = opts;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    osc.detune.value = detune;
    if (sweepTo != null) {
      const sd = sweepDur != null ? sweepDur : dur;
      osc.frequency.exponentialRampToValueAtTime(Math.max(1, sweepTo), now + sd);
    }

    let out = osc;
    if (filter) {
      const f = ctx.createBiquadFilter();
      f.type = filter.type || 'lowpass';
      f.frequency.value = filter.freq || 1200;
      f.Q.value = filter.Q != null ? filter.Q : 1;
      out.connect(f);
      out = f;
    }

    const g = ctx.createGain();
    g.gain.setValueAtTime(0, now);
    g.gain.linearRampToValueAtTime(vol, now + attack);
    g.gain.linearRampToValueAtTime(sustain * vol, now + attack + decay);
    g.gain.setValueAtTime(sustain * vol, now + attack + decay + dur);
    g.gain.linearRampToValueAtTime(0, now + attack + decay + dur + release);

    out.connect(g);
    g.connect(sfxBus);
    // Delay send
    const dSend = ctx.createGain();
    dSend.gain.value = delaySend;
    g.connect(dSend);
    dSend.connect(delay);

    osc.start(now);
    osc.stop(now + attack + decay + dur + release + 0.05);
  }

  function noiseBurst(opts) {
    ensureCtx();
    const { dur = 0.12, vol = 0.3, filter = { type: 'bandpass', freq: 1400, Q: 8 }, delaySend = 0.3 } = opts || {};
    const now = ctx.currentTime;
    const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * dur), ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const f = ctx.createBiquadFilter();
    f.type = filter.type; f.frequency.value = filter.freq; f.Q.value = filter.Q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    src.connect(f); f.connect(g); g.connect(sfxBus);
    const d = ctx.createGain(); d.gain.value = delaySend;
    g.connect(d); d.connect(delay);
    src.start(now);
  }

  // --- SFX presets ---
  function select() {
    // quick ascending blip with filter
    tone({ freq: 880, sweepTo: 1760, type: 'square', dur: 0.08, release: 0.12, vol: 0.25,
           filter: { type: 'lowpass', freq: 3000, Q: 6 } });
  }
  function transact() {
    // glassy downward sweep + noise tail
    tone({ freq: 1400, sweepTo: 220, type: 'sine', dur: 0.35, release: 0.25, vol: 0.35,
           filter: { type: 'lowpass', freq: 3000, Q: 1 }, delaySend: 0.7 });
    tone({ freq: 700, sweepTo: 110, type: 'sawtooth', dur: 0.3, release: 0.25, vol: 0.18, detune: 6,
           filter: { type: 'lowpass', freq: 1500, Q: 2 }, delaySend: 0.5 });
  }
  function corrupt() {
    // detuned dissonant buzz + noise
    tone({ freq: 85, type: 'sawtooth', dur: 0.45, release: 0.3, vol: 0.3, detune: -30,
           filter: { type: 'lowpass', freq: 500, Q: 4 }, delaySend: 0.3 });
    tone({ freq: 92, type: 'sawtooth', dur: 0.45, release: 0.3, vol: 0.3, detune: 25,
           filter: { type: 'lowpass', freq: 600, Q: 4 }, delaySend: 0.3 });
    noiseBurst({ dur: 0.3, vol: 0.18, filter: { type: 'bandpass', freq: 900, Q: 10 } });
  }
  function secure() {
    // ascending triad
    const notes = [261.63, 329.63, 392.0, 523.25];
    notes.forEach((f, i) => setTimeout(() =>
      tone({ freq: f, type: 'triangle', dur: 0.18, release: 0.2, vol: 0.28,
             filter: { type: 'lowpass', freq: 2400, Q: 3 }, delaySend: 0.6 }), i * 80));
  }
  function mint() {
    // coin: two stacked bell-like sines
    tone({ freq: 1760, type: 'sine', attack: 0.001, decay: 0.04, dur: 0.15, release: 0.35, vol: 0.35, delaySend: 0.5 });
    tone({ freq: 2637, type: 'sine', attack: 0.001, decay: 0.04, dur: 0.12, release: 0.4, vol: 0.22, delaySend: 0.5 });
  }
  function vote() {
    tone({ freq: 520, sweepTo: 780, type: 'square', dur: 0.05, release: 0.08, vol: 0.22,
           filter: { type: 'lowpass', freq: 3500, Q: 3 }, delaySend: 0.3 });
  }
  function puzzleWin() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, i) => setTimeout(() =>
      tone({ freq: f, type: 'triangle', dur: 0.12, release: 0.18, vol: 0.32,
             filter: { type: 'lowpass', freq: 2800, Q: 3 }, delaySend: 0.5 }), i * 70));
  }
  function puzzleFail() {
    tone({ freq: 220, sweepTo: 110, type: 'sawtooth', dur: 0.2, release: 0.2, vol: 0.3,
           filter: { type: 'lowpass', freq: 800, Q: 2 }, delaySend: 0.2 });
  }

  function toggleMute() {
    muted = !muted;
    localStorage.setItem('sfx_muted', muted ? '1' : '0');
    if (master) master.gain.value = muted ? 0 : 0.85;
    return muted;
  }

  // Unlock ctx + start ambient on first gesture.
  function unlock() {
    ensureCtx();
    if (ctx.state === 'suspended') ctx.resume();
    startAmbient();
  }
  document.addEventListener('click', unlock);
  document.addEventListener('touchstart', unlock, { passive: true });
  document.addEventListener('keydown', (e) => {
    unlock();
    if (e.target && ['INPUT', 'TEXTAREA'].includes(e.target.tagName)) return;
    if (e.key === 'm' || e.key === 'M') toggleMute();
  });

  function stubbed() {
    const noop = () => {};
    return { startAmbient: noop, stopAmbient: noop, select: noop, transact: noop,
             corrupt: noop, secure: noop, mint: noop, vote: noop,
             puzzleWin: noop, puzzleFail: noop, toggleMute: noop, muted: false };
  }

  Object.defineProperty(window, 'sfx', {
    value: {
      startAmbient, stopAmbient, select, transact, corrupt, secure, mint, vote,
      puzzleWin, puzzleFail, toggleMute,
      get muted() { return muted; },
    },
    writable: false, configurable: false,
  });
})();
