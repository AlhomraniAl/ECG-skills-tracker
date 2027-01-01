{
const $ = i => document.getElementById(i), { P, M } = ECG;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const iso = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const plus = (n, from = new Date()) => { const d = new Date(from); d.setDate(d.getDate() + n); return iso(d) };
const nice = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) };
const pc = (a, b) => b ? Math.round(a / b * 100) : 0, plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const CATS = [...new Set(P.map(p => p.cat))], DR = { rate: 'Heart rate', pr: 'PR interval', qrs: 'QRS width', qt: 'QT interval', axis: 'Axis' };
const nameOf = k => M[k]?.name || DR[k.replace('m-', '')] || k, catOf = k => M[k]?.cat || 'Measuring';

/* ================= storage =================
   One small document each for cards, skills and prefs, one per day of practice, one per case.
   Everything sits in the viewer's private area. Nothing is written before the first confirmed read. */
const S = { docs: {}, ready: false, col: null, local: false }, OKID = /^(prefs|cards|skills|day-\d{4}-\d\d-\d\d|case-[\w-]{1,60})$/;
const merge = (a, b) => { const o = { ...a }; for (const k in b) o[k] = b[k] && typeof b[k] === 'object' && !Array.isArray(b[k]) && o[k] && typeof o[k] === 'object' ? merge(o[k], b[k]) : b[k]; return o };
const waiting = {}, flying = {}, busy = {}, held = [], onServer = new Set();
const status = t => $('save').textContent = t;
const note = t => { $('note').textContent = t || ''; $('note').hidden = !t };
function patch(id, data) { S.docs[id] = merge(S.docs[id] || {}, data); (waiting[id] ||= {}).d = merge(waiting[id].d || {}, data); push(id) }
function put(id, data) { S.docs[id] = data; waiting[id] = { d: data, whole: true }; push(id) }
function drop(id) { delete S.docs[id]; waiting[id] = { del: true }; push(id) }
async function push(id) {
  if (S.local) { delete waiting[id]; try { localStorage.setItem('ecg-docs', JSON.stringify(S.docs)) } catch { note('This browser is blocking storage, so progress will be lost when you close the page. Download a backup first.') } return }
  if (!S.ready || busy[id]) return;
  busy[id] = true; status('Saving…');
  while (waiting[id]) {
    const w = flying[id] = waiting[id]; delete waiting[id]; const ref = S.col.doc(id);
    const go = () => w.del ? ref.delete() : w.whole || !onServer.has(id) ? ref.set(w.d) : ref.update(w.d);
    try { try { await go() } catch (e) { if (e?.code !== 'unavailable') throw e; await new Promise(r => setTimeout(r, 800 + Math.random() * 900)); await go() } w.del ? onServer.delete(id) : onServer.add(id); delete flying[id] }
    catch (e) { delete flying[id]; const n = waiting[id]; waiting[id] = n ? (n.del || n.whole ? n : { ...w, d: merge(w.d || {}, n.d) }) : w; busy[id] = false; status('Not saved'); note(e?.code === 'quota_exceeded' ? 'Storage is full. Download a backup, then delete old cases.' : 'Some progress is not saved yet. It will be tried again with your next answer. Keep this page open or download a backup.'); return }
  }
  busy[id] = false; const rest = Object.keys(waiting); if (rest.length) rest.forEach(push); else { status('Saved'); note('') }
}
function begin() { S.ready = true; held.splice(0).forEach(f => f()); for (const id in waiting) push(id); refresh() }
const change = f => S.ready ? f() : (held.push(f), status('Waiting to save'));
async function connect() {
  let db, uid;
  if (window.claude?.use) { try { db = await claude.use('db'); const u = db && await claude.use('user'); uid = u && await u.id() } catch { } }
  if (!db || !uid) { S.local = true; try { S.docs = JSON.parse(localStorage.getItem('ecg-docs')) || {} } catch { } status('Saved in this browser'); if (window.claude) note('Your account storage is not available here, so progress stays in this browser only. Open the page signed in to Claude to sync it.'); return begin() }
  S.col = db.collection('data/users/' + uid);
  const slow = setTimeout(() => { status('Not connected'); note('Your saved progress cannot be reached yet. You can keep practising: answers are held here and saved once it connects.') }, 10000);
  S.col.onSnapshot(snap => {
    const fresh = {}; for (const d of snap.docs) if (OKID.test(d.id)) fresh[d.id] = d.data();
    if (!snap.metadata.fromCache) { clearTimeout(slow); onServer.clear(); Object.keys(fresh).forEach(k => onServer.add(k)) }
    for (const set of [flying, waiting]) for (const id in set) { const w = set[id]; if (w.del) delete fresh[id]; else fresh[id] = w.whole ? w.d : merge(fresh[id] || {}, w.d) }
    S.docs = fresh;
    if (!S.ready && !snap.metadata.fromCache) { status('Saved'); note(''); begin() } else refresh();
  }, () => { clearTimeout(slow); status('Not connected'); S.ready = false; note('The connection to your saved progress was lost. Reopen the page to keep saving.') });
}

/* ================= derived numbers ================= */
const cards = () => S.docs.cards?.c || {}, prefs = () => ({ goal: 10, target: '', ...S.docs.prefs });
const dayItems = id => Object.entries(S.docs[id]?.items || {}).filter(([, v]) => v).map(([t, v]) => ({ t: +t, ...v }));
const allItems = () => Object.keys(S.docs).filter(k => k.startsWith('day-')).flatMap(dayItems);
const todayItems = () => dayItems('day-' + iso());
const due = () => Object.entries(cards()).filter(([k, c]) => c && c.due <= iso() && (M[k] || k.startsWith('m-'))).map(([k]) => k);
const cases = () => Object.entries(S.docs).filter(([k]) => k.startsWith('case-')).map(([id, c]) => ({ id, ...c })).sort((a, b) => String(b.date).localeCompare(String(a.date)) || (b.at || 0) - (a.at || 0));
function streak() { let n = 0, i = dayItems('day-' + iso()).length ? 0 : 1; while (dayItems('day-' + plus(-i)).length) { n++; i++ } return n }
const GAP = [0, 1, 3, 7, 16, 35]; // days until a pattern comes back

