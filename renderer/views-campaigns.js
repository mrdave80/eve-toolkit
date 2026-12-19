'use strict';
/* Military Campaigns (what each empire campaign asks for, how far along it is, and what your pilots have put in)
 * and Raidable Skyhooks (whose reagent silos are open to theft now, and how far they are from your pilots). */

const campState = { data: null, cfg: null, filter: 'active' };

async function tCampaigns(stillCurrent) {
  const s = campState;
  setContent(loadingView('Loading military campaigns…'));
  const [r, c] = await Promise.all([api.camp.overview(), api.camp.cfg()]);
  if (stillCurrent && !stillCurrent()) return;
  if (!r.ok) return setContent(errorView(r));
  s.data = r.data; s.cfg = c.ok ? c.data : {};
  drawCampaigns();
}

const campPay = o => {
  const bits = [];
  if (o.isk && o.isk.amount) bits.push(`${fmtCompact(o.isk.amount)} ISK per ${fmtNum(o.isk.per || 1)}`);
  if (o.lp && o.lp.amount) bits.push(`${fmtNum(o.lp.amount)} LP per ${fmtNum(o.lp.per || 1)}`);
  return bits.join(' · ');
};

function drawCampaigns() {
  const s = campState, d = s.data;
  const camps = d.campaigns.filter(c => s.filter === 'all' || c.state === 'Active');
  const mineBy = {};
  for (const p of d.pilots) for (const o of p.objectives || []) (mineBy[o.id] = mineBy[o.id] || []).push({ name: p.name, ...o });
  const sharing = d.pilots.filter(p => p.shares).length;
  const active = d.campaigns.filter(c => c.state === 'Active');
  const openObjs = active.flatMap(c => c.objectives.filter(o => o.state === 'Active'));
  setContent(html`<div class="grid grid-4" style="margin-bottom:12px">
      ${stat('Active campaigns', active.length, d.campaigns.length - active.length ? `${d.campaigns.length - active.length} finished` : '')}
      ${stat('Open objectives', openObjs.length, 'across every campaign')}
      ${stat('Pilots taking part', d.pilots.filter(p => (p.objectives || []).length).length, sharing ? `${sharing} of ${d.pilots.length} share campaign activity` : 'none share campaign activity yet')}
      ${stat('Alerts', s.cfg.newObjective !== false ? 'On' : 'Off', 'when a new objective opens', s.cfg.newObjective !== false ? 'pos' : '')}</div>
    <div class="toolbar" style="margin-bottom:12px;gap:10px;flex-wrap:wrap">
      <select id="cp-filter" class="crumb-select" style="width:auto"><option value="active" ${raw(s.filter === 'active' ? 'selected' : '')}>Active campaigns</option><option value="all" ${raw(s.filter === 'all' ? 'selected' : '')}>All campaigns</option></select>
      <label class="check" style="margin:0"><input type="checkbox" id="cp-alert" ${raw(s.cfg.newObjective !== false ? 'checked' : '')}> Alert me when a new objective opens</label>
      <span style="flex:1"></span><button class="btn btn-ghost" id="cp-reload">Refresh</button></div>
    ${!d.defsKnown ? html`<div class="notice" style="margin-bottom:12px">Refresh the game data (Settings → Game data) to see what each campaign and objective is. Until then only progress is shown.</div>` : ''}
    ${!sharing ? html`<div class="notice" style="margin-bottom:12px">To see what your own pilots have committed to and put in, sign a pilot in again and tick <b>Military campaign activity</b>. If you use your own Client ID, add <code>${d.scope}</code> to it on the EVE developers site first.</div>` : ''}
    ${camps.length ? camps.map(c => html`<div class="panel" style="margin-bottom:12px">
      <div style="display:flex;align-items:center;gap:12px">
        ${c.factionId ? html`<img src="https://images.evetech.net/corporations/${c.factionId}/logo?size=64" width="36" height="36" alt="" onerror="this.style.display='none'">` : ''}
        <div style="flex:1;min-width:0"><div style="font-weight:600">${c.title} <span class="badge ${c.state === 'Active' ? 'green' : ''}">${c.state}</span></div>
          <div class="dim" style="font-size:12.5px">${[c.faction, c.subtitle].filter(Boolean).join(' · ')}</div></div>
        <div style="text-align:right"><div class="num" style="font-size:18px">${c.target ? Math.min(100, Math.round(c.progress / c.target * 100)) + '%' : fmtNum(Math.round(c.progress))}</div>
          <div class="dim" style="font-size:12px">${c.finished ? 'ended ' + fmtDay(c.finished) : c.started ? 'since ' + fmtDay(c.started) : ''}</div></div></div>
      ${c.target ? html`<div class="bar" style="margin-top:8px"><i style="width:${Math.min(100, c.progress / c.target * 100)}%"></i></div>` : ''}
      ${c.objectives.length ? html`<table style="margin-top:10px"><thead><tr><th>Objective</th><th>How</th><th class="right">Progress</th><th class="right">Pilots</th><th>Yours</th></tr></thead><tbody>
        ${c.objectives.map(o => { const mine = mineBy[o.id] || []; return xRow('cp-' + o.id, html`<td>${o.title}${o.state !== 'Active' ? html` <span class="badge">${o.state}</span>` : ''}<div class="dim" style="font-size:11.5px">${o.corp || ''}${o.career ? ' · ' + o.career : ''}</div></td>
          <td>${o.how}</td>
          <td class="right"><span class="num">${o.pct !== null ? o.pct.toFixed(1) + '%' : fmtNum(Math.round(o.progress))}</span>${o.pct !== null ? html`<div class="bar" style="margin-top:3px;min-width:90px"><i style="width:${o.pct}%"></i></div>` : ''}</td>
          <td class="right num" title="Committed / contributed / total">${fmtNum(o.participants.contributors)}<span class="dim"> / ${fmtNum(o.participants.total)}</span></td>
          <td>${mine.length ? mine.map(m => html`<span class="badge ${m.committed ? 'accent' : ''}" title="${m.committed ? 'Committed' : 'Not committed'}">${m.name}: ${fmtNum(Math.round(m.contributed))}</span> `) : html`<span class="dim">—</span>`}</td>`,
          html`<div class="kv" style="font-size:12.5px">
            ${o.subtitle ? html`<span class="k">About</span><span>${o.subtitle}</span>` : ''}
            <span class="k">Progress</span><span>${fmtNum(Math.round(o.progress))}${o.target ? ' of ' + fmtNum(o.target) : ''}${o.maxPer ? ` · up to ${fmtNum(o.maxPer)} per pilot` : ''}</span>
            ${campPay(o) ? html`<span class="k">Pays</span><span>${campPay(o)} progress</span>` : ''}
            <span class="k">Pilots</span><span>${fmtNum(o.participants.committed)} committed · ${fmtNum(o.participants.contributors)} contributed · ${fmtNum(o.participants.total)} in all</span>
            <span class="k">Updated</span><span>${o.lastModified ? timeAgo(o.lastModified) : '—'}${o.started ? ' · opened ' + fmtDay(o.started) : ''}${o.finished ? ' · closed ' + fmtDay(o.finished) : ''}</span></div>
            <div class="dim" style="font-size:11.5px;margin-top:6px">Commit to an objective in game from the Opportunities window, then ${o.how.charAt(0).toLowerCase() + o.how.slice(1)} to add to it.</div>`, 5); })}</tbody></table>`
      : c.state === 'Active' ? html`<div class="dim" style="margin-top:8px">No objectives listed yet.</div>` : ''}</div>`)
    : emptyBox(s.filter === 'active' ? 'No military campaigns are running right now.' : 'No military campaigns found.')}
    ${d.pilots.some(p => p.error) ? html`<div class="notice">${d.pilots.filter(p => p.error).map(p => `${p.name}: ${p.error}`).join(' · ')}</div>` : ''}`);
  $('#cp-filter').onchange = e => { s.filter = e.target.value; drawCampaigns(); };
  $('#cp-reload').onclick = () => tCampaigns();
  $('#cp-alert').onchange = async e => { const r = await api.camp.cfg({ newObjective: e.target.checked }); if (r.ok) s.cfg = r.data; toast(e.target.checked ? 'You’ll get an alert when a new objective opens' : 'Campaign alerts off'); };
}

