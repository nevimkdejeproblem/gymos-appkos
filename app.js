/* Gymos Appkos – data se ukládají jen v tomto prohlížeči (localStorage). */
'use strict';

const STORE_KEY = 'gymos_v1';
const PLAN_CACHE_KEY = 'gymos_plan_txt';
const EXTRA_DAY = 'EXTRA';

/* ---------- pomocné funkce ---------- */
const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = v => { if (v === '' || v == null) return null; const n = parseFloat(String(v).replace(',', '.')); return isNaN(n) ? null : n; };
const fmt = n => n == null ? '' : (Math.round(n * 100) / 100).toString().replace('.', ',');
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
function todayStr(d = new Date()) {
  const z = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
}
const parseDate = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const czDate = s => { const d = parseDate(s); return `${d.getDate()}. ${d.getMonth() + 1}.`; };
const czDateY = s => { const d = parseDate(s); return `${d.getDate()}. ${d.getMonth() + 1}. ${d.getFullYear()}`; };
function weekStart(d) { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); const wd = (x.getDay() + 6) % 7; x.setDate(x.getDate() - wd); return x; }
const roundTo = (v, step = 2.5) => Math.round(v / step) * step;
const e1rm = (w, r) => (w && r) ? w * (1 + r / 30) : 0;

function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.remove('hidden');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.add('hidden'), 2200);
}

/* ---------- data ---------- */
let S = load();
function load() {
  try {
    const d = JSON.parse(localStorage.getItem(STORE_KEY));
    if (d && d.v === 1) return Object.assign(blank(), d);
  } catch (e) { /* poškozená data – začneme znovu */ }
  return blank();
}
function blank() { return { v: 1, favs: {}, workouts: [], current: null, cardio: [], body: [], lastBackup: null, cfg: {} }; }
const CFG_DEFAULT = { goal: 60, tmMin: 60, tmIncline: 10, tmSpeed: 5 };
const cfg = () => Object.assign({}, CFG_DEFAULT, S.cfg || {});
function save() {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(S)); }
  catch (e) { toast('⚠️ Nepodařilo se uložit data'); }
}

/* ---------- plán ---------- */
let PLAN = { days: [], extra: null };
function parsePlan(txt) {
  const days = []; let day = null, part = '';
  for (let raw of txt.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    if (line.startsWith('===')) { day = { name: line.replace(/^=+/, '').trim(), slots: [] }; days.push(day); part = ''; continue; }
    if (!day) continue;
    if (!line.includes(';')) { part = line; continue; }
    const [type, sets, reps, opts] = line.split(';').map(s => s.trim());
    const m = (reps || '').match(/(\d+)\s*(?:-|–)\s*(\d+)/);
    const one = (reps || '').match(/(\d+)/);
    const min = m ? +m[1] : (one ? +one[1] : 8), max = m ? +m[2] : min;
    day.slots.push({
      key: `${day.name}|${day.slots.length}`, part, type, sets: parseInt(sets) || 3, min, max,
      options: (opts || type).split(',').map(s => s.trim()).filter(Boolean)
    });
  }
  return { days: days.filter(d => d.name !== EXTRA_DAY), extra: days.find(d => d.name === EXTRA_DAY) || null };
}
async function loadPlan() {
  let txt = null;
  try {
    const r = await fetch('plan.txt?t=' + Date.now(), { cache: 'no-store' });
    if (r.ok) { txt = await r.text(); localStorage.setItem(PLAN_CACHE_KEY, txt); }
  } catch (e) { /* offline */ }
  if (!txt) txt = localStorage.getItem(PLAN_CACHE_KEY) || '';
  PLAN = parsePlan(txt);
}
const dayByName = n => PLAN.days.find(d => d.name === n);
const allSlots = () => [...PLAN.days.flatMap(d => d.slots), ...(PLAN.extra ? PLAN.extra.slots : [])];
const slotByKey = k => allSlots().find(s => s.key === k);
const favFor = slot => (S.favs[slot.key] && slot.options.includes(S.favs[slot.key])) ? S.favs[slot.key] : slot.options[0];

function nextDayName() {
  if (!PLAN.days.length) return null;
  const last = [...S.workouts].sort(byDateDesc)[0];
  if (!last) return PLAN.days[0].name;
  const i = PLAN.days.findIndex(d => d.name === last.day);
  return PLAN.days[(i + 1) % PLAN.days.length].name;
}
const byDateDesc = (a, b) => (b.date + (b.ts || '')).localeCompare(a.date + (a.ts || ''));

/* ---------- historie cviku ---------- */
const doneSets = e => e.sets.filter(s => num(s.r) != null && num(s.r) > 0);
function lastPerf(ex, min, max, excludeId) {
  // nejdřív stejný cvik ve stejném rozsahu opakování, jinak jakýkoli
  const ws = [...S.workouts].filter(w => w.id !== excludeId).sort(byDateDesc);
  let any = null;
  for (const w of ws) for (const e of w.entries) {
    if (e.ex !== ex || !doneSets(e).length) continue;
    if (e.min === min && e.max === max) return { w, e, sameRange: true };
    if (!any) any = { w, e, sameRange: false };
  }
  return any;
}
const setsStr = e => doneSets(e).map(s => `${fmt(num(s.w) || 0)}×${s.r}`).join(' · ');
function compactStr(e) {
  const ds = doneSets(e); if (!ds.length) return '';
  const ws = [...new Set(ds.map(s => num(s.w) || 0))];
  if (ws.length === 1) return `${fmt(ws[0])} kg × ${ds.map(s => s.r).join(' · ')}`;
  return setsStr(e);
}
const totalReps = e => doneSets(e).reduce((a, s) => a + num(s.r), 0);
const volume = e => doneSets(e).reduce((a, s) => a + (num(s.w) || 0) * num(s.r), 0);

/* ---------- navigace ---------- */
let TAB = 'trenink';
document.getElementById('tabs').addEventListener('click', ev => {
  const b = ev.target.closest('button[data-tab]'); if (!b) return;
  TAB = b.dataset.tab;
  document.querySelectorAll('#tabs button').forEach(x => x.classList.toggle('active', x === b));
  render(); window.scrollTo(0, 0);
});
function render() {
  hideTip();
  ({ trenink: renderTrenink, progres: renderProgres, telo: renderTelo, nastaveni: renderNastaveni })[TAB]();
}

/* ---------- spodní panel ---------- */
function openSheet(html, onClick) {
  $('#sheet-body').innerHTML = html; $('#sheet').classList.remove('hidden');
  $('#sheet').onclick = ev => {
    if (ev.target.closest('[data-close]')) return closeSheet();
    if (onClick) onClick(ev);
  };
}
function closeSheet() { $('#sheet').classList.add('hidden'); $('#sheet-body').innerHTML = ''; }

