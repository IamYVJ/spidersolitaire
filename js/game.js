(() => {
'use strict';

/* ---------- constants ---------- */
const V = '︎'; // force text (non-emoji) presentation
const GLYPH = ['♠' + V, '♥' + V, '♦' + V, '♣' + V];
const RANK = [null, 'A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const MODES = {
  1: { name: 'One suit', suits: [0] },
  2: { name: 'Two suits', suits: [0, 1] },
  4: { name: 'Four suits', suits: [0, 1, 2, 3] },
};
const K_STATE = 'spider.state.v1', K_STATS = 'spider.stats.v1', K_THEME = 'spider.theme';

const $ = (s) => document.querySelector(s);
const board = $('#board');
let G = null;      // game state
let drag = null;   // active drag
let timer = null;

/* ---------- storage ---------- */
const read = (k, d) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } };
const stats = Object.assign({ 1: { p: 0, w: 0, b: null }, 2: { p: 0, w: 0, b: null }, 4: { p: 0, w: 0, b: null } }, read(K_STATS, {}));

/* ---------- rng ---------- */
function rng(a) {
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ---------- game setup ---------- */
function newGame(mode, seed) {
  seed = seed ?? 10000 + Math.floor(Math.random() * 90000);
  const suits = MODES[mode].suits;
  const rand = rng(seed * 7919 + mode);
  const deck = [];
  for (let k = 0; k < 8 / suits.length; k++)
    for (const s of suits) for (let r = 1; r <= 13; r++) deck.push({ s, r, u: false });
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  const cols = Array.from({ length: 10 }, () => []);
  let p = 0;
  for (let c = 0; c < 10; c++) {
    const n = c < 4 ? 6 : 5;
    for (let k = 0; k < n; k++) { const card = deck[p++]; card.u = k === n - 1; cols[c].push(card); }
  }
  G = { mode, seed, cols, stock: deck.slice(p), done: [], moves: 0, time: 0, started: false, won: false, history: [] };
  render('new');
  save();
}

/* ---------- rules ---------- */
const snap = () => JSON.stringify({ cols: G.cols, stock: G.stock, done: G.done, moves: G.moves });

function canPick(c, i) {
  const col = G.cols[c];
  if (!col[i] || !col[i].u) return false;
  for (let k = i; k < col.length - 1; k++)
    if (col[k].s !== col[k + 1].s || col[k].r !== col[k + 1].r + 1) return false;
  return true;
}
function canDrop(to, from, i) {
  if (to === from) return false;
  const dest = G.cols[to];
  if (!dest.length) return true;
  return dest[dest.length - 1].r === G.cols[from][i].r + 1;
}
function isComplete(col) {
  if (col.length < 13) return false;
  const run = col.slice(-13);
  if (run[0].r !== 13) return false;
  return run.every((cd, k) => cd.u && cd.s === run[0].s && cd.r === 13 - k);
}
function settle() {
  for (const col of G.cols) {
    while (isComplete(col)) G.done.push(col.splice(-13)[0].s);
    if (col.length && !col[col.length - 1].u) col[col.length - 1].u = true;
  }
}
function commit(anim) {
  if (!G.started) { G.started = true; stats[G.mode].p++; write(K_STATS, stats); }
  G.moves++;
  settle();
  if (G.done.length === 8) return win();
  render(anim);
  save();
}
function doMove(from, i, to) {
  pushHistory();
  G.cols[to].push(...G.cols[from].splice(i));
  commit();
}
function pushHistory() {
  G.history.push(snap());
  if (G.history.length > 300) G.history.shift();
}
function deal() {
  if (G.won || !G.stock.length) return;
  if (G.cols.some((c) => !c.length)) return toast('Fill every empty column before dealing');
  pushHistory();
  for (let c = 0; c < 10; c++) { const cd = G.stock.pop(); cd.u = true; G.cols[c].push(cd); }
  commit('deal');
}
function undo() {
  if (G.won || !G.history.length) return;
  Object.assign(G, JSON.parse(G.history.pop()));
  render();
  save();
}
function win() {
  G.won = true;
  const st = stats[G.mode];
  st.w++;
  if (st.b == null || G.time < st.b) st.b = G.time;
  write(K_STATS, stats);
  try { localStorage.removeItem(K_STATE); } catch { /* ignore */ }
  render();
  $('#win-text').textContent = `Eight sequences, ${G.moves} moves, ${fmt(G.time)}. ${MODES[G.mode].name}, Nº ${G.seed}.`;
  setTimeout(() => $('#dlg-win').showModal(), 700);
}

/* ---------- move finding ---------- */
function isAttached(c, i) {
  const col = G.cols[c], p = col[i - 1], cd = col[i];
  return i > 0 && p.u && p.s === cd.s && p.r === cd.r + 1;
}
function autoTarget(c, i) {
  if (isAttached(c, i)) return -1;
  const cd = G.cols[c][i];
  let best = 0, bt = -1;
  for (let t = 0; t < 10; t++) {
    if (!canDrop(t, c, i)) continue;
    const d = G.cols[t];
    let sc;
    if (!d.length) { if (i === 0) continue; sc = 1; }
    else sc = d[d.length - 1].s === cd.s ? 3 : 2;
    if (sc > best) { best = sc; bt = t; }
  }
  return bt;
}
function findHint() {
  let best = null, bs = 0;
  for (let c = 0; c < 10; c++) {
    const col = G.cols[c];
    for (let i = 0; i < col.length; i++) {
      if (!canPick(c, i) || isAttached(c, i)) continue;
      for (let t = 0; t < 10; t++) {
        if (!canDrop(t, c, i)) continue;
        const d = G.cols[t];
        if (!d.length && i === 0) continue;
        let sc = 0;
        if (d.length && d[d.length - 1].s === col[i].s) sc += 4;
        if (i > 0 && !col[i - 1].u) sc += 3;
        if (i === 0 && d.length) sc += 2;
        sc += i / 100; // tiny bias toward longer runs
        if (sc >= 2 && sc > bs) { bs = sc; best = { c, i, t }; }
      }
    }
  }
  return best;
}
function hint() {
  if (G.won) return;
  const h = findHint();
  if (!h) return toast(G.stock.length ? 'No useful moves. Try dealing' : 'No useful moves remain');
  const src = board.querySelector(`.card[data-c="${h.c}"][data-i="${h.i}"]`);
  const dc = board.children[h.t];
  const dest = dc.lastElementChild && dc.lastElementChild.classList.contains('card') ? dc.lastElementChild : dc;
  [src, dest].forEach((el) => { el.classList.remove('hint'); void el.offsetWidth; el.classList.add('hint'); });
}

/* ---------- layout & render ---------- */
function layout() {
  const w = board.clientWidth;
  const gap = Math.max(3, Math.min(14, w * 0.012));
  const cw = Math.max(26, Math.min(104, (w - gap * 9) / 10));
  const ch = cw * 1.42;
  const up = Math.max(cw * 0.36, 11);
  const down = up * 0.36;
  let need = ch;
  for (const col of G.cols) {
    let h = ch;
    col.forEach((cd, i) => { if (i < col.length - 1) h += cd.u ? up : down; });
    need = Math.max(need, h);
  }
  const avail = Math.max(window.innerHeight - board.getBoundingClientRect().top - 30, ch * 2);
  const scale = need > avail ? Math.max(0.4, (avail - ch) / (need - ch)) : 1;
  board.style.setProperty('--cw', cw + 'px');
  board.style.setProperty('--ch', ch + 'px');
  board.style.setProperty('--gap', gap + 'px');
  return { cw, ch, up: up * scale, down: down * scale };
}

function render(anim) {
  const L = layout();
  board.textContent = '';
  let tallest = L.ch;
  G.cols.forEach((col, c) => {
    const el = document.createElement('div');
    el.className = 'col';
    el.dataset.c = c;
    let top = 0;
    col.forEach((cd, i) => {
      const d = document.createElement('div');
      d.dataset.c = c;
      d.dataset.i = i;
      d.style.top = top + 'px';
      if (cd.u) {
        d.className = 'card up s' + cd.s;
        d.innerHTML = `<span class="top"><b>${RANK[cd.r]}</b><i>${GLYPH[cd.s]}</i></span><span class="big">${GLYPH[cd.s]}</span>`;
      } else d.className = 'card down';
      if (anim === 'new') { d.classList.add('fall'); d.style.animationDelay = (i * 10 + c) * 9 + 'ms'; }
      else if (anim === 'deal' && i === col.length - 1) { d.classList.add('fall'); d.style.animationDelay = c * 35 + 'ms'; }
      el.appendChild(d);
      if (i < col.length - 1) top += cd.u ? L.up : L.down;
    });
    const h = top + L.ch;
    el.style.height = h + 'px';
    tallest = Math.max(tallest, h);
    board.appendChild(el);
  });
  board.style.minHeight = tallest + 'px';
  hud();
}

const fmt = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
const score = () => Math.max(0, 500 - G.moves + G.done.length * 100);

function hud() {
  $('#moves').textContent = G.moves;
  $('#score').textContent = score();
  $('#time').textContent = fmt(G.time);
  $('#meta').textContent = `Nº ${G.seed} · ${MODES[G.mode].name}`;
  const n = G.stock.length / 10;
  $('#deals').textContent = n;
  $('#btn-deal').disabled = !n || G.won;
  $('#btn-undo').disabled = !G.history.length || G.won;
  $('#btn-hint').disabled = G.won;
  const f = $('#found');
  f.textContent = '';
  for (let k = 0; k < 8; k++) {
    const p = document.createElement('span');
    p.className = 'pip';
    if (k < G.done.length) { p.classList.add('on'); p.style.color = `var(--c${G.done[k]})`; p.textContent = GLYPH[G.done[k]]; }
    f.appendChild(p);
  }
}

/* ---------- persistence ---------- */
function save() {
  if (G.won) return;
  write(K_STATE, Object.assign({}, G, { history: G.history.slice(-40) }));
}
function restore() {
  const s = read(K_STATE, null);
  if (!s || !MODES[s.mode] || !Array.isArray(s.cols) || s.cols.length !== 10 || !Array.isArray(s.stock)) return false;
  G = s;
  render();
  return true;
}

/* ---------- interaction ---------- */
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('on');
  clearTimeout(toast.id);
  toast.id = setTimeout(() => t.classList.remove('on'), 1900);
}
function shake(el) { el.classList.remove('nope'); void el.offsetWidth; el.classList.add('nope'); }