// ---------- Raidable skyhooks ----------

const skyState = { list: null, near: null, max: 15, sec: 'any', cfg: null };

async function tSkyhooks(stillCurrent) {
  const s = skyState;
  setContent(loadingView('Loading raidable skyhooks…'));
  const [r, c, pos] = await Promise.all([api.camp.skyhooks(), api.camp.cfg(), api.ach.locations().catch(() => ({ ok: false }))]);
  if (stillCurrent && !stillCurrent()) return;
  if (!r.ok) return setContent(errorView(r));
  s.list = r.data; s.cfg = c.ok ? c.data : {};
  s.pilots = pos && pos.ok ? pos.data : [];
  s.near = {};
  for (const p of s.pilots) {
    const rr = await api.nav.jumpsFrom ? await api.nav.jumpsFrom(p.systemId, s.list.map(x => x.systemId), 40) : null;
    if (rr && rr.ok) for (const [id, j] of Object.entries(rr.data)) { if (j === null) continue; const cur = s.near[id]; if (!cur || j < cur.jumps) s.near[id] = { jumps: j, pilot: p.name }; }
  }
  drawSkyhooks();
}

function drawSkyhooks() {
  const s = skyState;
  const secOk = x => s.sec === 'any' || (s.sec === 'ls' ? x.security !== null && x.security >= 0.05 && x.security < 0.45 : x.security !== null && x.security < 0.05);
  const rows = s.list.filter(secOk).map(x => ({ ...x, near: s.near[x.systemId] || null }))
    .filter(x => !Object.keys(s.near).length || s.max >= 40 || (x.near && x.near.jumps <= s.max))
    .sort((a, b) => (b.open - a.open) || ((a.near ? a.near.jumps : 99) - (b.near ? b.near.jumps : 99)) || Date.parse(a.start) - Date.parse(b.start));
  const openN = s.list.filter(x => x.open).length;
  setContent(html`<div class="grid grid-4" style="margin-bottom:12px">
      ${stat('Open to theft now', openN, 'reagent silos you can raid')}
      ${stat('Opening later', s.list.length - openN, 'listed with their window')}
      ${stat('Nearest', rows.find(x => x.open && x.near) ? `${rows.find(x => x.open && x.near).near.jumps} jumps` : '—', rows.find(x => x.open && x.near) ? rows.find(x => x.open && x.near).system : 'no pilot positions')}
      ${stat('Alerts', s.cfg.skyhooks ? 'On' : 'Off', s.cfg.skyhooks ? `within ${s.cfg.skyhookJumps} jumps` : 'when one opens near you', s.cfg.skyhooks ? 'pos' : '')}</div>
    <div class="toolbar" style="margin-bottom:12px;gap:10px;flex-wrap:wrap">
      <select id="sk-sec" class="crumb-select" style="width:auto">${[['any', 'Low and null-sec'], ['ls', 'Low-sec only'], ['ns', 'Null-sec only']].map(([v, l]) => html`<option value="${v}" ${raw(v === s.sec ? 'selected' : '')}>${l}</option>`)}</select>
      ${Object.keys(s.near).length ? html`<select id="sk-max" class="crumb-select" style="width:auto">${[[5, 'Within 5 jumps'], [10, 'Within 10 jumps'], [15, 'Within 15 jumps'], [25, 'Within 25 jumps'], [40, 'Any distance']].map(([v, l]) => html`<option value="${v}" ${raw(v === s.max ? 'selected' : '')}>${l}</option>`)}</select>` : ''}
      <label class="check" style="margin:0"><input type="checkbox" id="sk-alert" ${raw(s.cfg.skyhooks ? 'checked' : '')}> Alert me when one opens within <input type="number" id="sk-aj" min="1" max="30" value="${s.cfg.skyhookJumps || 5}" style="width:52px;background:var(--bg-2);border:1px solid var(--line-2);color:var(--text);border-radius:6px;padding:2px 6px;color-scheme:dark"> jumps of a pilot</label>
      <span style="flex:1"></span><button class="btn btn-ghost" id="sk-reload">Refresh</button></div>
    ${rows.length ? html`<div class="panel" style="padding:0"><table><thead><tr><th>Planet</th><th>System</th><th>Region</th><th>Window (EVE time)</th><th class="right">Nearest pilot</th><th></th></tr></thead><tbody>
      ${rows.map(x => html`<tr><td>${x.planet || 'Planet ' + x.planetId}</td><td>${secBadge(x.security)} ${x.system}</td><td class="dim">${x.region}</td>
        <td>${x.open ? html`<span class="badge red">Open</span> until ${eveTime(x.end)} <span class="dim">(${fmtDuration(Date.parse(x.end) - Date.now(), true)} left)</span>` : html`${eveTime(x.start)} <span class="dim">in ${fmtDuration(Date.parse(x.start) - Date.now(), true)}</span>`}</td>
        <td class="right">${x.near ? html`<span class="num">${x.near.jumps}</span> <span class="dim">${x.near.pilot}</span>` : html`<span class="dim">—</span>`}</td>
        <td class="right" style="white-space:nowrap"><button class="btn btn-ghost" style="padding:1px 8px;font-size:12px" data-sk-plan="${x.planetId}">Plan raid</button> <button class="btn btn-ghost" style="padding:1px 8px;font-size:12px" data-sk-dest="${x.systemId}">Set destination</button></td></tr>`)}</tbody></table></div>`
    : emptyBox(s.list.length ? 'Nothing matches these filters.' : 'No skyhooks are open to theft right now.')}
    <div class="dim" style="font-size:11.5px;margin-top:8px">Skyhook silos can be raided only in their theft window. Owners get warned, so expect company.</div>`);
  $('#sk-sec').onchange = e => { s.sec = e.target.value; drawSkyhooks(); };
  if ($('#sk-max')) $('#sk-max').onchange = e => { s.max = Number(e.target.value); drawSkyhooks(); };
  $('#sk-reload').onclick = () => tSkyhooks();
  const saveCfg = async () => { const r = await api.camp.cfg({ skyhooks: $('#sk-alert').checked, skyhookJumps: Number($('#sk-aj').value) }); if (r.ok) { s.cfg = r.data; toast(r.data.skyhooks ? `Alerts on for skyhooks within ${r.data.skyhookJumps} jumps` : 'Skyhook alerts off'); } };
  $('#sk-alert').onchange = saveCfg; $('#sk-aj').onchange = saveCfg;
  document.querySelectorAll('[data-sk-dest]').forEach(b => b.onclick = () => setDestination(Number(b.dataset.skDest)));
  document.querySelectorAll('[data-sk-plan]').forEach(b => b.onclick = () => { const x = s.list.find(y => String(y.planetId) === b.dataset.skPlan); if (x) openRaidPlan(x); });
}