/* =========================================================
   TRÉNINK
   ========================================================= */
function renderTrenink() {
  const v = $('#view');
  if (S.current) return renderWorkout();
  if (!PLAN.days.length) { v.innerHTML = `<div class="card">Plán se nepodařilo načíst. Zkontroluj soubor <b>plan.txt</b>.</div>`; return; }
  const next = nextDayName();
  const recent = [...S.workouts].sort(byDateDesc).slice(0, 8);
  v.innerHTML = `
    <div class="card">
      <div class="muted small">Další na řadě</div>
      <h2 style="margin:4px 0 12px">${esc(next)}</h2>
      <button class="btn btn-primary btn-big" data-start="${esc(next)}">▶ Začít trénink</button>
      <div class="muted small" style="margin:14px 0 8px">Nebo vyber jiný den:</div>
      <div class="chips">${PLAN.days.map(d => `<button class="chip ${d.name === next ? 'on' : ''}" data-start="${esc(d.name)}">${esc(d.name)}</button>`).join('')}</div>
    </div>
    <div class="card">
      <h3>Poslední tréninky</h3>
      ${recent.length ? `<div class="list">${recent.map(w => `
        <button class="item opt" data-detail="${w.id}">
          <span><b>${esc(w.day)}</b><br><span class="muted small">${czDateY(w.date)} · ${w.entries.reduce((a, e) => a + doneSets(e).length, 0)} sérií${w.rating ? ` · náročnost ${w.rating}/10` : ''}</span></span>
          <span class="muted">›</span>
        </button>`).join('')}</div>` : `<div class="muted">Zatím žádný trénink. První začni tlačítkem nahoře 💪</div>`}
    </div>`;
  v.onclick = ev => {
    const s = ev.target.closest('[data-start]'); if (s) return startWorkout(s.dataset.start);
    const d = ev.target.closest('[data-detail]'); if (d) return showDetail(d.dataset.detail);
  };
}

function makeEntry(slot, ex, extra = false) {
  const e = { key: slot.key, part: slot.part, type: slot.type, ex, min: slot.min, max: slot.max, sets: [], note: '', extra };
  for (let i = 0; i < slot.sets; i++) e.sets.push({ w: '', r: '' });
  prefill(e);
  return e;
}
function prefill(e) {
  const lp = lastPerf(e.ex, e.min, e.max);
  const ds = lp ? doneSets(lp.e) : [];
  e.sets.forEach((s, i) => {
    if (s.r === '' || s.r == null) {
      const src = ds[i] || ds[ds.length - 1];
      s.w = src && lp.sameRange && num(src.w) != null ? fmt(num(src.w)) : '';
    }
  });
}
function startWorkout(dayName) {
  const day = dayByName(dayName); if (!day) return;
  S.current = { id: uid(), day: day.name, date: todayStr(), entries: day.slots.map(sl => makeEntry(sl, favFor(sl))), note: '', rating: null };
  save(); render(); window.scrollTo(0, 0);
}

function renderWorkout() {
  const w = S.current, v = $('#view');
  const firstIdx = w.entries.findIndex(e => !e.extra);
  let lastPart = null;
  v.innerHTML = `
    <div class="wo-head">
      <h2>${esc(w.day)}</h2>
      <button class="btn-sm" data-act="cancel">Zrušit</button>
    </div>
    ${w.entries.map((e, i) => {
      const showPart = e.part !== lastPart; lastPart = e.part;
      return `<div class="card" data-i="${i}">
        ${showPart ? `<div class="part">${esc(e.part)}</div>` : ''}
        <div class="ex-top">
          <div>
            <div class="slot-type">${esc(e.type)} · ${e.sets.length}× ${e.min === e.max ? e.min : `${e.min}–${e.max}`} opak.</div>
            <div class="ex-name">${esc(e.ex)}</div>
          </div>
          <button class="btn-sm" data-act="swap">🔄 Vyměnit</button>
        </div>
        <div data-last></div>
        ${i === firstIdx ? `<div class="warm" data-warm></div>` : ''}
        <div class="sets">${e.sets.map((s, j) => setRow(e, s, j)).join('')}</div>
        <div class="row" style="margin-top:8px">
          <button class="btn-sm btn-ghost" data-act="addset">＋ série</button>
          ${e.sets.length > 1 ? `<button class="btn-sm btn-ghost" data-act="delset">− série</button>` : ''}
          ${e.extra ? `<button class="btn-sm btn-ghost btn-danger" data-act="delex">Odebrat cvik</button>` : ''}
        </div>
        <div class="ex-note"><input data-note placeholder="Poznámka (např. myo-reps, bolelo rameno…)" value="${esc(e.note)}"></div>
        <div data-prevnote></div>
        <div data-hint></div>
      </div>`;
    }).join('')}
    <button class="btn btn-big" data-act="extra" style="margin-bottom:12px">＋ Přidat cvik (břicho, předloktí…)</button>
    <button class="btn btn-primary btn-big" data-act="finish">✔ Dokončit trénink</button>`;
  w.entries.forEach((_, i) => updateEntryInfo(i));

  v.onclick = ev => {
    const b = ev.target.closest('[data-act]'); if (!b) return;
    const card = b.closest('[data-i]'); const i = card ? +card.dataset.i : -1;
    const a = b.dataset.act;
    if (a === 'cancel') return confirmCancel();
    if (a === 'finish') return finishSheet();
    if (a === 'extra') return extraSheet();
    if (a === 'swap') return swapSheet(i);
    const e = w.entries[i];
    if (a === 'addset') { const l = e.sets[e.sets.length - 1]; e.sets.push({ w: l ? l.w : '', r: '' }); }
    if (a === 'delset') e.sets.pop();
    if (a === 'delex') w.entries.splice(i, 1);
    save(); renderWorkout();
  };
  v.oninput = ev => {
    const card = ev.target.closest('[data-i]'); if (!card) return;
    const i = +card.dataset.i, e = w.entries[i];
    if (ev.target.matches('[data-note]')) { e.note = ev.target.value; save(); return; }
    const row = ev.target.closest('.set'); if (!row) return;
    const j = +row.dataset.j, f = ev.target.dataset.f;
    e.sets[j][f] = ev.target.value.trim();
    // když změníš váhu v 1. sérii, předvyplň ji i do dalších prázdných sérií
    if (f === 'w' && j === 0) e.sets.forEach((s, k) => {
      if (k > 0 && (s.r === '' || s.r == null)) { s.w = e.sets[0].w; const inp = card.querySelector(`.set[data-j="${k}"] [data-f="w"]`); if (inp) inp.value = s.w; }
    });
    row.classList.toggle('done', num(e.sets[j].r) > 0);
    save(); updateEntryInfo(i);
  };
}
function setRow(e, s, j) {
  const lp = lastPerf(e.ex, e.min, e.max);
  const prev = lp && lp.sameRange ? doneSets(lp.e)[j] : null;
  return `<div class="set ${num(s.r) > 0 ? 'done' : ''}" data-j="${j}">
    <span class="n">${j + 1}.</span>
    <span class="unit" data-u="kg"><input data-f="w" inputmode="decimal" value="${esc(s.w)}" placeholder="váha" aria-label="Váha série ${j + 1}"></span>
    <span class="x">×</span>
    <span class="unit" data-u="opak"><input data-f="r" inputmode="numeric" value="${esc(s.r)}" placeholder="${prev ? prev.r : `${e.min === e.max ? e.min : e.min + '–' + e.max}`}" aria-label="Opakování série ${j + 1}"></span>
    <span class="ok">✓</span>
  </div>`;
}

