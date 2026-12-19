'use strict';
/* Extended views. Uses helpers defined in app.js (html, raw, esc, fmt*, setContent, api, state…). */

// ================= Shared widgets =================

function timeline(rows, { from, to, ticks = 6 } = {}) {
  const now = Date.now();
  const span = Math.max(1, to - from);
  const pos = t => Math.max(0, Math.min(100, ((t - from) / span) * 100));
  const tickTimes = Array.from({ length: ticks + 1 }, (_, i) => from + (span * i) / ticks);
  const tickLabel = t => span > 3 * 86400000
    ? new Date(t).toLocaleDateString('en-AU', { day: 'numeric', month: 'short' })
    : new Date(t).toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' });
  return html`<div class="tl">
    <div class="tl-axis"><div></div><div class="tl-ticks">${tickTimes.map(t => html`<span style="left:${pos(t)}%">${tickLabel(t)}</span>`)}</div></div>
    ${rows.map(r => html`<div class="tl-row">
      <div class="tl-label">${r.img ? html`<img src="${r.img}" alt="">` : ''}<span title="${r.label}">${r.label}</span></div>
      <div class="tl-track">
        ${now >= from && now <= to ? html`<div class="tl-now" style="left:${pos(now)}%"></div>` : ''}
        ${r.segs.map(sg => {
          const l = pos(sg.start), w = Math.max(0.4, pos(sg.end) - l);
          return html`<div class="tl-seg ${sg.cls || ''}" style="left:${l}%;width:${w}%" title="${sg.title || sg.label}">${w > 6 ? sg.label : ''}</div>`;
        })}
      </div></div>`)}
  </div>`;
}

const slotBoxes = (used, max, ready = 0) => raw('<div class="slots">' +
  Array.from({ length: Math.max(max, used) }, (_, i) => `<i class="${i < ready ? 'ready' : (i < used ? 'on' : '')}"></i>`).join('') + '</div>');

function standingSpan(v) {
  const cls = v > 5 ? 'pp' : v > 0 ? 'p' : v < -5 ? 'nn' : v < 0 ? 'n' : '';
  return html`<span class="standing ${cls}">${(v > 0 ? '+' : '') + Number(v).toFixed(2)}</span>`;
}

const icon = (typeId, size = 20) => html`<img src="${typeIcon(typeId)}" width="${size}" height="${size}" style="vertical-align:-5px;margin-right:6px" alt="" loading="lazy" data-tid="${typeId}">`;
// Expandable table rows: a summary row that opens a detail row underneath. Open rows stay open across redraws.
const xOpen = new Set();
const xLoaders = {};
function xRow(key, cells, detail, cols, opts = {}) {
  const open = xOpen.has(key);
  if (opts.load) xLoaders[key] = opts.load;
  return html`<tr class="xrow ${open ? 'open' : ''} ${opts.cls || ''}" data-x="${key}" ${raw(opts.attrs || '')} title="${opts.title || 'Click for details'}">${cells}</tr><tr class="xdetail" data-xd="${key}" ${raw(open ? '' : 'hidden')}><td colspan="${cols}">${opts.load ? raw('<div class="xlazy"></div>') : detail}</td></tr>`;
}
async function toggleX(row) {
  const key = row.dataset.x, det = row.nextElementSibling; if (!det || det.dataset.xd !== key) return;
  const open = det.hidden; det.hidden = !open; row.classList.toggle('open', open);
  if (open) xOpen.add(key); else xOpen.delete(key);
  const lazy = det.querySelector('.xlazy');
  if (open && lazy && !lazy.dataset.done && xLoaders[key]) {
    lazy.dataset.done = '1'; lazy.innerHTML = String(loadingView('Loading…'));
    try { lazy.innerHTML = String(await xLoaders[key]()); } catch (e) { lazy.innerHTML = String(html`<div class="error">${e.message || e}</div>`); delete lazy.dataset.done; }
  }
}
function xOpenLazy(root = document) { root.querySelectorAll('tr.xrow.open').forEach(r => { const d = r.nextElementSibling; const l = d && d.querySelector('.xlazy'); if (l && !l.dataset.done && xLoaders[r.dataset.x]) { xOpen.delete(r.dataset.x); d.hidden = true; toggleX(r); } }); }
const stat = (label, value, hint, cls = '') => html`<div class="stat"><div class="label">${label}</div><div class="value ${cls}">${value}</div>${hint ? html`<div class="hint">${hint}</div>` : ''}</div>`;
const emptyBox = msg => html`<div class="empty" style="padding:30px">${msg}</div>`;
const fmtM3 = n => fmtNum(n);

// ================= Skills: training stats =================

function viewTraining(d) {
  const now = Date.now();
  const active = d.queue.filter(e => e.finish && !e.complete);
  const a = d.attributes;
  const from = now - 3600000;
  const to = d.queueEnd ? Math.max(Date.parse(d.queueEnd), now + 86400000) : now + 86400000;
  setContent(html`
    <div class="grid grid-4" style="margin-bottom:16px">
      ${stat('Training rate', d.spPerHour ? fmtNum(d.spPerHour) + ' SP/h' : (d.paused ? 'Paused' : 'Idle'), d.spPerDay ? fmtNum(d.spPerDay) + ' SP per day' : '', d.spPerHour ? '' : 'gold')}
      ${stat('SP left in queue', fmtNum(d.spRemaining), d.queueEnd ? 'Ends ' + fmtDate(d.queueEnd) : 'Queue empty')}
      ${stat('Projected total SP', fmtNum(d.projectedSp), 'Currently ' + fmtNum(d.totalSp))}
      ${stat('Finishing soon', d.finishing24h + ' in 24h', d.finishing7d + ' within 7 days')}
    </div>
    <div class="panel"><h3>Queue timeline</h3>
      ${active.length ? timeline([{ label: 'Skill queue', segs: active.map(e => ({
        start: Math.max(Date.parse(e.start), from), end: Date.parse(e.finish),
        label: `${e.name} ${ROMAN[e.level]}`, title: `${e.name} ${ROMAN[e.level]} · ${fmtDate(e.finish)}`
      })) }], { from, to }) : emptyBox('Nothing training')}
    </div>
    <div class="grid grid-2">
      <div class="panel"><h3>Attributes & implants</h3>
        ${a ? html`<div class="kv">
          <span class="k">Intelligence</span><span class="num">${a.intelligence}</span>
          <span class="k">Memory</span><span class="num">${a.memory}</span>
          <span class="k">Perception</span><span class="num">${a.perception}</span>
          <span class="k">Willpower</span><span class="num">${a.willpower}</span>
          <span class="k">Charisma</span><span class="num">${a.charisma}</span>
          <span class="k">Bonus remaps</span><span>${a.bonus_remaps || 0}</span>
          <span class="k">Last remap</span><span>${a.last_remap_date ? fmtDay(a.last_remap_date) : '—'}</span>
          <span class="k">Next yearly remap</span><span>${a.accrued_remap_cooldown_date ? fmtDay(a.accrued_remap_cooldown_date) : 'Available'}</span>
        </div>` : html`<div class="muted">Unavailable</div>`}
        <div style="margin-top:12px" class="muted">${d.implants.length ? d.implants.map(i => i.name).join(' · ') : 'No implants plugged in'}</div>
      </div>
      <div class="panel"><h3>Skills by level (${d.skillCount} trained)</h3>
        ${[1, 2, 3, 4, 5].map(l => {
          const n = d.levelDist[l]; const pct = d.skillCount ? n / d.skillCount * 100 : 0;
          return html`<div style="display:grid;grid-template-columns:40px 1fr 50px;gap:10px;align-items:center;margin-bottom:8px">
            <span class="muted">${ROMAN[l]}</span><div class="bar" style="margin:0"><i style="width:${pct}%"></i></div><span class="num right">${n}</span></div>`;
        })}
        ${d.unallocatedSp ? html`<div class="gold">${fmtNum(d.unallocatedSp)} unallocated SP</div>` : ''}
      </div>
    </div>
    <div class="panel" style="padding:0"><div class="table-wrap"><table>
      <thead><tr><th>#</th><th>Skill</th><th class="right">SP to train</th><th class="right">SP/hour</th><th class="right">Starts</th><th class="right">Finishes</th><th class="right">Time left</th></tr></thead>
      <tbody>${d.queue.map(e => html`<tr style="${e.complete ? 'opacity:.45' : ''}">
        <td class="dim">${e.position + 1}</td><td>${e.name} ${ROMAN[e.level]}</td>
        <td class="right num">${fmtNum(e.spToGo)}</td><td class="right num">${e.spPerHour ? fmtNum(e.spPerHour) : '—'}</td>
        <td class="right nowrap">${e.start ? fmtDate(e.start) : '—'}</td><td class="right nowrap">${e.finish ? fmtDate(e.finish) : 'Paused'}</td>
        <td class="right num nowrap" ${raw(e.finish && !e.complete ? `data-countdown="${esc(e.finish)}"` : '')}>${e.complete ? 'Done' : (e.finish ? fmtDuration(Date.parse(e.finish) - now) : '—')}</td></tr>`)}</tbody>
    </table></div></div>`);
}

// ================= Industry =================

function jobsTable(jobs, { showPilot = false } = {}) {
  const now = Date.now();
  if (!jobs.length) return emptyBox('No industry jobs');
  return html`<table><thead><tr>${showPilot ? raw('<th>Pilot</th>') : ''}<th>Activity</th><th>Blueprint</th><th>Product / Result</th><th class="right">Runs</th><th>Facility</th><th>Status</th><th style="width:150px">Progress</th><th class="right">Ends</th></tr></thead><tbody>
    ${jobs.map(j => {
      const end = Date.parse(j.end);
      const running = j.status === 'active';
      const result = j.activity === 'Invention' && j.successfulRuns !== null && j.status === 'delivered'
        ? `${j.successfulRuns}/${j.runs} succeeded` : (j.product || '');
      return html`<tr>
        ${showPilot ? html`<td class="nowrap">${j.pilot}</td>` : ''}
        <td class="nowrap">${j.activity}${j.corp ? raw(' <span class="badge">corp</span>') : ''}</td>
        <td>${icon(j.blueprintTypeId)}${j.blueprint}</td>
        <td>${result}${j.probability && j.activity === 'Invention' ? html`<div class="dim">${Math.round(j.probability * 100)}% chance</div>` : ''}</td>
        <td class="right num">${j.runs}${j.outputValue ? html`<div class="dim" title="Product average price × runs (portion sizes not included)">≈ ${fmtCompact(j.outputValue)}</div>` : ''}</td>
        <td class="muted">${j.facility}${j.corp && j.installer ? html`<div class="dim">by ${j.installer}</div>` : ''}</td>
        <td><span class="badge ${j.status === 'ready' ? 'gold' : running ? 'accent' : j.status === 'delivered' ? 'green' : j.status === 'cancelled' ? 'red' : ''}">${j.status === 'ready' ? 'Ready to deliver' : humanize(j.status)}</span></td>
        <td>${running || j.status === 'ready' ? html`<div class="bar ${j.status === 'ready' ? 'gold' : ''}" style="margin:6px 0 0"><i style="width:${(j.progress * 100).toFixed(1)}%"></i></div>` : ''}</td>
        <td class="right num nowrap" ${raw(running && end > now ? `data-countdown="${esc(j.end)}"` : '')}>${running && end > now ? fmtDuration(end - now) : fmtDate(j.completed || j.end)}</td></tr>`;
    })}</tbody></table>`;
}