function record(k, ok, sure, secs) {
  const now = new Date();
  change(() => {
    const c = cards()[k] || { b: 0, n: 0, r: 0 };
    let b = ok ? (sure === 0 ? Math.max(1, c.b) : Math.min(5, c.b + (sure === 2 && !c.n ? 2 : 1))) : 1;
    const wait = !ok || sure === 0 ? 1 : GAP[b];
    patch('cards', { c: { [k]: { b, n: c.n + 1, r: c.r + (ok ? 1 : 0), due: plus(wait, now), last: iso(now) } } });
    patch('day-' + iso(now), { items: { [now.getTime()]: { k, o: ok ? 1 : 0, c: sure, s: secs } } });
    refresh();
  });
}

/* ================= ECG viewer with calipers ================= */
function viewer(box, d, view, opt) {
  const w = box.clientWidth || Math.min(1200, innerWidth - 34), secs = w < 700 ? 6 : 10, v = ECG.svg(d, view, w - 2, secs, opt.zoom ? 1.6 : 1, opt.label);
  box.innerHTML = `<div class="in">${v.html}</div>`;
  if (!opt.cal) { opt.read && opt.read(''); return secs }
  const inner = box.firstChild, pos = opt.pos || (opt.pos = [25, 45]), max = (view === 'strip' ? secs : view === 'limb' ? 5 : 10) * 25;
  const hs = pos.map((x, i) => { const h = document.createElement('div'); h.className = 'cal'; h.tabIndex = 0; h.setAttribute('role', 'slider'); h.setAttribute('aria-label', i ? 'Second caliper' : 'First caliper'); h.setAttribute('aria-valuemin', 0); h.setAttribute('aria-valuemax', max * 40); inner.append(h); return h });
  const show = () => { hs.forEach((h, i) => { h.style.left = pos[i] * v.mm + 'px'; h.setAttribute('aria-valuenow', Math.round(pos[i] * 40)) }); const g = Math.abs(pos[1] - pos[0]), ms = Math.round(g * 40); opt.read(ms ? `${ms} ms, or ${Math.round(60000 / ms)} a minute` : '0 ms') };
  hs.forEach((h, i) => {
    const set = x => { pos[i] = Math.max(0, Math.min(max, x)); show() };
    h.onpointerdown = e => { h.setPointerCapture(e.pointerId); e.preventDefault(); h.focus() };
    h.onpointermove = e => { if (h.hasPointerCapture(e.pointerId)) set((e.clientX - inner.getBoundingClientRect().left) / v.mm) };
    h.onkeydown = e => { const s = { ArrowLeft: -.25, ArrowRight: .25 }[e.key]; if (s) { e.preventDefault(); e.stopPropagation(); set(pos[i] + s * (e.shiftKey ? 20 : 1)) } };
  });
  show(); return secs;
}