function updateEntryInfo(i) {
  const w = S.current, e = w.entries[i];
  const card = document.querySelector(`[data-i="${i}"]`); if (!card) return;
  const lp = lastPerf(e.ex, e.min, e.max);
  const lastEl = $('[data-last]', card), hintEl = $('[data-hint]', card), noteEl = $('[data-prevnote]', card), warmEl = $('[data-warm]', card);

  lastEl.innerHTML = lp
    ? `<div class="last">Minule (${czDate(lp.w.date)}${lp.sameRange ? '' : `, ${lp.e.min}–${lp.e.max} opak.`}): <b style="color:var(--text)">${esc(compactStr(lp.e))}</b></div>`
    : `<div class="last">Tenhle cvik děláš poprvé – zapiš si výchozí váhu.</div>`;
  noteEl.innerHTML = lp && lp.e.note ? `<div class="prev-note">📝 Minule: ${esc(lp.e.note)}</div>` : '';

  if (warmEl) {
    const ww = num(e.sets[0] && e.sets[0].w);
    warmEl.innerHTML = ww && ww > 20
      ? `🔥 <b>Rozcvička:</b> prázdná osa × 5–10 → <b>${fmt(roundTo(ww * .5))} kg</b> × 3–4 → <b>${fmt(roundTo(ww * .75))} kg</b> × 2–3 → pracovní série`
      : `🔥 <b>Rozcvička:</b> protáhni klouby, 5–10 min na pásu. Pak zadej pracovní váhu a appka spočítá rozcvičkové série (50 % a 75 %).`;
  }

  let h = '', cls = '';
  const cur = doneSets(e);
  if (lp && lp.sameRange) {
    const lds = doneSets(lp.e);
    const lw = Math.max(...lds.map(s => num(s.w) || 0));
    const allTop = lds.length >= e.sets.length && lds.every(s => num(s.r) >= e.max);
    if (!cur.length) {
      if (allTop) { h = `💪 Minule jsi dal ve všech sériích ${e.max} opakování – <b>přidej váhu!</b>`; cls = 'add'; }
      else { h = `🎯 Cíl: překonej minulý součet <b>${totalReps(lp.e)} opakování</b> aspoň o 1.`; }
    } else {
      const cw = Math.max(...cur.map(s => num(s.w) || 0));
      if (cw > lw) { h = `⬆️ Vyšší váha než minule (${fmt(lw)} → ${fmt(cw)} kg). Paráda!`; cls = 'up'; }
      else if (cw < lw) { h = `⬇️ Nižší váha než minule (${fmt(lw)} kg).`; cls = 'down'; }
      else {
        const diff = totalReps(e) - totalReps(lp.e);
        const doneAll = cur.length >= lds.length;
        if (diff > 0) { h = `✅ Progres: ${totalReps(e)} vs ${totalReps(lp.e)} opakování (+${diff})`; cls = 'up'; }
        else if (doneAll && diff === 0) { h = `➖ Stejně jako minule (${totalReps(e)} opakování)`; }
        else if (doneAll) { h = `🔻 ${totalReps(e)} vs ${totalReps(lp.e)} opakování (${diff})`; cls = 'down'; }
        else { h = `Zatím ${totalReps(e)} opak. · minule celkem ${totalReps(lp.e)}`; }
      }
    }
    if (cur.length && cur.length >= e.sets.length && cur.every(s => num(s.r) >= e.max)) {
      h = `🏆 Všechny série na ${e.max} opakování – <b>příště přidej váhu!</b>`; cls = 'add';
    }
  } else if (cur.length && cur.length >= e.sets.length && cur.every(s => num(s.r) >= e.max)) {
    h = `🏆 Všechny série na ${e.max} – <b>příště přidej váhu!</b>`; cls = 'add';
  }
  hintEl.innerHTML = h ? `<div class="hint ${cls}">${h}</div>` : '';
}

function swapSheet(i) {
  const e = S.current.entries[i];
  const slot = slotByKey(e.key) || { options: [e.ex], key: e.key };
  const opts = [...new Set([...slot.options, e.ex])];
  const fav = slot.options ? favFor(slot) : null;
  openSheet(`
    <h3>Vyměnit cvik</h3>
    <div class="muted small" style="margin-bottom:10px">${esc(e.type)} · ${e.min === e.max ? e.min : e.min + '–' + e.max} opak. · ⭐ = výchozí cvik</div>
    <div class="list">${opts.map(o => {
      const lp = lastPerf(o, e.min, e.max);
      return `<div class="row" style="flex-wrap:nowrap">
        <button class="btn opt grow ${o === e.ex ? 'cur' : ''}" data-pick="${esc(o)}">
          <span><b style="text-transform:capitalize">${esc(o)}</b><br><span class="muted small">${lp ? `${czDate(lp.w.date)}: ${esc(compactStr(lp.e))}` : 'zatím nezapsáno'}</span></span>
          ${o === e.ex ? '<span>✓</span>' : ''}
        </button>
        ${slot.options.includes(o) ? `<button class="star" data-fav="${esc(o)}" aria-label="Nastavit jako výchozí">${o === fav ? '⭐' : '☆'}</button>` : ''}
      </div>`;
    }).join('')}</div>
    <div class="field" style="margin-top:12px"><label>Jiný cvik (vlastní název)</label>
      <div class="row" style="flex-wrap:nowrap"><input id="custom-ex" placeholder="např. smith machine bench"><button class="btn" data-custom>OK</button></div></div>
    <button class="btn btn-big btn-ghost" data-close>Zavřít</button>`, ev => {
    const p = ev.target.closest('[data-pick]');
    const f = ev.target.closest('[data-fav]');
    if (f) { S.favs[slot.key] = f.dataset.fav; save(); toast('⭐ Výchozí cvik uložen'); return swapSheet(i); }
    let name = p ? p.dataset.pick : null;
    if (ev.target.closest('[data-custom]')) name = $('#custom-ex').value.trim().toLowerCase();
    if (!name) return;
    e.ex = name; e.sets.forEach(s => { if (!(num(s.r) > 0)) s.w = ''; }); prefill(e);
    save(); closeSheet(); renderWorkout();
  });
}