function slotPanel(label, slot, jobs) {
  const ready = jobs.filter(j => !j.corp && j.slot === label && j.status === 'ready').length;
  return html`<div class="stat"><div class="label">${humanize(label)} slots</div>
    <div class="value">${slot.used} / ${slot.max}</div>
    ${slotBoxes(slot.used, slot.max, ready)}
    <div class="hint">${slot.max - slot.used > 0 ? (slot.max - slot.used) + ' free' : 'All in use'}${ready ? ' · ' + ready + ' ready' : ''}</div></div>`;
}

let industryFilter = 'current';
function viewIndustry(d) {
  const draw = () => {
    const now = Date.now();
    const jobs = d.jobs.filter(j => industryFilter === 'all' || ['active', 'paused', 'ready'].includes(j.status))
      .filter(j => industryFilter !== 'mine' || !j.corp);
    const running = d.jobs.filter(j => !j.corp && j.status === 'active' && Date.parse(j.end) > now);
    const from = now - 3600000;
    const to = running.length ? Math.max(...running.map(j => Date.parse(j.end))) : now + 86400000;
    const sk = d.skills;
    setContent(html`
      ${d.corpError ? html`<div class="notice">${d.corpError}</div>` : ''}
      <div class="grid grid-4" style="margin-bottom:16px">
        ${slotPanel('manufacturing', d.slots.manufacturing, d.jobs)}
        ${slotPanel('science', d.slots.science, d.jobs)}
        ${slotPanel('reaction', d.slots.reaction, d.jobs)}
        <div class="stat"><div class="label">Industry skills</div><div class="hint" style="line-height:1.7;margin-top:6px">
          Industry ${ROMAN[sk.industry]} · Adv. Industry ${ROMAN[sk.advancedIndustry]}<br>
          Mass Prod. ${ROMAN[sk.massProduction]} / Adv. ${ROMAN[sk.advMassProduction]}<br>
          Lab Op. ${ROMAN[sk.labOperation]} / Adv. ${ROMAN[sk.advLabOperation]}<br>
          Mass Reactions ${ROMAN[sk.massReactions]} / Adv. ${ROMAN[sk.advMassReactions]}</div></div>
      </div>
      ${(() => { const v = d.jobs.filter(j => !j.corp && ['active', 'ready'].includes(j.status)).reduce((n, j) => n + (j.outputValue || 0), 0);
        return v ? html`<div class="notice" style="background:var(--accent-dim);border-color:var(--accent-line);color:var(--text)">Manufacturing & reactions in progress: ≈ <b>${fmtCompact(v)} ISK</b> of output at average prices</div>` : ''; })()}
      ${running.length ? html`<div class="panel"><h3>Running jobs timeline</h3>${timeline(running.map(j => ({
        label: `${j.activity}: ${j.product || j.blueprint}`,
        img: typeIcon(j.blueprintTypeId),
        segs: [{ start: Math.max(Date.parse(j.start), from), end: Date.parse(j.end), cls: 'ind-' + j.slot, label: `${j.runs}× · ${fmtDuration(Date.parse(j.end) - now, true)}`, title: `${j.blueprint} → ${fmtDate(j.end)}` }]
      })), { from, to })}</div>` : ''}
      <div class="toolbar"><div class="seg">
        <button data-if="current" class="${industryFilter === 'current' ? 'active' : ''}">Current</button>
        <button data-if="mine" class="${industryFilter === 'mine' ? 'active' : ''}">My jobs only</button>
        <button data-if="all" class="${industryFilter === 'all' ? 'active' : ''}">Include history (${d.jobs.length})</button></div></div>
      <div class="panel" style="padding:0"><div class="table-wrap">${jobsTable(jobs)}</div></div>`);
    document.querySelectorAll('[data-if]').forEach(b => b.onclick = () => { industryFilter = b.dataset.if; draw(); });
  };
  draw();
}

function viewBlueprints(list) {
  let kind = 'all', shown = list;
  const draw = (q = '') => {
    const rows = list.filter(b => (kind === 'all' || (kind === 'bpo' ? b.original : !b.original)) && (!q || b.name.toLowerCase().includes(q) || String(b.location || '').toLowerCase().includes(q)));
    shown = rows;
    const bpo = list.filter(b => b.original).length;
    const researched = list.filter(b => b.original && b.me === 10 && b.te === 20).length;
    content().querySelector('#bp-body').innerHTML = String(rows.length ? html`<table><thead><tr><th>Blueprint</th><th>Type</th><th class="right">ME</th><th class="right">TE</th><th class="right">Runs</th><th class="right">Qty</th><th class="right">Est. value</th><th>Location</th></tr></thead><tbody>
      ${rows.map(b => html`<tr><td>${icon(b.typeId)}${b.name}</td>
        <td><span class="badge ${b.original ? 'accent' : ''}">${b.original ? 'Original' : 'Copy'}</span></td>
        <td class="right num ${b.me === 10 ? 'pos' : ''}">${b.me}%</td><td class="right num ${b.te === 20 ? 'pos' : ''}">${b.te}%</td>
        <td class="right num">${b.original ? '∞' : fmtNum(b.runs)}</td><td class="right num">${fmtNum(b.quantity)}</td>
        <td class="right num">${b.value ? fmtCompact(b.value) : '—'}</td>
        <td class="muted">${b.location}</td></tr>`)}</tbody></table>` : emptyBox('No blueprints match'));
    content().querySelector('#bp-stats').innerHTML = String(html`${stat('Blueprints', fmtNum(list.length))}${stat('Originals', fmtNum(bpo), researched + ' fully researched · ≈ ' + fmtCompact(list.reduce((n, b) => n + (b.value || 0), 0)) + ' ISK')}${stat('Copies', fmtNum(list.length - bpo))}`);
  };
  setContent(html`<div class="grid grid-3" style="margin-bottom:16px" id="bp-stats"></div>
    <div class="toolbar"><input type="search" id="bp-q" placeholder="Search blueprints…"><div class="seg">
      <button data-bk="all" class="active">All</button><button data-bk="bpo">Originals</button><button data-bk="bpc">Copies</button></div>
      <span style="flex:1"></span><button class="btn btn-ghost" id="bp-csv" title="The blueprints shown, with values and a total: for courier collateral or insurance">Export for collateral</button></div>
    <div class="panel" style="padding:0"><div class="table-wrap" id="bp-body"></div></div>`);
  draw();
  $('#bp-q').oninput = e => draw(e.target.value.trim().toLowerCase());
  $('#bp-q').placeholder = 'Search blueprints or a location…';
  $('#bp-csv').onclick = async () => {
    const rows = shown.slice().sort((a, b) => String(a.location).localeCompare(String(b.location)) || (b.value || 0) - (a.value || 0));
    if (!rows.length) return toast('No blueprints to export', true);
    const total = rows.reduce((n, b) => n + (b.value || 0) * (b.quantity || 1), 0), unpriced = rows.filter(b => !b.value).length;
    const out = [['Blueprint', 'Type', 'ME', 'TE', 'Runs', 'Quantity', 'Value each (ISK)', 'Value (ISK)', 'Location'],
      ...rows.map(b => [b.name, b.original ? 'Original' : 'Copy', b.me, b.te, b.original ? '' : b.runs, b.quantity || 1, b.value ? Math.round(b.value) : '', b.value ? Math.round(b.value * (b.quantity || 1)) : '', b.location || '']),
      [], ['Total', '', '', '', '', rows.reduce((n, b) => n + (b.quantity || 1), 0), '', Math.round(total), unpriced ? `${unpriced} with no price` : '']];
    const c = state.characters.find(x => x.id === state.charId);
    const f = await api.saveCsv(`blueprints ${(c && c.name) || ''}`.trim(), out);
    if (f && f.ok && f.data) toast(`Saved ${rows.length} blueprints, ${fmtCompact(total)} ISK${unpriced ? ` (${unpriced} unpriced)` : ''}`);
    else if (f && !f.ok) toast(f.error, true);
  };
  document.querySelectorAll('[data-bk]').forEach(b => b.onclick = () => {
    kind = b.dataset.bk;
    document.querySelectorAll('[data-bk]').forEach(x => x.classList.toggle('active', x === b));
    draw($('#bp-q').value.trim().toLowerCase());
  });
}