/* ================= practice ================= */
const MODES = [['strip', 'Rhythm strips'], ['twelve', '12-lead'], ['mix', 'Mixed'], ['measure', 'Measuring']];
const LEN = 10, SURE = ['Guessing', 'Fairly sure', 'Certain'];
let ses, q, viewOpt = { cal: false, zoom: false, read: t => $('calr').textContent = t };
const seed = () => Math.floor(Math.random() * 1e9), pick = a => a[Math.floor(Math.random() * a.length)];
const shuffle = a => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]] } return a };
const weakness = k => { const c = cards()[k]; return c ? c.b - (1 - c.r / c.n) * 3 : 9 };
function choose() {
  const lvl = +$('lvl').value, src = $('src').value, recent = ses.r.slice(-5).map(x => x.k);
  const pool = P.filter(p => (ses.mode === 'mix' || p.view === ses.mode) && (p.lv <= lvl || src === 'due' && cards()[p.k])).map(p => p.k), fresh = a => { const f = a.filter(k => !recent.includes(k)); return f.length ? f : a };
  if (ses.want?.length) return ses.want.shift();
  const d = due().filter(k => pool.includes(k)), n = pool.filter(k => !cards()[k]), w = pool.filter(k => cards()[k]).sort((a, b) => weakness(a) - weakness(b)).slice(0, 8), f = a => a.filter(k => !recent.includes(k));
  const order = { smart: Math.random() < .65 ? [f(d), f(n), f(w)] : [f(n), f(d), f(w)], due: [f(d)], weak: [f(w)], new: [f(n)], any: [] }[src];
  return pick(order.find(a => a.length) || fresh(pool));
}
function ask() {
  const t = Date.now();
  if (ses.mode === 'measure') {
    const last = ses.r.at(-1)?.k, kind = ses.want?.length ? ses.want.shift().slice(2) : pick(Object.keys(DR).filter(k => 'm-' + k !== last)), sd = seed();
    q = { k: 'm-' + kind, kind, seed: sd, t };
  } else {
    const k = choose(), p = M[k], extra = shuffle(P.filter(x => x.view === p.view && x.k !== k && !p.conf.includes(x.k)).map(x => x.k));
    q = { k, seed: seed(), t, opts: shuffle([k, ...[...shuffle(p.conf.filter(c => M[c])), ...extra].slice(0, 3)]) };
  }
  viewOpt.pos = null; drawQ();
}
const start = (mode = ses?.mode || 'strip', want) => { ses = { mode, r: [], want, exam: $('exam').checked }; ask() };
function current() { if (q.kind) { const d = ECG.drill(q.kind, q.seed); return { drill: d, p: d.p, view: d.view } } const p = M[q.k]; return { p, view: p.view } }
function drawTrace() {
  const c = current(), secs = viewer($('trace'), ECG.build(c.p, q.seed), c.view, viewOpt);
  $('cap').textContent = (c.view === 'strip' ? `Lead II, ${secs} seconds` : c.view === 'limb' ? 'Six limb leads' : '12 leads with a lead II rhythm strip') + '. 25 mm/s, 10 mm/mV. Small box 40 ms, large box 200 ms.';
}
function drawQ() {
  const c = current(), dr = c.drill, done = q.a !== undefined, hide = ses.exam && done;
  $('ask').textContent = dr ? dr.ask : c.view === 'strip' ? 'What is this rhythm?' : 'What does this ECG show?';
  $('modes').innerHTML = MODES.map(([k, n]) => `<button data-m="${k}" aria-pressed="${ses.mode === k}">${n}</button>`).join('');
  $('dots').innerHTML = Array.from({ length: LEN }, (_, i) => { const r = ses.r[i]; return `<i class="${r ? ses.exam ? 'd' : r.ok ? 'y' : 'n' : i === ses.r.length ? 'c' : ''}"></i>` }).join('');
  $('dots').setAttribute('aria-label', `${ses.r.length} of ${LEN} answered`);
  drawTrace();
  const opts = dr ? dr.opts : q.opts, right = dr ? dr.ans : q.k;
  if (opts) $('answer').innerHTML = `<div class="opts">${opts.map((o, i) => `<button data-o="${o}" ${done ? 'disabled' : ''} aria-pressed="${q.sel === o}" class="${done && !hide ? o === right ? 'y' : o === q.a ? 'n' : '' : ''}">${i + 1}. ${dr ? o : M[o].name}</button>`).join('')}</div>`;
  else $('answer').innerHTML = `<div class="row" style="margin:14px 0"><label style="flex:0 1 220px"><span>Your answer, ${dr.unit}</span><input id="num" type="number" inputmode="numeric" min="0" ${done ? 'disabled' : ''} value="${q.sel ?? ''}"></label></div>`;
  if (!done) $('answer').insertAdjacentHTML('beforeend', `<div class="row"><span>Check it. How sure are you?</span>${SURE.map((s, i) => `<button data-c="${i}" class="${i === 1 ? 'go' : ''}" ${q.sel ? '' : 'disabled'}>${s}</button>`).join('')}</div>`);
  feedback();
}
function answer(sure) {
  if (q.a !== undefined || !q.sel) return;
  const dr = current().drill, ok = dr && !dr.opts ? Math.abs(+q.sel - dr.ans) <= dr.tol : q.sel === (dr ? dr.ans : q.k);
  q.a = q.sel; q.ok = ok; ses.r.push({ k: q.k, ok, a: q.a, c: sure });
  record(q.k, ok, sure, Math.min(600, Math.round((Date.now() - q.t) / 1000)));
  if (ses.exam && ses.r.length < LEN) return ask();
  drawQ(); $('nx')?.focus({ preventScroll: true });
}
const HOW = { rate: 'Regular rhythm: 300 divided by the large boxes between two R waves.', pr: 'Measure from the start of the P wave to the start of the QRS. Normal is 120–200 ms.', qrs: 'Measure from the first deflection to the J point. 120 ms or more is wide.', qt: 'Measure from the start of the QRS to the end of the T wave, then correct for rate.', axis: 'I and aVF both up: normal. I up, aVF and II down: left. I down, aVF up: right.' };
function feedback() {
  const f = $('fb'), end = ses.r.length >= LEN; f.hidden = q.a === undefined; if (f.hidden) return;
  let h = '';
  if (!ses.exam) {
    const dr = current().drill, p = M[q.k], c = ses.r.at(-1);
    h = `<h3 style="color:var(--${q.ok ? 'ok' : 'no'})">${q.ok ? 'Correct' : 'Not this time'}: ${dr ? dr.ans + (dr.unit ? ' ' + dr.unit : '') : p.name}</h3>`;
    if (!q.ok && c.c === 2) h += '<p><b>You were certain, so this one is worth a minute.</b></p>';
    h += dr ? `<p>${HOW[q.kind]}</p>` : `<ul>${p.see.map(s => `<li>${s}</li>`).join('')}</ul><p style="margin-top:8px"><b>What to do:</b> ${p.act}</p>`;
    if (!dr && !q.ok) h += `<h3 style="margin-top:14px">Compare: ${M[q.a].name}</h3><div class="ecg" id="cmp" tabindex="0" aria-label="Comparison ECG"></div><p class="mut" style="margin-top:6px">${M[q.a].see[0]}</p>`;
  }
  if (end) { const n = ses.r.filter(r => r.ok).length, miss = [...new Set(ses.r.filter(r => !r.ok).map(r => r.k))]; h += `<h3 style="margin-top:${h ? 16 : 0}px">Session done: ${n} of ${LEN} correct</h3>${miss.length ? `<p>Missed: ${miss.map(k => M[k] ? `<a href="#atlas" data-open="${k}">${nameOf(k)}</a>` : nameOf(k)).join(', ')}</p>` : ''}<div class="row"><button class="go" id="nx">Start another 10</button>${miss.length ? `<button id="again">Repeat the ${miss.length} missed</button>` : ''}</div>`; f.dataset.miss = miss.join(' ') }
  else h += `<div class="row" style="margin-top:12px"><button class="go" id="nx">Next ECG</button>${M[q.k] ? `<a href="#atlas" data-open="${q.k}">Open in the atlas</a>` : ''}</div>`;
  f.innerHTML = h;
  if ($('cmp')) viewer($('cmp'), ECG.build(M[q.a], q.seed + 1), M[q.a].view, { label: M[q.a].name });
}
const next = () => q.a === undefined ? 0 : ses.r.length >= LEN ? start() : ask();
$('modes').onclick = e => { const m = e.target.dataset.m; if (m) start(m) };
$('answer').onclick = e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.o) { q.sel = b.dataset.o; drawSel() } else if (b.dataset.c) answer(+b.dataset.c) };
function drawSel() { document.querySelectorAll('#answer [data-o]').forEach(b => b.setAttribute('aria-pressed', b.dataset.o === q.sel)); document.querySelectorAll('#answer [data-c]').forEach(b => b.disabled = !q.sel) }
$('answer').oninput = e => { if (e.target.id === 'num') { q.sel = e.target.value; drawSel() } };
$('fb').onclick = e => { if (e.target.id === 'nx') next(); if (e.target.id === 'again') start(ses.mode, $('fb').dataset.miss.split(' ')); };
$('restart').onclick = () => { start(); $('ask').scrollIntoView({ block: 'center' }) };
$('exam').onchange = $('src').onchange = $('lvl').onchange = () => { try { localStorage.setItem('ecg-set', JSON.stringify([$('src').value, $('lvl').value, $('exam').checked])) } catch { } start() };
$('calb').onclick = () => { viewOpt.cal = !viewOpt.cal; $('calb').setAttribute('aria-pressed', viewOpt.cal); $('calb').className = viewOpt.cal ? 'go' : ''; drawTrace() };
$('zoomb').onclick = () => { viewOpt.zoom = !viewOpt.zoom; $('zoomb').setAttribute('aria-pressed', viewOpt.zoom); $('zoomb').className = viewOpt.zoom ? 'go' : ''; drawTrace() };
addEventListener('keydown', e => {
  if (tab !== 'practice' || e.ctrlKey || e.metaKey || e.altKey) return;
  const inNum = e.target.id === 'num', field = /INPUT|SELECT|TEXTAREA/.test(e.target.tagName), k = e.key.toLowerCase();
  if (field && !inNum) return;
  if (inNum && k === 'enter') return answer(1);
  if (!inNum && /^[1-4]$/.test(k)) { const b = document.querySelectorAll('#answer [data-o]')[k - 1]; if (b && !b.disabled) b.click() }
  else if ('gfc'.includes(k) && k.length === 1) { e.preventDefault(); answer('gfc'.indexOf(k)) } else if (k === 'n' && q.a !== undefined) { e.preventDefault(); next() }
});
function drawToday() {
  const n = todayItems(), g = prefs().goal, d = due(), fu = cases().filter(c => c.fu).length, s = streak(), seen = P.filter(p => cards()[p.k]).length;
  $('today').innerHTML = `<div class="bar" style="grid-template-columns:minmax(0,1fr) 6em"><i style="height:22px"><b style="width:${Math.min(100, pc(n.length, g))}%"></b></i><span>${n.length} of ${g}</span></div><div class="list"><div><span>Patterns due for review</span><span>${d.length ? `<button data-go="due">Review ${d.length}</button>` : '<b>None</b>'}</span></div><div><span>Patterns practised so far</span><b>${seen} of ${P.length}</b></div><div><span>Days in a row</span><b>${s}</b></div><div><span>Cases to follow up</span>${fu ? `<a href="#cases" data-fu="1">${fu}</a>` : '<b>None</b>'}</div></div>`;
}
$('today').onclick = e => { if (e.target.dataset.go) review(due()); if (e.target.dataset.fu) { $('cfl').value = 'fu'; drawCases() } };
function review(keys) { const pat = keys.filter(k => M[k]), list = (pat.length ? pat : keys).slice(0, LEN); location.hash = 'practice'; show('practice'); start(pat.length ? 'mix' : 'measure', shuffle(list)); scrollTo(0, 0) }