function extraSheet() {
  const slots = PLAN.extra ? PLAN.extra.slots : [];
  openSheet(`
    <h3>Přidat cvik na konec</h3>
    <div class="list">${slots.flatMap(sl => sl.options.map(o => `
      <button class="btn opt" data-add="${esc(sl.key)}" data-ex="${esc(o)}">
        <span><b style="text-transform:capitalize">${esc(o)}</b><br><span class="muted small">${esc(sl.part)} · ${sl.sets}× ${sl.min}–${sl.max}</span></span><span>＋</span>
      </button>`)).join('')}</div>
    <div class="field" style="margin-top:12px"><label>Jiný cvik (vlastní název, 3 série × 8–12)</label>
      <div class="row" style="flex-wrap:nowrap"><input id="custom-extra" placeholder="název cviku"><button class="btn" data-customadd>Přidat</button></div></div>
    <button class="btn btn-big btn-ghost" data-close>Zavřít</button>`, ev => {
    const a = ev.target.closest('[data-add]');
    if (a) { S.current.entries.push(makeEntry(slotByKey(a.dataset.add), a.dataset.ex, true)); }
    else if (ev.target.closest('[data-customadd]')) {
      const n = $('#custom-extra').value.trim().toLowerCase(); if (!n) return;
      S.current.entries.push(makeEntry({ key: 'custom|' + n, part: 'EXTRA', type: 'vlastní cvik', sets: 3, min: 8, max: 12 }, n, true));
    } else return;
    save(); closeSheet(); renderWorkout(); setTimeout(() => window.scrollTo(0, document.body.scrollHeight), 50);
  });
}

function finishSheet() {
  const w = S.current;
  const nSets = w.entries.reduce((a, e) => a + doneSets(e).length, 0);
  openSheet(`
    <h3>Dokončit trénink</h3>
    <div class="muted" style="margin-bottom:12px">${esc(w.day)} · ${nSets} zapsaných sérií</div>
    <div class="field"><label>Datum</label><input type="date" id="f-date" value="${w.date}"></div>
    <div class="field"><label>Jak těžký byl trénink? (1 = pohoda, 10 = na umření)</label>
      <div class="chips" id="f-rate">${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(n => `<button class="chip ${w.rating === n ? 'on' : ''}" data-rate="${n}">${n}</button>`).join('')}</div></div>
    <div class="field"><label>Poznámka k tréninku</label><textarea id="f-note" rows="3" placeholder="Jak ses cítil, spánek, jídlo…">${esc(w.note)}</textarea></div>
    <button class="btn btn-primary btn-big" data-save>💾 Uložit trénink</button>
    <button class="btn btn-big btn-ghost" data-close style="margin-top:8px">Zpět k tréninku</button>`, ev => {
    const r = ev.target.closest('[data-rate]');
    if (r) { w.rating = +r.dataset.rate; document.querySelectorAll('#f-rate .chip').forEach(c => c.classList.toggle('on', c === r)); return; }
    if (ev.target.closest('[data-save]')) {
      if (!nSets) { toast('Nejdřív zapiš aspoň jednu sérii'); return; }
      w.date = $('#f-date').value || todayStr(); w.note = $('#f-note').value.trim(); w.ts = new Date().toISOString();
      w.entries.forEach(e => { e.sets = e.sets.filter(s => num(s.r) > 0); });
      w.entries = w.entries.filter(e => e.sets.length);
      S.workouts.push(w); S.current = null; save(); closeSheet(); render(); window.scrollTo(0, 0);
      toast('✅ Trénink uložen. Dobrá práce!');
    }
  });
}
function confirmCancel() {
  openSheet(`<h3>Zrušit trénink?</h3><p class="muted">Zapsané série z tohoto tréninku se smažou.</p>
    <button class="btn btn-big btn-danger" data-yes>Ano, zrušit</button>
    <button class="btn btn-big btn-ghost" data-close style="margin-top:8px">Ne, pokračovat</button>`, ev => {
    if (ev.target.closest('[data-yes]')) { S.current = null; save(); closeSheet(); render(); }
  });
}
function showDetail(id) {
  const w = S.workouts.find(x => x.id === id); if (!w) return;
  openSheet(`
    <h3>${esc(w.day)} · ${czDateY(w.date)}</h3>
    ${w.rating ? `<div class="muted small">Náročnost ${w.rating}/10</div>` : ''}
    ${w.note ? `<p>📝 ${esc(w.note)}</p>` : ''}
    <table><tr><th>Cvik</th><th>Série</th></tr>
    ${w.entries.map(e => `<tr><td style="text-transform:capitalize">${esc(e.ex)}${e.note ? `<br><span class="muted small">📝 ${esc(e.note)}</span>` : ''}</td><td>${esc(compactStr(e))}</td></tr>`).join('')}</table>
    <div class="row" style="margin-top:14px">
      <button class="btn grow" data-edit>✏️ Upravit</button>
      <button class="btn btn-danger" data-del>🗑 Smazat</button>
    </div>
    <button class="btn btn-big btn-ghost" data-close style="margin-top:8px">Zavřít</button>`, ev => {
    if (ev.target.closest('[data-del]')) {
      if (ev.target.closest('[data-del]').dataset.sure) { S.workouts = S.workouts.filter(x => x.id !== id); save(); closeSheet(); render(); toast('Trénink smazán'); }
      else { const b = ev.target.closest('[data-del]'); b.dataset.sure = 1; b.textContent = 'Opravdu smazat?'; }
    }
    if (ev.target.closest('[data-edit]')) {
      if (S.current) { toast('Nejdřív dokonči rozdělaný trénink'); return; }
      S.workouts = S.workouts.filter(x => x.id !== id); S.current = w; save(); closeSheet(); TAB = 'trenink'; render();
    }
  });
}