function planetCard(p, pilot) {
  const now = Date.now();
  return html`<div class="panel">
    <div style="display:flex;justify-content:space-between;gap:10px;margin-bottom:10px">
      <div><div style="font-size:15px">${p.name}</div><div class="muted" style="font-size:12px">${humanize(p.type)} planet · CC level ${p.upgradeLevel} · ${p.pins} structures${pilot ? ' · ' + pilot : ''}</div></div>
      <div>${p.anyExpired ? raw('<span class="badge red">Extractor stopped</span>') : (p.nextExpiry && Date.parse(p.nextExpiry) - now < 86400000 ? raw('<span class="badge gold">Expiring soon</span>') : (p.extractors.length ? raw('<span class="badge green">Running</span>') : raw('<span class="badge">No extractors</span>')))}</div>
    </div>
    ${p.error ? html`<div class="notice">${p.error}</div>` : ''}
    ${p.extractors.length ? html`<table><thead><tr><th>Extractor</th><th class="right">Heads</th><th class="right">Per cycle</th><th class="right">Per hour</th><th class="right">Expires</th></tr></thead><tbody>
      ${p.extractors.map(e => {
        const exp = e.expiry ? Date.parse(e.expiry) : null;
        return html`<tr><td>${e.productTypeId ? icon(e.productTypeId, 18) : ''}${e.product}</td><td class="right num">${e.heads}</td>
          <td class="right num">${fmtNum(e.qtyPerCycle)}</td><td class="right num">${fmtNum(e.perHour)}</td>
          <td class="right num nowrap ${!exp || exp <= now ? 'neg' : (exp - now < 86400000 ? 'gold' : '')}" ${raw(exp && exp > now ? `data-countdown="${esc(e.expiry)}"` : '')}>${!exp ? 'Not running' : exp <= now ? 'Stopped' : fmtDuration(exp - now)}</td></tr>`;
      })}</tbody></table>` : ''}
    ${p.factories.length ? html`<div style="margin-top:10px" class="muted"><b>Factories (${p.factories.length}):</b> ${summariseFactories(p.factories)}</div>` : ''}
    ${p.sim ? piWatchBlock(p) : ''}
    ${p.storage.length ? html`<details style="margin-top:8px"><summary class="muted" style="cursor:pointer">Storage contents${p.storageValue ? ' · ≈ ' + fmtCompact(p.storageValue) + ' ISK' : ''}</summary>
      ${p.storage.map(st => html`<div class="fit-group" style="margin-top:8px"><div class="k">${st.facility}</div>
        <div class="skill-rows" style="padding:0">${st.items.map(i => html`<div class="skill-row"><span>${icon(i.typeId, 16)}${i.name}</span><span class="num muted">${fmtNum(i.amount)}</span></div>`)}</div></div>`)}
    </details>` : ''}
  </div>`;
}
function piWatchBlock(p) {
  const s = p.sim, now = Date.now();
  const when = iso => { const t = Date.parse(iso); return t <= now ? 'now' : 'in ' + fmtDuration(t - now, true); };
  const warn = [];
  if (s.storage.fullAt) warn.push(html`<span class="badge ${Date.parse(s.storage.fullAt) - now < 6 * 3600000 ? 'red' : 'gold'}">Storage full ${when(s.storage.fullAt)}</span>`);
  for (const d of s.dry.slice(0, 3)) warn.push(html`<span class="badge ${Date.parse(d.at) - now < 6 * 3600000 ? 'red' : 'gold'}">Out of ${d.item} ${when(d.at)}</span>`);
  for (const f of s.idle.slice(0, 3)) if (!s.dry.length) warn.push(html`<span class="badge gold" title="No cycle started in two cycle lengths">${f} factory idle</span>`);
  const snoozed = state.piSnooze && state.piSnooze[p.planetId] > now;
  const acked = state.piAck && s.lastUpdate && state.piAck[p.planetId] === String(s.lastUpdate);
  return html`<div style="margin-top:10px;display:flex;flex-wrap:wrap;gap:6px;align-items:center">
    <span class="dim" style="font-size:12px">Storage ${fmtNum(s.storage.used)} / ${fmtNum(s.storage.cap)} m³ (${s.storage.pct}%)</span>
    ${warn.length ? warn : html`<span class="badge green">No problems in the next ${s.horizonH} h</span>`}
    <span style="flex:1"></span>
    <span class="dim" style="font-size:11.5px" title="ESI updates a colony only when you open it in game">From your last visit ${s.staleHours < 1 ? 'under an hour' : s.staleHours + ' h'} ago</span>
    ${warn.length ? (acked ? html`<span class="badge">Marked fine</span><button class="btn btn-ghost" style="padding:1px 8px;font-size:11.5px" data-pi-ack="${p.planetId}" data-lu="">Alert me again</button>`
      : html`<button class="btn btn-ghost" style="padding:1px 8px;font-size:11.5px" data-pi-ack="${p.planetId}" data-lu="${s.lastUpdate}" title="No alerts for this colony until it changes in game">It's fine</button>
      ${snoozed ? html`<button class="btn btn-ghost" style="padding:1px 8px;font-size:11.5px" data-pi-snooze="${p.planetId}" data-h="0">Unsnooze</button>`
        : html`<select class="crumb-select" style="width:auto;font-size:11.5px;padding:1px 6px" data-pi-snoozesel="${p.planetId}"><option value="">Snooze…</option>${[[2, '2 h'], [12, '12 h'], [24, '1 day'], [72, '3 days'], [168, '1 week']].map(([h, l]) => html`<option value="${h}">${l}</option>`)}</select>`}`) : ''}</div>`;
}
function summariseFactories(f) {
  const m = new Map();
  for (const x of f) m.set(x.schematic, (m.get(x.schematic) || 0) + 1);
  return [...m.entries()].map(([k, n]) => `${n}× ${k}`).join(' · ');
}

function viewPlanets(d) {
  const extractors = d.planets.flatMap(p => p.extractors);
  const stopped = extractors.filter(e => e.expired).length;
  const perHour = extractors.filter(e => !e.expired).reduce((n, e) => n + e.perHour, 0);
  setContent(html`
    <div class="grid grid-4" style="margin-bottom:16px">
      ${stat('Colonies', `${d.planets.length} / ${d.maxPlanets}`, 'Interplanetary Consolidation ' + ROMAN[d.maxPlanets - 1])}
      ${stat('Extractors', extractors.length, stopped ? stopped + ' stopped' : 'All running', stopped ? 'gold' : '')}
      ${stat('Raw output', fmtNum(perHour) + '/h', 'Across all running extractors')}
      ${stat('Stored product value', fmtCompact(d.planets.reduce((n, p) => n + (p.storageValue || 0), 0)) + ' ISK', 'Command Center Upgrades ' + (ROMAN[d.ccUpgrades] || '0'))}
    </div>
    ${d.planets.length ? d.planets.map(p => planetCard(p)) : emptyBox('No planetary colonies')}`);
  wirePiSnooze(() => viewPlanets(d));
}
function wirePiSnooze(redraw) {
  document.querySelectorAll('[data-pi-snooze]').forEach(b => b.onclick = async () => {
    const r = await api.piWatch.snooze(Number(b.dataset.piSnooze), Number(b.dataset.h));
    if (!r.ok) return toast(r.error, true);
    state.piSnooze = r.data; toast('Alerts back on'); redraw();
  });
  document.querySelectorAll('[data-pi-snoozesel]').forEach(sel => sel.onchange = async () => {
    const h = Number(sel.value); if (!h) return;
    const r = await api.piWatch.snooze(Number(sel.dataset.piSnoozesel), h);
    if (!r.ok) return toast(r.error, true);
    state.piSnooze = r.data; toast(`Alerts for this colony snoozed for ${h >= 24 ? h / 24 + ' day' + (h > 24 ? 's' : '') : h + ' hours'}`); redraw();
  });
  document.querySelectorAll('[data-pi-ack]').forEach(b => b.onclick = async () => {
    const r = await api.piWatch.ack(Number(b.dataset.piAck), b.dataset.lu || null);
    if (!r.ok) return toast(r.error, true);
    state.piAck = r.data; toast(b.dataset.lu ? 'No alerts for this colony until it changes in game' : 'Alerts back on'); redraw();
  });
}

const MINE_PERIODS = [['6h', '6 h'], ['12h', '12 h'], ['24h', '24 h'], ['48h', '48 h'], ['week', 'Week'], ['month', 'Month'], ['since', 'Since last payment']];
const MINE_BASIS = [['refined', 'Refined value (what it reprocesses into)'], ['jitaBuy', 'Ore at Jita buy'], ['jitaSell', 'Ore at Jita sell'], ['average', 'CCP average price']];
const MINE_SETS = [['moon', 'Moon ore'], ['all', 'Everything'], ['ore', 'Belt ore'], ['ice', 'Ice'], ['gas', 'Gas'], ['pick', 'Pick ores…']];

const mineralRows = list => html`${list.map(m => html`<tr><td>${icon(m.typeId)}${m.name}</td><td class="right num">${fmtNum(m.qty)}</td><td class="right num dim">${m.tax ? fmtNum(m.tax) : '—'}</td><td class="right num">${fmtCompact(m.value)}</td></tr>`)}`;
function mineralDetail(o, d) {
  if (!o.minerals) return html`<div class="dim" style="font-size:12.5px">This doesn't refine into anything the game data knows about.</div>`;
  const mi = d.minerals || {};
  return html`<div style="display:flex;gap:18px;align-items:flex-start;flex-wrap:wrap"><table style="max-width:560px"><thead><tr><th>${fmtNum(o.qty - (o.leftover || 0))} ${o.name} refines into</th><th class="right">You get</th><th class="right" title="What the refinery keeps as its tax">Refinery keeps</th><th class="right">Jita buy</th></tr></thead><tbody>${mineralRows(o.minerals)}</tbody></table>
    <div class="dim" style="font-size:12px;max-width:260px">At ${mi.yieldPct}% yield and ${mi.taxPct}% refining tax: ${fmtCompact(o.mineralValue || 0)} ISK of minerals.${o.leftover ? html` ${fmtNum(o.leftover)} units are left over (not a full batch) and stay as ore.` : ''}</div></div>`;
}
function mineralPanel(d) {
  const mi = d.minerals; if (!mi) return '';
  return html`<div class="panel" style="padding:0;margin-top:14px"><div style="padding:12px 16px;display:flex;gap:10px;align-items:center;flex-wrap:wrap"><h3 style="margin:0;flex:1">Minerals from everything mined</h3>
      <label class="dim" style="font-size:12px">Yield <input type="number" id="mt-myield" value="${mi.yieldPct}" min="30" max="100" step="0.1" style="${raw(inBox)};width:72px"> %</label>
      <label class="dim" style="font-size:12px" title="The refinery keeps this share of the minerals. NPC stations start at 5% (less with standings); player refineries set their own.">Refining tax <input type="number" id="mt-rtax" value="${mi.taxPct}" min="0" max="100" step="0.1" style="${raw(inBox)};width:64px"> %</label>
      <button class="btn btn-ghost" id="mt-mcopy" style="padding:3px 10px;font-size:12px">Copy list</button><button class="btn btn-primary" id="mt-build" style="padding:3px 10px;font-size:12px">Plan a build with it</button></div>
    ${mi.list.length ? html`<table><thead><tr><th>Mineral</th><th class="right">You get</th><th class="right">Refinery keeps</th><th class="right">Jita buy</th></tr></thead><tbody>${mineralRows(mi.list)}
      <tr><td><b>Total</b></td><td></td><td class="right num dim">${mi.taxValue ? fmtCompact(mi.taxValue) + ' ISK' : '—'}</td><td class="right num"><b>${fmtCompact(mi.value)}</b></td></tr></tbody></table>` : emptyBox('Nothing to refine in this period')}
    <div class="dim" style="font-size:12px;padding:10px 16px">Every ore mined in the period, refined at your yield after the refinery's tax, valued at Jita buy. Click an ore above for its own breakdown.</div></div>`;
}

