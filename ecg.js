/* ECG engine and pattern library.
   Every trace is computed: beats are sums of bell curves, limb leads III, aVR, aVL and aVF
   are derived from I and II, so the twelve leads always agree with each other. */
const ECG = (() => {
  const rng = seed => () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296 };
  const between = (r, a, b) => a + (b - a) * r();
  const bell = (t, c, a, l, r = l) => { const d = (t - c) / (t < c ? l : r); return d > 5 || d < -5 ? 0 : a * Math.exp(-.5 * d * d) };
  const step = z => z > 30 ? 1 : z < -30 ? 0 : 1 / (1 + Math.exp(-z));

  /* mV. p q r s = waves (s above zero makes a notched R), st = ST level at J, t = T wave, t2 = late T lobe,
     x = extra waves [time after QRS onset, height, left width, right width] */
  const BASE = {
    I:  { p: .07, q: -.04, r: .6, s: -.1, st: 0, t: .18 },
    II: { p: .14, q: -.06, r: 1, s: -.12, st: 0, t: .28 },
    V1: { p: .05, q: 0, r: .2, s: -.9, st: .01, t: -.05 },
    V2: { p: .07, q: 0, r: .4, s: -1.3, st: .03, t: .4 },
    V3: { p: .08, q: 0, r: .75, s: -.9, st: .03, t: .45 },
    V4: { p: .08, q: -.03, r: 1.25, s: -.5, st: .01, t: .4 },
    V5: { p: .08, q: -.06, r: 1.2, s: -.2, st: 0, t: .32 },
    V6: { p: .08, q: -.07, r: .95, s: -.06, st: 0, t: .24 }
  };
  const VENT = { // ventricular beat
    I: { r: .5, s: .1, st: -.05, t: -.2 }, II: { r: 1.1, s: .5, st: -.12, t: -.45 }, V1: { r: -.4, s: -1.3, st: .15, t: .45 }, V2: { r: -.3, s: -1.6, st: .15, t: .5 },
    V3: { r: -.2, s: -1.4, st: .12, t: .5 }, V4: { r: .5, s: -.6, st: 0, t: .2 }, V5: { r: 1, s: .3, st: -.1, t: -.35 }, V6: { r: .9, s: .4, st: -.1, t: -.3 }
  };
  const PACE = {
    I: { r: .5, s: .4, st: -.05, t: -.2 }, II: { r: -.4, s: -1, st: .12, t: .4 }, V1: { r: -.3, s: -1.1, st: .12, t: .4 }, V2: { r: -.3, s: -1.5, st: .15, t: .5 },
    V3: { r: -.3, s: -1.5, st: .15, t: .5 }, V4: { r: -.2, s: -1.2, st: .1, t: .4 }, V5: { r: -.1, s: -.8, st: .08, t: .3 }, V6: { r: .3, s: -.4, st: .03, t: .1 }
  };
  const qtFor = rr => Math.min(.46, Math.max(.24, .39 * Math.sqrt(rr)));

  function beatAt(L, b, x) {
    const w = b.w, qt = b.qt, j = b.j || .083 * w, tw = b.tw || 1, d = b.d || 0, tp = qt - .075 * tw;
    if (x < -.06 || x > qt + .35) return 0;
    let v = 0;
    if (L.q) v += bell(x, .012 * w + d, L.q, .007 * w);
    if (L.r) v += bell(x, .034 * w + d, L.r, .0095 * w);
    if (L.s) v += bell(x, .058 * w + d, L.s, .0095 * w);
    if (L.st) v += L.st * step((x - j) / .005) * (1 - step((x - tp - .02) / .022));
    if (L.t) v += bell(x, tp, L.t, .05 * tw, .032 * tw);
    if (L.t2) v += bell(x, tp + .07, L.t2, .03, .035);
    if (L.x) for (const e of L.x) v += bell(x, ...e);
    if (b.pace) v += bell(x, -.012, .9, .003);
    return v * (b.a || 1);
  }
  /* ---------- rhythms: return {b: beats, p: P waves, f: baseline(t, lead), hr, pr} ---------- */
  const PD = .1; // P-wave length used for the measured PR
  const pWave = (t, a = 1, w = 1) => ({ t, a, w });
  const mk = (q, rr, o = {}) => ({ q, w: 1, qt: qtFor(rr), ...o });
  const R = {
    sinus: (lo, hi, o = {}) => (r, D) => {
      const hr = Math.round(between(r, lo, hi)), rr = 60 / hr, pr = o.pr || .15, b = [], p = [];
      let t = between(r, -.4, .2);
      while (t < D + 1) { const g = rr * (1 + (o.sway || .012) * Math.sin(t * 1.7) + (r() - .5) * .012); b.push(mk(t, rr, { ...o.beat, ...(o.alt ? { a: b.length % 2 ? 1 : o.alt } : 0) })); if (!o.noP) p.push(pWave(t - pr, o.pa ?? 1)); t += g }
      return { b, p, hr, pr };
    },
    afib: (lo, hi, o = {}) => (r, D) => {
      const m = 60 / between(r, lo, hi), b = [], h = [r() * 6, r() * 6, r() * 6]; let t = between(r, -.3, .1);
      while (t < D + 1) { b.push(mk(t, m, o.wild ? { w: between(r, 1.35, 2.1), qt: Math.max(.24, m * .75), d: 0 } : {})); t += m * between(r, .62, 1.45) }
      return { b, p: [], f: t => .045 * Math.sin(37 * t + h[0] + 2 * Math.sin(t * 1.3)) + .035 * Math.sin(47 * t + h[1]) + .025 * Math.sin(29 * t + h[2]) };
    },
    flutter: ratios => (r, D) => {
      const fr = between(r, 285, 310), c = 60 / fr, b = [], fix = ratios[Math.floor(r() * ratios.length)]; let n = 0, t;
      while ((t = n * c + .1) < D + 1) { b.push(mk(t, .5, { qt: .3 })); n += fix || (r() < .5 ? 4 : r() < .5 ? 2 : 3) }
      return { b, p: [], f: (t, l) => { const u = ((t - .02) / c % 1 + 1) % 1, k = l === 'V1' ? -.09 : l === 'I' ? .02 : .24; return -k * (u < .68 ? u / .68 : (1 - u) / .32) + k / 2 } };
    },
    svt: (r, D) => { const hr = Math.round(between(r, 165, 205)), rr = 60 / hr, b = []; for (let t = -.1; t < D + 1; t += rr) b.push(mk(t, rr, { qt: .245, tw: .8 })); return { b, p: [], hr } },
    mat: (r, D) => { const b = [], p = []; let t = 0; while (t < D + 1) { const pr = between(r, .11, .2); p.push(pWave(t - pr, [1.2, -.8, .5, 1.7][Math.floor(r() * 4)], between(r, .75, 1.1))); b.push(mk(t, .5, { qt: .29, tw: .8 })); t += between(r, .43, .68) } return { b, p } },
    junctional: (r, D) => { const hr = Math.round(between(r, 42, 56)), rr = 60 / hr, b = [], p = [], inv = r() < .5; for (let t = .1; t < D + 1; t += rr) { b.push(mk(t, rr)); if (inv) p.push(pWave(t - .09, -.9, .8)) } return { b, p, hr } },
    ectopic: kind => (r, D) => {
      const rr = 60 / between(r, 66, 82), b = [], p = []; let t = between(r, 0, .3), n = Math.floor(r() * 2);
      const every = kind === 'bigeminy' ? 2 : Math.floor(between(r, 4, 6));
      while (t < D + 1) {
        n++;
        if (n % every === 0) {
          const e = t - rr * (kind === 'pac' ? .36 : .4);
          if (kind === 'pac') { p.push(pWave(e - .14, .55, .75)); b.push(mk(e, rr)); t = e + rr * 1.12 }
          else { b.push(mk(e, rr, { w: 1.9, v: 1, qt: .42 })); t += rr }
        } else { p.push(pWave(t - .15)); b.push(mk(t, rr)); t += rr }
      }
      return { b, p };
    },
    vt: (lo, hi) => (r, D) => { const hr = Math.round(between(r, lo, hi)), rr = 60 / hr, b = []; for (let t = -.2; t < D + 1; t += rr) b.push(mk(t, rr, { w: 2, v: 1, qt: Math.min(.44, Math.max(.29, rr * .92)) })); return { b, p: [], hr } },
    torsades: (r, D) => {
      const b = [], p = []; let t = .3; for (let i = 0; i < 2; i++) { b.push(mk(t, 1, { qt: .58 })); p.push(pWave(t - .15)); t += .95 }
      const s = t - .42, h = r() * 3;
      return { b, p, f: t => t < s ? 0 : (1 - Math.exp((s - t) / .08)) * (.25 + 1.05 * Math.abs(Math.sin((t - s) * 1.75 + .25))) * Math.sin((t - s) * 2 * Math.PI * 3.9 + .8 * Math.sin((t - s) * 1.1 + h)) };
    },
    vf: r => { const h = Array.from({ length: 6 }, () => r() * 6.28); return { b: [], p: [], f: t => (.34 + .16 * Math.sin(t * 1.1 + h[4])) * (Math.sin(t * 27 + h[0] + 1.4 * Math.sin(t * 2.3)) * .7 + Math.sin(t * 38 + h[1] + Math.sin(t * 3.1 + h[5])) * .5 + Math.sin(t * 17 + h[2]) * .45) } },
    asystole: r => { const h = r() * 6; return { b: [], p: [], f: t => .05 * Math.sin(t * .8 + h) + .02 * Math.sin(t * 2.1) } },
    wenckebach: (r, D) => { const pp = 60 / between(r, 72, 88), b = [], p = [], inc = [.17, .25, .31], n = r() < .5 ? 3 : 4; let i = Math.floor(r() * 2); for (let t = .05; t < D + 1; t += pp) { p.push(pWave(t)); const k = i++ % n; if (k < n - 1) b.push(mk(t + inc[k], pp)) } return { b, p } },
    mobitz2: (r, D) => { const pp = 60 / between(r, 74, 88), b = [], p = [], n = r() < .5 ? 3 : 4; let i = 0; for (let t = .05; t < D + 1; t += pp) { p.push(pWave(t)); if (i++ % n < n - 1) b.push(mk(t + .17, pp, { w: 1.5 })) } return { b, p } },
    two: (r, D) => { const pp = 60 / between(r, 76, 92), b = [], p = []; let i = 0; for (let t = .05; t < D + 1; t += pp) { p.push(pWave(t)); if (i++ % 2 === 0) b.push(mk(t + .17, pp * 1.6)) } return { b, p } },
    chb: (r, D) => { const pp = 60 / between(r, 78, 95), rr = 60 / between(r, 32, 42), b = [], p = []; for (let t = .1; t < D + 1; t += pp) p.push(pWave(t)); for (let t = between(r, .3, .9); t < D + 1; t += rr) b.push(mk(t, 1, { w: 1.8, v: 1, qt: .46 })); return { b, p } },
    paced: (r, D) => { const hr = 60 + Math.floor(r() * 3) * 5, b = []; for (let t = .2; t < D + 1; t += 60 / hr) b.push(mk(t, 1, { w: 1.9, pc: 1, pace: 1, qt: .44 })); return { b, p: [], hr } },
    pause: (r, D) => { const rr = 60 / between(r, 52, 64), b = [], p = []; let t = .3, i = 0; const at = 1 + Math.floor(r() * 2); while (t < D + 1) { b.push(mk(t, rr)); p.push(pWave(t - .15)); t += i++ === at ? between(r, 3.1, 3.6) : rr } return { b, p } }
  };

  function valueOf(L, tr, lead, t) {
    let v = 0;
    const base = L[lead];
    for (const b of tr.b) { const x = t - b.q; if (x < -.06 || x > 1) continue; v += beatAt(b.v ? VENT[lead] : b.pc ? PACE[lead] : base, b, x) }
    for (const p of tr.p) { const x = t - p.t; if (x < -.05 || x > .2) continue; v += bell(x, .05 * p.w, (base.p ?? .1) * p.a, .02 * p.w); if (base.prd) v += base.prd * step((x - .09) / .006) * (1 - step((x - tr.pr) / .004)) }
    if (tr.f) v += tr.f(t, lead);
    return v;
  }
  function lead(L, tr, name, t) {
    if (L[name]) return valueOf(L, tr, name, t);
    const a = valueOf(L, tr, 'I', t), b = valueOf(L, tr, 'II', t);
    return name === 'III' ? b - a : name === 'aVR' ? -(a + b) / 2 : name === 'aVL' ? a - b / 2 : b - a / 2;
  }
  const leadsOf = (p, r) => { const o = typeof p.leads === 'function' ? p.leads(r) : p.leads || {}; const L = {}; for (const k in BASE) L[k] = { ...BASE[k], ...o.all, ...o[k] }; return L };

  /* Build: fixed 10 s of data for a pattern and a seed */
  function build(p, seed) { const r = rng(seed), L = leadsOf(p, r), tr = p.rh(r, 10); return { L, tr, seed } }

  function path(d, name, t0, t1, x0, y0, mm) {
    const n = rng(d.seed + name.length * 7 + name.charCodeAt(name.length - 1)), S = .004; let s = '';
    for (let t = t0, i = 0; t <= t1; t += S, i++) {
      const v = lead(d.L, d.tr, name, t) + .012 * Math.sin(t * 1.9 + d.seed) + (n() - .5) * .012;
      s += (i ? 'L' : 'M') + (x0 + (t - t0) * 25 * mm).toFixed(1) + ' ' + (y0 - v * 10 * mm).toFixed(1);
    }
    return s;
  }
  const ROWS = [['I', 'aVR', 'V1', 'V4'], ['II', 'aVL', 'V2', 'V5'], ['III', 'aVF', 'V3', 'V6']];
  let uid = 0;
  /* view: 'strip' (lead II), 'twelve', 'limb' */
  function svg(d, view, width, secs, zoom = 1, label = 'ECG trace') {
    const total = view === 'strip' ? secs : view === 'limb' ? 5 : 10;
    const mm = Math.max(view === 'twelve' ? 2.9 : 3, width / (total * 25)) * zoom, id = 'g' + (++uid), H = (view === 'strip' ? 34 : view === 'limb' ? 82 : 110) * mm, W = total * 25 * mm;
    let out = '';
    const tx = (x, y, s) => `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}">${s}</text>`, tr = p => `<path class="tr" d="${p}"/>`;
    if (view === 'strip') out = tr(path(d, 'II', 0, total, 0, 21 * mm, mm)) + tx(1.5 * mm, 4.6 * mm, 'II');
    else {
      const cols = view === 'limb' ? 2 : 4;
      ROWS.forEach((row, i) => row.slice(0, cols).forEach((l, c) => { const y = (19 + i * 25) * mm; out += tr(path(d, l, c * 2.5, c * 2.5 + 2.46, c * 62.5 * mm, y, mm)) + tx((c * 62.5 + 1.5) * mm, y - 9.5 * mm, l) }));
      if (view === 'twelve') out += tr(path(d, 'II', 0, 10, 0, 97 * mm, mm)) + tx(1.5 * mm, 87 * mm, 'II');
    }
    return { mm, html: `<svg role="img" aria-label="${label}" width="${W.toFixed(0)}" height="${H.toFixed(0)}" viewBox="0 0 ${W.toFixed(0)} ${H.toFixed(0)}"><defs><pattern id="${id}a" width="${mm}" height="${mm}" patternUnits="userSpaceOnUse"><path d="M${mm} 0H0V${mm}" class="g1"/></pattern><pattern id="${id}b" width="${5 * mm}" height="${5 * mm}" patternUnits="userSpaceOnUse"><path d="M${5 * mm} 0H0V${5 * mm}" class="g2"/></pattern></defs><rect width="100%" height="100%" fill="url(#${id}a)"/><rect width="100%" height="100%" fill="url(#${id}b)"/>${out}</svg>` };
  }

  /* ---------- pattern library ---------- */
  const s = R.sinus, P = [];
  const add = (k, name, cat, lv, rh, conf, see, act, leads) => P.push({ k, name, cat, lv, rh, conf: conf.split(' '), see, act, leads, view: leads ? 'twelve' : 'strip' });
  const RH = 'Rhythm', BL = 'Conduction', IS = 'Ischaemia', MO = 'Morphology', TX = 'Electrolytes and toxins';

  add('sinus', 'Normal sinus rhythm', RH, 1, s(62, 92), 'av1 pac junct', ['Upright P before every QRS in II, with a constant PR of 120–200 ms', 'Regular, 60–100 a minute, narrow QRS'], 'Nothing to treat in the rhythm. Go on to axis, intervals and ST segments.');
  add('sbrady', 'Sinus bradycardia', RH, 1, s(38, 52), 'junct two av1 chb', ['Normal P before every QRS, constant PR', 'Rate under 60'], 'Treat only if unstable. Look for drugs, inferior MI, raised potassium, hypothermia and hypothyroidism.');
  add('stachy', 'Sinus tachycardia', RH, 1, s(108, 138, { pr: .13 }), 'svt flut2 mat', ['Normal P before every QRS; it may sit on the preceding T wave', 'Rate over 100, and it drifts rather than jumps'], 'Find the cause: pain, fever, volume loss, PE, sepsis, withdrawal. Do not chase the rate.');
  add('sarr', 'Sinus arrhythmia', RH, 1, s(62, 78, { sway: .2 }), 'pac af wenck', ['Every P looks the same and the PR is constant', 'R–R swings gradually, usually with breathing'], 'Normal in young people. No treatment.');
  add('af', 'Atrial fibrillation', RH, 1, R.afib(75, 105), 'mat flutv sarr pac', ['Irregularly irregular R–R', 'No P waves; fine fibrillating baseline'], 'Unstable: synchronised cardioversion. Stable: rate or rhythm control, look for a trigger, assess stroke risk.');
  add('afrvr', 'AF with rapid ventricular response', RH, 1, R.afib(135, 165), 'svt mat wpwaf stachy', ['Irregularly irregular and fast, narrow QRS', 'Fast AF can look regular: measure several R–R intervals with calipers'], 'Unstable because of the rhythm: cardiovert. Otherwise treat the cause and control the rate; avoid diltiazem and verapamil in reduced EF.');
  add('flut2', 'Atrial flutter with 2:1 block', RH, 2, R.flutter([2]), 'svt stachy vt afrvr', ['Regular narrow tachycardia close to 150', 'Sawtooth in the inferior leads; every second flutter wave hides in the QRS or T'], 'At a fixed rate near 150, look for flutter first. Vagal manoeuvres or adenosine can unmask the waves. Unstable: cardiovert.');
  add('flutv', 'Atrial flutter with variable block', RH, 2, R.flutter([0]), 'af mat wenck', ['Sawtooth waves at about 300 a minute', 'R–R intervals are multiples of the flutter cycle'], 'Same approach to rate, rhythm and stroke risk as AF.');
  add('svt', 'SVT (AV nodal re-entry)', RH, 1, R.svt, 'stachy flut2 afrvr vt', ['Regular, narrow, usually 150–220', 'P waves absent or hidden just after the QRS'], 'Modified Valsalva, then adenosine with the strip running. Unstable: synchronised cardioversion.');
  add('mat', 'Multifocal atrial tachycardia', RH, 3, R.mat, 'af pac afrvr', ['At least three P-wave shapes in one lead', 'Irregular, over 100, with changing PR intervals'], 'Treat the lung disease or hypoxia, and correct magnesium and potassium. Cardioversion does not help.');
  add('junct', 'Junctional rhythm', RH, 2, R.junctional, 'sbrady chb af', ['Regular narrow QRS at 40–60', 'P waves absent, or inverted close to the QRS'], 'Look for the cause: digoxin, AV nodal blockers, inferior MI, raised potassium.');
  add('pac', 'Premature atrial beats', RH, 1, R.ectopic('pac'), 'pvc sarr af mat', ['Early beat with a P wave of a different shape', 'Narrow QRS, and the pause is not fully compensatory'], 'Usually benign. Check electrolytes and stimulants if frequent.');
  add('pvc', 'Premature ventricular beats', RH, 1, R.ectopic('pvc'), 'pac bigem mob2', ['Early wide QRS with no P before it and an opposite T wave', 'Full compensatory pause'], 'Check potassium, magnesium and ischaemia. Usually no treatment.');
  add('bigem', 'Ventricular bigeminy', RH, 2, R.ectopic('bigeminy'), 'pvc pac two', ['Every second beat is a premature ventricular beat', 'The pulse may be half the monitored rate'], 'Feel the pulse. Correct electrolytes; think of ischaemia and digoxin.');
  add('vt', 'Monomorphic ventricular tachycardia', RH, 1, R.vt(150, 195), 'svt aivr tors wpwaf', ['Regular wide QRS, over 120 ms, all the same shape', 'AV dissociation, capture or fusion beats confirm it'], 'Treat a regular wide tachycardia as VT until proven otherwise. No pulse: defibrillate. Unstable: synchronised cardioversion.');
  add('tors', 'Torsades de pointes', RH, 2, R.torsades, 'vf vt wpwaf', ['Polymorphic VT whose peaks twist around the baseline', 'Starts from a long QT'], 'No pulse: defibrillate. Otherwise IV magnesium, correct potassium, stop QT-prolonging drugs, consider overdrive pacing.');
  add('vf', 'Ventricular fibrillation', RH, 1, R.vf, 'tors asys vt', ['Chaotic waves of changing size', 'No QRS complexes at all'], 'Check the patient, start CPR, defibrillate at once.');
  add('asys', 'Asystole', RH, 1, R.asystole, 'vf pause chb', ['No ventricular activity', 'Confirm lead contact and gain, in a second lead'], 'CPR and adrenaline, look for reversible causes. Not shockable.');
  add('aivr', 'Accelerated idioventricular rhythm', RH, 3, R.vt(65, 95), 'vt paced junct chb', ['Regular wide QRS at about 50–110', 'Often starts and stops gradually, with fusion beats'], 'Common after reperfusion and usually self-limiting. Do not suppress it if the patient is stable.');
  add('paced', 'Ventricular paced rhythm', RH, 1, R.paced, 'aivr chb vt', ['Sharp spike just before each wide QRS', 'Left bundle branch block-like shape with right ventricular pacing'], 'Check that every spike captures. For ischaemia, use the modified Sgarbossa rules.');
  add('pause', 'Sinus pause', RH, 2, R.pause, 'mob2 pac asys', ['Sudden long gap with no P wave in it', 'Sinus beats look normal before and after'], 'Relate it to symptoms, stop rate-slowing drugs, refer for pacing if symptomatic.');
  add('wpwaf', 'AF with pre-excitation (WPW)', RH, 3, R.afib(195, 235, { wild: 1 }), 'vt tors afrvr vf', ['Irregular, very fast, often over 200', 'QRS width changes from beat to beat'], 'Do not give adenosine, diltiazem, verapamil, beta-blockers, digoxin or IV amiodarone. Unstable: cardiovert. Stable: procainamide or ibutilide.');

  add('av1', 'First-degree AV block', BL, 1, s(60, 80, { pr: .27 }), 'sinus wenck junct', ['PR over 200 ms and constant', 'Every P conducts'], 'Usually none. In endocarditis, a new long PR suggests an aortic root abscess.');
  add('wenck', 'Second-degree AV block, Mobitz I', BL, 1, R.wenckebach, 'mob2 two sarr chb', ['PR lengthens, then a beat is dropped', 'The PR after the drop is the shortest; beats come in groups'], 'Usually at the AV node and benign. Atropine if symptomatic; review AV nodal blockers.');
  add('mob2', 'Second-degree AV block, Mobitz II', BL, 1, R.mobitz2, 'wenck two chb pause', ['PR is constant, then a P suddenly fails to conduct', 'QRS is often wide: the block is below the node'], 'High risk of complete block. Monitor, put pacing pads on, call cardiology.');
  add('two', '2:1 AV block', BL, 2, R.two, 'mob2 chb sbrady wenck', ['Every second P is not conducted', 'You cannot tell Mobitz I from II, because no two PRs run in a row'], 'A long strip helps. Wide QRS suggests block below the node: manage it as Mobitz II.');
  add('chb', 'Complete (third-degree) AV block', BL, 1, R.chb, 'mob2 two junct aivr', ['P waves and QRS complexes each march out at their own rate', 'PR is random; the escape rhythm is slow'], 'Pads on. Atropine often fails with a wide escape: use transcutaneous pacing or an adrenaline or dopamine infusion, then a transvenous wire.');

  /* twelve-lead */
  add('norm', 'Normal 12-lead ECG', MO, 1, s(62, 88), 'ber lvh limb', ['Axis between –30° and +90°; R wave grows from V1 to V5', 'ST segments level; T upright except aVR, and often V1 and III'], 'Compare with an old ECG, and repeat it if the pain continues.', {});
  add('ant', 'Anterior STEMI', IS, 1, s(80, 102), 'ber peric lbbb dewin', ['ST elevation across V1–V4 with lost R waves', 'Reciprocal ST depression may show in III and aVF'], 'Activate the cath lab. LAD territory: watch for VF, shock and conduction block.', { V1: { r: .08, st: .1, t: .15 }, V2: { r: .08, s: -.7, st: .32, t: .6 }, V3: { r: .12, s: -.5, st: .42, t: .7 }, V4: { r: .4, s: -.3, st: .32, t: .6 }, V5: { r: .8, st: .14, t: .4 }, I: { st: .1, t: .25 }, II: { st: -.02, t: .18 } });
  add('inf', 'Inferior STEMI', IS, 1, s(56, 78), 'infrv peric ber lat', ['ST elevation in II, III and aVF', 'Reciprocal ST depression in aVL: the earliest and most useful clue'], 'Activate the cath lab. Record V4R and V7–V9. Go carefully with nitrates until right ventricular MI is excluded.', { I: { st: -.09, t: .02 }, II: { st: .17, t: .42, q: -.12 }, V2: { st: -.05, t: .3 } });
  add('infrv', 'Inferior STEMI with right ventricular MI', IS, 2, s(52, 72), 'inf ant lmca', ['ST elevation in III greater than in II', 'ST elevation in V1 as well; confirm with V4R'], 'Preload dependent: avoid nitrates, give fluid in small boluses if hypotensive, activate the cath lab.', { I: { st: -.16, t: -.05 }, II: { st: .13, t: .36, q: -.1 }, V1: { st: .16, t: .2 }, V2: { st: .02, t: .25 }, V3: { st: -.04 } });
  add('lat', 'High lateral MI', IS, 2, s(68, 90), 'ant inf norm lmca', ['ST elevation in I and aVL', 'ST depression in III and aVF: often what you see first'], 'Small limb-lead voltages make it easy to miss. Treat it as an occlusion.', { I: { st: .13, t: .3 }, II: { st: -.05, t: .1 }, V5: { st: .05 }, V6: { st: .07, t: .28 } });
  add('post', 'Posterior MI', IS, 2, s(66, 88), 'lmca dewin rvh norm', ['Horizontal ST depression, greatest in V1–V3', 'Tall R and upright T in V2–V3'], 'Record V7–V9: 0.5 mm of ST elevation is enough. Activate the cath lab.', { V1: { r: .45, s: -.5, st: -.1, t: .25 }, V2: { r: 1, s: -.5, st: -.24, t: .55 }, V3: { r: 1.15, s: -.4, st: -.24, t: .55 }, V4: { st: -.12, t: .4 }, V6: { st: .03 } });
  add('lmca', 'Diffuse ischaemia with ST elevation in aVR', IS, 2, s(92, 112), 'post peric lvh pe', ['ST depression in six or more leads, greatest in V4–V6 and I, II', 'ST elevation in aVR, sometimes V1'], 'Left main or multivessel disease, or global mismatch from bleeding, shock or hypoxia. Correct the cause; urgent angiography if the ischaemia persists.', { I: { st: -.13, t: .05 }, II: { st: -.2, t: .06 }, V1: { st: .08 }, V3: { st: -.12, t: .15 }, V4: { st: -.28, t: .05 }, V5: { st: -.32, t: .04 }, V6: { st: -.24, t: .04 } });
  add('dewin', 'de Winter pattern', IS, 3, s(72, 92), 'hyperk post ant ber', ['Upsloping ST depression at J in V2–V4, running into tall symmetrical T waves', 'Slight ST elevation in aVR'], 'Acute LAD occlusion. Activate the cath lab as for a STEMI.', { I: { st: -.05 }, II: { st: -.06, t: .2 }, V1: { t: .15 }, V2: { r: .3, s: -1, st: -.18, t: 1.15 }, V3: { r: .5, s: -.8, st: -.22, t: 1.35 }, V4: { r: .9, s: -.4, st: -.2, t: 1.1 }, V5: { st: -.1, t: .6 } });
  add('well', 'Wellens pattern', IS, 2, s(60, 80), 'pe hypok lvh norm', ['Biphasic or deeply inverted T waves in V2–V3', 'Recorded when pain-free; R waves kept and little ST change'], 'Critical LAD stenosis. Do not stress test. Admit for early angiography; repeat the ECG if pain returns.', r => r() < .5 ? { V2: { t: .32, t2: -.4 }, V3: { t: .3, t2: -.42 }, V4: { t: .15, t2: -.2 } } : { V2: { t: -.55 }, V3: { t: -.75 }, V4: { t: -.55 }, V5: { t: -.2 } });

  const LB = { I: { q: 0, r: .55, s: .5, st: -.06, t: -.2 }, II: { q: 0, r: .5, s: .3, st: -.03, t: .05 }, V1: { r: .06, s: -1.4, st: .15, t: .4 }, V2: { r: .1, s: -2, st: .2, t: .6 }, V3: { r: .12, s: -1.8, st: .18, t: .55 }, V4: { q: 0, r: .3, s: -.9, st: .06, t: .25 }, V5: { q: 0, r: .75, s: .6, st: -.08, t: -.22 }, V6: { q: 0, r: .85, s: .75, st: -.1, t: -.28 } };
  add('lbbb', 'Left bundle branch block', BL, 1, s(64, 86, { beat: { w: 1.75 } }), 'sgar lvh paced rbbb', ['QRS 120 ms or more, deep S in V1, broad notched R in I and V6', 'ST and T point away from the main QRS: expected discordance'], 'With chest pain, apply the modified Sgarbossa rules to each lead.', LB);
  add('sgar', 'LBBB with acute MI (Sgarbossa positive)', IS, 3, s(72, 92, { beat: { w: 1.75 } }), 'lbbb lvh ant', ['ST elevation of 1 mm or more in leads with an upright QRS (V5, V6, I)', 'Any one modified rule is enough: concordant elevation, concordant depression in V1–V3, or an ST/S ratio of –0.25 or below'], 'Treat it as an occlusion MI. Activate the cath lab.', { ...LB, I: { ...LB.I, st: .13, t: .15 }, II: { ...LB.II, st: .04, t: .12 }, V5: { ...LB.V5, st: .17, t: .2 }, V6: { ...LB.V6, st: .18, t: .2 } });
  const RB = { I: { x: [[.1, -.3, .017]] }, II: { x: [[.1, -.18, .017]] }, V1: { r: .3, s: -.35, t: -.25, x: [[.1, .85, .015]] }, V2: { r: .35, s: -.6, t: -.12, x: [[.1, .6, .015]] }, V3: { x: [[.1, .1, .015]] }, V4: { x: [[.1, -.12, .016]] }, V5: { x: [[.1, -.3, .017]] }, V6: { x: [[.1, -.35, .018]] } };
  add('rbbb', 'Right bundle branch block', BL, 1, s(64, 86, { beat: { j: .135 } }), 'brug bifas lbbb rvh', ['QRS 120 ms or more with rSR′ in V1', 'Wide slurred S in I and V6; T inverted in V1–V3 is expected'], 'Often benign. New with breathlessness: think of PE. New with chest pain: look hard for an LAD occlusion.', RB);
  add('bifas', 'RBBB with left anterior fascicular block', BL, 3, s(62, 80, { beat: { j: .135 } }), 'rbbb lbbb inf', ['Right bundle branch block with left axis deviation', 'rS in II, III and aVF; qR in aVL'], 'With syncope, admit for monitoring: intermittent complete block is the concern.', { ...RB, I: { q: -.06, r: .8, s: 0, x: [[.1, -.25, .017]] }, II: { q: .1, r: .25, s: -.95, x: [[.1, -.1, .017]] } });
  add('lvh', 'Left ventricular hypertrophy with strain', MO, 1, s(64, 84), 'lbbb hocm lmca norm', ['S in V1 plus R in V5 or V6 of 35 mm or more', 'ST depression and lopsided T inversion in the lateral leads'], 'Look for hypertension or aortic stenosis. V1–V3 ST elevation here is usually secondary.', { I: { r: 1.2, st: -.06, t: -.18 }, II: { r: 1, t: .05 }, V1: { r: .1, s: -1.7, st: .1, t: .25 }, V2: { r: .2, s: -2.1, st: .15, t: .5 }, V3: { r: .5, s: -1.5, st: .1, t: .4 }, V4: { r: 1.7, s: -.5, t: .15 }, V5: { r: 2.3, s: -.1, st: -.12, t: -.3 }, V6: { r: 1.9, s: 0, st: -.12, t: -.32 } });
  add('hocm', 'Hypertrophic cardiomyopathy', MO, 3, s(62, 80), 'lvh inf norm', ['Narrow, deep, dagger-like Q waves in the lateral and inferior leads', 'High voltages in a young person'], 'Collapse or a family history of sudden death: no sport, echo and cardiology before discharge.', { I: { q: -.45, r: 1.1, t: .15 }, II: { q: -.5, r: 1.3, t: .2 }, V1: { r: .6, s: -1.3 }, V2: { r: .8, s: -1.9 }, V4: { q: -.2, r: 2 }, V5: { q: -.5, r: 2.1 }, V6: { q: -.55, r: 1.7 } });
  add('rvh', 'Right ventricular hypertrophy', MO, 3, s(74, 94), 'post rbbb pe limb', ['Dominant R in V1 with right axis deviation', 'T inversion in V1–V3 and deep S in V5–V6'], 'Think of pulmonary hypertension, chronic lung disease and congenital heart disease. Echo.', { I: { p: .05, r: .2, s: -.6, t: .1 }, II: { p: .28, r: .7, s: -.25 }, V1: { r: 1.1, s: -.15, t: -.3 }, V2: { r: 1, s: -.5, t: -.3 }, V3: { r: .9, s: -.7, t: -.15 }, V4: { r: .8, s: -.8, t: .1 }, V5: { r: .6, s: -.8 }, V6: { r: .45, s: -.65 } });
  add('pe', 'Acute right heart strain (PE)', MO, 2, s(108, 126, { pr: .13 }), 'well rvh stachy lmca', ['Sinus tachycardia with T inversion in V1–V4, often in III as well', 'S1Q3T3 is a supporting sign, neither sensitive nor specific'], 'Bedside echo and CT pulmonary angiogram. If shocked, consider thrombolysis.', { I: { q: .06, r: .5, s: -.45, t: .18 }, II: { q: -.12, r: .7, s: -.25, t: .02 }, V1: { r: .35, s: -.6, t: -.25 }, V2: { t: -.32 }, V3: { t: -.28 }, V4: { t: -.14 } });
  add('peric', 'Acute pericarditis', IS, 2, s(88, 108), 'ber inf ant lat', ['Widespread saddle-shaped ST elevation with no regional reciprocal change except aVR and V1', 'PR depression in II, PR elevation in aVR'], 'Exclude MI first. Troponin, echo for effusion, then NSAID with colchicine if there is no contraindication.', { I: { prd: -.05, st: .08, t: .2 }, II: { prd: -.09, st: .16, t: .3 }, V1: { st: 0 }, V2: { st: .12 }, V3: { prd: -.05, st: .15 }, V4: { prd: -.06, st: .16 }, V5: { prd: -.07, st: .15 }, V6: { prd: -.07, st: .13, t: .22 } });
  add('ber', 'Benign early repolarisation', MO, 2, s(52, 68), 'peric ant hyperk hypoth', ['Concave ST elevation, greatest in V2–V5, with a notch at the J point', 'Tall R waves, no reciprocal depression, stable over time'], 'A diagnosis of exclusion in chest pain: compare old ECGs and repeat every 15 minutes.', { II: { st: .05, t: .4, x: [[.092, .08, .008]] }, V2: { st: .16, t: .75 }, V3: { st: .18, t: .85, x: [[.092, .06, .008]] }, V4: { r: 1.6, st: .15, t: .8, x: [[.092, .2, .008]] }, V5: { r: 1.6, st: .1, t: .55, x: [[.092, .18, .008]] }, V6: { st: .05, x: [[.092, .1, .008]] } });
  add('wpw', 'Wolff–Parkinson–White pattern', BL, 1, s(66, 86, { pr: .1, beat: { d: .03, w: 1.05, j: .12 } }), 'lbbb rvh norm rbbb', ['PR under 120 ms', 'Delta wave slurs the start of the QRS, which is over 110 ms'], 'Asymptomatic: refer. In fast AF avoid all AV nodal blockers.', { I: { q: 0, x: [[.042, 0.20, .02]], st: -.03, t: .05 }, II: { q: 0, x: [[.042, 0.30, .02]], st: -.05, t: .06 }, V1: { r: .5, s: -.4, x: [[.042, 0.18, .02]], t: -.1 }, V2: { r: .9, s: -.5, x: [[.042, 0.30, .02]], t: .15 }, V3: { r: 1.2, s: -.4, x: [[.042, 0.35, .02]], t: .1 }, V4: { q: 0, r: 1.4, x: [[.042, 0.38, .02]], st: -.05, t: .05 }, V5: { q: 0, x: [[.042, 0.35, .02]], st: -.05, t: .05 }, V6: { q: 0, x: [[.042, 0.30, .02]], st: -.04, t: .05 } });
  add('brug', 'Brugada pattern, type 1', MO, 1, s(64, 82), 'rbbb ant hyperk well', ['Coved ST elevation of 2 mm or more in V1–V2, sloping into an inverted T', 'Fever and sodium-channel blockers can bring it out'], 'With syncope or arrest: admit, monitor, ICD assessment. Treat fever.', { V1: { r: .25, s: -.3, st: 0, t: -.28, x: [[.095, .38, .012, .055]] }, V2: { r: .3, s: -.35, st: 0, t: -.35, x: [[.095, .46, .012, .06]] }, V3: { st: .06, t: .25 } });
  add('lqt', 'Long QT', MO, 1, s(60, 72, { beat: { qt: .56, tw: 1.2 } }), 'hypok norm hypoth', ['QTc over 450 ms in men or 460 ms in women; over 500 ms carries the highest risk', 'Quick look: T wave ends past halfway between two R waves'], 'Stop QT-prolonging drugs, correct potassium, magnesium and calcium, and monitor above 500 ms.', {});
  add('limb', 'Limb lead reversal (right arm and left arm)', MO, 2, s(64, 84), 'rvh lat norm', ['Lead I is upside down, including the P wave; aVR is upright', 'V1–V6 look normal, which separates it from dextrocardia'], 'Repeat the ECG with the leads corrected.', { I: { p: -.07, q: .04, r: -.6, s: .1, t: -.18 }, II: { p: .07, q: -.02, r: .4, s: -.02, t: .1 } });
  add('tamp', 'Low voltage with electrical alternans', MO, 2, s(108, 122, { alt: .55, pr: .13 }), 'pe stachy norm', ['QRS height changes from beat to beat', 'Low voltage with tachycardia'], 'Large effusion: bedside echo now. Tamponade needs drainage.', { all: { q: 0 }, I: { r: .3, s: -.05, t: .08 }, II: { r: .45, s: -.06, t: .1 }, V1: { r: .1, s: -.4 }, V2: { r: .2, s: -.6, t: .15 }, V3: { r: .4, s: -.5, t: .15 }, V4: { r: .65, s: -.3, t: .15 }, V5: { r: .6, s: -.1, t: .12 }, V6: { r: .5, t: .1 } });
  add('hyperk', 'Hyperkalaemia', TX, 1, s(56, 74, { pr: .2, beat: { w: 1.45, tw: .55 } }), 'dewin ber lbbb tca', ['Tall, narrow, pointed T waves', 'P waves flatten, PR lengthens and the QRS widens as it worsens'], 'Give IV calcium straight away if the QRS is wide or P waves are lost, then shift and remove potassium.', { all: { p: .025 }, I: { p: .015, t: .4 }, II: { t: .85 }, V1: { t: .3 }, V2: { t: 1.2 }, V3: { t: 1.4 }, V4: { t: 1.25 }, V5: { t: .9 }, V6: { t: .6 } });
  add('hypok', 'Hypokalaemia', TX, 2, s(66, 84, { pr: .18 }), 'lqt dig well lmca', ['Flat or inverted T waves with ST depression', 'Prominent U waves, best in V2–V4; the QU looks long'], 'Replace potassium and magnesium together, with cardiac monitoring.', { all: { st: -.07, t: .04 }, II: { x: [[.49, .13, .045]] }, I: { x: [[.49, .05, .045]] }, V2: { x: [[.49, .24, .045]] }, V3: { x: [[.49, .28, .045]] }, V4: { x: [[.49, .22, .045]] }, V5: { x: [[.49, .14, .045]] } });
  add('tca', 'Sodium-channel blocker poisoning', TX, 2, s(116, 132, { pr: .14, beat: { w: 1.55 } }), 'hyperk vt lbbb pe', ['Sinus tachycardia with QRS over 100 ms', 'Tall terminal R in aVR, deep S in I'], 'IV sodium bicarbonate, repeated until the QRS narrows. Seizure risk rises above 100 ms, arrhythmia risk above 160 ms.', { I: { r: .45, s: -.55, t: .15 }, II: { r: .7, s: -.6, t: .2 }, V1: { r: .3, s: -.5, t: -.1 }, V2: { s: -1 }, V5: { r: .9, s: -.5 }, V6: { r: .7, s: -.45 } });
  add('dig', 'Digoxin effect', TX, 2, s(56, 72, { pr: .19 }), 'hypok lvh lmca', ['Scooped ST depression that sags like a hammock', 'Short QT and flat T waves'], 'Effect is not toxicity. Suspect toxicity with new block, slow regular AF or frequent ventricular beats.', { I: { x: [[.17, -.08, .045, .05]], t: .04 }, II: { x: [[.17, -.17, .045, .05]], t: .08 }, V3: { x: [[.17, -.08, .045, .05]], t: .15 }, V4: { x: [[.17, -.17, .045, .05]], t: .1 }, V5: { x: [[.17, -.2, .045, .05]], t: .08 }, V6: { x: [[.17, -.18, .045, .05]], t: .06 } });
  add('hypoth', 'Hypothermia', TX, 2, s(36, 46, { pr: .2, beat: { qt: .54 } }), 'ber sbrady lqt brug', ['Osborn wave: a hump at the J point', 'Bradycardia, long intervals, shivering artefact'], 'Rewarm, handle gently, and expect VF in severe cases.', { I: { x: [[.098, .14, .012]] }, II: { x: [[.098, .3, .012]] }, V2: { x: [[.098, .2, .012]] }, V3: { x: [[.098, .4, .012]] }, V4: { x: [[.098, .5, .012]] }, V5: { x: [[.098, .42, .012]] }, V6: { x: [[.098, .3, .012]] } });

  const M = Object.fromEntries(P.map(p => [p.k, p]));

  /* measuring drills: the true value is known because the trace is computed */
  function drill(kind, seed) {
    const r = rng(seed), rnd = (a, b, s) => Math.round(between(r, a, b) / s) * s;
    if (kind === 'axis') {
      const a = [[0, 75], [-75, -40], [105, 160]][Math.floor(r() * 3)], deg = rnd(a[0], a[1], 5), rad = deg * Math.PI / 180, A = 1.05, i = A * Math.cos(rad), ii = A * Math.cos(rad - Math.PI / 3);
      return { kind, ask: 'Which way does the axis point?', view: 'limb', deg, ans: a[0] === 0 ? 'Normal axis' : a[0] < 0 ? 'Left axis deviation' : 'Right axis deviation', opts: ['Normal axis', 'Left axis deviation', 'Right axis deviation'], p: { rh: s(64, 84), leads: { I: { q: 0, r: i, s: 0 }, II: { q: 0, r: ii, s: 0 } } } };
    }
    const hr = kind === 'rate' ? rnd(44, 150, 1) : rnd(58, 78, 1), pr = kind === 'pr' ? rnd(.1, .32, .02) : .16, w = kind === 'qrs' ? between(r, .95, 2.1) : 1, qt = kind === 'qt' ? rnd(.34, .54, .02) : undefined;
    const p = { rh: s(hr, hr, { pr, sway: .001, beat: { w, ...(qt ? { qt } : {}) } }), leads: { II: { q: -.08, r: 1.1, s: -.25 } } };
    const ans = kind === 'rate' ? hr : Math.round((kind === 'pr' ? pr : kind === 'qrs' ? .083 * w : qt) * 100) * 10;
    return { kind, view: 'strip', p, ans, tol: { rate: Math.max(4, hr * .08), pr: 25, qrs: 20, qt: 40 }[kind], unit: kind === 'rate' ? 'a minute' : 'ms', ask: { rate: 'What is the heart rate?', pr: 'How long is the PR interval?', qrs: 'How wide is the QRS?', qt: 'How long is the QT interval?' }[kind] };
  }
  return { P, M, build, svg, drill, rng };
})();
if (typeof module !== 'undefined') module.exports = ECG;