/* =========================================================
   GRAFY (SVG, bez knihoven – fungují i offline)
   ========================================================= */
function niceMax(v) { if (v <= 0) return 1; const p = Math.pow(10, Math.floor(Math.log10(v))); const n = v / p; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p; }
function lineChart(pts, { unit = 'kg', color = 'var(--accent)', minZero = false } = {}) {
  // pts: [{label, y, tip}]
  const W = 340, H = 180, L = 36, R = 14, T = 12, B = 24;
  if (!pts.length) return '<div class="muted">Zatím žádná data.</div>';
  const ys = pts.map(p => p.y);
  let lo = minZero ? 0 : Math.min(...ys), hi = Math.max(...ys);
  if (lo === hi) { lo = Math.max(0, lo - 2.5); hi = hi + 2.5; }
  const raw = (hi - lo) / 4, mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map(k => k * mag).find(k => k >= raw);
  lo = Math.max(0, Math.floor(lo / step) * step); hi = Math.ceil(hi / step) * step;
  if (hi === lo) hi = lo + step;
  const x = i => pts.length === 1 ? (L + (W - L - R) / 2) : L + 8 + i * (W - L - R - 16) / (pts.length - 1);
  const y = v => T + (H - T - B) * (1 - (v - lo) / (hi - lo));
  const grid = [];
  for (let v = lo; v <= hi + 1e-9; v += step) grid.push(`<line class="grid" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${fmt(Math.round(v * 10) / 10)}</text>`);
  const path = pts.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.y).toFixed(1)}`).join('');
  const every = Math.ceil(pts.length / 5);
  const xl = pts.map((p, i) => (i % every === 0) ? `<text x="${x(i)}" y="${H - 6}" text-anchor="${pts.length > 1 && i === pts.length - 1 ? 'end' : 'middle'}">${esc(p.label)}</text>` : '').join('');
  const dots = pts.map((p, i) => `<circle cx="${x(i)}" cy="${y(p.y)}" r="4.5" fill="${color}" stroke="var(--surface)" stroke-width="2"/>`).join('');
  const hits = pts.map((p, i) => `<circle cx="${x(i)}" cy="${y(p.y)}" r="16" fill="transparent" data-tip="${esc(p.tip)}"/>`).join('');
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Graf (${unit})">${grid.join('')}
    <path d="${path}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round"/>${dots}${xl}${hits}</svg>`;
}
function barChart(bars, { color = 'var(--accent)' } = {}) {
  const W = 340, H = 170, L = 40, R = 6, T = 10, B = 24;
  const hi = niceMax(Math.max(1, ...bars.map(b => b.y)));
  const bw = (W - L - R) / bars.length;
  const y = v => T + (H - T - B) * (1 - v / hi);
  let g = '';
  for (let k = 0; k <= 4; k++) { const v = hi * k / 4; g += `<line class="grid" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${v >= 1000 ? fmt(v / 1000) + 'k' : fmt(v)}</text>`; }
  const every = Math.ceil(bars.length / 4);
  const rects = bars.map((b, i) => {
    const h = Math.max(0, y(0) - y(b.y)), x0 = L + i * bw + 2, w = Math.max(2, bw - 4), r = Math.min(4, w / 2, h);
    const top = y(b.y);
    const shape = h > 0 ? `<path d="M${x0},${y(0)}V${top + r}Q${x0},${top} ${x0 + r},${top}H${x0 + w - r}Q${x0 + w},${top} ${x0 + w},${top + r}V${y(0)}Z" fill="${color}"/>` : '';
    return `${shape}${((bars.length - 1 - i) % every === 0) ? `<text x="${x0 + w / 2}" y="${H - 6}" text-anchor="middle">${esc(b.label)}</text>` : ''}
      <rect x="${L + i * bw}" y="${T}" width="${bw}" height="${H - T - B}" fill="transparent" data-tip="${esc(b.tip)}"/>`;
  }).join('');
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img">${g}${rects}</svg>`;
}
// tooltip – funguje na myš i na prst
function showTip(t, x, y) { const el = $('#tip'); el.innerHTML = t; el.classList.remove('hidden'); const r = el.getBoundingClientRect(); el.style.left = Math.min(window.innerWidth - r.width - 8, Math.max(8, x - r.width / 2)) + 'px'; el.style.top = Math.max(8, y - r.height - 14) + 'px'; }
function hideTip() { $('#tip').classList.add('hidden'); }
document.addEventListener('pointerover', ev => { const t = ev.target.closest && ev.target.closest('[data-tip]'); if (t) showTip(t.dataset.tip, ev.clientX, ev.clientY); });
document.addEventListener('pointerdown', ev => { const t = ev.target.closest && ev.target.closest('[data-tip]'); if (t) showTip(t.dataset.tip, ev.clientX, ev.clientY); else hideTip(); });
document.addEventListener('pointerout', ev => { if (ev.pointerType === 'mouse' && ev.target.closest && ev.target.closest('[data-tip]')) hideTip(); });
window.addEventListener('scroll', hideTip, { passive: true });

/* =========================================================
   PROGRES
   ========================================================= */
