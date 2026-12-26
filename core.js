'use strict';
/* Piano path: shared pieces (theory, sound, input, keyboard, staff, falling-notes player). */

// ---------- small helpers ----------
const $ = id => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const pick = a => a[Math.floor(Math.random() * a.length)];
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const today = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };

// ---------- settings ----------
const S = { labels: 'abc', sound: true, micSens: 'medium' };
try { Object.assign(S, JSON.parse(localStorage.getItem('pp.settings') || '{}')); } catch (e) {}
const saveSettings = () => { try { localStorage.setItem('pp.settings', JSON.stringify(S)); } catch (e) {} };

// ---------- theory ----------
const LO = 36, HI = 96; // Yamaha PSR-E383: 61 keys
const PCN = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const ABC = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
const DO = ['Do', 'Do♯', 'Re', 'Mi♭', 'Mi', 'Fa', 'Fa♯', 'Sol', 'La♭', 'La', 'Si♭', 'Si'];
const SHARPS = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
const FLATS = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B'];
const SOLF = { C: 'Do', D: 'Re', E: 'Mi', F: 'Fa', G: 'Sol', A: 'La', B: 'Si' };
const pc = p => ((p % 12) + 12) % 12;
const isBlack = p => [1, 3, 6, 8, 10].includes(pc(p));
const fold = p => { while (p < LO) p += 12; while (p > HI) p -= 12; return p; };
// 'C#4' -> 61. Without an octave returns null.
function nn(s) {
  const m = /^([A-G])(#|b)?(-?\d)$/.exec(s);
  if (!m) return null;
  return (+m[3] + 1) * 12 + PCN[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
}
function pcOf(s) { const m = /^([A-G])(#|b)?/.exec(s); return pc(PCN[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0)); }
// show a spelled name ('F#', 'Bb4') in the chosen label style
function spell(tok) {
  const m = /^([A-G])(#|b)?/.exec(tok);
  if (!m) return tok;
  const acc = m[2] === '#' ? '♯' : m[2] === 'b' ? '♭' : '';
  return (S.labels === 'do' ? SOLF[m[1]] : m[1]) + acc;
}
const nameOf = p => (S.labels === 'do' ? DO : ABC)[pc(p)];
function chordName(sym) { // 'F#m7/A' shown in label style
  const [main, bass] = sym.split('/');
  const m = /^([A-G](?:#|b)?)(.*)$/.exec(main);
  return spell(m[1]) + m[2].replace('dim', '°') + (bass ? '/' + spell(bass) : '');
}
const QUAL = { '': [0, 4, 7], m: [0, 3, 7], dim: [0, 3, 6], aug: [0, 4, 8], '7': [0, 4, 7, 10], maj7: [0, 4, 7, 11], m7: [0, 3, 7, 10], m7b5: [0, 3, 6, 10], sus2: [0, 2, 7], sus4: [0, 5, 7] };
function chord(sym) {
  const [main, bassS] = sym.split('/');
  const m = /^([A-G](?:#|b)?)(.*)$/.exec(main);
  const iv = QUAL[m[2]];
  if (!m || !iv) throw new Error('Unknown chord ' + sym);
  const root = pcOf(m[1]);
  return { sym, root, iv, pcs: iv.map(i => (root + i) % 12), bass: bassS ? pcOf(bassS) : root, slash: !!bassS };
}
// close voicing with the bass note at or above `base`
function voice(ch, base = 55) {
  let b = base; while (pc(b) !== ch.bass) b++;
  const out = [b];
  const order = ch.iv.map(i => (ch.root + i) % 12);
  const start = order.indexOf(ch.bass);
  for (let k = 1; k < order.length; k++) {
    let q = out[out.length - 1] + 1;
    while (pc(q) !== order[(start + k) % order.length]) q++;
    out.push(q);
  }
  return out;
}
const MAJ = [0, 2, 4, 5, 7, 9, 11], MIN = [0, 2, 3, 5, 7, 8, 10];
const RN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];
// roman numeral in a key -> chord symbol
function roman(rn, key) {
  const m = /^(b|#)?(VII|VI|V|IV|III|II|I|vii|vi|v|iv|iii|ii|i)(°|7|maj7|m7|ø7)?$/.exec(rn);
  if (!m) throw new Error('Bad numeral ' + rn);
  const deg = RN.indexOf(m[2].toUpperCase());
  const minorKey = key.mode === 'minor';
  const scale = minorKey ? MIN : MAJ;
  const root = pc(key.tonic + scale[deg] + (m[1] === 'b' ? -1 : m[1] === '#' ? 1 : 0));
  const upper = m[2] === m[2].toUpperCase();
  let q = upper ? '' : 'm';
  if (m[3] === '°') q = 'dim';
  else if (m[3] === 'ø7') q = 'm7b5';
  else if (m[3] === '7') q = upper ? '7' : 'm7';
  else if (m[3] === 'maj7') q = 'maj7';
  else if (m[3] === 'm7') q = 'm7';
  const names = key.flats || m[1] === 'b' ? FLATS : SHARPS;
  return names[root].replace('♯', '#').replace('♭', 'b') + q;
}
const KEYS = [
  { id: 'C', name: 'C major', tonic: 0, mode: 'major' }, { id: 'G', name: 'G major', tonic: 7, mode: 'major' },
  { id: 'D', name: 'D major', tonic: 2, mode: 'major' }, { id: 'A', name: 'A major', tonic: 9, mode: 'major' },
  { id: 'E', name: 'E major', tonic: 4, mode: 'major' }, { id: 'F', name: 'F major', tonic: 5, mode: 'major', flats: true },
  { id: 'Bb', name: 'B♭ major', tonic: 10, mode: 'major', flats: true }, { id: 'Eb', name: 'E♭ major', tonic: 3, mode: 'major', flats: true },
  { id: 'Am', name: 'A minor', tonic: 9, mode: 'minor' }, { id: 'Em', name: 'E minor', tonic: 4, mode: 'minor' },
  { id: 'Dm', name: 'D minor', tonic: 2, mode: 'minor', flats: true }, { id: 'Bm', name: 'B minor', tonic: 11, mode: 'minor' },
  { id: 'Cm', name: 'C minor', tonic: 0, mode: 'minor', flats: true },
];
const keyById = id => KEYS.find(k => k.id === id) || KEYS[0];
const scalePcs = key => (key.mode === 'minor' ? MIN : MAJ).map(i => (key.tonic + i) % 12);

// ---------- sound ----------
let ac = null, master = null, appSoundUntil = 0; // audio-clock time until which the app's own sound may reach the mic
function audio() {
  if (!ac) {
    const C = window.AudioContext || window.webkitAudioContext;
    if (!C) return null;
    ac = new C({ latencyHint: 'interactive' });
    master = ac.createGain(); master.gain.value = 0.28;
    const comp = ac.createDynamicsCompressor();
    master.connect(comp); comp.connect(ac.destination);
  }
  if (ac.state === 'suspended') ac.resume().catch(() => {});
  return ac;
}
function tone(p, when, vel = 0.7) {
  const a = audio(); if (!a) return null;
  const f = 440 * 2 ** ((p - 69) / 12), t = Math.max(when || 0, a.currentTime);
  const g = a.createGain(), o1 = a.createOscillator(), o2 = a.createOscillator(), g2 = a.createGain();
  o1.type = 'triangle'; o1.frequency.value = f; o2.type = 'sine'; o2.frequency.value = f * 2; g2.gain.value = 0.25;
  o1.connect(g); o2.connect(g2); g2.connect(g); g.connect(master);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel, t + 0.006);
  g.gain.setTargetAtTime(vel * 0.35, t + 0.01, 0.35);
  o1.start(t); o2.start(t);
  appSoundUntil = Math.max(appSoundUntil, t + 1.2);
  return { g, o1, o2 };
}
function release(vc, when) {
  if (!vc || !ac) return;
  const t = Math.max(when ?? 0, ac.currentTime);
  try {
    vc.g.gain.cancelScheduledValues(t); vc.g.gain.setTargetAtTime(0, t, 0.08);
    if (!vc.stopped) { vc.o1.stop(t + 0.6); vc.o2.stop(t + 0.6); vc.stopped = true; }
  } catch (e) {}
}
const liveVoices = new Set();
function note(p, when, dur, vel, guard = true) { // schedule a note that stopAll() can cut
  const vc = tone(p, when, vel); if (!vc) return;
  liveVoices.add(vc);
  const end = Math.max(when, ac.currentTime) + dur;
  if (guard) appSoundUntil = Math.max(appSoundUntil, end + 0.35);
  vc.g.gain.setTargetAtTime(0, end, 0.08);
  vc.o1.stop(end + 0.6); vc.o2.stop(end + 0.6); vc.stopped = true;
  vc.o1.onended = () => liveVoices.delete(vc);
}
function click(when, accent) {
  const a = audio(); if (!a) return;
  const o = a.createOscillator(), g = a.createGain();
  o.type = 'square'; o.frequency.value = accent ? 3136 : 2637; // above the keyboard's top note
  g.gain.setValueAtTime(0, when); g.gain.linearRampToValueAtTime(accent ? 0.3 : 0.18, when + 0.002);
  g.gain.exponentialRampToValueAtTime(0.001, when + 0.05);
  o.connect(g); g.connect(master); o.start(when); o.stop(when + 0.07);
}
function stopAll() {
  if (!ac) return;
  for (const vc of liveVoices) { try { vc.g.gain.cancelScheduledValues(ac.currentTime); vc.g.gain.setTargetAtTime(0, ac.currentTime, 0.03); } catch (e) {} }
  liveVoices.clear();
}
// map a performance.now() time to the audio clock as heard
function perfToAc(ms) {
  if (!ac) return 0;
  if (ac.getOutputTimestamp) {
    const ts = ac.getOutputTimestamp();
    if (ts.performanceTime) return ts.contextTime + (ms - ts.performanceTime) / 1000;
  }
  return ac.currentTime - (ac.outputLatency || ac.baseLatency || 0) + (ms - performance.now()) / 1000;
}

// ---------- transport: plays timed events with optional clicks, loops ----------
const Transport = (() => {
  let timer = 0, run = null;
  function stop() { clearInterval(timer); timer = 0; if (run) { const r = run; run = null; r.onStop?.(); } stopAll(); }
  // opts: {events:[{p,b,d,v}], len (beats), bpm, meter, loop, clicks, countIn (bars), onBeat(beat), onEnd()}
  function start(opts) {
    stop();
    const a = audio(); if (!a) return null;
    const spb = 60 / opts.bpm, meter = opts.meter || 4, pre = (opts.countIn || 0) * meter;
    const t0 = a.currentTime + 0.12 + pre * spb;
    const evs = (opts.events || []).slice().sort((x, y) => x.b - y.b);
    const r = { t0, spb, meter, pre, opts, cycle: 0, i: 0, clickB: -pre, lastBeat: -999, onStop: opts.onStop };
    run = r;
    const tick = () => {
      if (run !== r) return;
      const horizon = a.currentTime + 0.2;
      const len = opts.len || 0;
      // clicks
      if (opts.clicks || pre) {
        while (r.t0 + r.clickB * spb < horizon && (opts.loop || r.clickB < len || r.clickB < 0)) {
          if (r.clickB < 0 || opts.clicks) click(r.t0 + r.clickB * spb, ((r.clickB % meter) + meter) % meter === 0);
          r.clickB++;
        }
      }
      // events
      for (;;) {
        if (r.i >= evs.length) {
          if (opts.loop && len) { r.cycle++; r.i = 0; if (!evs.length) break; } else break;
        }
        const e = evs[r.i], b = e.b + r.cycle * len;
        const when = r.t0 + b * spb;
        if (when >= horizon) break;
        if (when > a.currentTime - 0.05) note(e.p, when, Math.max(0.08, e.d * spb * 0.95), e.v ?? 0.55, !opts.noGuard);
        r.i++;
        if (opts.loop && len && evs.length && r.i >= evs.length && r.cycle > 500) break;
      }
      const beat = (a.currentTime - r.t0) / spb;
      if (opts.onBeat && Math.floor(beat) !== r.lastBeat) { r.lastBeat = Math.floor(beat); opts.onBeat(beat); }
      if (!opts.loop && len && beat > len + 0.3) { stop(); opts.onEnd?.(); }
    };
    timer = setInterval(tick, 25); tick();
    return r;
  }
  const beatNow = () => run ? (ac.currentTime - run.t0) / run.spb : null;
  const beatAt = ms => run ? (perfToAc(ms) - run.t0) / run.spb : null;
  return { start, stop, beatNow, beatAt, get running() { return run; } };
})();
// quick helpers
function playNotesSeq(list, bpm = 100) { // list of {p:[..] or p, d}
  const events = []; let b = 0;
  for (const it of list) { for (const p of [].concat(it.p)) if (p != null) events.push({ p, b, d: it.d }); b += it.d; }
  return Transport.start({ events, len: b, bpm });
}
// parse 'C4/1 D4 E4/2 r/1 C4+E4+G4/4' into [{p:[..], d}]
function parseTune(str) {
  const out = []; let dur = 1;
  for (const tok of str.trim().split(/\s+/)) {
    if (!tok || tok === '|') continue;
    const [names, d] = tok.split('/');
    if (d !== undefined && d !== '') dur = parseFloat(d);
    out.push({ p: names === 'r' ? [] : names.split('+').map(nn), d: dur });
  }
  return out;
}

// ---------- input bus: MIDI, microphone and on-screen keys ----------
const held = new Map(); // pitch -> source
const recent = []; // {p, src, at}
let sink = null; // the active screen: {on(p, src, at), off(p)}
const keyboards = new Set();
let lastSource = null;
const IN = { listeners: new Set() };
function inOn(p, src, at = performance.now()) {
  held.set(p, src); lastSource = src;
  recent.push({ p, src, at }); while (recent.length > 40) recent.shift();
  keyboards.forEach(k => k.press(p, true));
  IN.listeners.forEach(f => f(p, src, at));
  sink?.on?.(p, src, at);
}
function inOff(p) {
  held.delete(p);
  keyboards.forEach(k => k.press(p, false));
  sink?.off?.(p);
}
// notes that count as "together" right now: held keys plus recent taps/mic notes
function chordCandidates(win = 1800) {
  const now = performance.now(), set = new Set(held.keys());
  for (const r of recent) if (r.src !== 'midi' && now - r.at < (r.src === 'mic' ? win * 1.7 : win)) set.add(r.p);
  return set;
}

// Web MIDI
let midiAccess = null;
const midiUi = { set: () => {} };
function bindMidi() {
  const ins = [...midiAccess.inputs.values()];
  ins.forEach(inp => {
    inp.onmidimessage = e => {
      const [st, d1, d2] = e.data, hi = st & 0xF0;
      if (hi === 0x90 && d2 > 0) inOn(d1, 'midi', e.timeStamp || performance.now());
      else if (hi === 0x80 || hi === 0x90) inOff(d1);
    };
  });
  midiUi.set(ins.length ? 'live' : 'none', ins[0]?.name);
}
async function connectMidi(quiet) {
  if (!navigator.requestMIDIAccess) { midiUi.set('unsupported'); if (!quiet) toast('This browser cannot read a USB keyboard. Use Chrome on Android or a computer, or tap the keys on screen.', 8000); return; }
  try {
    midiAccess = await navigator.requestMIDIAccess();
    midiAccess.onstatechange = bindMidi;
    bindMidi();
    if (!quiet && !midiAccess.inputs.size) toast('No keyboard found. Check the USB cable and OTG adapter, then press Connect again.', 8000);
  } catch (e) {
    midiUi.set('blocked');
    if (!quiet) toast('This view did not allow access to USB keyboards. You can still tap the keys on screen or use the mic.', 8000);
  }
}
if (navigator.permissions && navigator.requestMIDIAccess) {
  navigator.permissions.query({ name: 'midi' }).then(r => { if (r.state === 'granted') connectMidi(true); }).catch(() => {});
}

// Microphone: one note at a time (YIN pitch detection)
let mic = null;
const micUi = { set: () => {} };
function yin(buf, sr) {
  const minLag = Math.floor(sr / 2100), maxLag = Math.min(Math.floor(sr / 60), buf.length >> 1);
  const W = buf.length - maxLag, d = new Float32Array(maxLag + 1);
  for (let tau = minLag; tau <= maxLag; tau++) {
    let s = 0; for (let j = 0; j < W; j++) { const x = buf[j] - buf[j + tau]; s += x * x; } d[tau] = s;
  }
  let runSum = 0;
  for (let tau = 1; tau <= maxLag; tau++) {
    if (tau < minLag) { d[tau] = 1; continue; }
    runSum += d[tau]; d[tau] = runSum ? d[tau] * (tau - minLag + 1) / runSum : 1;
  }
  for (let tau = minLag + 1; tau < maxLag; tau++) {
    if (d[tau] < 0.15) {
      while (tau + 1 < maxLag && d[tau + 1] < d[tau]) tau++;
      const a = d[tau - 1], b = d[tau], c = d[tau + 1], den = a - 2 * b + c;
      return sr / (tau + (den ? (a - c) / (2 * den) : 0));
    }
  }
  return -1;
}
const MIC_GATE = { high: 0.005, medium: 0.011, low: 0.024 }; // loudness needed before a sound counts as a note
const micGate = () => Math.max(MIC_GATE[S.micSens] || MIC_GATE.medium, (mic?.noise || 0) * 2.5);
function micTick() {
  if (!mic) return;
  const { an, buf } = mic;
  an.getFloatTimeDomainData(buf);
  let rms = 0; for (let i = 0; i < buf.length; i++) rms += buf[i] * buf[i];
  rms = Math.sqrt(rms / buf.length);
  mic.level = rms;
  // the first second measures how noisy the room is
  if (mic.calib) {
    mic.calib.push(rms);
    if (mic.calib.length >= 60) { const c = mic.calib.sort((a, b) => a - b); mic.noise = c[Math.floor(c.length / 2)]; mic.calib = null; micUi.set(true); }
    return;
  }
  const gate = micGate();
  const silent = () => { if (mic.cur !== null) { inOff(mic.cur); mic.cur = null; } mic.cand = null; mic.heard = null; };
  if (rms < gate) { silent(); mic.floor = rms; return; }
  if (ac.currentTime < appSoundUntil) { silent(); return; } // don't mistake the app's own sound for you
  const f = yin(buf, ac.sampleRate);
  if (f <= 0) return;
  const p = Math.round(69 + 12 * Math.log2(f / 440));
  if (p < 33 || p > 100) return;
  if (p >= 84 && Transport.running && (Transport.running.opts.clicks || Transport.running.pre)) return; // a metronome click, not you
  const onset = rms > mic.floor * 1.8;
  mic.floor = Math.min(rms, mic.floor * 1.15 + 0.001);
  if (p === mic.cand) mic.n++; else { mic.cand = p; mic.n = 1; }
  if (mic.n === 2 && (p !== mic.cur || onset)) {
    if (mic.cur !== null) inOff(mic.cur);
    mic.cur = p; mic.heard = p;
    inOn(p, 'mic', performance.now() - 45); // the mic hears a little late
  }
}
async function toggleMic() {
  if (mic) { mic.stream.getTracks().forEach(x => x.stop()); if (mic.cur !== null) inOff(mic.cur); mic = null; micUi.set(false); return; }
  const a = audio();
  if (!a || !navigator.mediaDevices?.getUserMedia) { micUi.set(false, true); toast('This browser cannot use the microphone. Try Chrome.', 6000); return; }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    const src = a.createMediaStreamSource(stream), an = a.createAnalyser();
    an.fftSize = 2048; src.connect(an);
    mic = { stream, an, buf: new Float32Array(2048), cur: null, cand: null, n: 0, floor: 0.01, calib: [], noise: 0, level: 0, heard: null };
    micUi.set(true);
    toast('Stay quiet for a second while I measure the room. Then play one note at a time.', 5000);
  } catch (e) {
    micUi.set(false);
    const denied = e && (e.name === 'NotAllowedError' || e.name === 'SecurityError');
    toast(denied ? 'The microphone was blocked. Allow it for this page (tap the lock or settings icon by the address in Chrome), then press Use mic again.' : 'The microphone could not start. Close other apps that use it, then try again.', 9000);
  }
}
// ---------- toast ----------
let toastTimer = 0;
function toast(text, ms = 3500) {
  const t = $('toast'); t.textContent = text; t.classList.toggle('show', !!text);
  clearTimeout(toastTimer); if (text) toastTimer = setTimeout(() => t.classList.remove('show'), ms);
}

// ---------- on-screen keyboard (DOM) ----------
function makeKB(host, opts = {}) {
  host.classList.add('kb');
  const keys = new Map(), marks = new Map(), ptr = new Map(), vcs = new Map();
  let lo = 48, hi = 84;
  const api = {
    get lo() { return lo; }, get hi() { return hi; },
    range(a, b) {
      lo = a; hi = b; host.textContent = ''; keys.clear();
      let whites = 0; for (let p = lo; p <= hi; p++) if (!isBlack(p)) whites++;
      const ww = 100 / whites; let wi = 0;
      for (let p = lo; p <= hi; p++) {
        const d = el('div', 'k ' + (isBlack(p) ? 'b' : 'w'));
        d.dataset.p = p;
        if (isBlack(p)) { d.style.left = (wi * ww - ww * 0.31) + '%'; d.style.width = (ww * 0.62) + '%'; }
        else { d.style.left = (wi * ww) + '%'; d.style.width = ww + '%'; wi++; }
        if (p === 60) d.classList.add('mc');
        d.append(el('span', 'lab'));
        if (held.has(p)) d.classList.add('down');
        keys.set(p, d); host.append(d);
      }
      api.relabel();
    },
    relabel() {
      for (const [p, d] of keys) {
        const m = marks.get(p), custom = !!(m && m.text != null && m.text !== '');
        d.firstChild.textContent = custom ? m.text : (!isBlack(p) && S.labels !== 'none' && !opts.noLabels ? nameOf(p) : '');
        d.classList.toggle('lt', custom);
      }
    },
    mark(p, cls = 't', text) {
      if (p == null) return;
      marks.set(p, { cls, text });
      const d = keys.get(p); if (d) { d.classList.remove('t', 't2', 'soft', 'dot'); d.classList.add(cls); }
      api.relabel();
    },
    clear() { for (const [p] of marks) keys.get(p)?.classList.remove('t', 't2', 'soft', 'dot'); marks.clear(); api.relabel(); },
    press(p, on) { const d = keys.get(p); if (d) d.classList.toggle('down', on); },
    flash(p, cls) {
      const d = keys.get(p); if (!d) return;
      d.classList.remove('ok', 'bad'); void d.offsetWidth; d.classList.add(cls);
      clearTimeout(d._ft); d._ft = setTimeout(() => d.classList.remove(cls), 450);
    },
  };
  const keyAt = (x, y) => { const e = document.elementFromPoint(x, y)?.closest?.('.k'); return e && host.contains(e) ? +e.dataset.p : null; };
  const down = (id, p) => { ptr.set(id, p); if (!mic) vcs.set(id, tone(p, 0, 0.6)); inOn(p, 'touch'); };
  const up = id => { const p = ptr.get(id); if (p === undefined) return; ptr.delete(id); release(vcs.get(id)); vcs.delete(id); inOff(p); };
  host.addEventListener('pointerdown', e => {
    const k = e.target.closest('.k'); if (!k) return;
    e.preventDefault(); audio();
    try { host.setPointerCapture(e.pointerId); } catch (er) {}
    down(e.pointerId, +k.dataset.p);
  });
  host.addEventListener('pointermove', e => {
    if (!ptr.has(e.pointerId)) return;
    const p = keyAt(e.clientX, e.clientY);
    if (p !== null && p !== ptr.get(e.pointerId)) { up(e.pointerId); down(e.pointerId, p); }
  });
  for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) host.addEventListener(ev, e => up(e.pointerId));
  host.addEventListener('contextmenu', e => e.preventDefault());
  keyboards.add(api);
  api.range(opts.lo ?? 48, opts.hi ?? 84);
  return api;
}
// a keyboard range that covers the pitches, whole octaves, at least `min` semitones
function rangeFor(ps, min = 24) {
  ps = ps.filter(p => p != null);
  if (!ps.length) return [48, 84];
  let a = Math.floor(Math.min(...ps) / 12) * 12, b = Math.ceil((Math.max(...ps) + 1) / 12) * 12;
  while (b - a < min) { if (a > LO && (b - a) % 24 === 12) a -= 12; else b += 12; }
  return [clamp(a, LO, HI - 12), clamp(b, LO + 12, HI)];
}

// ---------- staff (SVG) ----------
const LET = 'CDEFGAB';
function stepOf(tok) { const m = /^([A-G])(#|b)?(-?\d)$/.exec(tok); return LET.indexOf(m[1]) + 7 * (+m[3]); }
function staffSVG(tok, clef) {
  const gap = 12, X0 = 14, Wd = 190;
  const parts = [];
  const line = (y, x1 = X0, x2 = Wd - 6) => parts.push(`<line x1="${x1}" y1="${y}" x2="${x2}" y2="${y}" class="sl"/>`);
  const staves = clef === 'grand' ? [{ c: 'treble', bot: 30, y: 70 }, { c: 'bass', bot: 18, y: 70 + gap * 6 }] :
    [{ c: clef, bot: clef === 'bass' ? 18 : 30, y: 82 }];
  for (const s of staves) {
    for (let i = 0; i < 5; i++) line(s.y - i * gap);
    if (s.c === 'treble') parts.push(`<text class="clef" x="${X0 + 4}" y="${s.y}" font-size="${gap * 4}">\u{1D11E}</text>`);
    else parts.push(`<text class="clef" x="${X0 + 4}" y="${s.y - gap / 2}" font-size="${gap * 4}">\u{1D122}</text>`);
  }
  if (clef === 'grand') parts.push(`<line x1="${X0}" y1="${staves[0].y - 4 * gap}" x2="${X0}" y2="${staves[1].y}" class="sl"/>`);
  if (tok) {
    const st = stepOf(tok);
    const s = clef === 'grand' ? (st >= 28 ? staves[0] : staves[1]) : staves[0];
    const y = s.y - (st - s.bot) * gap / 2, x = Wd * 0.62;
    // ledger lines
    for (let k = s.bot - 2; k >= st; k -= 2) { const yy = s.y - (k - s.bot) * gap / 2; line(yy, x - 15, x + 15); }
    for (let k = s.bot + 10; k <= st; k += 2) { const yy = s.y - (k - s.bot) * gap / 2; line(yy, x - 15, x + 15); }
    parts.push(`<ellipse cx="${x}" cy="${y}" rx="${gap * 0.68}" ry="${gap * 0.47}" transform="rotate(-20 ${x} ${y})" class="nh"/>`);
    const acc = /^[A-G](#|b)/.exec(tok);
    if (acc) parts.push(`<text class="acc" x="${x - 24}" y="${y + gap * 0.3}" font-size="${gap * 2.6}">${acc[1] === '#' ? '\u266F' : '\u266D'}</text>`);
  }
  const top = clef === 'grand' ? 70 - 4 * gap - 34 : 82 - 4 * gap - 40;
  const bot = (clef === 'grand' ? 70 + gap * 6 : 82) + 40;
  return `<svg class="staff" viewBox="0 ${top} ${Wd} ${bot - top}" role="img" aria-label="A note on the staff">${parts.join('')}</svg>`;
}

// ---------- falling-notes player (canvas) ----------
const COL = ['#4da3ff', '#ff8a5c'], DIM = ['#2b4f78', '#7a4634'];
const players = new Set();
function finishSong(song) {
  song.notes.sort((a, b) => a.t - b.t || a.p - b.p);
  song.notes.forEach((n, i) => n.i = i);
  song.dur = song.notes.reduce((m, n) => Math.max(m, n.t + n.d), 0);
  return song;
}
function makePlayer(cv, hooks = {}) {
  const ctx = cv.getContext('2d');
  const o = { speed: 1, wait: false, hands: 'both', anyOct: false, fit: true };
  let W = 0, H = 0, dpr = 1, ww = 0, kbH = 0, rollH = 0, lo = LO, hi = HI;
  const keyX = new Map();
  let song = null, t = -2, playing = false, nextSound = 0, groups = [], gi = 0, waiting = false;
  let loopA = null, loopB = null, hits = new Set(), wrong = 0, done = false, inputSeen = false;
  const struck = new Set();
  const practiced = h => o.hands === 'both' || (o.hands === 'r' ? h === 0 : h === 1);
  const same = (a, b) => (o.anyOct || mic) ? pc(a) === pc(b) : a === b;

  function layout() {
    const r = cv.getBoundingClientRect();
    dpr = Math.min(2.5, window.devicePixelRatio || 1);
    W = r.width; H = r.height;
    if (!W || !H) return;
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    let whites = 0; for (let p = lo; p <= hi; p++) if (!isBlack(p)) whites++;
    ww = W / whites;
    kbH = Math.max(64, Math.min(H * 0.36, ww * 5.2));
    rollH = H - kbH;
    let wi = 0; const bw = ww * 0.6;
    const shift = { 1: -0.12, 3: 0.12, 6: -0.14, 8: 0, 10: 0.14 };
    keyX.clear();
    for (let p = lo; p <= hi; p++) {
      if (isBlack(p)) keyX.set(p, { x: wi * ww - bw / 2 + shift[p % 12] * bw, w: bw, b: true });
      else { keyX.set(p, { x: wi * ww, w: ww, b: false }); wi++; }
    }
  }
  const ro = new ResizeObserver(layout); ro.observe(cv);
  function setRange() {
    if (o.fit && song && song.notes.length) [lo, hi] = rangeFor(song.notes.map(n => n.p), 36);
    else { lo = LO; hi = HI; }
    if (isBlack(hi)) hi++;
    layout();
  }
  function buildGroups() {
    groups = [];
    for (const n of song.notes) {
      if (!practiced(n.h)) continue;
      const g = groups[groups.length - 1];
      if (g && n.t - g.t < 0.045) g.notes.push(n); else groups.push({ t: n.t, notes: [n] });
    }
  }
  function seek(x) {
    t = x; done = false; waiting = false; struck.clear();
    nextSound = song.notes.findIndex(n => n.t >= t); if (nextSound < 0) nextSound = song.notes.length;
    buildGroups();
    gi = groups.findIndex(g => g.t >= t - 0.001); if (gi < 0) gi = groups.length;
    hits = new Set([...hits].filter(i => song.notes[i] && song.notes[i].t < t));
    hooks.onSeek?.();
  }
  function play() {
    audio();
    if (done || t >= song.dur) { seek(loopA ?? -2); hits.clear(); wrong = 0; }
    playing = true; hooks.onState?.(true);
  }
  function pause() { playing = false; hooks.onState?.(false); }
  function on(p) {
    inputSeen = true;
    if (!song) return;
    if (o.wait && gi < groups.length) {
      const g = groups[gi];
      const hit = g.notes.find(n => same(n.p, p) && !struck.has(n.p)) || g.notes.find(n => same(n.p, p));
      if (g.t - t <= Math.max(0.3, 0.45 * o.speed) && hit) struck.add(hit.p);
      else if (playing) wrong++;
    } else {
      const n = song.notes.find(n => same(n.p, p) && practiced(n.h) && !hits.has(n.i) && Math.abs(n.t - t) < 0.3 * Math.max(1, o.speed));
      if (n) hits.add(n.i); else if (playing) wrong++;
    }
  }
  function rr(x, y, w, h, r) {
    r = Math.max(0, Math.min(r, w / 2, h / 2));
    ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(x, y, w, h, r); else ctx.rect(x, y, w, h);
  }
  function draw() {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#17161c'; ctx.fillRect(0, 0, W, rollH);
    const look = Math.max(1.6, 3.2 * Math.min(1.4, o.speed)), pps = rollH / look;
    ctx.fillStyle = '#1c1b22';
    for (let p = lo; p <= hi; p++) if (isBlack(p)) { const k = keyX.get(p); ctx.fillRect(k.x, 0, k.w, rollH); }
    ctx.strokeStyle = '#2b2933'; ctx.lineWidth = 1;
    for (let p = lo; p <= hi; p++) if (p % 12 === 0 || p % 12 === 5) { const x = Math.round(keyX.get(p).x) + 0.5; ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, rollH); ctx.stroke(); }
    if (song.beat > 0.05) {
      ctx.strokeStyle = '#25232c';
      const b = song.beat; let k = Math.ceil(t / b);
      for (; k * b < t + look; k++) { const y = Math.round(rollH - (k * b - t) * pps) + 0.5; ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
    }
    for (const m of [loopA, loopB]) if (m !== null && m >= t && m < t + look) { const y = rollH - (m - t) * pps; ctx.fillStyle = '#ffd84d'; ctx.fillRect(0, y - 1, W, 2); }
    const active = new Map();
    const waitG = (o.wait && gi < groups.length && groups[gi].t - t < 0.02) ? groups[gi] : null;
    ctx.font = `600 ${Math.max(10, Math.min(14, ww * 0.42))}px Figtree, system-ui, sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
    let a = 0, z = song.notes.length;
    while (a < z) { const m = (a + z) >> 1; if (song.notes[m].t < t - 12) a = m + 1; else z = m; }
    for (let i = a; i < song.notes.length; i++) {
      const n = song.notes[i];
      if (n.t > t + look) break;
      if (n.t + n.d < t - 0.05) continue;
      const k = keyX.get(n.p); if (!k) continue;
      const yb = rollH - (n.t - t) * pps, yt = yb - n.d * pps;
      if ((n.t <= t + 0.001 && n.t + n.d > t) || (waitG && waitG.notes.includes(n))) active.set(n.p, n.h);
      const pr = practiced(n.h);
      ctx.fillStyle = hits.has(n.i) ? '#5fd38a' : pr ? COL[n.h] : DIM[n.h];
      rr(k.x + 1.5, yt, k.w - 3, Math.max(4, yb - yt), Math.min(6, k.w / 3)); ctx.fill();
      if (S.labels !== 'none' && pr && yb - yt > 18 && k.w > 13) {
        ctx.fillStyle = '#101015';
        ctx.fillText(n.f ? String(n.f) : nameOf(n.p), k.x + k.w / 2, Math.min(rollH - 2, yb - 3));
      }
    }
    ctx.fillStyle = waiting ? '#ffd84d' : '#3d3946'; ctx.fillRect(0, rollH - 3, W, 3);
    const y0 = rollH, bh = kbH * 0.62;
    ctx.fillStyle = '#0d0c10'; ctx.fillRect(0, y0, W, kbH);
    ctx.textBaseline = 'alphabetic';
    const fill = (p, black) => {
      if (held.has(p)) return [...active.keys()].some(q => same(q, p)) ? '#5fd38a' : '#ff5d6c';
      if (active.has(p)) return COL[active.get(p)];
      return black ? '#1e1c22' : '#f6f1e7';
    };
    for (let p = lo; p <= hi; p++) {
      const k = keyX.get(p); if (k.b) continue;
      ctx.fillStyle = fill(p, false); rr(k.x + 0.75, y0 + 1, k.w - 1.5, kbH - 3, 4); ctx.fill();
      if (p === 60) { ctx.fillStyle = '#8b8496'; ctx.beginPath(); ctx.arc(k.x + k.w / 2, y0 + kbH * 0.72, Math.max(2, k.w * 0.09), 0, 7); ctx.fill(); }
      if (S.labels !== 'none' && k.w > 11) {
        ctx.fillStyle = '#3a3640';
        ctx.font = `600 ${Math.max(9, Math.min(13, k.w * (S.labels === 'do' ? 0.36 : 0.45)))}px Figtree, system-ui, sans-serif`;
        ctx.fillText(nameOf(p), k.x + k.w / 2, y0 + kbH - 7);
      }
    }
    for (let p = lo; p <= hi; p++) { const k = keyX.get(p); if (!k.b) continue; ctx.fillStyle = fill(p, true); rr(k.x, y0, k.w, bh, 3); ctx.fill(); }
    ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.fillRect(0, y0, W, 3);
  }
  function tick(dt) {
    if (!song || !cv.isConnected || cv.offsetParent === null) return;
    if (!W) layout();
    if (playing) {
      let nt = t + dt * o.speed;
      waiting = false;
      if (o.wait) {
        while (gi < groups.length && nt >= groups[gi].t) {
          const g = groups[gi];
          const ok = mic ? g.notes.some(n => struck.has(n.p)) : g.notes.every(n => struck.has(n.p));
          if (ok) { g.notes.forEach(n => hits.add(n.i)); gi++; struck.clear(); }
          else { nt = g.t; waiting = true; break; }
        }
      }
      const quiet = !S.sound || mic;
      while (nextSound < song.notes.length && song.notes[nextSound].t < nt) {
        const n = song.notes[nextSound++];
        if (n.t < t - 0.05 || quiet || !ac) continue;
        if (practiced(n.h) && (o.wait || (inputSeen && o.hands !== 'both'))) continue;
        const when = ac.currentTime + (n.t - t) / o.speed;
        const vc = tone(n.p, when, practiced(n.h) ? 0.6 : 0.45);
        release(vc, when + n.d / o.speed);
      }
      t = nt;
      if (loopA !== null && loopB !== null && t >= loopB) seek(loopA);
      if (t > song.dur + 0.6) { pause(); done = true; hooks.onEnd?.(api.result()); }
    }
    if (W) draw();
    hooks.onFrame?.();
  }
  // on-canvas keys
  function keyAt(x, y) {
    if (y < rollH) return null;
    if (y < rollH + kbH * 0.62) for (let p = lo; p <= hi; p++) { const k = keyX.get(p); if (k.b && x >= k.x && x <= k.x + k.w) return p; }
    for (let p = lo; p <= hi; p++) { const k = keyX.get(p); if (!k.b && x >= k.x && x < k.x + k.w) return p; }
    return null;
  }
  const ptr = new Map(), vcs = new Map();
  const tOn = (id, p) => { ptr.set(id, p); if (!mic) vcs.set(id, tone(p, 0, 0.6)); inOn(p, 'touch'); };
  const tOff = id => { const p = ptr.get(id); if (p === undefined) return; ptr.delete(id); release(vcs.get(id)); vcs.delete(id); inOff(p); };
  cv.addEventListener('pointerdown', e => {
    const r = cv.getBoundingClientRect(), p = keyAt(e.clientX - r.left, e.clientY - r.top);
    if (p === null) { if (song) playing ? pause() : play(); return; }
    audio(); cv.setPointerCapture(e.pointerId); tOn(e.pointerId, p);
  });
  cv.addEventListener('pointermove', e => {
    if (!ptr.has(e.pointerId)) return;
    const r = cv.getBoundingClientRect(), p = keyAt(e.clientX - r.left, e.clientY - r.top);
    if (p !== null && p !== ptr.get(e.pointerId)) { tOff(e.pointerId); tOn(e.pointerId, p); }
  });
  for (const ev of ['pointerup', 'pointercancel']) cv.addEventListener(ev, e => tOff(e.pointerId));

  const api = {
    o, tick, play, pause, seek, layout,
    toggle() { playing ? pause() : play(); },
    load(s) { song = s; loopA = loopB = null; hits.clear(); wrong = 0; inputSeen = false; setRange(); seek(-2); pause(); },
    restart() { hits.clear(); wrong = 0; seek(loopA ?? -2); },
    refit() { setRange(); },
    rebuild() { if (song) seek(t); },
    on, off() {},
    get song() { return song; }, get t() { return t; }, get playing() { return playing; }, get waiting() { return waiting; },
    get loop() { return [loopA, loopB]; },
    setLoop(a, b) { loopA = a; loopB = b; if (a !== null && b !== null) seek(a); },
    result() {
      const total = song.notes.filter(n => practiced(n.h)).length;
      return { total, hit: hits.size, wrong, inputSeen };
    },
    progress() {
      const passed = song.notes.filter(n => practiced(n.h) && n.t < t).length;
      return { passed, hit: hits.size, wrong, inputSeen };
    },
  };
  players.add(api);
  return api;
}
// one animation loop for everything that moves
let lastFrame = performance.now();
const frameHooks = new Set();
function frame(now) {
  const dt = Math.min(0.1, (now - lastFrame) / 1000); lastFrame = now;
  if (mic) micTick();
  players.forEach(p => p.tick(dt));
  frameHooks.forEach(f => f(now));
  requestAnimationFrame(frame);
}

// ---------- songs from text ----------
// tokens: NOTE/beats, "r" rest, "+" chord, "|" bar line. Optional finger: C4:1
function seqNotes(str, hand, spb, out) {
  let beat = 0, dur = 1;
  for (const tok of str.trim().split(/\s+/)) {
    if (!tok || tok === '|') continue;
    const [names, d] = tok.split('/');
    if (d !== undefined && d !== '') dur = parseFloat(d);
    if (names !== 'r') for (const nm of names.split('+')) {
      const [n0, f] = nm.split(':');
      const p = nn(n0);
      if (p !== null) out.push({ p: fold(p), t: beat * spb, d: dur * spb * 0.92, h: hand, f: f ? +f : 0 });
    }
    beat += dur;
  }
  return beat;
}
// accompaniment patterns: chord symbols per bar -> left-hand note string
function accomp(chords, pat, meter = 4, base = 48) {
  const parts = [];
  for (const sym of chords) {
    if (sym === '-' || sym === 'r') { parts.push(`r/${meter}`); continue; }
    const ch = chord(sym);
    const v = voice(ch, base); // C3 area by default
    const bass = v[0] - 12 >= 36 ? v[0] - 12 : v[0];
    const nm = p => ABCN[pc(p)] + (Math.floor(p / 12) - 1);
    const all = v.map(nm).join('+');
    if (pat === 'block') parts.push(`${all}/${meter}`);
    else if (pat === 'root') parts.push(`${nm(bass)}/${meter}`);
    else if (pat === 'broken') { const seq = meter === 3 ? [0, 1, 2] : [0, 1, 2, 1]; parts.push(seq.map(i => nm(v[i]) + '/1').join(' ')); }
    else if (pat === 'alberti') { const seq = [0, 2, 1, 2]; const s = []; for (let b = 0; b < meter * 2; b++) s.push(nm(v[seq[b % 4]]) + '/.5'); parts.push(s.join(' ')); }
    else if (pat === 'r58') { const r = v[0], seq = [r, r + 7, r + 12, r + 7]; parts.push(seq.slice(0, meter === 3 ? 3 : 4).map(p => nm(p) + '/1').join(' ')); }
    else if (pat === 'waltz') { const up = v.map(nm).join('+'); parts.push(`${nm(bass)}/1 ${up}/1 ${up}/1`); }
    else if (pat === 'pulse') { const up = v.map(nm).join('+'); parts.push(`${nm(bass)}+${up}/1` + ` ${up}/1`.repeat(meter - 1)); }
  }
  return parts.join(' | ');
}
const ABCN = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
function buildSong(def) {
  const spb = 60 / def.bpm, notes = [];
  if (def.rh) seqNotes(def.rh, 0, spb, notes);
  if (def.lh) seqNotes(def.lh, 1, spb, notes);
  if (def.chords) seqNotes(accomp(def.chords, def.pat || 'block', def.meter || 4), 1, spb, notes);
  for (const a of def.acc || []) seqNotes(accomp(a.chords, a.pat, def.meter || 4, a.base ?? 48), a.hand ?? 1, spb, notes);
  return finishSong({ id: def.id, name: def.name, beat: spb, notes });
}
