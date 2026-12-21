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
.rpt-glance{background:var(--r-soft);border-radius:10px;padding:12px 14px;margin-top:14px}
.rpt-glance h2{margin-bottom:6px}
.rpt-glance ul{margin:0;padding-left:18px}
.rpt-glance li{margin:3px 0}
.rpt-scroll{overflow-x:auto}
.rpt table{width:100%;border-collapse:collapse;font-size:.82rem}
.rpt th,.rpt td{text-align:left;padding:6px 6px;border-bottom:1px solid var(--r-rule);vertical-align:top}
.rpt th{font-weight:600;color:var(--r-muted);font-size:.75rem}
.rpt td.n,.rpt th.n{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
.rpt .chg{font-weight:600;white-space:nowrap}
.rpt .chg.worse{color:var(--r-worse)}.rpt .chg.better{color:var(--r-better)}.rpt .chg.same{color:var(--r-muted);font-weight:400}
.rpt .fig svg{display:block;width:100%;height:auto}
.rpt .fig text{fill:var(--r-muted);font-size:11px;font-family:inherit}
.rpt .fig text.pv{fill:#fff;font-size:9px;font-weight:700}.rpt .fig text.pv.lo{fill:#7a2a20}.rpt .fig text.ax{font-weight:600}.rpt .fig text.tv{font-size:9px;font-weight:700}.rpt .fig text.bv{font-size:9px;fill:var(--r-ink);font-weight:600}.rpt .fig text.dn{font-size:10px;fill:var(--r-ink)}.rpt .fig text.dn.we{fill:var(--r-muted)}.rpt .fig text.mo{font-size:10px;font-weight:700;fill:var(--r-ink)}
.rpt-legend{display:flex;flex-wrap:wrap;gap:4px 14px;font-size:.78rem;color:var(--r-muted);margin-top:4px}
.rpt-legend i{display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:5px;vertical-align:-1px}
.rpt-cons{display:grid;grid-template-columns:110px 1fr;gap:6px 10px;align-items:center;font-size:.8rem}
.rpt-cons .bar{display:flex;height:14px;border-radius:4px;overflow:hidden;gap:1px;background:#fff}
.rpt-cons .bar span{display:block;height:100%}
.rpt-flags{list-style:none;margin:0;padding:0}
.rpt-flags li{padding:5px 0 5px 22px;position:relative}
.rpt-flags li::before{content:"!";position:absolute;left:0;top:5px;width:15px;height:15px;border-radius:50%;background:var(--r-worse);color:#fff;font-size:10px;font-weight:700;display:grid;place-items:center}
.rpt-flags li.ok::before{content:"✓";background:var(--r-better)}
.rpt-two{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:14px 24px}
.rpt-notes{white-space:pre-wrap;border-left:3px solid var(--r-blue);padding-left:10px}
.rpt-lines div{border-bottom:1px solid var(--r-rule);height:26px}
.rpt-foot{font-size:.75rem;color:var(--r-muted)}
.rpt details summary{cursor:pointer;color:var(--r-blue);font-weight:600;font-size:.85rem}
@media (max-width:520px){.rpt{padding:14px}.rpt th,.rpt td{padding:5px 3px}.rpt-cons{grid-template-columns:84px 1fr}}
@media print{.rpt{border:0;padding:0;max-width:none;font-size:12px}.rpt section{break-inside:avoid}.rpt details{display:block}.rpt details>*{display:block}}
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
  const rateWords = n => (rate(n) === '<1' ? 'less than 1' : rate(n));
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

  // Symptom rows under the daily bars, one mark per day (the model's daily
  // arrays: [BMs, liquid, blood, urgent, night, max pain, mucus, cramps,
  // Bristol types in the order they happened (0 = gas only)]).
  const TYPE_FILL = ['#d5dbe0', '#b5652b', '#d08a52', '#7fae8c', '#5f9a70', '#a7bfd8', '#4f86c6', '#1f5fa8'];
  const TYPE_INK = ['#4a5560', '#fff', '#fff', '#fff', '#fff', '#14202b', '#fff', '#fff'];
  const typeIndex = t => (Number.isInteger(t) && t >= 0 && t <= 7 ? t : 0);

  const TRACKS = [
    { label: 'Urgency', i: 3, color: 'var(--r-urg)', kind: 'count' },
    { label: 'Pain', i: 5, color: 'var(--r-pain)', kind: 'pain' },
    { label: 'Blood', i: 2, color: 'var(--r-blood)', kind: 'yes' },
    { label: 'Mucus', i: 6, color: 'var(--r-mucus)', kind: 'count' },
    { label: 'Cramping', i: 7, color: 'var(--r-cramp)', kind: 'count' }
  ];

  // Daily bars split into liquid (6–7) and other stools, with a row per
  // symptom underneath, for this period only. Every day is labelled with its
  // date (on long periods, every Monday), the month is written under the 1st,
  // and faint lines separate the weeks. Infusions run through everything.
  function dailyChart(m) {
    const all = arr(m.daily);
    if (!all.length) return '';
    const start = m.from;
    const infDays = new Set(arr(m.infDays).filter(isKey));
    const ROW = 17;
    const W = 560, barsH = 132, mg = { top: 18, right: 8, left: 62 };
    const tracksTop = mg.top + barsH + 8;
    const tracksEnd = tracksTop + TRACKS.length * ROW;
    const H = tracksEnd + 34;
    const iw = W - mg.left - mg.right, ih = barsH;
    const ticks = niceTicks(Math.max(2, ...all.map(d => num(arr(d)[0]))));
    const max = ticks[ticks.length - 1];
    const step = iw / all.length, bw = Math.max(1.5, step - Math.min(3, step * 0.22));
    const y = v => mg.top + ih - (v / max) * ih;
    const maxR = Math.max(1.6, Math.min(5.5, step / 2 - 0.5));
    const everyDay = step >= 11;
    const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Each day of the period: bowel movements, liquid and other, with urgency, pain, blood, mucus and cramping">`;
    ticks.forEach(t => {
      s += `<line x1="${mg.left}" x2="${W - mg.right}" y1="${y(t)}" y2="${y(t)}" stroke="${t ? '#eef1f4' : '#c9d1d8'}"/>`;
      s += `<text x="${mg.left - 6}" y="${y(t) + 4}" text-anchor="end">${t}</text>`;
    });
    s += `<text x="${mg.left - 6}" y="${mg.top - 6}" text-anchor="end" class="ax">BMs</text>`;
    TRACKS.forEach((t, r) => {
      const cy = tracksTop + r * ROW + ROW / 2;
      s += `<rect x="${mg.left}" y="${cy - ROW / 2 + 1}" width="${iw}" height="${ROW - 2}" fill="${r % 2 ? '#fff' : '#f6f8fa'}"/>`;
      s += `<text x="${mg.left - 6}" y="${cy + 4}" text-anchor="end">${t.label}</text>`;
    });
    all.forEach((d, i) => {
      const day = addDays(start, i);
      const date = dateFromKey(day);
      const v = arr(d);
      const n = num(v[0]), loose = Math.min(n, num(v[1])), other = n - loose;
      const xl = mg.left + i * step;
      const typeList = arr(v[8]).map(typeIndex).map(t => (t ? t : 'gas')).join(', ');
      const x0 = xl + (step - bw) / 2, cx = x0 + bw / 2;
      // A faint line before each Monday splits the weeks.
      if (i > 0 && date.getDay() === 1) s += `<line x1="${xl}" x2="${xl}" y1="${mg.top}" y2="${tracksEnd + 14}" stroke="#cfd7de" stroke-width="1"/>`;
      const tip = [`${WD[date.getDay()]} ${shortFmt(day)}`, `${plural(n, 'BM')}${typeList ? ` (types ${typeList})` : ''}`,
        num(v[3]) ? `${num(v[3])} urgent` : '', num(v[5]) ? `worst pain ${num(v[5])}/10` : '', v[2] ? 'blood' : '',
        num(v[6]) ? `mucus ×${num(v[6])}` : '', num(v[7]) ? `cramping ×${num(v[7])}` : ''].filter(Boolean).join(' · ');
      s += `<g><title>${esc(tip)}</title>`;
      // One block per bowel movement, first of the day at the bottom, with its Bristol type.
      const types = arr(v[8]).slice(0, n);
      const unit = y(0) - y(1);
      const blocks = types.length === n ? types : Array.from({ length: n }, (_, k) => (k < other ? 4 : 6));
      blocks.forEach((t, k) => {
        const ti = typeIndex(t);
        const top = y(k + 1);
        s += `<rect x="${x0}" y="${(top + 0.5).toFixed(1)}" width="${bw}" height="${Math.max(1, unit - 1).toFixed(1)}" rx="1.5" fill="${TYPE_FILL[ti]}"/>`;
        if (everyDay && unit >= 9) s += `<text x="${cx}" y="${(top + unit / 2 + 3.5).toFixed(1)}" text-anchor="middle" class="tv" style="fill:${TYPE_INK[ti]}">${ti ? ti : 'G'}</text>`;
      });
      if (n && everyDay) s += `<text x="${cx}" y="${y(n) - 3}" text-anchor="middle" class="bv">${n}</text>`;
      TRACKS.forEach((t, r) => {
        const cy = tracksTop + r * ROW + ROW / 2;
        const val = num(v[t.i]);
        if (!val) return;
        if (t.kind === 'pain') {
          // Shaded by the day's worst pain, with the number when there's room.
          const a = Math.min(1, 0.18 + val / 8);
          s += `<rect x="${x0}" y="${cy - ROW / 2 + 2}" width="${bw}" height="${ROW - 4}" rx="2" fill="${t.color}" fill-opacity="${a.toFixed(2)}"/>`;
          if (everyDay) s += `<text x="${cx}" y="${cy + 3.5}" text-anchor="middle" class="${val >= 4 ? 'pv' : 'pv lo'}">${val}</text>`;
        } else {
          // Dot size grows with how many times that day.
          const rr = t.kind === 'yes' ? maxR * 0.8 : Math.min(maxR, maxR * (0.55 + 0.2 * (val - 1)));
          s += `<circle cx="${cx}" cy="${cy}" r="${rr.toFixed(2)}" fill="${t.color}"/>`;
        }
      });
      s += '</g>';
      // Date under each day (or each Monday on long periods); month under the 1st.
      if (everyDay || date.getDay() === 1 || i === 0) {
        s += `<text x="${cx}" y="${tracksEnd + 12}" text-anchor="middle" class="${date.getDay() === 0 || date.getDay() === 6 ? 'dn we' : 'dn'}">${date.getDate()}</text>`;
      }
      if (i === 0 || date.getDate() === 1) {
        s += `<text x="${xl + 1}" y="${tracksEnd + 26}" class="mo">${esc(date.toLocaleDateString([], { month: 'short' }))}</text>`;
      }
      if (infDays.has(day)) s += `<line x1="${cx}" x2="${cx}" y1="${mg.top}" y2="${tracksEnd}" stroke="var(--r-inf)" stroke-width="1.5" stroke-dasharray="2 3"/><path d="M${cx - 5},${mg.top - 9}h10l-5,7z" fill="var(--r-inf)"/>`;
    });
    return s + '</svg>';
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
    const trend = (a, b, fmt = rateWords) => !hasPrev ? '' : fmt(a) === fmt(b) ? ', about the same as before' : `, ${rnd(a) > rnd(b) || (rnd(a) === rnd(b) && num(a) > num(b)) ? 'up' : 'down'} from ${fmt(b)}`;
    const looseN = arr(m.daily).reduce((s, d) => s + num(arr(d)[1]), 0);
    const prevLabel = PD < range ? `previous ${PD} logged days` : `previous ${PD} days`;

    const glance = [
      `<b>${rate(c.perDay) === '<1' ? 'Less than 1 bowel movement' : `About ${plural(rnd(c.perDay), 'bowel movement')}`} a day</b> (${num(c.n)} in ${D} days)${trend(c.perDay, p.perDay)}.`,
      `<b>${looseN} ${looseN === 1 ? 'was' : 'were'} liquid or very soft</b> (Bristol 6–7, ${Math.round(100 * num(c.looseShare))}%), ${perDayPhrase(c.loosePerDay)}${trend(c.loosePerDay, p.loosePerDay)}.`,
      `Urgency with <b>${num(c.urgent)} of ${num(c.n)}</b> bowel movements${num(c.accidents) ? `, <b>${plural(num(c.accidents), 'accident')}</b>` : ''}${num(c.night) ? `; <b>${plural(num(c.night), 'bowel movement')} at night</b> (midnight–6 am) on ${plural(num(c.nightDays), 'night')}` : '; none at night'}.`,
      `Abdominal pain averaged <b>${rnd(c.avgPain)}/10</b>${trend(c.avgPain, p.avgPain, v => String(rnd(v)))}${num(c.severeDays) ? `, reaching 7+ on ${plural(num(c.severeDays), 'day')}` : ''}.`,
      num(c.bloodDays) ? `<b>Blood on ${num(c.bloodDays)} of ${D} days</b> (${plural(num(c.bloodTimes), 'time')})${isKey(m.lastBlood) ? `, most recently ${esc(dateFmt(m.lastBlood))}` : ''}${hasPrev ? ` (previous period: ${plural(num(p.bloodDays), 'day')})` : ''}.` : 'No blood recorded.',
      num(c.mucus) ? `<b>Mucus with ${plural(num(c.mucus), 'bowel movement')}</b>${hasPrev ? ` (previous period: ${num(p.mucus)})` : ''}.` : 'No mucus recorded.'
    ];
    const infM = m.inf && typeof m.inf === 'object' ? m.inf : null;
    if (infM && isKey(infM.last)) {
      const ago = isKey(m.gen) ? Math.round((dateFromKey(m.gen) - dateFromKey(infM.last)) / 86400000) : null;
      glance.push(`Last infusion: <b>${esc(str(infM.name, 80))} on ${esc(dateFmt(infM.last))}</b>${ago != null && ago >= 0 ? ` (${ago === 0 ? 'today' : plural(ago, 'day') + ' ago'})` : ''}${isKey(infM.due) ? `; next due ${esc(dateFmt(infM.due))}` : ''}.`);
    }
    const tod = arr(c.tod).map(num);
    const todN = tod.reduce((a, b) => a + b, 0);
    if (todN) {
      const top = tod.indexOf(Math.max(...tod));
      glance.push(`Most bowel movements were in the <b>${TOD[top][0].toLowerCase()}</b> (${TOD[top][1]}): ${Math.round(100 * tod[top] / todN)}%.`);
    }
    if (num(c.cramps)) {
      glance.push(`<b>Cramping on ${num(c.crampDays)} of ${D} days</b> (${plural(num(c.cramps), 'episode')}), average severity ${rnd(c.crampAvg)}/10${hasPrev ? ` (previous period: ${plural(num(p.cramps), 'episode')})` : ''}.`);
    }
    if (num(c.gas)) {
      glance.push(`${plural(num(c.gas), 'trip')} produced only gas, no stool.`);
    }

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
    const food = m.food && typeof m.food === 'object' ? m.food : null;
    const watch = food ? arr(food.watch).slice(0, 8) : [];
    const fine = food ? arr(food.fine).slice(0, 12) : [];
    const checks = m.checks && typeof m.checks === 'object' && num(m.checks.n) ? m.checks : null;
    const notes = str(m.notes, 4000).trim();
    const name = str(m.name, 120).trim();
    const showInfLegend = arr(m.infDays).length > 0;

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

        <div class="rpt-glance">
          <h2>At a glance</h2>
          <ul>${glance.map(g => `<li>${g}</li>`).join('')}</ul>
        </div>

        <section>
          <h2>Day by day</h2>
          <div class="fig">${dailyChart(m)}</div>
          <div class="rpt-legend"><span>Bristol type:</span>${[1, 2, 3, 4, 5, 6, 7].map(t => `<span><i style="background:${TYPE_FILL[t]}"></i>${t}</span>`).join('')}<span><i style="background:${TYPE_FILL[0]}"></i>G = gas only</span>${showInfLegend ? '<span><i style="background:var(--r-inf)"></i>▼ Infusion</span>' : ''}</div>
          <p class="rpt-foot" style="margin-top:4px">Bars: one block per bowel movement, first of the day at the bottom, numbered with its Bristol type (1–2 hard, 3–4 typical, 5–7 loose); the day's total is on top. Rows below: a dot means it happened that day, bigger for more times; pain shows the day's worst score. Dates run along the bottom; lines mark the start of each week (Monday).</p>
        </section>

        ${todN ? `<section>
          <h2>Time of day</h2>
          <div class="rpt-scroll"><table>
            <thead><tr><th>Part of the day</th><th class="n">Last ${D} days</th>${hasPrev ? `<th class="n">Previous ${PD < range ? PD + ' logged' : PD}</th>` : ''}</tr></thead>
            <tbody>${TOD.map(([name, hours], i) => {
              const pt = arr(p.tod).map(num), pn = pt.reduce((a, b) => a + b, 0);
              const cell = (v, n) => `${v} <span class="rpt-foot">(${n ? Math.round(100 * v / n) : 0}%)</span>`;
              return `<tr><td>${name} <span class="rpt-foot">${hours}</span></td><td class="n"><b>${cell(tod[i], todN)}</b></td>${hasPrev ? `<td class="n">${cell(pt[i] || 0, pn)}</td>` : ''}</tr>`;
            }).join('')}</tbody>
          </table></div>
        </section>` : ''}

        <section class="rpt-two">
          <div>
            <h2>Stool consistency (Bristol)</h2>
            <div class="rpt-cons">${consRow(`Last ${D} days`, c)}${hasPrev ? consRow(`Previous ${PD}`, p) : ''}</div>
            <div class="rpt-legend"><span><i style="background:#c56a2d"></i>Hard 1–2</span><span><i style="background:#7fa889"></i>Typical 3–4</span><span><i style="background:#9fb6cf"></i>Soft 5</span><span><i style="background:#1f5fa8"></i>Liquid 6–7</span>${num(c.gas) || num(p.gas) ? '<span><i style="background:#d5dbe0"></i>Gas only</span>' : ''}</div>
          </div>
          <div>
            <h2>Red flags this period</h2>
            <ul class="rpt-flags">${flags.length ? flags.map(f => `<li>${esc(f)}</li>`).join('') : '<li class="ok">None of the tracked red flags recorded</li>'}</ul>
          </div>
        </section>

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

        ${watch.length || fine.length || checks ? `
        <section class="rpt-two">
          ${watch.length || fine.length ? `<div>
            <h2>Food patterns</h2>
            ${watch.length ? `<p><b>Often followed by symptoms:</b> ${watch.map(w => `${esc(str(arr(w)[0], 80))} (${num(arr(w)[1])} of ${num(arr(w)[2])} times)`).join(', ')}</p>` : ''}
            ${fine.length ? `<p><b>Usually tolerated:</b> ${fine.map(f => esc(str(f, 80))).join(', ')}</p>` : ''}
            <p class="rpt-foot">Symptoms within ${num(arr(food.win)[0])}–${num(arr(food.win)[1])} h of eating; patterns, not proof.</p>
          </div>` : ''}
          ${checks ? `<div>
            <h2>Stress &amp; sleep</h2>
            <p>${plural(num(checks.n), 'daily check-in')}: average stress <b>${checks.stress == null ? '–' : rnd(checks.stress)}/5</b>, sleep <b>${checks.sleep == null ? '–' : rnd(checks.sleep)} h</b>, sleep quality <b>${checks.quality == null ? '–' : rnd(checks.quality)}/5</b>.</p>
          </div>` : ''}
        </section>` : ''}

        <section>
          <h2>Questions &amp; notes for the appointment</h2>
          ${notes ? `<p class="rpt-notes">${esc(notes)}</p>` : '<div class="rpt-lines"><div></div><div></div><div></div></div>'}
          <p class="rpt-foot" style="margin-top:8px">Not tracked in this app: other medications, weight, fever, extra-intestinal symptoms.</p>
        </section>

        <section>
          <details${opts.openDetails ? ' open' : ''}>
            <summary>Day-by-day detail</summary>
            <div class="rpt-scroll"><table style="margin-top:8px">
              <thead><tr><th>Date</th><th class="n">BMs</th><th>Bristol types</th><th class="n">Liquid 6–7</th><th class="n">Urgent</th><th class="n">Night</th><th class="n">Max pain</th><th>Blood</th></tr></thead>
              <tbody>${arr(m.daily).map((d, i) => ({ d: arr(d), k: addDays(m.from, i) })).reverse().map(({ d, k }) =>
                `<tr><td>${esc(shortFmt(k))}</td><td class="n">${num(d[0])}</td><td>${arr(d[8]).map(typeIndex).map(t => (t ? t : 'G')).join(', ')}</td><td class="n">${num(d[1])}</td><td class="n">${num(d[3])}</td><td class="n">${num(d[4])}</td><td class="n">${num(d[0]) ? num(d[5]) : '–'}</td><td>${d[2] ? 'Yes' : ''}</td></tr>`).join('')}</tbody>
            </table></div>
          </details>
        </section>

        <p class="rpt-foot" style="margin-top:16px">Self-reported by the patient; generated ${esc(dateFmt(m.gen))}. Not a diagnosis.</p>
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