let PROG_EX = null, PROG_RANGE = 'all';
function renderProgres() {
  const v = $('#view');
  const ws = S.workouts;
  const now = new Date(), wk0 = weekStart(now);
  const thisWeek = ws.filter(w => parseDate(w.date) >= wk0).length;
  const last30 = ws.filter(w => (now - parseDate(w.date)) / 864e5 <= 30).length;

  // seznam cviků podle posledního použití
  const exLast = {};
  [...ws].sort(byDateDesc).forEach(w => w.entries.forEach(e => { if (!exLast[e.ex]) exLast[e.ex] = w.date; }));
  const exList = Object.keys(exLast);
  if (!exList.includes(PROG_EX)) { PROG_EX = exList[0] || null; PROG_RANGE = 'all'; }

  v.innerHTML = `
    <div class="tiles">
      <div class="tile"><div class="v">${thisWeek}</div><div class="l">tréninků tento týden</div></div>
      <div class="tile"><div class="v">${last30}</div><div class="l">za 30 dní</div></div>
      <div class="tile"><div class="v">${ws.length}</div><div class="l">celkem</div></div>
    </div>
    <div class="card"><h3>📅 Kalendář (12 týdnů)</h3>${calendar()}</div>
    <div class="card">
      <h3>📈 Progres cviku</h3>
      ${exList.length ? `
        <select id="p-ex">${exList.map(e => `<option ${e === PROG_EX ? 'selected' : ''} value="${esc(e)}">${esc(e)}</option>`).join('')}</select>
        <div id="p-body" style="margin-top:12px"></div>` : `<div class="muted">Až zapíšeš první trénink, uvidíš tu graf váhy a osobní rekordy.</div>`}
    </div>
    <div class="card"><h3>🏋️ Objem za týden</h3><div class="muted small" style="margin-bottom:8px">Součet váha × opakování ze všech sérií</div>${weeklyVolume()}</div>`;
  if (exList.length) {
    renderExProgress();
    $('#p-ex').onchange = ev => { PROG_EX = ev.target.value; PROG_RANGE = 'all'; renderExProgress(); };
  }
}
function calendar() {
  const now = new Date(), start = weekStart(now); start.setDate(start.getDate() - 7 * 11);
  const wDays = new Set(S.workouts.map(w => w.date)), cDays = new Set(S.cardio.map(c => c.date));
  const cells = [], t = todayStr();
  for (let i = 0; i < 84; i++) {
    const d = new Date(start); d.setDate(start.getDate() + i); const s = todayStr(d);
    const future = d > now;
    cells.push(`<div class="${wDays.has(s) ? 'w' : ''} ${cDays.has(s) ? 'c' : ''} ${s === t ? 'today' : ''}" style="${future ? 'opacity:.25' : ''}" data-tip="${czDateY(s)}${wDays.has(s) ? ' · trénink' : ''}${cDays.has(s) ? ' · kardio' : ''}"></div>`);
  }
  return `<div class="cal">${cells.join('')}</div>
    <div class="legend"><span><i style="background:var(--accent)"></i>posilovna</span><span><i style="background:rgba(231,102,36,.55)"></i>kardio</span><span>řádky = Po–Ne</span></div>`;
}
function weeklyVolume() {
  const start = weekStart(new Date()); start.setDate(start.getDate() - 7 * 11);
  const bars = [];
  for (let k = 0; k < 12; k++) {
    const a = new Date(start); a.setDate(start.getDate() + 7 * k); const b = new Date(a); b.setDate(a.getDate() + 7);
    const wsIn = S.workouts.filter(w => { const d = parseDate(w.date); return d >= a && d < b; });
    const vol = wsIn.reduce((s, w) => s + w.entries.reduce((x, e) => x + volume(e), 0), 0);
    bars.push({ label: `${a.getDate()}.${a.getMonth() + 1}.`, y: vol, tip: `Týden od ${a.getDate()}. ${a.getMonth() + 1}.: ${Math.round(vol).toLocaleString('cs-CZ')} kg · ${wsIn.length} tréninků` });
  }
  return barChart(bars);
}
function renderExProgress() {
  const box = $('#p-body'); if (!box) return;
  const rows = [];
  [...S.workouts].sort((a, b) => -byDateDesc(a, b)).forEach(w => w.entries.forEach(e => { if (e.ex === PROG_EX && doneSets(e).length) rows.push({ w, e }); }));
  const ranges = [...new Set(rows.map(r => `${r.e.min}-${r.e.max}`))];
  if (!ranges.includes(PROG_RANGE)) PROG_RANGE = 'all';
  const shown = rows.filter(r => PROG_RANGE === 'all' || `${r.e.min}-${r.e.max}` === PROG_RANGE);
  const pts = shown.map(({ w, e }) => {
    const top = Math.max(...doneSets(e).map(s => num(s.w) || 0));
    return { label: czDate(w.date), y: top, tip: `${czDateY(w.date)} · ${compactStr(e)} (${e.min}–${e.max})` };
  });
  let best = null, bestW = null;
  rows.forEach(({ w, e }) => doneSets(e).forEach(s => {
    const ww = num(s.w) || 0, r = num(s.r), est = e1rm(ww, r);
    if (!best || est > best.est) best = { est, ww, r, d: w.date };
    if (!bestW || ww > bestW.ww || (ww === bestW.ww && r > bestW.r)) bestW = { ww, r, d: w.date };
  }));
  box.innerHTML = `
    ${ranges.length > 1 ? `<div class="chips" style="margin-bottom:10px">${['all', ...ranges].map(r => `<button class="chip btn-sm ${r === PROG_RANGE ? 'on' : ''}" data-range="${r}">${r === 'all' ? 'Vše' : r.replace('-', '–') + ' opak.'}</button>`).join('')}</div>` : ''}
    <div class="tiles" style="grid-template-columns:1fr 1fr">
      <div class="tile"><div class="l">🏆 Nejtěžší série</div><div class="v">${fmt(bestW.ww)} kg</div><div class="l">× ${bestW.r} · ${czDateY(bestW.d)}</div></div>
      <div class="tile"><div class="l">💥 Odhad max (1 opak.)</div><div class="v">${fmt(Math.round(best.est * 2) / 2)} kg</div><div class="l">z ${fmt(best.ww)} × ${best.r} · ${czDateY(best.d)}</div></div>
    </div>
    <div class="muted small" style="margin-bottom:4px">Nejvyšší váha v tréninku (kg)</div>
    ${lineChart(pts)}
    <table style="margin-top:10px"><tr><th>Datum</th><th>Série</th><th>Součet</th></tr>
    ${[...shown].reverse().slice(0, 10).map(({ w, e }) => `<tr><td>${czDate(w.date)}</td><td>${esc(compactStr(e))}</td><td>${totalReps(e)}</td></tr>`).join('')}</table>`;
  box.onclick = ev => { const c = ev.target.closest('[data-range]'); if (c) { PROG_RANGE = c.dataset.range; renderExProgress(); } };
}

/* =========================================================
   KARDIO A TĚLO
   ========================================================= */