const mbState = { product: '', qty: 1, me: 10, bp: '', bpRuns: 0, deep: true, oreSet: 'highsec', useMined: true, goal: 'm3', grades: 'all' };
const MB_ORESETS = [['highsec', 'Highsec ore (Veldspar to Hemorphite)'], ['any', 'Any asteroid ore'], ['moon', 'Moon ore'], ['all', 'Any ore, moon ore or ice']];
async function openMineBuild(c, d) {
  const s = mbState;
  openModal('Plan a build with your ore', html`<div class="grid" style="grid-template-columns:1fr 1fr;gap:10px 16px">
      <div class="field" style="margin:0"><label>One of ${c.name}'s blueprints</label><select id="mb-bp"><option value="">Loading…</option></select></div>
      <div class="field" style="margin:0"><label>Or anything that can be built</label><input type="search" id="mb-product" value="${s.product}"></div>
      <div style="display:flex;gap:10px"><div class="field" style="margin:0;flex:1"><label>How many</label><input type="number" id="mb-qty" min="1" value="${s.qty}"></div><div class="field" style="margin:0;flex:1"><label>Blueprint ME</label><input type="number" id="mb-me" min="0" max="10" value="${s.me}"></div></div>
      <div class="field" style="margin:0"><label>Ore to suggest</label><select id="mb-ores">${MB_ORESETS.map(([k, l]) => html`<option value="${k}" ${raw(s.oreSet === k ? 'selected' : '')}>${l}</option>`)}</select></div>
      <div class="field" style="margin:0"><label>Work out</label><select id="mb-goal"><option value="m3" ${raw(s.goal === 'm3' ? 'selected' : '')}>The fewest m³ to mine</option><option value="isk" ${raw(s.goal === 'isk' ? 'selected' : '')}>The cheapest compressed ore to buy in Jita</option></select></div>
      <div class="field" style="margin:0"><label>Ore grades</label><select id="mb-grades"><option value="all" ${raw(s.grades === 'all' ? 'selected' : '')}>Any grade (II-Grade, III-Grade…)</option><option value="base" ${raw(s.grades === 'base' ? 'selected' : '')}>Standard ore only</option></select></div></div>
    <div style="display:flex;gap:16px;flex-wrap:wrap;margin:10px 0 4px"><label class="check" style="margin:0"><input type="checkbox" id="mb-deep" ${raw(s.deep ? 'checked' : '')}> Build the components too (down to minerals)</label>
      <label class="check" style="margin:0"><input type="checkbox" id="mb-mined" ${raw(s.useMined ? 'checked' : '')}> Count what ${c.name} mined (${(MINE_PERIODS.find(x => x[0] === d.period) || [0, ''])[1].toLowerCase()})</label></div>
    <div class="dim" style="font-size:12px">Refined at ${d.minerals ? d.minerals.yieldPct : 87.5}% yield after ${d.minerals ? d.minerals.taxPct : 5}% refining tax, as set on the Mining page.</div>
    <div id="mb-out" style="margin-top:12px"></div>`, { wide: true, submit: 'Work it out', onSubmit: async () => { await runMineBuild(c, d); return true; } });
  attachSearch($('#mb-product'), { placeholder: 'e.g. Retriever, Hammerhead I, Drake', onPick: it => { s.product = it.name; $('#mb-product').value = it.name; $('#mb-bp').value = ''; s.bpRuns = 0; } });
  const r = await api.blueprints(c.id);
  const sel = $('#mb-bp'); if (!sel) return;
  const bps = r.ok ? r.data.slice().sort((a, b) => (a.name || '').localeCompare(b.name || '')) : [];
  sel.innerHTML = String(html`<option value="">${bps.length ? 'Pick a blueprint…' : 'No blueprints found'}</option>${bps.map(b => html`<option value="${b.itemId}">${(b.name || '').replace(/ (Blueprint|Reaction Formula)$/, '')} · ${b.copy ? `copy, ${b.runs} run${b.runs === 1 ? '' : 's'}` : 'original'} · ME ${b.me}</option>`)}`);
  sel.onchange = () => { const b = bps.find(x => String(x.itemId) === sel.value); if (!b) { s.bpRuns = 0; return; } s.bp = sel.value; s.product = b.name; $('#mb-product').value = b.name; $('#mb-me').value = b.me; s.bpRuns = b.copy ? b.runs : 0; };
}
async function runMineBuild(c, d) {
  const s = mbState, out = $('#mb-out'); if (!out) return;
  Object.assign(s, { product: $('#mb-product').value.trim(), qty: Number($('#mb-qty').value) || 1, me: Number($('#mb-me').value) || 0, deep: $('#mb-deep').checked, useMined: $('#mb-mined').checked, oreSet: $('#mb-ores').value, goal: $('#mb-goal').value, grades: $('#mb-grades').value });
  if (!s.product) return toast('Pick a blueprint or type what to build', true);
  out.innerHTML = String(loadingView('Working out the build…'));
  const r = await api.mineTax.build({ charId: c.id, product: s.product, qty: s.qty, me: s.me, deep: s.deep, useMined: s.useMined, oreSet: s.oreSet, period: d.period, bpRuns: s.bpRuns, goal: s.goal, grades: s.grades });
  if (!$('#mb-out')) return;
  if (!r.ok) { out.innerHTML = String(errorView(r)); return; }
  const p = r.data;
  const short = p.minerals.filter(m => m.short > 0);
  out.innerHTML = String(html`${p.notEnoughRuns ? html`<div class="notice" style="margin-bottom:10px">This needs ${p.runs} runs but the copy has ${p.copyRuns}. You'd need more copies, or build fewer.</div>` : ''}
    <div class="grid grid-3" style="margin-bottom:12px">${stat('Building', `${fmtNum(p.qty)} × ${p.product.name}`, `${p.runs} run${p.runs === 1 ? '' : 's'} at ME ${p.me}`)}${stat('Minerals still needed', short.length ? fmtCompact(p.shortValue) + ' ISK' : 'None', short.length ? `${short.length} of ${p.minerals.length} kinds` : 'Your mining covers it', short.length ? 'gold' : 'pos')}${p.goal === 'isk' ? stat('Compressed ore to buy', p.orePlan.length ? fmtCompact(p.oreCost) + ' ISK' : '—', p.orePlan.length ? `${fmtNum(Math.round(p.compressedM3))} m³ to haul` : '') : stat('Ore to mine', p.orePlan.length ? fmtNum(Math.round(p.oreM3)) + ' m³' : '—', p.orePlan.length ? `${p.orePlan.length} kind${p.orePlan.length === 1 ? '' : 's'}${p.orePlan.some(o => o.compressed) ? ` · ${fmtNum(Math.round(p.orePlan.reduce((n, o) => n + (o.compressed ? o.compressed.m3 : o.m3), 0)))} m³ compressed` : ''}` : '')}</div>
    <div class="grid" style="grid-template-columns:1fr 1fr;gap:14px;align-items:start">
      <div class="panel" style="padding:0"><div style="padding:10px 14px"><h3 style="margin:0">Minerals for the whole build</h3></div><table><thead><tr><th>Mineral</th><th class="right">Need</th><th class="right">From your mining</th><th class="right">Still short</th></tr></thead><tbody>
        ${p.minerals.map(m => html`<tr><td>${icon(m.typeId)}${m.name}</td><td class="right num">${fmtNum(m.need)}</td><td class="right num ${m.have ? 'pos' : 'dim'}">${m.have ? fmtNum(m.have) : '—'}</td><td class="right num ${m.short ? 'gold' : 'dim'}">${m.short ? fmtNum(m.short) : '✓'}</td></tr>`)}</tbody></table></div>
      <div><div class="panel" style="padding:0;margin-bottom:12px"><div style="padding:10px 14px;display:flex;align-items:center;gap:8px"><h3 style="margin:0;flex:1">${p.goal === 'isk' ? 'Compressed ore to buy' : 'Ore to mine for the rest'}</h3>${p.orePlan.length ? html`<button class="btn btn-ghost" id="mb-copy" style="padding:2px 9px;font-size:12px">Copy</button>` : ''}</div>
        ${p.orePlan.length ? html`<table><thead><tr><th>Ore</th><th class="right">Units</th><th class="right">${p.goal === 'isk' ? 'Jita sell' : 'm³'}</th></tr></thead><tbody>${p.orePlan.map(o => html`<tr title="${o.gives.map(g => `${fmtNum(g.qty)} ${g.name}`).join(', ')}"><td>${icon(p.goal === 'isk' && o.compressed ? o.compressed.typeId : o.typeId)}${p.goal === 'isk' && o.compressed ? o.compressed.name : o.name}<div class="dim" style="font-size:11px">${o.gives.filter(g => g.qty).map(g => `${fmtNum(g.qty)} ${g.name}`).join(' · ')}</div></td><td class="right num">${fmtNum(o.units)}</td><td class="right num">${p.goal === 'isk' ? fmtCompact(o.compressed.cost) : fmtNum(Math.round(o.m3))}</td></tr>`)}</tbody></table>`
          : html`<div class="muted" style="padding:0 14px 12px">${short.length ? 'None of the chosen ore gives what\u2019s missing. Try another ore choice.' : 'Nothing: your mining already covers every mineral.'}</div>`}
        ${p.uncovered.length ? html`<div class="dim" style="font-size:12px;padding:0 14px 10px">Not in the chosen ore: ${p.uncovered.map(u => `${fmtNum(u.qty)} ${u.name}`).join(', ')}</div>` : ''}</div>
        ${p.other.length ? html`<div class="panel" style="padding:0"><div style="padding:10px 14px"><h3 style="margin:0">Not from ore</h3><div class="dim" style="font-size:12px">Buy these, or make them (PI, salvage, ${p.deep ? 'or items it can\u2019t break down' : 'or tick Build the components too'})</div></div><table><tbody>${p.other.map(m => html`<tr><td>${icon(m.typeId)}${m.name}</td><td class="right num">${fmtNum(m.qty)}</td><td class="right num dim">${fmtCompact(m.value)}</td></tr>`)}</tbody></table></div>` : ''}</div></div>
    <div class="dim" style="font-size:12px;margin-top:8px">${p.goal === 'isk' ? 'The cheapest mix of compressed ore at Jita sell prices' : 'The mix with the fewest m³ to mine'} that covers what's missing at your yield after refining tax, worked out exactly, then rounded up to whole refining batches.${p.built.length ? ` Components built along the way: ${p.built.slice(0, 12).map(b => `${fmtNum(b.qty)} ${b.name}`).join(', ')}${p.built.length > 12 ? '…' : ''}.` : ''}</div>`);
  const cp = $('#mb-copy'); if (cp) cp.onclick = () => { navigator.clipboard.writeText(p.orePlan.map(o => `${p.goal === 'isk' && o.compressed ? o.compressed.name : o.name}\t${o.units}`).join('\n')); toast('Copied'); };
}

function viewMining(d, c) {
  const cf = d.cfg, t = d.totals;
  const reload = async o => { const box = $('#mt-body'); if (box) box.style.opacity = '.5'; const r = await api.mineTax.report(c.id, o); if (!r.ok) return toast(r.error, true); viewMining(r.data, c); };
  const max = Math.max(1, ...d.buckets.map(b => b.qty));
  const label = b => (d.step === 'hour' ? new Date(b.at).toISOString().slice(11, 16) + ' EVE' : fmtDay(b.at));
  const periodName = (MINE_PERIODS.find(x => x[0] === d.period) || [0, ''])[1];
  const summary = () => `Moon tax ${c.name}: ${fmtNum(Math.round(t.tax))} ISK (${cf.rate}% of ${fmtNum(Math.round(t.taxedValue))} ISK, ${(MINE_BASIS.find(x => x[0] === cf.basis) || [0, ''])[1].split(' (')[0].toLowerCase()}) for ${d.ores.filter(o => o.taxed).map(o => `${fmtNum(o.qty)} ${o.name}`).join(', ') || 'nothing'}, ${fmtDay(d.from)} to ${fmtDay(d.to)}.`;
  setContent(html`<div class="toolbar" style="flex-wrap:wrap"><div class="seg">${MINE_PERIODS.map(([k, l]) => html`<button data-mtp="${k}" class="${d.period === k ? 'active' : ''}">${l}</button>`)}</div>
      <span class="dim" style="font-size:12px">${fmtDate(d.from)} → ${fmtDate(d.to)}</span></div>
    <div id="mt-body">
    ${d.approx ? html`<div class="notice" style="margin-bottom:12px">CCP's mining ledger only records which day you mined, not the time. The app has kept its own timed log since ${fmtDate(d.trackedSince)} (checked every 15 minutes while it runs); before that, whole days are counted.</div>` : ''}
    <div class="grid grid-4" style="margin-bottom:14px">
      ${stat('Mined', fmtNum(t.qty) + ' units', periodName)}
      ${stat('Value', fmtCompact(t.value) + ' ISK', (MINE_BASIS.find(x => x[0] === cf.basis) || [0, ''])[1].split(' (')[0])}
      ${stat(`Tax at ${cf.rate}%`, fmtCompact(t.tax) + ' ISK', `on ${fmtCompact(t.taxedValue)} ISK of ${(MINE_SETS.find(x => x[0] === cf.oreSet) || [0, ''])[1].replace('…', '').toLowerCase()}`, t.tax ? 'gold' : '')}
      ${stat(d.period === 'since' ? 'Owed now' : 'Paid in this period', d.period === 'since' ? fmtCompact(t.owing) + ' ISK' : fmtCompact(t.paid) + ' ISK', d.payee ? 'to ' + d.payee.name : 'Set who you pay below', d.period === 'since' && t.owing ? 'neg' : '')}</div>
    <div class="grid" style="grid-template-columns:2fr 1fr;gap:14px;align-items:start">
      <div><div class="panel" style="margin-bottom:14px"><h3>Mined per ${d.step}</h3>
        ${d.buckets.some(b => b.qty) ? html`<div class="bars">${d.buckets.map(b => html`<div style="height:${(b.qty / max * 100).toFixed(1)}%" title="${label(b)}: ${fmtNum(b.qty)}"></div>`)}</div>
          <div class="bars-x"><span>${label(d.buckets[0])}</span><span>${label(d.buckets[d.buckets.length - 1])}</span></div>` : emptyBox('Nothing mined in this period')}</div>
        <div class="panel" style="padding:0"><table><thead><tr><th style="width:28px" title="Taxed"></th><th>Ore</th><th>Where</th><th class="right">Units</th><th class="right">Each</th><th class="right">Value</th><th class="right">Tax</th></tr></thead><tbody>
          ${d.ores.length ? d.ores.map(o => xRow('mto' + o.typeId, html`<td><input type="checkbox" data-mtore="${o.typeId}" ${raw(o.taxed ? 'checked' : '')} title="Include in tax"></td><td>${icon(o.typeId)}${o.name}<div class="dim" style="font-size:11px">${o.kind === 'moon' ? 'moon ore' : o.kind}</div></td>
            <td style="font-size:12px" class="muted">${o.systems.map(x => x.name).join(', ')}</td><td class="right num">${fmtNum(o.qty)}</td><td class="right num dim">${fmtCompact(o.unit)}</td><td class="right num">${fmtCompact(o.value)}</td><td class="right num ${o.tax ? 'gold' : 'dim'}">${o.tax ? fmtCompact(o.tax) : '—'}</td>`, mineralDetail(o, d), 7, { cls: o.taxed ? '' : 'dim', title: 'Click for the minerals it refines into' })) : html`<tr><td colspan="7">${emptyBox('No mining in this period')}</td></tr>`}</tbody></table></div>
        ${mineralPanel(d)}</div>
      <div><div class="panel"><h3>Tax</h3>
        ${field('Tax rate', html`<div style="display:flex;gap:6px;align-items:center"><input type="number" id="mt-rate" value="${cf.rate}" min="0" max="100" step="0.5" style="width:90px"> %</div>`)}
        ${field('Worked out on', html`<select id="mt-basis">${MINE_BASIS.map(([k, l]) => html`<option value="${k}" ${raw(cf.basis === k ? 'selected' : '')}>${l}</option>`)}</select>`)}
        ${cf.basis === 'refined' ? field('Refining yield', html`<div style="display:flex;gap:6px;align-items:center"><input type="number" id="mt-yield" value="${cf.yieldPct}" min="30" max="100" step="0.1" style="width:90px"> %</div>`, 'Most corps use their refinery’s yield, often 85–90%.') : ''}
        ${field('Taxed ores', html`<select id="mt-set">${MINE_SETS.map(([k, l]) => html`<option value="${k}" ${raw(cf.oreSet === k ? 'selected' : '')}>${l}</option>`)}</select>`, cf.oreSet === 'pick' ? 'Tick the ores to tax in the table.' : 'Or tick ores in the table to choose them one by one.')}
        <button class="btn btn-primary" id="mt-copy" style="width:100%">Copy for corp mail</button></div>
      <div class="panel"><h3>Payments</h3>
        ${field('Holding corporation', html`<div style="display:flex;gap:6px"><input type="text" id="mt-payee" value="${d.payee ? d.payee.name : ''}" placeholder="Corp that owns the refinery"><button class="btn btn-ghost" id="mt-payee-set">Set</button></div>`, 'ISK you give this corp shows up here by itself.')}
        <div style="display:flex;gap:6px;margin-bottom:10px"><input type="text" id="mt-amt" placeholder="Amount, e.g. 45m" style="${raw(inBox)};flex:1;width:auto"><button class="btn btn-ghost" id="mt-paid">Mark paid</button></div>
        ${d.payments.length ? d.payments.map(p => html`<div class="skill-row" style="font-size:12.5px"><span>${fmtDay(p.at)} <span class="dim">${p.auto ? 'from wallet' : 'by hand'}${p.note ? ' · ' + p.note : ''}</span></span><span class="num">${fmtCompact(p.amount)} ${p.auto ? '' : html`<a href="#" class="dim" data-mtunpay="${p.id}">✕</a>`}</span></div>`) : html`<div class="dim" style="font-size:12.5px">No payments yet. "Since last payment" counts from your last one.</div>`}</div></div></div></div>`);
  document.querySelectorAll('[data-mtp]').forEach(b => b.onclick = () => reload({ period: b.dataset.mtp }));
  $('#mt-rate').onchange = e => reload({ rate: Number(e.target.value) });
  $('#mt-basis').onchange = e => reload({ basis: e.target.value });
  if ($('#mt-yield')) $('#mt-yield').onchange = e => reload({ yieldPct: Number(e.target.value) });
  $('#mt-set').onchange = e => reload({ oreSet: e.target.value, ores: e.target.value === 'pick' ? d.ores.filter(o => o.taxed).map(o => o.typeId) : cf.ores });
  document.querySelectorAll('[data-mtore]').forEach(i => i.onchange = () => {
    const ids = new Set(d.ores.filter(o => o.taxed).map(o => o.typeId)); const id = Number(i.dataset.mtore);
    if (i.checked) ids.add(id); else ids.delete(id);
    reload({ oreSet: 'pick', ores: [...ids] });
  });
  if ($('#mt-myield')) $('#mt-myield').onchange = e => reload({ yieldPct: Number(e.target.value) });
  if ($('#mt-rtax')) $('#mt-rtax').onchange = e => reload({ refineTax: Number(e.target.value) });
  if ($('#mt-mcopy')) $('#mt-mcopy').onclick = () => { navigator.clipboard.writeText(d.minerals.list.map(m => `${m.name}\t${m.qty}`).join('\n')); toast('Copied: paste into EVE’s Multibuy or a contract'); };
  if ($('#mt-build')) $('#mt-build').onclick = () => openMineBuild(c, d);
  $('#mt-copy').onclick = () => { navigator.clipboard.writeText(summary()); toast('Copied. Paste it into an EVE mail to the corp.'); };
  $('#mt-payee-set').onclick = async () => { const r = await api.mineTax.payee(c.id, $('#mt-payee').value.trim()); if (!r.ok) return toast(r.error, true); toast(r.data ? `Payments to ${r.data.name} will be found in your wallet` : 'Cleared'); reload({}); };
  $('#mt-paid').onclick = async () => { const v = parseIsk($('#mt-amt').value); if (!(v > 0)) return toast('Enter an amount, e.g. 45m', true); const r = await api.mineTax.paid(c.id, v, ''); if (!r.ok) return toast(r.error, true); reload({}); };
  document.querySelectorAll('[data-mtunpay]').forEach(a => a.onclick = async e => { e.preventDefault(); await api.mineTax.unpay(c.id, a.dataset.mtunpay); reload({}); });
}

function viewResearch(list) {
  const total = list.reduce((n, a) => n + a.points, 0);
  const perDay = list.reduce((n, a) => n + a.pointsPerDay, 0);
  setContent(html`
    <div class="grid grid-3" style="margin-bottom:16px">
      ${stat('Research agents', list.length)}${stat('Points per day', perDay.toFixed(1))}${stat('Accumulated points', fmtNum(total))}
    </div>
    <div class="panel" style="padding:0">${list.length ? html`<table><thead><tr><th>Agent</th><th>Field</th><th class="right">Points/day</th><th>Started</th><th class="right">Accumulated</th></tr></thead><tbody>
      ${list.map(a => html`<tr><td><img src="${portrait(a.agentId, 32)}" width="24" height="24" style="vertical-align:-7px;margin-right:8px;border-radius:3px" alt="">${a.agent}</td>
        <td>${a.field}</td><td class="right num">${a.pointsPerDay.toFixed(2)}</td><td>${fmtDay(a.startedAt)}</td><td class="right num">${fmtNum(a.points)}</td></tr>`)}</tbody></table>`
      : emptyBox('No R&D agents. Research agents generate datacore points over time.')}</div>`);
}

// ================= Finance =================

function viewOrders(d) {
  let mode = 'open';
  const draw = () => {
    const sell = d.open.filter(o => !o.is_buy_order), buy = d.open.filter(o => o.is_buy_order);
    const sellVal = sell.reduce((n, o) => n + o.price * o.volume_remain, 0);
    const escrow = buy.reduce((n, o) => n + (o.escrow || 0), 0);
    const table = (rows, isBuy, hist = false) => rows.length ? html`<table><thead><tr><th>Item</th><th class="right">Price</th><th class="right">Filled</th><th class="right">Remaining value</th><th>Location</th><th>${hist ? 'State' : 'Expires'}</th></tr></thead><tbody>
      ${rows.map(o => {
        const exp = Date.parse(o.issued) + o.duration * 86400000;
        const filled = o.volume_total - o.volume_remain;
        return html`<tr><td>${icon(o.type_id)}${o.typeName}${hist ? html` <span class="badge">${o.is_buy_order ? 'Buy' : 'Sell'}</span>` : ''}</td>
          <td class="right num nowrap">${nf2.format(o.price)}</td>
          <td class="right num nowrap">${fmtNum(filled)} / ${fmtNum(o.volume_total)}
            <div class="bar" style="margin-top:4px"><i style="width:${(filled / o.volume_total * 100).toFixed(1)}%"></i></div></td>
          <td class="right num nowrap ${isBuy ? 'neg' : 'pos'}">${fmtCompact(o.price * o.volume_remain)}</td>
          <td class="muted">${o.locationName}</td>
          <td class="nowrap">${hist ? html`<span class="badge ${o.state === 'expired' ? 'gold' : o.state === 'cancelled' ? 'red' : 'green'}">${humanize(o.state)}</span> <span class="dim">${fmtDay(o.issued)}</span>` : (o.duration === 0 ? 'Immediate' : fmtDuration(exp - Date.now(), true))}</td></tr>`;
      })}</tbody></table>` : emptyBox('None');
    setContent(html`
      <div class="grid grid-4" style="margin-bottom:16px">
        ${stat('Order slots', `${d.open.length} / ${d.maxOrders}`, 'From Trade skills')}
        ${stat('Sell orders', sell.length, 'Worth ' + fmtIsk(sellVal))}
        ${stat('Buy orders', buy.length, 'Escrow ' + fmtIsk(escrow))}
        ${stat('History', d.history.length, 'Closed orders (last 90 days)')}
      </div>
      <div class="toolbar"><div class="seg"><button data-om="open" class="${mode === 'open' ? 'active' : ''}">Open orders</button><button data-om="hist" class="${mode === 'hist' ? 'active' : ''}">Order history</button></div></div>
      ${mode === 'open'
        ? html`<div class="panel" style="padding:0"><div style="padding:14px 18px 0"><h3>Selling</h3></div>${table(sell, false)}</div>
               <div class="panel" style="padding:0"><div style="padding:14px 18px 0"><h3>Buying</h3></div>${table(buy, true)}</div>`
        : html`<div class="panel" style="padding:0"><div class="table-wrap">${table(d.history, false, true)}</div></div>`}`);
    document.querySelectorAll('[data-om]').forEach(b => b.onclick = () => { mode = b.dataset.om; draw(); });
  };
  draw();
}

function viewLoyalty(list) {
  const total = list.reduce((n, l) => n + l.points, 0);
  setContent(html`
    <div class="grid grid-3" style="margin-bottom:16px">${stat('Corporations', list.length)}${stat('Total LP', fmtNum(total))}</div>
    <div class="panel" style="padding:0">${list.length ? html`<table><thead><tr><th>Corporation</th><th class="right">Loyalty points</th></tr></thead><tbody>
      ${list.map(l => html`<tr><td><img src="${IMG}/corporations/${l.corporationId}/logo?size=32" width="24" height="24" style="vertical-align:-7px;margin-right:8px" alt="">${l.corporation}</td><td class="right num">${fmtNum(l.points)}</td></tr>`)}</tbody></table>`
      : emptyBox('No loyalty points')}</div>`);
}

// ================= Comms =================

function viewNotifications(list) {
  let q = '';
  const draw = () => {
    const rows = list.filter(n => !q || n.typeLabel.toLowerCase().includes(q) || n.sender.toLowerCase().includes(q));
    content().querySelector('#n-body').innerHTML = String(rows.length ? html`<table><thead><tr><th>Received</th><th>Type</th><th>From</th><th></th></tr></thead><tbody>
      ${rows.map(n => html`<tr class="clickable" data-nid="${n.id}"><td class="nowrap">${fmtDate(n.timestamp)}</td>
        <td>${n.isRead ? '' : raw('<span class="badge accent">new</span> ')}${n.typeLabel}</td><td>${n.sender}</td><td class="dim right">details ▸</td></tr>`)}</tbody></table>` : emptyBox('No notifications'));
    document.querySelectorAll('[data-nid]').forEach(tr => tr.onclick = () => {
      const next = tr.nextElementSibling;
      if (next && next.classList.contains('nd')) { next.remove(); return; }
      const n = list.find(x => x.id === Number(tr.dataset.nid));
      const row = document.createElement('tr');
      row.className = 'nd';
      row.innerHTML = '<td colspan="4"><div class="pre"></div></td>';
      row.querySelector('.pre').textContent = n.text || '(no details)';
      tr.after(row);
    });
  };
  const unread = list.filter(n => !n.isRead).length;
  setContent(html`<div class="grid grid-3" style="margin-bottom:16px">${stat('Notifications', list.length, 'Most recent from ESI')}${stat('Unread', unread)}</div>
    <div class="toolbar"><input type="search" id="n-q" placeholder="Filter by type or sender…"></div>
    <div class="panel" style="padding:0"><div class="table-wrap" id="n-body"></div></div>`);
  draw();
  $('#n-q').oninput = e => { q = e.target.value.trim().toLowerCase(); draw(); };
}

function viewCalendar(list, c) {
  const now = Date.now();
  const upcoming = list.filter(e => Date.parse(e.date) >= now - 3600000);
  setContent(html`<div class="panel" style="padding:0">${upcoming.length ? html`<table><thead><tr><th>When</th><th>Event</th><th>Owner</th><th>Duration</th><th>Response</th><th class="right">Starts in</th></tr></thead><tbody>
    ${upcoming.map(e => html`<tr><td class="nowrap">${fmtDate(e.date)}</td>
      <td>${e.importance ? raw('<span class="badge gold">important</span> ') : ''}${e.title}${e.text ? html`<div class="dim" style="max-width:520px">${String(e.text).replace(/<[^>]+>/g, ' ').slice(0, 200)}</div>` : ''}</td>
      <td>${e.owner || ''}</td><td>${e.duration ? e.duration + ' min' : ''}</td><td>${calendarResponseCell(e, c)}</td>
      <td class="right num nowrap" data-countdown="${e.date}">${fmtDuration(Date.parse(e.date) - now)}</td></tr>`)}</tbody></table>`
    : emptyBox('No upcoming calendar events')}</div>
    ${c && !c.canRespond ? html`<div class="dim" style="font-size:12px;margin-top:6px">To accept or decline invites here, turn on Sending in Settings → In-game control and re-authorise.</div>` : ''}`);
  wireCalendarResponses(list, c);
}

// ================= Character =================

function fmtTenure(ms) {
  const days = Math.floor(ms / 86400000);
  const y = Math.floor(days / 365.25), m = Math.floor((days - y * 365.25) / 30.44);
  return y ? `${y}y ${m}m` : m ? `${m}m ${Math.floor(days - m * 30.44)}d` : `${days}d`;
}

function viewCorp(d) {
  const c = d.corporation;
  setContent(html`
    <div class="profile"><img src="${IMG}/corporations/${d.corporationId}/logo?size=128" alt="" style="width:80px;height:80px">
      <div><h1>${c.name}${c.ticker ? html` <span class="muted" style="font-size:18px">[${c.ticker}]</span>` : ''}</h1>
      <div class="corp">${d.alliance ? html`${d.alliance.name} <span class="dim">&lt;${d.alliance.ticker}&gt;</span>` : 'No alliance'}</div>
      <div class="tags"><a href="#" class="badge" data-link="https://zkillboard.com/corporation/${d.corporationId}/">zKillboard ↗</a>
        <a href="#" class="badge" data-link="https://evewho.com/corporation/${d.corporationId}">EveWho ↗</a></div></div></div>
    <div class="grid grid-4" style="margin-bottom:16px">
      ${stat('Members', c.members !== undefined ? fmtNum(c.members) : '—')}
      ${stat('Tax rate', c.taxRate !== undefined ? (c.taxRate * 100).toFixed(1) + '%' : '—')}
      ${stat('CEO', c.ceo || '—')}
      ${stat('Founded', c.founded ? fmtDay(c.founded) : '—', c.war ? 'War eligible' : '')}
    </div>
    <div class="grid grid-2">
      <div class="panel"><h3>Your roles & titles</h3>
        ${d.roles ? (d.roles.length ? html`<div class="scopes">${d.roles.map(r => html`<span class="badge">${humanize(r)}</span>`)}</div>` : html`<div class="muted">No corporation roles</div>`) : html`<div class="muted">Unavailable</div>`}
        ${d.titles && d.titles.length ? html`<div style="margin-top:12px" class="muted">Titles: ${d.titles.join(', ')}</div>` : ''}
        ${c.home ? html`<div style="margin-top:12px" class="muted">Corp HQ: ${c.home}</div>` : ''}
      </div>
      <div class="panel"><h3>Faction warfare</h3>
        ${d.fw ? html`<div class="kv"><span class="k">Militia</span><span>${d.fw.faction}</span>
          <span class="k">Enlisted</span><span>${fmtDay(d.fw.enlisted)}</span>
          <span class="k">Rank</span><span>${d.fw.rank} (highest ${d.fw.highestRank})</span>
          <span class="k">Kills</span><span class="num">${fmtNum(d.fw.kills.yesterday)} yesterday · ${fmtNum(d.fw.kills.last_week)} week · ${fmtNum(d.fw.kills.total)} total</span>
          <span class="k">Victory points</span><span class="num">${fmtNum(d.fw.victoryPoints.yesterday)} · ${fmtNum(d.fw.victoryPoints.last_week)} · ${fmtNum(d.fw.victoryPoints.total)}</span></div>`
          : html`<div class="muted">Not enlisted in faction warfare</div>`}
      </div>
    </div>
    <div class="panel"><h3>Employment history</h3>
      <table><tbody>${d.history.map(h => html`<tr>
        <td style="width:40px"><img src="${IMG}/corporations/${h.corporationId}/logo?size=32" width="28" height="28" alt=""></td>
        <td>${h.corporation}${h.deleted ? raw(' <span class="badge red">closed</span>') : ''}</td>
        <td class="nowrap">${fmtDay(h.start)} – ${h.end ? fmtDay(h.end) : 'present'}</td>
        <td class="right muted nowrap">${fmtTenure((h.end ? Date.parse(h.end) : Date.now()) - Date.parse(h.start))}</td></tr>`)}</tbody></table>
    </div>`);
}

function viewStandings(list) {
  let type = 'all';
  const draw = () => {
    const rows = list.filter(s => type === 'all' || s.type === type);
    setContent(html`<div class="toolbar"><div class="seg">
      ${[['all', 'All'], ['faction', 'Factions'], ['npc_corp', 'Corporations'], ['agent', 'Agents']].map(([k, l]) => html`<button data-st="${k}" class="${type === k ? 'active' : ''}">${l} (${k === 'all' ? list.length : list.filter(s => s.type === k).length})</button>`)}</div></div>
      <div class="panel" style="padding:0"><div class="table-wrap">${rows.length ? html`<table><thead><tr><th>Entity</th><th>Type</th><th class="right">Standing</th></tr></thead><tbody>
        ${rows.map(s => html`<tr><td>${s.name}</td><td class="muted">${humanize(s.type.replace('npc_corp', 'corporation'))}</td><td class="right">${standingSpan(s.standing)}</td></tr>`)}</tbody></table>` : emptyBox('No standings')}</div></div>`);
    document.querySelectorAll('[data-st]').forEach(b => b.onclick = () => { type = b.dataset.st; draw(); });
  };
  draw();
}

function viewContacts(list) {
  const portraitFor = c => c.type === 'character' ? portrait(c.id, 32) : c.type === 'corporation' ? `${IMG}/corporations/${c.id}/logo?size=32` : c.type === 'alliance' ? `${IMG}/alliances/${c.id}/logo?size=32` : '';
  setContent(html`<div class="grid grid-3" style="margin-bottom:16px">${stat('Contacts', list.length)}${stat('Watched', list.filter(c => c.watched).length)}${stat('Blocked', list.filter(c => c.blocked).length)}</div>
    <div class="panel" style="padding:0"><div class="table-wrap">${list.length ? html`<table><thead><tr><th>Name</th><th>Type</th><th>Labels</th><th class="right">Standing</th></tr></thead><tbody>
      ${list.map(c => html`<tr><td>${portraitFor(c) ? html`<img src="${portraitFor(c)}" width="24" height="24" style="vertical-align:-7px;margin-right:8px;border-radius:3px" alt="">` : ''}${c.name}
        ${c.watched ? raw(' <span class="badge accent">watched</span>') : ''}${c.blocked ? raw(' <span class="badge red">blocked</span>') : ''}</td>
        <td class="muted">${humanize(c.type)}</td><td class="muted">${c.labels.join(', ')}</td><td class="right">${standingSpan(c.standing)}</td></tr>`)}</tbody></table>` : emptyBox('No contacts')}</div></div>`);
}

function viewMedals(list) {
  setContent(list.length ? html`<div class="grid grid-2">${list.map(m => html`<div class="panel"><h3>${m.title}</h3>
    <div class="muted">${m.corporation} · ${fmtDay(m.date)} · issued by ${m.issuer}</div>
    ${m.description ? html`<p>${m.description}</p>` : ''}${m.reason ? html`<p class="gold">“${m.reason}”</p>` : ''}
    <span class="badge">${humanize(m.status)}</span></div>`)}</div>` : emptyBox('No medals awarded'));
}

// ================= Combat & fittings =================

function viewKills(d) {
  setContent(html`<div class="grid grid-3" style="margin-bottom:16px">
      ${stat('Kills', d.kills, 'Recent (ESI returns last 90 days)', 'pos')}${stat('Losses', d.losses, '', d.losses ? 'neg' : '')}
      ${stat('Efficiency', d.kills + d.losses ? Math.round(d.kills / (d.kills + d.losses) * 100) + '%' : '—', 'By count')}</div>
    <div class="panel" style="padding:0"><div class="table-wrap">${d.list.length ? html`<table><thead><tr><th>Time</th><th></th><th>Victim</th><th>Ship</th><th>System</th><th>Final blow</th><th class="right">Pilots</th><th></th></tr></thead><tbody>
      ${d.list.map(k => html`<tr><td class="nowrap">${fmtDate(k.time)}</td>
        <td><span class="badge ${k.loss ? 'red' : 'green'}">${k.loss ? 'Loss' : 'Kill'}</span></td>
        <td>${k.victim}<div class="dim">${k.victimCorp || ''}</div></td>
        <td>${icon(k.shipTypeId)}${k.ship}</td><td>${k.system}</td>
        <td>${k.finalBlow}${k.finalBlowShip ? html`<div class="dim">${k.finalBlowShip}</div>` : ''}</td>
        <td class="right num">${k.attackers}${k.solo ? raw(' <span class="badge">solo</span>') : ''}</td>
        <td><a href="#" data-link="https://zkillboard.com/kill/${k.id}/">zKill ↗</a></td></tr>`)}</tbody></table>` : emptyBox('No recent killmails')}</div></div>`);
}

function viewFittings(list) {
  setContent(html`<div class="toolbar"><input type="search" id="fit-q" placeholder="Search fittings or ships…"><span class="muted">${list.length} saved fittings</span></div>
    <div class="grid grid-2" id="fit-grid">${list.map(f => html`<div class="panel" data-fit="${(f.name + ' ' + f.ship).toLowerCase()}">
      <div style="display:flex;gap:12px;align-items:center;margin-bottom:10px">
        <img src="${typeRender(f.shipTypeId, 64)}" width="52" height="52" style="border-radius:5px;background:var(--bg-2)" alt="">
        <div style="flex:1"><div style="font-size:15px">${f.name}</div><div class="muted">${f.ship}</div></div>
        <button class="btn btn-ghost" style="padding:3px 10px;font-size:12px" data-esifit="${f.id}">Check fit</button></div>
      ${f.description ? html`<div class="dim" style="margin-bottom:8px">${f.description}</div>` : ''}
      ${f.groups.map(g => html`<div class="fit-group"><div class="k">${g.label}</div>
        ${g.items.map(i => html`<div style="font-size:12.5px">${icon(i.typeId, 16)}${i.name}${i.quantity > 1 ? html` <span class="dim">×${fmtNum(i.quantity)}</span>` : ''}</div>`)}</div>`)}
    </div>`)}</div>`);
  if (!list.length) setContent(emptyBox('No saved fittings'));
  document.querySelectorAll('[data-esifit]').forEach(b => b.onclick = () => openEsiFit(list.find(f => String(f.id) === b.dataset.esifit).raw));
  const q = $('#fit-q');
  if (q) q.oninput = e => { const v = e.target.value.trim().toLowerCase(); document.querySelectorAll('[data-fit]').forEach(p => { p.style.display = !v || p.dataset.fit.includes(v) ? '' : 'none'; }); };
}

// ================= All-pilot boards =================

/** Run a loader for every pilot shown (the sidebar's group filter applies), six at a time, results in pilot order. */
async function eachPilot(loader) {
  const pilots = (typeof shownPilots === 'function' ? shownPilots() : state.characters).filter(c => !c.needsReauth);
  const out = new Array(pilots.length); let next = 0;
  await Promise.all(Array.from({ length: Math.min(6, pilots.length) }, async () => {
    while (next < pilots.length) { const i = next++; const c = pilots[i]; let r; try { r = await loader(c.id); } catch (e) { r = { ok: false, error: e.message }; } out[i] = { c, r }; }
  }));
  return out;
}

async function renderTrainingAll(stillCurrent) {
  if (!state.characters.length) return setContent(emptyBox('Add a pilot first'));
  setContent(loadingView('Loading skill queues…'));
  const res = await eachPilot(id => api.training(id));
  if (!stillCurrent()) return;
  const now = Date.now();
  const okRes = res.filter(x => x.r.ok);
  const ends = okRes.map(x => x.r.data.queueEnd).filter(Boolean).map(Date.parse);
  const from = now - 3600000;
  const to = Math.min(Math.max(now + 2 * 86400000, ...ends), now + 120 * 86400000);
  const idle = okRes.filter(x => !x.r.data.queueEnd);
  const short = okRes.filter(x => x.r.data.queueEnd && Date.parse(x.r.data.queueEnd) - now < 86400000);
  const totalRate = okRes.reduce((n, x) => n + (x.r.data.spPerHour || 0), 0);
  setContent(html`
    <div class="grid grid-4" style="margin-bottom:16px">
      ${stat('Pilots training', okRes.length - idle.length + ' / ' + okRes.length, '', idle.length ? 'gold' : '')}
      ${stat('Queues under 24h', short.length, short.map(x => x.c.name).join(', '), short.length ? 'gold' : '')}
      ${stat('Combined SP/hour', fmtNum(totalRate), fmtNum(totalRate * 24) + ' SP per day')}
      ${stat('Combined SP', fmtNum(okRes.reduce((n, x) => n + x.r.data.totalSp, 0)))}
    </div>
    <div class="panel"><h3>All skill queues</h3>
      ${timeline(okRes.map(({ c, r }) => ({
        label: c.name, img: portrait(c.id, 32),
        segs: r.data.queue.filter(e => e.finish && !e.complete).map(e => ({
          start: Math.max(Date.parse(e.start), from), end: Date.parse(e.finish),
          label: `${e.name} ${ROMAN[e.level]}`, title: `${c.name}: ${e.name} ${ROMAN[e.level]} · ${fmtDate(e.finish)}`
        }))
      })), { from, to })}
    </div>
    <div class="panel" style="padding:0"><table><thead><tr><th>Pilot</th><th>Training now</th><th class="right">SP/hour</th><th class="right">Skill finishes</th><th class="right">Queue ends</th><th class="right">Skills queued</th></tr></thead><tbody>
      ${res.map(({ c, r }) => {
        if (!r.ok) return html`<tr><td>${c.name}</td><td colspan="5" class="neg">${r.error}</td></tr>`;
        const d = r.data; const cur = d.queue.find(e => e.finish && !e.complete);
        const qEnd = d.queueEnd ? Date.parse(d.queueEnd) : null;
        return html`<tr class="clickable" data-open="${c.id}"><td><img src="${portrait(c.id, 32)}" width="24" height="24" style="vertical-align:-7px;margin-right:8px;border-radius:3px" alt="">${c.name}</td>
          <td>${cur ? `${cur.name} ${ROMAN[cur.level]}` : raw(`<span class="gold">${d.paused ? 'Paused' : 'Not training'}</span>`)}</td>
          <td class="right num">${d.spPerHour ? fmtNum(d.spPerHour) : '—'}</td>
          <td class="right num nowrap" ${raw(cur ? `data-countdown="${esc(cur.finish)}"` : '')}>${cur ? fmtDuration(Date.parse(cur.finish) - now) : '—'}</td>
          <td class="right num nowrap ${qEnd && qEnd - now < 86400000 ? 'gold' : ''}" ${raw(qEnd ? `data-countdown="${esc(d.queueEnd)}"` : '')}>${qEnd ? fmtDuration(qEnd - now) : '—'}</td>
          <td class="right num">${d.queue.filter(e => !e.complete).length}</td></tr>`;
      })}</tbody></table></div>`);
}

async function renderIndustryAll(stillCurrent) {
  if (!state.characters.length) return setContent(emptyBox('Add a pilot first'));
  setContent(loadingView('Loading industry jobs for all pilots…'));
  const res = await eachPilot(id => api.industryFull(id));
  if (!stillCurrent()) return;
  const now = Date.now();
  const okRes = res.filter(x => x.r.ok);
  const jobs = okRes.flatMap(({ c, r }) => r.data.jobs.filter(j => !j.corp).map(j => ({ ...j, pilot: c.name })));
  const current = jobs.filter(j => ['active', 'paused', 'ready'].includes(j.status))
    .sort((a, b) => (a.status === 'ready' ? -1 : 0) - (b.status === 'ready' ? -1 : 0) || a.end.localeCompare(b.end));
  const sum = k => okRes.reduce((acc, { r }) => ({ used: acc.used + r.data.slots[k].used, max: acc.max + r.data.slots[k].max }), { used: 0, max: 0 });
  const m = sum('manufacturing'), sc = sum('science'), re = sum('reaction');
  const ready = current.filter(j => j.status === 'ready').length;
  const running = current.filter(j => j.status === 'active' && Date.parse(j.end) > now);
  const from = now - 3600000;
  const to = running.length ? Math.max(...running.map(j => Date.parse(j.end))) : now + 86400000;
  setContent(html`
    <div class="grid grid-4" style="margin-bottom:16px">
      ${stat('Manufacturing', `${m.used} / ${m.max}`, `${m.max - m.used} slots free`)}
      ${stat('Science', `${sc.used} / ${sc.max}`, `${sc.max - sc.used} slots free`)}
      ${stat('Reactions', `${re.used} / ${re.max}`, `${re.max - re.used} slots free`)}
      ${stat('Ready to deliver', ready, ready ? 'Log in and deliver' : 'Nothing waiting', ready ? 'gold' : '')}
    </div>
    <div class="panel"><h3>Slots by pilot</h3><table><thead><tr><th>Pilot</th><th>Manufacturing</th><th>Science</th><th>Reactions</th><th class="right">Next job finishes</th></tr></thead><tbody>
      ${res.map(({ c, r }) => {
        if (!r.ok) return html`<tr><td>${c.name}</td><td colspan="4" class="neg">${r.error}</td></tr>`;
        const s = r.data.slots;
        const mine = r.data.jobs.filter(j => !j.corp);
        const next = mine.filter(j => j.status === 'active' && Date.parse(j.end) > now).sort((a, b) => a.end.localeCompare(b.end))[0];
        const cell = (k) => html`${s[k].used}/${s[k].max}${slotBoxes(s[k].used, s[k].max, mine.filter(j => j.slot === k && j.status === 'ready').length)}`;
        return html`<tr class="clickable" data-open="${c.id}"><td><img src="${portrait(c.id, 32)}" width="24" height="24" style="vertical-align:-7px;margin-right:8px;border-radius:3px" alt="">${c.name}</td>
          <td>${cell('manufacturing')}</td><td>${cell('science')}</td><td>${cell('reaction')}</td>
          <td class="right num nowrap" ${raw(next ? `data-countdown="${esc(next.end)}"` : '')}>${next ? fmtDuration(Date.parse(next.end) - now) : '—'}</td></tr>`;
      })}</tbody></table></div>
    ${running.length ? html`<div class="panel"><h3>Running jobs</h3>${timeline(running.map(j => ({
      label: `${j.pilot}: ${j.product || j.blueprint}`, img: typeIcon(j.blueprintTypeId),
      segs: [{ start: Math.max(Date.parse(j.start), from), end: Date.parse(j.end), cls: 'ind-' + j.slot, label: `${j.activity} · ${j.runs}×`, title: `${j.blueprint} → ${fmtDate(j.end)}` }]
    })), { from, to })}</div>` : ''}
    <div class="panel" style="padding:0"><div class="table-wrap">${jobsTable(current, { showPilot: true })}</div></div>`);
}

async function renderPlanetsAll(stillCurrent) {
  if (!state.characters.length) return setContent(emptyBox('Add a pilot first'));
  setContent(loadingView('Loading planetary colonies for all pilots…'));
  const res = await eachPilot(id => api.planets(id));
  if (!stillCurrent()) return;
  const now = Date.now();
  const okRes = res.filter(x => x.r.ok);
  const all = okRes.flatMap(({ c, r }) => r.data.planets.map(p => ({ ...p, pilot: c.name, pilotId: c.id })));
  const ex = all.flatMap(p => p.extractors.map(e => ({ ...e, planet: p.name, pilot: p.pilot })));
  const stopped = ex.filter(e => e.expired);
  const soon = ex.filter(e => !e.expired && Date.parse(e.expiry) - now < 86400000);
  const ends = ex.filter(e => e.expiry && !e.expired).map(e => Date.parse(e.expiry));
  const from = now - 3600000;
  const to = ends.length ? Math.max(...ends) : now + 86400000;
  setContent(html`
    <div class="grid grid-4" style="margin-bottom:16px">
      ${stat('Colonies', `${all.length} / ${okRes.reduce((n, x) => n + x.r.data.maxPlanets, 0)}`)}
      ${stat('Extractors', ex.length)}
      ${stat('Stopped', stopped.length, stopped.map(e => e.planet).slice(0, 3).join(', '), stopped.length ? 'neg' : '')}
      ${stat('Stopping within 24h', soon.length, '', soon.length ? 'gold' : '')}
    </div>
    ${(() => { const bad = all.filter(p => p.sim && (p.sim.storage.fullAt || p.sim.dry.length) && Math.min(...[p.sim.storage.fullAt, ...p.sim.dry.map(d => d.at)].filter(Boolean).map(Date.parse)) - now < 24 * 3600000);
      return bad.length ? html`<div class="notice" style="margin-bottom:14px"><b>Needs a visit within a day:</b> ${bad.map(p => `${p.pilot}: ${p.name}`).join(' · ')}. Storage filling up or factories running out of inputs.</div>` : ''; })()}
    ${ex.length ? html`<div class="panel"><h3>Extractor run times</h3>${timeline(all.filter(p => p.extractors.length).map(p => ({
      label: `${p.pilot}: ${p.name}`,
      segs: p.extractors.filter(e => e.expiry && !e.expired).map(e => ({
        start: Math.max(e.installed ? Date.parse(e.installed) : from, from), end: Date.parse(e.expiry),
        cls: Date.parse(e.expiry) - now < 86400000 ? 'ind-reaction' : '', label: e.product, title: `${e.product} → ${fmtDate(e.expiry)}`
      }))
    })), { from, to })}</div>` : ''}
    ${all.length ? all.map(p => planetCard(p, p.pilot)) : emptyBox('No planetary colonies on any pilot')}`);
  wirePiSnooze(() => renderPlanetsAll(() => true));
}
