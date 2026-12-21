/*
 * Doctor report rendering, plus the passcode encryption used for locked backups.
 *
 * The report is described by a plain data "model" (numbers, dates and a few
 * strings) built in app.js. render() turns a model into HTML, escaping every
 * string. The app prints it (or saves it as a PDF) from a stand-alone page.
 *
 * encode()/decodeData() turn any JSON value into text and back:
 *   r=1z.<data>                        deflate-compressed JSON
 *   r=1ze.<rounds>.<salt>.<iv>.<data>  the same, encrypted with a passcode
 *                                      (PBKDF2-SHA-256 → AES-256-GCM;
 *                                      rounds in base 36)
 * A "j" instead of "z" means the JSON wasn't compressed.
 */
(function () {
  'use strict';

  const CSS = `
.rpt{--r-inf:#6a3fb5;--r-ink:#14202b;--r-muted:#5a6772;--r-rule:#dfe4e8;--r-blue:#1f5fa8;--r-soft:#f3f6f9;--r-worse:#b42318;--r-better:#147a3d;--r-loose:#1f5fa8;--r-formed:#9fb6cf;--r-blood:#c8261d;--r-urg:#c46a00;--r-pain:#b42318;--r-mucus:#8a7a2e;--r-cramp:#7b3fb5;
  background:#fff;color:var(--r-ink);font:14px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;border:1px solid var(--r-rule);border-radius:14px;padding:20px;max-width:820px}
.rpt *{box-sizing:border-box;min-width:0}
.rpt h1{font-size:1.35rem;line-height:1.15;margin:0;letter-spacing:-.01em}
.rpt h2{font-size:.95rem;color:var(--r-blue);margin:0 0 8px}
.rpt section{margin-top:18px;padding-top:14px;border-top:1px solid var(--r-rule)}
.rpt p{margin:0 0 6px}
.rpt-top{display:flex;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:8px 16px}
.rpt-meta{display:grid;grid-template-columns:auto 1fr;gap:2px 10px;font-size:.82rem;color:var(--r-muted)}
.rpt-meta b{color:var(--r-ink);font-weight:600;white-space:nowrap}
.rpt-blank{display:inline-block;min-width:150px;border-bottom:1px solid var(--r-muted)}
.rpt-scroll{overflow-x:auto}
.rpt table{width:100%;border-collapse:collapse;font-size:.82rem}
.rpt th,.rpt td{text-align:left;padding:6px 6px;border-bottom:1px solid var(--r-rule);vertical-align:top}
.rpt th{font-weight:600;color:var(--r-muted);font-size:.75rem}
.rpt td.n,.rpt th.n{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
.rpt .chg{font-weight:600;white-space:nowrap}
.rpt .chg.worse{color:var(--r-worse)}.rpt .chg.better{color:var(--r-better)}.rpt .chg.same{color:var(--r-muted);font-weight:400}
.rpt-legend{display:flex;flex-wrap:wrap;gap:4px 14px;font-size:.78rem;color:var(--r-muted);margin-top:4px}
.rpt-legend i{display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:5px;vertical-align:-1px}
.rpt-cons{display:grid;grid-template-columns:110px 1fr;gap:6px 10px;align-items:center;font-size:.8rem}
.rpt-cons .bar{display:flex;height:14px;border-radius:4px;overflow:hidden;gap:1px;background:#fff}
.rpt-cons .bar span{display:block;height:100%}
.rpt-tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(104px,1fr));gap:8px;margin-top:14px}
.rpt-tile{border:1px solid var(--r-rule);border-radius:10px;padding:8px 10px;background:var(--r-soft)}
.rpt-tile .k{font-size:.72rem;color:var(--r-muted);font-weight:700}
.rpt-tile .v{font-size:1.55rem;font-weight:800;line-height:1.1;margin-top:2px}
.rpt-tile .v small{font-size:.78rem;font-weight:600;color:var(--r-muted)}
.rpt-tile .c{font-size:.72rem;margin-top:3px;color:var(--r-muted)}
.rpt-tile.alert .v{color:var(--r-worse)}
.rpt-tile.inf .v{font-size:1.15rem;color:var(--r-inf)}
.rpt-cal{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:4px}
.rpt-cal .wd{font-size:.7rem;font-weight:700;color:var(--r-muted);text-align:center}
.rpt-cd{border-radius:8px;min-height:62px;padding:4px 5px;position:relative;border:1px solid transparent;background:#f4f6f8;break-inside:avoid}
.rpt-cd.out{background:transparent;border-color:#eef1f4;color:#b9c3cc}
.rpt-cd.ok{background:#e6f4ee}.rpt-cd.watch{background:#fdf1dc}.rpt-cd.bad{background:#fbe3e1}
.rpt-cd.inf{border:2px solid var(--r-inf)}
.rpt-cd .top{display:flex;justify-content:space-between;align-items:baseline;gap:2px;font-size:.68rem;line-height:1.2}
.rpt-cd .d{font-weight:600;color:var(--r-muted);white-space:nowrap}
.rpt-cd .ct{font-weight:700;color:var(--r-ink)}
.rpt-cd .pn{font-weight:800;white-space:nowrap}
.rpt-cd .bx{display:flex;flex-wrap:wrap;gap:2px;margin-top:4px}
.rpt-cd .bx i{display:inline-grid;place-items:center;width:13px;height:14px;border-radius:3px;font-size:9px;font-weight:800;font-style:normal}
.rpt-cd .cn{font-size:1.15rem;font-weight:800;text-align:center;margin-top:2px}
.rpt-cd .ic{display:flex;flex-wrap:wrap;gap:2px;margin-top:4px}
.rpt-cd .ic b{font-size:9px;line-height:12px;padding:0 3px;border-radius:3px;color:#fff}
.rpt-cd .il{font-size:8.5px;font-weight:800;color:var(--r-inf);margin-top:2px}
.rpt-tod{display:grid;grid-template-columns:auto 1fr auto;gap:5px 8px;align-items:center;font-size:.78rem}
.rpt-tod .tr{background:#eef1f4;border-radius:3px;height:11px}
.rpt-tod .tr span{display:block;height:100%;border-radius:3px;background:#4f86c6}
.rpt-foods{margin:0;padding-left:18px;columns:2;column-gap:20px}
.rpt-foods li{margin:2px 0;break-inside:avoid}
.rpt-flags{list-style:none;margin:0;padding:0}
.rpt-flags li{padding:5px 0 5px 22px;position:relative}
.rpt-flags li::before{content:"!";position:absolute;left:0;top:5px;width:15px;height:15px;border-radius:50%;background:var(--r-worse);color:#fff;font-size:10px;font-weight:700;display:grid;place-items:center}
.rpt-flags li.ok::before{content:"✓";background:var(--r-better)}
.rpt-two{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:14px 24px}
.rpt-notes{white-space:pre-wrap;border-left:3px solid var(--r-blue);padding-left:10px}
.rpt-lines div{border-bottom:1px solid var(--r-rule);height:26px}
.rpt-foot{font-size:.75rem;color:var(--r-muted)}
.rpt details summary{cursor:pointer;color:var(--r-blue);font-weight:600;font-size:.85rem}
@media (max-width:520px){.rpt-cd{min-height:54px;padding:3px}.rpt-cd .top{flex-direction:column;align-items:flex-start;gap:0}.rpt-cd .d{white-space:normal}.rpt-cd .pn{font-size:.6rem}.rpt-cd .bx i{width:11px;height:12px;font-size:8px}.rpt-cd .pn{font-size:.6rem}.rpt{padding:14px}.rpt th,.rpt td{padding:5px 3px}.rpt-cons{grid-template-columns:84px 1fr}}
@media print{.rpt{border:0;padding:0;max-width:none;font-size:11.5px}.rpt section{break-inside:avoid;margin-top:10px;padding-top:8px}.rpt .rpt-p2{break-before:page}.rpt section.rpt-daily{break-inside:auto}.rpt-cal{gap:3px}.rpt-cd{min-height:0;padding:3px 4px}.rpt-cd .bx{margin-top:3px}.rpt-cd .ic{margin-top:3px}.rpt-tiles{margin-top:10px;gap:6px}.rpt-tile{padding:5px 8px}.rpt-tile .v{font-size:1.3rem}.rpt-legend{font-size:.7rem;margin-top:3px}.rpt h2{margin-bottom:5px}.rpt-flags li{padding:3px 0 3px 22px}.rpt-lines div{height:20px}.rpt details{display:block}.rpt details>*{display:block}}
`;

  // ---------- Small helpers (no access to app state) ----------

  function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  // Every number from a model goes through num(), every string through str().
  const num = v => (typeof v === 'number' && isFinite(v) ? v : 0);
  const str = (v, max = 2000) => (typeof v === 'string' ? v.slice(0, max) : '');
  const arr = v => (Array.isArray(v) ? v : []);
  const isKey = k => typeof k === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(k);
  // Doctors get whole numbers: rates read "2 a day" (or "<1" when there were
  // some, but fewer than one a day) and 0–10 / 0–5 scales round to the nearest point.
  const rnd = n => Math.round(num(n));
  const rate = n => (num(n) > 0 && rnd(n) === 0 ? '<1' : String(rnd(n)));
  const perDayPhrase = n => (rate(n) === '<1' ? 'less than 1 a day' : `about ${rnd(n)} a day`);
  // Parts of the day for the time-of-day section (same order as the model's c.tod).
  const TOD = [['Morning', '6 am–12 pm'], ['Afternoon', '12–6 pm'], ['Evening', '6 pm–12 am'], ['Night', '12–6 am']];
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  function dateFromKey(k) {
    const [y, m, d] = k.split('-').map(Number);
    return new Date(y, m - 1, d, 12, 0, 0);
  }
  function addDays(k, n) {
    const d = dateFromKey(k);
    d.setDate(d.getDate() + n);
    const p = x => String(x).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }
  const dateFmt = k => (isKey(k) ? dateFromKey(k).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' }) : '');
  const shortFmt = k => (isKey(k) ? dateFromKey(k).toLocaleDateString([], { month: 'short', day: 'numeric' }) : '');

  function niceTicks(max) {
    const step = max <= 4 ? 1 : max <= 10 ? 2 : Math.ceil(max / 5);
    const top = Math.ceil(max / step) * step;
    const out = [];
    for (let t = 0; t <= top; t += step) out.push(t);
    return out;
  }

  // ---------- Rendering ----------

  const TYPE_FILL = ['#d5dbe0', '#b5652b', '#d08a52', '#7fae8c', '#5f9a70', '#a7bfd8', '#4f86c6', '#1f5fa8'];
  const TYPE_INK = ['#4a5560', '#fff', '#fff', '#fff', '#fff', '#14202b', '#fff', '#fff'];
  const typeIndex = t => (Number.isInteger(t) && t >= 0 && t <= 7 ? t : 0);

  // Every day of the period as a calendar (weeks start on Monday). Each day
  // shows its date and count, the worst pain, one block per bowel movement
  // numbered with its Bristol type (just the count on periods over a month),
  // B/U/M/C for blood, urgency, mucus and cramping, and a tint for how the
  // day went (same rule as the app's Today screen). Infusion days are outlined.
  // The model's daily arrays: [BMs, liquid, blood, urgent, night, max pain,
  // mucus, cramps, Bristol types in the order they happened (0 = gas only)].
  function calendar(m) {
    const days = arr(m.daily);
    if (!days.length) return '';
    const infDays = new Set(arr(m.infDays).filter(isKey));
    const first = dateFromKey(m.from);
    const lead = (first.getDay() + 6) % 7;
    const blocks = days.length <= 31;
    const cells = [];
    for (let k = lead; k > 0; k--) cells.push(`<div class="rpt-cd out"><div class="top"><span class="d">${dateFromKey(addDays(m.from, -k)).getDate()}</span></div></div>`);
    days.forEach((d, i) => {
      const v = arr(d);
      const k = addDays(m.from, i);
      const date = dateFromKey(k);
      const n = num(v[0]), loose = num(v[1]), blood = !!v[2], urg = num(v[3]), pain = num(v[5]), muc = num(v[6]), cr = num(v[7]);
      const tint = blood ? 'bad' : n >= 6 || loose || urg || pain >= 7 ? 'watch' : n ? 'ok' : '';
      const label = i === 0 || date.getDate() === 1 ? shortFmt(k) : String(date.getDate());
      const pc = pain >= 7 ? 'var(--r-worse)' : pain >= 4 ? '#b56a00' : 'var(--r-muted)';
      const types = arr(v[8]).map(typeIndex);
      cells.push(`<div class="rpt-cd ${tint}${infDays.has(k) ? ' inf' : ''}">
        <div class="top"><span class="d">${esc(label)}<span class="ct"> · ${n}</span></span>${pain ? `<span class="pn" style="color:${pc}">pain ${pain}</span>` : ''}</div>
        ${blocks ? `<div class="bx">${types.map(t => `<i style="background:${TYPE_FILL[t]};color:${TYPE_INK[t]}">${t || 'G'}</i>`).join('')}</div>` : ''}
        <div class="ic">${blood ? '<b style="background:var(--r-blood)">B</b>' : ''}${urg ? `<b style="background:var(--r-urg)">U${urg > 1 ? urg : ''}</b>` : ''}${muc ? `<b style="background:var(--r-mucus)">M${muc > 1 ? muc : ''}</b>` : ''}${cr ? `<b style="background:var(--r-cramp)">C${cr > 1 ? cr : ''}</b>` : ''}</div>
        ${infDays.has(k) ? '<div class="il">Infusion</div>' : ''}</div>`);
    });
    return `<div class="rpt-cal">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(w => `<div class="wd">${w}</div>`).join('')}${cells.join('')}</div>`;
  }

  function consRow(label, st) {
    const n = num(st.n);
    if (!n) return `<span>${esc(label)}</span><span class="rpt-foot">no data</span>`;
    const parts = [['Hard 1–2', num(st.hard), '#c56a2d'], ['Typical 3–4', num(st.typical), '#7fa889'], ['Soft 5', num(st.soft), '#9fb6cf'], ['Liquid 6–7', num(st.loose), '#1f5fa8'], ['Gas only', num(st.gas), '#d5dbe0']];
    return `<span>${esc(label)}</span><div class="bar" title="${parts.map(p => `${p[0]}: ${Math.round(100 * p[1] / n)}%`).join(', ')}">${parts.filter(p => p[1]).map(p => `<span style="width:${100 * p[1] / n}%;background:${p[2]}"></span>`).join('')}</div>`;
  }

  function render(m, opts = {}) {
    if (!m || typeof m !== 'object' || !isKey(m.from)) return '<p>This report could not be read.</p>';
    const c = m.c && typeof m.c === 'object' ? m.c : {};
    const hasPrev = !!(m.hasPrev && m.p && typeof m.p === 'object');
    const p = hasPrev ? m.p : {};
    const D = num(m.days), PD = num(m.prevDays), range = num(m.range) || D;
    const to = addDays(m.from, D - 1);
    const prevLabel = PD < range ? `previous ${PD} logged days` : `previous ${PD} days`;

    // The scorecard: what the doctor asked for, each against the previous period.
    const change = (a, b, fmt) => !hasPrev ? '' : fmt(a) === fmt(b) ? '<span class="chg same">same as before</span>'
      : `<span class="chg ${num(a) > num(b) ? 'worse' : 'better'}">${num(a) > num(b) ? '↑' : '↓'} from ${esc(fmt(b))}</span>`;
    const count = v => String(num(v));
    const tile = (k, v, unit, sub, cls = '') => `<div class="rpt-tile ${cls}"><div class="k">${k}</div><div class="v">${v}<small>${unit}</small></div><div class="c">${sub}</div></div>`;
    const infM = m.inf && typeof m.inf === 'object' ? m.inf : null;
    const tiles = [
      tile('Bowel movements', esc(rate(c.perDay)), ' a day', change(c.perDay, p.perDay, rate)),
      tile('Urgent', num(c.urgent), ` of ${num(c.n)}`, [change(c.urgent, p.urgent, count), num(c.accidents) ? plural(num(c.accidents), 'accident') : ''].filter(Boolean).join(' · ')),
      tile('Pain, average', rnd(c.avgPain), '/10', num(c.severeDays) ? `7+ on ${plural(num(c.severeDays), 'day')}` : change(c.avgPain, p.avgPain, v => String(rnd(v)))),
      tile('Days with blood', num(c.bloodDays), ` of ${D}`, change(c.bloodDays, p.bloodDays, count), num(c.bloodDays) ? 'alert' : ''),
      tile('Mucus', num(c.mucus), ' times', change(c.mucus, p.mucus, count)),
      infM && isKey(infM.last)
        ? tile('Last infusion', esc(shortFmt(infM.last)), '', `${esc(str(infM.name, 40))}${isKey(infM.due) ? ` · next ${esc(shortFmt(infM.due))}` : ''}`, 'inf')
        : tile('Last infusion', '–', '', 'none logged')
    ];
    const tod = arr(c.tod).map(num);
    const todN = tod.reduce((x, y) => x + y, 0);
    const ptod = arr(p.tod).map(num), ptodN = ptod.reduce((x, y) => x + y, 0);
    const todMax = Math.max(1, ...tod);

    const flags = [];
    if (num(c.bloodTimes)) {
      const kinds = [['bright red blood', num(c.bright)], ['dark / maroon blood', num(c.dark)]].filter(k => k[1]);
      flags.push(`Blood in stool on ${plural(num(c.bloodDays), 'day')} (${kinds.map(k => `${k[0]} ×${k[1]}`).join(', ') || plural(num(c.bloodTimes), 'time')})`);
    }
    if (num(c.black)) flags.push(`Black / tarry stool ×${num(c.black)}`);
    if (num(c.night)) flags.push(`Night-time bowel movements on ${plural(num(c.nightDays), 'night')}`);
    if (num(c.accidents)) flags.push(`Fecal incontinence (accidents) ×${num(c.accidents)}`);
    if (num(c.pus)) flags.push(`Pus ×${num(c.pus)}`);
    if (num(c.loosePerDay) >= 3) flags.push(`Frequent liquid stools: ${perDayPhrase(c.loosePerDay)}`);
    if (num(c.severeDays)) flags.push(`Severe abdominal pain (7+/10) on ${plural(num(c.severeDays), 'day')}`);
    if (num(c.crampSevere)) flags.push(`Severe cramping (7+/10) ×${num(c.crampSevere)}`);

    const inf = m.inf && typeof m.inf === 'object' ? m.inf : null;
    const cyc = inf && inf.cyc && typeof inf.cyc === 'object' ? inf.cyc : null;
    // Foods the patient listed, then any the app noticed that aren't already on it.
    const cap = f => f.charAt(0).toUpperCase() + f.slice(1);
    const mine = arr(m.foods).map(f => cap(str(f, 60).trim())).filter(Boolean).slice(0, 30);
    const have = new Set(mine.map(f => f.toLowerCase()));
    const noticed = arr(m.noticed).map(f => cap(str(f, 60).trim())).filter(f => f && !have.has(f.toLowerCase())).slice(0, 10);
    const foods = mine.length + noticed.length > 0;
    const checks = m.checks && typeof m.checks === 'object' && num(m.checks.n) ? m.checks : null;
    const notes = str(m.notes, 4000).trim();
    const name = str(m.name, 120).trim();

    return `
      <article class="rpt">
        <div class="rpt-top">
          <div><h1>Bowel symptom summary</h1><p class="rpt-foot" style="margin-top:4px">Patient-recorded with Gut Log</p></div>
          <div class="rpt-meta">
            <span>Name</span><b>${name ? esc(name) : '<span class="rpt-blank">&nbsp;</span>'}</b>
            <span>Period</span><b>${esc(dateFmt(m.from))} – ${esc(dateFmt(to))} (${D} days)</b>
            <span>Compared with</span><b>${hasPrev ? prevLabel : 'nothing earlier (logging began recently)'}</b>
            <span>Entries</span><b>${plural(num(c.n), 'bowel movement')}</b>
          </div>
        </div>

        <div class="rpt-tiles">${tiles.join('')}</div>

        <section>
          <h2>Every day of the period</h2>
          ${calendar(m)}
          <div class="rpt-legend">${D <= 31 ? `<span>Blocks: each bowel movement in order, with its Bristol type</span>${[1, 2, 3, 4, 5, 6, 7].map(t => `<span><i style="background:${TYPE_FILL[t]}"></i>${t}</span>`).join('')}<span><i style="background:${TYPE_FILL[0]}"></i>G gas only</span>` : '<span>Number after the date = bowel movements that day</span>'}</div>
          <div class="rpt-legend"><span><i style="background:#e6f4ee"></i>Normal day</span><span><i style="background:#fdf1dc"></i>Loose, urgent, 6+ or pain 7+</span><span><i style="background:#fbe3e1"></i>Blood</span><span><b style="color:var(--r-blood)">B</b> blood</span><span><b style="color:var(--r-urg)">U</b> urgent</span><span><b style="color:var(--r-mucus)">M</b> mucus</span><span><b style="color:var(--r-cramp)">C</b> cramping</span>${arr(m.infDays).length ? '<span><i style="background:#fff;border:2px solid var(--r-inf)"></i>Infusion</span>' : ''}<span>pain = worst that day</span></div>
        </section>

        <section class="rpt-two">
          <div>
            <h2>Stool type (Bristol)</h2>
            <div class="rpt-cons">${consRow('This period', c)}${hasPrev ? consRow('Previous', p) : ''}</div>
            <div class="rpt-legend"><span><i style="background:#c56a2d"></i>Hard 1–2</span><span><i style="background:#7fa889"></i>Typical 3–4</span><span><i style="background:#9fb6cf"></i>Soft 5</span><span><i style="background:#1f5fa8"></i>Liquid 6–7</span>${num(c.gas) || num(p.gas) ? '<span><i style="background:#d5dbe0"></i>Gas only</span>' : ''}</div>
            ${todN ? `<h2 style="margin-top:14px">Time of day</h2>
            <div class="rpt-tod">${TOD.map(([nm, hrs], i) => `<span>${nm} <span class="rpt-foot">${hrs}</span></span><span class="tr"><span style="width:${(100 * tod[i] / todMax).toFixed(0)}%${i === 3 ? ';background:var(--r-inf)' : ''}"></span></span><span><b>${Math.round(100 * tod[i] / todN)}%</b>${hasPrev && ptodN ? ` <span class="rpt-foot">(was ${Math.round(100 * (ptod[i] || 0) / ptodN)}%)</span>` : ''}</span>`).join('')}</div>` : ''}
          </div>
          <div>
            <h2>Red flags this period</h2>
            <ul class="rpt-flags">${flags.length ? flags.map(f => `<li>${esc(f)}</li>`).join('') : '<li class="ok">None of the tracked red flags recorded</li>'}</ul>
            <h2 style="margin-top:14px">Questions &amp; notes</h2>
            ${notes ? `<p class="rpt-notes">${esc(notes)}</p>` : '<div class="rpt-lines"><div></div><div></div><div></div></div>'}
          </div>
        </section>

        <div class="rpt-p2">
        ${inf ? `<section>
          <h2>Infusions</h2>
          <p><b>${esc(str(inf.name, 80))}</b>${str(inf.dose, 80) ? ` · ${esc(str(inf.dose, 80))}` : ''}${isKey(inf.last) ? ` · last on ${esc(dateFmt(inf.last))}` : ''}${isKey(inf.due) ? ` · next due ${esc(dateFmt(inf.due))}${num(inf.daysTo) < 0 ? ` (<b>overdue by ${plural(-num(inf.daysTo), 'day')}</b>)` : ''}` : ''}</p>
          ${arr(inf.inPeriod).filter(isKey).length ? `<p>This period: ${arr(inf.inPeriod).filter(isKey).map(k => esc(shortFmt(k))).join(', ')}.</p>` : ''}
          ${cyc ? `<div class="rpt-scroll"><table style="margin-top:6px">
            <thead><tr><th>Across ${plural(num(cyc.cycles), 'complete cycle')}</th><th class="n">Weeks 1–2 after</th><th class="n">Last 2 weeks before next</th></tr></thead>
            <tbody>
              <tr><td>Bowel movements per day</td><td class="n">${rate((cyc.early || {}).perDay)}</td><td class="n">${rate((cyc.late || {}).perDay)}</td></tr>
              <tr><td>Liquid (Bristol 6–7) per day</td><td class="n">${rate((cyc.early || {}).loosePerDay)}</td><td class="n">${rate((cyc.late || {}).loosePerDay)}</td></tr>
              <tr><td>Average pain (0–10)</td><td class="n">${rnd((cyc.early || {}).pain)}</td><td class="n">${rnd((cyc.late || {}).pain)}</td></tr>
              <tr><td>Days with blood</td><td class="n">${num((cyc.early || {}).bloodDays)}</td><td class="n">${num((cyc.late || {}).bloodDays)}</td></tr>
            </tbody></table></div>
            <p class="rpt-foot" style="margin-top:6px">${cyc.worse ? 'Symptoms were worse in the weeks before the next infusion than just after one. That pattern is sometimes called "wearing off" and is worth mentioning to your doctor.' : 'Symptoms were about the same early and late in the cycle.'}</p>` : ''}
        </section>` : ''}

        ${foods || checks ? `
        <section class="rpt-two">
          ${foods ? `<div>
            <h2>Foods that agitate symptoms in a flare</h2>
            <ul class="rpt-foods">${mine.map(f => `<li>${esc(f)}</li>`).join('')}${noticed.map(f => `<li>${esc(f)} <span class="rpt-foot">(noticed by Gut Log)</span></li>`).join('')}</ul>
          </div>` : ''}
          ${checks ? `<div>
            <h2>Stress &amp; sleep</h2>
            <p>${plural(num(checks.n), 'daily check-in')}: average stress <b>${checks.stress == null ? '–' : rnd(checks.stress)}/5</b>, sleep <b>${checks.sleep == null ? '–' : rnd(checks.sleep)} h</b>, sleep quality <b>${checks.quality == null ? '–' : rnd(checks.quality)}/5</b>.</p>
          </div>` : ''}
        </section>` : ''}


        <section class="rpt-daily">
          <details${opts.openDetails ? ' open' : ''}>
            <summary>Day-by-day detail</summary>
            <div class="rpt-scroll"><table style="margin-top:8px">
              <thead><tr><th>Date</th><th class="n">BMs</th><th>Bristol types</th><th class="n">Liquid 6–7</th><th class="n">Urgent</th><th class="n">Night</th><th class="n">Max pain</th><th>Blood</th></tr></thead>
              <tbody>${arr(m.daily).map((d, i) => ({ d: arr(d), k: addDays(m.from, i) })).reverse().map(({ d, k }) =>
                `<tr><td>${esc(shortFmt(k))}</td><td class="n">${num(d[0])}</td><td>${arr(d[8]).map(typeIndex).map(t => (t ? t : 'G')).join(', ')}</td><td class="n">${num(d[1])}</td><td class="n">${num(d[3])}</td><td class="n">${num(d[4])}</td><td class="n">${num(d[0]) ? num(d[5]) : '–'}</td><td>${d[2] ? 'Yes' : ''}</td></tr>`).join('')}</tbody>
            </table></div>
          </details>
        </section>

        </div>
        <p class="rpt-foot" style="margin-top:16px">Self-reported by the patient; generated ${esc(dateFmt(m.gen))}. Not a diagnosis. Not tracked in this app: other medications, weight, fever, extra-intestinal symptoms.</p>
      </article>`;
  }

  // ---------- Share links ----------

  // OWASP's current recommendation for PBKDF2-SHA-256. Links record their own
  // round count, so this can go up later without breaking older links; the
  // viewer only accepts counts in a sane range so a crafted link can't hang it.
  const PBKDF2_ITERATIONS = 600000;
  const MIN_ROUNDS = 100000, MAX_ROUNDS = 5000000;

  function b64u(bytes) {
    let s = '';
    bytes.forEach(b => { s += String.fromCharCode(b); });
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function unb64u(s) {
    const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
    return Uint8Array.from(bin, c => c.charCodeAt(0));
  }

  async function pipe(bytes, stream) {
    const out = new Blob([bytes]).stream().pipeThrough(stream);
    return new Uint8Array(await new Response(out).arrayBuffer());
  }

  async function keyFor(passcode, salt, rounds) {
    const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(passcode.normalize('NFKC')), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: rounds, hash: 'SHA-256' },
      base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }

  // Model → "r=…" fragment (without the leading #).
  async function encode(model, passcode) {
    let bytes = new TextEncoder().encode(JSON.stringify(model));
    let flag = 'j';
    if (typeof CompressionStream === 'function') {
      bytes = await pipe(bytes, new CompressionStream('deflate-raw'));
      flag = 'z';
    }
    if (!passcode) return `r=1${flag}.${b64u(bytes)}`;
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await keyFor(passcode, salt, PBKDF2_ITERATIONS), bytes));
    return `r=1${flag}e.${PBKDF2_ITERATIONS.toString(36)}.${b64u(salt)}.${b64u(iv)}.${b64u(ct)}`;
  }

  function parse(fragment) {
    const m = /^#?r=1([zj])(e?)\.([A-Za-z0-9_.-]+)$/.exec(String(fragment || '').trim());
    if (!m) return null;
    const parts = m[3].split('.');
    if (m[2] ? parts.length !== 4 : parts.length !== 1) return null;
    return { compressed: m[1] === 'z', encrypted: !!m[2], parts };
  }

  // Fragment → whatever was encoded (a report, or a backup of the whole log).
  // Throws Error('format' | 'passcode' | 'browser').
  async function decodeData(fragment, passcode) {
    const p = parse(fragment);
    if (!p) throw new Error('format');
    let bytes;
    try {
      bytes = unb64u(p.parts[p.parts.length - 1]);
    } catch (e) { throw new Error('format'); }
    if (p.encrypted) {
      if (!crypto.subtle) throw new Error('browser');
      const rounds = /^[0-9a-z]{1,8}$/.test(p.parts[0]) ? parseInt(p.parts[0], 36) : NaN;
      if (!(rounds >= MIN_ROUNDS && rounds <= MAX_ROUNDS)) throw new Error('format');
      let salt, iv;
      try { salt = unb64u(p.parts[1]); iv = unb64u(p.parts[2]); } catch (e) { throw new Error('format'); }
      if (salt.length !== 16 || iv.length !== 12) throw new Error('format');
      try {
        bytes = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, await keyFor(passcode || '', salt, rounds), bytes));
      } catch (e) { throw new Error('passcode'); }
    }
    if (p.compressed) {
      if (typeof DecompressionStream !== 'function') throw new Error('browser');
      try { bytes = await pipe(bytes, new DecompressionStream('deflate-raw')); } catch (e) { throw new Error('format'); }
    }
    try { return JSON.parse(new TextDecoder().decode(bytes)); } catch (e) { throw new Error('format'); }
  }

  // A passcode that's easy to read out: xxxx-xxxx-xxxx (about 59 bits) without
  // look-alike characters. Bytes that would bias the choice are thrown away.
  function suggestPasscode() {
    const abc = 'abcdefghjkmnpqrstuvwxyz23456789';
    const limit = 256 - (256 % abc.length);
    const out = [];
    while (out.length < 12) {
      crypto.getRandomValues(new Uint8Array(16)).forEach(b => { if (b < limit && out.length < 12) out.push(abc[b % abc.length]); });
    }
    const s = out.join('');
    return `${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8)}`;
  }

  window.GutLogReport = { CSS, render, encode, decodeData, suggestPasscode };
})();