const TM = 'Pás (do kopce)';
const CARDIO_TYPES = [TM, 'Rychlá chůze', 'Eliptical', 'Kolo', 'Běh', 'Veslo', 'Jiné'];
const BODY_FIELDS = [['weight', 'Váha (kg)'], ['waist', 'Pas (cm)'], ['chest', 'Hrudník (cm)'], ['arm', 'Paže (cm)'], ['thigh', 'Stehno (cm)']];
function cardioLine(c) {
  const parts = [`${c.min} min`];
  if (c.incline != null) parts.push(`sklon ${fmt(c.incline)} %`);
  if (c.speed != null) parts.push(`${fmt(c.speed)} km/h`);
  if (c.km) parts.push(`${fmt(c.km)} km`);
  return parts.join(' · ');
}
function renderTelo() {
  const v = $('#view'), C = cfg();
  const t = todayStr(), wk0 = weekStart(new Date());
  const minOn = d => S.cardio.filter(c => c.date === d).reduce((a, c) => a + c.min, 0);
  const todayMin = minOn(t);
  const pct = Math.min(100, Math.round(todayMin / C.goal * 100));
  const week = [...Array(7)].map((_, i) => { const d = new Date(wk0); d.setDate(wk0.getDate() + i); const s = todayStr(d); return { s, min: minOn(s), future: s > t }; });
  const weekMin = week.reduce((a, d) => a + d.min, 0);
  const cardio = [...S.cardio].sort(byDateDesc).slice(0, 8);
  const body = [...S.body].sort((a, b) => a.date.localeCompare(b.date));
  const lastType = cardio[0] ? cardio[0].type : TM;
  v.innerHTML = `
    <div class="card">
      <h3>🏃 Kardio dnes</h3>
      <div class="row between" style="margin-bottom:6px"><b style="font-size:22px">${todayMin} / ${C.goal} min</b><span class="muted">${pct >= 100 ? '✅ splněno' : `zbývá ${C.goal - todayMin} min`}</span></div>
      <div class="bar"><div style="width:${pct}%"></div></div>
      <div class="week">${week.map((d, i) => `<div class="wd ${d.min >= C.goal ? 'ok' : d.min ? 'part' : ''} ${d.s === t ? 'today' : ''}" style="${d.future ? 'opacity:.35' : ''}" data-tip="${czDateY(d.s)}: ${d.min} min">
        <span>${['Po', 'Út', 'St', 'Čt', 'Pá', 'So', 'Ne'][i]}</span><b>${d.min >= C.goal ? '✅' : d.min ? d.min : '·'}</b></div>`).join('')}</div>
      <div class="muted small" style="margin:6px 0 12px">Tento týden celkem <b style="color:var(--text)">${weekMin} min</b> (${Math.floor(weekMin / 60)} h ${weekMin % 60} min)</div>
      <button class="btn btn-primary btn-big" data-act="quick">➕ Hodina na pásu<br><span style="font-size:14px;font-weight:400">${C.tmMin} min · sklon ${fmt(C.tmIncline)} % · ${fmt(C.tmSpeed)} km/h</span></button>
      <details style="margin-top:12px"><summary style="cursor:pointer;padding:6px 0" class="muted">Zapsat jinak (jiný čas, aktivita, datum…)</summary>
      <div class="grid2" style="margin-top:10px">
        <div class="field"><label>Aktivita</label><select id="c-type">${CARDIO_TYPES.map(x => `<option ${x === lastType ? 'selected' : ''}>${x}</option>`).join('')}</select></div>
        <div class="field"><label>Datum</label><input type="date" id="c-date" value="${t}"></div>
        <div class="field"><label>Minuty</label><input id="c-min" inputmode="numeric" value="${C.tmMin}"></div>
        <div class="field"><label>Km (nepovinné)</label><input id="c-km" inputmode="decimal" placeholder="dopočítá se"></div>
        <div class="field"><label>Sklon (%)</label><input id="c-inc" inputmode="decimal" value="${fmt(C.tmIncline)}"></div>
        <div class="field"><label>Rychlost (km/h)</label><input id="c-spd" inputmode="decimal" value="${fmt(C.tmSpeed)}"></div>
      </div>
      <button class="btn" data-act="cardio" style="width:100%">＋ Zapsat kardio</button></details>
      ${cardio.length ? `<div class="list" style="margin-top:12px">${cardio.map(c => `<div class="item"><span><b>${esc(c.type)}</b> · ${esc(cardioLine(c))}<br><span class="muted small">${czDateY(c.date)}</span></span><button class="btn-sm btn-ghost" data-delc="${c.id}" aria-label="Smazat">✕</button></div>`).join('')}</div>` : ''}
    </div>
    <div class="card">
      <h3>⚖️ Tělo</h3>
      ${body.filter(b => b.weight).length ? `<div class="muted small" style="margin-bottom:4px">Tělesná váha (kg)</div>${lineChart(body.filter(b => b.weight).map(b => ({ label: czDate(b.date), y: b.weight, tip: `${czDateY(b.date)}: ${fmt(b.weight)} kg` })))}` : ''}
      <div class="grid2" style="margin-top:12px">
        ${BODY_FIELDS.map(([k, l]) => `<div class="field"><label>${l}</label><input id="b-${k}" inputmode="decimal"></div>`).join('')}
        <div class="field"><label>Datum</label><input type="date" id="b-date" value="${todayStr()}"></div>
      </div>
      <button class="btn btn-primary" data-act="body" style="width:100%">＋ Zapsat míry</button>
      ${body.length ? `<table style="margin-top:12px"><tr><th>Datum</th>${BODY_FIELDS.map(([, l]) => `<th>${l.split(' ')[0]}</th>`).join('')}<th></th></tr>
        ${[...body].reverse().slice(0, 10).map(b => `<tr><td>${czDate(b.date)}</td>${BODY_FIELDS.map(([k]) => `<td>${b[k] != null ? fmt(b[k]) : '–'}</td>`).join('')}<td><button class="btn-sm btn-ghost" data-delb="${b.id}" aria-label="Smazat">✕</button></td></tr>`).join('')}</table>` : ''}
    </div>`;
  v.onclick = ev => {
    const a = ev.target.closest('[data-act]');
    const addCardio = (type, date, min, incline, speed, km) => {
      if (km == null && speed) km = Math.round(speed * min / 60 * 10) / 10;
      S.cardio.push({ id: uid(), date, ts: new Date().toISOString(), type, min: Math.round(min), incline, speed, km });
      save(); renderTelo(); toast('✅ Kardio zapsáno');
    };
    if (a && a.dataset.act === 'quick') { const C = cfg(); addCardio(TM, todayStr(), C.tmMin, C.tmIncline, C.tmSpeed, null); }
    if (a && a.dataset.act === 'cardio') {
      const min = num($('#c-min').value); if (!min) return toast('Zadej počet minut');
      addCardio($('#c-type').value, $('#c-date').value || todayStr(), min, num($('#c-inc').value), num($('#c-spd').value), num($('#c-km').value));
    }
    if (a && a.dataset.act === 'body') {
      const rec = { id: uid(), date: $('#b-date').value || todayStr() }; let any = false;
      BODY_FIELDS.forEach(([k]) => { const n = num($('#b-' + k).value); if (n != null) { rec[k] = n; any = true; } });
      if (!any) return toast('Vyplň aspoň jednu hodnotu');
      S.body.push(rec); save(); renderTelo(); toast('✅ Míry zapsány');
    }
    const dc = ev.target.closest('[data-delc]'); if (dc) { S.cardio = S.cardio.filter(c => c.id !== dc.dataset.delc); save(); renderTelo(); }
    const db = ev.target.closest('[data-delb]'); if (db) { S.body = S.body.filter(c => c.id !== db.dataset.delb); save(); renderTelo(); }
  };
}

