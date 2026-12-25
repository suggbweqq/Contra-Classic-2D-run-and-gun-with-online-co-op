// Original chiptune music + synthesized sound effects via Web Audio.
// No samples or copyrighted melodies: every note is generated at runtime.

const SCALES = {
  minor: [0, 2, 3, 5, 7, 8, 10],
  major: [0, 2, 4, 5, 7, 9, 11],
  phrygian: [0, 1, 3, 5, 7, 8, 10],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  harmonic: [0, 2, 3, 5, 7, 8, 11],
};

const midiToFreq = (m) => 440 * Math.pow(2, (m - 69) / 12);

function parseLead(str) {
  const out = [];
  for (const tok of str.trim().split(/\s+/)) {
    if (tok === '.' || tok === '-') out.push(null);
    else {
      const up = tok.startsWith('^');
      const down = tok.startsWith('v');
      const n = parseInt(up || down ? tok.slice(1) : tok, 10);
      out.push({ d: Number.isFinite(n) ? n : 0, oct: up ? 1 : down ? -1 : 0 });
    }
  }
  while (out.length < 32) out.push(null);
  return out.slice(0, 32);
}

function trk(o) {
  return { ...o, lead: parseLead(o.lead) };
}

// All themes are original compositions written for this project.
const TRACKS = {
  title: trk({
    bpm: 100, root: 45, scale: 'minor', wave: 'square', bassWave: 'triangle', drums: 'march',
    chords: [0, 5, 3, 4],
    lead: '4 . . 6 7 . . . 6 . 4 . 2 . . . 4 . . 7 ^0 . . . 7 . 6 . 4 . . .',
    pad: true,
  }),
  stage0: trk({
    bpm: 132, root: 50, scale: 'minor', wave: 'square', bassWave: 'triangle', drums: 'march',
    chords: [0, 0, 5, 4],
    lead: '4 . 4 . 6 . 7 . 6 . 4 . 2 . 4 . 7 . 6 . 4 . 6 . 7 . ^0 . 7 . 6 .',
  }),
  stage1: trk({
    bpm: 136, root: 48, scale: 'phrygian', wave: 'square', bassWave: 'sawtooth', drums: 'driving',
    chords: [0, 1, 0, 4],
    lead: '0 . 2 . 3 . 2 . 0 . v7 . 0 . 2 . 3 . 5 . 3 . 2 . 0 . 2 . 3 . 2 .',
  }),
  stage2: trk({
    bpm: 124, root: 52, scale: 'dorian', wave: 'triangle', bassWave: 'triangle', drums: 'march',
    chords: [0, 3, 5, 4],
    lead: '4 . . 7 . 6 . 4 . . 2 . 4 . 6 . 7 . . ^0 . 7 . 6 . 4 . 6 . 4 . .',
  }),
  stage3: trk({
    bpm: 140, root: 47, scale: 'harmonic', wave: 'sawtooth', bassWave: 'square', drums: 'driving',
    chords: [0, 4, 3, 4],
    lead: '0 . 3 . 4 . 6 . 4 . 3 . 4 . 6 . 7 . 6 . 4 . 3 . 4 . 6 . 4 . 3 .',
  }),
  stage4: trk({
    bpm: 128, root: 49, scale: 'minor', wave: 'triangle', bassWave: 'triangle', drums: 'march',
    chords: [0, 3, 4, 5],
    lead: '6 . 4 . 6 . 7 . ^0 . 7 . 6 . 4 . 2 . 4 . 6 . 7 . 6 . 4 . 2 . 0 .',
  }),
  stage5: trk({
    bpm: 144, root: 51, scale: 'phrygian', wave: 'square', bassWave: 'sawtooth', drums: 'driving',
    chords: [0, 0, 4, 3],
    lead: '0 . 0 2 . 3 . 2 0 . 0 3 . 4 . 3 5 . 4 3 . 2 . 0 2 . 3 . 4 . 5 .',
  }),
  stage6: trk({
    bpm: 138, root: 46, scale: 'minor', wave: 'sawtooth', bassWave: 'square', drums: 'driving',
    chords: [0, 5, 4, 3],
    lead: '7 . . 6 4 . 6 . 7 . . ^0 7 . 6 . 4 . 4 6 . 7 . ^0 . 7 6 . 4 . 2 .',
  }),
  stage7: trk({
    bpm: 148, root: 45, scale: 'harmonic', wave: 'square', bassWave: 'sawtooth', drums: 'battle',
    chords: [0, 1, 4, 0],
    lead: '0 2 3 4 5 4 3 2 0 . 4 . 6 . 7 . ^0 . 7 6 4 . 3 . 4 5 6 7 ^0 . 7 .',
  }),
  boss: trk({
    bpm: 164, root: 44, scale: 'phrygian', wave: 'sawtooth', bassWave: 'square', drums: 'boss',
    chords: [0, 0, 1, 0],
    lead: '0 0 3 0 4 3 2 0 0 0 3 0 6 4 3 2 0 0 3 0 4 3 2 0 7 6 4 3 2 0 v7 0',
    arp: true,
  }),
  victory: trk({
    bpm: 132, root: 48, scale: 'major', wave: 'square', bassWave: 'triangle', drums: 'none',
    chords: [0, 3, 4, 0],
    lead: '0 2 4 7 . 7 . 4 5 . 4 . 2 . 0 . 4 7 ^0 ^2 . ^2 . ^0 7 . 4 . 7 . ^0 .',
    oneShot: true,
  }),
  gameover: trk({
    bpm: 88, root: 45, scale: 'minor', wave: 'triangle', bassWave: 'triangle', drums: 'none',
    chords: [0, 5, 3, 4],
    lead: '7 . 6 . 4 . 2 . 0 . . . 2 . 3 . 2 . . . v7 . . . 0 . . . . . . .',
    oneShot: true,
  }),
};