/* ================= progress ================= */
const barRow = (n, v, t) => `<div class="bar"><span>${esc(n)}</span><i><b style="width:${v}%"></b></i><span>${t}</span></div>`;
function drawProgress() {
  const A = allItems(), ok = A.filter(a => a.o).length, C = cards(), from = plus(-29), solid = P.filter(p => C[p.k]?.b >= 4).length, recent = A.filter(a => iso(new Date(a.t)) >= from);
  $('phead').textContent = !A.length ? 'Answer your first ECG to start the record' : solid ? `${plural(solid, 'pattern')} secure, ${P.length - solid} to go` : `${plural(A.length, 'ECG')} read, ${pc(ok, A.length)}% correct`;
  $('kpi').innerHTML = [[A.length, 'ECGs answered'], [recent.length ? pc(recent.filter(a => a.o).length, recent.length) + '%' : '–', 'correct in 30 days'], [`${solid}/${P.length}`, 'patterns secure, after about 4 right answers'], [streak(), 'days in a row'], [due().length, 'due for review']].map(([a, b]) => `<div><b>${a}</b>${b}</div>`).join('');
  const D = Array.from({ length: 30 }, (_, i) => { const id = plus(i - 29), x = dayItems('day-' + id); return { id, n: x.length, r: x.filter(a => a.o).length } }), top = Math.max(prefs().goal, ...D.map(d => d.n));
  $('days').innerHTML = D.map(d => `<div title="${nice(d.id)}: ${d.r} of ${d.n} correct"><span class="w" style="height:${(d.n - d.r) / top * 100}%"></span><span class="r" style="height:${d.r / top * 100}%"></span></div>`).join('');
  $('days').setAttribute('aria-label', `Answers per day for 30 days. ${recent.length} answered in total.`); $('d0').textContent = nice(from);
  $('cats').innerHTML = [...CATS, 'Measuring'].map(c => { const x = A.filter(a => catOf(a.k) === c), v = pc(x.filter(a => a.o).length, x.length); return barRow(c, v, x.length ? `${v}% of ${x.length}` : 'Not started') }).join('');
  $('conf').innerHTML = SURE.map((s, i) => { const x = A.filter(a => a.c === i), v = pc(x.filter(a => a.o).length, x.length); return barRow(s, v, x.length ? `${v}% of ${x.length}` : 'No data') }).join('') + (() => { const x = A.filter(a => a.c === 2), v = pc(x.filter(a => a.o).length, x.length); return `<p class="mut" style="margin-top:10px">${x.length < 10 ? 'After 10 answers marked Certain, this shows whether your certainty can be trusted.' : v >= 90 ? 'When you are certain, you are nearly always right.' : 'You are certain more often than you are right. Slow down and name the criteria before you answer.'}</p>` })();
  const w = Object.keys(C).filter(k => C[k] && (M[k] || k.startsWith('m-')) && C[k].r < C[k].n && C[k].b < 4).sort((a, b) => weakness(a) - weakness(b)).slice(0, 7);
  $('weak').innerHTML = w.length ? w.map(k => `<div><span>${nameOf(k)}</span><span class="mut">${C[k].r} of ${C[k].n} correct</span></div>`).join('') + `<p style="margin-top:14px"><button class="go" id="wgo">Practise these</button></p>` : '<p>Patterns you miss will collect here, weakest first.</p>';
  if ($('wgo')) $('wgo').onclick = () => review(w);
  const p = prefs(), ae = document.activeElement; if (ae !== $('goal')) $('goal').value = p.goal; if (ae !== $('target')) $('target').value = p.target;
  const left = p.target ? Math.round((new Date(p.target + 'T12:00') - new Date(iso() + 'T12:00')) / 864e5) : null, togo = P.length - solid;
  $('plan').textContent = left === null ? 'Set a date and this will suggest a daily pace.' : left <= 0 ? 'That date has passed or is today. Set a new one when you are ready.' : `${plural(left, 'day')} left with ${plural(togo, 'pattern')} still to secure. Each needs about four correct answers, so aim for at least ${Math.max(1, Math.ceil(togo * 4 / left))} a day.`;
}
$('goal').onchange = e => { const v = Math.round(+e.target.value); if (v >= 1 && v <= 200) change(() => { patch('prefs', { goal: v }); refresh() }); else drawProgress() };
$('target').onchange = e => { const v = e.target.value; change(() => { patch('prefs', { target: v }); refresh() }) };
let dl = null; const saveFile = async (filename, data, msg) => {
  const say = t => $(msg).textContent = t;
  if (!dl) return say('Downloads are not available in this view. Open the page on claude.ai while signed in.');
  try { await dl.save({ filename, data }); say('File ready.') } catch { say('The download was cancelled or blocked.') }
};
$('bk').onclick = () => S.ready ? saveFile(`ecg-backup-${iso()}.json`, JSON.stringify({ app: 'ecg-tracker', v: 1, docs: S.docs }), 'bkm') : $('bkm').textContent = 'Wait until your progress has loaded.';
$('rsb').onclick = () => $('rs').click();
$('rs').onchange = async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try {
    const d = JSON.parse(await f.text()); if (d.app !== 'ecg-tracker' || !d.docs) throw 0;
    const ids = Object.keys(d.docs).filter(k => OKID.test(k) && d.docs[k] && typeof d.docs[k] === 'object' && !Array.isArray(d.docs[k])); if (!ids.length) throw 0;
    if (!S.ready) return $('bkm').textContent = 'Wait until your progress has loaded, then try again.';
    $('bkm').innerHTML = `Restore ${plural(ids.length, 'record')}? Entries in the file replace the same entries here. <button id="rsy">Restore</button>`;
    $('rsy').onclick = async () => { const had = structuredClone(S.docs); ids.forEach(k => patch(k, d.docs[k])); refresh(); $('bkm').textContent = 'Restored.'; toast('Backup restored', () => { ids.forEach(k => had[k] ? put(k, had[k]) : drop(k)); refresh(); $('bkm').textContent = 'Restore undone.' }) };
  } catch { $('bkm').textContent = 'That file is not a backup from this page.' }
};