/* =========================================================
   NASTAVENÍ
   ========================================================= */
function renderNastaveni() {
  const v = $('#view');
  const daysAgo = S.lastBackup ? Math.floor((Date.now() - new Date(S.lastBackup)) / 864e5) : null;
  v.innerHTML = `
    <div class="card">
      <h3>💾 Záloha dat</h3>
      <p class="muted small" style="margin-top:0">Data jsou uložená jen v tomhle prohlížeči. Občas si stáhni zálohu – při výměně telefonu nebo smazání historie prohlížeče bys o ně jinak přišel. Zálohu můžeš nahrát i do PC a prohlížet si tam data.</p>
      <div class="muted small" style="margin-bottom:10px">Poslední záloha: <b style="color:var(--text)">${S.lastBackup ? `${czDateY(todayStr(new Date(S.lastBackup)))}${daysAgo > 14 ? ' ⚠️ (už je to dlouho)' : ''}` : 'ještě nikdy'}</b></div>
      <div class="row">
        <button class="btn btn-primary grow" data-act="export">⬇️ Stáhnout zálohu</button>
        <label class="btn grow" style="text-align:center;margin:0;color:var(--text);font-size:16px">⬆️ Nahrát zálohu<input type="file" id="imp" accept=".json,application/json" hidden></label>
      </div>
    </div>
    <div class="card">
      <h3>🏃 Kardio</h3>
      <div class="grid2">
        <div class="field"><label>Denní cíl (min)</label><input data-cfg="goal" inputmode="numeric" value="${cfg().goal}"></div>
        <div class="field"><label>Pás – délka (min)</label><input data-cfg="tmMin" inputmode="numeric" value="${cfg().tmMin}"></div>
        <div class="field"><label>Pás – sklon (%)</label><input data-cfg="tmIncline" inputmode="decimal" value="${fmt(cfg().tmIncline)}"></div>
        <div class="field"><label>Pás – rychlost (km/h)</label><input data-cfg="tmSpeed" inputmode="decimal" value="${fmt(cfg().tmSpeed)}"></div>
      </div>
      <div class="muted small">Tyhle hodnoty se použijí u tlačítka „➕ Hodina na pásu“.</div>
    </div>
    <div class="card">
      <h3>⭐ Výchozí cviky</h3>
      <p class="muted small" style="margin-top:0">Který cvik se má v tréninku nabídnout jako první. V tréninku ho můžeš kdykoli vyměnit tlačítkem 🔄.</p>
      ${PLAN.days.map(d => `<details style="margin-bottom:8px"><summary style="padding:8px 0;font-weight:600;cursor:pointer">${esc(d.name)}</summary>
        ${d.slots.map(sl => `<div class="field"><label>${esc(sl.part)} · ${esc(sl.type)} · ${sl.min === sl.max ? sl.min : sl.min + '–' + sl.max}</label>
          <select data-fav="${esc(sl.key)}">${sl.options.map(o => `<option ${o === favFor(sl) ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select></div>`).join('')}
      </details>`).join('')}
      <p class="muted small">Samotný plán (dny, série, opakování, možnosti cviků) upravíš v souboru <b>plan.txt</b> na GitHubu přes tužku ✏️.</p>
    </div>
    <div class="card">
      <h3>ℹ️ O appce</h3>
      <p class="muted small" style="margin-top:0">Gymos Appkos · verze 1 · ${S.workouts.length} tréninků, ${S.cardio.length} kardio, ${S.body.length} měření</p>
      <button class="btn btn-danger btn-sm" data-act="wipe">Smazat všechna data</button>
    </div>`;
  v.onchange = ev => {
    const f = ev.target.closest('[data-fav]'); if (f) { S.favs[f.dataset.fav] = f.value; save(); toast('⭐ Uloženo'); }
    const c = ev.target.closest('[data-cfg]');
    if (c) { const n = num(c.value); if (n != null && n > 0) { S.cfg = Object.assign({}, S.cfg, { [c.dataset.cfg]: n }); save(); toast('✅ Uloženo'); } else toast('Zadej kladné číslo'); }
    if (ev.target.id === 'imp' && ev.target.files[0]) importBackup(ev.target.files[0]);
  };
  v.onclick = ev => {
    const a = ev.target.closest('[data-act]'); if (!a) return;
    if (a.dataset.act === 'export') exportBackup();
    if (a.dataset.act === 'wipe') openSheet(`<h3>Smazat všechna data?</h3><p class="muted">Smaže všechny tréninky, kardio i míry v tomhle prohlížeči. Nejdřív si stáhni zálohu!</p>
      <button class="btn btn-big btn-danger" data-yes>Ano, smazat vše</button><button class="btn btn-big btn-ghost" data-close style="margin-top:8px">Zpět</button>`,
      e2 => { if (e2.target.closest('[data-yes]')) { S = blank(); save(); closeSheet(); render(); toast('Data smazána'); } });
  };
}
function exportBackup() {
  S.lastBackup = new Date().toISOString(); save();
  const blob = new Blob([JSON.stringify(S, null, 1)], { type: 'application/json' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `gymos-zaloha-${todayStr()}.json`;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  renderNastaveni(); toast('⬇️ Záloha stažena');
}
function importBackup(file) {
  const r = new FileReader();
  r.onload = () => {
    try {
      const d = JSON.parse(r.result);
      if (!d || d.v !== 1 || !Array.isArray(d.workouts)) throw new Error();
      openSheet(`<h3>Nahrát zálohu?</h3><p class="muted">Záloha obsahuje ${d.workouts.length} tréninků, ${(d.cardio || []).length} kardio a ${(d.body || []).length} měření. Současná data v tomhle prohlížeči se <b>nahradí</b>.</p>
        <button class="btn btn-big btn-primary" data-yes>Ano, nahrát</button><button class="btn btn-big btn-ghost" data-close style="margin-top:8px">Zpět</button>`,
        ev => { if (ev.target.closest('[data-yes]')) { S = Object.assign(blank(), d); save(); closeSheet(); render(); toast('✅ Záloha nahrána'); } });
    } catch (e) { toast('⚠️ Tohle není platná záloha Gymos'); }
  };
  r.readAsText(file);
}

/* ---------- start ---------- */
(async function init() {
  await loadPlan();
  render();
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
})();