function colAt(x) {
  let best = -1, bd = Infinity, w = 0;
  [...board.children].forEach((el, i) => {
    const r = el.getBoundingClientRect();
    const d = Math.abs(x - (r.left + r.width / 2));
    if (d < bd) { bd = d; best = i; w = r.width; }
  });
  return bd < w * 0.8 ? best : -1;
}
function clearTargets() { board.querySelectorAll('.col.target').forEach((e) => e.classList.remove('target')); }

board.addEventListener('pointerdown', (e) => {
  if (G.won || e.button > 0) return;
  const el = e.target.closest('.card');
  if (!el) return;
  const c = +el.dataset.c, i = +el.dataset.i;
  if (!canPick(c, i)) { if (el.classList.contains('up')) shake(el); return; }
  e.preventDefault();
  const els = [...board.children[c].querySelectorAll('.card')].slice(i);
  drag = { c, i, x: e.clientX, y: e.clientY, moved: false, els, el };
});
window.addEventListener('pointermove', (e) => {
  if (!drag) return;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
  if (!drag.moved) {
    if (Math.hypot(dx, dy) < 6) return;
    drag.moved = true;
    drag.els.forEach((el) => { el.classList.remove('hint'); el.classList.add('dragging'); });
  }
  drag.els.forEach((el) => { el.style.transform = `translate(${dx}px,${dy}px)`; });
  clearTargets();
  const t = colAt(e.clientX);
  if (t >= 0 && canDrop(t, drag.c, drag.i)) board.children[t].classList.add('target');
});
function endDrag(e, cancel) {
  if (!drag) return;
  const d = drag;
  drag = null;
  clearTargets();
  if (!d.moved) {
    if (cancel) return;
    const t = autoTarget(d.c, d.i);
    if (t < 0) return shake(d.el);
    return doMove(d.c, d.i, t);
  }
  const t = cancel ? -1 : colAt(e.clientX);
  if (t >= 0 && canDrop(t, d.c, d.i)) return doMove(d.c, d.i, t);
  d.els.forEach((el) => { el.classList.remove('dragging'); el.style.transform = ''; });
}
window.addEventListener('pointerup', (e) => endDrag(e, false));
window.addEventListener('pointercancel', (e) => endDrag(e, true));