const STAGE_TRACKS = ['stage0', 'stage1', 'stage2', 'stage3', 'stage4', 'stage5', 'stage6', 'stage7'];

export function stageTrack(index, boss = false) {
  if (boss) return 'boss';
  return STAGE_TRACKS[Math.max(0, Math.min(7, index | 0))];
}

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.musicGain = null;
    this.sfxGain = null;
    this.noiseBuf = null;
    this.musicVol = 0.55;
    this.sfxVol = 0.75;
    this.muted = false;
    this.trackName = null;
    this.track = null;
    this.step = 0;
    this.nextStepTime = 0;
    this.timer = null;
    this.sfxTimes = new Map();
    this.stepDur = 0.12;
  }

  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return true;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    try {
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.musicGain = this.ctx.createGain();
      this.sfxGain = this.ctx.createGain();
      this.musicGain.connect(this.master);
      this.sfxGain.connect(this.master);
      this.master.connect(this.ctx.destination);
      // 1 second of white noise for drums & explosions.
      const len = Math.floor(this.ctx.sampleRate * 1.0);
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this.noiseBuf = buf;
      this.applyVolumes();
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return true;
    } catch (err) {
      console.warn('Audio init failed', err);
      this.ctx = null;
      return false;
    }
  }

  unlock() {
    if (!this.init()) return;
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  }

  setVolumes({ music, sfx, muted }) {
    if (typeof music === 'number') this.musicVol = Math.max(0, Math.min(1, music));
    if (typeof sfx === 'number') this.sfxVol = Math.max(0, Math.min(1, sfx));
    if (typeof muted === 'boolean') this.muted = muted;
    this.applyVolumes();
  }

  applyVolumes() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(this.muted ? 0 : 1, t, 0.02);
    this.musicGain.gain.setTargetAtTime(this.musicVol * 0.6, t, 0.03);
    this.sfxGain.gain.setTargetAtTime(this.sfxVol * 0.85, t, 0.02);
  }

  // ------------------------------------------------------------------ music
  playMusic(name) {
    if (!this.init()) return;
    if (this.trackName === name && !this.track?.oneShot) return;
    this.trackName = name;
    this.track = TRACKS[name] || TRACKS.title;
    this.step = 0;
    this.nextStepTime = this.ctx.currentTime + 0.06;
    this.stepDur = 60 / this.track.bpm / 4; // 16th notes
    if (!this.timer) this.timer = setInterval(() => this.scheduler(), 25);
  }

  stopMusic() {
    this.trackName = null;
    this.track = null;
    if (this.timer) { clearInterval(this.timer); this.timer = null; }
  }

  scheduler() {
    if (!this.ctx || !this.track) return;
    if (this.ctx.state === 'suspended') return;
    const horizon = this.ctx.currentTime + 0.14;
    let guard = 0;
    while (this.nextStepTime < horizon && guard++ < 24) {
      this.scheduleStep(this.step, this.nextStepTime);
      this.step++;
      this.nextStepTime += this.stepDur;
      if (this.step >= 64) {
        if (this.track.oneShot) {
          const name = this.trackName;
          this.stopMusic();
          if (this.onOneShotDone) this.onOneShotDone(name);
          return;
        }
        this.step = 0;
      }
    }
  }

  scheduleStep(step, when) {
    const t = this.track;
    const scale = SCALES[t.scale] || SCALES.minor;
    const bar = Math.floor(step / 16) % 4;
    const beat = step % 16;
    const chordDeg = t.chords[bar] ?? 0;

    // --- lead melody (bars 1-2 motif, bars 3-4 transposed +2 degrees) ---
    const motifStep = step % 32;
    const entry = t.lead[motifStep];
    if (entry && !(t.drums === 'none' && bar === 3 && motifStep > 16)) {
      const deg = entry.d + (bar >= 2 ? 2 : 0) + (t.oneShot ? bar * 1 : 0);
      const octave = Math.floor(deg / 7) + entry.oct;
      const semi = scale[((deg % 7) + 7) % 7] + octave * 12;
      const midi = t.root + 24 + semi;
      let dur = this.stepDur * 1.8;
      // hold the note if the following steps are rests
      for (let k = 1; k < 6; k++) {
        if (t.lead[(motifStep + k) % 32]) break;
        dur += this.stepDur * 0.85;
      }
      this.tone(midiToFreq(midi), when, Math.min(dur, this.stepDur * 5), t.wave, 0.22, { dest: this.musicGain, attack: 0.006, release: 0.04, vib: t.wave !== 'sawtooth' ? 5 : 0 });
      if (t.wave === 'sawtooth') {
        // octave doubling for a sharper arcade lead
        this.tone(midiToFreq(midi + 12), when, Math.min(dur, this.stepDur * 5), 'square', 0.07, { dest: this.musicGain, attack: 0.004, release: 0.03 });
      }
    }
    // Echo / answer note on off-beat in second half of each 2-bar phrase for texture.
    if (motifStep === 30 && t.drums !== 'none' && t.drums !== 'march') {
      const midi = t.root + 24 + scale[((chordDeg + 4) % 7)];
      this.tone(midiToFreq(midi), when + this.stepDur, this.stepDur * 1.5, t.wave, 0.10, { dest: this.musicGain, release: 0.05 });
    }

    // --- bass: driving 8th-note pattern ---
    if (beat % 2 === 0) {
      const rootMidi = t.root + scale[chordDeg % 7] - 12;
      const pattern = [0, 0, 7, 0, 0, 7, 0, 4];
      const idx = Math.floor(beat / 2);
      let semi = pattern[idx % pattern.length];
      if (t.drums === 'driving' || t.drums === 'boss') semi = pattern[idx % pattern.length];
      if (idx === 7) semi = 7;
      const midi = rootMidi + semi + (semi === 12 ? 0 : 0);
      this.tone(midiToFreq(midi), when, this.stepDur * 1.5, t.bassWave, 0.28, { dest: this.musicGain, attack: 0.004, release: 0.03 });
    }

    // --- arpeggio / chiptune chord stabs ---
    if (t.arp || t.drums === 'boss') {
      const triad = [0, 2, 4, 6];
      const d = triad[step % 4];
      const deg = chordDeg + d;
      const oct = Math.floor(deg / 7);
      const semi = scale[((deg % 7) + 7) % 7] + oct * 12;
      this.tone(midiToFreq(t.root + 24 + semi), when, this.stepDur * 0.9, 'square', 0.075, { dest: this.musicGain, attack: 0.003, release: 0.02 });
    } else if ((t.pad && beat === 0) || (t.drums === 'driving' && beat === 0)) {
      // soft pad chord on the bar downbeat
      for (const d of [0, 2, 4]) {
        const deg = chordDeg + d;
        const oct = Math.floor(deg / 7);
        const midi = t.root + 24 + scale[((deg % 7) + 7) % 7] + oct * 12;
        this.tone(midiToFreq(midi), when, this.stepDur * 14, 'triangle', 0.05, { dest: this.musicGain, attack: 0.08, release: 0.25 });
      }
    }

    // --- drums ---
    const dr = t.drums;
    if (dr !== 'none') {
      if (beat === 0 || beat === 8 || (dr === 'driving' && beat === 10) || (dr === 'boss' && (beat === 6 || beat === 14))) this.kick(when, 0.55);
      if (beat === 4 || beat === 12 || (dr === 'boss' && (beat === 7 || beat === 15))) this.snare(when, 0.28);
      if (beat % 2 === 0 || dr === 'boss' || dr === 'battle') this.hat(when, beat % 4 === 2 ? 0.12 : 0.07);
      if (dr === 'battle' && beat % 8 === 0) this.tom(when, 0.22);
    }
  }

  // ------------------------------------------------------------ synth prims
  tone(freq, start, dur, type, vol, opts = {}) {
    const c = this.ctx;
    if (!c || !isFinite(freq)) return;
    const dest = opts.dest || this.sfxGain;
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = type || 'triangle';
    osc.frequency.setValueAtTime(Math.max(20, freq), start);
    if (opts.slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, opts.slideTo), start + dur);
    if (opts.vib) {
      const lfo = c.createOscillator();
      const lg = c.createGain();
      lfo.frequency.value = 6 + opts.vib * 0.4;
      lg.gain.value = freq * 0.006;
      lfo.connect(lg); lg.connect(osc.frequency);
      lfo.start(start); lfo.stop(start + dur + 0.05);
    }
    const a = opts.attack ?? 0.005;
    const r = opts.release ?? 0.04;
    const hold = Math.max(a + 0.005, dur - r);
    g.gain.setValueAtTime(0.0001, start);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), start + a);
    g.gain.setValueAtTime(Math.max(0.0002, vol), start + hold);
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    osc.connect(g); g.connect(dest);
    osc.start(start); osc.stop(start + dur + 0.03);
  }

  noise(start, dur, vol, filterType = 'lowpass', freq = 1200, endFreq = null, q = 0.8, dest = null) {
    const c = this.ctx;
    if (!c || !this.noiseBuf) return;
    const src = c.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const flt = c.createBiquadFilter();
    flt.type = filterType;
    flt.frequency.setValueAtTime(freq, start);
    if (endFreq) flt.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), start + dur);
    flt.Q.value = q;
    const g = c.createGain();
    g.gain.setValueAtTime(Math.max(0.0002, vol), start);
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    src.connect(flt); flt.connect(g); g.connect(dest || this.sfxGain);
    src.start(start); src.stop(start + dur + 0.02);
  }

  kick(when, vol) {
    const c = this.ctx; if (!c) return;
    const o = c.createOscillator(); const g = c.createGain();
    o.type = 'sine'; o.frequency.setValueAtTime(150, when); o.frequency.exponentialRampToValueAtTime(46, when + 0.11);
    g.gain.setValueAtTime(vol * 0.65, when); g.gain.exponentialRampToValueAtTime(0.0001, when + 0.13);
    o.connect(g); g.connect(this.musicGain); o.start(when); o.stop(when + 0.15);
  }
  snare(when, vol) { this.noise(when, 0.11, vol * 0.8, 'bandpass', 1800, 1000, 0.7, this.musicGain); }
  hat(when, vol) { this.noise(when, 0.03, vol * 0.6, 'highpass', 6500, null, 0.5, this.musicGain); }
  tom(when, vol) {
    const c = this.ctx; if (!c) return;
    const o = c.createOscillator(); const g = c.createGain();
    o.type = 'sine'; o.frequency.setValueAtTime(170, when); o.frequency.exponentialRampToValueAtTime(80, when + 0.16);
    g.gain.setValueAtTime(vol, when); g.gain.exponentialRampToValueAtTime(0.0001, when + 0.18);
    o.connect(g); g.connect(this.musicGain); o.start(when); o.stop(when + 0.2);
  }

  // ------------------------------------------------------------------- sfx
  sfx(name, opts = {}) {
    if (!this.init() || this.muted) return;
    const c = this.ctx;
    if (!c) return;
    const now = c.currentTime + 0.005;
    const minGap = { shoot: 0.045, machine: 0.035, ehit: 0.04, hit: 0.04, bossHit: 0.05, eshoot: 0.06, explode: 0.05 }[name] || 0.02;
    const last = this.sfxTimes.get(name) || 0;
    if (now - last < minGap) return;
    this.sfxTimes.set(name, now);
    const rnd = (a, b) => a + Math.random() * (b - a);
    switch (name) {
      case 'shoot': {
        const w = opts.w || 'rifle';
        if (w === 'machine') {
          this.tone(rnd(700, 900), now, 0.08, 'sawtooth', 0.13, { slideTo: 170 });
          this.noise(now, 0.05, 0.1, 'highpass', 2400);
        } else if (w === 'spread') {
          this.noise(now, 0.12, 0.2, 'bandpass', 900, 200, 0.8);
          this.tone(320, now, 0.13, 'sawtooth', 0.13, { slideTo: 100 });
        } else if (w === 'laser') {
          this.tone(rnd(1500, 1700), now, 0.12, 'sawtooth', 0.1, { slideTo: 500 });
          this.tone(2400, now, 0.08, 'triangle', 0.05, { slideTo: 900 });
        } else if (w === 'fire') {
          this.noise(now, 0.18, 0.22, 'lowpass', 900, 150, 0.7);
          this.tone(180, now, 0.2, 'sawtooth', 0.16, { slideTo: 60 });
        } else {
          this.tone(rnd(880, 980), now, 0.09, 'triangle', 0.13, { slideTo: 280 });
          this.noise(now, 0.05, 0.1, 'highpass', 2000);
        }
        break;
      }
      case 'eshoot': this.tone(520, now, 0.07, 'sawtooth', 0.09, { slideTo: 180 }); break;
      case 'jump': this.tone(300, now, 0.12, 'triangle', 0.1, { slideTo: 700 }); break;
      case 'ehit': this.noise(now, 0.04, 0.1, 'highpass', 3000); this.tone(520, now, 0.05, 'triangle', 0.06, { slideTo: 260 }); break;
      case 'hit': this.tone(180, now, 0.07, 'sine', 0.12, { slideTo: 60 }); break;
      case 'kill':
        this.noise(now, 0.2, 0.24, 'lowpass', 1700, 180, 0.8);
        this.tone(320, now, 0.14, 'triangle', 0.12, { slideTo: 70 });
        break;
      case 'explode':
        this.noise(now, 0.42, 0.34, 'lowpass', 1100, 80, 0.8);
        this.tone(110, now, 0.32, 'sine', 0.26, { slideTo: 38 });
        this.noise(now + 0.12, 0.28, 0.18, 'lowpass', 700, 50, 0.8);
        break;
      case 'bossHit': this.tone(rnd(900, 1100), now, 0.07, 'triangle', 0.1, { slideTo: 400 }); this.noise(now, 0.04, 0.07, 'highpass', 3000); break;
      case 'bossDown':
        this.noise(now, 0.8, 0.4, 'lowpass', 1400, 60, 0.9);
        this.tone(160, now, 0.65, 'sawtooth', 0.2, { slideTo: 35 });
        break;
      case 'death':
        this.tone(420, now, 0.36, 'sawtooth', 0.2, { slideTo: 55 });
        this.noise(now, 0.3, 0.2, 'lowpass', 1400, 150, 0.7);
        break;
      case 'hurt': this.tone(220, now, 0.2, 'sawtooth', 0.16, { slideTo: 80 }); break;
      case 'respawn':
        this.tone(440, now, 0.1, 'triangle', 0.1);
        this.tone(660, now + 0.09, 0.14, 'triangle', 0.1);
        break;
      case 'pickup': {
        const notes = [660, 880, 1100];
        notes.forEach((f, i) => this.tone(f, now + i * 0.055, 0.1, 'triangle', 0.14));
        break;
      }
      case 'powerup': {
        const notes = [523, 659, 784, 1046, 1318];
        notes.forEach((f, i) => { this.tone(f, now + i * 0.055, 0.1, 'triangle', 0.14); this.tone(f / 2, now + i * 0.055, 0.1, 'triangle', 0.1); });
        break;
      }
      case 'extraLife': {
        const notes = [784, 988, 1175, 1568];
        notes.forEach((f, i) => this.tone(f, now + i * 0.08, 0.13, 'triangle', 0.14));
        break;
      }
      case 'bomb':
        this.tone(140, now, 0.7, 'sine', 0.34, { slideTo: 30 });
        this.tone(1800, now, 0.5, 'sawtooth', 0.14, { slideTo: 90 });
        this.noise(now, 0.7, 0.36, 'lowpass', 2400, 90, 0.8);
        break;
      case 'warning': {
        for (let i = 0; i < 4; i++) {
          this.tone(i % 2 ? 466 : 622, now + i * 0.2, 0.2, 'triangle', 0.12);
          this.tone(i % 2 ? 233 : 311, now + i * 0.2, 0.2, 'triangle', 0.07);
        }
        break;
      }
      case 'podIncoming': this.tone(500, now, 0.3, 'triangle', 0.1, { slideTo: 1000 }); break;
      case 'stageClear': {
        const notes = [523, 659, 784, 1046, 784, 1046, 1318];
        const gaps = [0, 0.11, 0.22, 0.33, 0.5, 0.61, 0.72];
        notes.forEach((f, i) => this.tone(f, now + gaps[i], 0.18, 'triangle', 0.16));
        break;
      }
      case 'click': this.tone(720, now, 0.05, 'triangle', 0.1, { slideTo: 900 }); break;
      case 'back': this.tone(500, now, 0.08, 'triangle', 0.09, { slideTo: 320 }); break;
      case 'spawn': this.tone(360, now, 0.12, 'triangle', 0.09, { slideTo: 720 }); break;
      case 'shield': {
        this.tone(900, now, 0.25, 'sine', 0.08, { slideTo: 1400 });
        this.tone(1400, now + 0.125, 0.2, 'sine', 0.08, { slideTo: 900 });
        break;
      }
      default: break;
    }
  }
}