/* ================= atlas ================= */
let atlas = 'inf';
$('acat').innerHTML = '<option value="">All areas</option>' + CATS.map(c => `<option>${c}</option>`).join('');
function drawAlist() {
  const t = $('aq').value.trim().toLowerCase(), c = $('acat').value, C = cards();
  const hit = P.filter(p => (!c || p.cat === c) && (!t || [p.name, p.act, ...p.see].join(' ').toLowerCase().includes(t)));
  $('alist').innerHTML = CATS.map(g => { const x = hit.filter(p => p.cat === g); return x.length ? `<h3>${g}</h3>` + x.map(p => `<button data-k="${p.k}" aria-current="${p.k === atlas}"><span>${p.name}</span><span class="mut">${C[p.k] ? C[p.k].b >= 4 ? 'Secure' : pc(C[p.k].r, C[p.k].n) + '%' : ''}</span></button>`).join('') : '' }).join('') || '<p style="padding:16px">No pattern matches. Try a shorter word.</p>';
}
let aseed = 7;
function drawAtlas() {
  const p = M[atlas], c = cards()[atlas];
  $('aview').innerHTML = `<h2>${p.name}</h2><div class="ecg" id="atr" tabindex="0" aria-label="${p.name}, scrolls sideways"></div><div class="row" style="margin:10px 0 16px"><button id="anew">Show another example</button><button id="aprac">Practise this and its look-alikes</button></div><h3>What to see</h3><ul>${p.see.map(s => `<li>${s}</li>`).join('')}</ul><h3 style="margin-top:14px">What to do</h3><p>${p.act}</p><h3>Easily confused with</h3><p>${p.conf.filter(k => M[k]).map(k => `<a href="#atlas" data-open="${k}">${M[k].name}</a>`).join(', ')}</p><p class="mut">${c ? `You have answered it ${plural(c.n, 'time')}, ${c.r} correct. Next review ${nice(c.due)}.` : 'You have not practised this one yet.'}</p>`;
  viewer($('atr'), ECG.build(p, aseed), p.view, { label: p.name });
  $('anew').onclick = () => { aseed = seed(); viewer($('atr'), ECG.build(M[atlas], aseed), M[atlas].view, { label: M[atlas].name }) };
  $('aprac').onclick = () => review([atlas, ...p.conf]);
}
$('aq').oninput = $('acat').onchange = drawAlist;
$('alist').onclick = e => { const b = e.target.closest('[data-k]'); if (b) { atlas = b.dataset.k; document.querySelectorAll('#alist button').forEach(x => x.setAttribute('aria-current', x === b)); drawAtlas(); if (innerWidth <= 800) $('aview').scrollIntoView() } };
document.addEventListener('click', e => { const k = e.target.dataset?.open; if (k && M[k]) { e.preventDefault(); atlas = k; $('aq').value = ''; $('acat').value = ''; location.hash = 'atlas'; show('atlas'); drawAlist(); drawAtlas(); scrollTo(0, 0) } });