/* buttons */
$('#btn-undo').onclick = undo;
$('#btn-hint').onclick = hint;
$('#btn-deal').onclick = deal;
$('#btn-new').onclick = openNew;
$('#btn-rules').onclick = () => $('#dlg-rules').showModal();
$('#btn-theme').onclick = () => {
  const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = t;
  try { localStorage.setItem(K_THEME, t); } catch { /* ignore */ }
  document.querySelector('meta[name=theme-color]').content = t === 'dark' ? '#121211' : '#f3efe7';
};

function openNew() {
  for (const m of [1, 2, 4]) {
    const s = stats[m];
    document.querySelector(`[data-rec="${m}"]`).textContent = s.p ? `${s.w}/${s.p} won${s.b != null ? ' · ' + fmt(s.b) : ''}` : '';
  }
  $('#btn-replay').hidden = !G;
  $('#dlg-new').showModal();
}
document.querySelectorAll('.choice').forEach((b) => {
  b.onclick = () => { $('#dlg-new').close(); newGame(+b.dataset.mode); };
});
$('#btn-replay').onclick = () => { $('#dlg-new').close(); newGame(G.mode, G.seed); };
$('#btn-win-new').onclick = () => { $('#dlg-win').close(); openNew(); };
document.querySelectorAll('dialog').forEach((d) =>
  d.addEventListener('click', (e) => { if (e.target === d) d.close(); }));

