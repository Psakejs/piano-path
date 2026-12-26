'use strict';
/* Piano path: screens, progress, lessons, songs and studio. */
{
// =====================================================================
// progress store: this browser right away, the account when available
// =====================================================================
const P = { done: {}, ex: {}, last: null, days: {}, exported: false, v: 1 };
let mySongs = [];
try { Object.assign(P, JSON.parse(localStorage.getItem('pp.progress') || '{}')); } catch (e) {}
try { mySongs = JSON.parse(localStorage.getItem('pp.songs') || '[]'); } catch (e) {}
let DB = null, base = null, pTimer = 0, pBusy = false, pDirty = false;
function saveProgress() {
  try { localStorage.setItem('pp.progress', JSON.stringify(P)); } catch (e) {}
  if (!DB) return;
  pDirty = true; clearTimeout(pTimer); pTimer = setTimeout(flushProgress, 1200);
}
async function flushProgress() {
  if (pBusy || !pDirty || !DB) return;
  pBusy = true; pDirty = false;
  try { await DB.doc(base + '/progress').set(JSON.parse(JSON.stringify(P))); } catch (e) {}
  pBusy = false; if (pDirty) flushProgress();
}
function saveSongsLocal() { try { localStorage.setItem('pp.songs', JSON.stringify(mySongs)); } catch (e) {} }
async function writeSong(s) { if (DB) try { await DB.doc(base + '/songs').collection('list').doc(s.id).set(JSON.parse(JSON.stringify(s))); } catch (e) {} }
async function removeSong(id) { if (DB) try { await DB.doc(base + '/songs').collection('list').doc(id).delete(); } catch (e) {} }
function mergeProgress(r) {
  if (!r) return;
  for (const k in r.done || {}) P.done[k] = Math.max(P.done[k] || 0, r.done[k]);
  for (const k in r.ex || {}) P.ex[k] = Math.max(P.ex[k] || 0, r.ex[k]);
  for (const k in r.days || {}) P.days[k] = Math.max(P.days[k] || 0, r.days[k]);
  if (r.exported) P.exported = true;
  if (!P.last && r.last) P.last = r.last;
}
async function initDb() {
  if (!window.claude?.use) return;
  try {
    const [db, user] = await Promise.all([claude.use('db'), claude.use('user')]);
    if (!db || !user) return;
    const id = await user.id(); if (!id) return;
    DB = db; base = 'data/users/' + id;
    const snap = await db.doc(base + '/progress').get();
    if (snap.exists) mergeProgress(snap.data());
    const q = await db.doc(base + '/songs').collection('list').get();
    const remote = new Map(q.docs.map(d => [d.id, d.data()]));
    for (const [rid, r] of remote) {
      const i = mySongs.findIndex(s => s.id === rid);
      if (i < 0) mySongs.push(JSON.parse(JSON.stringify(r)));
      else if ((r.updated || 0) > (mySongs[i].updated || 0)) mySongs[i] = JSON.parse(JSON.stringify(r));
    }
    saveSongsLocal();
    for (const s of mySongs) { const r = remote.get(s.id); if (!r || (s.updated || 0) > (r.updated || 0)) await writeSong(s); }
    pDirty = true; flushProgress();
    try { localStorage.setItem('pp.progress', JSON.stringify(P)); } catch (e) {}
    renderHome(); fillSongList(); renderStudioList();
    $('syncnote').textContent = 'Progress is saved to your account.';
  } catch (e) { DB = null; }
}
// practice minutes: count each minute in which you played
let lastMinute = '';
IN.listeners.add(() => {
  const m = Math.floor(Date.now() / 60000) + '';
  if (m === lastMinute) return;
  lastMinute = m; const d = today(); P.days[d] = (P.days[d] || 0) + 1; saveProgress();
});
function streak() {
  let n = 0; const d = new Date();
  if (!P.days[today()]) d.setDate(d.getDate() - 1);
  for (;;) {
    const k = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    if (!P.days[k]) break; n++; d.setDate(d.getDate() - 1);
  }
  return n;
}

// =====================================================================
// shell: views, header, help
// =====================================================================
const VIEWS = ['learn', 'lesson', 'songs', 'studio'];
let view = 'learn';
function show(v) {
  view = v;
  Transport.stop();
  players.forEach(p => p.pause());
  if (v !== 'lesson' && L) closeEx();
  VIEWS.forEach(x => $('v-' + x).hidden = x !== v);
  document.body.dataset.view = v;
  document.querySelectorAll('nav a').forEach(a => a.classList.toggle('on', a.dataset.v === v || (v === 'lesson' && a.dataset.v === 'learn')));
  sink = v === 'songs' ? songsPlayer : v === 'studio' ? studioSink : null;
  if (v === 'learn') renderHome();
  if (v === 'songs') { songsPlayer.layout(); }
  if (v === 'studio') { studioShow(); }
}
function route() {
  const h = location.hash.slice(1);
  if (h.startsWith('lesson-') && lessonById(h.slice(7))) openLesson(h.slice(7));
  else show(h === 'songs' ? 'songs' : h === 'studio' ? 'studio' : 'learn');
}
window.addEventListener('hashchange', route);
const go = h => { if (location.hash === h) route(); else location.hash = h; };

// keyboard status
midiUi.set = (state, name) => {
  document.querySelectorAll('.midichip').forEach(c => {
    c.classList.toggle('live', state === 'live');
    c.querySelector('span').textContent = state === 'live' ? (name || 'Keyboard') : state === 'none' ? 'No keyboard found' : state === 'blocked' ? 'Keyboard blocked' : state === 'unsupported' ? 'Tap keys on screen' : 'Connect keyboard';
  });
};
document.querySelectorAll('.midichip').forEach(c => c.onclick = () => { audio(); connectMidi(false); });
midiUi.set('off');
micUi.set = (on, gone) => {
  document.querySelectorAll('.micbtn').forEach(b => { b.classList.toggle('on', !!on); b.lastChild.textContent = on ? (mic?.calib ? 'Measuring…' : 'Listening') : 'Use mic'; });
  document.querySelectorAll('.micsens').forEach(x => x.hidden = !on);
  if (gone) document.querySelectorAll('.micwrap').forEach(w => w.hidden = true);
  if (view === 'lesson' && L && on && !mic?.calib) rerenderHint();
};
if (navigator.mediaDevices?.getUserMedia) { document.querySelectorAll('.micwrap').forEach(w => w.hidden = false); $('micnote').hidden = false; }
document.querySelectorAll('.micbtn').forEach(b => b.onclick = toggleMic);
document.querySelectorAll('.micsens').forEach(x => { x.value = S.micSens; x.onchange = e => { S.micSens = e.target.value; saveSettings(); document.querySelectorAll('.micsens').forEach(y => y.value = S.micSens); }; });
// live meter: how loud the mic hears you, and the note it heard
let meterAt = 0;
frameHooks.add(now => {
  if (!mic || now - meterAt < 80) return;
  meterAt = now;
  const pct = Math.min(100, mic.level / micGate() * 50);
  document.querySelectorAll('.miclvl b').forEach(b => { b.style.width = pct + '%'; b.style.background = pct >= 50 ? 'var(--ok)' : '#8b8496'; });
  const t = mic.calib ? 'Measuring…' : mic.heard != null ? 'Hearing ' + nameOf(mic.heard) : 'Listening';
  document.querySelectorAll('.micbtn').forEach(b => { if (b.lastChild.textContent !== t) b.lastChild.textContent = t; });
});
function rerenderHint() {
  const ex = L?.lesson?.ex[L.step];
  if (ex && ex.t === 'chords') toast('With the mic, play the chord notes one after another. They count together.', 6000);
  if (ex && ex.t === 'rhythm') toast('With the mic, play a key below the top octave so it isn\'t mixed up with the clicks.', 6000);
}
$('labels').value = S.labels;
$('labels').onchange = e => { S.labels = e.target.value; saveSettings(); keyboards.forEach(k => k.relabel()); if (view === 'lesson' && L && L.step < 0) rerenderStep(); if (view === 'studio') studioRender(); };
$('helpbtn').onclick = () => $('help').classList.add('open');
$('helpclose').onclick = () => $('help').classList.remove('open');
document.addEventListener('visibilitychange', () => { if (document.hidden) { players.forEach(p => p.pause()); Transport.stop(); } });

// =====================================================================
// home: the path
// =====================================================================
function nextLesson() { return LESSONS.find(l => !P.done[l.id]) || LESSONS[LESSONS.length - 1]; }
function starStr(n) { return n ? '★'.repeat(n) + '☆'.repeat(3 - n) : ''; }
function renderHome() {
  const nx = (P.last && !P.done[P.last] && lessonById(P.last)) || nextLesson();
  const doneN = LESSONS.filter(l => P.done[l.id]).length;
  const stars = LESSONS.reduce((s, l) => s + (P.done[l.id] || 0), 0);
  $('nextlevel').textContent = `Level ${nx.li + 1} · ${nx.level.title}`;
  $('nexttitle').textContent = nx.title;
  $('continue').textContent = doneN ? 'Continue' : 'Start lesson 1';
  $('continue').onclick = () => go('#lesson-' + nx.id);
  const st = streak(), mins = P.days[today()] || 0;
  $('stats').innerHTML = `<span><b>${doneN}</b> of ${LESSONS.length} lessons</span><span><b>${stars}</b> stars</span><span><b>${st}</b> day${st === 1 ? '' : 's'} in a row</span><span><b>${mins}</b> min today</span>`;
  // the path as a keyboard: one key per lesson
  const strip = $('pathkeys'); strip.textContent = '';
  let whites = 0; LESSONS.forEach((l, i) => { if (!isBlack(36 + i)) whites++; });
  const ww = 100 / whites; let wi = 0;
  LESSONS.forEach((l, i) => {
    const p = 36 + i, b = isBlack(p);
    const k = el('button', 'pk ' + (b ? 'b' : 'w'));
    k.style.left = (b ? wi * ww - ww * 0.31 : wi * ww) + '%'; k.style.width = (b ? ww * 0.62 : ww) + '%';
    if (!b) wi++;
    k.style.setProperty('--h', (l.li * 34 + 200) % 360);
    if (P.done[l.id]) k.classList.add('done');
    if (l === nx) k.classList.add('next');
    k.title = `Lesson ${l.li + 1}.${l.idx + 1}: ${l.title}`;
    k.setAttribute('aria-label', k.title);
    k.onclick = () => go('#lesson-' + l.id);
    strip.append(k);
  });
  const lv = $('levels'); lv.textContent = '';
  COURSE.forEach((Lv, li) => {
    const done = Lv.lessons.filter(l => P.done[l.id]).length;
    const card = el('section', 'level');
    card.style.setProperty('--h', (li * 34 + 200) % 360);
    const h = el('div', 'lvhead');
    h.append(el('span', 'lvnum', String(li + 1)));
    const tt = el('div'); tt.append(el('h3', '', Lv.title), el('p', '', Lv.blurb)); h.append(tt);
    card.append(h);
    const bar = el('div', 'lvbar'); const fillb = el('i'); fillb.style.width = (done / Lv.lessons.length * 100) + '%'; bar.append(fillb); card.append(bar);
    const ul = el('div', 'lvlist');
    Lv.lessons.forEach(l => {
      const b = el('button', 'lrow' + (P.done[l.id] ? ' done' : '') + (l === nx ? ' next' : ''));
      b.append(el('span', 'lid', `${li + 1}.${l.idx + 1}`), el('span', 'lt', l.title), el('span', 'ls', P.done[l.id] ? starStr(P.done[l.id]) : l === nx ? 'Up next' : ''));
      b.onclick = () => go('#lesson-' + l.id);
      ul.append(b);
    });
    card.append(ul); lv.append(card);
  });
}

// =====================================================================
// lessons
// =====================================================================
let L = null; // {lesson, step, ctrl}
const lkb = makeKB($('lkb'));
const lessonPlayer = makePlayer($('lcv'), {
  onState: on => { $('lpplay').textContent = on ? 'Pause' : 'Start'; },
  onEnd: r => L?.ctrl?.songEnd?.(r),
  onFrame: () => L?.ctrl?.songFrame?.(),
});
function md(s) { return esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>'); }
function openLesson(id) {
  const lesson = lessonById(id);
  show('lesson');
  P.last = id; saveProgress();
  L = { lesson, step: -1, ctrl: null };
  $('llevel').textContent = `Level ${lesson.li + 1} · ${lesson.level.title}`;
  $('lname').textContent = lesson.title;
  showStep(-1);
}
function closeEx() {
  if (L?.ctrl) { try { L.ctrl.destroy?.(); } catch (e) {} L.ctrl = null; }
  Transport.stop(); lessonPlayer.pause();
  sink = null;
}
function renderSteps() {
  const s = $('lsteps'); s.textContent = '';
  const mk = (i, label) => {
    const b = el('button', 'stp' + (i === L.step ? ' on' : ''), label);
    const key = L.lesson.id + '.' + i;
    if (i >= 0 && P.ex[key]) b.classList.add('done');
    b.onclick = () => showStep(i);
    b.setAttribute('aria-label', i < 0 ? 'Explanation' : 'Exercise ' + (i + 1));
    s.append(b);
  };
  mk(-1, 'Learn');
  L.lesson.ex.forEach((e, i) => mk(i, String(i + 1)));
}
function setKbMode(mode) { document.body.dataset.kb = mode; } // 'kb' | 'none' | 'song'
function showStep(i) {
  closeEx();
  L.step = i;
  renderSteps();
  const body = $('lbody');
  body.querySelectorAll(':scope > :not(#lsong)').forEach(n => n.remove());
  $('lsong').hidden = true;
  lkb.clear();
  $('lhint').hidden = true; $('llisten').hidden = true;
  if (i < 0) return renderLearn();
  startEx(L.lesson.ex[i], i);
}
function rerenderStep() { if (L) showStep(L.step); }
function renderLearn() {
  const l = L.lesson, body = $('lbody');
  const card = el('div', 'learn');
  const txt = el('div', 'ltext');
  l.learn.forEach(p => { const e = el('p'); e.innerHTML = md(p); txt.append(e); });
  card.append(txt);
  if (l.staff) { const f = el('div', 'lfig'); f.innerHTML = staffSVG(l.staff[0], l.staff[1]); card.append(f); }
  const acts = el('div', 'acts');
  if (l.demo || l.demoChords) {
    const b = el('button', 'ghost', 'Listen');
    b.onclick = () => playDemo(l);
    acts.append(b);
  }
  const go1 = el('button', 'primary', 'Start practice');
  go1.onclick = () => showStep(0);
  acts.append(go1);
  card.append(acts);
  body.append(card);
  // keyboard with the lesson's marks
  setKbMode('kb');
  let ps = [];
  for (const [tok] of l.show || []) { const p = nn(tok); if (p != null) ps.push(p); }
  if (l.demo) parseTune(l.demo).forEach(x => ps.push(...x.p));
  if (l.demoChords) l.demoChords.forEach(c => ps.push(...voice(chord(c), 59)));
  const [a, b2] = ps.length ? rangeFor(ps, 24) : [48, 84];
  lkb.range(a, b2);
  for (const [tok, text] of l.show || []) {
    const p = nn(tok);
    if (p != null) lkb.mark(p, 't', text);
    else for (let q = lkb.lo; q <= lkb.hi; q++) if (pc(q) === pcOf(tok)) lkb.mark(q, 'soft', text);
  }
}
function playDemo(l) {
  audio();
  if (l.demo) playNotesSeq(parseTune(l.demo), 100);
  else if (l.demoChords) playNotesSeq(l.demoChords.map(c => ({ p: voice(chord(c), 59), d: 1.5 })), 90);
}

// ---------- exercise frame ----------
function frameUI(ex, i) {
  const body = $('lbody');
  const box = el('div', 'ex');
  const head = el('div', 'exhead');
  const title = el('b', 'extitle', ex.title || 'Practice');
  const count = el('span', 'excount');
  head.append(title, count);
  const prompt = el('div', 'exprompt');
  const fb = el('div', 'exfb');
  const stage = el('div', 'exstage');
  box.append(head, prompt, stage, fb);
  body.append(box);
  let fbT = 0;
  const ui = {
    box, stage,
    prompt: t => { prompt.textContent = t; },
    count: t => { count.textContent = t; },
    fb: (t, cls = '', ms = 0) => { fb.textContent = t; fb.className = 'exfb ' + cls; clearTimeout(fbT); if (ms) fbT = setTimeout(() => { fb.textContent = ''; }, ms); },
    finish: r => finishEx(ex, i, r),
    hint: on => { $('lhint').hidden = !on; },
    listen: on => { $('llisten').hidden = !on; },
  };
  return ui;
}
function starsFor(r) {
  const ratio = r.total ? r.mistakes / r.total : 0;
  let s = ratio <= 0.1 ? 3 : ratio <= 0.34 ? 2 : 1;
  if (r.hints) s = Math.max(1, s - 1);
  return s;
}
function finishEx(ex, i, r) {
  const l = L.lesson, key = l.id + '.' + i;
  const s = starsFor(r);
  P.ex[key] = Math.max(P.ex[key] || 0, s);
  const all = l.ex.every((e, j) => P.ex[l.id + '.' + j]);
  if (all) P.done[l.id] = Math.min(...l.ex.map((e, j) => P.ex[l.id + '.' + j]));
  saveProgress();
  closeEx();
  renderSteps();
  const body = $('lbody');
  body.querySelectorAll(':scope > :not(#lsong)').forEach(n => n.remove());
  $('lsong').hidden = true;
  setKbMode('none');
  const card = el('div', 'result');
  card.append(el('div', 'stars', starStr(s)));
  const msg = s === 3 ? 'Excellent!' : s === 2 ? 'Nice work.' : 'Done. Practice makes it easier.';
  card.append(el('h3', '', msg));
  const det = r.detail || (r.total ? `${r.mistakes} mistake${r.mistakes === 1 ? '' : 's'}${r.hints ? `, ${r.hints} hint${r.hints === 1 ? '' : 's'}` : ''}.` : '');
  if (det) card.append(el('p', '', det));
  const acts = el('div', 'acts');
  const again = el('button', 'ghost', 'Try again'); again.onclick = () => showStep(i); acts.append(again);
  const last = i >= l.ex.length - 1;
  const nxt = el('button', 'primary', last ? (all ? 'Next lesson' : 'Back to the path') : 'Next exercise');
  nxt.onclick = () => {
    if (!last) return showStep(i + 1);
    const n = LESSONS[LESSONS.indexOf(l) + 1];
    if (all && n) go('#lesson-' + n.id); else go('#learn');
  };
  acts.append(nxt);
  card.append(acts);
  if (last && all) card.append(el('p', 'small', `Lesson ${l.li + 1}.${l.idx + 1} complete.`));
  body.append(card);
  nxt.focus();
}
$('lback').onclick = () => go('#learn');
$('lhint').onclick = () => L?.ctrl?.hint?.();
$('llisten').onclick = () => { audio(); L?.ctrl?.listen?.(); };

function startEx(ex, i) {
  const ui = frameUI(ex, i);
  const make = { find: exFind, seq: exSeq, echo: exEcho, chords: exChords, rhythm: exRhythm, read: exRead, quiz: exQuiz, song: exSong, free: exFree, studio: exStudio }[ex.t];
  L.ctrl = make(ex, ui);
  sink = { on: (p, src, at) => L?.ctrl?.on?.(p, src, at), off: p => L?.ctrl?.off?.(p) };
}
const lock = () => { let busy = false; return { get busy() { return busy; }, hold(ms, f) { busy = true; setTimeout(() => { busy = false; f(); }, ms); } }; };
const markPc = (pcv, cls, text) => { for (let q = lkb.lo; q <= lkb.hi; q++) if (pc(q) === pcv) lkb.mark(q, cls, text); };

// ---- find a key ----
function exFind(ex, ui) {
  let items = typeof ex.items === 'string' ? ex.items.split(/\s+/).map(n => ({ n })) : ex.items.slice();
  if (ex.shuffle) items = shuffle(items);
  const exact = items.map(it => nn(it.n)).concat(items.map(it => it.mark ? nn(it.mark) : null)).filter(x => x != null);
  setKbMode('kb');
  const [a, b] = exact.length ? rangeFor(exact.concat([48, 83]), 24) : [48, 84];
  lkb.range(a, b);
  ui.hint(true); ui.listen(true);
  let i = 0, mistakes = 0, hints = 0, miss = 0;
  const lk = lock();
  const cur = () => items[i];
  function showItem() {
    lkb.clear(); miss = 0;
    const it = cur(), p = nn(it.n), name = spell(it.n);
    if (it.mark) lkb.mark(nn(it.mark), 't2', spell(it.mark));
    let say = it.say;
    if (!say) say = p != null ? (p === 60 ? 'Play middle C' : `Play ${name}, the key marked in blue`) : `Find any ${name}`;
    if (p != null && !it.mark) lkb.mark(p, 't', name);
    ui.prompt(say); ui.count(`${i + 1} of ${items.length}`);
  }
  function hint() {
    hints++; const it = cur(), p = nn(it.n);
    if (p != null) lkb.mark(p, 't', spell(it.n)); else markPc(pcOf(it.n), 't', spell(it.n));
  }
  showItem();
  return {
    on(p, src) {
      if (lk.busy) return;
      const it = cur(), want = nn(it.n);
      const ok = want != null ? (p === want || (src === 'mic' && pc(p) === pc(want))) : pc(p) === pcOf(it.n);
      if (ok) {
        lkb.flash(p, 'ok'); ui.fb('Yes, ' + spell(it.n) + '!', 'ok', 900);
        i++;
        if (i >= items.length) lk.hold(450, () => ui.finish({ mistakes, total: items.length, hints }));
        else lk.hold(380, showItem);
      } else {
        lkb.flash(p, 'bad'); mistakes++; miss++;
        if (want != null && pc(p) === pc(want)) ui.fb('Right note name, other octave. Use the marked key.', 'bad');
        else ui.fb(`That was ${nameOf(p)}. Try again.`, 'bad');
        if (miss === 2) { hint(); hints--; mistakes += 0; }
      }
    },
    hint,
    listen() { const it = cur(); const p = nn(it.n) ?? 60 + pcOf(it.n); const v = tone(p, 0, 0.6); if (v) release(v, ac.currentTime + 0.8); },
  };
}

// ---- play a sequence (with finger numbers) ----
function parseSteps(str) {
  const fingerOf = new Map();
  return str.trim().split(/\s+/).map(tok => {
    const parts = tok.split('+').map(x => x.split(':'));
    const ps = parts.map(([n]) => nn(n)), names = parts.map(([n]) => n);
    const fs = parts.map(([n, f]) => { const p = nn(n); if (f) fingerOf.set(p, f); return f || fingerOf.get(p) || ''; });
    return { ps, names, fs };
  });
}
function seqCore(ui, steps, opts) {
  // opts: {hidden, onDone(mistakes, hints), chipsHost}
  let i = 0, mistakes = 0, hints = 0, lastWrong = 0, revealed = false;
  const lk = lock();
  const chips = el('div', 'chips');
  ui.stage.textContent = ''; ui.stage.append(chips);
  const cEls = steps.map(s => {
    const c = el('span', 'chip');
    c.append(el('b', '', opts.hidden ? '?' : s.names.map(spell).join(' + ')));
    if (!opts.hidden && s.fs.some(f => f)) c.append(el('small', '', s.fs.join('+')));
    chips.append(c); return c;
  });
  function mark() {
    lkb.clear(); revealed = false;
    cEls.forEach((c, j) => { c.classList.toggle('cur', j === i); c.classList.toggle('done', j < i); });
    cEls[i]?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
    if (i >= steps.length || opts.hidden) return;
    const s = steps[i];
    s.ps.forEach((p, k) => lkb.mark(p, 't', s.fs[k] || spell(s.names[k])));
    const n = steps[i + 1];
    if (n) n.ps.forEach(p => { if (!s.ps.includes(p)) lkb.mark(p, 'soft', ''); });
  }
  mark();
  return {
    get i() { return i; },
    on(p, src) {
      if (lk.busy || i >= steps.length) return;
      const s = steps[i], need = new Set(s.ps.map(pc));
      if (!need.has(pc(p))) {
        if (performance.now() - lastWrong > 500) { mistakes++; lastWrong = performance.now(); }
        lkb.flash(p, 'bad'); ui.fb(`That was ${nameOf(p)}.`, 'bad', 1400);
        return;
      }
      lkb.flash(p, 'ok');
      if (s.ps.length > 1 && src === 'mic') {
        // the mic hears one note at a time: count the step once each note name was heard
        const cp = new Set([...chordCandidates()].map(pc));
        if (![...need].every(q => cp.has(q))) return;
      } else if (s.ps.length > 1) {
        // every note of the step needs its own key down (octaves count as two notes)
        const cand = [...chordCandidates()], used = new Set();
        const all = s.ps.every(q => {
          const c = cand.find(x => x === q && !used.has(x)) ?? cand.find(x => pc(x) === pc(q) && !used.has(x));
          if (c === undefined) return false; used.add(c); return true;
        });
        if (!all) return;
      }
      i++; recent.length = 0;
      if (opts.hidden) cEls[i - 1].firstChild.textContent = s.names.map(spell).join(' + ');
      if (i >= steps.length) { mark(); lk.hold(350, () => opts.onDone(mistakes, hints)); }
      else mark();
    },
    hint() {
      if (i >= steps.length) return;
      hints++; const s = steps[i];
      s.ps.forEach((p, k) => lkb.mark(p, 't', s.fs[k] || spell(s.names[k])));
      revealed = true;
    },
    get revealed() { return revealed; },
  };
}
function exSeq(ex, ui) {
  const steps = parseSteps(ex.notes);
  setKbMode('kb');
  lkb.range(...rangeFor(steps.flatMap(s => s.ps), 24));
  ui.prompt(ex.say || 'Play the marked keys in order. The numbers are your fingers.');
  ui.count(`${steps.length} notes`);
  ui.listen(true);
  const core = seqCore(ui, steps, { onDone: (m, h) => ui.finish({ mistakes: m, total: steps.length, hints: h }) });
  return {
    on: (p, src) => core.on(p, src),
    listen() { playNotesSeq(steps.slice(core.i).map(s => ({ p: s.ps, d: 1 })), 96); },
  };
}

// ---- echo: hear it, play it back ----
function exEcho(ex, ui) {
  const pool = ex.pool.split(/\s+/);
  const rounds = [];
  for (let r = 0; r < ex.rounds; r++) {
    let ph;
    do { ph = Array.from({ length: ex.len }, () => pick(pool)); } while (ex.len > 1 && ph.every(x => x === ph[0]));
    if (ex.len === 1 && r && ph[0] === rounds[r - 1][0]) ph = [pick(pool.filter(x => x !== ph[0]))];
    rounds.push(ph);
  }
  setKbMode('kb');
  lkb.range(48, 84);
  ui.listen(true); ui.hint(true);
  let r = 0, mistakes = 0, hints = 0, core = null, total = 0;
  function play() {
    const ph = rounds[r];
    const list = [];
    if (ex.ref) list.push({ p: nn(ex.ref), d: 1 }, { p: null, d: 0.6 });
    ph.forEach(n => list.push({ p: nn(n), d: 0.9 }));
    playNotesSeq(list, 90);
  }
  function round() {
    ui.count(`${r + 1} of ${rounds.length}`);
    ui.prompt(ex.ref ? 'Listen: first C, then a mystery note. Play the mystery note.' : 'Listen, then play it back.');
    const steps = rounds[r].map(n => ({ ps: [nn(n)], names: [n], fs: [''] }));
    core = seqCore(ui, steps, {
      hidden: true,
      onDone: (m, h) => {
        mistakes += m; hints += h; total += steps.length; r++;
        ui.fb('That\'s it!', 'ok', 900);
        if (r >= rounds.length) ui.finish({ mistakes, total, hints });
        else setTimeout(() => { round(); }, 500);
      },
    });
    setTimeout(play, 450);
  }
  round();
  return {
    on(p, src) { if (src === 'mic' && Transport.running) return; core.on(p, src); },
    listen: play,
    hint() { core.hint(); },
  };
}

// ---- chords ----
function exChords(ex, ui) {
  const steps = ex.steps.map(s => chord(s));
  const vs = steps.map(c => voice(c, 59));
  setKbMode('kb');
  lkb.range(...rangeFor(vs.flat().concat([48]), 24));
  ui.prompt((ex.hint ? 'Play each chord, all notes together.' : 'Play each chord from memory. Use Hint if you get stuck.') + (mic ? ' With the mic, play the notes one after another.' : ''));
  ui.hint(true); ui.listen(true);
  let i = 0, mistakes = 0, hints = 0, lastWrong = 0;
  const lk = lock();
  const chips = el('div', 'chips');
  const cEls = steps.map((c, k) => {
    const e = el('span', 'chip big');
    e.append(el('b', '', chordName(c.sym)));
    if (ex.romans) e.append(el('small', '', ex.romans[k]));
    chips.append(e); return e;
  });
  ui.stage.append(chips);
  function mark(showHint) {
    lkb.clear();
    cEls.forEach((c, j) => { c.classList.toggle('cur', j === i); c.classList.toggle('done', j < i); });
    cEls[i]?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
    ui.count(`${Math.min(i + 1, steps.length)} of ${steps.length}`);
    if (i < steps.length && (ex.hint || showHint)) vs[i].forEach(p => lkb.mark(p, 't', nameOf(p)));
    if (i < steps.length && steps[i].slash) ui.fb(`Put ${spell(ABCN[steps[i].bass])} at the bottom.`, '', 0);
    else ui.fb('');
  }
  mark();
  return {
    on(p) {
      if (lk.busy || i >= steps.length) return;
      const c = steps[i];
      if (!c.pcs.includes(pc(p))) {
        lkb.flash(p, 'bad');
        if (performance.now() - lastWrong > 700) { mistakes++; lastWrong = performance.now(); }
        ui.fb(`${nameOf(p)} is not in ${chordName(c.sym)}.`, 'bad', 1500);
        return;
      }
      const cand = [...chordCandidates()];
      const cp = new Set(cand.map(pc));
      if (!c.pcs.every(q => cp.has(q))) return;
      if ([...cp].some(q => !c.pcs.includes(q))) return;
      if (c.slash && pc(Math.min(...cand)) !== c.bass) { ui.fb(`Right notes. Now put ${spell(ABCN[c.bass])} at the bottom.`, 'bad', 2000); return; }
      cand.forEach(q => lkb.flash(q, 'ok'));
      ui.fb(chordName(c.sym) + '!', 'ok', 800);
      i++; recent.length = 0;
      if (i >= steps.length) lk.hold(400, () => ui.finish({ mistakes, total: steps.length, hints }));
      else lk.hold(200, () => mark());
    },
    hint() { if (i < steps.length) { hints++; mark(true); } },
    listen() { if (i < steps.length) playNotesSeq([{ p: vs[i], d: 2 }], 90); },
  };
}

// ---- rhythm ----
const RSYM = { 4: '\u{1D15D}', 3: '\u{1D15E}.', 2: '\u{1D15E}', 1.5: '\u2669.', 1: '\u2669', 0.5: '\u266A', 0.25: '\u{1D161}' };
const RREST = { 4: '\u{1D13B}', 2: '\u{1D13C}', 1: '\u{1D13D}', 0.5: '\u{1D13E}' };
function exRhythm(ex, ui) {
  const meter = ex.meter || 4, evs = []; let b = 0;
  for (const tok of ex.pat.split(/\s+/)) {
    if (!tok || tok === '|') continue;
    const rest = tok[0] === 'r', d = parseFloat(rest ? tok.slice(1) : tok);
    evs.push({ b, d, rest }); b += d;
  }
  const len = b, spb = 60 / ex.bpm;
  setKbMode('kb'); lkb.range(60, 84);
  ui.prompt(`Press any key with each note. ${ex.bpm} beats per minute, ${meter} beats per bar. You get one bar of clicks first.` + (mic ? ' With the mic, use a key in the middle of the keyboard.' : ''));
  ui.listen(true);
  const strip = el('div', 'rstrip');
  const lane = el('div', 'rlane'); strip.append(lane);
  const blocks = evs.map(e => {
    const d = el('div', 'rb' + (e.rest ? ' rest' : ''));
    d.style.left = (e.b / len * 100) + '%'; d.style.width = (e.d / len * 100) + '%';
    d.append(el('span', 'sym', e.rest ? (RREST[e.d] || '\u{1D13D}') : (RSYM[e.d] || '\u2669')));
    lane.append(d); return d;
  });
  for (let k = 0; k <= len; k++) { const t = el('i', 'tick' + (k % meter === 0 ? ' bar' : '')); t.style.left = (k / len * 100) + '%'; lane.append(t); }
  const cursor = el('div', 'rcur'); lane.append(cursor);
  const count = el('div', 'rcount');
  const btns = el('div', 'acts');
  const startB = el('button', 'primary', 'Start');
  btns.append(startB);
  ui.stage.append(count, strip, btns);
  let taps = [], running = false;
  const hook = () => {
    const bt = Transport.beatNow();
    if (bt == null) return;
    cursor.style.left = clamp(bt / len * 100, 0, 100) + '%';
    count.textContent = running && bt < 0 ? String(Math.floor(bt + meter) + 1) : '';
  };
  frameHooks.add(hook);
  function evaluate() {
    running = false; startB.disabled = false; startB.textContent = 'Try again';
    const exp = evs.filter(e => !e.rest);
    const gaps = exp.slice(1).map((e, k) => e.b - exp[k].b);
    const minGap = Math.min(1, ...gaps);
    const tol = Math.min(0.22 / spb, 0.45 * minGap);
    const used = new Set(); let hit = 0, offs = [];
    exp.forEach(e => {
      let best = -1, bd = 1e9;
      taps.forEach((t, k) => { if (used.has(k)) return; const dd = Math.abs(t - e.b); if (dd < bd) { bd = dd; best = k; } });
      const blk = blocks[evs.indexOf(e)];
      if (best >= 0 && bd <= tol) { used.add(best); hit++; offs.push(taps[best] - e.b); blk.classList.add('hit'); }
      else blk.classList.add('miss');
    });
    const extra = taps.filter((t, k) => !used.has(k) && t > -0.5 && t < len + 0.5).length;
    const avg = offs.length ? offs.reduce((x, y) => x + y, 0) / offs.length * spb * 1000 : 0;
    const tip = Math.abs(avg) > 60 ? ` You were about ${Math.round(Math.abs(avg))} ms ${avg > 0 ? 'late' : 'early'} on average.` : '';
    const pass = hit / exp.length >= 0.75 && extra <= Math.max(1, Math.round(exp.length * 0.15));
    if (pass) setTimeout(() => ui.finish({ mistakes: exp.length - hit + extra, total: exp.length, detail: `${hit} of ${exp.length} on time${extra ? `, ${extra} extra` : ''}.${tip}` }), 900);
    else ui.fb(`${hit} of ${exp.length} on time${extra ? `, ${extra} extra` : ''}.${tip} Try again.`, 'bad');
  }
  function start() {
    audio(); taps = []; blocks.forEach(x => x.classList.remove('hit', 'miss'));
    lane.querySelectorAll('.tap').forEach(x => x.remove());
    ui.fb('');
    running = true; startB.disabled = true; startB.textContent = 'Listening…';
    Transport.start({ events: [], len, bpm: ex.bpm, meter, countIn: 1, clicks: true, onEnd: evaluate });
  }
  startB.onclick = start;
  return {
    on(p, src, at) {
      if (!running) return;
      const bt = Transport.beatAt(at);
      if (bt == null || bt < -0.6) return;
      taps.push(bt);
      const m = el('i', 'tap'); m.style.left = clamp(bt / len * 100, 0, 100) + '%'; lane.append(m);
    },
    listen() {
      running = false; startB.disabled = false; startB.textContent = 'Start';
      Transport.start({ events: evs.filter(e => !e.rest).map(e => ({ p: 72, b: e.b, d: e.d * 0.9 })), len, bpm: ex.bpm, meter, countIn: 1, clicks: true });
    },
    destroy() { frameHooks.delete(hook); },
  };
}
document.addEventListener('keydown', e => {
  if (e.code === 'Space' && !/SELECT|INPUT|BUTTON|TEXTAREA/.test(e.target.tagName) && !e.repeat) {
    if (view === 'lesson' && L?.ctrl?.on && L.lesson.ex[L.step]?.t === 'rhythm') { e.preventDefault(); L.ctrl.on(60, 'key', performance.now()); }
  }
});

// ---- read notes ----
function exRead(ex, ui) {
  const pool = ex.pool.split(/\s+/);
  const ps = pool.map(nn);
  setKbMode('kb');
  lkb.range(...rangeFor(ps, 24));
  ui.prompt('Play the note shown on the staff.');
  ui.hint(true); ui.listen(true);
  const fig = el('div', 'lfig'); ui.stage.append(fig);
  let r = 0, mistakes = 0, hints = 0, cur = null, prev = null;
  const lk = lock();
  function next() {
    lkb.clear();
    do { cur = pick(pool); } while (cur === prev && pool.length > 1);
    prev = cur;
    fig.innerHTML = staffSVG(cur, ex.clef);
    ui.count(`${r + 1} of ${ex.rounds}`);
  }
  next();
  return {
    on(p, src) {
      if (lk.busy) return;
      const want = nn(cur);
      if (p === want || (src === 'mic' && pc(p) === pc(want))) {
        lkb.flash(p, 'ok'); ui.fb(`Yes, ${spell(cur)}.`, 'ok', 900); r++;
        if (r >= ex.rounds) lk.hold(450, () => ui.finish({ mistakes, total: ex.rounds, hints }));
        else lk.hold(350, next);
      } else {
        lkb.flash(p, 'bad'); mistakes++;
        ui.fb(pc(p) === pc(want) ? `Right letter, ${spell(cur)}, but in another octave. Check where it sits on the staff.` : `That was ${nameOf(p)}.`, 'bad');
      }
    },
    hint() { hints++; lkb.mark(nn(cur), 't', spell(cur)); },
    listen() { const v = tone(nn(cur), 0, 0.6); if (v) release(v, ac.currentTime + 0.9); },
  };
}

// ---- quiz ----
const KEYSIGS = [['C major', 'No sharps or flats'], ['G major', '1 sharp'], ['D major', '2 sharps'], ['A major', '3 sharps'], ['E major', '4 sharps'], ['F major', '1 flat'], ['B♭ major', '2 flats'], ['E♭ major', '3 flats'], ['A minor', 'No sharps or flats'], ['E minor', '1 sharp'], ['D minor', '1 flat']];
const PROGS = [['I IV V I', ['C', 'F', 'G', 'C']], ['I V vi IV', ['C', 'G', 'Am', 'F']], ['vi IV I V', ['Am', 'F', 'C', 'G']], ['ii V I', ['Dm7', 'G7', 'Cmaj7', 'Cmaj7']]];
function quizQ(kind) {
  const rnd = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
  if (kind === 'hilo') {
    const a = rnd(55, 76), b = a + pick([-7, -5, -4, -3, -2, -1, 1, 2, 3, 4, 5, 7]);
    return { q: 'Is the second note higher or lower?', opts: ['Higher', 'Lower'], ans: b > a ? 'Higher' : 'Lower', play: () => playNotesSeq([{ p: a, d: 1 }, { p: b, d: 1.4 }], 80) };
  }
  if (kind === 'interval') {
    const set = [[2, '2nd'], [4, '3rd'], [5, '4th'], [7, '5th'], [12, 'Octave']];
    const [st, name] = pick(set), r = rnd(55, 67);
    return { q: 'What interval is this?', opts: set.map(x => x[1]), ans: name, play: () => playNotesSeq([{ p: r, d: 1 }, { p: r + st, d: 1 }, { p: [r, r + st], d: 1.6 }], 80) };
  }
  if (kind === 'majmin') {
    const r = rnd(55, 64), minor = Math.random() < 0.5, v = [r, r + (minor ? 3 : 4), r + 7];
    return { q: 'Major or minor chord?', opts: ['Major', 'Minor'], ans: minor ? 'Minor' : 'Major', play: () => playNotesSeq([{ p: v, d: 1.6 }, { p: v[0], d: 0.6 }, { p: v[1], d: 0.6 }, { p: v[2], d: 1 }], 90) };
  }
  if (kind === 'prog') {
    const [name, chs] = pick(PROGS);
    return { q: 'Which progression is this?', opts: PROGS.map(x => x[0]), ans: name,
      play: () => playNotesSeq(chs.map(c => { const ch = chord(c); return { p: [voice(ch, 43)[0], ...voice(ch, 59)], d: 2 }; }), 100) };
  }
  if (kind === 'keysig') {
    const [k, a] = pick(KEYSIGS);
    const others = shuffle([...new Set(KEYSIGS.map(x => x[1]).filter(x => x !== a))]).slice(0, 3);
    return { q: `What is the key signature of ${k}?`, opts: shuffle([a, ...others]), ans: a };
  }
  if (kind === 'roman') {
    const key = keyById(pick(['C', 'G', 'F', 'D'])), nums = ['I', 'ii', 'iii', 'IV', 'V', 'vi'];
    const n = pick(nums), ans = chordName(roman(n, key));
    const others = shuffle(nums.filter(x => x !== n)).slice(0, 3).map(x => chordName(roman(x, key)));
    return { q: `In ${key.name}, which chord is ${n}?`, opts: shuffle([ans, ...others]), ans };
  }
}
function exQuiz(ex, ui) {
  setKbMode('none');
  let r = 0, mistakes = 0, q = null, tried = false;
  const qt = el('div', 'qq'), opts = el('div', 'qopts');
  ui.stage.append(qt, opts);
  function next() {
    q = quizQ(ex.kind); tried = false;
    ui.count(`${r + 1} of ${ex.rounds}`);
    ui.prompt(q.play ? 'Listen, then choose. Press Listen to hear it again.' : 'Choose the answer.');
    ui.listen(!!q.play);
    qt.textContent = q.q; opts.textContent = '';
    q.opts.forEach(o => {
      const b = el('button', 'qopt', o);
      b.onclick = () => {
        if (o === q.ans) {
          b.classList.add('ok'); ui.fb(tried ? 'Yes, got it.' : 'Correct!', 'ok', 900); r++;
          opts.querySelectorAll('button').forEach(x => x.disabled = true);
          setTimeout(() => r >= ex.rounds ? ui.finish({ mistakes, total: ex.rounds }) : next(), 750);
        } else {
          b.classList.add('bad'); b.disabled = true; if (!tried) mistakes++; tried = true;
          ui.fb('Not quite. ' + (q.play ? 'Listen again.' : 'Try another answer.'), 'bad', 1600);
          if (q.play) setTimeout(q.play, 300);
        }
      };
      opts.append(b);
    });
    if (q.play) setTimeout(q.play, 350);
  }
  next();
  return { listen() { q?.play?.(); } };
}

// ---- play along in a lesson ----
function exSong(ex, ui) {
  setKbMode('song');
  const def = typeof ex.song === 'string' ? songDef(ex.song) : ex.song;
  const song = buildSong(def);
  ui.box.remove();
  $('lsong').hidden = false;
  $('lsongname').textContent = ex.title || def.name;
  const o = lessonPlayer.o;
  o.speed = ex.speed || 1; o.wait = ex.wait !== false; o.hands = ex.hands || 'both'; o.anyOct = ex.anyOct ?? true; o.fit = true;
  $('lpspeed').value = String(o.speed); if (!$('lpspeed').value) { $('lpspeed').value = '1'; o.speed = 1; }
  $('lpwait').classList.toggle('on', o.wait);
  lessonPlayer.load(song);
  requestAnimationFrame(() => lessonPlayer.layout());
  $('lpstatus').textContent = o.wait ? 'Press Start. The notes wait for you at the line.' : 'Press Start and play along.';
  const handsTxt = o.hands === 'r' ? 'Right hand' : o.hands === 'l' ? 'Left hand' : 'Both hands';
  $('lphands').textContent = handsTxt;
  let mistakesTotal = 0;
  return {
    on: p => lessonPlayer.on(p),
    songFrame() {
      const g = lessonPlayer.progress();
      if (lessonPlayer.waiting) $('lpstatus').textContent = 'Waiting for you';
      else if (lessonPlayer.playing && g.inputSeen) $('lpstatus').textContent = `${g.hit} of ${g.passed} notes` + (g.wrong ? ` · ${g.wrong} extra` : '');
    },
    songEnd(r) {
      if (!r.inputSeen) { $('lpstatus').textContent = 'Finished. Press Start and play along to complete it.'; return; }
      const acc = r.total ? r.hit / r.total : 0;
      if (o.wait || acc >= (ex.pass || 0.7)) ui.finish({ mistakes: o.wait ? r.wrong : r.total - r.hit + Math.floor(r.wrong / 2), total: r.total, detail: `You played ${r.hit} of ${r.total} notes${r.wrong ? ` with ${r.wrong} extra` : ''}.` });
      else { mistakesTotal += r.wrong; $('lpstatus').textContent = `You played ${r.hit} of ${r.total} notes. Aim for ${Math.round((ex.pass || 0.7) * 100)}%. Try a slower speed or turn on Wait.`; }
    },
  };
}
$('lpplay').onclick = () => lessonPlayer.toggle();
$('lprestart').onclick = () => lessonPlayer.restart();
[0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.2].forEach(s => $('lpspeed').append(new Option(Math.round(s * 100) + '%', s)));
$('lpspeed').onchange = e => { lessonPlayer.o.speed = +e.target.value; };
$('lpwait').onclick = () => { const o = lessonPlayer.o; o.wait = !o.wait; $('lpwait').classList.toggle('on', o.wait); lessonPlayer.rebuild(); };

// ---- free play rules ----
function exFree(ex, ui) {
  setKbMode('kb'); lkb.range(48, 84);
  const trail = el('div', 'chips trail'); ui.stage.append(trail);
  const addChip = (p, cls) => { const c = el('span', 'chip ' + cls); c.append(el('b', '', nameOf(p))); trail.append(c); while (trail.children.length > 16) trail.firstChild.remove(); };
  let count = 0, outside = 0, phraseTimer = 0, phrase = [], state = 'q', wins = 0, log = [];
  const btns = el('div', 'acts'); ui.stage.append(btns);
  if (ex.rule === 'scale') {
    for (let q = lkb.lo; q <= lkb.hi; q++) if (ex.pcs.includes(pc(q))) lkb.mark(q, 'dot', '');
    ui.prompt(`Improvise with the marked notes over the backing. ${ex.need} notes to finish.`);
    const bk = el('button', 'ghost', 'Backing on');
    let backing = true;
    const startBacking = () => {
      const evs = [];
      ex.backing.forEach((c, k) => { const ch = chord(c); voice(ch, 48).forEach(p => evs.push({ p, b: k * 4, d: 4, v: 0.3 })); evs.push({ p: voice(ch, 36)[0], b: k * 4, d: 2, v: 0.4 }); evs.push({ p: voice(ch, 36)[0], b: k * 4 + 2, d: 2, v: 0.35 }); });
      Transport.start({ events: evs, len: ex.backing.length * 4, bpm: ex.bpm, loop: true });
    };
    bk.onclick = () => { backing = !backing; bk.textContent = backing ? 'Backing on' : 'Backing off'; bk.classList.toggle('on', backing); if (backing) startBacking(); else Transport.stop(); };
    bk.classList.add('on'); btns.append(bk);
    setTimeout(() => { if (L?.ctrl && backing && !mic) { audio(); startBacking(); } else if (mic) { backing = false; bk.textContent = 'Backing off'; } }, 300);
    ui.count(`0 of ${ex.need}`);
    return {
      on(p) {
        if (ex.pcs.includes(pc(p))) { count++; lkb.flash(p, 'ok'); addChip(p, 'done'); }
        else { outside++; lkb.flash(p, 'bad'); addChip(p, 'off'); }
        ui.count(`${count} of ${ex.need}`);
        if (count >= ex.need) { Transport.stop(); ui.finish({ mistakes: outside, total: count + outside, detail: `${count} notes from the scale${outside ? `, ${outside} outside it` : ''}.` }); }
      },
      destroy() { Transport.stop(); },
    };
  }
  if (ex.rule === 'motif') {
    ui.prompt('Play a 3 or 4 note idea, then the same shape starting on another note. Do it twice.');
    ui.count('0 of 2'); ui.listen(true);
    return {
      on(p) {
        log.push(p); addChip(p, ''); if (log.length > 16) log.shift();
        for (const k of [3, 4]) {
          if (log.length < 2 * k) continue;
          const a = log.slice(-2 * k, -k), b = log.slice(-k);
          // compare the shape in scale steps, so C D E matches E F G
          const DIA = [0, 0.5, 1, 1.5, 2, 3, 3.5, 4, 4.5, 5, 5.5, 6], dia = x => Math.floor(x / 12) * 7 + DIA[pc(x)];
          const ia = a.slice(1).map((x, j) => dia(x) - dia(a[j])), ib = b.slice(1).map((x, j) => dia(x) - dia(b[j]));
          if (a[0] !== b[0] && ia.every((x, j) => Math.abs(x - ib[j]) < 0.6) && ia.some(x => x !== 0)) {
            wins++; log = []; ui.count(`${wins} of 2`);
            trail.querySelectorAll('.chip').forEach(c => c.classList.add('done'));
            ui.fb(`A sequence: the same shape from ${nameOf(a[0])} and from ${nameOf(b[0])}.`, 'ok', 2500);
            if (wins >= 2) setTimeout(() => ui.finish({ mistakes: 0, total: 2 }), 900);
            return;
          }
        }
      },
      listen() { playNotesSeq(parseTune(L.lesson.demo), 100); },
    };
  }
  // question and answer
  ui.prompt('Play a phrase that ends on G, pause, then a phrase that ends on C.');
  ui.count('Question'); ui.listen(true);
  const closePhrase = () => {
    const ph = phrase; phrase = [];
    trail.append(el('span', 'sep', '·'));
    if (ph.length < 3) { ui.fb('Make each phrase at least three notes.', 'bad', 2000); return; }
    const end = pc(ph[ph.length - 1]);
    if (state === 'q') {
      if ([7, 11, 2].includes(end)) { state = 'a'; ui.count('Answer'); ui.fb(`That ends on ${nameOf(end + 60)}: it sounds like a question. Now answer and end on C.`, 'ok'); }
      else if (end === 0) ui.fb('That one already sounds finished. For the question, end on G.', 'bad');
      else ui.fb(`That ended on ${nameOf(end + 60)}. Try ending the question on G.`, 'bad');
    } else {
      if (end === 0) { ui.fb('Question and answer. That is a melody.', 'ok'); setTimeout(() => ui.finish({ mistakes: 0, total: 1 }), 1100); state = 'x'; }
      else ui.fb(`The answer ended on ${nameOf(end + 60)}. End it on C to sound finished.`, 'bad');
    }
  };
  return {
    on(p) {
      if (state === 'x') return;
      phrase.push(p); addChip(p, '');
      clearTimeout(phraseTimer); phraseTimer = setTimeout(closePhrase, 1100);
    },
    listen() { playNotesSeq(parseTune(L.lesson.demo), 100); },
    destroy() { clearTimeout(phraseTimer); },
  };
}

// ---- studio goals ----
const GOALS = {
  chords: { text: 'Save a song with at least 4 bars of chords.', test: () => mySongs.some(s => s.bars.length >= 4) },
  melody: { text: 'Save a song with at least 8 melody notes.', test: () => mySongs.some(s => s.melody.length >= 8) },
  form: { text: 'Save a song with at least 8 bars and 16 melody notes.', test: () => mySongs.some(s => s.bars.length >= 8 && s.melody.length >= 16) },
  export: { text: 'Export one of your songs.', test: () => !!P.exported },
};
function checkStudioGoals() {
  let changed = false;
  for (const l of LESSONS) l.ex.forEach((e, i) => {
    if (e.t !== 'studio' || !GOALS[e.goal].test()) return;
    const key = l.id + '.' + i;
    if (!P.ex[key]) { P.ex[key] = 3; changed = true; }
    if (l.ex.every((x, j) => P.ex[l.id + '.' + j]) && !P.done[l.id]) { P.done[l.id] = 3; changed = true; }
  });
  if (changed) saveProgress();
}
let returnLesson = null;
function exStudio(ex, ui) {
  setKbMode('none');
  const g = GOALS[ex.goal], ok = g.test();
  ui.prompt(g.text);
  const acts = el('div', 'acts');
  const open = el('button', ok ? 'ghost' : 'primary', 'Open the studio');
  open.onclick = () => { returnLesson = L.lesson.id; go('#studio'); };
  acts.append(open);
  if (ok) {
    ui.fb('Done. You already have a song that does this.', 'ok');
    const fin = el('button', 'primary', 'Mark complete'); fin.onclick = () => ui.finish({ mistakes: 0, total: 1, detail: 'Studio task complete.' });
    acts.append(fin);
  }
  ui.stage.append(acts);
  return {};
}

// =====================================================================
// songs: play along
// =====================================================================
const songsPlayer = makePlayer($('cv'), {
  onState: on => { $('play').textContent = on ? 'Pause' : 'Play'; },
  onEnd: r => { const t = r.inputSeen ? `Finished. You played ${r.hit} of ${r.total} notes. Press Play to go again.` : 'Finished. Press Play to go again.'; $('msg').textContent = t; },
  onFrame: () => songsFrame(),
  onSeek: () => updLoop(),
});
const SP = { speed: 1, wait: false, hands: 'both', sound: true, songId: 's-ode', fit: true };
try { Object.assign(SP, JSON.parse(localStorage.getItem('pa.settings') || '{}')); } catch (e) {}
const saveSP = () => { try { localStorage.setItem('pa.settings', JSON.stringify(SP)); } catch (e) {} };
let midiFiles = [];
try { midiFiles = JSON.parse(localStorage.getItem('pa.songs') || '[]'); } catch (e) {}
const tempSongs = new Map();
function parseMidi(buf, fname) {
  const v = new DataView(buf);
  let pos = 0;
  const u8 = () => v.getUint8(pos++);
  const u16 = () => { const x = v.getUint16(pos); pos += 2; return x; };
  const u32 = () => { const x = v.getUint32(pos); pos += 4; return x; };
  const tag = () => { let s = ''; for (let i = 0; i < 4; i++) s += String.fromCharCode(u8()); return s; };
  const vlq = () => { let x = 0, b; do { b = u8(); x = (x << 7) | (b & 127); } while (b & 128); return x; };
  if (tag() !== 'MThd') throw new Error('This is not a MIDI file.');
  const hlen = u32(); u16(); const ntrk = u16(); const div = u16();
  pos = 8 + hlen;
  let tpq = div, smpte = 0;
  if (div & 0x8000) { const fps = 256 - (div >> 8); smpte = fps * (div & 255); }
  const tempos = [], raw = [];
  for (let tr = 0; tr < ntrk && pos < buf.byteLength - 8; tr++) {
    const id = tag(), len = u32(), end = Math.min(pos + len, buf.byteLength);
    if (id !== 'MTrk') { pos = end; continue; }
    let tick = 0, rs = 0; const open = new Map();
    while (pos < end) {
      tick += vlq();
      let st = v.getUint8(pos);
      if (st >= 0x80) pos++; else st = rs;
      if (st === 0xFF) {
        const type = u8(), l = vlq();
        if (type === 0x51 && l === 3) tempos.push({ tick, us: (v.getUint8(pos) << 16) | (v.getUint8(pos + 1) << 8) | v.getUint8(pos + 2) });
        pos += l;
      } else if (st === 0xF0 || st === 0xF7) { pos += vlq(); }
      else {
        if (st < 0x80) throw new Error('This MIDI file looks damaged.');
        rs = st;
        const hi = st & 0xF0, ch = st & 15, d1 = u8(), d2 = (hi === 0xC0 || hi === 0xD0) ? 0 : u8();
        const key = ch * 128 + d1;
        if (hi === 0x90 && d2 > 0) { if (!open.has(key)) open.set(key, []); open.get(key).push(tick); }
        else if (hi === 0x80 || hi === 0x90) { const a = open.get(key); if (a && a.length) raw.push({ p: d1, on: a.shift(), off: tick, tr, ch }); }
      }
    }
    for (const [key, a] of open) for (const on of a) raw.push({ p: key % 128, on, off: tick, tr, ch: key >> 7 });
    pos = end;
  }
  tempos.sort((a, b) => a.tick - b.tick);
  const segs = []; let secAt = 0, lastTick = 0, us = 500000;
  for (const t of tempos) { secAt += (t.tick - lastTick) * us / 1e6 / tpq; segs.push({ tick: t.tick, sec: secAt, us: t.us }); lastTick = t.tick; us = t.us; }
  const toSec = tick => {
    if (smpte) return tick / smpte;
    let s = { tick: 0, sec: 0, us: 500000 };
    for (const g of segs) { if (g.tick <= tick) s = g; else break; }
    return s.sec + (tick - s.tick) * s.us / 1e6 / tpq;
  };
  let notes = raw.filter(n => n.ch !== 9).slice(0, 30000).map(n => ({ p: n.p, t: toSec(n.on), d: Math.max(0.06, toSec(n.off) - toSec(n.on)), tr: n.tr, ch: n.ch }));
  if (!notes.length) throw new Error('No piano notes found in this file.');
  const byTr = new Map();
  for (const n of notes) { const a = byTr.get(n.tr) || []; a.push(n.p); byTr.set(n.tr, a); }
  const avg = a => a.reduce((x, y) => x + y, 0) / a.length;
  if (byTr.size >= 2) {
    const ranked = [...byTr.entries()].map(([tr, a]) => ({ tr, m: avg(a) })).sort((a, b) => b.m - a.m);
    const right = new Set(ranked.slice(0, Math.ceil(ranked.length / 2)).map(r => r.tr));
    if (ranked.length > 2) { right.clear(); ranked.forEach(r => { if (r.m >= 58) right.add(r.tr); }); if (!right.size) right.add(ranked[0].tr); }
    notes.forEach(n => n.h = right.has(n.tr) ? 0 : 1);
  } else notes.forEach(n => n.h = n.p >= 60 ? 0 : 1);
  const t0 = Math.min(...notes.map(n => n.t));
  notes = notes.map(n => ({ p: fold(n.p), t: n.t - t0, d: n.d, h: n.h }));
  const first = segs.find(g => g.tick === 0);
  const beat = smpte ? 0.5 : (first ? first.us : 500000) / 1e6;
  return finishSong({ name: fname.replace(/\.midi?$/i, ''), beat, notes });
}
function loadMidiRec(rec) {
  const bin = atob(rec.data), u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  const s = parseMidi(u.buffer, rec.name); s.id = rec.id; return s;
}
function songById(id) {
  const d = songDef(id); if (d) return buildSong(d);
  const m = midiFiles.find(x => x.id === id); if (m) return loadMidiRec(m);
  if (tempSongs.has(id)) return tempSongs.get(id);
  const my = mySongs.find(x => 'my-' + x.id === id); if (my) { const s = studioToPlay(my); s.id = id; return s; }
  return null;
}
function fillSongList() {
  const sel = $('song'); sel.textContent = '';
  const grp = (label, items) => { if (!items.length) return; const g = document.createElement('optgroup'); g.label = label; items.forEach(([id, n]) => g.append(new Option(n, id))); sel.append(g); };
  grp('Songs', SONGS.filter(s => !s.lesson).map(s => [s.id, s.name]));
  grp('Lesson pieces', SONGS.filter(s => s.lesson).map(s => [s.id, s.name]));
  grp('Your songs', mySongs.map(s => ['my-' + s.id, s.name]));
  grp('Your MIDI files', midiFiles.map(r => [r.id, r.name]).concat([...tempSongs].filter(([id]) => !midiFiles.some(r => r.id === id)).map(([id, s]) => [id, s.name])));
  sel.value = SP.songId;
  if (!sel.value) sel.value = 's-ode';
}
function loadSong(id) {
  let s = null;
  try { s = songById(id); } catch (e) { toast(e.message || 'That song could not be opened.', 6000); }
  if (!s) { s = buildSong(songDef('s-ode')); id = 's-ode'; }
  SP.songId = id; saveSP();
  $('song').value = id;
  songsPlayer.load(s);
  $('pos').max = s.dur.toFixed(2);
  $('tend').textContent = fmt(s.dur);
  $('msg').textContent = '';
  updLoop();
  const d = songDef(id);
  if (d?.note && view === 'songs') toast(d.note, 8000);
}
const fmt = s => { s = Math.max(0, s); return Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0'); };
let dragging = false;
function songsFrame() {
  const pl = songsPlayer, s = pl.song; if (!s) return;
  if (!dragging) $('pos').value = Math.max(0, pl.t).toFixed(2);
  $('tnow').textContent = fmt(pl.t);
  const g = pl.progress();
  $('score').textContent = pl.waiting ? 'Waiting for you' : (g.inputSeen && g.passed ? `${g.hit} of ${g.passed} notes` + (g.wrong ? ` · ${g.wrong} extra` : '') : '');
}
function updLoop() {
  const s = songsPlayer.song; if (!s) return;
  const [a, b] = songsPlayer.loop, band = $('loopband'), btn = $('loop');
  if (a === null) { band.style.display = 'none'; btn.textContent = 'Loop from here'; btn.classList.remove('on'); return; }
  const x = Math.max(0, a) / s.dur * 100, e = (b ?? Math.max(songsPlayer.t, a)) / s.dur * 100;
  band.style.display = 'block'; band.style.left = x + '%'; band.style.width = Math.max(1, e - x) + '%';
  btn.textContent = b === null ? 'Loop to here' : 'Clear loop'; btn.classList.toggle('on', b !== null);
}
function syncSP() {
  const o = songsPlayer.o; o.speed = SP.speed; o.wait = SP.wait; o.hands = SP.hands; o.fit = SP.fit; o.anyOct = false;
  $('wait').classList.toggle('on', SP.wait);
  $('sound').classList.toggle('on', S.sound); $('sound').textContent = S.sound ? 'Sound on' : 'Sound off';
  $('fit').textContent = SP.fit ? 'Song keys' : 'All 61 keys';
}
[0.25, 0.4, 0.5, 0.6, 0.75, 0.9, 1, 1.25, 1.5].forEach(s => $('speed').append(new Option(Math.round(s * 100) + '% speed', s)));
$('speed').value = String(SP.speed); if (!$('speed').value) { SP.speed = 1; $('speed').value = '1'; }
$('speed').onchange = e => { SP.speed = +e.target.value; saveSP(); syncSP(); };
$('hands').value = SP.hands;
$('hands').onchange = e => { SP.hands = e.target.value; saveSP(); syncSP(); songsPlayer.rebuild(); };
$('wait').onclick = () => { SP.wait = !SP.wait; saveSP(); syncSP(); songsPlayer.rebuild(); if (SP.wait) toast('The notes will stop at the line until you press the right keys.'); };
$('sound').onclick = () => { S.sound = !S.sound; saveSettings(); syncSP(); };
$('fit').onclick = () => { SP.fit = !SP.fit; saveSP(); syncSP(); songsPlayer.refit(); };
$('play').onclick = () => songsPlayer.toggle();
$('restart').onclick = () => { songsPlayer.restart(); $('msg').textContent = ''; };
$('song').onchange = e => loadSong(e.target.value);
$('pos').addEventListener('pointerdown', () => dragging = true);
$('pos').addEventListener('pointerup', () => dragging = false);
$('pos').addEventListener('input', e => songsPlayer.seek(+e.target.value));
$('loop').onclick = () => {
  const [a, b] = songsPlayer.loop, t = songsPlayer.t;
  if (a === null) { songsPlayer.setLoop(Math.max(0, t - 0.15), null); toast('Loop starts here. Press Loop to here at the end of the section.'); }
  else if (b === null) {
    if (t - a < 0.5) { toast('Move a little further into the song first, then press Loop to here.'); return; }
    songsPlayer.setLoop(a, t); toast('This section now repeats.');
  } else songsPlayer.setLoop(null, null);
  updLoop();
};
$('file').onchange = async e => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  try {
    const buf = await f.arrayBuffer();
    const s = parseMidi(buf.slice(0), f.name);
    const id = 'f-' + Date.now().toString(36);
    s.id = id; tempSongs.set(id, s);
    if (buf.byteLength < 400000) {
      let bin = ''; const u = new Uint8Array(buf);
      for (let i = 0; i < u.length; i++) bin += String.fromCharCode(u[i]);
      const rec = { id, name: s.name, data: btoa(bin) };
      try { midiFiles = [rec, ...midiFiles].slice(0, 12); localStorage.setItem('pa.songs', JSON.stringify(midiFiles)); } catch (er) { midiFiles = midiFiles.filter(x => x.id !== id); }
    }
    SP.songId = id; fillSongList(); loadSong(id);
    toast(`Opened ${s.name}: ${s.notes.length} notes.`);
  } catch (er) { toast(er.message || 'That file could not be opened as MIDI.', 7000); }
};
document.addEventListener('keydown', e => {
  if (view === 'songs' && e.code === 'Space' && !/SELECT|INPUT|BUTTON/.test(e.target.tagName)) { e.preventDefault(); songsPlayer.toggle(); }
});

// =====================================================================
// studio: write songs
// =====================================================================
const STYLES = [['block', 'Held chords'], ['pulse', 'Pulse'], ['broken', 'Broken chords'], ['alberti', 'Alberti'], ['r58', 'Root, fifth, octave'], ['waltz', 'Waltz (3/4)']];
const PRESETS = {
  major: [['I V vi IV', 'Pop'], ['I IV V I', 'Classic'], ['vi IV I V', 'Emotional'], ['I vi IV V', '50s'], ['ii7 V7 Imaj7 Imaj7', 'Jazz'], ['I IV I V', 'Folk'], ['I bVII IV I', 'Rock']],
  minor: [['i VI III VII', 'Epic'], ['i iv V i', 'Classic minor'], ['i VII VI VII', 'Driving'], ['i iv VII III', 'Ballad']],
};
const PALETTE = {
  major: ['I', 'ii', 'iii', 'IV', 'V', 'vi', 'vii°', 'V7', 'Imaj7', 'ii7', 'IVmaj7', 'vi7', 'bVII'],
  minor: ['i', 'ii°', 'III', 'iv', 'v', 'V', 'VI', 'VII', 'V7', 'iv7', 'i7'],
};
const newSong = () => ({ id: null, name: 'My song', key: 'C', bpm: 90, meter: 4, style: 'block', bars: ['I', 'V', 'vi', 'IV'], melody: [], updated: 0 });
let st = newSong();
try { const d = JSON.parse(localStorage.getItem('pp.draft') || 'null'); if (d && d.bars) st = d; } catch (e) {}
let sel = 0, undo = [], rec = null, typing = false, typeLen = 1, cursor = null, playingS = false, quant = 0.5;
const skb = makeKB($('skb'));
const sKey = () => keyById(st.key);
const symAt = i => { try { return roman(st.bars[i], sKey()); } catch (e) { return 'C'; } };
const saveDraft = () => { try { localStorage.setItem('pp.draft', JSON.stringify(st)); } catch (e) {} };
function pushUndo() { undo.push(JSON.stringify({ bars: st.bars, melody: st.melody })); if (undo.length > 40) undo.shift(); }
function doUndo() { const u = undo.pop(); if (!u) return toast('Nothing to undo.'); const d = JSON.parse(u); st.bars = d.bars; st.melody = d.melody; cursor = null; studioRender(); saveDraft(); }
const lenBeats = () => st.bars.length * st.meter;
function accEvents() {
  const evs = [];
  st.bars.forEach((rn, i) => {
    const sym = symAt(i), style = st.style === 'waltz' && st.meter !== 3 ? 'block' : st.style;
    let b = i * st.meter;
    for (const it of parseTune(accomp([sym], style, st.meter))) { for (const p of it.p) evs.push({ p, b, d: it.d, v: 0.38 }); b += it.d; }
  });
  return evs;
}
function melodyEvents() { return st.melody.map(n => ({ p: n.p, b: n.b, d: n.d, v: 0.62 })); }
function studioShow() {
  sink = studioSink;
  $('sback').hidden = !returnLesson;
  studioRender();
  requestAnimationFrame(drawRoll);
}
function studioRender() {
  const key = sKey();
  $('sname').value = st.name; $('skey').value = st.key; $('stempo').value = String(st.bpm); $('sstyle').value = st.style; $('smeter').value = String(st.meter);
  // bars
  const bars = $('sbars'); bars.textContent = '';
  st.bars.forEach((rn, i) => {
    const b = el('button', 'sbarb' + (i === sel ? ' on' : ''));
    b.append(el('small', '', `${i + 1} · ${rn}`), el('b', '', chordName(symAt(i))));
    b.onclick = () => { sel = i; audio(); playNotesSeq([{ p: voice(chord(symAt(i)), 55), d: 1.5 }], 100); studioRender(); };
    bars.append(b);
  });
  // palette
  const pal = $('spal'); pal.textContent = '';
  PALETTE[key.mode].forEach(rn => {
    let sym; try { sym = roman(rn, key); } catch (e) { return; }
    const b = el('button', 'palb'); b.append(el('b', '', chordName(sym)), el('small', '', rn));
    b.onclick = () => {
      pushUndo(); st.bars[sel] = rn; audio(); playNotesSeq([{ p: voice(chord(sym), 55), d: 1.5 }], 100);
      sel = Math.min(sel + 1, st.bars.length - 1); studioRender(); saveDraft();
    };
    pal.append(b);
  });
  const ps = $('spreset'); ps.textContent = ''; ps.append(new Option('Progressions…', ''));
  PRESETS[key.mode].forEach(([p, n]) => ps.append(new Option(`${n}: ${p}`, p)));
  $('stype').classList.toggle('on', typing);
  $('stypelen').hidden = !typing; $('srest').hidden = !typing;
  $('sinfo').textContent = `${st.bars.length} bars · ${st.melody.length} melody notes`;
  markScale();
  drawRoll();
}
function markScale(chSym) {
  skb.clear();
  const sc = scalePcs(sKey());
  for (let q = skb.lo; q <= skb.hi; q++) if (sc.includes(pc(q))) skb.mark(q, 'dot', '');
  if (chSym) { const ch = chord(chSym); for (let q = skb.lo; q <= skb.hi; q++) if (ch.pcs.includes(pc(q))) skb.mark(q, 'soft', ''); }
}
let lastBar = -1;
function studioPlay(recording) {
  if (Transport.running) { Transport.stop(); return; }
  audio();
  const evs = accEvents().concat(recording ? [] : melodyEvents());
  playingS = true; lastBar = -1;
  if (recording) { pushUndo(); rec = { notes: [], open: new Map() }; if (mic) toast('Recording with the mic: wear headphones so it hears only your piano, not the chords.', 6000); }
  $('splay').textContent = 'Stop'; $('srec').classList.toggle('on', !!recording); $('srec').textContent = recording ? 'Stop' : 'Record';
  Transport.start({
    events: evs, len: lenBeats(), bpm: st.bpm, meter: st.meter, countIn: recording ? 1 : 0, clicks: recording || $('sclick').classList.contains('on'), noGuard: !!(recording && mic),
    onBeat: b => { const bar = Math.floor(b / st.meter); if (bar !== lastBar && bar >= 0 && bar < st.bars.length) { lastBar = bar; markScale(symAt(bar)); } },
    onStop: () => studioStopped(),
  });
}
function studioStopped() {
  playingS = false;
  $('splay').textContent = 'Play'; $('srec').classList.remove('on'); $('srec').textContent = 'Record';
  if (rec) {
    const end = lenBeats(), r = rec; rec = null;
    for (const [p, n] of r.open) r.notes.push({ p, b: n.b, d: Math.max(0.1, end - n.b) });
    const q = quant;
    let notes = r.notes.filter(n => n.b > -0.3 && n.b < end).map(n => {
      let b = Math.max(0, n.b), d = n.d;
      if (q) { b = Math.round(b / q) * q; d = Math.max(q, Math.round(d / q) * q); }
      return { p: n.p, b: +b.toFixed(3), d: +Math.min(d, end - b).toFixed(3) };
    }).filter(n => n.d > 0 && n.b < end);
    if (notes.length) { st.melody = notes; toast(`Recorded ${notes.length} notes.`); saveDraft(); }
    else { undo.pop(); toast('Nothing was recorded. Play while the chords run.'); }
  }
  markScale(); drawRoll();
}
const studioSink = {
  on(p, src, at) {
    if (rec) { const b = Transport.beatAt(at); if (b != null) rec.open.set(p, { b }); return; }
    if (typing && !playingS) {
      pushUndo();
      const c = cursor ?? st.melody.reduce((m, n) => Math.max(m, n.b + n.d), 0);
      if (c >= lenBeats()) { toast('The song is full. Add bars to keep going.'); undo.pop(); return; }
      st.melody.push({ p, b: c, d: Math.min(typeLen, lenBeats() - c) });
      st.melody.sort((a, b) => a.b - b.b);
      cursor = c + typeLen; saveDraft(); studioRender();
    }
  },
  off(p) {
    if (rec && rec.open.has(p)) { const n = rec.open.get(p); rec.open.delete(p); const b = Transport.beatNow(); rec.notes.push({ p, b: n.b, d: Math.max(0.1, (b ?? n.b) - n.b) }); }
  },
};
// piano roll
const rcv = $('sroll'), rctx = rcv.getContext('2d');
let rollGeom = null;
function drawRoll() {
  const r = rcv.getBoundingClientRect(); if (!r.width) return;
  const dpr = Math.min(2.5, window.devicePixelRatio || 1);
  rcv.width = Math.round(r.width * dpr); rcv.height = Math.round(r.height * dpr);
  rctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const W = r.width, H = r.height, len = lenBeats();
  const ps = st.melody.map(n => n.p);
  let lo = Math.min(60, ...ps) - 3, hi = Math.max(79, ...ps) + 3;
  const top = 18, rowH = (H - top) / (hi - lo + 1), bw = W / len;
  rollGeom = { lo, hi, top, rowH, bw, W, H };
  rctx.fillStyle = '#17161c'; rctx.fillRect(0, 0, W, H);
  for (let p = lo; p <= hi; p++) if (isBlack(p)) { rctx.fillStyle = '#1b1a21'; rctx.fillRect(0, top + (hi - p) * rowH, W, rowH); }
  const sc = scalePcs(sKey());
  // chord tones shading
  st.bars.forEach((rn, i) => {
    const ch = chord(symAt(i));
    for (let p = lo; p <= hi; p++) if (ch.pcs.includes(pc(p))) { rctx.fillStyle = 'rgba(255,216,77,.07)'; rctx.fillRect(i * st.meter * bw, top + (hi - p) * rowH, st.meter * bw, rowH); }
  });
  for (let b = 0; b <= len; b++) { rctx.fillStyle = b % st.meter === 0 ? '#3d3946' : '#25232c'; rctx.fillRect(Math.round(b * bw), top, 1, H - top); }
  rctx.font = '600 12px Figtree, system-ui, sans-serif'; rctx.textBaseline = 'top'; rctx.textAlign = 'left';
  st.bars.forEach((rn, i) => { rctx.fillStyle = i === sel ? '#ffd84d' : '#a9a3b4'; rctx.fillText(chordName(symAt(i)), i * st.meter * bw + 4, 3); });
  for (const n of st.melody) {
    const inS = sc.includes(pc(n.p));
    rctx.fillStyle = inS ? '#4da3ff' : '#ff8a5c';
    const x = n.b * bw + 1, y = top + (hi - n.p) * rowH, w = Math.max(3, n.d * bw - 2);
    rctx.beginPath(); if (rctx.roundRect) rctx.roundRect(x, y, w, Math.max(3, rowH - 1), 3); else rctx.rect(x, y, w, rowH - 1); rctx.fill();
    if (rowH > 9 && w > 16) { rctx.fillStyle = '#101015'; rctx.font = `600 ${Math.min(11, rowH)}px Figtree, system-ui, sans-serif`; rctx.fillText(nameOf(n.p), x + 3, y + 0.5); }
  }
  if (typing && !playingS) { const c = cursor ?? st.melody.reduce((m, n) => Math.max(m, n.b + n.d), 0); rctx.fillStyle = '#5fd38a'; rctx.fillRect(c * bw, top, 2, H - top); }
  const bt = Transport.beatNow();
  if (playingS && bt != null && bt >= 0) { rctx.fillStyle = '#f4f0e8'; rctx.fillRect(bt * bw, 0, 2, H); }
}
frameHooks.add(() => { if (view === 'studio' && playingS) drawRoll(); });
new ResizeObserver(() => { if (view === 'studio') drawRoll(); }).observe(rcv);
rcv.addEventListener('pointerdown', e => {
  if (!rollGeom || playingS) return;
  const r = rcv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, g = rollGeom;
  const b = x / g.bw, p = g.hi - Math.floor((y - g.top) / g.rowH);
  const hit = st.melody.findIndex(n => b >= n.b && b <= n.b + n.d && Math.abs(n.p - p) <= 0);
  if (hit >= 0) { pushUndo(); const n = st.melody.splice(hit, 1)[0]; toast(`Removed ${nameOf(n.p)}. Undo brings it back.`); saveDraft(); studioRender(); return; }
  if (y < g.top) { const bar = Math.floor(b / st.meter); if (bar < st.bars.length) { sel = bar; studioRender(); } return; }
  if (typing) { cursor = Math.max(0, Math.round(b / typeLen) * typeLen); drawRoll(); }
});
// controls
KEYS.forEach(k => $('skey').append(new Option(k.name, k.id)));
STYLES.forEach(([v, n]) => $('sstyle').append(new Option(n, v)));
for (let b = 50; b <= 160; b += 5) $('stempo').append(new Option(b + ' BPM', b));
$('sname').oninput = e => { st.name = e.target.value.slice(0, 60); saveDraft(); };
$('skey').onchange = e => {
  const was = sKey().mode; st.key = e.target.value; const now = sKey().mode;
  if (was !== now) { pushUndo(); st.bars = st.bars.map(rn => now === 'minor' ? ({ I: 'i', IV: 'iv', V: 'V', vi: 'VI', ii: 'ii°', iii: 'III', V7: 'V7' }[rn] || 'i') : ({ i: 'I', iv: 'IV', V: 'V', VI: 'vi', VII: 'V', III: 'iii', 'ii°': 'ii' }[rn] || 'I')); }
  saveDraft(); studioRender();
};
$('stempo').onchange = e => { st.bpm = +e.target.value; saveDraft(); };
$('sstyle').onchange = e => { st.style = e.target.value; if (st.style === 'waltz' && st.meter !== 3) { st.meter = 3; toast('Waltz uses 3 beats per bar.'); } saveDraft(); studioRender(); };
$('smeter').onchange = e => { pushUndo(); st.meter = +e.target.value; if (st.meter !== 3 && st.style === 'waltz') st.style = 'block'; saveDraft(); studioRender(); };
$('spreset').onchange = e => { if (!e.target.value) return; pushUndo(); st.bars = e.target.value.split(' '); sel = 0; saveDraft(); studioRender(); };
$('sadd').onclick = () => { if (st.bars.length >= 32) return toast('32 bars is the limit for one song.'); pushUndo(); st.bars.splice(sel + 1, 0, st.bars[sel] || (sKey().mode === 'minor' ? 'i' : 'I')); sel++; saveDraft(); studioRender(); };
$('sdel').onclick = () => {
  if (st.bars.length <= 1) return;
  pushUndo(); const b0 = sel * st.meter, b1 = b0 + st.meter;
  st.bars.splice(sel, 1);
  st.melody = st.melody.filter(n => n.b < b0 || n.b >= b1).map(n => n.b >= b1 ? { ...n, b: n.b - st.meter } : n);
  sel = Math.max(0, sel - 1); saveDraft(); studioRender();
};
$('sdouble').onclick = () => {
  if (st.bars.length * 2 > 32) return toast('That would pass 32 bars.');
  pushUndo(); const len = lenBeats();
  st.melody = st.melody.concat(st.melody.map(n => ({ ...n, b: n.b + len })));
  st.bars = st.bars.concat(st.bars); saveDraft(); studioRender();
  toast('Copied the whole song. Change the second half to make a new section.');
};
$('splay').onclick = () => { if (rec) { Transport.stop(); return; } studioPlay(false); };
$('srec').onclick = () => { if (Transport.running) { Transport.stop(); return; } if (typing) { typing = false; } studioPlay(true); };
$('sclick').onclick = e => e.currentTarget.classList.toggle('on');
$('squant').onchange = e => { quant = +e.target.value; };
$('stype').onclick = () => { typing = !typing; cursor = null; studioRender(); if (typing) toast('Play notes one at a time. Each one is added at the green line.'); };
$('stypelen').onchange = e => { typeLen = +e.target.value; };
$('srest').onclick = () => { const c = cursor ?? st.melody.reduce((m, n) => Math.max(m, n.b + n.d), 0); cursor = Math.min(lenBeats(), c + typeLen); drawRoll(); };
$('sundo').onclick = doUndo;
$('sclear').onclick = () => { if (!st.melody.length) return; pushUndo(); st.melody = []; cursor = null; saveDraft(); studioRender(); toast('Melody cleared. Undo brings it back.'); };
$('snew').onclick = () => { Transport.stop(); pushUndo(); st = newSong(); sel = 0; cursor = null; saveDraft(); studioRender(); };
$('sback').onclick = () => { const id = returnLesson; returnLesson = null; go(id ? '#lesson-' + id : '#learn'); };
$('ssave').onclick = () => {
  st.name = (st.name || '').trim() || 'My song';
  st.id = st.id || 's' + Date.now().toString(36);
  st.updated = Date.now();
  const copy = JSON.parse(JSON.stringify(st));
  const i = mySongs.findIndex(s => s.id === st.id);
  if (i >= 0) mySongs[i] = copy; else mySongs.unshift(copy);
  saveSongsLocal(); writeSong(copy); saveDraft();
  checkStudioGoals(); renderStudioList(); fillSongList();
  toast(`Saved “${st.name}”.`);
};
$('slist').onclick = () => { $('sdrawer').classList.toggle('open'); renderStudioList(); };
$('sdclose').onclick = () => $('sdrawer').classList.remove('open');
function renderStudioList() {
  const host = $('sdlist'); if (!host) return; host.textContent = '';
  if (!mySongs.length) { host.append(el('p', 'small', 'No saved songs yet. Make one and press Save.')); return; }
  mySongs.slice().sort((a, b) => (b.updated || 0) - (a.updated || 0)).forEach(s => {
    const row = el('div', 'sdrow');
    const info = el('div'); info.append(el('b', '', s.name), el('small', '', `${keyById(s.key).name} · ${s.bars.length} bars · ${s.melody.length} notes`));
    const acts = el('div', 'acts');
    const open = el('button', 'ghost', 'Open'); open.onclick = () => { Transport.stop(); pushUndo(); st = JSON.parse(JSON.stringify(s)); sel = 0; cursor = null; saveDraft(); studioRender(); $('sdrawer').classList.remove('open'); };
    const prac = el('button', 'ghost', 'Practise'); prac.onclick = () => { SP.songId = 'my-' + s.id; saveSP(); fillSongList(); go('#songs'); loadSong('my-' + s.id); };
    const ex = el('button', 'ghost', 'Export'); ex.onclick = () => exportSong(s);
    const del = el('button', 'ghost danger', 'Delete');
    del.onclick = () => {
      if (!del.dataset.sure) { del.dataset.sure = '1'; del.textContent = 'Delete it?'; setTimeout(() => { delete del.dataset.sure; del.textContent = 'Delete'; }, 3000); return; }
      mySongs = mySongs.filter(x => x.id !== s.id); saveSongsLocal(); removeSong(s.id); renderStudioList(); fillSongList();
      if (st.id === s.id) st.id = null;
      toast(`Deleted “${s.name}”.`);
    };
    acts.append(open, prac, ex, del);
    row.append(info, acts); host.append(row);
  });
}
function studioToPlay(s) {
  const key = keyById(s.key), spb = 60 / s.bpm, notes = [];
  s.melody.forEach(n => notes.push({ p: fold(n.p), t: n.b * spb, d: n.d * spb * 0.92, h: 0 }));
  s.bars.forEach((rn, i) => {
    let sym; try { sym = roman(rn, key); } catch (e) { return; }
    const style = s.style === 'waltz' && s.meter !== 3 ? 'block' : s.style;
    let b = i * s.meter;
    for (const it of parseTune(accomp([sym], style, s.meter))) { for (const p of it.p) notes.push({ p, t: b * spb, d: it.d * spb * 0.92, h: 1 }); b += it.d; }
  });
  return finishSong({ name: s.name, beat: spb, notes });
}
// ---- MIDI export (inside a .zip, since .mid can't be saved directly here) ----
function vlq(n) { const out = [n & 127]; while ((n >>= 7)) out.unshift((n & 127) | 128); return out; }
function smf(s) {
  const tpq = 480, key = keyById(s.key);
  const track = evs => {
    evs.sort((a, b) => a.t - b.t || a.o - b.o);
    const bytes = []; let last = 0;
    for (const e of evs) { bytes.push(...vlq(Math.max(0, e.t - last)), ...e.d); last = e.t; }
    bytes.push(0, 0xFF, 0x2F, 0);
    return [0x4D, 0x54, 0x72, 0x6B, (bytes.length >>> 24) & 255, (bytes.length >>> 16) & 255, (bytes.length >>> 8) & 255, bytes.length & 255, ...bytes];
  };
  const us = Math.round(60e6 / s.bpm);
  const name = [...new TextEncoder().encode(s.name)].slice(0, 100);
  const t0 = track([{ t: 0, o: 0, d: [0xFF, 0x03, name.length, ...name] }, { t: 0, o: 1, d: [0xFF, 0x51, 3, (us >> 16) & 255, (us >> 8) & 255, us & 255] }, { t: 0, o: 2, d: [0xFF, 0x58, 4, s.meter, 2, 24, 8] }]);
  const mel = [{ t: 0, o: 0, d: [0xC0, 0] }];
  s.melody.forEach(n => { const a = Math.round(n.b * tpq), b = Math.round((n.b + n.d) * tpq); mel.push({ t: a, o: 2, d: [0x90, n.p, 90] }, { t: b, o: 1, d: [0x80, n.p, 0] }); });
  const acc = [{ t: 0, o: 0, d: [0xC1, 0] }];
  s.bars.forEach((rn, i) => {
    const sym = roman(rn, key), style = s.style === 'waltz' && s.meter !== 3 ? 'block' : s.style;
    let b = i * s.meter;
    for (const it of parseTune(accomp([sym], style, s.meter))) { for (const p of it.p) { const a = Math.round(b * tpq), e = Math.round((b + it.d * 0.95) * tpq); acc.push({ t: a, o: 2, d: [0x91, p, 64] }, { t: e, o: 1, d: [0x81, p, 0] }); } b += it.d; }
  });
  const head = [0x4D, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 1, 0, 3, (tpq >> 8) & 255, tpq & 255];
  return new Uint8Array([...head, ...t0, ...track(mel), ...track(acc)]);
}
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(u) { let c = 0xFFFFFFFF; for (let i = 0; i < u.length; i++) c = CRC[(c ^ u[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
function zip(name, data) {
  const fn = new TextEncoder().encode(name), crc = crc32(data), n = data.length;
  const le = (v, b) => Array.from({ length: b }, (_, i) => (v >>> (8 * i)) & 255);
  const local = [...le(0x04034b50, 4), ...le(20, 2), ...le(0, 2), ...le(0, 2), ...le(0, 2), ...le(0x21, 2), ...le(crc, 4), ...le(n, 4), ...le(n, 4), ...le(fn.length, 2), ...le(0, 2), ...fn];
  const central = [...le(0x02014b50, 4), ...le(20, 2), ...le(20, 2), ...le(0, 2), ...le(0, 2), ...le(0, 2), ...le(0x21, 2), ...le(crc, 4), ...le(n, 4), ...le(n, 4), ...le(fn.length, 2), ...le(0, 2), ...le(0, 2), ...le(0, 2), ...le(0, 2), ...le(0, 4), ...le(0, 4), ...fn];
  const offC = local.length + n;
  const end = [...le(0x06054b50, 4), ...le(0, 2), ...le(0, 2), ...le(1, 2), ...le(1, 2), ...le(central.length, 4), ...le(offC, 4), ...le(0, 2)];
  const out = new Uint8Array(local.length + n + central.length + end.length);
  out.set(local, 0); out.set(data, local.length); out.set(central, local.length + n); out.set(end, local.length + n + central.length);
  return out;
}
let downloads = null;
async function exportSong(s) {
  const safe = (s.name || 'My song').replace(/[^\w\- ]+/g, '').trim() || 'My song';
  const data = zip(safe + '.mid', smf(s));
  if (!downloads) { toast('Saving files is not available in this view. Open the page on claude.ai in a browser to export.', 7000); return; }
  try {
    await downloads.save({ filename: safe + ' (MIDI).zip', data });
    P.exported = true; saveProgress(); checkStudioGoals();
    toast('Saved. Unzip it to get your .mid file.', 6000);
  } catch (e) {
    if (e?.code === 'declined') return;
    if (e?.code === 'host_unavailable') toast('This app cannot save files. Open the page in a browser to export.', 7000);
    else toast('The file could not be saved here.', 6000);
  }
}
$('sexport').onclick = () => exportSong(st);

// =====================================================================
// boot
// =====================================================================
fillSongList(); syncSP(); loadSong(SP.songId);
renderHome();
route();
requestAnimationFrame(frame);
initDb();
if (window.claude?.use) claude.use('downloads').then(d => { downloads = d; if (!d) $('sexport').hidden = true; }).catch(() => {});
}
