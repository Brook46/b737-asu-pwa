// Synthesized sound, off by default: spool whine, fan buzz and roar, the fire bell, bottle discharge, flame roar.
export function createAudio() {
  const A = { on: false, ctx: null, bell: false };
  let n = null, nextStrike = 0;
  function noiseBuffer(ctx, sec, pink) {
    const b = ctx.createBuffer(1, ctx.sampleRate * sec, ctx.sampleRate), d = b.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, seed = 12345;
    for (let i = 0; i < d.length; i++) {
      seed = (seed * 1664525 + 1013904223) >>> 0; const w = seed / 4294967296 * 2 - 1;
      if (!pink) { d[i] = w; continue; }
      b0 = 0.99765 * b0 + w * 0.0990460; b1 = 0.96300 * b1 + w * 0.2965164; b2 = 0.57000 * b2 + w * 1.0526913;
      d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.2;
    }
    return b;
  }
  function init() {
    const ctx = A.ctx = new (window.AudioContext || window.webkitAudioContext)();
    const master = ctx.createGain(); master.gain.value = 0.7;
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -16; comp.ratio.value = 4;
    master.connect(comp).connect(ctx.destination);
    const g = (v = 0) => { const x = ctx.createGain(); x.gain.value = v; return x; };
    // HP spool whine (two partials) and LP fan buzz
    const hp = ctx.createOscillator(); hp.type = 'sine'; const hp2 = ctx.createOscillator(); hp2.type = 'triangle';
    const hpG = g(), hp2G = g(0.35); hp.connect(hpG); hp2.connect(hp2G).connect(hpG); hpG.connect(master);
    const fan = ctx.createOscillator(); fan.type = 'sawtooth'; const fanBP = ctx.createBiquadFilter(); fanBP.type = 'bandpass'; fanBP.Q.value = 3;
    const fanG = g(); fan.connect(fanBP).connect(fanG).connect(master);
    // roar and rumble from pink noise
    const pink = noiseBuffer(ctx, 4, true), white = noiseBuffer(ctx, 2, false);
    const src = (buf) => { const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true; s.start(); return s; };
    const roarLP = ctx.createBiquadFilter(); roarLP.type = 'lowpass'; roarLP.Q.value = 0.5; const roarG = g();
    src(pink).connect(roarLP).connect(roarG).connect(master);
    const rumLP = ctx.createBiquadFilter(); rumLP.type = 'lowpass'; rumLP.frequency.value = 110; const rumG = g();
    src(pink).connect(rumLP).connect(rumG).connect(master);
    // flame roar: band-limited noise with a slow flutter
    const flBP = ctx.createBiquadFilter(); flBP.type = 'bandpass'; flBP.frequency.value = 420; flBP.Q.value = 0.7; const flG = g();
    src(pink).connect(flBP).connect(flG).connect(master);
    hp.start(); hp2.start(); fan.start();
    n = { ctx, master, hp, hp2, hpG, fan, fanBP, fanG, roarLP, roarG, rumG, flG, white, g };
  }
  const set = (p, v, tc = 0.08) => p.setTargetAtTime(v, n.ctx.currentTime, tc);
  A.toggle = () => {
    if (!A.ctx) init();
    A.on = !A.on;
    if (A.on) A.ctx.resume(); else A.ctx.suspend();
    return A.on;
  };
  A.suspend = (s) => { if (!A.ctx || !A.on) return; s ? A.ctx.suspend() : A.ctx.resume(); };
  // st: { N1, N2, fire (0..1) }
  A.update = (st) => {
    if (!A.on || !n) return;
    const { N1, N2 } = st;
    set(n.hp.frequency, 260 + 2400 * N2); set(n.hp2.frequency, (260 + 2400 * N2) * 2.02);
    set(n.hpG.gain, N2 > 0.005 ? 0.012 + 0.05 * Math.min(1, N2 * 2.5) : 0);
    set(n.fan.frequency, 40 + 620 * N1); set(n.fanBP.frequency, 80 + 1400 * N1);
    set(n.fanG.gain, 0.06 * Math.min(1, N1 * 4) * (0.3 + 0.7 * N1));
    set(n.roarLP.frequency, 180 + 2600 * N1 + 400 * N2); set(n.roarG.gain, 0.04 * N2 + 0.45 * Math.pow(N1, 1.4));
    set(n.rumG.gain, 0.6 * Math.pow(N1, 2));
    set(n.flG.gain, 0.5 * (st.fire || 0), 0.15);
    // fire bell: a fast clapper bell, scheduled ahead on the audio clock
    if (A.bell) {
      const t = n.ctx.currentTime;
      if (nextStrike < t) nextStrike = t + 0.02;
      while (nextStrike < t + 0.25) { strike(nextStrike); nextStrike += 0.105; }
    }
  };
  function strike(t) {
    const out = n.g(0); out.connect(n.master);
    out.gain.setValueAtTime(0, t); out.gain.linearRampToValueAtTime(0.09, t + 0.003); out.gain.exponentialRampToValueAtTime(0.0008, t + 0.16);
    for (const [f, a] of [[1180, 1], [2950, 0.45], [4370, 0.25], [6200, 0.12]]) {
      const o = n.ctx.createOscillator(); o.frequency.value = f; const og = n.g(a); o.connect(og).connect(out); o.start(t); o.stop(t + 0.18);
    }
  }
  A.discharge = () => {
    if (!A.on || !n) return;
    const t = n.ctx.currentTime;
    const s = n.ctx.createBufferSource(); s.buffer = n.white; s.loop = true;
    const bp = n.ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 0.8;
    bp.frequency.setValueAtTime(5200, t); bp.frequency.exponentialRampToValueAtTime(900, t + 2.6);
    const gg = n.g(0); gg.gain.setValueAtTime(0, t); gg.gain.linearRampToValueAtTime(0.5, t + 0.04); gg.gain.exponentialRampToValueAtTime(0.002, t + 3.0);
    s.connect(bp).connect(gg).connect(n.master); s.start(t); s.stop(t + 3.1);
    const o = n.ctx.createOscillator(); o.frequency.setValueAtTime(90, t); o.frequency.exponentialRampToValueAtTime(38, t + 0.35);
    const og = n.g(0); og.gain.setValueAtTime(0.5, t); og.gain.exponentialRampToValueAtTime(0.001, t + 0.4);
    o.connect(og).connect(n.master); o.start(t); o.stop(t + 0.45);
  };
  A.whump = () => { // pooled fuel lighting off in the tailpipe
    if (!A.on || !n) return;
    const t = n.ctx.currentTime;
    const o = n.ctx.createOscillator(); o.frequency.setValueAtTime(70, t); o.frequency.exponentialRampToValueAtTime(28, t + 0.7);
    const og = n.g(0); og.gain.setValueAtTime(0.0, t); og.gain.linearRampToValueAtTime(0.8, t + 0.02); og.gain.exponentialRampToValueAtTime(0.001, t + 0.9);
    o.connect(og).connect(n.master); o.start(t); o.stop(t + 1.0);
  };
  return A;
}