document.addEventListener('keydown', (e) => {
  if (e.metaKey || e.altKey || document.querySelector('dialog[open]')) return;
  const k = e.key.toLowerCase();
  if (k === 'u' || (k === 'z' && e.ctrlKey)) undo();
  else if (k === 'h') hint();
  else if (k === 'd') deal();
  else if (k === 'n') openNew();
});

let rz;
window.addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { if (!drag) render(); }, 80); });

/* clock */
timer = setInterval(() => {
  if (!G || !G.started || G.won || document.hidden) return;
  G.time++;
  $('#time').textContent = fmt(G.time);
  if (G.time % 5 === 0) save();
}, 1000);
window.addEventListener('pagehide', () => { if (G) save(); });

/* visitor count (GoatCounter); stays hidden on any failure */
function showVisitorCount() {
  const box = document.querySelector('.visitor-counter');
  const out = document.getElementById('visitor-count');
  const tag = document.querySelector('script[data-goatcounter]');
  const endpoint = tag && tag.dataset.goatcounter;
  if (!box || !out || !endpoint) return;
  // Per-path (not TOTAL, which sums every project). pathname only, without search,
  // so visitors with tracking params still see the clean path's aggregate.
  const path = window.location.pathname;
  // Fixed date before first pageview: all-time count, and a distinct cache key so a
  // cached pre-data 404 doesn't hide the counter. Never a relative period.
  const START = '2026-01-01';
  fetch(`${endpoint.replace(/\/count$/, '')}/counter/${encodeURIComponent(path)}.json?start=${START}`)
    .then((res) => (res.ok ? res.json() : Promise.reject(new Error('bad status'))))
    .then((data) => {
      if (data && data.count != null) { out.textContent = String(data.count); box.hidden = false; }
    })
    .catch(() => { /* decorative */ });
}
// the beacon tag sits after this script in the page, so wait for parsing
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', showVisitorCount);
else showVisitorCount();

/* boot */
if (!restore()) { newGame(1); }

/* test hook (harmless in production) */
window.__spider = { get state() { return G; }, canPick, canDrop, findHint, doMove, deal, settle };
})();