/* ================= skills ================= */
const LV = ['Not started', 'Learning', 'With supervision', 'On my own', 'Can teach it'];
const SK = [['Foundations', [['place', 'Place all 12 leads correctly, plus V4R and V7–V9', ''], ['sys', 'Read every ECG in the same order, every time', 'norm sinus'], ['rate', 'Work out the rate in regular and irregular rhythms', 'm-rate'], ['axis', 'Find the axis in under 10 seconds', 'm-axis'], ['ints', 'Measure PR, QRS and QT by hand', 'm-pr m-qrs m-qt'], ['tech', 'Spot lead reversal and artefact', 'limb']]],
['Rhythm', [['narrow', 'Sort narrow-complex tachycardias', 'stachy svt flut2 afrvr mat'], ['wide', 'Approach a wide-complex tachycardia safely', 'vt wpwaf aivr'], ['arrest', 'Recognise arrest rhythms at a glance', 'vf asys tors vt'], ['brady', 'Tell the AV blocks apart', 'av1 wenck mob2 two chb'], ['ect', 'Recognise ectopic beats, junctional and paced rhythms', 'pac pvc bigem junct paced']]],
['Ischaemia', [['stemi', 'Localise a STEMI and name the artery', 'ant inf infrv lat'], ['equiv', 'Recognise occlusion without classic ST elevation', 'post dewin well lmca'], ['sgar', 'Judge ischaemia in LBBB and paced rhythm', 'lbbb sgar paced'], ['mimic', 'Separate STEMI from its mimics', 'peric ber lvh brug']]],
['Conduction and structure', [['bbb', 'Diagnose bundle branch and fascicular blocks', 'rbbb lbbb bifas'], ['hyp', 'Recognise hypertrophy and right heart strain', 'lvh rvh pe hocm'], ['synco', 'Screen a syncope ECG for sudden-death causes', 'wpw brug lqt hocm chb']]],
['Electrolytes and toxins', [['k', 'Act on potassium changes before the lab result', 'hyperk hypok'], ['tox', 'Recognise sodium-channel and digoxin effects', 'tca dig'], ['env', 'Recognise hypothermia and tamponade', 'hypoth tamp']]],
['In practice', [['ten', 'Read a chest pain ECG within 10 minutes of arrival', ''], ['old', 'Compare with old ECGs and repeat when pain changes', ''], ['call', 'Present an ECG to cardiology in under a minute', ''], ['doc', 'Write a complete ECG report in the notes', '']]]];
function drawSkills() {
  const L = S.docs.skills?.lv || {}, C = cards(), all = SK.flatMap(g => g[1]), n = v => all.filter(s => (L[s[0]] || 0) >= v).length;
  $('skk').innerHTML = [[n(3), 'on your own or better'], [n(1) - n(3), 'in progress'], [all.length - n(1), 'not started']].map(([a, b]) => `<div><b>${a}</b>${b}</div>`).join('');
  $('skl').innerHTML = SK.map(([g, list]) => `<div class="sg"><h2>${g}</h2>${list.map(([id, t, ks]) => {
    const k = ks ? ks.split(' ') : [], tot = k.reduce((a, x) => a + (C[x]?.n || 0), 0), r = k.reduce((a, x) => a + (C[x]?.r || 0), 0), seen = k.filter(x => C[x]).length, v = L[id] || 0;
    const hint = !k.length ? 'Show this one at the bedside' : !tot ? 'No practice yet' : `${pc(r, tot)}% of ${tot} answers` + (seen < k.length ? `, ${k.length - seen} not tried` : tot >= 3 * k.length && pc(r, tot) >= 85 && v < 3 ? '. Ready to move up' : pc(r, tot) < 70 && v >= 3 ? '. Practice says keep working' : '');
    return `<div class="sk"><label for="sk-${id}"><b>${t}</b></label><span class="row mut">${hint} ${k.length ? `<button data-sk="${ks}">Practise</button>` : ''}</span><select id="sk-${id}" data-id="${id}">${LV.map((l, i) => `<option value="${i}" ${i === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>` }).join('')}</div>`).join('');
}
$('skl').onchange = e => { const id = e.target.dataset.id, v = +e.target.value; if (id) change(() => { patch('skills', { lv: { [id]: v }, at: { [id]: iso() } }); refresh(true); $('sk-' + id)?.focus() }) };
$('skl').onclick = e => { const k = e.target.dataset.sk; if (k) review(k.split(' ')) };

/* ================= cases ================= */
const CF = ['date', 'set', 'q', 'me', 'fin', 'ok', 'by', 'pat', 'less'], OKT = { yes: 'Right', part: 'Partly right', no: 'Missed' };
let editing = null;
$('c-pat').innerHTML = '<option value="">None or not listed</option>' + CATS.map(c => `<optgroup label="${c}">${P.filter(p => p.cat === c).map(p => `<option value="${p.k}">${p.name}</option>`).join('')}</optgroup>`).join('');
function clearCase() { editing = null; $('cf').reset(); $('cft').textContent = 'Log an ECG'; $('c-save').textContent = 'Save case' }
$('c-cancel').onclick = () => { clearCase(); $('c-msg').textContent = '' };
$('cf').onsubmit = e => {
  e.preventDefault(); const c = Object.fromEntries(CF.map(k => [k, $('c-' + k).value.trim()])); if (!c.me) return $('c-msg').textContent = 'Write your reading first.';
  c.date ||= iso(); c.fu = $('c-fu').checked; const id = editing || 'case-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); c.at = S.docs[id]?.at || Date.now();
  change(() => { put(id, c); refresh() }); $('c-msg').textContent = S.ready ? 'Case saved.' : 'Held here until your storage connects.'; clearCase();
};
function drawCases() {
  const all = cases(), conf = all.filter(c => c.ok), t = $('cq').value.trim().toLowerCase(), f = $('cfl').value;
  $('ck').innerHTML = [[all.length, 'cases logged'], [conf.length ? pc(conf.filter(c => c.ok === 'yes').length, conf.length) + '%' : '–', 'read correctly'], [all.length - conf.length, 'not confirmed'], [all.filter(c => c.fu).length, 'to follow up']].map(([a, b]) => `<div><b>${a}</b>${b}</div>`).join('');
  const l = all.filter(c => (!f || f === 'fu' && c.fu || f === 'open' && !c.ok || f === 'miss' && /part|no/.test(c.ok)) && (!t || [c.q, c.me, c.fin, c.less, c.set, nameOf(c.pat || '')].join(' ').toLowerCase().includes(t)));
  $('cl').innerHTML = l.slice(0, 100).map(c => `<div class="case"><div class="row sp"><b>${esc(/^\d{4}-\d\d-\d\d$/.test(c.date) ? nice(c.date) : c.date)}, ${esc(c.set)}</b><span class="tag ${/part|no/.test(c.ok) ? 'bad' : ''}">${OKT[c.ok] || 'Not confirmed'}</span></div>${c.q ? `<p class="mut">${esc(c.q)}</p>` : ''}<p><b>You read:</b> ${esc(c.me)}</p>${c.fin ? `<p><b>Final:</b> ${esc(c.fin)}${c.by ? ` (${esc(c.by)})` : ''}</p>` : ''}${c.less ? `<p><b>Learned:</b> ${esc(c.less)}</p>` : ''}<div class="row">${M[c.pat] ? `<a href="#atlas" data-open="${c.pat}">${M[c.pat].name}</a>` : ''}${c.fu ? `<button data-fd="${esc(c.id)}">Mark followed up</button>` : ''}<button data-ed="${esc(c.id)}">Edit</button><button data-rm="${esc(c.id)}">Delete</button></div></div>`).join('') || `<p>${all.length ? 'No case matches this search.' : 'No cases yet. Log the next ECG you read on shift: your reading first, the final answer when you have it.'}</p>`;
}
$('cq').oninput = $('cfl').onchange = drawCases;
$('cl').onclick = e => {
  const d = e.target.dataset, id = d.ed || d.rm || d.fd, c = S.docs[id]; if (!c) return;
  if (d.fd) { patch(id, { fu: false }); refresh() }
  if (d.rm) { drop(id); if (editing === id) clearCase(); refresh(); toast('Case deleted', () => { put(id, c); refresh() }) }
  if (d.ed) { editing = id; CF.forEach(k => $('c-' + k).value = c[k] || ''); $('c-fu').checked = !!c.fu; $('cft').textContent = 'Edit case'; $('c-save').textContent = 'Save changes'; $('cft').scrollIntoView(); $('c-fin').focus({ preventScroll: true }) }
};
$('csv').onclick = () => { const cell = v => { v = String(v ?? ''); if (/^[=+\-@]/.test(v)) v = "'" + v; return '"' + v.replace(/"/g, '""') + '"' }; const rows = cases().map(c => [c.date, c.set, c.q, c.me, c.fin, OKT[c.ok] || 'Not confirmed', c.by, c.pat ? nameOf(c.pat) : '', c.less, c.fu ? 'Yes' : 'No']); saveFile(`ecg-cases-${iso()}.csv`, '\ufeff' + [['Date', 'Setting', 'Question', 'My reading', 'Final reading', 'Result', 'Confirmed by', 'Pattern', 'Learned', 'Follow up'], ...rows].map(r => r.map(cell).join(',')).join('\r\n'), 'c-msg') };
let tt; function toast(t, undo) { clearTimeout(tt); $('toast').innerHTML = `<span>${t}</span><button>Undo</button>`; $('toast').hidden = false; $('toast').querySelector('button').onclick = () => { undo(); $('toast').hidden = true }; tt = setTimeout(() => $('toast').hidden = true, 9000) }

/* ================= tools ================= */
const RD = [['cx', 'Clinical context', ''], ['rate', 'Rate, a minute', '', 'number'], ['rh', 'Rhythm', ['Sinus rhythm', 'Sinus tachycardia', 'Sinus bradycardia', 'Atrial fibrillation', 'Atrial flutter', 'Regular narrow tachycardia', 'Regular wide tachycardia', 'Junctional rhythm', 'Paced rhythm', 'AV block, see comment']], ['ax', 'Axis', ['Normal axis', 'Left axis deviation', 'Right axis deviation', 'Extreme axis']], ['pr', 'PR, ms', '', 'number'], ['qrs', 'QRS, ms', '', 'number'], ['qt', 'QT, ms', '', 'number'], ['p', 'P waves', ['P waves normal', 'P waves absent', 'Tall P waves', 'Wide or notched P waves', 'P waves not related to QRS']], ['qm', 'QRS shape', ['QRS shape normal', 'Left bundle branch block', 'Right bundle branch block', 'Delta wave present', 'LVH by voltage', 'Dominant R in V1', 'Pathological Q waves', 'Low voltage']], ['st', 'ST segments', ['No ST deviation', 'ST elevation', 'ST depression', 'ST elevation with reciprocal depression']], ['stl', 'Which leads', ''], ['tw', 'T waves', ['T waves normal', 'T wave inversion', 'Tall pointed T waves', 'Flat T waves', 'Biphasic T waves', 'U waves present']], ['old', 'Old ECG', ['No old ECG available', 'Unchanged from old ECG', 'New change from old ECG']], ['imp', 'Impression and plan', '']];
$('rd').innerHTML = RD.map(([k, n, o, ty]) => `<label class="${k === 'imp' || k === 'cx' ? 'wide' : ''}"><span>${n}</span>${o ? `<select id="r-${k}"><option value="">Not recorded</option>${o.map(x => `<option>${x}</option>`).join('')}</select>` : `<input id="r-${k}" ${ty ? 'type="number" min="0" inputmode="numeric"' : 'maxlength="300"'}>`}</label>`).join('');
$('rd').onsubmit = e => e.preventDefault();
const lc = s => /^(ST|P |T |U |QRS|LVH)/.test(s) ? s : s[0].toLowerCase() + s.slice(1);
function report() {
  const v = Object.fromEntries(RD.map(r => [r[0], $('r-' + r[0]).value.trim()])), o = [], iv = [];
  if (v.cx) o.push(v.cx + '.'); const a = [v.rh, v.rate && `rate ${v.rate} a minute`, v.ax && lc(v.ax)].filter(Boolean).join(', '); if (a) o.push(a[0].toUpperCase() + a.slice(1) + '.');
  if (+v.pr) iv.push(`PR ${v.pr} ms${+v.pr > 200 ? ' (long)' : +v.pr < 120 ? ' (short)' : ''}`); if (+v.qrs) iv.push(`QRS ${v.qrs} ms${+v.qrs >= 120 ? ' (wide)' : ''}`);
  if (+v.qt) iv.push(`QT ${v.qt} ms${+v.rate ? `, QTc ${Math.round(v.qt * Math.cbrt(v.rate / 60))} ms (Fridericia)` : ''}`); if (iv.length) o.push(iv.join(', ') + '.');
  const m = [v.p, v.qm, v.st && v.st + (v.stl ? ' in ' + v.stl : ''), v.tw].filter(Boolean); if (m.length) o.push(m.join('. ') + '.'); if (v.old) o.push(v.old + '.'); if (v.imp) o.push('Impression: ' + v.imp.replace(/\.$/, '') + '.');
  $('rep').value = o.join(' ');
}
$('rd').oninput = report; $('repx').onclick = () => { $('rd').reset(); report(); $('repm').textContent = '' };
$('repc').onclick = async () => { if (!$('rep').value) return $('repm').textContent = 'Fill in at least one finding first.'; try { await navigator.clipboard.writeText($('rep').value); $('repm').textContent = 'Copied.' } catch { $('rep').focus(); $('rep').select(); $('repm').textContent = 'Selected. Press copy on your device.' } };
$('reps').onclick = () => { if (!$('rep').value) return $('repm').textContent = 'Fill in at least one finding first.'; clearCase(); $('c-me').value = $('rep').value; $('c-q').value = $('r-cx').value; location.hash = 'cases'; show('cases'); $('cft').scrollIntoView() };
function calc() {
  const n = i => parseFloat($(i).value), out = (i, h) => $(i).innerHTML = h, need = 'Enter both values.';
  const a = n('t-lb'), b = n('t-n'); out('o-rate', [a > 0 && `<b>${Math.round(300 / a)} a minute</b> from the R–R interval`, b > 0 && `<b>${b * 6} a minute</b> from the 10 s strip. Use this one if irregular.`].filter(Boolean).join('<br>') || 'Enter one value.');
  const qt = n('t-qt'), hr = n('t-hr'); if (qt > 0 && hr > 0) { const rr = 60 / hr, B = Math.round(qt / Math.sqrt(rr)), F = Math.round(qt / Math.cbrt(rr)), lim = $('t-sx').value === 'm' ? 450 : 460; out('o-qt', `<b>Fridericia ${F} ms: ${F >= 500 ? 'high risk' : F > lim ? 'long' : F < 350 ? 'short' : 'normal'}</b><br>Bazett ${B}, Framingham ${Math.round(qt + 154 * (1 - rr))}, Hodges ${Math.round(qt + 1.75 * (hr - 60))} ms${hr > 100 || hr < 60 ? '<br>Bazett misleads at this rate.' : ''}`) } else out('o-qt', need);
  const i = n('t-i'), f = n('t-f'); if (isNaN(i) || isNaN(f)) out('o-ax', need); else if (!i && !f) out('o-ax', 'Both leads are flat, so the axis cannot be worked out.'); else { const d = Math.round(Math.atan2(f * 2 / Math.sqrt(3), i) * 180 / Math.PI); out('o-ax', `<b>About ${String(d).replace('-', '–')}°: ${d >= -30 && d <= 90 ? 'normal axis' : d < -30 && d >= -90 ? 'left axis deviation' : d > 90 ? 'right axis deviation' : 'extreme axis'}</b>`) }
  const s1 = n('t-s1'), r5 = n('t-r5'), rl = n('t-rl'), s3 = n('t-s3'); out('o-lv', `Sokolow–Lyon <b>${isNaN(s1 + r5) ? '–' : s1 + r5 + ' mm: ' + (s1 + r5 >= 35 ? 'met' : 'not met')}</b> (35 or more)<br>Cornell <b>${isNaN(rl + s3) ? '–' : rl + s3 + ' mm: ' + (rl + s3 > 28 ? 'met' : rl + s3 > 20 ? 'met for women only' : 'not met')}</b> (over 28 men, over 20 women)`);
  const st = n('t-st'), sd = n('t-sd'), ra = st > 0 && sd > 0 ? st / sd : 0, third = st >= 1 && ra >= .25, pos = $('t-c1').checked || $('t-c2').checked || third; out('o-sg', `<b>${pos ? 'Positive: treat as occlusion MI' : 'Not met. This does not rule out MI'}</b><br>ST/S ratio ${ra ? '–' + ra.toFixed(2) : 'not entered'}. Third rule needs at least 1 mm and –0.25 or below.`);
  const who = $('t-who').value, ld = $('t-ld').value; out('o-st', `<b>${ld === 'v23' ? { m40: '2 mm', m39: '2.5 mm', f: '1.5 mm' }[who] : ld === 'oth' ? '1 mm' : who === 'm39' ? '1 mm' : '0.5 mm'} or more</b> at the J point${ld === 'post' ? ' in any one of V7–V9' : ', in two neighbouring leads'}`);
}
$('v-tools').addEventListener('input', calc);
$('terr').innerHTML = [['Septal', 'V1–V2', 'LAD, septal branches'], ['Anterior', 'V2–V4, often V1–V6', 'LAD'], ['High lateral', 'I, aVL', 'First diagonal or circumflex'], ['Lateral', 'V5–V6, I, aVL', 'Circumflex or LAD'], ['Inferior', 'II, III, aVF', 'RCA (III higher than II), or circumflex'], ['Right ventricle', 'V1, V4R', 'Proximal RCA'], ['Posterior', 'V7–V9, with ST depression in V1–V3', 'Circumflex or RCA']].map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('');
$('norms').innerHTML = [['Rate', '60–100 a minute'], ['PR', '120–200 ms (3–5 small boxes)'], ['QRS', 'Under 120 ms (3 small boxes)'], ['QTc', 'Up to 450 ms men, 460 ms women'], ['Axis', '–30° to +90°'], ['P wave', 'Under 120 ms, up to 2.5 mm in II'], ['Q wave', 'Under 40 ms and under a quarter of the R']].map(r => `<tr><th scope="row">${r[0]}</th><td>${r[1]}</td></tr>`).join('');

/* ================= navigation and start ================= */
const TABS = ['practice', 'progress', 'atlas', 'skills', 'cases', 'tools']; let tab = 'practice';
const DRAW = { practice: drawToday, progress: drawProgress, atlas: drawAlist, skills: drawSkills, cases: drawCases, tools: calc };
function refresh() { if (tab === 'skills' && document.activeElement?.tagName === 'SELECT') { const id = document.activeElement.id; drawSkills(); $(id)?.focus({ preventScroll: true }) } else DRAW[tab]() }
function show(t) {
  tab = TABS.includes(t) ? t : 'practice'; document.body.dataset.tab = tab; TABS.forEach(x => $('v-' + x).hidden = x !== tab);
  document.querySelectorAll('nav a').forEach(a => a.hash === '#' + tab ? (a.setAttribute('aria-current', 'page'), a.parentNode.scrollTo({ left: a.offsetLeft - 60 })) : a.removeAttribute('aria-current'));
  refresh(); if (tab === 'atlas') drawAtlas(); if (tab === 'practice') { if (q) drawTrace(); }
}
addEventListener('hashchange', () => { const t = location.hash.slice(1); if (t !== tab) { show(t); scrollTo(0, 0) } });
const themeText = () => $('theme').textContent = 'Theme: ' + (window.themePref || 'auto'); themeText();
$('theme').onclick = () => { setT({ '': 'light', light: 'dark', dark: '' }[window.themePref || '']); themeText() };
let wide = innerWidth; const ro = new ResizeObserver(() => { if (innerWidth !== wide) { wide = innerWidth; if (tab === 'practice') { drawTrace(); if (q.a !== undefined) feedback() } if (tab === 'atlas') drawAtlas() } }); ro.observe(document.body);
const FIELDS = [...CF.map(k => 'c-' + k), 'c-fu', ...RD.map(r => 'r-' + r[0]), ...[...document.querySelectorAll('#v-tools [id^="t-"]')].map(e => e.id)];
const val = e => e.type === 'checkbox' ? e.checked : e.value, hot = window.claude?.hot;
function boot(d) {
  try { const s = JSON.parse(localStorage.getItem('ecg-set')); if (s) { $('src').value = s[0]; $('lvl').value = s[1]; $('exam').checked = s[2] } } catch { }
  if (d?.f) { for (const [i, v] of d.f) { const e = $(i); if (e) e.type === 'checkbox' ? e.checked = v : e.value = v } editing = d.editing || null; if (editing) { $('cft').textContent = 'Edit case'; $('c-save').textContent = 'Save changes' } report() }
  if (d?.q && (d.q.kind ? DR[d.q.kind] : M[d.q.k])) { ses = d.ses; q = d.q; drawQ() } else start('strip');
  show(d?.tab || location.hash.slice(1)); connect();
  if (window.claude?.use) claude.use('downloads').then(x => dl = x, () => { });
  else dl = { save: async ({ filename, data }) => { // plain website: ordinary browser download
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data])); a.download = filename; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  } };
}
hot?.snapshot?.(() => ({ tab, ses, q, editing, f: FIELDS.map(i => [i, val($(i))]) }));
hot?.ready ? hot.ready(boot) : boot(hot?.data);
}
